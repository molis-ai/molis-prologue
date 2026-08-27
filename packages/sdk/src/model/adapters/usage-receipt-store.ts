import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../kernel/identity.js";
import { computeAtomicCommitFingerprint } from "../../kernel/atomic-commit-fingerprint.js";
import {
  type AtomicStorePort,
  type CanonicalStoreCodec,
  type StoreGet,
  type StoredEnvelope,
} from "../../kernel/store.js";
import { sha256Digest } from "../../kernel/sha256.js";
import {
  createUsageDomainError,
  decodeUsageCostStoredRecordV1,
  encodeUsageCostStoredRecordV1,
  validateUsageReceiptV2,
  type UsageCostStoredRecordV1,
  type UsageDomainError,
  type UsageReceiptV2,
} from "../core/domain/usage.js";
import {
  type UsageReceiptInspectResultV2,
  type UsageReceiptRepositoryV2,
} from "../core/ports/usage-repository.js";

export const USAGE_RECEIPT_STORE_KIND = "model.usage-receipt";
export const USAGE_RECEIPT_CODEC_ID = "prologue.model.usage-receipt";
export const USAGE_RECEIPT_CODEC_VERSION = 2;

export type BindUsageReceiptStoreInputV2 = Readonly<{
  readonly schemaVersion: 1;
  readonly store: Readonly<{
    readonly get: AtomicStorePort["get"];
    readonly commit: AtomicStorePort["commit"];
  }>;
  readonly owner: OwnerScope;
}>;

export type UsageReceiptStoredRecordV2 = Readonly<{
  readonly schemaVersion: 2;
  readonly ref: unknown;
  readonly operationRef: unknown;
  readonly attemptRef: unknown;
  readonly terminalFingerprint: unknown;
  readonly resolutionReceiptDigest: unknown;
  readonly frozenBundleRef: unknown;
  readonly frozenBundleReceiptDigest: unknown;
  readonly modelRef: unknown;
  readonly modelFingerprint: unknown;
  readonly providerId: unknown;
  readonly adapterRef: unknown;
  readonly adapterDescriptorDigest: unknown;
  readonly tokenUsage: unknown;
  readonly pricing?: unknown;
  readonly cost: UsageCostStoredRecordV1;
  readonly recordedAtMs: unknown;
  readonly recordedMonotonicMs: unknown;
  readonly clockFingerprint: unknown;
  readonly receiptDigest: unknown;
}>;

type CapturedStore = Readonly<{
  readonly receiver: Readonly<object>;
  readonly get: AtomicStorePort["get"];
  readonly commit: AtomicStorePort["commit"];
}>;

const BIND_KEYS = Object.freeze(["schemaVersion", "store", "owner"] as const);
const PERSIST_KEYS = Object.freeze(["schemaVersion", "receipt", "idempotencyKey"] as const);
const READ_KEYS = Object.freeze(["schemaVersion", "ref"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const STORED_KEYS = Object.freeze([
  "schemaVersion", "ref", "operationRef", "attemptRef", "terminalFingerprint",
  "resolutionReceiptDigest", "frozenBundleRef", "frozenBundleReceiptDigest", "modelRef",
  "modelFingerprint", "providerId", "adapterRef", "adapterDescriptorDigest", "tokenUsage",
  "pricing", "cost", "recordedAtMs", "recordedMonotonicMs", "clockFingerprint", "receiptDigest",
] as const);
const STORED_REQUIRED_KEYS = Object.freeze(STORED_KEYS.filter((key) => key !== "pricing"));
const ENVELOPE_KEYS = Object.freeze(["ref", "ownerDigest", "codecVersion", "value", "valueDigest"] as const);
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

function invalid(): never { throw createUsageDomainError("MODEL_INPUT_INVALID"); }
function corrupt(): never { throw createUsageDomainError("STORAGE_CORRUPT"); }
function unavailable(): never { throw createUsageDomainError("USAGE_UNAVAILABLE"); }
function conflict(): never { throw createUsageDomainError("IDEMPOTENCY_CONFLICT"); }

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" && typeof descriptor.set !== "function";
}

function readClosed(
  input: unknown,
  allowed: readonly string[],
  required: readonly string[] = allowed,
  fail: () => never = invalid,
): ReadonlyMap<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return fail();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return fail();
    const allow = new Set(allowed);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return fail();
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (descriptor === undefined || !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true || descriptor.value === undefined) return fail();
      values.set(key, descriptor.value);
    }
    for (const key of required) if (!values.has(key)) return fail();
    return values;
  } catch { return fail(); }
}

function readCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  try {
    const descriptor = Reflect.getOwnPropertyDescriptor(error, "code");
    return descriptor && isDataDescriptor(descriptor) && typeof descriptor.value === "string"
      ? descriptor.value : undefined;
  } catch { return undefined; }
}

function isUsageError(error: unknown, code: UsageDomainError["code"]): boolean {
  return readCode(error) === code;
}

function copyOwner(input: unknown): OwnerScope {
  const values = readClosed(input, ["appId", "ownerSubjectId"]);
  const appId = values.get("appId");
  const ownerSubjectId = values.get("ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") return invalid();
  const owner = Object.freeze({ appId, ownerSubjectId });
  try { deriveOwnerNamespaceDigest(owner); } catch { return invalid(); }
  return owner;
}

function captureStore(input: unknown): CapturedStore {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const getDescriptor = Reflect.getOwnPropertyDescriptor(input, "get");
    const commitDescriptor = Reflect.getOwnPropertyDescriptor(input, "commit");
    if (getDescriptor === undefined || commitDescriptor === undefined ||
      !isDataDescriptor(getDescriptor) || !isDataDescriptor(commitDescriptor) ||
      getDescriptor.enumerable !== true || commitDescriptor.enumerable !== true ||
      typeof getDescriptor.value !== "function" || typeof commitDescriptor.value !== "function") return invalid();
    return Object.freeze({
      receiver: input,
      get: getDescriptor.value as AtomicStorePort["get"],
      commit: commitDescriptor.value as AtomicStorePort["commit"],
    });
  } catch { return invalid(); }
}

function copyUsageRef(input: unknown, fail: () => never): ExactRef<"usage-receipt"> {
  const values = readClosed(input, REF_KEYS, REF_KEYS, fail);
  const id = values.get("id");
  if (values.get("kind") !== "usage-receipt" || typeof id !== "string" ||
    id.length < 1 || values.get("revision") !== 1) return fail();
  return Object.freeze({ kind: "usage-receipt" as const, id, revision: 1 as const });
}

function copyEnvelopeRef(input: unknown, requestedId: string): ExactRef<typeof USAGE_RECEIPT_STORE_KIND> {
  const values = readClosed(input, REF_KEYS, REF_KEYS, corrupt);
  if (values.get("kind") !== USAGE_RECEIPT_STORE_KIND || values.get("id") !== requestedId ||
    values.get("revision") !== 1) return corrupt();
  return Object.freeze({ kind: USAGE_RECEIPT_STORE_KIND, id: requestedId, revision: 1 as const });
}

function copyIdempotencyKey(input: unknown): string {
  if (typeof input !== "string" || input.includes("\0")) return invalid();
  const byteLength = TEXT_ENCODER.encode(input).byteLength;
  if (byteLength < 1 || byteLength > 256) return invalid();
  return input;
}

function copyStoredRecord(input: unknown, fail: () => never): UsageReceiptStoredRecordV2 {
  const values = readClosed(input, STORED_KEYS, STORED_REQUIRED_KEYS, fail);
  if (values.get("schemaVersion") !== 2) return fail();
  return Object.freeze({
    schemaVersion: 2 as const,
    ref: values.get("ref"), operationRef: values.get("operationRef"),
    attemptRef: values.get("attemptRef"), terminalFingerprint: values.get("terminalFingerprint"),
    resolutionReceiptDigest: values.get("resolutionReceiptDigest"),
    frozenBundleRef: values.get("frozenBundleRef"),
    frozenBundleReceiptDigest: values.get("frozenBundleReceiptDigest"),
    modelRef: values.get("modelRef"), modelFingerprint: values.get("modelFingerprint"),
    providerId: values.get("providerId"), adapterRef: values.get("adapterRef"),
    adapterDescriptorDigest: values.get("adapterDescriptorDigest"), tokenUsage: values.get("tokenUsage"),
    ...(values.has("pricing") ? { pricing: values.get("pricing") } : {}),
    cost: values.get("cost") as UsageCostStoredRecordV1,
    recordedAtMs: values.get("recordedAtMs"), recordedMonotonicMs: values.get("recordedMonotonicMs"),
    clockFingerprint: values.get("clockFingerprint"), receiptDigest: values.get("receiptDigest"),
  });
}

function toStored(input: unknown): UsageReceiptStoredRecordV2 {
  const receipt = validateUsageReceiptV2(input);
  return Object.freeze({
    schemaVersion: 2 as const,
    ref: receipt.ref, operationRef: receipt.operationRef, attemptRef: receipt.attemptRef,
    terminalFingerprint: receipt.terminalFingerprint,
    resolutionReceiptDigest: receipt.resolutionReceiptDigest,
    frozenBundleRef: receipt.frozenBundleRef,
    frozenBundleReceiptDigest: receipt.frozenBundleReceiptDigest,
    modelRef: receipt.modelRef, modelFingerprint: receipt.modelFingerprint,
    providerId: receipt.providerId, adapterRef: receipt.adapterRef,
    adapterDescriptorDigest: receipt.adapterDescriptorDigest, tokenUsage: receipt.tokenUsage,
    ...(receipt.pricing === undefined ? {} : { pricing: receipt.pricing }),
    cost: encodeUsageCostStoredRecordV1(receipt.cost),
    recordedAtMs: receipt.recordedAtMs, recordedMonotonicMs: receipt.recordedMonotonicMs,
    clockFingerprint: receipt.clockFingerprint, receiptDigest: receipt.receiptDigest,
  });
}

function toDomain(stored: UsageReceiptStoredRecordV2): UsageReceiptV2 {
  try {
    return validateUsageReceiptV2(Object.freeze({
      schemaVersion: 2 as const,
      ref: stored.ref, operationRef: stored.operationRef, attemptRef: stored.attemptRef,
      terminalFingerprint: stored.terminalFingerprint,
      resolutionReceiptDigest: stored.resolutionReceiptDigest,
      frozenBundleRef: stored.frozenBundleRef,
      frozenBundleReceiptDigest: stored.frozenBundleReceiptDigest,
      modelRef: stored.modelRef, modelFingerprint: stored.modelFingerprint,
      providerId: stored.providerId, adapterRef: stored.adapterRef,
      adapterDescriptorDigest: stored.adapterDescriptorDigest, tokenUsage: stored.tokenUsage,
      ...(Object.prototype.hasOwnProperty.call(stored, "pricing") ? { pricing: stored.pricing } : {}),
      cost: decodeUsageCostStoredRecordV1(stored.cost),
      recordedAtMs: stored.recordedAtMs, recordedMonotonicMs: stored.recordedMonotonicMs,
      clockFingerprint: stored.clockFingerprint, receiptDigest: stored.receiptDigest,
    }));
  } catch { return corrupt(); }
}

function envelopeValue(
  input: unknown,
  ownerDigest: string,
  requestedId: string,
): UsageReceiptStoredRecordV2 {
  try {
    const values = readClosed(input, ENVELOPE_KEYS, ENVELOPE_KEYS, corrupt);
    const ref = copyEnvelopeRef(values.get("ref"), requestedId);
    const valueDigest = values.get("valueDigest");
    if (ref.id !== requestedId || values.get("ownerDigest") !== ownerDigest ||
      values.get("codecVersion") !== USAGE_RECEIPT_CODEC_VERSION ||
      typeof valueDigest !== "string" || !/^sha256:[0-9a-f]{64}$/.test(valueDigest)) return corrupt();
    const stored = copyStoredRecord(values.get("value"), corrupt);
    const receipt = toDomain(stored);
    if (receipt.ref.id !== requestedId) return corrupt();
    const canonical = toStored(receipt);
    if (sha256Digest(USAGE_RECEIPT_STORE_CODEC_V2.encode(canonical)) !== valueDigest) return corrupt();
    return canonical;
  } catch (error) {
    if (isUsageError(error, "STORAGE_CORRUPT")) throw error;
    return corrupt();
  }
}

export const USAGE_RECEIPT_STORE_CODEC_V2: CanonicalStoreCodec<UsageReceiptStoredRecordV2> = Object.freeze({
  codecId: USAGE_RECEIPT_CODEC_ID,
  codecVersion: USAGE_RECEIPT_CODEC_VERSION,
  encode(value: Readonly<UsageReceiptStoredRecordV2>): Uint8Array {
    return TEXT_ENCODER.encode(JSON.stringify(copyStoredRecord(value, invalid)));
  },
  decode(bytes: Uint8Array): Readonly<UsageReceiptStoredRecordV2> {
    try { return copyStoredRecord(JSON.parse(TEXT_DECODER.decode(bytes)), corrupt); }
    catch (error) {
      if (isUsageError(error, "STORAGE_CORRUPT")) throw error;
      return corrupt();
    }
  },
});

async function loadRow(
  store: CapturedStore,
  owner: OwnerScope,
  ownerDigest: string,
  id: string,
): Promise<UsageReceiptStoredRecordV2 | null> {
  let row: StoredEnvelope<UsageReceiptStoredRecordV2> | null;
  const input: StoreGet<UsageReceiptStoredRecordV2> = Object.freeze({
    owner, kind: USAGE_RECEIPT_STORE_KIND, id, codec: USAGE_RECEIPT_STORE_CODEC_V2,
  });
  try {
    row = await store.get.call(store.receiver, input) as StoredEnvelope<UsageReceiptStoredRecordV2> | null;
  }
  catch (error) {
    if (readCode(error) === "STORAGE_CORRUPT") return corrupt();
    if (readCode(error) === "MODEL_INPUT_INVALID") return invalid();
    return unavailable();
  }
  return row === null ? null : envelopeValue(row, ownerDigest, id);
}

function replayOrConflict(existing: UsageReceiptStoredRecordV2, digest: string): UsageReceiptV2 {
  const receipt = toDomain(existing);
  return receipt.receiptDigest === digest ? receipt : conflict();
}

export function bindUsageReceiptStoreV2(input: unknown): UsageReceiptRepositoryV2 {
  const values = readClosed(input, BIND_KEYS);
  if (values.get("schemaVersion") !== 1) return invalid();
  const store = captureStore(values.get("store"));
  const owner = copyOwner(values.get("owner"));
  const ownerDigest = deriveOwnerNamespaceDigest(owner);

  const persist = async (raw: unknown): Promise<UsageReceiptV2> => {
    const command = readClosed(raw, PERSIST_KEYS);
    if (command.get("schemaVersion") !== 1) return invalid();
    const idempotencyKey = copyIdempotencyKey(command.get("idempotencyKey"));
    const stored = toStored(command.get("receipt"));
    const ref = copyUsageRef(stored.ref, invalid);
    const existing = await loadRow(store, owner, ownerDigest, ref.id);
    if (existing !== null) return replayOrConflict(existing, stored.receiptDigest as string);
    const commitBase = Object.freeze({
      owner, kind: USAGE_RECEIPT_STORE_KIND, id: ref.id, expectedRevision: 0,
      value: stored, codec: USAGE_RECEIPT_STORE_CODEC_V2,
    });
    try {
      await store.commit.call(store.receiver, Object.freeze({
        ...commitBase, idempotencyKey,
        inputFingerprint: computeAtomicCommitFingerprint(commitBase),
      }));
    } catch { return unavailable(); }
    return toDomain(stored);
  };

  const inspect = async (raw: unknown): Promise<UsageReceiptInspectResultV2> => {
    const command = readClosed(raw, READ_KEYS);
    if (command.get("schemaVersion") !== 1) return invalid();
    const ref = copyUsageRef(command.get("ref"), invalid);
    const stored = await loadRow(store, owner, ownerDigest, ref.id);
    return stored === null
      ? Object.freeze({ state: "absent" as const })
      : Object.freeze({ state: "present" as const, receipt: toDomain(stored) });
  };

  const get = async (raw: unknown): Promise<UsageReceiptV2> => {
    const result = await inspect(raw);
    return result.state === "present" ? result.receipt : unavailable();
  };
  return Object.freeze({ persist, get, inspect });
}
