import type { ExactRef } from "../../kernel/identity.js";
import type { ClockPort } from "../../kernel/clock.js";
import type { PolicyReceiptPort } from "../core/ports/policy-receipt-port.js";
import {
  createPolicyReceiptError,
  decodePolicyReceiptInspectInput,
  decodePolicyReceiptIssueFacts,
  decodePolicyReceiptRevokeInput,
  fingerprintPolicyReceipt,
  freezePolicyReceiptSnapshot,
  type PolicyReceiptSnapshotV1,
} from "../core/domain/policy-receipt.js";

export type M2MemoryPolicyReceiptPortInputV1 = Readonly<{
  clock: ClockPort;
  ownerDigest: `sha256:${string}`;
  runtimeInstanceId: string;
  hostInstanceEpoch: string;
}>;

type Row = Readonly<{
  snapshot: PolicyReceiptSnapshotV1;
  issueKey: string;
}>;

export function createM2MemoryPolicyReceiptPortV1(input: M2MemoryPolicyReceiptPortInputV1): PolicyReceiptPort {
  const rows = new Map<string, Row>();
  const issueKeys = new Map<string, string>();

  return Object.freeze({
    async issue(raw: unknown): Promise<PolicyReceiptSnapshotV1> {
      const facts = decodePolicyReceiptIssueFacts(raw);
      const existingId = issueKeys.get(facts.idempotencyKey);
      if (existingId !== undefined) {
        const existing = rows.get(existingId);
        if (!existing) throw createPolicyReceiptError("POLICY_RECEIPT_NOT_FOUND", "issue");
        const same =
          existing.snapshot.decision === facts.decision
          && existing.snapshot.reasonCode === facts.reasonCode
          && existing.snapshot.hard === facts.hard
          && existing.snapshot.targetFingerprint === facts.targetFingerprint
          && existing.snapshot.rulesFingerprint === facts.rulesFingerprint
          && existing.issueKey === facts.idempotencyKey;
        if (!same) throw createPolicyReceiptError("POLICY_RECEIPT_IDEMPOTENCY_CONFLICT", "issue");
        return existing.snapshot;
      }
      const issuedAtMonotonicMs = input.clock.now().monotonicMs;
      if (!Number.isSafeInteger(issuedAtMonotonicMs) || issuedAtMonotonicMs < 0) {
        throw createPolicyReceiptError("POLICY_RECEIPT_INPUT_INVALID", "issue");
      }
      const expiresAtMonotonicMs = issuedAtMonotonicMs + facts.ttlMs;
      const ref: ExactRef<"policy-receipt"> = Object.freeze({
        kind: "policy-receipt",
        id: `receipt:${facts.idempotencyKey}`,
        revision: 1,
      });
      const receiptDigest = fingerprintPolicyReceipt(Object.freeze({
        ref,
        decision: facts.decision,
        reasonCode: facts.reasonCode,
        hard: facts.hard,
        capability: facts.capability,
        targetFingerprint: facts.targetFingerprint,
        rulesFingerprint: facts.rulesFingerprint,
        issuedAtMonotonicMs,
        expiresAtMonotonicMs,
        ownerDigest: input.ownerDigest,
        runtimeInstance: input.runtimeInstanceId,
        hostInstanceEpoch: input.hostInstanceEpoch,
      }));
      const snapshot = freezePolicyReceiptSnapshot(Object.freeze({
        schemaVersion: 1 as const,
        receiptVersion: "policy-receipt-v1" as const,
        ref,
        evaluatorVersion: "policy-v1" as const,
        decision: facts.decision,
        reasonCode: facts.reasonCode,
        hard: facts.hard,
        capability: facts.capability,
        targetFingerprint: facts.targetFingerprint,
        rulesFingerprint: facts.rulesFingerprint,
        issuedAtMonotonicMs,
        expiresAtMonotonicMs,
        status: "active" as const,
        receiptDigest,
      }));
      rows.set(ref.id, Object.freeze({ snapshot, issueKey: facts.idempotencyKey }));
      issueKeys.set(facts.idempotencyKey, ref.id);
      return snapshot;
    },
    async inspect(raw: unknown): Promise<PolicyReceiptSnapshotV1> {
      const decoded = decodePolicyReceiptInspectInput(raw);
      const row = rows.get(decoded.ref.id);
      if (!row || row.snapshot.ref.revision !== decoded.ref.revision) {
        throw createPolicyReceiptError("POLICY_RECEIPT_NOT_FOUND", "inspect");
      }
      return row.snapshot;
    },
    async revoke(raw: unknown): Promise<PolicyReceiptSnapshotV1> {
      const decoded = decodePolicyReceiptRevokeInput(raw);
      const row = rows.get(decoded.ref.id);
      if (!row || row.snapshot.ref.revision !== decoded.ref.revision) {
        throw createPolicyReceiptError("POLICY_RECEIPT_NOT_FOUND", "revoke");
      }
      const snapshot = freezePolicyReceiptSnapshot(Object.freeze({
        ...row.snapshot,
        status: "revoked" as const,
      }));
      rows.set(decoded.ref.id, Object.freeze({ snapshot, issueKey: row.issueKey }));
      return snapshot;
    },
  });
}
