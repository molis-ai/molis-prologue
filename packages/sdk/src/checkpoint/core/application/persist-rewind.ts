import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StoredEnvelope,
} from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import {
  transitionRewindV1,
  type RewindCommandV1,
  type RewindRecordV1,
  type RewindStateV1,
} from "../domain/rewind.js";

export type PersistRewindErrorCodeV1 =
  | "REWIND_INPUT_INVALID"
  | "REWIND_INVALID_TRANSITION"
  | "IDEMPOTENCY_CONFLICT"
  | "REWIND_STALE_REVISION";

export type PersistRewindValueV1 = Readonly<{
  readonly record: RewindRecordV1;
  readonly rewindRef: ExactRef<"rewind">;
  readonly storeRevision: number;
}>;

export type PersistRewindResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistRewindValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: PersistRewindErrorCodeV1 }>;

export type RewindEntryStoreEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly owner: OwnerScope;
  readonly rewindId: string;
  readonly record: RewindRecordV1;
  readonly lastCommand: Readonly<{
    readonly idempotencyKey: string;
    readonly command: RewindCommandV1;
  }>;
}>;

const ROOT_KEYS = Object.freeze([
  "store",
  "runtimeOwner",
  "rewindId",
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
  "rewindId",
  "record",
  "lastCommand",
] as const);
const RECORD_KEYS = Object.freeze(["schemaVersion", "state", "revision"] as const);
const LAST_COMMAND_KEYS = Object.freeze(["idempotencyKey", "command"] as const);
const COMMAND_REQUIRED = Object.freeze(["kind"] as const);
const COMMAND_OPTIONAL = Object.freeze(["outcome"] as const);
const BARE_KINDS = Object.freeze([
  "prepare-rewind",
  "request-approval",
  "begin-dispatch",
  "mark-unknown",
] as const);
const STATES = Object.freeze([
  "prepared",
  "awaiting_approval",
  "dispatching",
  "completed",
  "failed",
  "reconciliation_required",
] as const);
const ENTRY_KIND = "rewind-entry";
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

function invalid(): PersistRewindResultV1 {
  return Object.freeze({ status: "error" as const, code: "REWIND_INPUT_INVALID" as const });
}

function stale(): PersistRewindResultV1 {
  return Object.freeze({ status: "error" as const, code: "REWIND_STALE_REVISION" as const });
}

function conflict(): PersistRewindResultV1 {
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
  required: readonly string[],
  optional: readonly string[],
  forbidden: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>([...required, ...optional]);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || forbidden.includes(key)) {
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
    for (const key of required) {
      if (!values.has(key)) return undefined;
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
  return readClosed(input, allow, [], FORBIDDEN);
}

function readClosedExact(
  input: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): ReadonlyMap<string, unknown> | undefined {
  return readClosed(input, required, optional, []);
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

function isState(value: unknown): value is RewindStateV1 {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
}

function isBareKind(value: unknown): value is (typeof BARE_KINDS)[number] {
  return typeof value === "string" && (BARE_KINDS as readonly string[]).includes(value);
}

function decodeCommand(value: unknown): RewindCommandV1 | undefined {
  const values = readClosedExact(value, COMMAND_REQUIRED, COMMAND_OPTIONAL);
  if (!values) return undefined;
  const kind = values.get("kind");
  const hasOutcome = values.has("outcome");
  if (kind === "settle-rewind") {
    const outcome = values.get("outcome");
    if (!hasOutcome || (outcome !== "completed" && outcome !== "failed")) return undefined;
    return Object.freeze({ kind: "settle-rewind" as const, outcome });
  }
  if (!isBareKind(kind) || hasOutcome) return undefined;
  return Object.freeze({ kind });
}

function decodeRecord(value: unknown): RewindRecordV1 | undefined {
  const values = readClosedExact(value, RECORD_KEYS);
  if (!values) return undefined;
  const schemaVersion = values.get("schemaVersion");
  const state = values.get("state");
  const revision = values.get("revision");
  if (schemaVersion !== 1 || !isState(state) || !isRevision(revision)) return undefined;
  return Object.freeze({ schemaVersion: 1 as const, state, revision });
}

function readEnvelope(value: unknown): RewindEntryStoreEnvelopeV1 | undefined {
  const values = readClosedExact(value, ENVELOPE_KEYS);
  if (!values || values.get("schemaVersion") !== 1) return undefined;
  const owner = decodeOwner(values.get("owner"));
  const rewindId = decodeOwnerPart(values.get("rewindId"));
  const record = decodeRecord(values.get("record"));
  const last = readClosedExact(values.get("lastCommand"), LAST_COMMAND_KEYS);
  if (!owner || !rewindId || !record || !last) return undefined;
  const idempotencyKey = decodeOwnerPart(last.get("idempotencyKey"));
  const command = decodeCommand(last.get("command"));
  if (!idempotencyKey || !command) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    owner,
    rewindId,
    record,
    lastCommand: Object.freeze({
      idempotencyKey,
      command,
    }),
  });
}

export const REWIND_ENTRY_STORE_CODEC: CanonicalStoreCodec<RewindEntryStoreEnvelopeV1> = Object.freeze({
  codecId: "rewind-entry-v1",
  codecVersion: 1,
  encode(value: Readonly<RewindEntryStoreEnvelopeV1>): Uint8Array {
    const envelope = readEnvelope(value);
    if (!envelope) throw Object.freeze({ code: "REWIND_INPUT_INVALID" });
    return TEXT_ENCODER.encode(JSON.stringify(envelope));
  },
  decode(bytes: Uint8Array): Readonly<RewindEntryStoreEnvelopeV1> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(TEXT_DECODER.decode(bytes));
    } catch {
      throw Object.freeze({ code: "REWIND_INPUT_INVALID" });
    }
    const envelope = readEnvelope(parsed);
    if (!envelope) throw Object.freeze({ code: "REWIND_INPUT_INVALID" });
    return envelope;
  },
});

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function commandEqual(left: RewindCommandV1, right: RewindCommandV1): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === "settle-rewind" && right.kind === "settle-rewind") {
    return left.outcome === right.outcome;
  }
  return true;
}

function isReplay(
  lastCommand: RewindEntryStoreEnvelopeV1["lastCommand"],
  key: string,
  command: RewindCommandV1,
): boolean {
  return lastCommand.idempotencyKey === key && commandEqual(lastCommand.command, command);
}

function rewindRefOf(rewindId: string, record: RewindRecordV1): ExactRef<"rewind"> {
  return Object.freeze({
    kind: "rewind" as const,
    id: rewindId,
    revision: record.revision,
  });
}

function okValue(
  record: RewindRecordV1,
  rewindRef: ExactRef<"rewind">,
  storeRevision: number,
): PersistRewindResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ record, rewindRef, storeRevision }),
  });
}

function replayValue(row: StoredEnvelope<RewindEntryStoreEnvelopeV1>): PersistRewindResultV1 {
  return okValue(row.value.record, rewindRefOf(row.value.rewindId, row.value.record), row.ref.revision);
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

async function loadRow(
  store: AtomicStorePort,
  owner: OwnerScope,
  rewindId: string,
): Promise<StoredEnvelope<RewindEntryStoreEnvelopeV1> | null> {
  return store.get({
    owner,
    kind: ENTRY_KIND,
    id: rewindId,
    codec: REWIND_ENTRY_STORE_CODEC,
  });
}

export async function persistRewindV1(input: unknown): Promise<PersistRewindResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (
    !root ||
    !root.has("store") ||
    !root.has("runtimeOwner") ||
    !root.has("rewindId") ||
    !root.has("command") ||
    !root.has("idempotencyKey")
  ) {
    return invalid();
  }
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const rewindId = decodeOwnerPart(root.get("rewindId"));
  const command = decodeCommand(root.get("command"));
  const idempotencyKey = decodeOwnerPart(root.get("idempotencyKey"));
  if (!store || !owner || !rewindId || !command || !idempotencyKey) return invalid();

  let row: StoredEnvelope<RewindEntryStoreEnvelopeV1> | null;
  try {
    row = await loadRow(store, owner, rewindId);
  } catch {
    return invalid();
  }
  if (row !== null) {
    if (!sameOwner(row.value.owner, owner) || row.value.rewindId !== rewindId) {
      return invalid();
    }
    if (row.value.lastCommand.idempotencyKey === idempotencyKey) {
      if (isReplay(row.value.lastCommand, idempotencyKey, command)) {
        return replayValue(row);
      }
      return conflict();
    }
  }

  const transitioned = transitionRewindV1(Object.freeze({
    record: row === null ? null : row.value.record,
    command,
  }));
  if (transitioned.status !== "ok") return transitioned;

  const record = transitioned.value.record;
  const rewindRef = rewindRefOf(rewindId, record);
  const envelope: RewindEntryStoreEnvelopeV1 = Object.freeze({
    schemaVersion: 1 as const,
    owner,
    rewindId,
    record,
    lastCommand: Object.freeze({
      idempotencyKey,
      command,
    }),
  });
  const commitInput = Object.freeze({
    owner,
    kind: ENTRY_KIND,
    id: rewindId,
    expectedRevision: row === null ? 0 : row.ref.revision,
    value: envelope,
    codec: REWIND_ENTRY_STORE_CODEC,
  });
  try {
    const receipt = await store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return okValue(record, rewindRef, receipt.revision);
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") {
      let winner: StoredEnvelope<RewindEntryStoreEnvelopeV1> | null;
      try {
        winner = await loadRow(store, owner, rewindId);
      } catch {
        return stale();
      }
      if (winner !== null && isReplay(winner.value.lastCommand, idempotencyKey, command)) {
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
