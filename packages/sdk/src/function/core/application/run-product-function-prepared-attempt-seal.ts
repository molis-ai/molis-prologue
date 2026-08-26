import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPreparedAttemptRecord } from "./run-product-function-prepared-attempt-record.js";
import { createProductFunctionRunPreparedAttemptConfirm } from "./run-product-function-prepared-attempt-confirm.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptConfirmValueV1 } from "./run-product-function-prepared-attempt-confirm.js";

export type ProductFunctionRunPreparedAttemptSealResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptSealValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptSealValueV1 =
  ProductFunctionRunPreparedAttemptConfirmValueV1;

export interface ProductFunctionRunPreparedAttemptSealPort {
  persist(input: unknown): Promise<ProductFunctionRunPreparedAttemptSealResultV1>;
}

const FACTORY_KEYS = Object.freeze([
  "operation",
  "resource",
  "intent",
  "builder",
  "modelInput",
  "timeouts",
  "attemptIntent",
] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "expectedStage",
  "sessionRef",
  "resourceId",
  "context",
  "promptFactDigest",
  "writeIdempotencyKey",
  "stageIdempotencyKey",
  "structuredMode",
  "connectMs",
  "idleMs",
  "totalMs",
  "attemptIdempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "prepare",
  "execute",
  "owner",
  "callback",
  "Date",
  "sourceHex",
  "modelTotalMs",
  "dispatch",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptSealResultV1 {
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

export function createProductFunctionRunPreparedAttemptSeal(input: Readonly<{
  readonly operation: unknown;
  readonly resource: unknown;
  readonly intent: unknown;
  readonly builder: unknown;
  readonly modelInput: unknown;
  readonly timeouts: unknown;
  readonly attemptIntent: unknown;
}>): ProductFunctionRunPreparedAttemptSealPort;
export function createProductFunctionRunPreparedAttemptSeal(input: unknown): ProductFunctionRunPreparedAttemptSealPort;
export function createProductFunctionRunPreparedAttemptSeal(
  input: unknown,
): ProductFunctionRunPreparedAttemptSealPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const resource = factory?.get("resource");
  const intent = factory?.get("intent");
  const builder = factory?.get("builder");
  const modelInput = factory?.get("modelInput");
  const timeouts = factory?.get("timeouts");
  const attemptIntent = factory?.get("attemptIntent");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof resource !== "object" ||
    resource === null ||
    typeof intent !== "object" ||
    intent === null ||
    typeof builder !== "object" ||
    builder === null ||
    typeof modelInput !== "object" ||
    modelInput === null ||
    typeof timeouts !== "object" ||
    timeouts === null ||
    typeof attemptIntent !== "object" ||
    attemptIntent === null
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const record = createProductFunctionRunPreparedAttemptRecord(Object.freeze({
    operation,
    resource,
    intent,
    builder,
    modelInput,
    timeouts,
    attemptIntent,
  }));
  const confirm = createProductFunctionRunPreparedAttemptConfirm(Object.freeze({
    operation,
  }));

  const persist = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptSealResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    if (root.get("expectedStage") !== "builder_invocation_fenced") return invalidInput();
    const recorded = await record.persist(Object.freeze({
      operationRef: root.get("operationRef"),
      expectedStage: "builder_invocation_fenced",
      sessionRef: root.get("sessionRef"),
      resourceId: root.get("resourceId"),
      context: root.get("context"),
      promptFactDigest: root.get("promptFactDigest"),
      writeIdempotencyKey: root.get("writeIdempotencyKey"),
      stageIdempotencyKey: root.get("stageIdempotencyKey"),
      structuredMode: root.get("structuredMode"),
      connectMs: root.get("connectMs"),
      idleMs: root.get("idleMs"),
      totalMs: root.get("totalMs"),
      attemptIdempotencyKey: root.get("attemptIdempotencyKey"),
    }));
    if (recorded.status !== "ok") return recorded;
    return confirm.project(Object.freeze({
      operationRef: recorded.value.operationRef,
    }));
  };

  return Object.freeze({ persist });
}
