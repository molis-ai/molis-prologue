import { requireExactRef } from "../domain/exact-ref.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../../kernel/identity.js";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StoredEnvelope,
} from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import {
  validatePendingResponseReceiptTimedV1,
  type PendingResponseReceiptTimedV1,
} from "../domain/pending-response-receipt-timed.js";

export type PersistPendingResponseReceiptErrorCodeV1 =
  | "PENDING_INVALID"
  | "PENDING_NOT_FOUND"
  | "PENDING_ALREADY_EXISTS"
  | "IDEMPOTENCY_CONFLICT"
  | "PENDING_STALE_REVISION";

export type PersistPendingResponseReceiptValueV1 = Readonly<{
  readonly receipt: PendingResponseReceiptTimedV1;
  readonly receiptRef: ExactRef<"pending-response-receipt">;
  readonly storeRevision: number;
}>;

export type PersistPendingResponseReceiptResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistPendingResponseReceiptValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: PersistPendingResponseReceiptErrorCodeV1;
    }>;

export type GetPendingResponseReceiptResultV1 = PersistPendingResponseReceiptResultV1;

export type PendingResponseReceiptStoreEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly owner: OwnerScope;
  readonly receipt: PendingResponseReceiptTimedV1;
  readonly lastCommand: Readonly<{
    readonly idempotencyKey: string;
  }>;
}>;

const PERSIST_KEYS = Object.freeze(["store", "owner", "receipt", "idempotencyKey"] as const);
const GET_KEYS = Object.freeze(["store", "owner", "receiptRef"] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const ENVELOPE_KEYS = Object.freeze(["schemaVersion", "owner", "receipt", "lastCommand"] as const);
const LAST_COMMAND_KEYS = Object.freeze(["idempotencyKey"] as const);
const FORBIDDEN = Object.freeze([
  "origin",
  "path",
  "fetch",
  "fingerprint",
  "Date",
  "execute",
  "grant",
  "latest",
] as const);
export const PENDING_RESPONSE_RECEIPT_KIND = "pending-response-receipt";
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

function invalid(): PersistPendingResponseReceiptResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_INVALID" as const });
}

function exists(): PersistPendingResponseReceiptResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_ALREADY_EXISTS" as const });
}

function conflict(): PersistPendingResponseReceiptResultV1 {
  return Object.freeze({ status: "error" as const, code: "IDEMPOTENCY_CONFLICT" as const });
}

function stale(): PersistPendingResponseReceiptResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_STALE_REVISION" as const });
}

function notFound(): PersistPendingResponseReceiptResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_NOT_FOUND" as const });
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
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function decodeStore(value: unknown): AtomicStorePort | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const get = Reflect.get(value, "get");
    const commit = Reflect.get(value, "commit");
    if (typeof get !== "function" || typeof commit !== "function") return undefined;
  } catch {
    return undefined;
  }
  return value as AtomicStorePort;
}

function decodeGetStore(value: unknown): AtomicStorePort | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const get = Reflect.get(value, "get");
    if (typeof get !== "function") return undefined;
  } catch {
    return undefined;
  }
  return value as AtomicStorePort;
}

function decodeOwner(value: unknown): OwnerScope | undefined {
  const values = readClosed(value, OWNER_KEYS);
  if (!values || values.size !== OWNER_KEYS.length) return undefined;
  const appId = values.get("appId");
  const ownerSubjectId = values.get("ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") return undefined;
  const owner = Object.freeze({ appId, ownerSubjectId });
  try {
    deriveOwnerNamespaceDigest(owner);
  } catch {
    return undefined;
  }
  return owner;
}

function decodeIdempotencyKey(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (value.includes("\0")) return undefined;
  const bytes = TEXT_ENCODER.encode(value);
  if (bytes.byteLength < 1 || bytes.byteLength > 256) return undefined;
  return value;
}

function decodeTimedReceipt(value: unknown): PendingResponseReceiptTimedV1 | undefined {
  const decoded = validatePendingResponseReceiptTimedV1(value);
  return decoded.status === "ok" ? decoded.value : undefined;
}

function decodeReceiptRef(value: unknown): ExactRef<"pending-response-receipt"> | undefined {
  try {
    return requireExactRef(value, "pending-response-receipt");
  } catch {
    return undefined;
  }
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function sameReceipt(
  left: PendingResponseReceiptTimedV1,
  right: PendingResponseReceiptTimedV1,
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function okValue(
  receipt: PendingResponseReceiptTimedV1,
  storeRevision: number,
): PersistPendingResponseReceiptResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      receipt,
      receiptRef: receipt.ref,
      storeRevision,
    }),
  });
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

function readEnvelope(value: unknown): PendingResponseReceiptStoreEnvelopeV1 | undefined {
  const values = readClosed(value, ENVELOPE_KEYS);
  if (!values || values.get("schemaVersion") !== 1) return undefined;
  const owner = decodeOwner(values.get("owner"));
  const receipt = decodeTimedReceipt(values.get("receipt"));
  const last = readClosed(values.get("lastCommand"), LAST_COMMAND_KEYS);
  if (!owner || !receipt || !last) return undefined;
  const idempotencyKey = decodeIdempotencyKey(last.get("idempotencyKey"));
  if (!idempotencyKey) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    owner,
    receipt,
    lastCommand: Object.freeze({ idempotencyKey }),
  });
}

export const PENDING_RESPONSE_RECEIPT_STORE_CODEC: CanonicalStoreCodec<PendingResponseReceiptStoreEnvelopeV1> = Object.freeze({
  codecId: "pending-response-receipt-v1",
  codecVersion: 1,
  encode(value: Readonly<PendingResponseReceiptStoreEnvelopeV1>): Uint8Array {
    const envelope = readEnvelope(value);
    if (!envelope) throw Object.freeze({ code: "PENDING_INVALID" });
    return TEXT_ENCODER.encode(JSON.stringify(envelope));
  },
  decode(bytes: Uint8Array): Readonly<PendingResponseReceiptStoreEnvelopeV1> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(TEXT_DECODER.decode(bytes));
    } catch {
      throw Object.freeze({ code: "PENDING_INVALID" });
    }
    const envelope = readEnvelope(parsed);
    if (!envelope) throw Object.freeze({ code: "PENDING_INVALID" });
    return envelope;
  },
});

export async function persistPendingResponseReceiptV1(
  input: unknown,
): Promise<PersistPendingResponseReceiptResultV1> {
  const root = readClosed(input, PERSIST_KEYS);
  if (!root || root.size !== PERSIST_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("owner"));
  const receipt = decodeTimedReceipt(root.get("receipt"));
  const idempotencyKey = decodeIdempotencyKey(root.get("idempotencyKey"));
  if (!store || !owner || !receipt || !idempotencyKey) return invalid();

  let row: StoredEnvelope<PendingResponseReceiptStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: PENDING_RESPONSE_RECEIPT_KIND,
      id: receipt.ref.id,
      codec: PENDING_RESPONSE_RECEIPT_STORE_CODEC,
    });
  } catch {
    return invalid();
  }
  if (row !== null) {
    if (!sameOwner(row.value.owner, owner) || row.value.receipt.ref.id !== receipt.ref.id) {
      return invalid();
    }
    if (row.value.lastCommand.idempotencyKey === idempotencyKey) {
      if (sameReceipt(row.value.receipt, receipt)) {
        return okValue(row.value.receipt, row.ref.revision);
      }
      return conflict();
    }
    return exists();
  }

  const envelope: PendingResponseReceiptStoreEnvelopeV1 = Object.freeze({
    schemaVersion: 1 as const,
    owner,
    receipt,
    lastCommand: Object.freeze({ idempotencyKey }),
  });
  const commitInput = Object.freeze({
    owner,
    kind: PENDING_RESPONSE_RECEIPT_KIND,
    id: receipt.ref.id,
    expectedRevision: 0,
    value: envelope,
    codec: PENDING_RESPONSE_RECEIPT_STORE_CODEC,
  });
  try {
    const committed = await store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return okValue(receipt, committed.revision);
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") return stale();
    if (code === "IDEMPOTENCY_CONFLICT") return conflict();
    return invalid();
  }
}

export async function getPendingResponseReceiptV1(
  input: unknown,
): Promise<GetPendingResponseReceiptResultV1> {
  const root = readClosed(input, GET_KEYS);
  if (!root || root.size !== GET_KEYS.length) return invalid();
  const store = decodeGetStore(root.get("store"));
  const owner = decodeOwner(root.get("owner"));
  const receiptRef = decodeReceiptRef(root.get("receiptRef"));
  if (!store || !owner || !receiptRef) return invalid();

  let row: StoredEnvelope<PendingResponseReceiptStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: PENDING_RESPONSE_RECEIPT_KIND,
      id: receiptRef.id,
      codec: PENDING_RESPONSE_RECEIPT_STORE_CODEC,
    });
  } catch {
    return invalid();
  }
  if (row === null) return notFound();
  if (!sameOwner(row.value.owner, owner)) return invalid();
  if (
    row.value.receipt.ref.id !== receiptRef.id ||
    row.value.receipt.ref.revision !== receiptRef.revision
  ) {
    return notFound();
  }
  return okValue(row.value.receipt, row.ref.revision);
}
