import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import type { ExactRef } from "../../../kernel/identity.js";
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
import type { PrepareInspectDependencyPort } from "../ports/prepare-dependencies.js";
import type { RunModelNetworkExecuteDependencyPort } from "../ports/run-function-dependencies.js";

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

type ProductFunctionRunExecuteSnapshotV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly attemptRef: ExactRef<"attempt">;
  readonly ref: ExactRef<"model-network-preparation">;
  readonly networkRequestDigest: `sha256:${string}`;
  readonly guardDigest: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
  readonly dispatchFingerprint: `sha256:${string}`;
  readonly useTokenRef: string;
  readonly credentialRef: ExactRef<"credential">;
  readonly sandboxLeaseRef: ExactRef<"sandbox-lease">;
  readonly policyReceiptRef: ExactRef<"policy-receipt">;
  readonly effectRef: ExactRef<"effect">;
  readonly dispatchFenceRef: ExactRef<"dispatch-fence">;
  readonly targetFingerprint: `sha256:${string}`;
  readonly connectTimeoutMs: number;
  readonly idleTimeoutMs: number;
  readonly totalTimeoutMs: number;
  readonly requestBodyDigest: `sha256:${string}`;
  readonly body: string;
}>;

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

function isTimeout(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number"
    && Number.isInteger(value)
    && Number.isSafeInteger(value)
    && !Object.is(value, -0)
    && value >= minimum
    && value <= maximum
  );
}

function isSafeIdentifier(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const bytes = new TextEncoder().encode(value);
  if (bytes.byteLength < 1 || bytes.byteLength > 256) return false;
  const first = bytes[0];
  if (
    first === undefined
    || !(
      (first >= 65 && first <= 90)
      || (first >= 97 && first <= 122)
      || (first >= 48 && first <= 57)
    )
  ) {
    return false;
  }
  return bytes.every((byte, index) => {
    if (
      (byte >= 65 && byte <= 90)
      || (byte >= 97 && byte <= 122)
      || (byte >= 48 && byte <= 57)
    ) {
      return true;
    }
    return (
      index > 0
      && (
        byte === 46
        || byte === 95
        || byte === 58
        || byte === 64
        || byte === 45
      )
    );
  });
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const decoded = decodeExactRefV1(input, kind);
  return decoded.status === "ok" ? decoded.value : undefined;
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

function readExecuteSnapshot(input: unknown): ProductFunctionRunExecuteSnapshotV1 | undefined {
  const execute = readClosed(input, PRODUCT_FUNCTION_RUN_EXECUTE_KEYS);
  if (!execute || execute.get("schemaVersion") !== 1) return undefined;
  const attemptRef = copyRef(execute.get("attemptRef"), "attempt");
  const ref = copyRef(execute.get("ref"), "model-network-preparation");
  const networkRequestDigest = execute.get("networkRequestDigest");
  const guardDigest = execute.get("guardDigest");
  const receiptDigest = execute.get("receiptDigest");
  const dispatchFingerprint = execute.get("dispatchFingerprint");
  const useTokenRef = execute.get("useTokenRef");
  const credentialRef = copyRef(execute.get("credentialRef"), "credential");
  const sandboxLeaseRef = copyRef(execute.get("sandboxLeaseRef"), "sandbox-lease");
  const policyReceiptRef = copyRef(execute.get("policyReceiptRef"), "policy-receipt");
  const effectRef = copyRef(execute.get("effectRef"), "effect");
  const dispatchFenceRef = copyRef(execute.get("dispatchFenceRef"), "dispatch-fence");
  const targetFingerprint = execute.get("targetFingerprint");
  const connectTimeoutMs = execute.get("connectTimeoutMs");
  const idleTimeoutMs = execute.get("idleTimeoutMs");
  const totalTimeoutMs = execute.get("totalTimeoutMs");
  const requestBodyDigest = execute.get("requestBodyDigest");
  const body = execute.get("body");
  if (
    !attemptRef
    || !ref
    || ref.revision !== 1
    || !ref.id.startsWith("mnprep:")
    || !isDigest(networkRequestDigest)
    || !isDigest(guardDigest)
    || !isDigest(receiptDigest)
    || !isDigest(dispatchFingerprint)
    || !isSafeIdentifier(useTokenRef)
    || !credentialRef
    || !sandboxLeaseRef
    || !policyReceiptRef
    || !effectRef
    || !dispatchFenceRef
    || !isDigest(targetFingerprint)
    || !isTimeout(connectTimeoutMs, 100, 120000)
    || !isTimeout(idleTimeoutMs, 100, 300000)
    || !isTimeout(totalTimeoutMs, 100, 1800000)
    || connectTimeoutMs > totalTimeoutMs
    || idleTimeoutMs > totalTimeoutMs
    || !isDigest(requestBodyDigest)
    || typeof body !== "string"
    || body.length < 1
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    attemptRef,
    ref,
    networkRequestDigest,
    guardDigest,
    receiptDigest,
    dispatchFingerprint,
    useTokenRef,
    credentialRef,
    sandboxLeaseRef,
    policyReceiptRef,
    effectRef,
    dispatchFenceRef,
    targetFingerprint,
    connectTimeoutMs,
    idleTimeoutMs,
    totalTimeoutMs,
    requestBodyDigest,
    body,
  });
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

export function createProductFunctionRun<
  DependencyResult1 = unknown,
  DependencyResult2 = unknown,
>(input: Readonly<{
  readonly operation: PrepareInspectDependencyPort<DependencyResult1>;
  readonly modelNetwork: RunModelNetworkExecuteDependencyPort<DependencyResult2>;
}>): ProductFunctionRunPort;
export function createProductFunctionRun(input: unknown): ProductFunctionRunPort;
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
      const executeSnapshot = readExecuteSnapshot(root.get("execute"));
      if (!operationRef || !executeSnapshot) return invalid();
      const projected = await read.project(Object.freeze({ operationRef }));
      if (projected.status !== "ok") return projected;
      const projectedOperationRef = copyRef(projected.value.operationRef, "operation");
      const projectedAttemptRef = copyRef(projected.value.attemptRef, "attempt");
      const intentOperationRef = copyRef(projected.value.executeIntent.operationRef, "operation");
      const intentAttemptRef = copyRef(projected.value.executeIntent.attemptRef, "attempt");
      if (
        !projectedOperationRef ||
        !projectedAttemptRef ||
        !intentOperationRef ||
        !intentAttemptRef
      ) {
        return mapCode("RECONCILIATION_REQUIRED");
      }
      const intent = projected.value.executeIntent;
      if (
        !sameRef(intent.attemptRef, executeSnapshot.attemptRef)
        || intent.connectTimeoutMs !== executeSnapshot.connectTimeoutMs
        || intent.idleTimeoutMs !== executeSnapshot.idleTimeoutMs
        || intent.totalTimeoutMs !== executeSnapshot.totalTimeoutMs
      ) {
        return invalid();
      }
      try {
        const open = copyOpen(await modelNetwork.execute.call(modelNetwork, executeSnapshot));
        if (!open) return mapCode("RECONCILIATION_REQUIRED");
        return Object.freeze({
          status: "ok" as const,
          value: Object.freeze({
            operationRef: projectedOperationRef,
            attemptRef: projectedAttemptRef,
            executeIntent: Object.freeze({
              phase: "execute" as const,
              operationRef: intentOperationRef,
              attemptRef: intentAttemptRef,
              connectTimeoutMs: intent.connectTimeoutMs,
              idleTimeoutMs: intent.idleTimeoutMs,
              totalTimeoutMs: intent.totalTimeoutMs,
            }),
            open,
          }),
        });
      } catch (error) {
        return mapThrown(error);
      }
    },
  });
}
