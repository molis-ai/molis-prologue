import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createProductFunctionPrepareRecordStage } from "./prepare-record-stage.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { assembleProductFunctionPreparationBindingDigestV1 } from "../domain/prepare-binding-assemble.js";
import { compileProductFunctionPreparationBindingV1 } from "../domain/prepare-binding-compile.js";
import { createProductFunctionPrepareFunctionFreeze } from "./prepare-function-freeze.js";
import { createProductFunctionPrepareContractFreeze } from "./prepare-contract-freeze.js";
import { createProductFunctionPrepareInputWrite } from "./prepare-input-write.js";
import { createProductFunctionPrepareModelResolve } from "./prepare-model-resolve.js";
import { createProductFunctionPrepareFunctionRecover } from "./prepare-function-recover.js";
import { createProductFunctionPrepareContractRecover } from "./prepare-contract-recover.js";
import { createProductFunctionPrepareInputRecover } from "./prepare-input-recover.js";
import { createProductFunctionPrepareFail } from "./prepare-fail.js";
import { createProductFunctionPrepareDeadlineCheck } from "./prepare-deadline-check.js";
import { digestProductFunctionPrepareFailureV1 } from "../domain/prepare-failure.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";

export type ProductFunctionPrepareBindPersistResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: unknown;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface ProductFunctionPrepareBindPersistPort {
  persist(input: unknown): Promise<ProductFunctionPrepareBindPersistResultV1>;
}

type PreparedStage =
  | "operation_prepared"
  | "function_frozen"
  | "contracts_frozen"
  | "input_persisted"
  | "model_resolved";

const FACTORY_KEYS = Object.freeze([
  "operation",
  "functionFreeze",
  "contractFreeze",
  "inputResourceWrite",
  "inputResourceRecover",
  "modelResolve",
  "capabilityContextDigest",
] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "sessionRef",
  "functionRef",
  "functionFingerprint",
  "inputContractRef",
  "inputContractFingerprint",
  "outputContractRef",
  "outputContractFingerprint",
  "resourceId",
  "sourceHex",
  "canonicalJsonUtf8Bytes",
  "valueFingerprint",
  "selection",
  "requiredCapabilities",
  "operationTotalMs",
  "prepareCommandFingerprint",
  "preparedInputResourceReceiptCanonicalBytes",
  "inputValidationReceiptDigest",
  "promptBuilderDescriptorCanonicalBytes",
  "operationDeadlineDigest",
  "inputResource",
  "inputValidationReceipt",
  "promptBuilder",
  "modelResolution",
] as const);
const FORBIDDEN = Object.freeze([
  "signal",
  "capabilityContextDigest",
  "modelOverride",
  "execute",
  "owner",
  "callback",
  "Date",
  "bindingDigest",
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
const FAIL_AFTER_BEGIN = Object.freeze([
  "FUNCTION_REVISION_UNAVAILABLE",
  "FUNCTION_NOT_EXECUTABLE",
  "MODEL_RESOLUTION_FAILED",
  "FUNCTION_TIMEOUT",
  "FUNCTION_CANCELLED",
  "FUNCTION_PREPARE_UNAVAILABLE",
] as const);

const MIN_TOTAL_MS = 1;
const MAX_TOTAL_MS = 900000;

function invalidInput(): ProductFunctionPrepareBindPersistResultV1 {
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

function mapThrown(error: unknown): ProductFunctionPrepareBindPersistResultV1 {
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

function reconcile(): never {
  throw Object.freeze({
    code: "RECONCILIATION_REQUIRED" as const,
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isTotalMs(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= MIN_TOTAL_MS &&
    value <= MAX_TOTAL_MS;
}

function isBytes(value: unknown): value is Uint8Array {
  return Object.prototype.toString.call(value) === "[object Uint8Array]";
}

function decodeExpectedRef<K extends string>(
  input: unknown,
  expectedKind: K,
): Readonly<{ readonly kind: K; readonly id: string; readonly revision: number }> | undefined {
  const decoded = decodeExactRefV1(input, expectedKind);
  return decoded.status === "ok" ? decoded.value : undefined;
}

function isPreparedStage(value: unknown): value is PreparedStage {
  return typeof value === "string" && (PREPARED_STAGES as readonly string[]).includes(value);
}

function readStageFact(
  input: unknown,
  kind: "function_bundle" | "contract_bundle" | "input_resource" | "model_resolution",
): Readonly<{
  readonly kind: typeof kind;
  readonly ref: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>;
  readonly receiptDigest: `sha256:${string}`;
}> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const factKind = Object.getOwnPropertyDescriptor(input, "kind");
    const receiptDigest = Object.getOwnPropertyDescriptor(input, "receiptDigest");
    const expectedRefKind = kind === "input_resource"
      ? "result-resource"
      : kind === "model_resolution"
        ? "model-resolution-receipt"
        : "frozen-resource-bundle";
    const ref = decodeExpectedRef(
      Object.getOwnPropertyDescriptor(input, "ref")?.value,
      expectedRefKind,
    );
    if (
      factKind === undefined ||
      factKind.value !== kind ||
      ref === undefined ||
      !isDigest(receiptDigest?.value)
    ) {
      return undefined;
    }
    return Object.freeze({
      kind,
      ref,
      receiptDigest: receiptDigest.value,
    });
  } catch {
    return undefined;
  }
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

export function createProductFunctionPrepareBindPersist(input: unknown): ProductFunctionPrepareBindPersistPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const functionFreeze = factory?.get("functionFreeze");
  const contractFreeze = factory?.get("contractFreeze");
  const inputResourceWrite = factory?.get("inputResourceWrite");
  const inputResourceRecover = factory?.get("inputResourceRecover");
  const modelResolve = factory?.get("modelResolve");
  const capabilityContextDigest = factory?.get("capabilityContextDigest");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof functionFreeze !== "object" ||
    functionFreeze === null ||
    typeof contractFreeze !== "object" ||
    contractFreeze === null ||
    typeof inputResourceWrite !== "object" ||
    inputResourceWrite === null ||
    typeof inputResourceRecover !== "object" ||
    inputResourceRecover === null ||
    typeof modelResolve !== "object" ||
    modelResolve === null ||
    !isDigest(capabilityContextDigest)
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const recordStage = createProductFunctionPrepareRecordStage(Object.freeze({
    operationRecordStage: operation,
  }));
  const finalizeObject = ownMethod(operation, "finalizeProductFunctionPreparationBindingObject");
  if (!finalizeObject) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));
  const freezeFunction = createProductFunctionPrepareFunctionFreeze(Object.freeze({
    functionFreeze,
    capabilityContextDigest,
  }));
  const freezeContracts = createProductFunctionPrepareContractFreeze(Object.freeze({
    contractFreeze,
    capabilityContextDigest,
  }));
  const writeInput = createProductFunctionPrepareInputWrite(Object.freeze({
    inputResourceWrite,
  }));
  const resolveModel = createProductFunctionPrepareModelResolve(Object.freeze({
    modelResolve,
  }));
  const recoverFunction = createProductFunctionPrepareFunctionRecover(Object.freeze({
    functionFreeze,
    capabilityContextDigest,
  }));
  const recoverContracts = createProductFunctionPrepareContractRecover(Object.freeze({
    contractFreeze,
    capabilityContextDigest,
  }));
  const recoverInput = createProductFunctionPrepareInputRecover(Object.freeze({
    inputResourceRecover,
  }));
  const fail = createProductFunctionPrepareFail(Object.freeze({
    operationFail: operation,
  }));
  const deadline = createProductFunctionPrepareDeadlineCheck(Object.freeze({
    operationDeadline: operation,
  }));

  const terminate = async (
    error: unknown,
    operationRef: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>,
    attemptRef: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>,
    currentStage: PreparedStage,
  ): Promise<ProductFunctionPrepareBindPersistResultV1> => {
    const mapped = mapThrown(error);
    if (mapped.status !== "error") return mapped;
    if (!(FAIL_AFTER_BEGIN as readonly string[]).includes(mapped.error.code)) return mapped;
    const digested = digestProductFunctionPrepareFailureV1(Object.freeze({
      operationRef,
      attemptRef,
      currentStage,
      publicTerminalCode: mapped.error.code,
    }));
    if (digested.status !== "ok") {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    try {
      await fail.failPreparation(Object.freeze({
        operationRef,
        attemptRef,
        terminalFingerprint: digested.value.failureFingerprint,
        errorCode: mapped.error.code,
        idempotencyKey: "pfp:fail:orch",
      }));
    } catch {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return mapped;
  };

  const persist = async (raw: unknown): Promise<ProductFunctionPrepareBindPersistResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (
      !root ||
      !isTotalMs(root.get("operationTotalMs")) ||
      !isDigest(root.get("prepareCommandFingerprint")) ||
      !isDigest(root.get("inputValidationReceiptDigest")) ||
      !isDigest(root.get("operationDeadlineDigest")) ||
      !isBytes(root.get("preparedInputResourceReceiptCanonicalBytes")) ||
      !isBytes(root.get("promptBuilderDescriptorCanonicalBytes")) ||
      typeof root.get("inputResource") !== "object" ||
      root.get("inputResource") === null ||
      typeof root.get("inputValidationReceipt") !== "object" ||
      root.get("inputValidationReceipt") === null ||
      typeof root.get("promptBuilder") !== "object" ||
      root.get("promptBuilder") === null ||
      typeof root.get("modelResolution") !== "object" ||
      root.get("modelResolution") === null
    ) {
      return invalidInput();
    }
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
    const outcome = (inspected as { readonly outcome?: unknown }).outcome;
    if (outcome === "failed" || outcome === "cancelled") {
      const errorCode = (inspected as { readonly errorCode?: unknown }).errorCode;
      return mapThrown(Object.freeze({
        code: typeof errorCode === "string" ? errorCode : "RECONCILIATION_REQUIRED",
      }));
    }
    if (outcome !== "resume") {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const stage = (inspected as { readonly stage?: unknown }).stage;
    if (stage === "ready") {
      return Object.freeze({
        status: "ok" as const,
        value: inspected,
      });
    }
    if (!isPreparedStage(stage)) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const liveOp = decodeExpectedRef((inspected as { readonly operationRef?: unknown }).operationRef, "operation");
    const liveAttempt = decodeExpectedRef((inspected as { readonly attemptRef?: unknown }).attemptRef, "attempt");
    const facts = (inspected as { readonly facts?: unknown }).facts;
    if (liveOp === undefined || liveAttempt === undefined || !Array.isArray(facts)) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    let currentStage: PreparedStage = stage;
    let operationRef = liveOp;
    let attemptRef = liveAttempt;
    let functionBundle: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }> | undefined;
    let functionDigest: `sha256:${string}` | undefined;
    let contractBundle: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }> | undefined;
    let contractDigest: `sha256:${string}` | undefined;
    let modelResolutionRef: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }> | undefined;
    let modelResolutionDigest: `sha256:${string}` | undefined;
    let inputResourceRef: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }> | undefined;
    try {
      if (currentStage !== "operation_prepared") {
        try {
          const functionFact = readStageFact(facts[0], "function_bundle");
          if (functionFact === undefined) reconcile();
          await recoverFunction.recoverFunction(Object.freeze({
            sessionRef: root.get("sessionRef"),
            operationRef: liveOp,
            bundleRef: functionFact.ref,
            expectedReceiptDigest: functionFact.receiptDigest,
          }));
          functionBundle = functionFact.ref;
          functionDigest = functionFact.receiptDigest;
          if (currentStage !== "function_frozen") {
            const contractFact = readStageFact(facts[1], "contract_bundle");
            if (contractFact === undefined) reconcile();
            await recoverContracts.recoverContracts(Object.freeze({
              sessionRef: root.get("sessionRef"),
              operationRef: liveOp,
              bundleRef: contractFact.ref,
              expectedReceiptDigest: contractFact.receiptDigest,
            }));
            contractBundle = contractFact.ref;
            contractDigest = contractFact.receiptDigest;
          }
          if (currentStage === "input_persisted" || currentStage === "model_resolved") {
            const inputFact = readStageFact(facts[2], "input_resource");
            if (inputFact === undefined) reconcile();
            await recoverInput.recoverPreparedInputForPreparation(Object.freeze({
              sessionRef: root.get("sessionRef"),
              operationRef: liveOp,
              attemptRef: liveAttempt,
              resourceRef: inputFact.ref,
              expectedContentDigest: inputFact.receiptDigest,
            }));
            inputResourceRef = inputFact.ref;
          }
          if (currentStage === "model_resolved") {
            const modelFact = readStageFact(facts[3], "model_resolution");
            if (modelFact === undefined) reconcile();
            modelResolutionRef = modelFact.ref;
            modelResolutionDigest = modelFact.receiptDigest;
          }
        } catch {
          reconcile();
        }
      }
      const sessionRef = root.get("sessionRef");
      const operationTotalMs = root.get("operationTotalMs");
      const assertActive = async () => {
        const checked = await deadline.checkDeadline(Object.freeze({
          operationRef,
          attemptRef,
          operationTotalMs,
        }));
        if (typeof checked !== "object" || checked === null) reconcile();
        const outcome = (checked as { readonly outcome?: unknown }).outcome;
        if (outcome === "expired") {
          throw Object.freeze({ code: "FUNCTION_TIMEOUT" as const });
        }
        if (outcome !== "active") reconcile();
      };
      if (currentStage === "operation_prepared") {
        await assertActive();
        const functionReceipt = await freezeFunction.freezeFunction(Object.freeze({
          sessionRef,
          operationRef,
          functionRef: root.get("functionRef"),
          expectedFingerprint: root.get("functionFingerprint"),
          idempotencyKey: "pfp:function:orch",
        }));
        functionBundle = decodeExpectedRef((functionReceipt as { readonly bundleRef?: unknown }).bundleRef, "frozen-resource-bundle");
        const nextFunctionDigest = (functionReceipt as { readonly receiptDigest?: unknown }).receiptDigest;
        if (functionBundle === undefined || !isDigest(nextFunctionDigest)) {
          return mapThrown(Object.freeze({ code: "RESOURCE_INVALID" }));
        }
        functionDigest = nextFunctionDigest;
        const afterFunction = await recordStage.recordStage(Object.freeze({
          operationRef,
          attemptRef,
          currentStage: "operation_prepared",
          nextStage: "function_frozen",
          fact: Object.freeze({
            kind: "function_bundle",
            ref: functionBundle,
            receiptDigest: functionDigest,
          }),
          stageIdempotencyKey: "pfp:stage-function:orch",
        }));
        operationRef = decodeExpectedRef((afterFunction as { readonly committedOperationRef?: unknown }).committedOperationRef, "operation")
          ?? Object.freeze({
            kind: "operation",
            id: operationRef.id,
            revision: operationRef.revision + 1,
          });
        attemptRef = decodeExpectedRef((afterFunction as { readonly changedAttemptRef?: unknown }).changedAttemptRef, "attempt")
          ?? Object.freeze({
            kind: "attempt",
            id: attemptRef.id,
            revision: attemptRef.revision + 1,
          });
        currentStage = "function_frozen";
      }
      if (currentStage === "function_frozen") {
        await assertActive();
        const contractReceipt = await freezeContracts.freezeContracts(Object.freeze({
          sessionRef,
          operationRef,
          inputContractRef: root.get("inputContractRef"),
          inputContractFingerprint: root.get("inputContractFingerprint"),
          outputContractRef: root.get("outputContractRef"),
          outputContractFingerprint: root.get("outputContractFingerprint"),
          idempotencyKey: "pfp:contracts:orch",
        }));
        contractBundle = decodeExpectedRef((contractReceipt as { readonly bundleRef?: unknown }).bundleRef, "frozen-resource-bundle");
        const nextContractDigest = (contractReceipt as { readonly receiptDigest?: unknown }).receiptDigest;
        if (contractBundle === undefined || !isDigest(nextContractDigest)) {
          return mapThrown(Object.freeze({ code: "RESOLUTION_DENIED" }));
        }
        contractDigest = nextContractDigest;
        const afterContracts = await recordStage.recordStage(Object.freeze({
          operationRef,
          attemptRef,
          currentStage: "function_frozen",
          nextStage: "contracts_frozen",
          fact: Object.freeze({
            kind: "contract_bundle",
            ref: contractBundle,
            receiptDigest: contractDigest,
          }),
          stageIdempotencyKey: "pfp:stage-contracts:orch",
        }));
        operationRef = decodeExpectedRef((afterContracts as { readonly committedOperationRef?: unknown }).committedOperationRef, "operation")
          ?? Object.freeze({
            kind: "operation",
            id: operationRef.id,
            revision: operationRef.revision + 1,
          });
        attemptRef = decodeExpectedRef((afterContracts as { readonly changedAttemptRef?: unknown }).changedAttemptRef, "attempt")
          ?? Object.freeze({
            kind: "attempt",
            id: attemptRef.id,
            revision: attemptRef.revision + 1,
          });
        currentStage = "contracts_frozen";
      }
      if (currentStage === "contracts_frozen") {
        await assertActive();
        const written = await writeInput.writePreparedInputForPreparation(Object.freeze({
          sessionRef,
          operationRef,
          attemptRef,
          resourceId: root.get("resourceId"),
          sourceHex: root.get("sourceHex"),
          canonicalJsonUtf8Bytes: root.get("canonicalJsonUtf8Bytes"),
          valueFingerprint: root.get("valueFingerprint"),
          idempotencyKey: "pfp:input:orch",
        }));
        inputResourceRef = decodeExpectedRef((written as { readonly resourceRef?: unknown }).resourceRef, "result-resource");
        const contentDigest = (written as { readonly contentDigest?: unknown }).contentDigest;
        if (inputResourceRef === undefined || !isDigest(contentDigest)) {
          return mapThrown(Object.freeze({ code: "RESOURCE_UNAVAILABLE" }));
        }
        const afterInput = await recordStage.recordStage(Object.freeze({
          operationRef,
          attemptRef,
          currentStage: "contracts_frozen",
          nextStage: "input_persisted",
          fact: Object.freeze({
            kind: "input_resource",
            ref: inputResourceRef,
            receiptDigest: contentDigest,
          }),
          stageIdempotencyKey: "pfp:stage-input:orch",
        }));
        operationRef = decodeExpectedRef((afterInput as { readonly committedOperationRef?: unknown }).committedOperationRef, "operation")
          ?? Object.freeze({
            kind: "operation",
            id: operationRef.id,
            revision: operationRef.revision + 1,
          });
        attemptRef = decodeExpectedRef((afterInput as { readonly changedAttemptRef?: unknown }).changedAttemptRef, "attempt")
          ?? Object.freeze({
            kind: "attempt",
            id: attemptRef.id,
            revision: attemptRef.revision + 1,
          });
        currentStage = "input_persisted";
      }
      if (currentStage === "input_persisted") {
        await assertActive();
        const modelReceipt = await resolveModel.resolveModel(Object.freeze({
          sessionRef,
          operationRef,
          selection: root.get("selection"),
          requiredCapabilities: root.get("requiredCapabilities"),
          idempotencyKey: "pfp:model:orch",
        }));
        modelResolutionRef = Object.freeze({
          kind: "model-resolution-receipt",
          id: "mrr-orch",
          revision: 1,
        });
        modelResolutionDigest = isDigest((modelReceipt as { readonly receiptDigest?: unknown }).receiptDigest)
          ? (modelReceipt as { readonly receiptDigest: `sha256:${string}` }).receiptDigest
          : "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
        const afterModel = await recordStage.recordStage(Object.freeze({
          operationRef,
          attemptRef,
          currentStage: "input_persisted",
          nextStage: "model_resolved",
          fact: Object.freeze({
            kind: "model_resolution",
            ref: modelResolutionRef,
            receiptDigest: modelResolutionDigest,
          }),
          stageIdempotencyKey: "pfp:stage-model:orch",
        }));
        operationRef = decodeExpectedRef((afterModel as { readonly committedOperationRef?: unknown }).committedOperationRef, "operation")
          ?? Object.freeze({
            kind: "operation",
            id: operationRef.id,
            revision: operationRef.revision + 1,
          });
        attemptRef = decodeExpectedRef((afterModel as { readonly changedAttemptRef?: unknown }).changedAttemptRef, "attempt")
          ?? Object.freeze({
            kind: "attempt",
            id: attemptRef.id,
            revision: attemptRef.revision + 1,
          });
        currentStage = "model_resolved";
      }
      await assertActive();
      if (
        functionBundle === undefined ||
        functionDigest === undefined ||
        contractBundle === undefined ||
        contractDigest === undefined ||
        modelResolutionRef === undefined ||
        modelResolutionDigest === undefined
      ) {
        reconcile();
      }
      const claimedResource = decodeExpectedRef(
        Object.getOwnPropertyDescriptor(root.get("inputResource"), "resourceRef")?.value,
        "result-resource",
      );
      if (
        inputResourceRef === undefined ||
        claimedResource === undefined ||
        claimedResource.kind !== inputResourceRef.kind ||
        claimedResource.id !== inputResourceRef.id ||
        claimedResource.revision !== inputResourceRef.revision
      ) {
        reconcile();
      }
      const assembled = assembleProductFunctionPreparationBindingDigestV1(Object.freeze({
        prepareCommandFingerprint: root.get("prepareCommandFingerprint"),
        operationRef,
        attemptRef,
        sessionRef,
        functionRef: root.get("functionRef"),
        functionFingerprint: root.get("functionFingerprint"),
        functionBundleRef: functionBundle,
        functionBundleReceiptDigest: functionDigest,
        inputContractRef: root.get("inputContractRef"),
        inputContractFingerprint: root.get("inputContractFingerprint"),
        outputContractRef: root.get("outputContractRef"),
        outputContractFingerprint: root.get("outputContractFingerprint"),
        contractBundleRef: contractBundle,
        contractBundleReceiptDigest: contractDigest,
        preparedInputResourceReceiptCanonicalBytes:
          root.get("preparedInputResourceReceiptCanonicalBytes"),
        inputValidationReceiptDigest: root.get("inputValidationReceiptDigest"),
        modelResolutionRef,
        modelResolutionReceiptDigest: modelResolutionDigest,
        promptBuilderDescriptorCanonicalBytes: root.get("promptBuilderDescriptorCanonicalBytes"),
        operationDeadlineDigest: root.get("operationDeadlineDigest"),
      }));
      if (assembled.status !== "ok") {
        return mapThrown(Object.freeze({ code: "FUNCTION_PREPARE_INPUT_INVALID" }));
      }
      const inputResource = root.get("inputResource");
      const compileSession = decodeExpectedRef(Object.getOwnPropertyDescriptor(inputResource, "sessionRef")?.value, "session");
      const compileOperation = decodeExpectedRef(Object.getOwnPropertyDescriptor(inputResource, "operationRef")?.value, "operation");
      const compileAttempt = decodeExpectedRef(Object.getOwnPropertyDescriptor(inputResource, "attemptRef")?.value, "attempt");
      if (
        compileSession === undefined ||
        compileOperation === undefined ||
        compileAttempt === undefined
      ) {
        return mapThrown(Object.freeze({ code: "FUNCTION_PREPARE_INPUT_INVALID" }));
      }
      const compiled = compileProductFunctionPreparationBindingV1(Object.freeze({
        sessionRef: compileSession,
        operationRef: compileOperation,
        attemptRef: compileAttempt,
        inputResource,
        inputValidationReceipt: root.get("inputValidationReceipt"),
        promptBuilder: root.get("promptBuilder"),
        functionRef: root.get("functionRef"),
        inputContractRef: root.get("inputContractRef"),
        outputContractRef: root.get("outputContractRef"),
        functionFingerprint: root.get("functionFingerprint"),
        inputContractFingerprint: root.get("inputContractFingerprint"),
        outputContractFingerprint: root.get("outputContractFingerprint"),
        operationDeadlineDigest: root.get("operationDeadlineDigest"),
        functionBundleRef: functionBundle,
        functionBundleReceiptDigest: functionDigest,
        contractBundleRef: contractBundle,
        contractBundleReceiptDigest: contractDigest,
        modelResolution: root.get("modelResolution"),
        schemaVersion: 1,
        bindingKind: "product_function_v1",
        commandFingerprint: root.get("prepareCommandFingerprint"),
        preparedFingerprint: assembled.value.preparedFingerprint,
        bindingDigest: assembled.value.bindingDigest,
        functionEntries: Object.freeze([
          Object.freeze({
            ref: root.get("functionRef"),
            expectedFingerprint: root.get("functionFingerprint"),
          }),
        ]),
        contractEntries: Object.freeze([
          Object.freeze({
            ref: root.get("inputContractRef"),
            expectedFingerprint: root.get("inputContractFingerprint"),
          }),
          Object.freeze({
            ref: root.get("outputContractRef"),
            expectedFingerprint: root.get("outputContractFingerprint"),
          }),
        ]),
      }));
      if (compiled.status !== "ok") {
        return mapThrown(Object.freeze({ code: "CONTRACT_MISMATCH" }));
      }
      const finalized = await finalizeObject.call(operation, Object.freeze({
        operationRef,
        attemptRef,
        expectedStage: "model_resolved",
        bindingDigest: assembled.value.bindingDigest,
        preparedFingerprint: assembled.value.preparedFingerprint,
        stageIdempotencyKey: "pfp:finalize:orch",
        bindingObject: compiled.value,
      }));
      const inspectRef = decodeExpectedRef((finalized as { readonly committedOperationRef?: unknown }).committedOperationRef, "operation")
        ?? Object.freeze({
          kind: "operation",
          id: operationRef.id,
          revision: operationRef.revision + 1,
        });
      const ready = await inspect.inspectPreparation(Object.freeze({
        operationRef: inspectRef,
      }));
      return Object.freeze({
        status: "ok" as const,
        value: ready,
      });
    } catch (error) {
      return terminate(error, operationRef, attemptRef, currentStage);
    }
  };
  return Object.freeze({ persist });
}
