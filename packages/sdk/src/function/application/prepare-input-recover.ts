import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import type { PreparedInputRecoverReceipt } from "../../session/application/resource-service.js";

export interface ProductFunctionPrepareInputRecoverPort {
  recoverPreparedInputForPreparation(input: unknown): Promise<PreparedInputRecoverReceipt>;
}

const FACTORY_KEYS = Object.freeze(["inputResourceRecover"] as const);
const INPUT_KEYS = Object.freeze([
  "sessionRef",
  "operationRef",
  "attemptRef",
  "resourceRef",
  "expectedContentDigest",
] as const);
const FORBIDDEN = Object.freeze([
  "body",
  "source",
  "receiptDigest",
  "expectedReceiptDigest",
  "valueFingerprint",
  "signal",
  "Date",
  "schemaVersion",
  "binding",
  "dispatchFence",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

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

function copyRef<K extends "session" | "operation" | "attempt" | "result-resource">(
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

export function createProductFunctionPrepareInputRecover(
  input: unknown,
): ProductFunctionPrepareInputRecoverPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const recoverHost = factory?.get("inputResourceRecover");
  const recoverPreparedInput = ownMethod(recoverHost, "recoverPreparedInput");
  if (!factory || !recoverPreparedInput) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const recoverPreparedInputForPreparation = async (
    raw: unknown,
  ): Promise<PreparedInputRecoverReceipt> => {
    try {
      const root = readClosed(raw, INPUT_KEYS);
      if (!root) invalid();
      const expectedContentDigest = root.get("expectedContentDigest");
      if (!isDigest(expectedContentDigest)) invalid();
      const sessionRef = copyRef(root.get("sessionRef"), "session");
      const operationRef = copyRef(root.get("operationRef"), "operation");
      const attemptRef = copyRef(root.get("attemptRef"), "attempt");
      const resourceRef = copyRef(root.get("resourceRef"), "result-resource");
      return await recoverPreparedInput.call(recoverHost, Object.freeze({
        sessionRef,
        operationRef,
        attemptRef,
        resourceRef,
        expectedContentDigest,
      })) as PreparedInputRecoverReceipt;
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
  return Object.freeze({ recoverPreparedInputForPreparation });
}
