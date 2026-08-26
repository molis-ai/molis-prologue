import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { createProductFunctionRunPromptReceipt } from "./run-product-function-prompt-receipt.js";
import {
  compileProductFunctionPromptIntentReceiptV1,
  digestProductFunctionPromptFactV1,
} from "../domain/prompt-intent-receipt.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { PrepareInspectDependencyPort } from "../ports/prepare-dependencies.js";

export type ProductFunctionRunPromptFactResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPromptFactValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface ProductFunctionRunPromptFactValueV1 {
  readonly schemaVersion: 1;
  readonly stage: "prompt_persisted";
  readonly promptFactDigest: string;
  readonly receiptDigest: string;
  readonly invocationFingerprint: string;
}

export interface ProductFunctionRunPromptFactPort {
  digest(input: unknown): Promise<ProductFunctionRunPromptFactResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation", "resource"] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "sessionRef",
  "attemptRef",
  "expectedContentDigest",
  "writeOperationRef",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "owner",
  "callback",
  "builder",
  "Date",
  "promptFactDigest",
  "sourceHex",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function invalidInput(): ProductFunctionRunPromptFactResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPromptFactResultV1 {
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

export function createProductFunctionRunPromptFact<Result>(input: Readonly<{
  readonly operation: PrepareInspectDependencyPort<Result>;
  readonly resource: unknown;
}>): ProductFunctionRunPromptFactPort;
export function createProductFunctionRunPromptFact(input: unknown): ProductFunctionRunPromptFactPort;
export function createProductFunctionRunPromptFact(input: unknown): ProductFunctionRunPromptFactPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const resource = factory?.get("resource");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof resource !== "object" ||
    resource === null
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));
  const receipt = createProductFunctionRunPromptReceipt(Object.freeze({
    operation,
    resource,
  }));

  const digest = async (raw: unknown): Promise<ProductFunctionRunPromptFactResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    let inspected: unknown;
    try {
      inspected = await inspect.inspectPreparation(Object.freeze({
        operationRef: root.get("operationRef"),
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof inspected !== "object" || inspected === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const run = ownValue(inspected, "run");
    if (typeof run !== "object" || run === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const invocationFingerprint = ownValue(run, "invocationFingerprint");
    if (
      ownValue(run, "stage") !== "prompt_persisted" ||
      typeof invocationFingerprint !== "string" ||
      !DIGEST_PATTERN.test(invocationFingerprint)
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const receipted = await receipt.digest(Object.freeze({
      operationRef: root.get("operationRef"),
      sessionRef: root.get("sessionRef"),
      attemptRef: root.get("attemptRef"),
      expectedContentDigest: root.get("expectedContentDigest"),
      writeOperationRef: root.get("writeOperationRef"),
    }));
    if (receipted.status !== "ok") return receipted;
    const compiled = compileProductFunctionPromptIntentReceiptV1(Object.freeze({
      resourceRef: receipted.value.prompt.resourceRef,
      sessionRef: root.get("sessionRef"),
      operationRef: root.get("writeOperationRef"),
      attemptRef: root.get("attemptRef"),
      canonicalUtf8Bytes: receipted.value.canonicalUtf8Bytes,
      messageIntentFingerprint: receipted.value.prompt.messageIntentFingerprint,
      contentDigest: receipted.value.prompt.contentDigest,
    }));
    if (compiled.status !== "ok") return invalidInput();
    if (compiled.value.receiptDigest !== receipted.value.receiptDigest) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const facted = digestProductFunctionPromptFactV1(Object.freeze({
      builderInvocationFingerprint: invocationFingerprint,
      receiptCore: compiled.value.core,
      receiptDigest: compiled.value.receiptDigest,
      messageIntentFingerprint: receipted.value.prompt.messageIntentFingerprint,
    }));
    if (facted.status !== "ok") return invalidInput();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        stage: "prompt_persisted" as const,
        promptFactDigest: facted.value.promptFactDigest,
        receiptDigest: compiled.value.receiptDigest,
        invocationFingerprint,
      }),
    });
  };

  return Object.freeze({ digest });
}
