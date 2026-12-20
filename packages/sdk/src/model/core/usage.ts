import type { ModelTarget } from "./types.js";
import { createPrologueError, hasSecretLike, isWireIdentifier } from "../../kernel/core/index.js";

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
  /** Aggregate usage when reported, including calls without an input/output breakdown. */
  readonly total?: TokenCount;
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

/** Currency units per million tokens. Missing tiers use the regular input rate. */
export interface ModelPrice {
  readonly currency: string;
  readonly input: number;
  readonly output: number;
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
}

/** Resolve a tariff synchronously, without credentials, bodies, paths or query parameters. */
export type PriceEstimator = (target: {
  readonly protocol: ModelTarget["protocol"];
  readonly model: string;
  readonly origin: string;
}) => ModelPrice | undefined;

type PriceTarget = Pick<ModelTarget, "protocol" | "model" | "endpoint">;

function nonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function validMoney(value: unknown): value is { amount: number; currency: string } {
  if (typeof value !== "object" || value === null) return false;
  const pair = value as { amount?: unknown; currency?: unknown };
  return nonNegative(pair.amount) && typeof pair.currency === "string" &&
    pair.currency.length > 0 && !/[\s\p{Cc}\\/]/u.test(pair.currency) && !hasSecretLike(pair.currency);
}

const unknownCost: UsageReceipt["cost"] = Object.freeze({ source: "unknown", amount: undefined, currency: undefined });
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
    cost: unknownCost,
  };
}

/** UTF-8 size of the concatenation. A pending high surrogate costs three bytes
 * as a replacement character until a low surrogate completes the four-byte pair. */
export class Utf8ByteCounter {
  bytes = 0;
  private high = false;

  push(text: string): void {
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      const paired = this.high && code >= 0xdc00 && code <= 0xdfff;
      this.bytes += code <= 0x7f || paired ? 1 : code <= 0x7ff ? 2 : 3;
      this.high = code >= 0xd800 && code <= 0xdbff;
    }
  }
}

/** A dispatched attempt without any returned bytes does not establish zero generated tokens. */
export function dispatchedUsage(reported: UsageReceipt | undefined, inputBytes: number, frameBytes: number): UsageReceipt {
  if (reported && [reported.input, reported.output, reported.cacheRead, reported.cacheWrite, reported.total].some(c => c && c.source !== "unknown")) {
    return reported;
  }
  return {
    ...(reported ?? unknownUsage()),
    input: estimateTokens(inputBytes),
    output: frameBytes > 0 ? estimateTokens(frameBytes) : UNKNOWN_COUNT,
  };
}

/** Non-language providers can report an amount or a total without disclosing the split. */
export function reportedSpend(spend: { readonly amount?: number | undefined; readonly currency?: string | undefined; readonly tokens?: number | undefined }): UsageReceipt {
  return {
    ...unknownUsage(),
    ...(spend.tokens !== undefined && Number.isSafeInteger(spend.tokens) && spend.tokens >= 0
      ? { total: { source: "reported" as const, tokens: spend.tokens } } : {}),
    ...(validMoney(spend) ? { cost: { source: "reported" as const, amount: spend.amount, currency: spend.currency } } : {}),
  };
}

/**
 * 同一次调用的累计快照：只替换已知字段，不相加，也不让缺项抹掉旧值。
 * 对方报的数是累计的，只会变大：后一帧报得更小（有的 Anthropic 兼容服务在收尾帧写 `input_tokens: 0`）
 * 不是新的累计值，留住先前报过的。
 */
export function mergeUsageSnapshot(previous: UsageReceipt | undefined, next: UsageReceipt): UsageReceipt {
  const prior = previous ?? unknownUsage();
  const count = (before: TokenCount, after: TokenCount): TokenCount => {
    if (after.source === "unknown" || after.tokens === undefined) return before;
    return before.source === "reported" && after.source === "reported" && (before.tokens ?? 0) > after.tokens ? before : after;
  };
  const promptIncludesCache = next.promptIncludesCache ?? prior.promptIncludesCache;
  return {
    ...(prior.total || next.total ? { total: count(prior.total ?? UNKNOWN_COUNT, next.total ?? UNKNOWN_COUNT) } : {}),
    input: count(prior.input, next.input),
    output: count(prior.output, next.output),
    cacheRead: count(prior.cacheRead, next.cacheRead),
    cacheWrite: count(prior.cacheWrite, next.cacheWrite),
    cost: next.cost.source === "unknown" || next.cost.amount === undefined ? prior.cost : next.cost,
    ...(promptIncludesCache === undefined ? {} : { promptIncludesCache }),
  };
}

/** Token ceilings count physical usage, independent of money or discounts. */
export function usageTokens(receipt: UsageReceipt): number {
  const counted = (count: TokenCount) => count.source === "unknown" ? 0 : count.tokens ?? 0;
  const input = counted(receipt.input), read = counted(receipt.cacheRead);
  // If only the cached portion was reported, it still establishes a lower bound on the prompt.
  const known = (receipt.promptIncludesCache ? Math.max(input, read) : input + read) +
    counted(receipt.output) + counted(receipt.cacheWrite);
  return Math.max(known, counted(receipt.total ?? UNKNOWN_COUNT));
}

/** Exact sum of the decimal values supplied by the app/provider, rounded only on return to JS. */
export class CostSum {
  private units = 0n;
  private exponent = 0;

  add(amount: number, quantity = 1): void {
    if (amount === 0 || quantity === 0) return;
    const [coefficient, power] = amount.toExponential().split("e");
    const digits = coefficient!.replace(".", "");
    const exponent = Number(power) - (digits.length - 1);
    const common = Math.min(this.exponent, exponent);
    this.units = this.units * 10n ** BigInt(this.exponent - common) +
      BigInt(digits) * BigInt(quantity) * 10n ** BigInt(exponent - common);
    this.exponent = common;
  }

  amount(): number {
    return Number(`${this.units}e${this.exponent}`);
  }

  perMillion(): number {
    const amount = Number(`${this.units}e${this.exponent - 6}`);
    return amount === 0 && this.units > 0n ? Number.NaN : amount;
  }
}

function pricedCost(receipt: UsageReceipt, target?: PriceTarget, resolve?: PriceEstimator): UsageReceipt["cost"] {
  if (receipt.cost.source !== "unknown" && validMoney(receipt.cost)) return receipt.cost;
  if (!target || typeof resolve !== "function") return unknownCost;
  try {
    const price = resolve({ model: target.model, protocol: target.protocol, origin: new URL(target.endpoint).origin });
    if (!price) return unknownCost;
    const { currency, input, output, cacheRead, cacheWrite } = price;
    const readPrice = cacheRead === undefined ? input : cacheRead;
    const writePrice = cacheWrite === undefined ? input : cacheWrite;
    if (![input, output, readPrice, writePrice].every(nonNegative)) return unknownCost;
    const read = receipt.cacheRead.tokens;
    const write = receipt.cacheWrite.tokens;
    const prompt = receipt.input.tokens;
    const answer = receipt.output.tokens;
    // A missing tier doesn't imply a hit. Never apply a discount to unknown quantities.
    if ((prompt === undefined && input !== 0) || (answer === undefined && output !== 0) ||
        (read === undefined && cacheRead !== undefined && (receipt.promptIncludesCache ? readPrice !== input : readPrice !== 0)) ||
        (write === undefined && cacheWrite !== undefined && writePrice !== 0)) return unknownCost;
    const regular = (prompt ?? 0) - (receipt.promptIncludesCache ? read ?? 0 : 0);
    if (regular < 0) return unknownCost;
    const cost = new CostSum();
    cost.add(input, regular);
    cost.add(output, answer ?? 0);
    cost.add(readPrice, read ?? 0);
    cost.add(writePrice, write ?? 0);
    const amount = cost.perMillion();
    return validMoney({ amount, currency }) ? { source: "estimated", amount, currency } : unknownCost;
  } catch {
    // A price lookup must never hide an already dispatched call, including cancellation.
    return unknownCost;
  }
}

export function settledUsage(receipt: UsageReceipt, target?: PriceTarget, resolve?: PriceEstimator): UsageReceipt {
  const count = ({ source, tokens }: TokenCount): TokenCount =>
    source !== "unknown" && Number.isSafeInteger(tokens) && tokens !== undefined && tokens >= 0
      ? Object.freeze({ source, tokens }) : UNKNOWN_COUNT;
  const snapshot = {
    ...(receipt.total ? { total: count(receipt.total) } : {}),
    input: count(receipt.input), output: count(receipt.output),
    cacheRead: count(receipt.cacheRead), cacheWrite: count(receipt.cacheWrite),
    cost: receipt.cost,
    ...(receipt.promptIncludesCache === undefined ? {} : { promptIncludesCache: receipt.promptIncludesCache }),
  };
  const { source, amount, currency } = pricedCost(snapshot, target, resolve);
  return Object.freeze({ ...snapshot, cost: Object.freeze({ source, amount, currency }) });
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
  record(receipt: UsageReceipt, atMs?: number, target?: PriceTarget): UsageReceipt;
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

// A tool timeout can release its caller before the Host confirms dispatch.
// Keep this state off the public ledger surface and separate from settled entries.
const interrupted = new WeakMap<UsageLedger, number>();
export function holdInterruptedUsage(ledger: UsageLedger): () => void {
  interrupted.set(ledger, (interrupted.get(ledger) ?? 0) + 1);
  return () => {
    const remaining = (interrupted.get(ledger) ?? 1) - 1;
    if (remaining > 0) interrupted.set(ledger, remaining);
    else interrupted.delete(ledger);
  };
}

export function createUsageLedger(limitTokens?: number, priceEstimator?: PriceEstimator): UsageLedger {
  if (limitTokens !== undefined && (!Number.isSafeInteger(limitTokens) || limitTokens < 0)) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "model.tokenBudget must be a non-negative integer.");
  }
  let spentTokens = 0;
  let unknownCalls = 0;
  const log: UsageEntry[] = [];

  const ledger: UsageLedger = {
    get budget(): UsageBudget {
      return { spentTokens, unknownCalls, limitTokens };
    },

    entries(input): readonly UsageEntry[] {
      const since = input?.sinceMs;
      return Object.freeze(
        since === undefined ? [...log] : log.filter((one) => one.atMs >= since),
      );
    },

    record(raw, atMs, target): UsageReceipt {
      const receipt = settledUsage(raw, target, priceEstimator);
      log.push(Object.freeze({ atMs: atMs ?? 0, receipt }));
      if (log.length > MAX_USAGE_ENTRIES) log.shift();
      if (receipt.total?.tokens === undefined &&
          (receipt.input.source === "unknown" || receipt.output.source === "unknown")) unknownCalls += 1;
      spentTokens += usageTokens(receipt);
      return receipt;
    },

    assertCanDispatch(): void {
      if (limitTokens === undefined) {
        return;
      }
      if (interrupted.has(ledger)) {
        throw createPrologueError("MODEL_BUDGET_EXCEEDED", "An interrupted request is still being checked against this runtime's token budget.", { budgetKind: "budget" });
      }
      if (spentTokens >= limitTokens) {
        throw createPrologueError(
          "MODEL_BUDGET_EXCEEDED",
          `This runtime already used ${spentTokens} of its ${limitTokens} token budget` +
            (unknownCalls > 0
              ? ` (plus ${unknownCalls} call(s) whose usage is unknown)`
              : "") +
            "; nothing was sent.",
          { budgetKind: "budget" },
        );
      }
    },
  };
  return ledger;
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
// An aggregate can span adapters with different cache conventions. Include cache
// reads in both prompts when their conventions differ, never in just one.
function inclusiveInput(receipt: UsageReceipt): TokenCount {
  return receipt.promptIncludesCache ? receipt.input : addCounts(receipt.input, receipt.cacheRead);
}

function physicalTotal(receipt: UsageReceipt): TokenCount {
  if (receipt.total) return receipt.total;
  if (receipt.input.source === "unknown" || receipt.output.source === "unknown") return UNKNOWN_COUNT;
  const estimated = [receipt.input, receipt.output, receipt.cacheRead, receipt.cacheWrite].some(c => c.source === "estimated");
  return { source: estimated ? "estimated" : "reported", tokens: usageTokens(receipt) };
}

export class UsageSum {
  private sum?: UsageReceipt;
  private readonly cost = new CostSum();

  add(next: UsageReceipt): void {
    const prior = this.sum;
    if (next.cost.amount !== undefined) this.cost.add(next.cost.amount);
    if (!prior) { this.sum = next; return; }
    const inclusive = prior.promptIncludesCache === true || next.promptIncludesCache === true;
    const amount = this.cost.amount();
    const priced = prior.cost.source !== "unknown" && next.cost.source !== "unknown" &&
      prior.cost.currency === next.cost.currency && Number.isFinite(amount);
    this.sum = {
      ...(prior.total || next.total ? { total: addCounts(physicalTotal(prior), physicalTotal(next)) } : {}),
      input: inclusive ? addCounts(inclusiveInput(prior), inclusiveInput(next)) : addCounts(prior.input, next.input),
      ...(inclusive && { promptIncludesCache: true }),
      output: addCounts(prior.output, next.output),
      cacheRead: addCounts(prior.cacheRead, next.cacheRead),
      cacheWrite: addCounts(prior.cacheWrite, next.cacheWrite),
      cost: priced ? {
        source: prior.cost.source === "reported" && next.cost.source === "reported" ? "reported" : "estimated",
        amount, currency: prior.cost.currency,
      } : unknownCost,
    };
  }

  receipt(): UsageReceipt { return this.sum ?? unknownUsage(); }
}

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
  const details = (held["prompt_tokens_details"] ?? held["input_tokens_details"]) as Record<string, unknown> | undefined;
  const openaiIn = num(held["prompt_tokens"]);
  const openaiOut = num(held["completion_tokens"]);
  // Anthropic 兼容线：`input_tokens` / `output_tokens` 加两个缓存字段。
  const anthropicIn = num(held["input_tokens"]);
  const anthropicOut = num(held["output_tokens"]);

  const input = openaiIn ?? anthropicIn;
  const output = openaiOut ?? anthropicOut;
  const cacheRead = num(details?.["cached_tokens"]) ?? num(held["cache_read_input_tokens"]);
  const cacheWrite = num(held["cache_creation_input_tokens"]);
  const total = num(held["total_tokens"]);
  const money = held["cost"];
  const cost: UsageReceipt["cost"] = validMoney(money) && isWireIdentifier(money.currency)
    ? { source: "reported", amount: money.amount, currency: money.currency } : unknownCost;
  if (input === undefined && output === undefined && cacheRead === undefined && cacheWrite === undefined && total === undefined && cost.source === "unknown") {
    return undefined;
  }
  const counted = (value: number | undefined): TokenCount =>
    value === undefined ? UNKNOWN_COUNT : { source: "reported", tokens: value };
  const promptIncludesCache =
    options?.promptIncludesCache !== undefined ? options.promptIncludesCache : openaiIn !== undefined;

  return {
    ...(total === undefined ? {} : { total: counted(total) }),
    input: counted(input),
    output: counted(output),
    // **没报就是未知，不是零。** 报成零等于说「这次一个缓存都没命中」，
    // 而实际上我们根本不知道。
    cacheRead: counted(cacheRead),
    cacheWrite: counted(cacheWrite),
    cost,
    // Explicit adapter flag takes precedence over wire field-name fallback (`prompt_tokens`); absent means false.
    ...(promptIncludesCache ? { promptIncludesCache: true } : {}),
  };
}
