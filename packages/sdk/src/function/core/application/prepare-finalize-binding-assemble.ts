import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import type { PrepareFinalizeBindingDependencyPort } from "../ports/prepare-dependencies.js";
import { assembleProductFunctionPreparationBindingDigestV1 } from "../domain/prepare-binding-assemble.js";

export interface ProductFunctionPrepareFinalizeBindingAssemblePort<Result = unknown> {
  finalizePreparationBindingAssembled(input: unknown): Promise<Result>;
}

const FACTORY_KEYS = Object.freeze(["operationFinalizeBinding"] as const);
const CORE_KEYS = Object.freeze([
  "operationRef",
  "attemptRef",
  "sessionRef",
  "functionRef",
  "functionFingerprint",
  "functionBundleRef",
  "functionBundleReceiptDigest",
  "inputContractRef",
  "inputContractFingerprint",
  "outputContractRef",
  "outputContractFingerprint",
  "contractBundleRef",
  "contractBundleReceiptDigest",
  "preparedInputResourceReceiptCanonicalBytes",
  "inputValidationReceiptDigest",
  "modelResolutionRef",
  "modelResolutionReceiptDigest",
  "promptBuilderDescriptorCanonicalBytes",
  "operationDeadlineDigest",
] as const);
const OPTIONAL_KEYS = Object.freeze([
  "outputSemanticValidatorDescriptorCanonicalBytes",
] as const);
const INPUT_KEYS = Object.freeze([
  "prepareCommandFingerprint",
  ...CORE_KEYS,
  "expectedStage",
  "stageIdempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "binding",
  "bindingDigest",
  "preparedFingerprint",
  "preparedCoreBytes",
  "signal",
  "callback",
  "execute",
  "Date",
  "schemaVersion",
] as const);
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();

function invalid(): never {
  throw Object.freeze({
    code: "FUNCTION_PREPARE_INPUT_INVALID" as const,
    retry: "never" as const,
    recovery: "fix_input" as const,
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
  optional: readonly string[] = Object.freeze([]),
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

function isDerivedKey(value: unknown): value is string {
  if (typeof value !== "string" || !KEY_PATTERN.test(value)) return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256;
}

function ownMethod(input: unknown, key: string): ((payload: unknown) => Promise<unknown>) | undefined {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor && typeof descriptor.value === "function"
      ? descriptor.value as (payload: unknown) => Promise<unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

function copyRef<K extends "operation" | "attempt">(
  input: unknown,
  kind: K,
): Readonly<{ readonly kind: K; readonly id: string; readonly revision: number }> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") invalid();
  return decoded.value;
}

function copyAssembleInput(root: ReadonlyMap<string, unknown>): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    prepareCommandFingerprint: root.get("prepareCommandFingerprint"),
  };
  for (const key of CORE_KEYS) {
    payload[key] = root.get(key);
  }
  if (root.has("outputSemanticValidatorDescriptorCanonicalBytes")) {
    payload.outputSemanticValidatorDescriptorCanonicalBytes =
      root.get("outputSemanticValidatorDescriptorCanonicalBytes");
  }
  return payload;
}

export function createProductFunctionPrepareFinalizeBindingAssemble<Result>(
  input: Readonly<{
    readonly operationFinalizeBinding: PrepareFinalizeBindingDependencyPort<Result>;
  }>,
): ProductFunctionPrepareFinalizeBindingAssemblePort<Result>;
export function createProductFunctionPrepareFinalizeBindingAssemble<Result = unknown>(
  input: unknown,
): ProductFunctionPrepareFinalizeBindingAssemblePort<Result>;
export function createProductFunctionPrepareFinalizeBindingAssemble<Result = unknown>(
  input: unknown,
): ProductFunctionPrepareFinalizeBindingAssemblePort<Result> {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]), Object.freeze([]));
  const finalizeHost = factory?.get("operationFinalizeBinding");
  const finalizeProductFunctionPreparationBinding = ownMethod(
    finalizeHost,
    "finalizeProductFunctionPreparationBinding",
  );
  if (!factory || !finalizeProductFunctionPreparationBinding) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const finalizePreparationBindingAssembled = async (
    raw: unknown,
  ): Promise<Result> => {
    try {
      const root = readClosed(raw, INPUT_KEYS, OPTIONAL_KEYS);
      if (!root) invalid();
      const expectedStage = root.get("expectedStage");
      const stageIdempotencyKey = root.get("stageIdempotencyKey");
      if (expectedStage !== "model_resolved" || !isDerivedKey(stageIdempotencyKey)) {
        invalid();
      }
      const operationRef = copyRef(root.get("operationRef"), "operation");
      const attemptRef = copyRef(root.get("attemptRef"), "attempt");
      const assembled = assembleProductFunctionPreparationBindingDigestV1(copyAssembleInput(root));
      if (assembled.status !== "ok") invalid();
      return await finalizeProductFunctionPreparationBinding.call(finalizeHost, Object.freeze({
        operationRef,
        attemptRef,
        expectedStage,
        bindingDigest: assembled.value.bindingDigest,
        preparedFingerprint: assembled.value.preparedFingerprint,
        stageIdempotencyKey,
      })) as Result;
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        Object.prototype.hasOwnProperty.call(error, "code")
      ) {
        throw error;
      }
      invalid();
    }
  };
  return Object.freeze({ finalizePreparationBindingAssembled });
}
