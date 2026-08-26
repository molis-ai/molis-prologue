import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPreparedAttemptSight } from "./run-product-function-prepared-attempt-sight.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptSightValueV1 } from "./run-product-function-prepared-attempt-sight.js";

import type { RunPreparedAttemptDispatchRouteDependencyPort } from "../ports/run-prepared-attempt-dependencies.js";

export type ProductFunctionRunPreparedAttemptRouteResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptRouteValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptRouteKeyV1 =
  (typeof ROUTE_KEYS)[number];

export type ProductFunctionRunPreparedAttemptRouteValueV1 =
  ProductFunctionRunPreparedAttemptSightValueV1 &
  Readonly<{
    readonly routeKey: ProductFunctionRunPreparedAttemptRouteKeyV1;
  }>;

export interface ProductFunctionRunPreparedAttemptRoutePort {
  prepare(input: unknown): Promise<ProductFunctionRunPreparedAttemptRouteResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation", "dispatchRoute"] as const);
const INPUT_KEYS = Object.freeze(["operationRef", "routeKey"] as const);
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
const ROUTE_KEYS = Object.freeze([
  "openai.chat-completions.v1",
  "anthropic.messages.v1",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptRouteResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptRouteResultV1 {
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

function isRouteKey(value: unknown): value is ProductFunctionRunPreparedAttemptRouteKeyV1 {
  return typeof value === "string" && (ROUTE_KEYS as readonly string[]).includes(value);
}

export function createProductFunctionRunPreparedAttemptRoute<DependencyResult1>(input: Readonly<{
  readonly operation: unknown;
  readonly dispatchRoute: RunPreparedAttemptDispatchRouteDependencyPort<DependencyResult1>;
}>): ProductFunctionRunPreparedAttemptRoutePort;
export function createProductFunctionRunPreparedAttemptRoute(input: unknown): ProductFunctionRunPreparedAttemptRoutePort;
export function createProductFunctionRunPreparedAttemptRoute(
  input: unknown,
): ProductFunctionRunPreparedAttemptRoutePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const dispatchRoute = factory?.get("dispatchRoute");
  const prepareHost = ownMethod(dispatchRoute, "prepare");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof dispatchRoute !== "object" ||
    dispatchRoute === null ||
    !prepareHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const sight = createProductFunctionRunPreparedAttemptSight(Object.freeze({
    operation,
  }));

  const prepare = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptRouteResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const routeKey = root.get("routeKey");
    if (!isRouteKey(routeKey)) return invalidInput();
    const sighted = await sight.project(Object.freeze({
      operationRef: root.get("operationRef"),
    }));
    if (sighted.status !== "ok") return sighted;
    let prepared: unknown;
    try {
      prepared = await prepareHost.call(dispatchRoute, Object.freeze({
        schemaVersion: 1,
        requestBodyDigest: sighted.value.request.requestBodyDigest,
        routeKey,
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
    if (
      ownValue(value, "phase") !== "prepare" ||
      ownValue(value, "providerEffect") !== 0 ||
      ownValue(value, "routeKey") !== routeKey
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...sighted.value,
        phase: "prepare" as const,
        providerEffect: 0 as const,
        routeKey,
      }),
    });
  };

  return Object.freeze({ prepare });
}
