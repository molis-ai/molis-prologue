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
  /**
   * Whether `input.tokens` already includes `cacheRead.tokens` (e.g. OpenAI `prompt_tokens` includes `cached_tokens`;
   * Anthropic `input_tokens` excludes `cache_read_input_tokens` and `cache_creation_input_tokens`).
   * Absent means `false`.
   */
  readonly promptIncludesCache?: boolean;
}

export const UNKNOWN_COUNT: TokenCount = Object.freeze({ source: "unknown", tokens: undefined });

/**
 * 从字节数估一个 token 数。
 *
 * **标成 `estimated`，永远不标 `reported`**——这是我们照字节估的，不是
 * 对方报的数；对方报的那条路走 `readReportedUsage`。标错来源比数字不准
 * 更坏：调用方会以为这是账单上那个数。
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

/** 同一次调用的累计快照：只替换已知字段，不相加，也不让缺项抹掉旧值。 */
export function mergeUsageSnapshot(previous: UsageReceipt | undefined, next: UsageReceipt): UsageReceipt {
  const prior = previous ?? unknownUsage();
  const count = (before: TokenCount, after: TokenCount): TokenCount =>
    after.source === "unknown" || after.tokens === undefined ? before : after;
  const promptIncludesCache = next.promptIncludesCache ?? prior.promptIncludesCache;
  return {
    input: count(prior.input, next.input),
    output: count(prior.output, next.output),
    cacheRead: count(prior.cacheRead, next.cacheRead),
    cacheWrite: count(prior.cacheWrite, next.cacheWrite),
    cost: next.cost.source === "unknown" || next.cost.amount === undefined ? prior.cost : next.cost,
    ...(promptIncludesCache === undefined ? {} : { promptIncludesCache }),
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

/** 账上的一条。**带时间**，不然「趋势」无从谈起。 */
export interface UsageEntry {
  readonly atMs: number;
  readonly receipt: UsageReceipt;
}

/**
 * 账上留多少条。
 *
 * **不是计费后台**：它回答的是「刚才那几次花了多少」，不是「这个月
 * 一共花了多少」。要长期账的人该往自己的库里落，而这里存着的每一条
 * 都占内存。
 */
export const MAX_USAGE_ENTRIES = 500;

export interface UsageLedger {
  readonly budget: UsageBudget;
  /** 记一次调用的用量。 */
  record(receipt: UsageReceipt, atMs?: number): void;
  /**
   * 按时间查明细。**有界**，最老的先被挤掉。
   *
   * `sinceMs` 不给就是全部（仍受上界约束）。
   */
  entries(input?: { readonly sinceMs?: number }): readonly UsageEntry[];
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
  const log: UsageEntry[] = [];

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

    entries(input): readonly UsageEntry[] {
      const since = input?.sinceMs;
      return Object.freeze(
        since === undefined ? [...log] : log.filter((one) => one.atMs >= since),
      );
    },

    record(receipt, atMs): void {
      log.push({ atMs: atMs ?? 0, receipt });
      if (log.length > MAX_USAGE_ENTRIES) {
        // 最老的先挤掉。**说不出「一共花了多少」比记着一份越滚越大的
        // 明细好**——那份明细迟早把内存吃光，而它本来就不是账本。
        log.shift();
      }
      const anyUnknown = [receipt.input, receipt.output].some((count) => count.source === "unknown");
      if (anyUnknown) {
        // **不补零。** 记下「这次不知道花了多少」，让预算说得出自己不确定。
        unknownCalls += 1;
      }
      add(receipt.input);
      add(receipt.output);
      // 缓存读写同样消耗额度；OpenAI 线 `prompt_tokens` 已含 `cached_tokens`（`promptIncludesCache: true`），不重复累加 `cacheRead`。
      if (receipt.promptIncludesCache !== true) {
        add(receipt.cacheRead);
      }
      add(receipt.cacheWrite);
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

/**
 * 从对方回的 usage 里读出一笔用量。
 *
 * 两条协议的字段名不一样，但**形状是同一个**：输入、输出、缓存读、
 * 缓存写。认不出的字段一律不猜——**没报就是未知，不是零**。
 */
export function readReportedUsage(
  raw: unknown,
  options?: { readonly promptIncludesCache?: boolean },
): UsageReceipt | undefined {
  if (typeof raw !== "object" || raw === null) {
    return undefined;
  }
  const held = raw as Record<string, unknown>;
  const num = (value: unknown): number | undefined =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

  // OpenAI 兼容线：`prompt_tokens` / `completion_tokens`，
  // 缓存命中在 `prompt_tokens_details.cached_tokens`。
  const details = held["prompt_tokens_details"] as Record<string, unknown> | undefined;
  const openaiIn = num(held["prompt_tokens"]);
  const openaiOut = num(held["completion_tokens"]);
  // Anthropic 兼容线：`input_tokens` / `output_tokens` 加两个缓存字段。
  const anthropicIn = num(held["input_tokens"]);
  const anthropicOut = num(held["output_tokens"]);

  const input = openaiIn ?? anthropicIn;
  const output = openaiOut ?? anthropicOut;
  const cacheRead = num(details?.["cached_tokens"]) ?? num(held["cache_read_input_tokens"]);
  const cacheWrite = num(held["cache_creation_input_tokens"]);
  if (input === undefined && output === undefined && cacheRead === undefined && cacheWrite === undefined) {
    return undefined;
  }
  const counted = (value: number | undefined): TokenCount =>
    value === undefined ? UNKNOWN_COUNT : { source: "reported", tokens: value };
  const promptIncludesCache =
    options?.promptIncludesCache !== undefined ? options.promptIncludesCache : openaiIn !== undefined;

  return {
    input: counted(input),
    output: counted(output),
    // **没报就是未知，不是零。** 报成零等于说「这次一个缓存都没命中」，
    // 而实际上我们根本不知道。
    cacheRead: counted(cacheRead),
    cacheWrite: counted(cacheWrite),
    // 折算不出费用就是未知——不同厂家的价目表不在这里。
    cost: { source: "unknown", amount: undefined, currency: undefined },
    // Explicit adapter flag takes precedence over wire field-name fallback (`prompt_tokens`); absent means false.
    ...(promptIncludesCache ? { promptIncludesCache: true } : {}),
  };
}
