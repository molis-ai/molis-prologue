import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createProductFunctionRunPreparedAttemptApply } from "./run-product-function-prepared-attempt-apply.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptApplyValueV1 } from "./run-product-function-prepared-attempt-apply.js";
import type { ExactRef } from "../../../kernel/identity.js";

import type { RunPreparedAttemptRecordExecuteIntentDependencyPort } from "../ports/run-prepared-attempt-dependencies.js";

export type ProductFunctionRunPreparedAttemptBoundResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptBoundValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptBoundValueV1 =
  ProductFunctionRunPreparedAttemptApplyValueV1 &
  Readonly<{
    readonly executeIntent: Readonly<{
      readonly phase: "execute";
      readonly operationRef: ProductFunctionRunPreparedAttemptApplyValueV1["operationRef"];
      readonly attemptRef: ProductFunctionRunPreparedAttemptApplyValueV1["attemptRef"];
      readonly connectTimeoutMs: number;
      readonly idleTimeoutMs: number;
      readonly totalTimeoutMs: number;
    }>;
  }>;

export interface ProductFunctionRunPreparedAttemptBoundPort {
  persist(input: unknown): Promise<ProductFunctionRunPreparedAttemptBoundResultV1>;
}

const FACTORY_KEYS = Object.freeze([
  "operation",
  "intentProfilePrepare",
  "executeIntent",
] as const);
const PERSIST_KEYS = Object.freeze([
  "schemaVersion",
  "operationRef",
  "attemptRef",
  "sessionRef",
  "promptContentDigest",
  "messageIntentFingerprint",
  "messagesFingerprint",
  "policy",
  "request",
  "routeKey",
  "requestIdempotencyKey",
  "prepareIdempotencyKey",
  "routeIdempotencyKey",
  "authIdempotencyKey",
  "headerIdempotencyKey",
  "profileIdempotencyKey",
  "executeIntentIdempotencyKey",
] as const);
const APPLY_KEYS = Object.freeze([
  "schemaVersion",
  "operationRef",
  "attemptRef",
  "sessionRef",
  "promptContentDigest",
  "messageIntentFingerprint",
  "messagesFingerprint",
  "policy",
  "request",
  "routeKey",
  "requestIdempotencyKey",
  "prepareIdempotencyKey",
  "routeIdempotencyKey",
  "authIdempotencyKey",
  "headerIdempotencyKey",
  "profileIdempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "dispatch",
  "fetch",
  "Date",
  "prepareOrReplay",
  "callback",
  "origin",
  "path",
  "url",
  "authorization",
  "profileRef",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptBoundResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptBoundResultV1 {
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

function isTimeoutInteger(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0);
}

function readPolicyTimeouts(input: unknown): Readonly<{
  readonly connectTimeoutMs: number;
  readonly idleTimeoutMs: number;
  readonly totalTimeoutMs: number;
}> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const connect = Object.getOwnPropertyDescriptor(input, "connectTimeoutMs");
    const idle = Object.getOwnPropertyDescriptor(input, "idleTimeoutMs");
    const total = Object.getOwnPropertyDescriptor(input, "totalTimeoutMs");
    if (
      connect === undefined ||
      idle === undefined ||
      total === undefined ||
      !isDataDescriptor(connect) ||
      !isDataDescriptor(idle) ||
      !isDataDescriptor(total) ||
      !isTimeoutInteger(connect.value) ||
      !isTimeoutInteger(idle.value) ||
      !isTimeoutInteger(total.value) ||
      connect.value < 100 ||
      connect.value > 120000 ||
      idle.value < 100 ||
      idle.value > 300000 ||
      total.value < 100 ||
      total.value > 1800000 ||
      connect.value > total.value ||
      idle.value > total.value
    ) {
      return undefined;
    }
    return Object.freeze({
      connectTimeoutMs: connect.value,
      idleTimeoutMs: idle.value,
      totalTimeoutMs: total.value,
    });
  } catch {
    return undefined;
  }
}

function ownValue(input: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  if (descriptor === undefined || !isDataDescriptor(descriptor)) return undefined;
  return descriptor.value;
}

function decodeRef<K extends "operation" | "attempt">(
  input: unknown,
  kind: K,
): ExactRef<K> | undefined {
  const decoded = decodeExactRefV1(input, kind);
  return decoded.status === "ok" ? decoded.value : undefined;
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

export function createProductFunctionRunPreparedAttemptBound<DependencyResult1>(input: Readonly<{
  readonly operation: RunPreparedAttemptRecordExecuteIntentDependencyPort<DependencyResult1>;
  readonly intentProfilePrepare: unknown;
  readonly executeIntent: unknown;
}>): ProductFunctionRunPreparedAttemptBoundPort;
export function createProductFunctionRunPreparedAttemptBound(input: unknown): ProductFunctionRunPreparedAttemptBoundPort;
export function createProductFunctionRunPreparedAttemptBound(
  input: unknown,
): ProductFunctionRunPreparedAttemptBoundPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const intentProfilePrepare = factory?.get("intentProfilePrepare");
  const executeIntent = factory?.get("executeIntent");
  const recordHost = ownMethod(operation, "recordProductFunctionExecuteIntent");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof intentProfilePrepare !== "object" ||
    intentProfilePrepare === null ||
    typeof executeIntent !== "object" ||
    executeIntent === null ||
    !recordHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const apply = createProductFunctionRunPreparedAttemptApply(Object.freeze({
    operation,
    intentProfilePrepare,
    executeIntent,
  }));
  const cache = new Map<string, ProductFunctionRunPreparedAttemptBoundResultV1>();

  const persist = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptBoundResultV1> => {
    const root = readClosed(raw, PERSIST_KEYS);
    if (!root) return invalidInput();
    if (typeof root.get("executeIntentIdempotencyKey") !== "string") return invalidInput();
    const timeouts = readPolicyTimeouts(root.get("policy"));
    if (!timeouts) return invalidInput();
    const callerRef = decodeRef(root.get("operationRef"), "operation");
    if (callerRef === undefined) return invalidInput();
    const cached = cache.get(callerRef.id);
    if (cached !== undefined) {
      if (cached.status !== "ok") return cached;
      try {
        await recordHost.call(operation, Object.freeze({
          operationRef: cached.value.executeIntent.operationRef,
          expectedStage: "prompt_persisted",
          attemptRef: cached.value.executeIntent.attemptRef,
          connectTimeoutMs: timeouts.connectTimeoutMs,
          idleTimeoutMs: timeouts.idleTimeoutMs,
          totalTimeoutMs: timeouts.totalTimeoutMs,
          stageIdempotencyKey: root.get("executeIntentIdempotencyKey"),
        }));
      } catch (error) {
        return mapThrown(error);
      }
      return cached;
    }
    const applyInput: Record<string, unknown> = {};
    for (const key of APPLY_KEYS) {
      applyInput[key] = root.get(key);
    }
    const applied = await apply.persist(Object.freeze(applyInput));
    if (applied.status !== "ok") return applied;
    let recorded: unknown;
    try {
      recorded = await recordHost.call(operation, Object.freeze({
        operationRef: applied.value.operationRef,
        expectedStage: "prompt_persisted",
        attemptRef: applied.value.attemptRef,
        connectTimeoutMs: timeouts.connectTimeoutMs,
        idleTimeoutMs: timeouts.idleTimeoutMs,
        totalTimeoutMs: timeouts.totalTimeoutMs,
        stageIdempotencyKey: root.get("executeIntentIdempotencyKey"),
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof recorded !== "object" || recorded === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const operationRef = decodeRef(ownValue(recorded, "committedOperationRef"), "operation");
    const attemptRef = decodeRef(ownValue(recorded, "changedAttemptRef"), "attempt");
    if (operationRef === undefined || attemptRef === undefined || operationRef.revision !== 18) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const stored = Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...applied.value,
        operationRef,
        attemptRef,
        executeIntent: Object.freeze({
          phase: "execute" as const,
          operationRef: applied.value.operationRef,
          attemptRef: applied.value.attemptRef,
          connectTimeoutMs: timeouts.connectTimeoutMs,
          idleTimeoutMs: timeouts.idleTimeoutMs,
          totalTimeoutMs: timeouts.totalTimeoutMs,
        }),
      }),
    });
    cache.set(callerRef.id, stored);
    return stored;
  };

  return Object.freeze({ persist });
}
