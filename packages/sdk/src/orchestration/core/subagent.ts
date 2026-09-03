import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { ContextInheritance } from "../../session/core/index.js";

/**
 * 派出一个子 Agent 的有效权限。
 *
 * **有效权限 = 父亲冻住 ∩ 请求 ∩ Host ∩ 策略。只收窄。**
 * 可以和父亲一样窄，不能比父亲更宽——这是这一块唯一真正的硬边界。
 */
export interface EffectivePermissions {
  readonly tools: readonly string[];
  readonly network: { readonly model: boolean; readonly web: boolean };
}

export interface SubagentRequest {
  /** 幂等键。**同一键同一请求只产生一个子运行。** */
  readonly idempotencyKey: string;
  readonly instruction: string;
  /** 想要的工具。**求交之后可能更少**，多要不会多给。 */
  readonly tools: readonly string[];
  readonly network?: { readonly model?: boolean; readonly web?: boolean };
  /** 历史怎么带。正在跑的批准、密钥和授权根能力**不跟着复制**。 */
  readonly inheritance?: ContextInheritance;
  readonly anchor?: ExactRef<"run">;
}

export interface SubagentLimits {
  /** 派出深度上限。**递归会把机器打满**，所以超限稳定失败。 */
  readonly maxDepth: number;
  /** 同时进行的子运行上限。一批最多 8 个。 */
  readonly maxConcurrent: number;
}

export const DEFAULT_SUBAGENT_LIMITS: SubagentLimits = { maxDepth: 3, maxConcurrent: 8 };

export type SubagentState = "running" | "completed" | "failed" | "cancelled";

/**
 * 父亲收回来的东西。
 *
 * **只有摘要、结构化结果、证据和引用。** 子对话原文、推理过程、大工具
 * 输出、路径和密钥不得灌进父亲的消息——父亲的窗口不是子任务的日志。
 */
export interface SubagentReport {
  readonly sessionRef: ExactRef<"session">;
  readonly state: SubagentState;
  readonly summary: string;
  readonly refs: readonly ExactRef<"resource">[];
  /**
   * 终态。
   *
   * **终态 ≠ 做对了 ≠ Goal 已满足。** 三件事分开——把它们混成一个
   * 布尔值是这一块最容易犯的错。
   */
  readonly terminal: boolean;
}

/** 摘要的字数上限。子任务全文不该以「摘要」的名义搬回父亲那里。 */
export const MAX_REPORT_SUMMARY_CHARS = 2000;

/**
 * 求交。
 *
 * 四个来源都只能收窄。**多要的部分直接不给，而不是报错**——
 * 请求想要一件父亲没有的工具，是很正常的事（子任务不知道父亲有什么），
 * 但它不能因此拿到。
 */
export function intersectPermissions(input: {
  readonly parent: EffectivePermissions;
  readonly requested: SubagentRequest;
  readonly host: readonly string[];
  readonly policyAllowed: readonly string[];
}): EffectivePermissions {
  const parentTools = new Set(input.parent.tools);
  const host = new Set(input.host);
  const policy = new Set(input.policyAllowed);
  const tools = input.requested.tools.filter(
    (name) => parentTools.has(name) && host.has(name) && policy.has(name),
  );
  return {
    tools,
    network: {
      // 父亲没开的，子的请求开不了。
      model: input.parent.network.model && input.requested.network?.model !== false,
      web: input.parent.network.web && input.requested.network?.web === true,
    },
  };
}

/**
 * 显式给出工具名单时，**父亲已经批准过的集合不自动泄漏给子 Agent**。
 *
 * 这条容易被写成「子的名单为空就继承父亲的」——那正好是泄漏。
 * 空名单的意思是「什么都不要」，不是「都给我」。
 */
export function assertNoImplicitInheritance(request: SubagentRequest): void {
  if (!Array.isArray(request.tools)) {
    throw createPrologueError(
      "SUBAGENT_ESCALATION",
      "A subagent request must state its tool list explicitly; an omitted list is not " +
        "an inheritance of the parent's approved set.",
    );
  }
}

export interface SubagentTracker {
  readonly depth: number;
  readonly running: number;
  /** 派出前问一次。超限**稳定失败**。 */
  assertCanDispatch(): void;
  enter(): void;
  leave(): void;
}

export function createSubagentTracker(
  limits: SubagentLimits = DEFAULT_SUBAGENT_LIMITS,
  depth = 0,
): SubagentTracker {
  let running = 0;

  return {
    depth,
    get running() {
      return running;
    },

    assertCanDispatch(): void {
      if (depth >= limits.maxDepth) {
        throw createPrologueError(
          "SUBAGENT_LIMIT_EXCEEDED",
          `Subagent depth ${depth} already reached the limit of ${limits.maxDepth}; nothing was dispatched.`,
        );
      }
      if (running >= limits.maxConcurrent) {
        throw createPrologueError(
          "SUBAGENT_LIMIT_EXCEEDED",
          `${running} subagents are already running, at the limit of ${limits.maxConcurrent}; ` +
            "nothing was dispatched.",
        );
      }
    },

    enter(): void {
      running += 1;
    },

    leave(): void {
      running = Math.max(0, running - 1);
    },
  };
}

/** 检一份回报。**摘要超限就是把全文搬回来**，拒。 */
export function assertReportIsBounded(report: SubagentReport): SubagentReport {
  if (report.summary.length > MAX_REPORT_SUMMARY_CHARS) {
    throw createPrologueError(
      "SUBAGENT_ESCALATION",
      `A subagent report may not exceed ${MAX_REPORT_SUMMARY_CHARS} characters; ` +
        "that is the child's transcript, not a summary.",
    );
  }
  return report;
}
