import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createProductFunctionRunPreparedAttemptWeld } from "./run-product-function-prepared-attempt-weld.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptWeldValueV1 } from "./run-product-function-prepared-attempt-weld.js";

import type { PrepareInspectDependencyPort } from "../ports/prepare-dependencies.js";
import type { RunPreparedAttemptRecordDispatchAuthDependencyPort, RunPreparedAttemptRecordDispatchHeaderDependencyPort, RunPreparedAttemptRecordDispatchPrepareDependencyPort, RunPreparedAttemptRecordDispatchProfileDependencyPort, RunPreparedAttemptRecordDispatchRouteDependencyPort, RunPreparedAttemptRecordPreparedRequestDependencyPort } from "../ports/run-prepared-attempt-dependencies.js";

export type ProductFunctionRunPreparedAttemptBelayResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptBelayValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptBelayValueV1 =
  ProductFunctionRunPreparedAttemptWeldValueV1;

export interface ProductFunctionRunPreparedAttemptBelayPort {
  persist(input: unknown): Promise<ProductFunctionRunPreparedAttemptBelayResultV1>;
  execute(input: unknown): Promise<ProductFunctionRunPreparedAttemptBelayResultV1>;
}

type ExactRefV1 = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

const FACTORY_KEYS = Object.freeze(["operation", "intentProfilePrepare"] as const);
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
  "requestIdempotencyKey",
  "prepareIdempotencyKey",
  "routeIdempotencyKey",
  "authIdempotencyKey",
  "headerIdempotencyKey",
  "profileIdempotencyKey",
] as const);
const WELD_KEYS = Object.freeze([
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
  "method",
  "authScheme",
  "headerName",
  "headerValue",
  "requestBodyDigest",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptBelayResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptBelayResultV1 {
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

function ownMethod(input: unknown, key: string): ((payload: unknown) => Promise<unknown>) | undefined {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor && typeof descriptor.value === "function"
      ? descriptor.value as (payload: unknown) => Promise<unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

function decodeRef(
  input: unknown,
  kind: "operation" | "attempt",
): ExactRefV1 | undefined {
  const decoded = decodeExactRefV1(input, kind);
  return decoded.status === "ok" ? decoded.value : undefined;
}

function isRouteKey(value: unknown): value is "openai.chat-completions.v1" | "anthropic.messages.v1" {
  return value === "openai.chat-completions.v1" || value === "anthropic.messages.v1";
}

function isAuthScheme(value: unknown): value is "bearer" | "x-api-key" {
  return value === "bearer" || value === "x-api-key";
}

function readStoredRequest(input: unknown): Readonly<{
  readonly requestBodyDigest: string;
  readonly providerEffect: 0;
}> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const requestBodyDigest = ownValue(input, "requestBodyDigest");
  const providerEffect = ownValue(input, "providerEffect");
  if (typeof requestBodyDigest !== "string" || providerEffect !== 0) return undefined;
  return Object.freeze({
    requestBodyDigest,
    providerEffect,
  });
}

function readStoredProfile(input: unknown): Readonly<{
  readonly phase: "prepare";
  readonly routeKey: "openai.chat-completions.v1" | "anthropic.messages.v1";
  readonly method: "POST";
  readonly authScheme: "bearer" | "x-api-key";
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

function profilesMatch(
  stored: NonNullable<ReturnType<typeof readStoredProfile>>,
  live: ProductFunctionRunPreparedAttemptWeldValueV1["profile"],
): boolean {
  return (
    stored.phase === live.phase &&
    stored.routeKey === live.routeKey &&
    stored.method === live.method &&
    stored.authScheme === live.authScheme &&
    stored.headerName === live.headerName &&
    stored.headerValue === live.headerValue &&
    stored.providerEffect === live.providerEffect
  );
}

export function createProductFunctionRunPreparedAttemptBelay<DependencyResult1, DependencyResult2, DependencyResult3, DependencyResult4, DependencyResult5, DependencyResult6, DependencyResult7>(input: Readonly<{
  readonly operation: RunPreparedAttemptRecordPreparedRequestDependencyPort<DependencyResult1> & RunPreparedAttemptRecordDispatchPrepareDependencyPort<DependencyResult2> & RunPreparedAttemptRecordDispatchRouteDependencyPort<DependencyResult3> & RunPreparedAttemptRecordDispatchAuthDependencyPort<DependencyResult4> & RunPreparedAttemptRecordDispatchHeaderDependencyPort<DependencyResult5> & RunPreparedAttemptRecordDispatchProfileDependencyPort<DependencyResult6> & PrepareInspectDependencyPort<DependencyResult7>;
  readonly intentProfilePrepare: unknown;
}>): ProductFunctionRunPreparedAttemptBelayPort;
export function createProductFunctionRunPreparedAttemptBelay(input: unknown): ProductFunctionRunPreparedAttemptBelayPort;
export function createProductFunctionRunPreparedAttemptBelay(
  input: unknown,
): ProductFunctionRunPreparedAttemptBelayPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const intentProfilePrepare = factory?.get("intentProfilePrepare");
  const recordRequest = ownMethod(operation, "recordProductFunctionPreparedRequest");
  const recordPrepare = ownMethod(operation, "recordProductFunctionDispatchPrepare");
  const recordRoute = ownMethod(operation, "recordProductFunctionDispatchRoute");
  const recordAuth = ownMethod(operation, "recordProductFunctionDispatchAuth");
  const recordHeader = ownMethod(operation, "recordProductFunctionDispatchHeader");
  const recordProfile = ownMethod(operation, "recordProductFunctionDispatchProfile");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof intentProfilePrepare !== "object" ||
    intentProfilePrepare === null ||
    !recordRequest ||
    !recordPrepare ||
    !recordRoute ||
    !recordAuth ||
    !recordHeader ||
    !recordProfile
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const weld = createProductFunctionRunPreparedAttemptWeld(Object.freeze({
    operation,
    intentProfilePrepare,
  }));
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));
  const cache = new Map<string, ProductFunctionRunPreparedAttemptBelayResultV1>();

  const persist = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptBelayResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    if (typeof root.get("requestIdempotencyKey") !== "string") return invalidInput();
    if (typeof root.get("prepareIdempotencyKey") !== "string") return invalidInput();
    if (typeof root.get("routeIdempotencyKey") !== "string") return invalidInput();
    if (typeof root.get("authIdempotencyKey") !== "string") return invalidInput();
    if (typeof root.get("headerIdempotencyKey") !== "string") return invalidInput();
    if (typeof root.get("profileIdempotencyKey") !== "string") return invalidInput();
    const callerRef = decodeRef(root.get("operationRef"), "operation");
    if (callerRef === undefined) return invalidInput();
    const cached = cache.get(callerRef.id);
    if (cached !== undefined) {
      if (cached.status !== "ok") return cached;
      try {
        await recordProfile.call(operation, Object.freeze({
          operationRef: cached.value.operationRef,
          expectedStage: "prompt_persisted",
          routeKey: cached.value.profile.routeKey,
          authScheme: cached.value.profile.authScheme,
          providerEffect: 0,
          stageIdempotencyKey: root.get("profileIdempotencyKey"),
        }));
      } catch (error) {
        return mapThrown(error);
      }
      return cached;
    }
    const weldInput: Record<string, unknown> = {};
    for (const key of WELD_KEYS) {
      weldInput[key] = root.get(key);
    }
    const welded = await weld.prepare(Object.freeze(weldInput));
    if (welded.status !== "ok") return welded;
    if (
      !isRouteKey(welded.value.profile.routeKey) ||
      !isAuthScheme(welded.value.profile.authScheme) ||
      typeof welded.value.requestBodyDigest !== "string"
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    let currentRef = welded.value.operationRef;
    let currentAttempt = welded.value.attemptRef;
    const steps = Object.freeze([
      Object.freeze({
        record: recordRequest,
        payload: Object.freeze({
          expectedStage: "prompt_persisted" as const,
          requestBodyDigest: welded.value.requestBodyDigest,
          providerEffect: 0 as const,
          stageIdempotencyKey: root.get("requestIdempotencyKey"),
        }),
      }),
      Object.freeze({
        record: recordPrepare,
        payload: Object.freeze({
          expectedStage: "prompt_persisted" as const,
          phase: welded.value.profile.phase,
          providerEffect: 0 as const,
          stageIdempotencyKey: root.get("prepareIdempotencyKey"),
        }),
      }),
      Object.freeze({
        record: recordRoute,
        payload: Object.freeze({
          expectedStage: "prompt_persisted" as const,
          routeKey: welded.value.profile.routeKey,
          providerEffect: 0 as const,
          stageIdempotencyKey: root.get("routeIdempotencyKey"),
        }),
      }),
      Object.freeze({
        record: recordAuth,
        payload: Object.freeze({
          expectedStage: "prompt_persisted" as const,
          method: welded.value.profile.method,
          authScheme: welded.value.profile.authScheme,
          providerEffect: 0 as const,
          stageIdempotencyKey: root.get("authIdempotencyKey"),
        }),
      }),
      Object.freeze({
        record: recordHeader,
        payload: Object.freeze({
          expectedStage: "prompt_persisted" as const,
          headerName: welded.value.profile.headerName,
          headerValue: welded.value.profile.headerValue,
          providerEffect: 0 as const,
          stageIdempotencyKey: root.get("headerIdempotencyKey"),
        }),
      }),
      Object.freeze({
        record: recordProfile,
        payload: Object.freeze({
          expectedStage: "prompt_persisted" as const,
          routeKey: welded.value.profile.routeKey,
          authScheme: welded.value.profile.authScheme,
          providerEffect: 0 as const,
          stageIdempotencyKey: root.get("profileIdempotencyKey"),
        }),
      }),
    ]);
    for (const step of steps) {
      let recorded: unknown;
      try {
        recorded = await step.record.call(operation, Object.freeze({
          operationRef: currentRef,
          ...step.payload,
        }));
      } catch (error) {
        return mapThrown(error);
      }
      if (typeof recorded !== "object" || recorded === null) {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
      const nextRef = decodeRef(ownValue(recorded, "committedOperationRef"), "operation");
      const nextAttempt = decodeRef(ownValue(recorded, "changedAttemptRef"), "attempt");
      if (nextRef === undefined || nextAttempt === undefined) {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
      currentRef = nextRef;
      currentAttempt = nextAttempt;
    }
    if (currentRef.revision !== 17) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    try {
      const inspected = await inspect.inspectPreparation(Object.freeze({
        operationRef: currentRef,
      }));
      if (typeof inspected !== "object" || inspected === null) {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
      const run = ownValue(inspected, "run");
      if (typeof run !== "object" || run === null) {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
      const storedRequest = readStoredRequest(ownValue(run, "request"));
      const storedProfile = readStoredProfile(ownValue(run, "profile"));
      if (
        ownValue(run, "stage") !== "prompt_persisted" ||
        storedRequest === undefined ||
        storedProfile === undefined ||
        storedRequest.requestBodyDigest !== welded.value.requestBodyDigest ||
        !profilesMatch(storedProfile, welded.value.profile) ||
        ownValue(run, "profileRef") !== undefined
      ) {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
      const storedResult = Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          ...welded.value,
          operationRef: currentRef,
          attemptRef: currentAttempt,
          providerEffect: 0 as const,
        }),
      });
      cache.set(callerRef.id, storedResult);
      return storedResult;
    } catch (error) {
      return mapThrown(error);
    }
  };

  const execute = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptBelayResultV1> => {
    return weld.execute(raw);
  };

  return Object.freeze({ persist, execute });
}
