import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { createProductFunctionRunPreparedAttemptPeek } from "./run-product-function-prepared-attempt-peek.js";
import { createProductFunctionPrepareInspect } from "../core/application/prepare-inspect.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../core/domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../core/domain/prepare-source-error.js";
import type { ProductFunctionRunPreparedAttemptPeekValueV1 } from "./run-product-function-prepared-attempt-peek.js";

export type ProductFunctionRunPreparedAttemptReadResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPreparedAttemptReadValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export type ProductFunctionRunPreparedAttemptReadValueV1 =
  ProductFunctionRunPreparedAttemptPeekValueV1 &
  Readonly<{
    readonly executeIntent: Readonly<{
      readonly phase: "execute";
      readonly operationRef: ProductFunctionRunPreparedAttemptPeekValueV1["operationRef"];
      readonly attemptRef: ProductFunctionRunPreparedAttemptPeekValueV1["attemptRef"];
      readonly connectTimeoutMs: number;
      readonly idleTimeoutMs: number;
      readonly totalTimeoutMs: number;
    }>;
  }>;

export interface ProductFunctionRunPreparedAttemptReadPort {
  project(input: unknown): Promise<ProductFunctionRunPreparedAttemptReadResultV1>;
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
  "authorization",
  "profileRef",
] as const);

function invalidInput(): ProductFunctionRunPreparedAttemptReadResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPreparedAttemptReadResultV1 {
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

function isTimeoutInteger(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0);
}

function readRef(input: unknown): ProductFunctionRunPreparedAttemptPeekValueV1["operationRef"] | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const kind = Object.getOwnPropertyDescriptor(input, "kind");
    const id = Object.getOwnPropertyDescriptor(input, "id");
    const revision = Object.getOwnPropertyDescriptor(input, "revision");
    if (
      kind === undefined ||
      id === undefined ||
      revision === undefined ||
      !isDataDescriptor(kind) ||
      !isDataDescriptor(id) ||
      !isDataDescriptor(revision) ||
      typeof kind.value !== "string" ||
      typeof id.value !== "string" ||
      typeof revision.value !== "number"
    ) {
      return undefined;
    }
    return Object.freeze({
      kind: kind.value,
      id: id.value,
      revision: revision.value,
    }) as ProductFunctionRunPreparedAttemptPeekValueV1["operationRef"];
  } catch {
    return undefined;
  }
}

function readExecuteIntent(input: unknown): ProductFunctionRunPreparedAttemptReadValueV1["executeIntent"] | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const phase = ownValue(input, "phase");
  const operationRef = readRef(ownValue(input, "operationRef"));
  const attemptRef = readRef(ownValue(input, "attemptRef"));
  const connectTimeoutMs = ownValue(input, "connectTimeoutMs");
  const idleTimeoutMs = ownValue(input, "idleTimeoutMs");
  const totalTimeoutMs = ownValue(input, "totalTimeoutMs");
  if (
    phase !== "execute" ||
    operationRef === undefined ||
    attemptRef === undefined ||
    !isTimeoutInteger(connectTimeoutMs) ||
    !isTimeoutInteger(idleTimeoutMs) ||
    !isTimeoutInteger(totalTimeoutMs) ||
    connectTimeoutMs < 100 ||
    connectTimeoutMs > 120000 ||
    idleTimeoutMs < 100 ||
    idleTimeoutMs > 300000 ||
    totalTimeoutMs < 100 ||
    totalTimeoutMs > 1800000 ||
    connectTimeoutMs > totalTimeoutMs ||
    idleTimeoutMs > totalTimeoutMs
  ) {
    return undefined;
  }
  return Object.freeze({
    phase: "execute" as const,
    operationRef,
    attemptRef,
    connectTimeoutMs,
    idleTimeoutMs,
    totalTimeoutMs,
  });
}

export function createProductFunctionRunPreparedAttemptRead(
  input: unknown,
): ProductFunctionRunPreparedAttemptReadPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  if (!factory || typeof operation !== "object" || operation === null) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const peek = createProductFunctionRunPreparedAttemptPeek(Object.freeze({
    operation,
  }));
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));

  const project = async (raw: unknown): Promise<ProductFunctionRunPreparedAttemptReadResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const peeked = await peek.project(Object.freeze({
      operationRef: root.get("operationRef"),
    }));
    if (peeked.status !== "ok") return peeked;
    let inspected: unknown;
    try {
      inspected = await inspect.inspectPreparation(Object.freeze({
        operationRef: peeked.value.operationRef,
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
    const executeIntent = readExecuteIntent(ownValue(run, "executeIntent"));
    if (executeIntent === undefined) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...peeked.value,
        executeIntent,
      }),
    });
  };

  return Object.freeze({ project });
}
