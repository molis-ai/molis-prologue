import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { compileContractDefinitionV1, type CompiledContractDefinitionV1, type ContractSnapshot } from "../domain/contract.js";
import {
  boundM2ProductFunctionIssueRefsV1,
  cancelledM2ProductFunctionTerminalV1,
  completedM2ProductFunctionTerminalV1,
  decodeM2ProductFunctionModelTerminalV1,
  decodeM2ProductFunctionPrepareResultV1,
  decodeM2ProductFunctionRunInputV1,
  decodePromptBuilderOutputV1,
  digestM2ProductFunctionCallerInputV1,
  digestM2ProductFunctionMessagesV1,
  digestM2ProductFunctionPreparedCommandV1,
  evaluateM2ProductFunctionBudgetGateV1,
  evaluateM2ProductFunctionPurposeDigestGateV1,
  evaluateM2ProductFunctionTimeoutGateV1,
  failedM2ProductFunctionTerminalV1,
  fullEvidenceFromCompletedV1,
  fullEvidenceFromFailedOrCancelledV1,
  isExecutionUnavailableCodeV1,
  isFinalResolutionCodeV1,
  isInputClassModelCodeV1,
  isJsonCompatibleResourceKindV1,
  isRetryResolutionCodeV1,
  mapContractGetCodeV1,
  mapFinalResolutionFunctionCodeV1,
  mapFunctionGetCodeV1,
  mapPromptLeaseCodeV1,
  mapResumeReconciliationStageV1,
  mapValidatorLeaseCodeV1,
  M2_PRODUCT_FUNCTION_MAX_RANGE_BYTES,
  pairEvidenceV1,
  partialEvidenceV1,
  projectM2ProductFunctionCapabilityProfileV1,
  projectM2ProductFunctionModelOptionsV1,
  projectM2ProductFunctionModelSelectionV1,
  projectM2ProductFunctionModelTimeoutsV1,
  readClosedOwnerCodeV1,
  readClosedOwnerIssuesV1,
  reconM2ProductFunctionTerminalV1,
  resourceReadLimitV1,
  resultPolicyByteLimitV1,
  schemaIssuesFromValidationV1,
  snapshotAttemptMatchesV1,
  snapshotSessionMatchesV1,
  type M2ProductFunctionAbandonDispositionV1,
  type M2ProductFunctionDecodedRunInputV1,
  type M2ProductFunctionEvidenceV1,
  type M2ProductFunctionIssueRefV1,
  type M2ProductFunctionModelCompletedV1,
  type M2ProductFunctionModelTerminalV1,
  type M2ProductFunctionPreparedContextV1,
  type M2ProductFunctionPreparedModelInputV1,
  type M2ProductFunctionStageV1,
  type M2ProductFunctionTerminalV1,
} from "../domain/m2-function.js";
import {
  compileProductFunctionDefinitionV1,
  type ProductFunctionSnapshot,
} from "../domain/product-function.js";
import type { PromptBuilderInvocationV1, PromptBuilderV1 } from "../domain/prompt-builder.js";
import {
  parseAndValidateJsonValueV1,
  validateJsonValueV1,
} from "../domain/schema-validation.js";
import type {
  M2ProductFunctionCapturedDependenciesV1,
  M2ProductFunctionResultResourceHandleV1,
  M2ProductFunctionRuntimeV1,
  M2ProductFunctionValidatorLeaseV1,
} from "../ports/m2-function.js";
import type {
  OutputOnlySemanticValidatorV1,
  ProductFunctionSemanticValidatorV1,
  ValidationIssue,
} from "../ports/validator-registry.js";

type CatalogFacts = Readonly<{
  functionRef: ExactRef<"product-function">;
  snapshot: ProductFunctionSnapshot;
  compiledFunction: ReturnType<typeof compileProductFunctionDefinitionV1>;
  inputContractRef: ExactRef<"contract">;
  outputContractRef: ExactRef<"contract">;
  compiledInput: CompiledContractDefinitionV1;
  compiledOutput: CompiledContractDefinitionV1;
}>;

function invoke<T>(method: (...args: never[]) => T, receiver: object, argument?: unknown): T {
  return Reflect.apply(method, receiver, argument === undefined ? [] : [argument]) as T;
}

function emptyIssues(): readonly M2ProductFunctionIssueRefV1[] {
  return Object.freeze([]);
}

function modelIssue(code: string): readonly M2ProductFunctionIssueRefV1[] {
  return Object.freeze([Object.freeze({ code, path: "/model" })]);
}

function failed(
  code: string,
  issueRefs: readonly M2ProductFunctionIssueRefV1[],
  evidence?: M2ProductFunctionEvidenceV1,
  relatedDigest?: `sha256:${string}` | null,
): M2ProductFunctionTerminalV1 {
  const input: {
    code: string;
    issueRefs: readonly M2ProductFunctionIssueRefV1[];
    evidence?: M2ProductFunctionEvidenceV1;
    relatedDigest?: `sha256:${string}` | null;
  } = { code, issueRefs };
  if (evidence !== undefined) input.evidence = evidence;
  if (relatedDigest !== undefined) input.relatedDigest = relatedDigest;
  return failedM2ProductFunctionTerminalV1(input);
}

function cancelled(
  code: string,
  evidence?: M2ProductFunctionEvidenceV1,
  relatedDigest?: `sha256:${string}` | null,
): M2ProductFunctionTerminalV1 {
  const input: {
    code: string;
    evidence?: M2ProductFunctionEvidenceV1;
    relatedDigest?: `sha256:${string}` | null;
  } = { code };
  if (evidence !== undefined) input.evidence = evidence;
  if (relatedDigest !== undefined) input.relatedDigest = relatedDigest;
  return cancelledM2ProductFunctionTerminalV1(input);
}

function recon(
  stage: M2ProductFunctionStageV1,
  evidence?: M2ProductFunctionEvidenceV1,
  relatedDigest?: `sha256:${string}` | null,
): M2ProductFunctionTerminalV1 {
  const input: {
    stage: M2ProductFunctionStageV1;
    evidence?: M2ProductFunctionEvidenceV1;
    relatedDigest?: `sha256:${string}` | null;
  } = { stage };
  if (evidence !== undefined) input.evidence = evidence;
  if (relatedDigest !== undefined) input.relatedDigest = relatedDigest;
  return reconM2ProductFunctionTerminalV1(input);
}

function isAbortError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  try {
    const name = Object.getOwnPropertyDescriptor(error, "name");
    return name !== undefined && "value" in name && name.value === "AbortError";
  } catch {
    return false;
  }
}

function remainingMs(deadline: number, now: number): number {
  return deadline > now ? deadline - now : 0;
}

async function withDeadline<T>(
  work: (signal: AbortSignal) => Promise<T>,
  input: Readonly<{
    parent: AbortSignal | undefined;
    budgetMs: number;
    now: () => number;
  }>,
): Promise<Readonly<{ status: "ok"; value: T }> | Readonly<{ status: "timeout" }> | Readonly<{ status: "cancelled" }> | Readonly<{ status: "error"; error: unknown }>> {
  if (input.parent?.aborted) return Object.freeze({ status: "cancelled" as const });
  if (input.budgetMs <= 0) return Object.freeze({ status: "timeout" as const });
  const controller = new AbortController();
  const onAbort = (): void => {
    controller.abort();
  };
  if (input.parent) input.parent.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(onAbort, input.budgetMs);
  try {
    const value = await work(controller.signal);
    if (controller.signal.aborted) {
      return Object.freeze(input.parent?.aborted ? { status: "cancelled" as const } : { status: "timeout" as const });
    }
    return Object.freeze({ status: "ok" as const, value });
  } catch (error) {
    if (controller.signal.aborted || isAbortError(error)) {
      return Object.freeze(input.parent?.aborted ? { status: "cancelled" as const } : { status: "timeout" as const });
    }
    return Object.freeze({ status: "error" as const, error });
  } finally {
    clearTimeout(timer);
    if (input.parent) input.parent.removeEventListener("abort", onAbort);
  }
}

function mapWithoutContextFailure(
  code: string,
): Readonly<{ functionCode: string; issueRefs: readonly M2ProductFunctionIssueRefV1[] }> {
  if (isFinalResolutionCodeV1(code)) {
    return Object.freeze({
      functionCode: mapFinalResolutionFunctionCodeV1(code),
      issueRefs: code === "IDEMPOTENCY_CONFLICT" ? emptyIssues() : modelIssue(code),
    });
  }
  if (isRetryResolutionCodeV1(code)) {
    return Object.freeze({ functionCode: "RETRY_NOT_SAFE", issueRefs: modelIssue(code) });
  }
  if (isExecutionUnavailableCodeV1(code)) {
    return Object.freeze({ functionCode: "FUNCTION_NOT_EXECUTABLE", issueRefs: modelIssue(code) });
  }
  return Object.freeze({ functionCode: "MODEL_RESOLUTION_FAILED", issueRefs: modelIssue(code) });
}

function pairFrom(
  catalog: CatalogFacts,
  operationRef: ExactRef<"operation">,
  attemptRef: ExactRef<"attempt">,
  preparedCommandFingerprint: `sha256:${string}`,
  callerInputFingerprint: `sha256:${string}`,
  modelCode: string,
  terminalFingerprint: `sha256:${string}`,
): Extract<M2ProductFunctionEvidenceV1, { kind: "pair_without_resolution" }> {
  return pairEvidenceV1({
    functionRef: catalog.functionRef,
    inputContractRef: catalog.inputContractRef,
    outputContractRef: catalog.outputContractRef,
    modelOperationRef: operationRef,
    modelAttemptRef: attemptRef,
    preparedCommandFingerprint,
    callerInputFingerprint,
    modelCode,
    terminalFingerprint,
  });
}

export function createM2ProductFunctionRuntimeV1(
  captured: M2ProductFunctionCapturedDependenciesV1,
): M2ProductFunctionRuntimeV1 {
  const run = async (raw: unknown): Promise<M2ProductFunctionTerminalV1> => {
    const decoded = decodeM2ProductFunctionRunInputV1(raw);
    if (decoded.status !== "ok") {
      return failed("FUNCTION_INPUT_INVALID", Object.freeze([
        Object.freeze({ code: "FUNCTION_INPUT_INVALID", path: decoded.path }),
      ]));
    }
    const caller = decoded.value;
    let startReading: ReturnType<typeof captured.clockNow>;
    try {
      startReading = invoke(captured.clockNow, captured.clockReceiver, undefined);
    } catch {
      return recon("caller_decode");
    }
    if (typeof startReading !== "object" || startReading === null ||
      typeof startReading.monotonicMs !== "number" || !Number.isSafeInteger(startReading.monotonicMs)) {
      return recon("caller_decode");
    }
    const startMonotonic = startReading.monotonicMs;
    const nowMs = (): number => {
      const reading = invoke(captured.clockNow, captured.clockReceiver, undefined);
      return reading.monotonicMs;
    };

    const loadCatalog = async (): Promise<CatalogFacts | M2ProductFunctionTerminalV1> => {
      let functionSnapshot: ProductFunctionSnapshot;
      try {
        functionSnapshot = await invoke(captured.functionsGet, captured.functionsReceiver, caller.functionRef);
      } catch (error) {
        const mapped = mapFunctionGetCodeV1(readClosedOwnerCodeV1(error));
        if (mapped === "FUNCTION_NOT_FOUND") return failed("FUNCTION_NOT_FOUND", emptyIssues());
        if (mapped === "FUNCTION_REVISION_UNAVAILABLE") return failed("FUNCTION_REVISION_UNAVAILABLE", emptyIssues());
        if (mapped === "FUNCTION_INVALID") {
          return failed("FUNCTION_INVALID", readClosedOwnerIssuesV1(error));
        }
        return recon("function_catalog");
      }
      if (functionSnapshot.state !== "active") {
        return failed("FUNCTION_REVISION_UNAVAILABLE", emptyIssues());
      }
      let compiledFunction: ReturnType<typeof compileProductFunctionDefinitionV1>;
      try {
        compiledFunction = compileProductFunctionDefinitionV1(functionSnapshot.definition);
      } catch (error) {
        const code = readClosedOwnerCodeV1(error);
        if (code === "FUNCTION_INVALID") {
          return failed("FUNCTION_INVALID", readClosedOwnerIssuesV1(error));
        }
        return failed("FUNCTION_INVALID", emptyIssues());
      }
      if (
        compiledFunction.definitionFingerprint !== functionSnapshot.fingerprint ||
        compiledFunction.definition.functionId !== functionSnapshot.ref.id ||
        functionSnapshot.ref.id !== caller.functionRef.id ||
        functionSnapshot.ref.revision !== caller.functionRef.revision
      ) {
        return failed("FUNCTION_INVALID", emptyIssues());
      }

      const loadContract = async (
        ref: ExactRef<"contract">,
        expectedDirection: "input" | "output",
      ): Promise<CompiledContractDefinitionV1 | M2ProductFunctionTerminalV1> => {
        let snapshot: ContractSnapshot<unknown>;
        try {
          snapshot = await invoke(captured.contractsGet, captured.contractsReceiver, ref);
        } catch (error) {
          const mapped = mapContractGetCodeV1(readClosedOwnerCodeV1(error));
          if (mapped === "CONTRACT_NOT_FOUND") return failed("CONTRACT_NOT_FOUND", emptyIssues());
          if (mapped === "CONTRACT_INVALID") return failed("CONTRACT_INVALID", readClosedOwnerIssuesV1(error));
          if (mapped === "CONTRACT_MISMATCH") return failed("CONTRACT_MISMATCH", readClosedOwnerIssuesV1(error));
          return recon("contract_catalog");
        }
        let compiled: CompiledContractDefinitionV1;
        try {
          compiled = compileContractDefinitionV1(snapshot.definition);
        } catch (error) {
          const code = readClosedOwnerCodeV1(error);
          if (code === "CONTRACT_INVALID") return failed("CONTRACT_INVALID", readClosedOwnerIssuesV1(error));
          return failed("CONTRACT_INVALID", emptyIssues());
        }
        if (compiled.definition.direction !== expectedDirection) {
          return failed("CONTRACT_MISMATCH", emptyIssues());
        }
        if (
          compiled.definitionFingerprint !== snapshot.definitionFingerprint ||
          snapshot.ref.id !== ref.id ||
          snapshot.ref.revision !== ref.revision ||
          snapshot.state !== "active"
        ) {
          return failed("CONTRACT_MISMATCH", emptyIssues());
        }
        return compiled;
      };

      const compiledInput = await loadContract(compiledFunction.definition.inputContractRef, "input");
      if ("kind" in compiledInput) return compiledInput;
      const compiledOutput = await loadContract(compiledFunction.definition.outputContractRef, "output");
      if ("kind" in compiledOutput) return compiledOutput;
      return Object.freeze({
        functionRef: Object.freeze({ ...functionSnapshot.ref }),
        snapshot: functionSnapshot,
        compiledFunction,
        inputContractRef: Object.freeze({ ...compiledFunction.definition.inputContractRef }),
        outputContractRef: Object.freeze({ ...compiledFunction.definition.outputContractRef }),
        compiledInput,
        compiledOutput,
      });
    };

    if (caller.signal?.aborted) return cancelled("FUNCTION_CANCELLED");

    const catalogOrTerminal = await loadCatalog();
    if ("kind" in catalogOrTerminal) return catalogOrTerminal;
    const catalog = catalogOrTerminal;
    const definition = catalog.compiledFunction.definition;
    const operationDeadline = startMonotonic + definition.timeouts.operationTotalMs;
    if (nowMs() >= operationDeadline) return cancelled("FUNCTION_TIMEOUT");

    const inputValidation = validateJsonValueV1({
      value: caller.input,
      contract: catalog.compiledInput,
    });
    if (inputValidation.status === "invalid") {
      return failed("FUNCTION_INPUT_INVALID", schemaIssuesFromValidationV1(inputValidation.receipt.issues));
    }
    const canonicalInput = inputValidation.value;

    let builder: PromptBuilderV1<unknown>;
    try {
      const lease = invoke(captured.resolvePromptBuilderLease, captured.promptBuildersReceiver, Object.freeze({
        functionRef: catalog.functionRef,
        descriptor: definition.promptBuilder,
      }));
      builder = lease.builder;
    } catch (error) {
      const mapped = mapPromptLeaseCodeV1(readClosedOwnerCodeV1(error));
      if (mapped !== undefined) return failed(mapped, readClosedOwnerIssuesV1(error));
      return recon("attachment_lease");
    }

    let validatorLease: M2ProductFunctionValidatorLeaseV1 | undefined;
    if (catalog.compiledOutput.definition.semanticValidator !== undefined) {
      try {
        validatorLease = invoke(captured.resolveValidatorLease, captured.validatorsReceiver, Object.freeze({
          contractRef: catalog.outputContractRef,
          descriptor: catalog.compiledOutput.definition.semanticValidator,
        }));
      } catch (error) {
        const mapped = mapValidatorLeaseCodeV1(readClosedOwnerCodeV1(error));
        if (mapped !== undefined) return failed(mapped, readClosedOwnerIssuesV1(error));
        return recon("attachment_lease");
      }
    }

    const timeoutGate = evaluateM2ProductFunctionTimeoutGateV1(definition.timeouts.modelTotalMs);
    if (!timeoutGate.ok) {
      return failed("FUNCTION_NOT_EXECUTABLE", Object.freeze([timeoutGate.issue]));
    }
    const budgetGate = evaluateM2ProductFunctionBudgetGateV1(definition);
    if (!budgetGate.ok) {
      return failed("FUNCTION_NOT_EXECUTABLE", Object.freeze([budgetGate.issue]));
    }
    const profile = projectM2ProductFunctionCapabilityProfileV1(definition);
    const purposeGate = evaluateM2ProductFunctionPurposeDigestGateV1({
      definition,
      profile,
      digestCapabilities: captured.digestCapabilities,
    });
    if (!purposeGate.ok) {
      return failed("FUNCTION_INVALID", Object.freeze([purposeGate.issue]));
    }

    const callerInputFingerprint = digestM2ProductFunctionCallerInputV1({
      sessionRef: caller.sessionRef,
      functionRef: catalog.functionRef,
      modelOperationId: caller.modelOperationId,
      canonicalInput,
      idempotencyKey: caller.idempotencyKey,
    });
    if (callerInputFingerprint === undefined) return failed("FUNCTION_INPUT_INVALID", emptyIssues());

    const preparedBase = Object.freeze({
      schemaVersion: 1 as const,
      sessionRef: caller.sessionRef,
      operationId: caller.modelOperationId,
      selection: projectM2ProductFunctionModelSelectionV1(definition),
      requiredCapabilities: profile,
      options: projectM2ProductFunctionModelOptionsV1(definition),
      structuredMode: definition.structuredMode,
      timeouts: projectM2ProductFunctionModelTimeoutsV1(definition.timeouts.modelTotalMs),
      idempotencyKey: caller.idempotencyKey,
      callerInputFingerprint,
    });
    const preparedCommandFingerprint = digestM2ProductFunctionPreparedCommandV1(preparedBase);
    if (preparedCommandFingerprint === undefined) return recon("model_prepare");

    if (caller.signal?.aborted) return cancelled("FUNCTION_CANCELLED");
    if (nowMs() >= operationDeadline) return cancelled("FUNCTION_TIMEOUT");

    const prepared: M2ProductFunctionPreparedModelInputV1 = caller.signal === undefined
      ? Object.freeze({
        ...preparedBase,
        attemptId: caller.modelAttemptId,
      })
      : Object.freeze({
        ...preparedBase,
        attemptId: caller.modelAttemptId,
        signal: caller.signal,
      });

    const mapCodedThrow = (error: unknown, pairPresent: boolean): M2ProductFunctionTerminalV1 => {
      const code = readClosedOwnerCodeV1(error);
      if (code === undefined) {
        return pairPresent ? recon("model_call") : recon("model_prepare");
      }
      if (!pairPresent) {
        if (isInputClassModelCodeV1(code)) {
          return failed("FUNCTION_INPUT_INVALID", modelIssue(code));
        }
        return failed("MODEL_RESOLUTION_FAILED", modelIssue(code));
      }
      if (isFinalResolutionCodeV1(code) || isRetryResolutionCodeV1(code) || isExecutionUnavailableCodeV1(code)) {
        const mapped = mapWithoutContextFailure(code);
        return failed(mapped.functionCode, mapped.issueRefs);
      }
      return recon("model_call");
    };

    let prepareRaw: unknown;
    try {
      prepareRaw = await invoke(captured.modelPrepare, captured.modelReceiver, prepared);
    } catch (error) {
      return mapCodedThrow(error, false);
    }
    const prepareResult = decodeM2ProductFunctionPrepareResultV1(prepareRaw);
    if (prepareResult === undefined) return recon("model_prepare");

    const withoutContextTerminal = (
      operationRef: ExactRef<"operation">,
      attemptRef: ExactRef<"attempt">,
      code: string,
      terminalFingerprint: `sha256:${string}`,
      retry: boolean,
    ): M2ProductFunctionTerminalV1 => {
      const evidence = pairFrom(
        catalog,
        operationRef,
        attemptRef,
        preparedCommandFingerprint,
        callerInputFingerprint,
        code,
        terminalFingerprint,
      );
      if (retry) return failed("RETRY_NOT_SAFE", modelIssue(code), evidence, terminalFingerprint);
      const mapped = mapWithoutContextFailure(code);
      return failed(mapped.functionCode, mapped.issueRefs, evidence, terminalFingerprint);
    };

    if (prepareResult.kind === "terminal_without_context") {
      return withoutContextTerminal(
        prepareResult.operationRef,
        prepareResult.attemptRef,
        prepareResult.code,
        prepareResult.terminalFingerprint,
        false,
      );
    }
    if (prepareResult.kind === "retry_required_without_context") {
      return withoutContextTerminal(
        prepareResult.operationRef,
        prepareResult.attemptRef,
        prepareResult.code,
        prepareResult.terminalFingerprint,
        true,
      );
    }
    if (prepareResult.kind === "reconciliation_required") {
      if (prepareResult.attemptRef === null) return recon("model_prepare");
      const evidence = pairFrom(
        catalog,
        prepareResult.operationRef,
        prepareResult.attemptRef,
        preparedCommandFingerprint,
        callerInputFingerprint,
        "RECONCILIATION_REQUIRED",
        prepareResult.receiptDigest,
      );
      return recon("model_prepare", evidence, prepareResult.receiptDigest);
    }

    const mapModelTerminal = (
      terminal: M2ProductFunctionModelTerminalV1,
      context: M2ProductFunctionPreparedContextV1 | undefined,
      stage: M2ProductFunctionStageV1,
    ): M2ProductFunctionTerminalV1 | Readonly<{ kind: "completed-model"; terminal: M2ProductFunctionModelCompletedV1; context: M2ProductFunctionPreparedContextV1 }> => {
      if (terminal.kind === "completed") {
        if (context === undefined) return recon(stage);
        return Object.freeze({ kind: "completed-model" as const, terminal, context });
      }
      if (terminal.kind === "failed") {
        const mapped = mapWithoutContextFailure(terminal.code);
        const evidence = context === undefined
          ? pairFrom(
            catalog,
            terminal.operationRef,
            terminal.attemptRef,
            preparedCommandFingerprint,
            callerInputFingerprint,
            terminal.code,
            terminal.receiptDigest,
          )
          : fullEvidenceFromFailedOrCancelledV1({
            functionRef: catalog.functionRef,
            inputContractRef: catalog.inputContractRef,
            outputContractRef: catalog.outputContractRef,
            context,
            terminal,
          });
        return failed(mapped.functionCode, mapped.issueRefs, evidence, terminal.receiptDigest);
      }
      if (terminal.kind === "cancelled") {
        const evidence = context === undefined
          ? pairFrom(
            catalog,
            terminal.operationRef,
            terminal.attemptRef,
            preparedCommandFingerprint,
            callerInputFingerprint,
            terminal.code,
            terminal.receiptDigest,
          )
          : fullEvidenceFromFailedOrCancelledV1({
            functionRef: catalog.functionRef,
            inputContractRef: catalog.inputContractRef,
            outputContractRef: catalog.outputContractRef,
            context,
            terminal,
          });
        return cancelled(
          terminal.code === "MODEL_TIMEOUT" ? "FUNCTION_TIMEOUT" : "FUNCTION_CANCELLED",
          evidence,
          terminal.receiptDigest,
        );
      }
      const reconStage = stage === "model_prepare" ? "model_prepare" : mapResumeReconciliationStageV1(terminal.stage);
      const evidence = context === undefined
        ? (terminal.attemptRef === undefined ? undefined : pairFrom(
          catalog,
          terminal.operationRef,
          terminal.attemptRef,
          preparedCommandFingerprint,
          callerInputFingerprint,
          "RECONCILIATION_REQUIRED",
          terminal.receiptDigest,
        ))
        : fullEvidenceFromFailedOrCancelledV1({
          functionRef: catalog.functionRef,
          inputContractRef: catalog.inputContractRef,
          outputContractRef: catalog.outputContractRef,
          context,
          terminal: Object.freeze({
            schemaVersion: 1 as const,
            kind: "failed" as const,
            operationRef: terminal.operationRef,
            attemptRef: terminal.attemptRef,
            code: "RECONCILIATION_REQUIRED",
            resultResourceRefs: terminal.inspectRefs?.resultResourceRefs ?? Object.freeze([]),
            usageReceiptRefs: terminal.inspectRefs?.usageReceiptRefs ?? Object.freeze([]),
            receiptDigest: terminal.receiptDigest,
          }),
        });
      return recon(reconStage, evidence, terminal.receiptDigest);
    };

    if (prepareResult.kind === "terminal") {
      const mapped = mapModelTerminal(prepareResult.terminal, prepareResult.context, "model_prepare");
      if ("kind" in mapped && mapped.kind === "completed-model") {
        return finishCompleted(mapped.terminal, mapped.context);
      }
      return mapped as M2ProductFunctionTerminalV1;
    }

    if (prepareResult.kind === "abandoned") {
      const evidence = partialEvidenceV1({
        context: prepareResult.context,
        functionRef: catalog.functionRef,
        inputContractRef: catalog.inputContractRef,
        outputContractRef: catalog.outputContractRef,
        dispositionDigest: prepareResult.dispositionDigest,
      });
      if (prepareResult.disposition === "input_source_failed") {
        return failed("PROMPT_BUILDER_THREW", emptyIssues(), evidence, prepareResult.dispositionDigest);
      }
      if (prepareResult.disposition === "input_source_invalid") {
        return failed("PROMPT_OUTPUT_INVALID", emptyIssues(), evidence, prepareResult.dispositionDigest);
      }
      if (prepareResult.disposition === "input_source_cancelled") {
        return cancelled("FUNCTION_CANCELLED", evidence, prepareResult.dispositionDigest);
      }
      return cancelled("PROMPT_BUILDER_TIMEOUT", evidence, prepareResult.dispositionDigest);
    }

    const ready = prepareResult;
    const abandon = async (
      disposition: M2ProductFunctionAbandonDispositionV1,
      reasonDigest: `sha256:${string}`,
    ): Promise<`sha256:${string}` | undefined> => {
      try {
        const abandonedRaw = await invoke(captured.modelAbandon, captured.modelReceiver, Object.freeze({
          schemaVersion: 1,
          continuation: ready.continuation,
          context: ready.context,
          callerInputFingerprint,
          disposition,
          reasonDigest,
        }));
        const decodedAbandon = decodeM2ProductFunctionPrepareResultV1(abandonedRaw);
        return decodedAbandon?.kind === "abandoned" ? decodedAbandon.dispositionDigest : reasonDigest;
      } catch {
        return undefined;
      }
    };

    const builderBudget = remainingMs(operationDeadline, nowMs());
    const builderMs = builderBudget < definition.timeouts.builderMs ? builderBudget : definition.timeouts.builderMs;
    const invocation = Object.freeze({
      functionRef: catalog.functionRef,
      inputContractRef: catalog.inputContractRef,
      outputContractRef: catalog.outputContractRef,
      value: canonicalInput as never,
      sessionRef: caller.sessionRef,
      operationRef: ready.context.operationRef,
      attemptRef: ready.context.attemptRef,
      modelRef: ready.context.modelRef,
      modelResolutionSource: ready.context.source,
      modelResolutionReceiptDigest: ready.context.resolutionReceiptDigest,
      signal: caller.signal ?? new AbortController().signal,
    }) satisfies PromptBuilderInvocationV1<never>;
    const built = await withDeadline(
      async (signal) => builder(Object.freeze({ ...invocation, signal })),
      { parent: caller.signal, budgetMs: builderMs, now: nowMs },
    );
    if (built.status === "cancelled") {
      const reasonDigest = digestM2ProductFunctionMessagesV1(Object.freeze([])) ?? callerInputFingerprint;
      const dispositionDigest = await abandon("input_source_cancelled", reasonDigest);
      const evidence = partialEvidenceV1({
        context: ready.context,
        functionRef: catalog.functionRef,
        inputContractRef: catalog.inputContractRef,
        outputContractRef: catalog.outputContractRef,
        ...(dispositionDigest === undefined ? {} : { dispositionDigest }),
      });
      return cancelled("FUNCTION_CANCELLED", evidence, dispositionDigest ?? reasonDigest);
    }
    if (built.status === "timeout") {
      const reasonDigest = digestM2ProductFunctionMessagesV1(Object.freeze([])) ?? callerInputFingerprint;
      const dispositionDigest = await abandon("input_source_timed_out", reasonDigest);
      const evidence = partialEvidenceV1({
        context: ready.context,
        functionRef: catalog.functionRef,
        inputContractRef: catalog.inputContractRef,
        outputContractRef: catalog.outputContractRef,
        ...(dispositionDigest === undefined ? {} : { dispositionDigest }),
      });
      return cancelled("PROMPT_BUILDER_TIMEOUT", evidence, dispositionDigest ?? reasonDigest);
    }
    if (built.status === "error") {
      const reasonDigest = digestM2ProductFunctionMessagesV1(Object.freeze([])) ?? callerInputFingerprint;
      const dispositionDigest = await abandon("input_source_failed", reasonDigest);
      const evidence = partialEvidenceV1({
        context: ready.context,
        functionRef: catalog.functionRef,
        inputContractRef: catalog.inputContractRef,
        outputContractRef: catalog.outputContractRef,
        ...(dispositionDigest === undefined ? {} : { dispositionDigest }),
      });
      return failed("PROMPT_BUILDER_THREW", emptyIssues(), evidence, dispositionDigest ?? reasonDigest);
    }
    const promptOutput = decodePromptBuilderOutputV1(built.value);
    if (promptOutput === undefined) {
      const reasonDigest = digestM2ProductFunctionMessagesV1(Object.freeze([])) ?? callerInputFingerprint;
      const dispositionDigest = await abandon("input_source_invalid", reasonDigest);
      const evidence = partialEvidenceV1({
        context: ready.context,
        functionRef: catalog.functionRef,
        inputContractRef: catalog.inputContractRef,
        outputContractRef: catalog.outputContractRef,
        ...(dispositionDigest === undefined ? {} : { dispositionDigest }),
      });
      return failed("PROMPT_OUTPUT_INVALID", emptyIssues(), evidence, dispositionDigest ?? reasonDigest);
    }
    const messagesFingerprint = digestM2ProductFunctionMessagesV1(promptOutput.messages);
    if (messagesFingerprint === undefined) {
      const dispositionDigest = await abandon("input_source_invalid", callerInputFingerprint);
      const evidence = partialEvidenceV1({
        context: ready.context,
        functionRef: catalog.functionRef,
        inputContractRef: catalog.inputContractRef,
        outputContractRef: catalog.outputContractRef,
        ...(dispositionDigest === undefined ? {} : { dispositionDigest }),
      });
      return failed("PROMPT_OUTPUT_INVALID", emptyIssues(), evidence, dispositionDigest);
    }

    const resumeBudget = remainingMs(operationDeadline, nowMs());
    if (caller.signal?.aborted) {
      const dispositionDigest = await abandon("input_source_cancelled", messagesFingerprint);
      const evidence = partialEvidenceV1({
        context: ready.context,
        functionRef: catalog.functionRef,
        inputContractRef: catalog.inputContractRef,
        outputContractRef: catalog.outputContractRef,
        ...(dispositionDigest === undefined ? {} : { dispositionDigest }),
      });
      return cancelled("FUNCTION_CANCELLED", evidence, dispositionDigest ?? messagesFingerprint);
    }
    if (resumeBudget <= 0) {
      const dispositionDigest = await abandon("input_source_timed_out", messagesFingerprint);
      const evidence = partialEvidenceV1({
        context: ready.context,
        functionRef: catalog.functionRef,
        inputContractRef: catalog.inputContractRef,
        outputContractRef: catalog.outputContractRef,
        ...(dispositionDigest === undefined ? {} : { dispositionDigest }),
      });
      return cancelled("FUNCTION_TIMEOUT", evidence, dispositionDigest ?? messagesFingerprint);
    }

    const resumeInput = caller.signal === undefined
      ? Object.freeze({
        schemaVersion: 1 as const,
        continuation: ready.continuation,
        context: ready.context,
        callerInputFingerprint,
        messages: promptOutput.messages,
      })
      : Object.freeze({
        schemaVersion: 1 as const,
        continuation: ready.continuation,
        context: ready.context,
        callerInputFingerprint,
        messages: promptOutput.messages,
        signal: caller.signal,
      });

    const resumed = await withDeadline(
      async () => invoke(captured.modelResume, captured.modelReceiver, resumeInput),
      { parent: caller.signal, budgetMs: resumeBudget, now: nowMs },
    );
    if (resumed.status === "cancelled") {
      return cancelled("FUNCTION_CANCELLED", partialEvidenceV1({
        context: ready.context,
        functionRef: catalog.functionRef,
        inputContractRef: catalog.inputContractRef,
        outputContractRef: catalog.outputContractRef,
      }), messagesFingerprint);
    }
    if (resumed.status === "timeout") {
      return cancelled("FUNCTION_TIMEOUT", partialEvidenceV1({
        context: ready.context,
        functionRef: catalog.functionRef,
        inputContractRef: catalog.inputContractRef,
        outputContractRef: catalog.outputContractRef,
      }), messagesFingerprint);
    }
    if (resumed.status === "error") {
      return mapCodedThrow(resumed.error, true);
    }
    const resumeTerminal = decodeM2ProductFunctionModelTerminalV1(resumed.value);
    if (resumeTerminal === undefined) {
      return recon("model_resume", partialEvidenceV1({
        context: ready.context,
        functionRef: catalog.functionRef,
        inputContractRef: catalog.inputContractRef,
        outputContractRef: catalog.outputContractRef,
      }));
    }
    const mappedResume = mapModelTerminal(resumeTerminal, ready.context, "model_resume");
    if ("kind" in mappedResume && mappedResume.kind === "completed-model") {
      return finishCompleted(mappedResume.terminal, mappedResume.context);
    }
    return mappedResume as M2ProductFunctionTerminalV1;

    async function finishCompleted(
      terminal: M2ProductFunctionModelCompletedV1,
      context: M2ProductFunctionPreparedContextV1,
    ): Promise<M2ProductFunctionTerminalV1> {
      const evidence = fullEvidenceFromCompletedV1({
        functionRef: catalog.functionRef,
        inputContractRef: catalog.inputContractRef,
        outputContractRef: catalog.outputContractRef,
        context,
        terminal,
      });
      let handle: M2ProductFunctionResultResourceHandleV1;
      try {
        handle = await invoke(
          captured.inspectResultResource,
          captured.sessionReceiver,
          terminal.resultResourceRef,
        );
      } catch {
        return recon("result_resource", evidence, terminal.receiptDigest);
      }
      const snapshot = handle.snapshot;
      if (
        snapshot.state !== "published" ||
        !isJsonCompatibleResourceKindV1(snapshot.kind) ||
        !snapshotSessionMatchesV1(snapshot.sessionRef, caller.sessionRef) ||
        !snapshotAttemptMatchesV1(snapshot.producedByAttemptRef, terminal.attemptRef) ||
        typeof snapshot.byteLength !== "number" ||
        !Number.isSafeInteger(snapshot.byteLength) ||
        snapshot.byteLength < 0
      ) {
        return recon("result_resource", evidence, terminal.receiptDigest);
      }
      const limit = resourceReadLimitV1({
        snapshotByteLength: snapshot.byteLength,
        contractMaxValueBytes: catalog.compiledOutput.definition.limits.maxValueBytes,
        resultPolicyBytes: resultPolicyByteLimitV1(definition),
      });
      if (snapshot.byteLength > limit) {
        return recon("result_resource", evidence, terminal.receiptDigest);
      }
      const chunks: Uint8Array[] = [];
      let offset = 0;
      try {
        while (offset < snapshot.byteLength) {
          const remaining = snapshot.byteLength - offset;
          const length = remaining < M2_PRODUCT_FUNCTION_MAX_RANGE_BYTES
            ? remaining
            : M2_PRODUCT_FUNCTION_MAX_RANGE_BYTES;
          const stream = handle.read(Object.freeze({
            range: Object.freeze({ offset, length }),
            ...(caller.signal === undefined ? {} : { signal: caller.signal }),
          }));
          for await (const chunk of stream) {
            chunks.push(Uint8Array.from(chunk));
          }
          offset += length;
        }
      } catch {
        return recon("result_resource", evidence, terminal.receiptDigest);
      }
      let total = 0;
      for (const chunk of chunks) total += chunk.byteLength;
      if (total !== snapshot.byteLength) {
        return recon("result_resource", evidence, terminal.receiptDigest);
      }
      const body = new Uint8Array(total);
      let written = 0;
      for (const chunk of chunks) {
        body.set(chunk, written);
        written += chunk.byteLength;
      }
      const contentDigest = sha256Digest(body);
      if (contentDigest !== snapshot.contentDigest) {
        return recon("result_resource", evidence, terminal.receiptDigest);
      }
      const parsed = parseAndValidateJsonValueV1({
        source: body,
        contract: catalog.compiledOutput,
      });
      if (parsed.status === "invalid") {
        return failed(
          "FUNCTION_OUTPUT_INVALID",
          schemaIssuesFromValidationV1(parsed.receipt.issues),
          evidence,
          parsed.receipt.receiptDigest,
        );
      }
      const outputValue = parsed.value;
      const outputReceiptDigest = parsed.receipt.receiptDigest;
      if (validatorLease !== undefined) {
        const validatorBudget = remainingMs(operationDeadline, nowMs());
        const validatorMs = validatorBudget < definition.timeouts.validatorMs
          ? validatorBudget
          : definition.timeouts.validatorMs;
        const descriptor = validatorLease.descriptor;
        const validated = await withDeadline(async (signal) => {
          if (descriptor.kind === "product_function_v1") {
            const validator = validatorLease.validator as ProductFunctionSemanticValidatorV1<never, never>;
            return validator(Object.freeze({
              output: outputValue as never,
              input: canonicalInput as never,
              context: Object.freeze({
                consumer: "product_function" as const,
                functionRef: catalog.functionRef,
                operationRef: terminal.operationRef,
                attemptRef: terminal.attemptRef,
                resolution: Object.freeze({
                  schemaVersion: 1 as const,
                  modelRef: context.modelRef,
                  source: context.source,
                  resolutionReceiptDigest: context.resolutionReceiptDigest,
                }),
                signal,
              }),
            }));
          }
          const validator = validatorLease.validator as OutputOnlySemanticValidatorV1<never>;
          return validator(Object.freeze({
            output: outputValue as never,
            context: Object.freeze({
              consumer: "product_function" as const,
              operationRef: terminal.operationRef,
              attemptRef: terminal.attemptRef,
              resolution: Object.freeze({
                schemaVersion: 1 as const,
                modelRef: context.modelRef,
                source: context.source,
                resolutionReceiptDigest: context.resolutionReceiptDigest,
              }),
              signal,
            }),
          }));
        }, { parent: caller.signal, budgetMs: validatorMs, now: nowMs });
        if (validated.status === "cancelled") {
          return cancelled("FUNCTION_CANCELLED", evidence, outputReceiptDigest);
        }
        if (validated.status === "timeout") {
          return cancelled("VALIDATOR_TIMEOUT", evidence, outputReceiptDigest);
        }
        if (validated.status === "error") {
          return failed("VALIDATOR_THREW", emptyIssues(), evidence, outputReceiptDigest);
        }
        if (!Array.isArray(validated.value)) {
          return failed("FUNCTION_OUTPUT_INVALID", emptyIssues(), evidence, outputReceiptDigest);
        }
        const errors: ValidationIssue[] = [];
        for (const issue of validated.value) {
          if (typeof issue !== "object" || issue === null) continue;
          const severity = Object.getOwnPropertyDescriptor(issue, "severity");
          if (severity !== undefined && "value" in severity && severity.value === "warning") continue;
          const code = Object.getOwnPropertyDescriptor(issue, "code");
          const path = Object.getOwnPropertyDescriptor(issue, "path");
          if (code !== undefined && "value" in code && typeof code.value === "string" &&
            path !== undefined && "value" in path && typeof path.value === "string") {
            errors.push(Object.freeze({
              code: code.value,
              path: path.value,
              severity: "error",
            }));
          }
        }
        if (errors.length > 0) {
          return failed(
            "FUNCTION_OUTPUT_INVALID",
            boundM2ProductFunctionIssueRefsV1(errors),
            evidence,
            outputReceiptDigest,
          );
        }
      }
      return completedM2ProductFunctionTerminalV1({
        value: outputValue,
        evidence,
        outputValidationReceiptDigest: outputReceiptDigest,
        relatedDigest: outputReceiptDigest,
      });
    }
  };

  return Object.freeze({ run });
}
