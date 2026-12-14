import { expect, it } from "vitest";
import { createRuntime, type PrologueHost } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { runBoardOf } from "../src/composition/core/runtime-handle.js";
import { boardOf } from "./support/boards.js";

const app = { appId: "studio.subtitles", appVersion: "1.0.0" };
const rt = (host: PrologueHost = createMemoryHost()) => createRuntime({ app, host, preset: "local-agent" });
const node = (id: string) => ({ id, title: id, dependsOn: [], onFailure: "block-for-human" as const });

it("纯会话交接只移动未读输入与开放目标，保留原文、输入键和携带方式，源只读，竞态重送只认一条链", async () => {
  const runtime = await rt();
  const a = await runtime.sessions.create();
  const other = await runtime.sessions.open(a.ref);
  const goal = await a.setObjective({ description: "   deliver everything   ", conditions: [{ kind: "verifier", verifierId: "done" }] });
  const text = "untouched ".repeat(700) + "explicit end";
  const first = await a.queueInput({ key: "view", text });
  const gone = await a.queueInput({ text: "drop this" });
  await a.withdrawQueuedInput(gone.inputId);
  const queue = await a.inputQueue();
  const req = { from: a.ref, idempotencyKey: "same" };
  const [one, two] = await Promise.all([runtime.handoffSession(req), runtime.handoffSession(req)]);
  expect(one.replayed).toBe(false);
  expect(two).toEqual({ ...one, replayed: true });
  expect(a.state).toBe("archived");
  expect(other?.state).toBe("archived");
  await expect(a.restore()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
  await expect(other!.queueInput({ text: "too late" })).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
  await expect(runtime.handoffSession({ ...req, idempotencyKey: "different" })).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
  const b = (await runtime.sessions.open(one.sessionSuccessor))!;
  expect((await b.inputQueue()).queued).toEqual(queue.queued);
  expect(await b.queueInput({ key: "view", text })).toEqual({ ...first, replayed: true });
  expect(await b.objective()).toEqual(goal);
  const second = await runtime.handoffSession({ from: b.ref, idempotencyKey: "same" });
  expect(second.handoffChain).toEqual([a.ref, b.ref, second.sessionSuccessor]);
  expect(await runtime.handoffSession(req)).toEqual(two);
  await runtime.shutdown();
});

it("只转所选板本人的未完成格，去重并冻结输入，旧代失效", async () => {
  const runtime = await rt();
  const a = await runtime.sessions.create(), b = await runtime.sessions.create();
  const first = await boardOf(runtime.boards, { nodes: [{ ...node("mine"), assignee: a.ref }, { ...node("other"), assignee: b.ref }, node("neutral"), { ...node("done"), assignee: a.ref }] });
  const second = await boardOf(runtime.boards, { nodes: [{ ...node("x"), assignee: a.ref }] });
  for (const to of ["running", "succeeded"] as const) {
    await runtime.boards.report({ ref: first.ref, expectedVersion: runtime.boards.get(first.ref).version, nodeId: "done",
      by: undefined, app: true, note: to, atMs: 1, to });
  }
  const before = runtime.boards.get(first.ref);
  const selected = [first.ref, first.ref];
  const task = runtime.handoffSession({ from: a.ref, boards: selected, idempotencyKey: "specific" });
  selected.splice(0, 2, second.ref);
  const { sessionSuccessor } = await task;
  const next = runtime.boards.get(first.ref);
  expect(next.nodes[0]).toMatchObject({ assignee: sessionSuccessor, generation: before.nodes[0]!.generation + 1 });
  expect(next.nodes.slice(1)).toEqual(before.nodes.slice(1));
  expect(runtime.boards.get(second.ref)).toEqual(second);
  expect(() => runBoardOf(runtime).assertScope(first.ref, { node: "mine", generation: before.nodes[0]!.generation })).toThrow();
  await expect(runtime.handoffSession({ from: a.ref, boards: "assigned", idempotencyKey: "specific" }))
    .rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
  expect(runtime.boards).not.toHaveProperty("transferSession");
  await runtime.shutdown();
});

it("未起跑的续跑阻止交接，包括不点名板及原负责会话", async () => {
  const runtime = await rt();
  const a = await runtime.sessions.create(), b = await runtime.sessions.create();
  const board = await boardOf(runtime.boards, { nodes: [{ ...node("work"), assignee: a.ref }] });
  const internal = runBoardOf(runtime);
  await internal.resume({ ref: board.ref, nodeId: "work", session: b.ref, note: "continue", atMs: 3 });
  for (const from of [a.ref, b.ref]) {
    await expect(runtime.handoffSession({ from, idempotencyKey: "blocked" })).rejects.toMatchObject({ code: "SESSION_HANDOFF_BUSY" });
  }
  expect((await runtime.sessions.open(a.ref))?.state).toBe("active");
  await runtime.shutdown();
});
it("别人给我的格挂了只结束步骤的等待，仍挡住交接。归档源不能再建等待", async () => {
  const runtime = await rt();
  const a = await runtime.sessions.create(), b = await runtime.sessions.create();
  const c = await runtime.sessions.create();
  const board = await boardOf(runtime.boards, { nodes: [
    { ...node("owned"), assignee: a.ref }, { ...node("waited"), assignee: c.ref },
  ] });
  for (const nodeId of ["owned", "waited"]) {
    await runtime.boards.report({ ref: board.ref, expectedVersion: runtime.boards.get(board.ref).version, nodeId, by: undefined, app: true,
      note: "start", atMs: 1, to: "running" });
  }
  const arm = (session: typeof a.ref) => runtime.waits.arm({ session, reason: "pending result", by: "app",
    arrangement: { scope: { kind: "board-step" as const, board: board.ref.id, node: "owned", generation: 1 }, mode: "all", until: "success",
      onFailure: "block", onEarlyContinue: "keep", on: [{ kind: "node", board: board.ref.id, node: "waited" }],
      autoContinue: false, afterwards: "end-step" },
  });
  const { wait } = await arm(b.ref);
  expect(runtime.boards.get(board.ref).nodes[0]!.state).toBe("running");
  await expect(runtime.handoffSession({ from: a.ref, boards: "assigned", idempotencyKey: "key" }))
    .rejects.toMatchObject({ code: "SESSION_HANDOFF_BUSY" });
  expect(runtime.waits.get(wait.ref.id)?.state).toBe("waiting");
  const other = await runtime.sessions.create();
  await runtime.handoffSession({ from: other.ref, idempotencyKey: "plain" });
  await expect(arm(other.ref)).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
  await runtime.shutdown();
});
