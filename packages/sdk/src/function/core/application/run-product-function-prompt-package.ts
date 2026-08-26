import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { createProductFunctionRunPromptAssemble } from "./run-product-function-prompt-assemble.js";
import { createProductFunctionRunPromptResolve } from "./run-product-function-prompt-resolve.js";
import { createProductFunctionRunPromptReceipt } from "./run-product-function-prompt-receipt.js";
import { createProductFunctionRunPromptFact } from "./run-product-function-prompt-fact.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { PrepareInspectDependencyPort } from "../ports/prepare-dependencies.js";
import type { ProductFunctionRunPromptRecoverPromptV1 } from "./run-product-function-prompt-recover.js";
import type { ProductFunctionRunPromptResolvedInputV1 } from "./run-product-function-prompt-resolve.js";

export type ProductFunctionRunPromptPackageResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPromptPackageValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface ProductFunctionRunPromptPackageValueV1 {
  readonly schemaVersion: 1;
  readonly stage: "prompt_persisted";
  readonly operationRef: ExactRefV1;
  readonly attemptRef: ExactRefV1;
  readonly prompt: ProductFunctionRunPromptRecoverPromptV1;
  readonly messages: readonly unknown[];
  readonly resolved: ProductFunctionRunPromptResolvedInputV1;
  readonly resourceRef: ExactRefV1;
  readonly contentDigest: string;
  readonly receiptDigest: string;
  readonly promptFactDigest: string;
}

export interface ProductFunctionRunPromptPackagePort {
  persist(input: unknown): Promise<ProductFunctionRunPromptPackageResultV1>;
}

type ExactRefV1 = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

const FACTORY_KEYS = Object.freeze([
  "operation",
  "resource",
  "intent",
  "builder",
  "modelInput",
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
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "owner",
  "callback",
  "Date",
  "sourceHex",
  "receiptDigest",
  "source",
  "messages",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function invalidInput(): ProductFunctionRunPromptPackageResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPromptPackageResultV1 {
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

function readOperationId(input: unknown): string | undefined {
  const decoded = decodeExactRefV1(input, "operation");
  return decoded.status === "ok" ? decoded.value.id : undefined;
}

function decodeRef(input: unknown, kind: "operation" | "attempt"): ExactRefV1 | undefined {
  const decoded = decodeExactRefV1(input, kind);
  return decoded.status === "ok" ? decoded.value : undefined;
}

export function createProductFunctionRunPromptPackage<Result>(input: Readonly<{
  readonly operation: PrepareInspectDependencyPort<Result>;
  readonly resource: unknown;
  readonly intent: unknown;
  readonly builder: unknown;
  readonly modelInput: unknown;
}>): ProductFunctionRunPromptPackagePort;
export function createProductFunctionRunPromptPackage(input: unknown): ProductFunctionRunPromptPackagePort;
export function createProductFunctionRunPromptPackage(input: unknown): ProductFunctionRunPromptPackagePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const resource = factory?.get("resource");
  const intent = factory?.get("intent");
  const builder = factory?.get("builder");
  const modelInput = factory?.get("modelInput");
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
    modelInput === null
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));
  const assemble = createProductFunctionRunPromptAssemble(Object.freeze({
    operation,
    resource,
    intent,
    builder,
  }));
  const resolve = createProductFunctionRunPromptResolve(Object.freeze({
    operation,
    resource,
    intent,
    modelInput,
  }));
  const receipt = createProductFunctionRunPromptReceipt(Object.freeze({
    operation,
    resource,
  }));
  const fact = createProductFunctionRunPromptFact(Object.freeze({
    operation,
    resource,
  }));
  const writeAttempts = new Map<string, ExactRefV1>();
  const writeOperations = new Map<string, ExactRefV1>();

  const persist = async (raw: unknown): Promise<ProductFunctionRunPromptPackageResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    if (root.get("expectedStage") !== "builder_invocation_fenced") return invalidInput();
    const promptFactDigest = root.get("promptFactDigest");
    if (typeof promptFactDigest !== "string" || !DIGEST_PATTERN.test(promptFactDigest)) {
      return invalidInput();
    }
    const operationId = readOperationId(root.get("operationRef"));
    if (operationId === undefined) return invalidInput();
    if (!writeAttempts.has(operationId)) {
      let inspected: unknown;
      try {
        inspected = await inspect.inspectPreparation(Object.freeze({
          operationRef: root.get("operationRef"),
        }));
      } catch (error) {
        return mapThrown(error);
      }
      if (typeof inspected === "object" && inspected !== null) {
        const run = ownValue(inspected, "run");
        const attemptRef = decodeRef(ownValue(inspected, "attemptRef"), "attempt");
        const writeOperationRef = decodeRef(root.get("operationRef"), "operation");
        if (
          typeof run === "object" &&
          run !== null &&
          ownValue(run, "stage") === "builder_invocation_fenced" &&
          attemptRef !== undefined &&
          writeOperationRef !== undefined
        ) {
          writeAttempts.set(operationId, attemptRef);
          writeOperations.set(operationId, writeOperationRef);
        }
      }
    }
    const assembled = await assemble.persist(Object.freeze({
      operationRef: root.get("operationRef"),
      expectedStage: "builder_invocation_fenced",
      sessionRef: root.get("sessionRef"),
      resourceId: root.get("resourceId"),
      context: root.get("context"),
      promptFactDigest,
      writeIdempotencyKey: root.get("writeIdempotencyKey"),
      stageIdempotencyKey: root.get("stageIdempotencyKey"),
    }));
    if (assembled.status !== "ok") return assembled;
    const writeAttemptRef = writeAttempts.get(operationId);
    const writeOperationRef = writeOperations.get(operationId);
    if (writeAttemptRef === undefined || writeOperationRef === undefined) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const resolved = await resolve.resolve(Object.freeze({
      operationRef: assembled.value.operationRef,
      sessionRef: root.get("sessionRef"),
      attemptRef: writeAttemptRef,
      expectedContentDigest: assembled.value.contentDigest,
    }));
    if (resolved.status !== "ok") return resolved;
    const receipted = await receipt.digest(Object.freeze({
      operationRef: assembled.value.operationRef,
      sessionRef: root.get("sessionRef"),
      attemptRef: writeAttemptRef,
      expectedContentDigest: assembled.value.contentDigest,
      writeOperationRef,
    }));
    if (receipted.status !== "ok") return receipted;
    const facted = await fact.digest(Object.freeze({
      operationRef: assembled.value.operationRef,
      sessionRef: root.get("sessionRef"),
      attemptRef: writeAttemptRef,
      expectedContentDigest: assembled.value.contentDigest,
      writeOperationRef,
    }));
    if (facted.status !== "ok") return facted;
    if (
      assembled.value.stage !== "prompt_persisted" ||
      resolved.value.stage !== "prompt_persisted" ||
      facted.value.stage !== "prompt_persisted"
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        stage: "prompt_persisted" as const,
        operationRef: assembled.value.operationRef,
        attemptRef: assembled.value.attemptRef,
        prompt: assembled.value.prompt,
        messages: assembled.value.messages,
        resolved: resolved.value.resolved,
        resourceRef: assembled.value.resourceRef,
        contentDigest: assembled.value.contentDigest,
        receiptDigest: receipted.value.receiptDigest,
        promptFactDigest: facted.value.promptFactDigest,
      }),
    });
  };

  return Object.freeze({ persist });
}
