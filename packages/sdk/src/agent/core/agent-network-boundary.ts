import { createPrologueError, isPrologueError, type ClockReading } from "../../kernel/core/index.js";
import type { ModelNetworkHandle, ModelNetworkPort } from "../../host/core/index.js";
import type { AgentModelNetworkPort, ModelRequestObservationContext } from "./loop-contract.js";
import type { MemoryMessageMeasurement } from "../../context/core/index.js";
import type { ModelEvent, ModelProtocol } from "../../model/core/index.js";
import type { RunMemoryContext } from "./agent-memory-context.js";

type MemoryUse = Extract<ModelEvent, { type: "memory-context" }>;
type CallStatus = MemoryUse["status"] & ModelRequestObserved["status"];

/**
 * One model request of an Agent run, handed to the App once its outcome is known (`CreateRuntimeInput.onModelRequest`).
 *
 * For private replay requests, body is a JSON omission notice with the original byte length.
 * Otherwise it is the bytes this run handed the Host, copied. Attachments are still placeholders because the Host fills them in at
 * dispatch, and no credential or header is in it. `status` is the same three outcomes as the run's `memory-context` receipt, and
 * `callId` the same handle id its `usage-recorded` and `memory-context` events carry, so a retry or a fallback target is its own request.
 * Only the loop's own turns: a compaction summary, a one-shot call outside the loop, or the download of an image a reply returned is not
 * one of them. A request the Host refused while preparing it, or that this run closed while it was being prepared, never got a handle
 * and is not reported.
 */
export interface ModelRequestObserved {
  readonly runId: string;
  readonly sessionId: string;
  readonly callId: string;
  /** Scheme, host and path of the endpoint: no user name or password, query or fragment. */
  readonly endpoint: string;
  readonly protocol?: ModelProtocol;
  readonly model?: string;
  readonly body: Uint8Array;
  readonly bodyRedacted?: true;
  /** How many attachment substitutions the Host fills in at dispatch; their bytes are not in `body`. */
  readonly attachments: number;
  readonly status: "not-dispatched" | "dispatched-or-unknown" | "response-observed";
  /** Monotonic milliseconds from dispatch start to first response frame/bytes (omitted if none observed). */
  readonly ttftMs?: number;
  /** Monotonic milliseconds from dispatch start to settlement (omitted if never started). */
  readonly durationMs?: number;
  /** Observed HTTP status code (from response or `MODEL_HTTP_ERROR`; omitted on pre-response cancel/network failure). */
  readonly httpStatus?: number;
  /** Stable FNV-1a hex hash of the Static `system` prefix (excludes Dynamic `system` zone). */
  readonly prefixHash?: string;
  /** Stable FNV-1a hex hash of the declared/listed tool specifications for this request. */
  readonly toolsHash?: string;
  /** Whether this protocol's reported `input` tokens already include `cacheRead` (OpenAI: `true`, Anthropic: `false`). */
  readonly promptIncludesCache?: boolean;
}

/** Called synchronously and never awaited; what it throws is dropped. It cannot change, hold or fail the run. */
export type ModelRequestObserver = (request: ModelRequestObserved) => void;

interface ObservedRequest {
  readonly endpoint: string;
  readonly target?: { readonly protocol: ModelProtocol; readonly model: string };
  readonly observation?: ModelRequestObservationContext;
  readonly body: Uint8Array;
  readonly attachments: number;
}
interface PreparedCall {
  readonly assertTarget?: () => void;
  readonly handle: ModelNetworkHandle;
  memory?: MemoryMessageMeasurement | undefined;
  /** Held only until the request's outcome is reported; then dropped, so a long run does not keep every body. */
  request?: ObservedRequest | undefined;
  startedAtMs?: number;
  firstTokenAtMs?: number;
  firstTokenPromise?: Promise<number | undefined> | undefined;
  ttftMs?: number;
  durationMs?: number;
  httpStatus?: number;
  authorized?: boolean;
  started: boolean;
  observed: boolean;
  settled: boolean;
}

/** Bounded, body-free per-handle receipts. A prepared request is not a used memory. */
function reportMemory(call: PreparedCall, status: MemoryUse["status"], input: {
  readonly memory?: RunMemoryContext;
  readonly emit?: (event: MemoryUse) => void;
}): void {
  if (call.memory === undefined || input.memory === undefined) return;
  input.emit?.({ type: "memory-context", callId: call.handle.id, status,
    tokens: call.memory.tokens, basis: call.memory.basis, budgetTokens: input.memory.budgetTokens,
    references: call.memory.references.map((one) => ({ receiptId: one.receiptId, id: one.ref.id, version: one.version })),
    parts: call.memory.parts.map(({ index, tokens, form }) => ({ index, tokens, form })),
  });
}

/** Scheme, host and path only: no user name or password, query or fragment. */
function bareEndpoint(endpoint: string): string {
  try {
    const url = new URL(endpoint);
    return url.origin + url.pathname;
  } catch {
    const cut = endpoint.search(/[?#]/u);
    return (cut < 0 ? endpoint : endpoint.slice(0, cut)).replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/iu, "$1");
  }
}

/** Hand the settled request to the App's observer; nothing it does reaches the run. */
function reportRequest(call: PreparedCall, status: CallStatus, input: {
  readonly observe?: ModelRequestObserver | undefined;
  readonly run?: { readonly runId: string; readonly sessionId: string };
}): void {
  if (call.request === undefined || input.observe === undefined || input.run === undefined) return;
  const { request } = call;
  call.request = undefined;
  const ttftMs =
    call.ttftMs ??
    (call.startedAtMs !== undefined && call.firstTokenAtMs !== undefined
      ? Math.max(0, call.firstTokenAtMs - call.startedAtMs)
      : undefined);
  try {
    input.observe(Object.freeze({
      runId: input.run.runId, sessionId: input.run.sessionId, callId: call.handle.id, endpoint: request.endpoint,
      ...(request.target === undefined ? {} : { protocol: request.target.protocol, model: request.target.model }),
      ...(request.observation?.privateState && { bodyRedacted: true as const }),
      body: request.body, attachments: request.attachments, status,
      ...(ttftMs === undefined ? {} : { ttftMs }),
      ...(call.durationMs === undefined ? {} : { durationMs: call.durationMs }),
      ...(call.httpStatus === undefined ? {} : { httpStatus: call.httpStatus }),
      ...(request.observation === undefined ? {} : {
        prefixHash: request.observation.prefixHash,
        toolsHash: request.observation.toolsHash,
        ...(request.observation.promptIncludesCache === undefined ? {} : { promptIncludesCache: request.observation.promptIncludesCache }),
      }),
    }));
  } catch { /* the observer's failure is the App's; the run goes on */ }
}

function noteFirstResponse(call: PreparedCall, now: () => Promise<ClockReading>, defaultOkStatus: boolean): void {
  call.observed = true;
  if (defaultOkStatus && call.httpStatus === undefined) call.httpStatus = 200;
  if (call.request !== undefined && call.firstTokenPromise === undefined) {
    try {
      call.firstTokenPromise = now().then(
        (reading) => {
          call.firstTokenAtMs = reading.monotonicMs;
          return reading.monotonicMs;
        },
        () => undefined,
      );
    } catch {
      call.firstTokenPromise = Promise.resolve(undefined);
    }
  }
}

async function finishTiming(call: PreparedCall, now: () => Promise<ClockReading>): Promise<void> {
  if (call.request === undefined || call.startedAtMs === undefined) return;
  let endedAtMs: number | undefined;
  try {
    endedAtMs = (await now()).monotonicMs;
  } catch {
    endedAtMs = undefined;
  }
  const firstAtMs = call.firstTokenPromise === undefined ? undefined : await call.firstTokenPromise;
  if (endedAtMs !== undefined) call.durationMs = Math.max(0, endedAtMs - call.startedAtMs);
  if (firstAtMs !== undefined) call.ttftMs = Math.max(0, firstAtMs - call.startedAtMs);
}

/** 一次 Run 的模型能力：只给网络窄口，关口后迟到的准备与帧不能重新派出。 */
export function createAgentNetworkBoundary(input: {
  readonly assertModel?: (target: { protocol: ModelProtocol; model: string; endpoint: string }) => void;
  readonly assertBudget?: (now?: ClockReading) => void;
  readonly assertCurrent?: (() => void) | undefined;
  readonly host: ModelNetworkPort;
  readonly now: () => Promise<ClockReading>;
  readonly deadlineMs: number | undefined;
  readonly memory?: RunMemoryContext;
  readonly emit?: (event: MemoryUse) => void;
  /** The App's watcher of this run's requests, and which run and session they are. */
  readonly observe?: ModelRequestObserver | undefined;
  readonly run?: { readonly runId: string; readonly sessionId: string };
}) {
  const handles = new Map<string, PreparedCall>();
  let closed = false;
  const assertActive = (): void => {
    if (closed) throw createPrologueError("AGENT_CONTROL_INVALID", "This run's model network is closed.");
    input.assertCurrent?.();
  };
  const owned = (handle: ModelNetworkHandle): PreparedCall => {
    const call = handles.get(handle.id);
    if (call === undefined) throw createPrologueError("AGENT_CONTROL_INVALID", "This model handle does not belong to this run.");
    return call;
  };
  const expired = () => createPrologueError("AGENT_BUDGET_EXCEEDED", "This run reached its wall-clock budget; no further work was dispatched.");
  const assertOpen = async (): Promise<ClockReading | undefined> => {
    assertActive();
    if (input.deadlineMs === undefined) return;
    const now = await input.now();
    if (now.monotonicMs >= input.deadlineMs) throw expired();
    return now;
  };
  const settle = (call: PreparedCall, dispatched?: boolean): void => {
    if (call.settled) return;
    call.settled = true;
    const status: CallStatus = call.observed ? "response-observed" : !call.started || dispatched === false ? "not-dispatched" : "dispatched-or-unknown";
    reportMemory(call, status, input);
    reportRequest(call, status, input);
    call.memory = undefined; call.request = undefined; call.firstTokenPromise = undefined;
  };
  async function prepare(request: Parameters<AgentModelNetworkPort["prepareModelNetwork"]>[0],
    context: Parameters<AgentModelNetworkPort["prepareModelNetwork"]>[1], kind: "turn" | "summary") {
    if (request.channel !== "model") throw createPrologueError("AGENT_CONTROL_INVALID", "An Agent loop's network port only dispatches model requests.");
    if (request.imageDownloadOf !== undefined) owned(request.imageDownloadOf);
    if (input.memory !== undefined && context === undefined) {
      throw createPrologueError("CONTEXT_SOURCE_MISSING", "A memory-enabled model request needs its final message projection.");
    }
    // Freeze the measurement before Host/clock awaits; each handle owns its projection.
    const memory = context === undefined ? undefined : input.memory?.measure(context.messages);
    // Copied before any await, so what the observer gets is what this run handed the Host.
    // An image this run's model returned is fetched through the same port; it is not a request to the model.
    const watched: ObservedRequest | undefined = kind === "summary" || input.observe === undefined || request.imageDownloadOf !== undefined ? undefined : { endpoint: bareEndpoint(request.endpoint),
      ...(context?.target === undefined ? {} : { target: context.target }),
      ...(context?.observation === undefined ? {} : { observation: context.observation }),
      body: context?.observation?.privateState
        ? new TextEncoder().encode(JSON.stringify({ omitted: "protocol-state", wireBytes: request.body.byteLength }))
        : request.body.slice(),
      attachments: request.attachments?.length ?? 0 };
    await assertOpen();
    assertActive();
    const target = input.assertModel && context?.target && { ...context.target, endpoint: request.endpoint };
    const assertTarget = target && (() => input.assertModel!(target));
    assertTarget?.();
    const handle = await input.host.prepareModelNetwork(request);
    if (closed) {
      await input.host.cancelModelNetwork(handle);
      throw createPrologueError("AGENT_CONTROL_INVALID", "This run ended while its model request was being prepared.");
    }
    const call: PreparedCall = { handle, ...(assertTarget && { assertTarget }), started: false, observed: false, settled: false, ...(memory === undefined ? {} : { memory }),
      ...(watched === undefined ? {} : { request: watched }) };
    handles.set(handle.id, call);
    reportMemory(call, "prepared", input);
    return handle;
  }
  const port = Object.freeze<AgentModelNetworkPort>({
    prepareModelNetwork: (request, context) => prepare(request, context, "turn"),
    async executeModelNetwork(request) {
      const call = owned(request.handle);
      try {
        await assertOpen();
        assertActive();
        if (call.request !== undefined) {
          call.startedAtMs = (await input.now()).monotonicMs;
          assertActive();
        }
        call.started = true;
        const defaultOkOnData = request.onResponse === undefined;
        const outcome = await input.host.executeModelNetwork({
          ...request,
          ...(!input.assertBudget && call.memory === undefined && input.assertCurrent === undefined && !call.assertTarget && request.beforeDispatch === undefined && input.deadlineMs === undefined ? {} : { beforeDispatch: async () => {
            await assertOpen();
            const requestedFence = await request.beforeDispatch?.();
            const memoryFence = call.memory === undefined ? undefined : await input.memory?.assertCurrent(call.memory);
            const now = await assertOpen();
            return () => {
              assertActive();
              const checked: unknown = requestedFence?.();
              if (checked !== null && typeof checked === "object" && "then" in checked && typeof checked.then === "function") {
                void Promise.resolve(checked).catch(() => undefined);
                throw createPrologueError("HOST_RESPONSE_INVALID", "The final dispatch fence must complete synchronously.");
              }
              memoryFence?.();
              call.assertTarget?.();
              assertActive();
              input.assertBudget?.(now);
              call.authorized = true;
            };
          } }),
          onFrame: (frame) => { if (!closed) { noteFirstResponse(call, input.now, defaultOkOnData); request.onFrame(frame); } },
          ...(request.onResponse === undefined ? {} : { onResponse: (info) => { if (!closed) { call.httpStatus = info.status; noteFirstResponse(call, input.now, false); request.onResponse?.(info); } } }),
          ...(request.onBytes === undefined ? {} : { onBytes: (bytes) => { if (!closed) { noteFirstResponse(call, input.now, defaultOkOnData); request.onBytes?.(bytes); } } }),
        });
        if (outcome === "completed") { call.observed = true; if (call.httpStatus === undefined) call.httpStatus = 200; }
        return outcome;
      } catch (error) {
        if (isPrologueError(error) && typeof error.status === "number") call.httpStatus = error.status;
        throw error;
      } finally {
        if (!closed) {
          await finishTiming(call, input.now);
          const state = await input.host.inspectModelNetwork(call.handle).catch(() => undefined);
          if (!closed) settle(call, state?.dispatched ?? call.authorized === true);
        }
      }
    },
    async cancelModelNetwork(handle) { owned(handle); return input.host.cancelModelNetwork(handle); },
    async inspectModelNetwork(handle) {
      const call = owned(handle);
      try { return await input.host.inspectModelNetwork(handle); }
      catch (error) {
        if (!call.authorized) throw error;
        // Inspect is unavailable. This can cost money, but does not establish a safe retry.
        return { status: "failed", dispatched: true, retryable: false, retryAfterMs: undefined };
      }
    },
  });
  return {
    port, expired,
    /** Temporary summary Session. Own its handles in the parent, and recheck the
     * actual sources at the same Host dispatch boundary as a normal model turn. */
    summary(context: Parameters<AgentModelNetworkPort["prepareModelNetwork"]>[1],
      assertRunning: () => void, assertSources: () => Promise<void | (() => void)>): ModelNetworkPort {
      return {
        prepareModelNetwork(request) {
          assertRunning();
          return prepare(request, context, "summary");
        },
        async executeModelNetwork(request) {
          assertRunning();
          return port.executeModelNetwork({ ...request, beforeDispatch: async () => {
            const fence = await request.beforeDispatch?.();
            const current = await assertSources();
            assertRunning();
            return () => { current?.(); fence?.(); assertRunning(); };
          } });
        },
        inspectModelNetwork: port.inspectModelNetwork,
        cancelModelNetwork: port.cancelModelNetwork,
      };
    },
    close() {
      if (closed) return;
      closed = true;
      input.memory?.admission.close();
      for (const call of handles.values()) {
        if (call.settled) continue;
        // Cancellation cannot hold the terminal state open. Unknown is not unused.
        void input.host.cancelModelNetwork(call.handle).catch(() => undefined);
        call.settled = true;
        const status: CallStatus = call.observed
          ? "response-observed"
          : !call.started
            ? "not-dispatched"
            : "dispatched-or-unknown";
        reportMemory(call, status, input);
        call.memory = undefined;
        if (call.request !== undefined && call.started && call.durationMs === undefined && call.startedAtMs !== undefined) {
          void finishTiming(call, input.now).finally(() => { reportRequest(call, status, input); call.request = undefined; call.firstTokenPromise = undefined; });
        } else {
          reportRequest(call, status, input);
          call.request = undefined; call.firstTokenPromise = undefined;
        }
      }
    },
  };
}
