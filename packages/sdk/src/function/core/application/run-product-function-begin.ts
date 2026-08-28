import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { PrepareInspectDependencyPort } from "../ports/prepare-dependencies.js";
import type {
  RunBeginDependencyPort,
  RunReleaseDependencyPort,
} from "../ports/run-function-dependencies.js";

export type ProductFunctionRunBeginOutcomeV1 = "execute" | "resume" | "join_running";

export type ProductFunctionRunBeginErrorV1 =
  | ProductFunctionPrepareSourceErrorValueV1
  | Readonly<{
      readonly code: "FUNCTION_RUN_ALREADY_BOUND";
      readonly retry: "never";
      readonly recovery: "refresh_ref";
    }>;

export type ProductFunctionRunBeginResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunBeginValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionRunBeginErrorV1;
    }>;

export type ProductFunctionRunReleaseResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: Readonly<{ readonly released: true }>;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionRunBeginErrorV1;
    }>;

type ProductFunctionRunBeginErrorResultV1 = Readonly<{
  readonly status: "error";
  readonly error: ProductFunctionRunBeginErrorV1;
}>;

export interface ProductFunctionRunBeginValueV1 {
  readonly schemaVersion: 1;
  readonly runOutcome: ProductFunctionRunBeginOutcomeV1;
  readonly stage: "run_reserved";
  readonly operationRef: ExactRefV1;
  readonly attemptRef: ExactRefV1;
}

export interface ProductFunctionRunBeginPort {
  begin(input: unknown): Promise<ProductFunctionRunBeginResultV1>;
  release(input: unknown): Promise<ProductFunctionRunReleaseResultV1>;
}

type ExactRefV1 = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

const FACTORY_KEYS = Object.freeze(["operation"] as const);
const BEGIN_KEYS = Object.freeze([
  "schemaVersion",
  "operationRef",
  "commandFingerprint",
  "idempotencyKey",
] as const);
const RELEASE_KEYS = Object.freeze(["operationRef"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "owner",
  "callback",
  "Date",
  "attemptRef",
  "binding",
] as const);
const RUN_OUTCOMES = Object.freeze(["execute", "resume", "join_running"] as const);

function invalidInput(): ProductFunctionRunBeginErrorResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunBeginErrorResultV1 {
  if (typeof error === "object" && error !== null) {
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    if (descriptor !== undefined && descriptor.value === "FUNCTION_RUN_ALREADY_BOUND") {
      return Object.freeze({
        status: "error" as const,
        error: Object.freeze({
          code: "FUNCTION_RUN_ALREADY_BOUND" as const,
          retry: "never" as const,
          recovery: "refresh_ref" as const,
        }),
      });
    }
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

function isRunOutcome(value: unknown): value is ProductFunctionRunBeginOutcomeV1 {
  return typeof value === "string" && (RUN_OUTCOMES as readonly string[]).includes(value);
}

export function createProductFunctionRunBegin<
  DependencyResult1 = unknown,
  DependencyResult2 = unknown,
  DependencyResult3 = unknown,
>(input: Readonly<{
  readonly operation: RunBeginDependencyPort<DependencyResult1>
    & RunReleaseDependencyPort<DependencyResult2>
    & PrepareInspectDependencyPort<DependencyResult3>;
}>): ProductFunctionRunBeginPort;
export function createProductFunctionRunBegin(input: unknown): ProductFunctionRunBeginPort;
export function createProductFunctionRunBegin(input: unknown): ProductFunctionRunBeginPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const beginHost = ownMethod(operation, "beginProductFunctionRun");
  const releaseHost = ownMethod(operation, "releaseProductFunctionRunLease");
  if (!factory || typeof operation !== "object" || operation === null || !beginHost || !releaseHost) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));

  const begin = async (raw: unknown): Promise<ProductFunctionRunBeginResultV1> => {
    const root = readClosed(raw, BEGIN_KEYS);
    if (!root) return invalidInput();
    if (root.get("schemaVersion") !== 1) return invalidInput();
    let begun: unknown;
    try {
      begun = await beginHost.call(operation, Object.freeze({
        schemaVersion: 1,
        operationRef: root.get("operationRef"),
        commandFingerprint: root.get("commandFingerprint"),
        idempotencyKey: root.get("idempotencyKey"),
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof begun !== "object" || begun === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const runOutcome = ownValue(begun, "runOutcome");
    const operationRef = readRef(ownValue(begun, "committedOperationRef"), "operation");
    const attemptRef = readRef(ownValue(begun, "changedAttemptRef"), "attempt");
    if (!isRunOutcome(runOutcome) || operationRef === undefined || attemptRef === undefined) {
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
      if (typeof run !== "object" || run === null || ownValue(run, "stage") !== "run_reserved") {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
    } catch (error) {
      return mapThrown(error);
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        runOutcome,
        stage: "run_reserved" as const,
        operationRef,
        attemptRef,
      }),
    });
  };

  const release = async (raw: unknown): Promise<ProductFunctionRunReleaseResultV1> => {
    const root = readClosed(raw, RELEASE_KEYS);
    if (!root) return invalidInput();
    try {
      await releaseHost.call(operation, Object.freeze({
        operationRef: root.get("operationRef"),
      }));
    } catch (error) {
      return mapThrown(error);
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        released: true as const,
      }),
    });
  };

  return Object.freeze({ begin, release });
}
