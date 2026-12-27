import { openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import { createPrologueError, type ModelEvent, type Runtime } from "../src/index.js";
import { mintRef, type ExactRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { boardOf } from "./support/boards.js";

/**
 * 做过一步的那棵会话树里有一笔写不知道做没做成时，树外的会话开不了这一步，不管步骤是怎么到它手里的：开了就能把那笔写再做
 * 一遍（底线 #3）。从没被开过的一步不在内。
 * 每一条都数那条命令真的跑了几次。
 */

const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };
type Frames = { readonly frames: readonly string[] };
type Session = Awaited<ReturnType<Runtime["sessions"]["create"]>>;

const call = (name: string, args: unknown, id = name): Frames => ({ frames: [
  `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(args)}}}\n`,
  'data: {"type":"message_stop"}\n',
] });
const say = (text: string): Frames => ({ frames: [
  `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
  'data: {"type":"message_stop"}\n',
] });
const command = () => call("run-command", { executable: "node", argv: ["send.mjs"] });

/** Every command leaves and its receipt is lost: nobody knows whether it happened. `slow`: it is under way for that long first. */
async function world(options: { readonly slow?: number } = {}) {
  const turns: Frames[] = [];
  const inner = createMemoryHost({ network: { model: true }, script: { turns } });
  let commands = 0;
  const host = { ...inner, runCommand: async () => {
    commands += 1;
    if (options.slow !== undefined) await new Promise((resolve) => setTimeout(resolve, options.slow));
    throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "The command dispatched without a reliable receipt.");
  } };
  const open = async () => {
    const runtime = await openForInspection({ app: { appId: "board-unknown-end", appVersion: "1.0.0" }, host, network: { model: true },
      preset: "local-agent", posture: { sandbox: "workspace-write" }, rules: [
        { source: "user", effect: "allow", match: { what: "command" } }, { source: "user", effect: "allow", match: { what: "tool" } },
      ] });
    if (!runtime.characters.list().some((one) => one.ref.id === "worker")) runtime.characters.create({ id: "worker", name: "Worker", role: "does it" });
    const credential = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("fixture") } });
    return { runtime, credential, root: await runtime.workspace.authorize({ path: "/project" }) };
  };
  let live = await open();
  let key = 0;
  const w = {
    turns,
    get runtime() { return live.runtime; },
    commands: () => commands,
    async restart() { await live.runtime.shutdown(); live = await open(); },
    /** One run on a step, over; its attempt settled. */
    async run(session: Session, board: ExactRef<"task-board">, node: string, script: readonly Frames[], budget?: { readonly maxWallClockMs: number }) {
      turns.push(...script);
      const { runtime, credential, root } = live;
      const { run } = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration: { board: board.id, node },
        agent: { idempotencyKey: `k${String(++key)}`, mode: "build", characterRef: mintRef("character", "worker"), ...(budget === undefined ? {} : { budget }) },
        start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: credential.ref,
          messages: [{ role: "user", text: "do the step" }] } });
      const events: ModelEvent[] = [];
      await new Promise<void>((resolve) => { run.subscribe((event) => {
        events.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
      }); });
      await expect.poll(() => runtime.boards.attemptOf(run.ref) !== undefined && w.step(board, node).attempts.some((one) => one.state === "running")).toBe(false);
      return events;
    },
    step: (board: ExactRef<"task-board">, node: string) => live.runtime.boards.get(board).nodes.find((one) => one.id === node)!,
    /** Another session, of no tree of theirs, starts on the step: refused while the write is unknown, and free the moment the person says. */
    async keepsOthersOut(other: Session, board: ExactRef<"task-board">, node: string) {
      await expect.poll(() => live.runtime.effects.openEffects().length).toBe(1);
      const before = w.step(board, node);
      await expect(w.run(other, board, node, [])).rejects.toMatchObject({ code: "EFFECT_PAUSED_FOR_RECONCILE" });
      expect(w.step(board, node)).toEqual(before);
      expect(commands).toBe(1);
      await live.runtime.effects.reconcile(live.runtime.effects.openEffects()[0]!.ref, { kind: "known-not-happened", why: "the outbox is empty" });
      expect((await w.run(other, board, node, [command()])).at(-1)).toMatchObject({ type: "failed" });
      expect(commands).toBe(2);
    },
  };
  return w;
}

const forWorker = mintRef("character", "worker");
const codes = (events: readonly ModelEvent[]) => events.flatMap((event) => event.type === "tool-result" ? [`${event.name}: ${event.errorCode ?? "ok"}`] : []);

describe("一步里有一笔结果未知的写，别的会话树开不了它", () => {
  it("步骤写给角色：同角色的另一个会话开不了，重启后也一样；留下它的那条会话接着聊", async () => {
    const w = await world();
    try {
      const first = await w.runtime.sessions.create(), second = await w.runtime.sessions.create();
      const { ref } = await boardOf(w.runtime.boards, { nodes: [{ id: "send", title: "send it", ...NODE, assignee: forWorker }] });
      expect((await w.run(first, ref, "send", [command()])).at(-1)).toMatchObject({ type: "failed", error: { code: "EFFECT_RECONCILE_REQUIRED" } });
      expect((await w.run(first, ref, "send", [say("It is not known yet.")])).at(-1)?.type).toBe("completed");
      await w.restart();
      await w.keepsOthersOut((await w.runtime.sessions.open(second.ref))!, ref, "send");
    } finally { await w.runtime.shutdown(); }
  });

  it("这一轮因为别的原因结束（时间用完），那笔写随后才说不清", async () => {
    const w = await world({ slow: 300 });
    try {
      const first = await w.runtime.sessions.create(), second = await w.runtime.sessions.create();
      const { ref } = await boardOf(w.runtime.boards, { nodes: [{ id: "send", title: "send it", ...NODE, assignee: forWorker }] });
      expect((await w.run(first, ref, "send", [command()], { maxWallClockMs: 100 })).at(-1)).toMatchObject({ type: "failed", error: { code: "AGENT_BUDGET_EXCEEDED" } });
      await w.keepsOthersOut(second, ref, "send");
    } finally { await w.runtime.shutdown(); }
  });

  it("孩子的写说不清，父亲正常结束", async () => {
    const w = await world();
    try {
      const first = await w.runtime.sessions.create(), second = await w.runtime.sessions.create();
      const { ref } = await boardOf(w.runtime.boards, { nodes: [{ id: "send", title: "send it", ...NODE, assignee: forWorker }] });
      const events = await w.run(first, ref, "send", [call("dispatch-subagent", { instruction: "send it", tools: ["run-command"], idempotencyKey: "kid", maxTurns: 3 }), command(), say("It is not known.")]);
      expect(events.at(-1)?.type).toBe("completed");
      await w.keepsOthersOut(second, ref, "send");
    } finally { await w.runtime.shutdown(); }
  });

  it("写出在它中途另开的一小步里", async () => {
    const w = await world();
    try {
      const first = await w.runtime.sessions.create(), second = await w.runtime.sessions.create();
      const { ref } = await boardOf(w.runtime.boards, { nodes: [{ id: "send", title: "send it", ...NODE, assignee: forWorker }] });
      const events = await w.run(first, ref, "send", [call("board-open", { id: "part", parent: "send", title: "one part", onFailure: "block-for-human" }), command()]);
      expect(codes(events)[0]).toBe("board-open: ok");
      await w.keepsOthersOut(second, ref, "send");
    } finally { await w.runtime.shutdown(); }
  });

  it("下一轮的模型把它交接出去，或者改派出去：到了别人手里照样开不了", async () => {
    for (const way of ["handoff", "assignee"]) {
      const w = await world();
      try {
        const first = await w.runtime.sessions.create(), second = await w.runtime.sessions.create();
        const { ref } = await boardOf(w.runtime.boards, { nodes: [
          { id: "root", title: "root", ...NODE, assignee: first.ref },
          { id: "send", title: "send it", ...NODE, parent: "root", assignee: first.ref },
          { id: "theirs", title: "theirs", ...NODE, parent: "root", assignee: second.ref },
        ] });
        await w.run(first, ref, "send", [command()]);
        const version = w.runtime.boards.get(ref).version, at = { board: ref.id, node: "send" };
        // The attempt and the step it opens for the next run take two writes; each change of the board after that takes one.
        const events = await w.run(first, ref, "root", way === "handoff"
          ? [call("session-send", { to: second.ref.id, kind: "handoff", body: "send it", idempotencyKey: "h", steps: ["send"] }), say("ok")]
          : [call("board-report", { ...at, version: version + 2, note: "stuck", state: "blocked" }, "b1"), call("board-report", { ...at, version: version + 3, note: "again", state: "ready" }, "b2"),
              call("board-revise", { ...at, version: version + 4, change: "assignee", assignee: "worker" }), say("ok")]);
        expect(codes(events).every((one) => one.endsWith(": ok")), codes(events).join()).toBe(true);
        expect(w.step(ref, "send").assignee?.id).toBe(way === "handoff" ? second.ref.id : "worker");
        await w.keepsOthersOut(second, ref, "send");
      } finally { await w.runtime.shutdown(); }
    }
  });

  it("孩子中途把自己的一小步交接出去，然后那笔写说不清", async () => {
    const w = await world();
    try {
      const first = await w.runtime.sessions.create(), second = await w.runtime.sessions.create();
      const { ref } = await boardOf(w.runtime.boards, { nodes: [
        { id: "root", title: "root", ...NODE, assignee: first.ref },
        { id: "theirs", title: "theirs", ...NODE, assignee: second.ref },
      ] });
      const events = await w.run(first, ref, "root", [
        call("dispatch-subagent", { instruction: "send it", tools: ["run-command", "board-open", "board-report", "session-send"], idempotencyKey: "kid", maxTurns: 6 }),
        call("board-open", { id: "root.kid.part", parent: "root.kid", title: "one part", onFailure: "block-for-human" }),
        call("session-send", { to: second.ref.id, kind: "handoff", body: "send it", idempotencyKey: "h", steps: ["root.kid.part"] }),
        command(), say("It is not known.")]);
      expect(events.at(-1)?.type).toBe("completed");
      expect(w.step(ref, "root.kid.part").assignee?.id).toBe(second.ref.id);
      await w.keepsOthersOut(second, ref, "root.kid.part");
    } finally { await w.runtime.shutdown(); }
  });

  it("同一棵树里的另一个会话在它上面又跑过一轮", async () => {
    const w = await world();
    try {
      const first = await w.runtime.sessions.create(), second = await w.runtime.sessions.create();
      const { ref } = await boardOf(w.runtime.boards, { nodes: [{ id: "send", title: "send it", ...NODE, assignee: forWorker }] });
      const events = await w.run(first, ref, "send", [call("session-create", {}), command()]);
      const made = events.find((event) => event.type === "tool-result" && event.name === "session-create") as { readonly text: string };
      const created = await w.runtime.sessions.open(mintRef("session", /[\w-]+$/u.exec(made.text.trim())![0]));
      expect((await w.run(created!, ref, "send", [say("I only look.")])).at(-1)?.type).toBe("completed");
      await w.keepsOthersOut(second, ref, "send");
    } finally { await w.runtime.shutdown(); }
  });

  for (const end of ["running", "failed", "cancelled"] as const) it(`孩子的写说不清，父亲那条会话随后换成了新的一条，重启后也一样（步骤 ${end}${end === "running" ? "" : "，之后重试"}）`, async () => {
    const w = await world();
    try {
      const first = await w.runtime.sessions.create(), second = await w.runtime.sessions.create();
      const { ref } = await boardOf(w.runtime.boards, { nodes: [{ id: "send", title: "send it", ...NODE, assignee: forWorker }] });
      await w.run(first, ref, "send", [call("dispatch-subagent", { instruction: "send it", tools: ["run-command"], idempotencyKey: "kid", maxTurns: 3 }), command(), say("It is not known.")]);
      const child = w.runtime.subagents.list()[0]!, effect = w.runtime.effects.openEffects()[0]!;
      if (end !== "running") await w.runtime.boards.transition({ ref, nodeId: "send", to: end });
      const moved = await w.runtime.handoffSession({ from: first.ref, idempotencyKey: "go-on",
        acknowledgeUnknown: [{ run: child.run, effect: effect.ref, dispatchFingerprint: effect.proposal.inputFingerprint }] });
      await w.restart();
      if (end !== "running") await w.runtime.boards.retry({ ref, expectedVersion: w.runtime.boards.get(ref).version, nodeId: "send", note: "again", atMs: 1 });
      await expect(w.run((await w.runtime.sessions.open(second.ref))!, ref, "send", [])).rejects.toMatchObject({ code: "EFFECT_PAUSED_FOR_RECONCILE" });
      expect((await w.run((await w.runtime.sessions.open(moved.sessionSuccessor))!, ref, "send", [say("I go on.")])).at(-1)?.type).toBe("completed");
      await w.keepsOthersOut((await w.runtime.sessions.open(second.ref))!, ref, "send");
    } finally { await w.runtime.shutdown(); }
  });

  it("别人已经接过去做了，之后原来那条会话在别处又有一笔说不清：接手的照常往下做", async () => {
    const w = await world();
    try {
      const first = await w.runtime.sessions.create(), second = await w.runtime.sessions.create();
      const { ref } = await boardOf(w.runtime.boards, { nodes: [
        { id: "send", title: "send it", ...NODE, assignee: forWorker }, { id: "else", title: "something else", ...NODE, assignee: first.ref },
      ] });
      await w.run(first, ref, "send", [say("Half done.")]);
      await w.run(second, ref, "send", [say("I go on.")]);
      await w.run(first, ref, "else", [command()]);
      expect((await w.run(second, ref, "send", [say("Done.")])).at(-1)?.type).toBe("completed");
    } finally { await w.runtime.shutdown(); }
  });
});
