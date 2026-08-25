import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import type { PrepareFailDependencyPort } from "../ports/prepare-dependencies.js";

export interface ProductFunctionPrepareFailPort<Result = unknown> {
  failPreparation(input: unknown): Promise<Result>;
}

const FACTORY_KEYS = Object.freeze(["operationFail"] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "attemptRef",
  "terminalFingerprint",
  "errorCode",
  "idempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "expectedStage",
  "failureFingerprint",
  "binding",
  "callback",
  "execute",
  "Date",
  "schemaVersion",
  "currentStage",
  "safeCauseDigest",
] as const);
const FAIL_CODES = Object.freeze([
  "FUNCTION_REVISION_UNAVAILABLE",
  "FUNCTION_NOT_EXECUTABLE",
  "MODEL_RESOLUTION_FAILED",
  "FUNCTION_TIMEOUT",
  "FUNCTION_CANCELLED",
  "FUNCTION_PREPARE_UNAVAILABLE",
  "RECONCILIATION_REQUIRED",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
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

function isIdempotencyKey(value: unknown): value is string {
  if (typeof value !== "string" || !KEY_PATTERN.test(value)) return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isFailCode(value: unknown): value is (typeof FAIL_CODES)[number] {
  return typeof value === "string" && (FAIL_CODES as readonly string[]).includes(value);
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

export function createProductFunctionPrepareFail<Result>(
  input: Readonly<{ readonly operationFail: PrepareFailDependencyPort<Result> }>,
): ProductFunctionPrepareFailPort<Result>;
export function createProductFunctionPrepareFail<Result = unknown>(
  input: unknown,
): ProductFunctionPrepareFailPort<Result>;
export function createProductFunctionPrepareFail<Result = unknown>(
  input: unknown,
): ProductFunctionPrepareFailPort<Result> {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const failHost = factory?.get("operationFail");
  const failProductFunctionPreparation = ownMethod(failHost, "failProductFunctionPreparation");
  if (!factory || !failProductFunctionPreparation) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const failPreparation = async (raw: unknown): Promise<Result> => {
    try {
      const root = readClosed(raw, INPUT_KEYS);
      if (!root) invalid();
      const terminalFingerprint = root.get("terminalFingerprint");
      const errorCode = root.get("errorCode");
      const idempotencyKey = root.get("idempotencyKey");
      if (!isDigest(terminalFingerprint) || !isFailCode(errorCode) || !isIdempotencyKey(idempotencyKey)) {
        invalid();
      }
      const operationRef = copyRef(root.get("operationRef"), "operation");
      const attemptRef = copyRef(root.get("attemptRef"), "attempt");
      return await failProductFunctionPreparation.call(failHost, Object.freeze({
        operationRef,
        attemptRef,
        terminalFingerprint,
        errorCode,
        idempotencyKey,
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
  return Object.freeze({ failPreparation });
}
