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
const INPUT_RESOURCE_REF_KEYS = Object.freeze([
  "sessionRef",
  "operationRef",
  "attemptRef",
] as const);

function mismatch(): ProductFunctionPreparationBindingCompileResultV1 {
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
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>([...required, ...optional]);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return undefined;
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

function readInputResourceRefs(
  input: unknown,
): ReadonlyMap<string, unknown> | undefined {
  try {
    if (typeof input !== "object" || input === null) return undefined;
    const values = new Map<string, unknown>();
    for (const key of INPUT_RESOURCE_REF_KEYS) {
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
    return values;
  } catch {
    return undefined;
  }
}

function projectBinding(
  verified: ProductFunctionPreparationBindingFreezeEntriesValueV1,
): ProductFunctionPreparationBindingV1 {
  const required: Omit<ProductFunctionPreparationBindingV1, "outputSemanticValidator"> =
    Object.freeze({
      inputResource: verified.inputResource,
      inputValidationReceipt: verified.inputValidationReceipt,
      promptBuilder: verified.promptBuilder,
      functionRef: verified.functionRef,
      inputContractRef: verified.inputContractRef,
      outputContractRef: verified.outputContractRef,
      functionFingerprint: verified.functionFingerprint,
      inputContractFingerprint: verified.inputContractFingerprint,
      outputContractFingerprint: verified.outputContractFingerprint,
      operationDeadlineDigest: verified.operationDeadlineDigest,
      functionBundleRef: verified.functionBundleRef,
      functionBundleReceiptDigest: verified.functionBundleReceiptDigest,
      contractBundleRef: verified.contractBundleRef,
      contractBundleReceiptDigest: verified.contractBundleReceiptDigest,
      modelResolution: verified.modelResolution,
      schemaVersion: verified.schemaVersion,
      bindingKind: verified.bindingKind,
      commandFingerprint: verified.commandFingerprint,
      preparedFingerprint: verified.preparedFingerprint,
      bindingDigest: verified.bindingDigest,
      functionResources: verified.functionResources,
      contractResources: verified.contractResources,
    });
  return Object.prototype.hasOwnProperty.call(verified, "outputSemanticValidator") &&
      verified.outputSemanticValidator !== undefined
    ? Object.freeze({
        ...required,
        outputSemanticValidator: verified.outputSemanticValidator,
      })
    : required;
}

export function compileProductFunctionPreparationBindingV1(
  input: unknown,
): ProductFunctionPreparationBindingCompileResultV1 {
  try {
    const verified = verifyProductFunctionPreparationBindingFreezeEntriesV1(input);
    if (verified.status !== "ok") return mismatch();
    return Object.freeze({
      status: "ok" as const,
      value: projectBinding(verified.value),
    });
  } catch {
    return mismatch();
  }
}

export function verifyCompiledProductFunctionPreparationBindingV1(
  input: unknown,
): ProductFunctionPreparationBindingCompileResultV1 {
  try {
    const binding = readClosedOptional(input, BINDING_KEYS, OPTIONAL_BINDING_KEYS);
    if (!binding) return mismatch();
    const inputResourceRefs = readInputResourceRefs(binding.get("inputResource"));
    if (!inputResourceRefs) return mismatch();
    const requiredCompilerInput = Object.freeze({
      sessionRef: inputResourceRefs.get("sessionRef"),
      operationRef: inputResourceRefs.get("operationRef"),
      attemptRef: inputResourceRefs.get("attemptRef"),
      inputResource: binding.get("inputResource"),
      inputValidationReceipt: binding.get("inputValidationReceipt"),
      promptBuilder: binding.get("promptBuilder"),
      functionRef: binding.get("functionRef"),
      inputContractRef: binding.get("inputContractRef"),
      outputContractRef: binding.get("outputContractRef"),
      functionFingerprint: binding.get("functionFingerprint"),
      inputContractFingerprint: binding.get("inputContractFingerprint"),
      outputContractFingerprint: binding.get("outputContractFingerprint"),
      operationDeadlineDigest: binding.get("operationDeadlineDigest"),
      functionBundleRef: binding.get("functionBundleRef"),
      functionBundleReceiptDigest: binding.get("functionBundleReceiptDigest"),
      contractBundleRef: binding.get("contractBundleRef"),
      contractBundleReceiptDigest: binding.get("contractBundleReceiptDigest"),
      modelResolution: binding.get("modelResolution"),
      schemaVersion: binding.get("schemaVersion"),
      bindingKind: binding.get("bindingKind"),
      commandFingerprint: binding.get("commandFingerprint"),
      preparedFingerprint: binding.get("preparedFingerprint"),
      bindingDigest: binding.get("bindingDigest"),
      functionEntries: binding.get("functionResources"),
      contractEntries: binding.get("contractResources"),
    });
    const compilerInput = binding.has("outputSemanticValidator")
      ? Object.freeze({
          ...requiredCompilerInput,
          outputSemanticValidator: binding.get("outputSemanticValidator"),
        })
      : requiredCompilerInput;
    return compileProductFunctionPreparationBindingV1(compilerInput);
  } catch {
    return mismatch();
  }
}
