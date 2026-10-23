import { createPrologueError, type ClockReading } from "../../kernel/core/index.js";
import type { ModelNetworkHandle, ModelNetworkPort } from "../../host/core/index.js";
import type { AgentModelNetworkPort } from "../../agent/core/index.js";
import type { MemoryMessageMeasurement } from "../../context/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";
import type { RunMemoryContext } from "./agent-memory-context.js";

type MemoryUse = Extract<ModelEvent, { type: "memory-context" }>;
interface PreparedCall {
  readonly handle: ModelNetworkHandle;
  readonly memory?: MemoryMessageMeasurement;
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

/** 一次 Run 的模型能力：只给网络窄口，关口后迟到的准备与帧不能重新派出。 */
export function createAgentNetworkBoundary(input: {
  readonly host: ModelNetworkPort;
  readonly now: () => Promise<ClockReading>;
  readonly deadlineMs: number | undefined;
  readonly memory?: RunMemoryContext;
  readonly emit?: (event: MemoryUse) => void;
}) {
  const handles = new Map<string, PreparedCall>();
  let closed = false;
  const assertActive = (): void => {
    if (closed) throw createPrologueError("AGENT_CONTROL_INVALID", "This run's model network is closed.");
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
    reportMemory(call, call.observed ? "response-observed" : !call.started || dispatched === false ? "not-dispatched" : "dispatched-or-unknown", input);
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
      await assertOpen();
      assertActive();
      const handle = await input.host.prepareModelNetwork(request);
      if (closed) {
        await input.host.cancelModelNetwork(handle);
        throw createPrologueError("AGENT_CONTROL_INVALID", "This run ended while its model request was being prepared.");
      }
      const call: PreparedCall = { handle, started: false, observed: false, settled: false, ...(memory === undefined ? {} : { memory }) };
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
          ...(call.memory === undefined ? {} : { beforeDispatch: async () => {
            await assertOpen();
            const requestedFence = await request.beforeDispatch?.();
            const memoryFence = await input.memory?.assertCurrent(call.memory!);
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
