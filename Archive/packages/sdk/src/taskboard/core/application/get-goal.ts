import type { ExactRef } from "../../../kernel/identity.js";
import type { BoardGoalPersistIntentV1 } from "../domain/goal-persist-intent.js";
import type { GoalSpecV1 } from "./board-codec.js";
import type { TaskBoardErrorCodeV1, TaskBoardResultV1 } from "./persist-goal.js";

export type GetBoardGoalValueV1 =
  | Readonly<{
      readonly goal: GoalSpecV1;
      readonly boardRef: ExactRef<"task-board">;
      readonly storeRevision: number;
    }>
  | Readonly<{
      readonly persistIntent: BoardGoalPersistIntentV1;
      readonly boardRef: ExactRef<"task-board">;
      readonly storeRevision: number;
    }>;

export interface BoardGoalQueryPort {
  getGoal(
    input: Readonly<{ readonly boardRef: ExactRef<"task-board"> }>,
  ): Promise<TaskBoardResultV1<GetBoardGoalValueV1>>;
}

const ROOT_KEYS = Object.freeze(["application", "boardRef"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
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
  "command",
  "envelope",
  "goal",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();

function invalid(): TaskBoardResultV1<GetBoardGoalValueV1> {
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

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function decodeApplication(value: unknown): BoardGoalQueryPort | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const getGoal = Reflect.get(value, "getGoal");
    if (typeof getGoal !== "function") return undefined;
  } catch {
    return undefined;
  }
  return value as BoardGoalQueryPort;
}

function decodeBoardRef(value: unknown): ExactRef<"task-board"> | undefined {
  const closed = readClosedOwn(value, REF_KEYS);
  if (!closed || closed.size !== REF_KEYS.length) return undefined;
  const kind = closed.get("kind");
  const id = closed.get("id");
  const revision = closed.get("revision");
  if (kind !== "task-board" || typeof id !== "string" || typeof revision !== "number") return undefined;
  if (
    utf8Length(id) < 1 ||
    utf8Length(id) > 256 ||
    !ID_PATTERN.test(id) ||
    !Number.isInteger(revision) ||
    !Number.isSafeInteger(revision) ||
    Object.is(revision, -0) ||
    revision < 1 ||
    revision > REVISION_MAX
  ) {
    return undefined;
  }
  return Object.freeze({ kind: "task-board" as const, id, revision });
}

export async function getBoardGoalWriteV1(
  input: unknown,
): Promise<TaskBoardResultV1<GetBoardGoalValueV1>> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const application = decodeApplication(root.get("application"));
  const boardRef = decodeBoardRef(root.get("boardRef"));
  if (!application || !boardRef) return invalid();
  try {
    return await application.getGoal(Object.freeze({ boardRef }));
  } catch {
    return Object.freeze({ status: "error" as const, code: "STORAGE_UNAVAILABLE" as const });
  }
}
