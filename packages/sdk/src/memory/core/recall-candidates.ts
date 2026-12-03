import { createPrologueError } from "../../kernel/core/index.js";
import { memoryAccessTarget, type MemoryAccess, type MemoryGrant } from "./access.js";
import { decodeMemoryRow, isBadMemoryRow, type MemoryRecord, type MemoryRowStore } from "./memory-record.js";
import type { MemoryRecords } from "./memory-storage.js";
import type { MemoryRecallFilter, MemoryRecallLimits, MemoryRecallReference, RecallQuery, RecallResult } from "./memory-recall.js";
import type { ResolvedMemoryReadPolicy } from "./policy.js";
import { emptyRecallCost, normalizeRecall, RecallWindow } from "./recall-reader.js";

function matchesFilter(entry: MemoryRecord, filter: MemoryRecallFilter): boolean {
  const meta = entry.meta, category = meta.classification;
  const overlaps = (wanted: readonly string[] | undefined, actual: readonly string[]) => wanted === undefined || wanted.some((one) => actual.includes(one));
  const namespace = meta.namespace ?? null, wanted = filter.namespace;
  if (wanted !== undefined && (typeof wanted === "object" && wanted !== null ? !wanted.includes(namespace) : namespace !== wanted)) return false;
  if (!overlaps(filter.kinds, meta.kind === undefined ? [] : [meta.kind]) || !overlaps(filter.scenes, category?.scenes ?? [])
    || !overlaps(filter.lifecycles, category === undefined ? [] : [category.lifecycle])) return false;
  return Object.entries(filter.extra ?? {}).every(([key, wanted]) => {
    const actual = category?.extra?.[key];
    return overlaps(wanted, actual === undefined ? [] : typeof actual === "string" ? [actual] : actual);
  });
}

type ScanCost = Awaited<ReturnType<NonNullable<MemoryRowStore["scan"]>>>["cost"];
export interface RecallCandidate { readonly entry: MemoryRecord; readonly policy: ResolvedMemoryReadPolicy }

/**
 * Controlled business reader. It never delegates to management or whole-store hydrate. The recall's one App grant
 * covers every candidate; each entry still passes the SDK's own policy, lifecycle and Session rules.
 */
/** Only an approved, live record can ever be recalled. */
const recallable = (entry: MemoryRecord): boolean => !entry.tombstoned && entry.status === "active";

export class RecallReader {
  cost = emptyRecallCost();
  /** This query only; bounded by the same maxCandidates admission counter. */
  private readonly obtained = new Map<string, RecallCandidate>();
  private readFailed = false;
  private readFailure: unknown;
  get failure(): unknown { return this.readFailure; }
  get candidates(): readonly RecallCandidate[] { return Object.freeze([...this.obtained.values()]); }
  get failed(): boolean { return this.readFailed; }
  private async observe<T>(work: () => Promise<T>): Promise<T> {
    try { return await work(); } catch (error) { if (!this.readFailed) this.readFailure = error; this.readFailed = true; throw error; }
  }
  stopped: RecallResult["stopped"] = "end";
  /** Physical rows read, reported as cost. */
  private scanned = 0;
  /**
   * Rows charged to `maxScanned`. Rows that can never be recalled (candidates, disabled, tombstones) are read but not
   * charged, so pending proposals cannot push active memory out of a bounded recall; the recall deadline still bounds the work.
   */
  private charged = 0;
  private exposed = 0;
  private readonly seen = new Set<string>();
  private scopeIndex = 0;
  private cursor: string | undefined;
  private memoryEntries: readonly MemoryRecord[] | undefined;
  private memoryIndex = 0;
  get done(): boolean {
    return this.charged >= this.limits.maxScanned || this.exposed >= this.limits.maxCandidates
      || (this.records.input.store === undefined ? this.memoryEntries !== undefined && this.memoryIndex >= this.memoryEntries.length
        : this.scopeIndex >= this.query.scopes.length);
  }
  constructor(private readonly records: MemoryRecords, private readonly access: MemoryAccess,
    private readonly query: RecallQuery, readonly limits: MemoryRecallLimits, readonly window: RecallWindow,
    private readonly grant: MemoryGrant) {}

  private addCost(cost: Pick<ScanCost, "metadataReads" | "bodyReads"> & Partial<ScanCost>): void {
    const add = (a: number | "unknown", b: number | "unknown" | undefined) => a === "unknown" || b === "unknown" ? "unknown" : a + (b ?? 0);
    const traversal = cost.directoryTraversal;
    this.cost = { ...this.cost, directoryEntries: add(this.cost.directoryEntries, cost.directoryEntries),
      directoryEnumerations: add(this.cost.directoryEnumerations, cost.directoryEnumerations),
      directoryTraversal: this.cost.directoryTraversal === "unknown" || traversal === "unknown" ? "unknown"
        : this.cost.directoryTraversal === "full" || traversal === "full" ? "full" : "bounded",
      metadataReads: add(this.cost.metadataReads, cost.metadataReads), bodyReads: add(this.cost.bodyReads, cost.bodyReads) };
  }
  private async measured<T extends { readonly cost: (Pick<ScanCost, "metadataReads" | "bodyReads"> & Partial<ScanCost>) | undefined }>(work: () => Promise<T>): Promise<T> {
    try {
      const result = await this.window.run(work);
      if (result.cost === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Measured memory reads are not installed.");
      this.addCost(result.cost); return result;
    }
    catch (error) {
      // The outstanding operation may have done work without returning its receipt.
      this.cost = { ...this.cost, directoryEntries: "unknown", directoryEnumerations: "unknown", directoryTraversal: "unknown",
        metadataReads: "unknown", bodyReads: "unknown", recordsScanned: "unknown", complete: false };
      throw error;
    }
  }
  private eligible(entry: MemoryRecord, repeat = false): boolean {
    return !(entry.tombstoned || entry.status !== "active" || (!repeat && this.seen.has(entry.ref.id))
      || !matchesFilter(entry, this.query.filter ?? {})
      || this.query.exclude?.some((one) => one.ref.id === entry.ref.id && one.version === entry.version));
  }
  private admit(entry: MemoryRecord, policy: ResolvedMemoryReadPolicy | undefined): RecallCandidate | undefined {
    if (policy === undefined) return undefined;
    if (!this.seen.has(entry.ref.id)) { this.seen.add(entry.ref.id); this.exposed += 1; }
    this.cost = { ...this.cost, candidatesExposed: this.exposed };
    const candidate = { entry, policy };
    this.obtained.set(entry.ref.id, candidate);
    return candidate;
  }
  /** One page, one local check under the recall's grant; a refused entry is skipped alone. */
  private async admitPage(entries: readonly MemoryRecord[], repeat = false): Promise<readonly RecallCandidate[]> {
    const eligible = [...new Map(entries.filter((entry) => this.eligible(entry, repeat)).map((entry) => [entry.ref.id, entry])).values()];
    if (eligible.length === 0) return [];
    const readMode = this.query.readMode ?? "task";
    const each = await this.window.authorize(() => this.access.checkEach(
      eligible.map((entry) => ({ action: "read" as const, target: memoryAccessTarget(entry), readMode })), this.grant));
    const out: RecallCandidate[] = [];
    for (const [at, entry] of eligible.entries()) {
      const candidate = each[at] === undefined ? undefined : this.admit(entry, each[at]!.policy);
      if (candidate !== undefined) out.push(candidate);
    }
    return out;
  }
  async collect(): Promise<readonly RecallCandidate[]> {
    if (this.query.references !== undefined) return this.collectReferences(this.query.references);
    return this.next(Math.max(1, this.limits.maxCandidates));
  }
  /** One shared physical cursor; caller page size never resets the query's limits. */
  async next(limit: number): Promise<readonly RecallCandidate[]> {
    return this.observe(() => this.nextControlled(limit));
  }
  private async nextControlled(limit: number): Promise<readonly RecallCandidate[]> {
    const out: RecallCandidate[] = [], store = this.records.input.store;
    if (!Number.isSafeInteger(limit) || limit < 1) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A candidate page needs a positive integer limit.");
    if (store !== undefined && (store.scan === undefined || store.read === undefined)) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Bounded scans and measured memory reads are not installed.");
    while (!this.done && out.length < limit) {
      this.window.assertOpen();
      if (store === undefined) {
        this.memoryEntries ??= [...this.records.held.values()].map((held) => held.entry);
        const entry = this.memoryEntries[this.memoryIndex++];
        if (entry === undefined) break;
        this.scanned++; this.cost = { ...this.cost, recordsScanned: this.scanned };
        if (recallable(entry)) this.charged++;
        if (!this.query.scopes.some((one) => one.scope === entry.scope && one.owner === entry.owner)) continue;
        out.push(...await this.admitPage([entry]));
        continue;
      }
      const identity = this.query.scopes[this.scopeIndex]!;
      const remaining = Math.min(1000, limit - out.length, this.limits.maxScanned - this.charged, this.limits.maxCandidates - this.exposed);
      const previousCursor = this.cursor;
      const page = await this.measured(() => store.scan!(this.records.scopeOf(identity.scope, identity.owner), {
        limit: remaining, ...(previousCursor === undefined ? {} : { cursor: previousCursor }), signal: this.window.signal,
      }));
      if (!Number.isSafeInteger(page.scanned) || page.scanned < 0 || page.scanned > remaining || page.rows.length > page.scanned
        || (!page.exhausted && (!page.cursor || page.cursor === previousCursor || page.scanned === 0))) {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Memory storage returned an unbounded or non-progressing page.");
      }
      this.scanned += page.scanned; this.cost = { ...this.cost, recordsScanned: this.scanned };
      let unrecallable = 0;
      this.cursor = page.cursor;
      if (page.exhausted) { this.scopeIndex++; this.cursor = undefined; }
      const restored: MemoryRecord[] = [];
      for (const row of page.rows) {
        // One unreadable row is skipped; it never fails the rest of the recall.
        try {
          const entry = this.records.restore(decodeMemoryRow(row, identity), row.at);
          if (recallable(entry)) restored.push(entry); else unrecallable++;
        } catch (error) { if (!isBadMemoryRow(error)) throw error; this.records.unreadable.add(row.id); }
      }
      this.charged += page.scanned - unrecallable;
      out.push(...await this.admitPage(restored));
    }
    if (this.exposed >= this.limits.maxCandidates) this.stopped = "candidate-limit";
    else if (this.charged >= this.limits.maxScanned) this.stopped = "scan-limit";
    return Object.freeze(out);
  }
  async readReference(input: MemoryRecallReference): Promise<RecallCandidate | undefined> {
    return this.observe(() => this.readReferenceControlled(input));
  }
  private async readReferenceControlled(input: MemoryRecallReference): Promise<RecallCandidate | undefined> {
    const { text: _text, keywords: _keywords, ...query } = this.query;
    const { references } = normalizeRecall({ ...query, references: [input] });
    const reference = references![0]!;
    this.window.assertOpen();
    if (this.charged >= this.limits.maxScanned) { this.stopped = "scan-limit"; return undefined; }
    if (this.exposed >= this.limits.maxCandidates && !this.seen.has(reference.ref.id)) { this.stopped = "candidate-limit"; return undefined; }
    this.scanned++; this.charged++; this.cost = { ...this.cost, recordsScanned: this.scanned };
    const entry = await this.readOne(reference);
    if (entry === undefined) return undefined;
    return (await this.admitPage([entry], true))[0];
  }
  private async readOne(reference: MemoryRecallReference): Promise<MemoryRecord | undefined> {
    const known = this.records.held.get(reference.ref.id)?.entry;
    if (known !== undefined && (known.scope !== reference.scope || known.owner !== reference.owner)) return undefined;
    const store = this.records.input.store;
    if (store !== undefined && store.read === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Measured memory reads are not installed.");
    const read = store === undefined ? await this.window.run(() => this.records.readScoped(reference.ref, reference))
      : await this.measured(() => this.records.readScoped(reference.ref, reference, { signal: this.window.signal }));
    return read.held?.entry;
  }
  async expose(candidates: readonly RecallCandidate[]): Promise<readonly MemoryRecord[]> {
    return this.observe(async () => this.canonical(candidates.map((one) => one.entry)));
  }
  private async collectReferences(references: readonly MemoryRecallReference[]): Promise<readonly RecallCandidate[]> {
    const out: RecallCandidate[] = [];
    for (const reference of references) {
      this.window.assertOpen();
      if (this.charged >= this.limits.maxScanned) { this.stopped = "scan-limit"; break; }
      if (this.exposed >= this.limits.maxCandidates) { this.stopped = "candidate-limit"; break; }
      this.scanned += 1; this.charged += 1; this.cost = { ...this.cost, recordsScanned: this.scanned };
      const entry = await this.readOne(reference);
      if (entry === undefined) continue;
      const [candidate] = await this.admitPage([entry]);
      if (candidate === undefined) continue;
      if (reference.version !== undefined && candidate.entry.version !== reference.version) throw createPrologueError("STORAGE_CONFLICT", "That referenced memory has changed.");
      out.push(candidate);
    }
    return Object.freeze(out);
  }
  /** The issued entries as this owner holds them now, under the still-current grant; no second storage read. */
  canonical(entries: readonly MemoryRecord[]): readonly MemoryRecord[] {
    this.window.assertOpen();
    this.grant.assertCurrent();
    return Object.freeze(entries.map((previous) => {
      const entry = this.records.held.get(previous.ref.id)?.entry;
      if (entry === undefined || entry.tombstoned) throw createPrologueError("STORAGE_CONFLICT", "That recalled memory was removed before use.");
      if (entry.version !== previous.version) throw createPrologueError("STORAGE_CONFLICT", "That recalled memory changed before use.");
      return entry;
    }));
  }
}
