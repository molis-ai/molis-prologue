import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import type { ProductFunctionPreparationInspectReceipt } from "../../session/application/operation-service.js";

export interface ProductFunctionPrepareInspectPort {
  inspectPreparation(input: unknown): Promise<ProductFunctionPreparationInspectReceipt>;
}

const FACTORY_KEYS = Object.freeze(["operationInspect"] as const);
const INPUT_KEYS = Object.freeze(["operationRef"] as const);
const FORBIDDEN = Object.freeze([
  "binding",
  "expectedStage",
  "failureFingerprint",
  "callback",
  "execute",
  "Date",
  "schemaVersion",
  "currentStage",
  "errorCode",
  "attemptRef",
  "facts",
  "outcome",
  "terminalFingerprint",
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

function copyOperationRef(
  input: unknown,
): Readonly<{ readonly kind: "operation"; readonly id: string; readonly revision: number }> {
  try {
    canonicalExactRefBytes(input as never, "operation");
  } catch {
    invalid();
  }
  const snapshot = input as {
    readonly kind: "operation";
    readonly id: string;
    readonly revision: number;
  };
  return Object.freeze({
    kind: "operation",
    id: snapshot.id,
    revision: snapshot.revision,
  });
}

export function createProductFunctionPrepareInspect(
  input: unknown,
): ProductFunctionPrepareInspectPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const inspectHost = factory?.get("operationInspect");
  const inspectProductFunctionPreparation = ownMethod(inspectHost, "inspectProductFunctionPreparation");
  if (!factory || !inspectProductFunctionPreparation) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const inspectPreparation = async (raw: unknown): Promise<ProductFunctionPreparationInspectReceipt> => {
    try {
      const root = readClosed(raw, INPUT_KEYS);
      if (!root) invalid();
      const operationRef = copyOperationRef(root.get("operationRef"));
      return await inspectProductFunctionPreparation.call(inspectHost, Object.freeze({
        operationRef,
      })) as ProductFunctionPreparationInspectReceipt;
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
  return Object.freeze({ inspectPreparation });
}
