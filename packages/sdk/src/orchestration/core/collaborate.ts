import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";

/**
 * 多个子结果**怎么合起来**，以及这套合法可以换。
 *
 * 不拥有：子任务怎么派、认领、任务图调度、结果怎么落盘。
 *
 * 关键约束一句话：**策略只出决定和意图，不读子原文，也不直接提交
 * 终态。** 让合并策略直接写文件的话，它就成了第二个写主人——而这套
 * 东西的全部前提是每样东西只有一个写入口。
 */

/**
 * 一份子结果**在策略眼里长什么样**。
 *
 * 只有摘要、引用和结构化结论。**没有原文**——不是「策略应该克制」，
 * 是它拿不到：这个类型里没有那个字段。
 */
export interface SubResult {
  /** 谁给的。**按它排逻辑顺序**，不按到达顺序。 */
  readonly key: string;
  /** 有界摘要。子任务全文不该以「摘要」的名义搬回来。 */
  readonly summary: string;
  /** 它产出的东西，只有引用。 */
  readonly refs: readonly ExactRef<"resource">[];
  /** 走到终态了没有。**终态 ≠ 做对了。** */
  readonly terminal: boolean;
  /** 结构化结论：策略真正判的那几样。 */
  readonly verdict?: Readonly<Record<string, string | number | boolean>>;
}

/** 策略给出的决定。**它是数据**——重放得出来，落地走原入口。 */
export type Decision =
  /** 采用这一份。 */
  | { readonly kind: "adopt"; readonly key: string; readonly why: string }
  /** 都不行，再来一轮。**这不是失败**，是一次明确的判断。 */
  | { readonly kind: "retry"; readonly why: string }
  /** 都不行，而且不该再试。 */
  | { readonly kind: "reject"; readonly why: string };

/**
 * 一套合法。**可插拔**（§3.7 第 2 层）。
 *
 * 拿到的是 `SubResult`，所以它**够不着原文**；返回的是 `Decision`，
 * 所以它**提交不了任何东西**。这两件事都是类型上的事实。
 */
export type CollaborationStrategy = (
  results: readonly SubResult[],
) => Decision;

/** 第一版这几种剖面。**App 换得掉，不换就用这几个。** */
export const BUILT_IN_STRATEGIES = Object.freeze({
  /**
   * 串行管家–工人：**取最后一个走到终态的**。
   *
   * 串行的语义就是「后一个建立在前一个之上」，所以最后那份才是结论。
   */
  "serial-supervisor": ((results) => {
    const done = results.filter((one) => one.terminal);
    const last = done[done.length - 1];
    return last === undefined
      ? { kind: "retry", why: "no sub-result reached a terminal state" }
      : { kind: "adopt", key: last.key, why: "the last step in a serial chain is the result" };
  }) satisfies CollaborationStrategy,

  /**
   * 并行再合并：**要有人明确说自己成了**。
   *
   * 「跑完了」不等于「做成了」——所以判据是结构化结论里的 `ok`，
   * 不是 `terminal`。没有任何一份说自己成了就再来一轮。
   */
  "parallel-merge": ((results) => {
    const ok = results.filter((one) => one.terminal && one.verdict?.["ok"] === true);
    const first = ok[0];
    if (first === undefined) {
      return { kind: "retry", why: "no sub-result reported success" };
    }
    return {
      kind: "adopt",
      key: first.key,
      why: `${ok.length} of ${results.length} reported success; taking the first in logical order`,
    };
  }) satisfies CollaborationStrategy,

  /**
   * 审查–修复：**有一份说不行，整批就不行。**
   *
   * 审查的意义就在这儿：一个人说有问题，就不能因为另外两个人没看见
   * 而当作没有。
   */
  "review-repair": ((results) => {
    const blocking = results.find((one) => one.verdict?.["ok"] === false);
    if (blocking !== undefined) {
      return { kind: "retry", why: `"${blocking.key}" found something that has to change first` };
    }
    const ready = results.find((one) => one.terminal);
    return ready === undefined
      ? { kind: "retry", why: "nothing finished yet" }
      : { kind: "adopt", key: ready.key, why: "review found nothing blocking" };
  }) satisfies CollaborationStrategy,
});

export type BuiltInStrategy = keyof typeof BUILT_IN_STRATEGIES;

/**
 * 按**逻辑顺序**排，不按到达顺序。
 *
 * 否则同一批输入会得出不同结论——三个并行子任务谁先回来是随机的，
 * 而「采用第一份」在那种排序下等于掷一次骰子。
 */
export function inLogicalOrder(results: readonly SubResult[]): readonly SubResult[] {
  return Object.freeze([...results].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)));
}

export interface MergeReceipt {
  readonly decision: Decision;
  /** 这一次看的是哪几份，按逻辑顺序。**回执里说得出来。** */
  readonly considered: readonly string[];
}

/**
 * 合一次。
 *
 * **没装配就没有**：不挂策略时多子结果只是原样列出，不自动合并——
 * 给一个默认策略等于替 App 做了一个它没做过的决定。
 */
export function merge(input: {
  readonly results: readonly SubResult[];
  /** 这一次 Run 冻住的那套。**中途不换。** */
  readonly strategy: CollaborationStrategy | undefined;
}): MergeReceipt | undefined {
  if (input.strategy === undefined) {
    return undefined;
  }
  if (input.results.length < 1) {
    throw createPrologueError(
      "COLLABORATION_NO_RESULTS",
      "There is nothing to merge; no decision was made.",
    );
  }
  const ordered = inLogicalOrder(input.results);
  let decision: Decision;
  try {
    decision = input.strategy(ordered);
  } catch (error) {
    /*
     * **策略自己出错和「策略说都不行」分开报。**
     *
     * 混成一个的话，一套写崩了的策略看起来就像「它认真看过然后否
     * 了」——而人会照着那个结论去改子任务。
     */
    throw createPrologueError(
      "COLLABORATION_STRATEGY_FAILED",
      `The collaboration strategy threw: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (decision.kind === "adopt" && !ordered.some((one) => one.key === decision.key)) {
    /*
     * **采用一份不在这批里的东西不行。**
     *
     * 那多半是策略记错了键；照着它去提交的话，提交的是一份没人看过
     * 的结果。
     */
    throw createPrologueError(
      "COLLABORATION_STRATEGY_FAILED",
      `The strategy adopted "${decision.key}", which was not among the results.`,
    );
  }
  return { decision, considered: Object.freeze(ordered.map((one) => one.key)) };
}
