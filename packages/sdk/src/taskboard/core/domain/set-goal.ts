import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateGoalClosedTypesV1,
  type GoalBudgetCeilingV1,
  type GoalConstraintV1,
  type GoalVerificationSpecV1,
} from "./goal-closed-types.js";
import { validateGoalOutcomeV1 } from "./goal-outcome.js";

export type BoardSetGoalErrorCodeV1 =
  | "GOAL_INVALID"
  | "GOAL_CONSTRAINT_INVALID"
  | "GOAL_BUDGET_INVALID";

export type BoardSetGoalValueV1 = Readonly<{
  readonly boardRef: ExactRef<"task-board">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
  readonly goal: Readonly<{
    readonly outcome: string;
    readonly constraints: readonly GoalConstraintV1[];
    readonly verification: GoalVerificationSpecV1;
    readonly budgetCeiling?: GoalBudgetCeilingV1;
  }>;
}>;

export type BoardSetGoalResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: BoardSetGoalValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: BoardSetGoalErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "boardRef",
  "expectedRevision",
  "idempotencyKey",
  "goal",
] as const);
const GOAL_KEYS = Object.freeze([
  "outcome",
  "constraints",
  "verification",
  "budgetCeiling",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "cursor",
  "fingerprint",
  "callback",
  "grant",
  "latest",
  "owner",
  "kind",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();
const BOARD_KIND = "task-board";

function invalid(): BoardSetGoalResultV1 {
  return Object.freeze({ status: "error" as const, code: "GOAL_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isBoundedText(
  value: unknown,
  minimum: number,
  maximum: number,
): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= minimum &&
    utf8Length(value) <= maximum
  );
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

function readExactRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== expectedKind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: expectedKind, id, revision });
}

export function prepareBoardSetGoalV1(input: unknown): BoardSetGoalResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size < 4) return invalid();
    const boardRef = readExactRef(root.get("boardRef"), BOARD_KIND);
    const expectedRevision = root.get("expectedRevision");
    const idempotencyKey = root.get("idempotencyKey");
    if (!boardRef) return invalid();
    if (!isExactRevision(expectedRevision)) return invalid();
    if (!isBoundedText(idempotencyKey, 1, 256)) return invalid();
    const goalRoot = readClosedOwn(root.get("goal"), GOAL_KEYS, Object.freeze([]));
    if (!goalRoot) return invalid();
    const outcomeResult = validateGoalOutcomeV1({ outcome: goalRoot.get("outcome") });
    if (outcomeResult.status !== "ok") {
      return Object.freeze({ status: "error" as const, code: outcomeResult.code });
    }
    const closed: {
      constraints: unknown;
      verification: unknown;
      budgetCeiling?: unknown;
    } = {
      constraints: goalRoot.get("constraints"),
      verification: goalRoot.get("verification"),
    };
    if (goalRoot.has("budgetCeiling")) {
      closed.budgetCeiling = goalRoot.get("budgetCeiling");
    }
    const closedResult = validateGoalClosedTypesV1(closed);
    if (closedResult.status !== "ok") {
      return Object.freeze({ status: "error" as const, code: closedResult.code });
    }
    const goal: {
      outcome: string;
      constraints: readonly GoalConstraintV1[];
      verification: GoalVerificationSpecV1;
      budgetCeiling?: GoalBudgetCeilingV1;
    } = {
      outcome: outcomeResult.value.outcome,
      constraints: closedResult.value.constraints,
      verification: closedResult.value.verification,
    };
    if (closedResult.value.budgetCeiling !== undefined) {
      goal.budgetCeiling = closedResult.value.budgetCeiling;
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        boardRef,
        expectedRevision,
        idempotencyKey,
        goal: Object.freeze(goal),
      }) as BoardSetGoalValueV1,
    });
  } catch {
    return invalid();
  }
}
