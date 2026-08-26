import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPreparedAttemptAttest } from "./run-product-function-prepared-attempt-attest.js";
import { createProductFunctionRunPreparedAttemptAdmit } from "./run-product-function-prepared-attempt-admit.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptAdmitValueV1 } from "./run-product-function-prepared-attempt-admit.js";

export type ProductFunctionRunPreparedAttemptApplyResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptApplyValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptApplyValueV1 =
  ProductFunctionRunPreparedAttemptAdmitValueV1;

export interface ProductFunctionRunPreparedAttemptApplyPort {
  persist(input: unknown): Promise<ProductFunctionRunPreparedAttemptApplyResultV1>;
}

const FACTORY_KEYS = Object.freeze([
  "operation",
  "intentProfilePrepare",
  "executeIntent",
] as const);
const PERSIST_KEYS = Object.freeze([
  "schemaVersion",
  "operationRef",
  "attemptRef",
  "sessionRef",
  "promptContentDigest",
  "messageIntentFingerprint",
  "messagesFingerprint",
  "policy",
  "request",
  "routeKey",
  "requestIdempotencyKey",
  "prepareIdempotencyKey",
  "routeIdempotencyKey",
  "authIdempotencyKey",
  "headerIdempotencyKey",
  "profileIdempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "dispatch",
  "fetch",
  "Date",
  "prepareOrReplay",
  "callback",
  "origin",
  "path",
  "url",
  "authorization",
  "profileRef",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptApplyResultV1 {
  const mapped = mapProductFunctionPrepareSourceErrorV1(Object.freeze({
    sourceCode: "FUNCTION_PREPARE_INPUT_INVALID",
  }));
  if (mapped.status !== "ok") {
    return Object.freeze({
      status: "error" as const,
      error: Object.freeze({
        code: "FUNCTION_NOT_EXECUTABLE" as const,
        retry: "never" as const,
        recovery: "refresh_ref" as const,
      }),
    });
  }
  return Object.freeze({
    status: "error" as const,
    error: mapped.value,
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
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || forbidden.includes(key)) {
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

export function createProductFunctionRunPreparedAttemptApply(input: Readonly<{
  readonly operation: unknown;
  readonly intentProfilePrepare: unknown;
  readonly executeIntent: unknown;
}>): ProductFunctionRunPreparedAttemptApplyPort;
export function createProductFunctionRunPreparedAttemptApply(input: unknown): ProductFunctionRunPreparedAttemptApplyPort;
export function createProductFunctionRunPreparedAttemptApply(
  input: unknown,
): ProductFunctionRunPreparedAttemptApplyPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const intentProfilePrepare = factory?.get("intentProfilePrepare");
  const executeIntent = factory?.get("executeIntent");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof intentProfilePrepare !== "object" ||
    intentProfilePrepare === null ||
    typeof executeIntent !== "object" ||
    executeIntent === null
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const attest = createProductFunctionRunPreparedAttemptAttest(Object.freeze({
    operation,
    intentProfilePrepare,
  }));
  const admit = createProductFunctionRunPreparedAttemptAdmit(Object.freeze({
    operation,
    executeIntent,
  }));

  const persist = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptApplyResultV1> => {
    const root = readClosed(raw, PERSIST_KEYS);
    if (!root) return invalidInput();
    const persistInput: Record<string, unknown> = {};
    for (const key of PERSIST_KEYS) {
      persistInput[key] = root.get(key);
    }
    const attested = await attest.persist(Object.freeze(persistInput));
    if (attested.status !== "ok") return attested;
    return admit.compile(Object.freeze({
      operationRef: attested.value.operationRef,
    }));
  };

  return Object.freeze({ persist });
}
