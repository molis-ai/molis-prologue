import { createPrologueError, isPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { MemoryEntry, MemoryScope } from "./memory-record.js";
import type { MemoryClassFilter, MemoryPolicyBudgets, MemoryReadMode } from "./policy.js";
import { DEFAULT_MEMORY_POLICY_BUDGETS } from "./policy.js";
import { memoryAccessTarget, type MemoryAccess } from "./access.js";
import type { MemoryRecords } from "./memory-storage.js";
import { memoryKeywords } from "./memory.js";
import { runMemoryRecaller } from "./recall-plugin.js";
import type { MemoryRecallerUsage } from "./recaller.js";
import { RecallReader, type RecallCandidate } from "./recall-candidates.js";
import { discloseRecallCost, emptyRecallCost, normalizeRecall, RecallWindow } from "./recall-reader.js";

/** Retrieval work only. Context owns the later shared token and injection budget. */
export type MemoryRecallLimits = Pick<MemoryPolicyBudgets, "maxScanned" | "maxCandidates" | "maxItems" | "maxChars" | "timeoutMs">;
export interface MemoryRecallFilter extends MemoryClassFilter { readonly namespace?: string | null }
/** An exact identity narrows retrieval; it never grants permission to read the record. */
export interface MemoryRecallReference {
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly ref: ExactRef<"memory">;
  readonly version?: number;
}
export interface RecallQuery {
  readonly receiptId: string;
  readonly scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[];
  readonly readMode?: MemoryReadMode;
  readonly references?: readonly MemoryRecallReference[];
  readonly text?: string;
  readonly keywords?: readonly string[];
  readonly filter?: MemoryRecallFilter;
  readonly exclude?: readonly { readonly ref: ExactRef<"memory">; readonly version: number }[];
  readonly limits?: Partial<MemoryRecallLimits>;
  readonly signal?: AbortSignal;
  /** A trusted caller can skip automatic recall; explicit recollection cannot be skipped. */
  readonly skip?: boolean;
}
export interface RecallHit {
  /** Current, authorized data. A ranking implementation cannot replace this body. */
  readonly entry: MemoryEntry;
  readonly score: number;
  readonly by: "keyword" | "vector" | "reference" | "custom";
  readonly algorithm?: string;
}
export interface MemoryRecallCost {
  readonly recallerCalls: number;
  /** App implementation report; absent or omitted token fields are unknown. */
  readonly recallerUsage?: MemoryRecallerUsage;
  readonly directoryEntries: number | "unknown";
  readonly directoryEnumerations: number | "unknown";
  readonly directoryTraversal: "full" | "bounded" | "unknown";
  readonly metadataReads: number | "unknown";
  readonly bodyReads: number | "unknown";
  readonly recordsScanned: number | "unknown";
  readonly candidatesExposed: number;
  /** Last confirmed Host monotonic elapsed time; final authorization may still be waiting. */
  readonly elapsedMs: number;
  /** False when interrupted I/O did not return its actual cost. Unknown is never zero. */
  readonly complete: boolean;
}
export interface RecallResult {
  readonly receiptId: string;
  readonly outcome: "ready" | "none" | "skip" | "unavailable" | "failed" | "timeout" | "cancelled";
  readonly readMode: MemoryReadMode;
  readonly hits: readonly RecallHit[];
  readonly vectorised: boolean;
  readonly segmentation: "given" | "cjk-bigram";
  readonly policyVersion?: number;
  readonly taxonomyVersion?: number;
  readonly cost: MemoryRecallCost;
  readonly stopped: "end" | "algorithm-stop" | "scan-limit" | "candidate-limit" | "item-limit" | "char-limit" | "not-started" | "interrupted" | "unknown";
  readonly errorCode?: string;
}

/** Only the selected canonical references are needed for the later Context gate. */
export type MemoryContextSelection = Pick<RecallResult, "hits" | "readMode">;

function keywordHits(query: RecallQuery, entries: readonly MemoryEntry[]): readonly RecallHit[] {
  const needles = (query.keywords ?? (query.text === undefined ? [] : memoryKeywords(query.text))).map((one) => one.toLowerCase()).filter(Boolean);
  const hits: RecallHit[] = [];
  for (const entry of entries) {
    const text = `${entry.text}\n${entry.meta.appliesWhen?.task ?? ""}`.toLowerCase();
    const matched = needles.filter((word) => text.includes(word)).length;
    if (needles.length === 0 || matched > 0) hits.push({ entry, score: needles.length === 0 ? 0.5 : matched / needles.length, by: "keyword" });
  }
  return hits.sort((left, right) => right.score - left.score || left.entry.ref.id.localeCompare(right.entry.ref.id));
}

/** Retrieval execution owns work limits and receipts, never storage or the Run's token ledger. */
export class MemoryRecall {
  constructor(private readonly records: MemoryRecords, private readonly access: MemoryAccess) {}
  private vectorised = false;

  private async rank(query: RecallQuery, candidates: readonly RecallCandidate[], window: RecallWindow): Promise<readonly RecallHit[]> {
    const groups: RecallHit[][] = [];
    for (const algorithm of ["keyword", "vector"] as const) {
      const entries = candidates.filter(({ policy }) => (policy.read.algorithm ?? (this.records.input.vector === undefined ? "keyword" : "vector")) === algorithm).map((one) => one.entry);
      if (entries.length === 0) continue;
      const canonical = new Map(entries.map((entry) => [entry.ref.id, entry]));
      if (algorithm === "vector" && this.records.input.vector === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "That memory ranking algorithm is unavailable.");
      await window.authorize(() => this.access.checkMany(entries.map((entry) => ({ action: "read", target: memoryAccessTarget(entry), readMode: query.readMode ?? "task" }))));
      this.records.assertCurrent(entries.map((entry) => ({ id: entry.ref.id, version: entry.version })));
      this.vectorised ||= algorithm === "vector";
      const ranked = await window.run(async () => algorithm === "keyword" ? keywordHits(query, entries)
        : this.records.input.vector!(Object.freeze({ ...query, signal: window.signal }), Object.freeze(entries)));
      if (!Array.isArray(ranked)) throw createPrologueError("MEMORY_NOT_ACCEPTED", "The memory ranking result is invalid.");
      const group: RecallHit[] = [], seen = new Set<string>();
      for (const hit of ranked) {
        const entry = canonical.get(hit?.entry?.ref?.id);
        if (entry === undefined || hit.entry.version !== entry.version || !Number.isFinite(hit.score)) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory ranker returned an unissued reference or invalid score.");
        if (!seen.has(entry.ref.id)) { seen.add(entry.ref.id); group.push({ entry, score: hit.score, by: algorithm }); }
      }
      groups.push(group);
    }
    if (candidates.some(({ policy }) => policy.read.algorithm !== undefined && !["keyword", "vector"].includes(policy.read.algorithm))) {
      throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "That memory ranking algorithm is unavailable.");
    }
    // Different algorithms' scores have no common scale. Keep each rank order and interleave.
    const merged: RecallHit[] = [];
    for (let at = 0; at < Math.max(0, ...groups.map((group) => group.length)); at += 1) {
      for (const group of groups) if (group[at] !== undefined) merged.push(group[at]!);
    }
    return Object.freeze(merged);
  }

  async recall(input: RecallQuery): Promise<RecallResult> {
    const query = normalizeRecall(input), readMode = query.readMode ?? "task";
    const base = { receiptId: query.receiptId, readMode, vectorised: false,
      segmentation: query.keywords === undefined && query.text !== undefined ? "cjk-bigram" as const : "given" as const };
    let versions: { policyVersion?: number; taxonomyVersion?: number } = {};
    let window: RecallWindow | undefined, reader: RecallReader | undefined, visible = false;
    let cost = emptyRecallCost();
    const result = (outcome: RecallResult["outcome"], hits: readonly RecallHit[] = [], stopped: RecallResult["stopped"] = "not-started", errorCode?: string): RecallResult =>
      Object.freeze({ ...base, ...versions, outcome, hits: Object.freeze(hits), vectorised: this.vectorised,
        stopped: !visible && (stopped === "end" || stopped === "scan-limit") ? "unknown" : stopped,
        cost: discloseRecallCost({ ...(reader?.cost ?? cost), elapsedMs: window?.elapsedMs ?? 0 }, visible), ...(errorCode === undefined ? {} : { errorCode }) });
    try {
      this.access.assertAvailable();
      const plan = this.access.readPlan(query.filter ?? {}, readMode);
      versions = { policyVersion: plan.policyVersion, taxonomyVersion: plan.taxonomyVersion };
      if (this.records.input.monotonicNow === undefined) return result("unavailable", [], "not-started", "RUNTIME_MODULE_UNAVAILABLE");
      const limits = Object.fromEntries(Object.entries(plan.budgets).map(([key, value]) => [key, Math.min(value, query.limits?.[key as keyof MemoryRecallLimits] ?? value)])) as MemoryRecallLimits;
      // Zero policy budgets mean a closed reader, not an immediate timeout for a denied recipe.
      window = new RecallWindow(this.records.input.monotonicNow, plan.available ? limits.timeoutMs : DEFAULT_MEMORY_POLICY_BUDGETS.timeoutMs, query.signal);
      await window.open();
      const authorization = { scopes: query.scopes, filter: query.filter ?? {}, readMode };
      const grant = await window.run(() => this.access.authorizeRecall(authorization));
      visible = grant.storageCost === "visible";
      if (query.skip) return result("skip");
      if (!plan.available) return result("none", [], "end");
      if (limits.maxItems === 0 || limits.maxChars === 0) return result("none", [], limits.maxItems === 0 ? "item-limit" : "char-limit");
      reader = new RecallReader(this.records, this.access, query, limits, window);
      const recaller = this.records.input.recaller;
      let ranked: readonly RecallHit[];
      if (query.references === undefined && recaller !== undefined && plan.algorithms.includes(recaller.algorithm)) {
        const custom = await runMemoryRecaller({ recaller, query, reader, maxItems: limits.maxCandidates, contentLimits: this.access.contentLimits });
        const native = [...custom.native];
        if (plan.algorithms.some(algorithm => algorithm !== recaller.algorithm)) {
          native.push(...(await reader.collect()).filter(candidate => candidate.policy.read.algorithm !== recaller.algorithm));
        }
        if (!reader.done && reader.stopped === "end") reader.stopped = "algorithm-stop";
        const builtin = await this.rank(query, native, window), combined: RecallHit[] = [];
        for (let index = 0; index < Math.max(custom.hits.length, builtin.length); index++) {
          if (custom.hits[index] !== undefined) combined.push(custom.hits[index]!);
          if (builtin[index] !== undefined) combined.push(builtin[index]!);
        }
        ranked = combined;
      } else {
        const candidates = await reader.collect();
        ranked = query.references === undefined ? await this.rank(query, candidates, window)
          : candidates.map(({ entry }) => ({ entry, score: 1, by: "reference" }));
      }
      const selected: RecallHit[] = [];
      let usedChars = 0, stopped = reader.stopped;
      for (const hit of ranked) {
        if (selected.length >= limits.maxItems) { stopped = "item-limit"; break; }
        if (usedChars + hit.entry.text.length > limits.maxChars) { stopped = "char-limit"; continue; }
        usedChars += hit.entry.text.length; selected.push(hit);
      }
      const canonical = await reader.canonical(selected.map((hit) => hit.entry));
      const currentGrant = await window.run(() => this.access.authorizeRecall(authorization));
      visible = visible && currentGrant.storageCost === "visible";
      await window.authorize(() => this.access.checkMany(canonical.map((entry) => ({ action: "read", target: memoryAccessTarget(entry), readMode }))));
      this.records.assertCurrent(canonical.map((entry) => ({ id: entry.ref.id, version: entry.version })));
      return result(canonical.length === 0 ? "none" : "ready", selected.map((hit, index) => ({ ...hit, entry: canonical[index]! })), stopped);
    } catch (error) {
      // An interrupted path has no completed current diagnostic grant. Never wait
      // beyond its closed window or disclose physical counts using an old grant.
      visible = false;
      if (window?.stopped !== undefined) return result(window.stopped, [], "interrupted");
      if (isPrologueError(error)) {
        if (error.code === "RUNTIME_MODULE_UNAVAILABLE") return result("unavailable", [], "not-started", error.code);
        if (["MEMORY_SCOPE_DENIED", "MEMORY_NOT_ACCEPTED", "STORAGE_CONFLICT", "RUNTIME_OPTIONS_INVALID", "MEMORY_META_INVALID"].includes(error.code)) throw error;
        return result("failed", [], "interrupted", error.code);
      }
      cost = { ...cost, complete: false };
      return result("failed", [], "interrupted");
    } finally { window?.close(); }
  }
}
