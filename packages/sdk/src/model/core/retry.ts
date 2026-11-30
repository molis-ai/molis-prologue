import type { RandomSource } from "../../kernel/core/index.js";

/**
 * 退避策略。**只有模型调用这一层用它**——工具、工作区、命令的重试
 * 语义归副作用链，不共用这套数。
 */
export interface RetryPolicy {
  /** 一共发几次，**含第一次**。1 就是不重试。 */
  readonly maxAttempts: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  /**
   * 连接断时一个回答字节都没收到（`RetrySignal.unanswered`）的那一类，一共最多发几次，**含第一次**，
   * 且不超过 `maxAttempts`。不给就是 `DEFAULT_MAX_UNANSWERED_ATTEMPTS`。对方可能已经收下并计费，
   * 每多发一次都可能多收一次钱，所以默认比一般上限小；用完就停，失败照样带 `retryable` 交给人手动重试。
   */
  readonly maxUnansweredAttempts?: number;
}

/**
 * 一次模型调用没给 `timeoutMs`、App 也没配 `config.model.timeoutMs` 时的默认（180 秒）。它是 Host 的
 * 「连上」（发出到拿到响应头）和「帧间静默」两张表的缺省，不是整条流的总时长；也是 Agent 循环里同一个目标
 * 自动重发的墙钟预算（重发只在还剩时间时才开始）。单次 Run 和 Agent 循环两处缺省都取它。
 */
export const DEFAULT_MODEL_TIMEOUT_MS = 180_000;

/** 「没回答就断了」那一类默认一共发两次：自动补发一次。 */
export const DEFAULT_MAX_UNANSWERED_ATTEMPTS = 2;

/**
 * 上一次失败之后，从 Host 问回来的三件事。
 *
 * 三个默认值都是**不重发**的那一边：Host 说不清楚就当作已经派出、
 * 不可重试。宁可让人手动再来一次，也不要静默地把一次收费的调用
 * 变成两次。
 */
export interface RetrySignal {
  readonly dispatched: boolean;
  readonly retryable: boolean;
  readonly retryAfterMs: number | undefined;
  /** 见 `ModelNetworkInspect.unanswered`：连接断时一个回答字节都没收到。 */
  readonly unanswered?: boolean;
}

/**
 * 这一次**还能不能再发一次**——重发同一个目标、或者换到备选，都问这一句。
 *
 * 派出去了、对方又没明说可以重试，就是不能。结果未知不等于没发生：
 * 那一次可能已经跑完并计了费，再发一次就是一份请求收两次钱、两个答案。
 *
 * 写成一处是因为重试和备选**是同一条判据**。写两遍迟早会有一遍改漏。
 */
export function canSendAgain(signal: RetrySignal): boolean {
  return !signal.dispatched || signal.retryable;
}

export type RetryDecision =
  | { readonly kind: "retry"; readonly waitMs: number }
  | { readonly kind: "stop"; readonly why: string };

/**
 * 要不要再发一次，以及等多久。**纯函数**——不睡，不发网，不读钟。
 *
 * 睡在调用方：这里只把「等多久」算出来，好让「等不起就别等」这件事
 * 在等之前就判得出来。
 */
export function decideRetry(input: {
  /** 已经发过几次。第一次失败后传 1。 */
  readonly attempt: number;
  readonly policy: RetryPolicy;
  readonly signal: RetrySignal;
  readonly random: RandomSource;
  /** 距离这次调用的墙钟截止还剩多少毫秒。 */
  readonly remainingMs: number;
}): RetryDecision {
  const { attempt, policy, signal, remainingMs } = input;
  // 这一条排在次数和等待之前：它不是「这次不划算」，是「这次不许」。
  if (!canSendAgain(signal)) {
    return {
      kind: "stop",
      why: "That request already went out and the provider did not say it is safe to send again.",
    };
  }
  const limit = signal.unanswered === true
    ? Math.min(policy.maxAttempts, policy.maxUnansweredAttempts ?? DEFAULT_MAX_UNANSWERED_ATTEMPTS)
    : policy.maxAttempts;
  if (attempt >= limit) {
    return { kind: "stop", why: `Gave up after ${attempt} attempts.` };
  }
  const waitMs = signal.retryAfterMs ?? backoffMs(attempt, policy, input.random);
  /*
   * **等之前就算。** 等完再发现来不及，等的这段时间就是白白花掉的
   * 墙钟，而且人还得多等一轮才看到同一个失败。
   */
  if (waitMs >= remainingMs) {
    return {
      kind: "stop",
      why: `Waiting ${waitMs}ms would pass this call's deadline (${remainingMs}ms left).`,
    };
  }
  return { kind: "retry", waitMs };
}

/**
 * 指数退避 + 抖动。抖动**取自注入进来的随机源**，不是系统那个
 * ——否则测不出「第三次等了多久」。
 *
 * 留一半固定、抖一半：全抖会让第一次重试可能几乎不等，等于没退避。
 */
function backoffMs(attempt: number, policy: RetryPolicy, random: RandomSource): number {
  const grown = policy.baseDelayMs * 2 ** (attempt - 1);
  const capped = Math.min(grown, policy.maxDelayMs);
  return Math.round(capped * (0.5 + random.next() * 0.5));
}
