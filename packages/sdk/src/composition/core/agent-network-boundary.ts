import { createPrologueError, type ClockReading } from "../../kernel/core/index.js";
import type { ModelNetworkHandle, ModelNetworkPort } from "../../host/core/index.js";
import type { AgentModelNetworkPort } from "../../agent/core/index.js";
import type { MemoryMessageMeasurement } from "../../context/core/index.js";
import type { ModelEvent, ModelProtocol } from "../../model/core/index.js";
import type { RunMemoryContext } from "./agent-memory-context.js";

type MemoryUse = Extract<ModelEvent, { type: "memory-context" }>;
type CallStatus = MemoryUse["status"] & ModelRequestObserved["status"];

/**
 * One model request of an Agent run, handed to the App once its outcome is known (`CreateRuntimeInput.onModelRequest`).
 *
 * The body is the bytes this run handed the Host, copied: attachment bytes are still placeholders, because the Host fills them in at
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
  /** How many attachment substitutions the Host fills in at dispatch; their bytes are not in `body`. */
  readonly attachments: number;
  readonly status: "not-dispatched" | "dispatched-or-unknown" | "response-observed";
}

/** Called synchronously and never awaited; what it throws is dropped. It cannot change, hold or fail the run. */
export type ModelRequestObserver = (request: ModelRequestObserved) => void;

interface ObservedRequest {
  readonly endpoint: string;
  readonly target?: { readonly protocol: ModelProtocol; readonly model: string };
  readonly body: Uint8Array;
  readonly attachments: number;
}
interface PreparedCall {
  readonly handle: ModelNetworkHandle;
  readonly memory?: MemoryMessageMeasurement;
  /** Held only until the request's outcome is reported; then dropped, so a long run does not keep every body. */
  request?: ObservedRequest | undefined;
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
  try {
    input.observe(Object.freeze({ runId: input.run.runId, sessionId: input.run.sessionId, callId: call.handle.id, endpoint: request.endpoint,
      ...(request.target === undefined ? {} : { protocol: request.target.protocol, model: request.target.model }),
      body: request.body, attachments: request.attachments, status }));
  } catch { /* the observer's failure is the App's; the run goes on */ }
}

/** 一次 Run 的模型能力：只给网络窄口，关口后迟到的准备与帧不能重新派出。 */
export function createAgentNetworkBoundary(input: {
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
  const assertOpen = async (): Promise<void> => {
    assertActive();
    if (input.deadlineMs === undefined) return;
    const remaining = input.deadlineMs - (await input.now()).monotonicMs;
    if (remaining <= 0) throw expired();
  };
  const settle = (call: PreparedCall, dispatched?: boolean): void => {
    if (call.settled) return;
    call.settled = true;
    const status: CallStatus = call.observed ? "response-observed" : !call.started || dispatched === false ? "not-dispatched" : "dispatched-or-unknown";
    reportMemory(call, status, input);
    reportRequest(call, status, input);
  };
  const port = Object.freeze<AgentModelNetworkPort>({
    async prepareModelNetwork(request, context) {
      if (request.channel !== "model") throw createPrologueError("AGENT_CONTROL_INVALID", "An Agent loop's network port only dispatches model requests.");
      if (request.imageDownloadOf !== undefined) owned(request.imageDownloadOf);
      if (input.memory !== undefined && context === undefined) {
        throw createPrologueError("CONTEXT_SOURCE_MISSING", "A memory-enabled model request needs its final message projection.");
      }
      // Freeze the measurement before Host/clock awaits; each handle owns its projection.
      const memory = context === undefined ? undefined : input.memory?.measure(context.messages);
      // Copied before any await, so what the observer gets is what this run handed the Host.
      // An image this run's model returned is fetched through the same port; it is not a request to the model.
      const watched: ObservedRequest | undefined = input.observe === undefined || request.imageDownloadOf !== undefined ? undefined : { endpoint: bareEndpoint(request.endpoint),
        ...(context?.target === undefined ? {} : { target: context.target }), body: request.body.slice(), attachments: request.attachments?.length ?? 0 };
      await assertOpen();
      assertActive();
      const handle = await input.host.prepareModelNetwork(request);
      if (closed) {
        await input.host.cancelModelNetwork(handle);
        throw createPrologueError("AGENT_CONTROL_INVALID", "This run ended while its model request was being prepared.");
      }
      const call: PreparedCall = { handle, started: false, observed: false, settled: false, ...(memory === undefined ? {} : { memory }),
        ...(watched === undefined ? {} : { request: watched }) };
      handles.set(handle.id, call);
      reportMemory(call, "prepared", input);
      return handle;
    },
    async executeModelNetwork(request) {
      const call = owned(request.handle);
      try {
        await assertOpen();
        assertActive();
        call.started = true;
        const outcome = await input.host.executeModelNetwork({
          ...request,
          ...(call.memory === undefined && input.assertCurrent === undefined ? {} : { beforeDispatch: async () => {
            await assertOpen();
            const requestedFence = await request.beforeDispatch?.();
            const memoryFence = call.memory === undefined ? undefined : await input.memory?.assertCurrent(call.memory);
            await assertOpen();
            return () => {
              assertActive();
              const checked: unknown = requestedFence?.();
              if (checked !== null && typeof checked === "object" && "then" in checked && typeof checked.then === "function") {
                void Promise.resolve(checked).catch(() => undefined);
                throw createPrologueError("HOST_RESPONSE_INVALID", "The final dispatch fence must complete synchronously.");
              }
              memoryFence?.();
              assertActive();
            };
          } }),
          onFrame: (frame) => { if (!closed) { call.observed = true; request.onFrame(frame); } },
          ...(request.onResponse === undefined ? {} : { onResponse: (info) => { if (!closed) { call.observed = true; request.onResponse?.(info); } } }),
          ...(request.onBytes === undefined ? {} : { onBytes: (bytes) => { if (!closed) { call.observed = true; request.onBytes?.(bytes); } } }),
        });
        if (outcome === "completed") call.observed = true;
        return outcome;
      } finally {
        if (!closed) {
          const state = await input.host.inspectModelNetwork(call.handle).catch(() => undefined);
          if (!closed) settle(call, state?.dispatched);
        }
      }
    },
    async cancelModelNetwork(handle) { owned(handle); return input.host.cancelModelNetwork(handle); },
    async inspectModelNetwork(handle) { owned(handle); return input.host.inspectModelNetwork(handle); },
  });
  return {
    port, expired,
    close() {
      if (closed) return;
      closed = true;
      input.memory?.admission.close();
      for (const call of handles.values()) {
        settle(call);
        // Cancellation cannot hold the terminal state open. Unknown is not unused.
        void input.host.cancelModelNetwork(call.handle).catch(() => undefined);
      }
    },
  };
}
