import { describe, expect, it } from "vitest";
import { driveBoard, readyNodes, type BoardEvent, type NodeProposal, type PrologueError, type TaskBoard, type TaskNode } from "../src/index.js";
import { createPrologueError } from "../src/kernel/core/index.js";
import { boardOf, memoryRows } from "./support/boards.js";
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

describe("图真的会调度", () => {
  it("**按依赖一路做完**", async () => {
    const boards = store();
    const board = await boardOf(boards, CHAIN);
    const ran: string[] = [];
    const done = await driveBoard({
      boards,
      ref: board.ref,
      dispatch: async (node) => {
        ran.push(node.id);
        return { state: "succeeded" };
      },
    });
    // **顺序是依赖决定的**，不是清单顺序碰巧对了。
    expect(ran).toEqual(["read", "edit", "test"]);
    expect(finished(done.board)).toBe(true);
    expect(done.board.nodes.every((one) => one.state === "succeeded")).toBe(true);
    expect(done.stoppedBecause).toBe("settled");
  });

  it("**依赖没满足的一次都没被派出去**", async () => {
    /*
     * 这一条是这张图的第一条规矩。派了再回滚不算——被派出去那一刻，
     * 那个节点的副作用就可能已经在外面了。
     */
    const boards = store();
    const board = await boardOf(boards, CHAIN);
    const whenDispatched = new Map<string, string[]>();
    await driveBoard({
      boards,
      ref: board.ref,
      dispatch: async (node) => {
        whenDispatched.set(
          node.id,
          boards
            .get(board.ref)
            .nodes.filter((one) => one.state === "succeeded")
            .map((one) => one.id),
        );
        return { state: "succeeded" };
      },
    });
    expect(whenDispatched.get("read")).toEqual([]);
    expect(whenDispatched.get("edit")).toEqual(["read"]);
    expect(whenDispatched.get("test")).toEqual(["read", "edit"]);
  });

  it("**两条支路并排跑,汇合点等两边都好**", async () => {
    const boards = store();
    const board = await boardOf(boards, FORK);
    const ran: string[] = [];
    await driveBoard({
      boards,
      ref: board.ref,
      dispatch: async (node) => {
        ran.push(node.id);
        return { state: "succeeded" };
      },
    });
    expect(ran.slice(0, 2).sort()).toEqual(["a", "b"]);
    expect(ran[2]).toBe("join");
  });

  it("**同时在跑的有上界**", async () => {
    // 一张两百个节点的图不该一次全撒出去。
    const boards = store();
    const board = await boardOf(boards, {
      nodes: Array.from({ length: 10 }, (_, at) => ({
        id: `n${at}`,
        title: `n${at}`,
        dependsOn: [],
        onFailure: "fail-dependents" as const,
      })),
    });
    let peak = 0;
    let now = 0;
    await driveBoard({
      boards,
      ref: board.ref,
      limits: { maxInFlight: 3, maxDispatches: 100 },
      dispatch: async () => {
        now += 1;
        peak = Math.max(peak, now);
        await new Promise((resolve) => setTimeout(resolve, 2));
        now -= 1;
        return { state: "succeeded" };
      },
    });
    expect(peak).toBeLessThanOrEqual(3);
  });

  it("**派出次数有上界**", async () => {
    const boards = store();
    const board = await boardOf(boards, CHAIN);
    const done = await driveBoard({
      boards,
      ref: board.ref,
      limits: { maxInFlight: 4, maxDispatches: 2 },
      dispatch: async () => ({ state: "succeeded" }),
    });
    expect(done.stoppedBecause).toBe("budget");
    expect(done.dispatched).toBe(2);
    expect(finished(done.board)).toBe(false);
  });

  it("**先标成在跑,再去跑**", async () => {
    /*
     * 反过来的话，一个节点跑起来了而图上还写着「可开工」——另一个
     * 调度者看见它，会把同一个节点再派一次。
     */
    const boards = store();
    const board = await boardOf(boards, CHAIN);
    let sawRunning = false;
    await driveBoard({
      boards,
      ref: board.ref,
      dispatch: async (node) => {
        sawRunning =
          sawRunning ||
          boards.get(board.ref).nodes.find((one) => one.id === node.id)?.state === "running";
        return { state: "succeeded" };
      },
    });
    expect(sawRunning).toBe(true);
  });
});

describe("一个池子，不是一批一批（OM-O15）", () => {
  it("**一个慢节点不挡住别的可开工节点**：空出一个位子就补一个", async () => {
    const boards = store();
    const board = await boardOf(boards, {
      nodes: ["slow", "f1", "f2", "f3"].map((id) => ({ id, title: id, dependsOn: [], onFailure: "fail-dependents" as const })),
    });
    const started: string[] = [];
    let release: () => void = () => undefined;
    // 慢的那个等到 f3 开跑才收尾；按批调度时 f2、f3 要等它，就只能等到兜底的时限。
    const slowEnds = new Promise<void>((resolve) => {
      release = resolve;
      setTimeout(resolve, 500);
    });
    let slowStillRunningWhenF3Started = false;
    let slowDone = false;
    const done = await driveBoard({
      boards,
      ref: board.ref,
      limits: { maxInFlight: 2, maxDispatches: 100 },
      dispatch: async (node) => {
        started.push(node.id);
        if (node.id === "slow") {
          await slowEnds;
          slowDone = true;
          return { state: "succeeded" };
        }
        if (node.id === "f3") {
          slowStillRunningWhenF3Started = !slowDone;
          release();
        }
        return { state: "succeeded" };
      },
    });
    expect(started).toEqual(["slow", "f1", "f2", "f3"]);
    expect(slowStillRunningWhenF3Started).toBe(true);
    // 每个结果都写回了：没有被丢掉的。
    expect(done.discarded).toBeUndefined();
    expect(done.dispatched).toBe(4);
    expect(finished(done.board)).toBe(true);
    expect(done.stoppedBecause).toBe("settled");
  });

  it("**跑着的那一跑自己改了板**：记结果前重读，图上的结论不被改写，也不撞冲突", async () => {
    const boards = store();
    const board = await boardOf(boards, {
      nodes: [
        { id: "self", title: "self", dependsOn: [], onFailure: "fail-dependents" },
        { id: "stuck", title: "stuck", dependsOn: [], onFailure: "block-for-human" },
        { id: "after", title: "after", dependsOn: ["self"], onFailure: "fail-dependents" },
      ],
    });
    const done = await driveBoard({
      boards,
      ref: board.ref,
      dispatch: async (node) => {
        if (node.id === "after") return { state: "succeeded" };
        // 节点自己在跑的时候报了进展、挪了状态：整张板的版本变了。
        const now = boards.get(board.ref);
        await boards.report({ ref: board.ref, expectedVersion: now.version, nodeId: node.id, by: undefined, note: "did it", atMs: 1,
          to: node.id === "self" ? "succeeded" : "blocked" });
        return { state: "succeeded" };
      },
    });
    const state = (id: string) => done.board.nodes.find((one) => one.id === id)?.state;
    expect(state("self")).toBe("succeeded");
    // 那一跑自己报的「卡住」是结论；派出回来的「成功」不改写它。
    expect(state("stuck")).toBe("blocked");
    expect([...(done.discarded ?? [])].sort()).toEqual(["self", "stuck"]);
    expect(state("after")).toBe("succeeded");
    expect(done.dispatched).toBe(3);
  });

  it("**节点在跑的时候换了代**：迟到的结果不写回（C-09 迟到隔离）", async () => {
    const boards = store();
    const board = await boardOf(boards, { keepFinished: 5, nodes: [{ id: "n", title: "n", dependsOn: [], onFailure: "fail-dependents" }] });
    const done = await driveBoard({
      boards,
      ref: board.ref,
      dispatch: async () => {
        const now = boards.get(board.ref);
        // 人把这一步交给了别人：代次加一，原来这一跑的结果不再算数。
        await boards.handOver({ ref: board.ref, expectedVersion: now.version, nodeId: "n", from: undefined, to: { kind: "human", id: "u" }, note: "我来", atMs: 1 });
        return { state: "failed" };
      },
    });
    const node = done.board.nodes[0]!;
    expect(node).toMatchObject({ state: "running", generation: 2 });
    expect(done.stoppedBecause).toBe("settled");
  });

  it("**记结果是一次条件写**：派出期间节点被（还没落盘的写）转去核对，结果不把它改写成失败（底线 #3）", async () => {
    // 落盘慢：核「它还在跑」与写之间，别的写排在前面、还没换进图里。
    const slow = memoryRows({ delayMs: 5 }).store;
    let n = 0;
    const boards = createRunBoard(() => `slow-${String(++n)}`, slow);
    const board = await boardOf(boards, { nodes: [{ id: "a", title: "a", dependsOn: [], onFailure: "fail-dependents" }] });
    let moved: Promise<unknown> | undefined;
    const done = await driveBoard({
      boards,
      ref: board.ref,
      dispatch: async (node) => {
        moved = boards.transition({ ref: board.ref, nodeId: node.id, to: "needs-reconciliation" });
        return { state: "failed" };
      },
    });
    await moved;
    expect(boards.get(board.ref).nodes[0]?.state).toBe("needs-reconciliation");
    expect(done.board.nodes[0]?.state).toBe("needs-reconciliation");
    expect(done.discarded).toEqual(["a"]);
  });

  it("**派出期间节点被（还没落盘的写）报成卡住**：派出回来的「成功」不改写它", async () => {
    const slow = memoryRows({ delayMs: 5 }).store;
    let n = 0;
    const boards = createRunBoard(() => `slow-b-${String(++n)}`, slow);
    const board = await boardOf(boards, { nodes: [{ id: "a", title: "a", dependsOn: [], onFailure: "block-for-human" }] });
    let moved: Promise<unknown> | undefined;
    const done = await driveBoard({
      boards,
      ref: board.ref,
      dispatch: async (node) => {
        moved = boards.transition({ ref: board.ref, nodeId: node.id, to: "blocked" });
        return { state: "succeeded" };
      },
    });
    await moved;
    expect(done.board.nodes[0]?.state).toBe("blocked");
    expect(done.discarded).toEqual(["a"]);
  });

  it("**同一代里已经是新的一轮**（running → waiting → running）：上一轮回来的结果不写回", async () => {
    const boards = store();
    const board = await boardOf(boards, { keepFinished: 5, nodes: [{ id: "a", title: "a", dependsOn: [], onFailure: "fail-dependents" }] });
    const done = await driveBoard({
      boards,
      ref: board.ref,
      dispatch: async (node) => {
        // 这一轮停下来等，接续又起了新的一轮：代次没变、节点仍在跑。
        await boards.transition({ ref: board.ref, nodeId: node.id, to: "waiting" });
        await boards.transition({ ref: board.ref, nodeId: node.id, to: "running" });
        return { state: "failed" };
      },
    });
    expect(done.board.nodes[0]).toMatchObject({ state: "running", generation: 1 });
    expect(done.discarded).toEqual(["a"]);
  });

  it("**记结果撞上冲突、重读仍是派出的那一轮**（期间只多了一条进展）：带新版本重写，进展保留", async () => {
    const slow = memoryRows({ delayMs: 5 }).store;
    let n = 0;
    const boards = createRunBoard(() => `slow-r-${String(++n)}`, slow);
    const board = await boardOf(boards, { nodes: [{ id: "a", title: "a", dependsOn: [], onFailure: "fail-dependents" }] });
    let noted: Promise<unknown> | undefined;
    const done = await driveBoard({
      boards,
      ref: board.ref,
      dispatch: async (node) => {
        // 一条只留说明、不挪状态的进展，还没落盘就排在记结果前面。
        noted = boards.report({ ref: board.ref, expectedVersion: boards.get(board.ref).version, nodeId: node.id, by: undefined, note: "中途", atMs: 1 });
        return { state: "succeeded" };
      },
    });
    await noted;
    const a = done.board.nodes[0];
    expect(a?.state).toBe("succeeded");
    expect(a?.reports.map((one) => one.note)).toEqual(["中途"]);
    expect(done.discarded).toBeUndefined();
  });

  it("**记结果时图一个字节没动又写不进去**：不是被别人改过，照实报", async () => {
    const real = store();
    const board = await boardOf(real, { nodes: [{ id: "a", title: "a", dependsOn: [], onFailure: "fail-dependents" }] });
    const boards: RunBoard = {
      ...real,
      transition: async (input) => {
        if (input.to !== "running") throw createPrologueError("TASKBOARD_CONFLICT", "always");
        return real.transition(input);
      },
    };
    const error = await failure(() => driveBoard({ boards, ref: board.ref, dispatch: async () => ({ state: "succeeded" }) }));
    expect(error.code).toBe("TASKBOARD_CONFLICT");
    // 节点仍是派出那一刻的样子，没有被写成别的。
    expect(real.get(board.ref).nodes[0]?.state).toBe("running");
  });

  it("**派出那一步撞上冲突**（读与写之间被别人改过）：重读再挑，不整次报错", async () => {
    const real = store();
    const board = await boardOf(real, FORK);
    let interfered = false;
    // 第一次把节点标成在跑之前，别人在同一步上留了一条进展：拿着旧版本的那次写撞上冲突。
    const boards: RunBoard = {
      ...real,
      transition: async (input) => {
        if (!interfered && input.to === "running") {
          interfered = true;
          const now = real.get(board.ref);
          await real.report({ ref: board.ref, expectedVersion: now.version, nodeId: input.nodeId, by: undefined, note: "看一眼", atMs: 1 });
        }
        return real.transition(input);
      },
    };
    const done = await driveBoard({ boards, ref: board.ref, dispatch: async () => ({ state: "succeeded" }) });
    expect(interfered).toBe(true);
    expect(finished(done.board)).toBe(true);
    expect(done.dispatched).toBe(3);
    expect(done.discarded).toBeUndefined();
  });

  it("**同一步、图一个字节没动又撞上冲突**：不是被别人改过，照实报，不空转", async () => {
    const real = store();
    const board = await boardOf(real, CHAIN);
    const boards: RunBoard = {
      ...real,
      transition: async (input) => {
        if (input.to === "running") {
          throw createPrologueError("TASKBOARD_CONFLICT", "always");
        }
        return real.transition(input);
      },
    };
    const error = await failure(() => driveBoard({ boards, ref: board.ref, dispatch: async () => ({ state: "succeeded" }) }));
    expect(error.code).toBe("TASKBOARD_CONFLICT");
  });

  it("**撞上派出上限也等在跑的收尾**：不留一个在跑却没人记的节点", async () => {
    const boards = store();
    const board = await boardOf(boards, FORK);
    const done = await driveBoard({
      boards,
      ref: board.ref,
      limits: { maxInFlight: 4, maxDispatches: 1 },
      dispatch: async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return { state: "succeeded" };
      },
    });
    expect(done.stoppedBecause).toBe("budget");
    expect(done.dispatched).toBe(1);
    expect(done.board.nodes.filter((one) => one.state === "running")).toEqual([]);
    expect(done.board.nodes.filter((one) => one.state === "succeeded")).toHaveLength(1);
  });
});

describe("失败与卡住", () => {
  it("**派不出去按失败算,图不会停在「在跑」上**", async () => {
    /*
     * 当成没发生的话，图会永远停在 `running` 上——而它看起来像还在
     * 干活，其实没有任何人在跑它。
     */
    const boards = store();
    const board = await boardOf(boards, CHAIN);
    const done = await driveBoard({
      boards,
      ref: board.ref,
      dispatch: async (node) => {
        if (node.id === "edit") {
          throw new Error("the worker fell over");
        }
        return { state: "succeeded" };
      },
    });
    const state = (id: string) => done.board.nodes.find((one) => one.id === id)?.state;
    expect(state("read")).toBe("succeeded");
    expect(state("edit")).toBe("failed");
    // 冻住的失败策略是连带失败。
    expect(state("test")).toBe("failed");
    expect(finished(done.board)).toBe(true);
  });

  it("**卡住等人时调度器推不动,但不假装做完了**", async () => {
    const boards = store();
    const board = await boardOf(boards, {
      nodes: [
        { id: "one", title: "one", dependsOn: [], onFailure: "block-for-human" },
        { id: "two", title: "two", dependsOn: ["one"], onFailure: "block-for-human" },
      ],
    });
    const done = await driveBoard({
      boards,
      ref: board.ref,
      dispatch: async () => ({ state: "blocked" }),
    });
    expect(done.board.nodes.find((one) => one.id === "one")?.state).toBe("blocked");
    // 依赖它的那个仍然没开工——**卡住不连带**。
    expect(done.board.nodes.find((one) => one.id === "two")?.state).toBe("not-started");
    // **图没到终态。** 推不动 ≠ 做完了。
    expect(finished(done.board)).toBe(false);
  });

  it("**连带取消和连带失败分得开**", async () => {
    const boards = store();
    const board = await boardOf(boards, {
      nodes: [
        { id: "one", title: "one", dependsOn: [], onFailure: "cancel-dependents" },
        { id: "two", title: "two", dependsOn: ["one"], onFailure: "fail-dependents" },
      ],
    });
    const done = await driveBoard({
      boards,
      ref: board.ref,
      dispatch: async () => ({ state: "failed" }),
    });
    expect(done.board.nodes.find((one) => one.id === "one")?.state).toBe("failed");
    // 按**第一个节点冻住的**那份策略走。
    expect(done.board.nodes.find((one) => one.id === "two")?.state).toBe("cancelled");
  });
});

describe("取消", () => {
  it("**每补一个之前问一次,在跑的那个不撤**", async () => {
    /*
     * 它的副作用已经在外面了；把节点改回「没开工」只会让下一次驱动
     * 把它再做一遍。
     */
    const boards = store();
    const board = await boardOf(boards, CHAIN);
    let at = 0;
    const done = await driveBoard({
      boards,
      ref: board.ref,
      cancelled: () => {
        at += 1;
        return at > 1;
      },
      dispatch: async () => ({ state: "succeeded" }),
    });
    expect(done.stoppedBecause).toBe("cancelled");
    expect(done.dispatched).toBe(1);
    expect(done.board.nodes.find((one) => one.id === "read")?.state).toBe("succeeded");
  });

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

  it("**加进来的节点也会被调度**", async () => {
    const boards = store();
    let board = await boardOf(boards, CHAIN);
    board = await boards.add({
      ref: board.ref,
      expectedVersion: board.version,
      nodes: [{ id: "doc", title: "doc", dependsOn: ["test"], onFailure: "fail-dependents" }],
    });
    const ran: string[] = [];
    const done = await driveBoard({
      boards,
      ref: board.ref,
      dispatch: async (node) => {
        ran.push(node.id);
        return { state: "succeeded" };
      },
    });
    expect(ran).toEqual(["read", "edit", "test", "doc"]);
    expect(finished(done.board)).toBe(true);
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
