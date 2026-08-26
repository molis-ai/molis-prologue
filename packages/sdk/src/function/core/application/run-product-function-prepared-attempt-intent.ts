import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPromptHandle } from "./run-product-function-prompt-handle.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";

import type { RunPreparedAttemptCompileModelCallDependencyPort } from "../ports/run-prepared-attempt-dependencies.js";

export type ProductFunctionRunPreparedAttemptIntentResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptIntentValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface ProductFunctionRunPreparedAttemptIntentValueV1 {
  readonly schemaVersion: 1;
  readonly disposition: "existing_attempt";
  readonly newOperationCount: 0;
  readonly newAttemptCount: 0;
}

export interface ProductFunctionRunPreparedAttemptIntentPort {
  compile(input: unknown): Promise<ProductFunctionRunPreparedAttemptIntentResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation", "intent"] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "sessionRef",
  "attemptRef",
  "promptContentDigest",
  "messageIntentFingerprint",
  "messagesFingerprint",
  "policy",
] as const);
const FORBIDDEN = Object.freeze([
  "prepare",
  "prepareOrReplay",
  "operationId",
  "execute",
  "callback",
  "Date",
  "dispatch",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptIntentResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptIntentResultV1 {
  if (typeof error === "object" && error !== null) {
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    if (descriptor !== undefined && typeof descriptor.value === "string") {
      const mapped = mapProductFunctionPrepareSourceErrorV1(Object.freeze({
        sourceCode: descriptor.value,
      }));
      if (mapped.status === "ok") {
        return Object.freeze({
          status: "error" as const,
          error: mapped.value,
        });
      }
    }
  }
  const mapped = mapProductFunctionPrepareSourceErrorV1(Object.freeze({
    sourceCode: "RECONCILIATION_REQUIRED",
  }));
  if (mapped.status !== "ok") return invalidInput();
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

function ownMethod(input: unknown, key: string): ((payload: unknown) => unknown) | undefined {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor && typeof descriptor.value === "function"
      ? descriptor.value as (payload: unknown) => unknown
      : undefined;
  } catch {
    return undefined;
  }
}

export function createProductFunctionRunPreparedAttemptIntent<DependencyResult1>(input: Readonly<{
  readonly operation: unknown;
  readonly intent: RunPreparedAttemptCompileModelCallDependencyPort<DependencyResult1>;
}>): ProductFunctionRunPreparedAttemptIntentPort;
export function createProductFunctionRunPreparedAttemptIntent(input: unknown): ProductFunctionRunPreparedAttemptIntentPort;
export function createProductFunctionRunPreparedAttemptIntent(
  input: unknown,
): ProductFunctionRunPreparedAttemptIntentPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const intent = factory?.get("intent");
  const compileHost = ownMethod(intent, "compilePreparedAttemptModelCall");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof intent !== "object" ||
    intent === null ||
    !compileHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const handle = createProductFunctionRunPromptHandle(Object.freeze({
    operation,
  }));

  const compile = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptIntentResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const projected = await handle.project(Object.freeze({
      operationRef: root.get("operationRef"),
    }));
    if (projected.status !== "ok") return projected;
    if (projected.value.runStage !== "prompt_persisted") {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    let compiled: unknown;
    try {
      compiled = await compileHost.call(intent, Object.freeze({
        schemaVersion: 1,
        operationRef: root.get("operationRef"),
        sessionRef: root.get("sessionRef"),
        attemptRef: root.get("attemptRef"),
        promptContentDigest: root.get("promptContentDigest"),
        messageIntentFingerprint: root.get("messageIntentFingerprint"),
        messagesFingerprint: root.get("messagesFingerprint"),
        policy: root.get("policy"),
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof compiled !== "object" || compiled === null) {
      return mapThrown(Object.freeze({ code: "MODEL_INPUT_INVALID" }));
    }
    if (ownValue(compiled, "status") === "error") {
      const code = ownValue(compiled, "code");
      return mapThrown(Object.freeze({
        code: typeof code === "string" ? code : "MODEL_INPUT_INVALID",
      }));
    }
    const value = ownValue(compiled, "status") === "ok" ? ownValue(compiled, "value") : compiled;
    if (typeof value !== "object" || value === null) {
      return mapThrown(Object.freeze({ code: "MODEL_INPUT_INVALID" }));
    }
    if (
      ownValue(value, "disposition") !== "existing_attempt" ||
      ownValue(value, "newOperationCount") !== 0 ||
      ownValue(value, "newAttemptCount") !== 0
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        disposition: "existing_attempt" as const,
        newOperationCount: 0 as const,
        newAttemptCount: 0 as const,
      }),
    });
  };

  return Object.freeze({ compile });
}
