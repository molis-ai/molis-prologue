import { describe, expect, it } from "vitest";
import { createGoalRegistry, createTaskBoardStore, DEFAULT_PLAN_LIMITS, type GoalTreeProposal, type PrologueError } from "../src/index.js";
import { goalInputsFrom, planGoals, planTasks } from "../src/experimental.js";
import { boardOf } from "./support/boards.js";

/** 「重构这三个模块」。 */
const INTENT = ["把 auth 拆出来", "把 billing 拆出来", "把日志统一"];

const TREE: GoalTreeProposal = {
  nodes: [
    { id: "split", statement: "把纠缠的三块拆开" },
    { id: "auth", statement: "auth 独立", parent: "split" },
    { id: "billing", statement: "billing 独立", parent: "split" },
  ],
  uncovered: ["把日志统一"],
};

let seq = 0;
const goals = () => createGoalRegistry();
void seq;

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

describe("目标计划器只出提案", () => {
  it("**产出有界目标树,而且不写登记表**", () => {
    /*
     * 这个函数**拿不到登记表**——参数里没有它。「不写」因此是结构上
     * 的事实，不是一条被拦住的分支。
     */
    const plan = planGoals({ intent: INTENT, proposal: TREE });
    expect(plan.proposal.nodes).toHaveLength(3);
    // 叶子标出来了：任务计划器只吃这几个。
    expect(plan.leaves).toEqual(["auth", "billing"]);
  });

  it("**覆盖判断说得出哪些意图没做到**", () => {
    // 空数组和「没算过」是两回事，所以它必填。
    const plan = planGoals({ intent: INTENT, proposal: TREE });
    expect(plan.proposal.uncovered).toEqual(["把日志统一"]);
  });

  it("**编一条没覆盖的出来就拒**", () => {
    /*
     * 那份「哪些没做到」的清单正是人判断「这棵树够不够」的依据；
     * 编得出来的话它就没法信了。
     */
    const error = fail(() =>
      planGoals({ intent: INTENT, proposal: { ...TREE, uncovered: ["从没提过的事"] } }),
    );
    expect(error.code).toBe("PLAN_INVALID");
    expect(error.message).toContain("never asked for");
  });

  it.each([
    ["空树", { nodes: [], uncovered: [] }],
    [
      "id 重名",
      {
        nodes: [
          { id: "a", statement: "x" },
          { id: "a", statement: "y" },
        ],
        uncovered: [],
      },
    ],
    ["自己是自己的父亲", { nodes: [{ id: "a", statement: "x", parent: "a" }], uncovered: [] }],
    ["悬空父节点", { nodes: [{ id: "a", statement: "x", parent: "nope" }], uncovered: [] }],
    [
      "父子成环",
      {
        nodes: [
          { id: "a", statement: "x", parent: "b" },
          { id: "b", statement: "y", parent: "a" },
        ],
        uncovered: [],
      },
    ],
    [
      "超节点数",
      {
        nodes: Array.from({ length: DEFAULT_PLAN_LIMITS.maxNodes + 1 }, (_, at) => ({
          id: `n${at}`,
          statement: "x",
        })),
        uncovered: [],
      },
    ],
  ])("**%s → 提案本身失败**", (_name, proposal) => {
    expect(fail(() => planGoals({ intent: [], proposal: proposal as GoalTreeProposal })).code).toBe(
      "PLAN_INVALID",
    );
  });

  it("**成环那两条报的是「环」,不是「太深」**", () => {
    /*
     * 深度那道门也拦得住成环（顺着父亲往上走永远走不完），但那时报
     * 出来的是「太深」——而一个把父子接反了的人会去删层级，删完还是
     * 那个错。**报什么和拦不拦一样要紧。**
     */
    expect(
      fail(() =>
        planGoals({
          intent: [],
          proposal: { nodes: [{ id: "a", statement: "x", parent: "a" }], uncovered: [] },
        }),
      ).message,
    ).toContain("its own parent");
    expect(
      fail(() =>
        planGoals({
          intent: [],
          proposal: {
            nodes: [
              { id: "a", statement: "x", parent: "b" },
              { id: "b", statement: "y", parent: "a" },
            ],
            uncovered: [],
          },
        }),
      ).message,
    ).toContain("parent cycle");
  });

  it("**太深也拒,而且报的是「太深」**", () => {
    // 一棵没有底的树不是计划。
    const nodes = Array.from({ length: DEFAULT_PLAN_LIMITS.maxDepth + 2 }, (_, at) => ({
      id: `n${at}`,
      statement: "x",
      ...(at === 0 ? {} : { parent: `n${at - 1}` }),
    }));
    const error = fail(() => planGoals({ intent: [], proposal: { nodes, uncovered: [] } }));
    expect(error.code).toBe("PLAN_INVALID");
    expect(error.message).toContain("levels deep");
  });

  it("**提案里没有任何一样能被当成指令的东西**", () => {
    /*
     * 它是模型产出，属于不可信输入。类型上只有 id 和人读的句子——
     * 没有引用、没有权限、没有工具名。
     */
    const plan = planGoals({ intent: INTENT, proposal: TREE });
    const keys = new Set(plan.proposal.nodes.flatMap((one) => Object.keys(one)));
    expect([...keys].sort()).toEqual(["id", "parent", "statement"]);
  });
});

describe("提案要人确认才落盘", () => {
  it("**不确认就什么也没发生**", async () => {
    const registry = goals();
    planGoals({ intent: INTENT, proposal: TREE });
    // 规划完了，登记表里一条都没有。
    expect(() => registry.resolve({ kind: "goal", id: "auth@1" } as never)).toThrow();
  });

  it("**确认走的是登记表自己的入口**", async () => {
    // 这里不新增第二条写入路径。
    const registry = goals();
    const plan = planGoals({ intent: INTENT, proposal: TREE });
    const inputs = goalInputsFrom(plan, 1);
    expect(inputs.map((one) => one.id)).toEqual(["split", "auth", "billing"]);
    const one = await registry.propose(inputs[1]!);
    expect(one.state).toBe("draft");
  });

  it("**没写验收条件的补一条说得清的占位**", () => {
    /*
     * 登记表要求至少一条——没有验收条件的 Goal，「达成」只能靠谁说
     * 一句。占位那条要让人一眼看出它需要填。
     */
    const plan = planGoals({ intent: INTENT, proposal: TREE });
    const inputs = goalInputsFrom(plan, 1);
    expect(inputs[0]?.acceptance).toEqual([
      { id: "unspecified", statement: "No acceptance condition was written yet." },
    ]);
  });

  it("写了的就用写的那几条", () => {
    const plan = planGoals({
      intent: [],
      proposal: {
        nodes: [
          {
            id: "a",
            statement: "x",
            acceptance: [{ id: "a1", statement: "测试是绿的" }],
          },
        ],
        uncovered: [],
      },
    });
    expect(goalInputsFrom(plan, 2)[0]?.acceptance).toEqual([
      { id: "a1", statement: "测试是绿的" },
    ]);
  });
});

describe("任务计划器只吃已确认的可执行叶子", () => {
  const LEAF = {
    id: "ship-auth",
    version: 1,
    statement: "auth 独立",
    constraints: [],
    acceptance: [{ id: "a1", statement: "测试是绿的" }],
  };
  const STEPS = [
    { id: "read", title: "读那三个文件" },
    { id: "move", title: "搬出去", dependsOn: ["read"] },
  ];

  const failAsync = (go: () => Promise<unknown>): Promise<PrologueError> =>
    go().then(
      () => {
        throw new Error("expected a failure");
      },
      (error: unknown) => error as PrologueError,
    );

  it("**没确认的叶子不给规划**", async () => {
    /*
     * 「确认前任务图、Run、Agent 的写入次数为零」是 Goal 那一册的
     * 规矩；这里是它在计划这一侧的样子——连提案都不出。
     */
    const registry = goals();
    const goal = await registry.propose(LEAF);
    const error = fail(() => planTasks({ goals: registry, goalRef: goal.ref, steps: STEPS }));
    expect(error.code).toBe("PLAN_NOT_CONFIRMED");
    expect(error.message).toContain("draft");
  });

  it("**确认之后才出得来**", async () => {
    const registry = goals();
    const goal = await registry.propose(LEAF);
    await registry.confirm(goal.ref);
    const proposal = planTasks({ goals: registry, goalRef: goal.ref, steps: STEPS });
    expect(proposal.map((one) => one.id)).toEqual(["read", "move"]);
    expect(proposal[1]?.dependsOn).toEqual(["read"]);
  });

  it("**不是叶子的不给规划**", async () => {
    // 给一棵中间节点排步骤，等于绕过它下面那几支。
    const registry = goals();
    const parent = await registry.propose(LEAF);
    await registry.confirm(parent.ref);
    await registry.propose({ ...LEAF, id: "child", parent: parent.ref });
    const error = fail(() => planTasks({ goals: registry, goalRef: parent.ref, steps: STEPS }));
    expect(error.code).toBe("PLAN_NOT_CONFIRMED");
    expect(error.message).toContain("not a leaf");
    void failAsync;
  });

  it("**没写失败策略就取最保守的那个**", async () => {
    /*
     * 「卡住等人」比「连带失败」保守：后者会替人把一串步骤判死，
     * 而模型没写这一栏多半是没想过，不是想好了要连带。
     */
    const registry = goals();
    const goal = await registry.propose(LEAF);
    await registry.confirm(goal.ref);
    const proposal = planTasks({ goals: registry, goalRef: goal.ref, steps: STEPS });
    expect(proposal.every((one) => one.onFailure === "block-for-human")).toBe(true);
  });

  it("**非法提案时登记表零变更**", async () => {
    const registry = goals();
    const boards = createTaskBoardStore(() => "b-1");
    const goal = await registry.propose(LEAF);
    await registry.confirm(goal.ref);
    // 空步骤、超界都出不来提案。
    expect(fail(() => planTasks({ goals: registry, goalRef: goal.ref, steps: [] })).code).toBe(
      "PLAN_INVALID",
    );
    expect(
      fail(() =>
        planTasks({
          goals: registry,
          goalRef: goal.ref,
          steps: Array.from({ length: DEFAULT_PLAN_LIMITS.maxNodes + 1 }, (_, at) => ({
            id: `s${at}`,
            title: "x",
          })),
        }),
      ).code,
    ).toBe("PLAN_INVALID");
    // 图那一侧一张都没有。
    expect(() => boards.get({ kind: "task-board", id: "b-1" } as never)).toThrow();
    // Goal 还是确认状态，一点没动。
    expect(registry.resolve(goal.ref).state).toBe("confirmed");
  });

  it("**提案出来之后仍要走图自己的写入口**", async () => {
    // 这里不新增第二条写入路径：提案是数据，进图是 `add`。
    const registry = goals();
    const boards = createTaskBoardStore(() => "b-2");
    const goal = await registry.propose(LEAF);
    await registry.confirm(goal.ref);
    const proposal = planTasks({ goals: registry, goalRef: goal.ref, steps: STEPS });
    const board = await boardOf(boards, { nodes: proposal });
    expect(board.nodes.map((one) => one.id)).toEqual(["read", "move"]);
  });
});
