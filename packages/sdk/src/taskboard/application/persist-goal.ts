import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../kernel/identity.js";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StoredEnvelope,
} from "../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../kernel/store.js";
import {
  prepareBoardGoalPersistIntentV1,
  type BoardGoalPersistCommandV1,
  type BoardGoalPersistIntentErrorCodeV1,
  type BoardGoalPersistIntentV1,
} from "../domain/goal-persist-intent.js";

export type PersistBoardGoalWriteValueV1 = Readonly<{
  readonly persistIntent: BoardGoalPersistIntentV1;
  readonly boardRef: ExactRef<"task-board">;
  readonly storeRevision: number;
}>;

export type PersistBoardGoalWriteErrorCodeV1 =
  | BoardGoalPersistIntentErrorCodeV1
  | "BOARD_REVISION_CONFLICT"
  | "IDEMPOTENCY_CONFLICT";

export type PersistBoardGoalWriteResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistBoardGoalWriteValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: PersistBoardGoalWriteErrorCodeV1 }>;

type LastCommandV1 = Readonly<{
  readonly idempotencyKey: string;
  readonly command: BoardGoalPersistCommandV1;
  readonly inputFingerprint: `sha256:${string}`;
}>;

export type TaskBoardEntryStoreEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly boardRef: ExactRef<"task-board">;
  readonly persistIntent: BoardGoalPersistIntentV1;
  readonly lastCommand: LastCommandV1;
}>;

const ROOT_KEYS = Object.freeze(["store", "runtimeOwner", "command", "envelope"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "cursor",
  "callback",
  "grant",
  "latest",
  "owner",
  "current",
  "fingerprint",
] as const);
const ENTRY_KIND = "task-board-entry";
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const FINGERPRINT_PATTERN = /^sha256:[0-9a-f]{64}$/;
const COMMANDS = Object.freeze(["set", "update", "clear"] as const);

function invalid(): PersistBoardGoalWriteResultV1 {
  return Object.freeze({ status: "error" as const, code: "GOAL_INVALID" as const });
}

function stale(): PersistBoardGoalWriteResultV1 {
  return Object.freeze({ status: "error" as const, code: "BOARD_REVISION_CONFLICT" as const });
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

function readEnvelopeField(envelope: unknown, key: string): unknown {
  if (typeof envelope !== "object" || envelope === null) return undefined;
  return Object.getOwnPropertyDescriptor(envelope, key)?.value;
}

function isCommand(value: unknown): value is BoardGoalPersistCommandV1 {
  return typeof value === "string" && (COMMANDS as readonly string[]).includes(value);
}

function isEnvelope(value: unknown): value is TaskBoardEntryStoreEnvelopeV1 {
  if (typeof value !== "object" || value === null) return false;
  const schemaVersion = Object.getOwnPropertyDescriptor(value, "schemaVersion")?.value;
  const boardRef = Object.getOwnPropertyDescriptor(value, "boardRef")?.value;
  const persistIntent = Object.getOwnPropertyDescriptor(value, "persistIntent")?.value;
  const lastCommand = Object.getOwnPropertyDescriptor(value, "lastCommand")?.value;
  if (schemaVersion !== 1 || typeof boardRef !== "object" || boardRef === null) return false;
  if (typeof persistIntent !== "object" || persistIntent === null) return false;
  if (typeof lastCommand !== "object" || lastCommand === null) return false;
  const id = Object.getOwnPropertyDescriptor(boardRef, "id")?.value;
  const kind = Object.getOwnPropertyDescriptor(boardRef, "kind")?.value;
  const revision = Object.getOwnPropertyDescriptor(boardRef, "revision")?.value;
  const key = Object.getOwnPropertyDescriptor(lastCommand, "idempotencyKey")?.value;
  const command = Object.getOwnPropertyDescriptor(lastCommand, "command")?.value;
  const inputFingerprint = Object.getOwnPropertyDescriptor(lastCommand, "inputFingerprint")?.value;
  return (
    kind === "task-board" &&
    typeof id === "string" &&
    typeof revision === "number" &&
    typeof key === "string" &&
    isCommand(command) &&
    typeof inputFingerprint === "string" &&
    FINGERPRINT_PATTERN.test(inputFingerprint)
  );
}

export const TASK_BOARD_ENTRY_STORE_CODEC: CanonicalStoreCodec<TaskBoardEntryStoreEnvelopeV1> = Object.freeze({
  codecId: "task-board-entry-v1",
  codecVersion: 1,
  encode(value: Readonly<TaskBoardEntryStoreEnvelopeV1>): Uint8Array {
    if (!isEnvelope(value)) throw Object.freeze({ code: "GOAL_INVALID" });
    return TEXT_ENCODER.encode(JSON.stringify(value));
  },
  decode(bytes: Uint8Array): Readonly<TaskBoardEntryStoreEnvelopeV1> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(TEXT_DECODER.decode(bytes));
    } catch {
      throw Object.freeze({ code: "GOAL_INVALID" });
    }
    if (!isEnvelope(parsed)) throw Object.freeze({ code: "GOAL_INVALID" });
    return parsed;
  },
});

function okValue(
  persistIntent: BoardGoalPersistIntentV1,
  boardRef: ExactRef<"task-board">,
  storeRevision: number,
): PersistBoardGoalWriteResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ persistIntent, boardRef, storeRevision }),
  });
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

export async function persistBoardGoalWriteV1(input: unknown): Promise<PersistBoardGoalWriteResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== 4) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  if (!store || !owner) return invalid();
  const command = root.get("command");
  const envelope = root.get("envelope");
  const prepared = prepareBoardGoalPersistIntentV1(Object.freeze({ command, envelope }));
  if (prepared.status !== "ok") {
    return Object.freeze({ status: "error" as const, code: prepared.code });
  }
  const idempotencyKey = readEnvelopeField(envelope, "idempotencyKey");
  const expectedRevision = readEnvelopeField(envelope, "expectedRevision");
  if (typeof idempotencyKey !== "string" || typeof expectedRevision !== "number") return invalid();

  let row: StoredEnvelope<TaskBoardEntryStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: ENTRY_KIND,
      id: prepared.value.boardRef.id,
      codec: TASK_BOARD_ENTRY_STORE_CODEC,
    });
  } catch {
    return invalid();
  }

  if (row !== null) {
    if (
      row.value.lastCommand.idempotencyKey === idempotencyKey &&
      row.value.lastCommand.inputFingerprint === prepared.value.inputFingerprint &&
      row.value.lastCommand.command === prepared.value.command
    ) {
      return okValue(row.value.persistIntent, row.value.boardRef, row.ref.revision);
    }
    if (row.value.lastCommand.idempotencyKey === idempotencyKey) {
      return Object.freeze({ status: "error" as const, code: "IDEMPOTENCY_CONFLICT" as const });
    }
    if (expectedRevision !== row.ref.revision) return stale();
  }

  const stored: TaskBoardEntryStoreEnvelopeV1 = Object.freeze({
    schemaVersion: 1 as const,
    boardRef: prepared.value.boardRef,
    persistIntent: prepared.value.persistIntent,
    lastCommand: Object.freeze({
      idempotencyKey,
      command: prepared.value.command,
      inputFingerprint: prepared.value.inputFingerprint,
    }),
  });
  const commitInput = Object.freeze({
    owner,
    kind: ENTRY_KIND,
    id: prepared.value.boardRef.id,
    expectedRevision: row === null ? 0 : row.ref.revision,
    value: stored,
    codec: TASK_BOARD_ENTRY_STORE_CODEC,
  });
  try {
    const receipt = await store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return okValue(prepared.value.persistIntent, prepared.value.boardRef, receipt.revision);
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") return stale();
    if (code === "IDEMPOTENCY_CONFLICT") {
      return Object.freeze({ status: "error" as const, code: "IDEMPOTENCY_CONFLICT" as const });
    }
    return invalid();
  }
}
