import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { persistPreparedEffectAuthorizeByPolicyV1 } from "../../../src/agent/core/application/persist-effect-authorize.js";
import {
  EFFECT_RECORD_KIND,
  EFFECT_RECORD_STORE_CODEC,
  persistPreparedEffectV1,
} from "../../../src/agent/core/application/persist-effect.js";
import { persistEffectRequireReconciliationV1 } from "../../../src/agent/core/application/persist-effect-reconcile.js";
import { recoverPersistedEffectAtStartupV1 } from "../../../src/agent/core/application/recover-effect-startup.js";
import { computeAtomicCommitFingerprint } from "../../../src/kernel/atomic-commit-fingerprint.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
  class?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: string;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-028";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/recover-effect-startup.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/recover-effect-startup.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-dispatching",
  "legal-prepared",
  "extra-key",
  "missing-row",
]);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const HASH = `sha256:${"aa".repeat(32)}` as const;
const PREPARED_REF = Object.freeze({ kind: "effect" as const, id: "effect-prep", revision: 1 });
const RECEIPT_REF = Object.freeze({
  kind: "policy-receipt" as const,
  id: "policy-1",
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

function dispatchingRecord(id: string, revision: number) {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({ kind: "effect" as const, id, revision }),
    sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
    operationRef: Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 }),
    capability: Object.freeze({ kind: "tool" as const, operation: "invoke" as const }),
    implementationRef: Object.freeze({ kind: "tool" as const, id: "tool-1", revision: 1 }),
    effectClass: "mutating_local" as const,
    state: "dispatching" as const,
    inputHash: HASH,
    permissionSnapshotRef: Object.freeze({
      kind: "permission-snapshot" as const,
      id: "perm-1",
      revision: 1,
    }),
    policyReceiptRef: Object.freeze({
      kind: "policy-receipt" as const,
      id: "policy-1",
      revision: 1,
    }),
    authorizationSource: "policy" as const,
    fenceRef: Object.freeze({
      kind: "dispatch-fence" as const,
      id: "fence-1",
      revision: 1,
    }),
  });
}

async function plantDispatching(
  store: ReturnType<typeof wrapStore>,
  id: string,
  revision: number,
  key: string,
): Promise<void> {
  const envelope = Object.freeze({
    schemaVersion: 1 as const,
    owner: OWNER,
    effectId: id,
    record: dispatchingRecord(id, revision),
    lastCommand: Object.freeze({ idempotencyKey: key }),
  });
  const commitInput = Object.freeze({
    owner: OWNER,
    kind: EFFECT_RECORD_KIND,
    id,
    expectedRevision: 0,
    value: envelope,
    codec: EFFECT_RECORD_STORE_CODEC,
  });
  await store.commit(Object.freeze({
    ...commitInput,
    idempotencyKey: key,
    inputFingerprint: computeAtomicCommitFingerprint(commitInput),
  }));
}

describe("WO-ITEM-10-004-O recoverPersistedEffectAtStartupV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-028");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("getEffectRecordV1");
    expect(SOURCE).toContain("classifyEffectStartupV1");
    expect(SOURCE).toContain("persistEffectRequireReconciliationV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const effectRef = Object.freeze({ kind: "effect" as const, id: "effect-disp", revision: 2 });
    if (row.operation === "dispatching") {
      await plantDispatching(store, effectRef.id, 2, "plant-1");
      const result = await recoverPersistedEffectAtStartupV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        effectRef,
        idempotencyKey: "recover-1",
      }));
      expect(result.status).toBe("ok");
      if (result.status === "ok") {
        expect(result.value.class).toBe("reconcile");
        expect(result.value.record.state).toBe("reconciliation-required");
        expect(result.value.effectRef.revision).toBe(3);
      }
      expect(counts.commit).toBe(2);
      return;
    }
    if (row.operation === "prepared") {
      const seeded = await persistPreparedEffectV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        prepare: PREPARE,
        effectRef: PREPARED_REF,
        idempotencyKey: "persist-1",
      }));
      expect(seeded.status).toBe("ok");
      const commitsAfterSeed = counts.commit;
      const result = await recoverPersistedEffectAtStartupV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        effectRef: PREPARED_REF,
        idempotencyKey: "recover-prep",
      }));
      expect(result.status).toBe("ok");
      if (result.status === "ok") {
        expect(result.value.class).toBe("recoverable-wait");
        expect(result.value.record.state).toBe("prepared");
        expect(result.value.effectRef.revision).toBe(1);
      }
      expect(counts.commit).toBe(commitsAfterSeed);
      return;
    }
    if (row.operation === "extra") {
      const result = await recoverPersistedEffectAtStartupV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        effectRef,
        idempotencyKey: "recover-1",
        inspect: true,
      }));
      expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
      expect(counts.commit).toBe(0);
      return;
    }
    const result = await recoverPersistedEffectAtStartupV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef,
      idempotencyKey: "recover-1",
    }));
    expect(result).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
    expect(counts.commit).toBe(0);
  });

  it("replays dispatching same key and leaves authorized write-0", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const effectRef = Object.freeze({ kind: "effect" as const, id: "effect-disp", revision: 2 });
    await plantDispatching(store, effectRef.id, 2, "plant-1");
    const first = await recoverPersistedEffectAtStartupV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef,
      idempotencyKey: "recover-1",
    }));
    expect(first.status).toBe("ok");
    const commitsAfterFirst = counts.commit;
    const replay = await recoverPersistedEffectAtStartupV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: first.status === "ok" ? first.value.effectRef : effectRef,
      idempotencyKey: "recover-1",
    }));
    expect(replay.status).toBe("ok");
    if (replay.status === "ok") {
      expect(replay.value.class).toBe("reconcile");
      expect(replay.value.record.state).toBe("reconciliation-required");
    }
    expect(counts.commit).toBe(commitsAfterFirst);

    const seeded = await persistPreparedEffectV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      prepare: PREPARE,
      effectRef: PREPARED_REF,
      idempotencyKey: "persist-1",
    }));
    expect(seeded.status).toBe("ok");
    const authorized = await persistPreparedEffectAuthorizeByPolicyV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "authorize-by-policy",
        effectRef: PREPARED_REF,
        policyReceiptRef: RECEIPT_REF,
      }),
      idempotencyKey: "auth-1",
    }));
    expect(authorized.status).toBe("ok");
    if (authorized.status !== "ok") return;
    const commitsAfterAuth = counts.commit;
    const recovered = await recoverPersistedEffectAtStartupV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: authorized.value.effectRef,
      idempotencyKey: "recover-auth",
    }));
    expect(recovered.status).toBe("ok");
    if (recovered.status === "ok") {
      expect(recovered.value.class).toBe("re-evaluate");
      expect(recovered.value.record.state).toBe("authorized");
    }
    expect(counts.commit).toBe(commitsAfterAuth);

    const required = await persistEffectRequireReconciliationV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "require-reconciliation",
        effectRef,
      }),
      idempotencyKey: "recover-1",
    }));
    expect(required.status).toBe("ok");
  });
});
