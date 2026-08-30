import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AtomicStorePort, CanonicalStoreData, LeaseStorePort, StoreCommit, StoreCommitReceipt, StoreGet, StoreList, StoredEnvelope } from "../../src/host/contract.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type RuntimeIdentity } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { createM2AcceptedModelRuntimeBindingV1, createM2ModelCallSourceV1 } from "../../src/model/adapters/m2-model-call-source.js";
import { computeM2ModelCallPreparedTerminalProofV1, computeM2ModelCallSettlementIntentFingerprintV1, computeM2ModelCallTerminalDigestV1, computeModelNetworkDispatchFingerprintV1, computeModelNetworkGuardDigestV1, createTokenUsageObservationV1, prepareUsageReceiptV2, type ModelResolutionReceiptV1 } from "../../src/model/core/index.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createOperationApplicationService, type OperationApplicationService } from "../../src/session/core/application/operation-service.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

const D = `sha256:${"1".repeat(64)}`;
const OTHER = `sha256:${"2".repeat(64)}`;
const SESSION = Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 });
const OPERATION = Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 });
const OPERATION_ATTEMPT = Object.freeze({ ...OPERATION, revision: 2 });
const OPERATION_DISPATCHED = Object.freeze({ ...OPERATION, revision: 3 });
const OPERATION_SETTLED = Object.freeze({ ...OPERATION, revision: 4 });
const ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "attempt-1", revision: 1 });
const ATTEMPT_DISPATCHED = Object.freeze({ ...ATTEMPT, revision: 2 });
const ATTEMPT_SETTLED = Object.freeze({ ...ATTEMPT, revision: 3 });
const MODEL: ExactRef<"model"> = Object.freeze({ kind: "model", id: "model-1", revision: 1 });
const ADAPTER_REF = Object.freeze({ kind: "provider-adapter" as const, id: `provider-adapter:${"2".repeat(64)}`, revision: 1 });
const CREDENTIAL = Object.freeze({ kind: "credential" as const, id: "credential-1", revision: 1 });
const EFFECT = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const CURRENT_EFFECT = Object.freeze({ ...EFFECT, revision: 3 });
const FENCE = Object.freeze({ kind: "dispatch-fence" as const, id: "fence-1", revision: 1 });
const LEASE = Object.freeze({ kind: "sandbox-lease" as const, id: "lease-1", revision: 1 });
const POLICY = Object.freeze({ kind: "policy-receipt" as const, id: "policy-1", revision: 1 });
const PREPARATION = Object.freeze({ kind: "model-network-preparation" as const, id: "mnprep:production", revision: 1 });
const DISPATCH = Object.freeze({ kind: "model-network-dispatch" as const, id: "mndisp:attempt-1", revision: 2 });
const RESULT = Object.freeze({ kind: "result-resource" as const, id: "result-1", revision: 1 });
const RESULT_TWO = Object.freeze({ kind: "result-resource" as const, id: "result-2", revision: 1 });
const USAGE = Object.freeze({ kind: "usage-receipt" as const, id: "usage-1", revision: 1 });
const USAGE_TWO = Object.freeze({ kind: "usage-receipt" as const, id: "usage-2", revision: 1 });
const TOOL = Object.freeze({ kind: "tool" as const, id: "tool_model_search", revision: 1 });
const BUNDLE = Object.freeze({ kind: "frozen-resource-bundle" as const, id: "bundle-tools-1", revision: 1 });
const CONTRACT = Object.freeze({ kind: "contract" as const, id: "contract.model.output", revision: 1 });
const COMPILED_SCHEMA = (JSON.parse(readFileSync(new URL("../fixtures/item-05/compiled-schema-v1.json", import.meta.url), "utf8")) as { cases: readonly Readonly<{ caseId: string; input: unknown }>[] }).cases.find((entry) => entry.caseId === "valid-scalar-null")!.input as any;
const TOOL_ENTRY = Object.freeze({ ref: TOOL, revision: 1, name: TOOL.id, description: "Search", inputSchemaFingerprint: COMPILED_SCHEMA.schemaFingerprint, outputSchemaFingerprint: COMPILED_SCHEMA.schemaFingerprint, snapshotDigest: D, useDigest: D });

type ReceiptDrift = Readonly<{
  resource?: "artifactFingerprint" | "contentDigest" | "byteLength";
  usage?: "operationRef" | "attemptRef" | "terminalFingerprint" | "resolutionReceiptDigest" | "frozenBundleRef" | "frozenBundleReceiptDigest" | "modelRef" | "modelFingerprint" | "providerId" | "adapterRef" | "adapterDescriptorDigest";
  mark?: "throw" | "replayed" | "no_change";
  artifactTerminal?: "failed" | "cancelled";
  artifactCancellationReason?: "caller" | "connect_timeout" | "idle_timeout" | "total_timeout";
  providerLease?: "missing" | "malformed-adapter";
  prepareUseReceiptDigest?: "drift";
  initialAttempt?: "missing";
  preparedProofDrift?: "command" | "caller" | "resolution" | "terminal" | "legacy-intent";
  replayTerminal?: unknown;
  replayError?: string;
  authorityWindow?: "loss-before-commit" | "commit-before-loss";
  settleWindow?: "loss-before-commit" | "commit-before-loss";
  settleDoubleFailure?: true;
}>;

type CancellationCase = Readonly<{
  reason: NonNullable<ReceiptDrift["artifactCancellationReason"]>;
  code: "MODEL_CANCELLED" | "MODEL_TIMEOUT";
}>;

type PreparedTerminalCase = Readonly<{
  label: string;
  artifactTerminal?: "failed" | "cancelled";
  cancellationReason?: NonNullable<ReceiptDrift["artifactCancellationReason"]>;
  expectedKind: "completed" | "failed" | "cancelled";
  expectedCode?: "PROVIDER_ERROR" | "MODEL_CANCELLED" | "MODEL_TIMEOUT";
  window?: "loss-before-commit" | "commit-before-loss";
}>;

type ProviderLeaseCase = NonNullable<ReceiptDrift["providerLease"]>;
type SettlementLossWindow = NonNullable<ReceiptDrift["settleWindow"]>;
type PreparedProofDrift = NonNullable<ReceiptDrift["preparedProofDrift"]>;

const CANCELLATION_CASES: readonly CancellationCase[] = Object.freeze([
  Object.freeze({ reason: "caller", code: "MODEL_CANCELLED" }),
  Object.freeze({ reason: "connect_timeout", code: "MODEL_TIMEOUT" }),
  Object.freeze({ reason: "idle_timeout", code: "MODEL_TIMEOUT" }),
  Object.freeze({ reason: "total_timeout", code: "MODEL_TIMEOUT" }),
]);

const PREPARED_TERMINAL_BASE_CASES: readonly PreparedTerminalCase[] = Object.freeze([
  Object.freeze({ label: "completed", expectedKind: "completed" }),
  Object.freeze({ label: "failed", artifactTerminal: "failed", expectedKind: "failed", expectedCode: "PROVIDER_ERROR" }),
  Object.freeze({ label: "caller", artifactTerminal: "cancelled", cancellationReason: "caller", expectedKind: "cancelled", expectedCode: "MODEL_CANCELLED" }),
  Object.freeze({ label: "connect_timeout", artifactTerminal: "cancelled", cancellationReason: "connect_timeout", expectedKind: "cancelled", expectedCode: "MODEL_TIMEOUT" }),
  Object.freeze({ label: "idle_timeout", artifactTerminal: "cancelled", cancellationReason: "idle_timeout", expectedKind: "cancelled", expectedCode: "MODEL_TIMEOUT" }),
  Object.freeze({ label: "total_timeout", artifactTerminal: "cancelled", cancellationReason: "total_timeout", expectedKind: "cancelled", expectedCode: "MODEL_TIMEOUT" }),
]);

const PREPARED_RESPONSE_LOSS_CASES: readonly PreparedTerminalCase[] = Object.freeze(PREPARED_TERMINAL_BASE_CASES.slice(0, 4).flatMap((row) => [
  Object.freeze({ ...row, window: "loss-before-commit" }),
  Object.freeze({ ...row, window: "commit-before-loss" }),
]));

const PREPARED_TERMINAL_CASES: readonly PreparedTerminalCase[] = Object.freeze([
  ...PREPARED_TERMINAL_BASE_CASES,
  ...PREPARED_RESPONSE_LOSS_CASES,
]);

const PROVIDER_LEASE_CASES: readonly ProviderLeaseCase[] = Object.freeze(["missing", "malformed-adapter"]);
const SETTLEMENT_LOSS_WINDOWS: readonly SettlementLossWindow[] = Object.freeze(["loss-before-commit", "commit-before-loss"]);
const PREPARED_PROOF_DRIFTS: readonly PreparedProofDrift[] = Object.freeze(["command", "caller", "resolution", "terminal", "legacy-intent"]);

function wireDigest(body: Uint8Array) {
  const prefix = new TextEncoder().encode("prologue-provider-wire-body-v1\0");
  const bytes = new Uint8Array(prefix.length + body.length); bytes.set(prefix); bytes.set(body, prefix.length);
  return sha256Digest(bytes);
}

function authorityRef(idempotencyKey: string) {
  const tag = new TextEncoder().encode("prologue-m2-model-authority-binding-ref-v1\0");
  const value = new TextEncoder().encode(idempotencyKey);
  const frame = new Uint8Array(4 + value.length); new DataView(frame.buffer).setUint32(0, value.length, false); frame.set(value, 4);
  const bytes = new Uint8Array(tag.length + frame.length); bytes.set(tag); bytes.set(frame, tag.length);
  return Object.freeze({ kind: "model-network-authority-binding" as const, id: `m2authority.${sha256Digest(bytes).slice(7)}`, revision: 1 });
}

function startInput(provider: "openai" | "anthropic", attemptId = ATTEMPT.id) {
  return Object.freeze({ schemaVersion: 1 as const, sessionRef: SESSION, operationId: OPERATION.id, attemptId, selection: Object.freeze({ kind: "purpose", purpose: provider }), requiredCapabilities: Object.freeze({ schemaVersion: 1, input: Object.freeze(["text"]), toolCalls: true, nativeStructuredOutput: true, reasoning: "none", options: Object.freeze({ seed: false, parallelToolCalls: false }) }), messages: Object.freeze([Object.freeze({ role: "user", parts: Object.freeze([Object.freeze({ kind: "text", text: "hello" })]) })]), options: Object.freeze({ toolChoice: Object.freeze({ kind: "exact_tool", toolRef: TOOL }) }), structuredMode: Object.freeze({ kind: "native_required", outputContract: CONTRACT }), timeouts: Object.freeze({ connectMs: 1000, idleMs: 1000, totalMs: 5000 }), idempotencyKey: `call-${provider}`, frozenTools: Object.freeze({ bundle: Object.freeze({ schemaVersion: 1 as const, bundleRef: BUNDLE, receiptDigest: D, capabilityContextDigest: D, entries: Object.freeze([TOOL_ENTRY]) }), tools: Object.freeze([Object.freeze({ ref: TOOL, name: TOOL.id, description: "Search", inputSchemaFingerprint: COMPILED_SCHEMA.schemaFingerprint, outputSchemaFingerprint: COMPILED_SCHEMA.schemaFingerprint })]) }) });
}

function preparedInput(provider: "openai" | "anthropic") {
  const { messages, ...input } = startInput(provider);
  void messages;
  return Object.freeze({ ...input, callerInputFingerprint: D as `sha256:${string}` });
}

function authorityTarget(provider: "openai" | "anthropic") {
  return Object.freeze({
    kind: "network" as const,
    origin: provider === "anthropic" ? "https://api.anthropic.com" : "https://api.openai.com",
  });
}

type ActualOperationHarness = Readonly<{
  service: OperationApplicationService;
  reopen(suffix: string): OperationApplicationService;
  counts(): Readonly<{ commitInvocations: number; durableMutations: number }>;
}>;

type ActualOperationFault = Readonly<{
  stage: "mark" | "settle";
  window: "loss-before-commit" | "commit-before-loss" | "double-before-commit";
  commitOrdinal?: number;
}>;

function actualOperationHarness(label: string, fault?: ActualOperationFault): ActualOperationHarness {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: `owner-${label}`,
    runtimeInstanceId: `runtime-${label}`,
    namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: `owner-${label}` }),
  });
  let leaseTime = 100;
  let operationTime = 200;
  let operationCommits = 0;
  let durableMutations = 0;
  const leaseKernel = createLeaseStoreKernel({
    clock: Object.freeze({ now: () => {
      leaseTime += 1;
      return Object.freeze({ wallTimeMs: leaseTime, monotonicMs: leaseTime, clockFingerprint: `clock-lease-${label}` });
    } }),
  });
  const atomicKernel = createAtomicStoreKernel({ cursorEpoch: D, assertCurrentFence: leaseKernel.assertCurrentFence });
  const atomicStore: AtomicStorePort = Object.freeze({
    get: async <T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> => atomicKernel.get(input),
    list: async <T extends CanonicalStoreData>(input: StoreList<T>) => atomicKernel.list(input),
    commit: async <T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> => {
      operationCommits += 1;
      const faultCommit = fault?.commitOrdinal ?? (fault?.stage === "mark" ? 3 : 4);
      if ((fault?.window === "loss-before-commit" && operationCommits === faultCommit)
        || (fault?.window === "double-before-commit" && (operationCommits === faultCommit || operationCommits === faultCommit + 1))) {
        throw Object.freeze(Object.assign(new Error("STORAGE_UNAVAILABLE"), { code: "STORAGE_UNAVAILABLE" }));
      }
      const receipt = await atomicKernel.commit(input);
      durableMutations += 1;
      if (fault?.window === "commit-before-loss" && operationCommits === faultCommit) {
        throw Object.freeze(Object.assign(new Error("STORAGE_UNAVAILABLE"), { code: "STORAGE_UNAVAILABLE" }));
      }
      return receipt;
    },
  });
  const leaseStore: LeaseStorePort = Object.freeze({
    acquire: (input) => leaseKernel.acquire(input),
    renew: (input) => leaseKernel.renew(input),
    release: (input) => leaseKernel.release(input),
  });
  const repository = createOperationRepository({ runtimeIdentity, atomicStore, leaseStore });
  const effects = Object.freeze({ sampleClock: () => {
    operationTime += 1;
    return Object.freeze({ wallTimeMs: operationTime, monotonicMs: operationTime, clockFingerprint: `clock-operation-${label}` });
  } });
  const serviceFor = (suffix: string) => createOperationApplicationService({
    runtimeIdentity: Object.freeze({ ...runtimeIdentity, runtimeInstanceId: `runtime-${label}-${suffix}` }),
    repository: createOperationRepository({ runtimeIdentity: Object.freeze({ ...runtimeIdentity, runtimeInstanceId: `runtime-${label}-${suffix}` }), atomicStore, leaseStore }),
    effects,
  });
  return Object.freeze({
    service: createOperationApplicationService({ runtimeIdentity, repository, effects }),
    reopen: serviceFor,
    counts: () => Object.freeze({ commitInvocations: operationCommits, durableMutations }),
  });
}

function reopenedOwner(owner: ActualOperationHarness, suffix: string): ActualOperationHarness {
  return Object.freeze({ service: owner.reopen(suffix), reopen: owner.reopen, counts: owner.counts });
}

function preparedTerminalBinding(command: any): Readonly<Record<string, unknown>> {
  if (command.outcome.kind === "completed") {
    return Object.freeze({
      kind: "completed",
      terminalResult: command.outcome.terminalResultRef,
      resultResourceRefs: command.resultResourceRefs,
      usageReceiptRefs: command.usageReceiptRefs,
      usageReceiptDigests: command.usageReceiptDigests,
    });
  }
  if (command.outcome.kind === "failed") {
    return Object.freeze({
      kind: "failed",
      errorCode: command.outcome.errorCode,
      resultResourceRefs: command.resultResourceRefs,
      usageReceiptRefs: command.usageReceiptRefs,
      usageReceiptDigests: command.usageReceiptDigests,
    });
  }
  return Object.freeze({
    kind: "cancelled",
    reasonCode: command.outcome.reasonCode,
    resultResourceRefs: command.resultResourceRefs,
    usageReceiptRefs: command.usageReceiptRefs,
    usageReceiptDigests: command.usageReceiptDigests,
  });
}

function preparedProofFor(
  command: any,
  preparedCommandFingerprint: `sha256:${string}`,
  drift: NonNullable<ReceiptDrift["preparedProofDrift"]>,
): `sha256:${string}` {
  const terminalBinding = preparedTerminalBinding(command);
  const proof = computeM2ModelCallPreparedTerminalProofV1(Object.freeze([
    drift === "command" ? OTHER : preparedCommandFingerprint,
    drift === "caller" ? OTHER : D,
    SESSION,
    OPERATION.id,
    ATTEMPT.id,
    Object.freeze([MODEL, "purpose_binding", drift === "resolution" ? OTHER : D]),
    drift === "terminal"
      ? Object.freeze({ ...terminalBinding, resultResourceRefs: Object.freeze([RESULT_TWO]) })
      : terminalBinding,
  ]));
  if (!proof) throw new Error("prepared proof fixture is invalid");
  return proof;
}

function legacySettlementIntentFor(command: any): `sha256:${string}` {
  const preimage = command.outcome.kind === "completed"
    ? Object.freeze([1, "settle-attempt", "completed", command.operationRef, command.attemptRef, command.outcome.terminalResultRef, command.resultResourceRefs, command.usageReceiptRefs, command.usageReceiptDigests])
    : command.outcome.kind === "failed"
      ? Object.freeze([1, "settle-attempt", "failed", command.operationRef, command.attemptRef, command.outcome.errorCode, false, true, command.resultResourceRefs, command.usageReceiptRefs, command.usageReceiptDigests])
      : Object.freeze([1, "settle-attempt", "cancelled", command.operationRef, command.attemptRef, command.outcome.reasonCode, command.resultResourceRefs, command.usageReceiptRefs, command.usageReceiptDigests]);
  const fingerprint = computeM2ModelCallSettlementIntentFingerprintV1(preimage);
  if (!fingerprint) throw new Error("legacy settlement fixture is invalid");
  return fingerprint;
}

function productionHarness(
  providerId: "openai" | "anthropic",
  inputDirection = false,
  attemptId = ATTEMPT.id,
  drift: ReceiptDrift = Object.freeze({}),
  actualOperations?: ActualOperationHarness,
) {
  const calls: string[] = [];
  const authorityCommands: unknown[] = [];
  const settlementCommands: unknown[] = [];
  const preparedAttempt = Object.freeze({ ...ATTEMPT, id: attemptId });
  const dispatchedAttempt = Object.freeze({ ...ATTEMPT_DISPATCHED, id: attemptId });
  const settledAttempt = Object.freeze({ ...ATTEMPT_SETTLED, id: attemptId });
  const dispatchReceipt = Object.freeze({ ...DISPATCH, id: `mndisp:${attemptId}` });
  let inputFingerprint = D;
  let dispatchFingerprint = D;
  let authorityBindingRef: ReturnType<typeof authorityRef> | undefined;
  let authorityBindingDigest = D;
  let authorityBindingCommitted = false;
  let authorityPrepareCalls = 0;
  let settleCalls = 0;
  let settleMutations = 0;
  const operation = (ref: object, attempts: readonly object[], state = "running") => Object.freeze({ ref, kind: "model_call", sessionRef: SESSION, state, inputFingerprint, attemptRefs: Object.freeze(attempts), createdAtMs: 1, updatedAtMs: 2 });
  const receipt = (commandKind: string, ref: object, attempts: readonly object[], changedAttemptRef?: object) => Object.freeze({ disposition: "applied", commandKind, commandFingerprint: D, committedOperationRef: ref, ...(changedAttemptRef ? { changedAttemptRef } : {}), operation: operation(ref, attempts) });
  const body = new TextEncoder().encode("{}");
  const adapter = {
    descriptor: Object.freeze({ providerId }),
    prepare(input: any) { calls.push("provider.prepare"); expect(input.toolDefinitions).toEqual([expect.objectContaining({ toolRef: TOOL, inputSchema: COMPILED_SCHEMA })]); expect(input.structuredOutput).toEqual({ kind: "native_required", outputContract: CONTRACT, compiledSchema: COMPILED_SCHEMA }); return Object.freeze({ request: Object.freeze({ routeKey: providerId === "anthropic" ? "anthropic.messages.v1" : "openai.chat-completions.v1", method: "POST", publicHeaders: Object.freeze([Object.freeze({ name: "content-type", value: "application/json" })]), body, bodyDigest: wireDigest(body) }), state: Object.freeze({ step: 0 }) }); },
    consume(frame: any, state: any) { calls.push(`provider.consume.${frame.kind}`); if (frame.kind === "response_start") return Object.freeze({ state: Object.freeze({ step: 1 }), events: Object.freeze([Object.freeze({ kind: "started" })]) }); if (frame.kind === "body") return Object.freeze({ state: Object.freeze({ step: 2 }), events: Object.freeze([Object.freeze({ kind: "text_delta", text: "done" })]) }); const terminalEvent = drift.artifactTerminal === "failed" ? Object.freeze({ kind: "failed", failure: Object.freeze({ code: "UNAVAILABLE", retryEligible: false, dispatchKnown: true }) }) : drift.artifactTerminal === "cancelled" ? Object.freeze({ kind: "cancelled", reason: drift.artifactCancellationReason ?? "caller" }) : Object.freeze({ kind: "finished", finishReason: "stop" }); return Object.freeze({ state: Object.freeze({ step: 3 }), events: Object.freeze([Object.freeze({ kind: "usage", inputTokens: 1, outputTokens: 1, provenance: "reported" }), terminalEvent]) }); },
    cancel() { throw new Error("unexpected"); },
    finalize() { calls.push("provider.finalize"); return drift.artifactTerminal === "failed" ? Object.freeze({ terminal: "failed", failure: Object.freeze({ code: "UNAVAILABLE", retryEligible: false, dispatchKnown: true }), resultFingerprint: D }) : drift.artifactTerminal === "cancelled" ? Object.freeze({ terminal: "cancelled", reason: drift.artifactCancellationReason ?? "caller", resultFingerprint: D }) : Object.freeze({ terminal: "finished", finishReason: "stop", usage: Object.freeze({ inputTokens: 1, outputTokens: 1, provenance: "reported" }), resultFingerprint: D }); },
    classify() { return Object.freeze({ code: "UNKNOWN", retryEligible: false, dispatchKnown: true }); },
  };
  const scriptedOperations = Object.freeze({
    async prepare(input: any) { calls.push("operation.prepare"); inputFingerprint = input.inputFingerprint; return receipt("prepare-operation", OPERATION, []); },
    async prepareAttempt(input: any) {
      calls.push("operation.prepareAttempt");
      expect(input.operationRef).toEqual(OPERATION);
      return drift.initialAttempt === "missing"
        ? receipt("prepare-attempt", OPERATION_ATTEMPT, [])
        : receipt("prepare-attempt", OPERATION_ATTEMPT, [preparedAttempt], preparedAttempt);
    },
    async markDispatched(input: any) {
      calls.push("operation.markDispatched");
      expect(input.operationRef).toEqual(OPERATION_ATTEMPT);
      expect(input.attemptRef).toEqual(preparedAttempt);
      dispatchFingerprint = input.dispatchFingerprint;
      if (drift.mark === "throw") throw new Error("mark response lost");
      if (drift.mark === "replayed") return Object.freeze({ disposition: "replayed", commandKind: "mark-dispatched", commandFingerprint: D, committedOperationRef: OPERATION_DISPATCHED, changedAttemptRef: dispatchedAttempt, operation: operation(OPERATION_DISPATCHED, [dispatchedAttempt]) });
      if (drift.mark === "no_change") return Object.freeze({ disposition: "no_change", commandKind: "mark-dispatched", commandFingerprint: D, committedOperationRef: OPERATION_ATTEMPT, operation: operation(OPERATION_ATTEMPT, [preparedAttempt]) });
      return receipt("mark-dispatched", OPERATION_DISPATCHED, [dispatchedAttempt], dispatchedAttempt);
    },
    async settleAttempt(input: any) {
      calls.push("operation.settleAttempt"); settlementCommands.push(input); settleCalls += 1;
      const expectedOperationRef = drift.providerLease ? OPERATION_ATTEMPT : OPERATION_DISPATCHED;
      const expectedAttemptRef = drift.providerLease ? preparedAttempt : dispatchedAttempt;
      expect(input.operationRef).toEqual(expectedOperationRef); expect(input.attemptRef).toEqual(expectedAttemptRef);
      if (drift.settleDoubleFailure && settleCalls <= 2) throw new Error("double settlement failure");
      if (drift.settleWindow && settleCalls === 1) {
        if (drift.settleWindow === "commit-before-loss") settleMutations += 1;
        throw new Error(drift.settleWindow);
      }
      if (drift.settleWindow === "commit-before-loss") {
        return Object.freeze({ disposition: "replayed", commandKind: "settle-attempt", commandFingerprint: D, committedOperationRef: OPERATION_SETTLED, changedAttemptRef: settledAttempt, operation: operation(OPERATION_SETTLED, [settledAttempt]) });
      }
      settleMutations += 1;
      return receipt("settle-attempt", OPERATION_SETTLED, [settledAttempt], settledAttempt);
    },
    async markAttemptUnknown() { throw new Error("unexpected"); }, async cancel() { throw new Error("unexpected"); },
    async replayTerminal(input: unknown) {
      calls.push("operation.replayTerminal");
      const expectedOperationRef = calls.includes("operation.prepareAttempt") ? OPERATION_ATTEMPT : OPERATION;
      expect(input).toStrictEqual(Object.freeze({ schemaVersion: 1, operationRef: expectedOperationRef }));
      if (drift.replayError) throw Object.freeze(Object.assign(new Error(drift.replayError), { code: drift.replayError }));
      if (drift.replayTerminal !== undefined) return drift.replayTerminal;
      throw Object.freeze(Object.assign(new Error("INVALID_TRANSITION"), { code: "INVALID_TRANSITION" }));
    },
    async failAttemptPreparation() {
      calls.push("operation.failAttemptPreparation");
      throw new Error("unexpected operation.failAttemptPreparation");
    },
    async inspectRetryableAttemptFailure(input: unknown) {
      calls.push("operation.inspectRetryable");
      expect(input).toStrictEqual(Object.freeze({ schemaVersion: 1, operationRef: OPERATION }));
      throw Object.freeze(Object.assign(new Error("INVALID_TRANSITION"), { code: "INVALID_TRANSITION" }));
    },
  });
  const operations = actualOperations
    ? Object.freeze({
        async prepare(input: any) { calls.push("operation.prepare"); inputFingerprint = input.inputFingerprint; return actualOperations.service.prepare(input); },
        async prepareAttempt(input: any) { calls.push("operation.prepareAttempt"); return actualOperations.service.prepareAttempt(input); },
        async markDispatched(input: any) { calls.push("operation.markDispatched"); dispatchFingerprint = input.dispatchFingerprint; return actualOperations.service.markDispatched(input); },
        async settleAttempt(input: any) {
          calls.push("operation.settleAttempt");
          settlementCommands.push(input);
          settleCalls += 1;
          const mutationsBefore = actualOperations.counts().durableMutations;
          const command = drift.preparedProofDrift
            ? Object.freeze({
                ...input,
                terminalFingerprint: drift.preparedProofDrift === "legacy-intent"
                  ? legacySettlementIntentFor(input)
                  : preparedProofFor(input, inputFingerprint, drift.preparedProofDrift),
              })
            : input;
          try {
            return await actualOperations.service.settleAttempt(command);
          } finally {
            settleMutations += actualOperations.counts().durableMutations - mutationsBefore;
          }
        },
        async markAttemptUnknown(input: any) { calls.push("operation.markAttemptUnknown"); return actualOperations.service.markAttemptUnknown(input); },
        async cancel(input: any) { calls.push("operation.cancel"); return actualOperations.service.cancel(input); },
        async replayTerminal(input: any) { calls.push("operation.replayTerminal"); return actualOperations.service.replayTerminal(input.operationRef); },
        async failAttemptPreparation(input: any) { calls.push("operation.failAttemptPreparation"); return actualOperations.service.failAttemptPreparation(input); },
        async inspectRetryableAttemptFailure(input: any) { calls.push("operation.inspectRetryable"); return actualOperations.service.inspectRetryableAttemptFailure(input); },
      })
    : scriptedOperations;
  const authority = Object.freeze({
    async prepare(input: any) {
      calls.push("authority.prepare");
      authorityCommands.push(input);
      authorityPrepareCalls += 1;
      expect(input.target).toStrictEqual(authorityTarget(providerId));
      expect(input.dispatch).toEqual({ idempotencyKey: expect.any(String) });
      const guard = computeModelNetworkGuardDigestV1(Object.freeze({ schemaVersion: 1, networkRequestDigest: input.request.networkRequestDigest, credentialUseTokenRef: input.request.credentialUseTokenRef, credentialAuthorizationReceiptDigest: input.request.credentialAuthorizationReceiptDigest, enforcementLeaseRef: LEASE, policyReceiptRef: POLICY, effectRef: EFFECT, targetFingerprint: D, hostCapabilityDigest: input.request.hostCapabilityDigest, expiresAtMs: input.request.expiresAtMs }));
      expect(guard.status).toBe("ok");
      const fingerprint = computeModelNetworkDispatchFingerprintV1(Object.freeze({ schemaVersion: 1, attemptRef: preparedAttempt, dispatchFenceRef: FENCE, networkRequestDigest: input.request.networkRequestDigest, guardDigest: guard.status === "ok" ? guard.value.guardDigest : D }));
      expect(fingerprint.status).toBe("ok");
      dispatchFingerprint = fingerprint.status === "ok" ? fingerprint.value.dispatchFingerprint : D;
      authorityBindingRef = authorityRef(input.dispatch.idempotencyKey);
      const authorized = Object.freeze({ schemaVersion: 1, kind: "authorized", sandboxLeaseRef: LEASE, policyReceiptRef: POLICY, authorityBindingRef, authorityBindingDigest, originalPreparedEffectRef: EFFECT, currentEffectRef: CURRENT_EFFECT, dispatchFenceRef: FENCE, dispatchFingerprint, targetFingerprint: D, authorityDigest: D });
      if (drift.authorityWindow && authorityPrepareCalls === 1) {
        if (drift.authorityWindow === "commit-before-loss") authorityBindingCommitted = true;
        throw new Error(drift.authorityWindow);
      }
      authorityBindingCommitted = true;
      return authorized;
    },
    async inspectBinding() { calls.push("authority.inspectBinding"); if (!authorityBindingCommitted) throw Object.freeze({ code: "MODEL_NETWORK_NOT_FOUND" }); return Object.freeze({ schemaVersion: 1, kind: "binding", authorityBindingRef, authorityBindingDigest, attemptRef: preparedAttempt, sandboxLeaseRef: LEASE, policyReceiptRef: POLICY, originalPreparedEffectRef: EFFECT, dispatchFenceRef: FENCE, dispatchFingerprint, phase: "bound", receiptDigest: D, storeRevision: 1 }); },
    async recoverPrepared() { calls.push("authority.recoverPrepared"); throw new Error("unexpected"); },
    async complete(input: any) { calls.push("authority.complete"); expect(input).not.toHaveProperty("observation"); expect(input.dispatchFingerprint).toBe(dispatchFingerprint); return Object.freeze({ schemaVersion: 1, kind: "settled", outcome: "succeeded", currentEffectRef: CURRENT_EFFECT, effectReceiptRef: Object.freeze({ kind: "effect-receipt", id: "effect-receipt-1", revision: 1 }), storeRevision: 5 }); },
  });
  const host = Object.freeze({
    async prepare(input: any) { calls.push("host.prepare"); expect(Object.keys(input)).toEqual(["schemaVersion", "attemptRef", "routeKey", "profileRef", "networkRequestDigest", "guardDigest", "receiptDigest", "authorityBindingRef", "authorityBindingDigest", "dispatchFingerprint"]); expect(input.attemptRef).toEqual(preparedAttempt); return Object.freeze({ schemaVersion: 1, status: "prepared", ref: PREPARATION, attemptRef: preparedAttempt, routeKey: providerId === "anthropic" ? "anthropic.messages.v1" : "openai.chat-completions.v1", routeProfileRef: input.profileRef, networkRequestDigest: input.networkRequestDigest, guardDigest: input.guardDigest, receiptDigest: input.receiptDigest }); },
    async execute(input: any) { calls.push("host.execute"); expect(Object.keys(input)).toEqual(["schemaVersion", "attemptRef", "ref", "networkRequestDigest", "guardDigest", "receiptDigest", "dispatchFingerprint", "authorityBindingRef", "authorityBindingDigest", "useTokenRef", "credentialRef", "sandboxLeaseRef", "policyReceiptRef", "effectRef", "dispatchFenceRef", "targetFingerprint", "connectTimeoutMs", "idleTimeoutMs", "totalTimeoutMs", "requestBodyDigest", "body"]); expect(input.attemptRef).toEqual(dispatchedAttempt); async function* frames() { yield Object.freeze({ sequence: 0, kind: "response_start", status: 200, publicHeaders: Object.freeze([]) }); yield Object.freeze({ sequence: 1, kind: "body", bytes: new Uint8Array([123]) }); yield Object.freeze({ sequence: 2, kind: "response_end" }); } return Object.freeze({ schemaVersion: 1, status: "dispatched", dispatchReceiptRef: dispatchReceipt, frames: frames() }); },
    async inspect() { calls.push("legacy.inspect"); throw new Error("unexpected"); }, async cancel() { throw new Error("unexpected"); },
  });
  const runtimeIdentity = Object.freeze({ app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }), ownerSubjectId: "owner-1", runtimeInstanceId: "runtime-1", namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-1" }) });
  const binding = createM2AcceptedModelRuntimeBindingV1(Object.freeze({ schemaVersion: 1, runtimeIdentity, verifiedHostIdentity: Object.freeze({ ownerSubjectId: "owner-1", runtimeInstanceId: "runtime-1", hostInstanceId: "host-1", proofRef: "proof-1" }), modelNetworkHost: host, authorityPreparation: authority, effectLineage: Object.freeze({ async inspectCurrent() { calls.push("lineage.inspectCurrent"); return Object.freeze({ status: "ok", value: Object.freeze({ schemaVersion: 1, originalPreparedEffectRef: EFFECT, currentEffectRef: CURRENT_EFFECT, state: "dispatching", sessionRef: SESSION, operationRef: OPERATION_DISPATCHED, inputHash: D, policyReceiptRef: POLICY, fenceRef: FENCE, storeRevision: 3 }) }); } }) }));
  const resultResources = Object.freeze({
    async create(input: any) {
      calls.push("resource.create");
      const exact = {
        schemaVersion: 1 as const,
        resourceRef: RESULT,
        artifactFingerprint: input.artifact.artifactFingerprint,
        contentDigest: input.artifact.text.contentDigest,
        byteLength: input.artifact.text.utf8Bytes,
      };
      if (drift.resource === "artifactFingerprint") return Object.freeze({ ...exact, artifactFingerprint: OTHER });
      if (drift.resource === "contentDigest") return Object.freeze({ ...exact, contentDigest: OTHER });
      if (drift.resource === "byteLength") return Object.freeze({ ...exact, byteLength: exact.byteLength + 1 });
      return Object.freeze(exact);
    },
  });
  const usage = Object.freeze({
    async commit(input: any) {
      calls.push("usage.commit");
      const resolution = {
        resolutionReceiptDigest: drift.usage === "resolutionReceiptDigest" ? OTHER : input.resolution.receipt.receiptDigest,
        frozenBundleRef: drift.usage === "frozenBundleRef" ? Object.freeze({ kind: "frozen-resource-bundle" as const, id: "bundle-foreign", revision: 1 }) : Object.freeze({ kind: "frozen-resource-bundle" as const, id: "bundle-1", revision: 1 }),
        frozenBundleReceiptDigest: drift.usage === "frozenBundleReceiptDigest" ? OTHER : D,
        modelRef: drift.usage === "modelRef" ? Object.freeze({ kind: "model" as const, id: "model-foreign", revision: 1 }) : Object.freeze({ kind: "model" as const, id: "model-1", revision: 1 }),
        modelFingerprint: drift.usage === "modelFingerprint" ? OTHER : D,
        providerId: drift.usage === "providerId" ? (providerId === "openai" ? "anthropic" : "openai") : providerId,
        adapterRef: drift.usage === "adapterRef" ? Object.freeze({ kind: "provider-adapter" as const, id: `provider-adapter:${"9".repeat(64)}`, revision: 1 }) : ADAPTER_REF,
        adapterDescriptorDigest: drift.usage === "adapterDescriptorDigest" ? OTHER : D,
      };
      return prepareUsageReceiptV2(Object.freeze({
        schemaVersion: 2 as const,
        tokenUsage: createTokenUsageObservationV1(Object.freeze({ schemaVersion: 1 as const, provenance: "reported" as const, inputTokens: 1, outputTokens: 1 })),
        operationRef: drift.usage === "operationRef" ? Object.freeze({ ...input.operationRef, revision: input.operationRef.revision + 10 }) : input.operationRef,
        attemptRef: drift.usage === "attemptRef" ? Object.freeze({ ...input.attemptRef, revision: input.attemptRef.revision + 10 }) : input.attemptRef,
        terminalFingerprint: drift.usage === "terminalFingerprint" ? OTHER : input.artifact.artifactFingerprint,
        resolution: Object.freeze(resolution),
        recordedAtMs: 1,
        recordedMonotonicMs: 1,
        clockFingerprint: "clock:test",
      }));
    },
  });
  const resolutionReceipt: ModelResolutionReceiptV1 = Object.freeze({
    schemaVersion: 1,
    sessionRef: SESSION,
    operationRef: OPERATION_ATTEMPT,
    source: "purpose_binding",
    modelRef: MODEL,
    modelFingerprint: D,
    providerId,
    credentialRef: CREDENTIAL,
    adapterRef: ADAPTER_REF,
    adapterDescriptorDigest: D,
    providerModelName: "model-1",
    capabilityRequirementDigest: D,
    capabilityFingerprint: D,
    frozenBundleRef: Object.freeze({ kind: "frozen-resource-bundle", id: "bundle-1", revision: 1 }),
    frozenBundleReceiptDigest: D,
    receiptDigest: D,
  });
  const resolution = Object.freeze({
    async resolve() {
      calls.push("resolution.resolve");
      return resolutionReceipt;
    },
    async replayByKey() {
      calls.push("resolution.replayByKey");
      return Object.freeze({ kind: "present", receipt: resolutionReceipt });
    },
    async prepareUse(receipt: any) {
      calls.push("resolution.prepareUse");
      const preparedReceipt = drift.prepareUseReceiptDigest === "drift"
        ? Object.freeze({ ...receipt, receiptDigest: OTHER })
        : receipt;
      const base = Object.freeze({
        schemaVersion: 1,
        receipt: preparedReceipt,
        frozenModel: Object.freeze({}),
        modelUseDigest: D,
        providerLeaseDigest: D,
      });
      if (drift.providerLease === "missing") return base;
      return Object.freeze({
        ...base,
        providerUseLease: Object.freeze({
          schemaVersion: 1,
          ref: ADAPTER_REF,
          runtimeInstanceId: "runtime-1",
          descriptorDigest: D,
          implementationFingerprint: D,
          attachmentReceiptDigest: D,
          leaseDigest: D,
          adapter: drift.providerLease === "malformed-adapter"
            ? Object.freeze({ descriptor: Object.freeze({ providerId }) })
            : adapter,
        }),
      });
    },
  });
  const source = createM2ModelCallSourceV1(Object.freeze({ schemaVersion: 1, runtimeBinding: binding, operations, resolution, modelInput: Object.freeze({ async resolve() { calls.push("input.resolve"); return Object.freeze({ schemaVersion: 1, sessionRef: SESSION, messages: Object.freeze([Object.freeze({ role: "user", parts: Object.freeze([Object.freeze({ kind: "text", text: "hello" })]) })]), resourceBindings: Object.freeze([]), batchGuardDigest: D, messageIntentFingerprint: D, messagesFingerprint: D }); } }), toolSchemas: Object.freeze({ async resolve() { calls.push("toolSchemas.resolve"); return Object.freeze({ schemaVersion: 1, bundleRef: BUNDLE, receiptDigest: D, capabilityContextDigest: D, toolDefinitions: Object.freeze([Object.freeze({ toolRef: TOOL, name: TOOL.id, description: "Search", inputSchema: COMPILED_SCHEMA, inputSchemaFingerprint: COMPILED_SCHEMA.schemaFingerprint, outputSchemaFingerprint: COMPILED_SCHEMA.schemaFingerprint, snapshotDigest: D, useDigest: D })]) }); } }), contractSchemas: Object.freeze({ async resolve() { calls.push("contractSchemas.resolve"); if (inputDirection) throw Object.freeze(Object.assign(new Error("M2_SCHEMA_OWNER_RELATION_MISMATCH"), { code: "M2_SCHEMA_OWNER_RELATION_MISMATCH" })); return Object.freeze({ schemaVersion: 1, outputContract: CONTRACT, compiledSchema: COMPILED_SCHEMA, schemaFingerprint: COMPILED_SCHEMA.schemaFingerprint, definitionFingerprint: D }); } }), credential: Object.freeze({ async authorizeUse() { calls.push("credential.authorizeUse"); return Object.freeze({ credentialRef: CREDENTIAL, credentialUseTokenRef: "tok:legal-1", expiresAtMs: 100, receiptDigest: D }); } }), resultResources, usage, structuredOutput: Object.freeze({ async finalize() { calls.push("structured.finalize"); return Object.freeze({ schemaVersion: 1, status: "valid" }); } }) }));
  return { source, calls, authorityCommands, settlementCommands, settlementStats: () => Object.freeze({ invocations: settleCalls, durableMutations: settleMutations }) };
}

describe("WO-ITEM-03-029 production ModelCall source", () => {
  it("keeps legacy start on the same frozen source as prepare/resume/abandon without calling them", async () => {
    const h = productionHarness("openai");
    expect(Object.keys(h.source)).toEqual(["start", "prepare", "resume", "abandon"]);
    expect(Object.isFrozen(h.source)).toBe(true);
    const result = await h.source.start(startInput("openai"));
    expect(result.kind).toBe("completed");
    expect(h.calls).not.toContain("operation.inspectRetryable");
    expect(h.calls).not.toContain("operation.failAttemptPreparation");
    expect(h.calls.filter((call) => call === "resolution.resolve")).toHaveLength(1);
  });

  it.each(["openai", "anthropic"] as const)("completes a %s transition through the seven roles", async (provider) => {
    const h = productionHarness(provider);
    const result = await h.source.start(startInput(provider));
    expect(result.kind, JSON.stringify({ result, calls: h.calls })).toBe("completed");
    expect(result).toMatchObject({ schemaVersion: 1, kind: "completed", operationRef: OPERATION_SETTLED, attemptRef: ATTEMPT_SETTLED, resultResourceRef: RESULT, usageReceiptRef: expect.objectContaining({ kind: "usage-receipt" }), receiptDigest: expect.stringMatching(/^sha256:[0-9a-f]{64}$/) });
    if (result.kind === "completed") expect(result.receiptDigest).toBe(computeM2ModelCallTerminalDigestV1(Object.freeze([1, "completed", result.operationRef, result.attemptRef, result.resultResourceRef, result.usageReceiptRef])));
    expect(h.calls).not.toContain("legacy.inspect");
    expect(h.calls.indexOf("provider.consume.response_start")).toBeLessThan(h.calls.indexOf("authority.complete"));
    expect(h.calls.indexOf("provider.finalize")).toBeLessThan(h.calls.indexOf("authority.complete"));
    expect(h.calls.indexOf("authority.complete")).toBeLessThan(h.calls.indexOf("resource.create"));
    expect(h.calls.at(-1)).toBe("operation.settleAttempt");
    expect(h.settlementCommands).toHaveLength(1);
    const command = h.settlementCommands[0] as any;
    expect(command.terminalFingerprint).toBe(computeM2ModelCallSettlementIntentFingerprintV1(Object.freeze([1, "settle-attempt", "completed", OPERATION_DISPATCHED, ATTEMPT_DISPATCHED, RESULT, Object.freeze([RESULT]), Object.freeze([command.usageReceiptRefs[0]]), Object.freeze([command.usageReceiptDigests[0]])])));
    expect(command.terminalFingerprint).not.toBe(result.receiptDigest);
    expect(h.authorityCommands).toHaveLength(1);
    expect(h.authorityCommands.map((authorityCommand: any) => authorityCommand.target)).toStrictEqual([authorityTarget(provider)]);
  });

  it.each(["openai", "anthropic"] as const)("completes a %s transition through independent prepare and resume without legacy start", async (provider) => {
    const h = productionHarness(provider);
    const legacyInput = startInput(provider);
    const prepared = preparedInput(provider);
    expect(prepared).not.toHaveProperty("messages");
    expect(prepared.callerInputFingerprint).toBe(D);
    expect(prepared.frozenTools).toStrictEqual(legacyInput.frozenTools);

    const ready = await h.source.prepare(prepared);
    expect(ready.kind, JSON.stringify({ ready, calls: h.calls })).toBe("ready");
    if (ready.kind !== "ready") throw new Error("expected ready prepared Model call");
    expect(Object.isFrozen(ready.continuation)).toBe(true);
    expect(Object.keys(ready.continuation)).toStrictEqual(["schemaVersion"]);
    expect(Object.isFrozen(ready.context)).toBe(true);
    expect(ready.context.callerInputFingerprint).toBe(D);
    expect(h.calls.slice(0, 5)).toStrictEqual([
      "operation.prepare",
      "operation.replayTerminal",
      "operation.inspectRetryable",
      "operation.prepareAttempt",
      "resolution.resolve",
    ]);

    const result = await h.source.resume(Object.freeze({
      schemaVersion: 1 as const,
      continuation: ready.continuation,
      context: ready.context,
      callerInputFingerprint: D as `sha256:${string}`,
      messages: legacyInput.messages,
    }));
    expect(result.kind, JSON.stringify({ result, calls: h.calls })).toBe("completed");
    expect(h.calls.filter((call) => call === "operation.prepare")).toHaveLength(1);
    expect(h.calls.filter((call) => call === "operation.prepareAttempt")).toHaveLength(1);
    expect(h.calls.filter((call) => call === "operation.inspectRetryable")).toHaveLength(1);
    expect(h.calls.filter((call) => call === "resolution.resolve")).toHaveLength(1);
    expect(h.calls.filter((call) => call === "resolution.prepareUse")).toHaveLength(1);
    expect(h.calls.filter((call) => call === "authority.prepare")).toHaveLength(1);
    expect(h.calls).not.toContain("operation.failAttemptPreparation");
    expect(h.calls).not.toContain("resolution.replayByKey");
    expect(h.authorityCommands).toHaveLength(1);
    expect(h.authorityCommands.map((authorityCommand: any) => authorityCommand.target)).toStrictEqual([authorityTarget(provider)]);
  });

  it.each(CANCELLATION_CASES)("maps legacy Provider cancellation $reason to $code while retaining CTR-092 intent", async ({ reason, code }) => {
    const h = productionHarness("openai", false, ATTEMPT.id, Object.freeze({
      artifactTerminal: "cancelled",
      artifactCancellationReason: reason,
    }));
    const terminal = await h.source.start(startInput("openai"));
    expect(terminal).toMatchObject({ kind: "cancelled", code });
    const command = h.settlementCommands[0];
    if (!command) throw new Error("missing legacy settlement command");
    expect(command).toMatchObject({ outcome: { kind: "cancelled", reasonCode: code } });
    expect(command).toMatchObject({ terminalFingerprint: legacySettlementIntentFor(command) });
    expect(h.calls.at(-1)).toBe("operation.settleAttempt");
  });

  it.each(PREPARED_TERMINAL_CASES)("roundtrips prepared $label through actual Operation owner ($window)", async ({ label, artifactTerminal, cancellationReason, expectedKind, expectedCode, window }) => {
    const terminalDrift = Object.freeze({
      ...(artifactTerminal ? { artifactTerminal } : {}),
      ...(cancellationReason ? { artifactCancellationReason: cancellationReason } : {}),
      prepareUseReceiptDigest: "drift",
    });
    const owner = actualOperationHarness(
      `prepared-${label}-${window ?? "normal"}`,
      window ? Object.freeze({ stage: "settle", window }) : undefined,
    );
    const h = productionHarness("openai", false, ATTEMPT.id, terminalDrift, owner);
    const input = preparedInput("openai");
    const ready = await h.source.prepare(input);
    expect(ready.kind, JSON.stringify({ ready, calls: h.calls })).toBe("ready");
    if (ready.kind !== "ready") throw new Error("expected prepared ready result");
    expect(owner.counts().durableMutations).toBe(2);

    const terminal = await h.source.resume(Object.freeze({
      schemaVersion: 1,
      continuation: ready.continuation,
      context: ready.context,
      callerInputFingerprint: D,
      messages: startInput("openai").messages,
    }));
    expect(terminal.kind).toBe(expectedKind);
    if (expectedCode) expect(terminal).toMatchObject({ code: expectedCode });
    expect(h.calls.at(-1)).toBe("operation.settleAttempt");
    expect(h.settlementCommands).toHaveLength(window ? 2 : 1);
    if (window) expect(h.settlementCommands[0]).toBe(h.settlementCommands[1]);
    expect(h.settlementStats()).toEqual({ invocations: window ? 2 : 1, durableMutations: 1 });
    expect(owner.counts().durableMutations).toBe(4);
    expect(owner.counts().commitInvocations).toBe(window === "loss-before-commit" ? 5 : 4);

    const command = h.settlementCommands[0];
    if (!command) throw new Error("missing prepared settlement command");
    const expectedProof = computeM2ModelCallPreparedTerminalProofV1(Object.freeze([
      ready.context.preparedCommandFingerprint,
      ready.context.callerInputFingerprint,
      SESSION,
      OPERATION.id,
      ATTEMPT.id,
      Object.freeze([MODEL, "purpose_binding", D]),
      preparedTerminalBinding(command),
    ]));
    expect(command).toMatchObject({ terminalFingerprint: expectedProof });
    const durableProjection = await owner.reopen("projection").replayTerminal(terminal.operationRef);
    expect(durableProjection.terminalFingerprint).toBe(expectedProof);

    const mutationsBeforeReplay = owner.counts().durableMutations;
    const fresh = productionHarness("openai", false, ATTEMPT.id, terminalDrift, reopenedOwner(owner, "fresh-source"));
    const replayed = await fresh.source.prepare(input);
    expect(replayed.kind).toBe("terminal");
    if (replayed.kind !== "terminal") throw new Error("expected terminal replay with context");
    expect(replayed.terminal).toEqual(terminal);
    expect(replayed.context).toMatchObject({
      operationRef: terminal.operationRef,
      attemptRef: terminal.attemptRef,
      modelRef: ready.context.modelRef,
      source: ready.context.source,
      resolutionReceiptDigest: ready.context.resolutionReceiptDigest,
      preparedCommandFingerprint: ready.context.preparedCommandFingerprint,
      callerInputFingerprint: ready.context.callerInputFingerprint,
    });
    expect(fresh.calls).toStrictEqual(["operation.prepare", "operation.replayTerminal", "resolution.replayByKey"]);
    expect(owner.counts().durableMutations).toBe(mutationsBeforeReplay);

    const secondFresh = productionHarness("openai", false, ATTEMPT.id, terminalDrift, reopenedOwner(owner, "second-fresh-source"));
    const secondReplay = await secondFresh.source.prepare(input);
    expect(secondReplay).toEqual(replayed);
    expect(secondFresh.calls).toStrictEqual(["operation.prepare", "operation.replayTerminal", "resolution.replayByKey"]);
    expect(owner.counts().durableMutations).toBe(mutationsBeforeReplay);
  });

  it("stops a prepared settlement after two failed owner invocations without a third call", async () => {
    const owner = actualOperationHarness("prepared-double-settle", Object.freeze({
      stage: "settle",
      window: "double-before-commit",
    }));
    const h = productionHarness("openai", false, ATTEMPT.id, Object.freeze({}), owner);
    const input = preparedInput("openai");
    const ready = await h.source.prepare(input);
    expect(ready.kind).toBe("ready");
    if (ready.kind !== "ready") throw new Error("expected prepared ready result");

    const terminal = await h.source.resume(Object.freeze({
      schemaVersion: 1,
      continuation: ready.continuation,
      context: ready.context,
      callerInputFingerprint: D,
      messages: startInput("openai").messages,
    }));
    expect(terminal).toMatchObject({ kind: "reconciliation_required", stage: "operation_settle" });
    expect(h.settlementCommands).toHaveLength(2);
    expect(h.settlementCommands[0]).toBe(h.settlementCommands[1]);
    expect(h.settlementStats()).toEqual({ invocations: 2, durableMutations: 0 });
    expect(owner.counts()).toEqual({ commitInvocations: 5, durableMutations: 3 });
    expect(h.calls.filter((call) => call === "operation.settleAttempt")).toHaveLength(2);
  });

  it.each(PROVIDER_LEASE_CASES)("settles a legacy malformed Provider lease ($lease) as MODEL_INPUT_INVALID", async (providerLease) => {
    const h = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ providerLease }));
    const terminal = await h.source.start(startInput("openai"));
    expect(terminal).toMatchObject({ kind: "failed", code: "MODEL_INPUT_INVALID" });
    expect(h.settlementCommands).toHaveLength(1);
    expect(h.settlementStats()).toEqual({ invocations: 1, durableMutations: 1 });
    expect(h.calls.at(-1)).toBe("operation.settleAttempt");
    expect(h.calls).not.toEqual(expect.arrayContaining([
      "provider.prepare", "credential.authorizeUse", "authority.prepare", "host.prepare", "host.execute",
    ]));
  });

  it.each(SETTLEMENT_LOSS_WINDOWS)("recovers a legacy malformed lease settlement through %s with one durable mutation", async (window) => {
    const h = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ providerLease: "missing", settleWindow: window }));
    const terminal = await h.source.start(startInput("openai"));
    expect(terminal).toMatchObject({ kind: "failed", code: "MODEL_INPUT_INVALID" });
    expect(h.settlementCommands).toHaveLength(2);
    expect(h.settlementCommands[0]).toBe(h.settlementCommands[1]);
    expect(h.settlementStats()).toEqual({ invocations: 2, durableMutations: 1 });
    expect(h.calls.filter((call) => call === "operation.settleAttempt")).toHaveLength(2);
    expect(h.calls).not.toEqual(expect.arrayContaining([
      "provider.prepare", "credential.authorizeUse", "authority.prepare", "host.prepare", "host.execute",
    ]));
  });

  it("stops a legacy malformed lease after two failed settlement invocations", async () => {
    const h = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ providerLease: "missing", settleDoubleFailure: true }));
    const terminal = await h.source.start(startInput("openai"));
    expect(terminal).toMatchObject({ kind: "reconciliation_required", stage: "operation_settle" });
    expect(h.settlementCommands).toHaveLength(2);
    expect(h.settlementCommands[0]).toBe(h.settlementCommands[1]);
    expect(h.settlementStats()).toEqual({ invocations: 2, durableMutations: 0 });
    expect(h.calls.filter((call) => call === "operation.settleAttempt")).toHaveLength(2);
    expect(h.calls).not.toEqual(expect.arrayContaining([
      "provider.prepare", "credential.authorizeUse", "authority.prepare", "host.prepare", "host.execute",
    ]));
  });

  it.each(PROVIDER_LEASE_CASES)("keeps prepared malformed Provider lease ($providerLease) at input reconciliation with no settle", async (providerLease) => {
    const owner = actualOperationHarness(`prepared-malformed-${providerLease}`);
    const h = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ providerLease }), owner);
    const ready = await h.source.prepare(preparedInput("openai"));
    expect(ready.kind).toBe("ready");
    if (ready.kind !== "ready") throw new Error("expected ready continuation");
    const terminal = await h.source.resume(Object.freeze({
      schemaVersion: 1,
      continuation: ready.continuation,
      context: ready.context,
      callerInputFingerprint: D,
      messages: startInput("openai").messages,
    }));
    expect(terminal).toMatchObject({ kind: "reconciliation_required", stage: "input" });
    expect(h.settlementCommands).toHaveLength(0);
    expect(owner.counts()).toEqual({ commitInvocations: 2, durableMutations: 2 });
    expect(h.calls).not.toEqual(expect.arrayContaining([
      "provider.prepare", "credential.authorizeUse", "authority.prepare", "host.prepare", "host.execute",
    ]));
  });

  it.each(PREPARED_PROOF_DRIFTS)("fails closed when a prepared durable terminal stores $preparedProofDrift proof drift", async (preparedProofDrift) => {
    const owner = actualOperationHarness(`prepared-proof-${preparedProofDrift}`);
    const write = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ preparedProofDrift }), owner);
    const input = preparedInput("openai");
    const ready = await write.source.prepare(input);
    expect(ready.kind).toBe("ready");
    if (ready.kind !== "ready") throw new Error("expected ready continuation");
    const terminal = await write.source.resume(Object.freeze({
      schemaVersion: 1,
      continuation: ready.continuation,
      context: ready.context,
      callerInputFingerprint: D,
      messages: startInput("openai").messages,
    }));
    expect(terminal.kind).toBe("completed");
    expect(owner.counts().durableMutations).toBe(4);
    const originalCommand = write.settlementCommands[0];
    if (!originalCommand) throw new Error("missing original prepared command");
    const originalProof = computeM2ModelCallPreparedTerminalProofV1(Object.freeze([
      ready.context.preparedCommandFingerprint,
      ready.context.callerInputFingerprint,
      SESSION,
      OPERATION.id,
      ATTEMPT.id,
      Object.freeze([MODEL, "purpose_binding", D]),
      preparedTerminalBinding(originalCommand),
    ]));
    const durable = await owner.reopen("drift-projection").replayTerminal(terminal.operationRef);
    expect(durable.terminalFingerprint).not.toBe(originalProof);

    const mutationsBeforeReplay = owner.counts().durableMutations;
    const fresh = productionHarness("openai", false, ATTEMPT.id, Object.freeze({}), reopenedOwner(owner, "drift-fresh"));
    const replayed = await fresh.source.prepare(input);
    expect(replayed).toMatchObject({ kind: "reconciliation_required", stage: "resolution" });
    expect(fresh.calls).toStrictEqual(["operation.prepare", "operation.replayTerminal", "resolution.replayByKey"]);
    expect(owner.counts().durableMutations).toBe(mutationsBeforeReplay);
  });

  it("reconciles a missing initial Attempt before terminal replay or any downstream owner", async () => {
    const h = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ initialAttempt: "missing" }));
    await expect(h.source.start(startInput("openai"))).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    expect(h.calls).toStrictEqual(["operation.prepare", "operation.prepareAttempt"]);
    expect(h.settlementCommands).toHaveLength(0);
  });

  it.each([
    Object.freeze({ artifactTerminal: "failed" as const, terminalKind: "failed" as const }),
    Object.freeze({ artifactTerminal: "cancelled" as const, terminalKind: "cancelled" as const }),
  ])("returns the final owner pair for a $terminalKind terminal", async ({ artifactTerminal, terminalKind }) => {
    const h = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ artifactTerminal }));
    const result = await h.source.start(startInput("openai"));
    expect(result, JSON.stringify({ result, calls: h.calls })).toMatchObject({ kind: terminalKind, operationRef: OPERATION_SETTLED, attemptRef: ATTEMPT_SETTLED });
    if (result.kind === "failed" || result.kind === "cancelled") expect(result.receiptDigest).toBe(computeM2ModelCallTerminalDigestV1(Object.freeze([1, result.kind, result.operationRef, result.attemptRef, result.code, result.resultResourceRefs, result.usageReceiptRefs])));
    expect(h.calls.at(-1)).toBe("operation.settleAttempt");
    const command = h.settlementCommands[0] as any;
    const expectedIntent = artifactTerminal === "failed"
      ? Object.freeze([1, "settle-attempt", "failed", OPERATION_DISPATCHED, ATTEMPT_DISPATCHED, "PROVIDER_ERROR", false, true, Object.freeze([RESULT]), command.usageReceiptRefs, command.usageReceiptDigests])
      : Object.freeze([1, "settle-attempt", "cancelled", OPERATION_DISPATCHED, ATTEMPT_DISPATCHED, "MODEL_CANCELLED", Object.freeze([RESULT]), command.usageReceiptRefs, command.usageReceiptDigests]);
    expect(command.terminalFingerprint).toBe(computeM2ModelCallSettlementIntentFingerprintV1(expectedIntent));
    expect(command.terminalFingerprint).not.toBe(result.receiptDigest);
  });

  it.each([
    Object.freeze({
      label: "completed",
      projection: Object.freeze({ state: "completed", operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT, terminalFingerprint: D, terminalResultRef: RESULT, usageReceiptRefs: Object.freeze([USAGE]), usageReceiptDigests: Object.freeze([D]), resultResourceRefs: Object.freeze([RESULT]) }),
      expected: Object.freeze({ kind: "completed", resultResourceRef: RESULT, usageReceiptRef: USAGE }),
    }),
    Object.freeze({
      label: "failed shared Usage digest",
      projection: Object.freeze({ state: "failed", operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT, terminalFingerprint: D, errorCode: "PROVIDER_ERROR", usageReceiptRefs: Object.freeze([USAGE, USAGE_TWO]), usageReceiptDigests: Object.freeze([D, D]), resultResourceRefs: Object.freeze([RESULT, RESULT_TWO]) }),
      expected: Object.freeze({ kind: "failed", usageReceiptRefs: Object.freeze([USAGE, USAGE_TWO]) }),
    }),
    Object.freeze({
      label: "cancelled shared Usage digest",
      projection: Object.freeze({ state: "cancelled", operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT, terminalFingerprint: D, reasonCode: "model-authority-bound-not-dispatched", usageReceiptRefs: Object.freeze([USAGE, USAGE_TWO]), usageReceiptDigests: Object.freeze([D, D]), resultResourceRefs: Object.freeze([RESULT, RESULT_TWO]) }),
      expected: Object.freeze({ kind: "cancelled", code: "MODEL_CANCELLED", usageReceiptRefs: Object.freeze([USAGE, USAGE_TWO]) }),
    }),
  ])("rebuilds a terminal $label before all non-Operation owners", async ({ projection, expected }) => {
    const h = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ replayTerminal: projection }));
    await expect(h.source.start(startInput("openai"))).resolves.toMatchObject(expected);
    expect(h.calls).toEqual(["operation.prepare", "operation.prepareAttempt", "operation.replayTerminal"]);
    expect(h.settlementCommands).toHaveLength(0);
  });

  it.each([
    Object.freeze({ label: "duplicate Usage ref", patch: Object.freeze({ usageReceiptRefs: Object.freeze([USAGE, USAGE]), usageReceiptDigests: Object.freeze([D, D]), resultResourceRefs: Object.freeze([RESULT]) }) }),
    Object.freeze({ label: "duplicate Result ref", patch: Object.freeze({ usageReceiptRefs: Object.freeze([USAGE]), usageReceiptDigests: Object.freeze([D]), resultResourceRefs: Object.freeze([RESULT, RESULT]) }) }),
    Object.freeze({ label: "Usage length drift", patch: Object.freeze({ usageReceiptRefs: Object.freeze([USAGE, USAGE_TWO]), usageReceiptDigests: Object.freeze([D]), resultResourceRefs: Object.freeze([RESULT]) }) }),
  ])("fails closed on replay $label", async ({ patch }) => {
    const projection = Object.freeze({ state: "failed", operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT, terminalFingerprint: D, errorCode: "PROVIDER_ERROR", ...patch });
    const h = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ replayTerminal: projection }));
    await expect(h.source.start(startInput("openai"))).resolves.toMatchObject({ kind: "reconciliation_required", stage: "attempt_prepare" });
    expect(h.calls).toEqual(["operation.prepare", "operation.prepareAttempt", "operation.replayTerminal"]);
  });

  it("continues only for replayTerminal INVALID_TRANSITION", async () => {
    const invalidTransition = productionHarness("openai");
    await expect(invalidTransition.source.start(startInput("openai"))).resolves.toMatchObject({ kind: "completed" });
    expect(invalidTransition.calls).toContain("resolution.resolve");
    const other = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ replayError: "STORAGE_CORRUPT" }));
    await expect(other.source.start(startInput("openai"))).resolves.toMatchObject({ kind: "reconciliation_required", stage: "attempt_prepare" });
    expect(other.calls).toEqual(["operation.prepare", "operation.prepareAttempt", "operation.replayTerminal"]);
  });

  it.each(["loss-before-commit", "commit-before-loss"] as const)(
    "reuses one frozen authority bind command through %s",
    async (authorityWindow) => {
      const h = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ authorityWindow }));
      await expect(h.source.start(startInput("openai"))).resolves.toMatchObject({ kind: "completed" });
      expect(h.authorityCommands).toHaveLength(2);
      expect(h.authorityCommands[0]).toBe(h.authorityCommands[1]);
      expect(h.calls.filter((call) => call === "authority.prepare")).toHaveLength(2);
      expect(h.calls.filter((call) => call === "host.prepare")).toHaveLength(1);
      expect(h.calls.filter((call) => call === "host.execute")).toHaveLength(1);
    },
  );

  it.each([
    Object.freeze({ terminal: "completed" as const, artifactTerminal: undefined }),
    Object.freeze({ terminal: "failed" as const, artifactTerminal: "failed" as const }),
    Object.freeze({ terminal: "cancelled" as const, artifactTerminal: "cancelled" as const }),
  ].flatMap((row) => (["loss-before-commit", "commit-before-loss"] as const).map((settleWindow) => Object.freeze({ ...row, settleWindow }))))(
    "reuses one frozen $terminal settlement command through $settleWindow",
    async ({ terminal, artifactTerminal, settleWindow }) => {
      const baseline = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ ...(artifactTerminal ? { artifactTerminal } : {}) }));
      const expected = await baseline.source.start(startInput("openai"));
      const h = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ ...(artifactTerminal ? { artifactTerminal } : {}), settleWindow }));
      const recovered = await h.source.start(startInput("openai"));
      expect(recovered).toEqual(expected);
      expect(recovered.kind).toBe(terminal);
      expect(h.settlementCommands).toHaveLength(2);
      expect(h.settlementCommands[0]).toBe(h.settlementCommands[1]);
      expect(h.calls.filter((call) => call === "operation.settleAttempt")).toHaveLength(2);
      expect(h.calls.filter((call) => call === "host.execute")).toHaveLength(1);
      expect(h.calls.filter((call) => call === "provider.finalize")).toHaveLength(1);
    },
  );

  it.each([
    Object.freeze({ terminal: "completed" as const, artifactTerminal: undefined }),
    Object.freeze({ terminal: "failed" as const, artifactTerminal: "failed" as const }),
    Object.freeze({ terminal: "cancelled" as const, artifactTerminal: "cancelled" as const }),
  ].flatMap((row) => (["loss-before-commit", "commit-before-loss"] as const).map((settleWindow) => Object.freeze({ ...row, settleWindow }))))(
    "drives the actual ITEM-04 service for $terminal through $settleWindow and fresh replay",
    async ({ terminal, artifactTerminal, settleWindow }) => {
      const label = `${terminal}-${settleWindow}`;
      const baselineOwner = actualOperationHarness(`${label}-baseline`);
      const baseline = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ ...(artifactTerminal ? { artifactTerminal } : {}) }), baselineOwner);
      const expected = await baseline.source.start(startInput("openai"));
      const owner = actualOperationHarness(label, Object.freeze({ stage: "settle", window: settleWindow }));
      const h = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ ...(artifactTerminal ? { artifactTerminal } : {}) }), owner);
      const recovered = await h.source.start(startInput("openai"));
      expect(recovered).toEqual(expected);
      expect(recovered.kind).toBe(terminal);
      expect(h.settlementCommands).toHaveLength(2);
      expect(h.settlementCommands[0]).toBe(h.settlementCommands[1]);
      expect(h.calls.filter((call) => call === "host.execute")).toHaveLength(1);
      expect(h.calls.filter((call) => call === "provider.finalize")).toHaveLength(1);
      const projection = await owner.reopen("fresh-replay").replayTerminal(recovered.operationRef);
      expect(projection.operationRef).toEqual(recovered.operationRef);
      expect("attemptRef" in projection ? projection.attemptRef : undefined).toEqual(recovered.attemptRef);
      expect(projection.terminalFingerprint).toBe((h.settlementCommands[0] as any).terminalFingerprint);
      expect(projection.terminalFingerprint).not.toBe(recovered.receiptDigest);
      if (recovered.kind === "completed") {
        expect(projection).toMatchObject({ state: "completed", terminalResultRef: recovered.resultResourceRef, resultResourceRefs: Object.freeze([recovered.resultResourceRef]), usageReceiptRefs: Object.freeze([recovered.usageReceiptRef]) });
      } else {
        expect(projection.resultResourceRefs).toEqual(recovered.resultResourceRefs);
        expect(projection.usageReceiptRefs).toEqual(recovered.usageReceiptRefs);
      }
    },
  );

  it.each(["loss-before-commit", "commit-before-loss"] as const)(
    "drives the actual ITEM-04 mark owner through %s with the same frozen command",
    async (window) => {
      const owner = actualOperationHarness(`mark-${window}`, Object.freeze({ stage: "mark", window }));
      const prepared = await owner.service.prepare(Object.freeze({ kind: "model_call", sessionRef: SESSION, operationId: OPERATION.id, inputFingerprint: D, idempotencyKey: `mark-${window}-prepare` }));
      const attempted = await owner.service.prepareAttempt(Object.freeze({ operationRef: prepared.committedOperationRef, attemptId: ATTEMPT.id, idempotencyKey: `mark-${window}-attempt` }));
      if (!attempted.changedAttemptRef) throw new Error("missing actual prepared Attempt");
      const command = Object.freeze({ operationRef: attempted.committedOperationRef, attemptRef: attempted.changedAttemptRef, dispatchFingerprint: D, idempotencyKey: `mark-${window}-dispatch` });
      await expect(owner.service.markDispatched(command)).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
      const recovered = await owner.reopen("mark-restart").markDispatched(command);
      expect(recovered.disposition).toBe(window === "loss-before-commit" ? "applied" : "replayed");
      expect(recovered.operation.ref).toEqual(OPERATION_DISPATCHED);
      expect(recovered.operation.attemptRefs).toEqual(Object.freeze([ATTEMPT_DISPATCHED]));
    },
  );

  it.each(["failed", "cancelled"] as const)(
    "lets the actual ITEM-04 $terminal owner bind distinct Usage refs to one canonical digest",
    async (terminal) => {
      const owner = actualOperationHarness(`shared-usage-${terminal}`);
      const prepared = await owner.service.prepare(Object.freeze({ kind: "model_call", sessionRef: SESSION, operationId: OPERATION.id, inputFingerprint: D, idempotencyKey: `${terminal}-prepare` }));
      const attempted = await owner.service.prepareAttempt(Object.freeze({ operationRef: prepared.committedOperationRef, attemptId: ATTEMPT.id, idempotencyKey: `${terminal}-attempt` }));
      if (!attempted.changedAttemptRef) throw new Error("missing actual prepared Attempt");
      const dispatched = await owner.service.markDispatched(Object.freeze({ operationRef: attempted.committedOperationRef, attemptRef: attempted.changedAttemptRef, dispatchFingerprint: D, idempotencyKey: `${terminal}-dispatch` }));
      if (!dispatched.changedAttemptRef) throw new Error("missing actual dispatched Attempt");
      const usageRefs = Object.freeze([USAGE, USAGE_TWO]);
      const usageDigests = Object.freeze([D, D]);
      const resultRefs = Object.freeze([RESULT, RESULT_TWO]);
      const code = terminal === "failed" ? "PROVIDER_ERROR" : "MODEL_CANCELLED";
      const preimage = terminal === "failed"
        ? Object.freeze([1, "settle-attempt", "failed", dispatched.committedOperationRef, dispatched.changedAttemptRef, code, false, true, resultRefs, usageRefs, usageDigests])
        : Object.freeze([1, "settle-attempt", "cancelled", dispatched.committedOperationRef, dispatched.changedAttemptRef, code, resultRefs, usageRefs, usageDigests]);
      const terminalFingerprint = computeM2ModelCallSettlementIntentFingerprintV1(preimage);
      expect(terminalFingerprint).toMatch(/^sha256:/);
      const receipt = await owner.service.settleAttempt(Object.freeze({
        operationRef: dispatched.committedOperationRef,
        attemptRef: dispatched.changedAttemptRef,
        outcome: terminal === "failed"
          ? Object.freeze({ kind: "failed" as const, errorCode: code, retryEligible: false, final: true })
          : Object.freeze({ kind: "cancelled" as const, reasonCode: code }),
        usageReceiptRefs: usageRefs,
        usageReceiptDigests: usageDigests,
        resultResourceRefs: resultRefs,
        terminalFingerprint: terminalFingerprint!,
        idempotencyKey: `${terminal}-settle`,
      }));
      const projection = await owner.reopen("shared-usage-restart").replayTerminal(receipt.committedOperationRef);
      expect(projection).toMatchObject({ state: terminal, usageReceiptRefs: usageRefs, usageReceiptDigests: usageDigests, resultResourceRefs: resultRefs });
      const publicDigest = computeM2ModelCallTerminalDigestV1(Object.freeze([1, terminal, projection.operationRef, projection.attemptRef, code, resultRefs, usageRefs]));
      expect(projection.terminalFingerprint).toBe(terminalFingerprint);
      expect(projection.terminalFingerprint).not.toBe(publicDigest);
    },
  );

  it("rejects caller operationRef before any owner call", async () => {
    const h = productionHarness("openai");
    await expect(h.source.start(Object.freeze({ ...startInput("openai"), operationRef: OPERATION }) as any)).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    expect(h.calls).toEqual([]);
  });

  it("accepts a 249-byte Attempt id and produces an exact 256-byte dispatch receipt id", async () => {
    const attemptId = "a".repeat(249);
    const h = productionHarness("openai", false, attemptId);
    const result = await h.source.start(startInput("openai", attemptId));
    expect(result, JSON.stringify({ result, calls: h.calls })).toMatchObject({ kind: "completed", attemptRef: { id: attemptId, revision: 3 } });
    expect(new TextEncoder().encode(`mndisp:${attemptId}`)).toHaveLength(256);
    expect(h.calls).toContain("host.execute");
  });

  it("rejects a 250-byte Attempt id in whole-input preflight with zero dependency calls", async () => {
    const attemptId = "a".repeat(250);
    const h = productionHarness("openai", false, attemptId);
    await expect(h.source.start(startInput("openai", attemptId))).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    expect(h.calls).toEqual([]);
  });

  it("rejects the whole caller graph before the first dependency call", async () => {
    const base = startInput("openai") as any;
    const message = base.messages[0];
    const accessorSelection = {};
    Object.defineProperty(accessorSelection, "kind", { enumerable: true, get() { throw new Error("must not execute"); } });
    const cyclicSelection: Record<string, unknown> = { kind: "purpose", purpose: "openai" };
    cyclicSelection.self = cyclicSelection;
    const cases: readonly unknown[] = Object.freeze([
      Object.freeze({ ...base, operationId: "operation/foreign" }),
      Object.freeze({ ...base, attemptId: "attempt/foreign" }),
      Object.freeze({ ...base, options: Object.freeze({ ...base.options, seed: -0 }) }),
      Object.freeze({ ...base, messages: Object.freeze([]) }),
      Object.freeze({ ...base, messages: Object.freeze(Array.from({ length: 1025 }, () => message)) }),
      Object.freeze({ ...base, options: Object.freeze({ ...base.options, stopSequences: Object.freeze(["s".repeat(1025)]) }) }),
      Object.freeze({ ...base, options: Object.freeze({ ...base.options, stopSequences: Object.freeze(Array.from({ length: 17 }, () => "s".repeat(1024))) }) }),
      Object.freeze({ ...base, messages: Object.freeze([Object.freeze({ role: "user", parts: Object.freeze([Object.freeze({ kind: "text", text: "x".repeat(262145) })]) })]) }),
      Object.freeze({ ...base, messages: Object.freeze([Object.freeze({ role: "user", parts: Object.freeze(Array.from({ length: 257 }, () => Object.freeze({ kind: "text", text: "x" }))) })]) }),
      Object.freeze({ ...base, selection: accessorSelection }),
      Object.freeze({ ...base, selection: new Proxy({ kind: "purpose", purpose: "openai" }, { ownKeys() { throw new Error("hostile proxy"); } }) }),
      Object.freeze({ ...base, selection: cyclicSelection }),
    ]);
    for (const invalid of cases) {
      const h = productionHarness("openai");
      await expect(h.source.start(invalid as any)).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
      expect(h.calls).toEqual([]);
    }
  });

  it("maps a valid input-direction Contract to input reconciliation before Provider or authority", async () => {
    const h = productionHarness("openai", true);
    await expect(h.source.start(startInput("openai"))).resolves.toMatchObject({ kind: "reconciliation_required", stage: "input" });
    expect(h.calls).toContain("contractSchemas.resolve");
    expect(h.calls).not.toEqual(expect.arrayContaining(["provider.prepare", "credential.authorizeUse", "authority.prepare", "host.prepare", "host.execute"]));
  });

  it.each(["throw", "replayed", "no_change"] as const)("keeps Host execute at zero when mark is %s", async (mark) => {
    const h = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ mark }));
    await expect(h.source.start(startInput("openai"))).resolves.toMatchObject({ kind: "reconciliation_required", stage: "dispatch_mark" });
    expect(h.calls.filter((call) => call === "operation.markDispatched")).toHaveLength(1);
    expect(h.calls).not.toContain("host.execute");
  });

  it.each(["artifactFingerprint", "contentDigest", "byteLength"] as const)("rejects ResultResource %s drift before downstream owners", async (resource) => {
    const h = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ resource }));
    await expect(h.source.start(startInput("openai"))).resolves.toMatchObject({ kind: "reconciliation_required", stage: "result_resource" });
    expect(h.calls).toContain("resource.create");
    expect(h.calls).not.toEqual(expect.arrayContaining(["structured.finalize", "usage.commit", "operation.settleAttempt"]));
  });

  it.each([
    "operationRef", "attemptRef", "terminalFingerprint", "resolutionReceiptDigest", "frozenBundleRef",
    "frozenBundleReceiptDigest", "modelRef", "modelFingerprint", "providerId", "adapterRef", "adapterDescriptorDigest",
  ] as const)("rejects internally valid foreign Usage %s drift", async (usage) => {
    const h = productionHarness("openai", false, ATTEMPT.id, Object.freeze({ usage }));
    await expect(h.source.start(startInput("openai"))).resolves.toMatchObject({ kind: "reconciliation_required", stage: "usage_commit" });
    expect(h.calls).toContain("usage.commit");
    expect(h.calls).not.toContain("operation.settleAttempt");
  });
});
