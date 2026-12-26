import { holdInterruptedUsage, unknownUsage, type UsageLedger, type UsageReceipt } from "./usage.js";
import { armBoundedTimeout, awaitWhileActive, createPrologueError, type PrologueError } from "../../kernel/core/index.js";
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

interface ResponseBody {
  readonly handle: ModelNetworkHandle;
  readonly bytes: Uint8Array;
  readonly contentType?: string;
}

/** Attribute this already-settled request to its caller. No access to the Runtime ledger. */
export interface UsageAttribution {
  assertCanDispatch(now: import("../../kernel/core/index.js").ClockReading): void;
  holdInterrupted(): () => void;
  record(callId: string, receipt: UsageReceipt): void;
}

interface RequestBill {
  readonly usage: UsageLedger;
  readonly run?: UsageAttribution | undefined;
  authorized?: boolean;
  dispatched: boolean;
  handle?: ModelNetworkHandle;
}

type CheckInputs = (atMs: number) => void;
interface MeteredRequest {
  readonly checkInputs?: CheckInputs | undefined;
  readonly usage: UsageLedger;
  readonly signal: AbortSignal;
  readonly localMaxBytes?: number | undefined;
  readonly run?: UsageAttribution | undefined;
  readonly target?: { readonly protocol: string; readonly endpoint: string; readonly model: string };
  readonly onUsage?: ((receipt: UsageReceipt) => void) | undefined;
}

/** Bounded native model I/O shared by image and structured protocols. Host alone performs network access. */
export function createModelResponses(host: PrologueHost) {
  const active = new Map<AbortController, Promise<unknown>>();
  let closed = false;
  const shutdown = new AbortController();
  /**
   * `localMaxBytes`：在 JS 这边按收到的字节截住响应（超了 `RESOURCE_LIMIT_EXCEEDED`，Host 取消这次出网），
   * 给不收 `maxResponseBytes` 的 Host 用；`input.maxResponseBytes` 仍由 Host 截。
   */
  function request(input: ModelNetworkPrepareInput, signal?: AbortSignal, localMaxBytes?: number,
    checkInputs?: CheckInputs, bill?: RequestBill): Promise<ResponseBody> {
    if (closed) return Promise.reject(createPrologueError("RUNTIME_NOT_READY", "Model inference is closed."));
    const controller = new AbortController();
    const timeout = new AbortController();
    const combined = AbortSignal.any([shutdown.signal, controller.signal, timeout.signal, ...(signal ? [signal] : [])]);
    const task = (async () => {
      let handle: ModelNetworkHandle | undefined;
      let disarm: () => void = () => {};
      let stopping: Promise<void> | undefined;
      const abort = () => { if (handle) stopping ??= host.cancelModelNetwork(handle).catch(() => {}); };
      combined.addEventListener("abort", abort, { once: true });
      try {
        combined.throwIfAborted();
        disarm = armBoundedTimeout(input.timeoutMs, () => {
          timeout.abort(createPrologueError("MODEL_NETWORK_FAILED", "The model request timed out."));
        });
        bill?.usage.assertCanDispatch();
        handle = await awaitWhileActive(host.prepareModelNetwork(input), combined, late => host.cancelModelNetwork(late));
        if (bill) bill.handle = handle;
        combined.throwIfAborted();
        const chunks: Uint8Array[] = [];
        let length = 0, contentType: string | undefined, rejected: number | undefined;
        const outcome = await awaitWhileActive(host.executeModelNetwork({ handle, onFrame: () => {},
          ...((bill || checkInputs) && { beforeDispatch: async () => {
            const now = bill?.run || checkInputs ? await host.readClock() : undefined;
            return () => {
              combined.throwIfAborted();
              if (now) checkInputs?.(now.wallTimeMs);
              if (bill) {
                bill.usage.assertCanDispatch();
                if (now) bill.run?.assertCanDispatch(now);
                bill.authorized = true;
              }
            };
          } }),
          onResponse: response => {
            if (bill) bill.dispatched = true;
            if (response.status < 200 || response.status > 299) rejected = response.status;
            contentType = response.contentType;
          },
          onBytes: chunk => {
            if (bill) bill.dispatched = true;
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
        if (bill && outcome === "completed") bill.dispatched = true;
        if (outcome === "cancelled") throw createPrologueError("CANCELLED", "Model inference was cancelled.");
        if (rejected !== undefined) throw rejectionOf(rejected, chunks);
        const bytes = new Uint8Array(length); let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
        return { handle, bytes, ...(contentType ? { contentType } : {}) };
      } catch (error) {
        if (handle && bill && !bill.dispatched) {
          // Only a positive Host finding that no bytes left can clear an authorized attempt.
          const inspected = await host.inspectModelNetwork(handle).catch(() => undefined);
          bill.dispatched = inspected?.dispatched ?? (bill.authorized === true);
        }
        abort();
        if (!combined.aborted) await stopping;
        combined.throwIfAborted(); throw error;
      } finally {
        disarm();
        combined.removeEventListener("abort", abort);
      }
    })();
    active.set(controller, task);
    void task.finally(() => active.delete(controller)).catch(() => {});
    return task;
  }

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
    request,
    nowMs: async () => (await host.readClock()).wallTimeMs,
    /** Bill the business request once, even when decoding fails. Result downloads use request directly. */
    async paid<T>(input: ModelNetworkPrepareInput, options: MeteredRequest,
      read: (body: ResponseBody, report: (usage: UsageReceipt) => void) => { value: T; receipt: UsageReceipt }): Promise<T> {
      const target = options.target && {
        endpoint: options.target.endpoint, model: options.target.model, protocol: options.target.protocol,
      };
      const bill: RequestBill = { usage: options.usage, run: options.run, dispatched: false };
      let release: (() => void) | undefined;
      const interrupted = () => {
        if (!bill.authorized && !bill.dispatched) return;
        const clear = holdInterruptedUsage(bill.usage);
        const clearRun = bill.run?.holdInterrupted();
        release = () => { clear(); clearRun?.(); };
      };
      options.signal.addEventListener("abort", interrupted, { once: true });
      let receipt: UsageReceipt | undefined;
      try {
        const body = await request(input, options.signal, options.localMaxBytes, options.checkInputs, bill);
        options.signal.throwIfAborted();
        // A provider may have charged even when validation of its payload fails.
        const decoded = read(body, usage => { receipt ??= usage; });
        receipt ??= decoded.receipt;
        return decoded.value;
      } finally {
        try {
          if (bill.dispatched) {
            const at = await host.readClock().then(clock => clock.wallTimeMs, () => undefined);
            const settled = bill.usage.record(receipt ?? unknownUsage(), at, target);
            if (bill.handle) bill.run?.record(bill.handle.id, settled);
            // 听的人自己的错（当场抛的、过后才拒绝的）不改这一次的结果，也不成为没人接的拒绝。
            void (async () => options.onUsage?.(settled))().catch(() => {});
          }
        } finally {
          options.signal.removeEventListener("abort", interrupted);
          release?.();
        }
      }
    },
    async close() { closed = true; shutdown.abort(); for (const controller of active.keys()) controller.abort(); await Promise.allSettled([...active.values()]); },
  };
}
export type ModelResponses = ReturnType<typeof createModelResponses>;
