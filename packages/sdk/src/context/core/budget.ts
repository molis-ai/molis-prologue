/**
 * 预算计数：这包大概多少 token。
 *
 * **它是估计，回执必须标明**是估计还是对方报的数——不标就等于假装
 * 自己知道对方怎么切词。
 */
export type CountBasis = "provider-reported" | "conservative-estimate";

export interface TokenCount {
  readonly tokens: number;
  readonly basis: CountBasis;
}

export interface TokenCounter {
  count(text: string): TokenCount;
  readonly basis: CountBasis;
}

/**
 * 保守估计。没有对方的切词器时用它。
 *
 * 保守的意思是**宁可高估**：高估会让打包提前失败，低估会让请求发出去
 * 之后被对方拒——后者更糟，因为已经计费了。
 */
export function createConservativeCounter(): TokenCounter {
  return {
    basis: "conservative-estimate",
    count(text: string): TokenCount {
      // 按字节算再留一成余量。CJK 一字多字节，正好偏保守。
      const bytes = new TextEncoder().encode(text).byteLength;
      const tokens = conservativeTokensForBytes(bytes);
      return { tokens, basis: "conservative-estimate" };
    },
  };
}

/** 对方给了切词器就用它，回执标成 `provider-reported`。 */
export function createProviderCounter(count: (text: string) => number): TokenCounter {
  return {
    basis: "provider-reported",
    count: (text: string) => ({ tokens: count(text), basis: "provider-reported" }),
  };
}

export interface BudgetLedger {
  readonly windowTokens: number;
  readonly basis: CountBasis;
  /** 加一条，返回加完之后的累计。 */
  add(text: string): number;
  readonly total: number;
  /** 还放得下这么多吗。 */
  fits(text: string): boolean;
}

export function createBudgetLedger(input: {
  readonly windowTokens: number;
  readonly counter: TokenCounter;
}): BudgetLedger {
  let total = 0;
  return {
    windowTokens: input.windowTokens,
    basis: input.counter.basis,
    add(text: string): number {
      total += input.counter.count(text).tokens;
      return total;
    },
    get total() {
      return total;
    },
    fits(text: string): boolean {
      return total + input.counter.count(text).tokens <= input.windowTokens;
    },
  };
}

const BYTES_PER_TOKEN = 3.5;
const ESTIMATE_MARGIN = 1.1;

/** A UTF-16 code unit uses at most three UTF-8 bytes. A supplementary character uses two units. */
const MAX_UTF8_PER_UNIT = 3;
export type UntrustedLimit = number | Readonly<{ windowRatio: number }>;

export function untrustedCharLimit(limit: UntrustedLimit | undefined, windowTokens: number): number | undefined {
  if (limit === undefined || typeof limit === "number") return limit;
  const tokens = Math.floor(windowTokens * limit.windowRatio);
  return Math.max(1, Math.floor(tokens * BYTES_PER_TOKEN / (ESTIMATE_MARGIN * MAX_UTF8_PER_UNIT)));
}

/** Apply the same local estimate without handing opaque protocol material to a custom counter. */
export function conservativeTokensForBytes(bytes: number): number {
  return Math.ceil((bytes / BYTES_PER_TOKEN) * ESTIMATE_MARGIN);
}
