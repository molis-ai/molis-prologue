import { deriveOwnerNamespaceDigest } from "./identity.js";
import type { OwnerScope } from "./identity.js";
import { sha256Digest } from "./sha256.js";
import { createRuntimeHostError } from "./runtime-error.js";
import type {
  AtomicBatchCommitInput,
  AtomicBatchInspectInput,
  CanonicalStoreData,
  StoreCommit,
  AtomicCommitRecoveryInput,
} from "./store.js";

type WithoutAtomicCommitControl<T> = T extends unknown
  ? Readonly<Omit<T, "idempotencyKey" | "inputFingerprint">>
  : never;

export type AtomicCommitFingerprintInput<T extends CanonicalStoreData> =
  WithoutAtomicCommitControl<StoreCommit<T>>;

type AtomicDigest = `sha256:${string}`;

type ClosedDataSnapshot = Readonly<{
  entries: readonly Readonly<{ key: string; value: unknown }>[];
}>;

type PreparedOwner = Readonly<{
  owner: OwnerScope;
  ownerDigest: AtomicDigest;
}>;

type PreparedCodec = Readonly<{
  codecId: string;
  codecVersion: number;
  encode: (value: Readonly<CanonicalStoreData>) => unknown;
  decode: (bytes: Uint8Array) => unknown;
}>;

type PreparedLiveValue = Readonly<{
  bytes: Uint8Array;
  valueDigest: AtomicDigest;
}>;

export type AtomicBatchCommitSnapshotItem = Readonly<{
  id: string;
  expectedRevision: number;
  value: PreparedLiveValue;
  inputFingerprint: AtomicDigest;
}>;

export type AtomicBatchCommitSnapshot = Readonly<{
  owner: OwnerScope;
  ownerDigest: AtomicDigest;
  kind: string;
  codec: PreparedCodec;
  items: readonly AtomicBatchCommitSnapshotItem[];
  idempotencyKey: string;
  inputFingerprint: AtomicDigest;
}>;

export type AtomicBatchInspectSnapshotItem = Readonly<{
  id: string;
  expectedRevision: number;
  valueDigest: AtomicDigest;
  inputFingerprint: AtomicDigest;
}>;

export type AtomicBatchInspectSnapshot = Readonly<{
  owner: OwnerScope;
  ownerDigest: AtomicDigest;
  kind: string;
  codecId: string;
  codecVersion: number;
  items: readonly AtomicBatchInspectSnapshotItem[];
  idempotencyKey: string;
  inputFingerprint: AtomicDigest;
}>;

type PreparedLease = Readonly<{
  key: string;
  fence: bigint;
}>;

type AtomicCommitIdentity = Readonly<{
  ownerDigest: AtomicDigest;
  kind: string;
  id: string;
  expectedRevision: number;
  codecId: string;
  codecVersion: number;
  valueDigest: AtomicDigest | null;
  lease: PreparedLease | undefined;
}>;

export type AtomicBatchFingerprintItem = Readonly<{
  id: string;
  expectedRevision: number;
  valueDigest: AtomicDigest;
  inputFingerprint: AtomicDigest;
}>;

export type AtomicBatchFingerprintIdentity = Readonly<{
  ownerDigest: AtomicDigest;
  kind: string;
  codecId: string;
  codecVersion: number;
  items: readonly AtomicBatchFingerprintItem[];
}>;

type PreparedCommitCore = Readonly<{
  owner: OwnerScope;
  ownerDigest: AtomicDigest;
  kind: string;
  id: string;
  expectedRevision: number;
  codec: PreparedCodec;
  value: PreparedLiveValue | null;
  lease: PreparedLease | undefined;
  fingerprint: AtomicDigest;
}>;

type PreparedRecoveryCommit = Readonly<{
  owner: OwnerScope;
  ownerDigest: AtomicDigest;
  kind: string;
  id: string;
  expectedRevision: number;
  codecId: string;
  codecVersion: number;
  valueDigest: AtomicDigest | null;
  lease: PreparedLease | undefined;
  idempotencyKey: string;
  inputFingerprint: AtomicDigest;
  fingerprint: AtomicDigest;
}>;

const TEXT_ENCODER = new TextEncoder();
const MAX_REVISION = 2_147_483_647;
const MAX_LEASE_FENCE = 18_446_744_073_709_551_615n;
const MAX_ENCODED_BYTES = 1_048_576;
const KIND_PATTERN = /^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const CURSOR_PATTERN = /^atomic-cursor:[a-f0-9]{64}$/;

function hostFault(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
}

function isPlainObject(input: unknown): input is object {
  if (typeof input !== "object" || input === null) {
    return false;
  }
  try {
    return Object.getPrototypeOf(input) === Object.prototype;
  } catch {
    return false;
  }
}

function readClosedDataObject(
  input: unknown,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[] = [],
): ClosedDataSnapshot | undefined {
  if (!isPlainObject(input)) {
    return undefined;
  }

  try {
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length < requiredKeys.length || ownKeys.length > requiredKeys.length + optionalKeys.length) {
      return undefined;
    }

    const values = new Map<string, unknown>();
    for (const ownKey of ownKeys) {
      if (
        typeof ownKey !== "string" ||
        (!requiredKeys.includes(ownKey) && !optionalKeys.includes(ownKey)) ||
        values.has(ownKey)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, ownKey);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.set(ownKey, descriptor.value);
    }

    for (const key of requiredKeys) {
      if (!values.has(key)) {
        return undefined;
      }
    }
    return Object.freeze({
      entries: Object.freeze(
        [...values].map(([key, value]) => Object.freeze({ key, value })),
      ),
    });
  } catch {
    return undefined;
  }
}

function snapshotHas(snapshot: ClosedDataSnapshot, key: string): boolean {
  return snapshot.entries.some((entry) => entry.key === key);
}

function snapshotValue(snapshot: ClosedDataSnapshot, key: string): unknown {
  return snapshot.entries.find((entry) => entry.key === key)?.value;
}

function readOwnDataValue(input: unknown, key: string): unknown {
  if ((typeof input !== "object" || input === null) && typeof input !== "function") {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function readDenseArray(
  input: unknown,
  minimum: number,
  maximum: number,
): readonly unknown[] | undefined {
  if (!Array.isArray(input)) {
    return undefined;
  }
  try {
    if (
      Object.getPrototypeOf(input) !== Array.prototype ||
      input.length < minimum ||
      input.length > maximum
    ) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== input.length + 1) {
      return undefined;
    }
    const output: unknown[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      output.push(descriptor.value);
    }
    const length = Object.getOwnPropertyDescriptor(input, "length");
    if (!length || !("value" in length) || length.value !== input.length) {
      return undefined;
    }
    return Object.freeze(output);
  } catch {
    return undefined;
  }
}

function hasUtf8ByteLength(value: string, minimum: number, maximum: number): boolean {
  const byteLength = TEXT_ENCODER.encode(value).byteLength;
  return byteLength >= minimum && byteLength <= maximum;
}

function matchesExactly(pattern: RegExp, value: string): boolean {
  const match = pattern.exec(value);
  return match !== null && match[0] === value;
}

function isKind(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 128) &&
    matchesExactly(KIND_PATTERN, value);
}

function isReservedAtomicBatchKind(value: string): boolean {
  return value === "permission-snapshot"
    || value === "result-resource-head"
    || value === "result-resource-use"
    || value === "result-resource-refgate"
    || value === "model-network-dispatch"
    || value === "authorization-grant"
    || value === "storage-txn-handle";
}

function isCanonicalAtomicBatchKind(value: unknown): value is string {
  return isKind(value) && !isReservedAtomicBatchKind(value);
}

function isKey(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 256) &&
    matchesExactly(KEY_PATTERN, value);
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= MAX_REVISION;
}

function isPositiveRevision(value: unknown): value is number {
  return isRevision(value) && value >= 1;
}

function isCodecVersion(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= MAX_REVISION;
}

function isDigest(value: unknown): value is AtomicDigest {
  return typeof value === "string" && matchesExactly(DIGEST_PATTERN, value);
}

function isLeaseFence(value: unknown): value is bigint {
  return typeof value === "bigint" && value >= 0n && value <= MAX_LEASE_FENCE;
}

function isLimit(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= 200;
}

function isCursor(value: unknown): value is string {
  return typeof value === "string" && matchesExactly(CURSOR_PATTERN, value);
}

function isExactUint8Array(value: unknown): value is Uint8Array {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  try {
    return Object.getPrototypeOf(value) === Uint8Array.prototype &&
      value instanceof Uint8Array &&
      typeof value.byteLength === "number";
  } catch {
    return false;
  }
}

function copyEncodedBytes(value: unknown): Uint8Array {
  if (!isExactUint8Array(value)) {
    return hostFault();
  }
  try {
    if (value.byteLength < 0 || value.byteLength > MAX_ENCODED_BYTES) {
      return hostFault();
    }
    return new Uint8Array(value);
  } catch {
    return hostFault();
  }
}

function copiedStoredBytes(value: Uint8Array): Uint8Array {
  if (!isExactUint8Array(value) || value.byteLength < 0 || value.byteLength > MAX_ENCODED_BYTES) {
    return hostFault();
  }
  try {
    return new Uint8Array(value);
  } catch {
    return hostFault();
  }
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) {
    return false;
  }
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}

function cloneCanonicalValue(input: unknown): CanonicalStoreData {
  const cloned = new WeakMap<object, object>();
  const active = new WeakSet<object>();

  const cloneNode = (value: unknown, nested: boolean): unknown => {
    if (value === null) {
      if (nested) {
        return null;
      }
      return hostFault();
    }
    if (typeof value === "boolean" || typeof value === "string") {
      return value;
    }
    if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        return hostFault();
      }
      return value;
    }
    if (typeof value !== "object") {
      return hostFault();
    }

    if (active.has(value)) {
      return hostFault();
    }
    const existing = cloned.get(value);
    if (existing !== undefined) {
      return existing;
    }

    try {
      if (Array.isArray(value)) {
        if (Object.getPrototypeOf(value) !== Array.prototype) {
          return hostFault();
        }
        const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length");
        if (
          !lengthDescriptor ||
          !("value" in lengthDescriptor) ||
          typeof lengthDescriptor.value !== "number" ||
          !Number.isSafeInteger(lengthDescriptor.value) ||
          lengthDescriptor.value < 0
        ) {
          return hostFault();
        }
        const length = lengthDescriptor.value;
        const ownKeys = Reflect.ownKeys(value);
        if (ownKeys.length !== length + 1) {
          return hostFault();
        }
        for (const ownKey of ownKeys) {
          if (ownKey === "length") {
            continue;
          }
          if (typeof ownKey !== "string" || !/^(?:0|[1-9][0-9]*)$/.test(ownKey)) {
            return hostFault();
          }
          const index = Number(ownKey);
          if (!Number.isSafeInteger(index) || index < 0 || index >= length) {
            return hostFault();
          }
          const descriptor = Object.getOwnPropertyDescriptor(value, ownKey);
          if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
            return hostFault();
          }
        }

        const output: unknown[] = new Array(length);
        cloned.set(value, output);
        active.add(value);
        try {
          for (let index = 0; index < length; index += 1) {
            const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
            if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
              return hostFault();
            }
            Object.defineProperty(output, String(index), {
              configurable: true,
              enumerable: true,
              value: cloneNode(descriptor.value, true),
              writable: true,
            });
          }
        } finally {
          active.delete(value);
        }
        return Object.freeze(output);
      }

      if (Object.getPrototypeOf(value) !== Object.prototype) {
        return hostFault();
      }
      const ownKeys = Reflect.ownKeys(value);
      const output: { [key: string]: unknown } = {};
      cloned.set(value, output);
      active.add(value);
      try {
        for (const ownKey of ownKeys) {
          if (typeof ownKey !== "string") {
            return hostFault();
          }
          const descriptor = Object.getOwnPropertyDescriptor(value, ownKey);
          if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
            return hostFault();
          }
          Object.defineProperty(output, ownKey, {
            configurable: true,
            enumerable: true,
            value: cloneNode(descriptor.value, true),
            writable: true,
          });
        }
      } finally {
        active.delete(value);
      }
      return Object.freeze(output);
    } catch {
      return hostFault();
    }
  };

  return cloneNode(input, false) as CanonicalStoreData;
}

function readOwner(input: unknown): PreparedOwner {
  const values = readClosedDataObject(input, ["appId", "ownerSubjectId"]);
  if (!values) {
    return hostFault();
  }
  const appId = snapshotValue(values, "appId");
  const ownerSubjectId = snapshotValue(values, "ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") {
    return hostFault();
  }
  try {
    const owner = Object.freeze({ appId, ownerSubjectId }) as OwnerScope;
    const ownerDigest = deriveOwnerNamespaceDigest(owner);
    if (!isDigest(ownerDigest)) {
      return hostFault();
    }
    return Object.freeze({ owner, ownerDigest });
  } catch {
    return hostFault();
  }
}

function readCodec(input: unknown): PreparedCodec {
  const values = readClosedDataObject(input, ["codecId", "codecVersion", "encode", "decode"]);
  if (!values) {
    return hostFault();
  }
  const codecId = snapshotValue(values, "codecId");
  const codecVersion = snapshotValue(values, "codecVersion");
  const encode = snapshotValue(values, "encode");
  const decode = snapshotValue(values, "decode");
  if (!isKind(codecId) || !isCodecVersion(codecVersion) || typeof encode !== "function" || typeof decode !== "function") {
    return hostFault();
  }
  const receiver = Object.freeze({ codecId, codecVersion, encode, decode });
  return Object.freeze({
    codecId,
    codecVersion,
    encode: (value: Readonly<CanonicalStoreData>) => Reflect.apply(encode, receiver, [value]),
    decode: (bytes: Uint8Array) => Reflect.apply(decode, receiver, [bytes]),
  });
}

function prepareLiveValue(codec: PreparedCodec, source: unknown): PreparedLiveValue {
  try {
    const frozenSource = cloneCanonicalValue(source);
    const first = copyEncodedBytes(codec.encode(frozenSource));
    const second = copyEncodedBytes(codec.encode(frozenSource));
    if (!equalBytes(first, second)) {
      return hostFault();
    }
    const decoded = cloneCanonicalValue(codec.decode(new Uint8Array(first)));
    const encodedRoundTrip = copyEncodedBytes(codec.encode(decoded));
    if (!equalBytes(first, encodedRoundTrip)) {
      return hostFault();
    }
    return Object.freeze({
      bytes: new Uint8Array(first),
      valueDigest: sha256Digest(first),
    });
  } catch {
    return hostFault();
  }
}

function jsonString(value: string): string {
  return JSON.stringify(value);
}

function commitFingerprintPreimage(input: AtomicCommitIdentity): Uint8Array {
  const valueDigest = input.valueDigest === null ? "null" : jsonString(input.valueDigest);
  const leaseKey = input.lease === undefined ? "null" : jsonString(input.lease.key);
  const leaseFence = input.lease === undefined ? "null" : jsonString(input.lease.fence.toString(10));
  const canonicalJson =
    `{"ownerDigest":${jsonString(input.ownerDigest)},` +
    `"kind":${jsonString(input.kind)},` +
    `"id":${jsonString(input.id)},` +
    `"expectedRevision":${input.expectedRevision},` +
    `"codecId":${jsonString(input.codecId)},` +
    `"codecVersion":${input.codecVersion},` +
    `"valueDigest":${valueDigest},` +
    `"leaseKey":${leaseKey},` +
    `"leaseFence":${leaseFence}}`;
  return TEXT_ENCODER.encode(`prologue-atomic-commit-v1\0${canonicalJson}`);
}

export function hashAtomicCommitIdentity(input: AtomicCommitIdentity): `sha256:${string}` {
  return sha256Digest(commitFingerprintPreimage(input));
}

function atomicBatchFingerprintPreimage(input: AtomicBatchFingerprintIdentity): Uint8Array {
  let items = "[";
  for (let index = 0; index < input.items.length; index += 1) {
    const item = input.items[index];
    if (!item) {
      return hostFault();
    }
    if (index > 0) {
      items += ",";
    }
    items +=
      `{"id":${jsonString(item.id)},` +
      `"expectedRevision":${item.expectedRevision},` +
      `"valueDigest":${jsonString(item.valueDigest)},` +
      `"inputFingerprint":${jsonString(item.inputFingerprint)}}`;
  }
  items += "]";
  const canonicalJson =
    `{"ownerDigest":${jsonString(input.ownerDigest)},` +
    `"kind":${jsonString(input.kind)},` +
    `"codecId":${jsonString(input.codecId)},` +
    `"codecVersion":${input.codecVersion},` +
    `"itemCount":${input.items.length},` +
    `"items":${items}}`;
  return TEXT_ENCODER.encode(`prologue-atomic-batch-commit-v1\0${canonicalJson}`);
}

export function hashAtomicBatchCommitIdentity(
  input: AtomicBatchFingerprintIdentity,
): `sha256:${string}` {
  if (
    !isDigest(input.ownerDigest) ||
    !isCanonicalAtomicBatchKind(input.kind) ||
    !isKind(input.codecId) ||
    !isCodecVersion(input.codecVersion) ||
    !Array.isArray(input.items) ||
    input.items.length < 1 ||
    input.items.length > 100
  ) {
    return hostFault();
  }
  const seen = new Set<string>();
  for (const item of input.items) {
    if (
      !isKey(item.id) ||
      !isRevision(item.expectedRevision) ||
      !isDigest(item.valueDigest) ||
      !isDigest(item.inputFingerprint) ||
      seen.has(item.id)
    ) {
      return hostFault();
    }
    seen.add(item.id);
  }
  return sha256Digest(atomicBatchFingerprintPreimage(input));
}

function batchFingerprint(input: Readonly<{
  ownerDigest: AtomicDigest;
  kind: string;
  codecId: string;
  codecVersion: number;
  items: readonly Readonly<{
    id: string;
    expectedRevision: number;
    valueDigest: AtomicDigest;
    inputFingerprint: AtomicDigest;
  }>[];
}>): AtomicDigest {
  return hashAtomicBatchCommitIdentity(Object.freeze({
    ownerDigest: input.ownerDigest,
    kind: input.kind,
    codecId: input.codecId,
    codecVersion: input.codecVersion,
    items: Object.freeze(input.items.map((item) => Object.freeze({ ...item }))),
  }));
}

export function snapshotAtomicBatchCommitInput(
  input: unknown,
): AtomicBatchCommitSnapshot {
  const values = readClosedDataObject(
    input,
    ["owner", "kind", "codec", "items", "idempotencyKey", "inputFingerprint"],
  );
  if (!values) {
    return hostFault();
  }
  const owner = readOwner(snapshotValue(values, "owner"));
  const kind = snapshotValue(values, "kind");
  if (!isCanonicalAtomicBatchKind(kind)) {
    return hostFault();
  }
  const codec = readCodec(snapshotValue(values, "codec"));
  const sourceItems = readDenseArray(snapshotValue(values, "items"), 1, 100);
  const idempotencyKey = snapshotValue(values, "idempotencyKey");
  const inputFingerprint = snapshotValue(values, "inputFingerprint");
  if (!sourceItems || !isKey(idempotencyKey) || !isDigest(inputFingerprint)) {
    return hostFault();
  }
  const seen = new Set<string>();
  const items: AtomicBatchCommitSnapshotItem[] = [];
  for (const sourceItem of sourceItems) {
    const item = readClosedDataObject(
      sourceItem,
      ["id", "expectedRevision", "value", "inputFingerprint"],
    );
    if (!item) {
      return hostFault();
    }
    const id = snapshotValue(item, "id");
    const expectedRevision = snapshotValue(item, "expectedRevision");
    const callerFingerprint = snapshotValue(item, "inputFingerprint");
    if (
      !isKey(id) ||
      !isRevision(expectedRevision) ||
      !isDigest(callerFingerprint) ||
      seen.has(id)
    ) {
      return hostFault();
    }
    seen.add(id);
    const value = prepareLiveValue(codec, snapshotValue(item, "value"));
    const expectedFingerprint = hashAtomicCommitIdentity(Object.freeze({
      ownerDigest: owner.ownerDigest,
      kind,
      id,
      expectedRevision,
      codecId: codec.codecId,
      codecVersion: codec.codecVersion,
      valueDigest: value.valueDigest,
      lease: undefined,
    }));
    if (callerFingerprint !== expectedFingerprint) {
      return hostFault();
    }
    items.push(Object.freeze({
      id,
      expectedRevision,
      value,
      inputFingerprint: callerFingerprint,
    }));
  }
  const frozenItems = Object.freeze(items.slice());
  const expectedBatchFingerprint = batchFingerprint({
    ownerDigest: owner.ownerDigest,
    kind,
    codecId: codec.codecId,
    codecVersion: codec.codecVersion,
    items: frozenItems.map((item) => Object.freeze({
      id: item.id,
      expectedRevision: item.expectedRevision,
      valueDigest: item.value.valueDigest,
      inputFingerprint: item.inputFingerprint,
    })),
  });
  if (inputFingerprint !== expectedBatchFingerprint) {
    return hostFault();
  }
  return Object.freeze({
    owner: owner.owner,
    ownerDigest: owner.ownerDigest,
    kind,
    codec,
    items: frozenItems,
    idempotencyKey,
    inputFingerprint,
  });
}

export function restoreAtomicBatchCommitInput(
  snapshot: AtomicBatchCommitSnapshot,
): AtomicBatchCommitInput<CanonicalStoreData> {
  const encoded = Object.freeze(snapshot.items.map((item) => new Uint8Array(item.value.bytes)));
  const values = Object.freeze(snapshot.items.map((_, index) => Object.freeze({ index })));
  const codec = Object.freeze({
    codecId: snapshot.codec.codecId,
    codecVersion: snapshot.codec.codecVersion,
    encode(value: Readonly<CanonicalStoreData>): Uint8Array {
      if (!isPlainObject(value)) {
        return hostFault();
      }
      const index = readOwnDataValue(value, "index");
      if (!isRevision(index) || index >= encoded.length) {
        return hostFault();
      }
      return new Uint8Array(encoded[index] as Uint8Array);
    },
    decode(bytes: Uint8Array): CanonicalStoreData {
      const found = encoded.findIndex((candidate) => equalBytes(candidate, bytes));
      if (found < 0) {
        return hostFault();
      }
      return values[found] as CanonicalStoreData;
    },
  });
  return Object.freeze({
    owner: snapshot.owner,
    kind: snapshot.kind,
    codec,
    items: Object.freeze(snapshot.items.map((item, index) => Object.freeze({
      id: item.id,
      expectedRevision: item.expectedRevision,
      value: values[index] as CanonicalStoreData,
      inputFingerprint: item.inputFingerprint,
    }))),
    idempotencyKey: snapshot.idempotencyKey,
    inputFingerprint: snapshot.inputFingerprint,
  });
}

export function snapshotAtomicBatchInspectInput(
  input: unknown,
): AtomicBatchInspectSnapshot {
  const values = readClosedDataObject(
    input,
    ["owner", "kind", "codecId", "codecVersion", "items", "idempotencyKey", "inputFingerprint"],
  );
  if (!values) {
    return hostFault();
  }
  const owner = readOwner(snapshotValue(values, "owner"));
  const kind = snapshotValue(values, "kind");
  if (!isCanonicalAtomicBatchKind(kind)) {
    return hostFault();
  }
  const codecId = snapshotValue(values, "codecId");
  const codecVersion = snapshotValue(values, "codecVersion");
  const sourceItems = readDenseArray(snapshotValue(values, "items"), 1, 100);
  const idempotencyKey = snapshotValue(values, "idempotencyKey");
  const inputFingerprint = snapshotValue(values, "inputFingerprint");
  if (
    !isKind(codecId) ||
    !isCodecVersion(codecVersion) ||
    !sourceItems ||
    !isKey(idempotencyKey) ||
    !isDigest(inputFingerprint)
  ) {
    return hostFault();
  }
  const seen = new Set<string>();
  const items: AtomicBatchInspectSnapshotItem[] = [];
  for (const sourceItem of sourceItems) {
    const item = readClosedDataObject(
      sourceItem,
      ["id", "expectedRevision", "valueDigest", "inputFingerprint"],
    );
    if (!item) {
      return hostFault();
    }
    const id = snapshotValue(item, "id");
    const expectedRevision = snapshotValue(item, "expectedRevision");
    const valueDigest = snapshotValue(item, "valueDigest");
    const callerFingerprint = snapshotValue(item, "inputFingerprint");
    if (
      !isKey(id) ||
      !isRevision(expectedRevision) ||
      !isDigest(valueDigest) ||
      !isDigest(callerFingerprint) ||
      seen.has(id)
    ) {
      return hostFault();
    }
    seen.add(id);
    const expectedFingerprint = hashAtomicCommitIdentity(Object.freeze({
      ownerDigest: owner.ownerDigest,
      kind,
      id,
      expectedRevision,
      codecId,
      codecVersion,
      valueDigest,
      lease: undefined,
    }));
    if (callerFingerprint !== expectedFingerprint) {
      return hostFault();
    }
    items.push(Object.freeze({
      id,
      expectedRevision,
      valueDigest,
      inputFingerprint: callerFingerprint,
    }));
  }
  const frozenItems = Object.freeze(items.slice());
  const expectedBatchFingerprint = batchFingerprint({
    ownerDigest: owner.ownerDigest,
    kind,
    codecId,
    codecVersion,
    items: frozenItems,
  });
  if (inputFingerprint !== expectedBatchFingerprint) {
    return hostFault();
  }
  return Object.freeze({
    owner: owner.owner,
    ownerDigest: owner.ownerDigest,
    kind,
    codecId,
    codecVersion,
    items: frozenItems,
    idempotencyKey,
    inputFingerprint,
  });
}

export function restoreAtomicBatchInspectInput(
  snapshot: AtomicBatchInspectSnapshot,
): AtomicBatchInspectInput {
  return Object.freeze({
    owner: snapshot.owner,
    kind: snapshot.kind,
    codecId: snapshot.codecId,
    codecVersion: snapshot.codecVersion,
    items: Object.freeze(snapshot.items.map((item) => Object.freeze({ ...item }))),
    idempotencyKey: snapshot.idempotencyKey,
    inputFingerprint: snapshot.inputFingerprint,
  });
}

function readPreparedLease(values: ClosedDataSnapshot): PreparedLease | undefined {
  const hasLeaseKey = snapshotHas(values, "leaseKey");
  const hasLeaseFence = snapshotHas(values, "leaseFence");
  if (hasLeaseKey !== hasLeaseFence) {
    return hostFault();
  }
  if (!hasLeaseKey) {
    return undefined;
  }
  const key = snapshotValue(values, "leaseKey");
  const fence = snapshotValue(values, "leaseFence");
  if (!isKey(key) || !isLeaseFence(fence)) {
    return hostFault();
  }
  return Object.freeze({ key, fence });
}

function prepareCommitCoreFromSnapshot(
  values: ClosedDataSnapshot,
  controls: "present" | "absent",
): PreparedCommitCore {
  const owner = readOwner(snapshotValue(values, "owner"));
  const kind = snapshotValue(values, "kind");
  const id = snapshotValue(values, "id");
  const expectedRevision = snapshotValue(values, "expectedRevision");
  const codec = readCodec(snapshotValue(values, "codec"));
  const lease = readPreparedLease(values);
  if (!isKind(kind) || !isKey(id) || !isRevision(expectedRevision)) {
    return hostFault();
  }
  if (controls === "present") {
    const idempotencyKey = snapshotValue(values, "idempotencyKey");
    const inputFingerprint = snapshotValue(values, "inputFingerprint");
    if (!isKey(idempotencyKey) || !isDigest(inputFingerprint)) {
      return hostFault();
    }
  }

  const sourceValue = snapshotValue(values, "value");
  const value = sourceValue === null ? null : prepareLiveValue(codec, sourceValue);
  const base: Omit<PreparedCommitCore, "fingerprint"> = Object.freeze({
    owner: owner.owner,
    ownerDigest: owner.ownerDigest,
    kind,
    id,
    expectedRevision,
    codec,
    value,
    lease,
  });
  const identity: AtomicCommitIdentity = Object.freeze({
    ownerDigest: base.ownerDigest,
    kind: base.kind,
    id: base.id,
    expectedRevision: base.expectedRevision,
    codecId: base.codec.codecId,
    codecVersion: base.codec.codecVersion,
    valueDigest: base.value?.valueDigest ?? null,
    lease: base.lease,
  });
  return Object.freeze({
    ...base,
    fingerprint: hashAtomicCommitIdentity(identity),
  });
}

function prepareRecoveryCommit(input: unknown): PreparedRecoveryCommit {
  const values = readClosedDataObject(
    input,
    [
      "owner",
      "kind",
      "id",
      "expectedRevision",
      "codecId",
      "codecVersion",
      "valueDigest",
      "idempotencyKey",
      "inputFingerprint",
    ],
    ["leaseKey", "leaseFence"],
  );
  if (!values) {
    return hostFault();
  }
  const owner = readOwner(snapshotValue(values, "owner"));
  const kind = snapshotValue(values, "kind");
  const id = snapshotValue(values, "id");
  const expectedRevision = snapshotValue(values, "expectedRevision");
  const codecId = snapshotValue(values, "codecId");
  const codecVersion = snapshotValue(values, "codecVersion");
  const valueDigest = snapshotValue(values, "valueDigest");
  const idempotencyKey = snapshotValue(values, "idempotencyKey");
  const inputFingerprint = snapshotValue(values, "inputFingerprint");
  const lease = readPreparedLease(values);
  if (
    !isKind(kind) ||
    !isKey(id) ||
    !isRevision(expectedRevision) ||
    !isKind(codecId) ||
    !isCodecVersion(codecVersion) ||
    (valueDigest !== null && !isDigest(valueDigest)) ||
    !isKey(idempotencyKey) ||
    !isDigest(inputFingerprint)
  ) {
    return hostFault();
  }
  const identity: AtomicCommitIdentity = Object.freeze({
    ownerDigest: owner.ownerDigest,
    kind,
    id,
    expectedRevision,
    codecId,
    codecVersion,
    valueDigest,
    lease,
  });
  return Object.freeze({
    owner: owner.owner,
    ...identity,
    idempotencyKey,
    inputFingerprint,
    fingerprint: hashAtomicCommitIdentity(identity),
  });
}

function prepareCommitCore(input: unknown, controls: "present" | "absent"): PreparedCommitCore {
  const requiredKeys = controls === "present"
    ? ["owner", "kind", "id", "expectedRevision", "value", "codec", "idempotencyKey", "inputFingerprint"]
    : ["owner", "kind", "id", "expectedRevision", "value", "codec"];
  const values = readClosedDataObject(input, requiredKeys, ["leaseKey", "leaseFence"]);
  if (!values) {
    return hostFault();
  }
  return prepareCommitCoreFromSnapshot(values, controls);
}

/**
 * Computes the frozen CTR-ITEM-02-003 commit digest without accepting an
 * idempotency key or caller-supplied fingerprint.
 */
export function computeAtomicCommitFingerprint<T extends CanonicalStoreData>(
  input: AtomicCommitFingerprintInput<T> | AtomicCommitRecoveryInput,
): `sha256:${string}` {
  try {
    const recoveryShape = readClosedDataObject(
      input,
      [
        "owner",
        "kind",
        "id",
        "expectedRevision",
        "codecId",
        "codecVersion",
        "valueDigest",
        "idempotencyKey",
        "inputFingerprint",
      ],
      ["leaseKey", "leaseFence"],
    );
    if (recoveryShape) {
      return prepareRecoveryCommit(input).fingerprint;
    }
    return prepareCommitCore(input, "absent").fingerprint;
  } catch {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
}
