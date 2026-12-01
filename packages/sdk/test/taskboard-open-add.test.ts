import { describe, expect, it } from "vitest";
import { createRuntime, type NodeProposal, type PrologueError, type TaskBoard } from "../src/index.js";
import type { StoredBoard } from "../src/orchestration/core/taskboard.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createRunBoard, type RunBoard } from "../src/orchestration/core/taskboard.js";
import { createMemoryHost } from "../src/testing/api/index.js";

/*
 * 一种板（T1）：按键开、整组加、父步骤等底下的步骤、取消带走底下没做完的、整张板不再有终态。
 * 每一条拒绝都断言拒绝本身——码、说了什么、板一个字节不动。
 */

const step = (id: string, extra: Partial<NodeProposal> = {}): NodeProposal => ({ id, title: id, dependsOn: [], onFailure: "block-for-human", ...extra });
const one = mintRef("session", "s-1");
const two = mintRef("session", "s-2");

function store(): RunBoard {
  let n = 0;
  return createRunBoard(() => `b${String(++n)}`);
}

async function refused(run: () => unknown): Promise<PrologueError> {
  try { await run(); } catch (error) { return error as PrologueError; }
  throw new Error("Expected this to be refused.");
}

async function opened(boards: RunBoard, nodes: readonly NodeProposal[]): Promise<TaskBoard> {
  const board = await boards.open({ key: "k" });
  return boards.add({ ref: board.ref, expectedVersion: board.version, nodes });
}

async function finish(boards: RunBoard, board: TaskBoard, id: string): Promise<TaskBoard> {
  await boards.transition({ ref: board.ref, nodeId: id, to: "running" });
  return boards.transition({ ref: board.ref, nodeId: id, to: "succeeded" });
}

const stateOf = (boards: RunBoard, board: TaskBoard, id: string) => boards.get(board.ref).nodes.find((node) => node.id === id);

describe("按键开板", () => {
  it("同一个键同时开两次只长一张；开出来是空的、第 1 版", async () => {
    const boards = store();
    const [a, b] = await Promise.all([boards.open({ key: "same" }), boards.open({ key: "same" })]);
    expect(a.ref.id).toBe(b.ref.id);
    expect(a).toMatchObject({ key: "same", version: 1, nodes: [] });
    expect((await boards.open({ key: "other" })).ref.id).not.toBe(a.ref.id);
  });

  it("同一个键同时开三次、第一次落盘失败：失败的那次报错，另两次只长一张", async () => {
    let puts = 0;
    let n = 0;
    const boards = createRunBoard(() => `b${String(++n)}`, {
      put: async () => { puts += 1; if (puts === 1) throw new Error("disk full"); },
      list: async () => [],
    });
    const [a, b, c] = await Promise.allSettled([boards.open({ key: "same" }), boards.open({ key: "same" }), boards.open({ key: "same" })]);
    expect(a.status).toBe("rejected");
    if (b.status !== "fulfilled" || c.status !== "fulfilled") throw new Error("Expected the later opens to succeed.");
    expect(b.value.ref.id).toBe(c.value.ref.id);
    expect(boards.refs().map((ref) => ref.id)).toEqual([b.value.ref.id]);
  });

  it("没有键的旧板读回来时跳过，不迁移；有键的照常回来", async () => {
    const rows: { value: StoredBoard }[] = [
      { value: { id: "old", version: 3, nodes: [] } },
      { value: { id: "kept", key: "kept", version: 2, nodes: [] } },
    ];
    const boards = createRunBoard(() => "new", { put: async () => undefined, list: async () => rows });
    await boards.hydrate();
    expect((await refused(() => boards.get(mintRef("task-board", "old")))).code).toBe("TASKBOARD_NOT_FOUND");
    expect((await boards.open({ key: "kept" })).ref.id).toBe("kept");
  });
});

describe("整组加步骤", () => {
  it("空组、组内重名、和板上重名、悬空依赖、悬空父步骤、成环、只给一半的来处——整组拒绝，板一个字节不动", async () => {
    const boards = store();
    const board = await opened(boards, [step("a"), step("b", { dependsOn: ["a"] })]);
    const cases: [string, readonly NodeProposal[], RegExp][] = [
      ["empty", [], /at least one step/],
      ["twice in the group", [step("x"), step("x")], /Two steps share the id "x"/],
      ["already on the board", [step("x"), step("a")], /already has a step called "a"/],
      ["dangling dependency", [step("x"), step("y", { dependsOn: ["ghost"] })], /depends on ghost, which this board does not have/],
      ["dangling parent", [step("x"), step("y", { parent: "ghost" })], /sits under "ghost", which this board does not have/],
      ["dependency cycle", [step("x", { dependsOn: ["a", "y"] }), step("y", { dependsOn: ["x"] })], /dependency cycle/],
      ["parent cycle", [step("x", { parent: "y" }), step("y", { parent: "x" })], /would sit under itself/],
      ["half a from", [step("x"), step("y", { from: { board: "elsewhere", node: "" } })], /came from \{ board, node \} without both ids/],
    ];
    for (const [name, nodes, said] of cases) {
      const error = await refused(() => boards.add({ ref: board.ref, expectedVersion: board.version, nodes }));
      expect(error.code, name).toBe("TASKBOARD_PROPOSAL_INVALID");
      expect(error.message, name).toMatch(said);
      expect(boards.get(board.ref), name).toEqual(board);
    }
  });

  it("一组里后面的步骤可以依赖、挂在同一组前面的步骤底下；来处原样记在步骤上", async () => {
    const boards = store();
    const board = await opened(boards, [step("a")]);
    const from = { board: "elsewhere", node: "their-step" };
    const added = await boards.add({
      ref: board.ref,
      expectedVersion: board.version,
      nodes: [step("x", { parent: "a", from }), step("y", { parent: "x", dependsOn: ["x"] })],
    });
    expect(added.version).toBe(board.version + 1);
    expect(added.nodes.map((node) => [node.id, node.parent, node.state])).toEqual([["a", undefined, "ready"], ["x", "a", "ready"], ["y", "x", "not-started"]]);
    expect(added.nodes.find((node) => node.id === "x")?.from).toEqual(from);
    expect(added.nodes.find((node) => node.id === "y")?.from).toBeUndefined();
  });

  it("已经成功的步骤底下不能再加步骤：冲突，板一个字节不动", async () => {
    const boards = store();
    let board = await opened(boards, [step("a")]);
    board = await finish(boards, board, "a");
    const error = await refused(() => boards.add({ ref: board.ref, expectedVersion: board.version, nodes: [step("late", { parent: "a" })] }));
    expect(error.code).toBe("TASKBOARD_CONFLICT");
    expect(error.message).toContain('"a" already succeeded; no step can be added under it');
    expect(boards.get(board.ref)).toEqual(board);
  });

  it("整张板取消之后照样收新步骤（板没有终态）", async () => {
    const boards = store();
    const board = await opened(boards, [step("a")]);
    const cancelled = await boards.cancelBoard({ ref: board.ref, expectedVersion: board.version });
    expect(cancelled.nodes.map((node) => node.state)).toEqual(["cancelled"]);
    const added = await boards.add({ ref: board.ref, expectedVersion: cancelled.version, nodes: [step("again")] });
    expect(added.nodes.map((node) => [node.id, node.state])).toEqual([["a", "cancelled"], ["again", "ready"]]);
  });
});

describe("父步骤等底下的步骤", () => {
  it("底下还有没做完的报不成成功；底下有失败的也报不成；底下都结束且没有失败才成", async () => {
    const boards = store();
    let board = await opened(boards, [step("p"), step("c1", { parent: "p" }), step("c2", { parent: "p" })]);
    await boards.transition({ ref: board.ref, nodeId: "p", to: "running" });
    board = boards.get(board.ref);
    const open = await refused(() => boards.transition({ ref: board.ref, nodeId: "p", to: "succeeded" }));
    expect(open.code).toBe("TASKBOARD_CONFLICT");
    expect(open.message).toContain('"p" still has unfinished steps under it (c1, c2)');
    expect(boards.get(board.ref)).toEqual(board);

    await finish(boards, board, "c1");
    await boards.transition({ ref: board.ref, nodeId: "c2", to: "running" });
    board = await boards.transition({ ref: board.ref, nodeId: "c2", to: "failed" });
    const failed = await refused(() => boards.transition({ ref: board.ref, nodeId: "p", to: "succeeded" }));
    expect(failed.code).toBe("TASKBOARD_CONFLICT");
    expect(failed.message).toContain('A step under "p" failed (c2)');
    expect(boards.get(board.ref)).toEqual(board);

    // The failed child is retried on a new generation and succeeds; now the parent can.
    await boards.retry({ ref: board.ref, expectedVersion: boards.get(board.ref).version, nodeId: "c2", note: "try again", atMs: 3 });
    board = await finish(boards, boards.get(board.ref), "c2");
    board = await boards.transition({ ref: board.ref, nodeId: "p", to: "succeeded" });
    expect(stateOf(boards, board, "p")?.state).toBe("succeeded");
  });

  it("取消一步，它底下没做完的步骤一起取消、各自换一代；已经做完的不动", async () => {
    const boards = store();
    let board = await opened(boards, [
      step("p"),
      step("done", { parent: "p" }),
      step("open", { parent: "p" }),
      step("deep", { parent: "open" }),
      step("beside"),
    ]);
    board = await finish(boards, board, "done");
    const before = boards.get(board.ref);
    board = await boards.transition({ ref: board.ref, nodeId: "p", to: "cancelled" });
    const gen = (id: string) => before.nodes.find((node) => node.id === id)?.generation ?? 0;
    expect(board.nodes.map((node) => [node.id, node.state])).toEqual([
      ["p", "cancelled"], ["done", "succeeded"], ["open", "cancelled"], ["deep", "cancelled"], ["beside", "ready"],
    ]);
    for (const id of ["open", "deep"]) expect(stateOf(boards, board, id)?.generation, id).toBe(gen(id) + 1);
    expect(stateOf(boards, board, "done")?.generation).toBe(gen("done"));
  });

  it("失败连带取消的那一步，也带走它底下没做完的", async () => {
    const boards = store();
    let board = await opened(boards, [
      step("first", { onFailure: "cancel-dependents" }),
      step("then", { dependsOn: ["first"] }),
      step("under", { parent: "then" }),
    ]);
    await boards.transition({ ref: board.ref, nodeId: "first", to: "running" });
    board = await boards.transition({ ref: board.ref, nodeId: "first", to: "failed" });
    expect(board.nodes.map((node) => [node.id, node.state])).toEqual([["first", "failed"], ["then", "cancelled"], ["under", "cancelled"]]);
  });
});

describe("尝试与报进展", () => {
  it("依赖没满足的步骤开不了尝试：冲突，板一个字节不动", async () => {
    const boards = store();
    const board = await opened(boards, [step("a"), step("b", { dependsOn: ["a"] })]);
    const error = await refused(() => boards.beginAttempt({ ref: board.ref, nodeId: "b", attempt: { session: one, requestKey: "start:b" }, atMs: 1 }));
    expect(error.code).toBe("TASKBOARD_CONFLICT");
    expect(error.message).toContain('still depends on a; it cannot start');
    expect(boards.get(board.ref)).toEqual(board);
  });

  it("App 自己报进展，谁名下的步骤都报得上，记作 App 报的；别的会话报别人名下的照样拒绝", async () => {
    const boards = store();
    const board = await opened(boards, [step("mine", { assignee: one })]);
    const denied = await refused(() => boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "mine", by: undefined, session: two, note: "not yours", atMs: 1 }));
    expect(denied.code).toBe("TASKBOARD_NOT_ASSIGNED");
    expect(boards.get(board.ref)).toEqual(board);
    const reported = await boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "mine", by: undefined, app: true, note: "from the app", atMs: 2 });
    expect(reported.nodes[0]?.reports).toEqual([expect.objectContaining({ note: "from the app", app: true, atMs: 2 })]);
  });
});

describe("App 那一面（T2）", () => {
  it("runtime.boards 上只有 App 的 16 个方法；主流程那 13 个在运行时就不在上面", async () => {
    const runtime = await createRuntime({ app: { appId: "prologue.harness", appVersion: "0.1.0" }, host: createMemoryHost() });
    try {
      expect(Object.keys(runtime.boards).sort()).toEqual([
        "abandon", "add", "assignedTo", "attemptOf", "cancelBoard", "get", "handOver", "open", "page", "reassign", "refs", "report", "retry", "rewire", "subscribe", "transition",
      ]);
      for (const name of ["hydrate", "beginAttempt", "bindAttempt", "settleAttempt", "reserveAttempt", "armWait", "settleWait", "claimContinuation",
        "releaseContinuation", "beginContinuation", "resume", "abandonResume", "assertScope"]) {
        expect(name in runtime.boards, name).toBe(false);
      }
    } finally {
      await runtime.shutdown();
    }
  });
});
