import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import { verifyCompiledProductFunctionPreparationBindingV1 } from "../domain/prepare-binding-compile.js";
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
const READY_OUTCOME_KEYS = Object.freeze([
  "outcome",
  "stage",
  "facts",
  "operationRef",
  "attemptRef",
  "binding",
] as const);
const READY_OUTCOME_OPTIONAL_KEYS = Object.freeze(["run"] as const);
const BINDING_KEYS = Object.freeze([
  "bindingDigest",
  "preparedFingerprint",
  "object",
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

function mapInspectThrown(error: unknown): ProductFunctionPrepareOutcomeResultV1 {
  try {
    if (typeof error === "object" && error !== null) {
      const descriptor = Object.getOwnPropertyDescriptor(error, "code");
      if (descriptor?.value === "FUNCTION_PREPARE_INPUT_INVALID") {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
    }
  } catch {
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  }
  return mapThrown(error);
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
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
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

function readClosedOptional(
  input: unknown,
  required: readonly string[],
  optional: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>([...required, ...optional]);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return undefined;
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

function decodeExpectedRef<K extends string>(
  input: unknown,
  expectedKind: K,
): Readonly<{ readonly kind: K; readonly id: string; readonly revision: number }> | undefined {
  const decoded = decodeExactRefV1(input, expectedKind);
  return decoded.status === "ok" ? decoded.value : undefined;
}

function isPreparedStage(value: unknown): boolean {
  return typeof value === "string" && (PREPARED_STAGES as readonly string[]).includes(value);
}

function ownValue(input: object, key: string): unknown {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true
    ) {
      return undefined;
    }
    return descriptor.value;
  } catch {
    return undefined;
  }
}

function projectHandle(inspected: object): ProductFunctionPrepareOutcomeResultV1 {
  const ready = readClosedOptional(inspected, READY_OUTCOME_KEYS, READY_OUTCOME_OPTIONAL_KEYS);
  if (!ready || ready.get("outcome") !== "resume" || ready.get("stage") !== "ready") {
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  }
  const binding = readClosedOptional(ready.get("binding"), BINDING_KEYS, Object.freeze([]));
  if (!binding) {
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  }
  const verifiedBinding = verifyCompiledProductFunctionPreparationBindingV1(binding.get("object"));
  if (verifiedBinding.status !== "ok") {
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  }
  const object = verifiedBinding.value;
  const operationRef = decodeExpectedRef(ready.get("operationRef"), "operation");
  const attemptRef = decodeExpectedRef(ready.get("attemptRef"), "attempt");
  if (operationRef === undefined || attemptRef === undefined) {
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  }
  const claimedBindingDigest = object.bindingDigest;
  const claimedPrepared = object.preparedFingerprint;
  const inspectBindingDigest = binding.get("bindingDigest");
  const inspectPrepared = binding.get("preparedFingerprint");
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
  const functionRef = decodeExpectedRef(object.functionRef, "product-function");
  const functionBundleRef = decodeExpectedRef(object.functionBundleRef, "frozen-resource-bundle");
  const inputContractRef = decodeExpectedRef(object.inputContractRef, "contract");
  const outputContractRef = decodeExpectedRef(object.outputContractRef, "contract");
  const contractBundleRef = decodeExpectedRef(object.contractBundleRef, "frozen-resource-bundle");
  if (
    functionRef === undefined ||
    functionBundleRef === undefined ||
    inputContractRef === undefined ||
    outputContractRef === undefined ||
    contractBundleRef === undefined
  ) {
    return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
  }
  const inputResource = object.inputResource;
  const nestedOperation = decodeExpectedRef(inputResource.operationRef, "operation");
  const nestedAttempt = decodeExpectedRef(inputResource.attemptRef, "attempt");
  const sessionRef = decodeExpectedRef(inputResource.sessionRef, "session");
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
  const preparedFingerprint = object.preparedFingerprint;
  const operationDeadlineDigest = object.operationDeadlineDigest;
  const functionFingerprint = object.functionFingerprint;
  const inputContractFingerprint = object.inputContractFingerprint;
  const outputContractFingerprint = object.outputContractFingerprint;
  const functionBundleReceiptDigest = object.functionBundleReceiptDigest;
  const contractBundleReceiptDigest = object.contractBundleReceiptDigest;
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
  const requiredHandle: Omit<PreparedProductFunctionRunV1, "outputSemanticValidator"> = Object.freeze({
    schemaVersion: object.schemaVersion,
    operationRef,
    attemptRef,
    sessionRef,
    functionRef,
    functionFingerprint,
    functionBundleRef,
    functionBundleReceiptDigest,
    inputContractRef,
    inputContractFingerprint,
    outputContractRef,
    outputContractFingerprint,
    contractBundleRef,
    contractBundleReceiptDigest,
    inputResource,
    inputValidationReceipt: object.inputValidationReceipt,
    modelResolution: object.modelResolution,
    promptBuilder: object.promptBuilder,
    operationDeadlineDigest,
    preparedFingerprint,
  });
  const value: PreparedProductFunctionRunV1 =
    Object.prototype.hasOwnProperty.call(object, "outputSemanticValidator") &&
      object.outputSemanticValidator !== undefined
    ? Object.freeze({
        ...requiredHandle,
        outputSemanticValidator: object.outputSemanticValidator,
      })
    : requiredHandle;
  return Object.freeze({ status: "ok" as const, value });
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
      return mapInspectThrown(error);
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
