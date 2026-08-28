import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { deriveOwnerNamespaceDigest } from "../../src/kernel/identity.js";
import {
  createM2AcceptedModelRuntimeBindingV1,
  createM2ModelCallSourceV1,
  invalidateM2AcceptedModelRuntimeBindingV1,
} from "../../src/model/adapters/m2-model-call-source.js";
import { computeM2ModelCallSettlementIntentFingerprintV1 } from "../../src/model/core/index.js";

const FIXTURE = JSON.parse(readFileSync(new URL("../fixtures/item-03/model-call-prepared-authority-recovery.v1.json", import.meta.url), "utf8")) as any;
const D = `sha256:${"1".repeat(64)}`;
const SESSION = Object.freeze(FIXTURE.refs.session);
const EFFECT = Object.freeze(FIXTURE.refs.originalEffect);
const LEASE = Object.freeze(FIXTURE.refs.sandboxLease);
const POLICY = Object.freeze(FIXTURE.refs.policyReceipt);
const FENCE = Object.freeze(FIXTURE.refs.dispatchFence);

function operationRef(revision: number) {
  return Object.freeze({ kind: "operation" as const, id: "operation-1", revision });
}

function attemptRef(id: string, revision: number) {
  return Object.freeze({ kind: "attempt" as const, id, revision });
}

function operation(ref: object, attempt: object) {
  return Object.freeze({
    ref,
    kind: "model_call",
    sessionRef: SESSION,
    state: "running",
    inputFingerprint: D,
    attemptRefs: Object.freeze([attempt]),
    createdAtMs: 1,
    updatedAtMs: 2,
  });
}

function startInput() {
  return Object.freeze({
    schemaVersion: 1 as const,
    sessionRef: SESSION,
    operationId: "operation-1",
    attemptId: "attempt-1",
    selection: Object.freeze({ kind: "purpose", purpose: "chat" }),
    requiredCapabilities: Object.freeze({ schemaVersion: 1, input: Object.freeze(["text"]), toolCalls: false, nativeStructuredOutput: false, reasoning: "none", options: Object.freeze({ seed: false, parallelToolCalls: false }) }),
    messages: Object.freeze([Object.freeze({ role: "user", parts: Object.freeze([Object.freeze({ kind: "text", text: "hello" })]) })]),
    options: Object.freeze({}),
    structuredMode: Object.freeze({ kind: "none" }),
    timeouts: Object.freeze({ connectMs: 1000, idleMs: 1000, totalMs: 5000 }),
    idempotencyKey: "call-1",
  });
}

let runtimeSequence = 0;

function replayReceipt(commandKind: string, currentOperation: object, currentAttempt: object, historicalOperation: object, historicalAttempt: object) {
  return Object.freeze({
    disposition: "replayed",
    commandKind,
    commandFingerprint: D,
    committedOperationRef: historicalOperation,
    changedAttemptRef: historicalAttempt,
    operation: operation(currentOperation, currentAttempt),
  });
}

function buildHarness(row: any) {
  runtimeSequence += 1;
  const runtimeInstanceId = `runtime-recovery-${runtimeSequence}`;
  const calls: string[] = [];
  const completedStates: string[] = [];
  let inspectFaults = row.inspectionFaultsBeforeSuccess;
  let currentOperation = operationRef(row.sessionSnapshot.currentOperationRevision);
  let currentAttempt = attemptRef("attempt-1", row.sessionSnapshot.currentAttemptRevision);
  const originalOperation = operationRef(2);
  const originalAttempt = attemptRef(row.bindingSnapshot.attemptId, row.bindingSnapshot.attemptRevision);
  const currentEffect = Object.freeze({ ...FIXTURE.refs.currentEffect, revision: row.effectSnapshot.currentRevision });
  let authorityBindingRef: any;

  const bindingSnapshot = () => Object.freeze({
    schemaVersion: 1,
    kind: "binding",
    authorityBindingRef,
    authorityBindingDigest: D,
    attemptRef: originalAttempt,
    sandboxLeaseRef: LEASE,
    policyReceiptRef: POLICY,
    originalPreparedEffectRef: EFFECT,
    dispatchFenceRef: FENCE,
    dispatchFingerprint: D,
    phase: row.bindingSnapshot.phase,
    receiptDigest: D,
    storeRevision: row.bindingSnapshot.storeRevision,
  });

  const authority = Object.freeze({
    async prepare() { throw new Error("recovery must not prepare authority"); },
    async inspectBinding(input: any) {
      calls.push("inspectBinding");
      authorityBindingRef = input.authorityBindingRef;
      if (inspectFaults > 0) {
        inspectFaults -= 1;
        throw new Error("recorded inspection response loss");
      }
      return bindingSnapshot();
    },
    async recoverPrepared(input: any) {
      calls.push("recoverPrepared");
      expect(input.currentAttempt.attemptRef).toEqual(currentAttempt);
      expect(input.currentAttempt.state).toBe("prepared");
      return Object.freeze({
        schemaVersion: 1,
        kind: "bound_known_not_dispatched",
        attemptRef: originalAttempt,
        authorityBindingRef,
        authorityBindingDigest: D,
        sandboxLeaseRef: LEASE,
        policyReceiptRef: POLICY,
        originalPreparedEffectRef: EFFECT,
        currentEffectRef: currentEffect,
        dispatchFenceRef: FENCE,
        dispatchFingerprint: D,
        receiptDigest: D,
        storeRevision: row.bindingSnapshot.storeRevision + 1,
      });
    },
    async complete(input: any) {
      calls.push("complete");
      completedStates.push(input.currentAttempt.state);
      expect(input.currentAttempt.operationRef).toEqual(currentOperation);
      expect(input.currentAttempt.attemptRef).toEqual(currentAttempt);
      if (row.dispatchSnapshot?.attemptId !== null && row.dispatchSnapshot !== undefined) {
        const recordedReceipt = Object.freeze({
          kind: "model-network-dispatch",
          id: `mndisp:${row.dispatchSnapshot.attemptId}`,
          revision: row.dispatchSnapshot.attemptRevision,
        });
        expect(recordedReceipt.id).toBe(`mndisp:${currentAttempt.id}`);
        expect(recordedReceipt.revision).toBe(currentAttempt.revision);
      }
      return Object.freeze({ schemaVersion: 1, kind: "settled", outcome: "succeeded", currentEffectRef: currentEffect, effectReceiptRef: Object.freeze({ kind: "effect-receipt", id: "effect-receipt-1", revision: 1 }), storeRevision: row.bindingSnapshot.storeRevision + 1 });
    },
  });

  const operations = Object.freeze({
    async prepare() {
      return Object.freeze({ disposition: "replayed", commandKind: "prepare-operation", commandFingerprint: D, committedOperationRef: operationRef(1), operation: operation(currentOperation, currentAttempt) });
    },
    async prepareAttempt() {
      if (row.sessionSnapshot.prepareDisposition === "no_change") {
        return Object.freeze({ disposition: "no_change", commandKind: "prepare-attempt", commandFingerprint: D, committedOperationRef: currentOperation, operation: operation(currentOperation, currentAttempt) });
      }
      return replayReceipt("prepare-attempt", currentOperation, currentAttempt, originalOperation, attemptRef("attempt-1", 1));
    },
    async markDispatched(input: any) {
      calls.push("markDispatched");
      expect(input.operationRef).toEqual(currentOperation);
      expect(input.attemptRef).toEqual(originalAttempt);
      const disposition = row.sessionSnapshot.markDisposition;
      if (disposition === "replayed") return replayReceipt("mark-dispatched", currentOperation, currentAttempt, operationRef(3), attemptRef("attempt-1", 2));
      if (disposition === "no_change") return Object.freeze({ disposition, commandKind: "mark-dispatched", commandFingerprint: D, committedOperationRef: currentOperation, operation: operation(currentOperation, currentAttempt) });
      if (disposition === "applied") return Object.freeze({ disposition, commandKind: "mark-dispatched", commandFingerprint: D, committedOperationRef: currentOperation, changedAttemptRef: currentAttempt, operation: operation(currentOperation, currentAttempt) });
      throw new Error("recorded mark response loss");
    },
    async cancel(input: any) {
      calls.push("cancel");
      expect(input.operationRef).toEqual(currentOperation);
      expect(input.attemptRef).toEqual(currentAttempt);
      expect(input.terminalFingerprint).toBe(computeM2ModelCallSettlementIntentFingerprintV1(Object.freeze([
        1, "cancel-operation", "authority-bound-not-dispatched", currentOperation, currentAttempt,
        "MODEL_CANCELLED", "model-authority-bound-not-dispatched", authorityBindingRef, D,
        Object.freeze([]), Object.freeze([]), Object.freeze([]),
      ])));
      currentOperation = operationRef(row.sessionSnapshot.cancelOperationRevision);
      currentAttempt = attemptRef("attempt-1", row.sessionSnapshot.cancelAttemptRevision);
      return Object.freeze({ disposition: "applied", commandKind: "cancel-operation", commandFingerprint: D, committedOperationRef: currentOperation, changedAttemptRef: currentAttempt, operation: operation(currentOperation, currentAttempt) });
    },
    async settleAttempt() { throw new Error("recovery must not settle"); },
    async markAttemptUnknown() { throw new Error("recovery must not mark unknown"); },
    async replayTerminal() { calls.push("replayTerminal"); throw Object.freeze(Object.assign(new Error("INVALID_TRANSITION"), { code: "INVALID_TRANSITION" })); },
  });

  const modelNetworkHost = Object.freeze({
    async prepare() { throw new Error("recovery must not prepare network"); },
    async execute() { calls.push("host.execute"); throw new Error("recovery must not execute"); },
    async inspect() { throw new Error("legacy preparation inspect forbidden"); },
    async cancel() { throw new Error("legacy preparation cancel forbidden"); },
  });
  const runtimeIdentity = Object.freeze({ app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }), ownerSubjectId: "owner-1", runtimeInstanceId, namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-1" }) });
  const binding = createM2AcceptedModelRuntimeBindingV1(Object.freeze({
    schemaVersion: 1,
    runtimeIdentity,
    verifiedHostIdentity: Object.freeze({ ownerSubjectId: "owner-1", runtimeInstanceId, hostInstanceId: `host-${runtimeSequence}`, proofRef: `proof-${runtimeSequence}` }),
    modelNetworkHost,
    authorityPreparation: authority,
    effectLineage: Object.freeze({
      async inspectCurrent() {
        calls.push("inspectCurrent");
        return Object.freeze({ status: "ok", value: Object.freeze({
          schemaVersion: 1,
          originalPreparedEffectRef: EFFECT,
          currentEffectRef: currentEffect,
          state: row.effectSnapshot.state,
          sessionRef: SESSION,
          operationRef: currentOperation,
          inputHash: D,
          policyReceiptRef: POLICY,
          fenceRef: FENCE,
          storeRevision: row.bindingSnapshot.storeRevision + 1,
        }) });
      },
    }),
  }));
  const unexpected = () => { throw new Error("recovery crossed into fresh production dependencies"); };
  const source = createM2ModelCallSourceV1(Object.freeze({
    schemaVersion: 1,
    runtimeBinding: binding,
    operations,
    resolution: Object.freeze({ resolve: unexpected, prepareUse: unexpected }),
    modelInput: Object.freeze({ resolve: unexpected }),
    toolSchemas: Object.freeze({ resolve: unexpected }),
    contractSchemas: Object.freeze({ resolve: unexpected }),
    credential: Object.freeze({ authorizeUse: unexpected }),
    resultResources: Object.freeze({ create: unexpected }),
    usage: Object.freeze({ commit: unexpected }),
    structuredOutput: Object.freeze({ finalize: unexpected }),
  }));
  return Object.freeze({ source, binding, runtimeInstanceId, calls, completedStates });
}

describe("WO-ITEM-03-029 recorded recovery parity", () => {
  it("table-drives binding/mark windows with a fresh Runtime and opaque binding per case", async () => {
    expect(FIXTURE.cases).toHaveLength(8);
    const runtimeIds = new Set<string>();
    for (const row of FIXTURE.cases) {
      const harness = buildHarness(row);
      runtimeIds.add(harness.runtimeInstanceId);
      const terminal = await harness.source.start(startInput());
      expect(terminal.kind).toBe(row.expected.terminalKind);
      if (terminal.kind === "reconciliation_required") expect(terminal.stage).toBe(row.expected.stage);
      if (terminal.kind === "cancelled") {
        expect(terminal.operationRef.revision).toBe(row.sessionSnapshot.cancelOperationRevision);
        expect(terminal.attemptRef.revision).toBe(row.sessionSnapshot.cancelAttemptRevision);
      }
      expect(harness.calls).toEqual(row.schedule);
      expect(harness.calls.filter((call) => call === "host.execute")).toHaveLength(row.expected.hostExecuteCalls);
      expect(harness.completedStates).toEqual(row.expected.completeState === null ? [] : [row.expected.completeState]);
      invalidateM2AcceptedModelRuntimeBindingV1(harness.binding);
      await expect(harness.source.start(startInput())).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    }
    expect(runtimeIds.size).toBe(FIXTURE.cases.length);
  });

  it("rejects a plain-copy binding without running a fixture schedule", () => {
    expect(() => createM2ModelCallSourceV1(Object.freeze({ schemaVersion: 1, runtimeBinding: Object.freeze({ schemaVersion: 1 }) }) as any)).toThrowError(expect.objectContaining({ code: "MODEL_INPUT_INVALID" }));
  });
});
