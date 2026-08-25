import { verifyProductFunctionPreparationBindingClaimedDigestsV1 } from "./prepare-binding-claimed-digests.js";
import { verifyProductFunctionPrepareFreezeEntriesV1 } from "../../kernel/admin/prepare-freeze-entries.js";
import type { ProductFunctionPrepareFreezePlanValueV1 } from "../../kernel/admin/prepare-freeze-plan.js";
import type { ProductFunctionPreparationModelResolutionV1 } from "./prepare-binding-model-resolution.js";
import type { ContractSemanticValidatorDescriptor } from "../core/domain/contract.js";
import type { PromptBuilderDescriptorV1 } from "../core/domain/prompt-builder.js";

export type ProductFunctionPreparationBindingFreezeEntriesValueV1 = Readonly<{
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
  readonly modelResolution: ProductFunctionPreparationModelResolutionV1;
  readonly schemaVersion: 1;
  readonly bindingKind: "product_function_v1";
  readonly commandFingerprint: `sha256:${string}`;
  readonly preparedFingerprint: `sha256:${string}`;
  readonly bindingDigest: `sha256:${string}`;
  readonly functionResources: ProductFunctionPrepareFreezePlanValueV1["functionResources"];
  readonly contractResources: ProductFunctionPrepareFreezePlanValueV1["contractResources"];
}>;

export type ProductFunctionPreparationBindingFreezeEntriesResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationBindingFreezeEntriesValueV1;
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
  "schemaVersion",
  "bindingKind",
  "commandFingerprint",
  "preparedFingerprint",
  "bindingDigest",
  "functionEntries",
  "contractEntries",
] as const);
const OPTIONAL_KEYS = Object.freeze(["outputSemanticValidator"] as const);
const FORBIDDEN = Object.freeze([
  "body",
  "source",
  "callback",
  "execute",
  "Date",
] as const);

function mismatch(): ProductFunctionPreparationBindingFreezeEntriesResultV1 {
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

export function verifyProductFunctionPreparationBindingFreezeEntriesV1(
  input: unknown,
): ProductFunctionPreparationBindingFreezeEntriesResultV1 {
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
      modelResolution: unknown;
      schemaVersion: unknown;
      bindingKind: unknown;
      commandFingerprint: unknown;
      preparedFingerprint: unknown;
      bindingDigest: unknown;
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
      modelResolution: root.get("modelResolution"),
      schemaVersion: root.get("schemaVersion"),
      bindingKind: root.get("bindingKind"),
      commandFingerprint: root.get("commandFingerprint"),
      preparedFingerprint: root.get("preparedFingerprint"),
      bindingDigest: root.get("bindingDigest"),
    };
    if (root.has("outputSemanticValidator")) {
      forwarded.outputSemanticValidator = root.get("outputSemanticValidator");
    }
    const verified = verifyProductFunctionPreparationBindingClaimedDigestsV1(Object.freeze(forwarded));
    if (verified.status !== "ok") return mismatch();
    const entries = verifyProductFunctionPrepareFreezeEntriesV1(Object.freeze({
      functionRef: verified.value.functionRef,
      functionFingerprint: verified.value.functionFingerprint,
      inputContractRef: verified.value.inputContractRef,
      inputContractFingerprint: verified.value.inputContractFingerprint,
      outputContractRef: verified.value.outputContractRef,
      outputContractFingerprint: verified.value.outputContractFingerprint,
      functionEntries: root.get("functionEntries"),
      contractEntries: root.get("contractEntries"),
    }));
    if (entries.status !== "ok") return mismatch();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...verified.value,
        functionResources: entries.value.functionResources,
        contractResources: entries.value.contractResources,
      }),
    });
  } catch {
    return mismatch();
  }
}
