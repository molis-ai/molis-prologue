import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPreparedAttemptWrap } from "./run-product-function-prepared-attempt-wrap.js";
import { createProductFunctionRunPreparedAttemptFace } from "./run-product-function-prepared-attempt-face.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptFaceValueV1 } from "./run-product-function-prepared-attempt-face.js";

export type ProductFunctionRunPreparedAttemptFoldResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptFoldValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptFoldValueV1 =
  ProductFunctionRunPreparedAttemptFaceValueV1;

export interface ProductFunctionRunPreparedAttemptFoldPort {
  persist(input: unknown): Promise<ProductFunctionRunPreparedAttemptFoldResultV1>;
}

const FACTORY_KEYS = Object.freeze([
  "operation",
  "requestPrepare",
  "dispatchIntent",
  "dispatchRoute",
] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "intent",
  "request",
  "stageIdempotencyKey",
  "prepareIdempotencyKey",
  "routeKey",
  "routeIdempotencyKey",
  "method",
  "authScheme",
  "authIdempotencyKey",
  "headerIdempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "dispatch",
  "fetch",
  "Date",
  "prepareOrReplay",
  "operationId",
  "callback",
  "origin",
  "path",
  "url",
  "authorization",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptFoldResultV1 {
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

export function createProductFunctionRunPreparedAttemptFold(input: Readonly<{
  readonly operation: unknown;
  readonly requestPrepare: unknown;
  readonly dispatchIntent: unknown;
  readonly dispatchRoute: unknown;
}>): ProductFunctionRunPreparedAttemptFoldPort;
export function createProductFunctionRunPreparedAttemptFold(input: unknown): ProductFunctionRunPreparedAttemptFoldPort;
export function createProductFunctionRunPreparedAttemptFold(
  input: unknown,
): ProductFunctionRunPreparedAttemptFoldPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const requestPrepare = factory?.get("requestPrepare");
  const dispatchIntent = factory?.get("dispatchIntent");
  const dispatchRoute = factory?.get("dispatchRoute");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof requestPrepare !== "object" ||
    requestPrepare === null ||
    typeof dispatchIntent !== "object" ||
    dispatchIntent === null ||
    typeof dispatchRoute !== "object" ||
    dispatchRoute === null
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const wrap = createProductFunctionRunPreparedAttemptWrap(Object.freeze({
    operation,
    requestPrepare,
    dispatchIntent,
    dispatchRoute,
  }));
  const face = createProductFunctionRunPreparedAttemptFace(Object.freeze({
    operation,
  }));

  const persist = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptFoldResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const wrapped = await wrap.persist(Object.freeze({
      operationRef: root.get("operationRef"),
      intent: root.get("intent"),
      request: root.get("request"),
      stageIdempotencyKey: root.get("stageIdempotencyKey"),
      prepareIdempotencyKey: root.get("prepareIdempotencyKey"),
      routeKey: root.get("routeKey"),
      routeIdempotencyKey: root.get("routeIdempotencyKey"),
      method: root.get("method"),
      authScheme: root.get("authScheme"),
      authIdempotencyKey: root.get("authIdempotencyKey"),
      headerIdempotencyKey: root.get("headerIdempotencyKey"),
    }));
    if (wrapped.status !== "ok") return wrapped;
    return face.project(Object.freeze({
      operationRef: wrapped.value.operationRef,
    }));
  };

  return Object.freeze({ persist });
}
