import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { prepareBoardClearGoalV1 } from "./clear-goal.js";
import type { GoalBudgetCeilingV1, GoalConstraintV1, GoalVerificationSpecV1 } from "./goal-closed-types.js";
import { prepareBoardSetGoalV1 } from "./set-goal.js";
import type { ExactRef } from "../../../kernel/identity.js";

export type BoardGoalPersistCommandV1 = "set" | "update" | "clear";

export type BoardGoalPersistIntentV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly kind: "task-board-entry";
  readonly codecId: "task-board-entry-v1";
  readonly command: BoardGoalPersistCommandV1;
  readonly boardRef: ExactRef<"task-board">;
  readonly inputFingerprint: `sha256:${string}`;
  readonly goal?: Readonly<{
    readonly outcome: string;
    readonly constraints: readonly GoalConstraintV1[];
    readonly verification: GoalVerificationSpecV1;
    readonly budgetCeiling?: GoalBudgetCeilingV1;
  }>;
}>;

export type BoardGoalPersistIntentValueV1 = Readonly<{
  readonly kind: "task-board-entry";
  readonly codecId: "task-board-entry-v1";
  readonly command: BoardGoalPersistCommandV1;
  readonly boardRef: ExactRef<"task-board">;
  readonly inputFingerprint: `sha256:${string}`;
  readonly persistIntent: BoardGoalPersistIntentV1;
}>;

export type BoardGoalPersistIntentErrorCodeV1 =
  | "GOAL_INVALID"
  | "GOAL_CONSTRAINT_INVALID"
  | "GOAL_BUDGET_INVALID";

export type BoardGoalPersistIntentResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: BoardGoalPersistIntentValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: BoardGoalPersistIntentErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["command", "envelope"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "cursor",
  "callback",
  "grant",
  "latest",
  "owner",
  "store",
  "current",
  "fingerprint",
] as const);
const COMMANDS = Object.freeze(["set", "update", "clear"] as const);
const ENTRY_KIND = "task-board-entry";
const CODEC_ID = "task-board-entry-v1";
const INPUT_TAG = "prologue.taskboard.goal.v1\0";
const TEXT_ENCODER = new TextEncoder();
const ENCODING_LIMITS = Object.freeze({
  maxDepth: 16,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 128,
  maxStringUtf8Bytes: 16384,
  maxCanonicalBytes: 65536,
});

function invalid(): BoardGoalPersistIntentResultV1 {
  return Object.freeze({ status: "error" as const, code: "GOAL_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isCommand(value: unknown): value is BoardGoalPersistCommandV1 {
  return typeof value === "string" && (COMMANDS as readonly string[]).includes(value);
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[] = FORBIDDEN,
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

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, bytes.byteLength, false);
  out.set(bytes, 4);
  return out;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function fingerprintValue(value: unknown): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1(
    Object.freeze({
      schemaVersion: 1,
      value,
      limits: ENCODING_LIMITS,
    }),
  );
  if (encoded.status !== "valid") return undefined;
  return sha256Digest(concat([TEXT_ENCODER.encode(INPUT_TAG), frame(encoded.bytes)]));
}

export function prepareBoardGoalPersistIntentV1(input: unknown): BoardGoalPersistIntentResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 2) return invalid();
    const command = root.get("command");
    if (!isCommand(command)) return invalid();
    const envelope = root.get("envelope");
    if (command === "clear") {
      const cleared = prepareBoardClearGoalV1(envelope);
      if (cleared.status !== "ok") {
        return Object.freeze({ status: "error" as const, code: cleared.code });
      }
      const payload = Object.freeze({
        command,
        boardRef: {
          kind: cleared.value.boardRef.kind,
          id: cleared.value.boardRef.id,
          revision: cleared.value.boardRef.revision,
        },
      });
      const inputFingerprint = fingerprintValue(payload);
      if (inputFingerprint === undefined) return invalid();
      const persistIntent = Object.freeze({
        schemaVersion: 1 as const,
        kind: ENTRY_KIND,
        codecId: CODEC_ID,
        command,
        boardRef: cleared.value.boardRef,
        inputFingerprint,
      });
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          kind: ENTRY_KIND,
          codecId: CODEC_ID,
          command,
          boardRef: cleared.value.boardRef,
          inputFingerprint,
          persistIntent,
        }),
      });
    }
    const prepared = prepareBoardSetGoalV1(envelope);
    if (prepared.status !== "ok") {
      return Object.freeze({ status: "error" as const, code: prepared.code });
    }
    const goalPayload: {
      outcome: string;
      constraints: readonly GoalConstraintV1[];
      verification: GoalVerificationSpecV1;
      budgetCeiling?: GoalBudgetCeilingV1;
    } = {
      outcome: prepared.value.goal.outcome,
      constraints: prepared.value.goal.constraints,
      verification: prepared.value.goal.verification,
    };
    if (prepared.value.goal.budgetCeiling !== undefined) {
      goalPayload.budgetCeiling = prepared.value.goal.budgetCeiling;
    }
    const payload = Object.freeze({
      command,
      boardRef: {
        kind: prepared.value.boardRef.kind,
        id: prepared.value.boardRef.id,
        revision: prepared.value.boardRef.revision,
      },
      goal: Object.freeze(goalPayload),
    });
    const inputFingerprint = fingerprintValue(payload);
    if (inputFingerprint === undefined) return invalid();
    const persistIntent = Object.freeze({
      schemaVersion: 1 as const,
      kind: ENTRY_KIND,
      codecId: CODEC_ID,
      command,
      boardRef: prepared.value.boardRef,
      inputFingerprint,
      goal: prepared.value.goal,
    });
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        kind: ENTRY_KIND,
        codecId: CODEC_ID,
        command,
        boardRef: prepared.value.boardRef,
        inputFingerprint,
        persistIntent,
      }),
    });
  } catch {
    return invalid();
  }
}
