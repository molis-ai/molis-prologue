import { createPrologueError, isPrologueError, validateExactRef } from "../../kernel/core/index.js";
import { contextItem } from "../../context/core/index.js";
import { DEFAULT_MEMORY_POLICY_BUDGETS, type MemoryModelOrigin, type MemoryRecallReference } from "../../memory/core/index.js";
import type { AgentMemoryControl, AgentMemoryExpansionReceipt } from "./memory-expansion.js";
import type { FrozenStart } from "./start-input.js";
import type { RunMemoryBinding, RunMemoryContext } from "./agent-memory-context.js";

/** Race a read without allowing a late result to commit to this Run's pending context. */
function whileActive<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) { void work.catch(() => undefined); return Promise.reject(createPrologueError("CANCELLED", "Memory expansion was cancelled.")); }
  return new Promise((resolve, reject) => {
    const cancel = () => { cleanup(); reject(createPrologueError("CANCELLED", "Memory expansion was cancelled.")); };
    const cleanup = () => signal.removeEventListener("abort", cancel);
    signal.addEventListener("abort", cancel, { once: true });
    void work.then((result) => { cleanup(); resolve(result); }, (error: unknown) => { cleanup(); reject(error); });
  });
}

/** Reads are serialized; only the existing Run context owns admission, history and usage. */
export function createRunMemoryExpansion(input: {
  readonly modelOrigin: MemoryModelOrigin;
  readonly binding: RunMemoryBinding | undefined;
  readonly context: RunMemoryContext;
  readonly frozen: FrozenStart;
  readonly appId: string;
  readonly nextId: () => string;
  readonly isStopped: () => boolean;
}): AgentMemoryControl {
  let tail: Promise<unknown> = Promise.resolve();
  const { admission } = input.context;
  const empty = (receiptId: string, outcome: AgentMemoryExpansionReceipt["outcome"], errorCode?: string): AgentMemoryExpansionReceipt =>
    Object.freeze({ receiptId, outcome, ...(errorCode === undefined ? {} : { errorCode }), queued: [], omitted: [],
      tokens: 0, basis: admission.counter.basis, remainingTokens: admission.remainingTokens });
  const assertActive = (signal: AbortSignal) => {
    if (signal.aborted || input.isStopped()) throw createPrologueError("CANCELLED", "This Run no longer accepts memory expansion.");
  };
  const prepare = async (receiptId: string, references: readonly MemoryRecallReference[], signal: AbortSignal, committed: (receipt: AgentMemoryExpansionReceipt) => void): Promise<AgentMemoryExpansionReceipt> => {
    assertActive(signal);
    if (!input.frozen.memory.recall || input.binding === undefined) return empty(receiptId, "unavailable", "RUNTIME_MODULE_UNAVAILABLE");
    const result = await whileActive(input.binding.memory.recall({ receiptId, references, readMode: "explicit", signal,
      scopes: input.frozen.memory.scopes ?? [{ scope: "app", owner: input.appId }],
      ...(input.frozen.memory.filter === undefined ? {} : { filter: input.frozen.memory.filter }) }), signal);
    assertActive(signal);
    if (result.outcome !== "ready") return empty(receiptId, result.outcome === "skip" ? "none" : result.outcome, result.errorCode);
    const previous = admission.requests();
    const next = result.hits.map(({ entry }) => ({ ref: entry.ref, version: entry.version, readMode: "explicit" as const }));
    const packed = await whileActive(input.binding.contextItems([...previous, ...next], input.frozen.memory.budgetChars ?? 2000), signal);
    assertActive(signal);
    // A tighter new classification cannot silently erase already admitted payload.
    if (previous.some((one) => !packed.some((item) => item.ref.id === one.ref.id && item.version === one.version))) {
      throw createPrologueError("CONTEXT_BUDGET_EXCEEDED", "The current memory payload allowance is below this Run's admitted payload.");
    }
    const snapshots = input.binding.captureReads(next.filter((one) => packed.some((entry) => entry.ref.id === one.ref.id)));
    const selected = admission.admit(packed.filter((one) => !previous.some((old) => old.ref.id === one.ref.id)).map((one) => {
      const snapshot = snapshots.find((read) => read.target.ref.id === one.ref.id
        && read.target.version === one.version && read.readMode === "explicit");
      if (snapshot === undefined) throw createPrologueError("CONTEXT_SOURCE_MISSING", "Canonical memory expansion is missing its authorized snapshot.");
      return contextItem({ source: "memory-recall", text: one.text, origin: one.origin,
        memory: { receiptId, ref: one.ref, version: one.version,
          ...(input.frozen.memory.addressable === true ? { modelIdentity: { scope: snapshot.target.scope } } : {}) } });
    }), snapshots, Math.min(admission.budgetTokens, ...packed.map((one) => one.budgetTokens ?? DEFAULT_MEMORY_POLICY_BUDGETS.budgetTokens)), () => assertActive(signal));
    const queued = selected.items.map((item) => ({ ref: item.memory!.ref, version: item.memory!.version }));
    const omitted = next.filter((one) => !queued.some((item) => item.ref.id === one.ref.id)).map(({ ref, version }) => ({ ref, version }));
    const receipt = Object.freeze<AgentMemoryExpansionReceipt>({ receiptId, outcome: queued.length > 0 ? "queued" : "none", queued: Object.freeze(queued), omitted: Object.freeze(omitted),
      tokens: selected.tokens, basis: selected.basis, remainingTokens: admission.remainingTokens });
    committed(receipt);
    return receipt;
  };
  return Object.freeze<AgentMemoryControl>({
    expand(request) {
      const receiptId = `memory-expand-${input.nextId()}`;
      const signal = AbortSignal.any([admission.abort.signal, ...(request.signal === undefined ? [] : [request.signal])]);
      // Copy caller identities before queueing; the later read never sees caller mutations.
      const references = request.references.map((one) => Object.freeze({ scope: one.scope, owner: one.owner,
        ref: validateExactRef(one.ref, "memory"), ...(one.version === undefined ? {} : { version: one.version }) }));
      let committed: AgentMemoryExpansionReceipt | undefined;
      const work = tail.then(() => prepare(receiptId, references, signal, (receipt) => { committed = receipt; }));
      tail = work.catch(() => undefined);
      return whileActive(work, signal).catch((error: unknown) => committed ?? empty(receiptId, signal.aborted || input.isStopped() ? "cancelled" : "failed",
        isPrologueError(error) ? error.code : "MEMORY_NOT_ACCEPTED"));
    },
  });
}
