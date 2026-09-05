import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { CompletionEvidence } from "../../observability/core/index.js";
import type { AcceptanceCheck, AcceptanceOutcome, GoalInput } from "./goal.js";

/**
 * 真正去验收那一步。
 *
 * **节点全绿 ≠ Goal 达成。** 一张图的必做步骤跑完，说明「计划里那几件
 * 事做过了」，不说明「当初承诺的结果达到了」。这一册按**冻住的验收
 * 条件**和**真实回执**给结论，不看图的颜色，也不看模型的自述。
 *
 * 不拥有：Goal 的状态机（那在 `goal`）、任务图节点状态、证据账本本身。
 */

/**
 * 一条验收条件怎么判。
 *
 * **只能引用真实回执。** 和 `session/objective` 同一条：模型说「我加了
 * 测试」不算数——那句话正是我们想验的东西，拿它当证据是循环论证。
 */
export type AcceptanceRule =
  /** 至少改过这么多个文件；给了路径就限定在那几个上。 */
  | Readonly<{ kind: "changed-files"; minimum?: number; paths?: readonly string[] }>
  /** 这条命令跑过而且**退出码是 0**。超时不算过。 */
  | Readonly<{ kind: "checks-passed"; executable: string; argv?: readonly string[] }>;

/**
 * 一条验收条件配上它的判据。
 *
 * `statement` 是给人看的那句话，`rule` 是机器判的那一条。**两份都要**：
 * 只有前者就只能靠人或模型去读，只有后者人看不懂自己批的是什么。
 */
export interface BoundAcceptance {
  readonly check: AcceptanceCheck;
  /**
   * 判据。**不给就是判不了。**
   *
   * 判不了的一条**按没过算**，不按过算：一条没人验得了的验收条件，
   * 唯一安全的读法是「还没验」。
   */
  readonly rule?: AcceptanceRule;
}

function pathsMatch(
  evidence: CompletionEvidence,
  paths: readonly string[] | undefined,
): readonly string[] {
  if (paths === undefined) {
    return evidence.changes.map((one) => one.path);
  }
  const want = new Set(paths);
  return evidence.changes.filter((one) => want.has(one.path)).map((one) => one.path);
}

function ruleHolds(rule: AcceptanceRule, evidence: CompletionEvidence): boolean {
  if (rule.kind === "changed-files") {
    return pathsMatch(evidence, rule.paths).length >= (rule.minimum ?? 1);
  }
  return evidence.checks.some(
    (check) =>
      check.executable === rule.executable &&
      (rule.argv === undefined || check.argv.join(" ") === rule.argv.join(" ")) &&
      // **跑完了而且退出码是 0。** 超时不算过：那是没有可用结果。
      !check.timedOut &&
      check.exitCode === 0,
  );
}

/**
 * 按证据验收。
 *
 * **图跑完了没有,这个函数不知道，也不该知道。** 它的入参里没有任何
 * 一个字段能告诉它图的状态——那正是「节点全绿 ≠ Goal 达成」在结构上
 * 的样子。
 */
export function verifyAcceptance(input: {
  readonly goalRef: ExactRef<"goal">;
  readonly bound: readonly BoundAcceptance[];
  readonly evidence: CompletionEvidence;
}): AcceptanceOutcome {
  if (input.bound.length < 1) {
    /*
     * **一条验收条件都没有的 Goal 验不了。**
     *
     * 放行的话，「验收通过」就只是「有人调了一次这个函数」。
     */
    throw createPrologueError(
      "GOAL_INVALID",
      "That goal has no acceptance checks to verify; there is nothing that could make it pass.",
    );
  }
  const unmet = input.bound
    .filter((one) => one.rule === undefined || !ruleHolds(one.rule, input.evidence))
    .map((one) => one.check.id);
  return {
    goalRef: input.goalRef,
    passed: unmet.length === 0,
    unmet: Object.freeze(unmet),
  };
}

/** 一条有界修补任务的提议。**只是提议**——落不落下是别人的事。 */
export interface RepairProposal {
  readonly goalRef: ExactRef<"goal">;
  /** 为哪几条没过的验收补。 */
  readonly forChecks: readonly string[];
  /** 提议的任务，每条对一条没过的验收。**有界**。 */
  readonly tasks: readonly { readonly id: string; readonly title: string }[];
}

/**
 * 没过的时候能做什么。
 *
 * **只能提议有界修复任务，不能把 Goal 标成功。** 这个函数的返回类型里
 * 根本没有「Goal 状态」这个东西——所以「验收没过却把 Goal 标完成」在
 * 这条路上不是被拦住的，是写不出来的。
 */
export function proposeRepair(input: {
  readonly goalRef: ExactRef<"goal">;
  readonly goal: GoalInput;
  readonly outcome: AcceptanceOutcome;
  /** 这个 Goal 下面已经开过几个任务。**预算按它算。** */
  readonly tasksTaken: number;
}): RepairProposal | undefined {
  if (input.outcome.passed) {
    // 过了就没什么要补的。
    return undefined;
  }
  const budget = input.goal.budget?.maxTasks;
  if (budget !== undefined && input.tasksTaken >= budget) {
    /*
     * **预算用完了就不再提。**
     *
     * 不提不等于 Goal 达成——它仍然停在执行中，欠的东西写在 `unmet`
     * 里。「预算没了」和「做到了」是两件事，混起来就是拿一次超支
     * 换一个成功的回执。
     */
    return undefined;
  }
  const room = budget === undefined ? input.outcome.unmet.length : budget - input.tasksTaken;
  const forChecks = input.outcome.unmet.slice(0, room);
  return {
    goalRef: input.goalRef,
    forChecks: Object.freeze([...forChecks]),
    tasks: Object.freeze(
      forChecks.map((id) => {
        const check = input.goal.acceptance.find((one) => one.id === id);
        return {
          id: `repair-${id}`,
          // 用**冻住的那句话**，不是现编一句：人批的是那句。
          title: check?.statement ?? id,
        };
      }),
    ),
  };
}
