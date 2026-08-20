import {
  FINITE_SKILL_TOTAL_STEPS_MAX,
  FINITE_SKILL_TOTAL_STEPS_MIN,
} from "./finite-limits.js";
import {
  validateFiniteSkillStepV1,
  type FiniteSkillStepV1,
} from "./finite-step.js";

export type FiniteSkillDagValueV1 = Readonly<{
  readonly steps: readonly FiniteSkillStepV1[];
}>;

export type FiniteSkillDagErrorCodeV1 =
  | "SKILL_INVALID_MANIFEST"
  | "SKILL_LIMIT_EXCEEDED"
  | "SKILL_DAG_CYCLE";

export type FiniteSkillDagResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: FiniteSkillDagValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: FiniteSkillDagErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["steps"] as const);
const FORBIDDEN = Object.freeze([
  "execution",
  "limits",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "content",
] as const);

function invalid(): FiniteSkillDagResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
}

function exceeded(): FiniteSkillDagResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_LIMIT_EXCEEDED" as const });
}

function cycle(): FiniteSkillDagResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_DAG_CYCLE" as const });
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

function readStepArray(
  value: unknown,
): readonly unknown[] | "too-large" | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  if (value.length > FINITE_SKILL_TOTAL_STEPS_MAX) return "too-large";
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

function hasCycle(
  keys: readonly string[],
  outgoing: ReadonlyMap<string, readonly string[]>,
): boolean {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const walk = (id: string): boolean => {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    const next = outgoing.get(id);
    if (next !== undefined) {
      for (const child of next) {
        if (walk(child)) return true;
      }
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  };
  for (const key of keys) {
    if (walk(key)) return true;
  }
  return false;
}

export function validateFiniteSkillDagV1(input: unknown): FiniteSkillDagResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1 || !root.has("steps")) return invalid();
    const rawSteps = readStepArray(root.get("steps"));
    if (rawSteps === "too-large") return exceeded();
    if (rawSteps === undefined || rawSteps.length < FINITE_SKILL_TOTAL_STEPS_MIN) {
      return invalid();
    }
    const steps: FiniteSkillStepV1[] = [];
    const idSet = new Set<string>();
    for (const item of rawSteps) {
      const drafted = validateFiniteSkillStepV1(Object.freeze({ step: item }));
      if (drafted.status === "error") return drafted;
      if (idSet.has(drafted.value.id)) return invalid();
      idSet.add(drafted.value.id);
      steps.push(drafted.value);
    }
    const outgoingLists = new Map<string, string[]>();
    for (const id of idSet) outgoingLists.set(id, []);
    for (const step of steps) {
      for (const dep of step.dependsOn) {
        if (dep === step.id) return invalid();
        if (!idSet.has(dep)) return invalid();
        const outgoing = outgoingLists.get(step.id);
        if (outgoing === undefined) return invalid();
        outgoing.push(dep);
      }
      if (step.compensationStepId !== undefined) {
        if (step.compensationStepId === step.id || !idSet.has(step.compensationStepId)) {
          return invalid();
        }
      }
    }
    const keys = steps.map((step) => step.id);
    if (hasCycle(keys, outgoingLists)) return cycle();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        steps: Object.freeze(steps),
      }),
    });
  } catch {
    return invalid();
  }
}
