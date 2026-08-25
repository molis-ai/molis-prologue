import { verifyProductFunctionPreparationBindingFingerprintsV1 } from "./prepare-binding-fingerprints.js";
import { compileContractSemanticValidatorDescriptorV1 } from "../core/domain/contract.js";
import type { ContractSemanticValidatorDescriptor } from "../core/domain/contract.js";
import type { PromptBuilderDescriptorV1 } from "../core/domain/prompt-builder.js";

export type ProductFunctionPreparationBindingOutputValidatorValueV1 = Readonly<{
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
}>;

export type ProductFunctionPreparationBindingOutputValidatorResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationBindingOutputValidatorValueV1;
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
] as const);
const OPTIONAL_KEYS = Object.freeze(["outputSemanticValidator"] as const);
const DESCRIPTOR_KEYS = Object.freeze(["kind", "key", "version", "fingerprint"] as const);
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

function mismatch(): ProductFunctionPreparationBindingOutputValidatorResultV1 {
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

function isDescriptorInvalid(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  try {
    const code = Object.getOwnPropertyDescriptor(error, "code");
    const issues = Object.getOwnPropertyDescriptor(error, "issueRefs");
    if (
      code === undefined ||
      !Object.prototype.hasOwnProperty.call(code, "value") ||
      code.value !== "CONTRACT_INVALID" ||
      issues === undefined ||
      !Array.isArray(issues.value) ||
      issues.value.length !== 1
    ) {
      return false;
    }
    const issue = issues.value[0] as { readonly code?: unknown } | undefined;
    return issue !== undefined && issue.code === "CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID";
  } catch {
    return false;
  }
}

function ownDescriptor(value: unknown): ContractSemanticValidatorDescriptor | undefined {
  const closed = readClosedOptional(value, DESCRIPTOR_KEYS, []);
  if (!closed) return undefined;
  const kind = closed.get("kind");
  const key = closed.get("key");
  const version = closed.get("version");
  const fingerprint = closed.get("fingerprint");
  if (kind !== "product_function_v1" && kind !== "output_only_v1") return undefined;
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

export function verifyProductFunctionPreparationBindingOutputValidatorV1(
  input: unknown,
): ProductFunctionPreparationBindingOutputValidatorResultV1 {
  try {
    const root = readClosedOptional(input, REQUIRED_KEYS, OPTIONAL_KEYS);
    if (!root) return mismatch();
    const fingerprints = verifyProductFunctionPreparationBindingFingerprintsV1(Object.freeze({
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
    }));
    if (fingerprints.status !== "ok") return mismatch();
    const base = Object.freeze({
      inputResource: fingerprints.value.inputResource,
      inputValidationReceipt: fingerprints.value.inputValidationReceipt,
      promptBuilder: fingerprints.value.promptBuilder,
      functionRef: fingerprints.value.functionRef,
      inputContractRef: fingerprints.value.inputContractRef,
      outputContractRef: fingerprints.value.outputContractRef,
      functionFingerprint: fingerprints.value.functionFingerprint,
      inputContractFingerprint: fingerprints.value.inputContractFingerprint,
      outputContractFingerprint: fingerprints.value.outputContractFingerprint,
      operationDeadlineDigest: fingerprints.value.operationDeadlineDigest,
    });
    if (!root.has("outputSemanticValidator")) {
      return Object.freeze({
        status: "ok" as const,
        value: base,
      });
    }
    let compiled: ContractSemanticValidatorDescriptor;
    try {
      compiled = compileContractSemanticValidatorDescriptorV1(root.get("outputSemanticValidator"));
    } catch (error) {
      if (isDescriptorInvalid(error)) return mismatch();
      return mismatch();
    }
    const outputSemanticValidator = ownDescriptor(compiled);
    if (!outputSemanticValidator) return mismatch();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...base,
        outputSemanticValidator,
      }),
    });
  } catch {
    return mismatch();
  }
}
