import { requireExactRef } from "../domain/exact-ref.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StoredEnvelope,
} from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import { getPendingRecordV1 } from "./get-pending.js";

export type PersistPendingSessionIndexErrorCodeV1 =
  | "PENDING_INVALID"
  | "PENDING_NOT_FOUND"
  | "PENDING_ALREADY_EXISTS"
  | "IDEMPOTENCY_CONFLICT"
  | "PENDING_STALE_REVISION";

export type PersistPendingSessionIndexValueV1 = Readonly<{
  readonly pendingRef: ExactRef<"pending">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly storeRevision: number;
}>;

export type PersistPendingSessionIndexResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistPendingSessionIndexValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: PersistPendingSessionIndexErrorCodeV1 }>;

export type PendingSessionIndexEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly owner: OwnerScope;
  readonly pendingId: string;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly lastCommand: Readonly<{
    readonly idempotencyKey: string;
  }>;
}>;

const ROOT_KEYS = Object.freeze([
  "store",
  "runtimeOwner",
  "pendingRef",
  "idempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "origin",
  "fetch",
  "grant",
  "fence",
  "cursor",
  "latest",
  "sessionRef",
  "operationRef",
] as const);
const ENVELOPE_KEYS = Object.freeze([
  "schemaVersion",
  "owner",
  "pendingId",
  "sessionRef",
  "operationRef",
  "lastCommand",
] as const);
const LAST_COMMAND_KEYS = Object.freeze(["idempotencyKey"] as const);
export const PENDING_SESSION_INDEX_KIND = "pending-session-index";
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

function invalid(): PersistPendingSessionIndexResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_INVALID" as const });
}

function notFound(): PersistPendingSessionIndexResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_NOT_FOUND" as const });
}

function exists(): PersistPendingSessionIndexResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_ALREADY_EXISTS" as const });
}

function conflict(): PersistPendingSessionIndexResultV1 {
  return Object.freeze({ status: "error" as const, code: "IDEMPOTENCY_CONFLICT" as const });
}

function stale(): PersistPendingSessionIndexResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_STALE_REVISION" as const });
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
  forbidden: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || forbidden.includes(key)) {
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

function decodeOwnerPart(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (value.includes("\0")) return undefined;
  const bytes = TEXT_ENCODER.encode(value);
  if (bytes.byteLength < 1 || bytes.byteLength > 256) return undefined;
  return value;
}

function decodePendingRef(value: unknown): ExactRef<"pending"> | undefined {
  try {
    return requireExactRef(value, "pending");
  } catch {
    return undefined;
  }
}

function decodeExactRef<K extends "session" | "operation">(
  value: unknown,
  kind: K,
): ExactRef<K> | undefined {
  try {
    return requireExactRef(value, kind);
  } catch {
    return undefined;
  }
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function readEnvelope(value: unknown): PendingSessionIndexEnvelopeV1 | undefined {
  const values = readClosed(value, ENVELOPE_KEYS, []);
  if (!values || values.get("schemaVersion") !== 1) return undefined;
  const owner = decodeOwner(values.get("owner"));
  const pendingId = decodeOwnerPart(values.get("pendingId"));
  const sessionRef = decodeExactRef(values.get("sessionRef"), "session");
  const operationRef = decodeExactRef(values.get("operationRef"), "operation");
  const last = readClosed(values.get("lastCommand"), LAST_COMMAND_KEYS, []);
  if (!owner || !pendingId || !sessionRef || !operationRef || !last) return undefined;
  const idempotencyKey = decodeOwnerPart(last.get("idempotencyKey"));
  if (!idempotencyKey) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    owner,
    pendingId,
    sessionRef,
    operationRef,
    lastCommand: Object.freeze({ idempotencyKey }),
  });
}

export const PENDING_SESSION_INDEX_CODEC: CanonicalStoreCodec<PendingSessionIndexEnvelopeV1> = Object.freeze({
  codecId: "pending-session-index-v1",
  codecVersion: 1,
  encode(value: Readonly<PendingSessionIndexEnvelopeV1>): Uint8Array {
    const envelope = readEnvelope(value);
    if (!envelope) throw Object.freeze({ code: "PENDING_INVALID" });
    return TEXT_ENCODER.encode(JSON.stringify(envelope));
  },
  decode(bytes: Uint8Array): Readonly<PendingSessionIndexEnvelopeV1> {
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

function isReplay(
  row: PendingSessionIndexEnvelopeV1,
  key: string,
  sessionRef: ExactRef<"session">,
  operationRef: ExactRef<"operation">,
): boolean {
  return (
    row.lastCommand.idempotencyKey === key
    && sameRef(row.sessionRef, sessionRef)
    && sameRef(row.operationRef, operationRef)
  );
}

function okValue(
  pendingRef: ExactRef<"pending">,
  sessionRef: ExactRef<"session">,
  operationRef: ExactRef<"operation">,
  storeRevision: number,
): PersistPendingSessionIndexResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ pendingRef, sessionRef, operationRef, storeRevision }),
  });
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

export async function persistPendingSessionIndexV1(
  input: unknown,
): Promise<PersistPendingSessionIndexResultV1> {
  const root = readClosed(input, ROOT_KEYS, FORBIDDEN);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const pendingRef = decodePendingRef(root.get("pendingRef"));
  const idempotencyKey = decodeOwnerPart(root.get("idempotencyKey"));
  if (!store || !owner || !pendingRef || !idempotencyKey) return invalid();

  const pending = await getPendingRecordV1(Object.freeze({
    store,
    runtimeOwner: owner,
    pendingRef,
  }));
  if (pending.status !== "ok") {
    return pending.code === "PENDING_NOT_FOUND" ? notFound() : invalid();
  }
  const sessionRef = pending.value.record.sessionRef;
  const operationRef = pending.value.record.operationRef;

  let indexRow: StoredEnvelope<PendingSessionIndexEnvelopeV1> | null;
  try {
    indexRow = await store.get({
      owner,
      kind: PENDING_SESSION_INDEX_KIND,
      id: pendingRef.id,
      codec: PENDING_SESSION_INDEX_CODEC,
    });
  } catch {
    return invalid();
  }
  if (indexRow !== null) {
    if (!sameOwner(indexRow.value.owner, owner) || indexRow.value.pendingId !== pendingRef.id) {
      return invalid();
    }
    if (isReplay(indexRow.value, idempotencyKey, sessionRef, operationRef)) {
      return okValue(
        pending.value.pendingRef,
        indexRow.value.sessionRef,
        indexRow.value.operationRef,
        indexRow.ref.revision,
      );
    }
    if (indexRow.value.lastCommand.idempotencyKey === idempotencyKey) return conflict();
    return exists();
  }

  const envelope: PendingSessionIndexEnvelopeV1 = Object.freeze({
    schemaVersion: 1 as const,
    owner,
    pendingId: pendingRef.id,
    sessionRef,
    operationRef,
    lastCommand: Object.freeze({ idempotencyKey }),
  });
  const commitInput = Object.freeze({
    owner,
    kind: PENDING_SESSION_INDEX_KIND,
    id: pendingRef.id,
    expectedRevision: 0,
    value: envelope,
    codec: PENDING_SESSION_INDEX_CODEC,
  });
  try {
    const receipt = await store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return okValue(pending.value.pendingRef, sessionRef, operationRef, receipt.revision);
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") return stale();
    if (code === "IDEMPOTENCY_CONFLICT") return conflict();
    return invalid();
  }
}
