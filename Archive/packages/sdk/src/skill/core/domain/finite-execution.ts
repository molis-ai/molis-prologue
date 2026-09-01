import {
  validateSkillExecutionV1,
  type SkillExecutionErrorCodeV1,
} from "./execution.js";
import {
  validateFiniteSkillDagV1,
  type FiniteSkillDagErrorCodeV1,
  type FiniteSkillDagValueV1,
} from "./finite-dag.js";
import type { FiniteSkillLimitsV1 } from "./finite-limits.js";

export type FiniteSkillExecutionV1 = Readonly<{
  readonly kind: "finite";
  readonly limits: FiniteSkillLimitsV1;
  readonly steps: FiniteSkillDagValueV1["steps"];
}>;

export type FiniteSkillExecutionErrorCodeV1 =
  | SkillExecutionErrorCodeV1
  | FiniteSkillDagErrorCodeV1;

export type FiniteSkillExecutionResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: FiniteSkillExecutionV1 }>
  | Readonly<{ readonly status: "error"; readonly code: FiniteSkillExecutionErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["execution"] as const);
const FINITE_KEYS = Object.freeze(["kind", "limits", "steps"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "content",
  "latest",
  "persist",
] as const);

function invalid(): FiniteSkillExecutionResultV1 {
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

export function validateFiniteSkillExecutionV1(input: unknown): FiniteSkillExecutionResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1 || !root.has("execution")) return invalid();
    const rawExecution = root.get("execution");
    const execResult = validateSkillExecutionV1(Object.freeze({ execution: rawExecution }));
    if (execResult.status === "error") {
      return Object.freeze({ status: "error" as const, code: execResult.code });
    }
    if (execResult.value.kind !== "finite") return invalid();
    if (
      typeof rawExecution !== "object" ||
      rawExecution === null ||
      Array.isArray(rawExecution) ||
      Object.getPrototypeOf(rawExecution) !== Object.prototype
    ) {
      return invalid();
    }
    const execution = readClosedOwn(rawExecution, FINITE_KEYS);
    if (!execution || execution.size !== 3 || !execution.has("steps")) return invalid();
    const dag = validateFiniteSkillDagV1(Object.freeze({ steps: execution.get("steps") }));
    if (dag.status === "error") {
      return Object.freeze({ status: "error" as const, code: dag.code });
    }
    if (execResult.value.stepCount !== dag.value.steps.length) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        kind: "finite" as const,
        limits: execResult.value.limits,
        steps: dag.value.steps,
      }),
    });
  } catch {
    return invalid();
  }
}
