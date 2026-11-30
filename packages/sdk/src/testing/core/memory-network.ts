import { createPrologueError } from "../../kernel/core/index.js";
import type { ModelNetworkInspectStatus, ModelNetworkPort } from "../../host/core/index.js";

/** A prepared MemoryHost request owns its one-use permit, final wait and dispatch facts. */
export interface CallRecord {
  status: ModelNetworkInspectStatus;
  dispatched: boolean;
  retryable: boolean;
  retryAfterMs: number | undefined;
  unanswered?: boolean;
  abort: (() => void) | undefined;
  readonly timeoutMs: number;
  dispatchWait?: { readonly deadlineMs: number; readonly reject: (error: unknown) => void };
  /** 一次性许可的 id，不是长期密钥的 id。 */
  useTokenId: string;
  /** 走的哪条通道、打到哪个 origin、是不是一次改图下载：改图下载认父调用时要核这三样（和真 Host 同一条）。 */
  readonly channel?: string;
  readonly origin?: string;
  readonly imageDownload?: boolean;
  /** 回来的正文最多多少字节；超了和真 Host 一样报 `MODEL_RESPONSE_INVALID`。 */
  readonly maxResponseBytes?: number;
}

export interface UseToken {
  readonly credentialId: string;
  readonly expiresAtMs: number;
}

export function cancelled(record: CallRecord): boolean { return record.status === "cancelled"; }
const timeout = () => createPrologueError("MODEL_NETWORK_FAILED", "The network dispatch guard timed out.");

/** Virtual time expires pending authorization, using the same calls owned by MemoryHost. */
export function expireMemoryDispatches(records: Iterable<CallRecord>, now: number): void {
  for (const record of records) {
    if (record.dispatchWait && record.dispatchWait.deadlineMs <= now) record.dispatchWait.reject(timeout());
  }
}

/** Consume the permit, await authorization, then return a fence for the caller's synchronous send point. */
export async function authorizeMemoryDispatch(record: CallRecord, useTokens: Map<string, UseToken>, now: () => number,
  beforeDispatch: Parameters<ModelNetworkPort["executeModelNetwork"]>[0]["beforeDispatch"]): Promise<() => boolean> {
  if (cancelled(record)) return () => false;
  record.status = "running";
  // 消费许可：取走再核过期。重放同一个 handle 时表里已经没有它了。
  const token = useTokens.get(record.useTokenId);
  useTokens.delete(record.useTokenId);
  const deadlineMs = now() + record.timeoutMs;
  let dispatchWait: CallRecord["dispatchWait"];
  try {
    if (token === undefined) throw createPrologueError("CREDENTIAL_USE_TOKEN_SPENT", "This request's one-time credential permit was already used or never issued.");
    if (now() > token.expiresAtMs) throw createPrologueError("CREDENTIAL_USE_TOKEN_EXPIRED", "This request's one-time credential permit expired before dispatch.");
    let assertCurrent: (() => void) | undefined;
    if (beforeDispatch !== undefined) {
      const stopped = new Promise<never>((_resolve, reject) => {
        record.abort = () => reject(createPrologueError("CANCELLED", "The network request was cancelled."));
        dispatchWait = { deadlineMs, reject };
        record.dispatchWait = dispatchWait;
      });
      assertCurrent = await Promise.race([beforeDispatch(), stopped]);
      if (typeof assertCurrent !== "function") throw createPrologueError("HOST_RESPONSE_INVALID", "The final dispatch authorization did not return a fence.");
    }
    return () => {
      if (cancelled(record)) return false;
      try {
        if (beforeDispatch !== undefined && now() >= deadlineMs) throw timeout();
        const checked: unknown = assertCurrent?.();
        if (checked !== null && typeof checked === "object" && "then" in checked && typeof checked.then === "function") {
          void Promise.resolve(checked).catch(() => undefined);
          throw createPrologueError("HOST_RESPONSE_INVALID", "The final dispatch fence must complete synchronously.");
        }
        if (cancelled(record)) return false;
        if (beforeDispatch !== undefined && now() >= deadlineMs) throw timeout();
        return true;
      } catch (error) {
        if (cancelled(record)) return false;
        record.status = "failed";
        throw error;
      }
    };
  } catch (error) {
    if (cancelled(record)) return () => false;
    record.status = "failed";
    throw error;
  } finally {
    // A rejected replay never owns the first execution's pending wait.
    if (dispatchWait !== undefined && record.dispatchWait === dispatchWait) {
      record.abort = undefined;
      delete record.dispatchWait;
    }
  }
}
