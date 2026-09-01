import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { canonicalSafeIntegerDecimalBytes } from "../../../kernel/canonical-integer.js";
import type { PrepareDeadlineCheckDependencyPort } from "../ports/prepare-dependencies.js";

export interface ProductFunctionPrepareDeadlineCheckPort<Result = unknown> {
  checkDeadline(input: unknown): Promise<Result>;
}

const FACTORY_KEYS = Object.freeze(["operationDeadline"] as const);
const INPUT_KEYS = Object.freeze(["operationRef", "attemptRef", "operationTotalMs"] as const);
const FORBIDDEN = Object.freeze([
  "signal",
  "Date",
  "schemaVersion",
  "binding",
  "expectedStage",
  "currentStage",
  "body",
  "startedAtMonotonicMs",
  "expiresAtMonotonicMs",
  "nowMonotonicMs",
] as const);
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

function copyRef<K extends string>(
  input: unknown,
  kind: K,
): Readonly<{ readonly kind: K; readonly id: string; readonly revision: number }> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") invalid();
  return decoded.value;
}

export function createProductFunctionPrepareDeadlineCheck<Result>(
  input: Readonly<{ readonly operationDeadline: PrepareDeadlineCheckDependencyPort<Result> }>,
): ProductFunctionPrepareDeadlineCheckPort<Result>;
export function createProductFunctionPrepareDeadlineCheck<Result = unknown>(
  input: unknown,
): ProductFunctionPrepareDeadlineCheckPort<Result>;
export function createProductFunctionPrepareDeadlineCheck<Result = unknown>(
  input: unknown,
): ProductFunctionPrepareDeadlineCheckPort<Result> {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const deadlineHost = factory?.get("operationDeadline");
  const checkProductFunctionPreparationDeadline = ownMethod(
    deadlineHost,
    "checkProductFunctionPreparationDeadline",
  );
  if (!factory || !checkProductFunctionPreparationDeadline) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const checkDeadline = async (
    raw: unknown,
  ): Promise<Result> => {
    try {
      const root = readClosed(raw, INPUT_KEYS);
      if (!root) invalid();
      const operationTotalMs = root.get("operationTotalMs");
      if (!isTotalMs(operationTotalMs)) invalid();
      const operationRef = copyRef(root.get("operationRef"), "operation");
      const attemptRef = copyRef(root.get("attemptRef"), "attempt");
      return await checkProductFunctionPreparationDeadline.call(deadlineHost, Object.freeze({
        operationRef,
        attemptRef,
        operationTotalMs,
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
  return Object.freeze({ checkDeadline });
}
