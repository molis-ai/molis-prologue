import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPreparedAttemptProof } from "./run-product-function-prepared-attempt-proof.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptProofValueV1 } from "./run-product-function-prepared-attempt-proof.js";

import type { RunPreparedAttemptCompileDispatchPrepareDependencyPort } from "../ports/run-prepared-attempt-dependencies.js";

export type ProductFunctionRunPreparedAttemptPrepResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptPrepValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptPrepValueV1 =
  ProductFunctionRunPreparedAttemptProofValueV1 &
  Readonly<{
    readonly phase: "prepare";
    readonly providerEffect: 0;
  }>;

export interface ProductFunctionRunPreparedAttemptPrepPort {
  prepare(input: unknown): Promise<ProductFunctionRunPreparedAttemptPrepResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation", "dispatchIntent"] as const);
const INPUT_KEYS = Object.freeze(["operationRef"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "dispatch",
  "fetch",
  "Date",
  "prepareOrReplay",
  "callback",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptPrepResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptPrepResultV1 {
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

export function createProductFunctionRunPreparedAttemptPrep<DependencyResult1>(input: Readonly<{
  readonly operation: unknown;
  readonly dispatchIntent: RunPreparedAttemptCompileDispatchPrepareDependencyPort<DependencyResult1>;
}>): ProductFunctionRunPreparedAttemptPrepPort;
export function createProductFunctionRunPreparedAttemptPrep(input: unknown): ProductFunctionRunPreparedAttemptPrepPort;
export function createProductFunctionRunPreparedAttemptPrep(
  input: unknown,
): ProductFunctionRunPreparedAttemptPrepPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const dispatchIntent = factory?.get("dispatchIntent");
  const compileHost = ownMethod(dispatchIntent, "compileModelDispatchPrepare");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof dispatchIntent !== "object" ||
    dispatchIntent === null ||
    !compileHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const proof = createProductFunctionRunPreparedAttemptProof(Object.freeze({
    operation,
  }));

  const prepare = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptPrepResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const proved = await proof.project(Object.freeze({
      operationRef: root.get("operationRef"),
    }));
    if (proved.status !== "ok") return proved;
    let compiled: unknown;
    try {
      compiled = await compileHost.call(dispatchIntent, Object.freeze({
        schemaVersion: 1,
        requestBodyDigest: proved.value.request.requestBodyDigest,
        providerEffect: 0,
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof compiled !== "object" || compiled === null) {
      return mapThrown(Object.freeze({ code: "MODEL_INPUT_INVALID" }));
    }
    if (ownValue(compiled, "status") === "error") {
      const code = ownValue(compiled, "code");
      return mapThrown(Object.freeze({
        code: typeof code === "string" ? code : "MODEL_INPUT_INVALID",
      }));
    }
    const value = ownValue(compiled, "status") === "ok" ? ownValue(compiled, "value") : compiled;
    if (typeof value !== "object" || value === null) {
      return mapThrown(Object.freeze({ code: "MODEL_INPUT_INVALID" }));
    }
    if (ownValue(value, "phase") !== "prepare" || ownValue(value, "providerEffect") !== 0) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...proved.value,
        phase: "prepare" as const,
        providerEffect: 0 as const,
      }),
    });
  };

  return Object.freeze({ prepare });
}
