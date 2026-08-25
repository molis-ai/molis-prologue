import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { createProductFunctionRunPreparedAttemptPeek } from "./run-product-function-prepared-attempt-peek.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../core/domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../core/domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptPeekValueV1 } from "./run-product-function-prepared-attempt-peek.js";

export type ProductFunctionRunPreparedAttemptBindResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptBindValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptBindProfileRefV1 = Readonly<{
  readonly kind: "model-network-route-profile";
  readonly id: string;
  readonly revision: 1;
}>;

export type ProductFunctionRunPreparedAttemptBindValueV1 =
  ProductFunctionRunPreparedAttemptPeekValueV1 &
  Readonly<{
    readonly profileRef: ProductFunctionRunPreparedAttemptBindProfileRefV1;
  }>;

export interface ProductFunctionRunPreparedAttemptBindPort {
  prepare(input: unknown): Promise<ProductFunctionRunPreparedAttemptBindResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation", "dispatchRouteProfile"] as const);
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

function invalidInput(): ProductFunctionRunPreparedAttemptBindResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptBindResultV1 {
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

function readProfileRef(
  input: unknown,
  routeKey: unknown,
): ProductFunctionRunPreparedAttemptBindProfileRefV1 | undefined {
  if (typeof input !== "object" || input === null || typeof routeKey !== "string") {
    return undefined;
  }
  const kind = ownValue(input, "kind");
  const id = ownValue(input, "id");
  const revision = ownValue(input, "revision");
  const expectedId = `mnrp:${routeKey}`;
  if (
    kind !== "model-network-route-profile" ||
    id !== expectedId ||
    revision !== 1
  ) {
    return undefined;
  }
  return Object.freeze({
    kind: "model-network-route-profile" as const,
    id: expectedId,
    revision: 1 as const,
  });
}

export function createProductFunctionRunPreparedAttemptBind(
  input: unknown,
): ProductFunctionRunPreparedAttemptBindPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const dispatchRouteProfile = factory?.get("dispatchRouteProfile");
  const prepareHost = ownMethod(dispatchRouteProfile, "prepare");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof dispatchRouteProfile !== "object" ||
    dispatchRouteProfile === null ||
    !prepareHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const peek = createProductFunctionRunPreparedAttemptPeek(Object.freeze({
    operation,
  }));

  const prepare = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptBindResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const peeked = await peek.project(Object.freeze({
      operationRef: root.get("operationRef"),
    }));
    if (peeked.status !== "ok") return peeked;
    let prepared: unknown;
    try {
      prepared = await prepareHost.call(dispatchRouteProfile, Object.freeze({
        schemaVersion: 1,
        requestBodyDigest: peeked.value.request.requestBodyDigest,
        routeKey: peeked.value.routeKey,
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
    const profileRef = readProfileRef(ownValue(value, "profileRef"), peeked.value.routeKey);
    if (
      ownValue(value, "phase") !== peeked.value.phase ||
      ownValue(value, "routeKey") !== peeked.value.routeKey ||
      ownValue(value, "method") !== peeked.value.method ||
      ownValue(value, "authScheme") !== peeked.value.authScheme ||
      ownValue(value, "headerName") !== peeked.value.headerName ||
      ownValue(value, "headerValue") !== peeked.value.headerValue ||
      ownValue(value, "providerEffect") !== peeked.value.providerEffect ||
      profileRef === undefined
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...peeked.value,
        profileRef,
      }),
    });
  };

  return Object.freeze({ prepare });
}
