import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyPersistedEffectStartupV1 } from "../../../src/agent/core/application/classify-effect-startup.js";
import { getEffectRecordV1 } from "../../../src/agent/core/application/get-effect.js";
import {
  EFFECT_RECORD_KIND,
  EFFECT_RECORD_STORE_CODEC,
  persistPreparedEffectV1,
} from "../../../src/agent/core/application/persist-effect.js";
import { persistEffectRequireReconciliationV1 } from "../../../src/agent/core/application/persist-effect-reconcile.js";
import { computeAtomicCommitFingerprint } from "../../../src/kernel/atomic-commit-fingerprint.js";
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
  fixtureId: "FX-ITEM-10-021";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/persist-effect-reconcile.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/persist-effect-reconcile.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-require", "extra-key", "missing-row"]);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const HASH = `sha256:${"aa".repeat(32)}` as const;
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

describe("WO-ITEM-10-004-I persistEffectRequireReconciliationV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-021");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("proposeEffectTransitionV1");
    expect(SOURCE).toContain("require-reconciliation");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const effectRef = Object.freeze({ kind: "effect" as const, id: "effect-disp", revision: 2 });
    if (row.operation === "require") {
      await plantDispatching(store, effectRef.id, 2, "plant-1");
      const result = await persistEffectRequireReconciliationV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({ kind: "require-reconciliation", effectRef }),
        idempotencyKey: "reconcile-1",
      }));
      expect(result.status).toBe("ok");
      if (result.status === "ok") {
        expect(result.value.record.state).toBe("reconciliation-required");
        expect(result.value.record.fenceRef?.id).toBe("fence-1");
        expect(result.value.effectRef.revision).toBe(3);
      }
      expect(counts.commit).toBe(2);
      return;
    }
    if (row.operation === "extra") {
      const result = await persistEffectRequireReconciliationV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({ kind: "require-reconciliation", effectRef }),
        idempotencyKey: "reconcile-1",
        settle: true,
      }));
      expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
      expect(counts.commit).toBe(0);
      return;
    }
    const result = await persistEffectRequireReconciliationV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({ kind: "require-reconciliation", effectRef }),
      idempotencyKey: "reconcile-1",
    }));
    expect(result).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
    expect(counts.commit).toBe(0);
  });

  it("replays same key, rejects prepared, and get hits after-ref", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const effectRef = Object.freeze({ kind: "effect" as const, id: "effect-disp", revision: 2 });
    await plantDispatching(store, effectRef.id, 2, "plant-1");
    const first = await persistEffectRequireReconciliationV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({ kind: "require-reconciliation", effectRef }),
      idempotencyKey: "reconcile-1",
    }));
    expect(first.status).toBe("ok");
    const commitsAfterFirst = counts.commit;
    const replay = await persistEffectRequireReconciliationV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({ kind: "require-reconciliation", effectRef }),
      idempotencyKey: "reconcile-1",
    }));
    expect(replay.status).toBe("ok");
    if (replay.status === "ok") {
      expect(replay.value.record.state).toBe("reconciliation-required");
    }
    expect(counts.commit).toBe(commitsAfterFirst);

    const preparedRef = Object.freeze({ kind: "effect" as const, id: "effect-prep", revision: 1 });
    const seeded = await persistPreparedEffectV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      prepare: PREPARE,
      effectRef: preparedRef,
      idempotencyKey: "persist-1",
    }));
    expect(seeded.status).toBe("ok");
    const prepared = await persistEffectRequireReconciliationV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({ kind: "require-reconciliation", effectRef: preparedRef }),
      idempotencyKey: "reconcile-prep",
    }));
    expect(prepared).toEqual({ status: "error", code: "EFFECT_INVALID_TRANSITION" });

    if (first.status !== "ok") return;
    const loaded = await getEffectRecordV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: first.value.effectRef,
    }));
    expect(loaded.status).toBe("ok");
    if (loaded.status === "ok") {
      expect(loaded.value.record.state).toBe("reconciliation-required");
    }
    const before = await getEffectRecordV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef,
    }));
    expect(before).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });

    const classified = await classifyPersistedEffectStartupV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: first.value.effectRef,
    }));
    expect(classified.status).toBe("ok");
    if (classified.status === "ok") {
      expect(classified.value.class).toBe("reconcile");
    }
  });
});
