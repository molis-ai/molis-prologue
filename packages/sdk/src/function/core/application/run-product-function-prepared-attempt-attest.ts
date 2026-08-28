import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPreparedAttemptBelay } from "./run-product-function-prepared-attempt-belay.js";
import { createProductFunctionRunPreparedAttemptPeek } from "./run-product-function-prepared-attempt-peek.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptPeekValueV1 } from "./run-product-function-prepared-attempt-peek.js";
import type { ProductFunctionRunPreparedAttemptBelayValueV1 } from "./run-product-function-prepared-attempt-belay.js";

export type ProductFunctionRunPreparedAttemptAttestResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptAttestValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptAttestValueV1 =
  Omit<ProductFunctionRunPreparedAttemptPeekValueV1, "request"> &
  Readonly<{
    readonly intent: ProductFunctionRunPreparedAttemptBelayValueV1["intent"];
    readonly request: unknown;
    readonly requestBodyDigest: string;
    readonly profileRef: ProductFunctionRunPreparedAttemptBelayValueV1["profileRef"];
    readonly profile: ProductFunctionRunPreparedAttemptBelayValueV1["profile"];
    readonly providerEffect: 0;
  }>;

export interface ProductFunctionRunPreparedAttemptAttestPort {
  persist(input: unknown): Promise<ProductFunctionRunPreparedAttemptAttestResultV1>;
  project(input: unknown): Promise<ProductFunctionRunPreparedAttemptAttestResultV1>;
  execute(input: unknown): Promise<ProductFunctionRunPreparedAttemptAttestResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation", "intentProfilePrepare"] as const);
const PERSIST_KEYS = Object.freeze([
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
const PROJECT_KEYS = Object.freeze(["operationRef"] as const);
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

function invalidInput(): ProductFunctionRunPreparedAttemptAttestResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptAttestResultV1 {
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

function projectFromPeek(
  peeked: ProductFunctionRunPreparedAttemptPeekValueV1,
  extras: Pick<
    ProductFunctionRunPreparedAttemptAttestValueV1,
    "intent" | "request" | "requestBodyDigest" | "profileRef" | "profile"
  > | undefined,
): ProductFunctionRunPreparedAttemptAttestResultV1 {
  if (
    peeked.phase !== "prepare" ||
    peeked.method !== "POST" ||
    peeked.headerName !== "content-type" ||
    peeked.headerValue !== "application/json" ||
    peeked.providerEffect !== 0 ||
    typeof peeked.request.requestBodyDigest !== "string"
  ) {
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  }
  const requestBodyDigest = extras?.requestBodyDigest ?? peeked.request.requestBodyDigest;
  const profile = extras?.profile ?? Object.freeze({
    phase: "prepare" as const,
    routeKey: peeked.routeKey,
    method: "POST" as const,
    authScheme: peeked.authScheme,
    headerName: "content-type" as const,
    headerValue: "application/json" as const,
    providerEffect: 0 as const,
  });
  if (
    requestBodyDigest !== peeked.request.requestBodyDigest ||
    profile.routeKey !== peeked.routeKey ||
    profile.authScheme !== peeked.authScheme ||
    profile.headerName !== peeked.headerName ||
    profile.headerValue !== peeked.headerValue ||
    profile.providerEffect !== peeked.providerEffect
  ) {
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  }
  const profileRef = extras?.profileRef ?? Object.freeze({
    kind: "model-network-route-profile" as const,
    id: `mnrp:${peeked.routeKey}`,
    revision: 1 as const,
  });
  const intent = extras?.intent ?? Object.freeze({
    disposition: "existing_attempt" as const,
    newOperationCount: 0 as const,
    newAttemptCount: 0 as const,
  });
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      ...peeked,
      intent,
      request: extras?.request ?? peeked.request,
      requestBodyDigest,
      profileRef,
      profile,
      providerEffect: 0 as const,
    }),
  });
}

export function createProductFunctionRunPreparedAttemptAttest(input: Readonly<{
  readonly operation: unknown;
  readonly intentProfilePrepare: unknown;
}>): ProductFunctionRunPreparedAttemptAttestPort;
export function createProductFunctionRunPreparedAttemptAttest(input: unknown): ProductFunctionRunPreparedAttemptAttestPort;
export function createProductFunctionRunPreparedAttemptAttest(
  input: unknown,
): ProductFunctionRunPreparedAttemptAttestPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const intentProfilePrepare = factory?.get("intentProfilePrepare");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof intentProfilePrepare !== "object" ||
    intentProfilePrepare === null
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const belay = createProductFunctionRunPreparedAttemptBelay(Object.freeze({
    operation,
    intentProfilePrepare,
  }));
  const peek = createProductFunctionRunPreparedAttemptPeek(Object.freeze({
    operation,
  }));

  const persist = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptAttestResultV1> => {
    const root = readClosed(raw, PERSIST_KEYS);
    if (!root) return invalidInput();
    const persistInput: Record<string, unknown> = {};
    for (const key of PERSIST_KEYS) {
      persistInput[key] = root.get(key);
    }
    const persisted = await belay.persist(Object.freeze(persistInput));
    if (persisted.status !== "ok") return persisted;
    const peeked = await peek.project(Object.freeze({
      operationRef: persisted.value.operationRef,
    }));
    if (peeked.status !== "ok") return peeked;
    return projectFromPeek(peeked.value, Object.freeze({
      intent: persisted.value.intent,
      request: persisted.value.request,
      requestBodyDigest: persisted.value.requestBodyDigest,
      profileRef: persisted.value.profileRef,
      profile: persisted.value.profile,
    }));
  };

  const project = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptAttestResultV1> => {
    const root = readClosed(raw, PROJECT_KEYS);
    if (!root) return invalidInput();
    const peeked = await peek.project(Object.freeze({
      operationRef: root.get("operationRef"),
    }));
    if (peeked.status !== "ok") return peeked;
    return projectFromPeek(peeked.value, undefined);
  };

  const execute = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptAttestResultV1> => {
    const executed = await belay.execute(raw);
    if (executed.status !== "ok") return executed;
    const peeked = await peek.project(Object.freeze({
      operationRef: executed.value.operationRef,
    }));
    if (peeked.status !== "ok") return peeked;
    return projectFromPeek(peeked.value, Object.freeze({
      intent: executed.value.intent,
      request: executed.value.request,
      requestBodyDigest: executed.value.requestBodyDigest,
      profileRef: executed.value.profileRef,
      profile: executed.value.profile,
    }));
  };

  return Object.freeze({ persist, project, execute });
}
