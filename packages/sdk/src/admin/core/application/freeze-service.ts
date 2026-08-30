import type { AtomicStorePort, CanonicalStoreCodec, StoreCommitReceipt, StoredEnvelope } from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import { validateClockReading, type ClockPort, type ClockReading } from "../../../kernel/clock.js";
import {
  decodeCanonicalExactRefBytesV1,
  decodeExactRefV1,
} from "../../../kernel/core/index.js";
import {
  deriveOwnerNamespaceDigest,
  type ExactRef,
  type OwnerScope,
} from "../../../kernel/identity.js";
import {
  createRuntimeHostError,
  type RuntimeHostErrorCode,
} from "../../../kernel/runtime-error.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type {
  AttachmentUseLease,
  ExecutableAttachmentDescriptor,
  ExecutableAttachmentRegistry,
} from "./attachment-registry.js";
import type { DeletePolicy } from "../domain/commands.js";
import { createAdminError, type AdminErrorCode } from "../domain/errors.js";
import { canonicalExactRefBytes, validateExactRef } from "../domain/exact-ref.js";
import type { AdminSnapshot } from "../domain/snapshot.js";
import {
  createLiveAdminStoredRecord,
  type AdminStoredRecord,
  type AdminTombstone,
} from "../domain/stored-record.js";

export type AdminFreezeDigest = `sha256:${string}`;

export type FreezeExactInput<K extends string> =
  | Readonly<{
      sessionRef: ExactRef<"session">;
      operationRef?: never;
      resources: readonly Readonly<{
        ref: ExactRef<K>;
        expectedFingerprint: AdminFreezeDigest;
      }>[];
      capabilityContextDigest: AdminFreezeDigest;
      idempotencyKey: string;
    }>
  | Readonly<{
      sessionRef: ExactRef<"session">;
      operationRef: ExactRef<"operation">;
      resources: readonly Readonly<{
        ref: ExactRef<K>;
        expectedFingerprint: AdminFreezeDigest;
      }>[];
      capabilityContextDigest: AdminFreezeDigest;
      idempotencyKey: string;
    }>;

export interface FrozenResourceEntry<K extends string, Definition> {
  readonly snapshot: AdminSnapshot<K, Definition>;
  readonly deletePolicy: DeletePolicy;
  readonly attachment?: Readonly<{
    descriptor: ExecutableAttachmentDescriptor<K>;
  }>;
}

export interface FrozenResourceReceipt<K extends string, Definition> {
  readonly bundleRef: ExactRef<"frozen-resource-bundle">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef?: ExactRef<"operation">;
  readonly resources: readonly FrozenResourceEntry<K, Definition>[];
  readonly capabilityContextDigest: AdminFreezeDigest;
  readonly issuedAtMs: number;
  readonly commandFingerprint: AdminFreezeDigest;
  readonly receiptDigest: AdminFreezeDigest;
}

export interface AdminFrozenBundleRecord<K extends string, Definition> {
  readonly schemaVersion: 1;
  readonly ownerNamespaceDigest: AdminFreezeDigest;
  readonly resourceKind: K;
  readonly storedRecordCodecId: string;
  readonly storedRecordCodecVersion: number;
  readonly attachmentBindingVersion?: string;
  readonly clockReading: ClockReading;
  readonly receipt: FrozenResourceReceipt<K, Definition>;
}

export interface ReadFrozenBundleInput {
  readonly bundleRef: ExactRef<"frozen-resource-bundle">;
  readonly expectedReceiptDigest: AdminFreezeDigest;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef?: ExactRef<"operation">;
  readonly capabilityContextDigest: AdminFreezeDigest;
}

export interface ReadFrozenBundleByCommandKeyInput {
  readonly sessionRef: ExactRef<"session">;
  readonly operationId: string;
  readonly idempotencyKey: string;
}

export type ReadFrozenBundleByCommandKeyResult<
  K extends string,
  Definition,
> =
  | Readonly<{ kind: "absent" }>
  | Readonly<{
      kind: "present";
      receipt: FrozenResourceReceipt<K, Definition>;
    }>;

export interface FrozenResourceUseLease<
  K extends string,
  Definition,
  Callback = never,
> {
  readonly bundleRef: ExactRef<"frozen-resource-bundle">;
  readonly receiptDigest: AdminFreezeDigest;
  readonly resourceRef: ExactRef<K>;
  readonly snapshot: AdminSnapshot<K, Definition>;
  readonly observedRecord: Readonly<{
    ref: ExactRef<K>;
    valueDigest: AdminFreezeDigest;
    recordType: "live" | "tombstone";
  }>;
  readonly capabilityContextDigest: AdminFreezeDigest;
  readonly useDigest: AdminFreezeDigest;
  readonly attachment?: AttachmentUseLease<K, Callback>;
}

export interface AdminFreezeService<K extends string, Definition, Callback = never> {
  freeze(input: FreezeExactInput<K>): Promise<FrozenResourceReceipt<K, Definition>>;
  readBundle(input: ReadFrozenBundleInput): Promise<FrozenResourceReceipt<K, Definition>>;
  readBundleByCommandKey(
    input: ReadFrozenBundleByCommandKeyInput,
  ): Promise<ReadFrozenBundleByCommandKeyResult<K, Definition>>;
  resolveForUse(input: Readonly<{
    bundleRef: ExactRef<"frozen-resource-bundle">;
    expectedReceiptDigest: AdminFreezeDigest;
    sessionRef: ExactRef<"session">;
    operationRef?: ExactRef<"operation">;
    resourceRef: ExactRef<K>;
    capabilityContextDigest: AdminFreezeDigest;
  }>): Promise<FrozenResourceUseLease<K, Definition, Callback>>;
}

export interface AdminFrozenAttachmentBinding<K extends string, Definition> {
  readonly bindingVersion: string;
  descriptorFor(
    snapshot: Readonly<AdminSnapshot<K, Definition>>,
  ): ExecutableAttachmentDescriptor<K> | null;
}

type ClosedValues = Readonly<Record<string, unknown>>;

type PreparedFactory<K extends string, Definition, Callback> = Readonly<{
  owner: OwnerScope;
  ownerNamespaceDigest: AdminFreezeDigest;
  resourceKind: K;
  deletePolicy: DeletePolicy;
  store: AtomicStorePort;
  storeGet: AtomicStorePort["get"];
  storeCommit: AtomicStorePort["commit"];
  clock: ClockPort;
  clockNow: ClockPort["now"];
  storedRecordCodec: CanonicalStoreCodec<AdminStoredRecord<K, Definition>>;
  storedEncode: CanonicalStoreCodec<AdminStoredRecord<K, Definition>>["encode"];
  storedDecode: CanonicalStoreCodec<AdminStoredRecord<K, Definition>>["decode"];
  attachment: Readonly<{
    bindingVersion: string;
    binding: AdminFrozenAttachmentBinding<K, Definition>;
    descriptorFor: AdminFrozenAttachmentBinding<K, Definition>["descriptorFor"];
    registry: ExecutableAttachmentRegistry<K, Callback>;
    resolveUseLease: ExecutableAttachmentRegistry<K, Callback>["resolveUseLease"];
  }> | undefined;
}>;

type PreparedFreezeInput<K extends string> = Readonly<{
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation"> | undefined;
  resources: readonly Readonly<{
    ref: ExactRef<K>;
    expectedFingerprint: AdminFreezeDigest;
  }>[];
  capabilityContextDigest: AdminFreezeDigest;
  idempotencyKey: string;
}>;

type PreparedBundleInput = Readonly<{
  bundleRef: ExactRef<"frozen-resource-bundle">;
  expectedReceiptDigest: AdminFreezeDigest;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation"> | undefined;
  capabilityContextDigest: AdminFreezeDigest;
}>;

type PreparedCommandKeyInput = Readonly<{
  sessionRef: ExactRef<"session">;
  operationId: string;
  idempotencyKey: string;
}>;

type PreparedUseInput<K extends string> = Readonly<PreparedBundleInput & {
  resourceRef: ExactRef<K>;
}>;

type ValidatedStoredRecord<K extends string, Definition> = Readonly<{
  envelopeRef: ExactRef<K>;
  valueDigest: AdminFreezeDigest;
  canonicalBytes: Uint8Array;
  value: AdminStoredRecord<K, Definition>;
}>;

type FreezePass<K extends string, Definition> = Readonly<{
  request: PreparedFreezeInput<K>["resources"][number];
  snapshot: AdminSnapshot<K, Definition>;
  envelopeRef: ExactRef<K>;
  valueDigest: AdminFreezeDigest;
  canonicalLiveBytes: Uint8Array;
  descriptor: ExecutableAttachmentDescriptor<K> | undefined;
}>;

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const EMPTY = new Uint8Array(0);
const MAX_BUNDLE_BYTES = 1_048_576;
const MAX_VALUE_DEPTH = 64;
const MAX_VALUE_NODES = 262_144;
const MAX_ARRAY_LENGTH = 65_536;
const MAX_OBJECT_PROPERTIES = 4_096;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const BINDING_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,63}$/;
const ATTACHMENT_PART_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]*$/;
const RUNTIME_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const DELETE_POLICIES = Object.freeze([
  "preserve_frozen_snapshot",
  "revoke_on_next_use",
  "deny_while_referenced",
] as const);
const RUNTIME_CODES = Object.freeze([
  "RUNTIME_OPTIONS_INVALID", "RUNTIME_IDENTITY_REJECTED", "STORAGE_OPEN_FAILED",
  "RUNTIME_FAILED", "RUNTIME_CANCELLED", "RUNTIME_STARTUP_TIMEOUT",
  "RUNTIME_CAPABILITY_UNAVAILABLE", "HOST_PROTOCOL_INCOMPATIBLE",
  "HOST_MANIFEST_INVALID", "HOST_CAPABILITY_MISSING", "HOST_COMMAND_MISSING",
  "HOST_TRANSPORT_UNAVAILABLE", "HOST_RESPONSE_INVALID", "NOT_FOUND",
  "REVISION_CONFLICT", "CURSOR_INVALID", "STORAGE_CORRUPT",
  "STORAGE_UNAVAILABLE", "SEQUENCE_CONFLICT", "LEASE_HELD", "LEASE_LOST",
  "CLOCK_UNSAFE", "SECURE_CONTENT_UNAVAILABLE", "AAD_MISMATCH", "KEY_NOT_FOUND",
  "PURGE_UNCERTAIN", "IDEMPOTENCY_CONFLICT", "SHUTDOWN_TIMEOUT",
  "SHUTDOWN_INCOMPLETE", "RUNTIME_NOT_READY", "SCHEMA_NEWER_THAN_RUNTIME",
  "SCHEMA_PATH_UNAVAILABLE", "MIGRATION_LEASE_LOST", "MIGRATION_STEP_FAILED",
] as const satisfies readonly RuntimeHostErrorCode[]);
const ADMIN_ATTACHMENT_CODES = Object.freeze([
  "ATTACHMENT_MISSING",
  "ATTACHMENT_MISMATCH",
] as const satisfies readonly AdminErrorCode[]);

const SCOPE_PREFIX = utf8("prologue-admin-freeze-scope-v1\0");
const REQUEST_ENTRY_PREFIX = utf8("prologue-admin-freeze-request-entry-v1\0");
const FREEZE_KEY_PREFIX = utf8("prologue-admin-freeze-key-v1\0");
const COMMAND_PREFIX = utf8("prologue-admin-freeze-command-v1\0");
const FROZEN_ATTACHMENT_PREFIX = utf8("prologue-admin-frozen-attachment-v1\0");
const FROZEN_ENTRY_PREFIX = utf8("prologue-admin-frozen-entry-v1\0");
const RECEIPT_PREFIX = utf8("prologue-admin-frozen-bundle-receipt-v1\0");
const BUNDLE_PREFIX = utf8("prologue-admin-frozen-bundle-record-v1\0");
const USE_PREFIX = utf8("prologue-admin-frozen-use-lease-v1\0");

function rejectInput(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
}

function rejectAdmin(code: AdminErrorCode): never {
  throw createAdminError({ code });
}

function rejectContract(): never {
  throw createAdminError({ code: "CONTRACT_MISMATCH" });
}

function rejectCorrupt(): never {
  throw createRuntimeHostError("STORAGE_CORRUPT");
}

function utf8(value: string): Uint8Array {
  return TEXT_ENCODER.encode(value);
}

function copyBytes(input: unknown, allowEmpty = true): Uint8Array | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (!(input instanceof Uint8Array) || Object.getPrototypeOf(input) !== Uint8Array.prototype) {
      return undefined;
    }
    const buffer = input.buffer;
    if (!(buffer instanceof ArrayBuffer) || Reflect.get(buffer, "resizable") !== false) {
      return undefined;
    }
    const length = input.byteLength;
    if (!Number.isSafeInteger(length) || length < (allowEmpty ? 0 : 1)) {
      return undefined;
    }
    return new Uint8Array(input);
  } catch {
    return undefined;
  }
}

function readDataMember(input: unknown, key: string): unknown {
  if ((typeof input !== "object" || input === null) && typeof input !== "function") {
    return undefined;
  }
  try {
    let current: object | null = input as object;
    let depth = 0;
    while (current !== null && current !== Object.prototype && depth <= 16) {
      const descriptor = Object.getOwnPropertyDescriptor(current, key);
      if (descriptor) {
        return "value" in descriptor ? descriptor.value : undefined;
      }
      current = Object.getPrototypeOf(current) as object | null;
      depth += 1;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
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

function startsWithBytes(source: Uint8Array, prefix: Uint8Array): boolean {
  if (source.byteLength < prefix.byteLength) {
    return false;
  }
  for (let index = 0; index < prefix.byteLength; index += 1) {
    if (source[index] !== prefix[index]) {
      return false;
    }
  }
  return true;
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

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) {
    total += part.byteLength;
    if (!Number.isSafeInteger(total)) {
      return rejectContract();
    }
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function readFrame(source: Uint8Array, offset: number): Readonly<{
  bytes: Uint8Array;
  next: number;
}> | undefined {
  if (offset < 0 || offset + 4 > source.byteLength) {
    return undefined;
  }
  const length = (
    ((source[offset] ?? 0) * 0x1_00_00_00) +
    ((source[offset + 1] ?? 0) << 16) +
    ((source[offset + 2] ?? 0) << 8) +
    (source[offset + 3] ?? 0)
  );
  const start = offset + 4;
  const end = start + length;
  if (!Number.isSafeInteger(end) || end > source.byteLength) {
    return undefined;
  }
  return Object.freeze({ bytes: new Uint8Array(source.subarray(start, end)), next: end });
}

function readAllFrames(source: Uint8Array, prefix: Uint8Array): readonly Uint8Array[] | undefined {
  if (!startsWithBytes(source, prefix)) {
    return undefined;
  }
  const output: Uint8Array[] = [];
  let offset = prefix.byteLength;
  while (offset < source.byteLength) {
    const current = readFrame(source, offset);
    if (!current) {
      return undefined;
    }
    output.push(current.bytes);
    offset = current.next;
  }
  return Object.freeze(output);
}

function decodeText(bytes: Uint8Array): string | undefined {
  try {
    const value = TEXT_DECODER.decode(bytes);
    return bytesEqual(utf8(value), bytes) ? value : undefined;
  } catch {
    return undefined;
  }
}

function byteLengthWithin(value: string, minimum: number, maximum: number): boolean {
  const length = utf8(value).byteLength;
  return length >= minimum && length <= maximum;
}

function isDigest(value: unknown): value is AdminFreezeDigest {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isKind(value: unknown): value is string {
  return typeof value === "string" && decodeExactRefV1({
    kind: value,
    id: "kind-validation",
    revision: 1,
  }, value).status === "ok";
}

function isPolicy(value: unknown): value is DeletePolicy {
  return typeof value === "string" && (DELETE_POLICIES as readonly string[]).includes(value);
}

function isTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && !Object.is(value, -0) && value >= 0;
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function readClosedValues(
  input: unknown,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[] = [],
): ClosedValues | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const keys = Reflect.ownKeys(input);
    if (keys.length < requiredKeys.length || keys.length > requiredKeys.length + optionalKeys.length) {
      return undefined;
    }
    const allowed = new Set([...requiredKeys, ...optionalKeys]);
    for (const key of keys) {
      if (typeof key !== "string" || !allowed.has(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
        return undefined;
      }
    }
    const output: Record<string, unknown> = {};
    for (const key of requiredKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
        return undefined;
      }
      output[key] = descriptor.value;
    }
    for (const key of optionalKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (descriptor) {
        if (!("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
          return undefined;
        }
        output[key] = descriptor.value;
      }
    }
    return Object.freeze(output);
  } catch {
    return undefined;
  }
}

function readDenseArray(input: unknown, minimum: number, maximum: number): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) {
      return undefined;
    }
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (!lengthDescriptor || !("value" in lengthDescriptor) ||
      !Number.isInteger(lengthDescriptor.value) ||
      lengthDescriptor.value < minimum || lengthDescriptor.value > maximum) {
      return undefined;
    }
    const length = lengthDescriptor.value as number;
    if (Reflect.ownKeys(input).length !== length + 1) {
      return undefined;
    }
    const output: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
        return undefined;
      }
      output.push(descriptor.value);
    }
    return Object.freeze(output);
  } catch {
    return undefined;
  }
}

function copySafeValue(input: unknown): unknown | undefined {
  type Task = Readonly<{
    source: unknown;
    parent: object | undefined;
    key: string | undefined;
    depth: number;
    freeze?: boolean;
  }>;
  const seen = new WeakSet<object>();
  const tasks: Task[] = [Object.freeze({ source: input, parent: undefined, key: undefined, depth: 0 })];
  let root: unknown;
  let rootSet = false;
  let nodes = 0;
  const attach = (parent: object | undefined, key: string | undefined, value: unknown): boolean => {
    if (parent === undefined) {
      root = value;
      rootSet = true;
      return true;
    }
    if (key === undefined) {
      return false;
    }
    Object.defineProperty(parent, key, { value, enumerable: true, configurable: true, writable: true });
    return true;
  };
  try {
    while (tasks.length > 0) {
      const task = tasks.pop();
      if (!task) {
        return undefined;
      }
      if (task.freeze === true) {
        Object.freeze(task.source as object);
        continue;
      }
      nodes += 1;
      if (nodes > MAX_VALUE_NODES || task.depth > MAX_VALUE_DEPTH) {
        return undefined;
      }
      const value = task.source;
      if (value === null || typeof value === "boolean" || typeof value === "string" ||
        (typeof value === "number" && Number.isFinite(value))) {
        if (!attach(task.parent, task.key, value)) {
          return undefined;
        }
        continue;
      }
      if (typeof value !== "object" || seen.has(value)) {
        return undefined;
      }
      seen.add(value);
      const isArray = Array.isArray(value);
      if (Object.getPrototypeOf(value) !== (isArray ? Array.prototype : Object.prototype)) {
        return undefined;
      }
      const keys = Reflect.ownKeys(value);
      if (isArray) {
        const length = (value as unknown[]).length;
        if (length > MAX_ARRAY_LENGTH || keys.length !== length + 1) {
          return undefined;
        }
      } else if (keys.length > MAX_OBJECT_PROPERTIES) {
        return undefined;
      }
      const target: object = isArray ? [] : {};
      if (!attach(task.parent, task.key, target)) {
        return undefined;
      }
      tasks.push(Object.freeze({ source: target, parent: undefined, key: undefined, depth: task.depth, freeze: true }));
      const dataEntries: Readonly<{ key: string; value: unknown }>[] = [];
      if (isArray) {
        const length = (value as unknown[]).length;
        for (let index = 0; index < length; index += 1) {
          const key = String(index);
          const descriptor = Object.getOwnPropertyDescriptor(value, key);
          if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
            return undefined;
          }
          dataEntries.push(Object.freeze({ key, value: descriptor.value }));
        }
      } else {
        for (const key of keys) {
          if (typeof key !== "string") {
            return undefined;
          }
          const descriptor = Object.getOwnPropertyDescriptor(value, key);
          if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
            return undefined;
          }
          dataEntries.push(Object.freeze({ key, value: descriptor.value }));
        }
      }
      for (let index = dataEntries.length - 1; index >= 0; index -= 1) {
        const entry = dataEntries[index];
        if (!entry) {
          return undefined;
        }
        tasks.push(Object.freeze({ source: entry.value, parent: target, key: entry.key, depth: task.depth + 1 }));
      }
    }
  } catch {
    return undefined;
  }
  return rootSet ? root : undefined;
}

function copyExactRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  try {
    const ref = validateExactRef(input, kind);
    return Object.freeze({ kind, id: ref.id, revision: ref.revision });
  } catch {
    return undefined;
  }
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function canonicalRef<K extends string>(ref: ExactRef<K>, kind: K): Uint8Array {
  try {
    return new Uint8Array(canonicalExactRefBytes(ref, kind));
  } catch {
    return rejectContract();
  }
}

function parseCanonicalRef<K extends string>(bytes: Uint8Array, kind: K): ExactRef<K> | undefined {
  const decoded = decodeCanonicalExactRefBytesV1(bytes, kind);
  return decoded.status === "ok" ? decoded.value : undefined;
}

function copySnapshot<K extends string, Definition>(
  input: unknown,
  kind: K,
  owner: OwnerScope,
): AdminSnapshot<K, Definition> | undefined {
  const values = readClosedValues(input, [
    "ref", "owner", "state", "fingerprint", "value", "createdAtMs", "updatedAtMs",
  ]);
  if (!values) {
    return undefined;
  }
  const ref = copyExactRef(values.ref, kind);
  const ownerValues = readClosedValues(values.owner, ["appId", "ownerSubjectId"]);
  const state = values.state;
  const fingerprint = values.fingerprint;
  const createdAtMs = values.createdAtMs;
  const updatedAtMs = values.updatedAtMs;
  const copiedValue = copySafeValue(values.value);
  if (!ref || !ownerValues || ownerValues.appId !== owner.appId ||
    ownerValues.ownerSubjectId !== owner.ownerSubjectId ||
    (state !== "active" && state !== "disabled") || !isDigest(fingerprint) ||
    !isTimestamp(createdAtMs) || !isTimestamp(updatedAtMs) || updatedAtMs < createdAtMs ||
    copiedValue === undefined) {
    return undefined;
  }
  return Object.freeze({
    ref,
    owner: Object.freeze({ appId: owner.appId, ownerSubjectId: owner.ownerSubjectId }),
    state,
    fingerprint,
    value: copiedValue as Readonly<Definition>,
    createdAtMs,
    updatedAtMs,
  });
}

function copyTombstone<K extends string>(input: unknown, kind: K): AdminTombstone<K> | undefined {
  const values = readClosedValues(input, [
    "schemaVersion", "ref", "previousRef", "previousFingerprint", "policy",
    "referenceCountAtCommit", "commandFingerprint", "mutationReceiptRef", "tombstoneFingerprint",
  ]);
  if (!values || values.schemaVersion !== 1) {
    return undefined;
  }
  const ref = copyExactRef(values.ref, kind);
  const previousRef = copyExactRef(values.previousRef, kind);
  const mutationReceiptRef = copyExactRef(values.mutationReceiptRef, "admin-mutation-receipt");
  if (!ref || !previousRef || !mutationReceiptRef || ref.id !== previousRef.id ||
    ref.revision !== previousRef.revision + 1 ||
    !isDigest(values.previousFingerprint) || !isPolicy(values.policy) ||
    typeof values.referenceCountAtCommit !== "number" ||
    !Number.isSafeInteger(values.referenceCountAtCommit) || values.referenceCountAtCommit < 0 ||
    values.referenceCountAtCommit > 2_147_483_647 || mutationReceiptRef.revision !== 2 ||
    !isDigest(mutationReceiptRef.id) ||
    !isDigest(values.commandFingerprint) || !isDigest(values.tombstoneFingerprint)) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    ref,
    previousRef,
    previousFingerprint: values.previousFingerprint,
    policy: values.policy,
    referenceCountAtCommit: values.referenceCountAtCommit,
    commandFingerprint: values.commandFingerprint,
    mutationReceiptRef,
    tombstoneFingerprint: values.tombstoneFingerprint,
  });
}

function copyStoredRecord<K extends string, Definition>(
  input: unknown,
  kind: K,
  owner: OwnerScope,
): AdminStoredRecord<K, Definition> | undefined {
  const tagDescriptor = typeof input === "object" && input !== null
    ? (() => {
        try {
          return Object.getOwnPropertyDescriptor(input, "recordType");
        } catch {
          return undefined;
        }
      })()
    : undefined;
  if (!tagDescriptor || !("value" in tagDescriptor) || tagDescriptor.enumerable !== true) {
    return undefined;
  }
  if (tagDescriptor.value === "live") {
    const values = readClosedValues(input, ["recordType", "snapshot"]);
    const snapshot = values ? copySnapshot<K, Definition>(values.snapshot, kind, owner) : undefined;
    return snapshot ? Object.freeze({ recordType: "live" as const, snapshot }) : undefined;
  }
  if (tagDescriptor.value === "tombstone") {
    const values = readClosedValues(input, ["recordType", "tombstone"]);
    const tombstone = values ? copyTombstone(values.tombstone, kind) : undefined;
    return tombstone ? Object.freeze({ recordType: "tombstone" as const, tombstone }) : undefined;
  }
  return undefined;
}

function copyDescriptor<K extends string>(input: unknown, kind: K): ExecutableAttachmentDescriptor<K> | undefined {
  const values = readClosedValues(input, ["ref", "key", "version", "fingerprint"]);
  const ref = values ? copyExactRef(values.ref, kind) : undefined;
  if (!values || !ref || typeof values.key !== "string" ||
    !byteLengthWithin(values.key, 1, 256) || !ATTACHMENT_PART_PATTERN.test(values.key) ||
    typeof values.version !== "string" || !byteLengthWithin(values.version, 1, 256) ||
    !ATTACHMENT_PART_PATTERN.test(values.version) || !isDigest(values.fingerprint)) {
    return undefined;
  }
  return Object.freeze({ ref, key: values.key, version: values.version, fingerprint: values.fingerprint });
}

function descriptorsEqual<K extends string>(
  left: ExecutableAttachmentDescriptor<K> | undefined,
  right: ExecutableAttachmentDescriptor<K> | undefined,
): boolean {
  if (left === undefined || right === undefined) {
    return left === right;
  }
  return sameRef(left.ref, right.ref) && left.key === right.key &&
    left.version === right.version && left.fingerprint === right.fingerprint;
}

function scopeBytes(
  sessionRef: ExactRef<"session">,
  operationRef: ExactRef<"operation"> | undefined,
): Uint8Array {
  return concatBytes([
    SCOPE_PREFIX,
    frame(canonicalRef(sessionRef, "session")),
    frame(operationRef ? canonicalRef(operationRef, "operation") : EMPTY),
  ]);
}

function parseScopeBytes(bytes: Uint8Array): Readonly<{
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation"> | undefined;
}> | undefined {
  const frames = readAllFrames(bytes, SCOPE_PREFIX);
  if (!frames || frames.length !== 2) {
    return undefined;
  }
  const sessionFrame = frames[0];
  const operationFrame = frames[1];
  if (!sessionFrame || !operationFrame) {
    return undefined;
  }
  const sessionRef = parseCanonicalRef(sessionFrame, "session");
  const operationRef = operationFrame.byteLength === 0
    ? undefined
    : parseCanonicalRef(operationFrame, "operation");
  if (!sessionRef || (operationFrame.byteLength !== 0 && !operationRef)) {
    return undefined;
  }
  return Object.freeze({ sessionRef, operationRef });
}

function requestEntryBytes<K extends string>(
  request: PreparedFreezeInput<K>["resources"][number],
  kind: K,
): Uint8Array {
  return concatBytes([
    REQUEST_ENTRY_PREFIX,
    frame(canonicalRef(request.ref, kind)),
    frame(utf8(request.expectedFingerprint)),
  ]);
}

function attachmentToken(bindingVersion: string | undefined): Uint8Array {
  return utf8(bindingVersion === undefined ? "absent" : `present:${bindingVersion}`);
}

function computeFreezeKey(ownerDigest: AdminFreezeDigest, kind: string, idempotencyKey: string): AdminFreezeDigest {
  return sha256Digest(concatBytes([
    FREEZE_KEY_PREFIX,
    frame(utf8(ownerDigest)),
    frame(utf8(kind)),
    frame(utf8(idempotencyKey)),
  ]));
}

function computeCommandFingerprint<K extends string, Definition, Callback>(
  factory: PreparedFactory<K, Definition, Callback>,
  input: PreparedFreezeInput<K>,
): AdminFreezeDigest {
  const parts: Uint8Array[] = [
    COMMAND_PREFIX,
    frame(utf8(factory.ownerNamespaceDigest)),
    frame(scopeBytes(input.sessionRef, input.operationRef)),
    frame(utf8(factory.resourceKind)),
    frame(utf8(factory.storedRecordCodec.codecId)),
    frame(utf8(String(factory.storedRecordCodec.codecVersion))),
    frame(utf8(factory.deletePolicy)),
    frame(attachmentToken(factory.attachment?.bindingVersion)),
    frame(utf8(input.capabilityContextDigest)),
  ];
  for (const resource of input.resources) {
    parts.push(frame(requestEntryBytes(resource, factory.resourceKind)));
  }
  parts.push(frame(utf8(input.idempotencyKey)));
  return sha256Digest(concatBytes(parts));
}

function frozenAttachmentBytes<K extends string>(
  descriptor: ExecutableAttachmentDescriptor<K> | undefined,
  kind: K,
): Uint8Array {
  if (!descriptor) {
    return EMPTY;
  }
  return concatBytes([
    FROZEN_ATTACHMENT_PREFIX,
    frame(canonicalRef(descriptor.ref, kind)),
    frame(utf8(descriptor.key)),
    frame(utf8(descriptor.version)),
    frame(utf8(descriptor.fingerprint)),
  ]);
}

function frozenEntryBytes<K extends string>(
  storedLiveRecordBytes: Uint8Array,
  policy: DeletePolicy,
  descriptor: ExecutableAttachmentDescriptor<K> | undefined,
  kind: K,
): Uint8Array {
  return concatBytes([
    FROZEN_ENTRY_PREFIX,
    frame(storedLiveRecordBytes),
    frame(utf8(policy)),
    frame(frozenAttachmentBytes(descriptor, kind)),
  ]);
}

function parseBase10Time(bytes: Uint8Array): number | undefined {
  const text = decodeText(bytes);
  if (text === undefined || !/^(?:0|[1-9][0-9]*)$/.test(text)) {
    return undefined;
  }
  const value = Number(text);
  return isTimestamp(value) && String(value) === text ? value : undefined;
}

function freezeEntry<K extends string, Definition>(
  snapshot: AdminSnapshot<K, Definition>,
  policy: DeletePolicy,
  descriptor: ExecutableAttachmentDescriptor<K> | undefined,
): FrozenResourceEntry<K, Definition> {
  return descriptor === undefined
    ? Object.freeze({ snapshot, deletePolicy: policy })
    : Object.freeze({
        snapshot,
        deletePolicy: policy,
        attachment: Object.freeze({ descriptor }),
      });
}

function freezeReceipt<K extends string, Definition>(input: Readonly<{
  bundleRef: ExactRef<"frozen-resource-bundle">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation"> | undefined;
  resources: readonly FrozenResourceEntry<K, Definition>[];
  capabilityContextDigest: AdminFreezeDigest;
  issuedAtMs: number;
  commandFingerprint: AdminFreezeDigest;
  receiptDigest: AdminFreezeDigest;
}>): FrozenResourceReceipt<K, Definition> {
  const resources = Object.freeze([...input.resources]);
  return input.operationRef === undefined
    ? Object.freeze({
        bundleRef: input.bundleRef,
        sessionRef: input.sessionRef,
        resources,
        capabilityContextDigest: input.capabilityContextDigest,
        issuedAtMs: input.issuedAtMs,
        commandFingerprint: input.commandFingerprint,
        receiptDigest: input.receiptDigest,
      })
    : Object.freeze({
        bundleRef: input.bundleRef,
        sessionRef: input.sessionRef,
        operationRef: input.operationRef,
        resources,
        capabilityContextDigest: input.capabilityContextDigest,
        issuedAtMs: input.issuedAtMs,
        commandFingerprint: input.commandFingerprint,
        receiptDigest: input.receiptDigest,
      });
}

function parseAttachmentBytes<K extends string>(bytes: Uint8Array, kind: K): ExecutableAttachmentDescriptor<K> | undefined | null {
  if (bytes.byteLength === 0) {
    return undefined;
  }
  const frames = readAllFrames(bytes, FROZEN_ATTACHMENT_PREFIX);
  if (!frames || frames.length !== 4) {
    return null;
  }
  const refFrame = frames[0];
  const keyFrame = frames[1];
  const versionFrame = frames[2];
  const fingerprintFrame = frames[3];
  if (!refFrame || !keyFrame || !versionFrame || !fingerprintFrame) {
    return null;
  }
  const ref = parseCanonicalRef(refFrame, kind);
  const key = decodeText(keyFrame);
  const version = decodeText(versionFrame);
  const fingerprint = decodeText(fingerprintFrame);
  if (!ref || key === undefined || version === undefined || fingerprint === undefined) {
    return null;
  }
  return copyDescriptor({ ref, key, version, fingerprint }, kind) ?? null;
}

function resourceOrder<K extends string>(left: ExactRef<K>, right: ExactRef<K>): number {
  if (left.id < right.id) {
    return -1;
  }
  if (left.id > right.id) {
    return 1;
  }
  return left.revision - right.revision;
}

function resourcesCanonical<K extends string, Definition>(
  entries: readonly FrozenResourceEntry<K, Definition>[],
): boolean {
  if (entries.length < 1 || entries.length > 64) {
    return false;
  }
  for (let index = 1; index < entries.length; index += 1) {
    const previous = entries[index - 1];
    const current = entries[index];
    if (!previous || !current || resourceOrder(previous.snapshot.ref, current.snapshot.ref) >= 0 ||
      previous.snapshot.ref.id === current.snapshot.ref.id) {
      return false;
    }
  }
  return true;
}

function createBundleCodec<K extends string, Definition, Callback>(
  factory: PreparedFactory<K, Definition, Callback>,
): CanonicalStoreCodec<AdminFrozenBundleRecord<K, Definition>> {
  const encode = (input: Readonly<AdminFrozenBundleRecord<K, Definition>>): Uint8Array => {
    const hasBinding = factory.attachment !== undefined;
    const values = readClosedValues(
      input,
      ["schemaVersion", "ownerNamespaceDigest", "resourceKind", "storedRecordCodecId",
        "storedRecordCodecVersion", "clockReading", "receipt"],
      hasBinding ? ["attachmentBindingVersion"] : [],
    );
    if (!values || values.schemaVersion !== 1 ||
      values.ownerNamespaceDigest !== factory.ownerNamespaceDigest ||
      values.resourceKind !== factory.resourceKind ||
      values.storedRecordCodecId !== factory.storedRecordCodec.codecId ||
      values.storedRecordCodecVersion !== factory.storedRecordCodec.codecVersion ||
      (hasBinding
        ? values.attachmentBindingVersion !== factory.attachment?.bindingVersion
        : Object.hasOwn(values, "attachmentBindingVersion"))) {
      return rejectContract();
    }
    let clockReading: ClockReading;
    try {
      clockReading = validateClockReading(values.clockReading);
    } catch {
      return rejectContract();
    }
    const receiptValues = readClosedValues(
      values.receipt,
      ["bundleRef", "sessionRef", "resources", "capabilityContextDigest", "issuedAtMs",
        "commandFingerprint", "receiptDigest"],
      ["operationRef"],
    );
    const bundleRef = receiptValues
      ? copyExactRef(receiptValues.bundleRef, "frozen-resource-bundle")
      : undefined;
    const sessionRef = receiptValues ? copyExactRef(receiptValues.sessionRef, "session") : undefined;
    const operationRef = receiptValues && Object.hasOwn(receiptValues, "operationRef")
      ? copyExactRef(receiptValues.operationRef, "operation")
      : undefined;
    const rawEntries = receiptValues ? readDenseArray(receiptValues.resources, 1, 64) : undefined;
    if (!receiptValues || !bundleRef || bundleRef.revision !== 1 || !isDigest(bundleRef.id) || !sessionRef ||
      (Object.hasOwn(receiptValues, "operationRef") && !operationRef) || !rawEntries ||
      !isDigest(receiptValues.capabilityContextDigest) ||
      !isTimestamp(receiptValues.issuedAtMs) || receiptValues.issuedAtMs !== clockReading.wallTimeMs ||
      !isDigest(receiptValues.commandFingerprint) || !isDigest(receiptValues.receiptDigest)) {
      return rejectContract();
    }
    const entries: FrozenResourceEntry<K, Definition>[] = [];
    const entryBytes: Uint8Array[] = [];
    for (const rawEntry of rawEntries) {
      const entryValues = readClosedValues(rawEntry, ["snapshot", "deletePolicy"], ["attachment"]);
      const snapshot = entryValues
        ? copySnapshot<K, Definition>(entryValues.snapshot, factory.resourceKind, factory.owner)
        : undefined;
      if (!entryValues || !snapshot || entryValues.deletePolicy !== factory.deletePolicy) {
        return rejectContract();
      }
      let descriptor: ExecutableAttachmentDescriptor<K> | undefined;
      if (Object.hasOwn(entryValues, "attachment")) {
        if (!hasBinding) {
          return rejectContract();
        }
        const attachmentValues = readClosedValues(entryValues.attachment, ["descriptor"]);
        descriptor = attachmentValues
          ? copyDescriptor(attachmentValues.descriptor, factory.resourceKind)
          : undefined;
        if (!descriptor || !sameRef(descriptor.ref, snapshot.ref)) {
          return rejectContract();
        }
      }
      let first: Uint8Array | undefined;
      let second: Uint8Array | undefined;
      try {
        const live = createLiveAdminStoredRecord(snapshot);
        first = copyBytes(Reflect.apply(factory.storedEncode, factory.storedRecordCodec, [live]), false);
        second = copyBytes(Reflect.apply(factory.storedEncode, factory.storedRecordCodec, [live]), false);
      } catch {
        return rejectContract();
      }
      if (!first || !second || !bytesEqual(first, second)) {
        return rejectContract();
      }
      entries.push(freezeEntry(snapshot, factory.deletePolicy, descriptor));
      entryBytes.push(frozenEntryBytes(first, factory.deletePolicy, descriptor, factory.resourceKind));
    }
    if (!resourcesCanonical(entries)) {
      return rejectContract();
    }
    const receiptParts: Uint8Array[] = [
      RECEIPT_PREFIX,
      frame(utf8(bundleRef.id)),
      frame(utf8(receiptValues.commandFingerprint)),
      frame(scopeBytes(sessionRef, operationRef)),
      frame(utf8(factory.resourceKind)),
      frame(utf8(receiptValues.capabilityContextDigest)),
      frame(utf8(String(clockReading.wallTimeMs))),
      frame(utf8(String(clockReading.monotonicMs))),
      frame(utf8(clockReading.clockFingerprint)),
    ];
    for (const bytes of entryBytes) {
      receiptParts.push(frame(bytes));
    }
    const receiptPreimage = concatBytes(receiptParts);
    if (sha256Digest(receiptPreimage) !== receiptValues.receiptDigest) {
      return rejectContract();
    }
    return concatBytes([
      BUNDLE_PREFIX,
      frame(utf8(factory.ownerNamespaceDigest)),
      frame(utf8(factory.resourceKind)),
      frame(utf8(factory.storedRecordCodec.codecId)),
      frame(utf8(String(factory.storedRecordCodec.codecVersion))),
      frame(attachmentToken(factory.attachment?.bindingVersion)),
      frame(receiptPreimage),
      frame(utf8(receiptValues.receiptDigest)),
    ]);
  };

  const decode = (rawBytes: Uint8Array): Readonly<AdminFrozenBundleRecord<K, Definition>> => {
    const source = copyBytes(rawBytes, false);
    if (!source) {
      return rejectCorrupt();
    }
    const outer = readAllFrames(source, BUNDLE_PREFIX);
    if (!outer || outer.length !== 7) {
      return rejectCorrupt();
    }
    const ownerText = outer[0] ? decodeText(outer[0]) : undefined;
    const kindText = outer[1] ? decodeText(outer[1]) : undefined;
    const codecIdText = outer[2] ? decodeText(outer[2]) : undefined;
    const codecVersionText = outer[3] ? decodeText(outer[3]) : undefined;
    const bindingText = outer[4] ? decodeText(outer[4]) : undefined;
    const receiptPreimage = outer[5];
    const receiptDigestText = outer[6] ? decodeText(outer[6]) : undefined;
    const expectedBinding = factory.attachment === undefined
      ? "absent"
      : `present:${factory.attachment.bindingVersion}`;
    if (ownerText !== factory.ownerNamespaceDigest || kindText !== factory.resourceKind ||
      codecIdText !== factory.storedRecordCodec.codecId ||
      codecVersionText !== String(factory.storedRecordCodec.codecVersion) ||
      bindingText !== expectedBinding || !receiptPreimage || !isDigest(receiptDigestText) ||
      sha256Digest(receiptPreimage) !== receiptDigestText) {
      return rejectCorrupt();
    }
    const receiptFrames = readAllFrames(receiptPreimage, RECEIPT_PREFIX);
    if (!receiptFrames || receiptFrames.length < 9 || receiptFrames.length > 72) {
      return rejectCorrupt();
    }
    const freezeKeyText = receiptFrames[0] ? decodeText(receiptFrames[0]) : undefined;
    const commandText = receiptFrames[1] ? decodeText(receiptFrames[1]) : undefined;
    const parsedScope = receiptFrames[2] ? parseScopeBytes(receiptFrames[2]) : undefined;
    const receiptKindText = receiptFrames[3] ? decodeText(receiptFrames[3]) : undefined;
    const contextText = receiptFrames[4] ? decodeText(receiptFrames[4]) : undefined;
    const wallTimeMs = receiptFrames[5] ? parseBase10Time(receiptFrames[5]) : undefined;
    const monotonicMs = receiptFrames[6] ? parseBase10Time(receiptFrames[6]) : undefined;
    const clockFingerprint = receiptFrames[7] ? decodeText(receiptFrames[7]) : undefined;
    if (!isDigest(freezeKeyText) || !isDigest(commandText) || !parsedScope ||
      receiptKindText !== factory.resourceKind || !isDigest(contextText) ||
      wallTimeMs === undefined || monotonicMs === undefined || clockFingerprint === undefined) {
      return rejectCorrupt();
    }
    let clockReading: ClockReading;
    try {
      clockReading = validateClockReading({ wallTimeMs, monotonicMs, clockFingerprint });
    } catch {
      return rejectCorrupt();
    }
    const resources: FrozenResourceEntry<K, Definition>[] = [];
    for (let index = 8; index < receiptFrames.length; index += 1) {
      const entryFrame = receiptFrames[index];
      const entryParts = entryFrame ? readAllFrames(entryFrame, FROZEN_ENTRY_PREFIX) : undefined;
      if (!entryParts || entryParts.length !== 3) {
        return rejectCorrupt();
      }
      const liveBytes = entryParts[0];
      const policyText = entryParts[1] ? decodeText(entryParts[1]) : undefined;
      const attachmentBytes = entryParts[2];
      if (!liveBytes || !attachmentBytes || policyText !== factory.deletePolicy) {
        return rejectCorrupt();
      }
      let decoded: unknown;
      let roundTrip: Uint8Array | undefined;
      try {
        decoded = Reflect.apply(factory.storedDecode, factory.storedRecordCodec, [new Uint8Array(liveBytes)]);
        roundTrip = copyBytes(Reflect.apply(factory.storedEncode, factory.storedRecordCodec, [decoded]), false);
      } catch {
        return rejectCorrupt();
      }
      const record = copyStoredRecord<K, Definition>(decoded, factory.resourceKind, factory.owner);
      if (!roundTrip || !bytesEqual(roundTrip, liveBytes) || !record || record.recordType !== "live") {
        return rejectCorrupt();
      }
      const descriptorResult = parseAttachmentBytes(attachmentBytes, factory.resourceKind);
      if (descriptorResult === null || (descriptorResult !== undefined && factory.attachment === undefined) ||
        (descriptorResult !== undefined && !sameRef(descriptorResult.ref, record.snapshot.ref))) {
        return rejectCorrupt();
      }
      resources.push(freezeEntry(record.snapshot, factory.deletePolicy, descriptorResult));
    }
    if (!resourcesCanonical(resources)) {
      return rejectCorrupt();
    }
    const bundleRef = Object.freeze({
      kind: "frozen-resource-bundle" as const,
      id: freezeKeyText,
      revision: 1,
    });
    const receipt = freezeReceipt({
      bundleRef,
      sessionRef: parsedScope.sessionRef,
      operationRef: parsedScope.operationRef,
      resources,
      capabilityContextDigest: contextText,
      issuedAtMs: wallTimeMs,
      commandFingerprint: commandText,
      receiptDigest: receiptDigestText,
    });
    const record: AdminFrozenBundleRecord<K, Definition> = factory.attachment === undefined
      ? Object.freeze({
          schemaVersion: 1 as const,
          ownerNamespaceDigest: factory.ownerNamespaceDigest,
          resourceKind: factory.resourceKind,
          storedRecordCodecId: factory.storedRecordCodec.codecId,
          storedRecordCodecVersion: factory.storedRecordCodec.codecVersion,
          clockReading: Object.freeze({ ...clockReading }),
          receipt,
        })
      : Object.freeze({
          schemaVersion: 1 as const,
          ownerNamespaceDigest: factory.ownerNamespaceDigest,
          resourceKind: factory.resourceKind,
          storedRecordCodecId: factory.storedRecordCodec.codecId,
          storedRecordCodecVersion: factory.storedRecordCodec.codecVersion,
          attachmentBindingVersion: factory.attachment.bindingVersion,
          clockReading: Object.freeze({ ...clockReading }),
          receipt,
        });
    let canonical: Uint8Array;
    try {
      canonical = encode(record);
    } catch {
      return rejectCorrupt();
    }
    if (!bytesEqual(canonical, source)) {
      return rejectCorrupt();
    }
    return record;
  };

  return Object.freeze({
    codecId: `admin-frozen-resource-bundle-${factory.resourceKind}`,
    codecVersion: factory.storedRecordCodec.codecVersion,
    encode,
    decode,
  });
}

function validateFactory<K extends string, Definition, Callback>(input: unknown): PreparedFactory<K, Definition, Callback> {
  const values = readClosedValues(
    input,
    ["owner", "resourceKind", "deletePolicy", "store", "clock", "storedRecordCodec"],
    ["attachment"],
  );
  if (!values || !isKind(values.resourceKind) || !isPolicy(values.deletePolicy)) {
    return rejectInput();
  }
  const ownerValues = readClosedValues(values.owner, ["appId", "ownerSubjectId"]);
  if (!ownerValues || typeof ownerValues.appId !== "string" || typeof ownerValues.ownerSubjectId !== "string") {
    return rejectInput();
  }
  const owner = Object.freeze({ appId: ownerValues.appId, ownerSubjectId: ownerValues.ownerSubjectId });
  let ownerNamespaceDigest: AdminFreezeDigest;
  try {
    ownerNamespaceDigest = deriveOwnerNamespaceDigest(owner);
  } catch {
    return rejectInput();
  }
  const storeGet = readDataMember(values.store, "get");
  const storeList = readDataMember(values.store, "list");
  const storeCommit = readDataMember(values.store, "commit");
  const clockNow = readDataMember(values.clock, "now");
  const codecValues = readClosedValues(values.storedRecordCodec, ["codecId", "codecVersion", "encode", "decode"]);
  if (typeof storeGet !== "function" || typeof storeList !== "function" || typeof storeCommit !== "function" ||
    typeof clockNow !== "function" || !codecValues ||
    codecValues.codecId !== `admin-stored-record-${values.resourceKind}` ||
    !isPositiveSafeInteger(codecValues.codecVersion) ||
    typeof codecValues.encode !== "function" || typeof codecValues.decode !== "function") {
    return rejectInput();
  }
  let attachment: PreparedFactory<K, Definition, Callback>["attachment"];
  if (Object.hasOwn(values, "attachment")) {
    const attachmentValues = readClosedValues(values.attachment, ["binding", "registry"]);
    const bindingVersion = attachmentValues
      ? readDataMember(attachmentValues.binding, "bindingVersion")
      : undefined;
    const descriptorFor = attachmentValues
      ? readDataMember(attachmentValues.binding, "descriptorFor")
      : undefined;
    const resolveUseLease = attachmentValues
      ? readDataMember(attachmentValues.registry, "resolveUseLease")
      : undefined;
    if (!attachmentValues || typeof bindingVersion !== "string" ||
      !byteLengthWithin(bindingVersion, 1, 64) || !BINDING_PATTERN.test(bindingVersion) ||
      typeof descriptorFor !== "function" || typeof resolveUseLease !== "function") {
      return rejectInput();
    }
    attachment = Object.freeze({
      bindingVersion,
      binding: attachmentValues.binding as AdminFrozenAttachmentBinding<K, Definition>,
      descriptorFor: descriptorFor as AdminFrozenAttachmentBinding<K, Definition>["descriptorFor"],
      registry: attachmentValues.registry as ExecutableAttachmentRegistry<K, Callback>,
      resolveUseLease: resolveUseLease as ExecutableAttachmentRegistry<K, Callback>["resolveUseLease"],
    });
  }
  const storedRecordCodec = Object.freeze({
    codecId: codecValues.codecId as string,
    codecVersion: codecValues.codecVersion,
    encode: codecValues.encode as CanonicalStoreCodec<AdminStoredRecord<K, Definition>>["encode"],
    decode: codecValues.decode as CanonicalStoreCodec<AdminStoredRecord<K, Definition>>["decode"],
  });
  return Object.freeze({
    owner,
    ownerNamespaceDigest,
    resourceKind: values.resourceKind as K,
    deletePolicy: values.deletePolicy,
    store: values.store as AtomicStorePort,
    storeGet: storeGet as AtomicStorePort["get"],
    storeCommit: storeCommit as AtomicStorePort["commit"],
    clock: values.clock as ClockPort,
    clockNow: clockNow as ClockPort["now"],
    storedRecordCodec,
    storedEncode: storedRecordCodec.encode,
    storedDecode: storedRecordCodec.decode,
    attachment,
  });
}

function validateFreezeInput<K extends string, Definition, Callback>(
  input: unknown,
  factory: PreparedFactory<K, Definition, Callback>,
): PreparedFreezeInput<K> {
  const values = readClosedValues(
    input,
    ["sessionRef", "resources", "capabilityContextDigest", "idempotencyKey"],
    ["operationRef"],
  );
  const sessionRef = values ? copyExactRef(values.sessionRef, "session") : undefined;
  const operationRef = values && Object.hasOwn(values, "operationRef")
    ? copyExactRef(values.operationRef, "operation")
    : undefined;
  const rawResources = values ? readDenseArray(values.resources, 1, 64) : undefined;
  if (!values || !sessionRef || (Object.hasOwn(values, "operationRef") && !operationRef) ||
    !rawResources || !isDigest(values.capabilityContextDigest) ||
    typeof values.idempotencyKey !== "string" ||
    !byteLengthWithin(values.idempotencyKey, 1, 256) || !KEY_PATTERN.test(values.idempotencyKey)) {
    return rejectInput();
  }
  const resources: PreparedFreezeInput<K>["resources"][number][] = [];
  const ids = new Set<string>();
  const exactRefs = new Set<string>();
  for (const rawResource of rawResources) {
    const resourceValues = readClosedValues(rawResource, ["ref", "expectedFingerprint"]);
    const ref = resourceValues ? copyExactRef(resourceValues.ref, factory.resourceKind) : undefined;
    if (!resourceValues || !ref || !isDigest(resourceValues.expectedFingerprint)) {
      return rejectInput();
    }
    const exactKey = `${ref.id}\0${ref.revision}`;
    if (ids.has(ref.id) || exactRefs.has(exactKey)) {
      return rejectInput();
    }
    ids.add(ref.id);
    exactRefs.add(exactKey);
    resources.push(Object.freeze({ ref, expectedFingerprint: resourceValues.expectedFingerprint }));
  }
  resources.sort((left, right) => resourceOrder(left.ref, right.ref));
  return Object.freeze({
    sessionRef,
    operationRef,
    resources: Object.freeze(resources),
    capabilityContextDigest: values.capabilityContextDigest,
    idempotencyKey: values.idempotencyKey,
  });
}

function validateBundleInput(input: unknown): PreparedBundleInput {
  const values = readClosedValues(
    input,
    ["bundleRef", "expectedReceiptDigest", "sessionRef", "capabilityContextDigest"],
    ["operationRef"],
  );
  const bundleRef = values ? copyExactRef(values.bundleRef, "frozen-resource-bundle") : undefined;
  const sessionRef = values ? copyExactRef(values.sessionRef, "session") : undefined;
  const operationRef = values && Object.hasOwn(values, "operationRef")
    ? copyExactRef(values.operationRef, "operation")
    : undefined;
  if (!values || !bundleRef || bundleRef.revision !== 1 || !isDigest(bundleRef.id) || !sessionRef ||
    (Object.hasOwn(values, "operationRef") && !operationRef) ||
    !isDigest(values.expectedReceiptDigest) || !isDigest(values.capabilityContextDigest)) {
    return rejectInput();
  }
  return Object.freeze({
    bundleRef,
    expectedReceiptDigest: values.expectedReceiptDigest,
    sessionRef,
    operationRef,
    capabilityContextDigest: values.capabilityContextDigest,
  });
}

function copyOperationId(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const copied = copyExactRef(
    Object.freeze({ kind: "operation" as const, id: value, revision: 1 }),
    "operation",
  );
  return copied && copied.id === value ? copied.id : undefined;
}

function validateCommandKeyInput(input: unknown): PreparedCommandKeyInput {
  const values = readClosedValues(input, ["sessionRef", "operationId", "idempotencyKey"]);
  const sessionRef = values ? copyExactRef(values.sessionRef, "session") : undefined;
  const operationId = values ? copyOperationId(values.operationId) : undefined;
  if (!values || !sessionRef || !operationId ||
    typeof values.idempotencyKey !== "string" ||
    !byteLengthWithin(values.idempotencyKey, 1, 256) ||
    !KEY_PATTERN.test(values.idempotencyKey)) {
    return rejectInput();
  }
  return Object.freeze({
    sessionRef,
    operationId,
    idempotencyKey: values.idempotencyKey,
  });
}

function copyFrozenReceipt<K extends string, Definition, Callback>(
  receipt: FrozenResourceReceipt<K, Definition>,
  factory: PreparedFactory<K, Definition, Callback>,
): FrozenResourceReceipt<K, Definition> {
  const bundleRef = copyExactRef(receipt.bundleRef, "frozen-resource-bundle");
  const sessionRef = copyExactRef(receipt.sessionRef, "session");
  const operationRef = receipt.operationRef === undefined
    ? undefined
    : copyExactRef(receipt.operationRef, "operation");
  if (!bundleRef || !sessionRef || (receipt.operationRef !== undefined && !operationRef) ||
    !isDigest(receipt.capabilityContextDigest) || !isTimestamp(receipt.issuedAtMs) ||
    !isDigest(receipt.commandFingerprint) || !isDigest(receipt.receiptDigest)) {
    return rejectCorrupt();
  }
  const resources: FrozenResourceEntry<K, Definition>[] = [];
  for (const entry of receipt.resources) {
    const snapshot = copySnapshot<K, Definition>(
      entry.snapshot,
      factory.resourceKind,
      factory.owner,
    );
    if (!snapshot || entry.deletePolicy !== factory.deletePolicy) {
      return rejectCorrupt();
    }
    const descriptor = entry.attachment === undefined
      ? undefined
      : copyDescriptor(entry.attachment.descriptor, factory.resourceKind);
    if (entry.attachment !== undefined && !descriptor) {
      return rejectCorrupt();
    }
    resources.push(freezeEntry(snapshot, factory.deletePolicy, descriptor));
  }
  if (!resourcesCanonical(resources)) {
    return rejectCorrupt();
  }
  return freezeReceipt({
    bundleRef,
    sessionRef,
    operationRef,
    resources,
    capabilityContextDigest: receipt.capabilityContextDigest,
    issuedAtMs: receipt.issuedAtMs,
    commandFingerprint: receipt.commandFingerprint,
    receiptDigest: receipt.receiptDigest,
  });
}

function validateUseInput<K extends string, Definition, Callback>(
  input: unknown,
  factory: PreparedFactory<K, Definition, Callback>,
): PreparedUseInput<K> {
  const values = readClosedValues(
    input,
    ["bundleRef", "expectedReceiptDigest", "sessionRef", "resourceRef", "capabilityContextDigest"],
    ["operationRef"],
  );
  if (!values) {
    return rejectInput();
  }
  const base = validateBundleInput(
    Object.hasOwn(values, "operationRef")
      ? {
          bundleRef: values.bundleRef,
          expectedReceiptDigest: values.expectedReceiptDigest,
          sessionRef: values.sessionRef,
          operationRef: values.operationRef,
          capabilityContextDigest: values.capabilityContextDigest,
        }
      : {
          bundleRef: values.bundleRef,
          expectedReceiptDigest: values.expectedReceiptDigest,
          sessionRef: values.sessionRef,
          capabilityContextDigest: values.capabilityContextDigest,
        },
  );
  const resourceRef = copyExactRef(values.resourceRef, factory.resourceKind);
  if (!resourceRef) {
    return rejectInput();
  }
  return Object.freeze({ ...base, resourceRef });
}

type ProjectedRuntimeError = Readonly<{
  code: RuntimeHostErrorCode;
  currentRevision: number | undefined;
  safeRef: string | undefined;
  causeRef: string | undefined;
}>;

function enumerableOwnDataKeys(input: object): readonly string[] | undefined {
  try {
    const output: string[] = [];
    for (const key of Reflect.ownKeys(input)) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor) {
        return undefined;
      }
      if (descriptor.enumerable !== true) {
        continue;
      }
      if (typeof key !== "string" || !("value" in descriptor) || descriptor.value === undefined) {
        return undefined;
      }
      output.push(key);
    }
    return Object.freeze(output);
  } catch {
    return undefined;
  }
}

function projectRuntimeError(error: unknown): ProjectedRuntimeError | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  try {
    const enumerableKeys = enumerableOwnDataKeys(error);
    const allowed = new Set(["code", "retry", "recovery", "safeRef", "causeRef", "currentRevision"]);
    if (!enumerableKeys || enumerableKeys.some((key) => !allowed.has(key))) {
      return undefined;
    }
    const read = (key: string): unknown => {
      const descriptor = Object.getOwnPropertyDescriptor(error, key);
      return descriptor && "value" in descriptor && descriptor.enumerable === true
        ? descriptor.value
        : undefined;
    };
    const code = read("code");
    const retry = read("retry");
    const recovery = read("recovery");
    if (typeof code !== "string" || !(RUNTIME_CODES as readonly string[]).includes(code) ||
      typeof retry !== "string" || typeof recovery !== "string") {
      return undefined;
    }
    const safeRefValue = read("safeRef");
    const causeRefValue = read("causeRef");
    const currentRevisionValue = read("currentRevision");
    const safeRef = safeRefValue === undefined
      ? undefined
      : typeof safeRefValue === "string" && RUNTIME_ID_PATTERN.test(safeRefValue)
        ? safeRefValue
        : null;
    const causeRef = causeRefValue === undefined
      ? undefined
      : typeof causeRefValue === "string" && RUNTIME_ID_PATTERN.test(causeRefValue)
        ? causeRefValue
        : null;
    const currentRevision = currentRevisionValue === undefined
      ? undefined
      : typeof currentRevisionValue === "number" && Number.isInteger(currentRevisionValue) &&
          currentRevisionValue >= 0 && currentRevisionValue <= 2_147_483_647
        ? currentRevisionValue
        : null;
    if (safeRef === null || causeRef === null || currentRevision === null ||
      (code === "REVISION_CONFLICT" ? currentRevision === undefined : currentRevision !== undefined)) {
      return undefined;
    }
    const context: { safeRef?: string; causeRef?: string; currentRevision?: number } = {};
    if (safeRef !== undefined) context.safeRef = safeRef;
    if (causeRef !== undefined) context.causeRef = causeRef;
    if (currentRevision !== undefined) context.currentRevision = currentRevision;
    const rebuilt = createRuntimeHostError(code as RuntimeHostErrorCode, Reflect.ownKeys(context).length > 0
      ? Object.freeze(context)
      : undefined);
    if (rebuilt.retry !== retry || rebuilt.recovery !== recovery || rebuilt.code !== code) {
      return undefined;
    }
    return Object.freeze({
      code: code as RuntimeHostErrorCode,
      currentRevision,
      safeRef,
      causeRef,
    });
  } catch {
    return undefined;
  }
}

function throwProjectedRuntime(projected: ProjectedRuntimeError): never {
  const context: { safeRef?: string; causeRef?: string; currentRevision?: number } = {};
  if (projected.safeRef !== undefined) context.safeRef = projected.safeRef;
  if (projected.causeRef !== undefined) context.causeRef = projected.causeRef;
  if (projected.currentRevision !== undefined) context.currentRevision = projected.currentRevision;
  throw createRuntimeHostError(projected.code, Reflect.ownKeys(context).length > 0 ? Object.freeze(context) : undefined);
}

function normalizeGetError(error: unknown): never {
  const projected = projectRuntimeError(error);
  if (!projected) {
    throw createRuntimeHostError("STORAGE_UNAVAILABLE");
  }
  if (projected.code === "STORAGE_CORRUPT" || projected.code === "STORAGE_UNAVAILABLE") {
    return throwProjectedRuntime(projected);
  }
  if (projected.code === "HOST_TRANSPORT_UNAVAILABLE") {
    throw createRuntimeHostError("STORAGE_UNAVAILABLE");
  }
  throw createRuntimeHostError("STORAGE_CORRUPT");
}

function normalizeClockError(error: unknown): never {
  const projected = projectRuntimeError(error);
  if (projected?.code === "CLOCK_UNSAFE" || projected?.code === "HOST_RESPONSE_INVALID") {
    return throwProjectedRuntime(projected);
  }
  throw createRuntimeHostError("CLOCK_UNSAFE");
}

function projectAttachmentError(error: unknown): AdminErrorCode | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  try {
    const keys = enumerableOwnDataKeys(error);
    if (!keys || keys.length !== 3 ||
      !keys.includes("code") || !keys.includes("retry") || !keys.includes("recovery")) {
      return undefined;
    }
    const read = (key: string): unknown => {
      const descriptor = Object.getOwnPropertyDescriptor(error, key);
      return descriptor && "value" in descriptor && descriptor.enumerable === true
        ? descriptor.value
        : undefined;
    };
    const code = read("code");
    if (typeof code !== "string" || !(ADMIN_ATTACHMENT_CODES as readonly string[]).includes(code)) {
      return undefined;
    }
    const rebuilt = createAdminError({ code: code as AdminErrorCode });
    return rebuilt.retry === read("retry") && rebuilt.recovery === read("recovery")
      ? code as AdminErrorCode
      : undefined;
  } catch {
    return undefined;
  }
}

async function storeGet<T extends Readonly<object>, K extends string, Definition, Callback>(
  factory: PreparedFactory<K, Definition, Callback>,
  kind: string,
  id: string,
  codec: CanonicalStoreCodec<T>,
): Promise<StoredEnvelope<T> | null> {
  try {
    return await Reflect.apply(factory.storeGet, factory.store, [{
      owner: factory.owner,
      kind,
      id,
      codec,
    }]) as StoredEnvelope<T> | null;
  } catch (error) {
    return normalizeGetError(error);
  }
}

function validateEnvelope<T extends Readonly<object>, K extends string, Definition, Callback>(
  raw: unknown,
  factory: PreparedFactory<K, Definition, Callback>,
  expectedKind: string,
  expectedId: string,
  codec: CanonicalStoreCodec<T>,
): Readonly<{
  ref: ExactRef<string>;
  valueDigest: AdminFreezeDigest;
  canonicalBytes: Uint8Array;
  value: Readonly<T>;
}> {
  const values = readClosedValues(raw, ["ref", "ownerDigest", "codecVersion", "value", "valueDigest"]);
  const ref = values ? copyExactRef(values.ref, expectedKind) : undefined;
  if (!values || !ref || ref.id !== expectedId || values.ownerDigest !== factory.ownerNamespaceDigest ||
    values.codecVersion !== codec.codecVersion || !isDigest(values.valueDigest)) {
    return rejectCorrupt();
  }
  let first: Uint8Array | undefined;
  let second: Uint8Array | undefined;
  let decoded: unknown;
  let third: Uint8Array | undefined;
  try {
    first = copyBytes(Reflect.apply(codec.encode, codec, [values.value]), false);
    second = copyBytes(Reflect.apply(codec.encode, codec, [values.value]), false);
    if (!first || !second || !bytesEqual(first, second) || sha256Digest(first) !== values.valueDigest) {
      return rejectCorrupt();
    }
    decoded = Reflect.apply(codec.decode, codec, [new Uint8Array(first)]);
    third = copyBytes(Reflect.apply(codec.encode, codec, [decoded]), false);
  } catch {
    return rejectCorrupt();
  }
  if (!first || !third || !bytesEqual(first, third)) {
    return rejectCorrupt();
  }
  return Object.freeze({
    ref,
    valueDigest: values.valueDigest,
    canonicalBytes: new Uint8Array(first),
    value: decoded as Readonly<T>,
  });
}

function validateStoredEnvelope<K extends string, Definition, Callback>(
  raw: unknown,
  factory: PreparedFactory<K, Definition, Callback>,
  expectedId: string,
): ValidatedStoredRecord<K, Definition> {
  const validated = validateEnvelope(
    raw,
    factory,
    factory.resourceKind,
    expectedId,
    factory.storedRecordCodec,
  );
  const value = copyStoredRecord<K, Definition>(validated.value, factory.resourceKind, factory.owner);
  if (!value) {
    return rejectCorrupt();
  }
  const recordRef = value.recordType === "live" ? value.snapshot.ref : value.tombstone.ref;
  if (!sameRef(validated.ref as ExactRef<K>, recordRef)) {
    return rejectCorrupt();
  }
  return Object.freeze({
    envelopeRef: validated.ref as ExactRef<K>,
    valueDigest: validated.valueDigest,
    canonicalBytes: new Uint8Array(validated.canonicalBytes),
    value,
  });
}

function validateBundleEnvelope<K extends string, Definition, Callback>(
  raw: unknown,
  factory: PreparedFactory<K, Definition, Callback>,
  expectedRef: ExactRef<"frozen-resource-bundle">,
  codec: CanonicalStoreCodec<AdminFrozenBundleRecord<K, Definition>>,
): AdminFrozenBundleRecord<K, Definition> {
  const validated = validateEnvelope(raw, factory, "frozen-resource-bundle", expectedRef.id, codec);
  if (!sameRef(validated.ref as ExactRef<"frozen-resource-bundle">, expectedRef)) {
    return rejectCorrupt();
  }
  return validated.value as AdminFrozenBundleRecord<K, Definition>;
}

function sameScope<K extends string, Definition>(
  receipt: FrozenResourceReceipt<K, Definition>,
  input: PreparedBundleInput,
): boolean {
  return sameRef(receipt.sessionRef, input.sessionRef) &&
    (receipt.operationRef === undefined
      ? input.operationRef === undefined
      : input.operationRef !== undefined && sameRef(receipt.operationRef, input.operationRef));
}

function validateCommitReceipt(
  raw: unknown,
  bundleRef: ExactRef<"frozen-resource-bundle">,
  commitFingerprint: AdminFreezeDigest,
  bundleValueDigest: AdminFreezeDigest,
): void {
  const values = readClosedValues(raw, [
    "ref", "previousRevision", "revision", "inputFingerprint", "valueDigest",
  ]);
  const ref = values ? copyExactRef(values.ref, "frozen-resource-bundle") : undefined;
  if (!values || !ref || !sameRef(ref, bundleRef) || values.previousRevision !== 0 ||
    values.revision !== 1 || values.inputFingerprint !== commitFingerprint ||
    values.valueDigest !== bundleValueDigest) {
    return rejectCorrupt();
  }
}

function copyAttachmentLease<K extends string, Callback>(
  input: unknown,
  descriptor: ExecutableAttachmentDescriptor<K>,
  kind: K,
): AttachmentUseLease<K, Callback> | undefined {
  const values = readClosedValues(input, [
    "descriptor", "runtimeInstanceId", "attachmentReceiptDigest", "leaseDigest", "callback",
  ]);
  const copiedDescriptor = values ? copyDescriptor(values.descriptor, kind) : undefined;
  if (!values || !copiedDescriptor || !descriptorsEqual(copiedDescriptor, descriptor) ||
    typeof values.runtimeInstanceId !== "string" || !RUNTIME_ID_PATTERN.test(values.runtimeInstanceId) ||
    !isDigest(values.attachmentReceiptDigest) || !isDigest(values.leaseDigest)) {
    return undefined;
  }
  return Object.freeze({
    descriptor: copiedDescriptor,
    runtimeInstanceId: values.runtimeInstanceId,
    attachmentReceiptDigest: values.attachmentReceiptDigest,
    leaseDigest: values.leaseDigest,
    callback: values.callback as Callback,
  });
}

function computeUseDigest<K extends string>(input: Readonly<{
  bundleRef: ExactRef<"frozen-resource-bundle">;
  receiptDigest: AdminFreezeDigest;
  resourceRef: ExactRef<K>;
  snapshotFingerprint: AdminFreezeDigest;
  observedRef: ExactRef<K>;
  observedValueDigest: AdminFreezeDigest;
  recordType: "live" | "tombstone";
  capabilityContextDigest: AdminFreezeDigest;
  attachmentLeaseDigest: AdminFreezeDigest | undefined;
}>, kind: K): AdminFreezeDigest {
  return sha256Digest(concatBytes([
    USE_PREFIX,
    frame(canonicalRef(input.bundleRef, "frozen-resource-bundle")),
    frame(utf8(input.receiptDigest)),
    frame(canonicalRef(input.resourceRef, kind)),
    frame(utf8(input.snapshotFingerprint)),
    frame(canonicalRef(input.observedRef, kind)),
    frame(utf8(input.observedValueDigest)),
    frame(utf8(input.recordType)),
    frame(utf8(input.capabilityContextDigest)),
    frame(input.attachmentLeaseDigest ? utf8(input.attachmentLeaseDigest) : EMPTY),
  ]));
}

export function createAdminFreezeService<
  K extends string,
  Definition,
  Callback = never,
>(options: Readonly<{
  owner: OwnerScope;
  resourceKind: K;
  deletePolicy: DeletePolicy;
  store: AtomicStorePort;
  clock: ClockPort;
  storedRecordCodec: CanonicalStoreCodec<AdminStoredRecord<K, Definition>>;
  attachment?: Readonly<{
    binding: AdminFrozenAttachmentBinding<K, Definition>;
    registry: ExecutableAttachmentRegistry<K, Callback>;
  }>;
}>): AdminFreezeService<K, Definition, Callback> {
  const factory = validateFactory<K, Definition, Callback>(options);
  const bundleCodec = createBundleCodec(factory);

  const readBundleRow = async (
    bundleRef: ExactRef<"frozen-resource-bundle">,
  ): Promise<AdminFrozenBundleRecord<K, Definition> | null> => {
    const raw = await storeGet(factory, "frozen-resource-bundle", bundleRef.id, bundleCodec);
    return raw === null ? null : validateBundleEnvelope(raw, factory, bundleRef, bundleCodec);
  };

  const freeze = async (rawInput: FreezeExactInput<K>): Promise<FrozenResourceReceipt<K, Definition>> => {
    const input = validateFreezeInput(rawInput, factory);
    const freezeKey = computeFreezeKey(factory.ownerNamespaceDigest, factory.resourceKind, input.idempotencyKey);
    const commandFingerprint = computeCommandFingerprint(factory, input);
    const bundleRef = Object.freeze({
      kind: "frozen-resource-bundle" as const,
      id: freezeKey,
      revision: 1,
    });

    const existing = await readBundleRow(bundleRef);
    if (existing) {
      if (existing.receipt.commandFingerprint !== commandFingerprint) {
        return rejectAdmin("IDEMPOTENCY_CONFLICT");
      }
      return existing.receipt;
    }

    const passA: FreezePass<K, Definition>[] = [];
    for (const request of input.resources) {
      const raw = await storeGet(factory, factory.resourceKind, request.ref.id, factory.storedRecordCodec);
      if (raw === null) {
        return rejectAdmin("REF_STALE");
      }
      const record = validateStoredEnvelope(raw, factory, request.ref.id);
      if (record.value.recordType === "tombstone") {
        return rejectAdmin("RESOURCE_TOMBSTONED");
      }
      if (!sameRef(record.value.snapshot.ref, request.ref)) {
        return rejectAdmin("REF_STALE");
      }
      if (record.value.snapshot.fingerprint !== request.expectedFingerprint) {
        return rejectAdmin("FINGERPRINT_MISMATCH");
      }
      if (record.value.snapshot.state !== "active") {
        return rejectAdmin("RESOURCE_DISABLED");
      }
      const snapshot = record.value.snapshot;
      let descriptor: ExecutableAttachmentDescriptor<K> | undefined;
      if (factory.attachment) {
        const readDescriptor = (): ExecutableAttachmentDescriptor<K> | undefined => {
          let result: unknown;
          try {
            result = Reflect.apply(factory.attachment!.descriptorFor, factory.attachment!.binding, [snapshot]);
          } catch {
            return rejectContract();
          }
          if (result === null) {
            return undefined;
          }
          const copied = copyDescriptor(result, factory.resourceKind);
          if (!copied || !sameRef(copied.ref, snapshot.ref)) {
            return rejectContract();
          }
          return copied;
        };
        const first = readDescriptor();
        const second = readDescriptor();
        if (!descriptorsEqual(first, second)) {
          return rejectContract();
        }
        descriptor = first;
      }
      passA.push(Object.freeze({
        request,
        snapshot,
        envelopeRef: record.envelopeRef,
        valueDigest: record.valueDigest,
        canonicalLiveBytes: new Uint8Array(record.canonicalBytes),
        descriptor,
      }));
    }

    for (const first of passA) {
      const raw = await storeGet(factory, factory.resourceKind, first.request.ref.id, factory.storedRecordCodec);
      if (raw === null) {
        return rejectAdmin("REF_STALE");
      }
      const record = validateStoredEnvelope(raw, factory, first.request.ref.id);
      if (record.value.recordType !== "live" ||
        !sameRef(record.envelopeRef, first.envelopeRef) ||
        record.valueDigest !== first.valueDigest ||
        record.value.snapshot.fingerprint !== first.snapshot.fingerprint) {
        return rejectAdmin("REF_STALE");
      }
    }

    let clockReading: ClockReading;
    try {
      const reading = Reflect.apply(factory.clockNow, factory.clock, []);
      clockReading = validateClockReading(reading);
    } catch (error) {
      return normalizeClockError(error);
    }
    const resources = Object.freeze(passA.map((entry) =>
      freezeEntry(entry.snapshot, factory.deletePolicy, entry.descriptor)));
    const receiptParts: Uint8Array[] = [
      RECEIPT_PREFIX,
      frame(utf8(freezeKey)),
      frame(utf8(commandFingerprint)),
      frame(scopeBytes(input.sessionRef, input.operationRef)),
      frame(utf8(factory.resourceKind)),
      frame(utf8(input.capabilityContextDigest)),
      frame(utf8(String(clockReading.wallTimeMs))),
      frame(utf8(String(clockReading.monotonicMs))),
      frame(utf8(clockReading.clockFingerprint)),
    ];
    for (const entry of passA) {
      receiptParts.push(frame(frozenEntryBytes(
        entry.canonicalLiveBytes,
        factory.deletePolicy,
        entry.descriptor,
        factory.resourceKind,
      )));
    }
    const receiptPreimage = concatBytes(receiptParts);
    const receiptDigest = sha256Digest(receiptPreimage);
    const receipt = freezeReceipt({
      bundleRef,
      sessionRef: input.sessionRef,
      operationRef: input.operationRef,
      resources,
      capabilityContextDigest: input.capabilityContextDigest,
      issuedAtMs: clockReading.wallTimeMs,
      commandFingerprint,
      receiptDigest,
    });
    const bundleRecord: AdminFrozenBundleRecord<K, Definition> = factory.attachment === undefined
      ? Object.freeze({
          schemaVersion: 1 as const,
          ownerNamespaceDigest: factory.ownerNamespaceDigest,
          resourceKind: factory.resourceKind,
          storedRecordCodecId: factory.storedRecordCodec.codecId,
          storedRecordCodecVersion: factory.storedRecordCodec.codecVersion,
          clockReading: Object.freeze({ ...clockReading }),
          receipt,
        })
      : Object.freeze({
          schemaVersion: 1 as const,
          ownerNamespaceDigest: factory.ownerNamespaceDigest,
          resourceKind: factory.resourceKind,
          storedRecordCodecId: factory.storedRecordCodec.codecId,
          storedRecordCodecVersion: factory.storedRecordCodec.codecVersion,
          attachmentBindingVersion: factory.attachment.bindingVersion,
          clockReading: Object.freeze({ ...clockReading }),
          receipt,
        });
    let bundleBytes: Uint8Array;
    try {
      bundleBytes = bundleCodec.encode(bundleRecord);
    } catch {
      return rejectContract();
    }
    if (bundleBytes.byteLength > MAX_BUNDLE_BYTES) {
      return rejectContract();
    }
    const bundleValueDigest = sha256Digest(bundleBytes);
    const commitBase = Object.freeze({
      owner: factory.owner,
      kind: "frozen-resource-bundle",
      id: freezeKey,
      expectedRevision: 0,
      value: bundleRecord,
      codec: bundleCodec,
    });
    let commitFingerprint: AdminFreezeDigest;
    try {
      commitFingerprint = computeAtomicCommitFingerprint(commitBase);
    } catch {
      return rejectContract();
    }
    let commitReceipt: StoreCommitReceipt;
    try {
      commitReceipt = await Reflect.apply(factory.storeCommit, factory.store, [{
        ...commitBase,
        idempotencyKey: freezeKey,
        inputFingerprint: commitFingerprint,
      }]) as StoreCommitReceipt;
    } catch (error) {
      const projected = projectRuntimeError(error);
      if (projected?.code === "REVISION_CONFLICT" || projected?.code === "IDEMPOTENCY_CONFLICT") {
        const winner = await readBundleRow(bundleRef);
        if (!winner) {
          return rejectCorrupt();
        }
        if (winner.receipt.commandFingerprint !== commandFingerprint) {
          return rejectAdmin("IDEMPOTENCY_CONFLICT");
        }
        return winner.receipt;
      }
      if (projected) {
        return throwProjectedRuntime(projected);
      }
      throw createRuntimeHostError("STORAGE_UNAVAILABLE");
    }
    validateCommitReceipt(commitReceipt, bundleRef, commitFingerprint, bundleValueDigest);
    return receipt;
  };

  const readBundle = async (rawInput: ReadFrozenBundleInput): Promise<FrozenResourceReceipt<K, Definition>> => {
    const input = validateBundleInput(rawInput);
    const record = await readBundleRow(input.bundleRef);
    if (!record || !sameScope(record.receipt, input) ||
      record.receipt.capabilityContextDigest !== input.capabilityContextDigest) {
      return rejectAdmin("RESOLUTION_DENIED");
    }
    if (record.receipt.receiptDigest !== input.expectedReceiptDigest) {
      return rejectAdmin("FINGERPRINT_MISMATCH");
    }
    return record.receipt;
  };

  const readBundleByCommandKey = async (
    rawInput: ReadFrozenBundleByCommandKeyInput,
  ): Promise<ReadFrozenBundleByCommandKeyResult<K, Definition>> => {
    const input = validateCommandKeyInput(rawInput);
    const freezeKey = computeFreezeKey(
      factory.ownerNamespaceDigest,
      factory.resourceKind,
      input.idempotencyKey,
    );
    const bundleRef = Object.freeze({
      kind: "frozen-resource-bundle" as const,
      id: freezeKey,
      revision: 1,
    });
    const raw = await storeGet(factory, "frozen-resource-bundle", freezeKey, bundleCodec);
    if (raw === null) {
      return Object.freeze({ kind: "absent" as const });
    }
    const record = validateBundleEnvelope(raw, factory, bundleRef, bundleCodec);
    const stored = record.receipt;
    if (!sameRef(stored.sessionRef, input.sessionRef) ||
      stored.operationRef === undefined ||
      stored.operationRef.id !== input.operationId) {
      return rejectAdmin("IDEMPOTENCY_CONFLICT");
    }
    const resources: PreparedFreezeInput<K>["resources"][number][] = [];
    for (const entry of stored.resources) {
      resources.push(Object.freeze({
        ref: entry.snapshot.ref,
        expectedFingerprint: entry.snapshot.fingerprint,
      }));
    }
    resources.sort((left, right) => resourceOrder(left.ref, right.ref));
    const recomputed = computeCommandFingerprint(factory, Object.freeze({
      sessionRef: stored.sessionRef,
      operationRef: stored.operationRef,
      resources: Object.freeze(resources),
      capabilityContextDigest: stored.capabilityContextDigest,
      idempotencyKey: input.idempotencyKey,
    }));
    if (recomputed !== stored.commandFingerprint) {
      return rejectCorrupt();
    }
    return Object.freeze({
      kind: "present" as const,
      receipt: copyFrozenReceipt(stored, factory),
    });
  };

  const resolveForUse = async (rawInput: Readonly<{
    bundleRef: ExactRef<"frozen-resource-bundle">;
    expectedReceiptDigest: AdminFreezeDigest;
    sessionRef: ExactRef<"session">;
    operationRef?: ExactRef<"operation">;
    resourceRef: ExactRef<K>;
    capabilityContextDigest: AdminFreezeDigest;
  }>): Promise<FrozenResourceUseLease<K, Definition, Callback>> => {
    const input = validateUseInput(rawInput, factory);
    const record = await readBundleRow(input.bundleRef);
    const entry = record?.receipt.resources.find((candidate) => sameRef(candidate.snapshot.ref, input.resourceRef));
    if (!record || !entry || !sameScope(record.receipt, input)) {
      return rejectAdmin("RESOLUTION_DENIED");
    }
    if (record.receipt.receiptDigest !== input.expectedReceiptDigest) {
      return rejectAdmin("FINGERPRINT_MISMATCH");
    }
    if (record.receipt.capabilityContextDigest !== input.capabilityContextDigest) {
      return rejectAdmin("RESOLUTION_DENIED");
    }
    const rawCurrent = await storeGet(
      factory,
      factory.resourceKind,
      input.resourceRef.id,
      factory.storedRecordCodec,
    );
    if (rawCurrent === null) {
      return rejectCorrupt();
    }
    const current = validateStoredEnvelope(rawCurrent, factory, input.resourceRef.id);
    if (current.value.recordType === "live") {
      if (current.value.snapshot.ref.revision < entry.snapshot.ref.revision) {
        return rejectCorrupt();
      }
      if (current.value.snapshot.ref.revision === entry.snapshot.ref.revision) {
        let frozenBytes: Uint8Array | undefined;
        try {
          frozenBytes = copyBytes(Reflect.apply(factory.storedEncode, factory.storedRecordCodec, [
            createLiveAdminStoredRecord(entry.snapshot),
          ]), false);
        } catch {
          return rejectContract();
        }
        if (!frozenBytes || current.value.snapshot.fingerprint !== entry.snapshot.fingerprint ||
          current.valueDigest !== sha256Digest(frozenBytes)) {
          return rejectCorrupt();
        }
      }
      if (current.value.snapshot.state !== "active") {
        return rejectAdmin("RESOURCE_DISABLED");
      }
    } else {
      if (current.value.tombstone.previousRef.revision < entry.snapshot.ref.revision ||
        current.value.tombstone.policy !== entry.deletePolicy) {
        return rejectCorrupt();
      }
      if (entry.deletePolicy === "revoke_on_next_use") {
        return rejectAdmin("RESOURCE_REVOKED");
      }
      if (entry.deletePolicy === "deny_while_referenced") {
        return rejectAdmin("RESOLUTION_DENIED");
      }
    }
    let attachmentLease: AttachmentUseLease<K, Callback> | undefined;
    if (entry.attachment) {
      if (!factory.attachment) {
        return rejectCorrupt();
      }
      try {
        const rawLease = Reflect.apply(
          factory.attachment.resolveUseLease,
          factory.attachment.registry,
          [{ descriptor: entry.attachment.descriptor }],
        );
        attachmentLease = copyAttachmentLease(rawLease, entry.attachment.descriptor, factory.resourceKind);
        if (!attachmentLease) {
          return rejectContract();
        }
      } catch (error) {
        const code = projectAttachmentError(error);
        if (code) {
          return rejectAdmin(code);
        }
        return rejectContract();
      }
    }
    const observedRef = current.envelopeRef;
    const observedRecord = Object.freeze({
      ref: observedRef,
      valueDigest: current.valueDigest,
      recordType: current.value.recordType,
    });
    const useDigest = computeUseDigest({
      bundleRef: input.bundleRef,
      receiptDigest: record.receipt.receiptDigest,
      resourceRef: input.resourceRef,
      snapshotFingerprint: entry.snapshot.fingerprint,
      observedRef,
      observedValueDigest: current.valueDigest,
      recordType: current.value.recordType,
      capabilityContextDigest: input.capabilityContextDigest,
      attachmentLeaseDigest: attachmentLease?.leaseDigest,
    }, factory.resourceKind);
    return attachmentLease === undefined
      ? Object.freeze({
          bundleRef: input.bundleRef,
          receiptDigest: record.receipt.receiptDigest,
          resourceRef: input.resourceRef,
          snapshot: entry.snapshot,
          observedRecord,
          capabilityContextDigest: input.capabilityContextDigest,
          useDigest,
        })
      : Object.freeze({
          bundleRef: input.bundleRef,
          receiptDigest: record.receipt.receiptDigest,
          resourceRef: input.resourceRef,
          snapshot: entry.snapshot,
          observedRecord,
          capabilityContextDigest: input.capabilityContextDigest,
          useDigest,
          attachment: attachmentLease,
        });
  };

  return Object.freeze({ freeze, readBundle, readBundleByCommandKey, resolveForUse });
}
