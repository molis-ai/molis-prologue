export type PlanGraphSizeValueV1 = Readonly<{
  readonly nodeCount: number;
  readonly dependencyCount: number;
}>;

export type PlanGraphSizeErrorCodeV1 = "PLAN_TOO_LARGE" | "PLAN_INVALID";

export type PlanGraphSizeResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PlanGraphSizeValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: PlanGraphSizeErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["nodes", "dependencies"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "cursor",
  "fingerprint",
  "callback",
  "grant",
  "latest",
  "owner",
  "runRef",
  "planHash",
  "budget",
  "failurePolicy",
] as const);
const NODE_LIMIT = 32;
const DEPENDENCY_LIMIT = 64;

function invalid(): PlanGraphSizeResultV1 {
  return Object.freeze({ status: "error" as const, code: "PLAN_INVALID" as const });
}

function tooLarge(): PlanGraphSizeResultV1 {
  return Object.freeze({ status: "error" as const, code: "PLAN_TOO_LARGE" as const });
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

function readSizedArray(
  value: unknown,
  maxLength: number,
): Readonly<{ readonly status: "ok"; readonly length: number }> | "too-large" | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  if (value.length > maxLength) return "too-large";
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
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
    }
    return { status: "ok", length: value.length };
  } catch {
    return undefined;
  }
}

export function validatePlanGraphSizeV1(input: unknown): PlanGraphSizeResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 2) return invalid();
    const nodes = readSizedArray(root.get("nodes"), NODE_LIMIT);
    if (nodes === "too-large") return tooLarge();
    if (nodes === undefined) return invalid();
    const dependencies = readSizedArray(root.get("dependencies"), DEPENDENCY_LIMIT);
    if (dependencies === "too-large") return tooLarge();
    if (dependencies === undefined) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        nodeCount: nodes.length,
        dependencyCount: dependencies.length,
      }),
    });
  } catch {
    return invalid();
  }
}
