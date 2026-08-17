import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";

export type ProductFunctionPrepareOutcomeResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: PreparedProductFunctionRunV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface PreparedProductFunctionRunV1 {
  readonly schemaVersion: 1;
  readonly operationRef: ExactRefV1;
  readonly attemptRef: ExactRefV1;
  readonly sessionRef: ExactRefV1;
  readonly functionRef: ExactRefV1;
  readonly functionFingerprint: string;
  readonly functionBundleRef: ExactRefV1;
  readonly functionBundleReceiptDigest: string;
  readonly inputContractRef: ExactRefV1;
  readonly inputContractFingerprint: string;
  readonly outputContractRef: ExactRefV1;
  readonly outputContractFingerprint: string;
  readonly contractBundleRef: ExactRefV1;
  readonly contractBundleReceiptDigest: string;
  readonly inputResource: unknown;
  readonly inputValidationReceipt: unknown;
  readonly modelResolution: unknown;
  readonly promptBuilder: unknown;
  readonly outputSemanticValidator?: unknown;
  readonly operationDeadlineDigest: string;
  readonly preparedFingerprint: string;
}

export interface ProductFunctionPrepareOutcomePort {
  project(input: unknown): Promise<ProductFunctionPrepareOutcomeResultV1>;
}

type ExactRefV1 = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

const FACTORY_KEYS = Object.freeze(["operation"] as const);
const INPUT_KEYS = Object.freeze(["operationRef"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "owner",
  "callback",
  "Date",
  "bindingDigest",
  "preparedFingerprint",
] as const);
const HANDLE_FROM_OBJECT = Object.freeze([
  "schemaVersion",
  "functionRef",
  "functionFingerprint",
  "functionBundleRef",
  "functionBundleReceiptDigest",
  "inputContractRef",
  "inputContractFingerprint",
  "outputContractRef",
  "outputContractFingerprint",
  "contractBundleRef",
  "contractBundleReceiptDigest",
  "inputResource",
  "inputValidationReceipt",
  "modelResolution",
  "promptBuilder",
  "operationDeadlineDigest",
  "preparedFingerprint",
] as const);
const PREPARED_STAGES = Object.freeze([
  "operation_prepared",
  "function_frozen",
  "contracts_frozen",
  "input_persisted",
  "model_resolved",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function invalidInput(): ProductFunctionPrepareOutcomeResultV1 {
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

function mapThrown(error: unknown): ProductFunctionPrepareOutcomeResultV1 {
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

function readRef(input: unknown): ExactRefV1 | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const kind = Object.getOwnPropertyDescriptor(input, "kind");
    const id = Object.getOwnPropertyDescriptor(input, "id");
    const revision = Object.getOwnPropertyDescriptor(input, "revision");
    if (
      kind === undefined ||
      id === undefined ||
      revision === undefined ||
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
    });
  } catch {
    return undefined;
  }
}

function isPreparedStage(value: unknown): boolean {
  return typeof value === "string" && (PREPARED_STAGES as readonly string[]).includes(value);
}

function ownValue(input: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  if (descriptor === undefined || !isDataDescriptor(descriptor)) return undefined;
  return descriptor.value;
}

function projectHandle(inspected: object): ProductFunctionPrepareOutcomeResultV1 {
  const binding = ownValue(inspected, "binding");
  if (typeof binding !== "object" || binding === null) {
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  }
  const object = ownValue(binding, "object");
  if (typeof object !== "object" || object === null) {
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  }
  const operationRef = readRef(ownValue(inspected, "operationRef"));
  const attemptRef = readRef(ownValue(inspected, "attemptRef"));
  if (operationRef === undefined || attemptRef === undefined) {
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  }
  if (ownValue(object, "schemaVersion") !== 1) {
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  }
  if (ownValue(object, "bindingKind") !== "product_function_v1") {
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  }
  const claimedBindingDigest = ownValue(object, "bindingDigest");
  const claimedPrepared = ownValue(object, "preparedFingerprint");
  const inspectBindingDigest = ownValue(binding, "bindingDigest");
  const inspectPrepared = ownValue(binding, "preparedFingerprint");
  if (
    typeof claimedBindingDigest !== "string" ||
    typeof claimedPrepared !== "string" ||
    !DIGEST_PATTERN.test(claimedBindingDigest) ||
    !DIGEST_PATTERN.test(claimedPrepared) ||
    claimedBindingDigest !== inspectBindingDigest ||
    claimedPrepared !== inspectPrepared
  ) {
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  }
  const handle: Record<string, unknown> = {
    schemaVersion: 1,
    operationRef,
    attemptRef,
  };
  for (const key of HANDLE_FROM_OBJECT) {
    if (key === "schemaVersion") continue;
    if (!Object.prototype.hasOwnProperty.call(object, key)) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    handle[key] = ownValue(object, key);
  }
  const inputResource = handle.inputResource;
  if (typeof inputResource !== "object" || inputResource === null) {
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  }
  const nestedOperation = readRef(ownValue(inputResource, "operationRef"));
  const nestedAttempt = readRef(ownValue(inputResource, "attemptRef"));
  const sessionRef = readRef(ownValue(inputResource, "sessionRef"));
  if (
    nestedOperation === undefined ||
    nestedAttempt === undefined ||
    sessionRef === undefined ||
    nestedOperation.kind !== "operation" ||
    nestedAttempt.kind !== "attempt" ||
    sessionRef.kind !== "session" ||
    nestedOperation.id !== operationRef.id ||
    nestedAttempt.id !== attemptRef.id
  ) {
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  }
  handle.sessionRef = sessionRef;
  if (Object.prototype.hasOwnProperty.call(object, "outputSemanticValidator")) {
    handle.outputSemanticValidator = ownValue(object, "outputSemanticValidator");
  }
  const preparedFingerprint = handle.preparedFingerprint;
  const operationDeadlineDigest = handle.operationDeadlineDigest;
  const functionFingerprint = handle.functionFingerprint;
  const inputContractFingerprint = handle.inputContractFingerprint;
  const outputContractFingerprint = handle.outputContractFingerprint;
  const functionBundleReceiptDigest = handle.functionBundleReceiptDigest;
  const contractBundleReceiptDigest = handle.contractBundleReceiptDigest;
  if (
    typeof preparedFingerprint !== "string" ||
    typeof operationDeadlineDigest !== "string" ||
    typeof functionFingerprint !== "string" ||
    typeof inputContractFingerprint !== "string" ||
    typeof outputContractFingerprint !== "string" ||
    typeof functionBundleReceiptDigest !== "string" ||
    typeof contractBundleReceiptDigest !== "string" ||
    !DIGEST_PATTERN.test(preparedFingerprint) ||
    !DIGEST_PATTERN.test(operationDeadlineDigest) ||
    !DIGEST_PATTERN.test(functionFingerprint) ||
    !DIGEST_PATTERN.test(inputContractFingerprint) ||
    !DIGEST_PATTERN.test(outputContractFingerprint) ||
    !DIGEST_PATTERN.test(functionBundleReceiptDigest) ||
    !DIGEST_PATTERN.test(contractBundleReceiptDigest)
  ) {
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze(handle) as PreparedProductFunctionRunV1,
  });
}

export function createProductFunctionPrepareOutcome(input: unknown): ProductFunctionPrepareOutcomePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  if (!factory || typeof operation !== "object" || operation === null) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));

  const project = async (raw: unknown): Promise<ProductFunctionPrepareOutcomeResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    let inspected: unknown;
    try {
      inspected = await inspect.inspectPreparation(Object.freeze({
        operationRef: root.get("operationRef"),
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof inspected !== "object" || inspected === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const outcome = ownValue(inspected, "outcome");
    if (outcome === "failed" || outcome === "cancelled") {
      const errorCode = ownValue(inspected, "errorCode");
      return mapThrown(Object.freeze({
        code: typeof errorCode === "string" ? errorCode : "RECONCILIATION_REQUIRED",
      }));
    }
    if (outcome !== "resume") {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const stage = ownValue(inspected, "stage");
    if (stage === "ready") {
      return projectHandle(inspected);
    }
    if (!isPreparedStage(stage)) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  };
  return Object.freeze({ project });
}
