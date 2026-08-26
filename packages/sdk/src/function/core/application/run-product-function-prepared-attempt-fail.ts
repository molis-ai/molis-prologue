import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createProductFunctionRunPreparedAttemptSight } from "./run-product-function-prepared-attempt-sight.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";

import type { PrepareFailDependencyPort, PrepareInspectDependencyPort } from "../ports/prepare-dependencies.js";

export type ProductFunctionRunPreparedAttemptFailResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptFailValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptFailCodeV1 =
  (typeof FAIL_CODES)[number];

export type ProductFunctionRunPreparedAttemptFailValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly outcome: "failed";
  readonly operationRef: ProductFunctionRunPreparedAttemptFailRefV1;
  readonly attemptRef: ProductFunctionRunPreparedAttemptFailRefV1;
  readonly errorCode: ProductFunctionRunPreparedAttemptFailCodeV1;
}>;

export type ProductFunctionRunPreparedAttemptFailRefV1 = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

export interface ProductFunctionRunPreparedAttemptFailPort {
  fail(input: unknown): Promise<ProductFunctionRunPreparedAttemptFailResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation"] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "terminalFingerprint",
  "errorCode",
  "idempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "dispatch",
  "fetch",
  "Date",
  "prepareOrReplay",
  "callback",
  "reasonCode",
] as const);
const FAIL_CODES = Object.freeze([
  "FUNCTION_REVISION_UNAVAILABLE",
  "FUNCTION_NOT_EXECUTABLE",
  "MODEL_RESOLUTION_FAILED",
  "FUNCTION_TIMEOUT",
  "FUNCTION_CANCELLED",
  "FUNCTION_PREPARE_UNAVAILABLE",
  "RECONCILIATION_REQUIRED",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();

function invalidInput(): ProductFunctionRunPreparedAttemptFailResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptFailResultV1 {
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isIdempotencyKey(value: unknown): value is string {
  if (typeof value !== "string" || !KEY_PATTERN.test(value)) return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256;
}

function isFailCode(value: unknown): value is ProductFunctionRunPreparedAttemptFailCodeV1 {
  return typeof value === "string" && (FAIL_CODES as readonly string[]).includes(value);
}

function decodeRef(
  input: unknown,
  kind: "operation" | "attempt",
): ProductFunctionRunPreparedAttemptFailRefV1 | undefined {
  const decoded = decodeExactRefV1(input, kind);
  return decoded.status === "ok" ? decoded.value : undefined;
}

export function createProductFunctionRunPreparedAttemptFail<DependencyResult1, DependencyResult2>(input: Readonly<{
  readonly operation: PrepareFailDependencyPort<DependencyResult1> & PrepareInspectDependencyPort<DependencyResult2>;
}>): ProductFunctionRunPreparedAttemptFailPort;
export function createProductFunctionRunPreparedAttemptFail(input: unknown): ProductFunctionRunPreparedAttemptFailPort;
export function createProductFunctionRunPreparedAttemptFail(
  input: unknown,
): ProductFunctionRunPreparedAttemptFailPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const failHost = ownMethod(operation, "failProductFunctionPreparation");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    !failHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const sight = createProductFunctionRunPreparedAttemptSight(Object.freeze({
    operation,
  }));
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));

  const fail = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptFailResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const terminalFingerprint = root.get("terminalFingerprint");
    const errorCode = root.get("errorCode");
    const idempotencyKey = root.get("idempotencyKey");
    if (
      !isDigest(terminalFingerprint) ||
      !isFailCode(errorCode) ||
      !isIdempotencyKey(idempotencyKey)
    ) {
      return invalidInput();
    }
    const sighted = await sight.project(Object.freeze({
      operationRef: root.get("operationRef"),
    }));
    if (sighted.status !== "ok") return sighted;
    let failed: unknown;
    try {
      failed = await failHost.call(operation, Object.freeze({
        operationRef: sighted.value.operationRef,
        attemptRef: sighted.value.attemptRef,
        terminalFingerprint,
        errorCode,
        idempotencyKey,
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof failed !== "object" || failed === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const committedRef = decodeRef(ownValue(failed, "committedOperationRef"), "operation");
    if (committedRef === undefined) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    let inspected: unknown;
    try {
      inspected = await inspect.inspectPreparation(Object.freeze({
        operationRef: committedRef,
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof inspected !== "object" || inspected === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const operationRef = decodeRef(ownValue(inspected, "operationRef"), "operation");
    const attemptRef = decodeRef(ownValue(inspected, "attemptRef"), "attempt");
    const inspectedCode = ownValue(inspected, "errorCode");
    if (
      ownValue(inspected, "outcome") !== "failed" ||
      inspectedCode !== errorCode ||
      !isFailCode(inspectedCode) ||
      operationRef === undefined ||
      attemptRef === undefined
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        outcome: "failed" as const,
        operationRef,
        attemptRef,
        errorCode: inspectedCode,
      }),
    });
  };

  return Object.freeze({ fail });
}
