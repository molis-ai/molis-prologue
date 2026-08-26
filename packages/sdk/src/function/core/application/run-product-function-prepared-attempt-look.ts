import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPreparedAttemptView } from "./run-product-function-prepared-attempt-view.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptViewValueV1 } from "./run-product-function-prepared-attempt-view.js";

import type { PrepareInspectDependencyPort } from "../ports/prepare-dependencies.js";

export type ProductFunctionRunPreparedAttemptLookResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptLookValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptLookAuthSchemeV1 =
  "bearer" | "x-api-key";

export type ProductFunctionRunPreparedAttemptLookValueV1 =
  ProductFunctionRunPreparedAttemptViewValueV1 &
  Readonly<{
    readonly method: "POST";
    readonly authScheme: ProductFunctionRunPreparedAttemptLookAuthSchemeV1;
  }>;

export interface ProductFunctionRunPreparedAttemptLookPort {
  project(input: unknown): Promise<ProductFunctionRunPreparedAttemptLookResultV1>;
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
const AUTH_SCHEMES = Object.freeze(["bearer", "x-api-key"] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptLookResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptLookResultV1 {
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

function isAuthScheme(value: unknown): value is ProductFunctionRunPreparedAttemptLookAuthSchemeV1 {
  return typeof value === "string" && (AUTH_SCHEMES as readonly string[]).includes(value);
}

function readAuth(input: unknown): Readonly<{
  readonly method: "POST";
  readonly authScheme: ProductFunctionRunPreparedAttemptLookAuthSchemeV1;
  readonly providerEffect: 0;
}> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const method = ownValue(input, "method");
  const authScheme = ownValue(input, "authScheme");
  const providerEffect = ownValue(input, "providerEffect");
  if (method !== "POST" || !isAuthScheme(authScheme) || providerEffect !== 0) return undefined;
  return Object.freeze({
    method: "POST" as const,
    authScheme,
    providerEffect: 0 as const,
  });
}

export function createProductFunctionRunPreparedAttemptLook<DependencyResult1>(input: Readonly<{
  readonly operation: PrepareInspectDependencyPort<DependencyResult1>;
}>): ProductFunctionRunPreparedAttemptLookPort;
export function createProductFunctionRunPreparedAttemptLook(input: unknown): ProductFunctionRunPreparedAttemptLookPort;
export function createProductFunctionRunPreparedAttemptLook(
  input: unknown,
): ProductFunctionRunPreparedAttemptLookPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  if (!factory || typeof operation !== "object" || operation === null) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const view = createProductFunctionRunPreparedAttemptView(Object.freeze({
    operation,
  }));
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));

  const project = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptLookResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const viewed = await view.project(Object.freeze({
      operationRef: root.get("operationRef"),
    }));
    if (viewed.status !== "ok") return viewed;
    let inspected: unknown;
    try {
      inspected = await inspect.inspectPreparation(Object.freeze({
        operationRef: viewed.value.operationRef,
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
    const auth = readAuth(ownValue(run, "auth"));
    if (auth === undefined) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...viewed.value,
        method: "POST" as const,
        authScheme: auth.authScheme,
      }),
    });
  };

  return Object.freeze({ project });
}
