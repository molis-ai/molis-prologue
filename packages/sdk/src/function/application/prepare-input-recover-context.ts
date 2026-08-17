import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import { canonicalSafeIntegerDecimalBytes } from "../../kernel/canonical-integer.js";
import type { PreparedInputRecoverReceipt } from "../../session/application/resource-service.js";

export interface ProductFunctionPrepareInputRecoverFromContextPort {
  recoverPreparedInputFromContext(input: unknown): Promise<PreparedInputRecoverReceipt>;
}

const FACTORY_KEYS = Object.freeze(["inputResourceRecover"] as const);
const INPUT_KEYS = Object.freeze([
  "sessionRef",
  "operationRef",
  "attemptRef",
  "deadline",
  "signal",
  "resourceRef",
  "expectedContentDigest",
] as const);
const DEADLINE_KEYS = Object.freeze([
  "schemaVersion",
  "startedAtMonotonicMs",
  "expiresAtMonotonicMs",
  "clockFingerprint",
  "deadlineDigest",
] as const);
const FORBIDDEN = Object.freeze([
  "body",
  "source",
  "receiptDigest",
  "expectedReceiptDigest",
  "valueFingerprint",
  "Date",
  "schemaVersion",
  "binding",
  "dispatchFence",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const CLOCK_FINGERPRINT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();
const MIN_TOTAL_MS = 1;
const MAX_TOTAL_MS = 900000;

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

function isClockFingerprint(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256 && CLOCK_FINGERPRINT_PATTERN.test(value);
}

function isTotalMs(value: unknown): value is number {
  if (canonicalSafeIntegerDecimalBytes(value) === undefined) return false;
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= MIN_TOTAL_MS &&
    value <= MAX_TOTAL_MS;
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

function copyDeadline(deadline: unknown): void {
  const root = readClosed(deadline, DEADLINE_KEYS, Object.freeze([]));
  if (!root) invalid();
  if (root.get("schemaVersion") !== 1) invalid();
  if (!isDigest(root.get("deadlineDigest"))) invalid();
  if (!isClockFingerprint(root.get("clockFingerprint"))) invalid();
  const started = root.get("startedAtMonotonicMs");
  const expires = root.get("expiresAtMonotonicMs");
  if (
    canonicalSafeIntegerDecimalBytes(started) === undefined ||
    canonicalSafeIntegerDecimalBytes(expires) === undefined
  ) {
    invalid();
  }
  const total = (expires as number) - (started as number);
  if (!isTotalMs(total)) invalid();
}

export function createProductFunctionPrepareInputRecoverFromContext(
  input: unknown,
): ProductFunctionPrepareInputRecoverFromContextPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const recoverHost = factory?.get("inputResourceRecover");
  const recoverPreparedInput = ownMethod(recoverHost, "recoverPreparedInput");
  if (!factory || !recoverPreparedInput) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const recoverPreparedInputFromContext = async (
    raw: unknown,
  ): Promise<PreparedInputRecoverReceipt> => {
    try {
      const root = readClosed(raw, INPUT_KEYS);
      if (!root) invalid();
      copyDeadline(root.get("deadline"));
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
  return Object.freeze({ recoverPreparedInputFromContext });
}
