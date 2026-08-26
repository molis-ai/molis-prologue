import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createProductFunctionRunPreparedAttemptReady } from "./run-product-function-prepared-attempt-ready.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptReadyValueV1 } from "./run-product-function-prepared-attempt-ready.js";

import type { PrepareInspectDependencyPort } from "../ports/prepare-dependencies.js";
import type { RunPreparedAttemptRecordPreparedAttemptDependencyPort } from "../ports/run-prepared-attempt-dependencies.js";

export type ProductFunctionRunPreparedAttemptRecordResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptRecordValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptRecordValueV1 =
  ProductFunctionRunPreparedAttemptReadyValueV1;

export interface ProductFunctionRunPreparedAttemptRecordPort {
  persist(input: unknown): Promise<ProductFunctionRunPreparedAttemptRecordResultV1>;
}

type ExactRefV1 = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

const FACTORY_KEYS = Object.freeze([
  "operation",
  "resource",
  "intent",
  "builder",
  "modelInput",
  "timeouts",
  "attemptIntent",
] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "expectedStage",
  "sessionRef",
  "resourceId",
  "context",
  "promptFactDigest",
  "writeIdempotencyKey",
  "stageIdempotencyKey",
  "structuredMode",
  "connectMs",
  "idleMs",
  "totalMs",
  "attemptIdempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "prepare",
  "execute",
  "owner",
  "callback",
  "Date",
  "sourceHex",
  "modelTotalMs",
  "dispatch",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptRecordResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptRecordResultV1 {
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

function ownValue(input: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  if (descriptor === undefined || !isDataDescriptor(descriptor)) return undefined;
  return descriptor.value;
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

function decodeRef(
  input: unknown,
  kind: "operation" | "attempt",
): ExactRefV1 | undefined {
  const decoded = decodeExactRefV1(input, kind);
  return decoded.status === "ok" ? decoded.value : undefined;
}

function readAttempt(input: unknown): Readonly<{
  readonly disposition: "existing_attempt";
  readonly newOperationCount: 0;
  readonly newAttemptCount: 0;
}> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const disposition = ownValue(input, "disposition");
  const newOperationCount = ownValue(input, "newOperationCount");
  const newAttemptCount = ownValue(input, "newAttemptCount");
  if (
    disposition !== "existing_attempt" ||
    newOperationCount !== 0 ||
    newAttemptCount !== 0
  ) {
    return undefined;
  }
  return Object.freeze({
    disposition,
    newOperationCount,
    newAttemptCount,
  });
}

export function createProductFunctionRunPreparedAttemptRecord<DependencyResult1, DependencyResult2>(input: Readonly<{
  readonly operation: RunPreparedAttemptRecordPreparedAttemptDependencyPort<DependencyResult1> & PrepareInspectDependencyPort<DependencyResult2>;
  readonly resource: unknown;
  readonly intent: unknown;
  readonly builder: unknown;
  readonly modelInput: unknown;
  readonly timeouts: unknown;
  readonly attemptIntent: unknown;
}>): ProductFunctionRunPreparedAttemptRecordPort;
export function createProductFunctionRunPreparedAttemptRecord(input: unknown): ProductFunctionRunPreparedAttemptRecordPort;
export function createProductFunctionRunPreparedAttemptRecord(
  input: unknown,
): ProductFunctionRunPreparedAttemptRecordPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const resource = factory?.get("resource");
  const intent = factory?.get("intent");
  const builder = factory?.get("builder");
  const modelInput = factory?.get("modelInput");
  const timeouts = factory?.get("timeouts");
  const attemptIntent = factory?.get("attemptIntent");
  const recordHost = ownMethod(operation, "recordProductFunctionPreparedAttempt");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof resource !== "object" ||
    resource === null ||
    typeof intent !== "object" ||
    intent === null ||
    typeof builder !== "object" ||
    builder === null ||
    typeof modelInput !== "object" ||
    modelInput === null ||
    typeof timeouts !== "object" ||
    timeouts === null ||
    typeof attemptIntent !== "object" ||
    attemptIntent === null ||
    !recordHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const ready = createProductFunctionRunPreparedAttemptReady(Object.freeze({
    operation,
    resource,
    intent,
    builder,
    modelInput,
    timeouts,
    attemptIntent,
  }));
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));
  const cache = new Map<string, ProductFunctionRunPreparedAttemptRecordResultV1>();

  const persist = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptRecordResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    if (root.get("expectedStage") !== "builder_invocation_fenced") return invalidInput();
    if (typeof root.get("attemptIdempotencyKey") !== "string") return invalidInput();
    const callerRef = decodeRef(root.get("operationRef"), "operation");
    if (callerRef === undefined) return invalidInput();
    const cached = cache.get(callerRef.id);
    if (cached !== undefined) {
      if (cached.status !== "ok") return cached;
      try {
        await recordHost.call(operation, Object.freeze({
          operationRef: cached.value.operationRef,
          expectedStage: "prompt_persisted",
          disposition: "existing_attempt",
          newOperationCount: 0,
          newAttemptCount: 0,
          stageIdempotencyKey: root.get("attemptIdempotencyKey"),
        }));
      } catch (error) {
        return mapThrown(error);
      }
      return cached;
    }
    const prepared = await ready.persist(Object.freeze({
      operationRef: root.get("operationRef"),
      expectedStage: "builder_invocation_fenced",
      sessionRef: root.get("sessionRef"),
      resourceId: root.get("resourceId"),
      context: root.get("context"),
      promptFactDigest: root.get("promptFactDigest"),
      writeIdempotencyKey: root.get("writeIdempotencyKey"),
      stageIdempotencyKey: root.get("stageIdempotencyKey"),
      structuredMode: root.get("structuredMode"),
      connectMs: root.get("connectMs"),
      idleMs: root.get("idleMs"),
      totalMs: root.get("totalMs"),
    }));
    if (prepared.status !== "ok") return prepared;
    const readyAttempt = readAttempt(prepared.value.attempt);
    if (readyAttempt === undefined) return invalidInput();
    let recorded: unknown;
    try {
      recorded = await recordHost.call(operation, Object.freeze({
        operationRef: prepared.value.operationRef,
        expectedStage: "prompt_persisted",
        disposition: "existing_attempt",
        newOperationCount: 0,
        newAttemptCount: 0,
        stageIdempotencyKey: root.get("attemptIdempotencyKey"),
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof recorded !== "object" || recorded === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const operationRef = decodeRef(ownValue(recorded, "committedOperationRef"), "operation");
    const attemptRef = decodeRef(ownValue(recorded, "changedAttemptRef"), "attempt");
    if (operationRef === undefined || attemptRef === undefined || operationRef.revision !== 11) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    try {
      const inspected = await inspect.inspectPreparation(Object.freeze({
        operationRef,
      }));
      if (typeof inspected !== "object" || inspected === null) {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
      const run = ownValue(inspected, "run");
      if (typeof run !== "object" || run === null) {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
      const persisted = readAttempt(ownValue(run, "attempt"));
      if (
        ownValue(run, "stage") !== "prompt_persisted" ||
        persisted === undefined ||
        persisted.disposition !== readyAttempt.disposition ||
        persisted.newOperationCount !== readyAttempt.newOperationCount ||
        persisted.newAttemptCount !== readyAttempt.newAttemptCount
      ) {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
      const recordedResult = Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          ...prepared.value,
          operationRef,
          attemptRef,
        }),
      });
      cache.set(callerRef.id, recordedResult);
      return recordedResult;
    } catch (error) {
      return mapThrown(error);
    }
  };

  return Object.freeze({ persist });
}
