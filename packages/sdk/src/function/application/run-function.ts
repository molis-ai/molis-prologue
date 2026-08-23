import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";
import { createProductFunctionRunPreparedAttemptRead } from "./run-product-function-prepared-attempt-read.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import {
  isProductFunctionRunOpenStatusV1,
  PRODUCT_FUNCTION_RUN_EXECUTE_KEYS,
} from "../domain/function-run.js";
import type {
  ProductFunctionRunPort,
  ProductFunctionRunResultV1,
} from "../ports/run-function.js";

const FACTORY_KEYS = Object.freeze(["operation", "modelNetwork"] as const);
const RUN_KEYS = Object.freeze(["schemaVersion", "operationRef", "execute"] as const);
const FORBIDDEN = Object.freeze([
  "origin",
  "path",
  "fetch",
  "Date",
  "authorization",
  "url",
  "callback",
  "prepareOrReplay",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

function invalid(): ProductFunctionRunResultV1 {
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
  return Object.freeze({ status: "error" as const, error: mapped.value });
}

function mapCode(sourceCode: string): ProductFunctionRunResultV1 {
  const mapped = mapProductFunctionPrepareSourceErrorV1(Object.freeze({ sourceCode }));
  if (mapped.status === "ok") {
    return Object.freeze({ status: "error" as const, error: mapped.value });
  }
  return invalid();
}

function mapThrown(error: unknown): ProductFunctionRunResultV1 {
  if (typeof error === "object" && error !== null) {
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    if (descriptor !== undefined && typeof descriptor.value === "string") {
      if (descriptor.value === "MODEL_INPUT_INVALID") return mapCode("FUNCTION_NOT_EXECUTABLE");
      if (
        descriptor.value === "MODEL_NETWORK_UNAVAILABLE"
        || descriptor.value === "HOST_TRANSPORT_UNAVAILABLE"
      ) {
        return mapCode("FUNCTION_PREPARE_UNAVAILABLE");
      }
      return mapCode(descriptor.value);
    }
  }
  return mapCode("RECONCILIATION_REQUIRED");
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isTimeout(value: unknown): value is number {
  return (
    typeof value === "number"
    && Number.isInteger(value)
    && Number.isSafeInteger(value)
    && !Object.is(value, -0)
    && value >= 1
    && value <= 2147483647
  );
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  try {
    return validateExactRef(input, kind);
  } catch {
    return undefined;
  }
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function isHostPort(value: unknown): value is Readonly<{
  execute(input: unknown): Promise<unknown>;
}> {
  if (typeof value !== "object" || value === null) return false;
  try {
    return typeof Reflect.get(value, "execute") === "function";
  } catch {
    return false;
  }
}

function readExecute(input: unknown): ReadonlyMap<string, unknown> | undefined {
  return readClosed(input, PRODUCT_FUNCTION_RUN_EXECUTE_KEYS);
}

function copyOpen(input: unknown): Readonly<{
  readonly schemaVersion: 1;
  readonly status: "known_not_dispatched" | "dispatched" | "unknown";
  readonly dispatchReceiptRef?: ExactRef<"model-network-dispatch">;
}> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
  } catch {
    return undefined;
  }
  const schemaVersion = ownValue(input, "schemaVersion");
  const status = ownValue(input, "status");
  if (schemaVersion !== 1 || !isProductFunctionRunOpenStatusV1(status)) return undefined;
  const keys = Reflect.ownKeys(input).filter((key) => key !== "frames");
  if (keys.length === 2) {
    return Object.freeze({ schemaVersion: 1 as const, status });
  }
  if (keys.length !== 3) return undefined;
  const dispatchReceiptRef = copyRef(ownValue(input, "dispatchReceiptRef"), "model-network-dispatch");
  if (!dispatchReceiptRef) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    status,
    dispatchReceiptRef,
  });
}

export function createProductFunctionRun(input: unknown): ProductFunctionRunPort {
  const factory = readClosed(input, FACTORY_KEYS);
  if (!factory) {
    throw Object.freeze({ code: "FUNCTION_NOT_EXECUTABLE" });
  }
  const operation = factory.get("operation");
  const modelNetwork = factory.get("modelNetwork");
  if (!isHostPort(modelNetwork)) {
    throw Object.freeze({ code: "FUNCTION_NOT_EXECUTABLE" });
  }
  const read = createProductFunctionRunPreparedAttemptRead(Object.freeze({ operation }));

  return Object.freeze({
    async run(raw: unknown): Promise<ProductFunctionRunResultV1> {
      const root = readClosed(raw, RUN_KEYS);
      if (!root || root.get("schemaVersion") !== 1) return invalid();
      const operationRef = copyRef(root.get("operationRef"), "operation");
      const execute = readExecute(root.get("execute"));
      if (!operationRef || !execute) return invalid();
      if (execute.get("schemaVersion") !== 1) return invalid();
      const attemptRef = copyRef(execute.get("attemptRef"), "attempt");
      const connectTimeoutMs = execute.get("connectTimeoutMs");
      const idleTimeoutMs = execute.get("idleTimeoutMs");
      const totalTimeoutMs = execute.get("totalTimeoutMs");
      if (
        !attemptRef
        || !isTimeout(connectTimeoutMs)
        || !isTimeout(idleTimeoutMs)
        || !isTimeout(totalTimeoutMs)
        || !isDigest(execute.get("networkRequestDigest"))
        || !isDigest(execute.get("guardDigest"))
        || !isDigest(execute.get("receiptDigest"))
        || !isDigest(execute.get("dispatchFingerprint"))
        || !isDigest(execute.get("targetFingerprint"))
        || !isDigest(execute.get("requestBodyDigest"))
      ) {
        return invalid();
      }
      const projected = await read.project(Object.freeze({ operationRef }));
      if (projected.status !== "ok") return projected;
      const intent = projected.value.executeIntent;
      if (
        !sameRef(intent.attemptRef, attemptRef)
        || intent.connectTimeoutMs !== connectTimeoutMs
        || intent.idleTimeoutMs !== idleTimeoutMs
        || intent.totalTimeoutMs !== totalTimeoutMs
      ) {
        return invalid();
      }
      try {
        const open = copyOpen(await modelNetwork.execute(root.get("execute")));
        if (!open) return mapCode("RECONCILIATION_REQUIRED");
        return Object.freeze({
          status: "ok" as const,
          value: Object.freeze({
            operationRef: projected.value.operationRef,
            attemptRef: projected.value.attemptRef,
            executeIntent: intent,
            open,
          }),
        });
      } catch (error) {
        return mapThrown(error);
      }
    },
  });
}
