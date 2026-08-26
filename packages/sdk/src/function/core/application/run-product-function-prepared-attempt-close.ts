import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPreparedAttemptStore } from "./run-product-function-prepared-attempt-store.js";
import { createProductFunctionRunPreparedAttemptProof } from "./run-product-function-prepared-attempt-proof.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptProofValueV1 } from "./run-product-function-prepared-attempt-proof.js";

export type ProductFunctionRunPreparedAttemptCloseResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptCloseValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptCloseValueV1 =
  ProductFunctionRunPreparedAttemptProofValueV1;

export interface ProductFunctionRunPreparedAttemptClosePort {
  persist(input: unknown): Promise<ProductFunctionRunPreparedAttemptCloseResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation", "requestPrepare"] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "intent",
  "request",
  "stageIdempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "dispatch",
  "fetch",
  "Date",
  "prepareOrReplay",
  "operationId",
  "callback",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptCloseResultV1 {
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

export function createProductFunctionRunPreparedAttemptClose(input: Readonly<{
  readonly operation: unknown;
  readonly requestPrepare: unknown;
}>): ProductFunctionRunPreparedAttemptClosePort;
export function createProductFunctionRunPreparedAttemptClose(input: unknown): ProductFunctionRunPreparedAttemptClosePort;
export function createProductFunctionRunPreparedAttemptClose(
  input: unknown,
): ProductFunctionRunPreparedAttemptClosePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const requestPrepare = factory?.get("requestPrepare");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof requestPrepare !== "object" ||
    requestPrepare === null
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const store = createProductFunctionRunPreparedAttemptStore(Object.freeze({
    operation,
    requestPrepare,
  }));
  const proof = createProductFunctionRunPreparedAttemptProof(Object.freeze({
    operation,
  }));

  const persist = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptCloseResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const stored = await store.persist(Object.freeze({
      operationRef: root.get("operationRef"),
      intent: root.get("intent"),
      request: root.get("request"),
      stageIdempotencyKey: root.get("stageIdempotencyKey"),
    }));
    if (stored.status !== "ok") return stored;
    return proof.project(Object.freeze({
      operationRef: stored.value.operationRef,
    }));
  };

  return Object.freeze({ persist });
}
