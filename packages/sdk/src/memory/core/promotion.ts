import { createPrologueError, stableStringify, type ExactRef, type PrologueError } from "../../kernel/core/index.js";
import { memoryAccessTarget, type MemoryAccess, type MemoryAccessRequest, type MemoryCallerContext } from "./access.js";
import { candidateView, type StoredCandidate } from "./candidate-records.js";
import { CandidateSources, type MemorySourceSnapshot } from "./candidate-sources.js";
import type { ScopedCandidate } from "./candidates.js";
import { snapshotMemoryContent } from "./content.js";
import { checkMemoryCancellation, freezeMemoryValue, type MemoryChange, type MemoryEntry, type MemoryMutationOptions } from "./memory-record.js";

/** Stable App journal identity; candidate.version is the original decision version. */
export interface MemoryPromotionIdentity {
  readonly appId: string;
  readonly operationId: string;
  readonly candidate: { readonly ref: ExactRef<"memory-candidate">; readonly version: number };
  readonly policy: string;
  readonly version: number;
}
export interface MemoryPromotionRequest extends MemoryPromotionIdentity {
  readonly context: MemoryCallerContext;
  readonly proposed: ScopedCandidate;
  readonly sources: readonly MemorySourceSnapshot[];
  readonly desired: { readonly kind: "create" | "replace"; readonly change: MemoryChange;
    readonly target?: { readonly ref: ExactRef<"memory">; readonly expectedVersion: number } };
  readonly signal?: AbortSignal;
}
export interface MemoryPromotionPreparation extends MemoryPromotionIdentity {
  readonly before?: MemoryEntry;
  readonly after: MemoryEntry;
  readonly signal?: AbortSignal;
}
export interface MemoryPromotionApplied extends MemoryPromotionIdentity {
  readonly entry: MemoryEntry;
  readonly signal?: AbortSignal;
}
export interface MemoryPromotionReceipt extends MemoryPromotionIdentity {
  readonly entry: { readonly ref: ExactRef<"memory">; readonly version: number };
  /** Existing App history/undo identity, not a new SDK receipt store. */
  readonly changeId: string;
}
export interface MemoryPromotionPendingError extends PrologueError {
  readonly committed: { readonly ref: ExactRef<"memory">; readonly version: number };
  readonly operationId: string;
}
/** App policy is read-only; undo callbacks use its existing durable history owner. */
export interface MemoryPromotionLatch {
  readonly policy: string;
  readonly version: number;
  decide(request: MemoryPromotionRequest): "promote" | "hold" | Promise<"promote" | "hold">;
  readonly undo: {
    prepare(request: MemoryPromotionPreparation): Promise<void>;
    record(request: MemoryPromotionApplied): Promise<MemoryPromotionReceipt>;
  };
}

/** Freeze methods and declared version together; capability is never a caller flag. */
export function freezeMemoryPromotion(input: MemoryPromotionLatch | undefined): MemoryPromotionLatch | undefined {
  if (input === undefined) return undefined;
  if (input === null || typeof input !== "object" || typeof input.policy !== "string" || !input.policy.trim()
    || input.policy.length > 200 || !Number.isSafeInteger(input.version) || input.version < 1 || typeof input.decide !== "function"
    || input.undo === null || typeof input.undo !== "object" || typeof input.undo.prepare !== "function" || typeof input.undo.record !== "function") {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Memory promotion needs a versioned policy and an implemented undo journal.");
  }
  return Object.freeze({ policy: input.policy, version: input.version, decide: input.decide.bind(input),
    undo: Object.freeze({ prepare: input.undo.prepare.bind(input.undo), record: input.undo.record.bind(input.undo) }) });
}

/** Abort closes this invocation; late policy replies cannot proceed to a new commit. */
async function promotionWait<T>(work: () => T | Promise<T>, signal?: AbortSignal): Promise<T> {
  checkMemoryCancellation(signal);
  const invoke = async () => {
    try { return await work(); }
    catch {
      checkMemoryCancellation(signal);
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "The App promotion callback did not complete.");
    }
  };
  if (signal === undefined) return invoke();
  let abort!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(createPrologueError("CANCELLED", "That promotion was cancelled; any earlier journal preparation remains pending."));
    signal.addEventListener("abort", abort, { once: true });
  });
  try { const result = await Promise.race([invoke(), cancelled]); checkMemoryCancellation(signal); return result; }
  finally { signal.removeEventListener("abort", abort); }
}

/** One candidate decision uses the formal writer's canonical transition and existing App journal. */
export class CandidatePromotion {
  private approved = false;
  private readonly identity: MemoryPromotionIdentity;
  constructor(private readonly input: {
    readonly appId: string; readonly latch?: MemoryPromotionLatch; readonly access: MemoryAccess;
    readonly sources: CandidateSources; readonly row: StoredCandidate;
    readonly by: { readonly policy: string; readonly version: number }; readonly options: MemoryMutationOptions;
    readonly desired: MemoryPromotionRequest["desired"];
    readonly guard: (formal?: MemoryAccessRequest) => Promise<void | (() => void)>;
  }) {
    this.identity = { appId: input.appId, operationId: input.options.operationId,
      candidate: { ref: candidateView(input.row).ref, version: input.row.decision?.expectedVersion ?? input.options.expectedVersion }, policy: input.by.policy, version: input.by.version };
  }
  private fixed<T>(value: T): T { return freezeMemoryValue(snapshotMemoryContent(value, this.input.access.contentLimits)); }
  private controls<T extends object>(value: T): T & { readonly signal?: AbortSignal } {
    return { ...this.fixed(value), ...(this.input.options.signal === undefined ? {} : { signal: this.input.options.signal }) };
  }
  private latch(): MemoryPromotionLatch {
    const latch = this.input.latch;
    if (latch === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Memory promotion needs an App policy and undo journal.");
    return latch;
  }
  async approve(): Promise<void> {
    if (this.approved) return;
    const { by, row, sources, access, options, guard } = this.input, latch = this.latch();
    if (latch.policy !== by.policy || latch.version !== by.version) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "A new promotion needs its original registered policy version.");
    }
    if (row.suggestedBasis === "inferred" || !["explicit", "repeated"].includes(this.input.desired.change.meta?.basis ?? "")) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "A new promotion needs an explicitly assessed or independently repeated basis.");
    }
    if (row.sources === undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A new promotion needs verified source identities.");
    await guard();
    const materials = await sources.materials(memoryAccessTarget(candidateView(row)), row.sources.map(({ eventId, version }) => ({ eventId, version })), options.signal);
    if (stableStringify(materials.map(({ text: _text, ...identity }) => identity)) !== stableStringify(row.sources)) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That promotion source identity changed.");
    }
    await guard();
    const answer = await promotionWait(() => latch.decide(this.controls({ ...this.identity, context: access.context!,
      proposed: candidateView(row), sources: materials, desired: this.input.desired })), options.signal);
    if (answer === "hold") throw createPrologueError("MEMORY_PROMOTION_HELD", "The App policy kept that candidate pending.");
    if (answer !== "promote") throw createPrologueError("MEMORY_NOT_ACCEPTED", "The App policy returned an invalid promotion decision.");
    this.approved = true;
  }
  async prepare(formal: MemoryAccessRequest, transition: { readonly before?: MemoryEntry; readonly after: MemoryEntry }): Promise<void | (() => void)> {
    await this.approve();
    // Current permission and signal are checked immediately before the App's durable preparation.
    await this.input.guard(formal);
    await promotionWait(() => this.latch().undo.prepare(this.controls({ ...this.identity, ...transition })), this.input.options.signal);
    // App preparation may await arbitrary I/O: sources, grant and the shared expiry clock run again.
    const current = await this.input.guard(formal);
    checkMemoryCancellation(this.input.options.signal);
    return current;
  }
  pending(entry: MemoryEntry): MemoryPromotionPendingError {
    const error = createPrologueError("MEMORY_PROMOTION_RECORD_PENDING", "The formal memory was committed; its App history or candidate association still needs reconciliation.") as MemoryPromotionPendingError;
    Object.defineProperties(error, { committed: { value: this.fixed({ ref: entry.ref, version: entry.version }), enumerable: true },
      operationId: { value: this.identity.operationId, enumerable: true } });
    return error;
  }
  async record(entry: MemoryEntry, guard: () => Promise<void>): Promise<void> {
    try {
      await guard();
      const result = await promotionWait(() => this.latch().undo.record(this.controls({ ...this.identity, entry })), this.input.options.signal);
      const receipt = this.fixed(result), expected = { ...this.identity, entry: { ref: entry.ref, version: entry.version } };
      if (receipt === null || typeof receipt !== "object" || typeof receipt.changeId !== "string" || !receipt.changeId.trim() || receipt.changeId.length > 200) throw new Error();
      const { changeId: _changeId, ...received } = receipt;
      if (stableStringify(received) !== stableStringify(expected)) throw new Error();
      await guard();
    } catch {
      throw this.pending(entry);
    }
  }
}
