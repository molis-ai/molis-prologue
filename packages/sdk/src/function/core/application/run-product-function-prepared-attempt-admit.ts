import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPreparedAttemptPeek } from "./run-product-function-prepared-attempt-peek.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptPeekValueV1 } from "./run-product-function-prepared-attempt-peek.js";

import type { RunPreparedAttemptCompileExecuteIntentDependencyPort } from "../ports/run-prepared-attempt-dependencies.js";

export type ProductFunctionRunPreparedAttemptAdmitResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptAdmitValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptAdmitProfileV1 = Readonly<{
  readonly phase: "prepare";
  readonly routeKey: string;
  readonly method: "POST";
  readonly authScheme: string;
  readonly headerName: "content-type";
  readonly headerValue: "application/json";
  readonly providerEffect: 0;
}>;

export type ProductFunctionRunPreparedAttemptAdmitValueV1 =
  Omit<ProductFunctionRunPreparedAttemptPeekValueV1, "phase"> &
  Readonly<{
    readonly disposition: "existing_attempt";
    readonly newOperationCount: 0;
    readonly newAttemptCount: 0;
    readonly phase: "execute";
    readonly providerEffect: 0;
    readonly requestBodyDigest: string;
    readonly profile: ProductFunctionRunPreparedAttemptAdmitProfileV1;
  }>;

export interface ProductFunctionRunPreparedAttemptAdmitPort {
  compile(input: unknown): Promise<ProductFunctionRunPreparedAttemptAdmitResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation", "executeIntent"] as const);
const INPUT_KEYS = Object.freeze(["operationRef"] as const);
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

function invalidInput(): ProductFunctionRunPreparedAttemptAdmitResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptAdmitResultV1 {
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

export function createProductFunctionRunPreparedAttemptAdmit<DependencyResult1>(input: Readonly<{
  readonly operation: unknown;
  readonly executeIntent: RunPreparedAttemptCompileExecuteIntentDependencyPort<DependencyResult1>;
}>): ProductFunctionRunPreparedAttemptAdmitPort;
export function createProductFunctionRunPreparedAttemptAdmit(input: unknown): ProductFunctionRunPreparedAttemptAdmitPort;
export function createProductFunctionRunPreparedAttemptAdmit(
  input: unknown,
): ProductFunctionRunPreparedAttemptAdmitPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const executeIntent = factory?.get("executeIntent");
  const compileHost = ownMethod(executeIntent, "compilePreparedAttemptExecuteIntent");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof executeIntent !== "object" ||
    executeIntent === null ||
    !compileHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const peek = createProductFunctionRunPreparedAttemptPeek(Object.freeze({
    operation,
  }));

  const compile = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptAdmitResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const peeked = await peek.project(Object.freeze({
      operationRef: root.get("operationRef"),
    }));
    if (peeked.status !== "ok") return peeked;
    const profile = Object.freeze({
      phase: "prepare" as const,
      routeKey: peeked.value.routeKey,
      method: "POST" as const,
      authScheme: peeked.value.authScheme,
      headerName: "content-type" as const,
      headerValue: "application/json" as const,
      providerEffect: 0 as const,
    });
    let compiled: unknown;
    try {
      compiled = await compileHost.call(executeIntent, Object.freeze({
        schemaVersion: 1,
        requestBodyDigest: peeked.value.request.requestBodyDigest,
        profile,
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
    const requestBodyDigest = ownValue(value, "requestBodyDigest");
    const compiledProfile = ownValue(value, "profile");
    if (
      ownValue(value, "disposition") !== "existing_attempt" ||
      ownValue(value, "newOperationCount") !== 0 ||
      ownValue(value, "newAttemptCount") !== 0 ||
      ownValue(value, "phase") !== "execute" ||
      ownValue(value, "providerEffect") !== 0 ||
      typeof requestBodyDigest !== "string" ||
      requestBodyDigest !== peeked.value.request.requestBodyDigest ||
      typeof compiledProfile !== "object" ||
      compiledProfile === null ||
      ownValue(compiledProfile, "phase") !== "prepare" ||
      ownValue(compiledProfile, "routeKey") !== peeked.value.routeKey ||
      ownValue(compiledProfile, "method") !== "POST" ||
      ownValue(compiledProfile, "authScheme") !== peeked.value.authScheme ||
      ownValue(compiledProfile, "headerName") !== "content-type" ||
      ownValue(compiledProfile, "headerValue") !== "application/json" ||
      ownValue(compiledProfile, "providerEffect") !== 0
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...peeked.value,
        disposition: "existing_attempt" as const,
        newOperationCount: 0 as const,
        newAttemptCount: 0 as const,
        phase: "execute" as const,
        providerEffect: 0 as const,
        requestBodyDigest,
        profile,
      }),
    });
  };

  return Object.freeze({ compile });
}
