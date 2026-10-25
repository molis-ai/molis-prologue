import { createPrologueError, stableStringify } from "../../kernel/core/index.js";
import type { RegistryObservedRow, RegistryReadObservation } from "../../runtime/core/index.js";
import { checkMemoryCancellation, decodeMemoryRow, type MemoryScope, type StoredMemory } from "./memory-record.js";
import type { Held, MemoryRecords } from "./memory-storage.js";

export interface MemoryReadCacheConfig { readonly maxBytes: number }
export const DEFAULT_MEMORY_READ_CACHE: MemoryReadCacheConfig = Object.freeze({ maxBytes: 0 });
export interface MemoryObservationPair {
  readonly observation: RegistryReadObservation;
  readonly creationKnown: boolean;
  readonly creationInput: string | undefined;
}

/** Only retained ciphertext proofs are budgeted; canonical records and their order stay intact. */
export class MemoryReadCache {
  private bytes = 0;
  private closed = false;
  constructor(private readonly held: ReadonlyMap<string, Held>, private readonly creations: ReadonlyMap<string, string | undefined>, private readonly maxBytes: number) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0)
      throw createPrologueError("RUNTIME_OPTIONS_INVALID", "The memory read cache budget must be a nonnegative safe integer.");
  }
  clear(held: Held): void {
    const pair = held.observation;
    if (pair === undefined) return;
    delete held.observation;
    this.bytes -= pair.observation.retainedBytes;
    pair.observation.release();
  }
  current(held: Held): RegistryReadObservation | undefined {
    const pair = held.observation, id = held.entry.ref.id;
    if (pair === undefined) return undefined;
    if (pair.creationKnown !== this.creations.has(id) || pair.creationInput !== this.creations.get(id)) {
      this.clear(held); return undefined;
    }
    return pair.observation;
  }
  retain(held: Held, observation: RegistryReadObservation): void {
    this.clear(held);
    if (this.closed || held.entry.tombstoned || observation.retainedBytes > this.maxBytes || this.maxBytes === 0) { observation.release(); return; }
    held.observation = Object.freeze({ observation, creationKnown: this.creations.has(held.entry.ref.id), creationInput: this.creations.get(held.entry.ref.id) });
    this.bytes += observation.retainedBytes;
    for (const value of this.held.values()) {
      if (this.bytes <= this.maxBytes) break;
      this.clear(value);
    }
  }
  close(): void {
    this.closed = true;
    for (const held of this.held.values()) this.clear(held);
  }
}

export interface MemoryCanonical {
  readonly held: Held;
  readonly creationKnown: boolean;
  readonly creationInput: string | undefined;
}

/** Owns one current observation pass and transfers only validated proofs to the existing cache. */
export class MemoryObservedReads {
  private readonly adopted = new Map<Held, RegistryReadObservation>();
  constructor(private readonly records: MemoryRecords) {}
  release(): void {
    for (const [held, observation] of this.adopted) {
      if (held.observation?.observation === observation) this.records.readCache.clear(held);
      else observation.release();
    }
    this.adopted.clear();
  }
  capture(held: Held): MemoryCanonical {
    return { held, creationKnown: this.records.creations.has(held.entry.ref.id), creationInput: this.records.creations.get(held.entry.ref.id) };
  }
  assertCurrent(value: MemoryCanonical): void {
    const id = value.held.entry.ref.id;
    if (this.records.held.get(id) !== value.held || this.records.creations.has(id) !== value.creationKnown
      || this.records.creations.get(id) !== value.creationInput)
      throw createPrologueError("STORAGE_CONFLICT", "That canonical memory changed while it was being read.");
    this.records.assertRestorable({ id, version: value.held.entry.version }, value.held.at ?? 0);
  }
  async hydrate(scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[], seeds: ReadonlyMap<string, MemoryCanonical>, signal?: AbortSignal): Promise<ReadonlySet<Held>> {
    const reads = this.records.input.store?.readObservations;
    if (reads === undefined) { await this.records.hydrate(scopes, signal); checkMemoryCancellation(signal); return new Set(); }
    const before = new Map(this.records.held);
    const identities = new Map(scopes.map(one => [stableStringify(this.records.scopeOf(one.scope, one.owner)), one]));
    const previous = [...seeds.values()].flatMap(({ held }) => {
      const observation = this.records.readCache.current(held);
      return observation === undefined ? [] : [{ scope: this.records.scopeOf(held.entry.scope, held.entry.owner), id: held.entry.ref.id,
        version: this.records.ROW_VERSION, observation }];
    });
    checkMemoryCancellation(signal);
    const observed = await reads.list(scopes.map(one => this.records.scopeOf(one.scope, one.owner)), { previous, ...(signal === undefined ? {} : { signal }) });
    const installed = new Set<RegistryReadObservation>();
    try {
      checkMemoryCancellation(signal);
      const decoded: { result: RegistryObservedRow<unknown>; row?: StoredMemory; seed?: MemoryCanonical }[] = [];
      for (const result of observed.rows) {
        const identity = identities.get(stableStringify(result.scope));
        if (identity === undefined) throw createPrologueError("STORAGE_CONFLICT", "That memory observation belongs to another scope.");
        if (result.kind === "unchanged") {
          const seed = seeds.get(result.id);
          if (seed === undefined || seed.held.at !== result.at || seed.held.entry.scope !== identity.scope || seed.held.entry.owner !== identity.owner)
            throw createPrologueError("STORAGE_CONFLICT", "That memory observation has no matching canonical value.");
          this.assertCurrent(seed); decoded.push({ result, seed });
        } else {
          const row = await decodeMemoryRow(result.row, identity);
          checkMemoryCancellation(signal);
          decoded.push({ result, row });
        }
      }
      for (const one of decoded) {
        if (one.seed !== undefined) this.assertCurrent(one.seed);
        else this.records.assertRestorable(one.row!, one.result.kind === "current" ? one.result.row.at : one.result.at);
      }
      const returned = new Set(decoded.map(one => one.result.kind === "current" ? one.result.row.id : one.result.id));
      for (const one of scopes) for (const [id, held] of before) {
        if (held.entry.scope === one.scope && held.entry.owner === one.owner && !returned.has(id) && this.records.held.get(id) === held) {
          this.records.forgetHeld(id); this.records.creations.set(id, undefined);
        }
      }
      const unchanged = new Set<Held>();
      for (const one of decoded) {
        const id = one.result.kind === "current" ? one.result.row.id : one.result.id;
        if (one.row !== undefined && one.result.kind === "current") this.records.restore(one.row, one.result.row.at);
        const held = this.records.held.get(id)!;
        if (one.seed !== undefined) unchanged.add(held);
        this.records.readCache.retain(held, one.result.observation); installed.add(one.result.observation);
        this.adopted.set(held, one.result.observation);
      }
      return unchanged;
    } finally {
      for (const result of observed.rows) if (!installed.has(result.observation)) result.observation.release();
    }
  }
}
