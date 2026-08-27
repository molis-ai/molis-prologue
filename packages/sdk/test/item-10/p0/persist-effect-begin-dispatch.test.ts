import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyPersistedEffectStartupV1 } from "../../../src/agent/core/application/classify-effect-startup.js";
import { getEffectRecordV1 } from "../../../src/agent/core/application/get-effect.js";
import { persistEffectBeginDispatchV1 } from "../../../src/agent/core/application/persist-effect-begin-dispatch.js";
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
  fixtureId: "FX-ITEM-10-023";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/persist-effect-begin-dispatch.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/persist-effect-begin-dispatch.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-dispatch", "extra-key", "missing-row"]);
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
const OTHER_FENCE = Object.freeze({
  kind: "dispatch-fence" as const,
  id: "fence-2",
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

async function seedAuthorized(
  store: ReturnType<typeof wrapStore>,
): Promise<Extract<Awaited<ReturnType<typeof persistPreparedEffectAuthorizeByPolicyV1>>, { status: "ok" }>["value"]> {
  const seeded = await persistPreparedEffectV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    prepare: PREPARE,
    effectRef: PREPARE_REF,
    idempotencyKey: "persist-1",
  }));
  expect(seeded.status).toBe("ok");
  const authorized = await persistPreparedEffectAuthorizeByPolicyV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    command: Object.freeze({
      kind: "authorize-by-policy",
      effectRef: PREPARE_REF,
      policyReceiptRef: RECEIPT_REF,
    }),
    idempotencyKey: "auth-1",
  }));
  expect(authorized.status).toBe("ok");
  if (authorized.status !== "ok") {
    throw new Error("authorize");
  }
  return authorized.value;
}

describe("WO-ITEM-10-004-K persistEffectBeginDispatchV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-023");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("proposeEffectTransitionV1");
    expect(SOURCE).toContain("begin-dispatch");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    if (row.operation === "dispatch") {
      const authorized = await seedAuthorized(store);
      const result = await persistEffectBeginDispatchV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "begin-dispatch",
          effectRef: authorized.effectRef,
          fenceRef: FENCE_REF,
        }),
        idempotencyKey: "dispatch-1",
      }));
      expect(result.status).toBe("ok");
      if (result.status === "ok") {
        expect(result.value.record.state).toBe("dispatching");
        expect(result.value.record.fenceRef?.id).toBe("fence-1");
        expect(result.value.effectRef.revision).toBe(3);
      }
      return;
    }
    if (row.operation === "extra") {
      const result = await persistEffectBeginDispatchV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        command: Object.freeze({
          kind: "begin-dispatch",
          effectRef: PREPARE_REF,
          fenceRef: FENCE_REF,
        }),
        idempotencyKey: "dispatch-1",
        inspect: true,
      }));
      expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
      expect(counts.commit).toBe(0);
      return;
    }
    const result = await persistEffectBeginDispatchV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "begin-dispatch",
        effectRef: PREPARE_REF,
        fenceRef: FENCE_REF,
      }),
      idempotencyKey: "dispatch-1",
    }));
    expect(result).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
    expect(counts.commit).toBe(0);
  });

  it("replays same key, conflicts on other fence, and startup class is reconcile", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const authorized = await seedAuthorized(store);
    const first = await persistEffectBeginDispatchV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "begin-dispatch",
        effectRef: authorized.effectRef,
        fenceRef: FENCE_REF,
      }),
      idempotencyKey: "dispatch-1",
    }));
    expect(first.status).toBe("ok");
    const commitsAfterFirst = counts.commit;
    const replay = await persistEffectBeginDispatchV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "begin-dispatch",
        effectRef: authorized.effectRef,
        fenceRef: FENCE_REF,
      }),
      idempotencyKey: "dispatch-1",
    }));
    expect(replay.status).toBe("ok");
    expect(counts.commit).toBe(commitsAfterFirst);

    const conflicted = await persistEffectBeginDispatchV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "begin-dispatch",
        effectRef: authorized.effectRef,
        fenceRef: OTHER_FENCE,
      }),
      idempotencyKey: "dispatch-1",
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
      expect(loaded.value.record.state).toBe("dispatching");
    }
    const before = await getEffectRecordV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: authorized.effectRef,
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
