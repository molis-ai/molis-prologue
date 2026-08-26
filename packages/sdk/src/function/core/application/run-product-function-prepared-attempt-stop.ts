import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPreparedAttemptTie } from "./run-product-function-prepared-attempt-tie.js";
import { createProductFunctionRunPreparedAttemptQuit } from "./run-product-function-prepared-attempt-quit.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptQuitValueV1 } from "./run-product-function-prepared-attempt-quit.js";

export type ProductFunctionRunPreparedAttemptStopResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptStopValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptStopValueV1 =
  ProductFunctionRunPreparedAttemptQuitValueV1;

export interface ProductFunctionRunPreparedAttemptStopPort {
  persist(input: unknown): Promise<ProductFunctionRunPreparedAttemptStopResultV1>;
}

const FACTORY_KEYS = Object.freeze([
  "operation",
  "requestPrepare",
  "dispatchIntent",
  "dispatchPrepare",
] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "intent",
  "request",
  "stageIdempotencyKey",
  "prepareIdempotencyKey",
  "terminalFingerprint",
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
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptStopResultV1 {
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

export function createProductFunctionRunPreparedAttemptStop(input: Readonly<{
  readonly operation: unknown;
  readonly requestPrepare: unknown;
  readonly dispatchIntent: unknown;
  readonly dispatchPrepare: unknown;
}>): ProductFunctionRunPreparedAttemptStopPort;
export function createProductFunctionRunPreparedAttemptStop(input: unknown): ProductFunctionRunPreparedAttemptStopPort;
export function createProductFunctionRunPreparedAttemptStop(
  input: unknown,
): ProductFunctionRunPreparedAttemptStopPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const requestPrepare = factory?.get("requestPrepare");
  const dispatchIntent = factory?.get("dispatchIntent");
  const dispatchPrepare = factory?.get("dispatchPrepare");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof requestPrepare !== "object" ||
    requestPrepare === null ||
    typeof dispatchIntent !== "object" ||
    dispatchIntent === null ||
    typeof dispatchPrepare !== "object" ||
    dispatchPrepare === null
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const tie = createProductFunctionRunPreparedAttemptTie(Object.freeze({
    operation,
    requestPrepare,
    dispatchIntent,
    dispatchPrepare,
  }));
  const quit = createProductFunctionRunPreparedAttemptQuit(Object.freeze({
    operation,
  }));

  const persist = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptStopResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const tied = await tie.persist(Object.freeze({
      operationRef: root.get("operationRef"),
      intent: root.get("intent"),
      request: root.get("request"),
      stageIdempotencyKey: root.get("stageIdempotencyKey"),
      prepareIdempotencyKey: root.get("prepareIdempotencyKey"),
    }));
    if (tied.status !== "ok") return tied;
    return quit.quit(Object.freeze({
      operationRef: tied.value.operationRef,
      terminalFingerprint: root.get("terminalFingerprint"),
      idempotencyKey: root.get("idempotencyKey"),
    }));
  };

  return Object.freeze({ persist });
}
