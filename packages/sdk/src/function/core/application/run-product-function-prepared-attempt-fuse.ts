import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createProductFunctionRunPreparedAttemptConfirm } from "./run-product-function-prepared-attempt-confirm.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptConfirmValueV1 } from "./run-product-function-prepared-attempt-confirm.js";

import type { RunPreparedAttemptIntentNetworkExecuteDependencyPort, RunPreparedAttemptIntentNetworkPrepareDependencyPort } from "../ports/run-prepared-attempt-dependencies.js";

export type ProductFunctionRunPreparedAttemptFuseResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptFuseValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptFuseIntentV1 = Readonly<{
  readonly disposition: "existing_attempt";
  readonly newOperationCount: 0;
  readonly newAttemptCount: 0;
}>;

export type ProductFunctionRunPreparedAttemptFuseProfileRefV1 = Readonly<{
  readonly kind: "model-network-route-profile";
  readonly id: string;
  readonly revision: 1;
}>;

export type ProductFunctionRunPreparedAttemptFuseValueV1 =
  ProductFunctionRunPreparedAttemptConfirmValueV1 &
  Readonly<{
    readonly intent: ProductFunctionRunPreparedAttemptFuseIntentV1;
    readonly request: unknown;
    readonly requestBodyDigest: string;
    readonly profileRef: ProductFunctionRunPreparedAttemptFuseProfileRefV1;
    readonly providerEffect: 0;
  }>;

export interface ProductFunctionRunPreparedAttemptFusePort {
  prepare(input: unknown): Promise<ProductFunctionRunPreparedAttemptFuseResultV1>;
  execute(input: unknown): Promise<ProductFunctionRunPreparedAttemptFuseResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation", "intentNetworkPrepare"] as const);
const INPUT_KEYS = Object.freeze([
  "schemaVersion",
  "operationRef",
  "attemptRef",
  "sessionRef",
  "promptContentDigest",
  "messageIntentFingerprint",
  "messagesFingerprint",
  "policy",
  "request",
  "routeKey",
] as const);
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

function invalidInput(): ProductFunctionRunPreparedAttemptFuseResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptFuseResultV1 {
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

function readIntent(
  input: unknown,
): ProductFunctionRunPreparedAttemptFuseIntentV1 | undefined {
  const intent = readClosed(input, INTENT_KEYS, Object.freeze([]));
  if (
    !intent ||
    intent.get("disposition") !== "existing_attempt" ||
    intent.get("newOperationCount") !== 0 ||
    intent.get("newAttemptCount") !== 0
  ) {
    return undefined;
  }
  return Object.freeze({
    disposition: "existing_attempt" as const,
    newOperationCount: 0 as const,
    newAttemptCount: 0 as const,
  });
}

function decodeProfileRef(
  input: unknown,
  routeKey: unknown,
): ProductFunctionRunPreparedAttemptFuseProfileRefV1 | undefined {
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

export function createProductFunctionRunPreparedAttemptFuse<DependencyResult1, DependencyResult2>(input: Readonly<{
  readonly operation: unknown;
  readonly intentNetworkPrepare: RunPreparedAttemptIntentNetworkPrepareDependencyPort<DependencyResult1> & RunPreparedAttemptIntentNetworkExecuteDependencyPort<DependencyResult2>;
}>): ProductFunctionRunPreparedAttemptFusePort;
export function createProductFunctionRunPreparedAttemptFuse(input: unknown): ProductFunctionRunPreparedAttemptFusePort;
export function createProductFunctionRunPreparedAttemptFuse(
  input: unknown,
): ProductFunctionRunPreparedAttemptFusePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const intentNetworkPrepare = factory?.get("intentNetworkPrepare");
  const prepareHost = ownMethod(intentNetworkPrepare, "prepare");
  const executeHost = ownMethod(intentNetworkPrepare, "execute");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof intentNetworkPrepare !== "object" ||
    intentNetworkPrepare === null ||
    !prepareHost ||
    !executeHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const confirm = createProductFunctionRunPreparedAttemptConfirm(Object.freeze({
    operation,
  }));

  const prepare = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptFuseResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const confirmed = await confirm.project(Object.freeze({
      operationRef: root.get("operationRef"),
    }));
    if (confirmed.status !== "ok") return confirmed;
    let prepared: unknown;
    try {
      prepared = await prepareHost.call(intentNetworkPrepare, Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        operationRef: root.get("operationRef"),
        attemptRef: root.get("attemptRef"),
        sessionRef: root.get("sessionRef"),
        promptContentDigest: root.get("promptContentDigest"),
        messageIntentFingerprint: root.get("messageIntentFingerprint"),
        messagesFingerprint: root.get("messagesFingerprint"),
        policy: root.get("policy"),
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
    const intent = readIntent(ownValue(value, "intent"));
    const request = ownValue(value, "request");
    const requestBodyDigest = ownValue(value, "requestBodyDigest");
    const providerEffect = ownValue(value, "providerEffect");
    const profileRef = decodeProfileRef(ownValue(value, "profileRef"), root.get("routeKey"));
    if (
      intent === undefined ||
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
        intent,
        request,
        requestBodyDigest,
        profileRef,
        providerEffect: 0 as const,
      }),
    });
  };

  const execute = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptFuseResultV1> => {
    let executed: unknown;
    try {
      executed = await executeHost.call(intentNetworkPrepare, raw);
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
