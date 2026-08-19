export type GoalConstraintV1 = Readonly<{
  readonly summary: string;
}>;

export type GoalVerificationSpecV1 = Readonly<{
  readonly algorithm: "goal-v1";
}>;

export type GoalBudgetCeilingV1 = Readonly<{
  readonly maxIterations: number;
  readonly maxInputTokens: number;
  readonly maxOutputTokens: number;
  readonly maxCostMicrounits?: number;
  readonly wallTimeMs: number;
}>;

export type GoalClosedTypesValueV1 = Readonly<{
  readonly constraints: readonly GoalConstraintV1[];
  readonly verification: GoalVerificationSpecV1;
  readonly budgetCeiling?: GoalBudgetCeilingV1;
}>;

export type GoalClosedTypesErrorCodeV1 =
  | "GOAL_INVALID"
  | "GOAL_CONSTRAINT_INVALID"
  | "GOAL_BUDGET_INVALID";

export type GoalClosedTypesResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: GoalClosedTypesValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: GoalClosedTypesErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["constraints", "verification", "budgetCeiling"] as const);
const CONSTRAINT_KEYS = Object.freeze(["summary"] as const);
const VERIFICATION_KEYS = Object.freeze(["algorithm"] as const);
const BUDGET_KEYS = Object.freeze([
  "maxIterations",
  "maxInputTokens",
  "maxOutputTokens",
  "maxCostMicrounits",
  "wallTimeMs",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "cursor",
  "fingerprint",
  "callback",
  "grant",
  "outcome",
  "latest",
  "owner",
] as const);
const TEXT_ENCODER = new TextEncoder();
const SUMMARY_MAX = 1024;
const CONSTRAINT_LIMIT = 32;
const ALGORITHM = "goal-v1";
const ITERATION_MAX = 256;
const TOKEN_MAX = 2000000;
const COST_MAX = 9007199254740991;
const WALL_MIN = 1000;
const WALL_MAX = 86400000;

function invalidRoot(): GoalClosedTypesResultV1 {
  return Object.freeze({ status: "error" as const, code: "GOAL_INVALID" as const });
}

function invalidConstraint(): GoalClosedTypesResultV1 {
  return Object.freeze({ status: "error" as const, code: "GOAL_CONSTRAINT_INVALID" as const });
}

function invalidBudget(): GoalClosedTypesResultV1 {
  return Object.freeze({ status: "error" as const, code: "GOAL_BUDGET_INVALID" as const });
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

function isSummary(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= SUMMARY_MAX
  );
}

function isBoundedInt(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum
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

function readDenseArray(value: unknown, maxLength: number): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  if (value.length > maxLength) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(value);
    const expectedKeys = Array.from({ length: value.length }, (_, index) => String(index));
    expectedKeys.push("length");
    if (
      ownKeys.length !== expectedKeys.length ||
      ownKeys.some((key) => !expectedKeys.includes(String(key)))
    ) {
      return undefined;
    }
    const items: unknown[] = [];
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      items.push(descriptor.value);
    }
    return items;
  } catch {
    return undefined;
  }
}

function readConstraint(input: unknown): GoalConstraintV1 | undefined {
  const values = readClosedOwn(input, CONSTRAINT_KEYS, Object.freeze([]));
  if (!values || values.size !== 1) return undefined;
  const summary = values.get("summary");
  if (!isSummary(summary)) return undefined;
  return Object.freeze({ summary });
}

function readConstraints(input: unknown): readonly GoalConstraintV1[] | undefined {
  const raw = readDenseArray(input, CONSTRAINT_LIMIT);
  if (raw === undefined) return undefined;
  const items: GoalConstraintV1[] = [];
  for (const item of raw) {
    const constraint = readConstraint(item);
    if (!constraint) return undefined;
    items.push(constraint);
  }
  return Object.freeze(items);
}

function readVerification(input: unknown): GoalVerificationSpecV1 | undefined {
  const values = readClosedOwn(input, VERIFICATION_KEYS, Object.freeze([]));
  if (!values || values.size !== 1) return undefined;
  if (values.get("algorithm") !== ALGORITHM) return undefined;
  return Object.freeze({ algorithm: ALGORITHM });
}

function readBudget(input: unknown): GoalBudgetCeilingV1 | undefined {
  const values = readClosedOwn(input, BUDGET_KEYS, Object.freeze([]));
  if (!values) return undefined;
  if (
    !values.has("maxIterations") ||
    !values.has("maxInputTokens") ||
    !values.has("maxOutputTokens") ||
    !values.has("wallTimeMs")
  ) {
    return undefined;
  }
  const maxIterations = values.get("maxIterations");
  const maxInputTokens = values.get("maxInputTokens");
  const maxOutputTokens = values.get("maxOutputTokens");
  const wallTimeMs = values.get("wallTimeMs");
  if (!isBoundedInt(maxIterations, 1, ITERATION_MAX)) return undefined;
  if (!isBoundedInt(maxInputTokens, 1, TOKEN_MAX)) return undefined;
  if (!isBoundedInt(maxOutputTokens, 1, TOKEN_MAX)) return undefined;
  if (!isBoundedInt(wallTimeMs, WALL_MIN, WALL_MAX)) return undefined;
  const ceiling: {
    maxIterations: number;
    maxInputTokens: number;
    maxOutputTokens: number;
    maxCostMicrounits?: number;
    wallTimeMs: number;
  } = {
    maxIterations,
    maxInputTokens,
    maxOutputTokens,
    wallTimeMs,
  };
  if (values.has("maxCostMicrounits")) {
    const maxCostMicrounits = values.get("maxCostMicrounits");
    if (!isBoundedInt(maxCostMicrounits, 0, COST_MAX)) return undefined;
    ceiling.maxCostMicrounits = maxCostMicrounits;
  }
  return Object.freeze(ceiling) as GoalBudgetCeilingV1;
}

export function validateGoalClosedTypesV1(input: unknown): GoalClosedTypesResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root) return invalidRoot();
    if (!root.has("constraints")) return invalidConstraint();
    if (!root.has("verification")) return invalidRoot();
    const constraints = readConstraints(root.get("constraints"));
    if (!constraints) return invalidConstraint();
    const verification = readVerification(root.get("verification"));
    if (!verification) return invalidRoot();
    const value: {
      constraints: readonly GoalConstraintV1[];
      verification: GoalVerificationSpecV1;
      budgetCeiling?: GoalBudgetCeilingV1;
    } = {
      constraints,
      verification,
    };
    if (root.has("budgetCeiling")) {
      const budgetCeiling = readBudget(root.get("budgetCeiling"));
      if (!budgetCeiling) return invalidBudget();
      value.budgetCeiling = budgetCeiling;
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze(value) as GoalClosedTypesValueV1,
    });
  } catch {
    return invalidRoot();
  }
}
