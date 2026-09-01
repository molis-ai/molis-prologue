import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPreparedAttemptKnot } from "./run-product-function-prepared-attempt-knot.js";
import { createProductFunctionRunPreparedAttemptFail } from "./run-product-function-prepared-attempt-fail.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptFailValueV1 } from "./run-product-function-prepared-attempt-fail.js";

export type ProductFunctionRunPreparedAttemptSlashResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptSlashValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptSlashValueV1 =
  ProductFunctionRunPreparedAttemptFailValueV1;

export interface ProductFunctionRunPreparedAttemptSlashPort {
  persist(input: unknown): Promise<ProductFunctionRunPreparedAttemptSlashResultV1>;
}

const FACTORY_KEYS = Object.freeze([
  "operation",
  "requestPrepare",
  "dispatchIntent",
  "dispatchRoute",
  "dispatchRouteProfile",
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
  "profileIdempotencyKey",
  "terminalFingerprint",
  "errorCode",
  "idempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "dispatch",
  "fetch",
  "Date",
  "prepareOrReplay",
  "operationId",
  "callback",
  "reasonCode",
  "origin",
  "path",
  "url",
  "authorization",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptSlashResultV1 {
  const mapped = mapProductFunctionPrepareSourceErrorV1(Object.freeze({
    sourceCode: "FUNCTION_PREPARE_INPUT_INVALID",
  }));
  if (mapped.status !== "ok") {
    return Object.freeze({
      status: "error" as const,
      error: Object.freeze({
        code: "FUNCTION_NOT_EXECUTABLE" as const,
        retry: "never" as const,
        recovery: "refresh_ref",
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

export function createProductFunctionRunPreparedAttemptSlash(input: Readonly<{
  readonly operation: unknown;
  readonly requestPrepare: unknown;
  readonly dispatchIntent: unknown;
  readonly dispatchRoute: unknown;
  readonly dispatchRouteProfile: unknown;
}>): ProductFunctionRunPreparedAttemptSlashPort;
export function createProductFunctionRunPreparedAttemptSlash(input: unknown): ProductFunctionRunPreparedAttemptSlashPort;
export function createProductFunctionRunPreparedAttemptSlash(
  input: unknown,
): ProductFunctionRunPreparedAttemptSlashPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const requestPrepare = factory?.get("requestPrepare");
  const dispatchIntent = factory?.get("dispatchIntent");
  const dispatchRoute = factory?.get("dispatchRoute");
  const dispatchRouteProfile = factory?.get("dispatchRouteProfile");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof requestPrepare !== "object" ||
    requestPrepare === null ||
    typeof dispatchIntent !== "object" ||
    dispatchIntent === null ||
    typeof dispatchRoute !== "object" ||
    dispatchRoute === null ||
    typeof dispatchRouteProfile !== "object" ||
    dispatchRouteProfile === null
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const knot = createProductFunctionRunPreparedAttemptKnot(Object.freeze({
    operation,
    requestPrepare,
    dispatchIntent,
    dispatchRoute,
    dispatchRouteProfile,
  }));
  const fail = createProductFunctionRunPreparedAttemptFail(Object.freeze({
    operation,
  }));

  const persist = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptSlashResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const knotted = await knot.persist(Object.freeze({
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
      profileIdempotencyKey: root.get("profileIdempotencyKey"),
    }));
    if (knotted.status !== "ok") return knotted;
    return fail.fail(Object.freeze({
      operationRef: knotted.value.operationRef,
      terminalFingerprint: root.get("terminalFingerprint"),
      errorCode: root.get("errorCode"),
      idempotencyKey: root.get("idempotencyKey"),
    }));
  };

  return Object.freeze({ persist });
}
