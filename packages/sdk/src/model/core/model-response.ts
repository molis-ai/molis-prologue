import { armBoundedTimeout, createPrologueError, type PrologueError } from "../../kernel/core/index.js";
import { classifyProviderRejection, PROVIDER_REJECTION_READ_BYTES, type ModelNetworkHandle, type ModelNetworkPrepareInput, type PrologueHost } from "../../host/core/index.js";

/** 非 2xx：读一小截正文归进闭集 `providerReason`（鉴权、配额一类），原文不进消息。 */
function rejectionOf(status: number, head: readonly Uint8Array[]): PrologueError {
  const bytes = new Uint8Array(head.reduce((sum, one) => sum + one.byteLength, 0));
  let at = 0;
  for (const one of head) { bytes.set(one, at); at += one.byteLength; }
  const providerReason = classifyProviderRejection(new TextDecoder().decode(bytes.subarray(0, PROVIDER_REJECTION_READ_BYTES)));
  return createPrologueError("MODEL_HTTP_ERROR",
    `The model provider rejected the request (${status}${providerReason === undefined ? "" : `, ${providerReason}`}).`,
    { status, ...(providerReason === undefined ? {} : { providerReason }) });
}

/** Bounded native model I/O shared by image and structured protocols. Host alone performs network access. */
export function createModelResponses(host: PrologueHost) {
  const active = new Map<AbortController, Promise<unknown>>();
  let closed = false;
  const shutdown = new AbortController();
  return {
    /** Covers parsing and publication too, not only the network Promise. */
    run<T>(signal: AbortSignal | undefined, operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
      if (closed) return Promise.reject(createPrologueError("RUNTIME_NOT_READY", "Model inference is closed."));
      const controller = new AbortController();
      const combined = AbortSignal.any([shutdown.signal, controller.signal, ...(signal ? [signal] : [])]);
      const task = (async () => { combined.throwIfAborted(); const result = await operation(combined); combined.throwIfAborted(); return result; })();
      active.set(controller, task);
      void task.finally(() => active.delete(controller)).catch(() => {});
      return task;
    },
    /**
     * `localMaxBytes`：在 JS 这边按收到的字节截住响应（超了 `RESOURCE_LIMIT_EXCEEDED`，Host 取消这次出网），
     * 给不收 `maxResponseBytes` 的 Host 用；`input.maxResponseBytes` 仍由 Host 截。
     */
    request(input: ModelNetworkPrepareInput, signal?: AbortSignal, localMaxBytes?: number): Promise<{ handle: ModelNetworkHandle; bytes: Uint8Array; contentType?: string }> {
      if (closed) return Promise.reject(createPrologueError("RUNTIME_NOT_READY", "Model inference is closed."));
      const controller = new AbortController();
      const timeout = new AbortController();
      const combined = AbortSignal.any([shutdown.signal, controller.signal, timeout.signal, ...(signal ? [signal] : [])]);
      const task = (async () => {
        let handle: ModelNetworkHandle | undefined;
        let disarm: () => void = () => {};
        const abort = () => { if (handle) void host.cancelModelNetwork(handle).catch(() => {}); };
        combined.addEventListener("abort", abort, { once: true });
        try {
          combined.throwIfAborted();
          disarm = armBoundedTimeout(input.timeoutMs, () => {
            timeout.abort(createPrologueError("MODEL_NETWORK_FAILED", "The model request timed out."));
          });
          const prepared = host.prepareModelNetwork(input);
          void prepared.then(late => { if (combined.aborted) return host.cancelModelNetwork(late); }).catch(() => {});
          handle = await waitForModelWork(prepared, combined);
          if (combined.aborted) { await host.cancelModelNetwork(handle); combined.throwIfAborted(); }
          const chunks: Uint8Array[] = [];
          let length = 0, contentType: string | undefined, rejected: number | undefined;
          const outcome = await waitForModelWork(host.executeModelNetwork({ handle, onFrame: () => {},
            onResponse: response => {
              if (response.status < 200 || response.status > 299) rejected = response.status;
              contentType = response.contentType;
            },
            onBytes: chunk => {
              combined.throwIfAborted(); length += chunk.byteLength;
              if (rejected !== undefined) {
                // 拒绝正文只读够归类的那一截，够了就停。
                chunks.push(Uint8Array.from(chunk));
                if (length >= PROVIDER_REJECTION_READ_BYTES) throw rejectionOf(rejected, chunks);
                return;
              }
              if (input.maxResponseBytes !== undefined && length > input.maxResponseBytes) throw createPrologueError("MODEL_RESPONSE_INVALID", "The model response exceeded its byte limit.");
              if (localMaxBytes !== undefined && length > localMaxBytes) throw createPrologueError("RESOURCE_LIMIT_EXCEEDED", `The model response is over the ${String(localMaxBytes)}-byte ceiling; nothing was kept.`);
              chunks.push(Uint8Array.from(chunk));
            },
          }), combined);
          combined.throwIfAborted();
          if (outcome === "cancelled") throw createPrologueError("CANCELLED", "Model inference was cancelled.");
          if (rejected !== undefined) throw rejectionOf(rejected, chunks);
          const bytes = new Uint8Array(length); let offset = 0;
          for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
          return { handle, bytes, ...(contentType ? { contentType } : {}) };
        } catch (error) {
          if (handle) await host.cancelModelNetwork(handle).catch(() => {});
          combined.throwIfAborted(); throw error;
        } finally {
          disarm();
          combined.removeEventListener("abort", abort);
        }
      })();
      active.set(controller, task);
      void task.finally(() => active.delete(controller)).catch(() => {});
      return task;
    },
    async close() { closed = true; shutdown.abort(); for (const controller of active.keys()) controller.abort(); await Promise.allSettled([...active.values()]); },
  };
}
export type ModelResponses = ReturnType<typeof createModelResponses>;

/** Stop waiting for an uncooperative preparation; a late handle is cancelled by its owner. */
function waitForModelWork<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) { void work.catch(() => {}); return Promise.reject(signal.reason); }
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    void work.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}
