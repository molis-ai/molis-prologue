import { describe, expect, it } from "vitest";
import { type BoardEvent, type NodeProposal, type PrologueError, type TaskBoard, type TaskNode } from "../src/index.js";
import { boardOf } from "./support/boards.js";
import { createRunBoard, type RunBoard } from "../src/orchestration/core/taskboard.js";

/** 「读 → 改 → 测」，一条链。 */
const CHAIN: { readonly nodes: readonly NodeProposal[] } = {
  nodes: [
    { id: "read", title: "读", dependsOn: [], onFailure: "fail-dependents" },
    { id: "edit", title: "改", dependsOn: ["read"], onFailure: "fail-dependents" },
    { id: "test", title: "测", dependsOn: ["edit"], onFailure: "fail-dependents" },
  ],
};

/** 两条互不相干的支路，可以并排跑。 */
const FORK: { readonly nodes: readonly NodeProposal[] } = {
  nodes: [
    { id: "a", title: "a", dependsOn: [], onFailure: "fail-dependents" },
    { id: "b", title: "b", dependsOn: [], onFailure: "fail-dependents" },
    { id: "join", title: "join", dependsOn: ["a", "b"], onFailure: "fail-dependents" },
  ],
};

/** The steps that may be started now. */
const readyNodes = (board: TaskBoard) => board.nodes.filter(one => one.state === "ready");
/** Every step on the board has finished (succeeded, failed or cancelled). */
const finished = (board: TaskBoard): boolean => board.nodes.every((one) => ["succeeded", "failed", "cancelled"].includes(one.state));

let seq = 0;
const store = (): RunBoard => createRunBoard(() => `b-${(seq += 1)}`);

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("取消", () => {
  it("**取消整张图,已经成功的不改写**", async () => {
    // 把一个跑成功过的节点改成 `cancelled`，等于说它没发生过。
    const boards = store();
    let board = await boardOf(boards, CHAIN);
    board = await boards.transition({
      ref: board.ref,
      expectedVersion: board.version,
      nodeId: "read",
      to: "running",
    });
    board = await boards.transition({
      ref: board.ref,
      expectedVersion: board.version,
      nodeId: "read",
      to: "succeeded",
    });
    const after = await boards.cancelBoard({ ref: board.ref, expectedVersion: board.version });
    expect(after.nodes.find((one) => one.id === "read")?.state).toBe("succeeded");
    expect(after.nodes.find((one) => one.id === "edit")?.state).toBe("cancelled");
    expect(finished(after)).toBe(true);
  });

  it("**取消整张板之后板仍在**：照样收新步骤；被取消的那几步代次加一，旧代次的写被拒", async () => {
    const boards = store();
    let board = await boardOf(boards, CHAIN);
    const before = board.nodes.find((one) => one.id === "edit")!.generation;
    board = await boards.cancelBoard({ ref: board.ref, expectedVersion: board.version });
    expect(finished(board)).toBe(true);
    expect(board.nodes.find((one) => one.id === "edit")!.generation).toBe(before + 1);
    const stale = await failure(() =>
      boards.transition({ ref: board.ref, nodeId: "edit", to: "ready", scope: { node: "edit", generation: before } }),
    );
    expect(stale.code).toBe("TASKBOARD_STALE_GENERATION");
    board = await boards.add({
      ref: board.ref,
      expectedVersion: board.version,
      nodes: [{ id: "late", title: "late", dependsOn: [], onFailure: "fail-dependents" }],
    });
    expect(board.nodes.find((one) => one.id === "late")?.state).toBe("ready");
  });
});

describe("增量改图", () => {
  it("**加得进节点,而且要带当前版本**", async () => {
    const boards = store();
    const board = await boardOf(boards, CHAIN);
    expect(
      (
        await failure(() =>
          boards.add({
            ref: board.ref,
            expectedVersion: 99,
            nodes: [{ id: "doc", title: "doc", dependsOn: [], onFailure: "fail-dependents" }],
          }),
        )
      ).code,
    ).toBe("TASKBOARD_CONFLICT");
    const after = await boards.add({
      ref: board.ref,
      expectedVersion: board.version,
      nodes: [{ id: "doc", title: "doc", dependsOn: ["test"], onFailure: "fail-dependents" }],
    });
    expect(after.nodes.map((one) => one.id)).toEqual(["read", "edit", "test", "doc"]);
    expect(after.version).toBe(board.version + 1);
  });

  it.each([
    ["重名", { id: "read", dependsOn: [] }, /already has a step/],
    /*
     * 后两条的**报的是什么**要钉住。
     *
     * 环检测本身也拦得住它们（一条指向不存在节点的边永远减不到零，
     * 拓扑排序走不完），但那时报出来的是「会成环」——而一个打错了
     * 依赖名字的人会照着这句话去找一个根本不存在的环。
     */
    ["悬空依赖", { id: "x", dependsOn: ["nope"] }, /does not have/],
    ["自依赖", { id: "x", dependsOn: ["x"] }, /depends on itself/],
  ])("**%s 加不进去,而且图一个字节不动**", async (_name, node, says) => {
    const boards = store();
    const board = await boardOf(boards, CHAIN);
    const error = await failure(() =>
      boards.add({
        ref: board.ref,
        expectedVersion: board.version,
        nodes: [{ ...node, title: "x", onFailure: "fail-dependents" as const }],
      }),
    );
    expect(error.code).toBe("TASKBOARD_PROPOSAL_INVALID");
    expect(error.message).toMatch(says);
    const after = boards.get(board.ref);
    expect(after.version).toBe(board.version);
    expect(after.nodes).toHaveLength(3);
  });

  it("**加一条会成环的边加不进去**", async () => {
    const boards = store();
    let board = await boardOf(boards, CHAIN);
    // `loop` 依赖 `test`，然后把 `read` 改成依赖 `loop` —— 那就绕回来了。
    board = await boards.add({
      ref: board.ref,
      expectedVersion: board.version,
      nodes: [{ id: "loop", title: "loop", dependsOn: ["test"], onFailure: "fail-dependents" }],
    });
    const error = await failure(() =>
      boards.rewire({
        ref: board.ref,
        expectedVersion: board.version,
        nodeId: "read",
        dependsOn: ["loop"],
      }),
    );
    expect(error.code).toBe("TASKBOARD_PROPOSAL_INVALID");
    expect(error.message).toContain("cycle");
    expect(boards.get(board.ref).version).toBe(board.version);
  });

  it("**换完依赖之后重新算能不能开工**", async () => {
    /*
     * 留在 `ready` 上的话，一个依赖没满足的节点会被派出去——那正是
     * 这张图的第一条规矩。
     */
    const boards = store();
    let board = await boardOf(boards, {
      nodes: [
        { id: "a", title: "a", dependsOn: [], onFailure: "fail-dependents" },
        { id: "b", title: "b", dependsOn: [], onFailure: "fail-dependents" },
      ],
    });
    expect(readyNodes(board).map((one) => one.id)).toEqual(["a", "b"]);
    board = await boards.rewire({
      ref: board.ref,
      expectedVersion: board.version,
      nodeId: "b",
      dependsOn: ["a"],
    });
    // `b` 不再是可开工的了。
    expect(readyNodes(board).map((one) => one.id)).toEqual(["a"]);
    expect(board.nodes.find((one) => one.id === "b")?.state).toBe("not-started");
  });

  it("**汇合的一步等齐了才能开工**：只有一条支路做完还不算", async () => {
    const boards = store();
    let board = await boardOf(boards, FORK);
    const done = async (nodeId: string) => {
      board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId, to: "running" });
      board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId, to: "succeeded" });
      return board.nodes.find((one) => one.id === "join")?.state;
    };
    expect(await done("a")).toBe("not-started");
    expect(await done("b")).toBe("ready");
  });

  it("**已经开工的不换依赖**", async () => {
    // 它的依赖是它开工那一刻满足的；事后改一遍等于说「它当初不该开工」。
    const boards = store();
    let board = await boardOf(boards, CHAIN);
    board = await boards.transition({
      ref: board.ref,
      expectedVersion: board.version,
      nodeId: "read",
      to: "running",
    });
    const error = await failure(() =>
      boards.rewire({
        ref: board.ref,
        expectedVersion: board.version,
        nodeId: "read",
        dependsOn: [],
      }),
    );
    expect(error.code).toBe("TASKBOARD_CONFLICT");
  });
});

describe("分页", () => {
  const many: { readonly nodes: readonly NodeProposal[] } = {
    nodes: Array.from({ length: 120 }, (_, at) => ({
      id: `n${at}`,
      title: `n${at}`,
      dependsOn: [],
      onFailure: "fail-dependents" as const,
    })),
  };

  it("默认页长，游标接得上", async () => {
    const boards = store();
    const board = await boardOf(boards, many);
    const first = boards.page({ ref: board.ref });
    expect(first.nodes).toHaveLength(50);
    expect(first.cursor).toBe("n49");
    const second = boards.page({ ref: board.ref, cursor: first.cursor as string });
    expect(second.nodes[0]?.id).toBe("n50");
    // 两页之间不重不漏。
    const ids = new Set([...first.nodes, ...second.nodes].map((one) => one.id));
    expect(ids.size).toBe(50 * 2);
  });

  it.each([80, 999, Infinity])("显式页长 %s 由调用方选择", async limit => {
    const boards = store();
    const board = await boardOf(boards, many);
    const page = boards.page({ ref: board.ref, limit });
    expect(page.nodes).toHaveLength(Math.min(120, limit));
    expect(page.cursor).toBe(limit === 80 ? "n79" : undefined);
    expect(page.version).toBe(board.version);
  });

  it("游标节点离开筛选状态时从原顺序继续", async () => {
    const boards = store();
    const board = await boardOf(boards, many);
    const ref = board.ref;
    const first = boards.page({ ref, state: "ready", limit: 2 });
    expect(first.cursor).toBe("n1");
    const changed = await boards.transition({ ref, expectedVersion: board.version, nodeId: "n1", to: "running" });
    const next = boards.page({ ref, state: "ready", limit: 2, cursor: first.cursor! });
    expect(next.nodes.map(node => node.id)).toEqual(["n2", "n3"]);
    expect(next.cursor).toBe("n3");
    expect(next.version).toBe(changed.version);
    expect(() => boards.page({ ref, cursor: "gone" })).toThrow(expect.objectContaining({ code: "TASKBOARD_CONFLICT" }));
  });

  it("**按状态分页**", async () => {
    const boards = store();
    let board = await boardOf(boards, CHAIN);
    board = await boards.transition({
      ref: board.ref,
      expectedVersion: board.version,
      nodeId: "read",
      to: "running",
    });
    expect(boards.page({ ref: board.ref, state: "running" }).nodes.map((one) => one.id)).toEqual([
      "read",
    ]);
    expect(boards.page({ ref: board.ref, state: "not-started" }).nodes.map((one) => one.id)).toEqual(
      ["edit", "test"],
    );
  });

  it("**最后一页没有游标**", async () => {
    const boards = store();
    const board = await boardOf(boards, CHAIN);
    expect(boards.page({ ref: board.ref }).cursor).toBeUndefined();
  });
});

describe("订阅", () => {
  it("**改图会通知,而且退订之后不再收**", async () => {
    const boards = store();
    const seen: BoardEvent[] = [];
    const stop = boards.subscribe((event) => seen.push(event));
    let board = await boardOf(boards, CHAIN);
    board = await boards.transition({
      ref: board.ref,
      expectedVersion: board.version,
      nodeId: "read",
      to: "running",
    });
    board = await boards.add({
      ref: board.ref,
      expectedVersion: board.version,
      nodes: [{ id: "doc", title: "doc", dependsOn: [], onFailure: "fail-dependents" }],
    });
    stop();
    await boards.cancelBoard({ ref: board.ref, expectedVersion: board.version });
    // 开板那一组也是「加步骤」，每一步各报一次。
    expect(seen.map((one) => one.type)).toEqual([...CHAIN.nodes.map(() => "node-added"), "node-state", "node-added"]);
  });

  it("**事件里只有身份和状态,没有图正文**", async () => {
    // 源码、提示、路径、密钥不得进图正文，事件里同样不得有。
    const boards = store();
    const seen: BoardEvent[] = [];
    boards.subscribe((event) => seen.push(event));
    const board = await boardOf(boards, {
      nodes: [
        {
          id: "secret",
          title: "sk-must-not-leak",
          dependsOn: [],
          onFailure: "fail-dependents",
        },
      ],
    });
    await boards.transition({
      ref: board.ref,
      expectedVersion: board.version,
      nodeId: "secret",
      to: "running",
    });
    expect(JSON.stringify(seen)).not.toContain("sk-must-not-leak");
  });

  it("**一个坏掉的订阅者不把改图搞失败**", async () => {
    // 图是执行真相，而订阅只是有人想知道。
    const boards = store();
    boards.subscribe(() => {
      throw new Error("that listener fell over");
    });
    const board = await boardOf(boards, CHAIN);
    const after = await boards.transition({
      ref: board.ref,
      expectedVersion: board.version,
      nodeId: "read",
      to: "running",
    });
    expect(after.nodes.find((one: TaskNode) => one.id === "read")?.state).toBe("running");
  });
});
