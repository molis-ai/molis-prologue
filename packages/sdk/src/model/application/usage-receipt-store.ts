import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../kernel/identity.js";
import type {
  CanonicalStoreCodec,
  StoredEnvelope,
} from "../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../kernel/store.js";
import {
  createUsageDomainError,
  decodeUsageCostStoredRecordV1,
  encodeUsageCostStoredRecordV1,
  type UsageCostStoredRecordV1,
  type UsageDomainError,
  type UsageReceiptV1,
} from "../domain/usage.js";
import {
  USAGE_RECEIPT_CODEC_ID,
  USAGE_RECEIPT_CODEC_VERSION,
  USAGE_RECEIPT_STORE_KIND,
  type UsageReceiptRepository,
} from "../ports/usage-repository.js";

type UsageReceiptStoredRecordV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"usage-receipt">;
  readonly operationRef: unknown;
  readonly attemptRef: unknown;
  readonly terminalFingerprint: unknown;
  readonly resolutionRef: unknown;
  readonly resolutionReceiptDigest: unknown;
  readonly modelRef: unknown;
  readonly modelFingerprint: unknown;
  readonly providerId: unknown;
  readonly tokenUsage: unknown;
  readonly cost: UsageCostStoredRecordV1;
  readonly recordedAtMs: unknown;
  readonly clockFingerprint: unknown;
  readonly receiptDigest: unknown;
}>;

type CapturedStore = Readonly<{
  readonly get: (input: Readonly<{
    readonly owner: OwnerScope;
    readonly kind: typeof USAGE_RECEIPT_STORE_KIND;
    readonly id: string;
    readonly codec: CanonicalStoreCodec<UsageReceiptStoredRecordV1>;
  }>) => Promise<StoredEnvelope<UsageReceiptStoredRecordV1> | null>;
  readonly commit: (input: Readonly<{
    readonly owner: OwnerScope;
    readonly kind: typeof USAGE_RECEIPT_STORE_KIND;
    readonly id: string;
    readonly expectedRevision: number;
    readonly value: UsageReceiptStoredRecordV1;
    readonly codec: CanonicalStoreCodec<UsageReceiptStoredRecordV1>;
    readonly idempotencyKey: string;
    readonly inputFingerprint: `sha256:${string}`;
  }>) => Promise<unknown>;
}>;

const BIND_KEYS = Object.freeze(["schemaVersion", "store", "owner"] as const);
const PERSIST_KEYS = Object.freeze(["schemaVersion", "receipt", "idempotencyKey"] as const);
const GET_KEYS = Object.freeze(["schemaVersion", "ref"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const RECEIPT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "operationRef",
  "attemptRef",
  "terminalFingerprint",
  "resolutionRef",
  "resolutionReceiptDigest",
  "modelRef",
  "modelFingerprint",
  "providerId",
  "tokenUsage",
  "cost",
  "recordedAtMs",
  "clockFingerprint",
  "receiptDigest",
] as const);
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

function invalid(): never {
  throw createUsageDomainError();
}

function corrupt(): never {
  throw createUsageDomainError("STORAGE_CORRUPT");
}

function throwCoded(code: "IDEMPOTENCY_CONFLICT" | "USAGE_UNAVAILABLE"): never {
  const retry = code === "USAGE_UNAVAILABLE" ? "same_operation" : "never";
  const recovery = code === "USAGE_UNAVAILABLE" ? "reconcile" : "fix_input";
  const error = new Error(code) as Error & {
    readonly name: "ModelDomainError";
    readonly code: typeof code;
    readonly retry: string;
    readonly recovery: string;
  };
  Object.defineProperties(error, {
    name: { configurable: false, enumerable: true, value: "ModelDomainError", writable: false },
    message: { configurable: false, enumerable: false, value: code, writable: false },
    stack: { configurable: false, enumerable: false, value: undefined, writable: false },
    code: { configurable: false, enumerable: true, value: code, writable: false },
    retry: { configurable: false, enumerable: true, value: retry, writable: false },
    recovery: { configurable: false, enumerable: true, value: recovery, writable: false },
  });
  throw Object.freeze(error);
}

function unavailable(): never {
  throwCoded("USAGE_UNAVAILABLE");
}

function conflict(): never {
  throwCoded("IDEMPOTENCY_CONFLICT");
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true ||
        descriptor.value === undefined
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of allow) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  try {
    const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
    return typeof code === "string" ? code : undefined;
  } catch {
    return undefined;
  }
}

function isUsageDomainError(error: unknown, code: UsageDomainError["code"]): error is UsageDomainError {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as UsageDomainError).name === "ModelDomainError" &&
    (error as UsageDomainError).code === code
  );
}

function rethrowDomain(error: unknown): never {
  if (isUsageDomainError(error, "MODEL_INPUT_INVALID") || isUsageDomainError(error, "STORAGE_CORRUPT")) {
    throw error;
  }
  unavailable();
}

function copyOwner(value: unknown): OwnerScope {
  const values = readClosed(value, ["appId", "ownerSubjectId"]);
  if (!values) return invalid();
  const appId = values.get("appId");
  const ownerSubjectId = values.get("ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") return invalid();
  const owner = Object.freeze({ appId, ownerSubjectId });
  try {
    deriveOwnerNamespaceDigest(owner);
  } catch {
    return invalid();
  }
  return owner;
}

function copyUsageRef(value: unknown, fail: () => never): ExactRef<"usage-receipt"> {
  const values = readClosed(value, REF_KEYS);
  if (!values) return fail();
  if (values.get("kind") !== "usage-receipt") return fail();
  if (values.get("revision") !== 1) return fail();
  const id = values.get("id");
  if (typeof id !== "string" || id.length < 1) return fail();
  return Object.freeze({
    kind: "usage-receipt" as const,
    id,
    revision: 1 as const,
  });
}

function readIdempotencyKey(value: unknown): string {
  if (typeof value !== "string" || value.includes("\0")) return invalid();
  const bytes = TEXT_ENCODER.encode(value);
  if (bytes.byteLength < 1 || bytes.byteLength > 256) return invalid();
  return value;
}

function captureStore(value: unknown): CapturedStore | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const getDescriptor = Object.getOwnPropertyDescriptor(value, "get");
    const commitDescriptor = Object.getOwnPropertyDescriptor(value, "commit");
    if (
      getDescriptor === undefined ||
      commitDescriptor === undefined ||
      !isDataDescriptor(getDescriptor) ||
      !isDataDescriptor(commitDescriptor) ||
      getDescriptor.enumerable !== true ||
      commitDescriptor.enumerable !== true ||
      typeof getDescriptor.value !== "function" ||
      typeof commitDescriptor.value !== "function"
    ) {
      return undefined;
    }
    return Object.freeze({
      get: Function.prototype.bind.call(getDescriptor.value, value) as CapturedStore["get"],
      commit: Function.prototype.bind.call(commitDescriptor.value, value) as CapturedStore["commit"],
    });
  } catch {
    return undefined;
  }
}

function copyStoredRecord(
  input: unknown,
  fail: () => never,
): UsageReceiptStoredRecordV1 {
  const values = readClosed(input, RECEIPT_KEYS);
  if (!values) return fail();
  if (values.get("schemaVersion") !== 1) return fail();
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: copyUsageRef(values.get("ref"), fail),
    operationRef: values.get("operationRef"),
    attemptRef: values.get("attemptRef"),
    terminalFingerprint: values.get("terminalFingerprint"),
    resolutionRef: values.get("resolutionRef"),
    resolutionReceiptDigest: values.get("resolutionReceiptDigest"),
    modelRef: values.get("modelRef"),
    modelFingerprint: values.get("modelFingerprint"),
    providerId: values.get("providerId"),
    tokenUsage: values.get("tokenUsage"),
    cost: values.get("cost") as UsageCostStoredRecordV1,
    recordedAtMs: values.get("recordedAtMs"),
    clockFingerprint: values.get("clockFingerprint"),
    receiptDigest: values.get("receiptDigest"),
  });
}

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  Object.freeze(value);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key === "string") {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function toDomain(stored: UsageReceiptStoredRecordV1): UsageReceiptV1 {
  const cost = decodeUsageCostStoredRecordV1(stored.cost);
  return deepFreeze(Object.freeze({
    schemaVersion: 1 as const,
    ref: copyUsageRef(stored.ref, corrupt),
    operationRef: stored.operationRef,
    attemptRef: stored.attemptRef,
    terminalFingerprint: stored.terminalFingerprint,
    resolutionRef: stored.resolutionRef,
    resolutionReceiptDigest: stored.resolutionReceiptDigest,
    modelRef: stored.modelRef,
    modelFingerprint: stored.modelFingerprint,
    providerId: stored.providerId,
    tokenUsage: stored.tokenUsage,
    cost,
    recordedAtMs: stored.recordedAtMs,
    clockFingerprint: stored.clockFingerprint,
    receiptDigest: stored.receiptDigest,
  })) as UsageReceiptV1;
}

function envelopeValue(row: unknown): UsageReceiptStoredRecordV1 {
  if (typeof row !== "object" || row === null || Array.isArray(row)) return corrupt();
  try {
    const descriptor = Object.getOwnPropertyDescriptor(row, "value");
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true
    ) {
      return corrupt();
    }
    return copyStoredRecord(descriptor.value, corrupt);
  } catch (error) {
    if (isUsageDomainError(error, "STORAGE_CORRUPT")) throw error;
    return corrupt();
  }
}

function sameDigest(left: unknown, right: unknown): boolean {
  return typeof left === "string" && typeof right === "string" && left === right;
}

const USAGE_RECEIPT_STORE_CODEC: CanonicalStoreCodec<UsageReceiptStoredRecordV1> = Object.freeze({
  codecId: USAGE_RECEIPT_CODEC_ID,
  codecVersion: USAGE_RECEIPT_CODEC_VERSION,
  encode(value: Readonly<UsageReceiptStoredRecordV1>): Uint8Array {
    const stored = copyStoredRecord(value, invalid);
    return TEXT_ENCODER.encode(JSON.stringify(stored));
  },
  decode(bytes: Uint8Array): Readonly<UsageReceiptStoredRecordV1> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(TEXT_DECODER.decode(bytes));
    } catch {
      return corrupt();
    }
    return copyStoredRecord(parsed, corrupt);
  },
});

async function loadRow(
  captured: CapturedStore,
  owner: OwnerScope,
  id: string,
): Promise<UsageReceiptStoredRecordV1 | null> {
  let row: unknown;
  try {
    row = await captured.get(Object.freeze({
      owner,
      kind: USAGE_RECEIPT_STORE_KIND,
      id,
      codec: USAGE_RECEIPT_STORE_CODEC,
    }));
  } catch (error) {
    if (isUsageDomainError(error, "STORAGE_CORRUPT") || isUsageDomainError(error, "MODEL_INPUT_INVALID")) {
      throw error;
    }
    unavailable();
  }
  if (row === null) return null;
  return envelopeValue(row);
}

function replayOrConflict(
  existing: UsageReceiptStoredRecordV1,
  incomingDigest: unknown,
): UsageReceiptV1 {
  const live = toDomain(existing);
  if (sameDigest(existing.receiptDigest, incomingDigest)) {
    return live;
  }
  return conflict();
}

export function bindUsageReceiptStoreV1(input: unknown): UsageReceiptRepository {
  const root = readClosed(input, BIND_KEYS);
  if (!root) return invalid();
  if (root.get("schemaVersion") !== 1) return invalid();
  const owner = copyOwner(root.get("owner"));
  const captured = captureStore(root.get("store"));
  if (!captured) return invalid();

  const persist = async (raw: unknown): Promise<UsageReceiptV1> => {
    const closed = readClosed(raw, PERSIST_KEYS);
    if (!closed) return invalid();
    if (closed.get("schemaVersion") !== 1) return invalid();
    const idempotencyKey = readIdempotencyKey(closed.get("idempotencyKey"));
    const receiptValues = readClosed(closed.get("receipt"), RECEIPT_KEYS);
    if (!receiptValues || receiptValues.get("schemaVersion") !== 1) return invalid();
    const ref = copyUsageRef(receiptValues.get("ref"), invalid);
    let encodedCost: UsageCostStoredRecordV1;
    try {
      encodedCost = encodeUsageCostStoredRecordV1(receiptValues.get("cost"));
    } catch (error) {
      if (isUsageDomainError(error, "MODEL_INPUT_INVALID")) throw error;
      return invalid();
    }
    const stored = Object.freeze({
      schemaVersion: 1 as const,
      ref,
      operationRef: receiptValues.get("operationRef"),
      attemptRef: receiptValues.get("attemptRef"),
      terminalFingerprint: receiptValues.get("terminalFingerprint"),
      resolutionRef: receiptValues.get("resolutionRef"),
      resolutionReceiptDigest: receiptValues.get("resolutionReceiptDigest"),
      modelRef: receiptValues.get("modelRef"),
      modelFingerprint: receiptValues.get("modelFingerprint"),
      providerId: receiptValues.get("providerId"),
      tokenUsage: receiptValues.get("tokenUsage"),
      cost: encodedCost,
      recordedAtMs: receiptValues.get("recordedAtMs"),
      clockFingerprint: receiptValues.get("clockFingerprint"),
      receiptDigest: receiptValues.get("receiptDigest"),
    });
    const existing = await loadRow(captured, owner, ref.id);
    if (existing !== null) {
      return replayOrConflict(existing, stored.receiptDigest);
    }
    const commitInput = Object.freeze({
      owner,
      kind: USAGE_RECEIPT_STORE_KIND,
      id: ref.id,
      expectedRevision: 0,
      value: stored,
      codec: USAGE_RECEIPT_STORE_CODEC,
    });
    try {
      await captured.commit(Object.freeze({
        ...commitInput,
        idempotencyKey,
        inputFingerprint: computeAtomicCommitFingerprint(commitInput),
      }));
    } catch (error) {
      if (readErrorCode(error) === "REVISION_CONFLICT") {
        const raced = await loadRow(captured, owner, ref.id);
        if (raced === null) return unavailable();
        return replayOrConflict(raced, stored.receiptDigest);
      }
      if (isUsageDomainError(error, "STORAGE_CORRUPT") || isUsageDomainError(error, "MODEL_INPUT_INVALID")) {
        throw error;
      }
      unavailable();
    }
    return toDomain(stored);
  };

  const get = async (raw: unknown): Promise<UsageReceiptV1> => {
    const closed = readClosed(raw, GET_KEYS);
    if (!closed) return invalid();
    if (closed.get("schemaVersion") !== 1) return invalid();
    const ref = copyUsageRef(closed.get("ref"), invalid);
    const existing = await loadRow(captured, owner, ref.id);
    if (existing === null) return unavailable();
    return toDomain(existing);
  };

  return Object.freeze({ persist, get });
}
