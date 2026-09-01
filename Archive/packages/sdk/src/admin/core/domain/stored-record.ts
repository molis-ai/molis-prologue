import type { ExactRef } from "../../../kernel/identity.js";
import type { CanonicalStoreCodec } from "../../../kernel/store.js";
import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { createAdminError } from "./errors.js";
import { validateExactRef } from "./exact-ref.js";
import type { AdminSnapshot } from "./snapshot.js";
import type { AdminMutationDigest, DeletePolicy } from "./commands.js";

export interface AdminTombstone<K extends string> {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<K>;
  readonly previousRef: ExactRef<K>;
  readonly previousFingerprint: AdminMutationDigest;
  readonly policy: DeletePolicy;
  readonly referenceCountAtCommit: number;
  readonly commandFingerprint: AdminMutationDigest;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
  readonly tombstoneFingerprint: AdminMutationDigest;
}

export type AdminStoredRecord<K extends string, T> =
  | Readonly<{ recordType: "live"; snapshot: AdminSnapshot<K, T> }>
  | Readonly<{ recordType: "tombstone"; tombstone: AdminTombstone<K> }>;

export interface AdminNestedTombstoneCodec<K extends string> {
  readonly codecId: string;
  readonly codecVersion: 1;
  encode(value: Readonly<AdminTombstone<K>>): Uint8Array;
  decode(bytes: Uint8Array): Readonly<AdminTombstone<K>>;
}

const textEncoder = new TextEncoder();
const PREFIX = "prologue-admin-stored-record-v1\0";
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

function rejectInput(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
}

function rejectContract(): never {
  throw createAdminError({ code: "CONTRACT_MISMATCH" });
}

function rejectCorrupt(): never {
  // Durable outer-codec corruption is a storage integrity fault, not Admin contract input.
  throw createRuntimeHostError("STORAGE_CORRUPT");
}

function frame(bytes: Uint8Array): Uint8Array {
  const length = bytes.byteLength;
  const out = new Uint8Array(4 + length);
  out[0] = (length >>> 24) & 0xff;
  out[1] = (length >>> 16) & 0xff;
  out[2] = (length >>> 8) & 0xff;
  out[3] = length & 0xff;
  out.set(bytes, 4);
  return out;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) {
    total += part.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function utf8(value: string): Uint8Array {
  return textEncoder.encode(value);
}

function copyBytes(bytes: Uint8Array): Uint8Array {
  return new Uint8Array(bytes);
}

function readFrame(
  source: Uint8Array,
  offset: number,
): Readonly<{ bytes: Uint8Array; next: number }> | undefined {
  if (offset + 4 > source.byteLength) {
    return undefined;
  }
  const length =
    ((source[offset] ?? 0) << 24) |
    ((source[offset + 1] ?? 0) << 16) |
    ((source[offset + 2] ?? 0) << 8) |
    (source[offset + 3] ?? 0);
  const start = offset + 4;
  const end = start + length;
  if (length < 0 || end > source.byteLength) {
    return undefined;
  }
  return { bytes: source.subarray(start, end), next: end };
}

function deepFreezeSnapshot<K extends string, T>(
  snapshot: AdminSnapshot<K, T>,
): AdminSnapshot<K, T> {
  return Object.freeze({
    ref: Object.freeze({
      kind: snapshot.ref.kind,
      id: snapshot.ref.id,
      revision: snapshot.ref.revision,
    }),
    owner: Object.freeze({
      appId: snapshot.owner.appId,
      ownerSubjectId: snapshot.owner.ownerSubjectId,
    }),
    state: snapshot.state,
    fingerprint: snapshot.fingerprint,
    value: snapshot.value,
    createdAtMs: snapshot.createdAtMs,
    updatedAtMs: snapshot.updatedAtMs,
  });
}

function deepFreezeTombstone<K extends string>(
  tombstone: AdminTombstone<K>,
): AdminTombstone<K> {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({
      kind: tombstone.ref.kind,
      id: tombstone.ref.id,
      revision: tombstone.ref.revision,
    }),
    previousRef: Object.freeze({
      kind: tombstone.previousRef.kind,
      id: tombstone.previousRef.id,
      revision: tombstone.previousRef.revision,
    }),
    previousFingerprint: tombstone.previousFingerprint,
    policy: tombstone.policy,
    referenceCountAtCommit: tombstone.referenceCountAtCommit,
    commandFingerprint: tombstone.commandFingerprint,
    mutationReceiptRef: Object.freeze({
      kind: "admin-mutation-receipt" as const,
      id: tombstone.mutationReceiptRef.id,
      revision: tombstone.mutationReceiptRef.revision,
    }),
    tombstoneFingerprint: tombstone.tombstoneFingerprint,
  });
}

export function createLiveAdminStoredRecord<K extends string, T>(
  snapshot: AdminSnapshot<K, T>,
): Readonly<{ recordType: "live"; snapshot: AdminSnapshot<K, T> }> {
  if (typeof snapshot !== "object" || snapshot === null || !Object.isFrozen(snapshot)) {
    return rejectInput();
  }
  return Object.freeze({
    recordType: "live" as const,
    snapshot: deepFreezeSnapshot(snapshot),
  });
}

export function createTombstoneAdminStoredRecord<K extends string, T = never>(
  tombstone: AdminTombstone<K>,
): Readonly<{ recordType: "tombstone"; tombstone: AdminTombstone<K> }> {
  if (typeof tombstone !== "object" || tombstone === null || !Object.isFrozen(tombstone)) {
    return rejectInput();
  }
  if (tombstone.schemaVersion !== 1) {
    return rejectInput();
  }
  return Object.freeze({
    recordType: "tombstone" as const,
    tombstone: deepFreezeTombstone(tombstone),
  });
}

export function createAdminStoredRecordCodec<K extends string, T>(options: Readonly<{
  kind: K;
  registrationVersion: number;
  snapshotCodec: CanonicalStoreCodec<AdminSnapshot<K, T>>;
  tombstoneCodec: AdminNestedTombstoneCodec<K>;
}>): CanonicalStoreCodec<AdminStoredRecord<K, T>> {
  if (typeof options !== "object" || options === null ||
    Object.getPrototypeOf(options) !== Object.prototype) {
    return rejectInput();
  }
  const kind = options.kind;
  const registrationVersion = options.registrationVersion;
  const snapshotCodec = options.snapshotCodec;
  const tombstoneCodec = options.tombstoneCodec;
  if (typeof kind !== "string" ||
    typeof registrationVersion !== "number" ||
    !Number.isInteger(registrationVersion) ||
    registrationVersion < 1 ||
    typeof snapshotCodec !== "object" || snapshotCodec === null ||
    typeof tombstoneCodec !== "object" || tombstoneCodec === null ||
    typeof snapshotCodec.codecId !== "string" ||
    typeof snapshotCodec.codecVersion !== "number" ||
    typeof snapshotCodec.encode !== "function" ||
    typeof snapshotCodec.decode !== "function" ||
    typeof tombstoneCodec.codecId !== "string" ||
    tombstoneCodec.codecVersion !== 1 ||
    typeof tombstoneCodec.encode !== "function" ||
    typeof tombstoneCodec.decode !== "function") {
    return rejectInput();
  }

  const codecId = `admin-stored-record-${kind}`;
  if (textEncoder.encode(codecId).byteLength > 128) {
    return rejectContract();
  }

  const encode = (value: Readonly<AdminStoredRecord<K, T>>): Uint8Array => {
    if (typeof value !== "object" || value === null || Object.getPrototypeOf(value) !== Object.prototype) {
      return rejectInput();
    }
    if (value.recordType === "live") {
      if (value.snapshot.ref.kind !== kind) {
        return rejectInput();
      }
      let nestedRaw: Uint8Array;
      try {
        nestedRaw = snapshotCodec.encode(value.snapshot);
      } catch {
        return rejectContract();
      }
      const nested = copyBytes(nestedRaw);
      const second = copyBytes(snapshotCodec.encode(value.snapshot));
      if (nested.byteLength !== second.byteLength ||
        !nested.every((byte, index) => byte === second[index])) {
        return rejectContract();
      }
      return copyBytes(concatBytes([
        utf8(PREFIX),
        frame(utf8("live")),
        frame(utf8(kind)),
        frame(utf8(String(registrationVersion))),
        frame(utf8(snapshotCodec.codecId)),
        frame(utf8(String(snapshotCodec.codecVersion))),
        frame(nested),
      ]));
    }
    if (value.recordType === "tombstone") {
      if (value.tombstone.schemaVersion !== 1 || value.tombstone.ref.kind !== kind) {
        return rejectInput();
      }
      let nestedRaw: Uint8Array;
      try {
        nestedRaw = tombstoneCodec.encode(value.tombstone);
      } catch {
        return rejectContract();
      }
      const nested = copyBytes(nestedRaw);
      const second = copyBytes(tombstoneCodec.encode(value.tombstone));
      if (nested.byteLength !== second.byteLength ||
        !nested.every((byte, index) => byte === second[index])) {
        return rejectContract();
      }
      return copyBytes(concatBytes([
        utf8(PREFIX),
        frame(utf8("tombstone")),
        frame(utf8(kind)),
        frame(utf8(String(registrationVersion))),
        frame(utf8(tombstoneCodec.codecId)),
        frame(utf8(String(tombstoneCodec.codecVersion))),
        frame(nested),
      ]));
    }
    return rejectInput();
  };

  const decode = (bytes: Uint8Array): Readonly<AdminStoredRecord<K, T>> => {
    if (!(bytes instanceof Uint8Array) || bytes.constructor !== Uint8Array) {
      return rejectCorrupt();
    }
    const source = copyBytes(bytes);
    const prefixBytes = utf8(PREFIX);
    if (source.byteLength < prefixBytes.byteLength) {
      return rejectCorrupt();
    }
    for (let index = 0; index < prefixBytes.byteLength; index += 1) {
      if (source[index] !== prefixBytes[index]) {
        return rejectCorrupt();
      }
    }
    let offset = prefixBytes.byteLength;
    const tagFrame = readFrame(source, offset);
    if (!tagFrame) {
      return rejectCorrupt();
    }
    offset = tagFrame.next;
    const kindFrame = readFrame(source, offset);
    if (!kindFrame) {
      return rejectCorrupt();
    }
    offset = kindFrame.next;
    const versionFrame = readFrame(source, offset);
    if (!versionFrame) {
      return rejectCorrupt();
    }
    offset = versionFrame.next;
    const nestedCodecIdFrame = readFrame(source, offset);
    if (!nestedCodecIdFrame) {
      return rejectCorrupt();
    }
    offset = nestedCodecIdFrame.next;
    const nestedCodecVersionFrame = readFrame(source, offset);
    if (!nestedCodecVersionFrame) {
      return rejectCorrupt();
    }
    offset = nestedCodecVersionFrame.next;
    const nestedFrame = readFrame(source, offset);
    if (!nestedFrame) {
      return rejectCorrupt();
    }
    offset = nestedFrame.next;
    if (offset !== source.byteLength) {
      return rejectCorrupt();
    }

    const tag = new TextDecoder().decode(tagFrame.bytes);
    const decodedKind = new TextDecoder().decode(kindFrame.bytes);
    const versionText = new TextDecoder().decode(versionFrame.bytes);
    const nestedCodecId = new TextDecoder().decode(nestedCodecIdFrame.bytes);
    const nestedCodecVersionText = new TextDecoder().decode(nestedCodecVersionFrame.bytes);
    if (decodedKind !== kind || versionText !== String(registrationVersion)) {
      return rejectCorrupt();
    }
    const nestedCodecVersion = Number(nestedCodecVersionText);
    if (!Number.isInteger(nestedCodecVersion)) {
      return rejectCorrupt();
    }
    const nestedCopy = copyBytes(nestedFrame.bytes);

    if (tag === "live") {
      if (nestedCodecId !== snapshotCodec.codecId ||
        nestedCodecVersion !== snapshotCodec.codecVersion) {
        return rejectCorrupt();
      }
      let snapshot: AdminSnapshot<K, T>;
      try {
        snapshot = snapshotCodec.decode(nestedCopy);
      } catch {
        return rejectCorrupt();
      }
      if (snapshot.ref.kind !== kind) {
        return rejectCorrupt();
      }
      const roundTrip = encode(Object.freeze({
        recordType: "live" as const,
        snapshot: deepFreezeSnapshot(snapshot),
      }));
      if (roundTrip.byteLength !== source.byteLength ||
        !roundTrip.every((byte, index) => byte === source[index])) {
        return rejectCorrupt();
      }
      return Object.freeze({
        recordType: "live" as const,
        snapshot: deepFreezeSnapshot(snapshot),
      });
    }

    if (tag === "tombstone") {
      if (nestedCodecId !== tombstoneCodec.codecId || nestedCodecVersion !== 1) {
        return rejectCorrupt();
      }
      let tombstone: AdminTombstone<K>;
      try {
        tombstone = tombstoneCodec.decode(nestedCopy);
      } catch {
        return rejectCorrupt();
      }
      if (tombstone.schemaVersion !== 1 || tombstone.ref.kind !== kind) {
        return rejectCorrupt();
      }
      if (!DIGEST_PATTERN.test(tombstone.previousFingerprint) ||
        !DIGEST_PATTERN.test(tombstone.commandFingerprint) ||
        !DIGEST_PATTERN.test(tombstone.tombstoneFingerprint)) {
        return rejectCorrupt();
      }
      try {
        validateExactRef(tombstone.ref, kind);
        validateExactRef(tombstone.previousRef, kind);
        validateExactRef(tombstone.mutationReceiptRef, "admin-mutation-receipt");
      } catch {
        return rejectCorrupt();
      }
      const frozen = deepFreezeTombstone(tombstone);
      const roundTrip = encode(Object.freeze({
        recordType: "tombstone" as const,
        tombstone: frozen,
      }));
      if (roundTrip.byteLength !== source.byteLength ||
        !roundTrip.every((byte, index) => byte === source[index])) {
        return rejectCorrupt();
      }
      return Object.freeze({
        recordType: "tombstone" as const,
        tombstone: frozen,
      });
    }

    return rejectCorrupt();
  };

  return Object.freeze({
    codecId,
    codecVersion: registrationVersion,
    encode,
    decode,
  });
}

/** Test/helper: digest of stored-record outer bytes. */
export function digestStoredRecordBytes(bytes: Uint8Array): AdminMutationDigest {
  return sha256Digest(bytes);
}
