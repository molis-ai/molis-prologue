import type { ExactRef } from "../../../kernel/identity.js";
import {
  prepareBoardGoalPersistIntentV1,
  type BoardGoalPersistCommandV1,
  type BoardGoalPersistIntentV1,
} from "../domain/goal-persist-intent.js";

export type BoardMutationReceiptV1 = Readonly<{
  readonly ref: ExactRef<"board-mutation-receipt">;
  readonly boardRef: ExactRef<"task-board">;
  readonly boardRevision: number;
  readonly changedNodeRefs: readonly ExactRef<"task-node">[];
  readonly eventCursor: string;
}>;

export type TaskBoardErrorCodeV1 =
  | "FAILURE_POLICY_INVALID"
  | "DEPENDENCY_INVALID"
  | "BOARD_CYCLE"
  | "LIMIT_INVALID"
  | "GOAL_INVALID"
  | "GOAL_CONSTRAINT_INVALID"
  | "GOAL_BUDGET_INVALID"
  | "GOAL_NOT_SET"
  | "BOARD_LIMIT_EXCEEDED"
  | "BOARD_NOT_FOUND"
  | "BOARD_REVISION_CONFLICT"
  | "NODE_TRANSITION_INVALID"
  | "IDEMPOTENCY_CONFLICT"
  | "BOARD_SNAPSHOT_CORRUPT"
  | "BOARD_MIGRATION_REQUIRED"
  | "AGENT_INPUT_INVALID"
  | "RUN_NOT_FOUND"
  | "CURSOR_INVALID"
  | "EVENT_INVALID"
  | "EVENT_GAP"
  | "EVENT_SEQUENCE_CONFLICT"
  | "RECONCILIATION_REQUIRED"
  | "HOST_RESPONSE_INVALID"
  | "CLOCK_UNSAFE"
  | "STORAGE_CORRUPT"
  | "STORAGE_UNAVAILABLE"
  | "LEASE_HELD"
  | "LEASE_LOST"
  | "SUBSCRIPTION_INVALID"
  | "SUBSCRIPTION_LIMIT_EXCEEDED"
  | "SUBSCRIPTION_CONCURRENT_NEXT"
  | "SUBSCRIPTION_UNAVAILABLE"
  | "SUBSCRIPTION_OVERFLOW"
  | "SUBSCRIPTION_CANCELLED";

export type TaskBoardResultV1<T> =
  | Readonly<{ readonly status: "ok"; readonly value: T }>
  | Readonly<{
      readonly status: "error";
      readonly code: TaskBoardErrorCodeV1;
      readonly currentRevision?: number;
      readonly ref?: ExactRef<"task-board" | "task-node">;
    }>;

export type PreparedGoalMutationInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly command: BoardGoalPersistCommandV1;
  readonly idempotencyKey: string;
  readonly expectedRevision: number;
  readonly persistIntent: BoardGoalPersistIntentV1;
}>;

export interface PreparedGoalMutationPort {
  mutateGoal(input: PreparedGoalMutationInputV1): Promise<TaskBoardResultV1<BoardMutationReceiptV1>>;
}

const ROOT_KEYS = Object.freeze(["application", "command", "envelope"] as const);
const FORBIDDEN = Object.freeze([
  "store",
  "runtimeOwner",
  "owner",
  "codec",
  "execute",
  "path",
  "cursor",
  "callback",
  "grant",
  "latest",
  "current",
  "fingerprint",
] as const);
const COMMANDS = Object.freeze(["set", "update", "clear"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);

function invalid(): TaskBoardResultV1<BoardMutationReceiptV1> {
  return Object.freeze({ status: "error" as const, code: "GOAL_INVALID" as const });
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

function decodeApplication(value: unknown): PreparedGoalMutationPort | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const mutateGoal = Reflect.get(value, "mutateGoal");
    if (typeof mutateGoal !== "function") return undefined;
  } catch {
    return undefined;
  }
  return value as PreparedGoalMutationPort;
}

function readEnvelopeField(envelope: unknown, key: string): unknown {
  if (typeof envelope !== "object" || envelope === null) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(envelope, key);
    if (descriptor === undefined || !isDataDescriptor(descriptor) || descriptor.enumerable !== true) {
      return undefined;
    }
    return descriptor.value;
  } catch {
    return undefined;
  }
}

function refsEqual(left: ExactRef<"task-board">, right: unknown): boolean {
  const closed = readClosedOwn(right, REF_KEYS);
  if (!closed || closed.size !== 3) return false;
  return (
    closed.get("kind") === left.kind &&
    closed.get("id") === left.id &&
    closed.get("revision") === left.revision
  );
}

export async function persistBoardGoalWriteV1(
  input: unknown,
): Promise<TaskBoardResultV1<BoardMutationReceiptV1>> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== 3) return invalid();
  const application = decodeApplication(root.get("application"));
  const command = root.get("command");
  const envelope = root.get("envelope");
  if (!application || typeof command !== "string" || !(COMMANDS as readonly string[]).includes(command)) {
    return invalid();
  }
  const prepared = prepareBoardGoalPersistIntentV1(Object.freeze({ command, envelope }));
  if (prepared.status !== "ok") {
    return Object.freeze({ status: "error" as const, code: prepared.code });
  }
  const idempotencyKey = readEnvelopeField(envelope, "idempotencyKey");
  const expectedRevision = readEnvelopeField(envelope, "expectedRevision");
  if (typeof idempotencyKey !== "string" || typeof expectedRevision !== "number") return invalid();
  if (prepared.value.persistIntent.command !== command) return invalid();
  if (!refsEqual(prepared.value.persistIntent.boardRef, readEnvelopeField(envelope, "boardRef"))) {
    return invalid();
  }
  if (prepared.value.persistIntent.boardRef.revision !== expectedRevision) return invalid();
  try {
    return await application.mutateGoal(
      Object.freeze({
        schemaVersion: 1 as const,
        command: command as BoardGoalPersistCommandV1,
        idempotencyKey,
        expectedRevision,
        persistIntent: prepared.value.persistIntent,
      }),
    );
  } catch {
    return Object.freeze({ status: "error" as const, code: "STORAGE_UNAVAILABLE" as const });
  }
}
