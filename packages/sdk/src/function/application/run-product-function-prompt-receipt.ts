import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { createProductFunctionRunPromptRecover } from "./run-product-function-prompt-recover.js";
import { digestProductFunctionPromptIntentReceiptV1 } from "../domain/prompt-intent-receipt.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../core/domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../core/domain/prepare-source-error.js";
import type { ProductFunctionRunPromptRecoverPromptV1 } from "./run-product-function-prompt-recover.js";

export type ProductFunctionRunPromptReceiptResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPromptReceiptValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface ProductFunctionRunPromptReceiptValueV1 {
  readonly schemaVersion: 1;
  readonly stage: "prompt_persisted";
  readonly operationRef: ExactRefV1;
  readonly attemptRef: ExactRefV1;
  readonly prompt: ProductFunctionRunPromptRecoverPromptV1;
  readonly receiptDigest: string;
  readonly canonicalUtf8Bytes: number;
}

export interface ProductFunctionRunPromptReceiptPort {
  digest(input: unknown): Promise<ProductFunctionRunPromptReceiptResultV1>;
}

type ExactRefV1 = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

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

function invalidInput(): ProductFunctionRunPromptReceiptResultV1 {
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

export function createProductFunctionRunPromptReceipt(input: unknown): ProductFunctionRunPromptReceiptPort {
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
  const recover = createProductFunctionRunPromptRecover(Object.freeze({
    operation,
    resource,
  }));

  const digest = async (raw: unknown): Promise<ProductFunctionRunPromptReceiptResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const recovered = await recover.recover(Object.freeze({
      operationRef: root.get("operationRef"),
      sessionRef: root.get("sessionRef"),
      attemptRef: root.get("attemptRef"),
      expectedContentDigest: root.get("expectedContentDigest"),
    }));
    if (recovered.status !== "ok") return recovered;
    const digested = digestProductFunctionPromptIntentReceiptV1(Object.freeze({
      resourceRef: recovered.value.prompt.resourceRef,
      sessionRef: root.get("sessionRef"),
      operationRef: root.get("writeOperationRef"),
      attemptRef: root.get("attemptRef"),
      canonicalUtf8Bytes: recovered.value.bytes.byteLength,
      messageIntentFingerprint: recovered.value.prompt.messageIntentFingerprint,
      contentDigest: recovered.value.prompt.contentDigest,
    }));
    if (digested.status !== "ok") return invalidInput();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        stage: "prompt_persisted" as const,
        operationRef: recovered.value.operationRef,
        attemptRef: recovered.value.attemptRef,
        prompt: recovered.value.prompt,
        receiptDigest: digested.value.receiptDigest,
        canonicalUtf8Bytes: recovered.value.bytes.byteLength,
      }),
    });
  };

  return Object.freeze({ digest });
}
