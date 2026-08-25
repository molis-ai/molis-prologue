import { verifyProductFunctionPreparationBindingInputValidationV1 } from "./prepare-binding-input-validation.js";
import { compilePromptBuilderDescriptorV1 } from "../core/domain/prompt-builder.js";
import type { PromptBuilderDescriptorV1 } from "../core/domain/prompt-builder.js";

export type ProductFunctionPreparationBindingPromptBuilderValueV1 = Readonly<{
  readonly inputResource: Readonly<{
    readonly schemaVersion: 1;
    readonly resourceRef: Readonly<{ readonly kind: "result-resource"; readonly id: string; readonly revision: number }>;
    readonly sessionRef: Readonly<{ readonly kind: "session"; readonly id: string; readonly revision: number }>;
    readonly operationRef: Readonly<{ readonly kind: "operation"; readonly id: string; readonly revision: number }>;
    readonly attemptRef: Readonly<{ readonly kind: "attempt"; readonly id: string; readonly revision: number }>;
    readonly role: "preparation_input";
    readonly mediaType: "application/json";
    readonly canonicalJsonUtf8Bytes: number;
    readonly valueFingerprint: `sha256:${string}`;
    readonly contentDigest: `sha256:${string}`;
    readonly receiptDigest: `sha256:${string}`;
  }>;
  readonly inputValidationReceipt: Readonly<{
    readonly schemaVersion: 1;
    readonly outcome: "valid";
    readonly completedStage: "schema";
    readonly definitionFingerprint: `sha256:${string}`;
    readonly schemaFingerprint: `sha256:${string}`;
    readonly limitsFingerprint: `sha256:${string}`;
    readonly canonicalJsonUtf8Bytes: number;
    readonly valueFingerprint: `sha256:${string}`;
    readonly issues: readonly [];
    readonly issuesTruncated: false;
    readonly issuesDigest: `sha256:${string}`;
    readonly receiptDigest: `sha256:${string}`;
  }>;
  readonly promptBuilder: PromptBuilderDescriptorV1;
}>;

export type ProductFunctionPreparationBindingPromptBuilderResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationBindingPromptBuilderValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "CONTRACT_MISMATCH" }>;

const ROOT_KEYS = Object.freeze([
  "sessionRef",
  "operationRef",
  "attemptRef",
  "inputResource",
  "inputValidationReceipt",
  "promptBuilder",
] as const);
const DESCRIPTOR_KEYS = Object.freeze(["kind", "key", "version", "fingerprint"] as const);
const FORBIDDEN = Object.freeze([
  "bindingKind",
  "bindingDigest",
  "preparedFingerprint",
  "body",
  "source",
  "callback",
  "execute",
  "Date",
] as const);

function mismatch(): ProductFunctionPreparationBindingPromptBuilderResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "CONTRACT_MISMATCH" as const,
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
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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

function isSyntaxError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  try {
    const code = Object.getOwnPropertyDescriptor(error, "code");
    return code !== undefined &&
      Object.prototype.hasOwnProperty.call(code, "value") &&
      code.value === "PROMPT_BUILDER_DESCRIPTOR_INVALID";
  } catch {
    return false;
  }
}

function ownDescriptor(value: unknown): PromptBuilderDescriptorV1 | undefined {
  const closed = readClosed(value, DESCRIPTOR_KEYS);
  if (!closed) return undefined;
  const kind = closed.get("kind");
  const key = closed.get("key");
  const version = closed.get("version");
  const fingerprint = closed.get("fingerprint");
  if (kind !== "prompt_builder_v1") return undefined;
  if (typeof key !== "string" || typeof version !== "string" || typeof fingerprint !== "string") {
    return undefined;
  }
  return Object.freeze({
    kind,
    key,
    version,
    fingerprint: fingerprint as `sha256:${string}`,
  });
}

export function verifyProductFunctionPreparationBindingPromptBuilderV1(
  input: unknown,
): ProductFunctionPreparationBindingPromptBuilderResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return mismatch();
    const validation = verifyProductFunctionPreparationBindingInputValidationV1(Object.freeze({
      sessionRef: root.get("sessionRef"),
      operationRef: root.get("operationRef"),
      attemptRef: root.get("attemptRef"),
      inputResource: root.get("inputResource"),
      inputValidationReceipt: root.get("inputValidationReceipt"),
    }));
    if (validation.status !== "ok") return mismatch();
    let compiled: PromptBuilderDescriptorV1;
    try {
      compiled = compilePromptBuilderDescriptorV1(root.get("promptBuilder"));
    } catch (error) {
      if (isSyntaxError(error)) return mismatch();
      return mismatch();
    }
    const promptBuilder = ownDescriptor(compiled);
    if (!promptBuilder) return mismatch();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        inputResource: validation.value.inputResource,
        inputValidationReceipt: validation.value.inputValidationReceipt,
        promptBuilder,
      }),
    });
  } catch {
    return mismatch();
  }
}
