import { verifyProductFunctionPreparationBindingBundleRefsV1 } from "./prepare-binding-bundle-refs.js";
import { parseModelResolutionReceipt } from "../../model/domain/resolution.js";
import type { ModelResolutionReceiptV1 } from "../../model/domain/resolution.js";
import type { ContractSemanticValidatorDescriptor } from "./contract.js";
import type { PromptBuilderDescriptorV1 } from "./prompt-builder.js";

export type ProductFunctionPreparationBindingModelResolutionValueV1 = Readonly<{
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
  readonly modelResolution: ModelResolutionReceiptV1;
}>;

export type ProductFunctionPreparationBindingModelResolutionResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationBindingModelResolutionValueV1;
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
  "modelResolution",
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

function mismatch(): ProductFunctionPreparationBindingModelResolutionResultV1 {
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

function isModelInputInvalid(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  try {
    const code = Object.getOwnPropertyDescriptor(error, "code");
    return code !== undefined &&
      Object.prototype.hasOwnProperty.call(code, "value") &&
      code.value === "MODEL_INPUT_INVALID";
  } catch {
    return false;
  }
}

function sameRef(
  left: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>,
  right: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>,
): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

export function verifyProductFunctionPreparationBindingModelResolutionV1(
  input: unknown,
): ProductFunctionPreparationBindingModelResolutionResultV1 {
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
      functionBundleRef: unknown;
      functionBundleReceiptDigest: unknown;
      contractBundleRef: unknown;
      contractBundleReceiptDigest: unknown;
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
      functionBundleRef: root.get("functionBundleRef"),
      functionBundleReceiptDigest: root.get("functionBundleReceiptDigest"),
      contractBundleRef: root.get("contractBundleRef"),
      contractBundleReceiptDigest: root.get("contractBundleReceiptDigest"),
    };
    if (root.has("outputSemanticValidator")) {
      forwarded.outputSemanticValidator = root.get("outputSemanticValidator");
    }
    const verified = verifyProductFunctionPreparationBindingBundleRefsV1(Object.freeze(forwarded));
    if (verified.status !== "ok") return mismatch();
    let parsed: ModelResolutionReceiptV1;
    try {
      parsed = parseModelResolutionReceipt(root.get("modelResolution"));
    } catch (error) {
      if (isModelInputInvalid(error)) return mismatch();
      return mismatch();
    }
    const operationRef = parsed.operationRef;
    if (operationRef === undefined) return mismatch();
    if (
      !sameRef(parsed.sessionRef, verified.value.inputResource.sessionRef) ||
      !sameRef(operationRef, verified.value.inputResource.operationRef)
    ) {
      return mismatch();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...verified.value,
        modelResolution: parsed,
      }),
    });
  } catch {
    return mismatch();
  }
}
