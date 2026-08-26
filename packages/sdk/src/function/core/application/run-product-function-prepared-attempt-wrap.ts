import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createProductFunctionRunPreparedAttemptClamp } from "./run-product-function-prepared-attempt-clamp.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptClampValueV1 } from "./run-product-function-prepared-attempt-clamp.js";

import type { PrepareInspectDependencyPort } from "../ports/prepare-dependencies.js";
import type { RunPreparedAttemptRecordDispatchHeaderDependencyPort } from "../ports/run-prepared-attempt-dependencies.js";

export type ProductFunctionRunPreparedAttemptWrapResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptWrapValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptWrapValueV1 =
  ProductFunctionRunPreparedAttemptClampValueV1 &
  Readonly<{
    readonly headerName: "content-type";
    readonly headerValue: "application/json";
  }>;

export interface ProductFunctionRunPreparedAttemptWrapPort {
  persist(input: unknown): Promise<ProductFunctionRunPreparedAttemptWrapResultV1>;
}

type ExactRefV1 = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

const FACTORY_KEYS = Object.freeze([
  "operation",
  "requestPrepare",
  "dispatchIntent",
  "dispatchRoute",
] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "intent",
  "request",
  "stageIdempotencyKey",
  "prepareIdempotencyKey",
  "routeKey",
  "routeIdempotencyKey",
  "method",
  "authScheme",
  "authIdempotencyKey",
  "headerIdempotencyKey",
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

function invalidInput(): ProductFunctionRunPreparedAttemptWrapResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptWrapResultV1 {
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

function decodeRef(
  input: unknown,
  kind: "operation" | "attempt",
): ExactRefV1 | undefined {
  const decoded = decodeExactRefV1(input, kind);
  return decoded.status === "ok" ? decoded.value : undefined;
}

function readStoredHeader(input: unknown): Readonly<{
  readonly headerName: "content-type";
  readonly headerValue: "application/json";
  readonly providerEffect: 0;
}> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const headerName = ownValue(input, "headerName");
  const headerValue = ownValue(input, "headerValue");
  const providerEffect = ownValue(input, "providerEffect");
  if (
    headerName !== "content-type" ||
    headerValue !== "application/json" ||
    providerEffect !== 0
  ) {
    return undefined;
  }
  return Object.freeze({
    headerName: "content-type" as const,
    headerValue: "application/json" as const,
    providerEffect: 0 as const,
  });
}

export function createProductFunctionRunPreparedAttemptWrap<DependencyResult1, DependencyResult2>(input: Readonly<{
  readonly operation: RunPreparedAttemptRecordDispatchHeaderDependencyPort<DependencyResult1> & PrepareInspectDependencyPort<DependencyResult2>;
  readonly requestPrepare: unknown;
  readonly dispatchIntent: unknown;
  readonly dispatchRoute: unknown;
}>): ProductFunctionRunPreparedAttemptWrapPort;
export function createProductFunctionRunPreparedAttemptWrap(input: unknown): ProductFunctionRunPreparedAttemptWrapPort;
export function createProductFunctionRunPreparedAttemptWrap(
  input: unknown,
): ProductFunctionRunPreparedAttemptWrapPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const requestPrepare = factory?.get("requestPrepare");
  const dispatchIntent = factory?.get("dispatchIntent");
  const dispatchRoute = factory?.get("dispatchRoute");
  const recordHost = ownMethod(operation, "recordProductFunctionDispatchHeader");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof requestPrepare !== "object" ||
    requestPrepare === null ||
    typeof dispatchIntent !== "object" ||
    dispatchIntent === null ||
    typeof dispatchRoute !== "object" ||
    dispatchRoute === null ||
    !recordHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const clamp = createProductFunctionRunPreparedAttemptClamp(Object.freeze({
    operation,
    requestPrepare,
    dispatchIntent,
    dispatchRoute,
  }));
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));
  const cache = new Map<string, ProductFunctionRunPreparedAttemptWrapResultV1>();

  const persist = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptWrapResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    if (typeof root.get("stageIdempotencyKey") !== "string") return invalidInput();
    if (typeof root.get("prepareIdempotencyKey") !== "string") return invalidInput();
    if (typeof root.get("routeIdempotencyKey") !== "string") return invalidInput();
    if (typeof root.get("authIdempotencyKey") !== "string") return invalidInput();
    if (typeof root.get("headerIdempotencyKey") !== "string") return invalidInput();
    if (root.get("method") !== "POST") return invalidInput();
    if (root.get("authScheme") !== "bearer" && root.get("authScheme") !== "x-api-key") {
      return invalidInput();
    }
    const callerRef = decodeRef(root.get("operationRef"), "operation");
    if (callerRef === undefined) return invalidInput();
    const cached = cache.get(callerRef.id);
    if (cached !== undefined) {
      if (cached.status !== "ok") return cached;
      try {
        await recordHost.call(operation, Object.freeze({
          operationRef: cached.value.operationRef,
          expectedStage: "prompt_persisted",
          headerName: "content-type",
          headerValue: "application/json",
          providerEffect: 0,
          stageIdempotencyKey: root.get("headerIdempotencyKey"),
        }));
      } catch (error) {
        return mapThrown(error);
      }
      return cached;
    }
    const clamped = await clamp.persist(Object.freeze({
      operationRef: root.get("operationRef"),
      intent: root.get("intent"),
      request: root.get("request"),
      stageIdempotencyKey: root.get("stageIdempotencyKey"),
      prepareIdempotencyKey: root.get("prepareIdempotencyKey"),
      routeKey: root.get("routeKey"),
      routeIdempotencyKey: root.get("routeIdempotencyKey"),
      method: root.get("method"),
      authScheme: root.get("authScheme"),
      authIdempotencyKey: root.get("authIdempotencyKey"),
    }));
    if (clamped.status !== "ok") return clamped;
    let recorded: unknown;
    try {
      recorded = await recordHost.call(operation, Object.freeze({
        operationRef: clamped.value.operationRef,
        expectedStage: "prompt_persisted",
        headerName: "content-type",
        headerValue: "application/json",
        providerEffect: 0,
        stageIdempotencyKey: root.get("headerIdempotencyKey"),
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof recorded !== "object" || recorded === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const operationRef = decodeRef(ownValue(recorded, "committedOperationRef"), "operation");
    const attemptRef = decodeRef(ownValue(recorded, "changedAttemptRef"), "attempt");
    if (operationRef === undefined || attemptRef === undefined || operationRef.revision !== 16) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    try {
      const inspected = await inspect.inspectPreparation(Object.freeze({
        operationRef,
      }));
      if (typeof inspected !== "object" || inspected === null) {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
      const run = ownValue(inspected, "run");
      if (typeof run !== "object" || run === null) {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
      const stored = readStoredHeader(ownValue(run, "header"));
      if (ownValue(run, "stage") !== "prompt_persisted" || stored === undefined) {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
      const storedResult = Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          ...clamped.value,
          operationRef,
          attemptRef,
          headerName: "content-type" as const,
          headerValue: "application/json" as const,
        }),
      });
      cache.set(callerRef.id, storedResult);
      return storedResult;
    } catch (error) {
      return mapThrown(error);
    }
  };

  return Object.freeze({ persist });
}
