import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import type { OperationMutationReceipt } from "../../session/application/operation-service.js";

export interface ProductFunctionPrepareFinalizeBindingPort {
  finalizePreparationBinding(input: unknown): Promise<OperationMutationReceipt>;
}

const FACTORY_KEYS = Object.freeze(["operationFinalizeBinding"] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "attemptRef",
  "expectedStage",
  "bindingDigest",
  "preparedFingerprint",
  "stageIdempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "binding",
  "preparedCoreBytes",
  "signal",
  "callback",
  "execute",
  "Date",
  "schemaVersion",
  "failureFingerprint",
  "errorCode",
  "currentStage",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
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
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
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
  try {
    canonicalExactRefBytes(input as never, kind);
  } catch {
    invalid();
  }
  const snapshot = input as {
    readonly kind: K;
    readonly id: string;
    readonly revision: number;
  };
  return Object.freeze({
    kind,
    id: snapshot.id,
    revision: snapshot.revision,
  });
}

export function createProductFunctionPrepareFinalizeBinding(
  input: unknown,
): ProductFunctionPrepareFinalizeBindingPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const finalizeHost = factory?.get("operationFinalizeBinding");
  const finalizeProductFunctionPreparationBinding = ownMethod(
    finalizeHost,
    "finalizeProductFunctionPreparationBinding",
  );
  if (!factory || !finalizeProductFunctionPreparationBinding) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const finalizePreparationBinding = async (raw: unknown): Promise<OperationMutationReceipt> => {
    try {
      const root = readClosed(raw, INPUT_KEYS);
      if (!root) invalid();
      const expectedStage = root.get("expectedStage");
      const bindingDigest = root.get("bindingDigest");
      const preparedFingerprint = root.get("preparedFingerprint");
      const stageIdempotencyKey = root.get("stageIdempotencyKey");
      if (
        expectedStage !== "model_resolved" ||
        !isDigest(bindingDigest) ||
        !isDigest(preparedFingerprint) ||
        !isDerivedKey(stageIdempotencyKey)
      ) {
        invalid();
      }
      const operationRef = copyRef(root.get("operationRef"), "operation");
      const attemptRef = copyRef(root.get("attemptRef"), "attempt");
      return await finalizeProductFunctionPreparationBinding.call(finalizeHost, Object.freeze({
        operationRef,
        attemptRef,
        expectedStage,
        bindingDigest,
        preparedFingerprint,
        stageIdempotencyKey,
      })) as OperationMutationReceipt;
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
  return Object.freeze({ finalizePreparationBinding });
}
