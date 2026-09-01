import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StoredEnvelope,
} from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import {
  CHECKPOINT_ENTRY_STORE_CODEC,
  type CheckpointEntryStoreEnvelopeV1,
} from "./persist-checkpoint.js";

export type PersistCheckpointSessionIndexErrorCodeV1 =
  | "CHECKPOINT_INPUT_INVALID"
  | "CHECKPOINT_NOT_FOUND"
  | "IDEMPOTENCY_CONFLICT"
  | "CHECKPOINT_STALE_REVISION";

export type PersistCheckpointSessionIndexValueV1 = Readonly<{
  readonly checkpointRef: ExactRef<"checkpoint">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly storeRevision: number;
}>;

export type PersistCheckpointSessionIndexResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistCheckpointSessionIndexValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: PersistCheckpointSessionIndexErrorCodeV1 }>;

export type CheckpointSessionIndexEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly owner: OwnerScope;
  readonly checkpointId: string;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly lastCommand: Readonly<{
    readonly idempotencyKey: string;
  }>;
}>;

const ROOT_KEYS = Object.freeze([
  "store",
  "runtimeOwner",
  "checkpointId",
  "sessionRef",
  "operationRef",
  "idempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "cursor",
  "permissionSnapshot",
  "createdAt",
  "updatedAt",
  "queryFingerprint",
  "ownerFingerprint",
  "current",
  "latest",
  "origin",
] as const);
const ENVELOPE_KEYS = Object.freeze([
  "schemaVersion",
  "owner",
  "checkpointId",
  "sessionRef",
  "operationRef",
  "lastCommand",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const LAST_COMMAND_KEYS = Object.freeze(["idempotencyKey"] as const);
const ENTRY_KIND = "checkpoint-entry";
const INDEX_KIND = "checkpoint-session-index";
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

function invalid(): PersistCheckpointSessionIndexResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHECKPOINT_INPUT_INVALID" as const });
}

function notFound(): PersistCheckpointSessionIndexResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHECKPOINT_NOT_FOUND" as const });
}

function stale(): PersistCheckpointSessionIndexResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHECKPOINT_STALE_REVISION" as const });
}

function conflict(): PersistCheckpointSessionIndexResultV1 {
  return Object.freeze({ status: "error" as const, code: "IDEMPOTENCY_CONFLICT" as const });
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

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  return readClosed(input, allow, FORBIDDEN);
}

function readClosedExact(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  return readClosed(input, allow, []);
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

function isRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1
  );
}

function decodeExactRef<K extends "session" | "operation">(
  value: unknown,
  kind: K,
): ExactRef<K> | undefined {
  const closed = readClosedExact(value, REF_KEYS);
  if (!closed || closed.size !== REF_KEYS.length) return undefined;
  const gotKind = closed.get("kind");
  const id = decodeOwnerPart(closed.get("id"));
  const revision = closed.get("revision");
  if (gotKind !== kind || !id || !isRevision(revision)) return undefined;
  return Object.freeze({ kind, id, revision });
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function readEnvelope(value: unknown): CheckpointSessionIndexEnvelopeV1 | undefined {
  const values = readClosedExact(value, ENVELOPE_KEYS);
  if (!values || values.get("schemaVersion") !== 1) return undefined;
  const owner = decodeOwner(values.get("owner"));
  const checkpointId = decodeOwnerPart(values.get("checkpointId"));
  const sessionRef = decodeExactRef(values.get("sessionRef"), "session");
  const operationRef = decodeExactRef(values.get("operationRef"), "operation");
  const last = readClosedExact(values.get("lastCommand"), LAST_COMMAND_KEYS);
  if (!owner || !checkpointId || !sessionRef || !operationRef || !last) return undefined;
  const idempotencyKey = decodeOwnerPart(last.get("idempotencyKey"));
  if (!idempotencyKey) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    owner,
    checkpointId,
    sessionRef,
    operationRef,
    lastCommand: Object.freeze({ idempotencyKey }),
  });
}

export const CHECKPOINT_SESSION_INDEX_CODEC: CanonicalStoreCodec<CheckpointSessionIndexEnvelopeV1> = Object.freeze({
  codecId: "checkpoint-session-index-v1",
  codecVersion: 1,
  encode(value: Readonly<CheckpointSessionIndexEnvelopeV1>): Uint8Array {
    const envelope = readEnvelope(value);
    if (!envelope) throw Object.freeze({ code: "CHECKPOINT_INPUT_INVALID" });
    return TEXT_ENCODER.encode(JSON.stringify(envelope));
  },
  decode(bytes: Uint8Array): Readonly<CheckpointSessionIndexEnvelopeV1> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(TEXT_DECODER.decode(bytes));
    } catch {
      throw Object.freeze({ code: "CHECKPOINT_INPUT_INVALID" });
    }
    const envelope = readEnvelope(parsed);
    if (!envelope) throw Object.freeze({ code: "CHECKPOINT_INPUT_INVALID" });
    return envelope;
  },
});

function isReplay(
  row: CheckpointSessionIndexEnvelopeV1,
  key: string,
  sessionRef: ExactRef<"session">,
  operationRef: ExactRef<"operation">,
): boolean {
  return (
    row.lastCommand.idempotencyKey === key &&
    sameRef(row.sessionRef, sessionRef) &&
    sameRef(row.operationRef, operationRef)
  );
}

function okValue(
  checkpointRef: ExactRef<"checkpoint">,
  sessionRef: ExactRef<"session">,
  operationRef: ExactRef<"operation">,
  storeRevision: number,
): PersistCheckpointSessionIndexResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ checkpointRef, sessionRef, operationRef, storeRevision }),
  });
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

function checkpointRefOf(row: StoredEnvelope<CheckpointEntryStoreEnvelopeV1>): ExactRef<"checkpoint"> {
  return Object.freeze({
    kind: "checkpoint" as const,
    id: row.value.checkpointId,
    revision: row.value.record.revision,
  });
}

export async function persistCheckpointSessionIndexV1(
  input: unknown,
): Promise<PersistCheckpointSessionIndexResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (
    !root ||
    !root.has("store") ||
    !root.has("runtimeOwner") ||
    !root.has("checkpointId") ||
    !root.has("sessionRef") ||
    !root.has("operationRef") ||
    !root.has("idempotencyKey")
  ) {
    return invalid();
  }
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const checkpointId = decodeOwnerPart(root.get("checkpointId"));
  const sessionRef = decodeExactRef(root.get("sessionRef"), "session");
  const operationRef = decodeExactRef(root.get("operationRef"), "operation");
  const idempotencyKey = decodeOwnerPart(root.get("idempotencyKey"));
  if (!store || !owner || !checkpointId || !sessionRef || !operationRef || !idempotencyKey) {
    return invalid();
  }

  let checkpointRow: StoredEnvelope<CheckpointEntryStoreEnvelopeV1> | null;
  try {
    checkpointRow = await store.get({
      owner,
      kind: ENTRY_KIND,
      id: checkpointId,
      codec: CHECKPOINT_ENTRY_STORE_CODEC,
    });
  } catch {
    return invalid();
  }
  if (checkpointRow === null) return notFound();
  if (!sameOwner(checkpointRow.value.owner, owner) || checkpointRow.value.checkpointId !== checkpointId) {
    return invalid();
  }

  let indexRow: StoredEnvelope<CheckpointSessionIndexEnvelopeV1> | null;
  try {
    indexRow = await store.get({
      owner,
      kind: INDEX_KIND,
      id: checkpointId,
      codec: CHECKPOINT_SESSION_INDEX_CODEC,
    });
  } catch {
    return invalid();
  }

  if (indexRow !== null) {
    if (isReplay(indexRow.value, idempotencyKey, sessionRef, operationRef)) {
      return okValue(checkpointRefOf(checkpointRow), indexRow.value.sessionRef, indexRow.value.operationRef, indexRow.ref.revision);
    }
    if (indexRow.value.lastCommand.idempotencyKey === idempotencyKey) return conflict();
    return stale();
  }

  const envelope: CheckpointSessionIndexEnvelopeV1 = Object.freeze({
    schemaVersion: 1 as const,
    owner,
    checkpointId,
    sessionRef,
    operationRef,
    lastCommand: Object.freeze({ idempotencyKey }),
  });
  const commitInput = Object.freeze({
    owner,
    kind: INDEX_KIND,
    id: checkpointId,
    expectedRevision: 0,
    value: envelope,
    codec: CHECKPOINT_SESSION_INDEX_CODEC,
  });
  try {
    const receipt = await store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return okValue(checkpointRefOf(checkpointRow), sessionRef, operationRef, receipt.revision);
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") {
      let winner: StoredEnvelope<CheckpointSessionIndexEnvelopeV1> | null;
      try {
        winner = await store.get({
          owner,
          kind: INDEX_KIND,
          id: checkpointId,
          codec: CHECKPOINT_SESSION_INDEX_CODEC,
        });
      } catch {
        return stale();
      }
      if (winner !== null && isReplay(winner.value, idempotencyKey, sessionRef, operationRef)) {
        return okValue(checkpointRefOf(checkpointRow), winner.value.sessionRef, winner.value.operationRef, winner.ref.revision);
      }
      return stale();
    }
    if (code === "IDEMPOTENCY_CONFLICT") return conflict();
    return invalid();
  }
}
