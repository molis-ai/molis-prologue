import type { AtomicStorePort, CanonicalStoreCodec, StoreCommit, StoreCommitReceipt, StoredEnvelope } from "../../../kernel/store.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import { validateClockReading, type ClockPort, type ClockReading } from "../../../kernel/clock.js";
import { createRuntimeHostError, type RuntimeHostError } from "../../../kernel/runtime-error.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import {
  canonicalizeAdminCreateCommand,
  canonicalizeAdminUpdateCommand,
  ledgerPhaseDigest,
  type AdminMutationDigest,
  type CanonicalAdminMutationCommand,
  type DeletePolicy,
} from "../domain/commands.js";
import { createAdminError, type AdminError, type AdminErrorCode } from "../domain/errors.js";
import { validateExactRef } from "../domain/exact-ref.js";
import {
  createImmutableAdminSnapshot,
  type AdminSnapshot,
  type CanonicalAdminDefinition,
} from "../domain/snapshot.js";
import {
  createLiveAdminStoredRecord,
  type AdminStoredRecord,
} from "../domain/stored-record.js";

export interface AdminMutationReceipt<K extends string, T> {
  readonly receiptRef: ExactRef<"admin-mutation-receipt">;
  readonly ref: ExactRef<K>;
  readonly snapshot: AdminSnapshot<K, T>;
  readonly commandFingerprint: AdminMutationDigest;
  readonly changedFieldsDigest: AdminMutationDigest;
}

export interface AdminDeleteReceipt<K extends string> {
  readonly previousRef: ExactRef<K>;
  readonly tombstoneRef: ExactRef<K>;
  readonly policy: DeletePolicy;
  readonly referenceCountAtCommit: number;
  readonly commandFingerprint: AdminMutationDigest;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}

export interface AdminMutationPhaseCodec<Intent, Receipt> {
  readonly codecId: string;
  readonly codecVersion: 1;
  readonly maxIntentBytes: number;
  readonly maxReceiptBytes: number;
  encodeIntent(intent: Readonly<Intent>): Uint8Array;
  decodeIntent(bytes: Uint8Array): Readonly<Intent>;
  encodeReceipt(receipt: Readonly<Receipt>): Uint8Array;
  decodeReceipt(bytes: Uint8Array): Readonly<Receipt>;
}

export type AdminMutationPrepareResult<Intent> =
  | Readonly<{ outcome: "prepared"; intent: Readonly<Intent> }>
  | Readonly<{ outcome: "rejected"; error: AdminError }>;

export type AdminMutationApplyResult<Receipt> =
  | Readonly<{ outcome: "committed"; receipt: Readonly<Receipt> }>
  | Readonly<{ outcome: "rejected"; error: AdminError }>;

export interface AdminMutationLedger {
  execute<K extends string, Intent, Receipt>(input: Readonly<{
    command: CanonicalAdminMutationCommand<K, unknown>;
    phaseCodec: AdminMutationPhaseCodec<Intent, Receipt>;
    prepare(): Promise<AdminMutationPrepareResult<Intent>>;
    apply(intent: Readonly<Intent>): Promise<AdminMutationApplyResult<Receipt>>;
  }>): Promise<Readonly<Receipt>>;
}

export interface AdminMutationService<K extends string, T> {
  create(input: Readonly<{
    resourceId: string;
    definition: CanonicalAdminDefinition<K, T>;
    changedFieldsDigest: AdminMutationDigest;
    idempotencyKey: string;
  }>): Promise<AdminMutationReceipt<K, T>>;
  update(input: Readonly<{
    ref: ExactRef<K>;
    expectedRevision: number;
    typedPayloadFingerprint: AdminMutationDigest;
    changedFieldsDigest: AdminMutationDigest;
    idempotencyKey: string;
    prepareNextDefinition(current: AdminSnapshot<K, T>): Promise<
      | Readonly<{ outcome: "ready"; definition: CanonicalAdminDefinition<K, T> }>
      | Readonly<{ outcome: "rejected"; error: AdminError }>
    >;
  }>): Promise<AdminMutationReceipt<K, T>>;
}

/** Internal registration-owned definition → live snapshot state projection (not a public package export). */
export interface AdminMutationStateProjection<T> {
  readonly projectState: (
    definition: Readonly<T>,
  ) => AdminSnapshot<string, unknown>["state"];
}

type LiveSnapshotState = AdminSnapshot<string, unknown>["state"];

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

const textEncoder = new TextEncoder();
const LEDGER_PREFIX = "prologue-admin-mutation-ledger-v1\0";
const CREATE_INTENT_PREFIX = "prologue-admin-create-intent-v1\0";
const UPDATE_INTENT_PREFIX = "prologue-admin-update-intent-v1\0";
const RECEIPT_PREFIX = "prologue-admin-mutation-receipt-v1\0";
const MAX_INTENT = 491_520;
const MAX_RECEIPT = 491_520;
const MAX_LEDGER = 1_048_576;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

type CreateUpdateIntent = Readonly<{
  commandKind: "create" | "update";
  resourceKind: string;
  resourceId: string;
  expectedRevision: number;
  targetRevision: number;
  clock: ClockReading;
  storedRecordCodecId: string;
  storedRecordCodecVersion: number;
  storedRecordDigest: AdminMutationDigest;
  resourcePhaseKey: AdminMutationDigest;
  resourceCommitInputFingerprint: AdminMutationDigest;
  storedRecordBytes: Uint8Array;
}>;

type CreateUpdateReceipt = AdminMutationReceipt<string, unknown>;

type LedgerHeader = Readonly<{
  schemaVersion: 1;
  state: "prepared" | "committed" | "rejected";
  ledgerRevision: number;
  appId: string;
  ownerSubjectId: string;
  ledgerId: AdminMutationDigest;
  commandKind: "create" | "update" | "delete";
  idempotencyKey: string;
  commandFingerprint: AdminMutationDigest;
  resourceKind: string;
  resourceId: string;
  expectedRevision: number;
  typedPayloadFingerprint: AdminMutationDigest;
  deletePolicy: DeletePolicy;
  capabilityToken: string;
  changedFieldsDigest: AdminMutationDigest;
  resourcePhaseKey: AdminMutationDigest;
}>;

type LedgerPhase = Readonly<{
  codecId: string;
  codecVersion: 1;
  maxIntentBytes: number;
  maxReceiptBytes: number;
  intentDigest: AdminMutationDigest;
  receiptDigest: AdminMutationDigest | null;
}>;

type LedgerError = Readonly<{
  schemaVersion: 1;
  errorType: "AdminError";
  phase: "prepare" | "apply";
  code: AdminErrorCode;
  message: string;
  retry: AdminError["retry"];
  recovery: AdminError["recovery"];
  kind: string | null;
  ref: ExactRef<string> | null;
  currentRevision: number | null;
  causeRef: string | null;
}>;

/** Store-safe ledger value (no Uint8Array — AtomicStore clone rejects typed arrays). */
type LedgerRecord =
  | Readonly<{
    form: "prepared";
    header: LedgerHeader;
    phase: LedgerPhase;
    intentBytesHex: string;
  }>
  | Readonly<{
    form: "committed";
    header: LedgerHeader;
    phase: LedgerPhase;
    intentBytesHex: string;
    receiptBytesHex: string;
  }>
  | Readonly<{
    form: "rejected";
    header: LedgerHeader;
    error: LedgerError;
  }>;

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]*$/.test(hex)) {
    throw createRuntimeHostError("STORAGE_CORRUPT");
  }
  const out = new Uint8Array(hex.length / 2);
  for (let index = 0; index < out.byteLength; index += 1) {
    out[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return out;
}

function rejectInput(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
}

function rejectContract(): never {
  throw createAdminError({ code: "CONTRACT_MISMATCH" });
}

function utf8(value: string): Uint8Array {
  return textEncoder.encode(value);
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

function copyBytes(bytes: Uint8Array): Uint8Array {
  return new Uint8Array(bytes);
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

function isDigest(value: unknown): value is AdminMutationDigest {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function freezeOwner(owner: OwnerScope): OwnerScope {
  return Object.freeze({ appId: owner.appId, ownerSubjectId: owner.ownerSubjectId });
}

function doubleEncode(
  encode: (value: never) => Uint8Array,
  value: unknown,
  max: number,
): Uint8Array {
  let firstRaw: Uint8Array;
  let secondRaw: Uint8Array;
  try {
    firstRaw = encode(value as never);
    secondRaw = encode(value as never);
  } catch {
    return rejectContract();
  }
  if (!(firstRaw instanceof Uint8Array) || !(secondRaw instanceof Uint8Array) ||
    firstRaw.constructor !== Uint8Array || secondRaw.constructor !== Uint8Array) {
    return rejectContract();
  }
  const first = copyBytes(firstRaw);
  const second = copyBytes(secondRaw);
  if (first.byteLength < 1 || first.byteLength > max || !bytesEqual(first, second)) {
    return rejectContract();
  }
  return first;
}

function rejectCorrupt(): never {
  throw createRuntimeHostError("STORAGE_CORRUPT");
}

const HEADER_KEYS = Object.freeze([
  "schemaVersion",
  "state",
  "ledgerRevision",
  "appId",
  "ownerSubjectId",
  "ledgerId",
  "commandKind",
  "idempotencyKey",
  "commandFingerprint",
  "resourceKind",
  "resourceId",
  "expectedRevision",
  "typedPayloadFingerprint",
  "deletePolicy",
  "capabilityToken",
  "changedFieldsDigest",
  "resourcePhaseKey",
] as const);
const PHASE_KEYS = Object.freeze([
  "codecId",
  "codecVersion",
  "maxIntentBytes",
  "maxReceiptBytes",
  "intentDigest",
  "receiptDigest",
] as const);
const ERROR_KEYS = Object.freeze([
  "schemaVersion",
  "errorType",
  "phase",
  "code",
  "message",
  "retry",
  "recovery",
  "kind",
  "ref",
  "currentRevision",
  "causeRef",
] as const);
const INTENT_KEYS = Object.freeze([
  "schemaVersion",
  "commandKind",
  "resourceKind",
  "resourceId",
  "expectedRevision",
  "targetRevision",
  "clock",
  "storedRecordCodecId",
  "storedRecordCodecVersion",
  "storedRecordDigest",
  "resourcePhaseKey",
  "resourceCommitInputFingerprint",
] as const);
const RECEIPT_KEYS = Object.freeze([
  "schemaVersion",
  "commandKind",
  "receiptRef",
  "ref",
  "commandFingerprint",
  "changedFieldsDigest",
  "storedRecordCodecId",
  "storedRecordCodecVersion",
  "storedRecordDigest",
] as const);
const CREATE_UPDATE_INTENT_VALUE_KEYS = Object.freeze([
  "commandKind",
  "resourceKind",
  "resourceId",
  "expectedRevision",
  "targetRevision",
  "clock",
  "storedRecordCodecId",
  "storedRecordCodecVersion",
  "storedRecordDigest",
  "resourcePhaseKey",
  "resourceCommitInputFingerprint",
  "storedRecordBytes",
] as const);
const CREATE_UPDATE_RECEIPT_VALUE_KEYS = Object.freeze([
  "receiptRef",
  "ref",
  "snapshot",
  "commandFingerprint",
  "changedFieldsDigest",
] as const);
const CLOCK_KEYS = Object.freeze(["wallTimeMs", "monotonicMs", "clockFingerprint"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);

function isPlainDataObject(value: unknown): value is object {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  try {
    return Object.getPrototypeOf(value) === Object.prototype;
  } catch {
    return false;
  }
}

function readClosedDataValues(
  value: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (!isPlainDataObject(value)) {
    return undefined;
  }
  try {
    const keys = Reflect.ownKeys(value);
    if (keys.length !== expectedKeys.length) {
      return undefined;
    }
    const values: unknown[] = [];
    for (let index = 0; index < expectedKeys.length; index += 1) {
      const expectedKey = expectedKeys[index];
      if (typeof expectedKey !== "string" || keys[index] !== expectedKey) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, expectedKey);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function decodeStrictText(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

function parseClosedJson(
  bytes: Uint8Array,
  expectedKeys: readonly string[],
): Readonly<{ text: string; values: readonly unknown[] }> | undefined {
  const text = decodeStrictText(bytes);
  if (text === undefined) {
    return undefined;
  }
  try {
    const values = readClosedDataValues(JSON.parse(text), expectedKeys);
    return values === undefined ? undefined : Object.freeze({ text, values });
  } catch {
    return undefined;
  }
}

function isSafeRevision(value: unknown, minimum = 0): value is number {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= 2_147_483_647;
}

function isDeletePolicyValue(value: unknown): value is DeletePolicy {
  return value === "preserve_frozen_snapshot" ||
    value === "revoke_on_next_use" ||
    value === "deny_while_referenced";
}

function isCommandKind(value: unknown): value is LedgerHeader["commandKind"] {
  return value === "create" || value === "update" || value === "delete";
}

function readExactRefFromJson(value: unknown): ExactRef<string> | undefined {
  const values = readClosedDataValues(value, REF_KEYS);
  if (!values || typeof values[0] !== "string") {
    return undefined;
  }
  try {
    return validateExactRef(value, values[0]);
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Safe error projection (Admin / Runtime)
// ---------------------------------------------------------------------------

const ADMIN_ERROR_REQUIRED = Object.freeze([
  "stack", "message", "code", "retry", "recovery",
] as const);
const ADMIN_ERROR_OPTIONAL = Object.freeze([
  "kind", "ref", "currentRevision", "causeRef",
] as const);
const RUNTIME_ERROR_REQUIRED = Object.freeze([
  "stack", "message", "name", "code", "retry", "recovery",
] as const);
const RUNTIME_ERROR_OPTIONAL = Object.freeze([
  "safeRef", "causeRef", "currentRevision",
] as const);

function readDataDescriptor(
  object: object,
  key: string,
): PropertyDescriptor | undefined {
  try {
    return Object.getOwnPropertyDescriptor(object, key);
  } catch {
    return undefined;
  }
}

function projectAdminError(
  error: unknown,
  allowed: ReadonlySet<AdminErrorCode>,
  binding: Readonly<{
    kind?: string;
    ref?: ExactRef<string>;
    requireCurrentRevision?: boolean;
  }>,
): AdminError | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(error) !== Error.prototype || !Object.isFrozen(error)) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(error);
    const allowedKeys = new Set<string>([...ADMIN_ERROR_REQUIRED, ...ADMIN_ERROR_OPTIONAL]);
    for (const key of ownKeys) {
      if (typeof key !== "string" || !allowedKeys.has(key)) {
        return undefined;
      }
    }
    for (const key of ADMIN_ERROR_REQUIRED) {
      if (!ownKeys.includes(key)) {
        return undefined;
      }
    }

    const stack = readDataDescriptor(error, "stack");
    const message = readDataDescriptor(error, "message");
    const codeDesc = readDataDescriptor(error, "code");
    const retryDesc = readDataDescriptor(error, "retry");
    const recoveryDesc = readDataDescriptor(error, "recovery");
    if (!stack || !("value" in stack) || stack.enumerable !== false || stack.value !== undefined ||
      !message || !("value" in message) || message.enumerable !== false ||
      !codeDesc || !("value" in codeDesc) || codeDesc.enumerable !== true ||
      !retryDesc || !("value" in retryDesc) || retryDesc.enumerable !== true ||
      !recoveryDesc || !("value" in recoveryDesc) || recoveryDesc.enumerable !== true) {
      return undefined;
    }
    const code = codeDesc.value;
    if (typeof code !== "string" || !allowed.has(code as AdminErrorCode) ||
      message.value !== code) {
      return undefined;
    }

    const context: {
      code: AdminErrorCode;
      kind?: string;
      ref?: ExactRef<string>;
      currentRevision?: number;
      causeRef?: string;
    } = { code: code as AdminErrorCode };

    const kindDesc = ownKeys.includes("kind") ? readDataDescriptor(error, "kind") : undefined;
    if (kindDesc) {
      if (!("value" in kindDesc) || kindDesc.enumerable !== true || typeof kindDesc.value !== "string") {
        return undefined;
      }
      context.kind = kindDesc.value;
    }
    const refDesc = ownKeys.includes("ref") ? readDataDescriptor(error, "ref") : undefined;
    if (refDesc) {
      if (!("value" in refDesc) || refDesc.enumerable !== true) {
        return undefined;
      }
      try {
        const refValue = refDesc.value;
        if (typeof refValue !== "object" || refValue === null || !Object.isFrozen(refValue) ||
          Object.getPrototypeOf(refValue) !== Object.prototype) {
          return undefined;
        }
        const refKeys = Reflect.ownKeys(refValue);
        if (refKeys.length !== 3) {
          return undefined;
        }
        const kind = readDataDescriptor(refValue, "kind")?.value;
        const id = readDataDescriptor(refValue, "id")?.value;
        const revision = readDataDescriptor(refValue, "revision")?.value;
        if (typeof kind !== "string" || typeof id !== "string" || typeof revision !== "number") {
          return undefined;
        }
        context.ref = Object.freeze({ kind, id, revision });
      } catch {
        return undefined;
      }
    }
    const currentRevisionDesc = ownKeys.includes("currentRevision")
      ? readDataDescriptor(error, "currentRevision")
      : undefined;
    if (currentRevisionDesc) {
      if (!("value" in currentRevisionDesc) || currentRevisionDesc.enumerable !== true ||
        typeof currentRevisionDesc.value !== "number") {
        return undefined;
      }
      context.currentRevision = currentRevisionDesc.value;
    }
    if (ownKeys.includes("causeRef")) {
      // Terminal business errors must not carry causeRef.
      return undefined;
    }

    if (binding.kind !== undefined && context.kind !== undefined && context.kind !== binding.kind) {
      return undefined;
    }
    if (binding.ref !== undefined && context.ref !== undefined) {
      if (context.ref.kind !== binding.ref.kind || context.ref.id !== binding.ref.id ||
        context.ref.revision !== binding.ref.revision) {
        return undefined;
      }
    }
    if (binding.requireCurrentRevision && context.currentRevision === undefined) {
      return undefined;
    }

    const rebuilt = createAdminError(context);
    if (rebuilt.code !== context.code || rebuilt.message !== context.code ||
      rebuilt.retry !== retryDesc.value || rebuilt.recovery !== recoveryDesc.value) {
      return undefined;
    }
    return rebuilt;
  } catch {
    return undefined;
  }
}

function projectRuntimeError(error: unknown): RuntimeHostError | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(error) !== Error.prototype || !Object.isFrozen(error)) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(error);
    const allowedKeys = new Set<string>([...RUNTIME_ERROR_REQUIRED, ...RUNTIME_ERROR_OPTIONAL]);
    for (const key of ownKeys) {
      if (typeof key !== "string" || !allowedKeys.has(key)) {
        return undefined;
      }
    }
    for (const key of RUNTIME_ERROR_REQUIRED) {
      if (!ownKeys.includes(key)) {
        return undefined;
      }
    }
    const stack = readDataDescriptor(error, "stack");
    const message = readDataDescriptor(error, "message");
    const name = readDataDescriptor(error, "name");
    const codeDesc = readDataDescriptor(error, "code");
    const retryDesc = readDataDescriptor(error, "retry");
    const recoveryDesc = readDataDescriptor(error, "recovery");
    if (!stack || !("value" in stack) || stack.enumerable !== false || stack.value !== undefined ||
      !message || !("value" in message) || message.enumerable !== false ||
      !name || !("value" in name) || name.enumerable !== false || name.value !== "RuntimeHostError" ||
      !codeDesc || !("value" in codeDesc) || codeDesc.enumerable !== true ||
      !retryDesc || !("value" in retryDesc) || retryDesc.enumerable !== true ||
      !recoveryDesc || !("value" in recoveryDesc) || recoveryDesc.enumerable !== true ||
      typeof codeDesc.value !== "string" || message.value !== codeDesc.value) {
      return undefined;
    }
    const context: {
      code: RuntimeHostError["code"];
      safeRef?: string;
      causeRef?: string;
      currentRevision?: number;
    } = { code: codeDesc.value as RuntimeHostError["code"] };
    if (ownKeys.includes("safeRef")) {
      const safeRef = readDataDescriptor(error, "safeRef");
      if (!safeRef || !("value" in safeRef) || safeRef.enumerable !== true ||
        typeof safeRef.value !== "string") {
        return undefined;
      }
      context.safeRef = safeRef.value;
    }
    if (ownKeys.includes("causeRef")) {
      const causeRef = readDataDescriptor(error, "causeRef");
      if (!causeRef || !("value" in causeRef) || causeRef.enumerable !== true ||
        typeof causeRef.value !== "string") {
        return undefined;
      }
      context.causeRef = causeRef.value;
    }
    if (ownKeys.includes("currentRevision")) {
      const currentRevision = readDataDescriptor(error, "currentRevision");
      if (!currentRevision || !("value" in currentRevision) ||
        currentRevision.enumerable !== true ||
        typeof currentRevision.value !== "number") {
        return undefined;
      }
      context.currentRevision = currentRevision.value;
    }
    const rebuilt = createRuntimeHostError(context.code, {
      ...(context.safeRef !== undefined ? { safeRef: context.safeRef } : {}),
      ...(context.causeRef !== undefined ? { causeRef: context.causeRef } : {}),
      ...(context.currentRevision !== undefined
        ? { currentRevision: context.currentRevision }
        : {}),
    });
    if (rebuilt.code !== context.code || rebuilt.message !== context.code ||
      rebuilt.retry !== retryDesc.value || rebuilt.recovery !== recoveryDesc.value) {
      return undefined;
    }
    return rebuilt;
  } catch {
    return undefined;
  }
}

function handleStoreThrow(error: unknown, site: "get" | "ledger_commit" | "resource_commit"): never {
  const projected = projectRuntimeError(error);
  if (!projected) {
    throw createRuntimeHostError("STORAGE_UNAVAILABLE");
  }
  if (site === "get") {
    if (projected.code === "STORAGE_CORRUPT" || projected.code === "STORAGE_UNAVAILABLE") {
      throw createRuntimeHostError(projected.code);
    }
    if (projected.code === "HOST_TRANSPORT_UNAVAILABLE") {
      throw createRuntimeHostError("STORAGE_UNAVAILABLE");
    }
    throw createRuntimeHostError("STORAGE_CORRUPT");
  }
  if (site === "ledger_commit") {
    if (projected.code === "REVISION_CONFLICT") {
      throw projected;
    }
    if (projected.code === "STORAGE_CORRUPT" || projected.code === "STORAGE_UNAVAILABLE") {
      throw createRuntimeHostError(projected.code);
    }
    if (projected.code === "HOST_TRANSPORT_UNAVAILABLE") {
      throw createRuntimeHostError("STORAGE_UNAVAILABLE");
    }
    throw createRuntimeHostError("STORAGE_CORRUPT");
  }
  // resource_commit non-mapping path
  if (projected.code === "STORAGE_CORRUPT" || projected.code === "STORAGE_UNAVAILABLE") {
    throw createRuntimeHostError(projected.code);
  }
  if (projected.code === "HOST_TRANSPORT_UNAVAILABLE") {
    throw createRuntimeHostError("STORAGE_UNAVAILABLE");
  }
  if (projected.code === "REVISION_CONFLICT") {
    // Caller must classify coherent vs incoherent.
    throw projected;
  }
  throw createRuntimeHostError("STORAGE_CORRUPT");
}

function handleClockThrow(error: unknown): never {
  const projected = projectRuntimeError(error);
  if (!projected) {
    throw createRuntimeHostError("CLOCK_UNSAFE");
  }
  if (projected.code === "CLOCK_UNSAFE" || projected.code === "HOST_RESPONSE_INVALID") {
    throw createRuntimeHostError(projected.code);
  }
  throw createRuntimeHostError("CLOCK_UNSAFE");
}

// ---------------------------------------------------------------------------
// Ledger codec + framing
// ---------------------------------------------------------------------------

function headerJson(header: LedgerHeader): string {
  return "{" +
    `"schemaVersion":1,` +
    `"state":${JSON.stringify(header.state)},` +
    `"ledgerRevision":${header.ledgerRevision},` +
    `"appId":${JSON.stringify(header.appId)},` +
    `"ownerSubjectId":${JSON.stringify(header.ownerSubjectId)},` +
    `"ledgerId":${JSON.stringify(header.ledgerId)},` +
    `"commandKind":${JSON.stringify(header.commandKind)},` +
    `"idempotencyKey":${JSON.stringify(header.idempotencyKey)},` +
    `"commandFingerprint":${JSON.stringify(header.commandFingerprint)},` +
    `"resourceKind":${JSON.stringify(header.resourceKind)},` +
    `"resourceId":${JSON.stringify(header.resourceId)},` +
    `"expectedRevision":${header.expectedRevision},` +
    `"typedPayloadFingerprint":${JSON.stringify(header.typedPayloadFingerprint)},` +
    `"deletePolicy":${JSON.stringify(header.deletePolicy)},` +
    `"capabilityToken":${JSON.stringify(header.capabilityToken)},` +
    `"changedFieldsDigest":${JSON.stringify(header.changedFieldsDigest)},` +
    `"resourcePhaseKey":${JSON.stringify(header.resourcePhaseKey)}` +
    "}";
}

function phaseJson(phase: LedgerPhase): string {
  return "{" +
    `"codecId":${JSON.stringify(phase.codecId)},` +
    `"codecVersion":1,` +
    `"maxIntentBytes":${phase.maxIntentBytes},` +
    `"maxReceiptBytes":${phase.maxReceiptBytes},` +
    `"intentDigest":${JSON.stringify(phase.intentDigest)},` +
    `"receiptDigest":${phase.receiptDigest === null ? "null" : JSON.stringify(phase.receiptDigest)}` +
    "}";
}

function errorJson(error: LedgerError): string {
  const refJson = error.ref === null
    ? "null"
    : `{"kind":${JSON.stringify(error.ref.kind)},"id":${JSON.stringify(error.ref.id)},"revision":${error.ref.revision}}`;
  return "{" +
    `"schemaVersion":1,` +
    `"errorType":"AdminError",` +
    `"phase":${JSON.stringify(error.phase)},` +
    `"code":${JSON.stringify(error.code)},` +
    `"message":${JSON.stringify(error.message)},` +
    `"retry":${JSON.stringify(error.retry)},` +
    `"recovery":${JSON.stringify(error.recovery)},` +
    `"kind":${error.kind === null ? "null" : JSON.stringify(error.kind)},` +
    `"ref":${refJson},` +
    `"currentRevision":${error.currentRevision === null ? "null" : String(error.currentRevision)},` +
    `"causeRef":${error.causeRef === null ? "null" : JSON.stringify(error.causeRef)}` +
    "}";
}

function encodeLedgerRecord(record: LedgerRecord): Uint8Array {
  const prefix = utf8(LEDGER_PREFIX);
  if (record.form === "prepared") {
    return concatBytes([
      prefix,
      frame(utf8(headerJson(record.header))),
      frame(utf8(phaseJson(record.phase))),
      frame(hexToBytes(record.intentBytesHex)),
    ]);
  }
  if (record.form === "committed") {
    return concatBytes([
      prefix,
      frame(utf8(headerJson(record.header))),
      frame(utf8(phaseJson(record.phase))),
      frame(hexToBytes(record.intentBytesHex)),
      frame(hexToBytes(record.receiptBytesHex)),
    ]);
  }
  return concatBytes([
    prefix,
    frame(utf8(headerJson(record.header))),
    frame(utf8(errorJson(record.error))),
  ]);
}

function createLedgerCodec(): CanonicalStoreCodec<LedgerRecord> {
  return Object.freeze({
    codecId: "admin-mutation-ledger",
    codecVersion: 1,
    encode(value: Readonly<LedgerRecord>): Uint8Array {
      const bytes = encodeLedgerRecord(value);
      if (bytes.byteLength > MAX_LEDGER) {
        return rejectContract();
      }
      return copyBytes(bytes);
    },
    decode(bytes: Uint8Array): Readonly<LedgerRecord> {
      const source = copyBytes(bytes);
      const prefix = utf8(LEDGER_PREFIX);
      if (source.byteLength < prefix.byteLength || source.byteLength > MAX_LEDGER) {
        return rejectCorrupt();
      }
      for (let i = 0; i < prefix.byteLength; i += 1) {
        if (source[i] !== prefix[i]) {
          return rejectCorrupt();
        }
      }
      return decodeLedgerBytes(source);
    },
  });
}

function readFrame(
  source: Uint8Array,
  offset: number,
): Readonly<{ bytes: Uint8Array; next: number }> {
  if (offset + 4 > source.byteLength) {
    return rejectCorrupt();
  }
  const length =
    ((source[offset] ?? 0) << 24) |
    ((source[offset + 1] ?? 0) << 16) |
    ((source[offset + 2] ?? 0) << 8) |
    (source[offset + 3] ?? 0);
  const start = offset + 4;
  const end = start + length;
  if (length < 0 || end > source.byteLength) {
    return rejectCorrupt();
  }
  return { bytes: source.subarray(start, end), next: end };
}

function parseLedgerHeader(bytes: Uint8Array): LedgerHeader {
  const parsed = parseClosedJson(bytes, HEADER_KEYS);
  if (!parsed) {
    return rejectCorrupt();
  }
  const values = parsed.values;
  const [schemaVersion, state, ledgerRevision, appId, ownerSubjectId, ledgerId,
    commandKind, idempotencyKey, commandFingerprint, resourceKind, resourceId,
    expectedRevision, typedPayloadFingerprint, deletePolicy, capabilityToken,
    changedFieldsDigest, resourcePhaseKey] = values;
  if (schemaVersion !== 1 ||
    (state !== "prepared" && state !== "committed" && state !== "rejected") ||
    !isSafeRevision(ledgerRevision, 1) ||
    typeof appId !== "string" || typeof ownerSubjectId !== "string" ||
    !isDigest(ledgerId) || !isCommandKind(commandKind) ||
    typeof idempotencyKey !== "string" || !isDigest(commandFingerprint) ||
    typeof resourceKind !== "string" || typeof resourceId !== "string" ||
    !isSafeRevision(expectedRevision) || !isDigest(typedPayloadFingerprint) ||
    !isDeletePolicyValue(deletePolicy) ||
    (capabilityToken !== "not-applicable" && capabilityToken !== "enabled" && capabilityToken !== "disabled") ||
    !isDigest(changedFieldsDigest) || !isDigest(resourcePhaseKey)) {
    return rejectCorrupt();
  }
  const header: LedgerHeader = Object.freeze({
    schemaVersion: 1,
    state,
    ledgerRevision,
    appId,
    ownerSubjectId,
    ledgerId,
    commandKind,
    idempotencyKey,
    commandFingerprint,
    resourceKind,
    resourceId,
    expectedRevision,
    typedPayloadFingerprint,
    deletePolicy,
    capabilityToken,
    changedFieldsDigest,
    resourcePhaseKey,
  });
  if (headerJson(header) !== parsed.text) {
    return rejectCorrupt();
  }
  return header;
}

function parseLedgerPhase(bytes: Uint8Array): LedgerPhase {
  const parsed = parseClosedJson(bytes, PHASE_KEYS);
  if (!parsed) {
    return rejectCorrupt();
  }
  const [codecId, codecVersion, maxIntentBytes, maxReceiptBytes, intentDigest, receiptDigest] = parsed.values;
  if (typeof codecId !== "string" || codecVersion !== 1 ||
    !isSafeRevision(maxIntentBytes, 1) || maxIntentBytes > MAX_INTENT ||
    !isSafeRevision(maxReceiptBytes, 1) || maxReceiptBytes > MAX_RECEIPT ||
    maxIntentBytes + maxReceiptBytes > 983_040 || !isDigest(intentDigest) ||
    (receiptDigest !== null && !isDigest(receiptDigest))) {
    return rejectCorrupt();
  }
  const phase: LedgerPhase = Object.freeze({
    codecId,
    codecVersion: 1,
    maxIntentBytes,
    maxReceiptBytes,
    intentDigest,
    receiptDigest,
  });
  if (phaseJson(phase) !== parsed.text) {
    return rejectCorrupt();
  }
  return phase;
}

function parseLedgerError(bytes: Uint8Array): LedgerError {
  const parsed = parseClosedJson(bytes, ERROR_KEYS);
  if (!parsed) {
    return rejectCorrupt();
  }
  const [schemaVersion, errorType, phase, code, message, retry, recovery, kind, ref, currentRevision, causeRef] = parsed.values;
  if (schemaVersion !== 1 || errorType !== "AdminError" ||
    (phase !== "prepare" && phase !== "apply") || typeof code !== "string" ||
    message !== code || typeof retry !== "string" || typeof recovery !== "string" ||
    (kind !== null && typeof kind !== "string") ||
    (currentRevision !== null && !isSafeRevision(currentRevision, 1)) || causeRef !== null) {
    return rejectCorrupt();
  }
  const decodedRef = ref === null ? null : readExactRefFromJson(ref) ?? null;
  if (ref !== null && !decodedRef) {
    return rejectCorrupt();
  }
  let rebuilt: AdminError;
  try {
    rebuilt = createAdminError({
      code: code as AdminErrorCode,
      ...(kind !== null ? { kind } : {}),
      ...(decodedRef !== null ? { ref: decodedRef } : {}),
      ...(currentRevision !== null ? { currentRevision } : {}),
    });
  } catch {
    return rejectCorrupt();
  }
  if (rebuilt.message !== message || rebuilt.retry !== retry || rebuilt.recovery !== recovery) {
    return rejectCorrupt();
  }
  const error: LedgerError = Object.freeze({
    schemaVersion: 1,
    errorType: "AdminError",
    phase,
    code: rebuilt.code,
    message,
    retry: rebuilt.retry,
    recovery: rebuilt.recovery,
    kind,
    ref: decodedRef === null ? null : Object.freeze({
      kind: decodedRef.kind,
      id: decodedRef.id,
      revision: decodedRef.revision,
    }),
    currentRevision,
    causeRef: null,
  });
  if (errorJson(error) !== parsed.text) {
    return rejectCorrupt();
  }
  return error;
}

function decodeLedgerBytes(source: Uint8Array): LedgerRecord {
  const prefix = utf8(LEDGER_PREFIX);
  let offset = prefix.byteLength;
  const headerFrame = readFrame(source, offset);
  offset = headerFrame.next;
  const secondFrame = readFrame(source, offset);
  offset = secondFrame.next;
  const header = parseLedgerHeader(copyBytes(headerFrame.bytes));
  let record: LedgerRecord;
  if (header.state === "rejected") {
    if (offset !== source.byteLength) {
      return rejectCorrupt();
    }
    const error = parseLedgerError(copyBytes(secondFrame.bytes));
    record = Object.freeze({
      form: "rejected" as const,
      header,
      error,
    });
  } else {
    const intentFrame = readFrame(source, offset);
    offset = intentFrame.next;
    const intentBytes = copyBytes(intentFrame.bytes);
    const phase = parseLedgerPhase(copyBytes(secondFrame.bytes));
    if (phase.intentDigest !== sha256Digest(intentBytes)) {
      return rejectCorrupt();
    }
    if (header.state === "prepared") {
      if (phase.receiptDigest !== null || offset !== source.byteLength) {
        return rejectCorrupt();
      }
      record = Object.freeze({
        form: "prepared" as const,
        header,
        phase,
        intentBytesHex: bytesToHex(intentBytes),
      });
    } else {
      const receiptFrame = readFrame(source, offset);
      offset = receiptFrame.next;
      const receiptBytes = copyBytes(receiptFrame.bytes);
      if (offset !== source.byteLength || phase.receiptDigest === null ||
        phase.receiptDigest !== sha256Digest(receiptBytes)) {
        return rejectCorrupt();
      }
      record = Object.freeze({
        form: "committed" as const,
        header,
        phase,
        intentBytesHex: bytesToHex(intentBytes),
        receiptBytesHex: bytesToHex(receiptBytes),
      });
    }
  }
  const reencoded = encodeLedgerRecord(record);
  if (!bytesEqual(reencoded, source)) {
    return rejectCorrupt();
  }
  if (record.header.ledgerRevision !==
    (record.form === "prepared" ? 1 : record.form === "committed" ? 2 : record.error.phase === "prepare" ? 1 : 2)) {
    return rejectCorrupt();
  }
  if (record.form === "rejected" && record.header.state !== "rejected") {
    return rejectCorrupt();
  }
  if (record.form === "prepared" && record.header.state !== "prepared") {
    return rejectCorrupt();
  }
  if (record.form === "committed" && record.header.state !== "committed") {
    return rejectCorrupt();
  }
  return record;
}

// ---------------------------------------------------------------------------
// Create/update phase codec
// ---------------------------------------------------------------------------

function intentPrefix(commandKind: "create" | "update"): Uint8Array {
  return utf8(commandKind === "create" ? CREATE_INTENT_PREFIX : UPDATE_INTENT_PREFIX);
}

function buildIntentBytes(intent: CreateUpdateIntent): Uint8Array {
  // Exact WO §4.5 intentJson key order (no extra keys).
  const intentJson = "{" +
    `"schemaVersion":1,` +
    `"commandKind":${JSON.stringify(intent.commandKind)},` +
    `"resourceKind":${JSON.stringify(intent.resourceKind)},` +
    `"resourceId":${JSON.stringify(intent.resourceId)},` +
    `"expectedRevision":${intent.expectedRevision},` +
    `"targetRevision":${intent.targetRevision},` +
    `"clock":{"wallTimeMs":${intent.clock.wallTimeMs},` +
    `"monotonicMs":${intent.clock.monotonicMs},` +
    `"clockFingerprint":${JSON.stringify(intent.clock.clockFingerprint)}},` +
    `"storedRecordCodecId":${JSON.stringify(intent.storedRecordCodecId)},` +
    `"storedRecordCodecVersion":${intent.storedRecordCodecVersion},` +
    `"storedRecordDigest":${JSON.stringify(intent.storedRecordDigest)},` +
    `"resourcePhaseKey":${JSON.stringify(intent.resourcePhaseKey)},` +
    `"resourceCommitInputFingerprint":${JSON.stringify(intent.resourceCommitInputFingerprint)}` +
    "}";
  return concatBytes([
    intentPrefix(intent.commandKind),
    frame(utf8(intentJson)),
    frame(intent.storedRecordBytes),
  ]);
}

function buildCreateUpdateReceiptBytes(
  commandKind: "create" | "update",
  receipt: Readonly<CreateUpdateReceipt>,
  storedRecordCodec: CanonicalStoreCodec<AdminStoredRecord<string, unknown>>,
): Uint8Array {
  const live = createLiveAdminStoredRecord(receipt.snapshot);
  const storedRecordBytes = copyBytes(storedRecordCodec.encode(live));
  const receiptJson = "{" +
    `"schemaVersion":1,` +
    `"commandKind":${JSON.stringify(commandKind)},` +
    `"receiptRef":{"kind":"admin-mutation-receipt","id":${JSON.stringify(receipt.receiptRef.id)},"revision":2},` +
    `"ref":{"kind":${JSON.stringify(receipt.ref.kind)},"id":${JSON.stringify(receipt.ref.id)},"revision":${receipt.ref.revision}},` +
    `"commandFingerprint":${JSON.stringify(receipt.commandFingerprint)},` +
    `"changedFieldsDigest":${JSON.stringify(receipt.changedFieldsDigest)},` +
    `"storedRecordCodecId":${JSON.stringify(storedRecordCodec.codecId)},` +
    `"storedRecordCodecVersion":${storedRecordCodec.codecVersion},` +
    `"storedRecordDigest":${JSON.stringify(sha256Digest(storedRecordBytes))}` +
    "}";
  return copyBytes(concatBytes([
    utf8(RECEIPT_PREFIX),
    frame(utf8(receiptJson)),
    frame(storedRecordBytes),
  ]));
}

function createCreateUpdatePhaseCodec(
  commandKind: "create" | "update",
  storedRecordCodec: CanonicalStoreCodec<AdminStoredRecord<string, unknown>>,
): AdminMutationPhaseCodec<CreateUpdateIntent, CreateUpdateReceipt> {
  const codecId = commandKind === "create"
    ? "admin-mutation-create-phase"
    : "admin-mutation-update-phase";

  const decodeIntent = (bytes: Uint8Array): Readonly<CreateUpdateIntent> => {
    const source = copyBytes(bytes);
    const prefix = intentPrefix(commandKind);
    if (source.byteLength <= prefix.byteLength) {
      return rejectCorrupt();
    }
    for (let index = 0; index < prefix.byteLength; index += 1) {
      if (source[index] !== prefix[index]) {
        return rejectCorrupt();
      }
    }
    let offset = prefix.byteLength;
    const jsonFrame = readFrame(source, offset);
    offset = jsonFrame.next;
    const recordFrame = readFrame(source, offset);
    offset = recordFrame.next;
    if (offset !== source.byteLength) {
      return rejectCorrupt();
    }
    const parsed = parseClosedJson(copyBytes(jsonFrame.bytes), INTENT_KEYS);
    if (!parsed) {
      return rejectCorrupt();
    }
    const [schemaVersion, parsedCommandKind, resourceKind, resourceId, expectedRevision,
      targetRevision, clockValue, storedRecordCodecId, storedRecordCodecVersion,
      storedRecordDigest, resourcePhaseKey, resourceCommitInputFingerprint] = parsed.values;
    let clock: ClockReading;
    try {
      clock = validateClockReading(clockValue);
    } catch {
      return rejectCorrupt();
    }
    if (schemaVersion !== 1 || parsedCommandKind !== commandKind ||
      typeof resourceKind !== "string" || typeof resourceId !== "string" ||
      !isSafeRevision(expectedRevision) || targetRevision !== expectedRevision + 1 ||
      storedRecordCodecId !== storedRecordCodec.codecId ||
      storedRecordCodecVersion !== storedRecordCodec.codecVersion ||
      !isDigest(storedRecordDigest) || !isDigest(resourcePhaseKey) ||
      !isDigest(resourceCommitInputFingerprint)) {
      return rejectCorrupt();
    }
    const storedRecordBytes = copyBytes(recordFrame.bytes);
    if (storedRecordBytes.byteLength < 1 || sha256Digest(storedRecordBytes) !== storedRecordDigest) {
      return rejectCorrupt();
    }
    let record: AdminStoredRecord<string, unknown>;
    try {
      record = storedRecordCodec.decode(copyBytes(storedRecordBytes));
    } catch {
      return rejectCorrupt();
    }
    if (record.recordType !== "live" ||
      record.snapshot.ref.kind !== resourceKind || record.snapshot.ref.id !== resourceId ||
      record.snapshot.ref.revision !== targetRevision) {
      return rejectCorrupt();
    }
    let canonicalRecordBytes: Uint8Array;
    try {
      canonicalRecordBytes = copyBytes(storedRecordCodec.encode(record));
    } catch {
      return rejectCorrupt();
    }
    if (!bytesEqual(canonicalRecordBytes, storedRecordBytes)) {
      return rejectCorrupt();
    }
    const intent: CreateUpdateIntent = Object.freeze({
      commandKind,
      resourceKind,
      resourceId,
      expectedRevision,
      targetRevision,
      clock: Object.freeze({
        wallTimeMs: clock.wallTimeMs,
        monotonicMs: clock.monotonicMs,
        clockFingerprint: clock.clockFingerprint,
      }),
      storedRecordCodecId,
      storedRecordCodecVersion,
      storedRecordDigest,
      resourcePhaseKey,
      resourceCommitInputFingerprint,
      storedRecordBytes,
    });
    if (buildIntentBytes(intent).byteLength !== source.byteLength ||
      !bytesEqual(buildIntentBytes(intent), source) || parsed.text !== decodeStrictText(jsonFrame.bytes)) {
      return rejectCorrupt();
    }
    return intent;
  };

  const decodeReceipt = (bytes: Uint8Array): Readonly<CreateUpdateReceipt> => {
    const source = copyBytes(bytes);
    const prefix = utf8(RECEIPT_PREFIX);
    if (source.byteLength <= prefix.byteLength) {
      return rejectCorrupt();
    }
    for (let index = 0; index < prefix.byteLength; index += 1) {
      if (source[index] !== prefix[index]) {
        return rejectCorrupt();
      }
    }
    let offset = prefix.byteLength;
    const jsonFrame = readFrame(source, offset);
    offset = jsonFrame.next;
    const recordFrame = readFrame(source, offset);
    offset = recordFrame.next;
    if (offset !== source.byteLength) {
      return rejectCorrupt();
    }
    const parsed = parseClosedJson(copyBytes(jsonFrame.bytes), RECEIPT_KEYS);
    if (!parsed) {
      return rejectCorrupt();
    }
    const [schemaVersion, parsedCommandKind, receiptRefValue, refValue,
      commandFingerprint, changedFieldsDigest, storedRecordCodecId,
      storedRecordCodecVersion, storedRecordDigest] = parsed.values;
    const receiptRef = readExactRefFromJson(receiptRefValue);
    const ref = readExactRefFromJson(refValue);
    if (schemaVersion !== 1 || parsedCommandKind !== commandKind ||
      !receiptRef || receiptRef.kind !== "admin-mutation-receipt" || receiptRef.revision !== 2 ||
      !ref || !isDigest(commandFingerprint) || !isDigest(changedFieldsDigest) ||
      storedRecordCodecId !== storedRecordCodec.codecId ||
      storedRecordCodecVersion !== storedRecordCodec.codecVersion ||
      !isDigest(storedRecordDigest)) {
      return rejectCorrupt();
    }
    const storedRecordBytes = copyBytes(recordFrame.bytes);
    if (storedRecordBytes.byteLength < 1 || sha256Digest(storedRecordBytes) !== storedRecordDigest) {
      return rejectCorrupt();
    }
    let record: AdminStoredRecord<string, unknown>;
    try {
      record = storedRecordCodec.decode(copyBytes(storedRecordBytes));
    } catch {
      return rejectCorrupt();
    }
    if (record.recordType !== "live" || record.snapshot.ref.kind !== ref.kind ||
      record.snapshot.ref.id !== ref.id || record.snapshot.ref.revision !== ref.revision) {
      return rejectCorrupt();
    }
    const receipt: CreateUpdateReceipt = Object.freeze({
      receiptRef: Object.freeze({ kind: "admin-mutation-receipt" as const, id: receiptRef.id, revision: 2 }),
      ref: Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision }),
      snapshot: record.snapshot,
      commandFingerprint,
      changedFieldsDigest,
    });
    let canonical: Uint8Array;
    try {
      canonical = buildCreateUpdateReceiptBytes(commandKind, receipt, storedRecordCodec);
    } catch {
      return rejectCorrupt();
    }
    if (!bytesEqual(canonical, source)) {
      return rejectCorrupt();
    }
    return receipt;
  };

  return Object.freeze({
    codecId,
    codecVersion: 1 as const,
    maxIntentBytes: MAX_INTENT,
    maxReceiptBytes: MAX_RECEIPT,
    encodeIntent(intent: Readonly<CreateUpdateIntent>): Uint8Array {
      return copyBytes(buildIntentBytes(intent));
    },
    decodeIntent,
    encodeReceipt(receipt: Readonly<CreateUpdateReceipt>): Uint8Array {
      return buildCreateUpdateReceiptBytes(commandKind, receipt, storedRecordCodec);
    },
    decodeReceipt,
  });
}

// ---------------------------------------------------------------------------
// Ledger execute
// ---------------------------------------------------------------------------

function adminErrorToLedgerError(
  error: AdminError,
  phase: "prepare" | "apply",
): LedgerError {
  return Object.freeze({
    schemaVersion: 1 as const,
    errorType: "AdminError" as const,
    phase,
    code: error.code,
    message: error.code,
    retry: error.retry,
    recovery: error.recovery,
    kind: error.kind ?? null,
    ref: error.ref
      ? Object.freeze({
        kind: error.ref.kind,
        id: error.ref.id,
        revision: error.ref.revision,
      })
      : null,
    currentRevision: error.currentRevision ?? null,
    causeRef: null,
  });
}

function capabilityTokenFor(command: CanonicalAdminMutationCommand<string, unknown>): string {
  if (command.commandKind === "delete") {
    return command.deleteCapability;
  }
  return "not-applicable";
}

function commandResourceId(command: CanonicalAdminMutationCommand<string, unknown>): string {
  if (command.commandKind === "create") {
    return command.resourceId;
  }
  return command.ref.id;
}

function baseHeader(
  command: CanonicalAdminMutationCommand<string, unknown>,
  state: LedgerHeader["state"],
  ledgerRevision: number,
): LedgerHeader {
  return Object.freeze({
    schemaVersion: 1 as const,
    state,
    ledgerRevision,
    appId: command.owner.appId,
    ownerSubjectId: command.owner.ownerSubjectId,
    ledgerId: command.ledgerId,
    commandKind: command.commandKind,
    idempotencyKey: command.idempotencyKey,
    commandFingerprint: command.commandFingerprint,
    resourceKind: command.resourceKind,
    resourceId: commandResourceId(command),
    expectedRevision: command.expectedRevision,
    typedPayloadFingerprint: command.typedPayloadFingerprint,
    deletePolicy: command.deletePolicy,
    capabilityToken: capabilityTokenFor(command),
    changedFieldsDigest: command.changedFieldsDigest,
    resourcePhaseKey: command.resourcePhaseKey,
  });
}

function decodeDurableIntent<Intent, Receipt>(
  phaseCodec: AdminMutationPhaseCodec<Intent, Receipt>,
  bytes: Uint8Array,
): Readonly<Intent> {
  const durableBytes = copyBytes(bytes);
  let intent: Readonly<Intent>;
  try {
    intent = phaseCodec.decodeIntent(copyBytes(durableBytes));
  } catch {
    return rejectCorrupt();
  }
  let reencoded: Uint8Array;
  try {
    reencoded = doubleEncode(
      phaseCodec.encodeIntent.bind(phaseCodec) as (value: never) => Uint8Array,
      intent,
      phaseCodec.maxIntentBytes,
    );
  } catch {
    return rejectCorrupt();
  }
  if (!bytesEqual(reencoded, durableBytes)) {
    return rejectCorrupt();
  }
  return intent;
}

function decodeDurableReceipt<Intent, Receipt>(
  phaseCodec: AdminMutationPhaseCodec<Intent, Receipt>,
  bytes: Uint8Array,
): Readonly<Receipt> {
  const durableBytes = copyBytes(bytes);
  let receipt: Readonly<Receipt>;
  try {
    receipt = phaseCodec.decodeReceipt(copyBytes(durableBytes));
  } catch {
    return rejectCorrupt();
  }
  let reencoded: Uint8Array;
  try {
    reencoded = doubleEncode(
      phaseCodec.encodeReceipt.bind(phaseCodec) as (value: never) => Uint8Array,
      receipt,
      phaseCodec.maxReceiptBytes,
    );
  } catch {
    return rejectCorrupt();
  }
  if (!bytesEqual(reencoded, durableBytes)) {
    return rejectCorrupt();
  }
  return receipt;
}

function validateCreateUpdateIntentAgainstHeader(
  intent: unknown,
  header: LedgerHeader,
): boolean {
  const values = readClosedDataValues(intent, CREATE_UPDATE_INTENT_VALUE_KEYS);
  if (!values) {
    return false;
  }
  const [commandKind, resourceKind, resourceId, expectedRevision, targetRevision,
    , storedRecordCodecId, storedRecordCodecVersion, storedRecordDigest,
    resourcePhaseKey, resourceCommitInputFingerprint, storedRecordBytes] = values;
  return commandKind === header.commandKind &&
    (commandKind === "create" || commandKind === "update") &&
    resourceKind === header.resourceKind && resourceId === header.resourceId &&
    expectedRevision === header.expectedRevision && targetRevision === header.expectedRevision + 1 &&
    typeof storedRecordCodecId === "string" && typeof storedRecordCodecVersion === "number" &&
    isDigest(storedRecordDigest) && isDigest(resourcePhaseKey) &&
    resourcePhaseKey === header.resourcePhaseKey && isDigest(resourceCommitInputFingerprint) &&
    storedRecordBytes instanceof Uint8Array && storedRecordBytes.constructor === Uint8Array &&
    sha256Digest(storedRecordBytes) === storedRecordDigest;
}

function validateCreateUpdateReceiptAgainstHeader(
  receipt: unknown,
  header: LedgerHeader,
): boolean {
  const values = readClosedDataValues(receipt, CREATE_UPDATE_RECEIPT_VALUE_KEYS);
  if (!values) {
    return false;
  }
  const [receiptRefValue, refValue, snapshot, commandFingerprint, changedFieldsDigest] = values;
  const receiptRef = readExactRefFromJson(receiptRefValue);
  const ref = readExactRefFromJson(refValue);
  if (!receiptRef || !ref || !isPlainDataObject(snapshot)) {
    return false;
  }
  return receiptRef.kind === "admin-mutation-receipt" && receiptRef.id === header.ledgerId &&
    receiptRef.revision === 2 && ref.kind === header.resourceKind && ref.id === header.resourceId &&
    ref.revision === header.expectedRevision + 1 && commandFingerprint === header.commandFingerprint &&
    changedFieldsDigest === header.changedFieldsDigest;
}

function validateTerminalErrorAgainstCommand(
  error: LedgerError,
  command: CanonicalAdminMutationCommand<string, unknown>,
): boolean {
  if (!allowedCodesFor(command.commandKind, error.phase).has(error.code) ||
    (error.kind !== null && error.kind !== command.resourceKind)) {
    return false;
  }
  if (error.ref !== null) {
    const expectedId = commandResourceId(command);
    if (error.ref.kind !== command.resourceKind || error.ref.id !== expectedId ||
      error.ref.revision !== command.expectedRevision) {
      return false;
    }
  }
  if (error.code === "REVISION_CONFLICT") {
    return error.currentRevision !== null && error.currentRevision > command.expectedRevision;
  }
  return error.currentRevision === null;
}

function validateStoredLedgerRecord(
  existing: StoredEnvelope<LedgerRecord>,
  command: CanonicalAdminMutationCommand<string, unknown>,
  owner: OwnerScope,
  phaseCodec: AdminMutationPhaseCodec<unknown, unknown>,
  ledgerCodec: CanonicalStoreCodec<LedgerRecord>,
): LedgerRecord {
  let record: LedgerRecord;
  try {
    if (existing.ref.kind !== "admin-mutation-receipt" || existing.ref.id !== command.ledgerId ||
      existing.ownerDigest !== deriveOwnerNamespaceDigest(owner) || existing.codecVersion !== 1 ||
      !isDigest(existing.valueDigest)) {
      return rejectCorrupt();
    }
    const raw = copyBytes(ledgerCodec.encode(existing.value));
    if (existing.valueDigest !== sha256Digest(raw)) {
      return rejectCorrupt();
    }
    record = ledgerCodec.decode(raw);
  } catch {
    return rejectCorrupt();
  }
  const expectedRevision = record.form === "prepared"
    ? 1
    : record.form === "committed"
      ? 2
      : record.error.phase === "prepare"
        ? 1
        : 2;
  if (existing.ref.revision !== expectedRevision ||
    record.header.appId !== owner.appId || record.header.ownerSubjectId !== owner.ownerSubjectId ||
    record.header.ledgerId !== command.ledgerId) {
    return rejectCorrupt();
  }
  // Same ledger key with a different command fingerprint is an idempotency conflict,
  // not an integrity failure. The caller decides that verdict before touching a phase.
  if (record.header.commandFingerprint !== command.commandFingerprint) {
    return record;
  }
  const expectedHeader = baseHeader(command, record.header.state, expectedRevision);
  if (headerJson(record.header) !== headerJson(expectedHeader)) {
    return rejectCorrupt();
  }
  if (record.form === "rejected") {
    if (!validateTerminalErrorAgainstCommand(record.error, command)) {
      return rejectCorrupt();
    }
    return record;
  }
  if (record.phase.codecId !== phaseCodec.codecId || record.phase.codecVersion !== phaseCodec.codecVersion ||
    record.phase.maxIntentBytes !== phaseCodec.maxIntentBytes ||
    record.phase.maxReceiptBytes !== phaseCodec.maxReceiptBytes) {
    return rejectCorrupt();
  }
  const intent = decodeDurableIntent(phaseCodec, hexToBytes(record.intentBytesHex));
  if ((record.header.commandKind === "create" || record.header.commandKind === "update") &&
    !validateCreateUpdateIntentAgainstHeader(intent, record.header)) {
    return rejectCorrupt();
  }
  if (record.form === "committed") {
    const receipt = decodeDurableReceipt(phaseCodec, hexToBytes(record.receiptBytesHex));
    if ((record.header.commandKind === "create" || record.header.commandKind === "update") &&
      !validateCreateUpdateReceiptAgainstHeader(receipt, record.header)) {
      return rejectCorrupt();
    }
  }
  return record;
}

export function createAdminMutationLedger(options: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
}>): AdminMutationLedger {
  if (typeof options !== "object" || options === null ||
    Object.getPrototypeOf(options) !== Object.prototype) {
    return rejectInput();
  }
  const owner = freezeOwner(options.owner);
  const store = options.store;
  if (typeof store !== "object" || store === null ||
    typeof store.get !== "function" || typeof store.commit !== "function") {
    return rejectInput();
  }
  const ledgerCodec = createLedgerCodec();

  const execute = async <K extends string, Intent, Receipt>(input: Readonly<{
    command: CanonicalAdminMutationCommand<K, unknown>;
    phaseCodec: AdminMutationPhaseCodec<Intent, Receipt>;
    prepare(): Promise<AdminMutationPrepareResult<Intent>>;
    apply(intent: Readonly<Intent>): Promise<AdminMutationApplyResult<Receipt>>;
  }>): Promise<Readonly<Receipt>> => {
    const command = input.command;
    const phaseCodec = input.phaseCodec;
    if (command.owner.appId !== owner.appId ||
      command.owner.ownerSubjectId !== owner.ownerSubjectId) {
      return rejectInput();
    }
    if (typeof phaseCodec !== "object" || phaseCodec === null ||
      phaseCodec.codecVersion !== 1 ||
      typeof phaseCodec.codecId !== "string" ||
      typeof phaseCodec.maxIntentBytes !== "number" ||
      typeof phaseCodec.maxReceiptBytes !== "number" ||
      phaseCodec.maxIntentBytes < 1 || phaseCodec.maxIntentBytes > MAX_INTENT ||
      phaseCodec.maxReceiptBytes < 1 || phaseCodec.maxReceiptBytes > MAX_RECEIPT ||
      phaseCodec.maxIntentBytes + phaseCodec.maxReceiptBytes > 983_040 ||
      typeof phaseCodec.encodeIntent !== "function" ||
      typeof phaseCodec.decodeIntent !== "function" ||
      typeof phaseCodec.encodeReceipt !== "function" ||
      typeof phaseCodec.decodeReceipt !== "function") {
      return rejectContract();
    }

    const ledgerGet = async (): Promise<StoredEnvelope<LedgerRecord> | null> => {
      try {
        const envelope = await store.get({
          owner,
          kind: "admin-mutation-receipt",
          id: command.ledgerId,
          codec: ledgerCodec,
        });
        if (envelope === null) {
          return null;
        }
        const value = validateStoredLedgerRecord(
          envelope,
          command as CanonicalAdminMutationCommand<string, unknown>,
          owner,
          phaseCodec as unknown as AdminMutationPhaseCodec<unknown, unknown>,
          ledgerCodec,
        );
        return Object.freeze({ ...envelope, value });
      } catch (error) {
        handleStoreThrow(error, "get");
      }
    };

    const commitLedger = async (
      expectedRevision: number,
      value: LedgerRecord,
      phase: "prepare" | "reject" | "finalize",
    ): Promise<StoreCommitReceipt> => {
      const commitInputBase = {
        owner,
        kind: "admin-mutation-receipt",
        id: command.ledgerId,
        expectedRevision,
        value,
        codec: ledgerCodec,
      };
      const inputFingerprint = computeAtomicCommitFingerprint(commitInputBase);
      const commitInput: StoreCommit<LedgerRecord> = Object.freeze({
        ...commitInputBase,
        idempotencyKey: ledgerPhaseDigest(command.ledgerId, phase),
        inputFingerprint,
      });
      try {
        return await store.commit(commitInput);
      } catch (error) {
        handleStoreThrow(error, "ledger_commit");
      }
    };

    const throwLedgerError = (error: LedgerError): never => {
      throw createAdminError({
        code: error.code,
        ...(error.kind !== null ? { kind: error.kind } : {}),
        ...(error.ref !== null ? { ref: error.ref } : {}),
        ...(error.currentRevision !== null
          ? { currentRevision: error.currentRevision }
          : {}),
      });
    };

    const finalizeApplyRejection = async (
      adminError: AdminError,
    ): Promise<Readonly<Receipt>> => {
      try {
        await commitLedger(1, Object.freeze({
          form: "rejected" as const,
          header: baseHeader(command, "rejected", 2),
          error: adminErrorToLedgerError(adminError, "apply"),
        }), "reject");
      } catch (error) {
        const projected = projectRuntimeError(error);
        if (projected?.code === "REVISION_CONFLICT") {
          const winner = await ledgerGet();
          if (winner?.value.form === "rejected") {
            return throwLedgerError(winner.value.error);
          }
          if (winner?.value.form === "committed") {
            return decodeDurableReceipt(phaseCodec, hexToBytes(winner.value.receiptBytesHex));
          }
        }
        throw error;
      }
      throw adminError;
    };

    // --- ledger get / replay ---
    let existing: StoredEnvelope<LedgerRecord> | null = await ledgerGet();
    if (existing !== null) {
      const record = existing.value;
      if (record.header.commandFingerprint !== command.commandFingerprint) {
        throw createAdminError({ code: "IDEMPOTENCY_CONFLICT" });
      }
      if (record.form === "committed") {
        return decodeDurableReceipt(phaseCodec, hexToBytes(record.receiptBytesHex));
      }
      if (record.form === "rejected") {
        return throwLedgerError(record.error);
      }
      // Prepared recovery can only consume its persisted phase bytes.
      const intent = decodeDurableIntent(phaseCodec, hexToBytes(record.intentBytesHex));
      const applyResult = await invokeApply(
        input.apply,
        intent,
        command as CanonicalAdminMutationCommand<string, unknown>,
      );
      if (applyResult.outcome === "committed") {
        const receiptBytes = doubleEncode(
          phaseCodec.encodeReceipt.bind(phaseCodec) as (value: never) => Uint8Array,
          applyResult.receipt,
          phaseCodec.maxReceiptBytes,
        );
        const header = baseHeader(command, "committed", 2);
        const phase: LedgerPhase = Object.freeze({
          codecId: phaseCodec.codecId,
          codecVersion: 1 as const,
          maxIntentBytes: phaseCodec.maxIntentBytes,
          maxReceiptBytes: phaseCodec.maxReceiptBytes,
          intentDigest: sha256Digest(hexToBytes(record.intentBytesHex)),
          receiptDigest: sha256Digest(receiptBytes),
        });
        try {
          await commitLedger(1, Object.freeze({
            form: "committed" as const,
            header,
            phase,
            intentBytesHex: record.intentBytesHex,
            receiptBytesHex: bytesToHex(receiptBytes),
          }), "finalize");
        } catch (error) {
          const projected = projectRuntimeError(error);
          if (projected?.code === "REVISION_CONFLICT") {
            const winner = await ledgerGet();
            if (winner?.value.form === "committed") {
              return decodeDurableReceipt(phaseCodec, hexToBytes(winner.value.receiptBytesHex));
            }
            if (winner?.value.form === "rejected") {
              return throwLedgerError(winner.value.error);
            }
          }
          throw error;
        }
        return decodeDurableReceipt(phaseCodec, receiptBytes);
      }
      // apply rejected after prepared
      return finalizeApplyRejection(applyResult.error);
    }

    // --- prepare once ---
    let prepareResult: AdminMutationPrepareResult<Intent>;
    try {
      prepareResult = readPrepareCallbackResult<Intent>(
        await input.prepare(),
        command as CanonicalAdminMutationCommand<string, unknown>,
      );
    } catch {
      return rejectContract();
    }
    if (prepareResult.outcome === "rejected") {
      const projected = prepareResult.error;
      const header = baseHeader(command, "rejected", 1);
      await commitLedger(0, Object.freeze({
        form: "rejected" as const,
        header,
        error: adminErrorToLedgerError(projected, "prepare"),
      }), "reject");
      throw projected;
    }
    if (prepareResult.outcome !== "prepared") {
      return rejectContract();
    }

    const intentBytes = doubleEncode(
      phaseCodec.encodeIntent.bind(phaseCodec) as (value: never) => Uint8Array,
      prepareResult.intent,
      phaseCodec.maxIntentBytes,
    );
    const headerPrepared = baseHeader(command, "prepared", 1);
    const phasePrepared: LedgerPhase = Object.freeze({
      codecId: phaseCodec.codecId,
      codecVersion: 1 as const,
      maxIntentBytes: phaseCodec.maxIntentBytes,
      maxReceiptBytes: phaseCodec.maxReceiptBytes,
      intentDigest: sha256Digest(intentBytes),
      receiptDigest: null,
    });
    try {
      await commitLedger(0, Object.freeze({
        form: "prepared" as const,
        header: headerPrepared,
        phase: phasePrepared,
        intentBytesHex: bytesToHex(intentBytes),
      }), "prepare");
    } catch (error) {
      const projected = projectRuntimeError(error);
      if (projected?.code === "REVISION_CONFLICT") {
        // CAS loser: re-read winner and continue as replay path
        existing = await ledgerGet();
        if (existing?.value.form === "prepared") {
          const intent = decodeDurableIntent(phaseCodec, hexToBytes(existing.value.intentBytesHex));
          const applyResult = await invokeApply(
            input.apply,
            intent,
            command as CanonicalAdminMutationCommand<string, unknown>,
          );
          if (applyResult.outcome === "committed") {
            const receiptBytes = doubleEncode(
              phaseCodec.encodeReceipt.bind(phaseCodec) as (value: never) => Uint8Array,
              applyResult.receipt,
              phaseCodec.maxReceiptBytes,
            );
            await commitLedger(1, Object.freeze({
              form: "committed" as const,
              header: baseHeader(command, "committed", 2),
              phase: Object.freeze({
                ...phasePrepared,
                receiptDigest: sha256Digest(receiptBytes),
              }),
              intentBytesHex: existing.value.intentBytesHex,
              receiptBytesHex: bytesToHex(receiptBytes),
            }), "finalize");
            return decodeDurableReceipt(phaseCodec, receiptBytes);
          }
          return finalizeApplyRejection(applyResult.error);
        }
        if (existing?.value.form === "committed") {
          return decodeDurableReceipt(phaseCodec, hexToBytes(existing.value.receiptBytesHex));
        }
        if (existing?.value.form === "rejected") {
          return throwLedgerError(existing.value.error);
        }
      }
      throw error;
    }

    // First application follows the same durable boundary as retry/restart.
    const durableIntent = decodeDurableIntent(phaseCodec, intentBytes);
    const applyResult = await invokeApply(
      input.apply,
      durableIntent,
      command as CanonicalAdminMutationCommand<string, unknown>,
    );
    if (applyResult.outcome === "committed") {
      const receiptBytes = doubleEncode(
        phaseCodec.encodeReceipt.bind(phaseCodec) as (value: never) => Uint8Array,
        applyResult.receipt,
        phaseCodec.maxReceiptBytes,
      );
      await commitLedger(1, Object.freeze({
        form: "committed" as const,
        header: baseHeader(command, "committed", 2),
        phase: Object.freeze({
          codecId: phaseCodec.codecId,
          codecVersion: 1 as const,
          maxIntentBytes: phaseCodec.maxIntentBytes,
          maxReceiptBytes: phaseCodec.maxReceiptBytes,
          intentDigest: sha256Digest(intentBytes),
          receiptDigest: sha256Digest(receiptBytes),
        }),
        intentBytesHex: bytesToHex(intentBytes),
        receiptBytesHex: bytesToHex(receiptBytes),
      }), "finalize");
      return decodeDurableReceipt(phaseCodec, receiptBytes);
    }

    return finalizeApplyRejection(applyResult.error);
  };

  return Object.freeze({ execute });
}

function allowedCodesFor(
  commandKind: string,
  phase: "prepare" | "apply",
): ReadonlySet<AdminErrorCode> {
  if (commandKind === "create") {
    return new Set(["RESOURCE_ALREADY_EXISTS", "RESOURCE_TOMBSTONED"]);
  }
  if (commandKind === "update") {
    return phase === "prepare"
      ? new Set([
        "ADMIN_INPUT_INVALID",
        "RESOURCE_NOT_FOUND",
        "RESOURCE_TOMBSTONED",
        "REVISION_CONFLICT",
      ])
      : new Set(["RESOURCE_NOT_FOUND", "RESOURCE_TOMBSTONED", "REVISION_CONFLICT"]);
  }
  return new Set([
    "RESOURCE_NOT_FOUND",
    "RESOURCE_TOMBSTONED",
    "RESOURCE_IN_USE",
    "DELETE_NOT_ALLOWED",
    "REVISION_CONFLICT",
  ]);
}

function readPrepareCallbackResult<Intent>(
  value: unknown,
  command: CanonicalAdminMutationCommand<string, unknown>,
): AdminMutationPrepareResult<Intent> {
  if (!isPlainDataObject(value)) {
    return rejectContract();
  }
  const outcomeDescriptor = readDataDescriptor(value, "outcome");
  if (!outcomeDescriptor || !("value" in outcomeDescriptor) || outcomeDescriptor.enumerable !== true) {
    return rejectContract();
  }
  if (outcomeDescriptor.value === "prepared") {
    const values = readClosedDataValues(value, ["outcome", "intent"]);
    if (!values) {
      return rejectContract();
    }
    return Object.freeze({ outcome: "prepared" as const, intent: values[1] as Readonly<Intent> });
  }
  if (outcomeDescriptor.value === "rejected") {
    const values = readClosedDataValues(value, ["outcome", "error"]);
    if (!values) {
      return rejectContract();
    }
    const projected = projectAdminError(values[1], allowedCodesFor(command.commandKind, "prepare"), {
      kind: command.resourceKind,
    });
    if (!projected) {
      return rejectContract();
    }
    return Object.freeze({ outcome: "rejected" as const, error: projected });
  }
  return rejectContract();
}

function readApplyCallbackResult<Receipt>(
  value: unknown,
  command: CanonicalAdminMutationCommand<string, unknown>,
): AdminMutationApplyResult<Receipt> {
  if (!isPlainDataObject(value)) {
    return rejectContract();
  }
  const outcomeDescriptor = readDataDescriptor(value, "outcome");
  if (!outcomeDescriptor || !("value" in outcomeDescriptor) || outcomeDescriptor.enumerable !== true) {
    return rejectContract();
  }
  if (outcomeDescriptor.value === "committed") {
    const values = readClosedDataValues(value, ["outcome", "receipt"]);
    if (!values) {
      return rejectContract();
    }
    return Object.freeze({ outcome: "committed" as const, receipt: values[1] as Readonly<Receipt> });
  }
  if (outcomeDescriptor.value === "rejected") {
    const values = readClosedDataValues(value, ["outcome", "error"]);
    if (!values) {
      return rejectContract();
    }
    const projected = projectAdminError(values[1], allowedCodesFor(command.commandKind, "apply"), {
      kind: command.resourceKind,
    });
    if (!projected) {
      return rejectContract();
    }
    return Object.freeze({ outcome: "rejected" as const, error: projected });
  }
  return rejectContract();
}

async function invokeApply<Intent, Receipt>(
  apply: (intent: Readonly<Intent>) => Promise<AdminMutationApplyResult<Receipt>>,
  intent: Readonly<Intent>,
  command: CanonicalAdminMutationCommand<string, unknown>,
): Promise<AdminMutationApplyResult<Receipt>> {
  let result: unknown;
  try {
    result = await apply(intent);
  } catch (error) {
    const runtime = projectRuntimeError(error);
    if (runtime) {
      throw runtime;
    }
    return rejectContract();
  }
  return readApplyCallbackResult<Receipt>(result, command);
}

// ---------------------------------------------------------------------------
// Mutation service create/update
// ---------------------------------------------------------------------------

function captureStateProjection<T>(
  options: object,
): ((definition: Readonly<T>) => LiveSnapshotState) | null {
  const descriptor = Object.getOwnPropertyDescriptor(options, "stateProjection");
  if (descriptor === undefined) {
    return null;
  }
  // Explicit undefined, accessor, or non-enumerable data is factory input invalid.
  if (!("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
    return rejectInput();
  }
  const projection = descriptor.value;
  if (typeof projection !== "object" || projection === null ||
    Object.getPrototypeOf(projection) !== Object.prototype) {
    return rejectInput();
  }
  const keys = Reflect.ownKeys(projection);
  if (keys.length !== 1 || keys[0] !== "projectState") {
    return rejectInput();
  }
  const projectStateDesc = Object.getOwnPropertyDescriptor(projection, "projectState");
  if (!projectStateDesc || !("value" in projectStateDesc) ||
    projectStateDesc.enumerable !== true ||
    typeof projectStateDesc.value !== "function") {
    return rejectInput();
  }
  // Capture the callable once; never re-read mutable descriptor properties or bind this.
  return projectStateDesc.value as (definition: Readonly<T>) => LiveSnapshotState;
}

function projectLiveSnapshotState<T>(
  projectState: ((definition: Readonly<T>) => LiveSnapshotState) | null,
  definitionValue: Readonly<T>,
  defaultState: LiveSnapshotState,
): LiveSnapshotState {
  if (projectState === null) {
    return defaultState;
  }
  let projected: unknown;
  try {
    projected = projectState(definitionValue);
  } catch {
    return rejectContract();
  }
  // Exact closed enum only: Promise/thenable/object/null/tombstoned/other strings fail closed.
  if (projected === "active" || projected === "disabled") {
    return projected;
  }
  return rejectContract();
}

function copyValidatedDefinitionForStateProjection<K extends string, T>(
  ref: ExactRef<K>,
  owner: OwnerScope,
  definition: CanonicalAdminDefinition<K, T>,
): Readonly<T> {
  // Use the same immutable snapshot boundary as the durable snapshot, but with
  // fixed validation-only facts so definition validation happens before Clock.
  return createImmutableAdminSnapshot({
    ref,
    owner,
    state: "active",
    definition,
    createdAtMs: 0,
    updatedAtMs: 0,
  }).value;
}

export function createAdminMutationService<K extends string, T>(options: Readonly<{
  owner: OwnerScope;
  resourceKind: K;
  deletePolicy: DeletePolicy;
  ledger: AdminMutationLedger;
  store: AtomicStorePort;
  clock: ClockPort;
  storedRecordCodec: CanonicalStoreCodec<AdminStoredRecord<K, T>>;
  stateProjection?: AdminMutationStateProjection<T>;
}>): AdminMutationService<K, T> {
  if (typeof options !== "object" || options === null ||
    Object.getPrototypeOf(options) !== Object.prototype) {
    return rejectInput();
  }
  const owner = freezeOwner(options.owner);
  const resourceKind = options.resourceKind;
  const deletePolicy = options.deletePolicy;
  const ledger = options.ledger;
  const store = options.store;
  const clock = options.clock;
  const storedRecordCodec = options.storedRecordCodec as CanonicalStoreCodec<
    AdminStoredRecord<string, unknown>
  >;
  if (typeof resourceKind !== "string" ||
    typeof ledger?.execute !== "function" ||
    typeof store?.get !== "function" || typeof store?.commit !== "function" ||
    typeof clock?.now !== "function" ||
    typeof storedRecordCodec?.encode !== "function") {
    return rejectInput();
  }
  const projectState = captureStateProjection<T>(options);

  const createPhaseCodec = createServicePhaseCodec("create", storedRecordCodec);
  const updatePhaseCodec = createServicePhaseCodec("update", storedRecordCodec);

  const create = async (input: Readonly<{
    resourceId: string;
    definition: CanonicalAdminDefinition<K, T>;
    changedFieldsDigest: AdminMutationDigest;
    idempotencyKey: string;
  }>): Promise<AdminMutationReceipt<K, T>> => {
    const command = canonicalizeAdminCreateCommand({
      owner,
      resourceKind,
      resourceId: input.resourceId,
      definition: input.definition,
      changedFieldsDigest: input.changedFieldsDigest,
      deletePolicy,
      idempotencyKey: input.idempotencyKey,
    });

    return ledger.execute({
      command: command as CanonicalAdminMutationCommand<K, unknown>,
      phaseCodec: createPhaseCodec as unknown as AdminMutationPhaseCodec<
        CreateUpdateIntent,
        AdminMutationReceipt<K, T>
      >,
      prepare: async () => {
        let current: StoredEnvelope<AdminStoredRecord<K, T>> | null;
        try {
          current = await store.get({
            owner,
            kind: resourceKind,
            id: command.resourceId,
            codec: options.storedRecordCodec,
          });
        } catch (error) {
          handleStoreThrow(error, "get");
        }
        if (current !== null) {
          if (current.value.recordType === "tombstone") {
            return {
              outcome: "rejected",
              error: createAdminError({
                code: "RESOURCE_TOMBSTONED",
                kind: resourceKind,
              }),
            };
          }
          return {
            outcome: "rejected",
            error: createAdminError({
              code: "RESOURCE_ALREADY_EXISTS",
              kind: resourceKind,
            }),
          };
        }

        // Projection only after ledger-absent + resource-absent fences; before Clock.
        // A registration callback never receives the raw caller definition graph.
        let state: LiveSnapshotState = "active";
        if (projectState !== null) {
          state = projectLiveSnapshotState(
            projectState,
            copyValidatedDefinitionForStateProjection(
              Object.freeze({
                kind: resourceKind,
                id: command.resourceId,
                revision: 1,
              }),
              owner,
              command.definition,
            ),
            "active",
          );
        }

        let reading: ClockReading;
        try {
          reading = validateClockReading(clock.now());
        } catch (error) {
          handleClockThrow(error);
        }

        const snapshot = createImmutableAdminSnapshot({
          ref: Object.freeze({
            kind: resourceKind,
            id: command.resourceId,
            revision: 1,
          }),
          owner,
          state,
          definition: command.definition,
          createdAtMs: reading.wallTimeMs,
          updatedAtMs: reading.wallTimeMs,
        });
        const live = createLiveAdminStoredRecord(snapshot);
        const storedRecordBytes = copyBytes(options.storedRecordCodec.encode(live));
        const storedRecordDigest = sha256Digest(storedRecordBytes);
        const commitBase = {
          owner,
          kind: resourceKind,
          id: command.resourceId,
          expectedRevision: 0,
          value: live as AdminStoredRecord<string, unknown>,
          codec: storedRecordCodec,
        };
        const resourceCommitInputFingerprint = computeAtomicCommitFingerprint(commitBase);
        const intent: CreateUpdateIntent = Object.freeze({
          commandKind: "create" as const,
          resourceKind,
          resourceId: command.resourceId,
          expectedRevision: 0,
          targetRevision: 1,
          clock: Object.freeze({ ...reading }),
          storedRecordCodecId: storedRecordCodec.codecId,
          storedRecordCodecVersion: storedRecordCodec.codecVersion,
          storedRecordDigest,
          resourcePhaseKey: command.resourcePhaseKey,
          resourceCommitInputFingerprint: resourceCommitInputFingerprint as AdminMutationDigest,
          storedRecordBytes,
        });
        return { outcome: "prepared", intent };
      },
      apply: async (intent) => applyResourceCommit(intent, command, store, storedRecordCodec),
    }) as Promise<AdminMutationReceipt<K, T>>;
  };

  const update = async (input: Readonly<{
    ref: ExactRef<K>;
    expectedRevision: number;
    typedPayloadFingerprint: AdminMutationDigest;
    changedFieldsDigest: AdminMutationDigest;
    idempotencyKey: string;
    prepareNextDefinition(current: AdminSnapshot<K, T>): Promise<
      | Readonly<{ outcome: "ready"; definition: CanonicalAdminDefinition<K, T> }>
      | Readonly<{ outcome: "rejected"; error: AdminError }>
    >;
  }>): Promise<AdminMutationReceipt<K, T>> => {
    const command = canonicalizeAdminUpdateCommand({
      owner,
      resourceKind,
      ref: input.ref,
      expectedRevision: input.expectedRevision,
      typedPayloadFingerprint: input.typedPayloadFingerprint,
      changedFieldsDigest: input.changedFieldsDigest,
      deletePolicy,
      idempotencyKey: input.idempotencyKey,
    });

    return ledger.execute({
      command: command as CanonicalAdminMutationCommand<K, unknown>,
      phaseCodec: updatePhaseCodec as unknown as AdminMutationPhaseCodec<
        CreateUpdateIntent,
        AdminMutationReceipt<K, T>
      >,
      prepare: async () => {
        if (command.expectedRevision >= 2_147_483_647) {
          return rejectContract();
        }
        let current: StoredEnvelope<AdminStoredRecord<K, T>> | null;
        try {
          current = await store.get({
            owner,
            kind: resourceKind,
            id: command.ref.id,
            codec: options.storedRecordCodec,
          });
        } catch (error) {
          handleStoreThrow(error, "get");
        }
        if (current === null) {
          return {
            outcome: "rejected",
            error: createAdminError({
              code: "RESOURCE_NOT_FOUND",
              kind: resourceKind,
              ref: command.ref,
            }),
          };
        }
        if (current.value.recordType === "tombstone") {
          return {
            outcome: "rejected",
            error: createAdminError({
              code: "RESOURCE_TOMBSTONED",
              kind: resourceKind,
              ref: command.ref,
            }),
          };
        }
        const currentSnap = current.value.snapshot;
        if (currentSnap.owner.appId !== owner.appId ||
          currentSnap.owner.ownerSubjectId !== owner.ownerSubjectId) {
          return {
            outcome: "rejected",
            error: createAdminError({
              code: "RESOURCE_NOT_FOUND",
              kind: resourceKind,
              ref: command.ref,
            }),
          };
        }
        if (currentSnap.ref.revision !== command.expectedRevision ||
          currentSnap.ref.id !== command.ref.id ||
          currentSnap.ref.kind !== command.ref.kind) {
          return {
            outcome: "rejected",
            error: createAdminError({
              code: "REVISION_CONFLICT",
              kind: resourceKind,
              ref: command.ref,
              currentRevision: currentSnap.ref.revision,
            }),
          };
        }
        if (currentSnap.ref.revision === 2_147_483_647) {
          return rejectContract();
        }

        let next: Awaited<ReturnType<typeof input.prepareNextDefinition>>;
        try {
          next = await input.prepareNextDefinition(currentSnap);
        } catch {
          return rejectContract();
        }
        if (typeof next !== "object" || next === null ||
          Object.getPrototypeOf(next) !== Object.prototype) {
          return rejectContract();
        }
        const outcomeDescriptor = readDataDescriptor(next, "outcome");
        if (!outcomeDescriptor || !("value" in outcomeDescriptor) ||
          outcomeDescriptor.enumerable !== true) {
          return rejectContract();
        }
        if (outcomeDescriptor.value === "rejected") {
          const rejectedValues = readClosedDataValues(next, ["outcome", "error"]);
          if (!rejectedValues) {
            return rejectContract();
          }
          const projected = projectAdminError(
            rejectedValues[1],
            new Set([
              "ADMIN_INPUT_INVALID",
              "RESOURCE_NOT_FOUND",
              "RESOURCE_TOMBSTONED",
              "REVISION_CONFLICT",
            ]),
            { kind: resourceKind, ref: command.ref },
          );
          if (!projected) {
            return rejectContract();
          }
          return { outcome: "rejected", error: projected };
        }
        if (outcomeDescriptor.value !== "ready") {
          return rejectContract();
        }
        const readyValues = readClosedDataValues(next, ["outcome", "definition"]);
        if (!readyValues) {
          return rejectContract();
        }
        const nextDefinition = readyValues[1] as CanonicalAdminDefinition<K, T>;

        // Projection only after live fences + ready reducer; before Clock.
        // Default preserves current state; never unconditional copy when projection present.
        let state: LiveSnapshotState = currentSnap.state;
        if (projectState !== null) {
          state = projectLiveSnapshotState(
            projectState,
            copyValidatedDefinitionForStateProjection(
              Object.freeze({
                kind: resourceKind,
                id: command.ref.id,
                revision: command.expectedRevision + 1,
              }),
              owner,
              nextDefinition,
            ),
            currentSnap.state,
          );
        }

        let reading: ClockReading;
        try {
          reading = validateClockReading(clock.now());
        } catch (error) {
          handleClockThrow(error);
        }

        const snapshot = createImmutableAdminSnapshot({
          ref: Object.freeze({
            kind: resourceKind,
            id: command.ref.id,
            revision: command.expectedRevision + 1,
          }),
          owner,
          state,
          definition: nextDefinition,
          createdAtMs: currentSnap.createdAtMs,
          updatedAtMs: reading.wallTimeMs,
        });
        const live = createLiveAdminStoredRecord(snapshot);
        const storedRecordBytes = copyBytes(options.storedRecordCodec.encode(live));
        const storedRecordDigest = sha256Digest(storedRecordBytes);
        const commitBase = {
          owner,
          kind: resourceKind,
          id: command.ref.id,
          expectedRevision: command.expectedRevision,
          value: live as AdminStoredRecord<string, unknown>,
          codec: storedRecordCodec,
        };
        const resourceCommitInputFingerprint = computeAtomicCommitFingerprint(commitBase);
        const intent: CreateUpdateIntent = Object.freeze({
          commandKind: "update" as const,
          resourceKind,
          resourceId: command.ref.id,
          expectedRevision: command.expectedRevision,
          targetRevision: command.expectedRevision + 1,
          clock: Object.freeze({ ...reading }),
          storedRecordCodecId: storedRecordCodec.codecId,
          storedRecordCodecVersion: storedRecordCodec.codecVersion,
          storedRecordDigest,
          resourcePhaseKey: command.resourcePhaseKey,
          resourceCommitInputFingerprint: resourceCommitInputFingerprint as AdminMutationDigest,
          storedRecordBytes,
        });
        return { outcome: "prepared", intent };
      },
      apply: async (intent) => applyResourceCommit(intent, command, store, storedRecordCodec),
    }) as Promise<AdminMutationReceipt<K, T>>;
  };

  return Object.freeze({ create, update });
}

function createServicePhaseCodec(
  commandKind: "create" | "update",
  storedRecordCodec: CanonicalStoreCodec<AdminStoredRecord<string, unknown>>,
): AdminMutationPhaseCodec<CreateUpdateIntent, CreateUpdateReceipt> {
  return createCreateUpdatePhaseCodec(commandKind, storedRecordCodec);
}

async function applyResourceCommit(
  intent: CreateUpdateIntent,
  command: CanonicalAdminMutationCommand<string, unknown>,
  store: AtomicStorePort,
  storedRecordCodec: CanonicalStoreCodec<AdminStoredRecord<string, unknown>>,
): Promise<AdminMutationApplyResult<CreateUpdateReceipt>> {
  if ((command.commandKind !== "create" && command.commandKind !== "update") ||
    command.commandKind !== intent.commandKind || command.resourceKind !== intent.resourceKind ||
    commandResourceId(command) !== intent.resourceId ||
    command.expectedRevision !== intent.expectedRevision ||
    command.resourcePhaseKey !== intent.resourcePhaseKey) {
    return rejectCorrupt();
  }
  let live: AdminStoredRecord<string, unknown>;
  try {
    live = storedRecordCodec.decode(copyBytes(intent.storedRecordBytes));
  } catch {
    return rejectCorrupt();
  }
  if (live.recordType !== "live") {
    return rejectCorrupt();
  }
  const owner = freezeOwner(command.owner);
  if (live.snapshot.owner.appId !== owner.appId ||
    live.snapshot.owner.ownerSubjectId !== owner.ownerSubjectId ||
    live.snapshot.ref.kind !== intent.resourceKind || live.snapshot.ref.id !== intent.resourceId ||
    live.snapshot.ref.revision !== intent.targetRevision ||
    sha256Digest(intent.storedRecordBytes) !== intent.storedRecordDigest ||
    intent.storedRecordCodecId !== storedRecordCodec.codecId ||
    intent.storedRecordCodecVersion !== storedRecordCodec.codecVersion) {
    return rejectCorrupt();
  }
  let canonicalStoredRecordBytes: Uint8Array;
  try {
    canonicalStoredRecordBytes = copyBytes(storedRecordCodec.encode(live));
  } catch {
    return rejectCorrupt();
  }
  if (!bytesEqual(canonicalStoredRecordBytes, intent.storedRecordBytes)) {
    return rejectCorrupt();
  }
  const commitInputBase = {
    owner,
    kind: intent.resourceKind,
    id: intent.resourceId,
    expectedRevision: intent.expectedRevision,
    value: live,
    codec: storedRecordCodec,
  };
  const inputFingerprint = computeAtomicCommitFingerprint(commitInputBase);
  if (inputFingerprint !== intent.resourceCommitInputFingerprint) {
    throw createRuntimeHostError("STORAGE_CORRUPT");
  }
  const commitInput: StoreCommit<AdminStoredRecord<string, unknown>> = Object.freeze({
    ...commitInputBase,
    idempotencyKey: intent.resourcePhaseKey,
    inputFingerprint,
  });

  let receipt: StoreCommitReceipt;
  try {
    receipt = await store.commit(commitInput);
  } catch (error) {
    const projected = projectRuntimeError(error);
    if (projected?.code === "REVISION_CONFLICT") {
      const currentRevision = projected.currentRevision;
      if (typeof currentRevision !== "number" ||
        !Number.isInteger(currentRevision) ||
        currentRevision < 1 ||
        currentRevision <= intent.expectedRevision ||
        currentRevision > 2_147_483_647) {
        throw createRuntimeHostError("STORAGE_UNAVAILABLE");
      }
      if (command.commandKind === "create") {
        return {
          outcome: "rejected",
          error: createAdminError({
            code: "RESOURCE_ALREADY_EXISTS",
            kind: intent.resourceKind,
          }),
        };
      }
      return {
        outcome: "rejected",
        error: createAdminError({
          code: "REVISION_CONFLICT",
          kind: intent.resourceKind,
          ref: Object.freeze({
            kind: intent.resourceKind,
            id: intent.resourceId,
            revision: intent.expectedRevision,
          }),
          currentRevision,
        }),
      };
    }
    handleStoreThrow(error, "resource_commit");
  }

  let receiptMatches = false;
  try {
    receiptMatches = receipt.ref.kind === intent.resourceKind &&
      receipt.ref.id === intent.resourceId &&
      receipt.previousRevision === intent.expectedRevision &&
      receipt.revision === intent.targetRevision &&
      receipt.valueDigest === intent.storedRecordDigest &&
      receipt.inputFingerprint === intent.resourceCommitInputFingerprint;
  } catch {
    receiptMatches = false;
  }
  if (!receiptMatches) {
    return rejectCorrupt();
  }

  const mutationReceipt: CreateUpdateReceipt = Object.freeze({
    receiptRef: Object.freeze({
      kind: "admin-mutation-receipt" as const,
      id: command.ledgerId,
      revision: 2,
    }),
    ref: Object.freeze({
      kind: intent.resourceKind,
      id: intent.resourceId,
      revision: intent.targetRevision,
    }),
    snapshot: live.snapshot,
    commandFingerprint: command.commandFingerprint,
    changedFieldsDigest: command.changedFieldsDigest,
  });
  return { outcome: "committed", receipt: mutationReceipt };
}
