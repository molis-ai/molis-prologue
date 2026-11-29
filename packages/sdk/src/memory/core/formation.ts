import type { ExactRef } from "../../kernel/core/index.js";
import type { MemoryMeta, MemoryScope } from "./memory-record.js";
import type { MemoryFormationTrigger } from "./policy.js";
import type { MemorySourceRef, MemorySourceSnapshot } from "./candidate-sources.js";
import type { ScopedCandidate } from "./candidates.js";

/** App-owned slots cannot be retargeted during retries of one operation. */
export interface MemoryFormationSlot {
  readonly id: string;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly origin: string;
  /** App-fixed target; the extractor can select this slot, never retarget it. */
  readonly replacement?: NonNullable<ScopedCandidate["replacement"]>;
  readonly meta: Pick<MemoryMeta, "kind" | "classification" | "namespace" | "sessionRef" | "expiresAtMs" | "appliesWhen" | "source">;
}
export interface MemoryFormationLimits {
  readonly maxSources: number;
  readonly maxSlots: number;
  readonly maxDrafts: number;
  readonly maxSourceChars: number;
  readonly maxDraftChars: number;
  readonly timeoutMs: number;
}
export const DEFAULT_MEMORY_FORMATION_LIMITS: MemoryFormationLimits = Object.freeze({
  maxSources: 32, maxSlots: 64, maxDrafts: 16, maxSourceChars: 32768, maxDraftChars: 1000, timeoutMs: 120000,
});
export interface MemoryFormationInput {
  readonly operationId: string;
  readonly trigger: MemoryFormationTrigger | "none";
  readonly sources?: readonly MemorySourceRef[];
  readonly slots?: readonly MemoryFormationSlot[];
  readonly signal?: AbortSignal;
}
export interface MemoryExtractionDraft {
  readonly slotId: string;
  readonly text: string;
  readonly appliesWhen?: Pick<NonNullable<MemoryMeta["appliesWhen"]>, "task">;
  /** A conservative suggestion, never an approved MemoryMeta.basis. */
  readonly suggestedBasis?: NonNullable<ScopedCandidate["suggestedBasis"]>;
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
  readonly candidate?: { readonly ref: ExactRef<"memory-candidate">; readonly version: number };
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
