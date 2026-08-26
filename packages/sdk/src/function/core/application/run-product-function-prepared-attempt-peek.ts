import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPreparedAttemptFace } from "./run-product-function-prepared-attempt-face.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptFaceValueV1 } from "./run-product-function-prepared-attempt-face.js";

import type { PrepareInspectDependencyPort } from "../ports/prepare-dependencies.js";

export type ProductFunctionRunPreparedAttemptPeekResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptPeekValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptPeekRouteKeyV1 =
  "openai.chat-completions.v1" | "anthropic.messages.v1";

export type ProductFunctionRunPreparedAttemptPeekAuthSchemeV1 =
  "bearer" | "x-api-key";

export type ProductFunctionRunPreparedAttemptPeekValueV1 =
  ProductFunctionRunPreparedAttemptFaceValueV1 &
  Readonly<{
    readonly phase: "prepare";
  }>;

export interface ProductFunctionRunPreparedAttemptPeekPort {
  project(input: unknown): Promise<ProductFunctionRunPreparedAttemptPeekResultV1>;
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
  "authorization",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptPeekResultV1 {
  const mapped = mapProductFunctionPrepareSourceErrorV1(Object.freeze({
    sourceCode: "FUNCTION_PREPARE_INPUT_INVALID",
  }));
  if (mapped.status !== "ok") {
    return Object.freeze({
      status: "error" as const,
      error: Object.freeze({
        code: "FUNCTION_NOT_EXECUTABLE" as const,
        retry: "never" as const,
        recovery: "refresh_ref",
      }),
    });
  }
  return Object.freeze({
    status: "error" as const,
    error: mapped.value,
  });
}

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptPeekResultV1 {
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

function isRouteKey(value: unknown): value is ProductFunctionRunPreparedAttemptPeekRouteKeyV1 {
  return value === "openai.chat-completions.v1" || value === "anthropic.messages.v1";
}

function isAuthScheme(value: unknown): value is ProductFunctionRunPreparedAttemptPeekAuthSchemeV1 {
  return value === "bearer" || value === "x-api-key";
}

function readProfile(input: unknown): Readonly<{
  readonly phase: "prepare";
  readonly routeKey: ProductFunctionRunPreparedAttemptPeekRouteKeyV1;
  readonly method: "POST";
  readonly authScheme: ProductFunctionRunPreparedAttemptPeekAuthSchemeV1;
  readonly headerName: "content-type";
  readonly headerValue: "application/json";
  readonly providerEffect: 0;
}> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const phase = ownValue(input, "phase");
  const routeKey = ownValue(input, "routeKey");
  const method = ownValue(input, "method");
  const authScheme = ownValue(input, "authScheme");
  const headerName = ownValue(input, "headerName");
  const headerValue = ownValue(input, "headerValue");
  const providerEffect = ownValue(input, "providerEffect");
  if (
    phase !== "prepare" ||
    !isRouteKey(routeKey) ||
    method !== "POST" ||
    !isAuthScheme(authScheme) ||
    headerName !== "content-type" ||
    headerValue !== "application/json" ||
    providerEffect !== 0
  ) {
    return undefined;
  }
  return Object.freeze({
    phase: "prepare" as const,
    routeKey,
    method: "POST" as const,
    authScheme,
    headerName: "content-type" as const,
    headerValue: "application/json" as const,
    providerEffect: 0 as const,
  });
}

export function createProductFunctionRunPreparedAttemptPeek<DependencyResult1>(input: Readonly<{
  readonly operation: PrepareInspectDependencyPort<DependencyResult1>;
}>): ProductFunctionRunPreparedAttemptPeekPort;
export function createProductFunctionRunPreparedAttemptPeek(input: unknown): ProductFunctionRunPreparedAttemptPeekPort;
export function createProductFunctionRunPreparedAttemptPeek(
  input: unknown,
): ProductFunctionRunPreparedAttemptPeekPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  if (!factory || typeof operation !== "object" || operation === null) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const face = createProductFunctionRunPreparedAttemptFace(Object.freeze({
    operation,
  }));
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));

  const project = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptPeekResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const faced = await face.project(Object.freeze({
      operationRef: root.get("operationRef"),
    }));
    if (faced.status !== "ok") return faced;
    let inspected: unknown;
    try {
      inspected = await inspect.inspectPreparation(Object.freeze({
        operationRef: faced.value.operationRef,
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
    const profile = readProfile(ownValue(run, "profile"));
    if (profile === undefined) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...faced.value,
        phase: "prepare" as const,
      }),
    });
  };

  return Object.freeze({ project });
}
