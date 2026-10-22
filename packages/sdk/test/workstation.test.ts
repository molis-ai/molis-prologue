import { describe, expect, it } from "vitest";
import {
  BUILT_IN_ARTIFACT_TYPES,
  createArtifactRegistry,
  createCharacterRegistry,
  createDeliveryBox,
  createExtractionInbox,
  createGoalRegistry,
  createMemoryStore,
  createSourceRegistry,
  createTaskBoardStore,
  DEFAULT_BOARD_LIMITS,
  defaultExecutor,
  type PrologueError,
} from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";

function sync(run: () => unknown): PrologueError {
  try {
    run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

/** 异步那一侧的同一件事。写入口落盘之后它们都是 `Promise`。 */
async function asyncFail(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

let counter = 0;
const newId = () => `x${(counter += 1)}`;

// ── 长期 Goal ──
describe("长期 Goal", () => {
  const input = {
    id: "login-tests",
    version: 1,
    statement: "login must have a test for the failure path",
    constraints: ["do not change production behaviour"],
    acceptance: [{ id: "a1", statement: "a failing-path test exists and passes" }],
  };

  it("计划器只出提案——落下的是草案，确认之前绑不了任何执行", async () => {
    const goals = createGoalRegistry();
    const goal = await goals.propose(input);
    expect(goal.state).toBe("draft");
    const board = mintRef("task-board", "b1");
    // **确认之前**任务图接不上来。
    expect(
      (await asyncFail(() => goals.bind({ boardRef: board, goalRef: goal.ref, goalVersion: 1 }))).code,
    ).toBe("GOAL_NOT_EXECUTABLE");

    await goals.confirm(goal.ref);
    // 不抛就是通过——写入口现在是异步的，`toThrow` 接不住它。
    await goals.bind({ boardRef: board, goalRef: goal.ref, goalVersion: 1 });
  });

  it("没有验收条件的 Goal 直接拒", async () => {
    const goals = createGoalRegistry();
    const error = await asyncFail(() => goals.propose({ ...input, acceptance: [] }));
    expect(error.code).toBe("GOAL_INVALID");
    // 理由说得出为什么——不是「字段必填」。
    expect(error.message).toContain("not the same thing");
  });

  it("非法预算不得落下", async () => {
    const goals = createGoalRegistry();
    expect((await asyncFail(() => goals.propose({ ...input, budget: { maxTasks: 0 } }))).code).toBe(
      "GOAL_INVALID",
    );
  });

  it("图全绿也不能把 Goal 写成满足——验收说不通过就是不通过", async () => {
    const goals = createGoalRegistry();
    const goal = await goals.propose(input);
    await goals.confirm(goal.ref);
    await goals.bind({ boardRef: mintRef("task-board", "b1"), goalRef: goal.ref, goalVersion: 1 });

    // 验收不通过。**Goal 还在执行中**，不是满足。
    const after = await goals.accept(goal.ref, {
      goalRef: goal.ref,
      passed: false,
      unmet: ["a1"],
    });
    expect(after.state).toBe("executing");
    expect(after.state).not.toBe("satisfied");

    // 验收通过才满足。
    expect(
      (await goals.accept(goal.ref, { goalRef: goal.ref, passed: true, unmet: [] })).state,
    ).toBe("satisfied");
  });

  it("任务只绑到叶子上，分支不行", async () => {
    const goals = createGoalRegistry();
    const parent = await goals.propose(input);
    await goals.confirm(parent.ref);
    await goals.propose({ ...input, id: "login-tests-child", version: 1, parent: parent.ref });
    // 有了子 Goal 之后它就不是叶子。
    expect(goals.resolve(parent.ref).leaf).toBe(false);
    expect(
      (
        await asyncFail(() =>
          goals.bind({
            boardRef: mintRef("task-board", "b1"),
            goalRef: parent.ref,
            goalVersion: 1,
          }),
        )
      ).message,
    ).toContain("leaves, not to branches");
  });

  it("摘要不泄漏原始目标正文", async () => {
    const goals = createGoalRegistry();
    const goal = await goals.propose({
      ...input,
      statement: "ship the acquisition announcement before Friday",
    });
    const summary = goals.summarize(goal.ref);
    expect(summary).not.toContain("acquisition");
    expect(summary).toContain(goal.ref.id);
  });

  it("取消下面的图不等于 Goal 消失", async () => {
    const goals = createGoalRegistry();
    const goal = await goals.propose(input);
    await goals.confirm(goal.ref);
    await goals.bind({ boardRef: mintRef("task-board", "b1"), goalRef: goal.ref, goalVersion: 1 });
    // 图取消了，Goal 仍在执行中——只有走 void 才作废。
    expect(goals.resolve(goal.ref).state).toBe("executing");
    expect((await goals.void(goal.ref)).state).toBe("void");
  });
});

// ── 任务图 ──
describe("任务图", () => {
  const good = {
    nodes: [
      { id: "read", title: "read the code", dependsOn: [], onFailure: "fail-dependents" as const },
      { id: "edit", title: "edit the test", dependsOn: ["read"], onFailure: "fail-dependents" as const },
      { id: "check", title: "run checks", dependsOn: ["edit"], onFailure: "block-for-human" as const },
    ],
  };

  it("整张成功：无入边的节点规范成可以开工", async () => {
    const boards = createTaskBoardStore(newId);
    const board = await boards.admit(good);
    expect(board.version).toBe(1);
    const byId = new Map(board.nodes.map((node) => [node.id, node]));
    expect(byId.get("read")?.state).toBe("ready");
    // 依赖还没成功的仍是未开始。
    expect(byId.get("edit")?.state).toBe("not-started");
  });

  it("环、悬空依赖、重复边、超预算、缺失败策略——整张为零", async () => {
    const boards = createTaskBoardStore(newId);
    const cases: [string, unknown][] = [
      [
        "cycle",
        {
          nodes: [
            { id: "a", title: "a", dependsOn: ["b"], onFailure: "fail-dependents" },
            { id: "b", title: "b", dependsOn: ["a"], onFailure: "fail-dependents" },
          ],
        },
      ],
      [
        "dangling",
        { nodes: [{ id: "a", title: "a", dependsOn: ["ghost"], onFailure: "fail-dependents" }] },
      ],
      [
        "duplicate-edge",
        {
          nodes: [
            { id: "a", title: "a", dependsOn: [], onFailure: "fail-dependents" },
            { id: "b", title: "b", dependsOn: ["a", "a"], onFailure: "fail-dependents" },
          ],
        },
      ],
      [
        "duplicate-id",
        {
          nodes: [
            { id: "a", title: "a", dependsOn: [], onFailure: "fail-dependents" },
            { id: "a", title: "a again", dependsOn: [], onFailure: "fail-dependents" },
          ],
        },
      ],
      [
        "no-policy",
        { nodes: [{ id: "a", title: "a", dependsOn: [], onFailure: undefined }] },
      ],
    ];
    for (const [name, proposal] of cases) {
      const error = await asyncFail(() => boards.admit(proposal as never));
      expect(error.code, name).toBe("TASKBOARD_PROPOSAL_INVALID");
      // **一个节点都不写。**
      expect(error.message, name).toContain("no node was written");
    }
    // 超预算。
    const big = {
      nodes: Array.from({ length: 5 }, (_, at) => ({
        id: `n${at}`,
        title: "n",
        dependsOn: [],
        onFailure: "fail-dependents" as const,
      })),
    };
    expect(
      (await asyncFail(() => boards.admit(big, { ...DEFAULT_BOARD_LIMITS, maxNodes: 4 }))).message,
    ).toContain("no node was written");
  });

  it("改节点要带当前版本", async () => {
    const boards = createTaskBoardStore(newId);
    const board = await boards.admit(good);
    const error = await asyncFail(() => boards.transition({ ref: board.ref, expectedVersion: 99, nodeId: "read", to: "running" }));
    expect(error.code).toBe("TASKBOARD_CONFLICT");
    expect(error.message).toContain("nothing changed");
  });

  it("报一个节点已经在的状态只记进展，不算冲突；显式转换仍然严格", async () => {
    const boards = createTaskBoardStore(newId);
    let board = await boards.admit(good);
    board = await boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "read", by: undefined, note: "started", atMs: 1, to: "running" });
    board = await boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "read", by: undefined, note: "two callers found", atMs: 2, to: "running" });
    const read = board.nodes.find((node) => node.id === "read");
    expect(read?.state).toBe("running");
    expect(read?.reports.map((report) => report.note)).toEqual(["started", "two callers found"]);
    const error = await asyncFail(() => boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "read", to: "running" }));
    expect(error.message).toContain("cannot become running");
  });

  it("依赖没满足不得调度", async () => {
    const boards = createTaskBoardStore(newId);
    const board = await boards.admit(good);
    const error = await asyncFail(() => boards.transition({ ref: board.ref, expectedVersion: 1, nodeId: "edit", to: "running" }));
    expect(error.message).toContain("still depends on read");
  });

  it("失败按进图时冻住的策略连带", async () => {
    const boards = createTaskBoardStore(newId);
    let board = await boards.admit({
      nodes: [
        { id: "a", title: "a", dependsOn: [], onFailure: "cancel-dependents" },
        { id: "b", title: "b", dependsOn: ["a"], onFailure: "fail-dependents" },
        { id: "c", title: "c", dependsOn: ["b"], onFailure: "fail-dependents" },
      ],
    });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "a", to: "running" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "a", to: "failed" });
    const byId = new Map(board.nodes.map((node) => [node.id, node]));
    // a 的策略是「连带取消」，所以后面两个都被取消——**而不是失败**。
    expect(byId.get("b")?.state).toBe("cancelled");
    expect(byId.get("c")?.state).toBe("cancelled");
  });

  it("block-for-human 不连带——它既没成功也没失败", async () => {
    const boards = createTaskBoardStore(newId);
    let board = await boards.admit({
      nodes: [
        { id: "a", title: "a", dependsOn: [], onFailure: "block-for-human" },
        { id: "b", title: "b", dependsOn: ["a"], onFailure: "fail-dependents" },
      ],
    });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "a", to: "running" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "a", to: "blocked" });
    const byId = new Map(board.nodes.map((node) => [node.id, node]));
    expect(byId.get("a")?.state).toBe("blocked");
    // 后面那个还在等，没被判死。
    expect(byId.get("b")?.state).toBe("not-started");
  });

  it("终态图拒绝新的改图", async () => {
    const boards = createTaskBoardStore(newId);
    let board = await boards.admit({
      nodes: [{ id: "a", title: "a", dependsOn: [], onFailure: "fail-dependents" }],
    });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "a", to: "running" });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "a", to: "succeeded" });
    expect(board.terminal).toBe(true);
    expect(
      (
        await asyncFail(() =>
          boards.transition({
            ref: board.ref,
            expectedVersion: board.version,
            nodeId: "a",
            to: "failed",
          }),
        )
      ).message,
    ).toContain("terminal");
  });
});

// ── 投递 ──
describe("投递", () => {
  const to = mintRef("session", "child");
  const from = mintRef("session", "parent");

  function box(canReceive = true) {
    return createDeliveryBox({ newId, canReceive: () => canReceive });
  }

  it("送达 ≠ 接受 ≠ 完成，三个状态各有回执", async () => {
    const delivery = box();
    let envelope = delivery.send(
      { to, from, kind: "request", body: "please look at the login tests", idempotencyKey: "k1" },
      0,
    );
    expect(envelope.state).toBe("queued");
    envelope = delivery.markDelivered(envelope.ref, 1);
    expect(envelope.state).toBe("delivered");
    envelope = delivery.respond(envelope.ref, true, 2);
    // **接受不是完成。**
    expect(envelope.state).toBe("accepted");
    envelope = delivery.complete(envelope.ref, 3);
    expect(envelope.state).toBe("completed");
  });

  it("状态机不许跳级", async () => {
    const delivery = box();
    const envelope = delivery.send({ to, from, kind: "notice", body: "hi", idempotencyKey: "k1" }, 0);
    // 还没送到就想接受。
    expect(sync(() => delivery.respond(envelope.ref, true, 1)).code).toBe("DELIVERY_CONFLICT");
    // 还没接受就想完成。
    expect(sync(() => delivery.complete(envelope.ref, 1)).code).toBe("DELIVERY_CONFLICT");
  });

  it("收件人不存在时发出前拒绝，不入队再退", async () => {
    const delivery = box(false);
    const error = sync(() =>
      delivery.send({ to, from, kind: "notice", body: "hi", idempotencyKey: "k1" }, 0),
    );
    expect(error.code).toBe("DELIVERY_RECIPIENT_INVALID");
    expect(error.message).toContain("nothing was queued");
    expect(delivery.inboxOf(to)).toEqual([]);
  });

  it("取消之后的迟到答复只记录，不改业务对象", async () => {
    const delivery = box();
    const envelope = delivery.send({ to, from, kind: "request", body: "go", idempotencyKey: "k1" }, 0);
    const cancelled = delivery.cancel(envelope.ref);
    expect(cancelled.state).toBe("cancelled");

    const late = delivery.recordLate(envelope.ref, "the child finished after the cancel");
    // **状态一个字都不动。**
    expect(late.state).toBe("cancelled");
    expect(late.lateReplies).toHaveLength(1);
  });

  it("还开着的信不许当迟到答复记", async () => {
    const delivery = box();
    const envelope = delivery.send({ to, from, kind: "request", body: "go", idempotencyKey: "k1" }, 0);
    expect(sync(() => delivery.recordLate(envelope.ref, "x")).message).toContain("still open");
  });

  it("信里不许带密钥或裸路径", async () => {
    const delivery = box();
    for (const body of ["use token_abcdefgh1234 to fetch", "read /Users/someone/notes.txt"]) {
      const error = sync(() => delivery.send({ to, from, kind: "notice", body, idempotencyKey: newId() }, 0));
      expect(error.code).toBe("DELIVERY_BODY_UNSAFE");
      expect(error.message).toContain("nothing was queued");
    }
  });

  it("同键同内容只一条，内容不同冲突", async () => {
    const delivery = box();
    const first = delivery.send({ to, from, kind: "notice", body: "a", idempotencyKey: "same" }, 0);
    const again = delivery.send({ to, from, kind: "notice", body: "a", idempotencyKey: "same" }, 0);
    expect(again.ref.id).toBe(first.ref.id);
    expect(
      sync(() => delivery.send({ to, from, kind: "notice", body: "b", idempotencyKey: "same" }, 0)).code,
    ).toBe("DELIVERY_CONFLICT");
  });

  it("TTL 到点就是过期，用传进来的时刻判", async () => {
    const delivery = box();
    const envelope = delivery.send(
      { to, from, kind: "notice", body: "a", idempotencyKey: "k1", ttlMs: 100 },
      0,
    );
    expect(delivery.markDelivered(envelope.ref, 50).state).toBe("delivered");
    // 拨到过期之后就不能再答。
    expect(sync(() => delivery.respond(envelope.ref, true, 200)).message).toContain("expired");
  });

  it("跳数上限挡住来回弹", async () => {
    const delivery = box();
    expect(
      sync(() => delivery.send({ to, from, kind: "handoff", body: "a", idempotencyKey: "k1", hops: 4 }, 0))
        .code,
    ).toBe("DELIVERY_LIMIT_EXCEEDED");
  });
});

// ── Character ──
describe("Character", () => {
  const explorer = {
    id: "explorer",
    version: 1,
    name: "Explorer",
    role: "reads",
    tools: ["read", "search"],
    posture: { sandbox: "read-only" as const },
  };

  it("完全关掉也能干活——默认执行者就是「这一次本来有什么」", async () => {
    const frozen = defaultExecutor({ ceilingTools: ["read", "write"] });
    expect(frozen.tools).toEqual(["read", "write"]);
    // 它没有额外的东西，也不带记忆策略。
    expect(frozen.posture).toBeUndefined();
    expect(frozen.memoryPolicy).toEqual({ recall: false, write: false });
  });

  it("档案只能收紧：要的工具比天花板宽是扩权尝试", async () => {
    const characters = createCharacterRegistry();
    const greedy = characters.create({ ...explorer, id: "greedy", tools: ["read", "run-command"] });
    characters.publish(greedy.ref);
    const error = sync(() =>
      characters.freeze({
        ref: greedy.ref,
        ceilingTools: ["read", "search"],
        ceilingSandbox: "workspace-write",
      }),
    );
    expect(error.code).toBe("CHARACTER_ESCALATION");
    expect(error.message).toContain("can only be narrowed");
  });

  it("不能靠档案扩大沙箱", async () => {
    const characters = createCharacterRegistry();
    const wide = characters.create({
      ...explorer,
      id: "wide",
      tools: ["read"],
      posture: { sandbox: "danger-full-access" },
    });
    characters.publish(wide.ref);
    const error = sync(() =>
      characters.freeze({ ref: wide.ref, ceilingTools: ["read"], ceilingSandbox: "workspace-write" }),
    );
    expect(error.code).toBe("CHARACTER_ESCALATION");
    expect(error.message).toContain("cannot widen");
  });

  it("档案比天花板窄时就用窄的", async () => {
    const characters = createCharacterRegistry();
    const character = characters.create(explorer);
    characters.publish(character.ref);
    const frozen = characters.freeze({
      ref: character.ref,
      ceilingTools: ["read", "search", "write"],
      ceilingSandbox: "workspace-write",
    });
    // 天花板有 write，档案没要——所以没有。
    expect([...frozen.tools].sort()).toEqual(["read", "search"]);
  });

  it("草案不能用，只有已发布的能冻住", async () => {
    const characters = createCharacterRegistry();
    const character = characters.create(explorer);
    expect(
      sync(() =>
        characters.freeze({ ref: character.ref, ceilingTools: ["read"], ceilingSandbox: "read-only" }),
      ).message,
    ).toContain("draft");
  });

  it("内置目录 App 可以整份关掉", async () => {
    expect(createCharacterRegistry().list()).toEqual([]);
    expect(createCharacterRegistry({ includeBuiltIns: true }).list().length).toBeGreaterThan(0);
  });

  it("注销之后已经冻住的那份不受影响", async () => {
    const characters = createCharacterRegistry();
    const character = characters.create(explorer);
    characters.publish(character.ref);
    const frozen = characters.freeze({
      ref: character.ref,
      ceilingTools: ["read", "search"],
      ceilingSandbox: "read-only",
    });
    characters.unregister(character.ref);
    // 冻住的那份还是那份。
    expect([...frozen.tools].sort()).toEqual(["read", "search"]);
    expect(sync(() => characters.resolve(character.ref)).code).toBe("CHARACTER_NOT_FOUND");
  });
});

// ── Memory ──
describe("Memory", () => {
  function store() {
    return createMemoryStore({ newId });
  }

  it("写入、按作用域召回、带出处", async () => {
    const memory = store();
    await memory.write({ scope: "app", owner: "a1", text: "this project uses pnpm", origin: "user said so" });
    await memory.write({ scope: "session", owner: "s1", text: "unrelated", origin: "elsewhere" });

    const recalled = memory.recall({ scope: "app", owner: "a1", keywords: ["pnpm"] });
    expect(recalled.hits).toHaveLength(1);
    expect(recalled.hits[0]?.entry.origin).toBe("user said so");
    // 作用域彼此隔离。
    expect(memory.recall({ scope: "session", owner: "s1", keywords: ["pnpm"] }).hits).toEqual([]);
  });

  it("没有向量后端时关键词仍可用，而且回执如实说没向量化", async () => {
    const memory = store();
    await memory.write({ scope: "app", owner: "a1", text: "uses pnpm", origin: "o" });
    const recalled = memory.recall({ scope: "app", owner: "a1", keywords: ["pnpm"] });
    expect(recalled.hits).toHaveLength(1);
    expect(recalled.hits[0]?.by).toBe("keyword");
    // **不假装已经向量化。**
    expect(recalled.vectorised).toBe(false);
  });

  it("**空正文的条目写不进去**", async () => {
    /*
     * 一条没有正文的记忆召回时是一段空白——注入之后模型看到的是
     * 一句什么都没说的「事实」，而它仍然带着出处，看起来像真的。
     */
    const memory = store();
    expect(
      (await asyncFail(() => memory.write({ scope: "app", owner: "a", text: "   ", origin: "chat" })))
        .code,
    ).toBe("MEMORY_NOT_FOUND");
    expect(memory.list({ scope: "app", owner: "a" })).toEqual([]);
  });

  it("缺出处的条目写不进去", async () => {
    const memory = store();
    expect((await asyncFail(() => memory.write({ scope: "app", owner: "a", text: "x", origin: "  " }))).message).toContain(
      "where it came from",
    );
  });

  it("删了持久条目，热缓存里那条必须失效", async () => {
    const memory = store();
    const entry = await memory.write({ scope: "app", owner: "a1", text: "uses pnpm", origin: "o" });
    // 召回一次，进工作集。
    memory.recall({ scope: "app", owner: "a1", keywords: ["pnpm"] });
    expect(memory.cacheSize).toBe(1);

    await memory.remove(entry.ref, { expectedVersion: 1, operationId: "remove-555" });
    // **缓存里那条没了**——否则用户会看到自己删掉的东西被再次注入。
    expect(memory.cacheSize).toBe(0);
    expect(memory.recall({ scope: "app", owner: "a1", keywords: ["pnpm"] }).hits).toEqual([]);
    // 墓碑对读者就是「没有」。
    expect(memory.get(entry.ref)).toBeUndefined();
  });

  it("改了持久条目，缓存不得继续返回旧正文", async () => {
    const memory = store();
    const entry = await memory.write({ scope: "app", owner: "a1", text: "uses npm", origin: "o" });
    memory.recall({ scope: "app", owner: "a1", keywords: ["npm"] });
    await memory.update(entry.ref, { text: "uses pnpm" }, { expectedVersion: 1, operationId: "update-567" });
    expect(memory.cacheSize).toBe(0);
    expect(memory.recall({ scope: "app", owner: "a1", keywords: ["pnpm"] }).hits[0]?.entry.text).toBe(
      "uses pnpm",
    );
  });

  it("预算不够先裁缓存——裁掉不等于删持久", async () => {
    const memory = store();
    await memory.write({ scope: "app", owner: "a1", text: "a".repeat(50), origin: "o" });
    await memory.write({ scope: "app", owner: "a1", text: "b".repeat(50), origin: "o" });
    const recalled = memory.recall({ scope: "app", owner: "a1" });
    const items = memory.toContextItems(recalled, 60);
    // 只放得下一条。
    expect(items).toHaveLength(1);
    // **持久库里还是两条。**
    expect(memory.list({ scope: "app", owner: "a1" })).toHaveLength(2);
  });

  it("有向量后端时回执说向量化了", async () => {
    const memory = createMemoryStore({
      newId,
      vector: (_query, entries) => entries.map((entry) => ({ entry, score: 0.9, by: "vector" as const })),
    });
    await memory.write({ scope: "app", owner: "a1", text: "x", origin: "o" });
    const recalled = memory.recall({ scope: "app", owner: "a1" });
    expect(recalled.vectorised).toBe(true);
    expect(recalled.hits[0]?.by).toBe("vector");
  });
});

describe("提炼", () => {
  /** 候选一定在（`enabled` 打开时），所以这里断言而不是可选链下去。 */
  function must<T>(value: T | undefined): T {
    if (value === undefined) {
      throw new Error("Expected a candidate.");
    }
    return value;
  }

  it("默认关：调用次数为零", async () => {
    const memory = createMemoryStore({ newId });
    const inbox = createExtractionInbox({ store: memory, newId });
    expect(inbox.enabled).toBe(false);
    // 关着就是什么也不做，不是「记下来不写」。
    expect(inbox.propose({ text: "uses pnpm", origin: "chat", suggestedScope: "app" })).toBeUndefined();
    expect(inbox.list()).toEqual([]);
  });

  it("打开后出候选，但入库次数仍为零——要人明确接受", async () => {
    const memory = createMemoryStore({ newId });
    const inbox = createExtractionInbox({ store: memory, newId, enabled: true });
    const candidate = inbox.propose({ text: "uses pnpm", origin: "chat", suggestedScope: "app" });
    expect(candidate).toBeDefined();
    expect(candidate?.accepted).toBe(false);
    // **没点接受，库里一条都没有。**
    expect(memory.list({ scope: "app", owner: "a1" })).toEqual([]);

    const entry = await inbox.accept(must(candidate).ref, "a1");
    // 接受走的是**同一个写入口**——所以召回得到。
    expect(memory.get(entry.ref)?.text).toBe("uses pnpm");
    expect(memory.recall({ scope: "app", owner: "a1", keywords: ["pnpm"] }).hits).toHaveLength(1);
  });

  it("同一句话不会变成一堆候选", async () => {
    const memory = createMemoryStore({ newId });
    const inbox = createExtractionInbox({ store: memory, newId, enabled: true });
    inbox.propose({ text: "uses pnpm", origin: "chat", suggestedScope: "app" });
    expect(inbox.propose({ text: "uses pnpm", origin: "chat", suggestedScope: "app" })).toBeUndefined();
    expect(inbox.list()).toHaveLength(1);
  });

  it("同一个候选不能被接受两次", async () => {
    const memory = createMemoryStore({ newId });
    const inbox = createExtractionInbox({ store: memory, newId, enabled: true });
    const candidate = inbox.propose({ text: "x", origin: "chat", suggestedScope: "app" });
    await inbox.accept(must(candidate).ref, "a1");
    expect((await asyncFail(() => inbox.accept(must(candidate).ref, "a1"))).code).toBe(
      "MEMORY_NOT_ACCEPTED",
    );
  });

  it("丢弃的候选不入库", async () => {
    const memory = createMemoryStore({ newId });
    const inbox = createExtractionInbox({ store: memory, newId, enabled: true });
    const candidate = inbox.propose({ text: "x", origin: "chat", suggestedScope: "app" });
    inbox.discard(must(candidate).ref);
    expect(inbox.list()).toEqual([]);
    expect(memory.list({ scope: "app", owner: "a1" })).toEqual([]);
  });
});

// ── Artifact ──
describe("Artifact", () => {
  function registry() {
    return createArtifactRegistry({ newId });
  }

  it("未登记的类型 fail-closed，不猜", async () => {
    const artifacts = registry();
    const error = await asyncFail(() => artifacts.create({ type: "recipe", title: "x" }));
    expect(error.code).toBe("ARTIFACT_TYPE_UNKNOWN");
    expect(error.message).toContain("nothing was written");
    // 内建那几种在。
    expect(artifacts.types().map((type) => type.name)).toEqual(
      BUILT_IN_ARTIFACT_TYPES.map((type) => type.name),
    );
  });

  it("索引不许夹带密钥或长正文", async () => {
    const artifacts = registry();
    expect(
      (await asyncFail(() => artifacts.create({ type: "note", title: "x", index: { apiToken: "sk-live" } }))).code,
    ).toBe("ARTIFACT_TYPE_UNKNOWN");
    expect(
      (
        await asyncFail(() =>
          artifacts.create({ type: "note", title: "x", index: { body: "y".repeat(300) } }),
        )
      ).message,
    ).toContain("body resource");
  });

  it("收获默认停在候选，Agent 自己不能标成已发布", async () => {
    const artifacts = registry();
    const candidate = await artifacts.harvest({
      type: "knowledge",
      title: "the login flow retries twice",
      origin: "run r1",
    });
    expect(candidate.state).toBe("candidate");
    // 没过权限就不动。
    expect((await asyncFail(() => artifacts.promote(candidate.ref, false))).message).toContain(
      "still a candidate",
    );
    expect((await artifacts.promote(candidate.ref, true)).state).toBe("published");
  });

  it("丢弃候选不影响正式资产", async () => {
    const artifacts = registry();
    const published = await artifacts.create({ type: "note", title: "keep me" });
    const candidate = await artifacts.harvest({ type: "note", title: "drop me", origin: "o" });
    await artifacts.discard(candidate.ref);
    await artifacts.discard(published.ref);
    expect(artifacts.get(candidate.ref)).toBeUndefined();
    // 正式的还在——`discard` 只对候选生效。
    expect(artifacts.get(published.ref)?.title).toBe("keep me");
  });

  it("预览过期就零写入", async () => {
    const artifacts = registry();
    const artifact = await artifacts.create({ type: "note", title: "before" });
    const preview = artifacts.preview({ ref: artifact.ref, title: "after", nowMs: 0, ttlMs: 100 });
    const error = await asyncFail(() => artifacts.commit(preview, 200));
    expect(error.code).toBe("ARTIFACT_PREVIEW_STALE");
    expect(error.message).toContain("Nothing was written");
    expect(artifacts.get(artifact.ref)?.title).toBe("before");
  });

  it("别人改过就零写入", async () => {
    const artifacts = registry();
    const artifact = await artifacts.create({ type: "note", title: "before" });
    const mine = artifacts.preview({ ref: artifact.ref, title: "mine", nowMs: 0 });
    const theirs = artifacts.preview({ ref: artifact.ref, title: "theirs", nowMs: 0 });
    await artifacts.commit(theirs, 1);
    // 我的预览是在他们改之前拿的。
    expect((await asyncFail(() => artifacts.commit(mine, 2))).code).toBe("ARTIFACT_PREVIEW_STALE");
    expect(artifacts.get(artifact.ref)?.title).toBe("theirs");
  });

  it("确认后能回退到确认前", async () => {
    const artifacts = registry();
    const artifact = await artifacts.create({ type: "note", title: "before" });
    await artifacts.commit(artifacts.preview({ ref: artifact.ref, title: "after", nowMs: 0 }), 1);
    expect(artifacts.get(artifact.ref)?.title).toBe("after");
    expect((await artifacts.revert(artifact.ref)).title).toBe("before");
  });

  it("不能回退的类别要说出来，不假装成功", async () => {
    const artifacts = registry();
    artifacts.registerType({ name: "audit-record", revertible: false });
    const artifact = await artifacts.create({ type: "audit-record", title: "before" });
    await artifacts.commit(artifacts.preview({ ref: artifact.ref, title: "after", nowMs: 0 }), 1);
    const error = await asyncFail(() => artifacts.revert(artifact.ref));
    expect(error.code).toBe("ARTIFACT_NOT_REVERTIBLE");
    expect(error.message).toContain("nothing changed");
    expect(artifacts.get(artifact.ref)?.title).toBe("after");
  });
});

// ── Source ──
describe("资料源", () => {
  const chunks = [
    { id: "c1", text: "the login flow retries twice", origin: "docs/login.md#1" },
    { id: "c2", text: "the logout flow does not retry", origin: "docs/login.md#2" },
  ];

  function registered() {
    const sources = createSourceRegistry();
    const source = sources.register({
      id: "docs",
      kind: "local-directory",
      label: "Project docs",
      rootRef: mintRef("authorized-root", "root-1"),
    });
    return { sources, source };
  }

  it("本地来源必须给不透明根引用，不给路径", async () => {
    const sources = createSourceRegistry();
    const error = sync(() => sources.register({ id: "docs", kind: "local-directory", label: "l" }));
    expect(error.code).toBe("SOURCE_INGEST_DENIED");
    expect(error.message).toContain("not a path");
  });

  it("全部成功才切就绪指针", async () => {
    const { sources, source } = registered();
    // 还没建索引，搜不了。
    expect(sync(() => sources.search({ ref: source.ref, query: "login" })).code).toBe(
      "SOURCE_INDEX_NOT_READY",
    );

    const build = sources.build({ ref: source.ref, chunks });
    expect(build.ready).toBe(true);
    expect(sources.get(source.ref).readyRevision).toBe(1);
    expect(sources.search({ ref: source.ref, query: "login" }).hits).toHaveLength(1);
  });

  it("有坏块就不切，旧的就绪版本继续服务", async () => {
    const { sources, source } = registered();
    sources.build({ ref: source.ref, chunks });
    expect(sources.get(source.ref).readyRevision).toBe(1);

    // 第二版里有一块太大。
    const second = sources.build({
      ref: source.ref,
      chunks: [...chunks, { id: "c3", text: "x".repeat(5000), origin: "docs/big.md" }],
    });
    expect(second.ready).toBe(false);
    expect(second.quarantined.map((row) => row.id)).toEqual(["c3"]);
    // **就绪指针没动**——搜索还打第一版。
    expect(sources.get(source.ref).readyRevision).toBe(1);
    expect(sources.search({ ref: source.ref, query: "login" }).revision).toBe(1);
  });

  it("取消的半成品不是就绪", async () => {
    const { sources, source } = registered();
    const build = sources.build({
      ref: source.ref,
      chunks: [{ id: "c1", text: "x", origin: "" }],
    });
    expect(build.ready).toBe(false);
    sources.abandon(source.ref, build.revision);
    expect(sources.get(source.ref).readyRevision).toBeUndefined();
  });

  it("游标绑查询和版本，漂移则重开", async () => {
    const { sources, source } = registered();
    sources.build({ ref: source.ref, chunks });
    const first = sources.search({ ref: source.ref, query: "flow", limit: 1 });
    expect(first.hits).toHaveLength(1);
    expect(first.cursor).toBeDefined();

    // 换个查询词拿旧游标。
    expect(
      sync(() => sources.search({ ref: source.ref, query: "retry", cursor: first.cursor as string }))
        .code,
    ).toBe("SOURCE_CURSOR_STALE");
    // 同一个查询接着翻是可以的。
    expect(
      sources.search({ ref: source.ref, query: "flow", cursor: first.cursor as string }).hits,
    ).toHaveLength(1);
  });

  it("引用钉死源+版本+块，撤掉之后在出网前失败", async () => {
    const { sources, source } = registered();
    sources.build({ ref: source.ref, chunks });
    const citation = { sourceRef: source.ref, revision: 1, chunkIds: ["c1"] };
    expect(() => sources.assertCitationUsable(citation)).not.toThrow();

    sources.revoke(source.ref);
    const error = sync(() => sources.assertCitationUsable(citation));
    expect(error.code).toBe("SOURCE_REVISION_REVOKED");
    // **不能拿旧块继续装。**
    expect(error.message).toContain("was not sent");
  });

  it("引用了不在那一版里的块也失败", async () => {
    const { sources, source } = registered();
    sources.build({ ref: source.ref, chunks });
    const error = sync(() =>
      sources.assertCitationUsable({ sourceRef: source.ref, revision: 1, chunkIds: ["c1", "ghost"] }),
    );
    expect(error.message).toContain("ghost");
  });

  it("命中带出处", async () => {
    const { sources, source } = registered();
    sources.build({ ref: source.ref, chunks });
    const hit = sources.search({ ref: source.ref, query: "login" }).hits[0];
    expect(hit?.chunk.origin).toBe("docs/login.md#1");
  });
});
