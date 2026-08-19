import {
  evaluatePolicy,
  type PolicyEvaluationResult,
} from "../policy/application/policy-evaluator.js";

export type MockPolicyEvaluatorV1 = Readonly<{
  readonly evaluate: (raw: unknown) => PolicyEvaluationResult;
}>;

export type BindMockPolicyEvaluatorResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: MockPolicyEvaluatorV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion"] as const);
const FORBIDDEN = Object.freeze(["evaluate", "list", "title", "Date"] as const);

function fail(): BindMockPolicyEvaluatorResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(ROOT_KEYS);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (FORBIDDEN as readonly string[]).includes(key)
      ) {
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
    for (const key of ROOT_KEYS) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

export function bindMockPolicyEvaluatorV1(
  input: unknown,
): BindMockPolicyEvaluatorResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail();
    if (root.get("schemaVersion") !== 1) return fail();
    const evaluate = (raw: unknown): PolicyEvaluationResult => evaluatePolicy(raw);
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ evaluate }),
    });
  } catch {
    return fail();
  }
}
