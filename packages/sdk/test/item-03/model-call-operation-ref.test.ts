import { describe, expect, it } from "vitest";
import { computeM2ModelCallSettlementIntentFingerprintV1, computeM2ModelCallTerminalDigestV1, projectM2OperationMutationFactV1 } from "../../src/model/core/application/call-model.js";

const D = `sha256:${"1".repeat(64)}`;
const SESSION = Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 });
const OPERATION = Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 3 });
const ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "attempt-1", revision: 2 });

function operation(attemptRefs: readonly object[] = [ATTEMPT]) {
  return Object.freeze({
    ref: OPERATION,
    kind: "model_call",
    sessionRef: SESSION,
    state: "running",
    inputFingerprint: D,
    attemptRefs: Object.freeze(attemptRefs),
    createdAtMs: 1,
    updatedAtMs: 2,
  });
}

describe("WO-ITEM-03-029 Operation anti-corruption", () => {
  it.each(["applied", "replayed", "no_change"] as const)("projects %s current refs without latest lookup", (disposition) => {
    const receipt = disposition === "applied"
      ? Object.freeze({ disposition, commandKind: "mark-dispatched", commandFingerprint: D, committedOperationRef: OPERATION, changedAttemptRef: ATTEMPT, operation: operation() })
      : disposition === "replayed"
        ? Object.freeze({ disposition, commandKind: "mark-dispatched", commandFingerprint: D, committedOperationRef: Object.freeze({ ...OPERATION, revision: 2 }), changedAttemptRef: Object.freeze({ ...ATTEMPT, revision: 1 }), operation: operation() })
        : Object.freeze({ disposition, commandKind: "mark-dispatched", commandFingerprint: D, committedOperationRef: OPERATION, operation: operation() });
    const fact = projectM2OperationMutationFactV1(receipt, Object.freeze({ method: "markDispatched", sessionRef: SESSION, operationId: OPERATION.id, attemptId: ATTEMPT.id }));
    expect(fact?.disposition).toBe(disposition);
    expect(fact?.currentOperationRef).toEqual(OPERATION);
    expect(fact && (fact.disposition === "applied" ? fact.currentAttemptRef : fact.verifiedAttemptRef)).toEqual(ATTEMPT);
  });

  it("projects fail-preparation applied facts without latest lookup", () => {
    const receipt = Object.freeze({
      disposition: "applied",
      commandKind: "fail-preparation",
      commandFingerprint: D,
      committedOperationRef: OPERATION,
      changedAttemptRef: ATTEMPT,
      operation: operation(),
    });
    const fact = projectM2OperationMutationFactV1(receipt, Object.freeze({
      method: "failAttemptPreparation",
      sessionRef: SESSION,
      operationId: OPERATION.id,
      attemptId: ATTEMPT.id,
    }));
    expect(fact).toEqual(Object.freeze({
      schemaVersion: 1,
      disposition: "applied",
      commandKind: "fail-preparation",
      commandFingerprint: D,
      currentOperationRef: OPERATION,
      currentAttemptRef: ATTEMPT,
    }));
  });

  it("rejects missing, duplicate and foreign current Attempt projections", () => {
    const base = Object.freeze({ disposition: "applied", commandKind: "cancel-operation", commandFingerprint: D, committedOperationRef: OPERATION, changedAttemptRef: ATTEMPT });
    const context = Object.freeze({ method: "cancel" as const, sessionRef: SESSION, operationId: OPERATION.id, attemptId: ATTEMPT.id });
    expect(projectM2OperationMutationFactV1(Object.freeze({ ...base, operation: operation([]) }), context)).toBeUndefined();
    expect(projectM2OperationMutationFactV1(Object.freeze({ ...base, operation: operation([ATTEMPT, ATTEMPT]) }), context)).toBeUndefined();
    expect(projectM2OperationMutationFactV1(Object.freeze({ ...base, operation: operation([Object.freeze({ ...ATTEMPT, id: "foreign" })]) }), context)).toBeUndefined();
  });

  it("owns byte-stable and variant-sensitive terminal digests", () => {
    const result = Object.freeze({ kind: "result-resource", id: "result-1", revision: 1 });
    const usage = Object.freeze({ kind: "usage-receipt", id: "usage-1", revision: 1 });
    const completed = Object.freeze([1, "completed", OPERATION, ATTEMPT, result, usage]);
    expect(computeM2ModelCallTerminalDigestV1(completed)).toBe(computeM2ModelCallTerminalDigestV1(completed));
    expect(computeM2ModelCallTerminalDigestV1(completed)).not.toBe(computeM2ModelCallTerminalDigestV1(Object.freeze([1, "failed", OPERATION, ATTEMPT, "PROVIDER_ERROR", Object.freeze([]), Object.freeze([])])));
  });

  it("domain-separates all four pre-settle intent vectors from public terminal digests", () => {
    const result = Object.freeze({ kind: "result-resource" as const, id: "result-1", revision: 1 });
    const usage = Object.freeze({ kind: "usage-receipt" as const, id: "usage-1", revision: 1 });
    const binding = Object.freeze({ kind: "model-network-authority-binding" as const, id: `m2authority.${"2".repeat(64)}`, revision: 1 });
    const vectors = Object.freeze([
      Object.freeze([1, "settle-attempt", "completed", OPERATION, ATTEMPT, result, Object.freeze([result]), Object.freeze([usage]), Object.freeze([D])]),
      Object.freeze([1, "settle-attempt", "failed", OPERATION, ATTEMPT, "PROVIDER_ERROR", false, true, Object.freeze([result]), Object.freeze([usage]), Object.freeze([D])]),
      Object.freeze([1, "settle-attempt", "cancelled", OPERATION, ATTEMPT, "MODEL_CANCELLED", Object.freeze([result]), Object.freeze([usage]), Object.freeze([D])]),
      Object.freeze([1, "cancel-operation", "authority-bound-not-dispatched", OPERATION, ATTEMPT, "MODEL_CANCELLED", "model-authority-bound-not-dispatched", binding, D, Object.freeze([]), Object.freeze([]), Object.freeze([])]),
    ]);
    const digests = vectors.map(computeM2ModelCallSettlementIntentFingerprintV1);
    expect(digests).toEqual([
      "sha256:a379b9d54871d79695dafd7a0ebc729ea015db34ad94ea27b2041ad106e45837",
      "sha256:b2e90dce632e9c9ce583026e380539dc3c29d1dee1b40a12b20b6158f218de03",
      "sha256:ed0b0e3718f63c2b9fbeec0b1d545cb491191d4837269787652df60323f1df58",
      "sha256:bc24bc874ff8b20130fef6477b4f9a3d31996fc9bc0f3e7195408f989868affd",
    ]);
    expect(new Set(digests).size).toBe(4);
    expect(digests).not.toContain(computeM2ModelCallTerminalDigestV1(Object.freeze([1, "completed", OPERATION, ATTEMPT, result, usage])));
  });

  it("allows shared Usage digests only across distinct refs and rejects exact-ref or length drift", () => {
    const result = Object.freeze({ kind: "result-resource" as const, id: "result-1", revision: 1 });
    const usageA = Object.freeze({ kind: "usage-receipt" as const, id: "usage-a", revision: 1 });
    const usageB = Object.freeze({ kind: "usage-receipt" as const, id: "usage-b", revision: 1 });
    const validFailed = Object.freeze([1, "settle-attempt", "failed", OPERATION, ATTEMPT, "PROVIDER_ERROR", false, true, Object.freeze([result]), Object.freeze([usageA, usageB]), Object.freeze([D, D])]);
    const validCancelled = Object.freeze([1, "settle-attempt", "cancelled", OPERATION, ATTEMPT, "MODEL_CANCELLED", Object.freeze([result]), Object.freeze([usageA, usageB]), Object.freeze([D, D])]);
    expect(computeM2ModelCallSettlementIntentFingerprintV1(validFailed)).toMatch(/^sha256:/);
    expect(computeM2ModelCallSettlementIntentFingerprintV1(validCancelled)).toMatch(/^sha256:/);
    expect(computeM2ModelCallSettlementIntentFingerprintV1(Object.freeze([...validFailed.slice(0, 9), Object.freeze([usageA, usageA]), Object.freeze([D, D])]))).toBeUndefined();
    expect(computeM2ModelCallSettlementIntentFingerprintV1(Object.freeze([...validFailed.slice(0, 8), Object.freeze([result, result]), Object.freeze([usageA, usageB]), Object.freeze([D, D])]))).toBeUndefined();
    expect(computeM2ModelCallSettlementIntentFingerprintV1(Object.freeze([...validFailed.slice(0, 10), Object.freeze([D])]))).toBeUndefined();
    expect(computeM2ModelCallSettlementIntentFingerprintV1(Object.freeze([1, "settle-attempt", "completed", OPERATION, ATTEMPT, result, Object.freeze([result]), Object.freeze([usageA, usageB]), Object.freeze([D, D])]))).toBeUndefined();
  });
});
