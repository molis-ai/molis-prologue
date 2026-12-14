import { describe, expect, it } from "vitest";
import { type NodeProposal } from "../src/orchestration/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { boardOf, memoryRows } from "./support/boards.js";
import { createSubagentRegistry } from "../src/orchestration/core/subagent.js";
import { prepareWaitStepCancellation } from "../src/orchestration/core/continuations.js";
import { createRunBoard } from "../src/orchestration/core/taskboard.js";
import type { BoardRowStore } from "../src/orchestration/core/taskboard-contract.js";

/**
 * The step's side of a wait (docs/slices/taskboard-collaboration.md, 等待 and 接续): the wait reference and one continuation
 * record on the node, written with the board's own rule that a change lands on disk before it is in memory.
 */
const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };
const me = mintRef("session", "s-1");

function store(rows?: BoardRowStore) {
  let n = 0;
  return createRunBoard(() => `id${String(++n)}`, rows);
}
async function running(boards: ReturnType<typeof store>, nodes: readonly NodeProposal[] = [{ id: "a", title: "a", ...NODE, assignee: me }]) {
  let board = await boardOf(boards, { keepFinished: 10, nodes });
  board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: nodes[0]!.id, to: "running" });
  return board;
}
const step = (boards: ReturnType<typeof store>, ref: ReturnType<typeof mintRef<"task-board">>, id = "a") => boards.get(ref).nodes.find((one) => one.id === id)!;

it.each(["matched", "replaced", "different step"])("early continuation targets only the recorded live Run (%s)", async mode => {
  const boards = store();
  let board = await boardOf(boards, { keepFinished: 5, nodes: [{ id: "a", title: "a", ...NODE, assignee: me }] });
  const original = mintRef("run", "running");
  board = await boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a",
    attempt: { session: me, requestKey: "k", run: original }, atMs: 1 });
  board = await boards.transition({ ref: board.ref, nodeId: "a", to: "running" });
  const registry = createSubagentRegistry({ newId: () => "id", now: async () => 0, sleep: async () => {} });
  const child = mintRef("subagent", "kid"), cancelled: string[] = [];
  const report = { state: "completed" as const, sessionRef: me, summary: "done", refs: [], terminal: true as const };
  registry.restore({ handle: { ref: child, session: me, parent: "p", key: "k", parentSession: mintRef("session", "p"),
    parentRun: mintRef("run", "parent"), run: mintRef("run", "first"), state: "completed", startedAtMs: 0 }, report });
  const start = (run: typeof original) => {
    const controls = { cancel: async () => { cancelled.push(run.id); }, steer() {}, settled: new Promise<typeof report>(() => {}) };
    registry.prepareAttempt(child, run, controls).accept(controls);
  };
  const later = mintRef("run", "other");
  start(mode === "different step" ? later : original);
  const entered = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>();
  const pending = prepareWaitStepCancellation({ get: boards.get, transition: async input => {
    const result = await boards.transition(input);
    entered.resolve();
    await resume.promise;
    return result;
  } }, registry, { board: board.ref.id, node: "a" })!();
  await entered.promise;
  if (mode === "replaced") {
    registry.recordContinuationEnd(child, original, report);
    start(later);
  }
  resume.resolve();
  await pending;
  expect(step(boards, board.ref).state).toBe("cancelled");
  expect(cancelled).toEqual(mode === "matched" ? [original.id] : []);
});

describe("步骤上的等待与接续：登记时 armed，等待落定后由它推出去", () => {
  it("登记：只在 running 的步骤上、代次对得上、一次一个；写下 wait 引用与 armed 的接续", async () => {
    const boards = store();
    const board = await running(boards);
    const wait = mintRef("wait", "w1");
    await boards.armWait({ ref: board.ref, scope: { node: "a", generation: 1 }, wait, target: me, auto: true });
    const a = step(boards, board.ref);
    expect([a.wait?.ref.id, a.continuation?.state, a.continuation?.revision, a.continuation?.auto, a.continuation?.requestKey]).toEqual(["w1", "armed", 1, true, `${board.ref.id}.w1`]);
    await expect(boards.armWait({ ref: board.ref, scope: { node: "a", generation: 1 }, wait: mintRef("wait", "w2"), target: me, auto: true })).rejects.toMatchObject({ code: "WAIT_ALREADY_ARMED" });
    await expect(boards.armWait({ ref: board.ref, scope: { node: "a", generation: 9 }, wait: mintRef("wait", "w3"), target: me, auto: true })).rejects.toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
  });

  it("落定：满足或继续处理失败 → eligible；阻塞 → blocked；对账 → needs-reconciliation；取消 → 等着的步骤回 ready", async () => {
    const outcomes = [
      ["satisfied", "block", "eligible", "waiting"],
      ["failed", "continue", "eligible", "waiting"],
      ["expired", "block", "blocked", "blocked"],
      ["needs-reconciliation", "block", "needs-reconciliation", "needs-reconciliation"],
      ["cancelled", "block", "cancelled", "ready"],
      ["result-first", "block", "cancelled", "waiting"],
    ] as const;
    for (const [outcome, onFailure, continuation, node] of outcomes) {
      const boards = store();
      const board = await running(boards);
      const wait = mintRef("wait", "w1");
      await boards.armWait({ ref: board.ref, scope: { node: "a", generation: 1 }, wait, target: me, auto: true });
      // The run ended while the step waits: the step is waiting (no live attempt), not done.
      await boards.transition({ ref: board.ref, expectedVersion: boards.get(board.ref).version, nodeId: "a", to: "waiting" });
      await boards.settleWait({ ref: board.ref, nodeId: "a", wait, outcome, onFailure });
      const a = step(boards, board.ref);
      expect([outcome, a.continuation?.state, a.state, a.wait, a.continuation?.revision]).toEqual([outcome, continuation, node, undefined, 2]);
      if (outcome === "result-first") expect(a.continuation?.reason?.code).toBe("RESULT_FIRST");
    }
  });

  it("迟到的落定不改图：步骤已换了等待，或接续不在 armed，原样返回", async () => {
    const boards = store();
    const board = await running(boards);
    await boards.armWait({ ref: board.ref, scope: { node: "a", generation: 1 }, wait: mintRef("wait", "w1"), target: me, auto: false });
    const before = boards.get(board.ref).version;
    await boards.settleWait({ ref: board.ref, nodeId: "a", wait: mintRef("wait", "other"), outcome: "satisfied", onFailure: "block" });
    expect(boards.get(board.ref).version).toBe(before);
    await boards.settleWait({ ref: board.ref, nodeId: "a", wait: mintRef("wait", "w1"), outcome: "satisfied", onFailure: "block" });
    const settled = boards.get(board.ref).version;
    await boards.settleWait({ ref: board.ref, nodeId: "a", wait: mintRef("wait", "w1"), outcome: "failed", onFailure: "block" });
    expect([boards.get(board.ref).version, step(boards, board.ref).continuation?.state]).toEqual([settled, "eligible"]);
  });

  it("改图先落盘再换进内存：写不下去，在用的板一个字节不动", async () => {
    let failing = false;
    const boards = store(memoryRows({ fail: () => failing }).store);
    const board = await running(boards);
    const version = boards.get(board.ref).version;
    failing = true;
    await expect(boards.armWait({ ref: board.ref, scope: { node: "a", generation: 1 }, wait: mintRef("wait", "w1"), target: me, auto: true })).rejects.toThrow(/disk full/);
    await expect(boards.report({ ref: board.ref, expectedVersion: version, nodeId: "a", by: undefined, session: me, note: "进展", atMs: 1 })).rejects.toThrow(/disk full/);
    const a = step(boards, board.ref);
    expect([boards.get(board.ref).version, a.wait, a.continuation, a.reports.length]).toEqual([version, undefined, undefined, 0]);
  });

  it("同一张板一次只改一处：两次改动同时来，后来的那次在先来的换进去之后核版本，谁也不盖掉谁", async () => {
    const boards = store();
    const board = await boardOf(boards, { keepFinished: 10, nodes: [{ id: "a", title: "a", ...NODE }, { id: "b", title: "b", ...NODE }] });
    // Two changes from the same version on different steps both land: only the steps a change touches count (P2k).
    const [first, second] = await Promise.allSettled([
      boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "a", to: "running" }),
      boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "b", to: "running" }),
    ]);
    expect([first.status, second.status]).toEqual(["fulfilled", "fulfilled"]);
    expect([step(boards, board.ref, "a").state, step(boards, board.ref, "b").state]).toEqual(["running", "running"]);
    // Two on the same step from the same version: the later one finds the step changed and is refused, nothing lost.
    const at = boards.get(board.ref).version;
    const [one, two] = await Promise.allSettled([
      boards.report({ ref: board.ref, expectedVersion: at, nodeId: "a", by: undefined, session: me, note: "一", atMs: 1 }),
      boards.report({ ref: board.ref, expectedVersion: at, nodeId: "a", by: undefined, session: me, note: "二", atMs: 2 }),
    ]);
    expect(one.status).toBe("fulfilled");
    expect(two).toMatchObject({ status: "rejected", reason: { code: "TASKBOARD_CONFLICT" } });
    expect(step(boards, board.ref, "a").reports.map((report) => report.note)).toEqual(["一"]);
    // Changes that do not compare the board's version both land.
    await Promise.all([
      boards.armWait({ ref: board.ref, scope: { node: "a", generation: 1 }, wait: mintRef("wait", "wa"), target: me, auto: true }),
      boards.armWait({ ref: board.ref, scope: { node: "b", generation: 1 }, wait: mintRef("wait", "wb"), target: me, auto: true }),
    ]);
    expect([step(boards, board.ref, "a").wait?.ref.id, step(boards, board.ref, "b").wait?.ref.id]).toEqual(["wa", "wb"]);
  });

  it("步骤结束的时刻跟着结束一起记下（等待按它判截止前是否已发生）", async () => {
    const boards = store();
    const board = await running(boards);
    await boards.report({ ref: board.ref, expectedVersion: boards.get(board.ref).version, nodeId: "a", by: undefined, session: me, note: "做完了", atMs: 1_234, to: "succeeded" });
    expect(step(boards, board.ref).endedAtMs).toBe(1_234);
  });
});

describe("了结步骤的等待（docs/slices/app-wait-ends-step.md）：只有引用、没有接续，等待的终态就是步骤的终态", () => {
  const ends = { ends: true as const };
  it("登记：只写带 ends 的引用；已有等待、有活着的尝试、接续还要接着干的步骤都拒绝", async () => {
    const boards = store();
    const board = await running(boards, [{ id: "a", title: "a", ...NODE, assignee: me }, { id: "b", title: "b", ...NODE, assignee: me }, { id: "c", title: "c", ...NODE, assignee: me }]);
    for (const id of ["b", "c"]) await boards.transition({ ref: board.ref, nodeId: id, to: "running" });
    await boards.armWait({ ref: board.ref, scope: { node: "a", generation: 1 }, wait: mintRef("wait", "w1"), target: me, auto: true, ...ends });
    expect([step(boards, board.ref).wait, step(boards, board.ref).continuation]).toEqual([{ ref: mintRef("wait", "w1"), ends: true }, undefined]);
    await expect(boards.armWait({ ref: board.ref, scope: { node: "a", generation: 1 }, wait: mintRef("wait", "w2"), target: me, auto: true })).rejects.toMatchObject({ code: "WAIT_ALREADY_ARMED" });
    await expect(boards.beginAttempt({ ref: board.ref, expectedVersion: boards.get(board.ref).version, nodeId: "a", attempt: { session: me, requestKey: "k" }, atMs: 1 }))
      .rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    await boards.beginAttempt({ ref: board.ref, expectedVersion: boards.get(board.ref).version, nodeId: "b", attempt: { session: me, requestKey: "k" }, atMs: 1 });
    await expect(boards.armWait({ ref: board.ref, scope: { node: "b", generation: 1 }, wait: mintRef("wait", "w3"), target: me, auto: true, ...ends })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    await boards.armWait({ ref: board.ref, scope: { node: "c", generation: 1 }, wait: mintRef("wait", "w4"), target: me, auto: true });
    await boards.settleWait({ ref: board.ref, nodeId: "c", wait: mintRef("wait", "w4"), outcome: "satisfied", onFailure: "block" });
    await expect(boards.armWait({ ref: board.ref, scope: { node: "c", generation: 1 }, wait: mintRef("wait", "w5"), target: me, auto: true, ...ends })).rejects.toMatchObject({ code: "TASKBOARD_CONTINUATION_CONFLICT" });
    expect([step(boards, board.ref, "b").wait, step(boards, board.ref, "c").continuation?.state]).toEqual([undefined, "eligible"]);
  });

  it("落定：running 的步骤跟着等待结束，结束的时刻是 atMs；取消不动步骤；不在 running 的只清引用", async () => {
    const outcomes = [
      ["satisfied", "block", "succeeded", 7],
      ["failed", "continue", "failed", 7],
      ["failed", "block", "blocked", undefined],
      ["expired", "continue", "failed", 7],
      ["needs-reconciliation", "block", "needs-reconciliation", undefined],
      ["cancelled", "block", "running", undefined],
    ] as const;
    for (const [outcome, onFailure, node, endedAtMs] of outcomes) {
      const boards = store();
      const board = await running(boards);
      const wait = mintRef("wait", "w1");
      await boards.armWait({ ref: board.ref, scope: { node: "a", generation: 1 }, wait, target: me, auto: true, ...ends });
      await boards.settleWait({ ref: board.ref, nodeId: "a", wait, outcome, onFailure, atMs: 7 });
      const a = step(boards, board.ref);
      expect([outcome, onFailure, a.state, a.wait, a.continuation, a.endedAtMs]).toEqual([outcome, onFailure, node, undefined, undefined, endedAtMs]);
    }
    const boards = store();
    const board = await running(boards);
    await boards.armWait({ ref: board.ref, scope: { node: "a", generation: 1 }, wait: mintRef("wait", "w1"), target: me, auto: true, ...ends });
    await boards.transition({ ref: board.ref, nodeId: "a", to: "blocked" });
    await boards.settleWait({ ref: board.ref, nodeId: "a", wait: mintRef("wait", "w1"), outcome: "satisfied", onFailure: "block", atMs: 7 });
    expect([step(boards, board.ref).state, step(boards, board.ref).wait]).toEqual(["blocked", undefined]);
  });

  it("步骤被别人结束时引用跟着清掉；迟到的落定不改图", async () => {
    const boards = store();
    const board = await running(boards);
    const wait = mintRef("wait", "w1");
    await boards.armWait({ ref: board.ref, scope: { node: "a", generation: 1 }, wait, target: me, auto: true, ...ends });
    await boards.report({ ref: board.ref, expectedVersion: boards.get(board.ref).version, nodeId: "a", by: undefined, session: me, note: "作业自己报完了", atMs: 3, to: "succeeded" });
    expect([step(boards, board.ref).state, step(boards, board.ref).wait, step(boards, board.ref).endedAtMs]).toEqual(["succeeded", undefined, 3]);
    const version = boards.get(board.ref).version;
    await boards.settleWait({ ref: board.ref, nodeId: "a", wait, outcome: "failed", onFailure: "continue", atMs: 9 });
    expect([boards.get(board.ref).version, step(boards, board.ref).state]).toEqual([version, "succeeded"]);
  });
});
