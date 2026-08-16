export type BoardFailurePolicyV1 =
  | "fail-dependents"
  | "cancel-dependents"
  | "block-dependents";

export type BoardFailurePolicyValueV1 = Readonly<{
  readonly failurePolicy: BoardFailurePolicyV1;
}>;

export type BoardFailurePolicyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: BoardFailurePolicyValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "FAILURE_POLICY_INVALID" }>;

const POLICIES = Object.freeze([
  "fail-dependents",
  "cancel-dependents",
  "block-dependents",
] as const);
const ROOT_KEYS = Object.freeze(["failurePolicy"] as const);
const FORBIDDEN = Object.freeze([
  "cursor",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "nodes",
  "dependencies",
] as const);

function invalid(): BoardFailurePolicyResultV1 {
  return Object.freeze({ status: "error" as const, code: "FAILURE_POLICY_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isPolicy(value: unknown): value is BoardFailurePolicyV1 {
  return typeof value === "string" && (POLICIES as readonly string[]).includes(value);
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

export function classifyBoardFailurePolicyV1(input: unknown): BoardFailurePolicyResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const failurePolicy = root.get("failurePolicy");
    if (!isPolicy(failurePolicy)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ failurePolicy }),
    });
  } catch {
    return invalid();
  }
}
