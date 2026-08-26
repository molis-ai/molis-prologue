import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createProductFunctionRunPreparedAttemptConfirm } from "./run-product-function-prepared-attempt-confirm.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptConfirmValueV1 } from "./run-product-function-prepared-attempt-confirm.js";

import type { RunPreparedAttemptRequestNetworkExecuteDependencyPort, RunPreparedAttemptRequestNetworkPrepareDependencyPort } from "../ports/run-prepared-attempt-dependencies.js";

export type ProductFunctionRunPreparedAttemptSpliceResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptSpliceValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptSpliceProfileRefV1 = Readonly<{
  readonly kind: "model-network-route-profile";
  readonly id: string;
  readonly revision: 1;
}>;

export type ProductFunctionRunPreparedAttemptSpliceValueV1 =
  ProductFunctionRunPreparedAttemptConfirmValueV1 &
  Readonly<{
    readonly request: unknown;
    readonly requestBodyDigest: string;
    readonly profileRef: ProductFunctionRunPreparedAttemptSpliceProfileRefV1;
    readonly providerEffect: 0;
  }>;

export interface ProductFunctionRunPreparedAttemptSplicePort {
  prepare(input: unknown): Promise<ProductFunctionRunPreparedAttemptSpliceResultV1>;
  execute(input: unknown): Promise<ProductFunctionRunPreparedAttemptSpliceResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation", "requestNetworkPrepare"] as const);
const INPUT_KEYS = Object.freeze(["operationRef", "intent", "request", "routeKey"] as const);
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
  "origin",
  "path",
  "url",
  "authorization",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptSpliceResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptSpliceResultV1 {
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

function decodeProfileRef(
  input: unknown,
  routeKey: unknown,
): ProductFunctionRunPreparedAttemptSpliceProfileRefV1 | undefined {
  if (typeof routeKey !== "string") return undefined;
  const decoded = decodeExactRefV1(input, "model-network-route-profile");
  const expectedId = `mnrp:${routeKey}`;
  if (
    decoded.status !== "ok" ||
    decoded.value.id !== expectedId ||
    decoded.value.revision !== 1
  ) {
    return undefined;
  }
  return Object.freeze({
    kind: "model-network-route-profile" as const,
    id: expectedId,
    revision: 1 as const,
  });
}

export function createProductFunctionRunPreparedAttemptSplice<DependencyResult1, DependencyResult2>(input: Readonly<{
  readonly operation: unknown;
  readonly requestNetworkPrepare: RunPreparedAttemptRequestNetworkPrepareDependencyPort<DependencyResult1> & RunPreparedAttemptRequestNetworkExecuteDependencyPort<DependencyResult2>;
}>): ProductFunctionRunPreparedAttemptSplicePort;
export function createProductFunctionRunPreparedAttemptSplice(input: unknown): ProductFunctionRunPreparedAttemptSplicePort;
export function createProductFunctionRunPreparedAttemptSplice(
  input: unknown,
): ProductFunctionRunPreparedAttemptSplicePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const requestNetworkPrepare = factory?.get("requestNetworkPrepare");
  const prepareHost = ownMethod(requestNetworkPrepare, "prepare");
  const executeHost = ownMethod(requestNetworkPrepare, "execute");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof requestNetworkPrepare !== "object" ||
    requestNetworkPrepare === null ||
    !prepareHost ||
    !executeHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const confirm = createProductFunctionRunPreparedAttemptConfirm(Object.freeze({
    operation,
  }));

  const prepare = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptSpliceResultV1> => {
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
      prepared = await prepareHost.call(requestNetworkPrepare, Object.freeze({
        intent: Object.freeze({
          disposition: "existing_attempt",
          newOperationCount: 0,
          newAttemptCount: 0,
        }),
        request: root.get("request"),
        routeKey: root.get("routeKey"),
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
    const profileRef = decodeProfileRef(ownValue(value, "profileRef"), root.get("routeKey"));
    if (
      request === undefined ||
      typeof requestBodyDigest !== "string" ||
      providerEffect !== 0 ||
      profileRef === undefined
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...confirmed.value,
        request,
        requestBodyDigest,
        profileRef,
        providerEffect: 0 as const,
      }),
    });
  };

  const execute = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptSpliceResultV1> => {
    let executed: unknown;
    try {
      executed = await executeHost.call(requestNetworkPrepare, raw);
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof executed === "object" && executed !== null && ownValue(executed, "status") === "error") {
      const code = ownValue(executed, "code");
      return mapThrown(Object.freeze({
        code: typeof code === "string" ? code : "MODEL_INPUT_INVALID",
      }));
    }
    return mapThrown(Object.freeze({ code: "MODEL_INPUT_INVALID" }));
  };

  return Object.freeze({ prepare, execute });
}
