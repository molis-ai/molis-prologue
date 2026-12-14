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
interface BinaryBody { readonly iv: Buffer; readonly tag: Buffer; readonly body: Buffer }
type BinaryEnvelope = Omit<StoredEnvelope, "secure"> & { readonly secure?: BinaryBody };
interface CachedEnvelope {
  readonly bytes: Buffer; readonly envelope: BinaryEnvelope;
}

function isEncoded(body: NonNullable<StoredEnvelope["secure"]> | BinaryBody): body is NonNullable<StoredEnvelope["secure"]> {
  return typeof body.body === "string";
}

function decodeCiphertext(secure: NonNullable<StoredEnvelope["secure"]>): BinaryBody {
  return { iv: Buffer.from(secure.iv, "base64"), tag: Buffer.from(secure.tag, "base64"), body: Buffer.from(secure.body, "base64") };
}

/** The public projection is shared; it never carries the internal envelope or a path. */
export function toStorageRecord(kind: string, id: string, envelope: StoredEnvelope | BinaryEnvelope): StorageRecord {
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
  secure: NonNullable<StoredEnvelope["secure"]> | BinaryBody,
  key: Buffer,
  kind: string,
  id: string,
  version: number,
): Uint8Array {
  const data = isEncoded(secure) ? decodeCiphertext(secure) : secure;
  let partial: Buffer | undefined, final: Buffer | undefined;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, data.iv);
    decipher.setAAD(storageRecordAad(kind, id, version));
    decipher.setAuthTag(data.tag);
    partial = decipher.update(data.body);
    final = decipher.final();
    // Transfer the one owned buffer only after authentication. Never expose a shared pool.
    if (!final.length && partial.byteLength === partial.buffer.byteLength) {
      const output = new Uint8Array(partial.buffer);
      partial = undefined;
      return output;
    }
    const output = new Uint8Array(partial.length + final.length);
    output.set(partial); output.set(final, partial.length);
    return output;
  } finally {
    partial?.fill(0); final?.fill(0);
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

/** Ciphertext and its decoded envelope only. Always re-read the current WAL row before a hit. */
export class EnvelopeCache {
  private readonly entries = new Map<string, CachedEnvelope>();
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
  find(kind: string, id: string, bytes: Buffer | undefined): CachedEnvelope | undefined {
    const address = `${kind}\0${id}`, held = this.entries.get(address);
    if (held === undefined) return undefined;
    if (bytes === undefined || !held.bytes.equals(bytes)) {
      this.entries.delete(address); this.bytes -= held.bytes.byteLength; return undefined;
    }
    // Promote on hit (LRU): Map iteration order is insertion order.
    this.entries.delete(address); this.entries.set(address, held);
    return held;
  }
  retain(kind: string, id: string, held: CachedEnvelope): void {
    if (!this.enabled || held.bytes.byteLength > this.limits.maxBytes) return undefined;
    this.forget(kind, id);
    while (this.entries.size >= this.limits.maxEntries || this.bytes + held.bytes.byteLength > this.limits.maxBytes) {
      const first = this.entries.entries().next().value!;
      this.entries.delete(first[0]); this.bytes -= first[1].bytes.byteLength;
    }
    this.entries.set(`${kind}\0${id}`, held); this.bytes += held.bytes.byteLength;
  }
}

export interface ObservationSource {
  readonly records: NodeRecords;
  readonly cache: EnvelopeCache;
  secretKey(): Buffer;
}

const BATCH_BOUND = 1000;
function decryptFailed(): never {
  throw createPrologueError("STORAGE_ENCRYPTION_UNAVAILABLE", "The encrypted body did not authenticate against the Host key.", { bodyRejected: true });
}

/** Snapshot reads over complete envelopes: one capture, bodies authenticated from the same bytes. */
export function createObservationReader(kind: string, source: ObservationSource): StorageObservationReader {
  const { records, cache } = source;
  const assertReadable = () => {
    if (!records.isOpen) { cache.clear(); throw createPrologueError("STORAGE_UNAVAILABLE", "This Node storage was closed."); }
  };
  const observation = (ids: readonly string[], bytes: readonly (Buffer | undefined)[], previous?: StorageObservation,
    oldBytes?: readonly (Buffer | undefined)[]): StorageObservation => {
    const positions = new Map<string, number>(), oldPositions = new Map<string, number>();
    ids.forEach((id, index) => { if (!positions.has(id)) positions.set(id, index); });
    previous?.ids.forEach((id, index) => { if (!oldPositions.has(id)) oldPositions.set(id, index); });
    // One unreadable row is observed as absent and named in `damaged`; it never fails the rest of the batch.
    const envelopes = new Map<string, StoredEnvelope | BinaryEnvelope>(), damaged: string[] = [];
    for (const [id, index] of positions) {
      const raw = bytes[index];
      const held = cache.find(kind, id, raw);
      if (raw === undefined) continue;
      const envelope = held?.envelope ?? tryDecodeEnvelope(raw);
      if (envelope === DAMAGED) { damaged.push(id); continue; }
      envelopes.set(id, envelope);
    }
    const projected = bytes.map((raw, i) => {
      if (raw === undefined || !envelopes.has(ids[i]!)) return undefined;
      const oldIndex = oldPositions.get(ids[i]!);
      if (oldIndex !== undefined && oldBytes?.[oldIndex]?.equals(raw)) return previous!.records[oldIndex];
      const record = toStorageRecord(kind, ids[i]!, envelopes.get(ids[i]!)!);
      // Public duplicates retain independent nested projections; nothing reaches the private envelope.
      const nested = Object.values(record.metadata).some(value => value !== null && typeof value === "object");
      const metadata = nested ? structuredClone(record.metadata) : { ...record.metadata };
      return Object.freeze({ ...record, metadata: Object.freeze(metadata) });
    });
    const decrypt = (id: string, key?: Buffer): Uint8Array => {
      const held = envelopes.get(id);
      if (held?.secure === undefined) throw createPrologueError("STORAGE_NOT_FOUND", "This observed record has no encrypted body.");
      let body: Uint8Array | undefined;
      const keyForRead = key ?? source.secretKey();
      try {
        const secure = isEncoded(held.secure) ? decodeCiphertext(held.secure) : held.secure;
        body = decryptStoredBody(secure, keyForRead, kind, id, held.version);
        if (secure !== held.secure && cache.enabled) {
          const envelope = { ...held, secure };
          cache.retain(kind, id, { bytes: bytes[positions.get(id)!]!, envelope });
          envelopes.set(id, envelope);
        }
        return body;
      } catch { body?.fill(0); cache.forget(kind, id); return decryptFailed(); }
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
      refresh: async (requested: readonly string[]) => {
        const selected = Object.freeze([...requested]);
        if (selected.some(id => !positions.has(id))) throw createPrologueError("STORAGE_KEY_INVALID", "Refresh cannot discover an unissued identity.");
        return observation(selected, records.capture(kind, selected), result, bytes);
      },
    });
    return result;
  };
  const page = (input: { readonly limit: number; readonly cursor?: string }, prefix?: string) => {
    assertReadable();
    const limit = Number.isFinite(input.limit)
      ? Math.min(Math.max(Math.floor(input.limit), 1), BATCH_BOUND)
      : 1;
    const found = records.page(kind, limit, cursorAfter(input.cursor, prefix), prefix), last = found.ids.at(-1);
    // One unreadable row must not hide its whole kind: observed as absent, named, paging goes on.
    const observed = observation(Object.freeze(found.ids), found.bytes);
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
