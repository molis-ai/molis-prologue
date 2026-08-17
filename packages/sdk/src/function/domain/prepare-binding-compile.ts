import {
  verifyProductFunctionPreparationBindingFreezeEntriesV1,
  type ProductFunctionPreparationBindingFreezeEntriesValueV1,
} from "./prepare-binding-freeze-entries.js";

export type ProductFunctionPreparationBindingV1 =
  ProductFunctionPreparationBindingFreezeEntriesValueV1;

export type ProductFunctionPreparationBindingCompileResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationBindingV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "CONTRACT_MISMATCH" }>;

const BINDING_KEYS = Object.freeze([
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
  "functionResources",
  "contractResources",
] as const);
const OPTIONAL_BINDING_KEYS = Object.freeze(["outputSemanticValidator"] as const);

function mismatch(): ProductFunctionPreparationBindingCompileResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "CONTRACT_MISMATCH" as const,
  });
}

export function compileProductFunctionPreparationBindingV1(
  input: unknown,
): ProductFunctionPreparationBindingCompileResultV1 {
  try {
    const verified = verifyProductFunctionPreparationBindingFreezeEntriesV1(input);
    if (verified.status !== "ok") return mismatch();
    const source = verified.value as unknown as Record<string, unknown>;
    const binding: Record<string, unknown> = {};
    for (const key of BINDING_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(source, key)) return mismatch();
      binding[key] = source[key];
    }
    for (const key of OPTIONAL_BINDING_KEYS) {
      if (Object.prototype.hasOwnProperty.call(source, key)) {
        binding[key] = source[key];
      }
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze(binding) as ProductFunctionPreparationBindingV1,
    });
  } catch {
    return mismatch();
  }
}
