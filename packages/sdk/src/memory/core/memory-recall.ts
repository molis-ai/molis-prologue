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
export interface MemoryRecallAttempt {
  readonly algorithm: string;
  readonly outcome: "ready" | "none" | "skip" | "unavailable" | "failed" | "timeout" | "cancelled";
  readonly fallbackFrom?: string;
  readonly errorCode?: string;
}
export interface RecallResult {
  readonly receiptId: string;
  readonly attempts: readonly MemoryRecallAttempt[];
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

function keywordHits(query: RecallQuery, entries: readonly MemoryEntry[], maxKeywords: number): readonly RecallHit[] {
  const needles = (query.keywords ?? (query.text === undefined ? [] : memoryKeywords(query.text, maxKeywords))).map((one) => one.toLowerCase()).filter(Boolean);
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

  private async rank(query: RecallQuery, candidates: readonly RecallCandidate[], reader: RecallReader, attempts: MemoryRecallAttempt[]): Promise<readonly RecallHit[]> {
    const window = reader.window, groups: RecallHit[][] = [];
    for (const algorithm of ["keyword", "vector"] as const) {
      const members = candidates.filter(({ policy }) => (policy.read.algorithm ?? (this.records.input.vector === undefined ? "keyword" : "vector")) === algorithm);
      const entries = members.map((one) => one.entry);
      if (entries.length === 0) continue;
      const canonical = new Map(entries.map((entry) => [entry.ref.id, entry]));
      await window.authorize(() => this.access.checkMany(entries.map((entry) => ({ action: "read", target: memoryAccessTarget(entry), readMode: query.readMode ?? "task" }))));
      this.records.assertCurrent(entries.map((entry) => ({ id: entry.ref.id, version: entry.version })));
      const beforeAttempt = attempts.length;
      try {
        let failure: { error: unknown; outcome: "unavailable" | "failed" } | undefined;
        let ranked: readonly RecallHit[] = [];
        if (algorithm === "vector" && this.records.input.vector === undefined) {
          failure = { outcome: "unavailable", error: createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "That memory ranking algorithm is unavailable.") };
        } else {
          this.vectorised ||= algorithm === "vector";
          const settled = await window.run(async () => {
            try { return { value: algorithm === "keyword" ? keywordHits(query, entries, this.access.management.limits.maxKeywords)
              : await this.records.input.vector!(Object.freeze({ ...query, signal: window.signal }), Object.freeze(entries)) }; }
            catch (error) { return { error }; }
          });
          if ("error" in settled) {
            reader.cost = { ...reader.cost, complete: false };
            if (isPrologueError(settled.error) && settled.error.code !== "RUNTIME_MODULE_UNAVAILABLE") throw settled.error;
            failure = { error: settled.error, outcome: isPrologueError(settled.error) ? "unavailable" : "failed" };
          } else ranked = settled.value;
        }
        let actual = algorithm;
        if (failure !== undefined) {
          attempts.push({ algorithm, outcome: failure.outcome, errorCode: isPrologueError(failure.error) ? failure.error.code : "MEMORY_RECALL_FAILED" });
          if (!this.canFallback(members, failure.outcome, reader)) throw failure.error;
          await window.authorize(() => this.access.authorizeRecall({ scopes: query.scopes, filter: query.filter ?? {}, readMode: query.readMode ?? "task" }));
          ranked = keywordHits(query, entries, this.access.management.limits.maxKeywords); actual = "keyword";
        }
        if (!Array.isArray(ranked)) throw createPrologueError("MEMORY_NOT_ACCEPTED", "The memory ranking result is invalid.");
        const group: RecallHit[] = [], seen = new Set<string>();
        for (const hit of ranked) {
          const entry = canonical.get(hit?.entry?.ref?.id);
          if (entry === undefined || hit.entry.version !== entry.version || !Number.isFinite(hit.score)) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory ranker returned an unissued reference or invalid score.");
          if (!seen.has(entry.ref.id)) { seen.add(entry.ref.id); group.push({ entry, score: hit.score, by: actual }); }
        }
        attempts.push({ algorithm: actual, outcome: group.length === 0 ? "none" : "ready", ...(failure === undefined ? {} : { fallbackFrom: algorithm }) });
        groups.push(group);
      } catch (error) {
        if (attempts.length === beforeAttempt) attempts.push({ algorithm, outcome: window.stopped ?? "failed",
          errorCode: isPrologueError(error) ? error.code : "MEMORY_RECALL_FAILED" });
        throw error;
      }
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

  private canFallback(candidates: readonly RecallCandidate[], reason: "unavailable" | "failed", reader: RecallReader): boolean {
    reader.window.assertOpen();
    return !reader.failed && candidates.every(candidate => {
      const fallback = candidate.policy.read.fallback;
      return fallback !== false && fallback.on.includes(reason);
    });
  }

  async recall(input: RecallQuery): Promise<RecallResult> {
    const query = normalizeRecall(input), readMode = query.readMode ?? "task";
    const base = { receiptId: query.receiptId, readMode, vectorised: false,
      segmentation: query.keywords === undefined && query.text !== undefined ? "cjk-bigram" as const : "given" as const };
    let versions: { policyVersion?: number; taxonomyVersion?: number } = {};
    let window: RecallWindow | undefined, reader: RecallReader | undefined, visible = false;
    let cost = emptyRecallCost();
    const attempts: MemoryRecallAttempt[] = [];
    const result = (outcome: RecallResult["outcome"], hits: readonly RecallHit[] = [], stopped: RecallResult["stopped"] = "not-started", errorCode?: string): RecallResult =>
      Object.freeze({ ...base, ...versions, outcome, attempts: Object.freeze(attempts.map(attempt => Object.freeze({ ...attempt }))), hits: Object.freeze(hits), vectorised: this.vectorised,
        stopped: !visible && (stopped === "end" || stopped === "scan-limit") ? "unknown" : stopped,
        cost: discloseRecallCost({ ...(reader?.cost ?? cost), elapsedMs: window?.elapsedMs ?? 0 }, visible), ...(errorCode === undefined ? {} : { errorCode }) });
    try {
      this.access.assertAvailable();
      if (query.scopes.length === 0) return result("none", [], "end");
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
        let custom: Awaited<ReturnType<typeof runMemoryRecaller>>;
        try { custom = await runMemoryRecaller({ recaller, query, reader, maxItems: limits.maxCandidates, contentLimits: this.access.contentLimits }); }
        catch (error) {
          attempts.push({ algorithm: recaller.algorithm, outcome: window.stopped ?? "failed", errorCode: isPrologueError(error) ? error.code : "MEMORY_RECALL_FAILED" });
          throw error;
        }
        attempts.push({ algorithm: recaller.algorithm, outcome: custom.failure?.outcome ?? (custom.hits.length === 0 ? "none" : "ready"),
          ...(custom.failure === undefined ? {} : { errorCode: isPrologueError(custom.failure.error) ? custom.failure.error.code : "MEMORY_RECALL_FAILED" }) });
        let customHits = custom.hits;
        const native = [...custom.native];
        let scansClosed = false;
        if (custom.failure !== undefined) {
          const mayScan = plan.fallbacks.some(grant => grant.algorithm === recaller.algorithm && grant.on.includes(custom.failure!.outcome));
          const belongs = (candidate: RecallCandidate) => candidate.policy.read.algorithm === recaller.algorithm;
          const obtained = reader.candidates.filter(belongs);
          // An unknown region cannot grant a scan; an already authorized prefix can still be ranked.
          if (!mayScan && obtained.length === 0) throw custom.failure.error;
          if (obtained.length > 0 && !this.canFallback(obtained, custom.failure.outcome, reader)) throw custom.failure.error;
          await window.authorize(() => this.access.authorizeRecall(authorization));
          if (mayScan) await reader.collect();
          else { scansClosed = true; if (reader.stopped === "end") reader.stopped = "algorithm-stop"; }
          const members = reader.candidates.filter(belongs);
          if (!this.canFallback(members, custom.failure.outcome, reader)) throw custom.failure.error;
          customHits = keywordHits(query, members.map(candidate => candidate.entry), this.access.management.limits.maxKeywords);
          attempts.push({ algorithm: "keyword", fallbackFrom: recaller.algorithm, outcome: customHits.length === 0 ? "none" : "ready" });
          native.splice(0, native.length, ...reader.candidates.filter(candidate => !belongs(candidate)));
        }
        if (!scansClosed && plan.algorithms.some(algorithm => algorithm !== recaller.algorithm)) {
          native.push(...(await reader.collect()).filter(candidate => candidate.policy.read.algorithm !== recaller.algorithm));
        }
        if (!reader.done && reader.stopped === "end") reader.stopped = "algorithm-stop";
        const builtin = await this.rank(query, native, reader, attempts), combined: RecallHit[] = [];
        for (let index = 0; index < Math.max(customHits.length, builtin.length); index++) {
          if (customHits[index] !== undefined) combined.push(customHits[index]!);
          if (builtin[index] !== undefined) combined.push(builtin[index]!);
        }
        ranked = combined;
      } else {
        const candidates = await reader.collect();
        ranked = query.references === undefined ? await this.rank(query, candidates, reader, attempts)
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
      if (reader !== undefined) reader.cost = { ...reader.cost, complete: false };
      return result("failed", [], "interrupted", "MEMORY_RECALL_FAILED");
    } finally { window?.close(); }
  }
}
