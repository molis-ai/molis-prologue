import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPreparedAttemptSight } from "./run-product-function-prepared-attempt-sight.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptSightValueV1 } from "./run-product-function-prepared-attempt-sight.js";

import type { PrepareInspectDependencyPort } from "../ports/prepare-dependencies.js";

export type ProductFunctionRunPreparedAttemptViewResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptViewValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptViewRouteKeyV1 =
  (typeof ROUTE_KEYS)[number];

export type ProductFunctionRunPreparedAttemptViewRouteV1 = Readonly<{
  readonly routeKey: ProductFunctionRunPreparedAttemptViewRouteKeyV1;
  readonly providerEffect: 0;
}>;

export type ProductFunctionRunPreparedAttemptViewValueV1 =
  ProductFunctionRunPreparedAttemptSightValueV1 &
  Readonly<{
    readonly routeKey: ProductFunctionRunPreparedAttemptViewRouteKeyV1;
    readonly route: ProductFunctionRunPreparedAttemptViewRouteV1;
  }>;

export interface ProductFunctionRunPreparedAttemptViewPort {
  project(input: unknown): Promise<ProductFunctionRunPreparedAttemptViewResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation"] as const);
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
const ROUTE_KEYS = Object.freeze([
  "openai.chat-completions.v1",
  "anthropic.messages.v1",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptViewResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptViewResultV1 {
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

function isRouteKey(value: unknown): value is ProductFunctionRunPreparedAttemptViewRouteKeyV1 {
  return typeof value === "string" && (ROUTE_KEYS as readonly string[]).includes(value);
}

function readRoute(input: unknown): ProductFunctionRunPreparedAttemptViewRouteV1 | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const routeKey = ownValue(input, "routeKey");
  const providerEffect = ownValue(input, "providerEffect");
  if (!isRouteKey(routeKey) || providerEffect !== 0) return undefined;
  return Object.freeze({
    routeKey,
    providerEffect: 0 as const,
  });
}

export function createProductFunctionRunPreparedAttemptView<DependencyResult1>(input: Readonly<{
  readonly operation: PrepareInspectDependencyPort<DependencyResult1>;
}>): ProductFunctionRunPreparedAttemptViewPort;
export function createProductFunctionRunPreparedAttemptView(input: unknown): ProductFunctionRunPreparedAttemptViewPort;
export function createProductFunctionRunPreparedAttemptView(
  input: unknown,
): ProductFunctionRunPreparedAttemptViewPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  if (!factory || typeof operation !== "object" || operation === null) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const sight = createProductFunctionRunPreparedAttemptSight(Object.freeze({
    operation,
  }));
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));

  const project = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptViewResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const sighted = await sight.project(Object.freeze({
      operationRef: root.get("operationRef"),
    }));
    if (sighted.status !== "ok") return sighted;
    let inspected: unknown;
    try {
      inspected = await inspect.inspectPreparation(Object.freeze({
        operationRef: sighted.value.operationRef,
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof inspected !== "object" || inspected === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const run = ownValue(inspected, "run");
    if (typeof run !== "object" || run === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const route = readRoute(ownValue(run, "route"));
    if (route === undefined) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...sighted.value,
        routeKey: route.routeKey,
        route,
      }),
    });
  };

  return Object.freeze({ project });
}
