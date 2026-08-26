import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptConfirmValueV1 } from "./run-product-function-prepared-attempt-confirm.js";

import type { PrepareInspectDependencyPort } from "../ports/prepare-dependencies.js";

export type ProductFunctionRunPreparedAttemptProofResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptProofValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptProofValueV1 =
  ProductFunctionRunPreparedAttemptConfirmValueV1 &
  Readonly<{
    readonly request: ProductFunctionRunPreparedAttemptProofRequestV1;
  }>;

export interface ProductFunctionRunPreparedAttemptProofRequestV1 {
  readonly requestBodyDigest: string;
  readonly providerEffect: 0;
}

export interface ProductFunctionRunPreparedAttemptProofPort {
  project(input: unknown): Promise<ProductFunctionRunPreparedAttemptProofResultV1>;
}

type ExactRefV1 = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

const FACTORY_KEYS = Object.freeze(["operation"] as const);
const INPUT_KEYS = Object.freeze(["operationRef"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "dispatch",
  "fetch",
  "Date",
  "callback",
  "result",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptProofResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptProofResultV1 {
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

function readRequest(input: unknown): ProductFunctionRunPreparedAttemptProofRequestV1 | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const requestBodyDigest = ownValue(input, "requestBodyDigest");
  const providerEffect = ownValue(input, "providerEffect");
  if (typeof requestBodyDigest !== "string" || providerEffect !== 0) return undefined;
  return Object.freeze({
    requestBodyDigest,
    providerEffect,
  });
}

export function createProductFunctionRunPreparedAttemptProof<DependencyResult1>(input: Readonly<{
  readonly operation: PrepareInspectDependencyPort<DependencyResult1>;
}>): ProductFunctionRunPreparedAttemptProofPort;
export function createProductFunctionRunPreparedAttemptProof(input: unknown): ProductFunctionRunPreparedAttemptProofPort;
export function createProductFunctionRunPreparedAttemptProof(
  input: unknown,
): ProductFunctionRunPreparedAttemptProofPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  if (!factory || typeof operation !== "object" || operation === null) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));

  const project = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptProofResultV1> => {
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
    const outcome = ownValue(inspected, "outcome");
    const stage = ownValue(inspected, "stage");
    const operationRef = decodeRef(ownValue(inspected, "operationRef"), "operation");
    const attemptRef = decodeRef(ownValue(inspected, "attemptRef"), "attempt");
    const run = ownValue(inspected, "run");
    if (
      typeof outcome !== "string" ||
      typeof stage !== "string" ||
      operationRef === undefined ||
      attemptRef === undefined ||
      typeof run !== "object" ||
      run === null
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const runStage = ownValue(run, "stage");
    const attempt = readAttempt(ownValue(run, "attempt"));
    const request = readRequest(ownValue(run, "request"));
    if (runStage !== "prompt_persisted" || attempt === undefined || request === undefined) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        outcome,
        stage,
        operationRef,
        attemptRef,
        runStage,
        attempt,
        request,
      }),
    });
  };

  return Object.freeze({ project });
}
