import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPreparedAttemptView } from "./run-product-function-prepared-attempt-view.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptViewValueV1 } from "./run-product-function-prepared-attempt-view.js";

import type { RunPreparedAttemptDispatchRouteAuthDependencyPort } from "../ports/run-prepared-attempt-dependencies.js";

export type ProductFunctionRunPreparedAttemptAuthResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptAuthValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptAuthSchemeV1 =
  "bearer" | "x-api-key";

export type ProductFunctionRunPreparedAttemptAuthValueV1 =
  ProductFunctionRunPreparedAttemptViewValueV1 &
  Readonly<{
    readonly method: "POST";
    readonly authScheme: ProductFunctionRunPreparedAttemptAuthSchemeV1;
  }>;

export interface ProductFunctionRunPreparedAttemptAuthPort {
  prepare(input: unknown): Promise<ProductFunctionRunPreparedAttemptAuthResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation", "dispatchRouteAuth"] as const);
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
] as const);
const AUTH_SCHEMES = Object.freeze(["bearer", "x-api-key"] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptAuthResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptAuthResultV1 {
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

function isAuthScheme(value: unknown): value is ProductFunctionRunPreparedAttemptAuthSchemeV1 {
  return typeof value === "string" && (AUTH_SCHEMES as readonly string[]).includes(value);
}

export function createProductFunctionRunPreparedAttemptAuth<DependencyResult1>(input: Readonly<{
  readonly operation: unknown;
  readonly dispatchRouteAuth: RunPreparedAttemptDispatchRouteAuthDependencyPort<DependencyResult1>;
}>): ProductFunctionRunPreparedAttemptAuthPort;
export function createProductFunctionRunPreparedAttemptAuth(input: unknown): ProductFunctionRunPreparedAttemptAuthPort;
export function createProductFunctionRunPreparedAttemptAuth(
  input: unknown,
): ProductFunctionRunPreparedAttemptAuthPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const dispatchRouteAuth = factory?.get("dispatchRouteAuth");
  const prepareHost = ownMethod(dispatchRouteAuth, "prepare");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof dispatchRouteAuth !== "object" ||
    dispatchRouteAuth === null ||
    !prepareHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const view = createProductFunctionRunPreparedAttemptView(Object.freeze({
    operation,
  }));

  const prepare = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptAuthResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const viewed = await view.project(Object.freeze({
      operationRef: root.get("operationRef"),
    }));
    if (viewed.status !== "ok") return viewed;
    let prepared: unknown;
    try {
      prepared = await prepareHost.call(dispatchRouteAuth, Object.freeze({
        schemaVersion: 1,
        requestBodyDigest: viewed.value.request.requestBodyDigest,
        routeKey: viewed.value.routeKey,
        providerEffect: 0,
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof prepared !== "object" || prepared === null) {
      return mapThrown(Object.freeze({ code: "MODEL_INPUT_INVALID" }));
    }
    if (ownValue(prepared, "status") === "error") {
      const code = ownValue(prepared, "code");
      return mapThrown(Object.freeze({
        code: typeof code === "string" ? code : "MODEL_INPUT_INVALID",
      }));
    }
    const value = ownValue(prepared, "status") === "ok" ? ownValue(prepared, "value") : prepared;
    if (typeof value !== "object" || value === null) {
      return mapThrown(Object.freeze({ code: "MODEL_INPUT_INVALID" }));
    }
    const authScheme = ownValue(value, "authScheme");
    if (
      ownValue(value, "phase") !== "prepare" ||
      ownValue(value, "providerEffect") !== 0 ||
      ownValue(value, "method") !== "POST" ||
      ownValue(value, "routeKey") !== viewed.value.routeKey ||
      !isAuthScheme(authScheme)
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...viewed.value,
        phase: "prepare" as const,
        providerEffect: 0 as const,
        method: "POST" as const,
        authScheme,
      }),
    });
  };

  return Object.freeze({ prepare });
}
