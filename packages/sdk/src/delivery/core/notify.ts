import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";

/**
 * 告诉 App「**这次结束了**」。
 *
 * 不拥有：信封与送达语义、钩子、事件订阅。
 *
 * 和 `hooks/transport` 的 HTTP 型钩子分工：钩子是**事件点上的可插拔
 * 动作**；这一册只管「终态告诉 App」这一件事。
 *
 * **不绑即时通讯，也不接受任意网址**——目的地是有类型的。
 */

/** 三档。**默认关。** */
export type NotifyLevel =
  /** 一次都不发。 */
  | "off"
  /** 只在没做成的时候发。 */
  | "failures"
  /** 每次终态都发。 */
  | "always";

/**
 * 什么算终态。**完成、失败、取消、绊停都算。**
 *
 * 绊停（`guardrail`）不是「失败」，但同样是「这一跑到此为止」，而人同样想知道。
 */
export type TerminalOutcome = "completed" | "failed" | "cancelled" | "guardrail";

/** 哪几种算「没做成」。**只失败档看这个。** */
const NOT_DONE: readonly TerminalOutcome[] = Object.freeze([
  "failed",
  "cancelled",
  "guardrail",
]);

/**
 * 一条通知的载荷。
 *
 * **只带终态、原因和引用。** 没有正文、没有绝对路径、没有密钥——不是
 * 「发之前记得擦一遍」，是这个类型里就没有放它们的地方。
 */
export interface Notification {
  readonly runRef: ExactRef<"run">;
  readonly sessionRef: ExactRef<"session">;
  readonly outcome: TerminalOutcome;
  /** 有界的一句话。**错误码那种，不是错误正文。** */
  readonly reason: string | undefined;
}

/** 一句话最长多少。 */
export const MAX_NOTIFY_REASON_CHARS = 200;

/**
 * 目的地。**有类型的**，任意 URL 和任意令牌一律不接受。
 *
 * 进程内回调是唯一一种「App 自己接着」的形态：它接下来弹不弹系统
 * 提醒是 App 的界面，这一册不管。
 */
export type NotifySink = (notification: Notification) => void | Promise<void>;

export interface NotifierInput {
  readonly level?: NotifyLevel;
  /** 不接就是不发。**没接和 `off` 是同一个结果**，但理由不同。 */
  readonly sink?: NotifySink;
  /** 发不出去往哪记。**通知失败只记录，不改 Run 的终态。** */
  readonly onFailure?: (error: unknown) => void;
}

export interface Notifier {
  readonly level: NotifyLevel;
  /**
   * 一次终态。
   *
   * **同一次终态只通知一次**：重试和重放都会再走一遍这里，而人不该
   * 因此收到两条。
   */
  settled(input: {
    readonly runRef: ExactRef<"run">;
    readonly sessionRef: ExactRef<"session">;
    readonly outcome: TerminalOutcome;
    readonly reason?: string;
  }): Promise<void>;
  /** 发过几次。**「只失败档下成功的 Run 通知为零」靠它验。** */
  readonly sent: number;
}

function trim(reason: string | undefined): string | undefined {
  if (reason === undefined) {
    return undefined;
  }
  /*
   * **只留一句话。**
   *
   * 通知是「这次结束了」，不是一份报告；把错误正文整段带上，一条
   * 通知就成了搬运正文的第二条路。
   */
  return reason.length <= MAX_NOTIFY_REASON_CHARS
    ? reason
    : `${reason.slice(0, MAX_NOTIFY_REASON_CHARS)}…`;
}

export function createNotifier(input: NotifierInput = {}): Notifier {
  const level = input.level ?? "off";
  /**
   * 已经通知过的那几次。
   *
   * **只记这个进程里发生过的**，而且**不落盘**：重启后不补发历史
   * 终态——那会让人收到一堆过期通知。要查用 `observability/open-work`。
   */
  const MAX_TOLD_RUNS = 4_096;
  const told = new Set<string>();
  let sent = 0;

  return {
    level,
    get sent() {
      return sent;
    },

    async settled({ runRef, sessionRef, outcome, reason }): Promise<void> {
      if (level === "off" || input.sink === undefined) {
        /*
         * **关着的时候一次都不发。**
         *
         * 判在最前面：后面那几步里有构造载荷的，关着还构造一遍是白
         * 做工，而且那份载荷会在内存里存在一小会儿。
         */
        return;
      }
      if (level === "failures" && !NOT_DONE.includes(outcome)) {
        return;
      }
      if (told.has(runRef.id)) {
        // 重试和重放都会再走一遍这里，而人不该因此收到两条。
        return;
      }
      told.add(runRef.id);
      if (told.size > MAX_TOLD_RUNS) {
        const oldest = told.values().next().value;
        if (oldest !== undefined) told.delete(oldest);
      }
      sent += 1;
      try {
        await input.sink({
          runRef,
          sessionRef,
          outcome,
          reason: trim(reason),
        });
      } catch (error) {
        /*
         * **发不出去不改 Run 的终态。**
         *
         * 一次通知失败把一次成功的 Run 变成失败，是这一块最不能有的
         * 行为——通知是附加物，不是主体。也不重试到天亮：记下来，
         * 让人去看。
         */
        input.onFailure?.(error);
      }
    },
  };
}

/**
 * 目的地合规吗。
 *
 * **任意 URL 和任意令牌一律不接受。** 这个函数存在的意义就是让「有人
 * 想传一个网址进来」这件事有个明确的拒绝点——而不是它悄悄能用。
 */
export function assertSinkTyped(candidate: unknown): NotifySink {
  if (typeof candidate === "function") {
    return candidate as NotifySink;
  }
  throw createPrologueError(
    "NOTIFY_SINK_UNTYPED",
    "A completion notification goes to a typed destination — an in-process callback — not to a URL or a token.",
  );
}
