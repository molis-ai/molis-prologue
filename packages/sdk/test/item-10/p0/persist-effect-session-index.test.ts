import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getEffectSessionIndexV1 } from "../../../src/agent/core/application/get-effect-session-index.js";
import { persistEffectSessionIndexV1 } from "../../../src/agent/core/application/persist-effect-session-index.js";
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
  fixtureId: "FX-ITEM-10-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-10/persist-effect-session-index.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/persist-effect-session-index.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-index", "missing-effect", "extra-key"]);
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

async function seedEffect(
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

describe("WO-ITEM-10-004-B persistEffectSessionIndexV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-013");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("getPreparedEffectV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    if (row.operation === "persist-index") {
      await seedEffect(store);
      const before = counts.commit;
      const result = await persistEffectSessionIndexV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        effectRef: EFFECT_REF,
        idempotencyKey: "index-1",
      }));
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.value.sessionRef).toEqual(PREPARE.sessionRef);
      expect(result.value.operationRef).toEqual(PREPARE.operationRef);
      expect(counts.commit).toBe(before + 1);
      return;
    }
    if (row.operation === "persist-index-missing") {
      const result = await persistEffectSessionIndexV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        effectRef: EFFECT_REF,
        idempotencyKey: "index-1",
      }));
      expect(result).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
      expect(counts.commit).toBe(0);
      return;
    }
    await seedEffect(store);
    const before = counts.commit;
    const result = await persistEffectSessionIndexV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: EFFECT_REF,
      idempotencyKey: "index-1",
      sessionRef: PREPARE.sessionRef,
    }));
    expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
    expect(counts.commit).toBe(before);
  });

  it("replays same key and gets the index", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    await seedEffect(store);
    const first = await persistEffectSessionIndexV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: EFFECT_REF,
      idempotencyKey: "index-1",
    }));
    expect(first.status).toBe("ok");
    const before = counts.commit;
    const replay = await persistEffectSessionIndexV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: EFFECT_REF,
      idempotencyKey: "index-1",
    }));
    expect(replay.status).toBe("ok");
    expect(counts.commit).toBe(before);
    const second = await persistEffectSessionIndexV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: EFFECT_REF,
      idempotencyKey: "index-2",
    }));
    expect(second).toEqual({ status: "error", code: "EFFECT_ALREADY_EXISTS" });
    const got = await getEffectSessionIndexV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: EFFECT_REF,
    }));
    expect(got.status).toBe("ok");
    if (got.status !== "ok") return;
    expect(got.value.sessionRef.id).toBe("session-1");
    const missing = await getEffectSessionIndexV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: { kind: "effect", id: "effect-missing", revision: 1 },
    }));
    expect(missing).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
  });
});
