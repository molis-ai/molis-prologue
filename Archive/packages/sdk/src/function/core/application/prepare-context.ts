import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { canonicalSafeIntegerDecimalBytes } from "../../../kernel/canonical-integer.js";
import type { ProductFunctionPreparationDeadlineV1 } from "./prepare-deadline-assemble.js";
import type {
  PrepareLiveSignalDependencyPort,
  ProductFunctionPreparationLiveSignalObservationV1,
} from "../ports/prepare-dependencies.js";

export interface ProductFunctionPreparationContextV1 {
  readonly sessionRef: Readonly<{ readonly kind: "session"; readonly id: string; readonly revision: number }>;
  readonly operationRef: Readonly<{ readonly kind: "operation"; readonly id: string; readonly revision: number }>;
  readonly attemptRef: Readonly<{ readonly kind: "attempt"; readonly id: string; readonly revision: number }>;
  readonly deadline: ProductFunctionPreparationDeadlineV1;
  readonly signal: AbortSignal;
}

export interface ProductFunctionPrepareContextPort {
  mintPreparationContext(input: unknown): Promise<ProductFunctionPreparationContextV1>;
}

const FACTORY_KEYS = Object.freeze(["deadlineAssemble", "liveSignal"] as const);
const INPUT_KEYS = Object.freeze([
  "sessionRef",
  "operationRef",
  "attemptRef",
  "operationTotalMs",
] as const);
const FORBIDDEN = Object.freeze([
  "signal",
  "deadline",
  "Date",
  "schemaVersion",
  "binding",
  "deadlineDigest",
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

function copyRef<K extends "session" | "operation" | "attempt">(
  input: unknown,
  kind: K,
): Readonly<{ readonly kind: K; readonly id: string; readonly revision: number }> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") invalid();
  return decoded.value;
}

export function createProductFunctionPrepareContext<
  LiveResult extends ProductFunctionPreparationLiveSignalObservationV1,
>(
  input: Readonly<{
    readonly deadlineAssemble: Readonly<{
      assembleDeadline(input: unknown): Promise<ProductFunctionPreparationDeadlineV1>;
    }>;
    readonly liveSignal: PrepareLiveSignalDependencyPort<LiveResult>;
  }>,
): ProductFunctionPrepareContextPort;
export function createProductFunctionPrepareContext(
  input: unknown,
): ProductFunctionPrepareContextPort;
export function createProductFunctionPrepareContext(
  input: unknown,
): ProductFunctionPrepareContextPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const deadlineHost = factory?.get("deadlineAssemble");
  const signalHost = factory?.get("liveSignal");
  const assembleDeadline = ownMethod(deadlineHost, "assembleDeadline");
  const readProductFunctionPreparationLiveSignal = ownMethod(
    signalHost,
    "readProductFunctionPreparationLiveSignal",
  );
  if (!factory || !assembleDeadline || !readProductFunctionPreparationLiveSignal) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const mintPreparationContext = async (
    raw: unknown,
  ): Promise<ProductFunctionPreparationContextV1> => {
    try {
      const root = readClosed(raw, INPUT_KEYS);
      if (!root) invalid();
      const operationTotalMs = root.get("operationTotalMs");
      if (!isTotalMs(operationTotalMs)) invalid();
      const sessionRef = copyRef(root.get("sessionRef"), "session");
      const operationRef = copyRef(root.get("operationRef"), "operation");
      const attemptRef = copyRef(root.get("attemptRef"), "attempt");
      const deadline = await assembleDeadline.call(deadlineHost, Object.freeze({
        operationRef,
        attemptRef,
        operationTotalMs,
      })) as ProductFunctionPreparationDeadlineV1;
      const live = await readProductFunctionPreparationLiveSignal.call(signalHost, Object.freeze({
        operationRef,
      })) as ProductFunctionPreparationLiveSignalObservationV1;
      return Object.freeze({
        sessionRef,
        operationRef,
        attemptRef,
        deadline,
        signal: live.signal,
      });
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
  return Object.freeze({ mintPreparationContext });
}
