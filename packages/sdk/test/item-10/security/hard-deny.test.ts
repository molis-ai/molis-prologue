import { describe, expect, it } from "vitest";

import { getPendingRecordV1 } from "../../../src/agent/core/application/get-pending.js";
import { persistPreparedEffectV1 } from "../../../src/agent/core/application/persist-effect.js";
import { persistPreparedEffectTerminalV1 } from "../../../src/agent/core/application/persist-effect-terminal.js";
import { persistHitlPairV1 } from "../../../src/agent/core/application/persist-hitl-pair.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-hard-deny", revision: 1 });
const PENDING_REF = Object.freeze({ kind: "pending" as const, id: "pending-hard-deny", revision: 1 });
const PREPARE = Object.freeze({
  schemaVersion: 1 as const,
  sessionRef: Object.freeze({ kind: "session" as const, id: "session-hard-deny", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "operation-hard-deny", revision: 1 }),
  capability: Object.freeze({ kind: "tool" as const, operation: "invoke" as const }),
  implementationRef: Object.freeze({ kind: "tool" as const, id: "impl-hard-deny", revision: 1 }),
  effectClass: "mutating_external" as const,
  canonicalInput: Object.freeze({ action: "blocked" }),
  permissionSnapshotRef: Object.freeze({
    kind: "permission-snapshot" as const,
    id: "snapshot-hard-deny",
    revision: 1,
  }),
  idempotencyKey: "prepare-hard-deny",
});
const CANDIDATE_PENDING = Object.freeze({
  schemaVersion: 1 as const,
  ref: PENDING_REF,
  sessionRef: PREPARE.sessionRef,
  operationRef: PREPARE.operationRef,
  state: "open" as const,
  kind: "effect_approval" as const,
  safePromptSummary: "Approve the blocked effect",
  expiresAt: "2026-08-24T12:00:00.000Z",
  effectRef: Object.freeze({ kind: "effect" as const, id: EFFECT_REF.id, revision: 3 }),
});
const POLICY_RECEIPT_REF = Object.freeze({
  kind: "policy-receipt" as const,
  id: "policy-hard-deny",
  revision: 1,
});

function wrapStore(
  store: ReturnType<typeof createAtomicStoreKernel>,
  counts: { commit: number },
) {
  return {
    list: store.list.bind(store),
    get: store.get.bind(store),
    async commit(request: Parameters<typeof store.commit>[0]) {
      counts.commit += 1;
      return store.commit(request);
    },
  };
}

describe("WO-ITEM-10-007 hard deny", () => {
  it("does not let approval reopen an effect after a hard deny", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const prepared = await persistPreparedEffectV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      prepare: PREPARE,
      effectRef: EFFECT_REF,
      idempotencyKey: "persist-hard-deny",
    }));
    expect(prepared.status).toBe("ok");

    const denied = await persistPreparedEffectTerminalV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "deny" as const,
        effectRef: EFFECT_REF,
        reasonCode: "hard-deny",
      }),
      idempotencyKey: "deny-hard-deny",
    }));
    expect(denied.status).toBe("ok");
    if (denied.status !== "ok") return;
    expect(denied.value.record.state).toBe("denied");
    expect(denied.value.record.denialReasonCode).toBe("hard-deny");
    const commitsAfterDeny = counts.commit;

    const reopened = await persistHitlPairV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "open-effect-approval" as const,
        policyReceiptRef: POLICY_RECEIPT_REF,
      }),
      pendingCreate: CANDIDATE_PENDING,
      idempotencyKey: "reopen-hard-deny",
    }));
    expect(reopened).toEqual({ status: "error", code: "EFFECT_INVALID_TRANSITION" });
    expect(counts.commit).toBe(commitsAfterDeny);

    const candidate = await getPendingRecordV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: PENDING_REF,
    }));
    expect(candidate).toEqual({ status: "error", code: "PENDING_NOT_FOUND" });
  });
});
