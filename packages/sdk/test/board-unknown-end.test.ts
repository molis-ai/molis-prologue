import { openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import { createPrologueError, type ModelEvent, type Runtime } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bindCollaborationRun, checkCollaboration, openCollaborationAttempt, settleCollaborationAttempt } from "../src/orchestration/core/index.js";
import { createRunBoard } from "../src/orchestration/core/taskboard.js";
import { boardOf } from "./support/boards.js";

/**
 * 一轮以「不知道做没做成」结束之后，板上它做的那一步不能让别的会话接过去再做一遍（底线 #3）。活着的进程里和重启后同一个
 * 结论：那一步进 `needs-reconciliation`，等人裁定。
 */

const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };
type Frames = { readonly frames: readonly string[] };

const call = (id: string, name: string, args: unknown): Frames => ({ frames: [
  `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(args)}}}\n`,
  'data: {"type":"message_stop"}\n',
] });
const say = (text: string): Frames => ({ frames: [
  `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
  'data: {"type":"message_stop"}\n',
] });
const command = (id: string) => call(id, "run-command", { executable: "node", argv: ["send.mjs"] });

/** Every command is dispatched and its receipt lost: nobody knows whether it happened. */
async function harness(turns: Frames[]) {
  const inner = createMemoryHost({ network: { model: true }, script: { turns } });
  let commands = 0;
  const runtime = await openForInspection({
    app: { appId: "board-unknown-end", appVersion: "1.0.0" },
    host: { ...inner, runCommand: async () => {
      commands += 1;
      throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "The command dispatched without a reliable receipt.");
    } },
    network: { model: true }, preset: "local-agent", posture: { sandbox: "workspace-write" },
    rules: [
      { source: "user", effect: "allow", match: { what: "command" } },
      { source: "user", effect: "allow", match: { what: "tool" } },
    ],
  });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("fixture") } });
  const root = await runtime.workspace.authorize({ path: "/project" });
  const run = async (session: Awaited<ReturnType<Runtime["sessions"]["create"]>>, key: string, collaboration: { board: string; node?: string }, character?: string) => {
    const started = await runtime.startAgentRun({ session, rootRef: root.ref, collaboration, agent: { idempotencyKey: key, mode: "build",
      ...(character === undefined ? {} : { characterRef: mintRef("character", character) }) },
      start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref,
        messages: [{ role: "user", text: "do the step" }] } });
    const events: ModelEvent[] = [];
    await new Promise<void>((resolve) => { started.run.subscribe((event) => {
      events.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
    }); });
    // The attempt is settled right after the terminal event.
    await expect.poll(() => runtime.boards.get(mintRef("task-board", collaboration.board)).nodes
      .some((node) => node.attempts.some((one) => one.state === "running" || one.state === "dispatching"))).toBe(false);
    return { ref: started.run.ref, events, results: events.flatMap((event) => event.type === "tool-result" ? [event] : []) };
  };
  return { runtime, run, commands: () => commands };
}

describe("一轮以结果未知结束，它做的那一步等人裁定", () => {
  it("写给一个角色的一步：同角色的另一个会话接不走；人裁定之后才开得了", async () => {
    const h = await harness([command("c1"), command("c2"), say("done")]);
    try {
      h.runtime.characters.create({ id: "worker", name: "Worker", role: "does it" });
      const first = await h.runtime.sessions.create(), second = await h.runtime.sessions.create();
      const board = await boardOf(h.runtime.boards, { nodes: [{ id: "send", title: "send it", ...NODE, assignee: mintRef("character", "worker") }] });
      const at = { board: board.ref.id, node: "send" };
      const ended = await h.run(first, "k1", at, "worker");
      expect(ended.events.at(-1)).toMatchObject({ type: "failed", error: { code: "EFFECT_RECONCILE_REQUIRED" } });
      const step = () => h.runtime.boards.get(board.ref).nodes[0]!;
      const taken = await h.run(second, "k2", at, "worker").then(() => "started", (error: { code?: string }) => error.code);
      expect({ taken, commands: h.commands(), state: step().state, attempt: step().attempts[0]?.state })
        .toEqual({ taken: "TASKBOARD_CONFLICT", commands: 1, state: "needs-reconciliation", attempt: "needs-reconciliation" });

      await h.runtime.effects.reconcile(h.runtime.effects.openEffects()[0]!.ref, { kind: "known-not-happened", why: "the outbox is empty" });
      await h.runtime.boards.transition({ ref: board.ref, nodeId: "send", to: "ready" });
      await h.run(second, "k3", at, "worker");
      expect(h.commands()).toBe(2);
    } finally { await h.runtime.shutdown(); }
  });

  it("写给这条会话的一步留在它手里：下一轮照常聊，AI 不能把它交接给会话树外的会话；人答了之后可以", async () => {
    const turns: Frames[] = [command("c1")];
    const h = await harness(turns);
    try {
      const session = await h.runtime.sessions.create(), other = await h.runtime.sessions.create();
      const board = await boardOf(h.runtime.boards, { nodes: [
        { id: "root", title: "root", ...NODE, assignee: session.ref },
        { id: "send", title: "send it", ...NODE, parent: "root", assignee: session.ref },
        { id: "theirs", title: "theirs", ...NODE, parent: "root", assignee: other.ref },
      ] });
      const ended = await h.run(session, "k1", { board: board.ref.id, node: "send" });
      expect(ended.events.at(-1)).toMatchObject({ type: "failed", error: { code: "EFFECT_RECONCILE_REQUIRED" } });
      const step = () => h.runtime.boards.get(board.ref).nodes.find((one) => one.id === "send")!;
      expect(step()).toMatchObject({ state: "running", attempts: [{ state: "settled", reason: { code: "RUN_FAILED" } }] });

      const handing = () => [call("h1", "session-send", { to: other.ref.id, kind: "handoff", body: "send it", idempotencyKey: "h", steps: ["send"] }), say("ok")];
      turns.push(call("n1", "session-send", { to: other.ref.id, kind: "notice", body: "it is uncertain", idempotencyKey: "n" }), ...handing());
      const next = await h.run(session, "k2", { board: board.ref.id, node: "root" });
      expect(next.events.at(-1)?.type).toBe("completed");
      expect({ codes: next.results.map((one) => one.errorCode), holder: step().assignee?.id, letters: h.runtime.delivery.list({ to: other.ref }).map((one) => one.kind) })
        .toEqual({ codes: [undefined, "EFFECT_PAUSED_FOR_RECONCILE"], holder: session.ref.id, letters: ["notice"] });

      await h.runtime.effects.reconcile(h.runtime.effects.openEffects()[0]!.ref, { kind: "person-confirmed-happened", why: "it is in the outbox" });
      turns.push(...handing());
      await h.run(session, "k3", { board: board.ref.id, node: "root" });
      expect(step().assignee?.id).toBe(other.ref.id);
    } finally { await h.runtime.shutdown(); }
  });

  it("那一轮跑着的时候步骤交给了别的会话：收场之前它开不了，收场之后等人裁定", async () => {
    let n = 0;
    const boards = createRunBoard(() => `b${String(++n)}`);
    const mine = mintRef("session", "mine"), theirs = mintRef("session", "theirs");
    const board = await boardOf(boards, { nodes: [{ id: "send", title: "send it", ...NODE, assignee: mine }] });
    const at = { board: board.ref.id, node: "send" };
    const cell = await openCollaborationAttempt(boards, at, { session: mine }, "k1", 1);
    await bindCollaborationRun(boards, cell, mintRef("run", "r1"));
    await boards.handOver({ ref: board.ref, nodeId: "send", from: mine, to: theirs, note: "yours", atMs: 2 });
    await expect(openCollaborationAttempt(boards, at, { session: theirs }, "k2", 3)).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    await settleCollaborationAttempt(boards, cell, "unknown", 4);
    expect(boards.get(board.ref).nodes[0]).toMatchObject({ state: "needs-reconciliation", assignee: theirs,
      attempts: [{ state: "needs-reconciliation", reason: { code: "EFFECT_RECONCILE_REQUIRED" }, settledAtMs: 4 }] });
    expect(() => checkCollaboration(boards, at, { session: theirs })).toThrow(/needs-reconciliation/u);
  });
});
