import { verifyProductFunctionPreparationBindingFunctionContractRefsV1 } from "./prepare-binding-function-contract-refs.js";
import type { PromptBuilderDescriptorV1 } from "../core/domain/prompt-builder.js";

export type ProductFunctionPreparationBindingFingerprintsValueV1 = Readonly<{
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
  readonly functionRef: Readonly<{ readonly kind: "product-function"; readonly id: string; readonly revision: number }>;
  readonly inputContractRef: Readonly<{ readonly kind: "contract"; readonly id: string; readonly revision: number }>;
  readonly outputContractRef: Readonly<{ readonly kind: "contract"; readonly id: string; readonly revision: number }>;
  readonly functionFingerprint: `sha256:${string}`;
  readonly inputContractFingerprint: `sha256:${string}`;
  readonly outputContractFingerprint: `sha256:${string}`;
  readonly operationDeadlineDigest: `sha256:${string}`;
}>;

export type ProductFunctionPreparationBindingFingerprintsResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationBindingFingerprintsValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "CONTRACT_MISMATCH" }>;

const ROOT_KEYS = Object.freeze([
  "sessionRef",
  "operationRef",
  "attemptRef",
  "inputResource",
  "inputValidationReceipt",
  "promptBuilder",
  "functionRef",
  "inputContractRef",
  "outputContractRef",
  "functionFingerprint",
  "inputContractFingerprint",
  "outputContractFingerprint",
  "operationDeadlineDigest",
] as const);
const FORBIDDEN = Object.freeze([
  "bindingKind",
  "bindingDigest",
  "preparedFingerprint",
  "commandFingerprint",
  "body",
  "source",
  "callback",
  "execute",
  "Date",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function mismatch(): ProductFunctionPreparationBindingFingerprintsResultV1 {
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

export function verifyProductFunctionPreparationBindingFingerprintsV1(
  input: unknown,
): ProductFunctionPreparationBindingFingerprintsResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return mismatch();
    const refs = verifyProductFunctionPreparationBindingFunctionContractRefsV1(Object.freeze({
      sessionRef: root.get("sessionRef"),
      operationRef: root.get("operationRef"),
      attemptRef: root.get("attemptRef"),
      inputResource: root.get("inputResource"),
      inputValidationReceipt: root.get("inputValidationReceipt"),
      promptBuilder: root.get("promptBuilder"),
      functionRef: root.get("functionRef"),
      inputContractRef: root.get("inputContractRef"),
      outputContractRef: root.get("outputContractRef"),
    }));
    if (refs.status !== "ok") return mismatch();
    const functionFingerprint = root.get("functionFingerprint");
    const inputContractFingerprint = root.get("inputContractFingerprint");
    const outputContractFingerprint = root.get("outputContractFingerprint");
    const operationDeadlineDigest = root.get("operationDeadlineDigest");
    if (
      !isDigest(functionFingerprint) ||
      !isDigest(inputContractFingerprint) ||
      !isDigest(outputContractFingerprint) ||
      !isDigest(operationDeadlineDigest)
    ) {
      return mismatch();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        inputResource: refs.value.inputResource,
        inputValidationReceipt: refs.value.inputValidationReceipt,
        promptBuilder: refs.value.promptBuilder,
        functionRef: refs.value.functionRef,
        inputContractRef: refs.value.inputContractRef,
        outputContractRef: refs.value.outputContractRef,
        functionFingerprint,
        inputContractFingerprint,
        outputContractFingerprint,
        operationDeadlineDigest,
      }),
    });
  } catch {
    return mismatch();
  }
}
