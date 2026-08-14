import type { ExactRef } from "../identity.js";
import { createRuntimeHostError } from "../runtime-error.js";
import { sha256Digest } from "../sha256.js";
import type { DeletePolicy } from "./commands.js";
import { createAdminError } from "./errors.js";
import { canonicalExactRefBytes, validateExactRef } from "./exact-ref.js";
import type { ReferenceGuardSnapshot } from "./delete-policy.js";
import type { AdminSnapshot } from "./snapshot.js";
import type {
  AdminNestedTombstoneCodec,
  AdminTombstone,
} from "./stored-record.js";

const TOMBSTONE_PREFIX = "prologue-admin-tombstone-v1\0";
const RECORD_PREFIX = "prologue-admin-tombstone-record-v1\0";
const EXACT_REF_PREFIX = "prologue-exact-ref-v1\0";
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BASE10_PATTERN = /^(?:0|[1-9][0-9]*)$/;
const POLICIES = Object.freeze([
  "preserve_frozen_snapshot",
  "revoke_on_next_use",
  "deny_while_referenced",
] as const);
const CREATE_KEYS = Object.freeze([
  "previous",
  "policy",
  "guard",
  "commandFingerprint",
  "mutationReceiptRef",
] as const);
const SNAPSHOT_KEYS = Object.freeze([
  "ref",
  "owner",
  "state",
  "fingerprint",
  "value",
  "createdAtMs",
  "updatedAtMs",
] as const);
const GUARD_KEYS = Object.freeze([
  "targetRef",
  "guardRevision",
  "referenceCount",
  "referenceSetDigest",
] as const);
const TOMBSTONE_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "previousRef",
  "previousFingerprint",
  "policy",
  "referenceCountAtCommit",
  "commandFingerprint",
  "mutationReceiptRef",
  "tombstoneFingerprint",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

function rejectContract(): never {
  throw createAdminError({ code: "CONTRACT_MISMATCH" });
}

function rejectCorrupt(): never {
  throw createRuntimeHostError("STORAGE_CORRUPT");
}

function readClosedDataValues(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== expectedKeys.length) {
      return undefined;
    }
    for (const key of ownKeys) {
      if (typeof key !== "string" || !expectedKeys.includes(key)) {
        return undefined;
      }
    }
    const values: unknown[] = [];
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function isPolicy(value: unknown): value is DeletePolicy {
  return typeof value === "string" &&
    (POLICIES as readonly string[]).includes(value);
}

function isBoundedCount(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= 2_147_483_647;
}

function isValidKind(value: unknown): value is string {
  return typeof value === "string" &&
    textEncoder.encode(value).byteLength >= 1 &&
    textEncoder.encode(value).byteLength <= 64 &&
    KIND_PATTERN.test(value);
}

function frame(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(4 + bytes.byteLength);
  output[0] = (bytes.byteLength >>> 24) & 0xff;
  output[1] = (bytes.byteLength >>> 16) & 0xff;
  output[2] = (bytes.byteLength >>> 8) & 0xff;
  output[3] = bytes.byteLength & 0xff;
  output.set(bytes, 4);
  return output;
}

function concatenate(parts: readonly Uint8Array[]): Uint8Array {
  let length = 0;
  for (const part of parts) {
    length += part.byteLength;
  }
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength &&
    left.every((byte, index) => byte === right[index]);
}

function startsWith(source: Uint8Array, prefix: Uint8Array): boolean {
  return source.byteLength >= prefix.byteLength &&
    prefix.every((byte, index) => byte === source[index]);
}

function readFrame(
  source: Uint8Array,
  offset: number,
): Readonly<{ bytes: Uint8Array; next: number }> | undefined {
  if (offset + 4 > source.byteLength) {
    return undefined;
  }
  const length = (
    ((source[offset] ?? 0) << 24) |
    ((source[offset + 1] ?? 0) << 16) |
    ((source[offset + 2] ?? 0) << 8) |
    (source[offset + 3] ?? 0)
  ) >>> 0;
  const start = offset + 4;
  const end = start + length;
  if (end < start || end > source.byteLength) {
    return undefined;
  }
  return Object.freeze({ bytes: source.slice(start, end), next: end });
}

function copyExactRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  let ref: ExactRef<K>;
  try {
    ref = validateExactRef(input, kind);
  } catch {
    return rejectContract();
  }
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function copyReceiptRef(input: unknown): ExactRef<"admin-mutation-receipt"> {
  const ref = copyExactRef(input, "admin-mutation-receipt");
  if (ref.revision !== 2 || !DIGEST_PATTERN.test(ref.id)) {
    return rejectContract();
  }
  return ref;
}

function exactRefEquals<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function tombstoneFingerprintPreimage<K extends string>(input: Readonly<{
  ref: ExactRef<K>;
  previousRef: ExactRef<K>;
  previousFingerprint: `sha256:${string}`;
  policy: DeletePolicy;
  referenceCountAtCommit: number;
  commandFingerprint: `sha256:${string}`;
  mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}>): Uint8Array {
  return concatenate([
    textEncoder.encode(TOMBSTONE_PREFIX),
    frame(canonicalExactRefBytes(input.ref, input.ref.kind)),
    frame(canonicalExactRefBytes(input.previousRef, input.ref.kind)),
    frame(textEncoder.encode(input.previousFingerprint)),
    frame(textEncoder.encode(input.policy)),
    frame(textEncoder.encode(String(input.referenceCountAtCommit))),
    frame(textEncoder.encode(input.commandFingerprint)),
    frame(canonicalExactRefBytes(input.mutationReceiptRef, "admin-mutation-receipt")),
  ]);
}

function freezeTombstone<K extends string>(input: AdminTombstone<K>): AdminTombstone<K> {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({
      kind: input.ref.kind,
      id: input.ref.id,
      revision: input.ref.revision,
    }),
    previousRef: Object.freeze({
      kind: input.previousRef.kind,
      id: input.previousRef.id,
      revision: input.previousRef.revision,
    }),
    previousFingerprint: input.previousFingerprint,
    policy: input.policy,
    referenceCountAtCommit: input.referenceCountAtCommit,
    commandFingerprint: input.commandFingerprint,
    mutationReceiptRef: Object.freeze({
      kind: "admin-mutation-receipt" as const,
      id: input.mutationReceiptRef.id,
      revision: input.mutationReceiptRef.revision,
    }),
    tombstoneFingerprint: input.tombstoneFingerprint,
  });
}

function validateAndCopyTombstone<K extends string>(
  input: unknown,
  kind: K,
): AdminTombstone<K> {
  const values = readClosedDataValues(input, TOMBSTONE_KEYS);
  if (!values || values[0] !== 1 ||
    typeof values[3] !== "string" || !DIGEST_PATTERN.test(values[3]) ||
    !isPolicy(values[4]) || !isBoundedCount(values[5]) ||
    typeof values[6] !== "string" || !DIGEST_PATTERN.test(values[6]) ||
    typeof values[8] !== "string" || !DIGEST_PATTERN.test(values[8])) {
    return rejectContract();
  }
  const ref = copyExactRef(values[1], kind);
  const previousRef = copyExactRef(values[2], kind);
  const mutationReceiptRef = copyReceiptRef(values[7]);
  if (previousRef.id !== ref.id || previousRef.revision > 2_147_483_646 ||
    ref.revision !== previousRef.revision + 1) {
    return rejectContract();
  }
  const core = Object.freeze({
    ref,
    previousRef,
    previousFingerprint: values[3] as `sha256:${string}`,
    policy: values[4],
    referenceCountAtCommit: values[5],
    commandFingerprint: values[6] as `sha256:${string}`,
    mutationReceiptRef,
  });
  const fingerprint = sha256Digest(tombstoneFingerprintPreimage(core));
  if (fingerprint !== values[8]) {
    return rejectContract();
  }
  return freezeTombstone({
    schemaVersion: 1,
    ...core,
    tombstoneFingerprint: fingerprint,
  });
}

export function createAdminTombstone<K extends string>(input: Readonly<{
  previous: AdminSnapshot<K, unknown>;
  policy: DeletePolicy;
  guard: ReferenceGuardSnapshot<K>;
  commandFingerprint: `sha256:${string}`;
  mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}>): AdminTombstone<K> {
  const values = readClosedDataValues(input, CREATE_KEYS);
  if (!values || !isPolicy(values[1]) ||
    typeof values[3] !== "string" || !DIGEST_PATTERN.test(values[3])) {
    return rejectContract();
  }
  const previousValues = readClosedDataValues(values[0], SNAPSHOT_KEYS);
  const guardValues = readClosedDataValues(values[2], GUARD_KEYS);
  if (!previousValues || !guardValues ||
    typeof previousValues[3] !== "string" || !DIGEST_PATTERN.test(previousValues[3]) ||
    !isBoundedCount(guardValues[1]) || !isBoundedCount(guardValues[2]) ||
    typeof guardValues[3] !== "string" || !DIGEST_PATTERN.test(guardValues[3])) {
    return rejectContract();
  }
  const previousRefValues = readClosedDataValues(previousValues[0], REF_KEYS);
  const kind = previousRefValues?.[0];
  if (!isValidKind(kind)) {
    return rejectContract();
  }
  const previousRef = copyExactRef(previousValues[0], kind as K);
  const preparedRef = copyExactRef(guardValues[0], kind as K);
  const mutationReceiptRef = copyReceiptRef(values[4]);
  if (!exactRefEquals(previousRef, preparedRef) || previousRef.revision > 2_147_483_646) {
    return rejectContract();
  }

  const ref = Object.freeze({
    kind: previousRef.kind,
    id: previousRef.id,
    revision: previousRef.revision + 1,
  });
  const core = Object.freeze({
    ref,
    previousRef,
    previousFingerprint: previousValues[3] as `sha256:${string}`,
    policy: values[1],
    referenceCountAtCommit: guardValues[2],
    commandFingerprint: values[3] as `sha256:${string}`,
    mutationReceiptRef,
  });
  return freezeTombstone({
    schemaVersion: 1,
    ...core,
    tombstoneFingerprint: sha256Digest(tombstoneFingerprintPreimage(core)),
  });
}

function decodeUtf8(bytes: Uint8Array): string {
  try {
    return textDecoder.decode(bytes);
  } catch {
    return rejectCorrupt();
  }
}

function decodeCanonicalRef<K extends string>(bytes: Uint8Array, kind: K): ExactRef<K> {
  const prefix = textEncoder.encode(EXACT_REF_PREFIX);
  if (!startsWith(bytes, prefix)) {
    return rejectCorrupt();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeUtf8(bytes.slice(prefix.byteLength)));
  } catch {
    return rejectCorrupt();
  }
  let ref: ExactRef<K>;
  try {
    ref = validateExactRef(parsed, kind);
  } catch {
    return rejectCorrupt();
  }
  if (!bytesEqual(bytes, canonicalExactRefBytes(ref, kind))) {
    return rejectCorrupt();
  }
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function decodeTombstone<K extends string>(bytes: Uint8Array, kind: K): AdminTombstone<K> {
  const source = new Uint8Array(bytes);
  const recordPrefix = textEncoder.encode(RECORD_PREFIX);
  if (!startsWith(source, recordPrefix)) {
    return rejectCorrupt();
  }
  const preimageFrame = readFrame(source, recordPrefix.byteLength);
  if (!preimageFrame) {
    return rejectCorrupt();
  }
  const fingerprintFrame = readFrame(source, preimageFrame.next);
  if (!fingerprintFrame || fingerprintFrame.next !== source.byteLength) {
    return rejectCorrupt();
  }
  const preimage = preimageFrame.bytes;
  const tombstonePrefix = textEncoder.encode(TOMBSTONE_PREFIX);
  if (!startsWith(preimage, tombstonePrefix)) {
    return rejectCorrupt();
  }

  let offset = tombstonePrefix.byteLength;
  const frames: Uint8Array[] = [];
  for (let index = 0; index < 7; index += 1) {
    const next = readFrame(preimage, offset);
    if (!next) {
      return rejectCorrupt();
    }
    frames.push(next.bytes);
    offset = next.next;
  }
  if (offset !== preimage.byteLength) {
    return rejectCorrupt();
  }

  const ref = decodeCanonicalRef(frames[0] ?? new Uint8Array(), kind);
  const previousRef = decodeCanonicalRef(frames[1] ?? new Uint8Array(), kind);
  const previousFingerprint = decodeUtf8(frames[2] ?? new Uint8Array());
  const policy = decodeUtf8(frames[3] ?? new Uint8Array());
  const countText = decodeUtf8(frames[4] ?? new Uint8Array());
  const commandFingerprint = decodeUtf8(frames[5] ?? new Uint8Array());
  const mutationReceiptRef = decodeCanonicalRef(
    frames[6] ?? new Uint8Array(),
    "admin-mutation-receipt",
  );
  const fingerprint = decodeUtf8(fingerprintFrame.bytes);
  const count = Number(countText);
  if (previousRef.id !== ref.id || previousRef.revision > 2_147_483_646 ||
    ref.revision !== previousRef.revision + 1 ||
    !DIGEST_PATTERN.test(previousFingerprint) || !isPolicy(policy) ||
    !BASE10_PATTERN.test(countText) || !isBoundedCount(count) ||
    !DIGEST_PATTERN.test(commandFingerprint) ||
    mutationReceiptRef.revision !== 2 || !DIGEST_PATTERN.test(mutationReceiptRef.id) ||
    !DIGEST_PATTERN.test(fingerprint) || sha256Digest(preimage) !== fingerprint) {
    return rejectCorrupt();
  }
  const tombstone = freezeTombstone({
    schemaVersion: 1,
    ref,
    previousRef,
    previousFingerprint: previousFingerprint as `sha256:${string}`,
    policy,
    referenceCountAtCommit: count,
    commandFingerprint: commandFingerprint as `sha256:${string}`,
    mutationReceiptRef,
    tombstoneFingerprint: fingerprint as `sha256:${string}`,
  });
  return tombstone;
}

export function createAdminTombstoneCodec<K extends string>(
  kind: K,
): AdminNestedTombstoneCodec<K> {
  if (!isValidKind(kind)) {
    return rejectContract();
  }
  const codecId = `admin-tombstone-${kind}`;

  const encode = (value: Readonly<AdminTombstone<K>>): Uint8Array => {
    const tombstone = validateAndCopyTombstone<K>(value, kind);
    const preimage = tombstoneFingerprintPreimage(tombstone);
    return new Uint8Array(concatenate([
      textEncoder.encode(RECORD_PREFIX),
      frame(preimage),
      frame(textEncoder.encode(tombstone.tombstoneFingerprint)),
    ]));
  };

  const decode = (bytes: Uint8Array): Readonly<AdminTombstone<K>> => {
    if (!(bytes instanceof Uint8Array) || bytes.constructor !== Uint8Array) {
      return rejectCorrupt();
    }
    let tombstone: AdminTombstone<K>;
    try {
      tombstone = decodeTombstone(bytes, kind);
    } catch {
      return rejectCorrupt();
    }
    let roundTrip: Uint8Array;
    try {
      roundTrip = encode(tombstone);
    } catch {
      return rejectCorrupt();
    }
    if (!bytesEqual(roundTrip, bytes)) {
      return rejectCorrupt();
    }
    return tombstone;
  };

  return Object.freeze({
    codecId,
    codecVersion: 1 as const,
    encode,
    decode,
  });
}
