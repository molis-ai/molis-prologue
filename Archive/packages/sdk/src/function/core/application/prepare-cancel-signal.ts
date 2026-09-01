import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import type { PrepareCancelledSignalDependencyPort } from "../ports/prepare-dependencies.js";

export interface ProductFunctionPrepareCancelledSignalPort<Result = unknown> {
  projectCancelledSignal(input: unknown): Result;
}

const FACTORY_KEYS = Object.freeze(["cancelledSignal"] as const);
const INPUT_KEYS = Object.freeze([
  "outcome",
  "facts",
  "operationRef",
  "attemptRef",
  "errorCode",
] as const);
const FORBIDDEN = Object.freeze([
  "signal",
  "reasonCode",
  "terminalFingerprint",
  "stage",
  "binding",
  "Date",
  "schemaVersion",
] as const);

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

function ownMethod(input: unknown, key: string): ((payload: unknown) => unknown) | undefined {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor && typeof descriptor.value === "function"
      ? descriptor.value as (payload: unknown) => unknown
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

function copyFacts(input: unknown): readonly unknown[] {
  if (!Array.isArray(input)) invalid();
  return Object.freeze([...input]);
}

export function createProductFunctionPrepareCancelledSignal<Result>(
  input: Readonly<{ readonly cancelledSignal: PrepareCancelledSignalDependencyPort<Result> }>,
): ProductFunctionPrepareCancelledSignalPort<Result>;
export function createProductFunctionPrepareCancelledSignal<Result = unknown>(
  input: unknown,
): ProductFunctionPrepareCancelledSignalPort<Result>;
export function createProductFunctionPrepareCancelledSignal<Result = unknown>(
  input: unknown,
): ProductFunctionPrepareCancelledSignalPort<Result> {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const signalHost = factory?.get("cancelledSignal");
  const projectProductFunctionPreparationCancelledSignal = ownMethod(
    signalHost,
    "projectProductFunctionPreparationCancelledSignal",
  );
  if (!factory || !projectProductFunctionPreparationCancelledSignal) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const projectCancelledSignal = (
    raw: unknown,
  ): Result => {
    try {
      const root = readClosed(raw, INPUT_KEYS);
      if (!root) invalid();
      const outcome = root.get("outcome");
      const errorCode = root.get("errorCode");
      if (typeof outcome !== "string" || typeof errorCode !== "string") invalid();
      const facts = copyFacts(root.get("facts"));
      const operationRef = copyRef(root.get("operationRef"), "operation");
      const attemptRef = copyRef(root.get("attemptRef"), "attempt");
      return projectProductFunctionPreparationCancelledSignal.call(signalHost, Object.freeze({
        outcome,
        facts,
        operationRef,
        attemptRef,
        errorCode,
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
  return Object.freeze({ projectCancelledSignal });
}
