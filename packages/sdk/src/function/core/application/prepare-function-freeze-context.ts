import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { canonicalSafeIntegerDecimalBytes } from "../../../kernel/canonical-integer.js";
import { createProductFunctionPrepareFunctionFreeze } from "./prepare-function-freeze.js";
import type { ProductFunctionPrepareFreezeOnlyPortV1 } from "../ports/prepare-freeze.js";

export interface ProductFunctionPrepareFunctionFreezeFromContextPort<Result = unknown> {
  freezeFunctionFromContext(input: unknown): Promise<Result>;
}

const FACTORY_KEYS = Object.freeze(["functionFreeze", "capabilityContextDigest"] as const);
const INPUT_KEYS = Object.freeze([
  "sessionRef",
  "operationRef",
  "attemptRef",
  "deadline",
  "signal",
  "functionRef",
  "expectedFingerprint",
  "idempotencyKey",
] as const);
const DEADLINE_KEYS = Object.freeze([
  "schemaVersion",
  "startedAtMonotonicMs",
  "expiresAtMonotonicMs",
  "clockFingerprint",
  "deadlineDigest",
] as const);
const FORBIDDEN = Object.freeze([
  "capabilityContextDigest",
  "owner",
  "callback",
  "execute",
  "contracts",
  "Date",
  "binding",
  "schemaVersion",
  "currentStage",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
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

function isIdempotencyKey(value: unknown): value is string {
  if (typeof value !== "string" || !KEY_PATTERN.test(value)) return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256;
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


function copyRef<K extends "session" | "operation" | "attempt" | "product-function">(
  input: unknown,
  kind: K,
): Readonly<{ readonly kind: K; readonly id: string; readonly revision: number }> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") invalid();
  return decoded.value;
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

export function createProductFunctionPrepareFunctionFreezeFromContext<Result>(
  input: Readonly<{
    readonly functionFreeze: ProductFunctionPrepareFreezeOnlyPortV1<"product-function", Result>;
    readonly capabilityContextDigest: `sha256:${string}`;
  }>,
): ProductFunctionPrepareFunctionFreezeFromContextPort<Result>;
export function createProductFunctionPrepareFunctionFreezeFromContext<Result = unknown>(
  input: unknown,
): ProductFunctionPrepareFunctionFreezeFromContextPort<Result>;
export function createProductFunctionPrepareFunctionFreezeFromContext<Result = unknown>(
  input: unknown,
): ProductFunctionPrepareFunctionFreezeFromContextPort<Result> {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const capabilityContextDigest = factory?.get("capabilityContextDigest");
  if (!factory || !isDigest(capabilityContextDigest)) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const base = createProductFunctionPrepareFunctionFreeze<Result>(Object.freeze({
    functionFreeze: factory.get("functionFreeze"),
    capabilityContextDigest,
  }));
  const freezeFunctionFromContext = async (
    raw: unknown,
  ): Promise<Result> => {
    try {
      const root = readClosed(raw, INPUT_KEYS);
      if (!root) invalid();
      copyRef(root.get("attemptRef"), "attempt");
      copyDeadline(root.get("deadline"));
      const idempotencyKey = root.get("idempotencyKey");
      const expectedFingerprint = root.get("expectedFingerprint");
      if (!isIdempotencyKey(idempotencyKey) || !isDigest(expectedFingerprint)) {
        invalid();
      }
      const sessionRef = copyRef(root.get("sessionRef"), "session");
      const operationRef = copyRef(root.get("operationRef"), "operation");
      const functionRef = copyRef(root.get("functionRef"), "product-function");
      return await base.freezeFunction(Object.freeze({
        sessionRef,
        operationRef,
        functionRef,
        expectedFingerprint,
        idempotencyKey,
      }));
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
  return Object.freeze({ freezeFunctionFromContext });
}
