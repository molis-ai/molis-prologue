import { createDecipheriv } from "node:crypto";
import { createPrologueError } from "../../kernel/core/index.js";
import { assertStorageSegment, type StorageObservation, type StorageObservationReader, type StorageRecord } from "../core/storage-contract.js";
import { DAMAGED, tryDecodeEnvelope, type NodeRecords, type StoredEnvelope } from "./node-records.js";

export interface NodeObservationCacheOptions {
  readonly maxEntries: number;
  /** Budget of retained complete serialized envelopes, not an estimate of JS heap usage. */
  readonly maxBytes: number;
}
export const DEFAULT_OBSERVATION_CACHE: NodeObservationCacheOptions = { maxEntries: 1024, maxBytes: 16 * 1024 * 1024 };
interface AuthenticatedEnvelope {
  readonly bytes: Buffer; readonly envelope: StoredEnvelope; readonly key: Buffer; readonly proof: object;
}

/** The public projection is shared; it never carries the internal envelope or a path. */
export function toStorageRecord(kind: string, id: string, envelope: StoredEnvelope): StorageRecord {
  return {
    kind, id, version: envelope.version, updatedAtMs: envelope.updatedAtMs,
    metadata: envelope.metadata, hasSecureBody: envelope.secure !== undefined, tombstoned: envelope.tombstoned,
  };
}

/** Canonical AEAD AAD binding each encrypted body to its `(kind, id, version)` tuple (V-P0-04). */
export function storageRecordAad(kind: string, id: string, version: number): Buffer {
  return Buffer.from(`prologue-record-v1\0${kind}\0${id}\0${version}`, "utf8");
}

/** Authenticate with the same AEAD while wiping all temporary plaintext buffers. */
export function decryptStoredBody(
  secure: NonNullable<StoredEnvelope["secure"]>,
  key: Buffer,
  kind: string,
  id: string,
  version: number,
): Uint8Array {
  let partial: Buffer | undefined, final: Buffer | undefined, plaintext: Buffer | undefined;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(secure.iv, "base64"));
    decipher.setAAD(storageRecordAad(kind, id, version));
    decipher.setAuthTag(Buffer.from(secure.tag, "base64"));
    partial = decipher.update(Buffer.from(secure.body, "base64"));
    final = decipher.final();
    plaintext = Buffer.concat([partial, final]);
    return new Uint8Array(plaintext);
  } finally {
    partial?.fill(0); final?.fill(0); plaintext?.fill(0);
  }
}

/**
 * A plain continuation: `~` + the last id of the previous page. Same-process trust needs no sealing (AGENTS §3.5.1).
 * The `~` cannot start an id or appear in the base64url of an older sealed cursor, so a cursor kept from before
 * this layout is refused cleanly instead of being read as an id.
 */
export function cursorAfter(cursor: string | undefined, prefix?: string): string | undefined {
  if (cursor === undefined) return undefined;
  if (!cursor.startsWith("~"))
    throw createPrologueError("STORAGE_KEY_INVALID", "This storage list cursor is from an earlier store layout or another source; start the listing again.");
  const id = assertStorageSegment(cursor.slice(1), "id");
  if (prefix !== undefined && !id.startsWith(prefix))
    throw createPrologueError("STORAGE_KEY_INVALID", "The storage list cursor does not belong to this prefix.");
  return id;
}

/** One Host's bounded authenticated-body evidence (LRU). Tokens never retain this table or its bytes. */
export class AuthenticatedEnvelopes {
  private readonly entries = new Map<string, AuthenticatedEnvelope>();
  private bytes = 0;
  constructor(readonly limits: NodeObservationCacheOptions) {
    if (![limits.maxEntries, limits.maxBytes].every(value => Number.isSafeInteger(value) && value >= 0))
      throw createPrologueError("STORAGE_KEY_INVALID", "Observation cache limits must be nonnegative safe integers.");
  }
  get enabled() { return this.limits.maxEntries > 0 && this.limits.maxBytes > 0; }
  clear(): void { this.entries.clear(); this.bytes = 0; }
  /** A write invalidates exactly the record it wrote; every other entry stays warm. */
  forget(kind: string, id: string): void {
    const address = `${kind}\0${id}`, held = this.entries.get(address);
    if (held !== undefined) { this.entries.delete(address); this.bytes -= held.bytes.byteLength; }
  }
  find(kind: string, id: string, bytes: Buffer | undefined, key: Buffer | undefined): AuthenticatedEnvelope | undefined {
    const address = `${kind}\0${id}`, held = this.entries.get(address);
    if (held === undefined) return undefined;
    if (bytes === undefined || held.key !== key || !held.bytes.equals(bytes)) {
      this.entries.delete(address); this.bytes -= held.bytes.byteLength; return undefined;
    }
    // Promote on hit (LRU): Map iteration order is insertion order.
    this.entries.delete(address); this.entries.set(address, held);
    return held;
  }
  retain(kind: string, id: string, held: AuthenticatedEnvelope): object | undefined {
    if (!this.enabled || held.bytes.byteLength > this.limits.maxBytes) return undefined;
    this.forget(kind, id);
    while (this.entries.size >= this.limits.maxEntries || this.bytes + held.bytes.byteLength > this.limits.maxBytes) {
      const first = this.entries.entries().next().value!;
      this.entries.delete(first[0]); this.bytes -= first[1].bytes.byteLength;
    }
    this.entries.set(`${kind}\0${id}`, held); this.bytes += held.bytes.byteLength;
    return held.proof;
  }
}

export interface ObservationSource {
  readonly records: NodeRecords;
  readonly cache: AuthenticatedEnvelopes;
  secretKey(): Buffer;
  /** Only the Host's own key is cached, so only it can carry authentication across queries. */
  currentKey(): Buffer | undefined;
}

const BATCH_BOUND = 1000;
function decryptFailed(): never {
  throw createPrologueError("STORAGE_ENCRYPTION_UNAVAILABLE", "The encrypted body did not authenticate against the Host key.");
}

/** Snapshot reads over complete envelopes: one capture, bodies authenticated from the same bytes. */
export function createObservationReader(kind: string, source: ObservationSource): StorageObservationReader {
  const { records, cache } = source;
  const assertReadable = () => {
    if (!records.isOpen) { cache.clear(); throw createPrologueError("STORAGE_UNAVAILABLE", "This Node storage was closed."); }
  };
  const observation = (ids: readonly string[], bytes: readonly (Buffer | undefined)[], previous?: StorageObservation,
    oldBytes?: readonly (Buffer | undefined)[], retainAuthentication = false): StorageObservation => {
    const reusable = retainAuthentication && cache.enabled;
    const positions = new Map<string, number>(), oldPositions = new Map<string, number>();
    ids.forEach((id, index) => { if (!positions.has(id)) positions.set(id, index); });
    previous?.ids.forEach((id, index) => { if (!oldPositions.has(id)) oldPositions.set(id, index); });
    // One unreadable row is observed as absent and named in `damaged`; it never fails the rest of the batch.
    const envelopes = new Map<string, StoredEnvelope>(), damaged: string[] = [];
    for (const [id, index] of positions) {
      const raw = bytes[index];
      const held = cache.find(kind, id, raw, source.currentKey());
      if (raw === undefined) continue;
      const envelope = reusable && held !== undefined ? held.envelope : tryDecodeEnvelope(raw);
      if (envelope === DAMAGED) damaged.push(id); else envelopes.set(id, envelope);
    }
    const projected = bytes.map((raw, i) => {
      if (raw === undefined || !envelopes.has(ids[i]!)) return undefined;
      const oldIndex = oldPositions.get(ids[i]!);
      if (oldIndex !== undefined && oldBytes?.[oldIndex]?.equals(raw)) return previous!.records[oldIndex];
      const record = toStorageRecord(kind, ids[i]!, envelopes.get(ids[i]!)!);
      // Public duplicates retain independent nested projections; nothing reaches the private envelope.
      return Object.freeze({ ...record, metadata: Object.freeze(structuredClone(record.metadata)) });
    });
    const decrypt = (id: string, key?: Buffer): Uint8Array => {
      const held = envelopes.get(id);
      if (held?.secure === undefined) throw createPrologueError("STORAGE_NOT_FOUND", "This observed record has no encrypted body.");
      try { return decryptStoredBody(held.secure, key ?? source.secretKey(), kind, id, held.version); }
      catch { cache.forget(kind, id); return decryptFailed(); }
    };
    const bounded = (selected: readonly string[]) => {
      if (selected.length > BATCH_BOUND || selected.some(id => !positions.has(assertStorageSegment(id, "id"))))
        throw createPrologueError("STORAGE_KEY_INVALID", "A body batch must stay within the bounded issued identities.");
    };
    const result: StorageObservation = Object.freeze({ ids, records: Object.freeze(projected),
      ...(damaged.length === 0 ? {} : { damaged: Object.freeze(damaged) }),
      cost: Object.freeze({ metadataReads: ids.length }),
      readSecure: (id: string) => { assertReadable(); return decrypt(id); },
      readSecureMany: (requested: readonly string[]) => {
        const selected = [...requested], bodies: Uint8Array[] = [];
        bounded(selected); assertReadable();
        try {
          const key = selected.length === 0 ? undefined : source.secretKey();
          for (const id of selected) bodies.push(decrypt(id, key));
          return bodies;
        } catch (error) {
          for (const body of bodies) body.fill(0);
          throw error;
        }
      },
      ...(reusable ? { readAuthenticatedMany: (requests: readonly { readonly id: string; readonly proof?: object }[]) => {
        const selected = requests.map(one => ({ id: one.id, proof: one.proof }));
        const results: { proof?: object; body?: Uint8Array }[] = [], pending: { id: string; held: AuthenticatedEnvelope; index: number }[] = [];
        try {
          bounded(selected.map(one => one.id)); assertReadable();
          const key = selected.length === 0 ? undefined : source.secretKey();
          for (const one of selected) {
            const raw = bytes[positions.get(one.id)!], cached = cache.find(kind, one.id, raw, key);
            if (cached !== undefined && one.proof === cached.proof) results.push({ proof: cached.proof });
            else {
              const body = decrypt(one.id, key), proof = cached?.proof ?? Object.freeze({});
              pending.push({ id: one.id, held: { bytes: raw!, envelope: envelopes.get(one.id)!, key: key!, proof }, index: results.length });
              results.push({ body });
            }
          }
          for (const one of pending) {
            const proof = cache.retain(kind, one.id, one.held);
            if (proof !== undefined) results[one.index]!.proof = proof;
          }
          return Object.freeze(results.map(one => Object.freeze(one)));
        } catch (error) {
          for (const one of results) one.body?.fill(0);
          throw error;
        }
      } } : {}),
      refresh: async (requested: readonly string[]) => {
        const selected = Object.freeze([...requested]);
        if (selected.some(id => !positions.has(id))) throw createPrologueError("STORAGE_KEY_INVALID", "Refresh cannot discover an unissued identity.");
        return observation(selected, records.capture(kind, selected), result, bytes, retainAuthentication);
      },
    });
    return result;
  };
  const page = (input: { readonly limit: number; readonly cursor?: string; readonly retainAuthentication?: true }, prefix?: string) => {
    assertReadable();
    const limit = Number.isFinite(input.limit)
      ? Math.min(Math.max(Math.floor(input.limit), 1), BATCH_BOUND)
      : 1;
    const found = records.page(kind, limit, cursorAfter(input.cursor, prefix), prefix), last = found.ids.at(-1);
    // One unreadable row must not hide its whole kind: observed as absent, named, paging goes on.
    const observed = observation(Object.freeze(found.ids), found.bytes, undefined, undefined, input.retainAuthentication);
    return { observation: observed,
      ...(found.more && last !== undefined ? { cursor: `~${last}` } : {}),
      ...(observed.damaged === undefined ? {} : { damaged: observed.damaged }),
      cost: { scanned: found.ids.length, directoryEntries: 0, directoryEnumerations: 0, directoryTraversal: "bounded" as const, metadataReads: found.ids.length } };
  };
  return {
    assertCurrent: assertReadable,
    capture: async requested => {
      const ids = Object.freeze([...requested]);
      if (ids.length > BATCH_BOUND) throw createPrologueError("STORAGE_KEY_INVALID", "An observation exceeds the storage page bound.");
      for (const id of ids) assertStorageSegment(id, "id");
      assertReadable();
      return observation(ids, records.capture(kind, ids));
    },
    page: async input => page(input),
    pagePrefix: async input => page(input, assertStorageSegment(input.prefix, "id")),
  };
}
