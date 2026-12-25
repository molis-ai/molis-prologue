/**
 * 出网调用簿：已准备、在途和到头的模型网络调用。
 *
 * 拥有：记录的去留。在途的握着请求体；**到头的只留小记录，而且有上限**。
 * 不拥有：派出本身、许可的签发与核验（`NodeNetwork`）。
 *
 * 一条长会话每一轮的请求体都是整段历史。到头的调用要是还握着体、附件、头和 AbortController，
 * 堆就随轮数超线性地涨——所以一到头就放掉，只留 `inspect` 和改图下载回看父调用时要核的那几样。
 */

import { createPrologueError, type PrologueError } from "../../kernel/core/index.js";
import type { ModelAnswer, ModelAnswerFields, ModelNetworkPrepareInput, NetworkAddressPolicy, ModelNetworkInspect, ModelNetworkInspectStatus, ModelNetworkMethod } from "../core/index.js";

export interface CallRecord {
  endpoint: string;
  /** 签发许可时的来源。重定向换了来源就不能把认证头带过去。 */
  credentialOrigin: string;
  /** 一次性许可的 id，不是长期密钥的 id。 */
  useTokenId: string;
  body: Uint8Array;
  /** 派出那一刻要替进体里的附件。**内容不在这里，只有 stageId。** */
  attachments: readonly { readonly placeholder: string; readonly stageId: string }[];
  timeoutMs: number;
  connectTimeoutMs: number;
  idleTimeoutMs: number;
  authScheme: ModelNetworkPrepareInput["authScheme"];
  extraHeaders: Record<string, string>;
  method: ModelNetworkMethod;
  addressPolicy?: NetworkAddressPolicy;
  imageDownload: boolean;
  maxResponseBytes?: number;
  channel: string;
  status: ModelNetworkInspectStatus;
  abort: AbortController;
  /** 见 `ModelNetworkInspect`。**默认是不许重发的那一边。** */
  dispatched: boolean;
  retryable: boolean;
  retryAfterMs: number | undefined;
  /** 见 `ModelNetworkInspect.unanswered`。 */
  unanswered: boolean;
  /** 见 `ModelNetworkInspect.idleTimedOut`。 */
  idleTimedOut?: boolean;
  /** 点了名要从答复里读的字段，和读到的。 */
  answerFields?: ModelAnswerFields;
  answer?: ModelAnswer;
  /** `execute` 已经进来过（许可已取走）。之后的取消只打断它，收尾归 `execute`。 */
  executing: boolean;
}

/** 一次调用到头之后留下的全部：`inspect` 的四个答复，和改图下载回看父调用时要核的三样。 */
export interface SettledCall {
  readonly status: ModelNetworkInspectStatus;
  readonly dispatched: boolean;
  readonly retryable: boolean;
  readonly retryAfterMs: number | undefined;
  readonly unanswered: boolean;
  readonly idleTimedOut?: true;
  readonly answer?: ModelAnswer;
  readonly channel: string;
  readonly imageDownload: boolean;
  /** 改图下载只许回到这个来源（回环时）——见 `NodeNetwork.prepare`。 */
  readonly origin: string;
  /** 取消在 `execute` 之前就到了：第一次 `execute` 仍答 `cancelled`，之后按许可已用算。 */
  executed: boolean;
  /** 准备后未执行即超过许可 TTL 被清扫：后续再执行明确报过期而非已消费。 */
  readonly expired?: boolean;
}

/**
 * 到头的调用留多少条小记录。
 *
 * `inspect` 都是调用一结束就问；改图下载回看的是刚完成的那一次。留得比在途并发多得多就够了。
 * 超出的最早那几条被忘掉，再问就落到「不认识」那一边：**按已派出、不可重发答**——
 * 重试只会因此少发，不会多发。
 */
export const MAX_SETTLED_CALLS = 1024;

export function spentPermit(): PrologueError {
  return createPrologueError(
    "CREDENTIAL_USE_TOKEN_SPENT",
    "This request's one-time credential permit was already used or never issued.",
  );
}

export class NodeNetworkCalls {
  /** 还没到头的调用。只有它们握着请求体。 */
  private readonly live = new Map<string, CallRecord>();
  /** 到头的调用，按到头的先后。 */
  private readonly settled = new Map<string, SettledCall>();

  /** `releasePermit`：到头时把没用掉的一次性许可一并作废。 */
  constructor(private readonly releasePermit: (useTokenId: string) => void) {}

  add(id: string, record: CallRecord): void {
    this.live.set(id, record);
  }

  /** 改图下载要回看的父调用。父调用必须已完成，所以只可能在到头的那本里。 */
  parent(id: string): SettledCall | undefined {
    return this.settled.get(id);
  }

  /**
   * `execute` 进门：交回在途记录，并记下它已经进来过。
   *
   * 派出前就被取消的那一次，第一次进门答 `cancelled`，出网次数为零；
   * 其余到头的、或同一个 handle 并发第二次进门，许可都已被取走。
   */
  start(id: string): CallRecord | "cancelled" {
    const record = this.live.get(id);
    if (record === undefined) {
      const settled = this.settled.get(id);
      if (settled === undefined) {
        throw createPrologueError("MODEL_NETWORK_FAILED", "Unknown model network handle.");
      }
      if (settled.status === "cancelled" && !settled.executed) {
        settled.executed = true;
        return "cancelled";
      }
      if (settled.expired === true) {
        throw createPrologueError(
          "CREDENTIAL_USE_TOKEN_EXPIRED",
          "This request's one-time credential permit expired before dispatch.",
        );
      }
      throw spentPermit();
    }
    if (record.executing) {
      throw spentPermit();
    }
    record.executing = true;
    return record;
  }

  /** 调用到头：大字段放掉，只留小记录；非终态一律归为 `failed`；小记录超出上限就忘掉最早的。 */
  settle(id: string, record: CallRecord, options?: { readonly expired?: boolean }): void {
    if (this.live.get(id) !== record) return;
    this.live.delete(id);
    this.releasePermit(record.useTokenId);
    const status: ModelNetworkInspectStatus =
      record.status === "completed" || record.status === "cancelled" || record.status === "failed"
        ? record.status
        : "failed";
    this.settled.set(id, {
      status,
      dispatched: record.dispatched,
      retryable: record.retryable,
      retryAfterMs: record.retryAfterMs,
      unanswered: record.unanswered,
      ...(record.idleTimedOut === true ? { idleTimedOut: true as const } : {}),
      ...(record.answer === undefined ? {} : { answer: record.answer }),
      channel: record.channel,
      imageDownload: record.imageDownload,
      origin: record.credentialOrigin,
      executed: record.executing,
      ...(options?.expired === true ? { expired: true } : {}),
    });
    for (const oldest of this.settled.keys()) {
      if (this.settled.size <= MAX_SETTLED_CALLS) break;
      this.settled.delete(oldest);
    }
  }

  /** 清扫已超过许可 TTL 且从未进入 `execute` 的孤儿准备记录，释放请求体与明文许可。 */
  sweepExpired(isExpired: (useTokenId: string) => boolean): void {
    for (const [id, record] of this.live) {
      if (!record.executing && isExpired(record.useTokenId)) {
        this.settle(id, record, { expired: true });
      }
    }
  }

  /**
   * 记下取消。交回还要打断的那一次在途调用（已经进了 `execute` 的）。
   *
   * 还没派出的就此到头，体和许可现在就放掉；已经到头的调用终态不可改写（与 Tauri Host 一致）。
   */
  cancel(id: string): CallRecord | undefined {
    const record = this.live.get(id);
    if (record === undefined) {
      return undefined;
    }
    record.status = "cancelled";
    if (!record.executing) {
      this.settle(id, record);
      return undefined;
    }
    return record;
  }

  inspect(id: string): ModelNetworkInspect {
    const record = this.live.get(id) ?? this.settled.get(id);
    if (record === undefined) {
      // 连这次调用都不认得（或它早已被忘掉），就更说不出它有没有出去过。按不许重发算。
      return { status: "failed", dispatched: true, retryable: false, retryAfterMs: undefined };
    }
    return {
      status: record.status,
      dispatched: record.dispatched,
      retryable: record.retryable,
      retryAfterMs: record.retryAfterMs,
      ...(record.unanswered ? { unanswered: true as const } : {}),
      ...(record.idleTimedOut ? { idleTimedOut: true as const } : {}),
      ...(record.answer === undefined ? {} : { answer: record.answer }),
    };
  }
}
