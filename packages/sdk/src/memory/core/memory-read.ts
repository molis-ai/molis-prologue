import { createPrologueError,fingerprintText,validateExactRef,type ExactRef } from "../../kernel/core/index.js";
import { memoryAccessTarget,type MemoryAccess,type MemoryAccessTarget,type MemoryGrant } from "./access.js";
import {
type MemoryRecord,
type MemoryHistory,
type MemoryScope,checkMemoryCancellation,freezeMemoryValue,historyFromHeld
} from "./memory-record.js";
import { MemoryRecords, type Held } from "./memory-storage.js";
import type { MemoryContextItem,MemoryHistoryOptions,MemoryListScopesInput,MemoryReadOptions,RecallQuery,ScopePreview } from "./memory.js";
import { readMemoryInput } from "./content.js";
import type { MemoryReadMode } from "./policy.js";
import { MemoryRecall, type MemoryContextSelection } from "./memory-recall.js";

/** Memory reads serve approved records only (active or disabled); candidates are read through the candidate view. */
export const isFormal = (entry: MemoryRecord): boolean => !entry.tombstoned && entry.status !== "candidate";

/** Internal snapshot of an already authorized canonical read; never supplied by the App. */
export interface MemoryReadSnapshot {
  readonly target: MemoryAccessTarget;
  readonly readMode: MemoryReadMode;
}

/** A supplied address locates cold records without scanning or pre-loading other owners. */
export async function readReferences(records: MemoryRecords, access: MemoryAccess, refs: readonly ExactRef<"memory">[],
  options: MemoryHistoryOptions & MemoryReadOptions, purpose: "formal" | "management") {
  const formal = purpose === "formal";
  const fixed = readMemoryInput(options, access.contentLimits, { signal: true });
  const { scope, owner, signal, readMode = "task" } = fixed;
  if (Object.keys(fixed).some(key => !["scope", "owner", "signal"].includes(key) && !(formal && key === "readMode"))
    || !["task", "explicit", "resident"].includes(readMode)
    || (scope === undefined) !== (owner === undefined)
    || (scope !== undefined && (!["user", "app", "character", "session", "project"].includes(scope)
      || typeof owner !== "string" || !owner.trim()))) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory read needs a valid scope and owner when scoped.");
  }
  checkMemoryCancellation(signal);
  const requested = new Map<string, ExactRef<"memory">>();
  for (const value of refs) {
    const ref = validateExactRef(readMemoryInput(value, access.contentLimits), "memory");
    if (ref.revision !== 1) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory read needs its canonical reference.");
    requested.set(ref.id, ref);
  }
  const address = scope !== undefined && owner !== undefined ? { scope, owner } : undefined;
  const grant = address && requested.size > 0
    ? await access.authorize({ operation: formal ? access.readAction : "manage-read", scopes: [address], refs: [...requested.values()] })
    : undefined;
  const current = () => { checkMemoryCancellation(signal); grant?.assertCurrent(); };
  const found: Held[] = [];
  for (const ref of requested.values()) {
    current();
    const item = address
      ? (await records.readScoped(ref, address, signal ? { signal } : {})).held
      : await records.reread(ref);
    if (item) found.push(item);
  }
  current();
  return { found, readMode, grant, current };
}

/** Authorizes persisted reads and prepares data-only context items: one canonical read and one App decision per operation. */
export class MemoryReads {
  constructor(private readonly records: MemoryRecords, private readonly access: MemoryAccess) {}

  private request(entry: MemoryRecord, readMode: MemoryReadMode, action: "read" | "manage-read" = this.access.readAction) {
    return { action, target: memoryAccessTarget(entry), readMode };
  }

  /** Each known entry once from storage; removed or never-observed ones are skipped. */
  private async current(refs: readonly ExactRef<"memory">[]): Promise<MemoryRecord[]> {
    const entries: MemoryRecord[] = [];
    for (const ref of new Map(refs.map((one) => [one.id, one])).values()) {
      const found = await this.records.reread(ref);
      if (found !== undefined && isFormal(found.entry)) entries.push(found.entry);
    }
    return entries;
  }

  async get(ref: ExactRef<"memory">, options: MemoryReadOptions & MemoryHistoryOptions = {}): Promise<MemoryRecord | undefined> {
    return (await this.getMany([ref], options))[0];
  }

  async history(ref: ExactRef<"memory">, options: MemoryHistoryOptions = {}): Promise<MemoryHistory | undefined> {
    this.access.assertManagement();
    const { found: [found], grant, current } = await readReferences(this.records, this.access, [ref], options, "management");
    if (found === undefined || !isFormal(found.entry)) return undefined;
    await this.access.check({ action: "manage-read", target: memoryAccessTarget(found.entry) }, grant);
    current();
    this.records.assertCurrent([{ id: found.entry.ref.id, version: found.entry.version }]);
    return historyFromHeld(found);
  }

  /** Internal Run use: one current grant decision for every carried read intent. */
  async checkReads(requests: readonly { readonly ref: ExactRef<"memory">; readonly version: number; readonly readMode: MemoryReadMode }[]): Promise<() => void> {
    this.access.assertAvailable();
    const current: { entry: MemoryRecord; readMode: MemoryReadMode }[] = [];
    for (const request of requests) {
      const [entry] = await this.current([request.ref]);
      if (entry === undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "Memory carried by this model request is no longer current or authorized.");
      current.push({ entry, readMode: request.readMode });
    }
    // Permission first, so a refused caller never learns that an entry changed.
    const granted = await this.access.checkCurrent(current.map(({ entry, readMode }) => this.request(entry, readMode, "read")));
    if (current.some(({ entry }, at) => entry.version !== requests[at]!.version)) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "Memory carried by this model request is no longer current or authorized.");
    }
    const versions = current.map(({ entry }) => ({ id: entry.ref.id, version: entry.version }));
    const assertCurrent = () => { granted(); this.records.assertCurrent(versions); };
    assertCurrent();
    return assertCurrent;
  }

  /** Capture synchronously after canonical Context selection, before any further await. */
  captureReads(requests: readonly { readonly ref: ExactRef<"memory">; readonly version: number; readonly readMode: MemoryReadMode }[]): readonly MemoryReadSnapshot[] {
    this.records.assertCurrent(requests.map((one) => ({ id: one.ref.id, version: one.version })));
    return Object.freeze(requests.map((one) => freezeMemoryValue({ readMode: one.readMode,
      target: memoryAccessTarget(this.records.held.get(one.ref.id)!.entry) })));
  }

  /** Revalidate the known identity before deciding to discard its old projection. */
  async refreshReads(snapshots: readonly MemoryReadSnapshot[], signal?: AbortSignal): Promise<readonly MemoryReadSnapshot[]> {
    this.access.assertAvailable();
    checkMemoryCancellation(signal);
    const requests = snapshots.map(({ target, readMode }) => ({ action: "read" as const, target, readMode }));
    // Which snapshot each request speaks for: the snapshot itself first, then its live successor.
    const owners = snapshots.map((_, at) => at);
    const stale = new Set<number>(), unchanged = new Map<number, { id: string; version: number }>();
    for (const [at, snapshot] of snapshots.entries()) {
      checkMemoryCancellation(signal);
      const { target, readMode } = snapshot;
      const { held: found } = await this.records.readScoped(target.ref as ExactRef<"memory">, target, signal === undefined ? {} : { signal });
      // The original identity remains available for permission checks after purge.
      // A live successor also presents its own actual classification to the grant.
      if (found !== undefined && !found.entry.tombstoned) {
        requests.push({ action: "read", target: memoryAccessTarget(found.entry), readMode });
        owners.push(at);
      }
      if (found === undefined || found.entry.tombstoned || found.entry.version !== target.version
        || found.entry.status !== "active") stale.add(at);
      else unchanged.set(at, { id: target.ref.id, version: target.version });
    }
    // A user's newly narrowed read preference retires that memory from the running Run; it does not fail the Run.
    for (const at of await this.access.checkRetainedReads(requests)) { stale.add(owners[at]!); unchanged.delete(owners[at]!); }
    checkMemoryCancellation(signal);
    this.records.assertCurrent([...unchanged.values()]);
    return Object.freeze(snapshots.filter((_, at) => stale.has(at)));
  }

  async getMany(refs: readonly ExactRef<"memory">[], options: MemoryReadOptions & MemoryHistoryOptions = {}): Promise<readonly MemoryRecord[]> {
    this.access.assertAvailable();
    const { found, readMode, grant, current } = await readReferences(this.records, this.access, refs, options, "formal");
    const entries = found.map(one => one.entry).filter(isFormal);
    await this.access.checkMany(entries.map(entry => this.request(entry, readMode)), grant);
    current();
    this.records.assertCurrent(entries.map((entry) => ({ id: entry.ref.id, version: entry.version })));
    return Object.freeze(entries);
  }

  /** One App decision for the scopes, then each stored entry once; SDK rules drop a refused entry alone. */
  private async readScopes(scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[], readMode: MemoryReadMode,
    signal?: AbortSignal, onBehalfOfWrite = false, withCandidates = false, given?: MemoryGrant): Promise<readonly MemoryRecord[]> {
    const grant = given ?? await this.access.authorize({ operation: this.access.readAction, scopes });
    checkMemoryCancellation(signal);
    const entries: MemoryRecord[] = [];
    const live = withCandidates ? (entry: MemoryRecord) => !entry.tombstoned : isFormal;
    for (const scope of scopes) {
      const batches = await this.records.captureList(scope);
      if (batches !== undefined) {
        for (const batch of batches) for (const { entry } of batch.held.values()) if (live(entry)) entries.push(entry);
      }
      else {
        await this.records.hydrate([scope]);
        for (const entry of this.records.recordsFor(scope.scope, scope.owner)) if (live(entry)) entries.push(entry);
      }
      checkMemoryCancellation(signal);
    }
    const allowed = await this.access.checkEach(entries.map((entry) => ({ ...this.request(entry, readMode), ...(onBehalfOfWrite ? { onBehalfOfWrite } : {}) })), grant);
    checkMemoryCancellation(signal);
    const selected = entries.filter((_, at) => allowed[at] !== undefined);
    this.records.assertCurrent(selected.map(entry => ({ id: entry.ref.id, version: entry.version })));
    return Object.freeze(selected);
  }

  async list(query: { readonly scope: MemoryScope; readonly owner: string } & MemoryReadOptions): Promise<readonly MemoryRecord[]> {
    this.access.assertAvailable();
    if (query.readMode === "resident") throw createPrologueError("MEMORY_NOT_ACCEPTED", "Resident reads require explicit memory references.");
    return this.readScopes([{ scope: query.scope, owner: query.owner }], query.readMode ?? "task");
  }

  async listScopes(query: MemoryListScopesInput): Promise<readonly MemoryRecord[]> {
    this.access.assertAvailable();
    const fixed = readMemoryInput(query, this.access.contentLimits, { signal: true, scanSecrets: false }) as {
      readonly scopes?: unknown; readonly signal?: AbortSignal; readonly readMode?: MemoryReadMode;
    } & Readonly<Record<string, unknown>>;
    const { signal, readMode = "task" } = fixed;
    if (!Array.isArray(fixed.scopes) || !["task", "explicit", "resident"].includes(readMode)
      || Object.keys(fixed).some(key => !["scopes", "signal", "readMode"].includes(key)))
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory collection read needs explicit scopes and a valid read mode.");
    if (readMode === "resident") throw createPrologueError("MEMORY_NOT_ACCEPTED", "Resident reads require explicit memory references.");
    const scopes = [...new Map((fixed.scopes as readonly unknown[]).map(one => {
      if (one === null || typeof one !== "object" || !["user", "app", "character", "project", "session"].includes(String((one as { scope?: unknown }).scope))
        || typeof (one as { owner?: unknown }).owner !== "string" || !(one as { owner: string }).owner.trim()
        || Object.keys(one).some(key => !["scope", "owner"].includes(key)))
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory collection scope is invalid.");
      const scope = one as { readonly scope: MemoryScope; readonly owner: string };
      return [JSON.stringify([scope.scope, scope.owner]), scope] as const;
    })).values()];
    checkMemoryCancellation(signal);
    if (scopes.length === 0) return Object.freeze([]);
    return this.readScopes(scopes, readMode, signal);
  }

  async previewScope({ scope, owner }: { readonly scope: MemoryScope; readonly owner: string }, grant?: MemoryGrant, signal?: AbortSignal): Promise<ScopePreview> {
    this.access.assertManagement();
    // A deletion preview is the first step of a scope removal: read restrictions never hide what it will remove, and it
    // covers pending candidates too, so clearing a scope leaves nothing behind.
    const entries = await this.readScopes([{ scope, owner }], "task", signal, true, true, grant);
    /*
     * 指纹认的是**这一刻范围里有哪几条**。
     *
     * 只数条数不够：删掉一条又写进一条，数目一样而内容换了人。
     */
    const batch = fingerprintText(
      entries.map((one) => `${one.ref.id}:${one.version}`).join("|"),
    );
    return {
      scope,
      owner,
      count: entries.length,
      // **不给正文**：预览是给人扫一眼「我要删的是哪一批」。
      entries: Object.freeze(entries.map((one) => ({ ref: one.ref, origin: one.origin, version: one.version }))),
      fingerprint: batch,
    };
  }
  recall(query: RecallQuery) { return new MemoryRecall(this.records, this.access).recall(query); }

  toContextItems(result: MemoryContextSelection, budgetChars: number): Promise<readonly MemoryContextItem[]> {
    return this.contextItems(result.hits.map(({ entry }) => ({ ref: entry.ref, version: entry.version, readMode: result.readMode ?? "task" })), budgetChars);
  }

  /** One payload allowance for all sources, retaining each entry's read intent. */
  async contextItems(requests: readonly { readonly ref: ExactRef<"memory">; readonly version: number; readonly readMode: MemoryReadMode }[], budgetChars: number): Promise<readonly MemoryContextItem[]> {
    this.access.assertAvailable();
    if (!Number.isSafeInteger(budgetChars) || budgetChars < 0) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory context budget must be a nonnegative integer.");
    const currentEntries = new Map<string, { entry: MemoryRecord; readMode: MemoryReadMode; version: number }>();
    for (const request of requests) {
      const previous = currentEntries.get(request.ref.id);
      if (previous !== undefined) {
        if (previous.version !== request.version) throw createPrologueError("STORAGE_CONFLICT", "That recalled memory changed before use.");
        continue;
      }
      const [current] = await this.current([request.ref]);
      if (current === undefined) throw createPrologueError("STORAGE_CONFLICT", "That recalled memory changed before use.");
      currentEntries.set(current.ref.id, { entry: current, readMode: request.readMode, version: request.version });
    }
    const candidates = [...currentEntries.values()];
    // Permission first, so a refused caller never learns that an entry changed.
    const policies = await this.access.checkMany(candidates.map(({ entry, readMode }) => this.request(entry, readMode, "read")));
    if (candidates.some(({ entry, version }) => entry.version !== version)) throw createPrologueError("STORAGE_CONFLICT", "That recalled memory changed before use.");
    let maxItems = candidates.length;
    let budgetTokens: number | undefined;
    for (const policy of policies) {
      budgetChars = Math.min(budgetChars, policy?.budgets.maxChars ?? budgetChars);
      if (policy?.budgets.budgetTokens !== undefined) budgetTokens = Math.min(budgetTokens ?? policy.budgets.budgetTokens, policy.budgets.budgetTokens);
      maxItems = Math.min(maxItems, policy?.budgets.maxItems ?? maxItems);
    }
    const out: MemoryContextItem[] = [];
    let used = 0;
    for (const { entry } of candidates) {
      if (out.length >= maxItems) break;
      if (used + entry.text.length > budgetChars) continue;
      used += entry.text.length;
      out.push({ ref: entry.ref, version: entry.version, text: entry.text, origin: entry.origin, ...(budgetTokens === undefined ? {} : { budgetTokens }) });
    }
    this.records.assertCurrent(out.map((item) => ({ id: item.ref.id, version: item.version })));
    return Object.freeze(out);
  }
}
