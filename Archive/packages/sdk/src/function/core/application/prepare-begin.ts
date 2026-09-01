import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { canonicalSafeIntegerDecimalBytes } from "../../../kernel/canonical-integer.js";
import type { PrepareBeginDependencyPort } from "../ports/prepare-dependencies.js";

export interface ProductFunctionPrepareBeginPort<Result = unknown> {
  beginPreparation(input: unknown): Promise<Result>;
}

const FACTORY_KEYS = Object.freeze(["operationBegin"] as const);
const INPUT_KEYS = Object.freeze([
  "sessionRef",
  "operationId",
  "attemptId",
  "commandFingerprint",
  "inputValueFingerprint",
  "operationTotalMs",
  "idempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "schemaVersion",
  "kind",
  "functionRef",
  "callback",
  "execute",
  "fingerprint",
  "binding",
  "expectedStage",
  "failureFingerprint",
  "Date",
  "currentStage",
  "errorCode",
  "signal",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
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

function isDerivedKey(value: unknown): value is string {
  if (typeof value !== "string" || !KEY_PATTERN.test(value)) return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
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

function copySessionRef(
  input: unknown,
): Readonly<{ readonly kind: "session"; readonly id: string; readonly revision: number }> {
  const decoded = decodeExactRefV1(input, "session");
  if (decoded.status !== "ok") invalid();
  return decoded.value;
}

export function createProductFunctionPrepareBegin<Result>(
  input: Readonly<{ readonly operationBegin: PrepareBeginDependencyPort<Result> }>,
): ProductFunctionPrepareBeginPort<Result>;
export function createProductFunctionPrepareBegin<Result = unknown>(
  input: unknown,
): ProductFunctionPrepareBeginPort<Result>;
export function createProductFunctionPrepareBegin<Result = unknown>(
  input: unknown,
): ProductFunctionPrepareBeginPort<Result> {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const beginHost = factory?.get("operationBegin");
  const beginProductFunctionPreparation = ownMethod(beginHost, "beginProductFunctionPreparation");
  if (!factory || !beginProductFunctionPreparation) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const beginPreparation = async (raw: unknown): Promise<Result> => {
    try {
      const root = readClosed(raw, INPUT_KEYS);
      if (!root) invalid();
      const operationId = root.get("operationId");
      const attemptId = root.get("attemptId");
      const commandFingerprint = root.get("commandFingerprint");
      const inputValueFingerprint = root.get("inputValueFingerprint");
      const operationTotalMs = root.get("operationTotalMs");
      const idempotencyKey = root.get("idempotencyKey");
      if (
        !isDerivedKey(operationId) ||
        !isDerivedKey(attemptId) ||
        !isDigest(commandFingerprint) ||
        !isDigest(inputValueFingerprint) ||
        !isTotalMs(operationTotalMs) ||
        !isDerivedKey(idempotencyKey)
      ) {
        invalid();
      }
      const sessionRef = copySessionRef(root.get("sessionRef"));
      return await beginProductFunctionPreparation.call(beginHost, Object.freeze({
        sessionRef,
        operationId,
        attemptId,
        commandFingerprint,
        inputValueFingerprint,
        operationTotalMs,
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
  return Object.freeze({ beginPreparation });
}
