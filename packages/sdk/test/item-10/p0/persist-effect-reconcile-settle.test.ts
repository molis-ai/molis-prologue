import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyPersistedEffectStartupV1 } from "../../../src/agent/core/application/classify-effect-startup.js";
import { getEffectRecordV1 } from "../../../src/agent/core/application/get-effect.js";
import { persistPreparedEffectAuthorizeByPolicyV1 } from "../../../src/agent/core/application/persist-effect-authorize.js";
import { persistEffectBeginDispatchV1 } from "../../../src/agent/core/application/persist-effect-begin-dispatch.js";
import { persistPreparedEffectV1 } from "../../../src/agent/core/application/persist-effect.js";
import { persistEffectRequireReconciliationV1 } from "../../../src/agent/core/application/persist-effect-reconcile.js";
import { persistEffectReconcileSettleV1 } from "../../../src/agent/core/application/persist-effect-reconcile-settle.js";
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
  fixtureId: "FX-ITEM-10-025";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/persist-effect-reconcile-settle.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/persist-effect-reconcile-settle.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-reconcile", "extra-key", "missing-row"]);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const PREPARE_REF = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const RECEIPT_REF = Object.freeze({
  kind: "policy-receipt" as const,
  id: "policy-1",
  revision: 1,
});
const FENCE_REF = Object.freeze({
  kind: "dispatch-fence" as const,
  id: "fence-1",
  revision: 1,
});
const EFFECT_RECEIPT = Object.freeze({
  kind: "effect-receipt" as const,
  id: "receipt-1",
  revision: 1,
});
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

async function seedReconciliationRequired(
  store: ReturnType<typeof wrapStore>,
  effectId = "effect-1",
) {
  const prepareRef = Object.freeze({ kind: "effect" as const, id: effectId, revision: 1 });
  const seeded = await persistPreparedEffectV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    prepare: { ...PREPARE, idempotencyKey: `prepare-${effectId}` },
    effectRef: prepareRef,
    idempotencyKey: `prepare-${effectId}`,
  }));
  expect(seeded.status).toBe("ok");
  const authorized = await persistPreparedEffectAuthorizeByPolicyV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    command: Object.freeze({
      kind: "authorize-by-policy",
      effectRef: prepareRef,
      policyReceiptRef: RECEIPT_REF,
    }),
    idempotencyKey: `auth-${effectId}`,
  }));
  expect(authorized.status).toBe("ok");
  if (authorized.status !== "ok") throw new Error("authorize");
  const dispatched = await persistEffectBeginDispatchV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    command: Object.freeze({
      kind: "begin-dispatch",
      effectRef: authorized.value.effectRef,
      fenceRef: FENCE_REF,
    }),
    idempotencyKey: `dispatch-${effectId}`,
  }));
  expect(dispatched.status).toBe("ok");
  if (dispatched.status !== "ok") throw new Error("dispatch");
  const reconciled = await persistEffectRequireReconciliationV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    command: Object.freeze({
      kind: "require-reconciliation",
      effectRef: dispatched.value.effectRef,
    }),
    idempotencyKey: `require-${effectId}`,
  }));
  expect(reconciled.status).toBe("ok");
  if (reconciled.status !== "ok") throw new Error("require");
  return reconciled.value;
}

describe("WO-ITEM-10-004-M persistEffectReconcileSettleV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-025");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("proposeEffectTransitionV1");
    expect(SOURCE).toContain("reconcile-succeeded");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    if (row.operation === "reconcile") {
      const required = await seedReconciliationRequired(store);
      const result = await persistEffectReconcileSettleV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "reconcile-succeeded",
          effectRef: required.effectRef,
          effectReceiptRef: EFFECT_RECEIPT,
        }),
        idempotencyKey: "recon-1",
      }));
      expect(result.status).toBe("ok");
      if (result.status === "ok") {
        expect(result.value.record.state).toBe("succeeded");
        expect(result.value.record.terminalReceiptRef?.id).toBe("receipt-1");
        expect(result.value.record.fenceRef?.id).toBe("fence-1");
        expect(result.value.effectRef.revision).toBe(5);
      }
      return;
    }
    if (row.operation === "extra") {
      const result = await persistEffectReconcileSettleV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "reconcile-succeeded",
          effectRef: PREPARE_REF,
          effectReceiptRef: EFFECT_RECEIPT,
        }),
        idempotencyKey: "recon-1",
        inspect: true,
      }));
      expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
      expect(counts.commit).toBe(0);
      return;
    }
    const result = await persistEffectReconcileSettleV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "reconcile-succeeded",
        effectRef: PREPARE_REF,
        effectReceiptRef: EFFECT_RECEIPT,
      }),
      idempotencyKey: "recon-1",
    }));
    expect(result).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
    expect(counts.commit).toBe(0);
  });

  it("replays same key, conflicts on opposite kind, and failed reconcile is local-replay", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const required = await seedReconciliationRequired(store);
    const first = await persistEffectReconcileSettleV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "reconcile-succeeded",
        effectRef: required.effectRef,
        effectReceiptRef: EFFECT_RECEIPT,
      }),
      idempotencyKey: "recon-1",
    }));
    expect(first.status).toBe("ok");
    const commitsAfterFirst = counts.commit;
    const replay = await persistEffectReconcileSettleV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "reconcile-succeeded",
        effectRef: required.effectRef,
        effectReceiptRef: EFFECT_RECEIPT,
      }),
      idempotencyKey: "recon-1",
    }));
    expect(replay.status).toBe("ok");
    expect(counts.commit).toBe(commitsAfterFirst);

    const conflicted = await persistEffectReconcileSettleV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "reconcile-failed",
        effectRef: required.effectRef,
        effectReceiptRef: EFFECT_RECEIPT,
      }),
      idempotencyKey: "recon-1",
    }));
    expect(conflicted).toEqual({ status: "error", code: "IDEMPOTENCY_CONFLICT" });

    if (first.status !== "ok") return;
    const loaded = await getEffectRecordV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: first.value.effectRef,
    }));
    expect(loaded.status).toBe("ok");
    if (loaded.status === "ok") {
      expect(loaded.value.record.state).toBe("succeeded");
    }

    const failedSeed = await seedReconciliationRequired(store, "effect-fail");
    const failed = await persistEffectReconcileSettleV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "reconcile-failed",
        effectRef: failedSeed.effectRef,
        effectReceiptRef: Object.freeze({
          kind: "effect-receipt" as const,
          id: "receipt-fail",
          revision: 1,
        }),
      }),
      idempotencyKey: "recon-fail",
    }));
    expect(failed.status).toBe("ok");
    if (failed.status !== "ok") return;
    expect(failed.value.record.state).toBe("failed");
    const classified = await classifyPersistedEffectStartupV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: failed.value.effectRef,
    }));
    expect(classified.status).toBe("ok");
    if (classified.status === "ok") {
      expect(classified.value.class).toBe("local-replay");
    }
  });
});
