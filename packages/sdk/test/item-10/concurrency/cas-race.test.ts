import { describe, expect, it } from "vitest";

import { persistPreparedEffectV1 } from "../../../src/agent/core/application/persist-effect.js";
import { persistHitlPairV1 } from "../../../src/agent/core/application/persist-hitl-pair.js";
import { recoverHitlPairAtStartupV1 } from "../../../src/agent/core/application/recover-hitl-pair.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-cas-race", revision: 1 });
const PREPARE = Object.freeze({
  schemaVersion: 1 as const,
  sessionRef: Object.freeze({ kind: "session" as const, id: "session-cas-race", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "operation-cas-race", revision: 1 }),
  capability: Object.freeze({ kind: "tool" as const, operation: "invoke" as const }),
  implementationRef: Object.freeze({ kind: "tool" as const, id: "impl-cas-race", revision: 1 }),
  effectClass: "mutating_local" as const,
  canonicalInput: Object.freeze({ action: "race" }),
  permissionSnapshotRef: Object.freeze({
    kind: "permission-snapshot" as const,
    id: "snapshot-cas-race",
    revision: 1,
  }),
  idempotencyKey: "prepare-cas-race",
});
const PENDING_CREATE = Object.freeze({
  schemaVersion: 1 as const,
  ref: Object.freeze({ kind: "pending" as const, id: "pending-cas-race", revision: 1 }),
  sessionRef: PREPARE.sessionRef,
  operationRef: PREPARE.operationRef,
  state: "open" as const,
  kind: "effect_approval" as const,
  safePromptSummary: "Approve the raced effect",
  expiresAt: "2026-08-24T12:00:00.000Z",
  effectRef: Object.freeze({ kind: "effect" as const, id: EFFECT_REF.id, revision: 2 }),
});
const POLICY_RECEIPT_REF = Object.freeze({
  kind: "policy-receipt" as const,
  id: "policy-cas-race",
  revision: 1,
});
const CONTENDERS = Object.freeze([
  Object.freeze({
    idempotencyKey: "allow-cas-race-a",
    grantRef: Object.freeze({
      kind: "authorization-grant" as const,
      id: "grant-cas-race-a",
      revision: 1,
    }),
  }),
  Object.freeze({
    idempotencyKey: "allow-cas-race-b",
    grantRef: Object.freeze({
      kind: "authorization-grant" as const,
      id: "grant-cas-race-b",
      revision: 1,
    }),
  }),
]);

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

async function seedAndOpen(store: ReturnType<typeof wrapStore>) {
  const prepared = await persistPreparedEffectV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    prepare: PREPARE,
    effectRef: EFFECT_REF,
    idempotencyKey: "persist-cas-race",
  }));
  expect(prepared.status).toBe("ok");
  if (prepared.status !== "ok") throw new Error("failed to seed prepared effect");

  const opened = await persistHitlPairV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    command: Object.freeze({
      kind: "open-effect-approval" as const,
      policyReceiptRef: POLICY_RECEIPT_REF,
    }),
    pendingCreate: PENDING_CREATE,
    idempotencyKey: "open-cas-race",
  }));
  expect(opened.status).toBe("ok");
  if (opened.status !== "ok") throw new Error("failed to open approval pair");
  return opened.value;
}

describe("WO-ITEM-10-007 approval CAS race", () => {
  it("commits exactly one allow winner and recovers the same durable pair", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const opened = await seedAndOpen(store);

    const results = await Promise.all(CONTENDERS.map((contender) =>
      persistHitlPairV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "respond" as const,
          pendingRef: opened.pendingRef,
          response: Object.freeze({ kind: "allow" as const }),
          approvalFacts: Object.freeze({ grantRef: contender.grantRef }),
        }),
        idempotencyKey: contender.idempotencyKey,
      }))
    ));

    expect(results.filter((result) => result.status === "ok")).toHaveLength(1);
    expect(results.filter((result) => result.status === "error")).toHaveLength(1);
    const winnerIndex = results.findIndex((result) => result.status === "ok");
    const loserIndex = results.findIndex((result) => result.status === "error");
    const winner = results[winnerIndex];
    const loser = results[loserIndex];
    const winningContender = CONTENDERS[winnerIndex];
    const losingContender = CONTENDERS[loserIndex];
    if (
      winner?.status !== "ok"
      || loser?.status !== "error"
      || winningContender === undefined
      || losingContender === undefined
    ) {
      throw new Error("expected one allow winner and one loser");
    }
    expect(loser).toEqual({ status: "error", code: "EFFECT_STALE_REVISION" });
    expect(winner.value.effectRecord.state).toBe("authorized");
    expect(winner.value.effectRecord.authorizationSource).toBe("approval");
    expect(winner.value.effectRecord.grantRef).toEqual(winningContender.grantRef);
    expect(winner.value.pendingRecord.state).toBe("resolved");
    expect(JSON.stringify(winner.value)).not.toContain(losingContender.grantRef.id);

    const commitsBeforeRecovery = counts.commit;
    const recovered = await recoverHitlPairAtStartupV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: winner.value.effectRef,
    }));
    expect(recovered.status).toBe("ok");
    if (recovered.status !== "ok") return;
    expect(counts.commit).toBe(commitsBeforeRecovery);
    expect(recovered.value.effectRecord).toEqual(winner.value.effectRecord);
    expect(recovered.value.pendingRecord).toEqual(winner.value.pendingRecord);
    expect(recovered.value.effectStoreRevision).toBe(winner.value.effectStoreRevision);
    expect(recovered.value.pendingStoreRevision).toBe(winner.value.pendingStoreRevision);
    expect(recovered.value.effectRecord.grantRef).toEqual(winningContender.grantRef);
    expect(JSON.stringify(recovered.value)).not.toContain(losingContender.grantRef.id);
  });
});
