import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { createProductFunctionPrepareBegin } from "./prepare-begin.js";
import { createProductFunctionPrepareRecordStage } from "./prepare-record-stage.js";
import { createProductFunctionPrepareFinalizeBinding } from "./prepare-finalize-binding.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { createProductFunctionPrepareFunctionFreeze } from "./prepare-function-freeze.js";
import { createProductFunctionPrepareContractFreeze } from "./prepare-contract-freeze.js";
import { createProductFunctionPrepareInputWrite } from "./prepare-input-write.js";
import { createProductFunctionPrepareModelResolve } from "./prepare-model-resolve.js";
import { createProductFunctionPrepareFail } from "./prepare-fail.js";
import { digestProductFunctionPrepareFailureV1 } from "../domain/prepare-failure.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";

export type ProductFunctionPrepareResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: unknown;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface ProductFunctionPreparePort {
  prepare(input: unknown): Promise<ProductFunctionPrepareResultV1>;
}

const FACTORY_KEYS = Object.freeze([
  "operation",
  "functionFreeze",
  "contractFreeze",
  "inputResourceWrite",
  "modelResolve",
  "capabilityContextDigest",
] as const);
const INPUT_KEYS = Object.freeze([
  "sessionRef",
  "operationId",
  "attemptId",
  "commandFingerprint",
  "inputValueFingerprint",
  "operationTotalMs",
  "idempotencyKey",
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
  "bindingDigest",
  "preparedFingerprint",
] as const);
const FORBIDDEN = Object.freeze([
  "signal",
  "capabilityContextDigest",
  "modelOverride",
  "execute",
  "owner",
  "callback",
  "Date",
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

function invalidInput(): ProductFunctionPrepareResultV1 {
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

function mapThrown(error: unknown): ProductFunctionPrepareResultV1 {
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function readRef(
  input: unknown,
): Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }> | undefined {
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

export function createProductFunctionPrepare(input: unknown): ProductFunctionPreparePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const functionFreeze = factory?.get("functionFreeze");
  const contractFreeze = factory?.get("contractFreeze");
  const inputResourceWrite = factory?.get("inputResourceWrite");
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
    typeof modelResolve !== "object" ||
    modelResolve === null ||
    !isDigest(capabilityContextDigest)
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const begin = createProductFunctionPrepareBegin(Object.freeze({ operationBegin: operation }));
  const recordStage = createProductFunctionPrepareRecordStage(Object.freeze({
    operationRecordStage: operation,
  }));
  const finalize = createProductFunctionPrepareFinalizeBinding(Object.freeze({
    operationFinalizeBinding: operation,
  }));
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
  const fail = createProductFunctionPrepareFail(Object.freeze({
    operationFail: operation,
  }));

  const terminate = async (
    error: unknown,
    operationRef: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>,
    attemptRef: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>,
    currentStage: "operation_prepared" | "function_frozen" | "contracts_frozen" | "input_persisted" | "model_resolved",
  ): Promise<ProductFunctionPrepareResultV1> => {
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

  const prepare = async (raw: unknown): Promise<ProductFunctionPrepareResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    try {
      const begun = await begin.beginPreparation(Object.freeze({
        sessionRef: root.get("sessionRef"),
        operationId: root.get("operationId"),
        attemptId: root.get("attemptId"),
        commandFingerprint: root.get("commandFingerprint"),
        inputValueFingerprint: root.get("inputValueFingerprint"),
        operationTotalMs: root.get("operationTotalMs"),
        idempotencyKey: root.get("idempotencyKey"),
      }));
      const begunRef = readRef((begun as { readonly committedOperationRef?: unknown }).committedOperationRef);
      const begunAttempt = readRef((begun as { readonly changedAttemptRef?: unknown }).changedAttemptRef)
        ?? Object.freeze({
          kind: "attempt",
          id: String(root.get("attemptId")),
          revision: 1,
        });
      if (begunRef === undefined) {
        return mapThrown(Object.freeze({ code: "RESOURCE_NOT_FOUND" }));
      }
      let currentStage:
        | "operation_prepared"
        | "function_frozen"
        | "contracts_frozen"
        | "input_persisted"
        | "model_resolved" = "operation_prepared";
      let operationRef = begunRef;
      let attemptRef = begunAttempt;
      try {
      const sessionRef = root.get("sessionRef");
      const functionReceipt = await freezeFunction.freezeFunction(Object.freeze({
        sessionRef,
        operationRef: begunRef,
        functionRef: root.get("functionRef"),
        expectedFingerprint: root.get("functionFingerprint"),
        idempotencyKey: "pfp:function:orch",
      }));
      const functionBundle = readRef((functionReceipt as { readonly bundleRef?: unknown }).bundleRef);
      const functionDigest = (functionReceipt as { readonly receiptDigest?: unknown }).receiptDigest;
      if (functionBundle === undefined || !isDigest(functionDigest)) {
        return mapThrown(Object.freeze({ code: "RESOURCE_INVALID" }));
      }
      const afterFunction = await recordStage.recordStage(Object.freeze({
        operationRef: begunRef,
        attemptRef: begunAttempt,
        currentStage: "operation_prepared",
        nextStage: "function_frozen",
        fact: Object.freeze({
          kind: "function_bundle",
          ref: functionBundle,
          receiptDigest: functionDigest,
        }),
        stageIdempotencyKey: "pfp:stage-function:orch",
      }));
      const functionOp = readRef((afterFunction as { readonly committedOperationRef?: unknown }).committedOperationRef)
        ?? Object.freeze({
          kind: "operation",
          id: begunRef.id,
          revision: begunRef.revision + 1,
        });
      const functionAttempt = readRef((afterFunction as { readonly changedAttemptRef?: unknown }).changedAttemptRef)
        ?? Object.freeze({
          kind: "attempt",
          id: begunAttempt.id,
          revision: begunAttempt.revision + 1,
        });
      currentStage = "function_frozen";
      operationRef = functionOp;
      attemptRef = functionAttempt;
      const contractReceipt = await freezeContracts.freezeContracts(Object.freeze({
        sessionRef,
        operationRef: functionOp,
        inputContractRef: root.get("inputContractRef"),
        inputContractFingerprint: root.get("inputContractFingerprint"),
        outputContractRef: root.get("outputContractRef"),
        outputContractFingerprint: root.get("outputContractFingerprint"),
        idempotencyKey: "pfp:contracts:orch",
      }));
      const contractBundle = readRef((contractReceipt as { readonly bundleRef?: unknown }).bundleRef);
      const contractDigest = (contractReceipt as { readonly receiptDigest?: unknown }).receiptDigest;
      if (contractBundle === undefined || !isDigest(contractDigest)) {
        return mapThrown(Object.freeze({ code: "RESOLUTION_DENIED" }));
      }
      const afterContracts = await recordStage.recordStage(Object.freeze({
        operationRef: functionOp,
        attemptRef: functionAttempt,
        currentStage: "function_frozen",
        nextStage: "contracts_frozen",
        fact: Object.freeze({
          kind: "contract_bundle",
          ref: contractBundle,
          receiptDigest: contractDigest,
        }),
        stageIdempotencyKey: "pfp:stage-contracts:orch",
      }));
      const contractOp = readRef((afterContracts as { readonly committedOperationRef?: unknown }).committedOperationRef)
        ?? Object.freeze({
          kind: "operation",
          id: functionOp.id,
          revision: functionOp.revision + 1,
        });
      const contractAttempt = readRef((afterContracts as { readonly changedAttemptRef?: unknown }).changedAttemptRef)
        ?? Object.freeze({
          kind: "attempt",
          id: functionAttempt.id,
          revision: functionAttempt.revision + 1,
        });
      currentStage = "contracts_frozen";
      operationRef = contractOp;
      attemptRef = contractAttempt;
      const written = await writeInput.writePreparedInputForPreparation(Object.freeze({
        sessionRef,
        operationRef: contractOp,
        attemptRef: contractAttempt,
        resourceId: root.get("resourceId"),
        sourceHex: root.get("sourceHex"),
        canonicalJsonUtf8Bytes: root.get("canonicalJsonUtf8Bytes"),
        valueFingerprint: root.get("valueFingerprint"),
        idempotencyKey: "pfp:input:orch",
      }));
      const resourceRef = readRef((written as { readonly resourceRef?: unknown }).resourceRef);
      const contentDigest = (written as { readonly contentDigest?: unknown }).contentDigest;
      if (resourceRef === undefined || !isDigest(contentDigest)) {
        return mapThrown(Object.freeze({ code: "RESOURCE_UNAVAILABLE" }));
      }
      const afterInput = await recordStage.recordStage(Object.freeze({
        operationRef: contractOp,
        attemptRef: contractAttempt,
        currentStage: "contracts_frozen",
        nextStage: "input_persisted",
        fact: Object.freeze({
          kind: "input_resource",
          ref: resourceRef,
          receiptDigest: contentDigest,
        }),
        stageIdempotencyKey: "pfp:stage-input:orch",
      }));
      const inputOp = readRef((afterInput as { readonly committedOperationRef?: unknown }).committedOperationRef)
        ?? Object.freeze({
          kind: "operation",
          id: contractOp.id,
          revision: contractOp.revision + 1,
        });
      const inputAttempt = readRef((afterInput as { readonly changedAttemptRef?: unknown }).changedAttemptRef)
        ?? Object.freeze({
          kind: "attempt",
          id: contractAttempt.id,
          revision: contractAttempt.revision + 1,
        });
      currentStage = "input_persisted";
      operationRef = inputOp;
      attemptRef = inputAttempt;
      const modelReceipt = await resolveModel.resolveModel(Object.freeze({
        sessionRef,
        operationRef: inputOp,
        selection: root.get("selection"),
        requiredCapabilities: root.get("requiredCapabilities"),
        idempotencyKey: "pfp:model:orch",
      }));
      const modelDigest = isDigest((modelReceipt as { readonly receiptDigest?: unknown }).receiptDigest)
        ? (modelReceipt as { readonly receiptDigest: `sha256:${string}` }).receiptDigest
        : "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
      const afterModel = await recordStage.recordStage(Object.freeze({
        operationRef: inputOp,
        attemptRef: inputAttempt,
        currentStage: "input_persisted",
        nextStage: "model_resolved",
        fact: Object.freeze({
          kind: "model_resolution",
          ref: Object.freeze({
            kind: "model-resolution-receipt",
            id: "mrr-orch",
            revision: 1,
          }),
          receiptDigest: modelDigest,
        }),
        stageIdempotencyKey: "pfp:stage-model:orch",
      }));
      const modelOp = readRef((afterModel as { readonly committedOperationRef?: unknown }).committedOperationRef)
        ?? Object.freeze({
          kind: "operation",
          id: inputOp.id,
          revision: inputOp.revision + 1,
        });
      const modelAttempt = readRef((afterModel as { readonly changedAttemptRef?: unknown }).changedAttemptRef)
        ?? Object.freeze({
          kind: "attempt",
          id: inputAttempt.id,
          revision: inputAttempt.revision + 1,
        });
      currentStage = "model_resolved";
      operationRef = modelOp;
      attemptRef = modelAttempt;
      const finalized = await finalize.finalizePreparationBinding(Object.freeze({
        operationRef: modelOp,
        attemptRef: modelAttempt,
        expectedStage: "model_resolved",
        bindingDigest: root.get("bindingDigest"),
        preparedFingerprint: root.get("preparedFingerprint"),
        stageIdempotencyKey: "pfp:finalize:orch",
      }));
      const inspectRef = readRef((finalized as { readonly committedOperationRef?: unknown }).committedOperationRef)
        ?? Object.freeze({
          kind: "operation",
          id: modelOp.id,
          revision: modelOp.revision + 1,
        });
      const inspected = await inspect.inspectPreparation(Object.freeze({
        operationRef: inspectRef,
      }));
      return Object.freeze({
        status: "ok" as const,
        value: inspected,
      });
      } catch (error) {
        return terminate(error, operationRef, attemptRef, currentStage);
      }
    } catch (error) {
      return mapThrown(error);
    }
  };
  return Object.freeze({ prepare });
}
