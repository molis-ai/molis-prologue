import { verifyProductFunctionPreparationBindingOutputValidatorV1 } from "./prepare-binding-output-validator.js";
import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import type { ContractSemanticValidatorDescriptor } from "../core/domain/contract.js";
import type { PromptBuilderDescriptorV1 } from "../core/domain/prompt-builder.js";

export type ProductFunctionPreparationBindingBundleRefsValueV1 = Readonly<{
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
  readonly outputSemanticValidator?: ContractSemanticValidatorDescriptor;
  readonly functionBundleRef: Readonly<{ readonly kind: "frozen-resource-bundle"; readonly id: string; readonly revision: number }>;
  readonly functionBundleReceiptDigest: `sha256:${string}`;
  readonly contractBundleRef: Readonly<{ readonly kind: "frozen-resource-bundle"; readonly id: string; readonly revision: number }>;
  readonly contractBundleReceiptDigest: `sha256:${string}`;
}>;

export type ProductFunctionPreparationBindingBundleRefsResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationBindingBundleRefsValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "CONTRACT_MISMATCH" }>;

const REQUIRED_KEYS = Object.freeze([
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
  "functionBundleRef",
  "functionBundleReceiptDigest",
  "contractBundleRef",
  "contractBundleReceiptDigest",
] as const);
const OPTIONAL_KEYS = Object.freeze(["outputSemanticValidator"] as const);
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

function mismatch(): ProductFunctionPreparationBindingBundleRefsResultV1 {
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

function readClosedOptional(
  input: unknown,
  required: readonly string[],
  optional: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>([...required, ...optional]);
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

function copyBundleRef(
  input: unknown,
): Readonly<{ readonly kind: "frozen-resource-bundle"; readonly id: string; readonly revision: number }> | undefined {
  try {
    canonicalExactRefBytes(input as never, "frozen-resource-bundle");
  } catch {
    return undefined;
  }
  const snapshot = input as {
    readonly kind: "frozen-resource-bundle";
    readonly id: string;
    readonly revision: number;
  };
  return Object.freeze({
    kind: "frozen-resource-bundle" as const,
    id: snapshot.id,
    revision: snapshot.revision,
  });
}

function sameRef(
  left: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>,
  right: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>,
): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

export function verifyProductFunctionPreparationBindingBundleRefsV1(
  input: unknown,
): ProductFunctionPreparationBindingBundleRefsResultV1 {
  try {
    const root = readClosedOptional(input, REQUIRED_KEYS, OPTIONAL_KEYS);
    if (!root) return mismatch();
    const forwarded: {
      sessionRef: unknown;
      operationRef: unknown;
      attemptRef: unknown;
      inputResource: unknown;
      inputValidationReceipt: unknown;
      promptBuilder: unknown;
      functionRef: unknown;
      inputContractRef: unknown;
      outputContractRef: unknown;
      functionFingerprint: unknown;
      inputContractFingerprint: unknown;
      outputContractFingerprint: unknown;
      operationDeadlineDigest: unknown;
      outputSemanticValidator?: unknown;
    } = {
      sessionRef: root.get("sessionRef"),
      operationRef: root.get("operationRef"),
      attemptRef: root.get("attemptRef"),
      inputResource: root.get("inputResource"),
      inputValidationReceipt: root.get("inputValidationReceipt"),
      promptBuilder: root.get("promptBuilder"),
      functionRef: root.get("functionRef"),
      inputContractRef: root.get("inputContractRef"),
      outputContractRef: root.get("outputContractRef"),
      functionFingerprint: root.get("functionFingerprint"),
      inputContractFingerprint: root.get("inputContractFingerprint"),
      outputContractFingerprint: root.get("outputContractFingerprint"),
      operationDeadlineDigest: root.get("operationDeadlineDigest"),
    };
    if (root.has("outputSemanticValidator")) {
      forwarded.outputSemanticValidator = root.get("outputSemanticValidator");
    }
    const verified = verifyProductFunctionPreparationBindingOutputValidatorV1(Object.freeze(forwarded));
    if (verified.status !== "ok") return mismatch();
    const functionBundleRef = copyBundleRef(root.get("functionBundleRef"));
    const contractBundleRef = copyBundleRef(root.get("contractBundleRef"));
    const functionBundleReceiptDigest = root.get("functionBundleReceiptDigest");
    const contractBundleReceiptDigest = root.get("contractBundleReceiptDigest");
    if (
      !functionBundleRef ||
      !contractBundleRef ||
      !isDigest(functionBundleReceiptDigest) ||
      !isDigest(contractBundleReceiptDigest)
    ) {
      return mismatch();
    }
    if (sameRef(functionBundleRef, contractBundleRef)) return mismatch();
    const value = Object.freeze({
      ...verified.value,
      functionBundleRef,
      functionBundleReceiptDigest,
      contractBundleRef,
      contractBundleReceiptDigest,
    });
    return Object.freeze({
      status: "ok" as const,
      value,
    });
  } catch {
    return mismatch();
  }
}
