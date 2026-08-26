import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPreparedAttemptConfirm } from "./run-product-function-prepared-attempt-confirm.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptConfirmValueV1 } from "./run-product-function-prepared-attempt-confirm.js";

import type { RunPreparedAttemptRequestPrepareDependencyPort } from "../ports/run-prepared-attempt-dependencies.js";

export type ProductFunctionRunPreparedAttemptWireResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptWireValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptWireValueV1 =
  ProductFunctionRunPreparedAttemptConfirmValueV1 &
  Readonly<{
    readonly request: unknown;
    readonly requestBodyDigest: string;
    readonly providerEffect: 0;
  }>;

export interface ProductFunctionRunPreparedAttemptWirePort {
  prepare(input: unknown): Promise<ProductFunctionRunPreparedAttemptWireResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation", "requestPrepare"] as const);
const INPUT_KEYS = Object.freeze(["operationRef", "intent", "request"] as const);
const INTENT_KEYS = Object.freeze([
  "disposition",
  "newOperationCount",
  "newAttemptCount",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "dispatch",
  "fetch",
  "Date",
  "prepareOrReplay",
  "operationId",
  "callback",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptWireResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptWireResultV1 {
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

export function createProductFunctionRunPreparedAttemptWire<DependencyResult1>(input: Readonly<{
  readonly operation: unknown;
  readonly requestPrepare: RunPreparedAttemptRequestPrepareDependencyPort<DependencyResult1>;
}>): ProductFunctionRunPreparedAttemptWirePort;
export function createProductFunctionRunPreparedAttemptWire(input: unknown): ProductFunctionRunPreparedAttemptWirePort;
export function createProductFunctionRunPreparedAttemptWire(
  input: unknown,
): ProductFunctionRunPreparedAttemptWirePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const requestPrepare = factory?.get("requestPrepare");
  const prepareHost = ownMethod(requestPrepare, "prepare");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof requestPrepare !== "object" ||
    requestPrepare === null ||
    !prepareHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const confirm = createProductFunctionRunPreparedAttemptConfirm(Object.freeze({
    operation,
  }));

  const prepare = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptWireResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const intent = readClosed(root.get("intent"), INTENT_KEYS);
    if (
      !intent ||
      intent.get("disposition") !== "existing_attempt" ||
      intent.get("newOperationCount") !== 0 ||
      intent.get("newAttemptCount") !== 0
    ) {
      return invalidInput();
    }
    const confirmed = await confirm.project(Object.freeze({
      operationRef: root.get("operationRef"),
    }));
    if (confirmed.status !== "ok") return confirmed;
    let prepared: unknown;
    try {
      prepared = await prepareHost.call(requestPrepare, Object.freeze({
        intent: Object.freeze({
          disposition: "existing_attempt",
          newOperationCount: 0,
          newAttemptCount: 0,
        }),
        request: root.get("request"),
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
    const request = ownValue(value, "request");
    const requestBodyDigest = ownValue(value, "requestBodyDigest");
    const providerEffect = ownValue(value, "providerEffect");
    if (
      request === undefined ||
      typeof requestBodyDigest !== "string" ||
      providerEffect !== 0
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...confirmed.value,
        request,
        requestBodyDigest,
        providerEffect: 0 as const,
      }),
    });
  };

  return Object.freeze({ prepare });
}
