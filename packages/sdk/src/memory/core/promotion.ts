import { createPrologueError, stableStringify, type ExactRef } from "../../kernel/core/index.js";
import { memoryAccessTarget, type MemoryAccess, type MemoryCallerContext } from "./access.js";
import { candidateView, type StoredCandidate } from "./candidate-records.js";
import type { CandidateSources, MemorySourceSnapshot } from "./candidate-sources.js";
import type { ScopedCandidate } from "./candidates.js";
import { snapshotMemoryContent } from "./content.js";
import { checkMemoryCancellation, freezeMemoryValue, type MemoryChange, type MemoryEntry, type MemoryMutationOptions } from "./memory-record.js";

/** Stable identity of one policy promotion; candidate.version is the original decision version. */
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
  /** Current originals when the candidate carries source identities; empty otherwise. */
  readonly sources: readonly MemorySourceSnapshot[];
  readonly desired: { readonly kind: "create" | "replace"; readonly change: MemoryChange;
    readonly target?: { readonly ref: ExactRef<"memory">; readonly expectedVersion: number } };
  readonly signal?: AbortSignal;
}
/** After-the-fact notice of a committed policy promotion; it cannot change or undo that commit. */
export interface MemoryPromoted extends MemoryPromotionIdentity {
  readonly entry: { readonly ref: ExactRef<"memory">; readonly version: number };
}
/**
 * App-owned automatic approval. The SDK never approves on its own: only `decide` returning `"promote"` lets a
 * candidate become active, and whether an inferred or source-less candidate qualifies is the App's judgement.
 */
export interface MemoryPromotionPolicy {
  readonly policy: string;
  readonly version: number;
  decide(request: MemoryPromotionRequest): "promote" | "hold" | Promise<"promote" | "hold">;
  /** Optional observation hook; its failure is ignored and never rolls back the commit. */
  onPromoted?(event: MemoryPromoted): void | Promise<void>;
}

/** Freeze the methods and declared identity together; capability is never a caller flag. */
export function freezeMemoryPromotion(input: MemoryPromotionPolicy | undefined): MemoryPromotionPolicy | undefined {
  if (input === undefined) return undefined;
  if (input === null || typeof input !== "object" || typeof input.policy !== "string" || !input.policy.trim()
    || input.policy.length > 200 || !Number.isSafeInteger(input.version) || input.version < 1 || typeof input.decide !== "function"
    || (input.onPromoted !== undefined && typeof input.onPromoted !== "function")) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Memory promotion needs a named policy with a decide callback.");
  }
  const onPromoted = input.onPromoted?.bind(input);
  return Object.freeze({ policy: input.policy, version: input.version, decide: input.decide.bind(input),
    ...(onPromoted === undefined ? {} : { onPromoted }) });
}

/** Abort closes this invocation; a late policy reply cannot proceed to a commit. */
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
    abort = () => reject(createPrologueError("CANCELLED", "That promotion was cancelled before its commit."));
    signal.addEventListener("abort", abort, { once: true });
  });
  try { const result = await Promise.race([invoke(), cancelled]); checkMemoryCancellation(signal); return result; }
  finally { signal.removeEventListener("abort", abort); }
}

/** One policy decision before the single atomic candidate → active commit; no SDK journal. */
export class CandidatePromotion {
  private approved = false;
  private readonly identity: MemoryPromotionIdentity;
  constructor(private readonly input: {
    readonly appId: string; readonly policy?: MemoryPromotionPolicy; readonly access: MemoryAccess;
    readonly sources: CandidateSources; readonly row: StoredCandidate;
    readonly by: { readonly policy: string; readonly version: number }; readonly options: MemoryMutationOptions;
    readonly desired: MemoryPromotionRequest["desired"];
    readonly guard: () => Promise<void | (() => void)>;
  }) {
    this.identity = { appId: input.appId, operationId: input.options.operationId,
      candidate: { ref: candidateView(input.row).ref, version: input.row.decision?.expectedVersion ?? input.options.expectedVersion }, policy: input.by.policy, version: input.by.version };
  }
  private fixed<T>(value: T): T { return freezeMemoryValue(snapshotMemoryContent(value, this.input.access.contentLimits)); }
  private policy(): MemoryPromotionPolicy {
    const policy = this.input.policy;
    if (policy === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Memory promotion needs an App promotion policy.");
    return policy;
  }
  async approve(): Promise<void> {
    if (this.approved) return;
    const { by, row, sources, access, options, guard } = this.input, policy = this.policy();
    if (policy.policy !== by.policy || policy.version !== by.version) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "A promotion needs the registered policy and version.");
    }
    await guard();
    const materials = row.sources === undefined ? [] : await sources.materials(memoryAccessTarget(candidateView(row)),
      row.sources.map(({ eventId, version }) => ({ eventId, version })), options.signal);
    if (row.sources !== undefined && stableStringify(materials.map(({ text: _text, ...identity }) => identity)) !== stableStringify(row.sources)) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That promotion source identity changed.");
    }
    await guard();
    const request = { ...this.fixed({ ...this.identity, context: access.context!, proposed: candidateView(row), sources: materials,
      desired: this.input.desired }), ...(options.signal === undefined ? {} : { signal: options.signal }) };
    const answer = await promotionWait(() => policy.decide(request), options.signal);
    if (answer === "hold") throw createPrologueError("MEMORY_PROMOTION_HELD", "The App policy kept that candidate pending.");
    if (answer !== "promote") throw createPrologueError("MEMORY_NOT_ACCEPTED", "The App policy returned an invalid promotion decision.");
    this.approved = true;
  }
  /** Fire-and-forget observation after the commit; a failing hook never changes the committed result. */
  notify(entry: MemoryEntry): void {
    const hook = this.input.policy?.onPromoted;
    if (hook === undefined) return;
    try { void Promise.resolve(hook(this.fixed({ ...this.identity, entry: { ref: entry.ref, version: entry.version } }))).catch(() => undefined); }
    catch { /* observation only */ }
  }
}
