import { describe, expect, it } from "vitest";
import { createRuntime, type NodeProposal, type PrologueError, type TaskBoard } from "../src/index.js";
import type { StoredBoardCell, StoredBoardRow } from "../src/orchestration/core/taskboard-contract.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createRunBoard, type RunBoard } from "../src/orchestration/core/taskboard.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { boardOf, memoryRows } from "./support/boards.js";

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
    let n = 0;
    const disk = memoryRows({ fail: (batch) => batch === 1 });
    const boards = createRunBoard(() => `b${String(++n)}`, disk.store);
    const [a, b, c] = await Promise.allSettled([boards.open({ key: "same" }), boards.open({ key: "same" }), boards.open({ key: "same" })]);
    expect(a.status).toBe("rejected");
    if (b.status !== "fulfilled" || c.status !== "fulfilled") throw new Error("Expected the later opens to succeed.");
    expect(b.value.ref.id).toBe(c.value.ref.id);
    expect(boards.refs().map((ref) => ref.id)).toEqual([b.value.ref.id]);
    expect([...disk.rows.keys()]).toEqual([b.value.ref.id]);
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

describe("App 那一面（T2、T3a、T5）", () => {
  it("runtime.boards 上只有 App 的 17 个方法；主流程那 14 个在运行时就不在上面", async () => {
    const runtime = await createRuntime({ app: { appId: "prologue.harness", appVersion: "0.1.0" }, host: createMemoryHost() });
    try {
      expect(Object.keys(runtime.boards).sort()).toEqual([
        "abandon", "add", "assignedTo", "attemptOf", "cancelBoard", "get", "handOver", "open", "page", "reassign", "refs", "remove", "report", "retry",
        "rewire", "subscribe", "transition",
      ]);
      for (const name of ["hydrate", "beginAttempt", "bindAttempt", "settleAttempt", "reserveAttempt", "armWait", "settleWait", "claimContinuation",
        "releaseContinuation", "beginContinuation", "resume", "abandonResume", "unstartedResumes", "assertScope"]) {
        expect(name in runtime.boards, name).toBe(false);
      }
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("每格单独一行（T5）", () => {
  const rowsOf = (rows: ReturnType<typeof memoryRows>["rows"], board: TaskBoard) =>
    [...rows].filter(([, row]) => row.value.kind === "board" ? row.value.id === board.ref.id : row.value.board === board.ref.id).map(([id]) => id).sort();

  it("一次改动是板头加变了的那几格、一次提交；没变的格不写", async () => {
    const disk = memoryRows();
    let n = 0;
    const boards = createRunBoard(() => `b${String(++n)}`, disk.store);
    const board = await boards.open({ key: "k" });
    expect(disk.writes).toEqual([[board.ref.id]]);
    const added = await boards.add({ ref: board.ref, expectedVersion: board.version, nodes: [step("a"), step("b"), step("c")] });
    expect(disk.writes[1]).toEqual([board.ref.id, `${board.ref.id}.1`, `${board.ref.id}.2`, `${board.ref.id}.3`]);
    await boards.report({ ref: board.ref, expectedVersion: added.version, nodeId: "b", by: undefined, note: "b", atMs: 1 });
    expect(disk.writes[2]).toEqual([board.ref.id, `${board.ref.id}.2`]);
    expect(disk.writes).toHaveLength(3);
  });

  it("裁掉的格删它那一行；格的号不复用，后来同名的步骤落在新的一行", async () => {
    const disk = memoryRows();
    let n = 0;
    const boards = createRunBoard(() => `b${String(++n)}`, disk.store);
    const empty = await boards.open({ key: "k", keepFinished: 0 });
    let board = await boards.add({ ref: empty.ref, expectedVersion: empty.version, nodes: [step("a"), step("b")] });
    board = await finish(boards, board, "a");
    expect(board.nodes.map((node) => node.id)).toEqual(["b"]);
    expect(disk.purged).toEqual([`${board.ref.id}.1`]);
    board = await boards.add({ ref: board.ref, expectedVersion: board.version, nodes: [step("a")] });
    expect(rowsOf(disk.rows, board)).toEqual([board.ref.id, `${board.ref.id}.2`, `${board.ref.id}.3`]);
    const reread = createRunBoard(() => "unused", disk.store);
    await reread.hydrate();
    expect(reread.get(board.ref)).toEqual(boards.get(board.ref));
  });

  it("重开读回来是同一张板：同一个键、步骤与顺序、Run 索引；接着改照样只写变了的格", async () => {
    const disk = memoryRows();
    let n = 0;
    const first = createRunBoard(() => `b${String(++n)}`, disk.store);
    let board = await opened(first, [step("p"), step("q")]);
    board = await first.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "p", attempt: { session: one, requestKey: "start:p", run: mintRef("run", "r-1") }, atMs: 1 });
    const second = createRunBoard(() => `c${String(++n)}`, disk.store);
    await second.hydrate();
    expect(second.get(board.ref)).toEqual(board);
    expect(second.attemptOf(mintRef("run", "r-1"))).toMatchObject({ board: board.ref, node: "p", generation: 1 });
    expect((await second.open({ key: "k" })).ref.id).toBe(board.ref.id);
    const writes = disk.writes.length;
    await second.report({ ref: board.ref, expectedVersion: board.version, nodeId: "q", by: undefined, note: "q", atMs: 1 });
    expect(disk.writes.slice(writes)).toEqual([[board.ref.id, `${board.ref.id}.2`]]);
  });

  it("别的形状（整板一行的旧格式，有键没键都一样）读回来时不认、不迁移，那一行删掉", async () => {
    const disk = memoryRows();
    for (const [id, key] of [["old", undefined], ["keyed", "keyed"]] as const) {
      disk.rows.set(id, { at: 1, version: 1, value: { id, version: 3, nodes: [], ...(key === undefined ? {} : { key }) } as unknown as StoredBoardRow });
    }
    const boards = createRunBoard(() => "new", disk.store);
    await boards.hydrate();
    expect(boards.refs()).toEqual([]);
    expect(disk.purged.sort()).toEqual(["keyed", "old"]);
    expect((await boards.open({ key: "keyed" })).ref.id).toBe("new");
    expect([...disk.rows.keys()]).toEqual(["new"]);
  });

  it("板头列着、盘上却没有的格：那张板不读回、不补空格、行原样留着，说出是哪张板缺哪一格；别的板照常，同一个键再开是新板", async () => {
    const disk = memoryRows();
    let n = 0;
    const boards = createRunBoard(() => `b${String(++n)}`, disk.store);
    await opened(boards, [step("a"), step("b")]);
    const good = await boardOf(boards, { key: "good", nodes: [step("g")] });
    disk.rows.delete("b1.1");
    const left = [...disk.rows.keys()].sort();
    const reread = createRunBoard(() => "b9", disk.store);
    const unreadable: unknown[] = [];
    await reread.hydrate((one) => unreadable.push(one));
    expect(unreadable).toEqual([{ board: "b1", cell: 1 }]);
    expect(reread.refs().map((ref) => ref.id)).toEqual([good.ref.id]);
    expect(reread.get(good.ref).nodes.map((node) => node.id)).toEqual(["g"]);
    expect([[...disk.rows.keys()].sort(), disk.purged]).toEqual([left, []]);
    // 坏板的键空着：再开是一张新板，新的板号，和坏板的行不撞。
    const again = await reread.open({ key: "k" });
    expect(again.ref.id).toBe("b9");
    expect(disk.rows.get("b1")?.value).toMatchObject({ kind: "board", id: "b1" });
  });

  it("没有板头认领的格（删到一半留下的）读回时补删，不进任何一张板", async () => {
    const disk = memoryRows();
    const boards = createRunBoard(() => "b1", disk.store);
    const board = await opened(boards, [step("a")]);
    const cell = disk.rows.get("b1.1")!;
    disk.rows.set("b1.9", { at: 1, version: 1, value: { ...(cell.value as StoredBoardCell), cell: 9 } });
    disk.rows.set("gone.1", { at: 1, version: 1, value: { ...(cell.value as StoredBoardCell), board: "gone" } });
    const reread = createRunBoard(() => "unused", disk.store);
    await reread.hydrate();
    expect(reread.get(board.ref)).toEqual(board);
    expect(reread.refs().map((ref) => ref.id)).toEqual(["b1"]);
    expect(disk.purged.sort()).toEqual(["b1.9", "gone.1"]);
  });

  it("续跑记录随那一格落盘：交回孩子之后重开，读得到、放得回去；开过尝试的不再留", async () => {
    const disk = memoryRows();
    let n = 0;
    const first = createRunBoard(() => `b${String(++n)}`, disk.store);
    let board = await opened(first, [step("done", { assignee: two }), step("open")]);
    board = await finish(first, board, "done");
    await first.resume({ ref: board.ref, nodeId: "done", session: one, note: "continue", atMs: 5 });
    await first.resume({ ref: board.ref, nodeId: "open", session: one, note: "continue", atMs: 5 });
    board = await first.beginAttempt({ ref: board.ref, nodeId: "open", attempt: { session: one, requestKey: "start:open" }, atMs: 6 });
    const second = createRunBoard(() => `c${String(++n)}`, disk.store);
    await second.hydrate();
    expect(second.unstartedResumes()).toEqual([{ ref: board.ref, nodeId: "done", generation: 2 }]);
    const back = await second.abandonResume({ ref: board.ref, nodeId: "done", generation: 2, note: "restarted", atMs: 7 });
    expect(back.nodes.find((node) => node.id === "done")).toMatchObject({ state: "succeeded", assignee: two, generation: 2 });
    expect(second.unstartedResumes()).toEqual([]);
    const third = createRunBoard(() => `d${String(++n)}`, disk.store);
    await third.hydrate();
    expect(third.unstartedResumes()).toEqual([]);
  });

  it("续跑交回之后那一步换了代（交接、改派、取消、重试），续跑记录随之删掉：没有可放回的了", async () => {
    const boards = createRunBoard(() => "b1", memoryRows().store);
    let board = await opened(boards, [step("a")]);
    board = await boards.resume({ ref: board.ref, nodeId: "a", session: one, note: "continue", atMs: 1 });
    expect(boards.unstartedResumes()).toEqual([{ ref: board.ref, nodeId: "a", generation: 2 }]);
    await boards.handOver({ ref: board.ref, expectedVersion: board.version, nodeId: "a", from: one, to: two, note: "", atMs: 2 });
    expect(boards.unstartedResumes()).toEqual([]);
  });
});

describe("删板（T5）", () => {
  it("删掉板与它的每一行；键空出来再开是一张新的空板；再删一次照样成功；订阅收到 board-removed", async () => {
    const disk = memoryRows();
    let n = 0;
    const boards = createRunBoard(() => `b${String(++n)}`, disk.store);
    let board = await opened(boards, [step("a"), step("b")]);
    board = await boards.beginAttempt({ ref: board.ref, nodeId: "a", attempt: { session: one, requestKey: "start:a", run: mintRef("run", "r-a") }, atMs: 1 });
    board = await boards.transition({ ref: board.ref, nodeId: "a", to: "running" });
    board = await boards.settleAttempt({ ref: board.ref, nodeId: "a", attemptId: board.nodes[0]!.attempts[0]!.id, state: "settled", atMs: 2 });
    board = await boards.cancelBoard({ ref: board.ref, expectedVersion: board.version });
    const events: string[] = [];
    boards.subscribe((event) => events.push(`${event.type} ${event.board}`));
    await boards.remove(board.ref);
    expect(events).toEqual([`board-removed ${board.ref.id}`]);
    expect((await refused(() => boards.get(board.ref))).code).toBe("TASKBOARD_NOT_FOUND");
    expect(boards.refs()).toEqual([]);
    expect(boards.attemptOf(mintRef("run", "r-a"))).toBeUndefined();
    expect(disk.rows.size).toBe(0);
    await boards.remove(board.ref);
    const again = await boards.open({ key: "k" });
    expect(again.ref.id).not.toBe(board.ref.id);
    expect(again).toMatchObject({ version: 1, nodes: [] });
    const reread = createRunBoard(() => "unused", disk.store);
    await reread.hydrate();
    expect(reread.refs().map((ref) => ref.id)).toEqual([again.ref.id]);
  });

  it("没做完、但没在跑的步骤不挡：板与它的每一行照样删掉", async () => {
    const disk = memoryRows();
    const boards = createRunBoard(() => "b1", disk.store);
    const board = await opened(boards, [step("a"), step("b", { dependsOn: ["a"] })]);
    await boards.transition({ ref: board.ref, nodeId: "a", to: "running" });
    await boards.remove(board.ref);
    expect(boards.refs()).toEqual([]);
    expect(disk.rows.size).toBe(0);
  });

  it("有一跑在跑（开着的尝试）、或那一步结果未知等人裁定的不删：冲突、说出是哪一步，板与盘上一个字节不动；裁定之后删得了", async () => {
    const disk = memoryRows();
    const boards = createRunBoard(() => "b1", disk.store);
    let board = await opened(boards, [step("a"), step("b")]);
    board = await boards.beginAttempt({ ref: board.ref, nodeId: "a", attempt: { session: one, requestKey: "start:a", run: mintRef("run", "r-a") }, atMs: 1 });
    const before = structuredClone([...disk.rows]);
    const running = await refused(() => boards.remove(board.ref));
    expect(running.code).toBe("TASKBOARD_CONFLICT");
    expect(running.message).toContain("a run is still working on a");
    expect(boards.get(board.ref)).toEqual(board);
    expect([...disk.rows]).toEqual(before);
    // 那一跑断了、结果说不清（重启收账就是这样记的）：尝试与那一步都进 needs-reconciliation，等人裁定。
    board = await boards.transition({ ref: board.ref, nodeId: "a", to: "running" });
    board = await boards.settleAttempt({ ref: board.ref, nodeId: "a", attemptId: board.nodes[0]!.attempts[0]!.id, state: "needs-reconciliation",
      reason: { code: "RUN_INTERRUPTED" }, atMs: 2 });
    board = await boards.transition({ ref: board.ref, nodeId: "a", to: "needs-reconciliation" });
    const unknown = await refused(() => boards.remove(board.ref));
    expect(unknown.code).toBe("TASKBOARD_CONFLICT");
    expect(unknown.message).toContain("the outcome on a is not known yet");
    expect(boards.get(board.ref)).toEqual(board);
    expect([...disk.rows].length).toBe(before.length);
    // 裁定过了（那一步挪出 needs-reconciliation），尝试仍记着 needs-reconciliation，也删得了。
    board = await boards.transition({ ref: board.ref, nodeId: "a", to: "failed" });
    expect(board.nodes[0]!.attempts[0]!.state).toBe("needs-reconciliation");
    await boards.remove(board.ref);
    expect(boards.refs()).toEqual([]);
    expect(disk.rows.size).toBe(0);
  });

  it("还挂着等待、或接续正在起跑（claimed）的不删；接续只停在 eligible 的不挡", async () => {
    const boards = store();
    let board = await opened(boards, [step("a")]);
    board = await boards.transition({ ref: board.ref, nodeId: "a", to: "running" });
    const wait = mintRef("wait", "w-1");
    board = await boards.armWait({ ref: board.ref, scope: { node: "a", generation: 1 }, wait, target: one, auto: true });
    board = await boards.transition({ ref: board.ref, nodeId: "a", to: "succeeded" });
    const waiting = await refused(() => boards.remove(board.ref));
    expect(waiting.code).toBe("TASKBOARD_CONFLICT");
    expect(waiting.message).toContain("a still wait(s) or go(es) on from a wait");
    expect(boards.get(board.ref)).toEqual(board);
    board = await boards.settleWait({ ref: board.ref, nodeId: "a", wait, outcome: "satisfied", onFailure: "block" });
    const eligible = board.nodes[0]!.continuation!;
    expect(eligible.state).toBe("eligible");
    board = await boards.claimContinuation({ ref: board.ref, nodeId: "a", continuationId: eligible.ref.id, revision: eligible.revision, claim: { mode: "start" } });
    const claimed = await refused(() => boards.remove(board.ref));
    expect(claimed.code).toBe("TASKBOARD_CONFLICT");
    expect(boards.get(board.ref)).toEqual(board);
    await boards.releaseContinuation({ ref: board.ref, nodeId: "a", continuationId: eligible.ref.id, revision: eligible.revision + 1, to: "eligible" });
    await boards.remove(board.ref);
    expect(boards.refs()).toEqual([]);
  });
});
