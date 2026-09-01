import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createProductFunctionRunPreparedAttemptLock } from "./run-product-function-prepared-attempt-lock.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptLockValueV1 } from "./run-product-function-prepared-attempt-lock.js";

import type { PrepareInspectDependencyPort } from "../ports/prepare-dependencies.js";
import type { RunPreparedAttemptRecordDispatchRouteDependencyPort } from "../ports/run-prepared-attempt-dependencies.js";

export type ProductFunctionRunPreparedAttemptSeatResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptSeatValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptSeatRouteKeyV1 =
  (typeof ROUTE_KEYS)[number];

export type ProductFunctionRunPreparedAttemptSeatValueV1 =
  ProductFunctionRunPreparedAttemptLockValueV1 &
  Readonly<{
    readonly routeKey: ProductFunctionRunPreparedAttemptSeatRouteKeyV1;
  }>;

export interface ProductFunctionRunPreparedAttemptSeatPort {
  persist(input: unknown): Promise<ProductFunctionRunPreparedAttemptSeatResultV1>;
}

type ExactRefV1 = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

const FACTORY_KEYS = Object.freeze(["operation", "requestPrepare", "dispatchIntent"] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "intent",
  "request",
  "stageIdempotencyKey",
  "prepareIdempotencyKey",
  "routeKey",
  "routeIdempotencyKey",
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
] as const);
const ROUTE_KEYS = Object.freeze([
  "openai.chat-completions.v1",
  "anthropic.messages.v1",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptSeatResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptSeatResultV1 {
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

function isRouteKey(value: unknown): value is ProductFunctionRunPreparedAttemptSeatRouteKeyV1 {
  return typeof value === "string" && (ROUTE_KEYS as readonly string[]).includes(value);
}

function readStoredRoute(input: unknown): Readonly<{
  readonly routeKey: ProductFunctionRunPreparedAttemptSeatRouteKeyV1;
  readonly providerEffect: 0;
}> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const routeKey = ownValue(input, "routeKey");
  const providerEffect = ownValue(input, "providerEffect");
  if (!isRouteKey(routeKey) || providerEffect !== 0) return undefined;
  return Object.freeze({
    routeKey,
    providerEffect: 0 as const,
  });
}

export function createProductFunctionRunPreparedAttemptSeat<DependencyResult1, DependencyResult2>(input: Readonly<{
  readonly operation: RunPreparedAttemptRecordDispatchRouteDependencyPort<DependencyResult1> & PrepareInspectDependencyPort<DependencyResult2>;
  readonly requestPrepare: unknown;
  readonly dispatchIntent: unknown;
}>): ProductFunctionRunPreparedAttemptSeatPort;
export function createProductFunctionRunPreparedAttemptSeat(input: unknown): ProductFunctionRunPreparedAttemptSeatPort;
export function createProductFunctionRunPreparedAttemptSeat(
  input: unknown,
): ProductFunctionRunPreparedAttemptSeatPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const requestPrepare = factory?.get("requestPrepare");
  const dispatchIntent = factory?.get("dispatchIntent");
  const recordHost = ownMethod(operation, "recordProductFunctionDispatchRoute");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof requestPrepare !== "object" ||
    requestPrepare === null ||
    typeof dispatchIntent !== "object" ||
    dispatchIntent === null ||
    !recordHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const lock = createProductFunctionRunPreparedAttemptLock(Object.freeze({
    operation,
    requestPrepare,
    dispatchIntent,
  }));
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));
  const cache = new Map<string, ProductFunctionRunPreparedAttemptSeatResultV1>();

  const persist = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptSeatResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    if (typeof root.get("stageIdempotencyKey") !== "string") return invalidInput();
    if (typeof root.get("prepareIdempotencyKey") !== "string") return invalidInput();
    if (typeof root.get("routeIdempotencyKey") !== "string") return invalidInput();
    const routeKey = root.get("routeKey");
    if (!isRouteKey(routeKey)) return invalidInput();
    const callerRef = decodeRef(root.get("operationRef"), "operation");
    if (callerRef === undefined) return invalidInput();
    const cached = cache.get(callerRef.id);
    if (cached !== undefined) {
      if (cached.status !== "ok") return cached;
      try {
        await recordHost.call(operation, Object.freeze({
          operationRef: cached.value.operationRef,
          expectedStage: "prompt_persisted",
          routeKey,
          providerEffect: 0,
          stageIdempotencyKey: root.get("routeIdempotencyKey"),
        }));
      } catch (error) {
        return mapThrown(error);
      }
      return cached;
    }
    const locked = await lock.persist(Object.freeze({
      operationRef: root.get("operationRef"),
      intent: root.get("intent"),
      request: root.get("request"),
      stageIdempotencyKey: root.get("stageIdempotencyKey"),
      prepareIdempotencyKey: root.get("prepareIdempotencyKey"),
    }));
    if (locked.status !== "ok") return locked;
    let recorded: unknown;
    try {
      recorded = await recordHost.call(operation, Object.freeze({
        operationRef: locked.value.operationRef,
        expectedStage: "prompt_persisted",
        routeKey,
        providerEffect: 0,
        stageIdempotencyKey: root.get("routeIdempotencyKey"),
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof recorded !== "object" || recorded === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const operationRef = decodeRef(ownValue(recorded, "committedOperationRef"), "operation");
    const attemptRef = decodeRef(ownValue(recorded, "changedAttemptRef"), "attempt");
    if (operationRef === undefined || attemptRef === undefined || operationRef.revision !== 14) {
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
      const stored = readStoredRoute(ownValue(run, "route"));
      if (ownValue(run, "stage") !== "prompt_persisted" || stored === undefined || stored.routeKey !== routeKey) {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
      const storedResult = Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          ...locked.value,
          operationRef,
          attemptRef,
          routeKey,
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
