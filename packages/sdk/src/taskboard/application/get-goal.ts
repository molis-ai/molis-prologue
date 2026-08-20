import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../kernel/identity.js";
import type { AtomicStorePort, StoredEnvelope } from "../../kernel/store.js";
import {
  TASK_BOARD_ENTRY_STORE_CODEC,
  type PersistBoardGoalWriteValueV1,
  type TaskBoardEntryStoreEnvelopeV1,
} from "./persist-goal.js";

export type GetBoardGoalWriteResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistBoardGoalWriteValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: "GOAL_INVALID" | "BOARD_NOT_FOUND";
    }>;

const ROOT_KEYS = Object.freeze(["store", "runtimeOwner", "boardRef"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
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
  "command",
  "envelope",
  "goal",
] as const);
const ENTRY_KIND = "task-board-entry";
const BOARD_KIND = "task-board";
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();

function invalid(): GetBoardGoalWriteResultV1 {
  return Object.freeze({ status: "error" as const, code: "GOAL_INVALID" as const });
}

function notFound(): GetBoardGoalWriteResultV1 {
  return Object.freeze({ status: "error" as const, code: "BOARD_NOT_FOUND" as const });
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

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= 256 &&
    ID_PATTERN.test(value)
  );
}

function isExactRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= REVISION_MAX
  );
}

function decodeBoardRef(value: unknown): ExactRef<"task-board"> | undefined {
  const closed = readClosedOwn(value, REF_KEYS);
  if (!closed || closed.size !== REF_KEYS.length) return undefined;
  const kind = closed.get("kind");
  const id = closed.get("id");
  const revision = closed.get("revision");
  if (kind !== BOARD_KIND || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: "task-board" as const, id, revision });
}

function readRefPart(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    return Object.getOwnPropertyDescriptor(value, key)?.value;
  } catch {
    return undefined;
  }
}

function refsAlign(
  request: ExactRef<"task-board">,
  envelopeRef: unknown,
  persistRef: unknown,
): boolean {
  const envelopeKind = readRefPart(envelopeRef, "kind");
  const envelopeId = readRefPart(envelopeRef, "id");
  const envelopeRevision = readRefPart(envelopeRef, "revision");
  const persistKind = readRefPart(persistRef, "kind");
  const persistId = readRefPart(persistRef, "id");
  const persistRevision = readRefPart(persistRef, "revision");
  return (
    envelopeKind === BOARD_KIND &&
    persistKind === BOARD_KIND &&
    envelopeId === request.id &&
    persistId === request.id &&
    envelopeRevision === persistRevision &&
    request.revision === persistRevision
  );
}

function okValue(
  persistIntent: TaskBoardEntryStoreEnvelopeV1["persistIntent"],
  boardRef: ExactRef<"task-board">,
  storeRevision: number,
): GetBoardGoalWriteResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ persistIntent, boardRef, storeRevision }),
  });
}

export async function getBoardGoalWriteV1(input: unknown): Promise<GetBoardGoalWriteResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const boardRef = decodeBoardRef(root.get("boardRef"));
  if (!store || !owner || !boardRef) return invalid();

  let row: StoredEnvelope<TaskBoardEntryStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: ENTRY_KIND,
      id: boardRef.id,
      codec: TASK_BOARD_ENTRY_STORE_CODEC,
    });
  } catch {
    return invalid();
  }

  if (row === null) return notFound();
  const envelope = row.value;
  if (!refsAlign(boardRef, envelope.boardRef, envelope.persistIntent.boardRef)) {
    return notFound();
  }

  return okValue(envelope.persistIntent, envelope.boardRef, row.ref.revision);
}
