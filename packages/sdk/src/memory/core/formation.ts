import { armBoundedTimeout, type ExactRef } from "../../kernel/core/index.js";
import type { MemoryMeta, MemoryRecord, MemoryScope } from "./memory-record.js";
import type { MemoryFormationTrigger } from "./policy.js";
import type { MemorySourceRef, MemorySourceSnapshot } from "./candidate-sources.js";

/** App-owned slots cannot be retargeted during retries of one operation. */
export interface MemoryFormationSlot {
  readonly id: string;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly origin: string;
  /** App-fixed target; the extractor can select this slot, never retarget it. */
  readonly replacement?: NonNullable<MemoryRecord["replacement"]>;
  readonly meta: Pick<MemoryMeta, "kind" | "classification" | "namespace" | "sessionRef" | "expiresAtMs" | "appliesWhen" | "source">;
}
export interface MemoryFormationLimits {
  readonly maxSources: number;
  readonly maxSlots: number;
  /** Optional caller-owned cap on drafts per formation; omitted means no SDK draft-count cap beyond slots. */
  readonly maxDrafts?: number;
  readonly maxSourceChars: number;
  /** Optional caller-owned cap on one draft's text length; omitted means no SDK business cap (bounded by contentLimits). */
  readonly maxDraftChars?: number;
  /** Optional caller-owned cap on one evidence quote's length; omitted means no SDK 200-char business cap. */
  readonly maxQuoteChars?: number;
  readonly timeoutMs: number;
}
export const DEFAULT_MEMORY_FORMATION_LIMITS: MemoryFormationLimits = Object.freeze({
  maxSources: 32, maxSlots: 64, maxSourceChars: 32768, timeoutMs: 120000,
});
export interface MemoryFormationInput {
  readonly operationId: string;
  readonly trigger: MemoryFormationTrigger | "none";
  readonly sources?: readonly MemorySourceRef[];
  readonly slots?: readonly MemoryFormationSlot[];
  readonly signal?: AbortSignal;
}
/** The App chooses source events, never the model. Temporary grants and tactics
 * are single-use material. Only explicit reusable sources reach formation. */
export type BeforeCompaction = (input: {
  readonly session: ExactRef<"session">;
  readonly run: ExactRef<"run">;
  readonly signal: AbortSignal;
}) => Promise<void | {
  readonly operationId: string;
  readonly sources: readonly { readonly ref: MemorySourceRef; readonly reuse: "cross-task" | "once" }[];
  readonly slots: readonly MemoryFormationSlot[];
}>;

export interface MemoryExtractionDraft {
  readonly slotId: string;
  readonly text: string;
  readonly appliesWhen?: Pick<NonNullable<MemoryMeta["appliesWhen"]>, "task">;
  /** A conservative suggestion, never an approved MemoryMeta.basis. */
  readonly suggestedBasis?: NonNullable<MemoryRecord["suggestedBasis"]>;
  /** Quotes establish material linkage, never semantic certainty or approval. */
  readonly evidence: readonly { readonly source: MemorySourceRef; readonly quote: string }[];
}
/** Omitted counters are unknown. The extractor reports actual model use, including its own retries. */
export interface MemoryExtractionUsage {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly cachedInputTokens?: number;
}
export interface MemoryExtractor {
  extract(input: {
    readonly operationId: string;
    readonly trigger: MemoryFormationTrigger;
    readonly sources: readonly MemorySourceSnapshot[];
    readonly slots: readonly MemoryFormationSlot[];
    readonly limits: MemoryFormationLimits;
    readonly signal: AbortSignal;
  }): Promise<{ readonly drafts: readonly MemoryExtractionDraft[]; readonly usage?: MemoryExtractionUsage }>;
}
export interface MemoryFormationItem {
  readonly slotId: string;
  readonly outcome: "created" | "replayed" | "rejected" | "unknown";
  readonly candidate?: { readonly ref: ExactRef<"memory">; readonly version: number };
  readonly code?: string;
}
export interface MemoryFormationResult {
  readonly operationId: string;
  readonly outcome: "skipped" | "completed" | "partial" | "failed" | "cancelled" | "timeout" | "unavailable";
  readonly items: readonly MemoryFormationItem[];
  /** Calls count SDK extractor invocations, not Provider attempts. */
  readonly extraction: { readonly calls: number; readonly usage?: MemoryExtractionUsage };
  readonly code?: string;
}

/** A missed candidate can be offered again by its source owner. Never stall the Run
 * or hand out an ambient writer. A late selector cannot dispatch extraction. */
export async function prepareCompactionMemory(
  step: { readonly timeoutMs: number; readonly select: BeforeCompaction; readonly session: ExactRef<"session">;
    readonly run: ExactRef<"run">; readonly form: (request: MemoryFormationInput) => Promise<MemoryFormationResult> },
  parent: AbortSignal,
): Promise<MemoryFormationResult["outcome"]> {
  const timer = new AbortController();
  const signal = AbortSignal.any([parent, timer.signal]);
  const clear = armBoundedTimeout(step.timeoutMs, () => timer.abort(), { keepAlive: true });
  let stop!: () => void;
  const closed = new Promise<"cancelled" | "timeout">(resolve => {
    stop = () => resolve(parent.aborted ? "cancelled" : "timeout");
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) stop();
  });
  const work = async () => {
    if (signal.aborted) return "cancelled" as const;
    const selected = await step.select({ session: step.session, run: step.run, signal });
    if (!selected || signal.aborted) return "skipped" as const;
    const sources = selected.sources.filter(one => one.reuse === "cross-task").map(one => one.ref);
    if (sources.length === 0) return "skipped" as const;
    const result = await step.form({ operationId: selected.operationId, trigger: "app-scheduled", sources, slots: selected.slots, signal });
    return result.outcome;
  };
  const pending = work();
  void pending.catch(() => undefined);
  try { return await Promise.race([closed, pending]); }
  catch { return "failed"; }
  finally { clear(); signal.removeEventListener("abort", stop); }
}
