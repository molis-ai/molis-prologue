import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getEffectRecordV1 } from "../../../src/agent/core/application/get-effect.js";
import { getPendingRecordV1 } from "../../../src/agent/core/application/get-pending.js";
import { persistHitlAdjustV1 } from "../../../src/agent/core/application/persist-hitl-adjust.js";
import { persistHitlPairV1 } from "../../../src/agent/core/application/persist-hitl-pair.js";
import { persistOpenPendingV1 } from "../../../src/agent/core/application/persist-pending.js";
import { persistPreparedEffectV1 } from "../../../src/agent/core/application/persist-effect.js";
import { recoverHitlPairAtStartupV1 } from "../../../src/agent/core/application/recover-hitl-pair.js";
import { computeEffectCanonicalInputHashV1 } from "../../../src/kernel/effect-identity.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: string;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-040";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/persist-hitl-pair.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/persist-hitl-pair.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "open-awaiting",
  "extra-key",
  "missing-prepared",
  "allow-grant",
  "later-revision",
  "deny-one",
  "cancel-one",
  "expire-one",
  "adjust-input-hash",
  "replay-open",
  "conflict-grant",
  "recover-torn",
  "identity-extra",
  "text-kind",
]);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const PREPARE = Object.freeze({
  schemaVersion: 1 as const,
  sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 }),
  capability: Object.freeze({ kind: "tool" as const, operation: "invoke" as const }),
  implementationRef: Object.freeze({ kind: "tool" as const, id: "impl-1", revision: 1 }),
  effectClass: "safe_read" as const,
  canonicalInput: Object.freeze({ k: "v" }),
  permissionSnapshotRef: Object.freeze({
    kind: "permission-snapshot" as const,
    id: "snap-1",
    revision: 1,
  }),
  idempotencyKey: "prepare-1",
});
const PENDING_CREATE = Object.freeze({
  schemaVersion: 1 as const,
  ref: Object.freeze({ kind: "pending" as const, id: "pending-approval", revision: 1 }),
  sessionRef: PREPARE.sessionRef,
  operationRef: PREPARE.operationRef,
  state: "open" as const,
  kind: "effect_approval" as const,
  safePromptSummary: "approve effect",
  expiresAt: "2026-08-13T00:00:00.000Z",
  effectRef: Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 2 }),
});
const POLICY_RECEIPT = Object.freeze({
  kind: "policy-receipt" as const,
  id: "receipt-1",
  revision: 1,
});
const GRANT_REF = Object.freeze({
  kind: "authorization-grant" as const,
  id: "grant-1",
  revision: 1,
});
const TEXT_PENDING = Object.freeze({
  schemaVersion: 1 as const,
  ref: Object.freeze({ kind: "pending" as const, id: "pending-text", revision: 1 }),
  sessionRef: PREPARE.sessionRef,
  operationRef: PREPARE.operationRef,
  state: "open" as const,
  kind: "text" as const,
  safePromptSummary: "ask text",
  expiresAt: "2026-08-13T00:00:00.000Z",
  textMaxUtf8Bytes: 64,
});

function wrapStore(
  store: ReturnType<typeof createAtomicStoreKernel>,
  counts: { commit: number },
  dropPending = false,
) {
  let dropNextPending = dropPending;
  return {
    list: store.list.bind(store),
    get: store.get.bind(store),
    async commit(request: Parameters<typeof store.commit>[0]) {
      counts.commit += 1;
      if (dropNextPending && request.kind === "pending-record") {
        dropNextPending = false;
        throw Object.freeze({ code: "STORAGE_UNAVAILABLE" });
      }
      return store.commit(request);
    },
  };
}

async function seedPrepared(
  store: ReturnType<typeof wrapStore>,
): Promise<void> {
  const seeded = await persistPreparedEffectV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    prepare: PREPARE,
    effectRef: EFFECT_REF,
    idempotencyKey: "persist-1",
  }));
  expect(seeded.status).toBe("ok");
}

async function openPair(
  store: ReturnType<typeof wrapStore>,
  key = "open-1",
) {
  return persistHitlPairV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    command: Object.freeze({
      kind: "open-effect-approval",
      policyReceiptRef: POLICY_RECEIPT,
    }),
    pendingCreate: PENDING_CREATE,
    idempotencyKey: key,
  }));
}

describe("WO-ITEM-10-004 persistHitlPairV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-040");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("proposePendingTransitionV1");
    expect(SOURCE).toContain("computeAtomicCommitFingerprint");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("authorization_grant");
    expect(SOURCE).not.toContain("consume_authorization_grant");
    expect(SOURCE).not.toContain("policy/");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    if (row.operation === "extra-key") {
      const result = await persistHitlPairV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "open-effect-approval",
          policyReceiptRef: POLICY_RECEIPT,
        }),
        pendingCreate: PENDING_CREATE,
        idempotencyKey: "open-1",
        extra: true,
      }));
      expect(result).toEqual(row.expected);
      expect(counts.commit).toBe(0);
      return;
    }
    if (row.operation === "identity-extra") {
      const result = await persistHitlPairV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "open-effect-approval",
          policyReceiptRef: POLICY_RECEIPT,
        }),
        pendingCreate: PENDING_CREATE,
        idempotencyKey: "open-1",
        identityFingerprint: `sha256:${"ab".repeat(32)}`,
      }));
      expect(result).toEqual(row.expected);
      expect(counts.commit).toBe(0);
      return;
    }
    if (row.operation === "missing-prepared") {
      const result = await openPair(store);
      expect(result).toEqual(row.expected);
      expect(counts.commit).toBe(0);
      return;
    }
    await seedPrepared(store);
    if (row.operation === "open") {
      const result = await openPair(store);
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.value.effectRecord.state).toBe("awaiting-approval");
      const pending = await getPendingRecordV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        pendingRef: result.value.pendingRef,
      }));
      expect(pending.status).toBe("ok");
      return;
    }
    if (row.operation === "replay") {
      const first = await openPair(store);
      expect(first.status).toBe("ok");
      const before = counts.commit;
      const second = await openPair(store);
      expect(second.status).toBe("ok");
      expect(counts.commit).toBe(before);
      return;
    }
    const opened = await openPair(store);
    expect(opened.status).toBe("ok");
    if (opened.status !== "ok") return;
    const pendingRef = opened.value.pendingRef;
    if (row.operation === "allow") {
      const result = await persistHitlPairV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "respond",
          pendingRef,
          response: Object.freeze({ kind: "allow" }),
          approvalFacts: Object.freeze({ grantRef: GRANT_REF }),
        }),
        idempotencyKey: "allow-1",
      }));
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.value.effectRecord.state).toBe("authorized");
      expect(result.value.effectRecord.authorizationSource).toBe("approval");
      expect(result.value.effectRecord.grantRef).toEqual(GRANT_REF);
      return;
    }
    if (row.operation === "later") {
      const beforeRev = opened.value.effectRecord.ref.revision;
      const result = await persistHitlPairV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "respond",
          pendingRef,
          response: Object.freeze({ kind: "later" }),
        }),
        idempotencyKey: "later-1",
      }));
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.value.effectRecord.ref.revision).toBe(beforeRev);
      expect(result.value.pendingRecord.ref.revision).toBe(pendingRef.revision + 1);
      expect(result.value.pendingRecord.state).toBe("open");
      return;
    }
    if (row.operation === "deny") {
      const result = await persistHitlPairV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "respond",
          pendingRef,
          response: Object.freeze({ kind: "deny" }),
        }),
        idempotencyKey: "deny-1",
      }));
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.value.effectRecord.state).toBe("denied");
      return;
    }
    if (row.operation === "cancel") {
      const result = await persistHitlPairV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "cancel",
          pendingRef,
        }),
        idempotencyKey: "cancel-1",
      }));
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.value.effectRecord.state).toBe("cancelled");
      return;
    }
    if (row.operation === "expire") {
      const result = await persistHitlPairV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "expire",
          pendingRef,
        }),
        idempotencyKey: "expire-1",
      }));
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.value.effectRecord.state).toBe("denied");
      expect(result.value.effectRecord.denialReasonCode).toBe("approval-expired");
      return;
    }
    if (row.operation === "adjust") {
      const nextInput = Object.freeze({ k: "w" });
      const hashed = computeEffectCanonicalInputHashV1(Object.freeze({
        schemaVersion: 1,
        canonicalInput: nextInput,
      }));
      expect(hashed.status).toBe("ok");
      if (hashed.status !== "ok") return;
      const result = await persistHitlAdjustV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "respond",
          pendingRef,
          response: Object.freeze({ kind: "adjust", canonicalInput: nextInput }),
        }),
        inputHash: hashed.value.inputHash,
        idempotencyKey: "adjust-1",
      }));
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.value.effectRecord.state).toBe("prepared");
      expect(result.value.effectRecord.inputHash).toBe(hashed.value.inputHash);
      expect(result.value.effectRecord.grantRef).toBeUndefined();
      expect(result.value.pendingRecord.state).toBe("resolved");
      return;
    }
    if (row.operation === "conflict-grant") {
      const first = await persistHitlPairV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "respond",
          pendingRef,
          response: Object.freeze({ kind: "allow" }),
          approvalFacts: Object.freeze({ grantRef: GRANT_REF }),
        }),
        idempotencyKey: "allow-1",
      }));
      expect(first.status).toBe("ok");
      const result = await persistHitlPairV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "respond",
          pendingRef,
          response: Object.freeze({ kind: "allow" }),
          approvalFacts: Object.freeze({
            grantRef: Object.freeze({
              kind: "authorization-grant" as const,
              id: "grant-2",
              revision: 1,
            }),
          }),
        }),
        idempotencyKey: "allow-1",
      }));
      expect(result).toEqual(row.expected);
      return;
    }
    if (row.operation === "recover") {
      const tornCounts = { commit: 0 };
      const tornStore = wrapStore(
        createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }),
        tornCounts,
        true,
      );
      await seedPrepared(tornStore);
      const torn = await openPair(tornStore);
      expect(torn.status).toBe("error");
      const recovered = await recoverHitlPairAtStartupV1(Object.freeze({
        store: tornStore,
        runtimeOwner: OWNER,
        effectRef: Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 2 }),
      }));
      expect(recovered.status).toBe("ok");
      if (recovered.status !== "ok") return;
      expect(recovered.value.pendingRecord?.state).toBe("open");
      return;
    }
    if (row.operation === "text-kind") {
      const text = await persistOpenPendingV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        record: TEXT_PENDING,
        idempotencyKey: "text-1",
      }));
      expect(text.status).toBe("ok");
      if (text.status !== "ok") return;
      const result = await persistHitlPairV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "respond",
          pendingRef: text.value.pendingRef,
          response: Object.freeze({ kind: "allow" }),
          approvalFacts: Object.freeze({ grantRef: GRANT_REF }),
        }),
        idempotencyKey: "allow-text",
      }));
      expect(result).toEqual(row.expected);
      return;
    }
    throw new Error(`unhandled ${row.operation}`);
  });
});
