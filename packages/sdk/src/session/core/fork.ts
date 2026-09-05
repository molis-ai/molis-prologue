import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";

/**
 * 新线怎么看父线的历史。
 *
 * - `none`：**禁止隐式携带父讨论**。父线聊天不会悄悄出现。
 * - `all`：全部已提交历史。
 * - `anchored`：从某个已提交的锚点起。
 */
export type ContextInheritance = "none" | "all" | "anchored";

export interface ForkInput {
  readonly inheritance: ContextInheritance;
  /** `anchored` 时必填，且**必须是已提交历史**。正在跑的回合不能当锚点。 */
  readonly anchor?: ExactRef<"run">;
  /**
   * 可选的分支摘要。**不装摘要能力时分叉仍可进行**，回执标明没有摘要。
   * 摘要是数据，进新线第一包时按不可信来源处理，不得提权。
   */
  readonly summary?: string;
  /**
   * 让引擎**生成**一份父线摘要，而不是自己给一段。
   *
   * 装了摘要器才生成；没装就是没有摘要——回执里标明，分叉照常进行。
   * 生成失败也一样：**不带着半份父对话冒充摘要**。
   */
  readonly summarise?: boolean;
}

export interface ForkReceipt {
  readonly session: ExactRef<"session">;
  readonly parent: ExactRef<"session">;
  readonly inheritance: ContextInheritance;
  /** 新线带过来的已提交 Run。`none` 时是空的。 */
  readonly inherited: readonly ExactRef<"run">[];
  /** 有没有分支摘要。**没有就是没有**，不拿半份父对话冒充。 */
  readonly summary: string | undefined;
}

/**
 * 算出新线该继承哪些 Run。
 *
 * **这里只做选择，不做复制**——打开中的批准、密钥、授权根能力、正在跑的
 * 回合根本不在这份名单的候选里：候选只有「已终态的 Run」。
 */
export function selectInheritedRuns(input: {
  readonly committed: readonly ExactRef<"run">[];
  readonly fork: ForkInput;
}): readonly ExactRef<"run">[] {
  if (input.fork.inheritance === "none") {
    // 明确要求不继承。**一条也不带**——带一条就是「悄悄出现」。
    return [];
  }
  if (input.fork.inheritance === "all") {
    return [...input.committed];
  }
  const anchor = input.fork.anchor;
  if (anchor === undefined) {
    throw createPrologueError(
      "SESSION_FORK_INVALID",
      "An anchored fork needs an anchor; without one there is nothing to anchor to.",
    );
  }
  const at = input.committed.findIndex((ref) => ref.id === anchor.id);
  if (at < 0) {
    // 锚点不在已提交历史里：可能还在跑，也可能根本不是这条线的。
    // 两种都不能当锚点。
    throw createPrologueError(
      "SESSION_FORK_INVALID",
      "That anchor is not part of this session's committed history.",
    );
  }
  return input.committed.slice(0, at + 1);
}

/**
 * 一条给新线看的、有界的父线摘要。
 *
 * 生成摘要**可以调模型**，但那是装配根的事。这里只负责「拿到的东西
 * 能不能进新线」——拿不到就是没有摘要，**不带半份父对话冒充**。
 */
export type BranchSummarizer = (input: {
  readonly parent: ExactRef<"session">;
  readonly inherited: readonly ExactRef<"run">[];
  readonly events: readonly ModelEvent[];
}) => Promise<string | undefined>;

/**
 * 检一份分支摘要。**父线全文不该以「摘要」的名义整段搬过来。**
 *
 * 上限由装配根按 `config.session.branchSummaryChars` 发下来——换一个
 * 场景这个数会变，所以它是配置，不是模块里一个写死的数。
 */
export function assertSummaryIsBounded(summary: string, maxChars: number): string {
  if (summary.length > maxChars) {
    throw createPrologueError(
      "SESSION_FORK_INVALID",
      `A branch summary may not exceed ${maxChars} characters; ` +
        "that is a copy of the parent thread, not a summary.",
    );
  }
  return summary;
}
