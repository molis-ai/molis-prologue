import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { createProductFunctionRunPromptPackage } from "./run-product-function-prompt-package.js";
import { createProductFunctionRunPromptPolicy } from "./run-product-function-prompt-policy.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../core/domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../core/domain/prepare-source-error.js";
import type { ProductFunctionRunPromptPackageValueV1 } from "./run-product-function-prompt-package.js";
import type { ProductFunctionRunPromptPolicyValueV1 } from "./run-product-function-prompt-policy.js";

export type ProductFunctionRunPromptPreflightResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPromptPreflightValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPromptPreflightValueV1 = ProductFunctionRunPromptPackageValueV1 &
  Readonly<{
    readonly policy: ProductFunctionRunPromptPolicyValueV1;
  }>;

export interface ProductFunctionRunPromptPreflightPort {
  persist(input: unknown): Promise<ProductFunctionRunPromptPreflightResultV1>;
}

const FACTORY_KEYS = Object.freeze([
  "operation",
  "resource",
  "intent",
  "builder",
  "modelInput",
  "timeouts",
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
  "execute",
  "owner",
  "callback",
  "Date",
  "sourceHex",
  "modelTotalMs",
  "receiptDigest",
  "source",
] as const);

function invalidInput(): ProductFunctionRunPromptPreflightResultV1 {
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

export function createProductFunctionRunPromptPreflight(input: unknown): ProductFunctionRunPromptPreflightPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const resource = factory?.get("resource");
  const intent = factory?.get("intent");
  const builder = factory?.get("builder");
  const modelInput = factory?.get("modelInput");
  const timeouts = factory?.get("timeouts");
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
    timeouts === null
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const pack = createProductFunctionRunPromptPackage(Object.freeze({
    operation,
    resource,
    intent,
    builder,
    modelInput,
  }));
  const policy = createProductFunctionRunPromptPolicy(Object.freeze({
    timeouts,
  }));

  const persist = async (raw: unknown): Promise<ProductFunctionRunPromptPreflightResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    if (root.get("expectedStage") !== "builder_invocation_fenced") return invalidInput();
    const packaged = await pack.persist(Object.freeze({
      operationRef: root.get("operationRef"),
      expectedStage: "builder_invocation_fenced",
      sessionRef: root.get("sessionRef"),
      resourceId: root.get("resourceId"),
      context: root.get("context"),
      promptFactDigest: root.get("promptFactDigest"),
      writeIdempotencyKey: root.get("writeIdempotencyKey"),
      stageIdempotencyKey: root.get("stageIdempotencyKey"),
    }));
    if (packaged.status !== "ok") return packaged;
    const minted = await policy.mint(Object.freeze({
      structuredMode: root.get("structuredMode"),
      connectMs: root.get("connectMs"),
      idleMs: root.get("idleMs"),
      totalMs: root.get("totalMs"),
    }));
    if (minted.status !== "ok") return minted;
    if (packaged.value.stage !== "prompt_persisted") return invalidInput();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...packaged.value,
        policy: minted.value,
      }),
    });
  };

  return Object.freeze({ persist });
}
