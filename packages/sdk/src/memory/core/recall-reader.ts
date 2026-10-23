import { createPrologueError, isPrologueError, validateExactRef } from "../../kernel/core/index.js";
import { memoryAccessTarget, type MemoryAccess } from "./access.js";
import { assertMemoryMeta, decodeMemoryRow, freezeMemoryValue, type MemoryEntry, type MemoryRowStore } from "./memory-record.js";
import type { MemoryRecords } from "./memory-storage.js";
import type { MemoryRecallCost, MemoryRecallFilter, MemoryRecallLimits, MemoryRecallReference, RecallQuery, RecallResult } from "./memory-recall.js";
import type { ResolvedMemoryPolicy } from "./policy.js";

const invalid = (message: string): never => { throw createPrologueError("MEMORY_NOT_ACCEPTED", message); };
const plain = (value: unknown, keys: readonly string[]): void => {
  if (value === null || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some((key) => !keys.includes(key))) invalid("That memory recall request has an unsupported shape.");
};

function normalizeReferences(input: RecallQuery): readonly MemoryRecallReference[] | undefined {
  if (input.references === undefined) {
    if (input.readMode === "resident") invalid("Resident recall needs explicit memory references.");
    return undefined;
  }
  if (!Array.isArray(input.references) || input.text !== undefined || input.keywords !== undefined) invalid("Reference recall cannot include a text query or keywords.");
  const references = new Map<string, MemoryRecallReference>();
  for (const one of input.references) {
    plain(one, ["scope", "owner", "ref", "version"]);
    if (!input.scopes.some((scope) => scope.scope === one.scope && scope.owner === one.owner)) invalid("A memory reference must belong to a declared scope.");
    const ref = validateExactRef(one.ref, "memory");
    if (ref.revision !== 1 || (one.version !== undefined && (!Number.isSafeInteger(one.version) || one.version < 1))) invalid("A memory reference needs a valid domain version.");
    const prior = references.get(ref.id);
    if (prior !== undefined && (prior.scope !== one.scope || prior.owner !== one.owner || prior.version !== one.version)) invalid("Repeated memory references must have the same scope and version.");
    if (prior === undefined) references.set(ref.id, { ...one, ref });
  }
  return [...references.values()];
}

/** Fix all public input before the first asynchronous boundary; signal alone stays live. */
export function normalizeRecall(input: RecallQuery): RecallQuery {
  plain(input, ["receiptId", "scopes", "readMode", "references", "text", "keywords", "filter", "exclude", "limits", "signal", "skip"]);
  if (typeof input.receiptId !== "string" || !input.receiptId.trim() || input.receiptId.length > 200) invalid("Memory recall needs a bounded receipt ID.");
  if (!Array.isArray(input.scopes) || input.scopes.length === 0) invalid("Memory recall needs explicit scopes.");
  for (const scope of input.scopes) {
    plain(scope, ["scope", "owner"]);
    if (!["user", "app", "project", "session", "character"].includes(scope.scope) || typeof scope.owner !== "string" || !scope.owner.trim()) invalid("Memory recall needs valid scope owners.");
  }
  if (input.readMode !== undefined && !["explicit", "task", "resident"].includes(input.readMode)) invalid("That memory read mode is unsupported.");
  if (input.skip !== undefined && typeof input.skip !== "boolean") invalid("The recall skip decision must be boolean.");
  if (input.skip && input.readMode !== undefined && input.readMode !== "task") invalid("Only automatic task recall can be skipped.");
  if (input.text !== undefined && typeof input.text !== "string") invalid("The recall text must be a string.");
  if (input.keywords !== undefined && (!Array.isArray(input.keywords) || input.keywords.some((one) => typeof one !== "string"))) invalid("Recall keywords must be strings.");
  if (input.filter !== undefined) {
    plain(input.filter, ["namespace", "scenes", "kinds", "lifecycles", "extra"]);
    if (input.filter.namespace !== undefined && input.filter.namespace !== null) assertMemoryMeta({ namespace: input.filter.namespace });
  }
  if (input.exclude !== undefined) {
    if (!Array.isArray(input.exclude)) invalid("Recall exclusions must be memory references.");
    for (const one of input.exclude) {
      plain(one, ["ref", "version"]);
      if (validateExactRef(one.ref, "memory").revision !== 1 || !Number.isSafeInteger(one.version) || one.version < 1) invalid("Recall exclusions need a current memory version.");
    }
  }
  if (input.limits !== undefined) {
    plain(input.limits, ["maxScanned", "maxCandidates", "maxItems", "maxChars", "timeoutMs"]);
    if (Object.values(input.limits).some((one) => !Number.isSafeInteger(one) || one < 0)) invalid("Memory recall limits must be nonnegative integers.");
  }
  const references = normalizeReferences(input), { signal, ...data } = input;
  const fixed = freezeMemoryValue({ ...data, scopes: [...new Map(input.scopes.map((one) => [JSON.stringify([one.scope, one.owner]), one])).values()],
    ...(references === undefined ? {} : { references }) });
  return Object.freeze({ ...fixed, ...(signal === undefined ? {} : { signal }) });
}

export const emptyRecallCost = (): MemoryRecallCost => ({ directoryEntries: 0, directoryEnumerations: 0,
  directoryTraversal: "bounded", metadataReads: 0, bodyReads: 0, recordsScanned: 0,
  candidatesExposed: 0, elapsedMs: 0, complete: true });
export function discloseRecallCost(cost: MemoryRecallCost, visible: boolean): MemoryRecallCost {
  return visible ? Object.freeze({ ...cost }) : Object.freeze({ ...cost, directoryEntries: "unknown", directoryEnumerations: "unknown",
    directoryTraversal: "unknown", metadataReads: "unknown", bodyReads: "unknown", recordsScanned: "unknown" });
}

/** A bounded read lifetime; no late callback can reopen it or start more I/O. */
export class RecallWindow {
  readonly controller = new AbortController();
  readonly signal: AbortSignal = this.controller.signal;
  stopped: "timeout" | "cancelled" | undefined;
  elapsedMs = 0;
  private start = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private interrupt!: (error: Error) => void;
  private readonly interrupted = new Promise<never>((_resolve, reject) => { this.interrupt = reject; });
  private readonly cancel = () => this.stop("cancelled");
  constructor(private readonly now: () => Promise<number>, private readonly timeoutMs: number, private readonly caller?: AbortSignal) {
    // An already-cancelled call may stop before its first raced operation.
    void this.interrupted.catch(() => undefined);
  }
  async open(): Promise<void> {
    this.caller?.addEventListener("abort", this.cancel, { once: true });
    if (this.caller?.aborted) this.stop("cancelled");
    this.assertOpen();
    this.arm(this.timeoutMs);
    this.start = await Promise.race([this.now(), this.interrupted]);
    if (!Number.isFinite(this.start)) throw createPrologueError("HOST_RESPONSE_INVALID", "Memory recall requires a finite monotonic clock.");
    if (this.timeoutMs === 0) this.stop("timeout");
    this.assertOpen();
  }
  private arm(remaining: number): void {
    const delay = Math.min(remaining, 2_147_483_647);
    this.timer = setTimeout(() => {
      if (remaining > delay) this.arm(remaining - delay);
      else this.stop("timeout");
    }, delay);
  }
  private stop(reason: "timeout" | "cancelled"): void {
    if (this.stopped !== undefined || this.signal.aborted) return;
    this.stopped = reason;
    if (reason === "timeout") this.elapsedMs = Math.max(this.elapsedMs, this.timeoutMs);
    this.controller.abort();
    this.interrupt(createPrologueError("CANCELLED", "That memory recall window has closed."));
  }
  assertOpen(): void {
    if (this.signal.aborted) throw createPrologueError("CANCELLED", "That memory recall window has closed.");
  }
  async run<T>(work: () => Promise<T>): Promise<T> {
    this.assertOpen();
    const result = await Promise.race([work(), this.interrupted]);
    await this.checkDeadline();
    return result;
  }
  private async checkDeadline(): Promise<void> {
    this.assertOpen();
    const at = await Promise.race([this.now(), this.interrupted]);
    if (!Number.isFinite(at) || at < this.start) throw createPrologueError("HOST_RESPONSE_INVALID", "Memory recall received an invalid monotonic clock.");
    this.elapsedMs = at - this.start;
    if (this.elapsedMs >= this.timeoutMs) this.stop("timeout");
    this.assertOpen();
  }
  /** Check the deadline first; after authorization, no further Host await precedes use. */
  async authorize<T>(work: () => Promise<T>): Promise<T> {
    await this.checkDeadline();
    const result = await Promise.race([work(), this.interrupted]);
    this.assertOpen();
    return result;
  }
  close(): void {
    clearTimeout(this.timer);
    this.caller?.removeEventListener("abort", this.cancel);
    this.controller.abort();
  }
}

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
export interface RecallCandidate { readonly entry: MemoryEntry; readonly policy: ResolvedMemoryPolicy }

/** Controlled business reader. It never delegates to management or whole-store hydrate. */
export class RecallReader {
  cost = emptyRecallCost();
  stopped: RecallResult["stopped"] = "end";
  private scanned = 0;
  private exposed = 0;
  private readonly seen = new Set<string>();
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
  private async candidate(entry: MemoryEntry): Promise<RecallCandidate | undefined> {
    if (entry.tombstoned || entry.paused !== undefined || entry.disabled !== undefined || this.seen.has(entry.ref.id)
      || !matchesFilter(entry, this.query.filter ?? {})
      || this.query.exclude?.some((one) => one.ref.id === entry.ref.id && one.version === entry.version)) return undefined;
    try {
      const policy = await this.window.authorize(() => this.access.check({ action: "read", target: memoryAccessTarget(entry), readMode: this.query.readMode ?? "task" }));
      if (policy === undefined) return undefined;
      this.seen.add(entry.ref.id); this.exposed += 1;
      this.cost = { ...this.cost, candidatesExposed: this.exposed };
      return { entry, policy };
    } catch (error) { if (isPrologueError(error) && error.code === "MEMORY_SCOPE_DENIED") return undefined; throw error; }
  }
  async collect(): Promise<readonly RecallCandidate[]> {
    if (this.query.references !== undefined) return this.collectReferences(this.query.references);
    const store = this.records.input.store;
    if (store === undefined) return this.collectMemory();
    if (store?.scan === undefined || store.read === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Bounded scans and measured memory reads are not installed.");
    const out: RecallCandidate[] = [];
    for (const identity of this.query.scopes) {
      let cursor: string | undefined, exhausted = false;
      while (!exhausted && this.scanned < this.limits.maxScanned && this.exposed < this.limits.maxCandidates) {
        const limit = Math.min(1000, this.limits.maxScanned - this.scanned, this.limits.maxCandidates - this.exposed);
        const page = await this.measured(() => store.scan!(this.records.scopeOf(identity.scope, identity.owner), {
          limit, ...(cursor === undefined ? {} : { cursor }), signal: this.window.signal,
        }));
        if (!Number.isSafeInteger(page.scanned) || page.scanned < 0 || page.scanned > limit || page.rows.length > page.scanned
          || (!page.exhausted && (!page.cursor || page.cursor === cursor || page.scanned === 0))) {
          throw createPrologueError("HOST_RESPONSE_INVALID", "Memory storage returned an unbounded or non-progressing page.");
        }
        this.scanned += page.scanned; this.cost = { ...this.cost, recordsScanned: this.scanned };
        exhausted = page.exhausted; cursor = page.cursor;
        for (const row of page.rows) {
          const decoded = await this.window.run(() => decodeMemoryRow(row, identity));
          const entry = this.records.restore(decoded, row.at);
          const candidate = await this.candidate(entry);
          if (candidate !== undefined) out.push(candidate);
        }
      }
      if (this.exposed >= this.limits.maxCandidates) { this.stopped = "candidate-limit"; break; }
      if (this.scanned >= this.limits.maxScanned) { this.stopped = "scan-limit"; break; }
    }
    return Object.freeze(out);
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
  private async collectMemory(): Promise<readonly RecallCandidate[]> {
    const out: RecallCandidate[] = [];
    for (const held of this.records.held.values()) {
      this.window.assertOpen();
      if (this.scanned >= this.limits.maxScanned) { this.stopped = "scan-limit"; break; }
      if (this.exposed >= this.limits.maxCandidates) { this.stopped = "candidate-limit"; break; }
      this.scanned += 1; this.cost = { ...this.cost, recordsScanned: this.scanned };
      if (!this.query.scopes.some((one) => one.scope === held.entry.scope && one.owner === held.entry.owner)) continue;
      const candidate = await this.candidate(held.entry);
      if (candidate !== undefined) out.push(candidate);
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
    for (const previous of entries) {
      const read = await this.measured(() => this.records.readScoped(previous.ref, previous, { signal: this.window.signal }));
      const entry = read.held?.entry;
      if (entry === undefined) throw createPrologueError("STORAGE_CONFLICT", "That recalled memory was removed before use.");
      if (entry.version !== previous.version || !matchesFilter(entry, this.query.filter ?? {})) throw createPrologueError("STORAGE_CONFLICT", "That recalled memory changed before use.");
      current.push(entry);
    }
    return Object.freeze(current);
  }
}
