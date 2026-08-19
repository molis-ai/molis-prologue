export type SubagentBudgetValueV1 = Readonly<{
  readonly maxTurns: number;
  readonly maxModelTokens: number;
  readonly maxToolCalls: number;
  readonly maxDurationMs: number;
}>;

export type SubagentBudgetResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SubagentBudgetValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SUBAGENT_BUDGET_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "maxTurns",
  "maxModelTokens",
  "maxToolCalls",
  "maxDurationMs",
] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "latest",
  "owner",
  "parentDepth",
  "activeChildCount",
] as const);
const MAX_SAFE = 9007199254740991;

function invalid(): SubagentBudgetResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SUBAGENT_BUDGET_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isPositiveSafeInt(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= MAX_SAFE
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

export function validateSubagentBudgetV1(input: unknown): SubagentBudgetResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    const maxTurns = root.get("maxTurns");
    const maxModelTokens = root.get("maxModelTokens");
    const maxToolCalls = root.get("maxToolCalls");
    const maxDurationMs = root.get("maxDurationMs");
    if (
      !isPositiveSafeInt(maxTurns) ||
      !isPositiveSafeInt(maxModelTokens) ||
      !isPositiveSafeInt(maxToolCalls) ||
      !isPositiveSafeInt(maxDurationMs)
    ) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        maxTurns,
        maxModelTokens,
        maxToolCalls,
        maxDurationMs,
      }),
    });
  } catch {
    return invalid();
  }
}
