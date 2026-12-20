import { createPrologueError, type ClockReading } from "../../kernel/core/index.js";
import { CostSum, usageTokens, validMoney, type UsageReceipt } from "../../model/core/index.js";

/**
 * 这一跑的几个上限。
 *
 * **各管各的**：轮次挡住「绕圈子」，token 挡住「话越说越长」，费用挡住
 * 「换了个贵模型」，墙钟挡住「卡在某处不动了」，工具次数挡住「一轮里
 * 把一个目录翻上八百遍」。少一个就有一种跑法漏出去——轮次没超、
 * token 没超，但一次调用挂了二十分钟。
 */
export interface RunLimits {
  readonly maxTurns: number;
  readonly maxTokens?: number;
  /** 费用上限。**带币种**——不同厂家的数字不当同一货币加总。 */
  readonly maxCost?: { readonly amount: number; readonly currency: string };
  readonly maxWallClockMs?: number;
  /**
   * 一跑最多调多少次工具。
   *
   * 轮次拦不住它：一轮里可以并排发十几个工具调用，而那十几次都是真
   * 副作用。子 Agent 尤其需要这一条——**它自己的次数不该由父亲的
   * 轮次上限间接决定**。
   */
  readonly maxToolCalls?: number;
}

export interface RunSpend {
  readonly turns: number;
  readonly tokens: number;
  /** 已确认的费用。有未知时它**仍然是已确认的那部分**，不含未知。 */
  readonly cost: number | undefined;
  readonly currency: string | undefined;
  /** 有多少次调用的用量或费用是未知的。**未知不是零。** */
  readonly unknownCalls: number;
  /** 已经调了多少次工具。 */
  readonly toolCalls: number;
}

/*
 * 这里**没有 `elapsedMs`**：算它要一次读表，而 `spent` 是个同步的
 * getter。放一个恒为 0 的字段比没有更坏——调用方会拿它当真。墙钟
 * 在 `assertCanDispatch` 那一刻用传进来的读数判，那是唯一需要它的地方。
 */

export interface RunBudget {
  /**
   * 发出之前问一次。任一上限到了就抛，**出网次数为零**。
   *
   * 有未知用量时**不给「还剩多少」**：在有未知的情况下那个数字本身
   * 就是假的。到了上限就是到了。
   */
  assertCanDispatch(now: ClockReading): void;
  /** 开始新一轮。轮次上限按它算。 */
  turnStarted(): void;
  /**
   * 记一次工具调用，**在派它出去之前**。
   *
   * 超了就抛，那一次的副作用次数为零——事后再数没有意义，事情已经
   * 做完了。
   */
  toolCallStarted(): void;
  /**
   * 这一轮什么也没产出，**退回去**。
   *
   * 「不扣轮次」得两边都不扣：循环那边的计数退了、账这边不退的话，
   * 一次重采样照样把用户的轮次预算吃掉，只是吃得更隐蔽。
   */
  turnResampled(): void;
  record(receipt: UsageReceipt): void;
  readonly spent: RunSpend;
}

export function budgetForAgent(frozen: import("./start-input.js").FrozenStart, startedAt: ClockReading) {
  return budgetWithPendingCharges({
    limits: {
      maxTurns: frozen.maxTurns,
      ...(frozen.maxTokens === undefined
        ? {}
        : { maxTokens: frozen.maxTokens }),
      ...(frozen.maxCost === undefined
        ? {}
        : { maxCost: frozen.maxCost }),
      ...(frozen.maxWallClockMs === undefined
        ? {}
        : { maxWallClockMs: frozen.maxWallClockMs }),
      ...(frozen.maxToolCalls === undefined
        ? {}
        : { maxToolCalls: frozen.maxToolCalls }),
    },
    startedAt,
  });
}

export function createRunBudget(input: {
  readonly limits: RunLimits;
  readonly startedAt: ClockReading;
}): RunBudget {
  return budgetWithPendingCharges(input).budget;
}

function budgetWithPendingCharges(input: { readonly limits: RunLimits; readonly startedAt: ClockReading }) {
  let pending = 0;
  function holdInterrupted() {
    pending++;
    let open = true;
    return () => { if (open) { open = false; pending--; } };
  }
  let turns = 0;
  let tokens = 0;
  const cost = new CostSum();
  let currency: string | undefined;
  let unknownCalls = 0;
  let unknownCostCalls = 0;
  /**
   * 费用里出现过对不上的币种。
   *
   * 一旦出现，**总费用就是未知**：把美元和人民币加成一个数，得到的
   * 是一个看起来精确、实际没有意义的数字，而预算正是按它拦人的。
   */
  let currencyClash = false;
  let toolCalls = 0;

  const spentCost = (): number | undefined => (currencyClash || unknownCostCalls > 0 ? undefined : cost.amount());

  const budget: RunBudget = {
    get spent(): RunSpend {
      return {
        turns,
        tokens,
        cost: spentCost(),
        currency: currencyClash ? undefined : currency,
        unknownCalls,
        toolCalls,
      };
    },

    turnStarted(): void {
      turns += 1;
    },

    toolCallStarted(): void {
      /*
       * **先判再记。** 反过来的话，第 N+1 次会被记进账再抛，于是
       * 「已经调了多少次」比真正派出去的多一次，而那个数字是要给
       * 人看的。
       */
      if (input.limits.maxToolCalls !== undefined && toolCalls >= input.limits.maxToolCalls) {
        throw createPrologueError(
          "AGENT_BUDGET_EXCEEDED",
          `This run already made ${toolCalls} of its ${input.limits.maxToolCalls} tool calls; nothing was executed.`,
        );
      }
      toolCalls += 1;
    },

    turnResampled(): void {
      turns -= 1;
    },

    record(receipt): void {
      tokens += usageTokens(receipt);
      const money = receipt.cost;
      const priced = money.source !== "unknown" && validMoney(money);
      if (receipt.input.source === "unknown" || receipt.output.source === "unknown" || !priced) unknownCalls += 1;
      if (!priced) {
        unknownCostCalls += 1;
        return;
      }
      if (currency !== undefined && money.currency !== currency) currencyClash = true;
      currency = money.currency;
      cost.add(money.amount);
    },

    assertCanDispatch(now): void {
      const { limits } = input;
      if (pending && (limits.maxCost !== undefined || limits.maxTokens !== undefined)) {
        throw createPrologueError("AGENT_BUDGET_EXCEEDED", "A tool charge is still being checked against this run's budget.", { budgetKind: "budget" });
      }
      const elapsedMs = now.monotonicMs - input.startedAt.monotonicMs;

      if (turns > limits.maxTurns) {
        throw createPrologueError(
          "AGENT_BUDGET_EXCEEDED",
          `This run already took ${turns} of its ${limits.maxTurns} turns; nothing was sent.`,
          { budgetKind: "turns" },
        );
      }
      if (limits.maxWallClockMs !== undefined && elapsedMs >= limits.maxWallClockMs) {
        // 墙钟是四个里唯一能拦住「一次调用挂住不动」的——轮次和
        // token 在那种情况下一个都不会涨。
        throw createPrologueError(
          "AGENT_BUDGET_EXCEEDED",
          `This run has been going for ${elapsedMs}ms of its ${limits.maxWallClockMs}ms; nothing was sent.`,
          { budgetKind: "duration" },
        );
      }
      if (limits.maxTokens !== undefined && tokens >= limits.maxTokens) {
        throw createPrologueError(
          "AGENT_BUDGET_EXCEEDED",
          `This run already used ${tokens} of its ${limits.maxTokens} tokens` +
            (unknownCalls > 0 ? ` (plus ${unknownCalls} call(s) of unknown size)` : "") +
            "; nothing was sent.",
          { budgetKind: "budget" },
        );
      }
      if (limits.maxCost !== undefined) {
        if (unknownCostCalls > 0) {
          throw createPrologueError("AGENT_BUDGET_EXCEEDED", "This run has calls of unknown cost and cannot safely dispatch under its cost limit; nothing was sent.", { budgetKind: "budget" });
        }
        const known = spentCost();
        if (known === undefined) {
          // 币种对不上，总费用没有意义。**有费用上限就必须停**——
          // 按一个没意义的数继续发，等于没有上限。
          throw createPrologueError(
            "AGENT_BUDGET_EXCEEDED",
            "This run mixed currencies, so its spend cannot be compared to the cost limit; nothing was sent.",
            { budgetKind: "budget" },
          );
        }
        if (currency !== undefined && currency !== limits.maxCost.currency) {
          throw createPrologueError(
            "AGENT_BUDGET_EXCEEDED",
            `This run spent ${currency} but its limit is in ${limits.maxCost.currency}; nothing was sent.`,
            { budgetKind: "budget" },
          );
        }
        if (known >= limits.maxCost.amount) {
          throw createPrologueError(
            "AGENT_BUDGET_EXCEEDED",
            `This run already spent ${known} of its ${limits.maxCost.amount} ${limits.maxCost.currency}` +
              (unknownCalls > 0 ? ` (plus ${unknownCalls} call(s) of unknown cost)` : "") +
              "; nothing was sent.",
            { budgetKind: "budget" },
          );
        }
      }
    },
  };
  return { budget, holdInterrupted };
}

/**
 * 轮次上限只认有限的正数（取整）；不是数、非有限、小于 1 一律按给的默认。
 * 一个 `1e9` 或 `Infinity` 的轮次上限等于没有上限——跑飞的那一跑就没有东西拦得住。
 */
export function boundedTurns(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1 ? Math.floor(value) : fallback;
}
