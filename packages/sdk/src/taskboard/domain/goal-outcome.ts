export type GoalOutcomeValueV1 = Readonly<{
  readonly outcome: string;
}>;

export type GoalOutcomeResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: GoalOutcomeValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "GOAL_INVALID" }>;

const ROOT_KEYS = Object.freeze(["outcome"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "cursor",
  "fingerprint",
  "callback",
  "grant",
  "constraints",
  "verification",
  "budgetCeiling",
  "latest",
  "owner",
] as const);
const TEXT_ENCODER = new TextEncoder();
const OUTCOME_MAX = 1024;

function invalid(): GoalOutcomeResultV1 {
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

function isOutcome(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= OUTCOME_MAX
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

export function validateGoalOutcomeV1(input: unknown): GoalOutcomeResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1) return invalid();
    const outcome = root.get("outcome");
    if (!isOutcome(outcome)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        outcome,
      }),
    });
  } catch {
    return invalid();
  }
}
