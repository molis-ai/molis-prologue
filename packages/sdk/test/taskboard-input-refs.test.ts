import { describe, expect, it } from "vitest";
import { type InputRef } from "../src/index.js";
import { MAX_BOARD_INPUT_REFS } from "../src/orchestration/api/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { boardOf } from "./support/boards.js";
import { createRunBoard } from "../src/orchestration/core/taskboard.js";

const ref = (n: number, session = "s-1"): InputRef => ({ session, input: `steer-${String(n)}` });
const many = (count: number, from = 1): InputRef[] => Array.from({ length: count }, (_, at) => ref(from + at));

function store() {
  let n = 0;
  return createRunBoard(() => `b${String(++n)}`, undefined, { maxInputRefs: 8 });
}

const NODE = { dependsOn: [], onFailure: "block-for-human" as const };

describe("输入引用挂在任务图的节点与进展上，只指向、不复制（P2a）", () => {
  it("进图时带的 origins 落在节点上；没带的节点没有这一栏", async () => {
    const boards = store();
    const board = await boardOf(boards, { nodes: [
      { id: "a", title: "a", ...NODE, origins: [ref(1), ref(2, "s-2")] },
      { id: "b", title: "b", ...NODE },
    ] });
    const a = board.nodes.find((one) => one.id === "a");
    const b = board.nodes.find((one) => one.id === "b");
    expect(a?.origins).toEqual([ref(1), ref(2, "s-2")]);
    expect("origins" in (b ?? {})).toBe(false);
  });

  it("引用只收规整的 { session, input }：多余的键丢掉，重复的并掉，调用方事后改自己的数组不影响图", async () => {
    const boards = store();
    const given = [{ session: "s-1", input: "steer-1", key: "caller-key", text: "原话" } as unknown as InputRef, ref(1), ref(2)];
    const board = await boardOf(boards, { nodes: [{ id: "a", title: "a", ...NODE, origins: given }] });
    expect(board.nodes[0]?.origins).toEqual([ref(1), ref(2)]);
    expect(Object.keys(board.nodes[0]?.origins?.[0] ?? {}).sort()).toEqual(["input", "session"]);
    (given as InputRef[]).length = 0;
    expect(boards.get(board.ref).nodes[0]?.origins).toEqual([ref(1), ref(2)]);
  });

  it("形状不对整次拒绝、图一个字节不动：缺字段、空串、非字符串、过长", async () => {
    const boards = store();
    const bad: unknown[] = [
      { session: "s-1" },
      { input: "steer-1" },
      { session: "", input: "steer-1" },
      { session: "s-1", input: 7 },
      { session: "s", input: "" },
      null,
    ];
    for (const one of bad) {
      await expect(boardOf(boards, { nodes: [{ id: "a", title: "a", ...NODE, origins: [one as InputRef] }] }))
        .rejects.toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID" });
    }
    const held = await boardOf(boards, { nodes: [{ id: "a", title: "a", ...NODE }] });
    for (const one of bad) {
      await expect(boards.add({ ref: held.ref, expectedVersion: held.version, nodes: [{ id: "n", title: "n", ...NODE, origins: [one as InputRef] }]}))
        .rejects.toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID" });
    }
    expect(boards.get(held.ref).version).toBe(held.version);
    expect(boards.get(held.ref).nodes.map((one) => one.id)).toEqual(["a"]);
  });

  it("应用配置上限为 8 条：刚好 8 条收下；9 条整次拒绝，不截断、不挑前几条", async () => {
    expect(MAX_BOARD_INPUT_REFS).toBe(Infinity);
    const boards = store();
    const eight = await boardOf(boards, { nodes: [{ id: "a", title: "a", ...NODE, origins: many(8) }] });
    expect(eight.nodes[0]?.origins).toHaveLength(8);

    await expect(boardOf(boards, { nodes: [{ id: "a", title: "a", ...NODE, origins: many(9) }, { id: "b", title: "b", ...NODE }] }))
      .rejects.toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID", message: expect.stringMatching(/over the limit of 8/) });

    const held = await boardOf(boards, { nodes: [{ id: "a", title: "a", ...NODE }] });
    await expect(boards.add({ ref: held.ref, expectedVersion: held.version, nodes: [{ id: "n", title: "n", ...NODE, origins: many(9) }]}))
      .rejects.toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID" });
    const after = boards.get(held.ref);
    expect(after.version).toBe(held.version);
    expect(after.nodes.map((one) => one.id)).toEqual(["a"]);
  });

  it("上限可配（BoardLimits.maxInputRefs，默认就是 MAX_BOARD_INPUT_REFS）：放宽后多收、收窄后照样整次拒绝", async () => {
    let n = 0;
    const wide = createRunBoard(() => `w${String(++n)}`, undefined, { maxInputRefs: 12 });
    const board = await boardOf(wide, { keepFinished: 2, nodes: [{ id: "a", title: "a", ...NODE, origins: many(12) }] });
    expect(board.nodes[0]?.origins).toHaveLength(12);
    const reported = await wide.report({ ref: board.ref, expectedVersion: board.version, nodeId: "a", by: undefined, note: "n", atMs: 1, inputs: many(10) });
    expect(reported.nodes[0]?.reports[0]?.inputs).toHaveLength(10);
    await expect(wide.add({ ref: board.ref, expectedVersion: reported.version, nodes: [{ id: "b", title: "b", ...NODE, origins: many(13) }]}))
      .rejects.toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID", message: expect.stringMatching(/over the limit of 12/) });
    // 单次调用带的上界盖过表上的。
    await expect(wide.rewire({ ref: board.ref, expectedVersion: reported.version, nodeId: "a", dependsOn: [], limits: { maxNodes: 200, maxReportsPerNode: 20, maxReportChars: 4_000, maxAttemptsPerNode: 10, maxInputRefs: 12 }, origins: [ref(99)] }))
      .rejects.toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID", message: expect.stringMatching(/over the limit of 12/) });
    expect(wide.get(board.ref).version).toBe(reported.version);
  });

  it("重复的不占数：同一条写 12 遍还是 1 条", async () => {
    const boards = store();
    const board = await boardOf(boards, { nodes: [{ id: "a", title: "a", ...NODE, origins: Array.from({ length: 12 }, () => ref(1)) }] });
    expect(board.nodes[0]?.origins).toEqual([ref(1)]);
  });

  it("修订时累计：rewire 与 reassign 把新引用并进 origins，合并去重后总数仍不得超 8，超了图不动", async () => {
    const boards = store();
    const session = mintRef("session", "s-1");
    const board = await boardOf(boards, { nodes: [
      { id: "dep", title: "dep", ...NODE },
      { id: "a", title: "a", ...NODE, origins: many(5) },
    ] });
    // 已有 1–5；这次给 4–7 和一个重复的 2：新的只有 6、7，总数 7；再来一条 8，刚好 8 条。与已有重复的不占数。
    let now = await boards.rewire({ ref: board.ref, expectedVersion: board.version, nodeId: "a", dependsOn: ["dep"], origins: [...many(4, 4), ref(2)] });
    expect(now.nodes.find((one) => one.id === "a")?.origins).toEqual([...many(5), ref(6), ref(7)]);
    now = await boards.reassign({ ref: now.ref, expectedVersion: now.version, nodeId: "a", assignee: session, origins: [ref(8)] });
    const a = now.nodes.find((one) => one.id === "a");
    expect(a?.origins).toHaveLength(8);
    expect(a?.assignee).toEqual(session);

    // 第 9 条：整次拒绝，既不改负责人也不改依赖，版本不变。
    const before = boards.get(now.ref);
    await expect(boards.reassign({ ref: before.ref, expectedVersion: before.version, nodeId: "a", assignee: undefined, origins: [ref(99)] }))
      .rejects.toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID" });
    await expect(boards.rewire({ ref: before.ref, expectedVersion: before.version, nodeId: "a", dependsOn: [], origins: [ref(99)] }))
      .rejects.toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID" });
    const after = boards.get(before.ref);
    expect(after.version).toBe(before.version);
    expect(after.nodes.find((one) => one.id === "a")).toEqual(before.nodes.find((one) => one.id === "a"));
  });

  it("进展可以引用输入：落在那条进展上；超过 8 条整次拒绝，说明不留、状态不挪、版本不变", async () => {
    const boards = store();
    const session = mintRef("session", "s-1");
    const board = await boardOf(boards, { nodes: [{ id: "a", title: "a", ...NODE }] });
    const reported = await boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "a", by: undefined, session,
      note: "开工", atMs: 1, to: "running", inputs: [ref(1), ref(2)] });
    expect(reported.nodes[0]?.reports.at(-1)?.inputs).toEqual([ref(1), ref(2)]);
    const plain = await boards.report({ ref: reported.ref, expectedVersion: reported.version, nodeId: "a", by: undefined, session, note: "继续", atMs: 2 });
    expect("inputs" in (plain.nodes[0]?.reports.at(-1) ?? {})).toBe(false);

    await expect(boards.report({ ref: plain.ref, expectedVersion: plain.version, nodeId: "a", by: undefined, session,
      note: "收工", atMs: 3, to: "succeeded", inputs: many(9) })).rejects.toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID" });
    const after = boards.get(plain.ref);
    expect(after.version).toBe(plain.version);
    expect(after.nodes[0]?.state).toBe("running");
    expect(after.nodes[0]?.reports).toHaveLength(plain.nodes[0]?.reports.length ?? -1);
  });

  it("同一个键回原来那一张；已经有的步骤换了 origins 再加一遍是重名拒绝，原来的 origins 不被改写", async () => {
    const boards = store();
    const first = await boardOf(boards, { key: "plan-1", nodes: [{ id: "a", title: "a", ...NODE, origins: [ref(1)] }] });
    const again = await boards.open({ key: "plan-1" });
    expect(again.ref.id).toBe(first.ref.id);
    expect(again.version).toBe(first.version);
    await expect(boards.add({ ref: again.ref, expectedVersion: again.version, nodes: [{ id: "a", title: "a", ...NODE, origins: [ref(2)] }] }))
      .rejects.toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID", message: expect.stringContaining('already has a step called "a"') });
    const held = boards.get(first.ref);
    expect(held.version).toBe(first.version);
    expect(held.nodes[0]?.origins).toEqual([ref(1)]);
  });

  it("图只存关系：输入引用不改变任何调度——有没有 origins，节点的就绪与终态判断一样", async () => {
    const boards = store();
    const board = await boardOf(boards, { nodes: [
      { id: "a", title: "a", ...NODE, origins: many(8) },
      { id: "b", title: "b", dependsOn: ["a"], onFailure: "fail-dependents", origins: [ref(1)] },
    ] });
    expect(board.nodes.map((one) => [one.id, one.state])).toEqual([["a", "ready"], ["b", "not-started"]]);
  });
});
