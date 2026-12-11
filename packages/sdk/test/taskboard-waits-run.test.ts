import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type Runtime } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { approvalWaitState } from "../src/composition/core/assemble-orchestration.js";
import { boardOf } from "./support/boards.js";
import { runBoardOf } from "../src/composition/core/runtime-handle.js";

/**
 * A step's wait through a real run and a real reopen (docs/slices/taskboard-collaboration.md, 等待 and 接续): the model's
 * `board-wait` registers the wait on its own step and ends its run, the step waits with no live attempt, and once the
 * wait is over its continuation is eligible. On reopen, what a crash left between the board and the wait is reconciled.
 */
const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };
type Frames = { readonly frames: readonly string[] };

const call = (id: string, name: string, args: unknown): Frames => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});
const say = (text: string): Frames => ({
  frames: [`data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`, 'data: {"type":"message_stop"}\n'],
});

async function open(host: ReturnType<typeof createMemoryHost>) {
  return createRuntime({
    app: APP, host, network: { model: true }, preset: "local-agent", posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
  });
}

async function runBound(runtime: Runtime, session: Awaited<ReturnType<Runtime["sessions"]["create"]>>, board: string, node: string): Promise<{ events: ModelEvent[]; results: string[] }> {
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const { run } = await runtime.startAgentRun({
    session, rootRef: grant.ref, collaboration: { board, node },
    start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref, messages: [{ role: "user", text: "do the step" }] },
    agent: { idempotencyKey: `k-${node}`, mode: "build" },
  });
  const events: ModelEvent[] = [];
  const results: string[] = [];
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      events.push(event);
      if (event.type === "tool-result") results.push(event.text);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
    });
  });
  return { events, results };
}

async function until(what: () => boolean, label: string): Promise<void> {
  for (const deadline = Date.now() + 3_000; !what();) {
    if (Date.now() > deadline) throw new Error(`${label} never happened`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe("board-wait：绑定在步骤上的跑登记等待并让出，等待落定后接续由它推出", () => {
  it("让出：步骤 waiting、接续 armed；等的那一步做完，等待 satisfied、接续 eligible", async () => {
    const turns: Frames[] = [];
    const host = createMemoryHost({ network: { model: true }, script: { turns }, files: { "src/a.ts": "a\n" } });
    const runtime = await open(host);
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "root", title: "root", ...NODE, assignee: session.ref },
        { id: "c", title: "c", ...NODE, parent: "root", assignee: mintRef("session", "other") },
      ] });
      await runtime.boards.transition({ ref: board.ref, expectedVersion: runtime.boards.get(board.ref).version, nodeId: "c", to: "running" });
      turns.push(call("t1", "board-wait", { on: [{ kind: "node", board: board.ref.id, node: "c" }], reason: "c 的结果" }), say("在等 c"));
      const { events, results } = await runBound(runtime, session, board.ref.id, "root");
      expect(events.at(-1)?.type, JSON.stringify(results)).toBe("completed");
      expect(results[0]).toMatch(/^the step waits \(wait /);
      const root = () => runtime.boards.get(board.ref).nodes.find((one) => one.id === "root")!;
      // The run's attempt is closed after its end (off the run's own path); then the step waits with no live attempt.
      await until(() => root().attempts.every((one) => one.state === "settled"), "the run's attempt being closed");
      expect([root().state, root().continuation?.state]).toEqual(["waiting", "armed"]);
      const [wait] = runtime.waits.list({ board: board.ref.id, node: "root" });
      expect([wait?.state, wait?.by, wait?.reason, root().wait?.ref.id]).toEqual(["waiting", "agent", "c 的结果", wait?.ref.id]);
      expect(wait).not.toHaveProperty("deadlineMs");

      await runtime.boards.transition({ ref: board.ref, expectedVersion: runtime.boards.get(board.ref).version, nodeId: "c", to: "succeeded" });
      await until(() => runtime.waits.get(wait!.ref.id)?.state === "satisfied", "the wait being satisfied");
      expect([root().state, root().continuation?.state, root().wait]).toEqual(["waiting", "eligible", undefined]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("已落定的当场交回：不让出，接续记 result-first，步骤不进 waiting", async () => {
    const turns: Frames[] = [];
    const host = createMemoryHost({ network: { model: true }, script: { turns }, files: { "src/a.ts": "a\n" } });
    const runtime = await open(host);
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "root", title: "root", ...NODE, assignee: session.ref },
        { id: "c", title: "c", ...NODE, parent: "root", assignee: mintRef("session", "other") },
      ] });
      for (const to of ["running", "succeeded"] as const) {
        await runtime.boards.transition({ ref: board.ref, expectedVersion: runtime.boards.get(board.ref).version, nodeId: "c", to });
      }
      turns.push(call("t1", "board-wait", { on: [{ kind: "node", board: board.ref.id, node: "c" }], reason: "c 的结果" }), say("c 已经好了"));
      const { events, results } = await runBound(runtime, session, board.ref.id, "root");
      expect(events.at(-1)?.type).toBe("completed");
      expect(results[0]).toMatch(/^already decided, nothing to wait for; go on/);
      const node = () => runtime.boards.get(board.ref).nodes.find((one) => one.id === "root")!;
      await until(() => node().attempts.every((one) => one.state === "settled"), "the run's attempt being closed");
      const root = node();
      expect([root.continuation?.state, root.continuation?.reason?.code, root.wait]).toEqual(["cancelled", "RESULT_FIRST", undefined]);
      expect(root.state).not.toBe("waiting");
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("重开对账：板上的接续与盘上的等待对不上时，按等待推出去", () => {
  it("接续 armed 却没有那个等待：作废，步骤回 ready；等待已落定而接续还 armed：按终态推出；还在等的照旧", async () => {
    const host = createMemoryHost({ network: { model: true } });
    let first = await open(host);
    const me = (await first.sessions.create()).ref;
    const board = await boardOf(first.boards, { keepFinished: 5, nodes: [
      { id: "ghost", title: "armed, its wait never written", ...NODE, assignee: me },
      { id: "late", title: "its wait ended, the board never heard", ...NODE, assignee: me },
      { id: "keep", title: "still waiting", ...NODE, assignee: me },
      { id: "x", title: "x", ...NODE, assignee: mintRef("session", "other") },
      { id: "y", title: "y", ...NODE, assignee: mintRef("session", "other") },
    ] });
    const ref = board.ref;
    const move = (runtime: Runtime, nodeId: string, to: "running" | "waiting" | "succeeded") =>
      runtime.boards.transition({ ref, expectedVersion: runtime.boards.get(ref).version, nodeId, to });
    const scope = (node: string) => ({ node, generation: 1 });
    const arrangement = (node: string, on: string) => ({
      scope: { board: ref.id, ...scope(node) }, on: [{ kind: "node" as const, board: ref.id, node: on }], mode: "all" as const, until: "success" as const,
      onFailure: "block" as const, onEarlyContinue: "keep" as const, autoContinue: true,
    });
    try {
      for (const id of ["ghost", "late", "keep", "x", "y"]) await move(first, id, "running");
      // A crash between the board's write and the wait's: the step holds an armed continuation on a wait that is nowhere.
      await runBoardOf(first).armWait({ ref, scope: scope("ghost"), wait: mintRef("wait", "ghost-wait"), target: me, auto: true });
      // A crash between the wait's end and the board's: the wait is satisfied, the step's continuation still armed on it.
      const done = await first.waits.arm({ session: me, arrangement: { ...arrangement("late", "x"), deadlineMs: Date.now() + 60_000 }, reason: "x 做完", by: "app" }, Date.now());
      await move(first, "x", "succeeded");
      await until(() => first.waits.get(done.wait.ref.id)?.state === "satisfied", "the late wait being satisfied");
      await runBoardOf(first).armWait({ ref, scope: scope("late"), wait: done.wait.ref, target: me, auto: true });
      // And one still waiting, on a step that has not ended.
      const waiting = await first.waits.arm({ session: me, arrangement: arrangement("keep", "y"), reason: "y 做完", by: "app" }, Date.now());
      for (const id of ["ghost", "late", "keep"]) await move(first, id, "waiting");
      await first.shutdown();

      first = await open(host);
      const by = new Map(first.boards.get(ref).nodes.map((node) => [node.id, node]));
      expect([by.get("ghost")?.state, by.get("ghost")?.continuation?.state, by.get("ghost")?.continuation?.reason?.code, by.get("ghost")?.wait])
        .toEqual(["ready", "cancelled", "WAIT_MISSING_ON_REOPEN", undefined]);
      expect([by.get("late")?.state, by.get("late")?.continuation?.state, by.get("late")?.wait]).toEqual(["waiting", "eligible", undefined]);
      expect([by.get("keep")?.state, by.get("keep")?.continuation?.state, first.waits.get(waiting.wait.ref.id)?.state]).toEqual(["waiting", "armed", "waiting"]);
      await move(first, "y", "succeeded");
      await first.waits.check(Date.now());
      expect(first.waits.get(waiting.wait.ref.id)?.state).toBe("satisfied");
      expect(first.boards.get(ref).nodes.find(node => node.id === "keep")?.continuation?.state).toBe("eligible");
    } finally {
      await first.shutdown();
    }
  });
});

describe("等副作用审批（113-7 OM-O09）：批准满足、拒绝按 onFailure、「稍后」仍在等、取消算失败", () => {
  const SUBJECT = { what: "path" as const, segments: ["src", "a.ts"] };
  async function approvalWait(onFailure: "block" | "continue" = "block") {
    const runtime = await createRuntime({
      app: APP, host: createMemoryHost(), posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: { what: "path", under: ["src"] } }],
    });
    const owner = await runtime.sessions.create();
    const effect = await runtime.effects.prepare({ kind: "local_write", subject: SUBJECT, summary: "write a.ts", inputFingerprint: `fp-${onFailure}` }, await runtime.readClock());
    const approval = effect.pending!;
    const board = await boardOf(runtime.boards, { nodes: [{ id: "waiter", title: "waiter", ...NODE, assignee: owner.ref }] });
    await runtime.boards.transition({ ref: board.ref, nodeId: "waiter", to: "running" });
    const armed = await runtime.waits.arm({ session: owner.ref, by: "app", reason: "等人批准写 a.ts", arrangement: {
      scope: { board: board.ref.id, node: "waiter", generation: 1 }, on: [{ kind: "pending", pending: { id: approval.ref.id, revision: 1 } }],
      mode: "all", until: "success", onFailure, onEarlyContinue: "keep", deadlineMs: Date.now() + 600_000, autoContinue: false,
    } }, Date.now());
    expect(armed.wait.state).toBe("waiting");
    const settle = async () => { await runtime.waits.check(Date.now()); return runtime.waits.get(armed.wait.ref.id)!; };
    return { runtime, effect, approval, armed, settle, board };
  }

  it("批准：等待满足", async () => {
    const { runtime, approval, settle } = await approvalWait();
    await runtime.effects.pendings.answer(approval.ref, { kind: "effect-approval", answer: "allow" }, await runtime.readClock());
    expect((await settle()).state).toBe("satisfied");
    await runtime.shutdown();
  });

  it("拒绝：这一项失败，按 onFailure 走", async () => {
    for (const onFailure of ["block", "continue"] as const) {
      const { runtime, approval, settle, board } = await approvalWait(onFailure);
      await runtime.effects.pendings.answer(approval.ref, { kind: "effect-approval", answer: "deny" }, await runtime.readClock());
      expect(await settle()).toMatchObject({ state: "failed", observations: [{ status: "failed", note: "denied" }] });
      expect(runtime.boards.get(board.ref).nodes[0]?.continuation?.state).toBe(onFailure === "block" ? "blocked" : "eligible");
      await runtime.shutdown();
    }
  });

  it("「稍后」不是已答：仍在等，跟着新开的那一笔走，那一笔批了才满足", async () => {
    const { runtime, effect, approval, settle } = await approvalWait();
    const later = await runtime.effects.pendings.answer(approval.ref, { kind: "effect-approval", answer: "later" }, await runtime.readClock());
    expect(later.reopened).toBeDefined();
    expect(await settle()).toMatchObject({ state: "waiting", observations: [{ status: "pending" }] });
    expect(runtime.effects.get(effect.ref)?.pending?.ref.id).toBe(later.reopened!.ref.id);
    await runtime.effects.pendings.answer(later.reopened!.ref, { kind: "effect-approval", answer: "allow" }, await runtime.readClock());
    expect((await settle()).state).toBe("satisfied");
    await runtime.shutdown();
  });

  it("审批被取消：这一项失败；等待自己被取消也照常收场", async () => {
    const one = await approvalWait();
    await one.runtime.effects.pendings.cancel(one.approval.ref);
    expect(await one.settle()).toMatchObject({ state: "failed", observations: [{ status: "failed", note: "cancelled" }] });
    await one.runtime.shutdown();
    const two = await approvalWait();
    expect((await two.runtime.waits.cancel(two.armed.wait.ref.id, Date.now(), "enough")).state).toBe("cancelled");
    expect(two.runtime.effects.get(two.effect.ref)?.state).toBe("awaiting-approval");
    await two.runtime.shutdown();
  });

  it("读不到那一笔副作用或它当前的审批：unknown（undefined），不回退到原来那一笔", () => {
    expect(approvalWaitState(undefined)).toBeUndefined();
    // The effect still names an approval, but it cannot be read: not the original one, which a "later" may have settled.
    expect(approvalWaitState({ state: "awaiting-approval", pending: undefined })).toBeUndefined();
    const current = (state: "open" | "settled" | "expired" | "cancelled") => ({ state }) as never;
    expect(approvalWaitState({ state: "awaiting-approval", pending: current("open") })).toEqual({ state: "open" });
    expect(approvalWaitState({ state: "denied", pending: current("settled") })).toEqual({ state: "settled", denied: true });
    expect(approvalWaitState({ state: "authorized", pending: current("settled") })).toEqual({ state: "settled" });
  });
});
