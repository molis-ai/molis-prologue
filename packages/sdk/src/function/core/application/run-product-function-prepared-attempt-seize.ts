import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createProductFunctionRunPreparedAttemptPeek } from "./run-product-function-prepared-attempt-peek.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptPeekValueV1 } from "./run-product-function-prepared-attempt-peek.js";

import type {
  RunPreparedAttemptIntentProfileExecuteDependencyPort,
  RunPreparedAttemptIntentProfilePrepareDependencyPort,
  RunPreparedAttemptProviderWireRequestValidationDependencyPort,
} from "../ports/run-prepared-attempt-dependencies.js";

export type ProductFunctionRunPreparedAttemptSeizeResultV1<WireRequestValue = unknown> =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptSeizeValueV1<WireRequestValue>;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptSeizeIntentV1 = Readonly<{
  readonly disposition: "existing_attempt";
  readonly newOperationCount: 0;
  readonly newAttemptCount: 0;
}>;

export type ProductFunctionRunPreparedAttemptSeizeProfileRefV1 = Readonly<{
  readonly kind: "model-network-route-profile";
  readonly id: string;
  readonly revision: 1;
}>;

export type ProductFunctionRunPreparedAttemptSeizeProfileV1 = Readonly<{
  readonly phase: "prepare";
  readonly routeKey: string;
  readonly method: "POST";
  readonly authScheme: string;
  readonly headerName: "content-type";
  readonly headerValue: "application/json";
  readonly providerEffect: 0;
}>;

export type ProductFunctionRunPreparedAttemptSeizeValueV1<WireRequestValue = unknown> =
  Omit<ProductFunctionRunPreparedAttemptPeekValueV1, "request"> &
  Readonly<{
    readonly intent: ProductFunctionRunPreparedAttemptSeizeIntentV1;
    readonly request: WireRequestValue;
    readonly requestBodyDigest: string;
    readonly profileRef: ProductFunctionRunPreparedAttemptSeizeProfileRefV1;
    readonly profile: ProductFunctionRunPreparedAttemptSeizeProfileV1;
    readonly providerEffect: 0;
  }>;

export interface ProductFunctionRunPreparedAttemptSeizePort<WireRequestValue = unknown> {
  prepare(input: unknown): Promise<ProductFunctionRunPreparedAttemptSeizeResultV1<WireRequestValue>>;
  execute(input: unknown): Promise<ProductFunctionRunPreparedAttemptSeizeResultV1<WireRequestValue>>;
}

const FACTORY_KEYS = Object.freeze([
  "operation",
  "intentProfilePrepare",
  "providerWireRequestValidation",
] as const);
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
const FOREIGN_SUCCESS_KEYS = Object.freeze([
  "intent",
  "request",
  "requestBodyDigest",
  "providerEffect",
  "profileRef",
  "profile",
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
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function invalidInput(): ProductFunctionRunPreparedAttemptSeizeResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptSeizeResultV1 {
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
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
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
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (descriptor === undefined || !isDataDescriptor(descriptor)) return undefined;
    return descriptor.value;
  } catch {
    return undefined;
  }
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
): ProductFunctionRunPreparedAttemptSeizeIntentV1 | undefined {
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
): ProductFunctionRunPreparedAttemptSeizeProfileRefV1 | undefined {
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

function readProfile(
  input: unknown,
  routeKey: unknown,
): ProductFunctionRunPreparedAttemptSeizeProfileV1 | undefined {
  if (typeof input !== "object" || input === null || typeof routeKey !== "string") {
    return undefined;
  }
  const profileRouteKey = ownValue(input, "routeKey");
  const authScheme = ownValue(input, "authScheme");
  if (
    ownValue(input, "phase") !== "prepare" ||
    ownValue(input, "method") !== "POST" ||
    ownValue(input, "headerName") !== "content-type" ||
    ownValue(input, "headerValue") !== "application/json" ||
    ownValue(input, "providerEffect") !== 0 ||
    typeof profileRouteKey !== "string" ||
    profileRouteKey !== routeKey ||
    typeof authScheme !== "string"
  ) {
    return undefined;
  }
  return Object.freeze({
    phase: "prepare" as const,
    routeKey: profileRouteKey,
    method: "POST" as const,
    authScheme,
    headerName: "content-type" as const,
    headerValue: "application/json" as const,
    providerEffect: 0 as const,
  });
}

function profilesMatch(
  profile: ProductFunctionRunPreparedAttemptSeizeProfileV1,
  peeked: ProductFunctionRunPreparedAttemptPeekValueV1,
): boolean {
  return (
    profile.phase === peeked.phase &&
    profile.routeKey === peeked.routeKey &&
    profile.method === peeked.method &&
    profile.authScheme === peeked.authScheme &&
    profile.headerName === peeked.headerName &&
    profile.headerValue === peeked.headerValue &&
    profile.providerEffect === peeked.providerEffect
  );
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function readProviderValidationResult(input: unknown): Readonly<{
  readonly status: "ok";
  readonly value: unknown;
  readonly bodyDigest: `sha256:${string}`;
}> | Readonly<{ readonly status: "error" }> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const status = ownValue(input, "status");
  if (status === "error") {
    const error = readClosed(input, Object.freeze(["status"]), Object.freeze([]));
    return error?.get("status") === "error"
      ? Object.freeze({ status: "error" as const })
      : undefined;
  }
  if (status !== "ok") return undefined;
  const success = readClosed(
    input,
    Object.freeze(["status", "value", "bodyDigest"]),
    Object.freeze([]),
  );
  const bodyDigest = success?.get("bodyDigest");
  if (
    !success ||
    success.get("status") !== "ok" ||
    !isDigest(bodyDigest)
  ) {
    return undefined;
  }
  return Object.freeze({
    status: "ok" as const,
    value: success.get("value"),
    bodyDigest,
  });
}

export function createProductFunctionRunPreparedAttemptSeize<
  DependencyResult1,
  DependencyResult2,
  WireRequestValue,
>(input: Readonly<{
  readonly operation: unknown;
  readonly intentProfilePrepare: RunPreparedAttemptIntentProfilePrepareDependencyPort<DependencyResult1> & RunPreparedAttemptIntentProfileExecuteDependencyPort<DependencyResult2>;
  readonly providerWireRequestValidation: RunPreparedAttemptProviderWireRequestValidationDependencyPort<WireRequestValue>;
}>): ProductFunctionRunPreparedAttemptSeizePort<WireRequestValue>;
export function createProductFunctionRunPreparedAttemptSeize(input: unknown): ProductFunctionRunPreparedAttemptSeizePort;
export function createProductFunctionRunPreparedAttemptSeize(
  input: unknown,
): ProductFunctionRunPreparedAttemptSeizePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const intentProfilePrepare = factory?.get("intentProfilePrepare");
  const providerWireRequestValidation = factory?.get("providerWireRequestValidation");
  const prepareHost = ownMethod(intentProfilePrepare, "prepare");
  const executeHost = ownMethod(intentProfilePrepare, "execute");
  const validateHost = ownMethod(providerWireRequestValidation, "validate");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof intentProfilePrepare !== "object" ||
    intentProfilePrepare === null ||
    typeof providerWireRequestValidation !== "object" ||
    providerWireRequestValidation === null ||
    !prepareHost ||
    !executeHost ||
    !validateHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const peek = createProductFunctionRunPreparedAttemptPeek(Object.freeze({
    operation,
  }));

  const prepare = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptSeizeResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const peeked = await peek.project(Object.freeze({
      operationRef: root.get("operationRef"),
    }));
    if (peeked.status !== "ok") return peeked;
    if (peeked.value.routeKey !== root.get("routeKey")) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    let prepared: unknown;
    try {
      prepared = await prepareHost.call(intentProfilePrepare, Object.freeze({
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
    const envelope = readClosed(prepared, Object.freeze(["status", "value"]), Object.freeze([]));
    const value = envelope?.get("status") === "ok" ? envelope.get("value") : undefined;
    const foreign = readClosed(value, FOREIGN_SUCCESS_KEYS, Object.freeze([]));
    if (!foreign) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const intent = readIntent(foreign.get("intent"));
    const request = foreign.get("request");
    const requestBodyDigest = foreign.get("requestBodyDigest");
    const providerEffect = foreign.get("providerEffect");
    const profileRef = decodeProfileRef(foreign.get("profileRef"), root.get("routeKey"));
    const profile = readProfile(foreign.get("profile"), root.get("routeKey"));
    if (
      intent === undefined ||
      typeof requestBodyDigest !== "string" ||
      !DIGEST_PATTERN.test(requestBodyDigest) ||
      providerEffect !== 0 ||
      profileRef === undefined ||
      profile === undefined ||
      !profilesMatch(profile, peeked.value)
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    let validationResult: unknown;
    try {
      validationResult = validateHost.call(providerWireRequestValidation, request);
    } catch {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const validated = readProviderValidationResult(validationResult);
    if (
      validated === undefined ||
      validated.status !== "ok" ||
      validated.bodyDigest !== requestBodyDigest ||
      requestBodyDigest !== peeked.value.request.requestBodyDigest
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...peeked.value,
        intent,
        request: validated.value,
        requestBodyDigest,
        profileRef,
        profile,
        providerEffect: 0 as const,
      }),
    });
  };

  const execute = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptSeizeResultV1> => {
    let executed: unknown;
    try {
      executed = await executeHost.call(intentProfilePrepare, raw);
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
