import { createPrologueError,isPrologueError,stableStringify,type ExactRef } from "../../kernel/core/index.js";
import {
MEMORY_ROW_SHAPE, MEMORY_REGISTRY_VERSION, memoryRegistryScope,
checkMemoryCancellation,
decodeMemoryRow,encodeMemoryOwner,isBadMemoryRow,
freezeMemoryValue,restoreMemoryRecord,serializeMemoryRecord,
type MemoryDeletedIdentity,
type MemoryBusinessKey,type MemoryRecord,type MemoryInput,
type MemoryRecordCondition,type MemoryRevision,
type MemoryScope,type StoredMemory
} from "./memory-record.js";
import { assertStorageSegment } from "../../host/core/index.js";
import { registryRecordId, type RegistryObservation } from "../../runtime/core/index.js";
import type { MemoryStoreInput } from "./memory.js";

export interface Held {
  entry: MemoryRecord;
  deletedIdentity?: MemoryDeletedIdentity;
  at?: number;
  lastOperation?: StoredMemory["lastOperation"];
  revisions?: readonly MemoryRevision[];
  prunedThroughVersion?: number;
  note?: string;
}

/** Preserve valid legacy addresses; shorten only the repeated operation identity. */
export async function appendCreationId(scope: MemoryScope, owner: string, key: string): Promise<string> {
  const encoded = encodeMemoryOwner(owner), legacy = `once.${scope}.${encoded.length}.${encoded}.${encodeMemoryOwner(key)}`;
  const storageId = (id: string): string => registryRecordId(memoryRegistryScope(scope, owner), id, MEMORY_REGISTRY_VERSION);
  try { assertStorageSegment(storageId(legacy), "id"); return legacy; }
  catch (error) { if (!isPrologueError(error) || error.code !== "STORAGE_KEY_INVALID") throw error; }
  const tuple = stableStringify(["memory-append-create", 1, scope, owner, key]);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tuple)));
  const id = `once1.${btoa(String.fromCharCode(...digest)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
  assertStorageSegment(storageId(id), "id");
  return id;
}

/** The only record cache and write queue; persistence always remains authoritative. */
export class MemoryRecords {
  constructor(readonly input: MemoryStoreInput) {}
  readonly held = new Map<string, Held>();
  /**
   * Ids whose current stored row this writer cannot read. Range reads never serve their old cached body;
   * a named read re-reads the row and reports the error. A later readable row clears the mark.
   */
  readonly unreadable = new Set<string>();
  /** Empty opaque tokens do not retain Host bytes or any additional canonical object. */
  private readonly authentication = new WeakMap<Held, object>();
  readonly creations = new Map<string, string | undefined>();
  private creationWrites = Promise.resolve();
  enqueueWrite = <T>(work: () => Promise<T>): Promise<T> => {
    const run = this.creationWrites.then(work, work);
    this.creationWrites = run.then(() => undefined, () => undefined);
    return run;
  };
  /** 这一版代码认的行形状。 */
  private readonly SHAPE = MEMORY_ROW_SHAPE;
  clock = async (): Promise<number> => {
    const at = this.input.now === undefined ? 0 : await this.input.now();
    return at;
  };

  scopeOf = memoryRegistryScope;

  /**
   * 落盘那一行的版本号。**恒等于 1。**
   *
   * 存储那一层的「版本」是**形状指纹**：一个 id 的每个版本是一条独立
   * 的记录，正是为了让一次冻住的引用永远指向同一份东西。记忆的
   * `version` 不是那个意思——它是改了几次。拿它当存储版本的话，改一
   * 次就多一条记录，而真删只删得掉最后那一条：前面几版的正文全留在
   * 盘上，人以为自己删干净了。
   */
  readonly ROW_VERSION = MEMORY_REGISTRY_VERSION;

  appendCreationId = appendCreationId;

  save = async (entry: MemoryRecord, condition: MemoryRecordCondition): Promise<number | undefined> => {
    if (this.input.store === undefined) { const current = await condition.beforeCommit?.(); current?.(); checkMemoryCancellation(condition.signal); return undefined; }
    const receipt = await this.input.store.put({
      scope: this.scopeOf(entry.scope, entry.owner), id: entry.ref.id, version: this.ROW_VERSION, shape: this.SHAPE,
      expectedAt: condition.expectedAt,
      ...(condition.signal === undefined ? {} : { signal: condition.signal }),
      value: serializeMemoryRecord(entry, condition),
      ...(condition.beforeCommit === undefined ? {} : { beforeCommit: condition.beforeCommit }),
    });
    return receipt.at;
  };

  /**
   * Several records in one all-or-nothing Host commit, each CAS on its own observed storage version, behind one fence.
   * A stale row, a refused fence or a cancellation writes none of them.
   */
  saveAll = async (rows: readonly { readonly entry: MemoryRecord; readonly condition: MemoryRecordCondition }[],
    beforeCommit: () => Promise<void | (() => void)>, signal?: AbortSignal): Promise<readonly (number | undefined)[]> => {
    const store = this.input.store;
    if (store === undefined) { const current = await beforeCommit(); current?.(); checkMemoryCancellation(signal); return rows.map(() => undefined); }
    if (store.putBatch === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "This memory store cannot commit several records atomically.");
    const receipts = await store.putBatch(rows.map(({ entry, condition }) => ({
      scope: this.scopeOf(entry.scope, entry.owner), id: entry.ref.id, version: this.ROW_VERSION, shape: this.SHAPE,
      value: serializeMemoryRecord(entry, condition), expectedAt: condition.expectedAt,
    })), { beforeCommit, ...(signal === undefined ? {} : { signal }) });
    return receipts.map((receipt) => receipt.at);
  };

  assertCurrent = (entries: readonly { readonly id: string; readonly version: number }[]): void => {
    this.input.store?.assertReadable?.();
    for (const one of entries) {
      const current = this.held.get(one.id)?.entry;
      if (current === undefined || current.tombstoned || current.version !== one.version) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory changed before use.");
      }
    }
  };

  assertRestorable = (row: Pick<StoredMemory, "id" | "version">, at: number): void => {
    const current = this.held.get(row.id);
    if ((current !== undefined && ((current.at ?? 0) > at || current.entry.version > row.version))
      || (this.creations.has(row.id) && this.creations.get(row.id) === undefined)) {
      throw createPrologueError("STORAGE_CONFLICT", "That memory changed while its persisted value was being read.");
    }
  };

  restore = (row: StoredMemory, at: number, expected?: { readonly held: Held | undefined }): MemoryRecord => {
    this.assertRestorable(row, at);
    const entry = restoreMemoryRecord(row);
    const current = this.held.get(row.id);
    // The same storage version is the same row: keep the existing canonical owner rather than
    // invalidating another read merely by allocating an equivalent Held.
    if (current !== undefined && current.at === at) { this.unreadable.delete(row.id); return current.entry; }
    if (expected !== undefined && current !== expected.held)
      throw createPrologueError("STORAGE_CONFLICT", "That memory changed while its persisted value was being read.");
    this.held.set(row.id, {
      entry, at,
      ...(row.deletedIdentity === undefined ? {} : { deletedIdentity: row.deletedIdentity }),
      ...(row.lastOperation === undefined ? {} : { lastOperation: row.lastOperation }),
      ...(row.revisions === undefined ? {} : { revisions: freezeMemoryValue(row.revisions) }),
      ...(row.prunedThroughVersion === undefined ? {} : { prunedThroughVersion: row.prunedThroughVersion }),
      ...(row.note === undefined ? {} : { note: row.note }),
    });
    if (row.creationInput !== undefined) this.creations.set(row.id, row.creationInput);
    else this.creations.delete(row.id);
    this.unreadable.delete(row.id);
    return entry;
  };

  existingCreation = async (id: string, request: MemoryInput, creationInput: string): Promise<MemoryRecord | undefined> => {
    if (this.creations.has(id) && this.creations.get(id) === undefined) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory creation key was purged and cannot be reused.");
    }
    const persisted = await this.input.store?.get(this.scopeOf(request.scope, request.owner), id, this.ROW_VERSION);
    const entry = this.input.store === undefined ? this.held.get(id)?.entry : persisted === undefined ? undefined
      : this.restore(decodeMemoryRow(persisted, { ...request, id }), persisted.at);
    if (entry === undefined) return undefined;
    if (entry.tombstoned || this.creations.get(id) !== creationInput) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "This memory creation key belongs to different input or a removed record.");
    }
    return entry;
  };

  /** Explicit scoped reads share the same canonical cache and known-absence projection. */
  readScoped = async (ref: ExactRef<"memory">, identity: { readonly scope: MemoryScope; readonly owner: string },
    options: { readonly signal?: AbortSignal } = {}) => {
    const { id } = ref, { scope, owner } = identity, { signal } = options;
    const known = this.held.get(id), store = this.input.store;
    if (known !== undefined && (known.entry.scope !== scope || known.entry.owner !== owner)) {
      throw createPrologueError("MEMORY_SCOPE_DENIED", "That memory is outside this scope.");
    }
    if (store === undefined) return { held: known, cost: undefined };
    checkMemoryCancellation(signal);
    const read = store.read === undefined
      ? { row: await store.get(this.scopeOf(scope, owner), id, this.ROW_VERSION), cost: undefined }
      : await store.read(this.scopeOf(scope, owner), id, this.ROW_VERSION, signal === undefined ? {} : { signal });
    checkMemoryCancellation(signal);
    if (read.row === undefined) {
      const current = this.held.get(id);
      if (current !== undefined && current !== known) throw createPrologueError("STORAGE_CONFLICT", "That memory changed while its persisted value was being read.");
      // Only a previously observed identity establishes a cleared record. A
      // partial page or an arbitrary missing reference must not create one.
      if (known !== undefined) { this.held.delete(id); this.creations.set(id, undefined); }
      return { held: undefined, cost: read.cost };
    }
    let value: StoredMemory;
    try { value = decodeMemoryRow(read.row, { scope, owner, id }); }
    catch (error) { if (isBadMemoryRow(error)) this.unreadable.add(id); throw error; }
    this.restore(value, read.row.at);
    return { held: this.held.get(id), cost: read.cost };
  };

  reread = async (ref: ExactRef<"memory">): Promise<Held | undefined> => {
    this.input.store?.assertReadable?.();
    const known = this.held.get(ref.id);
    if (known === undefined) return undefined;
    return (await this.readScoped(ref, known.entry)).held;
  };

    async hydrate(scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[]): Promise<void> {
      if (this.input.store === undefined) {
        return;
      }
      /*
       * **落盘那份是真相。** 不读回来，这张表只剩这个进程里发生过的。
       *
       * 按范围读：一次读全部就等于把所有人的记忆都装进内存，而这
       * 一册的第一条规矩就是「同一主人下互不串」。
       */
      const before = new Map(this.held);
      const rows: { value: StoredMemory; at: number }[] = [], unreadable = new Set<string>();
      for (const one of scopes) {
        for (const row of await this.input.store.list(this.scopeOf(one.scope, one.owner))) {
          // One unreadable row is skipped (never served from an older cached body); it never fails the rest of the scope.
          try { rows.push({ value: decodeMemoryRow(row, one), at: row.at }); }
          catch (error) { if (!isBadMemoryRow(error)) throw error; unreadable.add(row.id); }
        }
      }
      // Validate the whole snapshot before installing it; a late list cannot
      // erase or downgrade a newer value already observed by this owner.
      for (const row of rows) this.assertRestorable(row.value, row.at);
      const returned = new Set(rows.map((row) => row.value.id));
      for (const one of scopes) for (const [id, previous] of before) {
        if (previous.entry.scope === one.scope && previous.entry.owner === one.owner
          && !returned.has(id) && !unreadable.has(id) && this.held.get(id) === previous) {
          this.held.delete(id); this.creations.set(id, undefined);
        }
      }
      for (const row of rows) this.restore(row.value, row.at);
      for (const id of unreadable) this.unreadable.add(id);
    }
  /** Consume current fixed rows through the same decoder/cache owner; no discovery happens here. */
  observation = async (source: RegistryObservation<unknown>, identity: { readonly scope: MemoryScope; readonly owner: string },
    known = new Map(this.held),
    submitted: ReadonlyMap<Held, object> = new Map()) => {
    const decoded = new Map<string, Held>(), unreadable = new Set<string>();
    const observedIds = new Set(source.ids);
    const items = source.authenticated ?? source.rows.map(row => ({ id: row.id, at: row.at, row, proof: undefined }));
    const authenticatedCurrent = (item: typeof items[number]): Held | undefined => {
      const current = this.held.get(item.id);
      return item.proof !== undefined && current !== undefined
        && (submitted.get(current) === item.proof || this.authentication.get(current) === item.proof)
        && current.at === item.at && current.entry.scope === identity.scope && current.entry.owner === identity.owner ? current : undefined;
    };
    for (const item of items) {
      const { row } = item;
      const prior = authenticatedCurrent(item);
      if (row === undefined && prior === undefined)
        throw createPrologueError("STORAGE_CONFLICT", "That memory's authenticated canonical value changed during the read.");
      if (prior !== undefined && this.held.get(item.id) === prior) {
        this.assertRestorable({ id: item.id, version: prior.entry.version }, item.at); decoded.set(item.id, prior);
      } else {
        if (row === undefined) throw createPrologueError("HOST_RESPONSE_INVALID", "That memory read has neither a canonical proof nor a body.");
        if (row.id !== item.id) throw createPrologueError("HOST_RESPONSE_INVALID", "That memory row identity did not match its observed item.");
        const before = known.get(row.id);
        let value: StoredMemory;
        // One unreadable row is skipped (never served from an older cached body); it never fails the rest of the list.
        try { value = decodeMemoryRow(row, { ...identity, id: row.id }); }
        catch (error) { if (!isBadMemoryRow(error)) throw error; unreadable.add(row.id); this.unreadable.add(row.id); continue; }
        const concurrent = authenticatedCurrent(item);
        if (concurrent !== undefined) {
          this.assertRestorable({ id: item.id, version: concurrent.entry.version }, item.at); decoded.set(item.id, concurrent);
        } else {
          // An unsupported/disabled/oversize proof retains the original cold
          // restore, including its version, storage-at and deletion-sentinel checks.
          this.restore(value, row.at, item.proof === undefined ? undefined : { held: before });
          const restored = this.held.get(row.id);
          if (restored === undefined) throw createPrologueError("STORAGE_CONFLICT", "That memory changed while its persisted value was being restored.");
          decoded.set(row.id, restored);
        }
      }
      const resolved = decoded.get(item.id);
      if (item.proof !== undefined && resolved !== undefined) this.authentication.set(resolved, item.proof);
    }
    for (const [id, held] of known) {
      if (held.entry.scope !== identity.scope || held.entry.owner !== identity.owner) continue;
      const address = registryRecordId(this.scopeOf(identity.scope, identity.owner), id, this.ROW_VERSION);
      if (observedIds.has(address) && !decoded.has(id) && !unreadable.has(id)) {
        if (this.held.get(id) !== held) throw createPrologueError("STORAGE_CONFLICT", "That memory changed while its persisted value was being read.");
        this.held.delete(id); this.creations.set(id, undefined);
      }
    }
    return { held: decoded, unreadable, cost: source.cost, source };
  };

  async captureList(identity: { readonly scope: MemoryScope; readonly owner: string }) {
    const reader = this.input.store?.observations?.(this.scopeOf(identity.scope, identity.owner));
    if (reader === undefined) return undefined;
    const before = new Map(this.held), reuse = new Map<string, object>(), submitted = new Map<Held, object>();
    for (const [id, held] of before) {
      const proof = this.authentication.get(held);
      if (proof !== undefined && held.entry.scope === identity.scope && held.entry.owner === identity.owner) {
        reuse.set(registryRecordId(this.scopeOf(identity.scope, identity.owner), id, this.ROW_VERSION), proof);
        submitted.set(held, proof);
      }
    }
    const pages = await reader.list(reuse);
    const batches = [];
    for (const page of pages) batches.push(await this.observation(page, identity, before, submitted));
    const returned = new Set(batches.flatMap(batch => [...batch.held.keys(), ...batch.unreadable]));
    for (const [id, held] of before) if (held.entry.scope === identity.scope && held.entry.owner === identity.owner
      && !returned.has(id) && this.held.get(id) === held) { this.held.delete(id); this.creations.set(id, undefined); }
    return batches;
  }

  /** Live records of one scope, candidates included; callers pick the statuses they serve. */
  recordsFor = (scope: MemoryScope, owner: string): MemoryRecord[] =>
    [...this.held.values()]
      .map((entry) => entry.entry)
      .filter((entry) => entry.scope === scope && entry.owner === owner && !entry.tombstoned && !this.unreadable.has(entry.ref.id));

  /** A key supplies its scope before hydration; the canonical row remains authoritative. */
  readIdentity = async (id: string, identity: { readonly scope: MemoryScope; readonly owner: string; readonly namespace?: string | undefined; readonly key: MemoryBusinessKey }): Promise<Held | undefined> => {
    const check = (entry: Pick<StoredMemory, "scope" | "owner" | "key" | "meta" | "tombstoned" | "deletedIdentity">): void => {
      const namespace = entry.tombstoned ? entry.deletedIdentity?.namespace : entry.meta?.namespace;
      if (entry.scope !== identity.scope || entry.owner !== identity.owner || namespace !== identity.namespace
        || stableStringify(entry.key) !== stableStringify(identity.key)) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "That row belongs to a different complete business identity.");
      }
    };
    if (this.held.has(id)) {
      const found = await this.reread(this.held.get(id)!.entry.ref);
      if (found !== undefined) check({ ...found.entry, ...(found.deletedIdentity === undefined ? {} : { deletedIdentity: found.deletedIdentity }) });
      return found;
    }
    if (this.input.store === undefined) return undefined;
    const row = await this.input.store.get(this.scopeOf(identity.scope, identity.owner), id, this.ROW_VERSION);
    if (row === undefined) return undefined;
    const decoded = decodeMemoryRow(row, { ...identity, id });
    check(decoded);
    this.restore(decoded, row.at);
    return this.held.get(id);
  };

}
