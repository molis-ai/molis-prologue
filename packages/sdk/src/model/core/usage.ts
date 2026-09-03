import { createPrologueError } from "../../kernel/core/index.js";

/**
 * 一个用量数字从哪来。
 *
 * **`unknown` 不是零。** 对方没回头寸时把它当零，预算就会以为这次白用，
 * 于是继续发——直到账单来了才知道。
 */
export type UsageSource = "reported" | "estimated" | "unknown";

export interface TokenCount {
  readonly source: UsageSource;
  /** `unknown` 时是 `undefined`。**不是 0。** */
  readonly tokens: number | undefined;
}

export interface UsageReceipt {
  readonly input: TokenCount;
  readonly output: TokenCount;
  /** 缓存读写。可以是 unknown——不得把未知命中当成已经省了钱。 */
  readonly cacheRead: TokenCount;
  readonly cacheWrite: TokenCount;
  /**
   * 折算出来的费用。
   *
   * **换算不出来就是 `unknown`**——不把不同厂家的数字当同一货币加总。
   */
  readonly cost: { readonly source: UsageSource; readonly amount: number | undefined; readonly currency: string | undefined };
}

export const UNKNOWN_COUNT: TokenCount = Object.freeze({ source: "unknown", tokens: undefined });

/**
 * 从字节数估一个 token 数。
 *
 * **标成 `estimated`，永远不标 `reported`**——我们没有解析对方回的头寸，
 * 所以这不是对方报的数。标错来源比数字不准更坏：调用方会以为这是账单上
 * 那个数。
 */
export function estimateTokens(bytes: number): TokenCount {
  // 保守起见宁可高估：高估让预算提前拦，低估让它超了才知道。
  return { source: "estimated", tokens: Math.ceil(bytes / 3) };
}

export function unknownUsage(): UsageReceipt {
  return {
    input: UNKNOWN_COUNT,
    output: UNKNOWN_COUNT,
    cacheRead: UNKNOWN_COUNT,
    cacheWrite: UNKNOWN_COUNT,
    cost: { source: "unknown", amount: undefined, currency: undefined },
  };
}

/** 跨次预算。到达上限后**不再发出**。 */
export interface UsageBudget {
  /** 已确认的用量累加值。**只累加 reported 和 estimated**。 */
  readonly spentTokens: number;
  /** 有多少次调用的用量是未知的。**未知不当成零，所以单独记着。** */
  readonly unknownCalls: number;
  readonly limitTokens: number | undefined;
}

export interface UsageLedger {
  readonly budget: UsageBudget;
  /** 记一次调用的用量。 */
  record(receipt: UsageReceipt): void;
  /**
   * 发出之前问一次。
   *
   * 上限已到就抛，**出网次数为零**。有未知用量时也要说得出来——
   * 「还剩多少」在有未知的情况下本身就是个估计。
   */
  assertCanDispatch(): void;
}

export function createUsageLedger(limitTokens?: number): UsageLedger {
  let spentTokens = 0;
  let unknownCalls = 0;

  const add = (count: TokenCount): void => {
    if (count.source === "unknown" || count.tokens === undefined) {
      return;
    }
    spentTokens += count.tokens;
  };

  return {
    get budget(): UsageBudget {
      return { spentTokens, unknownCalls, limitTokens };
    },

    record(receipt): void {
      const anyUnknown = [receipt.input, receipt.output].some((count) => count.source === "unknown");
      if (anyUnknown) {
        // **不补零。** 记下「这次不知道花了多少」，让预算说得出自己不确定。
        unknownCalls += 1;
      }
      add(receipt.input);
      add(receipt.output);
    },

    assertCanDispatch(): void {
      if (limitTokens === undefined) {
        return;
      }
      if (spentTokens >= limitTokens) {
        throw createPrologueError(
          "MODEL_BUDGET_EXCEEDED",
          `This runtime already used ${spentTokens} of its ${limitTokens} token budget` +
            (unknownCalls > 0
              ? ` (plus ${unknownCalls} call(s) whose usage is unknown)`
              : "") +
            "; nothing was sent.",
        );
      }
    },
  };
}

/**
 * 把两份用量加起来。
 *
 * **任一边未知，和就是未知。** 把未知当零加进去，得到的总数看起来精确，
 * 实际上偏小——而偏小的预算数字正好是最危险的那种错。
 */
export function addCounts(a: TokenCount, b: TokenCount): TokenCount {
  if (a.source === "unknown" || b.source === "unknown" || a.tokens === undefined || b.tokens === undefined) {
    return UNKNOWN_COUNT;
  }
  return {
    // 有一边是估的，和就只能算估的。
    source: a.source === "reported" && b.source === "reported" ? "reported" : "estimated",
    tokens: a.tokens + b.tokens,
  };
}
