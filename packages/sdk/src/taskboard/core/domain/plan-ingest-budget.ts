import {
  validatePlanIngestHashV1,
  type PlanIngestHashResultV1,
  type PlanIngestHashValueV1,
} from "./plan-ingest-hash.js";

export type PlanIngestBudgetValueV1 = Readonly<{
  readonly nodes: PlanIngestHashValueV1["nodes"];
  readonly dependencies: PlanIngestHashValueV1["dependencies"];
  readonly runRef: PlanIngestHashValueV1["runRef"];
  readonly turnRef: PlanIngestHashValueV1["turnRef"];
  readonly planResourceRef: PlanIngestHashValueV1["planResourceRef"];
  readonly failurePolicy: PlanIngestHashValueV1["failurePolicy"];
  readonly idempotencyKey: string;
  readonly planHash: string;
  readonly budget: Readonly<{
    readonly maxIterations: number;
    readonly maxInputTokens: number;
    readonly maxOutputTokens: number;
    readonly maxCostMicrounits?: number;
    readonly wallTimeMs: number;
  }>;
}>;

export type PlanIngestBudgetResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PlanIngestBudgetValueV1 }>
  | Extract<PlanIngestHashResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "nodes",
  "dependencies",
  "runRef",
  "turnRef",
  "planResourceRef",
  "failurePolicy",
  "idempotencyKey",
  "planHash",
  "budget",
] as const);
const BUDGET_KEYS = Object.freeze([
  "maxIterations",
  "maxInputTokens",
  "maxOutputTokens",
  "maxCostMicrounits",
  "wallTimeMs",
] as const);
const FORBIDDEN = Object.freeze([
  "persist",
  "boardRef",
  "expectedBoardRevision",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const ITERATION_MAX = 256;
const TOKEN_MAX = 2000000;
const COST_MAX = 9007199254740991;
const WALL_MIN = 1000;
const WALL_MAX = 86400000;

function invalid(): PlanIngestBudgetResultV1 {
  return Object.freeze({ status: "error" as const, code: "PLAN_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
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

function readBudget(input: unknown): PlanIngestBudgetValueV1["budget"] | undefined {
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
  const budget: {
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
    budget.maxCostMicrounits = maxCostMicrounits;
  }
  return Object.freeze(budget);
}

export function validatePlanIngestBudgetV1(input: unknown): PlanIngestBudgetResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 9) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const hashed = validatePlanIngestHashV1(
      Object.freeze({
        nodes: root.get("nodes"),
        dependencies: root.get("dependencies"),
        runRef: root.get("runRef"),
        turnRef: root.get("turnRef"),
        planResourceRef: root.get("planResourceRef"),
        failurePolicy: root.get("failurePolicy"),
        idempotencyKey: root.get("idempotencyKey"),
        planHash: root.get("planHash"),
      }),
    );
    if (hashed.status === "error") return hashed;
    const budget = readBudget(root.get("budget"));
    if (budget === undefined) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        nodes: hashed.value.nodes,
        dependencies: hashed.value.dependencies,
        runRef: hashed.value.runRef,
        turnRef: hashed.value.turnRef,
        planResourceRef: hashed.value.planResourceRef,
        failurePolicy: hashed.value.failurePolicy,
        idempotencyKey: hashed.value.idempotencyKey,
        planHash: hashed.value.planHash,
        budget,
      }),
    });
  } catch {
    return invalid();
  }
}
