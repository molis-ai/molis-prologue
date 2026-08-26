import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { PrepareInspectDependencyPort } from "../ports/prepare-dependencies.js";
import type { RunFenceDependencyPort } from "../ports/run-function-dependencies.js";

export type ProductFunctionRunFenceResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunFenceValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface ProductFunctionRunFenceValueV1 {
  readonly schemaVersion: 1;
  readonly stage: "builder_invocation_fenced";
  readonly operationRef: ExactRefV1;
  readonly attemptRef: ExactRefV1;
  readonly invocationFingerprint: string;
}

export interface ProductFunctionRunFencePort {
  fence(input: unknown): Promise<ProductFunctionRunFenceResultV1>;
}

type ExactRefV1 = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

const FACTORY_KEYS = Object.freeze(["operation"] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "expectedStage",
  "fact",
  "stageIdempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "owner",
  "callback",
  "builder",
  "Date",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function invalidInput(): ProductFunctionRunFenceResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunFenceResultV1 {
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

function readRef<K extends string>(input: unknown, kind: K): ExactRefV1 | undefined {
  const decoded = decodeExactRefV1(input, kind);
  return decoded.status === "ok" ? decoded.value : undefined;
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

export function createProductFunctionRunFence<
  DependencyResult1 = unknown,
  DependencyResult2 = unknown,
>(input: Readonly<{
  readonly operation: RunFenceDependencyPort<DependencyResult1>
    & PrepareInspectDependencyPort<DependencyResult2>;
}>): ProductFunctionRunFencePort;
export function createProductFunctionRunFence(input: unknown): ProductFunctionRunFencePort;
export function createProductFunctionRunFence(input: unknown): ProductFunctionRunFencePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const fenceHost = ownMethod(operation, "fenceProductFunctionBuilderInvocation");
  if (!factory || typeof operation !== "object" || operation === null || !fenceHost) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));

  const fence = async (raw: unknown): Promise<ProductFunctionRunFenceResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    if (root.get("expectedStage") !== "run_reserved") return invalidInput();
    let fenced: unknown;
    try {
      fenced = await fenceHost.call(operation, Object.freeze({
        operationRef: root.get("operationRef"),
        expectedStage: "run_reserved",
        fact: root.get("fact"),
        stageIdempotencyKey: root.get("stageIdempotencyKey"),
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof fenced !== "object" || fenced === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const operationRef = readRef(ownValue(fenced, "committedOperationRef"), "operation");
    const attemptRef = readRef(ownValue(fenced, "changedAttemptRef"), "attempt");
    if (operationRef === undefined || attemptRef === undefined) {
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
      const invocationFingerprint = ownValue(run, "invocationFingerprint");
      if (
        ownValue(run, "stage") !== "builder_invocation_fenced" ||
        typeof invocationFingerprint !== "string" ||
        !DIGEST_PATTERN.test(invocationFingerprint)
      ) {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          schemaVersion: 1 as const,
          stage: "builder_invocation_fenced" as const,
          operationRef,
          attemptRef,
          invocationFingerprint,
        }),
      });
    } catch (error) {
      return mapThrown(error);
    }
  };

  return Object.freeze({ fence });
}
