import { classifyProductFunctionPrepareErrorPolicyV1 } from "./prepare-error-policy.js";
import type { ProductFunctionPreparePublicCodeV1 } from "./prepare-error-policy.js";

export type ProductFunctionPrepareSourceErrorValueV1 = Readonly<{
  readonly code: ProductFunctionPreparePublicCodeV1;
  readonly retry: "never" | "new_operation";
  readonly recovery:
    | "refresh_ref"
    | "fix_input"
    | "retry_as_new"
    | "reconcile"
    | "contract_review";
}>;

export type ProductFunctionPrepareSourceErrorResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPrepareSourceErrorValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "FUNCTION_PREPARE_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["sourceCode"] as const);
const FORBIDDEN = Object.freeze([
  "publicCode",
  "message",
  "cause",
  "callback",
  "execute",
  "input",
] as const);
const SOURCE_TO_PUBLIC = Object.freeze({
  FUNCTION_NOT_FOUND: "FUNCTION_NOT_FOUND",
  FUNCTION_INPUT_INVALID: "FUNCTION_INPUT_INVALID",
  FUNCTION_REVISION_UNAVAILABLE: "FUNCTION_REVISION_UNAVAILABLE",
  REF_STALE: "FUNCTION_REVISION_UNAVAILABLE",
  RESOURCE_TOMBSTONED: "FUNCTION_REVISION_UNAVAILABLE",
  FINGERPRINT_MISMATCH: "FUNCTION_REVISION_UNAVAILABLE",
  FUNCTION_NOT_EXECUTABLE: "FUNCTION_NOT_EXECUTABLE",
  FUNCTION_PREPARE_INPUT_INVALID: "FUNCTION_NOT_EXECUTABLE",
  OPERATION_INVALID: "FUNCTION_NOT_EXECUTABLE",
  RESOURCE_INVALID: "FUNCTION_NOT_EXECUTABLE",
  RESOLUTION_DENIED: "FUNCTION_NOT_EXECUTABLE",
  RESOURCE_DISABLED: "FUNCTION_NOT_EXECUTABLE",
  RESOURCE_REVOKED: "FUNCTION_NOT_EXECUTABLE",
  MODEL_RESOLUTION_FAILED: "MODEL_RESOLUTION_FAILED",
  MODEL_RESOLUTION_DENIED: "MODEL_RESOLUTION_FAILED",
  MODEL_REF_STALE: "MODEL_RESOLUTION_FAILED",
  MODEL_INPUT_INVALID: "MODEL_RESOLUTION_FAILED",
  IDEMPOTENCY_CONFLICT: "IDEMPOTENCY_CONFLICT",
  FUNCTION_TIMEOUT: "FUNCTION_TIMEOUT",
  FUNCTION_CANCELLED: "FUNCTION_CANCELLED",
  FUNCTION_PREPARE_UNAVAILABLE: "FUNCTION_PREPARE_UNAVAILABLE",
  RESOURCE_UNAVAILABLE: "FUNCTION_PREPARE_UNAVAILABLE",
  RECONCILIATION_REQUIRED: "RECONCILIATION_REQUIRED",
  RESOURCE_NOT_FOUND: "RECONCILIATION_REQUIRED",
  ATTEMPT_NOT_FOUND: "RECONCILIATION_REQUIRED",
  CONTRACT_MISMATCH: "CONTRACT_MISMATCH",
} as const);

function invalid(): ProductFunctionPrepareSourceErrorResultV1 {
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

export function mapProductFunctionPrepareSourceErrorV1(
  input: unknown,
): ProductFunctionPrepareSourceErrorResultV1 {
  const root = readClosed(input, ROOT_KEYS);
  if (!root) return invalid();
  const sourceCode = root.get("sourceCode");
  if (typeof sourceCode !== "string") return invalid();
  const mapped = Object.prototype.hasOwnProperty.call(SOURCE_TO_PUBLIC, sourceCode)
    ? SOURCE_TO_PUBLIC[sourceCode as keyof typeof SOURCE_TO_PUBLIC]
    : "RECONCILIATION_REQUIRED";
  const policy = classifyProductFunctionPrepareErrorPolicyV1(Object.freeze({
    publicCode: mapped,
  }));
  if (policy.status !== "ok") return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      code: mapped,
      retry: policy.value.retry,
      recovery: policy.value.recovery,
    }),
  });
}
