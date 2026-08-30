import { deriveOwnerNamespaceDigest } from "../kernel/identity.js";
import { sha256Digest, sha256Hex } from "../kernel/sha256.js";
import { createRuntimeHostError } from "../kernel/runtime-error.js";
import type { RuntimeHostErrorCode } from "../kernel/runtime-error.js";
import type { ExactRef, OwnerScope } from "../kernel/identity.js";
import {
  ATOMIC_BATCH_STORE,
  ATOMIC_COMMIT_RECOVERY_INSPECTION,
  type AtomicBatchCapableStore,
  type AtomicBatchCommitInput,
  type AtomicBatchCommitResult,
  type AtomicBatchInspectInput,
  type AtomicBatchInspection,
  type AtomicBatchItemReceipt,
  type AtomicBatchReceipt,
  type AtomicCommitRecoveryInput,
  type AtomicCommitRecoveryInspection,
  type AtomicRecoveryReceipt,
  type AtomicStorePort,
  type AtomicTargetFact,
  type CanonicalStoreData,
  type RecoveryInspectableAtomicStore,
  type StablePage,
  type StoreCommit,
  type StoreCommitReceipt,
  type StoredEnvelope,
  type StoreGet,
  type StoreList,
} from "../kernel/store.js";
import {
  computeAtomicCommitFingerprint,
  hashAtomicCommitIdentity,
  restoreAtomicBatchCommitInput,
  restoreAtomicBatchInspectInput,
  snapshotAtomicBatchCommitInput,
  snapshotAtomicBatchInspectInput,
  type AtomicBatchCommitSnapshot,
  type AtomicBatchInspectSnapshot,
} from "../kernel/atomic-commit-fingerprint.js";

export { computeAtomicCommitFingerprint };
export type { AtomicCommitFingerprintInput } from "../kernel/atomic-commit-fingerprint.js";

export interface AtomicStoreKernelOptions {
  readonly cursorEpoch: `sha256:${string}`;
  readonly assertCurrentFence?: (input: Readonly<{
    owner: OwnerScope;
    key: string;
    fence: bigint;
  }>) => void;
}

type AtomicDigest = `sha256:${string}`;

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

type PreparedLease = Readonly<{
  key: string;
  fence: bigint;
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

type PreparedCommit = Readonly<PreparedCommitCore & {
  idempotencyKey: string;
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

type PreparedGet = Readonly<{
  ownerDigest: AtomicDigest;
  kind: string;
  id: string;
  codec: PreparedCodec;
}>;

type PreparedList = Readonly<{
  ownerDigest: AtomicDigest;
  kind: string;
  queryFingerprint: AtomicDigest;
  limit: number;
  cursor: string | undefined;
  hasCursor: boolean;
  codec: PreparedCodec;
}>;

type AtomicRecordState = Readonly<{
  schemaVersion: 1;
  ownerDigest: AtomicDigest;
  kind: string;
  id: string;
  revision: number;
  codecId: string;
  codecVersion: number;
  tombstone: boolean;
  valueBytes: Uint8Array | null;
  valueDigest: AtomicDigest | null;
}>;

type OrdinaryAtomicIdempotencyState = Readonly<{
  schemaVersion: 1;
  operation: "commit";
  ownerDigest: AtomicDigest;
  idempotencyKey: string;
  inputFingerprint: AtomicDigest;
  receipt: StoreCommitReceipt;
}>;

type AtomicBatchIdempotencyState = Readonly<{
  schemaVersion: 1;
  operation: "atomic-batch-commit-v1";
  ownerDigest: AtomicDigest;
  idempotencyKey: string;
  inputFingerprint: AtomicDigest;
  receipt: AtomicBatchReceipt;
}>;

type AtomicIdempotencyState = OrdinaryAtomicIdempotencyState | AtomicBatchIdempotencyState;

type AtomicOperation = AtomicIdempotencyState["operation"];

type AtomicWindowRowState = Readonly<{
  id: string;
  revision: number;
  codecId: string;
  codecVersion: number;
  valueBytes: Uint8Array;
  valueDigest: AtomicDigest;
}>;

type AtomicWindowState = {
  readonly windowSequence: number;
  readonly mutationSequence: number;
  readonly ownerDigest: AtomicDigest;
  readonly kind: string;
  readonly queryFingerprint: AtomicDigest;
  readonly codecId: string;
  readonly codecVersion: number;
  readonly rows: readonly AtomicWindowRowState[];
  readonly snapshotDigest: AtomicDigest;
  status: "reserved" | "active";
  reservationSequence: number;
  activeCursor: string | null;
};

type AtomicCursorState = Readonly<{
  token: string;
  windowSequence: number;
  ownerDigest: AtomicDigest;
  kind: string;
  queryFingerprint: AtomicDigest;
  codecId: string;
  codecVersion: number;
  snapshotDigest: AtomicDigest;
  afterId: string;
  afterRevision: number;
  expiresAfterListSequence: number;
}>;

type PageReservation = Readonly<{
  windowSequence: number;
  reservationSequence: number;
  ownerDigest: AtomicDigest;
  kind: string;
  codec: PreparedCodec;
  snapshotDigest: AtomicDigest;
  rows: readonly AtomicWindowRowState[];
  afterId: string | undefined;
  afterRevision: number | undefined;
  hasMore: boolean;
}>;

type ClosedDataSnapshot = Readonly<{
  entries: readonly Readonly<{ key: string; value: unknown }>[];
}>;

const TEXT_ENCODER = new TextEncoder();
const MAX_REVISION = 2_147_483_647;
const MAX_LEASE_FENCE = 18_446_744_073_709_551_615n;
const MAX_ENCODED_BYTES = 1_048_576;
const MAX_RECORD_ROWS = 4_096;
const MAX_LEDGER_ROWS = 8_192;
const MAX_OPEN_WINDOWS = 32;
const MAX_WINDOW_ROWS = 4_096;
const MAX_WINDOW_BYTES = 8_388_608;
const CURSOR_IDLE_AGE = 64;
const KIND_PATTERN = /^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const CURSOR_PATTERN = /^atomic-cursor:[a-f0-9]{64}$/;

const KERNEL_ERROR_CODES = [
  "RUNTIME_OPTIONS_INVALID",
  "NOT_FOUND",
  "REVISION_CONFLICT",
  "CURSOR_INVALID",
  "STORAGE_CORRUPT",
  "STORAGE_UNAVAILABLE",
  "LEASE_LOST",
  "CLOCK_UNSAFE",
  "IDEMPOTENCY_CONFLICT",
] as const satisfies readonly RuntimeHostErrorCode[];

type KernelErrorCode = (typeof KERNEL_ERROR_CODES)[number];

function hostFault(code: KernelErrorCode, currentRevision?: number): never {
  if (code === "REVISION_CONFLICT") {
    if (currentRevision === undefined) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    throw createRuntimeHostError("REVISION_CONFLICT", Object.freeze({ currentRevision }));
  }
  throw createRuntimeHostError(code);
}

function isKernelErrorCode(value: unknown): value is KernelErrorCode {
  return typeof value === "string" && (KERNEL_ERROR_CODES as readonly string[]).includes(value);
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

function rebuildKnownFault(error: unknown, fallback: KernelErrorCode) {
  const code = readOwnDataValue(error, "code");
  if (!isKernelErrorCode(code)) {
    return createRuntimeHostError(fallback);
  }
  if (code === "REVISION_CONFLICT") {
    const currentRevision = readOwnDataValue(error, "currentRevision");
    if (isRevision(currentRevision)) {
      return createRuntimeHostError("REVISION_CONFLICT", Object.freeze({ currentRevision }));
    }
    return createRuntimeHostError(fallback);
  }
  return rebuildSafeContextFault(code, error);
}

function rebuildSafeContextFault(code: KernelErrorCode, error: unknown) {
  const safeRef = readOwnDataValue(error, "safeRef");
  const causeRef = readOwnDataValue(error, "causeRef");
  const context: { safeRef?: string; causeRef?: string } = {};
  if (typeof safeRef === "string") {
    context.safeRef = safeRef;
  }
  if (typeof causeRef === "string") {
    context.causeRef = causeRef;
  }
  const restored = Object.keys(context).length === 0
    ? createRuntimeHostError(code)
    : createRuntimeHostError(code, Object.freeze(context));
  return restored.code === code ? restored : createRuntimeHostError(code);
}

function rebuildFenceFault(error: unknown) {
  const code = readOwnDataValue(error, "code");
  if (
    code !== "LEASE_LOST" &&
    code !== "CLOCK_UNSAFE" &&
    code !== "STORAGE_CORRUPT" &&
    code !== "STORAGE_UNAVAILABLE"
  ) {
    return createRuntimeHostError("STORAGE_UNAVAILABLE");
  }
  return rebuildSafeContextFault(code, error);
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
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  try {
    if (value.byteLength < 0 || value.byteLength > MAX_ENCODED_BYTES) {
      return hostFault("RUNTIME_OPTIONS_INVALID");
    }
    return new Uint8Array(value);
  } catch {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
}

function copiedStoredBytes(value: Uint8Array): Uint8Array {
  if (!isExactUint8Array(value) || value.byteLength < 0 || value.byteLength > MAX_ENCODED_BYTES) {
    return hostFault("STORAGE_CORRUPT");
  }
  try {
    return new Uint8Array(value);
  } catch {
    return hostFault("STORAGE_CORRUPT");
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
      return hostFault("RUNTIME_OPTIONS_INVALID");
    }
    if (typeof value === "boolean" || typeof value === "string") {
      return value;
    }
    if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        return hostFault("RUNTIME_OPTIONS_INVALID");
      }
      return value;
    }
    if (typeof value !== "object") {
      return hostFault("RUNTIME_OPTIONS_INVALID");
    }

    if (active.has(value)) {
      return hostFault("RUNTIME_OPTIONS_INVALID");
    }
    const existing = cloned.get(value);
    if (existing !== undefined) {
      return existing;
    }

    try {
      if (Array.isArray(value)) {
        if (Object.getPrototypeOf(value) !== Array.prototype) {
          return hostFault("RUNTIME_OPTIONS_INVALID");
        }
        const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length");
        if (
          !lengthDescriptor ||
          !("value" in lengthDescriptor) ||
          typeof lengthDescriptor.value !== "number" ||
          !Number.isSafeInteger(lengthDescriptor.value) ||
          lengthDescriptor.value < 0
        ) {
          return hostFault("RUNTIME_OPTIONS_INVALID");
        }
        const length = lengthDescriptor.value;
        const ownKeys = Reflect.ownKeys(value);
        if (ownKeys.length !== length + 1) {
          return hostFault("RUNTIME_OPTIONS_INVALID");
        }
        for (const ownKey of ownKeys) {
          if (ownKey === "length") {
            continue;
          }
          if (typeof ownKey !== "string" || !/^(?:0|[1-9][0-9]*)$/.test(ownKey)) {
            return hostFault("RUNTIME_OPTIONS_INVALID");
          }
          const index = Number(ownKey);
          if (!Number.isSafeInteger(index) || index < 0 || index >= length) {
            return hostFault("RUNTIME_OPTIONS_INVALID");
          }
          const descriptor = Object.getOwnPropertyDescriptor(value, ownKey);
          if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
            return hostFault("RUNTIME_OPTIONS_INVALID");
          }
        }

        const output: unknown[] = new Array(length);
        cloned.set(value, output);
        active.add(value);
        try {
          for (let index = 0; index < length; index += 1) {
            const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
            if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
              return hostFault("RUNTIME_OPTIONS_INVALID");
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
        return hostFault("RUNTIME_OPTIONS_INVALID");
      }
      const ownKeys = Reflect.ownKeys(value);
      const output: { [key: string]: unknown } = {};
      cloned.set(value, output);
      active.add(value);
      try {
        for (const ownKey of ownKeys) {
          if (typeof ownKey !== "string") {
            return hostFault("RUNTIME_OPTIONS_INVALID");
          }
          const descriptor = Object.getOwnPropertyDescriptor(value, ownKey);
          if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
            return hostFault("RUNTIME_OPTIONS_INVALID");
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
      return hostFault("RUNTIME_OPTIONS_INVALID");
    }
  };

  return cloneNode(input, false) as CanonicalStoreData;
}

function readOwner(input: unknown): PreparedOwner {
  const values = readClosedDataObject(input, ["appId", "ownerSubjectId"]);
  if (!values) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  const appId = snapshotValue(values, "appId");
  const ownerSubjectId = snapshotValue(values, "ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  try {
    const owner = Object.freeze({ appId, ownerSubjectId }) as OwnerScope;
    const ownerDigest = deriveOwnerNamespaceDigest(owner);
    if (!isDigest(ownerDigest)) {
      return hostFault("RUNTIME_OPTIONS_INVALID");
    }
    return Object.freeze({ owner, ownerDigest });
  } catch {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
}

function readCodec(input: unknown): PreparedCodec {
  const values = readClosedDataObject(input, ["codecId", "codecVersion", "encode", "decode"]);
  if (!values) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  const codecId = snapshotValue(values, "codecId");
  const codecVersion = snapshotValue(values, "codecVersion");
  const encode = snapshotValue(values, "encode");
  const decode = snapshotValue(values, "decode");
  if (!isKind(codecId) || !isCodecVersion(codecVersion) || typeof encode !== "function" || typeof decode !== "function") {
    return hostFault("RUNTIME_OPTIONS_INVALID");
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
      return hostFault("RUNTIME_OPTIONS_INVALID");
    }
    const decoded = cloneCanonicalValue(codec.decode(new Uint8Array(first)));
    const encodedRoundTrip = copyEncodedBytes(codec.encode(decoded));
    if (!equalBytes(first, encodedRoundTrip)) {
      return hostFault("RUNTIME_OPTIONS_INVALID");
    }
    return Object.freeze({
      bytes: new Uint8Array(first),
      valueDigest: sha256Digest(first),
    });
  } catch {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
}

function jsonString(value: string): string {
  return JSON.stringify(value);
}

function readPreparedLease(values: ClosedDataSnapshot): PreparedLease | undefined {
  const hasLeaseKey = snapshotHas(values, "leaseKey");
  const hasLeaseFence = snapshotHas(values, "leaseFence");
  if (hasLeaseKey !== hasLeaseFence) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  if (!hasLeaseKey) {
    return undefined;
  }
  const key = snapshotValue(values, "leaseKey");
  const fence = snapshotValue(values, "leaseFence");
  if (!isKey(key) || !isLeaseFence(fence)) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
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
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  if (controls === "present") {
    const idempotencyKey = snapshotValue(values, "idempotencyKey");
    const inputFingerprint = snapshotValue(values, "inputFingerprint");
    if (!isKey(idempotencyKey) || !isDigest(inputFingerprint)) {
      return hostFault("RUNTIME_OPTIONS_INVALID");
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
    return hostFault("RUNTIME_OPTIONS_INVALID");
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
    return hostFault("RUNTIME_OPTIONS_INVALID");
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
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  return prepareCommitCoreFromSnapshot(values, controls);
}

function prepareCommit(input: unknown): PreparedCommit {
  const values = readClosedDataObject(
    input,
    ["owner", "kind", "id", "expectedRevision", "value", "codec", "idempotencyKey", "inputFingerprint"],
    ["leaseKey", "leaseFence"],
  );
  if (!values) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  const core = prepareCommitCoreFromSnapshot(values, "present");
  const idempotencyKey = snapshotValue(values, "idempotencyKey");
  const inputFingerprint = snapshotValue(values, "inputFingerprint");
  if (!isKey(idempotencyKey) || !isDigest(inputFingerprint) || inputFingerprint !== core.fingerprint) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  return Object.freeze({ ...core, idempotencyKey });
}

function prepareGet(input: unknown): PreparedGet {
  const values = readClosedDataObject(input, ["owner", "kind", "id", "codec"]);
  if (!values) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  const owner = readOwner(snapshotValue(values, "owner"));
  const kind = snapshotValue(values, "kind");
  const id = snapshotValue(values, "id");
  const codec = readCodec(snapshotValue(values, "codec"));
  if (!isKind(kind) || !isKey(id)) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  return Object.freeze({ ownerDigest: owner.ownerDigest, kind, id, codec });
}

function prepareList(input: unknown): PreparedList {
  const values = readClosedDataObject(
    input,
    ["owner", "kind", "queryFingerprint", "limit", "codec"],
    ["cursor"],
  );
  if (!values) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  const owner = readOwner(snapshotValue(values, "owner"));
  const kind = snapshotValue(values, "kind");
  const queryFingerprint = snapshotValue(values, "queryFingerprint");
  const limit = snapshotValue(values, "limit");
  const codec = readCodec(snapshotValue(values, "codec"));
  if (!isKind(kind) || !isDigest(queryFingerprint) || !isLimit(limit)) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  const hasCursor = snapshotHas(values, "cursor");
  const cursor = hasCursor ? snapshotValue(values, "cursor") : undefined;
  if (hasCursor && !isCursor(cursor)) {
    return hostFault("CURSOR_INVALID");
  }
  const checkedCursor = hasCursor ? cursor as string : undefined;
  return Object.freeze({
    ownerDigest: owner.ownerDigest,
    kind,
    queryFingerprint,
    limit,
    cursor: checkedCursor,
    hasCursor,
    codec,
  });
}

function nextCounter(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0 || value >= Number.MAX_SAFE_INTEGER) {
    return hostFault("STORAGE_CORRUPT");
  }
  return value + 1;
}

function addCounter(value: number, amount: number): number {
  if (!Number.isSafeInteger(value) || value < 0 || !Number.isSafeInteger(amount) || amount < 0) {
    return hostFault("STORAGE_CORRUPT");
  }
  const next = value + amount;
  if (!Number.isSafeInteger(next)) {
    return hostFault("STORAGE_CORRUPT");
  }
  return next;
}

function frozenRef(kind: string, id: string, revision: number): ExactRef<string> {
  return Object.freeze({ kind, id, revision });
}

function frozenReceipt(input: Readonly<{
  kind: string;
  id: string;
  previousRevision: number;
  revision: number;
  inputFingerprint: AtomicDigest;
  valueDigest: AtomicDigest | null;
  leaseFence: bigint | undefined;
}>): StoreCommitReceipt {
  const base = {
    ref: frozenRef(input.kind, input.id, input.revision),
    previousRevision: input.previousRevision,
    revision: input.revision,
    inputFingerprint: input.inputFingerprint,
    valueDigest: input.valueDigest,
  };
  if (input.leaseFence === undefined) {
    return Object.freeze(base);
  }
  return Object.freeze({ ...base, leaseFence: input.leaseFence });
}

function copyReceipt(receipt: StoreCommitReceipt): StoreCommitReceipt {
  const leaseFence = receipt.leaseFence;
  return frozenReceipt({
    kind: receipt.ref.kind,
    id: receipt.ref.id,
    previousRevision: receipt.previousRevision,
    revision: receipt.revision,
    inputFingerprint: receipt.inputFingerprint as AtomicDigest,
    valueDigest: receipt.valueDigest,
    leaseFence,
  });
}

function assertRecordInvariant(
  record: AtomicRecordState,
  ownerDigest: AtomicDigest,
  kind: string,
  id: string,
): void {
  if (
    record.schemaVersion !== 1 ||
    record.ownerDigest !== ownerDigest ||
    record.kind !== kind ||
    record.id !== id ||
    !isPositiveRevision(record.revision) ||
    !isKind(record.codecId) ||
    !isCodecVersion(record.codecVersion) ||
    typeof record.tombstone !== "boolean"
  ) {
    return hostFault("STORAGE_CORRUPT");
  }
  if (record.tombstone) {
    if (record.valueBytes !== null || record.valueDigest !== null) {
      return hostFault("STORAGE_CORRUPT");
    }
    return;
  }
  if (record.valueBytes === null || record.valueDigest === null || !isDigest(record.valueDigest)) {
    return hostFault("STORAGE_CORRUPT");
  }
  const bytes = copiedStoredBytes(record.valueBytes);
  if (sha256Digest(bytes) !== record.valueDigest) {
    return hostFault("STORAGE_CORRUPT");
  }
}

function hasOwnLeaseFence(receipt: StoreCommitReceipt): boolean {
  return Object.prototype.hasOwnProperty.call(receipt, "leaseFence");
}

function assertLedgerInvariant(
  state: OrdinaryAtomicIdempotencyState,
  ownerDigest: AtomicDigest,
  idempotencyKey: string,
): void {
  const receipt = state.receipt;
  if (
    state.schemaVersion !== 1 ||
    state.operation !== "commit" ||
    state.ownerDigest !== ownerDigest ||
    state.idempotencyKey !== idempotencyKey ||
    !isDigest(state.inputFingerprint) ||
    receipt.inputFingerprint !== state.inputFingerprint ||
    !isKind(receipt.ref.kind) ||
    !isKey(receipt.ref.id) ||
    !isPositiveRevision(receipt.ref.revision) ||
    !isRevision(receipt.previousRevision) ||
    receipt.previousRevision >= MAX_REVISION ||
    receipt.revision !== receipt.ref.revision ||
    receipt.revision !== receipt.previousRevision + 1 ||
    !isDigest(receipt.inputFingerprint) ||
    (receipt.valueDigest !== null && !isDigest(receipt.valueDigest))
  ) {
    return hostFault("STORAGE_CORRUPT");
  }
  if (hasOwnLeaseFence(receipt) && !isLeaseFence(receipt.leaseFence)) {
    return hostFault("STORAGE_CORRUPT");
  }
}

function assertLedgerBoundToCommand(state: OrdinaryAtomicIdempotencyState, command: PreparedCommit): void {
  assertLedgerInvariant(state, command.ownerDigest, command.idempotencyKey);
  const receipt = state.receipt;
  const expectedValueDigest = command.value === null ? null : command.value.valueDigest;
  if (
    command.expectedRevision >= MAX_REVISION ||
    receipt.ref.kind !== command.kind ||
    receipt.ref.id !== command.id ||
    receipt.previousRevision !== command.expectedRevision ||
    receipt.revision !== command.expectedRevision + 1 ||
    receipt.ref.revision !== command.expectedRevision + 1 ||
    receipt.inputFingerprint !== command.fingerprint ||
    receipt.valueDigest !== expectedValueDigest ||
    hasOwnLeaseFence(receipt) !== (command.lease !== undefined) ||
    (command.lease !== undefined && receipt.leaseFence !== command.lease.fence)
  ) {
    return hostFault("STORAGE_CORRUPT");
  }
}

function atomicRecoveryReceipt(
  receipt: StoreCommitReceipt,
  inputFingerprint: AtomicDigest,
): AtomicRecoveryReceipt {
  return Object.freeze({
    ref: frozenRef(receipt.ref.kind, receipt.ref.id, receipt.ref.revision),
    previousRevision: receipt.previousRevision,
    revision: receipt.revision,
    inputFingerprint,
    valueDigest: receipt.valueDigest,
  });
}

function frozenBatchItemReceipt(input: Readonly<{
  kind: string;
  id: string;
  previousRevision: number;
  revision: number;
  inputFingerprint: AtomicDigest;
  valueDigest: AtomicDigest;
}>): AtomicBatchItemReceipt {
  return Object.freeze({
    ref: frozenRef(input.kind, input.id, input.revision),
    previousRevision: input.previousRevision,
    revision: input.revision,
    inputFingerprint: input.inputFingerprint,
    valueDigest: input.valueDigest,
  });
}

function frozenBatchReceipt(
  inputFingerprint: AtomicDigest,
  items: readonly AtomicBatchItemReceipt[],
): AtomicBatchReceipt {
  return Object.freeze({
    schemaVersion: 1,
    inputFingerprint,
    items: Object.freeze(items.map((item) => frozenBatchItemReceipt({
      kind: item.ref.kind,
      id: item.ref.id,
      previousRevision: item.previousRevision,
      revision: item.revision,
      inputFingerprint: item.inputFingerprint,
      valueDigest: item.valueDigest,
    }))),
  });
}

function assertBatchLedgerInvariant(
  state: AtomicBatchIdempotencyState,
  ownerDigest: AtomicDigest,
  idempotencyKey: string,
): void {
  if (
    state.schemaVersion !== 1 ||
    state.operation !== "atomic-batch-commit-v1" ||
    state.ownerDigest !== ownerDigest ||
    state.idempotencyKey !== idempotencyKey ||
    !isDigest(state.inputFingerprint) ||
    state.receipt.schemaVersion !== 1 ||
    state.receipt.inputFingerprint !== state.inputFingerprint ||
    !Array.isArray(state.receipt.items) ||
    state.receipt.items.length < 1 ||
    state.receipt.items.length > 100
  ) {
    return hostFault("STORAGE_CORRUPT");
  }
  const seen = new Set<string>();
  for (const receipt of state.receipt.items) {
    if (
      !isKind(receipt.ref.kind) ||
      !isKey(receipt.ref.id) ||
      seen.has(receipt.ref.id) ||
      !isRevision(receipt.previousRevision) ||
      receipt.previousRevision >= MAX_REVISION ||
      receipt.revision !== receipt.previousRevision + 1 ||
      receipt.ref.revision !== receipt.revision ||
      !isDigest(receipt.inputFingerprint) ||
      !isDigest(receipt.valueDigest)
    ) {
      return hostFault("STORAGE_CORRUPT");
    }
    seen.add(receipt.ref.id);
  }
}

function assertBatchReceiptBound(
  receipt: AtomicBatchReceipt,
  command: AtomicBatchCommitSnapshot | AtomicBatchInspectSnapshot,
): void {
  if (
    receipt.schemaVersion !== 1 ||
    receipt.inputFingerprint !== command.inputFingerprint ||
    receipt.items.length !== command.items.length
  ) {
    return hostFault("STORAGE_CORRUPT");
  }
  for (let index = 0; index < command.items.length; index += 1) {
    const expected = command.items[index];
    const actual = receipt.items[index];
    if (!expected || !actual) {
      return hostFault("STORAGE_CORRUPT");
    }
    const expectedDigest = "value" in expected ? expected.value.valueDigest : expected.valueDigest;
    if (
      actual.ref.kind !== command.kind ||
      actual.ref.id !== expected.id ||
      actual.previousRevision !== expected.expectedRevision ||
      expected.expectedRevision >= MAX_REVISION ||
      actual.revision !== expected.expectedRevision + 1 ||
      actual.ref.revision !== actual.revision ||
      actual.inputFingerprint !== expected.inputFingerprint ||
      actual.valueDigest !== expectedDigest
    ) {
      return hostFault("STORAGE_CORRUPT");
    }
  }
}

function compareRows(left: AtomicWindowRowState, right: AtomicWindowRowState): number {
  if (left.id < right.id) {
    return -1;
  }
  if (left.id > right.id) {
    return 1;
  }
  return left.revision - right.revision;
}

function snapshotPreimage(input: Readonly<{
  cursorEpoch: AtomicDigest;
  windowSequence: number;
  mutationSequence: number;
  ownerDigest: AtomicDigest;
  kind: string;
  queryFingerprint: AtomicDigest;
  codecId: string;
  codecVersion: number;
  rows: readonly AtomicWindowRowState[];
}>): Uint8Array {
  let rows = "[";
  for (let index = 0; index < input.rows.length; index += 1) {
    const row = input.rows[index];
    if (!row) {
      return hostFault("STORAGE_CORRUPT");
    }
    if (index > 0) {
      rows += ",";
    }
    rows +=
      `{"id":${jsonString(row.id)},` +
      `"revision":${row.revision},` +
      `"valueDigest":${jsonString(row.valueDigest)}}`;
  }
  rows += "]";
  const canonicalJson =
    `{"cursorEpoch":${jsonString(input.cursorEpoch)},` +
    `"windowSequence":${input.windowSequence},` +
    `"mutationSequence":${input.mutationSequence},` +
    `"ownerDigest":${jsonString(input.ownerDigest)},` +
    `"kind":${jsonString(input.kind)},` +
    `"queryFingerprint":${jsonString(input.queryFingerprint)},` +
    `"codecId":${jsonString(input.codecId)},` +
    `"codecVersion":${input.codecVersion},` +
    `"rows":${rows}}`;
  return TEXT_ENCODER.encode(`prologue-atomic-snapshot-v1\0${canonicalJson}`);
}

function cursorPreimage(input: Readonly<{
  cursorEpoch: AtomicDigest;
  cursorSequence: number;
  windowSequence: number;
  ownerDigest: AtomicDigest;
  kind: string;
  queryFingerprint: AtomicDigest;
  codecId: string;
  codecVersion: number;
  snapshotDigest: AtomicDigest;
  afterId: string;
  afterRevision: number;
  expiresAfterListSequence: number;
}>): Uint8Array {
  const canonicalJson =
    `{"cursorEpoch":${jsonString(input.cursorEpoch)},` +
    `"cursorSequence":${input.cursorSequence},` +
    `"windowSequence":${input.windowSequence},` +
    `"ownerDigest":${jsonString(input.ownerDigest)},` +
    `"kind":${jsonString(input.kind)},` +
    `"queryFingerprint":${jsonString(input.queryFingerprint)},` +
    `"codecId":${jsonString(input.codecId)},` +
    `"codecVersion":${input.codecVersion},` +
    `"snapshotDigest":${jsonString(input.snapshotDigest)},` +
    `"afterId":${jsonString(input.afterId)},` +
    `"afterRevision":${input.afterRevision},` +
    `"expiresAfterListSequence":${input.expiresAfterListSequence}}`;
  return TEXT_ENCODER.encode(`prologue-atomic-cursor-v1\0${canonicalJson}`);
}

export function createAtomicStoreKernel(
  input: Readonly<AtomicStoreKernelOptions>,
): RecoveryInspectableAtomicStore & AtomicBatchCapableStore {
  const options = readClosedDataObject(input, ["cursorEpoch"], ["assertCurrentFence"]);
  if (!options) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  const cursorEpoch = snapshotValue(options, "cursorEpoch");
  const hasFenceValidator = snapshotHas(options, "assertCurrentFence");
  const assertCurrentFence = hasFenceValidator
    ? snapshotValue(options, "assertCurrentFence")
    : undefined;
  if (!isDigest(cursorEpoch) || (hasFenceValidator && typeof assertCurrentFence !== "function")) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  const fenceValidator = typeof assertCurrentFence === "function" ? assertCurrentFence : undefined;

  const records = new Map<AtomicDigest, Map<string, Map<string, AtomicRecordState>>>();
  const idempotency = new Map<
    AtomicDigest,
    Map<AtomicOperation, Map<string, AtomicIdempotencyState>>
  >();
  const windows = new Map<number, AtomicWindowState>();
  const cursors = new Map<string, AtomicCursorState>();
  const queue: Array<() => void> = [];
  let queueDraining = false;
  let recordRowCount = 0;
  let ledgerRowCount = 0;
  let mutationSequence = 0;
  let windowSequence = 0;
  let cursorSequence = 0;
  let listSequence = 0;
  let reservationSequence = 0;

  const enqueue = <T>(operation: () => T): Promise<T> => {
    let resolvePromise: ((value: T | PromiseLike<T>) => void) | undefined;
    let rejectPromise: ((reason?: unknown) => void) | undefined;
    const promise = new Promise<T>((resolve, reject) => {
      resolvePromise = resolve;
      rejectPromise = reject;
    });
    queue.push(() => {
      try {
        const value = operation();
        resolvePromise?.(value);
      } catch (error) {
        rejectPromise?.(rebuildKnownFault(error, "STORAGE_CORRUPT"));
      }
    });
    if (!queueDraining) {
      queueDraining = true;
      try {
        while (queue.length > 0) {
          const operationToRun = queue.shift();
          if (!operationToRun) {
            return hostFault("STORAGE_CORRUPT");
          }
          operationToRun();
        }
      } finally {
        queueDraining = false;
      }
    }
    return promise;
  };

  const lookupRecord = (ownerDigest: AtomicDigest, kind: string, id: string): AtomicRecordState | undefined =>
    records.get(ownerDigest)?.get(kind)?.get(id);

  const lookupLedger = <T extends AtomicIdempotencyState>(
    ownerDigest: AtomicDigest,
    operation: T["operation"],
    key: string,
  ): T | undefined => idempotency.get(ownerDigest)?.get(operation)?.get(key) as T | undefined;

  const insertLedger = (state: AtomicIdempotencyState): void => {
    let ownerLedger = idempotency.get(state.ownerDigest);
    if (!ownerLedger) {
      ownerLedger = new Map();
      idempotency.set(state.ownerDigest, ownerLedger);
    }
    let operationLedger = ownerLedger.get(state.operation);
    if (!operationLedger) {
      operationLedger = new Map();
      ownerLedger.set(state.operation, operationLedger);
    }
    operationLedger.set(state.idempotencyKey, state);
  };

  const closeWindow = (window: AtomicWindowState): void => {
    if (window.activeCursor !== null) {
      cursors.delete(window.activeCursor);
    }
    windows.delete(window.windowSequence);
  };

  const cleanupExpiredWindows = (): void => {
    for (const [token, cursor] of cursors) {
      if (listSequence > cursor.expiresAfterListSequence) {
        cursors.delete(token);
        const window = windows.get(cursor.windowSequence);
        if (window && window.activeCursor === token) {
          windows.delete(window.windowSequence);
        }
      }
    }
  };

  const assertFence = (command: PreparedCommit): void => {
    if (command.lease === undefined) {
      return;
    }
    if (fenceValidator === undefined) {
      return hostFault("LEASE_LOST");
    }
    try {
      fenceValidator(Object.freeze({
        owner: command.owner,
        key: command.lease.key,
        fence: command.lease.fence,
      }));
    } catch (error) {
      throw rebuildFenceFault(error);
    }
  };

  const commitState = (command: PreparedCommit): StoreCommitReceipt => {
    const retained = lookupLedger<OrdinaryAtomicIdempotencyState>(
      command.ownerDigest,
      "commit",
      command.idempotencyKey,
    );
    if (retained) {
      assertLedgerInvariant(retained, command.ownerDigest, command.idempotencyKey);
      if (retained.inputFingerprint !== command.fingerprint) {
        return hostFault("IDEMPOTENCY_CONFLICT");
      }
      assertLedgerBoundToCommand(retained, command);
      return copyReceipt(retained.receipt);
    }

    assertFence(command);
    const current = lookupRecord(command.ownerDigest, command.kind, command.id);
    if (current) {
      assertRecordInvariant(current, command.ownerDigest, command.kind, command.id);
    }
    if (
      (current === undefined && recordRowCount >= MAX_RECORD_ROWS) ||
      ledgerRowCount >= MAX_LEDGER_ROWS
    ) {
      return hostFault("STORAGE_UNAVAILABLE");
    }

    let nextRevision: number;
    if (current === undefined) {
      if (command.value === null) {
        return hostFault("NOT_FOUND");
      }
      if (command.expectedRevision !== 0) {
        return hostFault("REVISION_CONFLICT", 0);
      }
      nextRevision = 1;
    } else {
      if (current.tombstone && command.value === null) {
        return hostFault("NOT_FOUND");
      }
      if (command.expectedRevision !== current.revision) {
        return hostFault("REVISION_CONFLICT", current.revision);
      }
      if (current.revision >= MAX_REVISION) {
        return hostFault("STORAGE_CORRUPT");
      }
      nextRevision = current.revision + 1;
    }

    const nextMutationSequence = nextCounter(mutationSequence);
    const nextRecord: AtomicRecordState = Object.freeze({
      schemaVersion: 1,
      ownerDigest: command.ownerDigest,
      kind: command.kind,
      id: command.id,
      revision: nextRevision,
      codecId: command.codec.codecId,
      codecVersion: command.codec.codecVersion,
      tombstone: command.value === null,
      valueBytes: command.value === null ? null : new Uint8Array(command.value.bytes),
      valueDigest: command.value === null ? null : command.value.valueDigest,
    });
    assertRecordInvariant(nextRecord, command.ownerDigest, command.kind, command.id);
    const receipt = frozenReceipt({
      kind: command.kind,
      id: command.id,
      previousRevision: command.expectedRevision,
      revision: nextRevision,
      inputFingerprint: command.fingerprint,
      valueDigest: command.value === null ? null : command.value.valueDigest,
      leaseFence: command.lease?.fence,
    });
    const ledger: OrdinaryAtomicIdempotencyState = Object.freeze({
      schemaVersion: 1,
      operation: "commit",
      ownerDigest: command.ownerDigest,
      idempotencyKey: command.idempotencyKey,
      inputFingerprint: command.fingerprint,
      receipt,
    });
    assertLedgerInvariant(ledger, command.ownerDigest, command.idempotencyKey);
    assertLedgerBoundToCommand(ledger, command);

    let ownerRecords = records.get(command.ownerDigest);
    if (!ownerRecords) {
      ownerRecords = new Map();
      records.set(command.ownerDigest, ownerRecords);
    }
    let recordsByKind = ownerRecords.get(command.kind);
    if (!recordsByKind) {
      recordsByKind = new Map();
      ownerRecords.set(command.kind, recordsByKind);
    }
    recordsByKind.set(command.id, nextRecord);
    insertLedger(ledger);
    mutationSequence = nextMutationSequence;
    if (current === undefined) {
      recordRowCount += 1;
    }
    ledgerRowCount += 1;
    return copyReceipt(receipt);
  };

  const assertBatchCurrentRelation = (
    command: AtomicBatchCommitSnapshot | AtomicBatchInspectSnapshot,
    receipt: AtomicBatchReceipt,
  ): void => {
    assertBatchReceiptBound(receipt, command);
    for (let index = 0; index < command.items.length; index += 1) {
      const item = command.items[index];
      const itemReceipt = receipt.items[index];
      if (!item || !itemReceipt) {
        return hostFault("STORAGE_CORRUPT");
      }
      const current = lookupRecord(command.ownerDigest, command.kind, item.id);
      if (!current) {
        return hostFault("STORAGE_CORRUPT");
      }
      assertRecordInvariant(current, command.ownerDigest, command.kind, item.id);
      if (current.revision < itemReceipt.revision) {
        return hostFault("STORAGE_CORRUPT");
      }
      const expectedDigest = "value" in item ? item.value.valueDigest : item.valueDigest;
      const codecId = "codec" in command ? command.codec.codecId : command.codecId;
      const codecVersion = "codec" in command ? command.codec.codecVersion : command.codecVersion;
      if (
        current.revision === itemReceipt.revision &&
        (
          current.tombstone ||
          current.codecId !== codecId ||
          current.codecVersion !== codecVersion ||
          current.valueDigest !== expectedDigest
        )
      ) {
        return hostFault("STORAGE_CORRUPT");
      }
    }
  };

  const commitBatchState = (command: AtomicBatchCommitSnapshot): AtomicBatchCommitResult => {
    const retained = lookupLedger<AtomicBatchIdempotencyState>(
      command.ownerDigest,
      "atomic-batch-commit-v1",
      command.idempotencyKey,
    );
    if (retained) {
      assertBatchLedgerInvariant(retained, command.ownerDigest, command.idempotencyKey);
      if (retained.inputFingerprint !== command.inputFingerprint) {
        return hostFault("IDEMPOTENCY_CONFLICT");
      }
      assertBatchCurrentRelation(command, retained.receipt);
      return Object.freeze({
        kind: "committed",
        receipt: frozenBatchReceipt(retained.receipt.inputFingerprint, retained.receipt.items),
      });
    }

    let newRecordCount = 0;
    for (const item of command.items) {
      const current = lookupRecord(command.ownerDigest, command.kind, item.id);
      if (current) {
        assertRecordInvariant(current, command.ownerDigest, command.kind, item.id);
      } else {
        newRecordCount += 1;
      }
      const currentRevision = current?.revision ?? 0;
      if (currentRevision !== item.expectedRevision) {
        return Object.freeze({
          kind: "revision_conflict",
          id: item.id,
          currentRevision,
        });
      }
      if (item.expectedRevision >= MAX_REVISION) {
        return hostFault("RUNTIME_OPTIONS_INVALID");
      }
    }
    if (recordRowCount + newRecordCount > MAX_RECORD_ROWS || ledgerRowCount >= MAX_LEDGER_ROWS) {
      return hostFault("STORAGE_UNAVAILABLE");
    }

    const nextMutationSequence = nextCounter(mutationSequence);
    const nextRecords: AtomicRecordState[] = [];
    const receipts: AtomicBatchItemReceipt[] = [];
    for (let index = 0; index < command.items.length; index += 1) {
      const item = command.items[index];
      if (!item) {
        return hostFault("STORAGE_CORRUPT");
      }
      const revision = item.expectedRevision + 1;
      nextRecords.push(Object.freeze({
        schemaVersion: 1,
        ownerDigest: command.ownerDigest,
        kind: command.kind,
        id: item.id,
        revision,
        codecId: command.codec.codecId,
        codecVersion: command.codec.codecVersion,
        tombstone: false,
        valueBytes: new Uint8Array(item.value.bytes),
        valueDigest: item.value.valueDigest,
      }));
      receipts.push(frozenBatchItemReceipt({
        kind: command.kind,
        id: item.id,
        previousRevision: item.expectedRevision,
        revision,
        inputFingerprint: item.inputFingerprint,
        valueDigest: item.value.valueDigest,
      }));
    }
    const receipt = frozenBatchReceipt(command.inputFingerprint, receipts);
    const ledger: AtomicBatchIdempotencyState = Object.freeze({
      schemaVersion: 1,
      operation: "atomic-batch-commit-v1",
      ownerDigest: command.ownerDigest,
      idempotencyKey: command.idempotencyKey,
      inputFingerprint: command.inputFingerprint,
      receipt,
    });
    assertBatchLedgerInvariant(ledger, command.ownerDigest, command.idempotencyKey);
    assertBatchReceiptBound(receipt, command);

    let ownerRecords = records.get(command.ownerDigest);
    if (!ownerRecords) {
      ownerRecords = new Map();
      records.set(command.ownerDigest, ownerRecords);
    }
    let recordsByKind = ownerRecords.get(command.kind);
    if (!recordsByKind) {
      recordsByKind = new Map();
      ownerRecords.set(command.kind, recordsByKind);
    }
    for (const record of nextRecords) {
      assertRecordInvariant(record, command.ownerDigest, command.kind, record.id);
      recordsByKind.set(record.id, record);
    }
    insertLedger(ledger);
    recordRowCount += newRecordCount;
    ledgerRowCount += 1;
    mutationSequence = nextMutationSequence;
    return Object.freeze({
      kind: "committed",
      receipt: frozenBatchReceipt(receipt.inputFingerprint, receipt.items),
    });
  };

  const inspectBatchState = (command: AtomicBatchInspectSnapshot): AtomicBatchInspection => {
    const retained = lookupLedger<AtomicBatchIdempotencyState>(
      command.ownerDigest,
      "atomic-batch-commit-v1",
      command.idempotencyKey,
    );
    if (retained) {
      assertBatchLedgerInvariant(retained, command.ownerDigest, command.idempotencyKey);
      if (retained.inputFingerprint !== command.inputFingerprint) {
        return Object.freeze({ kind: "conflict" });
      }
      assertBatchCurrentRelation(command, retained.receipt);
      return Object.freeze({
        kind: "committed",
        receipt: frozenBatchReceipt(retained.receipt.inputFingerprint, retained.receipt.items),
      });
    }

    const current: Array<Readonly<{ id: string; fact: AtomicTargetFact }>> = [];
    for (const item of command.items) {
      const record = lookupRecord(command.ownerDigest, command.kind, item.id);
      if (item.expectedRevision === 0) {
        if (record) {
          assertRecordInvariant(record, command.ownerDigest, command.kind, item.id);
          return hostFault("STORAGE_CORRUPT");
        }
        current.push(Object.freeze({ id: item.id, fact: Object.freeze({ kind: "absent" }) }));
        continue;
      }
      if (!record) {
        return hostFault("STORAGE_CORRUPT");
      }
      assertRecordInvariant(record, command.ownerDigest, command.kind, item.id);
      if (record.revision !== item.expectedRevision) {
        return hostFault("STORAGE_CORRUPT");
      }
      const fact: AtomicTargetFact = record.tombstone
        ? Object.freeze({
          kind: "tombstone",
          revision: record.revision,
          codecId: record.codecId,
          codecVersion: record.codecVersion,
        })
        : Object.freeze({
          kind: "live",
          revision: record.revision,
          codecId: record.codecId,
          codecVersion: record.codecVersion,
          valueDigest: record.valueDigest ?? hostFault("STORAGE_CORRUPT"),
        });
      current.push(Object.freeze({ id: item.id, fact }));
    }
    return Object.freeze({ kind: "absent", current: Object.freeze(current) });
  };

  const inspectCurrentFact = (command: PreparedRecoveryCommit): AtomicTargetFact => {
    const current = lookupRecord(command.ownerDigest, command.kind, command.id);
    if (!current) {
      return Object.freeze({ kind: "absent" });
    }
    assertRecordInvariant(current, command.ownerDigest, command.kind, command.id);
    if (current.tombstone) {
      return Object.freeze({
        kind: "tombstone",
        revision: current.revision,
        codecId: current.codecId,
        codecVersion: current.codecVersion,
      });
    }
    if (current.valueDigest === null) {
      return hostFault("STORAGE_CORRUPT");
    }
    return Object.freeze({
      kind: "live",
      revision: current.revision,
      codecId: current.codecId,
      codecVersion: current.codecVersion,
      valueDigest: current.valueDigest,
    });
  };

  const inspectAtomicCommitState = (
    command: PreparedRecoveryCommit,
  ): AtomicCommitRecoveryInspection => {
    const retained = lookupLedger<OrdinaryAtomicIdempotencyState>(
      command.ownerDigest,
      "commit",
      command.idempotencyKey,
    );
    if (!retained) {
      return Object.freeze({
        kind: "absent",
        current: inspectCurrentFact(command),
      });
    }
    assertLedgerInvariant(retained, command.ownerDigest, command.idempotencyKey);
    if (retained.inputFingerprint !== command.fingerprint) {
      return Object.freeze({ kind: "conflict" });
    }

    const receipt = retained.receipt;
    if (
      receipt.ref.kind !== command.kind ||
      receipt.ref.id !== command.id ||
      receipt.previousRevision !== command.expectedRevision ||
      receipt.revision !== command.expectedRevision + 1 ||
      receipt.ref.revision !== command.expectedRevision + 1 ||
      receipt.inputFingerprint !== command.fingerprint ||
      receipt.valueDigest !== command.valueDigest ||
      hasOwnLeaseFence(receipt) !== (command.lease !== undefined) ||
      (command.lease !== undefined && receipt.leaseFence !== command.lease.fence)
    ) {
      return hostFault("STORAGE_CORRUPT");
    }

    const current = lookupRecord(command.ownerDigest, command.kind, command.id);
    if (!current) {
      return hostFault("STORAGE_CORRUPT");
    }
    assertRecordInvariant(current, command.ownerDigest, command.kind, command.id);
    if (current.revision < receipt.revision) {
      return hostFault("STORAGE_CORRUPT");
    }
    if (
      current.revision === receipt.revision &&
      (
        current.codecId !== command.codecId ||
        current.codecVersion !== command.codecVersion ||
        current.tombstone !== (command.valueDigest === null) ||
        current.valueDigest !== command.valueDigest
      )
    ) {
      return hostFault("STORAGE_CORRUPT");
    }
    return Object.freeze({
      kind: "committed",
      receipt: atomicRecoveryReceipt(receipt, command.inputFingerprint),
    });
  };

  const captureRecord = (request: PreparedGet): AtomicWindowRowState | null => {
    const record = lookupRecord(request.ownerDigest, request.kind, request.id);
    if (!record) {
      return null;
    }
    assertRecordInvariant(record, request.ownerDigest, request.kind, request.id);
    if (record.tombstone) {
      return null;
    }
    if (record.codecId !== request.codec.codecId || record.codecVersion !== request.codec.codecVersion) {
      return hostFault("STORAGE_CORRUPT");
    }
    if (record.valueBytes === null || record.valueDigest === null) {
      return hostFault("STORAGE_CORRUPT");
    }
    return Object.freeze({
      id: record.id,
      revision: record.revision,
      codecId: record.codecId,
      codecVersion: record.codecVersion,
      valueBytes: copiedStoredBytes(record.valueBytes),
      valueDigest: record.valueDigest,
    });
  };

  const decodeEnvelope = <T extends CanonicalStoreData>(
    ownerDigest: AtomicDigest,
    kind: string,
    row: AtomicWindowRowState,
    codec: PreparedCodec,
  ): StoredEnvelope<T> => {
    try {
      if (
        row.codecId !== codec.codecId ||
        row.codecVersion !== codec.codecVersion ||
        !isPositiveRevision(row.revision) ||
        !isKey(row.id) ||
        !isDigest(row.valueDigest)
      ) {
        return hostFault("STORAGE_CORRUPT");
      }
      const bytes = copiedStoredBytes(row.valueBytes);
      if (sha256Digest(bytes) !== row.valueDigest) {
        return hostFault("STORAGE_CORRUPT");
      }
      const decoded = cloneCanonicalValue(codec.decode(new Uint8Array(bytes)));
      const reencoded = copyEncodedBytes(codec.encode(decoded));
      if (!equalBytes(bytes, reencoded) || sha256Digest(reencoded) !== row.valueDigest) {
        return hostFault("STORAGE_CORRUPT");
      }
      return Object.freeze({
        ref: frozenRef(kind, row.id, row.revision),
        ownerDigest,
        codecVersion: codec.codecVersion,
        value: decoded as Readonly<T>,
        valueDigest: row.valueDigest,
      });
    } catch {
      return hostFault("STORAGE_CORRUPT");
    }
  };

  const reserveFirstPage = (request: PreparedList): PageReservation => {
    cleanupExpiredWindows();
    if (windows.size >= MAX_OPEN_WINDOWS) {
      return hostFault("STORAGE_UNAVAILABLE");
    }
    const sourceRecords = records.get(request.ownerDigest)?.get(request.kind);
    const rows: AtomicWindowRowState[] = [];
    let totalBytes = 0;
    if (sourceRecords) {
      for (const [id, record] of sourceRecords) {
        assertRecordInvariant(record, request.ownerDigest, request.kind, id);
        if (record.tombstone) {
          continue;
        }
        if (
          record.codecId !== request.codec.codecId ||
          record.codecVersion !== request.codec.codecVersion ||
          record.valueBytes === null ||
          record.valueDigest === null
        ) {
          return hostFault("STORAGE_CORRUPT");
        }
        const bytes = copiedStoredBytes(record.valueBytes);
        totalBytes += bytes.byteLength;
        if (rows.length >= MAX_WINDOW_ROWS || totalBytes > MAX_WINDOW_BYTES) {
          return hostFault("STORAGE_UNAVAILABLE");
        }
        rows.push(Object.freeze({
          id: record.id,
          revision: record.revision,
          codecId: record.codecId,
          codecVersion: record.codecVersion,
          valueBytes: bytes,
          valueDigest: record.valueDigest,
        }));
      }
    }
    rows.sort(compareRows);
    const nextWindowSequence = nextCounter(windowSequence);
    const nextReservationSequence = nextCounter(reservationSequence);
    const nextListSequence = nextCounter(listSequence);
    const immutableRows = Object.freeze(rows.slice());
    const snapshotDigest = sha256Digest(snapshotPreimage({
      cursorEpoch,
      windowSequence: nextWindowSequence,
      mutationSequence,
      ownerDigest: request.ownerDigest,
      kind: request.kind,
      queryFingerprint: request.queryFingerprint,
      codecId: request.codec.codecId,
      codecVersion: request.codec.codecVersion,
      rows: immutableRows,
    }));
    const window: AtomicWindowState = {
      windowSequence: nextWindowSequence,
      mutationSequence,
      ownerDigest: request.ownerDigest,
      kind: request.kind,
      queryFingerprint: request.queryFingerprint,
      codecId: request.codec.codecId,
      codecVersion: request.codec.codecVersion,
      rows: immutableRows,
      snapshotDigest,
      status: "reserved",
      reservationSequence: nextReservationSequence,
      activeCursor: null,
    };
    windows.set(nextWindowSequence, window);
    windowSequence = nextWindowSequence;
    reservationSequence = nextReservationSequence;
    listSequence = nextListSequence;
    const pageRows = Object.freeze(immutableRows.slice(0, request.limit));
    const last = pageRows[pageRows.length - 1];
    return Object.freeze({
      windowSequence: nextWindowSequence,
      reservationSequence: nextReservationSequence,
      ownerDigest: request.ownerDigest,
      kind: request.kind,
      codec: request.codec,
      snapshotDigest,
      rows: pageRows,
      afterId: last?.id,
      afterRevision: last?.revision,
      hasMore: pageRows.length < immutableRows.length,
    });
  };

  const reserveContinuationPage = (request: PreparedList): PageReservation => {
    if (request.cursor === undefined) {
      return hostFault("STORAGE_CORRUPT");
    }
    const cursor = cursors.get(request.cursor);
    if (!cursor) {
      return hostFault("CURSOR_INVALID");
    }
    if (
      cursor.ownerDigest !== request.ownerDigest ||
      cursor.kind !== request.kind ||
      cursor.queryFingerprint !== request.queryFingerprint ||
      cursor.codecId !== request.codec.codecId ||
      cursor.codecVersion !== request.codec.codecVersion
    ) {
      return hostFault("CURSOR_INVALID");
    }
    const window = windows.get(cursor.windowSequence);
    if (
      !window ||
      window.windowSequence !== cursor.windowSequence ||
      window.ownerDigest !== cursor.ownerDigest ||
      window.kind !== cursor.kind ||
      window.queryFingerprint !== cursor.queryFingerprint ||
      window.codecId !== cursor.codecId ||
      window.codecVersion !== cursor.codecVersion ||
      window.snapshotDigest !== cursor.snapshotDigest ||
      window.status !== "active" ||
      window.activeCursor !== cursor.token
    ) {
      return hostFault("STORAGE_CORRUPT");
    }
    if (listSequence > cursor.expiresAfterListSequence) {
      closeWindow(window);
      return hostFault("CURSOR_INVALID");
    }

    cursors.delete(cursor.token);
    window.activeCursor = null;
    window.status = "reserved";
    let nextReservationSequence: number;
    let nextListSequence: number;
    try {
      nextReservationSequence = nextCounter(reservationSequence);
      nextListSequence = nextCounter(listSequence);
    } catch {
      windows.delete(window.windowSequence);
      return hostFault("STORAGE_CORRUPT");
    }
    const remaining = window.rows.filter((row) =>
      row.id > cursor.afterId || (row.id === cursor.afterId && row.revision > cursor.afterRevision)
    );
    if (remaining.length === 0) {
      windows.delete(window.windowSequence);
      return hostFault("STORAGE_CORRUPT");
    }
    const pageRows = Object.freeze(remaining.slice(0, request.limit));
    const last = pageRows[pageRows.length - 1];
    if (!last) {
      windows.delete(window.windowSequence);
      return hostFault("STORAGE_CORRUPT");
    }
    window.reservationSequence = nextReservationSequence;
    reservationSequence = nextReservationSequence;
    listSequence = nextListSequence;
    return Object.freeze({
      windowSequence: window.windowSequence,
      reservationSequence: nextReservationSequence,
      ownerDigest: request.ownerDigest,
      kind: request.kind,
      codec: request.codec,
      snapshotDigest: window.snapshotDigest,
      rows: pageRows,
      afterId: last.id,
      afterRevision: last.revision,
      hasMore: pageRows.length < remaining.length,
    });
  };

  const closeReservation = (reservation: PageReservation): void => {
    const window = windows.get(reservation.windowSequence);
    if (window && window.status === "reserved" && window.reservationSequence === reservation.reservationSequence) {
      closeWindow(window);
    }
  };

  const finalizeReservation = (reservation: PageReservation): string | undefined => {
    const window = windows.get(reservation.windowSequence);
    if (
      !window ||
      window.status !== "reserved" ||
      window.reservationSequence !== reservation.reservationSequence ||
      window.ownerDigest !== reservation.ownerDigest ||
      window.kind !== reservation.kind ||
      window.snapshotDigest !== reservation.snapshotDigest
    ) {
      return hostFault("STORAGE_CORRUPT");
    }
    if (!reservation.hasMore) {
      windows.delete(window.windowSequence);
      return undefined;
    }
    if (reservation.afterId === undefined || reservation.afterRevision === undefined) {
      windows.delete(window.windowSequence);
      return hostFault("STORAGE_CORRUPT");
    }
    let nextCursorSequence: number;
    let expiresAfterListSequence: number;
    try {
      nextCursorSequence = nextCounter(cursorSequence);
      expiresAfterListSequence = addCounter(listSequence, CURSOR_IDLE_AGE);
    } catch {
      windows.delete(window.windowSequence);
      return hostFault("STORAGE_CORRUPT");
    }
    const token = `atomic-cursor:${sha256Hex(cursorPreimage({
      cursorEpoch,
      cursorSequence: nextCursorSequence,
      windowSequence: window.windowSequence,
      ownerDigest: window.ownerDigest,
      kind: window.kind,
      queryFingerprint: window.queryFingerprint,
      codecId: window.codecId,
      codecVersion: window.codecVersion,
      snapshotDigest: window.snapshotDigest,
      afterId: reservation.afterId,
      afterRevision: reservation.afterRevision,
      expiresAfterListSequence,
    }))}`;
    if (cursors.has(token)) {
      windows.delete(window.windowSequence);
      return hostFault("STORAGE_CORRUPT");
    }
    const cursor: AtomicCursorState = Object.freeze({
      token,
      windowSequence: window.windowSequence,
      ownerDigest: window.ownerDigest,
      kind: window.kind,
      queryFingerprint: window.queryFingerprint,
      codecId: window.codecId,
      codecVersion: window.codecVersion,
      snapshotDigest: window.snapshotDigest,
      afterId: reservation.afterId,
      afterRevision: reservation.afterRevision,
      expiresAfterListSequence,
    });
    cursors.set(token, cursor);
    window.status = "active";
    window.activeCursor = token;
    cursorSequence = nextCursorSequence;
    return token;
  };

  const resolvePage = <T extends CanonicalStoreData>(reservation: PageReservation): Promise<StablePage<StoredEnvelope<T>>> => {
    let items: readonly StoredEnvelope<T>[];
    try {
      items = Object.freeze(reservation.rows.map((row) =>
        decodeEnvelope<T>(reservation.ownerDigest, reservation.kind, row, reservation.codec)
      ));
    } catch {
      return enqueue(() => closeReservation(reservation)).then(() => {
        throw createRuntimeHostError("STORAGE_CORRUPT");
      });
    }
    return enqueue(() => finalizeReservation(reservation)).then((nextCursor) => {
      if (nextCursor === undefined) {
        return Object.freeze({
          items,
          snapshotDigest: reservation.snapshotDigest,
        });
      }
      return Object.freeze({
        items,
        nextCursor,
        snapshotDigest: reservation.snapshotDigest,
      });
    });
  };

  const get = <T extends CanonicalStoreData>(inputValue: StoreGet<T>): Promise<StoredEnvelope<T> | null> => {
    let request: PreparedGet;
    try {
      request = prepareGet(inputValue);
    } catch (error) {
      return Promise.reject(rebuildKnownFault(error, "RUNTIME_OPTIONS_INVALID"));
    }
    return enqueue(() => captureRecord(request)).then((row) => {
      if (row === null) {
        return null;
      }
      return decodeEnvelope<T>(request.ownerDigest, request.kind, row, request.codec);
    }, (error) => Promise.reject(rebuildKnownFault(error, "STORAGE_CORRUPT")));
  };

  const list = <T extends CanonicalStoreData>(inputValue: StoreList<T>): Promise<StablePage<StoredEnvelope<T>>> => {
    let request: PreparedList;
    try {
      request = prepareList(inputValue);
    } catch (error) {
      return Promise.reject(rebuildKnownFault(error, "RUNTIME_OPTIONS_INVALID"));
    }
    const reservation = !request.hasCursor
      ? enqueue(() => reserveFirstPage(request))
      : enqueue(() => reserveContinuationPage(request));
    return reservation.then(
      (reserved) => resolvePage<T>(reserved),
      (error) => Promise.reject(rebuildKnownFault(error, "STORAGE_CORRUPT")),
    );
  };

  const commit = <T extends CanonicalStoreData>(inputValue: StoreCommit<T>): Promise<StoreCommitReceipt> => {
    let command: PreparedCommit;
    try {
      command = prepareCommit(inputValue);
    } catch (error) {
      return Promise.reject(rebuildKnownFault(error, "RUNTIME_OPTIONS_INVALID"));
    }
    return enqueue(() => commitState(command));
  };

  const inspectAtomicCommit = (
    inputValue: AtomicCommitRecoveryInput,
  ): Promise<AtomicCommitRecoveryInspection> => {
    let command: PreparedRecoveryCommit;
    try {
      const expectedFingerprint = computeAtomicCommitFingerprint(inputValue);
      command = prepareRecoveryCommit(inputValue);
      if (
        expectedFingerprint !== command.fingerprint ||
        command.inputFingerprint !== expectedFingerprint
      ) {
        return Promise.reject(createRuntimeHostError("RUNTIME_OPTIONS_INVALID"));
      }
    } catch {
      return Promise.reject(createRuntimeHostError("RUNTIME_OPTIONS_INVALID"));
    }
    return enqueue(() => inspectAtomicCommitState(command));
  };

  const commitBatch = <T extends CanonicalStoreData>(
    inputValue: AtomicBatchCommitInput<T>,
  ): Promise<AtomicBatchCommitResult> => {
    let command: AtomicBatchCommitSnapshot;
    try {
      command = snapshotAtomicBatchCommitInput(inputValue);
    } catch {
      return Promise.reject(createRuntimeHostError("RUNTIME_OPTIONS_INVALID"));
    }
    return enqueue(() => commitBatchState(command));
  };

  const inspectBatch = (
    inputValue: AtomicBatchInspectInput,
  ): Promise<AtomicBatchInspection> => {
    let command: AtomicBatchInspectSnapshot;
    try {
      command = snapshotAtomicBatchInspectInput(inputValue);
    } catch {
      return Promise.reject(createRuntimeHostError("RUNTIME_OPTIONS_INVALID"));
    }
    return enqueue(() => inspectBatchState(command));
  };

  Object.freeze(get);
  Object.freeze(list);
  Object.freeze(commit);
  Object.freeze(inspectAtomicCommit);
  Object.freeze(commitBatch);
  Object.freeze(inspectBatch);
  const kernel = { get, list, commit } as RecoveryInspectableAtomicStore & AtomicBatchCapableStore;
  const batchCompanion = Object.freeze({ commitBatch, inspectBatch });
  Object.defineProperty(kernel, ATOMIC_BATCH_STORE, {
    configurable: false,
    enumerable: false,
    value: batchCompanion,
    writable: false,
  });
  Object.defineProperty(kernel, ATOMIC_COMMIT_RECOVERY_INSPECTION, {
    configurable: false,
    enumerable: false,
    value: inspectAtomicCommit,
    writable: false,
  });
  return Object.freeze(kernel);
}
