import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../kernel/identity.js";
import type { AtomicStorePort, StoredEnvelope } from "../../kernel/store.js";
import type { PendingRecordV1 } from "../domain/pending.js";
import {
  PENDING_RECORD_KIND,
  PENDING_RECORD_STORE_CODEC,
  type OrdinaryAcceptedPendingResponseV1,
  type OrdinaryPendingTerminalV1,
  type PendingRecordStoreEnvelopeV1,
  type PersistOpenPendingValueV1,
} from "./persist-pending.js";

export type GetOpenPendingResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistOpenPendingValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: "PENDING_INVALID" | "PENDING_NOT_FOUND";
    }>;

export type GetPendingRecordValueV1 = Readonly<{
  readonly record: PendingRecordV1;
  readonly pendingRef: ExactRef<"pending">;
  readonly storeRevision: number;
  readonly acceptedResponse?: OrdinaryAcceptedPendingResponseV1;
  readonly terminal?: OrdinaryPendingTerminalV1;
}>;

export type GetPendingRecordResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: GetPendingRecordValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: "PENDING_INVALID" | "PENDING_NOT_FOUND";
    }>;

const ROOT_KEYS = Object.freeze(["store", "runtimeOwner", "pendingRef"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "origin",
  "fetch",
  "grant",
  "fence",
  "latest",
  "respond",
  "record",
] as const);

function invalid(): GetOpenPendingResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_INVALID" as const });
}

function notFound(): GetOpenPendingResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_NOT_FOUND" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedOwn(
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
    if (typeof get !== "function") return undefined;
  } catch {
    return undefined;
  }
  return value as AtomicStorePort;
}

function decodeOwner(value: unknown): OwnerScope | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const appId = Object.getOwnPropertyDescriptor(value, "appId")?.value;
    const ownerSubjectId = Object.getOwnPropertyDescriptor(value, "ownerSubjectId")?.value;
    if (typeof appId !== "string" || typeof ownerSubjectId !== "string") return undefined;
    const owner = Object.freeze({ appId, ownerSubjectId });
    deriveOwnerNamespaceDigest(owner);
    return owner;
  } catch {
    return undefined;
  }
}

function decodePendingRef(value: unknown): ExactRef<"pending"> | undefined {
  try {
    const ref = validateExactRef(value, "pending");
    if (ref.revision !== 1) return undefined;
    return ref;
  } catch {
    return undefined;
  }
}

function decodeExactPendingRef(value: unknown): ExactRef<"pending"> | undefined {
  try {
    return validateExactRef(value, "pending");
  } catch {
    return undefined;
  }
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

export async function getOpenPendingV1(input: unknown): Promise<GetOpenPendingResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const pendingRef = decodePendingRef(root.get("pendingRef"));
  if (!store || !owner || !pendingRef) return invalid();

  let row: StoredEnvelope<PendingRecordStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: PENDING_RECORD_KIND,
      id: pendingRef.id,
      codec: PENDING_RECORD_STORE_CODEC,
    });
  } catch {
    return invalid();
  }
  if (row === null) return notFound();
  if (!sameOwner(row.value.owner, owner)) return invalid();
  if (row.value.pendingId !== pendingRef.id || row.value.record.ref.revision !== pendingRef.revision) {
    return notFound();
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      record: row.value.record,
      pendingRef: row.value.record.ref,
      storeRevision: row.ref.revision,
    }),
  });
}

export async function getPendingRecordV1(input: unknown): Promise<GetPendingRecordResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const pendingRef = decodeExactPendingRef(root.get("pendingRef"));
  if (!store || !owner || !pendingRef) return invalid();

  let row: StoredEnvelope<PendingRecordStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: PENDING_RECORD_KIND,
      id: pendingRef.id,
      codec: PENDING_RECORD_STORE_CODEC,
    });
  } catch {
    return invalid();
  }
  if (row === null) return notFound();
  if (!sameOwner(row.value.owner, owner)) return invalid();
  if (row.value.pendingId !== pendingRef.id || row.value.record.ref.revision !== pendingRef.revision) {
    return notFound();
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      record: row.value.record,
      pendingRef: row.value.record.ref,
      storeRevision: row.ref.revision,
      ...(row.value.acceptedResponse ? { acceptedResponse: row.value.acceptedResponse } : {}),
      ...(row.value.terminal ? { terminal: row.value.terminal } : {}),
    }),
  });
}
