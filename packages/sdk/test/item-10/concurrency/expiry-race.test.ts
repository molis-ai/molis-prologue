import { describe, expect, it } from "vitest";

import { persistPreparedEffectV1 } from "../../../src/agent/core/application/persist-effect.js";
import { persistHitlPairV1 } from "../../../src/agent/core/application/persist-hitl-pair.js";
import { recoverHitlPairAtStartupV1 } from "../../../src/agent/core/application/recover-hitl-pair.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-expiry-race", revision: 1 });
const PREPARE = Object.freeze({
  schemaVersion: 1 as const,
  sessionRef: Object.freeze({ kind: "session" as const, id: "session-expiry-race", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "operation-expiry-race", revision: 1 }),
  capability: Object.freeze({ kind: "tool" as const, operation: "invoke" as const }),
  implementationRef: Object.freeze({ kind: "tool" as const, id: "impl-expiry-race", revision: 1 }),
  effectClass: "mutating_local" as const,
  canonicalInput: Object.freeze({ action: "expiry-race" }),
  permissionSnapshotRef: Object.freeze({
    kind: "permission-snapshot" as const,
    id: "snapshot-expiry-race",
    revision: 1,
  }),
  idempotencyKey: "prepare-expiry-race",
});
const PENDING_CREATE = Object.freeze({
  schemaVersion: 1 as const,
  ref: Object.freeze({ kind: "pending" as const, id: "pending-expiry-race", revision: 1 }),
  sessionRef: PREPARE.sessionRef,
  operationRef: PREPARE.operationRef,
  state: "open" as const,
  kind: "effect_approval" as const,
  safePromptSummary: "Approve before expiry",
  expiresAt: "2026-08-24T12:00:00.000Z",
  effectRef: Object.freeze({ kind: "effect" as const, id: EFFECT_REF.id, revision: 2 }),
});
const POLICY_RECEIPT_REF = Object.freeze({
  kind: "policy-receipt" as const,
  id: "policy-expiry-race",
  revision: 1,
});
const GRANT_REF = Object.freeze({
  kind: "authorization-grant" as const,
  id: "grant-expiry-race",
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

async function seedAndOpen(store: ReturnType<typeof wrapStore>, suffix: string) {
  const prepared = await persistPreparedEffectV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    prepare: PREPARE,
    effectRef: EFFECT_REF,
    idempotencyKey: `persist-expiry-race-${suffix}`,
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
    idempotencyKey: `open-expiry-race-${suffix}`,
  }));
  expect(opened.status).toBe("ok");
  if (opened.status !== "ok") throw new Error("failed to open approval pair");
  return opened.value;
}

async function runSchedule(first: "allow" | "expire"): Promise<void> {
  const counts = { commit: 0 };
  const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
  const opened = await seedAndOpen(store, first);
  const allow = () => persistHitlPairV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    command: Object.freeze({
      kind: "respond" as const,
      pendingRef: opened.pendingRef,
      response: Object.freeze({ kind: "allow" as const }),
      approvalFacts: Object.freeze({ grantRef: GRANT_REF }),
    }),
    idempotencyKey: `allow-expiry-race-${first}`,
  }));
  const expire = () => persistHitlPairV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    command: Object.freeze({
      kind: "expire" as const,
      pendingRef: opened.pendingRef,
    }),
    idempotencyKey: `expire-expiry-race-${first}`,
  }));
  const firstOperation = first === "allow" ? allow : expire;
  const secondOperation = first === "allow" ? expire : allow;

  const results = await Promise.all([firstOperation(), secondOperation()]);
  expect(results.filter((result) => result.status === "ok")).toHaveLength(1);
  expect(results.filter((result) => result.status === "error")).toHaveLength(1);
  expect(results[1]).toEqual({ status: "error", code: "EFFECT_STALE_REVISION" });
  const winner = results[0];
  if (winner?.status !== "ok") throw new Error("first enqueued command did not win");

  if (first === "allow") {
    expect(winner.value.effectRecord.state).toBe("authorized");
    expect(winner.value.effectRecord.grantRef).toEqual(GRANT_REF);
    expect(winner.value.pendingRecord.state).toBe("resolved");
    expect(winner.value.terminal).toBeUndefined();
  } else {
    expect(winner.value.effectRecord.state).toBe("denied");
    expect(winner.value.effectRecord.denialReasonCode).toBe("approval-expired");
    expect(winner.value.effectRecord.grantRef).toBeUndefined();
    expect(winner.value.pendingRecord.state).toBe("expired");
    expect(winner.value.terminal).toEqual({ kind: "expire" });
    expect(JSON.stringify(winner.value)).not.toContain(GRANT_REF.id);
  }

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
  if (first === "expire") {
    expect(recovered.value.effectRecord.state).toBe("denied");
    expect(recovered.value.effectRecord.denialReasonCode).toBe("approval-expired");
    expect(recovered.value.pendingRecord?.state).toBe("expired");
    expect(JSON.stringify(recovered.value)).not.toContain(GRANT_REF.id);
  }
}

describe("WO-ITEM-10-007 allow and expiry race", () => {
  it("keeps the authorized pair when allow is enqueued first", async () => {
    await runSchedule("allow");
  });

  it("keeps the denied expired pair when expiry is enqueued first", async () => {
    await runSchedule("expire");
  });
});
