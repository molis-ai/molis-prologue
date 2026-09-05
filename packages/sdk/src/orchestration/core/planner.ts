import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { GoalInput, GoalRegistry } from "./goal.js";
import type { BoardProposal, FailurePolicy, NodeProposal } from "./taskboard.js";

/**
 * 两种**只出提案**的计划器。
 *
 * 不拥有：Goal 登记表、任务图本身、验收条件、离开计划确认。
 *
 * 关键是「只出提案」这半句：这两个函数**没有任何一条通往写入口的
 * 路**——它们的返回值是数据，登记表的写入口在别处。参考引擎里让
 * 计划器直接把图写进去然后开跑的，模型一旦规划错就直接改了世界。
 */

/** 一份提案的上界。**这不是旋钮**——一棵没有底的树不是计划。 */
export interface PlanLimits {
  readonly maxNodes: number;
  readonly maxDepth: number;
}

export const DEFAULT_PLAN_LIMITS: PlanLimits = { maxNodes: 40, maxDepth: 4 };

/** 目标树上的一个节点。**它还不是 Goal**——Goal 在登记表里。 */
export interface GoalNodeProposal {
  readonly id: string;
  readonly statement: string;
  readonly parent?: string;
  readonly constraints?: readonly string[];
  readonly acceptance?: readonly { readonly id: string; readonly statement: string }[];
}

export interface GoalTreeProposal {
  readonly nodes: readonly GoalNodeProposal[];
  /**
   * 哪些意图**没被覆盖到**。
   *
   * 空数组和「没算过」是两回事，所以它必填。一棵漏了一半意图的树
   * 看起来和完整的一样，而人是照着它点头的。
   */
  readonly uncovered: readonly string[];
}

/**
 * 目标计划器产出的那份东西。
 *
 * **它是模型产出，属于不可信输入。** 类型上不带任何引用、任何权限、
 * 任何能被当成指令的东西——只有 id 和人读的句子。
 */
export interface GoalPlan {
  readonly proposal: GoalTreeProposal;
  /** 叶子。**任务计划器只吃已确认的叶子**，先在这儿标出来。 */
  readonly leaves: readonly string[];
}

function assertTreeShape(proposal: GoalTreeProposal, limits: PlanLimits): void {
  const nodes = proposal.nodes;
  if (nodes.length < 1) {
    throw createPrologueError("PLAN_INVALID", "A goal tree needs at least one node.");
  }
  if (nodes.length > limits.maxNodes) {
    throw createPrologueError(
      "PLAN_INVALID",
      `That plan has ${nodes.length} nodes; the limit is ${limits.maxNodes}.`,
    );
  }
  const byId = new Map<string, GoalNodeProposal>();
  for (const node of nodes) {
    if (byId.has(node.id)) {
      throw createPrologueError("PLAN_INVALID", `Two goal nodes share the id "${node.id}".`);
    }
    byId.set(node.id, node);
  }
  for (const node of nodes) {
    if (node.parent === undefined) {
      continue;
    }
    if (node.parent === node.id) {
      throw createPrologueError("PLAN_INVALID", `"${node.id}" is its own parent.`);
    }
    if (!byId.has(node.parent)) {
      // 悬空父节点：这一支挂在一个不存在的东西上，人看不出它属于哪儿。
      throw createPrologueError(
        "PLAN_INVALID",
        `"${node.id}" hangs under "${node.parent}", which this plan does not have.`,
      );
    }
  }
  // 深度和环一起判：**顺着父亲往上走，走不完就是有环**。
  for (const node of nodes) {
    let depth = 1;
    let at = node.parent;
    const walked = new Set([node.id]);
    while (at !== undefined) {
      if (walked.has(at)) {
        throw createPrologueError("PLAN_INVALID", `"${node.id}" sits in a parent cycle.`);
      }
      walked.add(at);
      depth += 1;
      if (depth > limits.maxDepth) {
        throw createPrologueError(
          "PLAN_INVALID",
          `"${node.id}" sits ${depth} levels deep; the limit is ${limits.maxDepth}.`,
        );
      }
      at = byId.get(at)?.parent;
    }
  }
}

/**
 * 目标计划器：一段意图 → 一棵目标树提案。
 *
 * **不写登记表。** 这个函数拿不到登记表——参数里没有它。
 */
export function planGoals(input: {
  /** 一段意图。有界。 */
  readonly intent: readonly string[];
  /** 模型（或别的什么）给出的那棵树。**这一册只校验，不生成。** */
  readonly proposal: GoalTreeProposal;
  readonly limits?: PlanLimits;
}): GoalPlan {
  const limits = input.limits ?? DEFAULT_PLAN_LIMITS;
  assertTreeShape(input.proposal, limits);

  const unknown = input.proposal.uncovered.filter((one) => !input.intent.includes(one));
  if (unknown.length > 0) {
    /*
     * **说没覆盖到的东西必须是当初提的意图之一。**
     *
     * 编一条出来的话，那份「哪些没做到」的清单就没法信了——而它正是
     * 人判断「这棵树够不够」的依据。
     */
    throw createPrologueError(
      "PLAN_INVALID",
      `That plan says it did not cover ${unknown.map((one) => `"${one}"`).join(", ")}, which was never asked for.`,
    );
  }

  const parents = new Set(
    input.proposal.nodes.map((one) => one.parent).filter((one): one is string => one !== undefined),
  );
  return {
    proposal: input.proposal,
    leaves: Object.freeze(
      input.proposal.nodes.filter((one) => !parents.has(one.id)).map((one) => one.id),
    ),
  };
}

/** 一棵树上的一个节点变成一份 Goal 登记输入。**登记仍走登记表。** */
export function goalInputsFrom(
  plan: GoalPlan,
  version: number,
): readonly Omit<GoalInput, "parent">[] {
  return Object.freeze(
    plan.proposal.nodes.map((node) => ({
      id: node.id,
      version,
      statement: node.statement,
      constraints: Object.freeze([...(node.constraints ?? [])]),
      /*
       * 没写验收条件的**补一条占位**。
       *
       * 登记表要求至少一条——没有验收条件的 Goal，「达成」只能靠谁说
       * 一句。占位那条写的是「这里还没定验收条件」，人一眼看得出它
       * 需要填，而不是以为已经定好了。
       */
      acceptance:
        node.acceptance !== undefined && node.acceptance.length > 0
          ? Object.freeze([...node.acceptance])
          : Object.freeze([
              { id: "unspecified", statement: "No acceptance condition was written yet." },
            ]),
    })),
  );
}

/**
 * 任务计划器：一片**已确认的可执行叶子** → 一张任务图提案。
 *
 * **只收已确认的叶子。** 没确认的叶子不给规划——那等于让计划器替
 * 人决定「这一支要做」，而那正是确认这一步存在的理由。
 */
export function planTasks(input: {
  readonly goals: GoalRegistry;
  readonly goalRef: ExactRef<"goal">;
  /** 模型给出的那几步。**这一册只校验，不生成。** */
  readonly steps: readonly {
    readonly id: string;
    readonly title: string;
    readonly dependsOn?: readonly string[];
    readonly onFailure?: FailurePolicy;
  }[];
  readonly limits?: PlanLimits;
}): BoardProposal {
  const limits = input.limits ?? DEFAULT_PLAN_LIMITS;
  const goal = input.goals.resolve(input.goalRef);
  if (goal.state !== "confirmed" && goal.state !== "executing") {
    /*
     * **草案不给规划。**
     *
     * 「确认前任务图、Run、Agent 的写入次数为零」是 Goal 那一册的
     * 规矩；这里是它在计划这一侧的样子——连提案都不出。
     */
    throw createPrologueError(
      "PLAN_NOT_CONFIRMED",
      `Goal ${input.goalRef.id} is ${goal.state}; only a confirmed goal gets a task plan.`,
    );
  }
  if (!goal.leaf) {
    // **只对叶子规划。** 给一棵中间节点排步骤，等于绕过它下面那几支。
    throw createPrologueError(
      "PLAN_NOT_CONFIRMED",
      `Goal ${input.goalRef.id} is not a leaf; plan its children instead.`,
    );
  }
  if (input.steps.length < 1) {
    throw createPrologueError("PLAN_INVALID", "A task plan needs at least one step.");
  }
  if (input.steps.length > limits.maxNodes) {
    throw createPrologueError(
      "PLAN_INVALID",
      `That plan has ${input.steps.length} steps; the limit is ${limits.maxNodes}.`,
    );
  }
  return {
    nodes: Object.freeze(
      input.steps.map(
        (step): NodeProposal => ({
          id: step.id,
          title: step.title,
          dependsOn: Object.freeze([...(step.dependsOn ?? [])]),
          /*
           * 失败策略**必须有一份**，没写就取最保守的那个。
           *
           * 「卡住等人」比「连带失败」保守：后者会替人把一串步骤判死，
           * 而模型没写这一栏多半是没想过，不是想好了要连带。
           */
          onFailure: step.onFailure ?? "block-for-human",
        }),
      ),
    ),
  };
}
