import { createPrologueError,isPrologueError,stableStringify,type ExactRef } from "../../kernel/core/index.js";
import {
MEMORY_ROW_SHAPE, MEMORY_REGISTRY_VERSION, memoryRegistryScope,
checkMemoryCancellation,
decodeMemoryRow,encodeMemoryOwner,
restoreMemoryEntry,serializeMemoryEntry,freezeMemoryValue,
type MemoryDeletedIdentity,
type MemoryBusinessKey,type MemoryEntry,type MemoryInput,
type MemoryRecordCondition,
type MemoryScope,type StoredMemory
} from "./memory-record.js";
import { assertStorageSegment } from "../../host/core/index.js";
import { registryRecordId } from "../../runtime/core/index.js";
import type { MemoryStoreInput } from "./memory.js";
import { legacyMemoryRow } from "./legacy-memory.js";
import { DEFAULT_MEMORY_READ_CACHE, MemoryReadCache, type MemoryObservationPair } from "./memory-observations.js";

export interface Held {
  observation?: MemoryObservationPair;
  readonly entry: MemoryEntry;
  readonly deletedIdentity?: MemoryDeletedIdentity;
  readonly at?: number;
  readonly lastOperation?: StoredMemory["lastOperation"];
}


/** The only record cache and write queue; persistence always remains authoritative. */
export class MemoryRecords {
  constructor(readonly input: MemoryStoreInput) {
    this.readCache = new MemoryReadCache(this.held, this.creations, input.readCache?.maxBytes ?? DEFAULT_MEMORY_READ_CACHE.maxBytes);
  }
  readonly readCache: MemoryReadCache;
  readonly held = new Map<string, Held>();
  setHeld(id: string, held: Held): Held {
    const previous = this.held.get(id);
    const facts = { entry: held.entry, at: held.at, deletedIdentity: held.deletedIdentity, lastOperation: held.lastOperation };
    if (previous !== undefined && stableStringify(facts) === stableStringify({ entry: previous.entry, at: previous.at,
      deletedIdentity: previous.deletedIdentity, lastOperation: previous.lastOperation })) {
      this.readCache.current(previous);
      return previous;
    }
    if (previous !== undefined) this.readCache.clear(previous);
    // Every writer, including reconciliation and delayed acknowledgements, installs immutable facts.
    const frozen = freezeMemoryValue(facts);
    const next: Held = { entry: frozen.entry, ...(frozen.at === undefined ? {} : { at: frozen.at }),
      ...(frozen.deletedIdentity === undefined ? {} : { deletedIdentity: frozen.deletedIdentity }),
      ...(frozen.lastOperation === undefined ? {} : { lastOperation: frozen.lastOperation }) };
    this.held.set(id, next);
    return next;
  }
  forgetHeld(id: string): void {
    const previous = this.held.get(id);
    if (previous !== undefined) this.readCache.clear(previous);
    this.held.delete(id);
  }
  readonly creations = new Map<string, string | undefined>();
  private creationWrites = Promise.resolve();
  enqueueCreation = <T>(work: () => Promise<T>): Promise<T> => {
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

  /** Preserve valid legacy addresses; shorten only the repeated operation identity. */
  appendCreationId = async (scope: MemoryScope, owner: string, key: string, candidateId?: string): Promise<string> => {
    const encoded = encodeMemoryOwner(owner), legacy = candidateId ?? `once.${scope}.${encoded.length}.${encoded}.${encodeMemoryOwner(key)}`;
    const storageId = (id: string): string => registryRecordId(this.scopeOf(scope, owner), id, this.ROW_VERSION);
    try { assertStorageSegment(storageId(legacy), "id"); return legacy; }
    catch (error) { if (!isPrologueError(error) || error.code !== "STORAGE_KEY_INVALID") throw error; }
    const tuple = stableStringify(["memory-append-create", 1, scope, owner, key]);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tuple)));
    const id = `once1.${btoa(String.fromCharCode(...digest)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
    assertStorageSegment(storageId(id), "id");
    return id;
  };

  save = async (entry: MemoryEntry, condition: MemoryRecordCondition): Promise<number | undefined> => {
    if (this.input.store === undefined) { const current = await condition.beforeCommit?.(); current?.(); checkMemoryCancellation(condition.signal); return undefined; }
    const receipt = await this.input.store.put({
      scope: this.scopeOf(entry.scope, entry.owner), id: entry.ref.id, version: this.ROW_VERSION, shape: this.SHAPE,
      expectedAt: condition.expectedAt,
      ...(condition.signal === undefined ? {} : { signal: condition.signal }),
      value: serializeMemoryEntry(entry, condition),
      ...(condition.beforeCommit === undefined ? {} : { beforeCommit: condition.beforeCommit }),
    });
    return receipt.at;
  };

  assertCurrent = (entries: readonly { readonly id: string; readonly version: number }[]): void => {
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

  restore = (row: StoredMemory, at: number): MemoryEntry => {
    this.assertRestorable(row, at);
    const entry = restoreMemoryEntry(row);
    if (row.creationInput !== undefined) this.creations.set(row.id, row.creationInput);
    else this.creations.delete(row.id);
    return this.setHeld(row.id, { entry, at, ...(row.deletedIdentity === undefined ? {} : { deletedIdentity: row.deletedIdentity }),
      ...(row.lastOperation === undefined ? {} : { lastOperation: row.lastOperation }) }).entry;
  };

  existingCreation = async (id: string, request: MemoryInput, creationInput: string): Promise<MemoryEntry | undefined> => {
    if (this.creations.has(id) && this.creations.get(id) === undefined) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory creation key was purged and cannot be reused.");
    }
    const persisted = await this.input.store?.get(this.scopeOf(request.scope, request.owner), id, this.ROW_VERSION);
    const entry = this.input.store === undefined ? this.held.get(id)?.entry : persisted === undefined ? undefined
      : this.restore(await decodeMemoryRow(persisted, { ...request, id }), persisted.at);
    if (entry === undefined) return undefined;
    if (entry.tombstoned || this.creations.get(id) !== creationInput) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "This memory creation key belongs to different input or a removed record.");
    }
    return entry;
  };

  /** Explicit scoped reads share the same canonical cache and known-absence projection. */
  readScoped = async (ref: ExactRef<"memory">, identity: { readonly scope: MemoryScope; readonly owner: string },
    options: { readonly signal?: AbortSignal; readonly deleting?: true } = {}) => {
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
      if (known !== undefined) { this.forgetHeld(id); this.creations.set(id, undefined); }
      return { held: undefined, cost: read.cost };
    }
    if (options.deleting) {
      const decoded = await legacyMemoryRow(read.row, { scope, owner, id });
      if (decoded.needsReconcile) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That legacy memory must be reconciled before deletion.");
      this.restore(decoded.value, read.row.at);
    } else {
      const decoded = await decodeMemoryRow(read.row, { scope, owner, id });
      checkMemoryCancellation(signal);
      this.restore(decoded, read.row.at);
    }
    return { held: this.held.get(id), cost: read.cost };
  };

  reread = async (ref: ExactRef<"memory">, deleting = false, signal?: AbortSignal): Promise<Held | undefined> => {
    const known = this.held.get(ref.id);
    if (known === undefined) return undefined;
    return (await this.readScoped(ref, known.entry, { ...(deleting ? { deleting: true } : {}), ...(signal === undefined ? {} : { signal }) })).held;
  };

    async hydrate(scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[], signal?: AbortSignal): Promise<void> {
      checkMemoryCancellation(signal);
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
      const rows: { value: StoredMemory; at: number }[] = [];
      for (const one of scopes) {
        const listed = await this.input.store.list(this.scopeOf(one.scope, one.owner));
        checkMemoryCancellation(signal);
        for (const row of listed) {
          const value = await decodeMemoryRow(row, one);
          checkMemoryCancellation(signal);
          rows.push({ value, at: row.at });
        }
      }
      // Validate the whole snapshot before installing it; a late list cannot
      // erase or downgrade a newer value already observed by this owner.
      for (const row of rows) this.assertRestorable(row.value, row.at);
      const returned = new Set(rows.map((row) => row.value.id));
      for (const one of scopes) for (const [id, previous] of before) {
        if (previous.entry.scope === one.scope && previous.entry.owner === one.owner
          && !returned.has(id) && this.held.get(id) === previous) {
          this.forgetHeld(id); this.creations.set(id, undefined);
        }
      }
      for (const row of rows) this.restore(row.value, row.at);
    }
  entriesFor = (scope: MemoryScope, owner: string): MemoryEntry[] =>
    [...this.held.values()]
      .map((entry) => entry.entry)
      .filter((entry) => entry.scope === scope && entry.owner === owner && !entry.tombstoned);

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
    const decoded = await decodeMemoryRow(row, { ...identity, id });
    check(decoded);
    this.restore(decoded, row.at);
    return this.held.get(id);
  };

}
