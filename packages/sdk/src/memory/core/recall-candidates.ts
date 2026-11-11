import { createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import { memoryAccessTarget, type MemoryAccess } from "./access.js";
import { decodeMemoryRow, type MemoryEntry, type MemoryRowStore } from "./memory-record.js";
import { registryRecordId } from "../../runtime/core/index.js";
import type { MemoryRecords } from "./memory-storage.js";
import type { MemoryRecallFilter, MemoryRecallLimits, MemoryRecallReference, RecallQuery, RecallResult } from "./memory-recall.js";
import type { ResolvedMemoryReadPolicy } from "./policy.js";
import { emptyRecallCost, normalizeRecall, RecallWindow } from "./recall-reader.js";

function matchesFilter(entry: MemoryEntry, filter: MemoryRecallFilter): boolean {
  const meta = entry.meta, category = meta.classification;
  const overlaps = (wanted: readonly string[] | undefined, actual: readonly string[]) => wanted === undefined || wanted.some((one) => actual.includes(one));
  if (filter.namespace !== undefined && (meta.namespace ?? null) !== filter.namespace) return false;
  if (!overlaps(filter.kinds, meta.kind === undefined ? [] : [meta.kind]) || !overlaps(filter.scenes, category?.scenes ?? [])
    || !overlaps(filter.lifecycles, category === undefined ? [] : [category.lifecycle])) return false;
  return Object.entries(filter.extra ?? {}).every(([key, wanted]) => {
    const actual = category?.extra?.[key];
    return overlaps(wanted, actual === undefined ? [] : typeof actual === "string" ? [actual] : actual);
  });
}

type ScanCost = Awaited<ReturnType<NonNullable<MemoryRowStore["scan"]>>>["cost"];
export interface RecallCandidate { readonly entry: MemoryEntry; readonly policy: ResolvedMemoryReadPolicy }

/** Controlled business reader. It never delegates to management or whole-store hydrate. */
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
  private scanned = 0;
  private exposed = 0;
  private readonly seen = new Set<string>();
  private readonly observations = new Map<string, Awaited<ReturnType<MemoryRecords["observation"]>>>();
  private scopeIndex = 0;
  private cursor: string | undefined;
  private memoryEntries: readonly MemoryEntry[] | undefined;
  private memoryIndex = 0;
  get done(): boolean {
    return this.scanned >= this.limits.maxScanned || this.exposed >= this.limits.maxCandidates
      || (this.records.input.store === undefined ? this.memoryEntries !== undefined && this.memoryIndex >= this.memoryEntries.length
        : this.scopeIndex >= this.query.scopes.length);
  }
  constructor(private readonly records: MemoryRecords, private readonly access: MemoryAccess,
    private readonly query: RecallQuery, readonly limits: MemoryRecallLimits, readonly window: RecallWindow) {}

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
  private eligible(entry: MemoryEntry, repeat = false): boolean {
    return !(entry.tombstoned || entry.paused !== undefined || entry.disabled !== undefined || (!repeat && this.seen.has(entry.ref.id))
      || !matchesFilter(entry, this.query.filter ?? {})
      || this.query.exclude?.some((one) => one.ref.id === entry.ref.id && one.version === entry.version));
  }
  private request(entry: MemoryEntry) {
    return { action: "read" as const, target: memoryAccessTarget(entry), readMode: this.query.readMode ?? "task" };
  }
  private admit(entry: MemoryEntry, policy: ResolvedMemoryReadPolicy | undefined): RecallCandidate | undefined {
    if (policy === undefined) return undefined;
    if (!this.seen.has(entry.ref.id)) { this.seen.add(entry.ref.id); this.exposed += 1; }
    this.cost = { ...this.cost, candidatesExposed: this.exposed };
    const candidate = { entry, policy };
    this.obtained.set(entry.ref.id, candidate);
    return candidate;
  }
  private async candidate(entry: MemoryEntry, repeat = false): Promise<RecallCandidate | undefined> {
    if (!this.eligible(entry, repeat)) return undefined;
    try {
      return this.admit(entry, await this.window.authorize(() => this.access.check(this.request(entry))));
    } catch (error) { if (isPrologueError(error) && error.code === "MEMORY_SCOPE_DENIED") return undefined; throw error; }
  }
  /**
   * One scanned page, one Authority call: when the Authority answers each request on its own (`authorizeEach`), every
   * entry still gets its own local, lifecycle and Authority decision and a refused entry is skipped alone; the grant
   * keeps one synchronous recheck; if that recheck refuses, the page falls back to one decision per entry. Without it, or
   * for a page with one eligible entry or a repeated identity, each entry is decided on its own exactly as before.
   */
  private async admitPage(entries: readonly MemoryEntry[]): Promise<readonly RecallCandidate[]> {
    const eligible = entries.filter((entry) => this.eligible(entry));
    const checkEach = this.access.checkEach;
    let each: Awaited<ReturnType<NonNullable<MemoryAccess["checkEach"]>>> | undefined;
    if (checkEach !== undefined && eligible.length > 1 && new Set(eligible.map((entry) => entry.ref.id)).size === eligible.length) {
      try { each = await this.window.authorize(() => checkEach(eligible.map((entry) => this.request(entry)))); }
      catch (error) { if (!isPrologueError(error) || error.code !== "MEMORY_SCOPE_DENIED") throw error; }
    }
    const out: RecallCandidate[] = [];
    if (each !== undefined) {
      for (const [at, entry] of eligible.entries()) {
        const candidate = each[at] === undefined ? undefined : this.admit(entry, each[at]!.policy);
        if (candidate !== undefined) out.push(candidate);
      }
      return out;
    }
    for (const entry of entries) { const candidate = await this.candidate(entry); if (candidate !== undefined) out.push(candidate); }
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
        if (!this.query.scopes.some((one) => one.scope === entry.scope && one.owner === entry.owner)) continue;
        const candidate = await this.candidate(entry); if (candidate !== undefined) out.push(candidate);
        continue;
      }
      const identity = this.query.scopes[this.scopeIndex]!;
      const remaining = Math.min(1000, limit - out.length, this.limits.maxScanned - this.scanned, this.limits.maxCandidates - this.exposed);
      const previousCursor = this.cursor;
      const page = await this.measured(() => store.scan!(this.records.scopeOf(identity.scope, identity.owner), {
        limit: remaining, ...(previousCursor === undefined ? {} : { cursor: previousCursor }), signal: this.window.signal,
      }));
      if (!Number.isSafeInteger(page.scanned) || page.scanned < 0 || page.scanned > remaining || page.rows.length > page.scanned
        || (!page.exhausted && (!page.cursor || page.cursor === previousCursor || page.scanned === 0))) {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Memory storage returned an unbounded or non-progressing page.");
      }
      this.scanned += page.scanned; this.cost = { ...this.cost, recordsScanned: this.scanned };
      this.cursor = page.cursor;
      if (page.exhausted) { this.scopeIndex++; this.cursor = undefined; }
      const observed = page.observation === undefined ? undefined
        : { source: page.observation, held: new Map<string, NonNullable<ReturnType<typeof this.records.held.get>>>(), cost: page.observation.cost };
      const restored: MemoryEntry[] = [];
      for (const row of page.rows) {
        const decoded = await this.window.run(() => decodeMemoryRow(row, identity));
        const entry = this.records.restore(decoded, row.at);
        if (observed !== undefined) { observed.held.set(entry.ref.id, this.records.held.get(entry.ref.id)!); this.observations.set(entry.ref.id, observed); }
        restored.push(entry);
      }
      out.push(...await this.admitPage(restored));
    }
    if (this.exposed >= this.limits.maxCandidates) this.stopped = "candidate-limit";
    else if (this.scanned >= this.limits.maxScanned) this.stopped = "scan-limit";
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
    if (this.scanned >= this.limits.maxScanned) { this.stopped = "scan-limit"; return undefined; }
    if (this.exposed >= this.limits.maxCandidates && !this.seen.has(reference.ref.id)) { this.stopped = "candidate-limit"; return undefined; }
    this.scanned++; this.cost = { ...this.cost, recordsScanned: this.scanned };
    const known = this.records.held.get(reference.ref.id)?.entry;
    if (known !== undefined && (known.scope !== reference.scope || known.owner !== reference.owner)) return undefined;
    const store = this.records.input.store;
    if (store !== undefined && store.read === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Measured memory reads are not installed.");
    const read = store === undefined ? await this.window.run(() => this.records.readScoped(reference.ref, reference))
      : await this.measured(() => this.records.readScoped(reference.ref, reference, { signal: this.window.signal }));
    if (read.held === undefined) return undefined;
    return this.candidate(read.held.entry, true);
  }
  async expose(candidates: readonly RecallCandidate[]): Promise<readonly MemoryEntry[]> {
    return this.observe(() => this.exposeControlled(candidates));
  }
  private async exposeControlled(candidates: readonly RecallCandidate[]): Promise<readonly MemoryEntry[]> {
    const current = await this.canonical(candidates.map((one) => one.entry));
    await this.window.authorize(() => this.access.authorizeRecall({ scopes: this.query.scopes, filter: this.query.filter ?? {}, readMode: this.query.readMode ?? "task" }));
    await this.window.authorize(() => this.access.checkMany(current.map((entry) => ({ action: "read", target: memoryAccessTarget(entry), readMode: this.query.readMode ?? "task" }))));
    this.records.assertCurrent(current.map((entry) => ({ id: entry.ref.id, version: entry.version })));
    return Object.freeze(current);
  }
  private async collectReferences(references: readonly MemoryRecallReference[]): Promise<readonly RecallCandidate[]> {
    const store = this.records.input.store, out: RecallCandidate[] = [];
    if (references.length > 0 && store !== undefined && store.read === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Measured memory reads are not installed.");
    for (const reference of references) {
      this.window.assertOpen();
      if (this.scanned >= this.limits.maxScanned) { this.stopped = "scan-limit"; break; }
      if (this.exposed >= this.limits.maxCandidates) { this.stopped = "candidate-limit"; break; }
      this.scanned += 1; this.cost = { ...this.cost, recordsScanned: this.scanned };
      const known = this.records.held.get(reference.ref.id)?.entry;
      if (known !== undefined && (known.scope !== reference.scope || known.owner !== reference.owner)) continue;
      const read = store === undefined ? await this.window.run(() => this.records.readScoped(reference.ref, reference))
        : await this.measured(() => this.records.readScoped(reference.ref, reference, { signal: this.window.signal }));
      if (read.held === undefined) continue;
      const candidate = await this.candidate(read.held.entry);
      if (candidate === undefined) continue;
      if (reference.version !== undefined && candidate.entry.version !== reference.version) throw createPrologueError("STORAGE_CONFLICT", "That referenced memory has changed.");
      out.push(candidate);
    }
    return Object.freeze(out);
  }
  async canonical(entries: readonly MemoryEntry[]): Promise<readonly MemoryEntry[]> {
    const current: MemoryEntry[] = [];
    if (this.records.input.store === undefined) {
      this.window.assertOpen();
      this.records.assertCurrent(entries.map((entry) => ({ id: entry.ref.id, version: entry.version })));
      return Object.freeze(entries.map((entry) => this.records.held.get(entry.ref.id)!.entry));
    }
    const refreshed = new Map<string, MemoryEntry | undefined>();
    const groups = new Map<Awaited<ReturnType<MemoryRecords["observation"]>>, MemoryEntry[]>();
    for (const entry of entries) {
      const batch = this.observations.get(entry.ref.id);
      if (batch !== undefined) { const group = groups.get(batch) ?? []; group.push(entry); groups.set(batch, group); }
    }
    for (const [batch, selected] of groups) {
      const identity = selected[0]!;
      const ids = selected.map(entry => registryRecordId(this.records.scopeOf(entry.scope, entry.owner), entry.ref.id, this.records.ROW_VERSION));
      const known = new Map(this.records.held);
      // Fixed selected identities do real work in this window but discover no new candidates.
      const source = await this.measured(() => batch.source.refresh(ids));
      const result = await this.window.run(() => this.records.observation(source, identity, batch, known));
      for (const entry of selected) { refreshed.set(entry.ref.id, result.held.get(entry.ref.id)?.entry); this.observations.set(entry.ref.id, result); }
    }
    for (const previous of entries) {
      const entry = refreshed.has(previous.ref.id) ? refreshed.get(previous.ref.id)
        : (await this.measured(() => this.records.readScoped(previous.ref, previous, { signal: this.window.signal }))).held?.entry;
      if (entry === undefined) throw createPrologueError("STORAGE_CONFLICT", "That recalled memory was removed before use.");
      if (entry.version !== previous.version || !matchesFilter(entry, this.query.filter ?? {})) throw createPrologueError("STORAGE_CONFLICT", "That recalled memory changed before use.");
      current.push(entry);
    }
    return Object.freeze(current);
  }
}
