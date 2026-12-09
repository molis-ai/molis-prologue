import { describe, expect, it } from "vitest";
import { DEFAULT_BOARD_LIMITS, type NodeProposal } from "../src/orchestration/core/index.js";
import type { PrologueError } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { boardOf } from "./support/boards.js";
import { createRunBoard } from "../src/orchestration/core/taskboard.js";

const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };
const session = (id: string) => mintRef("session", id);
const run = (id: string) => mintRef("run", id);

function store() {
  let n = 0;
  return createRunBoard(() => `id${String(++n)}`);
}

async function standing(boards: ReturnType<typeof store>, nodes: readonly NodeProposal[] = [{ id: "a", title: "a", ...NODE }]) {
  return boardOf(boards, { keepFinished: 10, nodes });
}

describe("节点的执行代次：只在权威换手时加一（P2b）", () => {
  it("新节点第 1 代；交接、改派、取消、重试各加一；报进展、改状态（非取消）、开尝试不加", async () => {
    const boards = store();
    const me = session("s-1");
    const other = session("s-2");
    let board = await standing(boards, [
      { id: "a", title: "a", ...NODE, assignee: me },
      { id: "b", title: "b", ...NODE },
      { id: "c", title: "c", ...NODE },
    ]);
    const gen = (id: string) => boards.get(board.ref).nodes.find((one) => one.id === id)?.generation;
    expect(["a", "b", "c"].map(gen)).toEqual([1, 1, 1]);

    board = await boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "a", by: undefined, session: me, note: "开工", atMs: 1, to: "running" });
    board = await boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a", attempt: { session: me, requestKey: "k1" }, atMs: 2 });
    expect(gen("a")).toBe(1);

    board = await boards.handOver({ ref: board.ref, expectedVersion: board.version, nodeId: "a", from: me, to: other, note: "交给 s-2", atMs: 3 });
    expect(gen("a")).toBe(2);

    board = await boards.reassign({ ref: board.ref, expectedVersion: board.version, nodeId: "b", assignee: other });
    expect(gen("b")).toBe(2);

    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "c", to: "cancelled" });
    expect(gen("c")).toBe(2);

    // 失败后重试：+1，回到可开工，前一次尝试还在。
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "b", to: "running" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "b", to: "failed" });
    board = await boards.retry({ ref: board.ref, expectedVersion: board.version, nodeId: "b", note: "换个办法再来", atMs: 4 });
    const b = boards.get(board.ref).nodes.find((one) => one.id === "b");
    expect(b?.generation).toBe(3);
    expect(b?.state).toBe("ready");
    expect(b?.reports.at(-1)?.note).toBe("换个办法再来");
  });

  it("取消整张图：每个未结束的节点代次加一，已经结束的不改写也不加", async () => {
    const boards = store();
    let board = await standing(boards, [{ id: "done", title: "done", ...NODE }, { id: "open", title: "open", ...NODE }]);
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "done", to: "running" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "done", to: "succeeded" });
    board = await boards.cancelBoard({ ref: board.ref, expectedVersion: board.version });
    const byId = new Map(board.nodes.map((one) => [one.id, one]));
    expect(byId.get("done")).toMatchObject({ state: "succeeded", generation: 1 });
    expect(byId.get("open")).toMatchObject({ state: "cancelled", generation: 2 });
  });

  it("连带取消（cancel-dependents）的后继也算被取消：代次加一", async () => {
    const boards = store();
    let board = await standing(boards, [
      { id: "root", title: "root", dependsOn: [], onFailure: "cancel-dependents" },
      { id: "next", title: "next", dependsOn: ["root"], onFailure: "cancel-dependents" },
    ]);
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "root", to: "running" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "root", to: "failed" });
    expect(board.nodes.find((one) => one.id === "next")).toMatchObject({ state: "cancelled", generation: 2 });
  });

  it("代次对不上就一个字节不动：旧持有者的报告、加节点、改派、交接、转换都被拒", async () => {
    const boards = store();
    const me = session("s-1");
    const other = session("s-2");
    let board = await standing(boards, [{ id: "mine", title: "mine", ...NODE, assignee: me }, { id: "x", title: "x", ...NODE }]);
    const stale = { node: "mine", generation: 1 };
    board = await boards.handOver({ ref: board.ref, expectedVersion: board.version, nodeId: "mine", from: me, to: other, note: "换人", atMs: 1 });
    const before = boards.get(board.ref);
    const v = before.version;
    const rejected = { code: "TASKBOARD_STALE_GENERATION" };
    await expect(boards.report({ ref: board.ref, expectedVersion: v, nodeId: "x", by: undefined, note: "旧的我还在写", atMs: 2, scope: stale })).rejects.toMatchObject(rejected);
    await expect(boards.add({ ref: board.ref, expectedVersion: v, nodes: [{ id: "n", title: "n", ...NODE }], scope: stale })).rejects.toMatchObject(rejected);
    await expect(boards.reassign({ ref: board.ref, expectedVersion: v, nodeId: "x", assignee: me, scope: stale })).rejects.toMatchObject(rejected);
    await expect(boards.rewire({ ref: board.ref, expectedVersion: v, nodeId: "x", dependsOn: [], scope: stale })).rejects.toMatchObject(rejected);
    await expect(boards.transition({ ref: board.ref, expectedVersion: v, nodeId: "x", to: "cancelled", scope: stale })).rejects.toMatchObject(rejected);
    await expect(boards.handOver({ ref: board.ref, expectedVersion: v, nodeId: "x", from: undefined, to: me, note: "x", atMs: 3, scope: stale })).rejects.toMatchObject(rejected);
    expect(boards.get(board.ref)).toEqual(before);
    // 位置对的照常：持有新代次的可以报它持着的那一步。
    const current = { node: "mine", generation: 2 };
    const ok = await boards.report({ ref: board.ref, expectedVersion: v, nodeId: "mine", by: undefined, session: other, note: "新持有者", atMs: 4, scope: current });
    expect(ok.version).toBe(v + 1);
    // 绑定的节点不存在：同样是过期的位置。
    await expect(boards.report({ ref: board.ref, expectedVersion: ok.version, nodeId: "x", by: undefined, note: "?", atMs: 5, scope: { node: "gone", generation: 1 } })).rejects.toMatchObject(rejected);
  });

  it("重试只对没做成的节点（失败、卡住、取消）；结果未知、成功、没开工的不能重试；说明可空、超长截断", async () => {
    const boards = store();
    let board = await standing(boards, [{ id: "a", title: "a", ...NODE }, { id: "b", title: "b", ...NODE }, { id: "c", title: "c", ...NODE }, { id: "d", title: "d", ...NODE }]);
    // 没开工的、结果未知的：不重试（结果未知的先核对，底线 #3）。
    await expect(boards.retry({ ref: board.ref, expectedVersion: board.version, nodeId: "a", note: "x", atMs: 1 })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "a", to: "running" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "a", to: "needs-reconciliation" });
    await expect(boards.retry({ ref: board.ref, expectedVersion: board.version, nodeId: "a", note: "x", atMs: 1 })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "a", to: "failed", atMs: 5 });
    expect(board.nodes.find((one) => one.id === "a")?.endedAtMs).toBe(5);
    // 空说明照收；超长的截断、以 … 收尾。
    const blank = await boards.retry({ ref: board.ref, expectedVersion: board.version, nodeId: "a", note: "", atMs: 1 });
    const a = blank.nodes.find((one) => one.id === "a");
    expect(a).toMatchObject({ state: "ready", generation: 2 });
    // 回到没开工就没有结束时刻。
    expect(a?.endedAtMs).toBeUndefined();
    expect(a?.reports.at(-1)?.note).toBe("");
    // 卡住等人的、被取消的也能重来：代次加一。
    board = await boards.transition({ ref: blank.ref, expectedVersion: blank.version, nodeId: "b", to: "running" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "b", to: "blocked" });
    const long = "x".repeat(DEFAULT_BOARD_LIMITS.maxReportChars + 10);
    board = await boards.retry({ ref: board.ref, expectedVersion: board.version, nodeId: "b", note: long, atMs: 2, human: { kind: "human", id: "u-1" } });
    const b = board.nodes.find((one) => one.id === "b");
    expect(b).toMatchObject({ state: "ready", generation: 2 });
    expect(b?.reports.at(-1)?.note).toHaveLength(DEFAULT_BOARD_LIMITS.maxReportChars);
    expect(b?.reports.at(-1)?.note.endsWith("…")).toBe(true);
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "c", to: "cancelled" });
    board = await boards.retry({ ref: board.ref, expectedVersion: board.version, nodeId: "c", note: "重来", atMs: 3 });
    expect(board.nodes.find((one) => one.id === "c")).toMatchObject({ state: "ready", generation: 3 });
    // 成功的不重来。
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "d", to: "running" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "d", to: "succeeded" });
    await expect(boards.retry({ ref: board.ref, expectedVersion: board.version, nodeId: "d", note: "x", atMs: 4 })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
  });

  it("卡住等人、被取消的节点能换依赖、换负责人；在跑的、待核对的、已成功的仍不行", async () => {
    const boards = store();
    let board = await standing(boards, [
      { id: "dep", title: "dep", ...NODE },
      { id: "stuck", title: "stuck", ...NODE },
      { id: "gone", title: "gone", ...NODE },
      { id: "busy", title: "busy", ...NODE },
    ]);
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "stuck", to: "running" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "stuck", to: "blocked" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "gone", to: "cancelled", atMs: 3 });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "busy", to: "running" });
    // 换依赖：卡住的回到没开工重新算（依赖还没成就是 not-started），代次加一。
    board = await boards.rewire({ ref: board.ref, expectedVersion: board.version, nodeId: "stuck", dependsOn: ["dep"] });
    expect(board.nodes.find((one) => one.id === "stuck")).toMatchObject({ state: "not-started", generation: 2, dependsOn: ["dep"] });
    board = await boards.rewire({ ref: board.ref, expectedVersion: board.version, nodeId: "gone", dependsOn: [] });
    const gone = board.nodes.find((one) => one.id === "gone");
    expect(gone).toMatchObject({ state: "ready", generation: 3 });
    expect(gone?.endedAtMs).toBeUndefined();
    // 换负责人：被取消的状态不动、代次加一。
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "gone", to: "cancelled" });
    board = await boards.reassign({ ref: board.ref, expectedVersion: board.version, nodeId: "gone", assignee: session("s-2") });
    expect(board.nodes.find((one) => one.id === "gone")).toMatchObject({ state: "cancelled", generation: 5, assignee: session("s-2") });
    // 在跑的：不换依赖、不换负责人（换手走 handOver）。
    await expect(boards.rewire({ ref: board.ref, expectedVersion: board.version, nodeId: "busy", dependsOn: [] })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    await expect(boards.reassign({ ref: board.ref, expectedVersion: board.version, nodeId: "busy", assignee: session("s-2") })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "busy", to: "needs-reconciliation" });
    await expect(boards.rewire({ ref: board.ref, expectedVersion: board.version, nodeId: "busy", dependsOn: [] })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    await expect(boards.reassign({ ref: board.ref, expectedVersion: board.version, nodeId: "busy", assignee: session("s-2") })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    expect(boards.get(board.ref)).toEqual(board);
  });

  it("截断不劈开代理对：截断点落在一个字的两半之间就往前退一位", async () => {
    let n = 0;
    const boards = createRunBoard(() => `s${String(++n)}`, undefined, { maxReportChars: 5 });
    const board = await standing(boards);
    const held = await boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "a", by: undefined, note: "abc😀😀", atMs: 1 });
    const note = held.nodes[0]?.reports[0]?.note;
    expect(note).toBe("abc…");
    expect(note?.isWellFormed()).toBe(true);
    // 落在两个字之间就不退。
    const next = await boards.report({ ref: board.ref, expectedVersion: held.version, nodeId: "a", by: undefined, note: "ab😀cd", atMs: 2 });
    expect(next.nodes[0]?.reports[1]?.note).toBe("ab😀…");
  });

  it("卡住的节点重来之后，原来那一跑的迟到写被拒（代次换了）", async () => {
    const boards = store();
    let board = await standing(boards);
    board = await boards.beginAttempt({ ref: board.ref, nodeId: "a", attempt: { session: session("s"), requestKey: "k" }, atMs: 1 });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "a", to: "running" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "a", to: "blocked" });
    board = await boards.retry({ ref: board.ref, expectedVersion: board.version, nodeId: "a", note: "人看过了", atMs: 2 });
    await expect(boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "a", by: undefined, note: "迟到", atMs: 3, scope: { node: "a", generation: 1 } }))
      .rejects.toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
    expect(boards.get(board.ref)).toEqual(board);
  });

  it("重试时依赖还没满足：回到没开工，不是可开工", async () => {
    const boards = store();
    let board = await standing(boards, [
      { id: "base", title: "base", dependsOn: [], onFailure: "fail-dependents" },
      { id: "top", title: "top", dependsOn: ["base"], onFailure: "fail-dependents" },
    ]);
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "base", to: "running" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "base", to: "failed" });
    expect(board.nodes.find((one) => one.id === "top")?.state).toBe("failed");
    // top 是被连带失败的；它的依赖 base 还是 failed，重试后只能回到没开工。
    board = await boards.retry({ ref: board.ref, expectedVersion: board.version, nodeId: "top", note: "先别急", atMs: 1 });
    expect(board.nodes.find((one) => one.id === "top")?.state).toBe("not-started");
  });
});

describe("新的节点状态与转换：waiting、needs-reconciliation", () => {
  it("running → waiting → running；waiting → blocked / cancelled；running → needs-reconciliation → ready / failed / cancelled", async () => {
    const boards = store();
    let board = await standing(boards, [{ id: "a", title: "a", ...NODE }, { id: "b", title: "b", ...NODE }, { id: "c", title: "c", ...NODE }]);
    const go = async (nodeId: string, to: Parameters<typeof boards.transition>[0]["to"]) => {
      board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId, to });
    };
    await go("a", "running"); await go("a", "waiting"); await go("a", "running"); await go("a", "waiting"); await go("a", "blocked");
    expect(board.nodes.find((one) => one.id === "a")?.state).toBe("blocked");
    await go("b", "running"); await go("b", "needs-reconciliation"); await go("b", "ready");
    expect(board.nodes.find((one) => one.id === "b")?.state).toBe("ready");
    await go("c", "running"); await go("c", "waiting");
    await expect(boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "c", to: "succeeded" })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    await expect(boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "c", to: "failed" })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    await go("c", "cancelled");
  });

  it("没开工的节点不能直接进 waiting 或 needs-reconciliation；它们也不是终态", async () => {
    const boards = store();
    let board = await standing(boards);
    for (const to of ["waiting", "needs-reconciliation"] as const) {
      await expect(boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "a", to })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    }
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "a", to: "running" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "a", to: "waiting" });
    expect(board.nodes.find((one) => one.id === "a")?.state).toBe("waiting");
  });
});

describe("执行尝试与 Run → 尝试索引", () => {
  async function held() {
    const boards = store();
    const me = session("s-1");
    const board = await standing(boards, [{ id: "a", title: "a", ...NODE, assignee: me }]);
    return { boards, me, board };
  }

  it("开尝试（dispatching）→ 绑 Run（running）→ 收场（settled）；attemptOf 找得到，带代次", async () => {
    const { boards, me, board } = await held();
    let b = await boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a",
      attempt: { session: me, requestKey: "dispatch-1", origin: { session: session("p"), run: run("r-parent") }, reservation: "res-1" }, atMs: 10 });
    const attempt = b.nodes[0]?.attempts[0];
    expect(attempt).toMatchObject({ state: "dispatching", generation: 1, requestKey: "dispatch-1", reservation: "res-1", startedAtMs: 10 });
    expect(boards.attemptOf(run("r-1"))).toBeUndefined();
    b = await boards.bindAttempt({ ref: b.ref, expectedVersion: b.version, nodeId: "a", attemptId: attempt?.id as string, run: run("r-1") });
    expect(b.nodes[0]?.attempts[0]).toMatchObject({ state: "running", run: { id: "r-1" } });
    expect(boards.attemptOf(run("r-1"))).toMatchObject({ node: "a", attempt: attempt?.id, generation: 1, board: { id: b.ref.id } });
    b = await boards.settleAttempt({ ref: b.ref, expectedVersion: b.version, nodeId: "a", attemptId: attempt?.id as string, state: "settled", atMs: 20 });
    expect(b.nodes[0]?.attempts[0]).toMatchObject({ state: "settled", settledAtMs: 20 });
    // Run 索引在尝试收场后仍然在。
    expect(boards.attemptOf(run("r-1"))?.node).toBe("a");
  });

  it("同一个请求键同一个会话再来一次回原来那次（版本不动）；换了会话是冲突", async () => {
    const { boards, me, board } = await held();
    const first = await boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a", attempt: { session: me, requestKey: "k" }, atMs: 1 });
    const again = await boards.beginAttempt({ ref: first.ref, expectedVersion: first.version, nodeId: "a", attempt: { session: me, requestKey: "k" }, atMs: 2 });
    expect(again.version).toBe(first.version);
    expect(again.nodes[0]?.attempts).toHaveLength(1);
    await expect(boards.beginAttempt({ ref: first.ref, expectedVersion: first.version, nodeId: "a", attempt: { session: session("s-9"), requestKey: "k" }, atMs: 3 }))
      .rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
  });

  it("别的会话不能给写着别人名字的节点开尝试；另一个会话还有活着的尝试时也不行；终态节点不收", async () => {
    const boards = store();
    const me = session("s-1");
    const other = session("s-2");
    let board = await standing(boards, [{ id: "mine", title: "mine", ...NODE, assignee: me }, { id: "free", title: "free", ...NODE }]);
    await expect(boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "mine", attempt: { session: other, requestKey: "k" }, atMs: 1 }))
      .rejects.toMatchObject({ code: "TASKBOARD_NOT_ASSIGNED" });
    board = await boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "free", attempt: { session: me, requestKey: "k1" }, atMs: 1 });
    await expect(boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "free", attempt: { session: other, requestKey: "k2" }, atMs: 2 }))
      .rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    const attemptId = board.nodes.find((one) => one.id === "free")?.attempts[0]?.id as string;
    board = await boards.settleAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "free", attemptId, state: "settled", atMs: 3 });
    // 前一个收场了，另一个会话可以接着开。
    board = await boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "free", attempt: { session: other, requestKey: "k2" }, atMs: 4 });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "mine", to: "cancelled" });
    await expect(boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "mine", attempt: { session: me, requestKey: "k3" }, atMs: 5 }))
      .rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
  });

  it("带位置开尝试：代次不对被拒；同一个 Run 不能是两次尝试", async () => {
    const { boards, me, board } = await held();
    await expect(boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a", scope: { node: "a", generation: 7 }, attempt: { session: me, requestKey: "k" }, atMs: 1 }))
      .rejects.toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
    const one = await boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a", attempt: { session: me, run: run("r-1"), requestKey: "k1" }, atMs: 1 });
    expect(one.nodes[0]?.attempts[0]?.state).toBe("running");
    await expect(boards.beginAttempt({ ref: one.ref, expectedVersion: one.version, nodeId: "a", attempt: { session: me, run: run("r-1"), requestKey: "k2" }, atMs: 2 }))
      .rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
  });

  it("同一个 Run 一次只持一步（T3）：尝试还活着时开别处的被拒；收场之后接得了下一步，attemptOf 指向最新那次", async () => {
    const boards = store();
    const me = session("s-1");
    let b = await standing(boards, [{ id: "a", title: "a", ...NODE, assignee: me }, { id: "b", title: "b", ...NODE, assignee: me }]);
    b = await boards.beginAttempt({ ref: b.ref, nodeId: "a", attempt: { session: me, run: run("r-1"), requestKey: "k1" }, atMs: 1 });
    const first = b.nodes[0]!.attempts[0]!.id;
    const opened = await boards.beginAttempt({ ref: b.ref, nodeId: "b", attempt: { session: me, requestKey: "k2" }, atMs: 2 });
    const pending = opened.nodes[1]!.attempts[0]!.id;
    await expect(boards.bindAttempt({ ref: b.ref, nodeId: "b", attemptId: pending, run: run("r-1") }))
      .rejects.toMatchObject({ code: "TASKBOARD_CONFLICT", message: expect.stringContaining("one step at a time") });
    await expect(boards.beginAttempt({ ref: b.ref, nodeId: "b", attempt: { session: me, run: run("r-1"), requestKey: "k3" }, atMs: 3 }))
      .rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    expect(boards.get(b.ref)).toEqual(opened);
    await boards.settleAttempt({ ref: b.ref, nodeId: "a", attemptId: first, state: "settled", atMs: 4 });
    b = await boards.bindAttempt({ ref: b.ref, nodeId: "b", attemptId: pending, run: run("r-1") });
    expect(b.nodes[1]?.attempts[0]).toMatchObject({ state: "running", run: { id: "r-1" } });
    expect(boards.attemptOf(run("r-1"))).toMatchObject({ node: "b", attempt: pending });
  });

  it("绑定与收场的状态规则：只有 dispatching 能绑；已收场的不能再变；同状态重复回原样", async () => {
    const { boards, me, board } = await held();
    let b = await boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a", attempt: { session: me, requestKey: "k" }, atMs: 1 });
    const id = b.nodes[0]?.attempts[0]?.id as string;
    b = await boards.bindAttempt({ ref: b.ref, expectedVersion: b.version, nodeId: "a", attemptId: id, run: run("r-1") });
    const same = await boards.bindAttempt({ ref: b.ref, expectedVersion: b.version, nodeId: "a", attemptId: id, run: run("r-1") });
    expect(same.version).toBe(b.version);
    await expect(boards.bindAttempt({ ref: b.ref, expectedVersion: b.version, nodeId: "a", attemptId: id, run: run("r-2") })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    b = await boards.settleAttempt({ ref: b.ref, expectedVersion: b.version, nodeId: "a", attemptId: id, state: "needs-reconciliation", reason: { code: "RUN_INTERRUPTED" }, atMs: 2 });
    expect(b.nodes[0]?.attempts[0]).toMatchObject({ state: "needs-reconciliation", reason: { code: "RUN_INTERRUPTED" } });
    const replay = await boards.settleAttempt({ ref: b.ref, expectedVersion: b.version, nodeId: "a", attemptId: id, state: "needs-reconciliation", atMs: 3 });
    expect(replay.version).toBe(b.version);
    await expect(boards.settleAttempt({ ref: b.ref, expectedVersion: b.version, nodeId: "a", attemptId: id, state: "settled", atMs: 4 })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    await expect(boards.bindAttempt({ ref: b.ref, expectedVersion: b.version, nodeId: "a", attemptId: "nope", run: run("r-3") })).rejects.toMatchObject({ code: "TASKBOARD_NOT_FOUND" });
  });

  it("尝试有界：保留第一次加最近的几次；被裁掉的尝试，Run 索引仍然找得到", async () => {
    const boards = store();
    const me = session("s-1");
    let board = await standing(boards, [{ id: "a", title: "a", ...NODE }]);
    const limits = { ...DEFAULT_BOARD_LIMITS, maxAttemptsPerNode: 3 };
    for (let at = 1; at <= 6; at += 1) {
      board = await boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a", limits,
        attempt: { session: me, run: run(`r-${String(at)}`), requestKey: `k${String(at)}` }, atMs: at });
      const latest = board.nodes[0]?.attempts.at(-1)?.id as string;
      board = await boards.settleAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a", attemptId: latest, state: "settled", atMs: at });
    }
    const keys = boards.get(board.ref).nodes[0]?.attempts.map((one) => one.requestKey);
    expect(keys).toEqual(["k1", "k5", "k6"]);
    expect(boards.attemptOf(run("r-3"))).toMatchObject({ node: "a", generation: 1 });
  });

  it("没有这个 Run 就是 undefined；活跃尝试收场前节点不被裁，收场后被常驻板裁掉且 Run 索引一起没了", async () => {
    const boards = store();
    const me = session("s-1");
    let board = await boardOf(boards, { keepFinished: 0, nodes: [{ id: "old", title: "old", ...NODE }, { id: "live", title: "live", ...NODE }] });
    board = await boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "old", attempt: { session: me, run: run("r-old"), requestKey: "k" }, atMs: 1 });
    const attemptId = board.nodes.find((one) => one.id === "old")!.attempts[0]!.id;
    expect(boards.attemptOf(run("r-old"))?.node).toBe("old");
    expect(boards.attemptOf(run("r-none"))).toBeUndefined();
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "old", to: "running" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "old", to: "succeeded" });
    // 尝试仍在 running：keepFinished 为 0 也不得提前裁掉（V-P0-13），Run 索引保留。
    board = await boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "live", by: undefined, note: "n", atMs: 2 });
    expect(boards.get(board.ref).nodes.map((one) => one.id)).toEqual(["old", "live"]);
    expect(boards.attemptOf(run("r-old"))?.node).toBe("old");
    // 尝试收场后：keepFinished 为 0，已完成的 old 被裁掉，Run 索引一起清掉。
    board = await boards.settleAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "old", attemptId, state: "settled", atMs: 3 });
    expect(boards.get(board.ref).nodes.map((one) => one.id)).toEqual(["live"]);
    expect(boards.attemptOf(run("r-old"))).toBeUndefined();
  });
});

describe("尝试上的预算预留：只在 dispatching 的尝试上记一次（P2e）", () => {
  it("记下 App 给的不透明引用；同一个引用再记回原样；换一个引用、超长、尝试已绑上 Run 都被拒，图不动", async () => {
    const boards = store();
    const me = session("s-1");
    let board = await standing(boards, [{ id: "a", title: "a", ...NODE }]);
    board = await boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a", attempt: { session: me, requestKey: "k1" }, atMs: 1 });
    const attemptId = board.nodes[0]?.attempts[0]?.id as string;
    const reserve = (reservation: string) =>
      boards.reserveAttempt({ ref: board.ref, expectedVersion: boards.get(board.ref).version, nodeId: "a", attemptId, reservation });

    board = await reserve("res-1");
    expect(board.nodes[0]?.attempts[0]).toMatchObject({ state: "dispatching", reservation: "res-1" });
    const version = board.version;
    expect((await reserve("res-1")).version).toBe(version);
    await expect(reserve("res-2")).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    await expect(reserve("")).rejects.toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID" });
    await expect(reserve("r".repeat(201))).rejects.toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID" });
    expect(boards.get(board.ref).version).toBe(version);

    // 绑上 Run 之后（不再是 dispatching）就不能再记预留。
    board = await boards.bindAttempt({ ref: board.ref, expectedVersion: version, nodeId: "a", attemptId, run: run("r-1") });
    await expect(reserve("res-3")).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    expect(boards.get(board.ref).nodes[0]?.attempts[0]?.reservation).toBe("res-1");
  });
});

describe("续跑把那一步交回孩子（113-7 G2，`resume`）", () => {
  const parent = session("parent");
  const kid = session("kid");
  const resume = (boards: ReturnType<typeof store>, ref: Parameters<ReturnType<typeof store>["get"]>[0], nodeId = "a") =>
    boards.resume({ ref, nodeId, session: kid, note: "continued", atMs: 9 });

  it("在派出方手里没结束的：交给孩子、代次加一、留一条交接；孩子手里本来就有的：负责人不变、代次也加一", async () => {
    const boards = store();
    let board = await standing(boards, [{ id: "a", title: "a", ...NODE, assignee: parent }]);
    board = await resume(boards, board.ref);
    let a = board.nodes.find((one) => one.id === "a")!;
    expect([a.assignee?.id, a.generation, a.state]).toEqual(["kid", 2, "ready"]);
    expect(a.reports.at(-1)).toMatchObject({ note: "continued", handover: { from: { id: "parent" }, to: { id: "kid" } } });
    board = await boards.transition({ ref: board.ref, nodeId: "a", to: "running" });
    board = await resume(boards, board.ref);
    a = board.nodes.find((one) => one.id === "a")!;
    expect([a.assignee?.id, a.generation, a.state]).toEqual(["kid", 3, "running"]);
    expect(a.reports.at(-1)?.handover).toBeUndefined();
    // The earlier run's late write, on generation 2, changes nothing.
    await expect(boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "a", by: undefined, session: kid, note: "late", atMs: 10,
      to: "succeeded", scope: { node: "a", generation: 2 } })).rejects.toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
    expect(boards.get(board.ref)).toEqual(board);
  });

  it("做成了的只在这条路上重开：回到可开工交给孩子、代次加一，尝试和进展都留着；retry 照旧不重来", async () => {
    const boards = store();
    let board = await standing(boards, [{ id: "a", title: "a", ...NODE, assignee: kid }]);
    board = await boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a", attempt: { session: kid, requestKey: "k1" }, atMs: 1 });
    board = await boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "a", by: undefined, session: kid, note: "done", atMs: 2, to: "running" });
    board = await boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "a", by: undefined, session: kid, note: "done", atMs: 3, to: "succeeded" });
    await expect(boards.retry({ ref: board.ref, expectedVersion: board.version, nodeId: "a", note: "again", atMs: 4 })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    // The model's board tools report through `report`: a finished step takes no further reports or moves.
    await expect(boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "a", by: undefined, session: kid, note: "redo", atMs: 4, to: "running" }))
      .rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    const before = board.nodes.find((one) => one.id === "a")!;
    board = await resume(boards, board.ref);
    const a = board.nodes.find((one) => one.id === "a")!;
    expect([a.state, a.generation, a.assignee?.id]).toEqual(["ready", before.generation + 1, "kid"]);
    expect(a.attempts).toEqual(before.attempts);
    expect(a.reports.slice(0, before.reports.length)).toEqual(before.reports);
    // After the reopen, the earlier attempt's late result on the old generation does not rewrite the new one.
    await expect(boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "a", by: undefined, session: kid, note: "late", atMs: 5,
      to: "failed", scope: { node: "a", generation: before.generation } })).rejects.toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
    await expect(boards.transition({ ref: board.ref, nodeId: "a", to: "running", scope: { node: "a", generation: before.generation } }))
      .rejects.toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
    expect(boards.get(board.ref)).toEqual(board);
  });

  it("等核对的、挂着等待的报 TASKBOARD_CONFLICT，板一个字节不动", async () => {
    for (const to of ["waiting", "needs-reconciliation"] as const) {
      const boards = store();
      let board = await standing(boards, [{ id: "a", title: "a", ...NODE, assignee: kid }]);
      board = await boards.transition({ ref: board.ref, nodeId: "a", to: "running" });
      board = await boards.transition({ ref: board.ref, nodeId: "a", to });
      await expect(resume(boards, board.ref)).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
      expect(boards.get(board.ref)).toEqual(board);
    }
  });

  it("整张板取消之后续跑重开那一步、换代（问题 11）；裁掉的那一步报 TASKBOARD_NOT_FOUND", async () => {
    const boards = store();
    const plan = await boardOf(boards, { nodes: [{ id: "a", title: "a", ...NODE, assignee: kid }] });
    const cancelled = await boards.cancelBoard({ ref: plan.ref, expectedVersion: plan.version });
    const was = cancelled.nodes[0]!;
    expect(was.state).toBe("cancelled");
    const reopened = (await resume(boards, plan.ref)).nodes[0]!;
    expect(reopened).toMatchObject({ state: "ready", generation: was.generation + 1, assignee: kid });

    let board = await boardOf(boards, { keepFinished: 1, nodes: [{ id: "a", title: "a", ...NODE }, { id: "b", title: "b", ...NODE }] });
    for (const id of ["a", "b"]) {
      board = await boards.transition({ ref: board.ref, nodeId: id, to: "running" });
      board = await boards.transition({ ref: board.ref, nodeId: id, to: "succeeded" });
    }
    expect(board.nodes.map((one) => one.id)).toEqual(["b"]);
    await expect(resume(boards, board.ref)).rejects.toMatchObject({ code: "TASKBOARD_NOT_FOUND" });
    expect(boards.get(board.ref)).toEqual(board);
  });

  it("续跑一次尝试都没开成：那一步回到续跑之前（做成的还是做成的、负责人照旧），只多一代和一条进展；它上面的父步骤报得成成功", async () => {
    const boards = store();
    let board = await boardOf(boards, { nodes: [{ id: "p", title: "p", ...NODE, assignee: parent }, { id: "a", title: "a", ...NODE, parent: "p", assignee: kid }] });
    await boards.transition({ ref: board.ref, nodeId: "p", to: "running" });
    await boards.transition({ ref: board.ref, nodeId: "a", to: "running" });
    board = await boards.transition({ ref: board.ref, nodeId: "a", to: "succeeded", atMs: 5 });
    const before = board.nodes.find((one) => one.id === "a")!;
    const reopened = (await resume(boards, board.ref)).nodes.find((one) => one.id === "a")!;
    expect(reopened.state).toBe("ready");
    const back = await boards.abandonResume({ ref: board.ref, nodeId: "a", generation: reopened.generation, note: "did not start", atMs: 10 });
    const a = back.nodes.find((one) => one.id === "a")!;
    expect(a).toMatchObject({ state: "succeeded", assignee: kid, endedAtMs: 5, generation: before.generation + 1, attempts: before.attempts });
    expect(a.reports.at(-1)?.note).toBe("did not start");
    const done = await boards.transition({ ref: board.ref, nodeId: "p", to: "succeeded" });
    expect(done.nodes.find((one) => one.id === "p")?.state).toBe("succeeded");
  });

  it("放不回去：不是这次续跑换到的那一代、这一代已经开过尝试、或没有续跑过——冲突，板一个字节不动", async () => {
    const boards = store();
    const board = await boardOf(boards, { nodes: [{ id: "a", title: "a", ...NODE, assignee: kid }] });
    const never = await boards.abandonResume({ ref: board.ref, nodeId: "a", generation: 1, note: "x", atMs: 1 }).catch((error: PrologueError) => error);
    expect(never).toMatchObject({ code: "TASKBOARD_CONFLICT" });
    expect(boards.get(board.ref)).toEqual(board);

    const reopened = await resume(boards, board.ref);
    const generation = reopened.nodes[0]!.generation;
    const stale = await boards.abandonResume({ ref: board.ref, nodeId: "a", generation: generation - 1, note: "x", atMs: 1 }).catch((error: PrologueError) => error);
    expect(stale).toMatchObject({ code: "TASKBOARD_CONFLICT", message: expect.stringContaining("cannot go back") });
    expect(boards.get(board.ref)).toEqual(reopened);

    const started = await boards.beginAttempt({ ref: board.ref, nodeId: "a", attempt: { session: kid, requestKey: "start:k#g2" }, atMs: 2 });
    const opened = await boards.abandonResume({ ref: board.ref, nodeId: "a", generation, note: "x", atMs: 3 }).catch((error: PrologueError) => error);
    expect(opened).toMatchObject({ code: "TASKBOARD_CONFLICT" });
    expect(boards.get(board.ref)).toEqual(started);
  });
});
