import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import { verifyProductFunctionPreparationBindingBundleRefsV1 } from "./prepare-binding-bundle-refs.js";
import type { ContractSemanticValidatorDescriptor } from "../core/domain/contract.js";
import type { PromptBuilderDescriptorV1 } from "../core/domain/prompt-builder.js";

export type ProductFunctionPreparationModelResolutionV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly sessionRef: Readonly<{ readonly kind: "session"; readonly id: string; readonly revision: number }>;
  readonly operationRef: Readonly<{ readonly kind: "operation"; readonly id: string; readonly revision: number }>;
  readonly source: "exact" | "purpose_binding";
  readonly modelRef: Readonly<{ readonly kind: "model"; readonly id: string; readonly revision: number }>;
  readonly modelFingerprint: `sha256:${string}`;
  readonly providerId: string;
  readonly credentialRef: Readonly<{ readonly kind: "credential"; readonly id: string; readonly revision: number }>;
  readonly adapterRef: Readonly<{ readonly kind: "provider-adapter"; readonly id: string; readonly revision: number }>;
  readonly adapterDescriptorDigest: `sha256:${string}`;
  readonly providerModelName: string;
  readonly capabilityRequirementDigest: `sha256:${string}`;
  readonly capabilityFingerprint: `sha256:${string}`;
  readonly frozenBundleRef: Readonly<{ readonly kind: "frozen-resource-bundle"; readonly id: string; readonly revision: number }>;
  readonly frozenBundleReceiptDigest: `sha256:${string}`;
  readonly purposeBinding?: Readonly<{
    readonly purpose: string;
    readonly catalogRef: Readonly<{ readonly kind: "model"; readonly id: string; readonly revision: number }>;
    readonly catalogFingerprint: `sha256:${string}`;
    readonly bindingFingerprint: `sha256:${string}`;
  }>;
  readonly receiptDigest: `sha256:${string}`;
}>;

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
  readonly modelResolution: ProductFunctionPreparationModelResolutionV1;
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
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>([...required, ...optional]);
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

const RECEIPT_REQUIRED = Object.freeze([
  "schemaVersion",
  "sessionRef",
  "operationRef",
  "source",
  "modelRef",
  "modelFingerprint",
  "providerId",
  "credentialRef",
  "adapterRef",
  "adapterDescriptorDigest",
  "providerModelName",
  "capabilityRequirementDigest",
  "capabilityFingerprint",
  "frozenBundleRef",
  "frozenBundleReceiptDigest",
  "receiptDigest",
] as const);
const RECEIPT_OPTIONAL = Object.freeze(["purposeBinding"] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function copyRef<K extends "session" | "operation" | "model" | "credential" | "provider-adapter" | "frozen-resource-bundle">(
  input: unknown,
  kind: K,
): Readonly<{ readonly kind: K; readonly id: string; readonly revision: number }> | undefined {
  try {
    canonicalExactRefBytes(input as never, kind);
  } catch {
    return undefined;
  }
  const snapshot = input as { readonly kind: K; readonly id: string; readonly revision: number };
  return Object.freeze({ kind, id: snapshot.id, revision: snapshot.revision });
}

function readBindingModelResolution(input: unknown): ProductFunctionPreparationModelResolutionV1 | undefined {
  const values = readClosedOptional(input, RECEIPT_REQUIRED, RECEIPT_OPTIONAL, Object.freeze([]));
  if (!values) return undefined;
  if (values.get("schemaVersion") !== 1) return undefined;
  const source = values.get("source");
  if (source !== "exact" && source !== "purpose_binding") return undefined;
  const hasPurpose = values.has("purposeBinding");
  if (source === "exact" && hasPurpose) return undefined;
  if (source === "purpose_binding" && !hasPurpose) return undefined;
  const sessionRef = copyRef(values.get("sessionRef"), "session");
  const operationRef = copyRef(values.get("operationRef"), "operation");
  const modelRef = copyRef(values.get("modelRef"), "model");
  const credentialRef = copyRef(values.get("credentialRef"), "credential");
  const adapterRef = copyRef(values.get("adapterRef"), "provider-adapter");
  const frozenBundleRef = copyRef(values.get("frozenBundleRef"), "frozen-resource-bundle");
  const modelFingerprint = values.get("modelFingerprint");
  const adapterDescriptorDigest = values.get("adapterDescriptorDigest");
  const capabilityRequirementDigest = values.get("capabilityRequirementDigest");
  const capabilityFingerprint = values.get("capabilityFingerprint");
  const frozenBundleReceiptDigest = values.get("frozenBundleReceiptDigest");
  const receiptDigest = values.get("receiptDigest");
  const providerId = values.get("providerId");
  const providerModelName = values.get("providerModelName");
  if (
    sessionRef === undefined ||
    operationRef === undefined ||
    modelRef === undefined ||
    credentialRef === undefined ||
    adapterRef === undefined ||
    frozenBundleRef === undefined ||
    typeof providerId !== "string" ||
    typeof providerModelName !== "string" ||
    typeof modelFingerprint !== "string" ||
    !DIGEST_PATTERN.test(modelFingerprint) ||
    typeof adapterDescriptorDigest !== "string" ||
    !DIGEST_PATTERN.test(adapterDescriptorDigest) ||
    typeof capabilityRequirementDigest !== "string" ||
    !DIGEST_PATTERN.test(capabilityRequirementDigest) ||
    typeof capabilityFingerprint !== "string" ||
    !DIGEST_PATTERN.test(capabilityFingerprint) ||
    typeof frozenBundleReceiptDigest !== "string" ||
    !DIGEST_PATTERN.test(frozenBundleReceiptDigest) ||
    typeof receiptDigest !== "string" ||
    !DIGEST_PATTERN.test(receiptDigest)
  ) {
    return undefined;
  }
  const result: {
    schemaVersion: 1;
    sessionRef: typeof sessionRef;
    operationRef: typeof operationRef;
    source: "exact" | "purpose_binding";
    modelRef: typeof modelRef;
    modelFingerprint: `sha256:${string}`;
    providerId: string;
    credentialRef: typeof credentialRef;
    adapterRef: typeof adapterRef;
    adapterDescriptorDigest: `sha256:${string}`;
    providerModelName: string;
    capabilityRequirementDigest: `sha256:${string}`;
    capabilityFingerprint: `sha256:${string}`;
    frozenBundleRef: typeof frozenBundleRef;
    frozenBundleReceiptDigest: `sha256:${string}`;
    purposeBinding?: ProductFunctionPreparationModelResolutionV1["purposeBinding"];
    receiptDigest: `sha256:${string}`;
  } = {
    schemaVersion: 1,
    sessionRef,
    operationRef,
    source,
    modelRef,
    modelFingerprint: modelFingerprint as `sha256:${string}`,
    providerId,
    credentialRef,
    adapterRef,
    adapterDescriptorDigest: adapterDescriptorDigest as `sha256:${string}`,
    providerModelName,
    capabilityRequirementDigest: capabilityRequirementDigest as `sha256:${string}`,
    capabilityFingerprint: capabilityFingerprint as `sha256:${string}`,
    frozenBundleRef,
    frozenBundleReceiptDigest: frozenBundleReceiptDigest as `sha256:${string}`,
    receiptDigest: receiptDigest as `sha256:${string}`,
  };
  if (hasPurpose) {
    const purposeValues = readClosedOptional(
      values.get("purposeBinding"),
      Object.freeze(["purpose", "catalogRef", "catalogFingerprint", "bindingFingerprint"]),
      Object.freeze([]),
    );
    if (!purposeValues) return undefined;
    const purpose = purposeValues.get("purpose");
    const catalogRef = copyRef(purposeValues.get("catalogRef"), "model");
    const catalogFingerprint = purposeValues.get("catalogFingerprint");
    const bindingFingerprint = purposeValues.get("bindingFingerprint");
    if (
      typeof purpose !== "string" ||
      catalogRef === undefined ||
      typeof catalogFingerprint !== "string" ||
      !DIGEST_PATTERN.test(catalogFingerprint) ||
      typeof bindingFingerprint !== "string" ||
      !DIGEST_PATTERN.test(bindingFingerprint)
    ) {
      return undefined;
    }
    result.purposeBinding = Object.freeze({
      purpose,
      catalogRef,
      catalogFingerprint: catalogFingerprint as `sha256:${string}`,
      bindingFingerprint: bindingFingerprint as `sha256:${string}`,
    });
  }
  return Object.freeze(result);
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
    const parsed = readBindingModelResolution(root.get("modelResolution"));
    if (parsed === undefined) return mismatch();
    if (
      !sameRef(parsed.sessionRef, verified.value.inputResource.sessionRef) ||
      !sameRef(parsed.operationRef, verified.value.inputResource.operationRef)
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
