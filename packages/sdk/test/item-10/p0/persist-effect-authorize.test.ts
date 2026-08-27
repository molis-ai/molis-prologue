import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyPersistedEffectStartupV1 } from "../../../src/agent/core/application/classify-effect-startup.js";
import { getEffectRecordV1 } from "../../../src/agent/core/application/get-effect.js";
import { persistPreparedEffectAuthorizeByPolicyV1 } from "../../../src/agent/core/application/persist-effect-authorize.js";
import { persistPreparedEffectV1 } from "../../../src/agent/core/application/persist-effect.js";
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
  fixtureId: "FX-ITEM-10-022";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/persist-effect-authorize.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/persist-effect-authorize.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-authorize", "extra-key", "missing-row"]);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const RECEIPT_REF = Object.freeze({
  kind: "policy-receipt" as const,
  id: "policy-1",
  revision: 1,
});
const OTHER_RECEIPT = Object.freeze({
  kind: "policy-receipt" as const,
  id: "policy-2",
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

async function seedPrepared(
  store: ReturnType<typeof wrapStore>,
  effectRef = EFFECT_REF,
  key = "persist-1",
): Promise<void> {
  const seeded = await persistPreparedEffectV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    prepare: { ...PREPARE, idempotencyKey: key },
    effectRef,
    idempotencyKey: key,
  }));
  expect(seeded.status).toBe("ok");
}

describe("WO-ITEM-10-004-J persistPreparedEffectAuthorizeByPolicyV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-022");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("proposeEffectTransitionV1");
    expect(SOURCE).toContain("authorize-by-policy");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("policy/");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    if (row.operation === "authorize") {
      await seedPrepared(store);
      const result = await persistPreparedEffectAuthorizeByPolicyV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "authorize-by-policy",
          effectRef: EFFECT_REF,
          policyReceiptRef: RECEIPT_REF,
        }),
        idempotencyKey: "auth-1",
      }));
      expect(result.status).toBe("ok");
      if (result.status === "ok") {
        expect(result.value.record.state).toBe("authorized");
        expect(result.value.record.authorizationSource).toBe("policy");
        expect(result.value.record.policyReceiptRef?.id).toBe("policy-1");
        expect(result.value.effectRef.revision).toBe(2);
      }
      expect(counts.commit).toBe(2);
      return;
    }
    if (row.operation === "extra") {
      const result = await persistPreparedEffectAuthorizeByPolicyV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "authorize-by-policy",
          effectRef: EFFECT_REF,
          policyReceiptRef: RECEIPT_REF,
        }),
        idempotencyKey: "auth-1",
        inspect: true,
      }));
      expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
      expect(counts.commit).toBe(0);
      return;
    }
    const result = await persistPreparedEffectAuthorizeByPolicyV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "authorize-by-policy",
        effectRef: EFFECT_REF,
        policyReceiptRef: RECEIPT_REF,
      }),
      idempotencyKey: "auth-1",
    }));
    expect(result).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
    expect(counts.commit).toBe(0);
  });

  it("replays same key, conflicts on other receipt, and startup class is re-evaluate", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    await seedPrepared(store);
    const first = await persistPreparedEffectAuthorizeByPolicyV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "authorize-by-policy",
        effectRef: EFFECT_REF,
        policyReceiptRef: RECEIPT_REF,
      }),
      idempotencyKey: "auth-1",
    }));
    expect(first.status).toBe("ok");
    const commitsAfterFirst = counts.commit;
    const replay = await persistPreparedEffectAuthorizeByPolicyV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "authorize-by-policy",
        effectRef: EFFECT_REF,
        policyReceiptRef: RECEIPT_REF,
      }),
      idempotencyKey: "auth-1",
    }));
    expect(replay.status).toBe("ok");
    expect(counts.commit).toBe(commitsAfterFirst);

    const conflicted = await persistPreparedEffectAuthorizeByPolicyV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "authorize-by-policy",
        effectRef: EFFECT_REF,
        policyReceiptRef: OTHER_RECEIPT,
      }),
      idempotencyKey: "auth-1",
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
      expect(loaded.value.record.state).toBe("authorized");
    }
    const before = await getEffectRecordV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: EFFECT_REF,
    }));
    expect(before).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });

    const classified = await classifyPersistedEffectStartupV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: first.value.effectRef,
    }));
    expect(classified.status).toBe("ok");
    if (classified.status === "ok") {
      expect(classified.value.class).toBe("re-evaluate");
    }
  });
});
