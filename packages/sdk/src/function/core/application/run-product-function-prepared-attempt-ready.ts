import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPromptPreflight } from "./run-product-function-prompt-preflight.js";
import { createProductFunctionRunPreparedAttemptIntent } from "./run-product-function-prepared-attempt-intent.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPromptPreflightValueV1 } from "./run-product-function-prompt-preflight.js";
import type { ProductFunctionRunPreparedAttemptIntentValueV1 } from "./run-product-function-prepared-attempt-intent.js";

export type ProductFunctionRunPreparedAttemptReadyResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptReadyValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptReadyValueV1 = ProductFunctionRunPromptPreflightValueV1 &
  Readonly<{
    readonly attempt: ProductFunctionRunPreparedAttemptIntentValueV1;
  }>;

export interface ProductFunctionRunPreparedAttemptReadyPort {
  persist(input: unknown): Promise<ProductFunctionRunPreparedAttemptReadyResultV1>;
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

function invalidInput(): ProductFunctionRunPreparedAttemptReadyResultV1 {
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

function ownValue(input: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  if (descriptor === undefined || !isDataDescriptor(descriptor)) return undefined;
  return descriptor.value;
}

function copyPolicy(input: unknown): Readonly<{
  readonly connectTimeoutMs: unknown;
  readonly idleTimeoutMs: unknown;
  readonly totalTimeoutMs: unknown;
  readonly tools: unknown;
  readonly toolChoice: unknown;
  readonly parallelToolCalls: unknown;
}> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  return Object.freeze({
    connectTimeoutMs: ownValue(input, "connectTimeoutMs"),
    idleTimeoutMs: ownValue(input, "idleTimeoutMs"),
    totalTimeoutMs: ownValue(input, "totalTimeoutMs"),
    tools: ownValue(input, "tools"),
    toolChoice: ownValue(input, "toolChoice"),
    parallelToolCalls: ownValue(input, "parallelToolCalls"),
  });
}

export function createProductFunctionRunPreparedAttemptReady(input: Readonly<{
  readonly operation: unknown;
  readonly resource: unknown;
  readonly intent: unknown;
  readonly builder: unknown;
  readonly modelInput: unknown;
  readonly timeouts: unknown;
  readonly attemptIntent: unknown;
}>): ProductFunctionRunPreparedAttemptReadyPort;
export function createProductFunctionRunPreparedAttemptReady(input: unknown): ProductFunctionRunPreparedAttemptReadyPort;
export function createProductFunctionRunPreparedAttemptReady(
  input: unknown,
): ProductFunctionRunPreparedAttemptReadyPort {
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
  const preflight = createProductFunctionRunPromptPreflight(Object.freeze({
    operation,
    resource,
    intent,
    builder,
    modelInput,
    timeouts,
  }));
  const attempt = createProductFunctionRunPreparedAttemptIntent(Object.freeze({
    operation,
    intent: attemptIntent,
  }));

  const persist = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptReadyResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    if (root.get("expectedStage") !== "builder_invocation_fenced") return invalidInput();
    const prepared = await preflight.persist(Object.freeze({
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
    }));
    if (prepared.status !== "ok") return prepared;
    const policy = copyPolicy(prepared.value.policy);
    const resolved = prepared.value.resolved;
    if (policy === undefined || typeof resolved !== "object" || resolved === null) {
      return invalidInput();
    }
    const compiled = await attempt.compile(Object.freeze({
      operationRef: prepared.value.operationRef,
      sessionRef: root.get("sessionRef"),
      attemptRef: prepared.value.attemptRef,
      promptContentDigest: prepared.value.contentDigest,
      messageIntentFingerprint: ownValue(resolved, "messageIntentFingerprint"),
      messagesFingerprint: ownValue(resolved, "messagesFingerprint"),
      policy,
    }));
    if (compiled.status !== "ok") return compiled;
    if (compiled.value.disposition !== "existing_attempt") return invalidInput();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...prepared.value,
        attempt: compiled.value,
      }),
    });
  };

  return Object.freeze({ persist });
}
