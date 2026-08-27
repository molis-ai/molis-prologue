import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StoredEnvelope,
} from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import {
  transitionCheckpointV1,
  type CheckpointCommandKindV1,
  type CheckpointRecordV1,
} from "../domain/checkpoint.js";

export type PersistCheckpointErrorCodeV1 =
  | "CHECKPOINT_INPUT_INVALID"
  | "CHECKPOINT_INVALID_TRANSITION"
  | "IDEMPOTENCY_CONFLICT"
  | "CHECKPOINT_STALE_REVISION";

export type PersistCheckpointValueV1 = Readonly<{
  readonly record: CheckpointRecordV1;
  readonly checkpointRef: ExactRef<"checkpoint">;
  readonly storeRevision: number;
}>;

export type PersistCheckpointResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistCheckpointValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: PersistCheckpointErrorCodeV1 }>;

export type CheckpointEntryStoreEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly owner: OwnerScope;
  readonly checkpointId: string;
  readonly record: CheckpointRecordV1;
  readonly lastCommand: Readonly<{
    readonly idempotencyKey: string;
    readonly command: Readonly<{ readonly kind: CheckpointCommandKindV1 }>;
  }>;
}>;

const ROOT_KEYS = Object.freeze([
  "store",
  "runtimeOwner",
  "checkpointId",
  "command",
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
  "record",
  "lastCommand",
] as const);
const RECORD_KEYS = Object.freeze(["schemaVersion", "state", "revision"] as const);
const LAST_COMMAND_KEYS = Object.freeze(["idempotencyKey", "command"] as const);
const COMMAND_KEYS = Object.freeze(["kind"] as const);
const ENTRY_KIND = "checkpoint-entry";
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

function invalid(): PersistCheckpointResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHECKPOINT_INPUT_INVALID" as const });
}

function stale(): PersistCheckpointResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHECKPOINT_STALE_REVISION" as const });
}

function conflict(): PersistCheckpointResultV1 {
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

function decodeCommandKind(value: unknown): CheckpointCommandKindV1 | undefined {
  const values = readClosedExact(value, COMMAND_KEYS);
  if (!values || !values.has("kind")) return undefined;
  const kind = values.get("kind");
  if (kind === "begin-capture" || kind === "finish-capture" || kind === "fail-capture") {
    return kind;
  }
  return undefined;
}

function decodeRecord(value: unknown): CheckpointRecordV1 | undefined {
  const values = readClosedExact(value, RECORD_KEYS);
  if (!values) return undefined;
  const schemaVersion = values.get("schemaVersion");
  const state = values.get("state");
  const revision = values.get("revision");
  if (schemaVersion !== 1 || !isRevision(revision)) return undefined;
  if (state !== "capturing" && state !== "ready" && state !== "failed") return undefined;
  return Object.freeze({ schemaVersion: 1 as const, state, revision });
}

function readEnvelope(value: unknown): CheckpointEntryStoreEnvelopeV1 | undefined {
  const values = readClosedExact(value, ENVELOPE_KEYS);
  if (!values || values.get("schemaVersion") !== 1) return undefined;
  const owner = decodeOwner(values.get("owner"));
  const checkpointId = decodeOwnerPart(values.get("checkpointId"));
  const record = decodeRecord(values.get("record"));
  const last = readClosedExact(values.get("lastCommand"), LAST_COMMAND_KEYS);
  if (!owner || !checkpointId || !record || !last) return undefined;
  const idempotencyKey = decodeOwnerPart(last.get("idempotencyKey"));
  const kind = decodeCommandKind(last.get("command"));
  if (!idempotencyKey || !kind) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    owner,
    checkpointId,
    record,
    lastCommand: Object.freeze({
      idempotencyKey,
      command: Object.freeze({ kind }),
    }),
  });
}

export const CHECKPOINT_ENTRY_STORE_CODEC: CanonicalStoreCodec<CheckpointEntryStoreEnvelopeV1> = Object.freeze({
  codecId: "checkpoint-entry-v1",
  codecVersion: 1,
  encode(value: Readonly<CheckpointEntryStoreEnvelopeV1>): Uint8Array {
    const envelope = readEnvelope(value);
    if (!envelope) throw Object.freeze({ code: "CHECKPOINT_INPUT_INVALID" });
    return TEXT_ENCODER.encode(JSON.stringify(envelope));
  },
  decode(bytes: Uint8Array): Readonly<CheckpointEntryStoreEnvelopeV1> {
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

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function isReplay(
  lastCommand: CheckpointEntryStoreEnvelopeV1["lastCommand"],
  key: string,
  kind: CheckpointCommandKindV1,
): boolean {
  return lastCommand.idempotencyKey === key && lastCommand.command.kind === kind;
}

function checkpointRefOf(
  checkpointId: string,
  record: CheckpointRecordV1,
): ExactRef<"checkpoint"> {
  return Object.freeze({
    kind: "checkpoint" as const,
    id: checkpointId,
    revision: record.revision,
  });
}

function okValue(
  record: CheckpointRecordV1,
  checkpointRef: ExactRef<"checkpoint">,
  storeRevision: number,
): PersistCheckpointResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ record, checkpointRef, storeRevision }),
  });
}

function replayValue(row: StoredEnvelope<CheckpointEntryStoreEnvelopeV1>): PersistCheckpointResultV1 {
  return okValue(row.value.record, checkpointRefOf(row.value.checkpointId, row.value.record), row.ref.revision);
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

async function loadRow(
  store: AtomicStorePort,
  owner: OwnerScope,
  checkpointId: string,
): Promise<StoredEnvelope<CheckpointEntryStoreEnvelopeV1> | null> {
  return store.get({
    owner,
    kind: ENTRY_KIND,
    id: checkpointId,
    codec: CHECKPOINT_ENTRY_STORE_CODEC,
  });
}

export async function persistCheckpointV1(input: unknown): Promise<PersistCheckpointResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (
    !root ||
    !root.has("store") ||
    !root.has("runtimeOwner") ||
    !root.has("checkpointId") ||
    !root.has("command") ||
    !root.has("idempotencyKey")
  ) {
    return invalid();
  }
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const checkpointId = decodeOwnerPart(root.get("checkpointId"));
  const kind = decodeCommandKind(root.get("command"));
  const idempotencyKey = decodeOwnerPart(root.get("idempotencyKey"));
  if (!store || !owner || !checkpointId || !kind || !idempotencyKey) return invalid();
  const command = Object.freeze({ kind });

  let row: StoredEnvelope<CheckpointEntryStoreEnvelopeV1> | null;
  try {
    row = await loadRow(store, owner, checkpointId);
  } catch {
    return invalid();
  }
  if (row !== null) {
    if (!sameOwner(row.value.owner, owner) || row.value.checkpointId !== checkpointId) {
      return invalid();
    }
    if (row.value.lastCommand.idempotencyKey === idempotencyKey) {
      if (isReplay(row.value.lastCommand, idempotencyKey, kind)) {
        return replayValue(row);
      }
      return conflict();
    }
  }

  const transitioned = transitionCheckpointV1(Object.freeze({
    record: row === null ? null : row.value.record,
    command,
  }));
  if (transitioned.status !== "ok") return transitioned;

  const record = transitioned.value.record;
  const checkpointRef = checkpointRefOf(checkpointId, record);
  const envelope: CheckpointEntryStoreEnvelopeV1 = Object.freeze({
    schemaVersion: 1 as const,
    owner,
    checkpointId,
    record,
    lastCommand: Object.freeze({
      idempotencyKey,
      command,
    }),
  });
  const commitInput = Object.freeze({
    owner,
    kind: ENTRY_KIND,
    id: checkpointId,
    expectedRevision: row === null ? 0 : row.ref.revision,
    value: envelope,
    codec: CHECKPOINT_ENTRY_STORE_CODEC,
  });
  try {
    const receipt = await store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return okValue(record, checkpointRef, receipt.revision);
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") {
      let winner: StoredEnvelope<CheckpointEntryStoreEnvelopeV1> | null;
      try {
        winner = await loadRow(store, owner, checkpointId);
      } catch {
        return stale();
      }
      if (winner !== null && isReplay(winner.value.lastCommand, idempotencyKey, kind)) {
        return replayValue(winner);
      }
      return stale();
    }
    if (code === "IDEMPOTENCY_CONFLICT") {
      return conflict();
    }
    return invalid();
  }
}
