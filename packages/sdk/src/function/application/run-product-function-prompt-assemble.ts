import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { createProductFunctionRunPromptBuild } from "./run-product-function-prompt-build.js";
import { createProductFunctionRunPromptEncode } from "./run-product-function-prompt-encode.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../core/domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../core/domain/prepare-source-error.js";
import type { ProductFunctionRunPromptEncodeValueV1 } from "./run-product-function-prompt-encode.js";

export type ProductFunctionRunPromptAssembleResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPromptAssembleValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPromptAssembleValueV1 = ProductFunctionRunPromptEncodeValueV1;

export interface ProductFunctionRunPromptAssemblePort {
  persist(input: unknown): Promise<ProductFunctionRunPromptAssembleResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation", "resource", "intent", "builder"] as const);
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

function mapThrown(error: unknown): ProductFunctionRunPromptAssembleResultV1 {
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

function invalidInput(): ProductFunctionRunPromptAssembleResultV1 {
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

function readOperationId(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const id = ownValue(input, "id");
  return typeof id === "string" && id.length > 0 ? id : undefined;
}

export function createProductFunctionRunPromptAssemble(input: unknown): ProductFunctionRunPromptAssemblePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const resource = factory?.get("resource");
  const intent = factory?.get("intent");
  const builder = factory?.get("builder");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof resource !== "object" ||
    resource === null ||
    typeof intent !== "object" ||
    intent === null ||
    typeof builder !== "object" ||
    builder === null
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const build = createProductFunctionRunPromptBuild(Object.freeze({
    operation,
    builder,
  }));
  const encode = createProductFunctionRunPromptEncode(Object.freeze({
    operation,
    resource,
    intent,
  }));
  const cache = new Map<string, ProductFunctionRunPromptAssembleResultV1>();

  const persist = async (raw: unknown): Promise<ProductFunctionRunPromptAssembleResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    if (root.get("expectedStage") !== "builder_invocation_fenced") return invalidInput();
    const promptFactDigest = root.get("promptFactDigest");
    if (typeof promptFactDigest !== "string" || !DIGEST_PATTERN.test(promptFactDigest)) {
      return invalidInput();
    }
    const operationId = readOperationId(root.get("operationRef"));
    if (operationId === undefined) return invalidInput();
    const built = await build.invoke(Object.freeze({
      operationRef: root.get("operationRef"),
      expectedStage: "builder_invocation_fenced",
      context: root.get("context"),
    }));
    if (built.status !== "ok") return built;
    const cached = cache.get(operationId);
    if (cached !== undefined) return cached;
    const encoded = await encode.persist(Object.freeze({
      operationRef: root.get("operationRef"),
      expectedStage: "builder_invocation_fenced",
      sessionRef: root.get("sessionRef"),
      resourceId: root.get("resourceId"),
      messages: built.value.messages,
      promptFactDigest,
      writeIdempotencyKey: root.get("writeIdempotencyKey"),
      stageIdempotencyKey: root.get("stageIdempotencyKey"),
    }));
    if (encoded.status !== "ok") return encoded;
    if (encoded.value.stage !== "prompt_persisted") {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const assembled = Object.freeze({
      status: "ok" as const,
      value: encoded.value,
    });
    cache.set(operationId, assembled);
    return assembled;
  };

  return Object.freeze({ persist });
}
