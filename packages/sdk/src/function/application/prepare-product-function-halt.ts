import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { createProductFunctionPrepareCancel } from "./prepare-cancel.js";
import { digestProductFunctionPrepareFailureV1 } from "../domain/prepare-failure.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";

export type ProductFunctionPrepareHaltResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: unknown;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface ProductFunctionPrepareHaltPort {
  halt(input: unknown): Promise<ProductFunctionPrepareHaltResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation"] as const);
const INPUT_KEYS = Object.freeze(["operationRef"] as const);
const FORBIDDEN = Object.freeze([
  "signal",
  "execute",
  "owner",
  "callback",
  "Date",
  "reasonCode",
] as const);
const PREPARED_STAGES = Object.freeze([
  "operation_prepared",
  "function_frozen",
  "contracts_frozen",
  "input_persisted",
  "model_resolved",
] as const);

function invalidInput(): ProductFunctionPrepareHaltResultV1 {
  const mapped = mapProductFunctionPrepareSourceErrorV1(Object.freeze({
    sourceCode: "FUNCTION_PREPARE_INPUT_INVALID",
  }));
  if (mapped.status !== "ok") {
    return Object.freeze({
      status: "error" as const,
      error: Object.freeze({
        code: "FUNCTION_NOT_EXECUTABLE" as const,
        retry: "never" as const,
        recovery: "refresh_ref" as const,
      }),
    });
  }
  return Object.freeze({
    status: "error" as const,
    error: mapped.value,
  });
}

function mapThrown(error: unknown): ProductFunctionPrepareHaltResultV1 {
  if (typeof error === "object" && error !== null) {
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    if (descriptor !== undefined && typeof descriptor.value === "string") {
      const mapped = mapProductFunctionPrepareSourceErrorV1(Object.freeze({
        sourceCode: descriptor.value,
      }));
      if (mapped.status === "ok") {
        return Object.freeze({
          status: "error" as const,
          error: mapped.value,
        });
      }
    }
  }
  const mapped = mapProductFunctionPrepareSourceErrorV1(Object.freeze({
    sourceCode: "RECONCILIATION_REQUIRED",
  }));
  if (mapped.status !== "ok") return invalidInput();
  return Object.freeze({
    status: "error" as const,
    error: mapped.value,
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

function readRef(
  input: unknown,
): Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const kind = Object.getOwnPropertyDescriptor(input, "kind");
    const id = Object.getOwnPropertyDescriptor(input, "id");
    const revision = Object.getOwnPropertyDescriptor(input, "revision");
    if (
      kind === undefined ||
      id === undefined ||
      revision === undefined ||
      typeof kind.value !== "string" ||
      typeof id.value !== "string" ||
      typeof revision.value !== "number"
    ) {
      return undefined;
    }
    return Object.freeze({
      kind: kind.value,
      id: id.value,
      revision: revision.value,
    });
  } catch {
    return undefined;
  }
}

function isPreparedStage(value: unknown): value is typeof PREPARED_STAGES[number] {
  return typeof value === "string" && (PREPARED_STAGES as readonly string[]).includes(value);
}

export function createProductFunctionPrepareHalt(input: unknown): ProductFunctionPrepareHaltPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  if (!factory || typeof operation !== "object" || operation === null) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));
  const cancel = createProductFunctionPrepareCancel(Object.freeze({
    operationCancel: operation,
  }));

  const halt = async (raw: unknown): Promise<ProductFunctionPrepareHaltResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    let inspected: unknown;
    try {
      inspected = await inspect.inspectPreparation(Object.freeze({
        operationRef: root.get("operationRef"),
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof inspected !== "object" || inspected === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const outcome = (inspected as { readonly outcome?: unknown }).outcome;
    if (outcome === "failed" || outcome === "cancelled") {
      const errorCode = (inspected as { readonly errorCode?: unknown }).errorCode;
      return mapThrown(Object.freeze({
        code: typeof errorCode === "string" ? errorCode : "RECONCILIATION_REQUIRED",
      }));
    }
    if (outcome !== "resume") {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const stage = (inspected as { readonly stage?: unknown }).stage;
    if (stage === "ready") {
      return Object.freeze({
        status: "ok" as const,
        value: inspected,
      });
    }
    if (!isPreparedStage(stage)) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const liveOp = readRef((inspected as { readonly operationRef?: unknown }).operationRef);
    const liveAttempt = readRef((inspected as { readonly attemptRef?: unknown }).attemptRef);
    if (liveOp === undefined || liveAttempt === undefined) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const digested = digestProductFunctionPrepareFailureV1(Object.freeze({
      operationRef: liveOp,
      attemptRef: liveAttempt,
      currentStage: stage,
      publicTerminalCode: "FUNCTION_CANCELLED",
    }));
    if (digested.status !== "ok") {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    try {
      await cancel.cancelPreparation(Object.freeze({
        operationRef: liveOp,
        attemptRef: liveAttempt,
        terminalFingerprint: digested.value.failureFingerprint,
        idempotencyKey: "pfp:cancel:halt",
      }));
    } catch (error) {
      return mapThrown(error);
    }
    return mapThrown(Object.freeze({ code: "FUNCTION_CANCELLED" }));
  };
  return Object.freeze({ halt });
}
