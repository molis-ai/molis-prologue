export type FiniteStepDeadlineValueV1 = Readonly<{
  readonly deadlineMs: number;
}>;

export type FiniteStepDeadlineErrorCodeV1 = "SKILL_INVALID_MANIFEST" | "SKILL_LIMIT_EXCEEDED";

export type FiniteStepDeadlineResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: FiniteStepDeadlineValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: FiniteStepDeadlineErrorCodeV1 }>;

export const FINITE_STEP_DEADLINE_MS_MIN = 1;
export const FINITE_STEP_DEADLINE_MS_MAX = 300000;

const ROOT_KEYS = Object.freeze(["deadlineMs"] as const);
const FORBIDDEN = Object.freeze([
  "onError",
  "dependsOn",
  "compensationStepId",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "steps",
] as const);

function invalid(): FiniteStepDeadlineResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
}

function exceeded(): FiniteStepDeadlineResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_LIMIT_EXCEEDED" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isLimitInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0)
  );
}

function readClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

export function validateFiniteStepDeadlineV1(input: unknown): FiniteStepDeadlineResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const deadlineMs = root.get("deadlineMs");
    if (!isLimitInteger(deadlineMs)) return invalid();
    if (deadlineMs < FINITE_STEP_DEADLINE_MS_MIN || deadlineMs > FINITE_STEP_DEADLINE_MS_MAX) {
      return exceeded();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ deadlineMs }),
    });
  } catch {
    return invalid();
  }
}
