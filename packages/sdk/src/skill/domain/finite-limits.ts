export type FiniteSkillLimitsV1 = Readonly<{
  readonly totalSteps: number;
  readonly modelCalls: number;
  readonly capabilityCalls: number;
}>;

export type FiniteSkillLimitsErrorCodeV1 = "SKILL_INVALID_MANIFEST" | "SKILL_LIMIT_EXCEEDED";

export type FiniteSkillLimitsResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: FiniteSkillLimitsV1 }>
  | Readonly<{ readonly status: "error"; readonly code: FiniteSkillLimitsErrorCodeV1 }>;

export const FINITE_SKILL_TOTAL_STEPS_MIN = 1;
export const FINITE_SKILL_TOTAL_STEPS_MAX = 64;
export const FINITE_SKILL_MODEL_CALLS_MIN = 0;
export const FINITE_SKILL_MODEL_CALLS_MAX = 16;
export const FINITE_SKILL_CAPABILITY_CALLS_MIN = 0;
export const FINITE_SKILL_CAPABILITY_CALLS_MAX = 64;

const ROOT_KEYS = Object.freeze(["totalSteps", "modelCalls", "capabilityCalls"] as const);
const FORBIDDEN = Object.freeze([
  "steps",
  "deadline",
  "timeoutMs",
  "fingerprint",
  "callback",
  "execute",
  "grant",
] as const);

function invalid(): FiniteSkillLimitsResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
}

function exceeded(): FiniteSkillLimitsResultV1 {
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

function inRange(value: number, min: number, max: number): boolean {
  return value >= min && value <= max;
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

export function validateFiniteSkillLimitsV1(input: unknown): FiniteSkillLimitsResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const totalSteps = root.get("totalSteps");
    const modelCalls = root.get("modelCalls");
    const capabilityCalls = root.get("capabilityCalls");
    if (!isLimitInteger(totalSteps) || !isLimitInteger(modelCalls) || !isLimitInteger(capabilityCalls)) {
      return invalid();
    }
    if (
      !inRange(totalSteps, FINITE_SKILL_TOTAL_STEPS_MIN, FINITE_SKILL_TOTAL_STEPS_MAX) ||
      !inRange(modelCalls, FINITE_SKILL_MODEL_CALLS_MIN, FINITE_SKILL_MODEL_CALLS_MAX) ||
      !inRange(capabilityCalls, FINITE_SKILL_CAPABILITY_CALLS_MIN, FINITE_SKILL_CAPABILITY_CALLS_MAX)
    ) {
      return exceeded();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ totalSteps, modelCalls, capabilityCalls }),
    });
  } catch {
    return invalid();
  }
}
