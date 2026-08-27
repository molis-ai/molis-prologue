import { classifySkillExecutionKindV1 } from "./execution-kind.js";
import {
  FINITE_SKILL_TOTAL_STEPS_MAX,
  FINITE_SKILL_TOTAL_STEPS_MIN,
  validateFiniteSkillLimitsV1,
  type FiniteSkillLimitsV1,
} from "./finite-limits.js";
import {
  validateSkillInlineForkContentV1,
  type SkillInlineForkContentV1,
} from "./inline-fork-content.js";

export type SkillExecutionErrorCodeV1 = "SKILL_INVALID_MANIFEST" | "SKILL_LIMIT_EXCEEDED";

export type SkillExecutionValueV1 =
  | SkillInlineForkContentV1
  | Readonly<{
      readonly kind: "finite";
      readonly limits: FiniteSkillLimitsV1;
      readonly stepCount: number;
    }>;

export type SkillExecutionResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillExecutionValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: SkillExecutionErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["execution"] as const);
const FINITE_KEYS = Object.freeze(["kind", "limits", "steps"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "content",
  "deadlineMs",
  "onError",
] as const);

function invalid(): SkillExecutionResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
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

export function validateSkillExecutionV1(input: unknown): SkillExecutionResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1 || !root.has("execution")) return invalid();
    const rawExecution = root.get("execution");
    if (
      typeof rawExecution !== "object" ||
      rawExecution === null ||
      Array.isArray(rawExecution) ||
      Object.getPrototypeOf(rawExecution) !== Object.prototype
    ) {
      return invalid();
    }
    const kindDescriptor = Object.getOwnPropertyDescriptor(rawExecution, "kind");
    if (
      kindDescriptor === undefined ||
      !isDataDescriptor(kindDescriptor) ||
      kindDescriptor.enumerable !== true
    ) {
      return invalid();
    }
    const kindResult = classifySkillExecutionKindV1(
      Object.freeze({ kind: kindDescriptor.value }),
    );
    if (kindResult.status !== "ok") return invalid();
    if (kindResult.value.kind === "INLINE" || kindResult.value.kind === "FORK") {
      const inline = validateSkillInlineForkContentV1(Object.freeze({ execution: rawExecution }));
      if (inline.status !== "ok") {
        return Object.freeze({ status: "error" as const, code: inline.code });
      }
      return Object.freeze({ status: "ok" as const, value: inline.value });
    }
    const execution = readClosedOwn(rawExecution, FINITE_KEYS);
    if (!execution || execution.size !== 3) return invalid();
    if (!execution.has("limits") || !execution.has("steps")) return invalid();
    const limits = validateFiniteSkillLimitsV1(execution.get("limits"));
    if (limits.status !== "ok") {
      return Object.freeze({ status: "error" as const, code: limits.code });
    }
    const steps = readDenseArray(execution.get("steps"), FINITE_SKILL_TOTAL_STEPS_MAX);
    if (steps === undefined || steps.length < FINITE_SKILL_TOTAL_STEPS_MIN) return invalid();
    if (limits.value.totalSteps !== steps.length) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        kind: "finite" as const,
        limits: limits.value,
        stepCount: steps.length,
      }),
    });
  } catch {
    return invalid();
  }
}
