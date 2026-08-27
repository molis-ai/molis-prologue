import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StoreCommit,
  StoreCommitReceipt,
  StoredEnvelope,
} from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { createRuntimeHostError, type RuntimeHostError } from "../../../kernel/runtime-error.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import {
  canonicalizeAdminDeleteCommand,
  type AdminDeleteCapability,
  type AdminMutationDigest,
  type CanonicalAdminDeleteCommand,
  type DeletePolicy,
} from "../domain/commands.js";
import {
  evaluateDeletePolicy,
  type AdminReferenceTruthAdapter,
  type GuardedTombstoneCommitResult,
  type ReferenceGuardSnapshot,
} from "../domain/delete-policy.js";
import { createAdminError, type AdminError } from "../domain/errors.js";
import { validateExactRef } from "../domain/exact-ref.js";
import type { AdminSnapshot } from "../domain/snapshot.js";
import {
  createTombstoneAdminStoredRecord,
  type AdminStoredRecord,
  type AdminTombstone,
} from "../domain/stored-record.js";
import {
  type AdminDeleteReceipt,
  type AdminMutationLedger,
  type AdminMutationPhaseCodec,
} from "./mutation-service.js";
import { createAdminTombstone, createAdminTombstoneCodec } from "../domain/tombstone.js";

export interface AdminDeleteService<K extends string> {
  delete(input: Readonly<{
    ref: ExactRef<K>;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<AdminDeleteReceipt<K>>;
}

type DeleteIntent<K extends string> = Readonly<{
  commandFingerprint: AdminMutationDigest;
  targetRef: ExactRef<K>;
  expectedRevision: number;
  deleteCapability: AdminDeleteCapability;
  policy: DeletePolicy;
  guard: ReferenceGuardSnapshot<K>;
  tombstone: AdminTombstone<K>;
  storedRecordCodecId: string;
  storedRecordCodecVersion: number;
  valueDigest: AdminMutationDigest;
  inputFingerprint: AdminMutationDigest;
  resourcePhaseKey: AdminMutationDigest;
}>;

type CurrentStoredRecord<K extends string, T> =
  | Readonly<{ recordType: "live"; snapshot: AdminSnapshot<K, T> }>
  | Readonly<{ recordType: "tombstone"; tombstone: AdminTombstone<K> }>;

const INTENT_PREFIX = "prologue-admin-delete-intent-v1\0";
const RECEIPT_PREFIX = "prologue-admin-delete-receipt-v1\0";
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const POLICIES = Object.freeze([
  "preserve_frozen_snapshot",
  "revoke_on_next_use",
  "deny_while_referenced",
] as const);
const CAPABILITIES = Object.freeze(["enabled", "disabled"] as const);
const OPTIONS_KEYS = Object.freeze([
  "owner",
  "resourceKind",
  "deleteCapability",
  "deletePolicy",
  "ledger",
  "store",
  "storedRecordCodec",
  "referenceTruth",
] as const);
const DELETE_INPUT_KEYS = Object.freeze(["ref", "expectedRevision", "idempotencyKey"] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const GUARD_KEYS = Object.freeze([
  "targetRef",
  "guardRevision",
  "referenceCount",
  "referenceSetDigest",
] as const);
const INTENT_KEYS = Object.freeze([
  "commandFingerprint",
  "targetRef",
  "expectedRevision",
  "deleteCapability",
  "policy",
  "guard",
  "tombstone",
  "storedRecordCodecId",
  "storedRecordCodecVersion",
  "valueDigest",
  "inputFingerprint",
  "resourcePhaseKey",
] as const);
const GUARD_JSON_KEYS = Object.freeze([
  "targetKind",
  "targetId",
  "targetRevision",
  "guardRevision",
  "referenceCount",
  "referenceSetDigest",
] as const);
const COMMIT_JSON_KEYS = Object.freeze([
  "kind",
  "id",
  "expectedRevision",
  "codecId",
  "codecVersion",
  "valueDigest",
  "inputFingerprint",
  "resourcePhaseKey",
] as const);
const RECEIPT_KEYS = Object.freeze([
  "previousRef",
  "tombstoneRef",
  "policy",
  "referenceCountAtCommit",
  "commandFingerprint",
  "mutationReceiptRef",
] as const);
const RECEIPT_JSON_KEYS = Object.freeze([
  "previousKind",
  "previousId",
  "previousRevision",
  "tombstoneKind",
  "tombstoneId",
  "tombstoneRevision",
  "policy",
  "referenceCountAtCommit",
  "commandFingerprint",
  "mutationReceiptKind",
  "mutationReceiptId",
  "mutationReceiptRevision",
] as const);
const ENVELOPE_KEYS = Object.freeze([
  "ref",
  "ownerDigest",
  "codecVersion",
  "value",
  "valueDigest",
] as const);
const LIVE_RECORD_KEYS = Object.freeze(["recordType", "snapshot"] as const);
const TOMBSTONE_RECORD_KEYS = Object.freeze(["recordType", "tombstone"] as const);
const SNAPSHOT_KEYS = Object.freeze([
  "ref",
  "owner",
  "state",
  "fingerprint",
  "value",
  "createdAtMs",
  "updatedAtMs",
] as const);
const STORE_RECEIPT_KEYS = Object.freeze([
  "ref",
  "previousRevision",
  "revision",
  "inputFingerprint",
  "valueDigest",
] as const);
const RUNTIME_REQUIRED_KEYS = Object.freeze([
  "stack",
  "message",
  "name",
  "code",
  "retry",
  "recovery",
] as const);
const RUNTIME_OPTIONAL_KEYS = Object.freeze([
  "safeRef",
  "causeRef",
  "currentRevision",
] as const);
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

function rejectInput(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
}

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

function isSafeInteger(value: unknown, minimum = 0): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= 2_147_483_647;
}

function isKind(value: unknown): value is string {
  return typeof value === "string" &&
    textEncoder.encode(value).byteLength >= 1 &&
    textEncoder.encode(value).byteLength <= 64 &&
    KIND_PATTERN.test(value);
}

function isPolicy(value: unknown): value is DeletePolicy {
  return typeof value === "string" &&
    (POLICIES as readonly string[]).includes(value);
}

function isCapability(value: unknown): value is AdminDeleteCapability {
  return typeof value === "string" &&
    (CAPABILITIES as readonly string[]).includes(value);
}

function readOwner(input: unknown, failure: "input" | "contract" | "corrupt"): OwnerScope {
  const values = readClosedDataValues(input, OWNER_KEYS);
  if (!values || typeof values[0] !== "string" || typeof values[1] !== "string") {
    if (failure === "input") return rejectInput();
    if (failure === "contract") return rejectContract();
    return rejectCorrupt();
  }
  try {
    deriveOwnerNamespaceDigest(input as OwnerScope);
  } catch {
    if (failure === "input") return rejectInput();
    if (failure === "contract") return rejectContract();
    return rejectCorrupt();
  }
  return Object.freeze({ appId: values[0], ownerSubjectId: values[1] });
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function copyRef<K extends string>(
  input: unknown,
  kind: K,
  failure: "input" | "contract" | "corrupt",
): ExactRef<K> {
  let ref: ExactRef<K>;
  try {
    ref = validateExactRef(input, kind);
  } catch {
    if (failure === "input") return rejectInput();
    if (failure === "contract") return rejectContract();
    return rejectCorrupt();
  }
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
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
  for (const part of parts) length += part.byteLength;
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
  if (offset + 4 > source.byteLength) return undefined;
  const length = (
    ((source[offset] ?? 0) << 24) |
    ((source[offset + 1] ?? 0) << 16) |
    ((source[offset + 2] ?? 0) << 8) |
    (source[offset + 3] ?? 0)
  ) >>> 0;
  const start = offset + 4;
  const end = start + length;
  if (end < start || end > source.byteLength) return undefined;
  return Object.freeze({ bytes: source.slice(start, end), next: end });
}

function decodeText(bytes: Uint8Array, failure: "contract" | "corrupt"): string {
  try {
    return textDecoder.decode(bytes);
  } catch {
    return failure === "contract" ? rejectContract() : rejectCorrupt();
  }
}

function parseJsonObject(
  bytes: Uint8Array,
  expectedKeys: readonly string[],
  failure: "contract" | "corrupt",
): Readonly<{ raw: string; values: readonly unknown[] }> {
  const raw = decodeText(bytes, failure);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return failure === "contract" ? rejectContract() : rejectCorrupt();
  }
  const values = readClosedDataValues(parsed, expectedKeys);
  if (!values) return failure === "contract" ? rejectContract() : rejectCorrupt();
  return Object.freeze({ raw, values });
}

function projectRuntimeHostError(error: unknown): RuntimeHostError | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  try {
    if (Object.getPrototypeOf(error) !== Error.prototype || !Object.isFrozen(error)) return undefined;
    const ownKeys = Reflect.ownKeys(error);
    const allowed = [...RUNTIME_REQUIRED_KEYS, ...RUNTIME_OPTIONAL_KEYS] as readonly string[];
    if (ownKeys.some((key) => typeof key !== "string" || !allowed.includes(key))) return undefined;
    for (const key of RUNTIME_REQUIRED_KEYS) if (!ownKeys.includes(key)) return undefined;
    const data = (key: string): unknown => {
      const descriptor = Object.getOwnPropertyDescriptor(error, key);
      if (!descriptor || !("value" in descriptor)) throw new Error("unsafe runtime error");
      return descriptor.value;
    };
    const name = data("name");
    const stack = data("stack");
    const message = data("message");
    const code = data("code");
    const retry = data("retry");
    const recovery = data("recovery");
    if (name !== "RuntimeHostError" || stack !== undefined || typeof code !== "string" ||
      message !== code || typeof retry !== "string" || typeof recovery !== "string") return undefined;
    const context: { safeRef?: string; causeRef?: string; currentRevision?: number } = {};
    if (ownKeys.includes("safeRef")) {
      const value = data("safeRef");
      if (typeof value !== "string") return undefined;
      context.safeRef = value;
    }
    if (ownKeys.includes("causeRef")) {
      const value = data("causeRef");
      if (typeof value !== "string") return undefined;
      context.causeRef = value;
    }
    if (ownKeys.includes("currentRevision")) {
      const value = data("currentRevision");
      if (!isSafeInteger(value)) return undefined;
      context.currentRevision = value;
    }
    const rebuilt = createRuntimeHostError(code as RuntimeHostError["code"], context);
    if (rebuilt.code !== code || rebuilt.retry !== retry || rebuilt.recovery !== recovery) return undefined;
    return error as RuntimeHostError;
  } catch {
    return undefined;
  }
}

function normalizeResourceGetError(error: unknown): RuntimeHostError {
  const runtime = projectRuntimeHostError(error);
  if (!runtime) return createRuntimeHostError("STORAGE_UNAVAILABLE");
  if (runtime.code === "STORAGE_CORRUPT" || runtime.code === "STORAGE_UNAVAILABLE") return runtime;
  if (runtime.code === "HOST_TRANSPORT_UNAVAILABLE") return createRuntimeHostError("STORAGE_UNAVAILABLE");
  return createRuntimeHostError("STORAGE_CORRUPT");
}

function guardJson<K extends string>(guard: ReferenceGuardSnapshot<K>): string {
  return "{" +
    `"targetKind":${JSON.stringify(guard.targetRef.kind)},` +
    `"targetId":${JSON.stringify(guard.targetRef.id)},` +
    `"targetRevision":${guard.targetRef.revision},` +
    `"guardRevision":${guard.guardRevision},` +
    `"referenceCount":${guard.referenceCount},` +
    `"referenceSetDigest":${JSON.stringify(guard.referenceSetDigest)}` +
    "}";
}

function commitJson<K extends string>(intent: DeleteIntent<K>): string {
  return "{" +
    `"kind":${JSON.stringify(intent.targetRef.kind)},` +
    `"id":${JSON.stringify(intent.targetRef.id)},` +
    `"expectedRevision":${intent.expectedRevision},` +
    `"codecId":${JSON.stringify(intent.storedRecordCodecId)},` +
    `"codecVersion":${intent.storedRecordCodecVersion},` +
    `"valueDigest":${JSON.stringify(intent.valueDigest)},` +
    `"inputFingerprint":${JSON.stringify(intent.inputFingerprint)},` +
    `"resourcePhaseKey":${JSON.stringify(intent.resourcePhaseKey)}` +
    "}";
}

function receiptJson<K extends string>(receipt: AdminDeleteReceipt<K>): string {
  return "{" +
    `"previousKind":${JSON.stringify(receipt.previousRef.kind)},` +
    `"previousId":${JSON.stringify(receipt.previousRef.id)},` +
    `"previousRevision":${receipt.previousRef.revision},` +
    `"tombstoneKind":${JSON.stringify(receipt.tombstoneRef.kind)},` +
    `"tombstoneId":${JSON.stringify(receipt.tombstoneRef.id)},` +
    `"tombstoneRevision":${receipt.tombstoneRef.revision},` +
    `"policy":${JSON.stringify(receipt.policy)},` +
    `"referenceCountAtCommit":${receipt.referenceCountAtCommit},` +
    `"commandFingerprint":${JSON.stringify(receipt.commandFingerprint)},` +
    `"mutationReceiptKind":${JSON.stringify(receipt.mutationReceiptRef.kind)},` +
    `"mutationReceiptId":${JSON.stringify(receipt.mutationReceiptRef.id)},` +
    `"mutationReceiptRevision":${receipt.mutationReceiptRef.revision}` +
    "}";
}

function copyGuard<K extends string>(
  input: unknown,
  kind: K,
  policy: DeletePolicy,
): ReferenceGuardSnapshot<K> {
  let verdict;
  try {
    verdict = evaluateDeletePolicy({ policy, guard: input as ReferenceGuardSnapshot<K> });
  } catch {
    return rejectContract();
  }
  return verdict.guard;
}

function freezeIntent<K extends string>(input: DeleteIntent<K>): DeleteIntent<K> {
  return Object.freeze({
    commandFingerprint: input.commandFingerprint,
    targetRef: Object.freeze({ ...input.targetRef }),
    expectedRevision: input.expectedRevision,
    deleteCapability: input.deleteCapability,
    policy: input.policy,
    guard: Object.freeze({
      targetRef: Object.freeze({ ...input.guard.targetRef }),
      guardRevision: input.guard.guardRevision,
      referenceCount: input.guard.referenceCount,
      referenceSetDigest: input.guard.referenceSetDigest,
    }),
    tombstone: Object.freeze({
      ...input.tombstone,
      ref: Object.freeze({ ...input.tombstone.ref }),
      previousRef: Object.freeze({ ...input.tombstone.previousRef }),
      mutationReceiptRef: Object.freeze({ ...input.tombstone.mutationReceiptRef }),
    }),
    storedRecordCodecId: input.storedRecordCodecId,
    storedRecordCodecVersion: input.storedRecordCodecVersion,
    valueDigest: input.valueDigest,
    inputFingerprint: input.inputFingerprint,
    resourcePhaseKey: input.resourcePhaseKey,
  });
}

function freezeReceipt<K extends string>(input: AdminDeleteReceipt<K>): AdminDeleteReceipt<K> {
  return Object.freeze({
    previousRef: Object.freeze({ ...input.previousRef }),
    tombstoneRef: Object.freeze({ ...input.tombstoneRef }),
    policy: input.policy,
    referenceCountAtCommit: input.referenceCountAtCommit,
    commandFingerprint: input.commandFingerprint,
    mutationReceiptRef: Object.freeze({ ...input.mutationReceiptRef }),
  });
}

function validateIntent<K extends string, T>(input: unknown, context: Readonly<{
  command: CanonicalAdminDeleteCommand<K>;
  storedRecordCodec: CanonicalStoreCodec<AdminStoredRecord<K, T>>;
  tombstoneCodec: ReturnType<typeof createAdminTombstoneCodec<K>>;
  owner: OwnerScope;
}>): DeleteIntent<K> {
  const values = readClosedDataValues(input, INTENT_KEYS);
  if (!values || values[0] !== context.command.commandFingerprint ||
    values[2] !== context.command.expectedRevision ||
    values[3] !== context.command.deleteCapability || values[4] !== context.command.deletePolicy ||
    values[7] !== context.storedRecordCodec.codecId ||
    values[8] !== context.storedRecordCodec.codecVersion ||
    typeof values[9] !== "string" || !DIGEST_PATTERN.test(values[9]) ||
    typeof values[10] !== "string" || !DIGEST_PATTERN.test(values[10]) ||
    values[11] !== context.command.resourcePhaseKey) return rejectContract();
  const targetRef = copyRef(values[1], context.command.resourceKind, "contract");
  if (!sameRef(targetRef, context.command.ref)) return rejectContract();
  const guard = copyGuard(values[5], context.command.resourceKind, context.command.deletePolicy);
  if (!sameRef(guard.targetRef, targetRef)) return rejectContract();
  if (context.command.deletePolicy === "deny_while_referenced" && guard.referenceCount > 0) {
    return rejectContract();
  }
  let tombstoneBytes: Uint8Array;
  let tombstone: AdminTombstone<K>;
  try {
    tombstoneBytes = new Uint8Array(context.tombstoneCodec.encode(values[6] as AdminTombstone<K>));
    tombstone = context.tombstoneCodec.decode(tombstoneBytes);
  } catch {
    return rejectContract();
  }
  if (!sameRef(tombstone.previousRef, targetRef) ||
    tombstone.ref.id !== targetRef.id || tombstone.ref.revision !== targetRef.revision + 1 ||
    tombstone.policy !== context.command.deletePolicy ||
    tombstone.referenceCountAtCommit !== guard.referenceCount ||
    tombstone.commandFingerprint !== context.command.commandFingerprint ||
    tombstone.mutationReceiptRef.id !== context.command.ledgerId ||
    tombstone.mutationReceiptRef.revision !== 2) return rejectContract();
  const frozen = freezeIntent({
    commandFingerprint: context.command.commandFingerprint,
    targetRef,
    expectedRevision: context.command.expectedRevision,
    deleteCapability: context.command.deleteCapability,
    policy: context.command.deletePolicy,
    guard,
    tombstone,
    storedRecordCodecId: context.storedRecordCodec.codecId,
    storedRecordCodecVersion: context.storedRecordCodec.codecVersion,
    valueDigest: values[9] as AdminMutationDigest,
    inputFingerprint: values[10] as AdminMutationDigest,
    resourcePhaseKey: context.command.resourcePhaseKey,
  });
  const storedRecord = createTombstoneAdminStoredRecord<K, T>(frozen.tombstone);
  let first: Uint8Array;
  let second: Uint8Array;
  let fingerprint: AdminMutationDigest;
  try {
    first = new Uint8Array(context.storedRecordCodec.encode(storedRecord));
    second = new Uint8Array(context.storedRecordCodec.encode(storedRecord));
    fingerprint = computeAtomicCommitFingerprint({
      owner: context.owner,
      kind: context.command.resourceKind,
      id: context.command.ref.id,
      expectedRevision: context.command.expectedRevision,
      value: storedRecord,
      codec: context.storedRecordCodec,
    });
  } catch {
    return rejectContract();
  }
  if (!bytesEqual(first, second) || sha256Digest(first) !== frozen.valueDigest ||
    fingerprint !== frozen.inputFingerprint) return rejectContract();
  return frozen;
}

function validateReceipt<K extends string>(
  input: unknown,
  command: CanonicalAdminDeleteCommand<K>,
): AdminDeleteReceipt<K> {
  const values = readClosedDataValues(input, RECEIPT_KEYS);
  if (!values || !isPolicy(values[2]) || !isSafeInteger(values[3]) ||
    values[4] !== command.commandFingerprint) return rejectContract();
  const previousRef = copyRef(values[0], command.resourceKind, "contract");
  const tombstoneRef = copyRef(values[1], command.resourceKind, "contract");
  const mutationReceiptRef = copyRef(values[5], "admin-mutation-receipt", "contract");
  if (!sameRef(previousRef, command.ref) || tombstoneRef.id !== previousRef.id ||
    tombstoneRef.revision !== previousRef.revision + 1 || values[2] !== command.deletePolicy ||
    mutationReceiptRef.id !== command.ledgerId || mutationReceiptRef.revision !== 2) {
    return rejectContract();
  }
  return freezeReceipt({
    previousRef,
    tombstoneRef,
    policy: values[2],
    referenceCountAtCommit: values[3],
    commandFingerprint: command.commandFingerprint,
    mutationReceiptRef,
  });
}

function createDeletePhaseCodec<K extends string, T>(context: Readonly<{
  command: CanonicalAdminDeleteCommand<K>;
  owner: OwnerScope;
  storedRecordCodec: CanonicalStoreCodec<AdminStoredRecord<K, T>>;
}>): AdminMutationPhaseCodec<DeleteIntent<K>, AdminDeleteReceipt<K>> {
  const tombstoneCodec = createAdminTombstoneCodec(context.command.resourceKind);
  const intentContext = Object.freeze({ ...context, tombstoneCodec });

  const encodeIntent = (input: Readonly<DeleteIntent<K>>): Uint8Array => {
    const intent = validateIntent(input, intentContext);
    const nested = new Uint8Array(tombstoneCodec.encode(intent.tombstone));
    const second = new Uint8Array(tombstoneCodec.encode(intent.tombstone));
    if (!bytesEqual(nested, second)) return rejectContract();
    return concatenate([
      textEncoder.encode(INTENT_PREFIX),
      frame(textEncoder.encode(guardJson(intent.guard))),
      frame(textEncoder.encode(commitJson(intent))),
      frame(nested),
    ]);
  };

  const decodeIntent = (bytes: Uint8Array): Readonly<DeleteIntent<K>> => {
    if (!(bytes instanceof Uint8Array) || bytes.constructor !== Uint8Array) return rejectCorrupt();
    const source = new Uint8Array(bytes);
    const prefix = textEncoder.encode(INTENT_PREFIX);
    if (!startsWith(source, prefix)) return rejectCorrupt();
    const guardFrame = readFrame(source, prefix.byteLength);
    const commitFrame = guardFrame ? readFrame(source, guardFrame.next) : undefined;
    const tombstoneFrame = commitFrame ? readFrame(source, commitFrame.next) : undefined;
    if (!guardFrame || !commitFrame || !tombstoneFrame || tombstoneFrame.next !== source.byteLength) {
      return rejectCorrupt();
    }
    const guardData = parseJsonObject(guardFrame.bytes, GUARD_JSON_KEYS, "corrupt");
    const commitData = parseJsonObject(commitFrame.bytes, COMMIT_JSON_KEYS, "corrupt");
    const gv = guardData.values;
    const cv = commitData.values;
    if (gv[0] !== context.command.resourceKind || gv[1] !== context.command.ref.id ||
      gv[2] !== context.command.ref.revision || !isSafeInteger(gv[3]) ||
      !isSafeInteger(gv[4]) || typeof gv[5] !== "string" || !DIGEST_PATTERN.test(gv[5]) ||
      cv[0] !== context.command.resourceKind || cv[1] !== context.command.ref.id ||
      cv[2] !== context.command.expectedRevision || cv[3] !== context.storedRecordCodec.codecId ||
      cv[4] !== context.storedRecordCodec.codecVersion ||
      typeof cv[5] !== "string" || !DIGEST_PATTERN.test(cv[5]) ||
      typeof cv[6] !== "string" || !DIGEST_PATTERN.test(cv[6]) ||
      cv[7] !== context.command.resourcePhaseKey) return rejectCorrupt();
    let tombstone: AdminTombstone<K>;
    try {
      tombstone = tombstoneCodec.decode(new Uint8Array(tombstoneFrame.bytes));
    } catch {
      return rejectCorrupt();
    }
    const candidate = freezeIntent({
      commandFingerprint: context.command.commandFingerprint,
      targetRef: Object.freeze({ ...context.command.ref }),
      expectedRevision: context.command.expectedRevision,
      deleteCapability: context.command.deleteCapability,
      policy: context.command.deletePolicy,
      guard: Object.freeze({
        targetRef: Object.freeze({ ...context.command.ref }),
        guardRevision: gv[3],
        referenceCount: gv[4],
        referenceSetDigest: gv[5] as AdminMutationDigest,
      }),
      tombstone,
      storedRecordCodecId: context.storedRecordCodec.codecId,
      storedRecordCodecVersion: context.storedRecordCodec.codecVersion,
      valueDigest: cv[5] as AdminMutationDigest,
      inputFingerprint: cv[6] as AdminMutationDigest,
      resourcePhaseKey: context.command.resourcePhaseKey,
    });
    let validated: DeleteIntent<K>;
    try {
      validated = validateIntent(candidate, intentContext);
    } catch {
      return rejectCorrupt();
    }
    if (guardData.raw !== guardJson(validated.guard) || commitData.raw !== commitJson(validated)) {
      return rejectCorrupt();
    }
    return validated;
  };

  const encodeReceipt = (input: Readonly<AdminDeleteReceipt<K>>): Uint8Array => {
    const receipt = validateReceipt(input, context.command);
    return concatenate([
      textEncoder.encode(RECEIPT_PREFIX),
      frame(textEncoder.encode(receiptJson(receipt))),
    ]);
  };

  const decodeReceipt = (bytes: Uint8Array): Readonly<AdminDeleteReceipt<K>> => {
    if (!(bytes instanceof Uint8Array) || bytes.constructor !== Uint8Array) return rejectCorrupt();
    const source = new Uint8Array(bytes);
    const prefix = textEncoder.encode(RECEIPT_PREFIX);
    if (!startsWith(source, prefix)) return rejectCorrupt();
    const receiptFrame = readFrame(source, prefix.byteLength);
    if (!receiptFrame || receiptFrame.next !== source.byteLength) return rejectCorrupt();
    const data = parseJsonObject(receiptFrame.bytes, RECEIPT_JSON_KEYS, "corrupt");
    const v = data.values;
    if (v[0] !== context.command.resourceKind || v[1] !== context.command.ref.id ||
      v[2] !== context.command.ref.revision || v[3] !== context.command.resourceKind ||
      v[4] !== context.command.ref.id || v[5] !== context.command.ref.revision + 1 ||
      v[6] !== context.command.deletePolicy || !isSafeInteger(v[7]) ||
      v[8] !== context.command.commandFingerprint || v[9] !== "admin-mutation-receipt" ||
      v[10] !== context.command.ledgerId || v[11] !== 2) return rejectCorrupt();
    const receipt = freezeReceipt({
      previousRef: Object.freeze({ ...context.command.ref }),
      tombstoneRef: Object.freeze({
        kind: context.command.resourceKind,
        id: context.command.ref.id,
        revision: context.command.ref.revision + 1,
      }),
      policy: context.command.deletePolicy,
      referenceCountAtCommit: v[7],
      commandFingerprint: context.command.commandFingerprint,
      mutationReceiptRef: Object.freeze({
        kind: "admin-mutation-receipt" as const,
        id: context.command.ledgerId,
        revision: 2,
      }),
    });
    if (data.raw !== receiptJson(receipt)) return rejectCorrupt();
    return receipt;
  };

  return Object.freeze({
    codecId: `admin-delete-phase-${context.command.resourceKind}`,
    codecVersion: 1 as const,
    maxIntentBytes: 491_520,
    maxReceiptBytes: 491_520,
    encodeIntent,
    decodeIntent,
    encodeReceipt,
    decodeReceipt,
  });
}

function validateEnvelope<K extends string, T>(input: unknown, context: Readonly<{
  owner: OwnerScope;
  ownerDigest: AdminMutationDigest;
  kind: K;
  id: string;
  codec: CanonicalStoreCodec<AdminStoredRecord<K, T>>;
}>): StoredEnvelope<AdminStoredRecord<K, T>> {
  const values = readClosedDataValues(input, ENVELOPE_KEYS);
  if (!values || values[1] !== context.ownerDigest || values[2] !== context.codec.codecVersion ||
    typeof values[4] !== "string" || !DIGEST_PATTERN.test(values[4])) return rejectCorrupt();
  const ref = copyRef(values[0], context.kind, "corrupt");
  if (ref.id !== context.id) return rejectCorrupt();
  const value = values[3] as AdminStoredRecord<K, T>;
  let first: Uint8Array;
  let second: Uint8Array;
  try {
    first = new Uint8Array(context.codec.encode(value));
    second = new Uint8Array(context.codec.encode(value));
  } catch {
    return rejectContract();
  }
  if (!bytesEqual(first, second)) return rejectContract();
  if (sha256Digest(first) !== values[4]) return rejectCorrupt();
  return Object.freeze({
    ref,
    ownerDigest: context.ownerDigest,
    codecVersion: context.codec.codecVersion,
    value,
    valueDigest: values[4] as AdminMutationDigest,
  });
}

function readCurrentStoredRecord<K extends string, T>(
  record: unknown,
  kind: K,
  owner: OwnerScope,
): CurrentStoredRecord<K, T> {
  const liveValues = readClosedDataValues(record, LIVE_RECORD_KEYS);
  if (liveValues?.[0] === "live") {
    const snapshotValues = readClosedDataValues(liveValues[1], SNAPSHOT_KEYS);
    if (!snapshotValues || (snapshotValues[2] !== "active" && snapshotValues[2] !== "disabled") ||
      typeof snapshotValues[3] !== "string" || !DIGEST_PATTERN.test(snapshotValues[3])) {
      return rejectCorrupt();
    }
    const ref = copyRef(snapshotValues[0], kind, "corrupt");
    const snapshotOwner = readOwner(snapshotValues[1], "corrupt");
    if (!sameOwner(snapshotOwner, owner)) return rejectCorrupt();
    const snapshot = liveValues[1] as AdminSnapshot<K, T>;
    if (!sameRef(snapshot.ref, ref)) return rejectCorrupt();
    return Object.freeze({ recordType: "live" as const, snapshot });
  }
  const tombstoneValues = readClosedDataValues(record, TOMBSTONE_RECORD_KEYS);
  if (tombstoneValues?.[0] === "tombstone") {
    let tombstone: AdminTombstone<K>;
    try {
      const codec = createAdminTombstoneCodec(kind);
      tombstone = codec.decode(codec.encode(tombstoneValues[1] as AdminTombstone<K>));
    } catch {
      return rejectCorrupt();
    }
    return Object.freeze({ recordType: "tombstone" as const, tombstone });
  }
  return rejectCorrupt();
}

function buildCommit<K extends string, T>(context: Readonly<{
  owner: OwnerScope;
  command: CanonicalAdminDeleteCommand<K>;
  intent: DeleteIntent<K>;
  codec: CanonicalStoreCodec<AdminStoredRecord<K, T>>;
}>): StoreCommit<AdminStoredRecord<K, T>> {
  const value = createTombstoneAdminStoredRecord<K, T>(context.intent.tombstone);
  let first: Uint8Array;
  let second: Uint8Array;
  let inputFingerprint: AdminMutationDigest;
  try {
    first = new Uint8Array(context.codec.encode(value));
    second = new Uint8Array(context.codec.encode(value));
    inputFingerprint = computeAtomicCommitFingerprint({
      owner: context.owner,
      kind: context.command.resourceKind,
      id: context.command.ref.id,
      expectedRevision: context.command.expectedRevision,
      value,
      codec: context.codec,
    });
  } catch {
    return rejectCorrupt();
  }
  if (!bytesEqual(first, second) || sha256Digest(first) !== context.intent.valueDigest ||
    inputFingerprint !== context.intent.inputFingerprint) return rejectCorrupt();
  return Object.freeze({
    owner: context.owner,
    kind: context.command.resourceKind,
    id: context.command.ref.id,
    expectedRevision: context.command.expectedRevision,
    value,
    codec: context.codec,
    idempotencyKey: context.command.resourcePhaseKey,
    inputFingerprint,
  });
}

function validateStoreReceipt<K extends string>(input: unknown, context: Readonly<{
  command: CanonicalAdminDeleteCommand<K>;
  intent: DeleteIntent<K>;
}>): StoreCommitReceipt {
  const values = readClosedDataValues(input, STORE_RECEIPT_KEYS);
  if (!values || values[1] !== context.command.expectedRevision ||
    values[2] !== context.command.expectedRevision + 1 ||
    values[3] !== context.intent.inputFingerprint || values[4] !== context.intent.valueDigest) {
    return rejectCorrupt();
  }
  const ref = copyRef(values[0], context.command.resourceKind, "corrupt");
  if (ref.id !== context.command.ref.id || ref.revision !== values[2]) return rejectCorrupt();
  return Object.freeze({
    ref,
    previousRevision: values[1] as number,
    revision: values[2] as number,
    inputFingerprint: values[3] as string,
    valueDigest: values[4] as AdminMutationDigest,
  });
}

function readCommitResult<K extends string>(input: unknown): GuardedTombstoneCommitResult<K> {
  if (typeof input !== "object" || input === null) return rejectContract();
  let outcome: unknown;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, "outcome");
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return rejectContract();
    outcome = descriptor.value;
  } catch {
    return rejectContract();
  }
  if (outcome === "committed") {
    const values = readClosedDataValues(input, ["outcome", "storeReceipt", "committedGuard"]);
    if (!values) return rejectContract();
    return Object.freeze({
      outcome: "committed" as const,
      storeReceipt: values[1] as StoreCommitReceipt,
      committedGuard: values[2] as ReferenceGuardSnapshot<K>,
    });
  }
  if (outcome === "references_present") {
    const values = readClosedDataValues(input, ["outcome", "referenceCount"]);
    if (!values || !isSafeInteger(values[1], 1)) return rejectContract();
    return Object.freeze({ outcome: "references_present" as const, referenceCount: values[1] });
  }
  if (outcome === "guard_changed") {
    if (!readClosedDataValues(input, ["outcome"])) return rejectContract();
    return Object.freeze({ outcome: "guard_changed" as const });
  }
  if (outcome === "resource_conflict") {
    const values = readClosedDataValues(input, ["outcome", "currentRevision"]);
    if (!values || !isSafeInteger(values[1], 1)) return rejectContract();
    return Object.freeze({ outcome: "resource_conflict" as const, currentRevision: values[1] });
  }
  if (outcome === "target_tombstoned") {
    if (!readClosedDataValues(input, ["outcome"])) return rejectContract();
    return Object.freeze({ outcome: "target_tombstoned" as const });
  }
  return rejectContract();
}

export function createAdminDeleteService<K extends string, T>(options: Readonly<{
  owner: OwnerScope;
  resourceKind: K;
  deleteCapability: AdminDeleteCapability;
  deletePolicy: DeletePolicy;
  ledger: AdminMutationLedger;
  store: AtomicStorePort;
  storedRecordCodec: CanonicalStoreCodec<AdminStoredRecord<K, T>>;
  referenceTruth: AdminReferenceTruthAdapter<K, T>;
}>): AdminDeleteService<K> {
  const values = readClosedDataValues(options, OPTIONS_KEYS);
  if (!values || !isKind(values[1]) || !isCapability(values[2]) || !isPolicy(values[3]) ||
    typeof values[4] !== "object" || values[4] === null ||
    typeof (values[4] as AdminMutationLedger).execute !== "function" ||
    typeof values[5] !== "object" || values[5] === null ||
    typeof (values[5] as AtomicStorePort).get !== "function" ||
    typeof (values[5] as AtomicStorePort).list !== "function" ||
    typeof (values[5] as AtomicStorePort).commit !== "function" ||
    typeof values[6] !== "object" || values[6] === null ||
    typeof (values[6] as CanonicalStoreCodec<AdminStoredRecord<K, T>>).codecId !== "string" ||
    !isSafeInteger((values[6] as CanonicalStoreCodec<AdminStoredRecord<K, T>>).codecVersion, 1) ||
    typeof (values[6] as CanonicalStoreCodec<AdminStoredRecord<K, T>>).encode !== "function" ||
    typeof (values[6] as CanonicalStoreCodec<AdminStoredRecord<K, T>>).decode !== "function" ||
    typeof values[7] !== "object" || values[7] === null ||
    typeof (values[7] as AdminReferenceTruthAdapter<K, T>).inspect !== "function" ||
    typeof (values[7] as AdminReferenceTruthAdapter<K, T>).commitTombstone !== "function") {
    return rejectInput();
  }
  const owner = readOwner(values[0], "input");
  const resourceKind = values[1] as K;
  const deleteCapability = values[2];
  const deletePolicy = values[3];
  const ledger = values[4] as AdminMutationLedger;
  const store = values[5] as AtomicStorePort;
  const storedRecordCodec = values[6] as CanonicalStoreCodec<AdminStoredRecord<K, T>>;
  const referenceTruth = values[7] as AdminReferenceTruthAdapter<K, T>;
  const ownerDigest = deriveOwnerNamespaceDigest(owner);

  const deleteMethod = async (input: Readonly<{
    ref: ExactRef<K>;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<AdminDeleteReceipt<K>> => {
    const inputValues = readClosedDataValues(input, DELETE_INPUT_KEYS);
    if (!inputValues) return rejectInput();
    let command: CanonicalAdminDeleteCommand<K>;
    try {
      command = canonicalizeAdminDeleteCommand({
        owner,
        resourceKind,
        ref: inputValues[0] as ExactRef<K>,
        expectedRevision: inputValues[1] as number,
        deleteCapability,
        deletePolicy,
        idempotencyKey: inputValues[2] as string,
      });
    } catch {
      return rejectInput();
    }
    const phaseCodec = createDeletePhaseCodec({ command, owner, storedRecordCodec });
    let nonterminalFailure: AdminError | RuntimeHostError | undefined;

    try {
      return await ledger.execute<K, DeleteIntent<K>, AdminDeleteReceipt<K>>({
        command,
        phaseCodec,
        prepare: async () => {
          if (command.deleteCapability === "disabled") {
            return Object.freeze({
              outcome: "rejected" as const,
              error: createAdminError({ code: "DELETE_NOT_ALLOWED" }),
            });
          }
          let rawEnvelope: StoredEnvelope<AdminStoredRecord<K, T>> | null;
          try {
            rawEnvelope = await store.get({
              owner,
              kind: resourceKind,
              id: command.ref.id,
              codec: storedRecordCodec,
            });
          } catch (error) {
            nonterminalFailure = normalizeResourceGetError(error);
            throw nonterminalFailure;
          }
          if (rawEnvelope === null) {
            return Object.freeze({
              outcome: "rejected" as const,
              error: createAdminError({ code: "RESOURCE_NOT_FOUND" }),
            });
          }
          let envelope: StoredEnvelope<AdminStoredRecord<K, T>>;
          try {
            envelope = validateEnvelope(rawEnvelope, {
              owner,
              ownerDigest,
              kind: resourceKind,
              id: command.ref.id,
              codec: storedRecordCodec,
            });
          } catch (error) {
            nonterminalFailure = projectRuntimeHostError(error) ??
              createAdminError({ code: "CONTRACT_MISMATCH" });
            throw nonterminalFailure;
          }
          let current: CurrentStoredRecord<K, T>;
          try {
            current = readCurrentStoredRecord(envelope.value, resourceKind, owner);
          } catch (error) {
            nonterminalFailure = projectRuntimeHostError(error) ??
              createAdminError({ code: "CONTRACT_MISMATCH" });
            throw nonterminalFailure;
          }
          if (current.recordType === "tombstone") {
            if (envelope.ref.kind !== current.tombstone.ref.kind ||
              envelope.ref.id !== current.tombstone.ref.id ||
              envelope.ref.revision !== current.tombstone.ref.revision) {
              nonterminalFailure = createRuntimeHostError("STORAGE_CORRUPT");
              throw nonterminalFailure;
            }
            return Object.freeze({
              outcome: "rejected" as const,
              error: createAdminError({ code: "RESOURCE_TOMBSTONED" }),
            });
          }
          const snapshot = current.snapshot;
          if (envelope.ref.kind !== snapshot.ref.kind ||
            envelope.ref.id !== snapshot.ref.id ||
            envelope.ref.revision !== snapshot.ref.revision) {
            nonterminalFailure = createRuntimeHostError("STORAGE_CORRUPT");
            throw nonterminalFailure;
          }
          if (snapshot.ref.id !== command.ref.id || snapshot.ref.kind !== resourceKind) {
            return Object.freeze({
              outcome: "rejected" as const,
              error: createAdminError({ code: "RESOURCE_NOT_FOUND" }),
            });
          }
          if (snapshot.ref.revision !== command.expectedRevision ||
            envelope.ref.revision !== command.expectedRevision) {
            return Object.freeze({
              outcome: "rejected" as const,
              error: createAdminError({
                code: "REVISION_CONFLICT",
                currentRevision: snapshot.ref.revision,
              }),
            });
          }
          if (snapshot.ref.revision === 2_147_483_647) {
            nonterminalFailure = createAdminError({ code: "CONTRACT_MISMATCH" });
            throw nonterminalFailure;
          }

          let rawGuard: ReferenceGuardSnapshot<K>;
          try {
            rawGuard = await referenceTruth.inspect({
              targetRef: Object.freeze({ ...command.ref }),
              commandFingerprint: command.commandFingerprint,
            });
          } catch (error) {
            nonterminalFailure = projectRuntimeHostError(error) ??
              createAdminError({ code: "CONTRACT_MISMATCH" });
            throw nonterminalFailure;
          }
          let verdict;
          try {
            verdict = evaluateDeletePolicy({ policy: command.deletePolicy, guard: rawGuard });
          } catch {
            nonterminalFailure = createAdminError({ code: "CONTRACT_MISMATCH" });
            throw nonterminalFailure;
          }
          if (!sameRef(verdict.guard.targetRef, command.ref)) {
            nonterminalFailure = createAdminError({ code: "CONTRACT_MISMATCH" });
            throw nonterminalFailure;
          }
          if (verdict.outcome === "deny_in_use") {
            return Object.freeze({ outcome: "rejected" as const, error: verdict.error });
          }
          const mutationReceiptRef = Object.freeze({
            kind: "admin-mutation-receipt" as const,
            id: command.ledgerId,
            revision: 2,
          });
          let tombstone: AdminTombstone<K>;
          try {
            tombstone = createAdminTombstone({
              previous: snapshot as AdminSnapshot<K, unknown>,
              policy: command.deletePolicy,
              guard: verdict.guard,
              commandFingerprint: command.commandFingerprint,
              mutationReceiptRef,
            });
          } catch {
            nonterminalFailure = createAdminError({ code: "CONTRACT_MISMATCH" });
            throw nonterminalFailure;
          }
          const storedRecord = createTombstoneAdminStoredRecord<K, T>(tombstone);
          let first: Uint8Array;
          let second: Uint8Array;
          let inputFingerprint: AdminMutationDigest;
          try {
            first = new Uint8Array(storedRecordCodec.encode(storedRecord));
            second = new Uint8Array(storedRecordCodec.encode(storedRecord));
            inputFingerprint = computeAtomicCommitFingerprint({
              owner,
              kind: resourceKind,
              id: command.ref.id,
              expectedRevision: command.expectedRevision,
              value: storedRecord,
              codec: storedRecordCodec,
            });
          } catch {
            nonterminalFailure = createAdminError({ code: "CONTRACT_MISMATCH" });
            throw nonterminalFailure;
          }
          if (!bytesEqual(first, second)) {
            nonterminalFailure = createAdminError({ code: "CONTRACT_MISMATCH" });
            throw nonterminalFailure;
          }
          return Object.freeze({
            outcome: "prepared" as const,
            intent: freezeIntent({
              commandFingerprint: command.commandFingerprint,
              targetRef: command.ref,
              expectedRevision: command.expectedRevision,
              deleteCapability: command.deleteCapability,
              policy: command.deletePolicy,
              guard: verdict.guard,
              tombstone,
              storedRecordCodecId: storedRecordCodec.codecId,
              storedRecordCodecVersion: storedRecordCodec.codecVersion,
              valueDigest: sha256Digest(first),
              inputFingerprint,
              resourcePhaseKey: command.resourcePhaseKey,
            }),
          });
        },
        apply: async (rawIntent) => {
          let intent: DeleteIntent<K>;
          try {
            intent = validateIntent(rawIntent, {
              command,
              storedRecordCodec,
              tombstoneCodec: createAdminTombstoneCodec(resourceKind),
              owner,
            });
          } catch {
            throw createRuntimeHostError("STORAGE_CORRUPT");
          }
          const commit = buildCommit({ owner, command, intent, codec: storedRecordCodec });
          let rawResult: GuardedTombstoneCommitResult<K>;
          try {
            rawResult = await referenceTruth.commitTombstone({
              policy: command.deletePolicy,
              prepared: intent.guard,
              commit,
            });
          } catch (error) {
            const runtime = projectRuntimeHostError(error);
            if (runtime) throw runtime;
            return rejectContract();
          }
          const result = readCommitResult<K>(rawResult);
          if (result.outcome === "references_present") {
            if (command.deletePolicy !== "deny_while_referenced") return rejectContract();
            return Object.freeze({
              outcome: "rejected" as const,
              error: createAdminError({ code: "RESOURCE_IN_USE" }),
            });
          }
          if (result.outcome === "guard_changed") {
            return Object.freeze({
              outcome: "rejected" as const,
              error: createAdminError({ code: "REVISION_CONFLICT" }),
            });
          }
          if (result.outcome === "resource_conflict") {
            if (result.currentRevision <= command.expectedRevision) return rejectContract();
            return Object.freeze({
              outcome: "rejected" as const,
              error: createAdminError({
                code: "REVISION_CONFLICT",
                currentRevision: result.currentRevision,
              }),
            });
          }
          if (result.outcome === "target_tombstoned") {
            return Object.freeze({
              outcome: "rejected" as const,
              error: createAdminError({ code: "RESOURCE_TOMBSTONED" }),
            });
          }
          const committedGuard = copyGuard(
            result.committedGuard,
            resourceKind,
            command.deletePolicy,
          );
          if (!sameRef(committedGuard.targetRef, intent.guard.targetRef) ||
            committedGuard.guardRevision !== intent.guard.guardRevision ||
            committedGuard.referenceCount !== intent.guard.referenceCount ||
            committedGuard.referenceSetDigest !== intent.guard.referenceSetDigest) return rejectCorrupt();
          validateStoreReceipt(result.storeReceipt, { command, intent });
          return Object.freeze({
            outcome: "committed" as const,
            receipt: freezeReceipt({
              previousRef: intent.tombstone.previousRef,
              tombstoneRef: intent.tombstone.ref,
              policy: intent.policy,
              referenceCountAtCommit: intent.guard.referenceCount,
              commandFingerprint: intent.commandFingerprint,
              mutationReceiptRef: intent.tombstone.mutationReceiptRef,
            }),
          });
        },
      });
    } catch (error) {
      if (nonterminalFailure !== undefined) throw nonterminalFailure;
      throw error;
    }
  };

  return Object.freeze({ delete: deleteMethod });
}
