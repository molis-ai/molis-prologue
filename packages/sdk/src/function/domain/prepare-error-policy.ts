export type ProductFunctionPreparePublicCodeV1 =
  | "FUNCTION_NOT_FOUND"
  | "FUNCTION_INPUT_INVALID"
  | "FUNCTION_REVISION_UNAVAILABLE"
  | "FUNCTION_NOT_EXECUTABLE"
  | "MODEL_RESOLUTION_FAILED"
  | "IDEMPOTENCY_CONFLICT"
  | "FUNCTION_TIMEOUT"
  | "FUNCTION_CANCELLED"
  | "FUNCTION_PREPARE_UNAVAILABLE"
  | "RECONCILIATION_REQUIRED"
  | "CONTRACT_MISMATCH";

export type ProductFunctionPrepareErrorPolicyValueV1 = Readonly<{
  readonly retry: "never" | "new_operation";
  readonly recovery:
    | "refresh_ref"
    | "fix_input"
    | "retry_as_new"
    | "reconcile"
    | "contract_review";
}>;

export type ProductFunctionPrepareErrorPolicyResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPrepareErrorPolicyValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_PREPARE_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["publicCode"] as const);
const FORBIDDEN = Object.freeze([
  "sourceCode",
  "message",
  "cause",
  "callback",
  "execute",
  "input",
] as const);
const POLICIES = Object.freeze({
  FUNCTION_NOT_FOUND: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  FUNCTION_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  FUNCTION_REVISION_UNAVAILABLE: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  FUNCTION_NOT_EXECUTABLE: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  MODEL_RESOLUTION_FAILED: Object.freeze({ retry: "new_operation", recovery: "refresh_ref" }),
  IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  FUNCTION_TIMEOUT: Object.freeze({ retry: "new_operation", recovery: "retry_as_new" }),
  FUNCTION_CANCELLED: Object.freeze({ retry: "new_operation", recovery: "retry_as_new" }),
  FUNCTION_PREPARE_UNAVAILABLE: Object.freeze({ retry: "never", recovery: "reconcile" }),
  RECONCILIATION_REQUIRED: Object.freeze({ retry: "never", recovery: "reconcile" }),
  CONTRACT_MISMATCH: Object.freeze({ retry: "never", recovery: "contract_review" }),
} as const);

function invalid(): ProductFunctionPrepareErrorPolicyResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "FUNCTION_PREPARE_INPUT_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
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

function isPublicCode(value: unknown): value is ProductFunctionPreparePublicCodeV1 {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(POLICIES, value);
}

export function classifyProductFunctionPrepareErrorPolicyV1(
  input: unknown,
): ProductFunctionPrepareErrorPolicyResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const publicCode = root.get("publicCode");
    if (!isPublicCode(publicCode)) return invalid();
    const policy = POLICIES[publicCode];
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ retry: policy.retry, recovery: policy.recovery }),
    });
  } catch {
    return invalid();
  }
}
