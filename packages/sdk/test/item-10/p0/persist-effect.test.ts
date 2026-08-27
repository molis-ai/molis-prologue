import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getPreparedEffectV1 } from "../../../src/agent/core/application/get-effect.js";
import { persistPreparedEffectV1 } from "../../../src/agent/core/application/persist-effect.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "persist";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/persist-effect.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/persist-effect.ts", import.meta.url),
  "utf8",
);
const GET_SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/get-effect.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-persist", "persist-extra-key"]);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;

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

describe("WO-ITEM-10-004-A persistPreparedEffectV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
    }
    expect(SOURCE).toContain("assemblePreparedEffectRecordV1");
    expect(SOURCE).toContain("computeAtomicCommitFingerprint");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("prologue-effect-identity-v1");
    expect(GET_SOURCE).not.toContain("commit(");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const counts = { commit: 0 };
    const result = await persistPreparedEffectV1(Object.freeze({
      store: wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts),
      runtimeOwner: OWNER,
      ...row.input,
    }));
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(counts.commit).toBe(0);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.record.state).toBe("prepared");
    expect(result.value.effectRef.kind).toBe("effect");
    expect(counts.commit).toBe(1);
  });

  it("replays same key, rejects second key, and gets by exact ref", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const legal = FIXTURE.cases[0]?.input;
    expect(legal).toBeTruthy();
    if (!legal) return;
    const first = await persistPreparedEffectV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      ...legal,
    }));
    expect(first.status).toBe("ok");
    const replay = await persistPreparedEffectV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      ...legal,
    }));
    expect(replay.status).toBe("ok");
    expect(counts.commit).toBe(1);
    const secondKey = await persistPreparedEffectV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      ...legal,
      idempotencyKey: "persist-other",
    }));
    expect(secondKey).toEqual({ status: "error", code: "EFFECT_ALREADY_EXISTS" });
    const got = await getPreparedEffectV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: legal.effectRef,
    }));
    expect(got.status).toBe("ok");
    if (got.status !== "ok" || first.status !== "ok") return;
    expect(got.value.record.inputHash).toBe(first.value.record.inputHash);
    const missing = await getPreparedEffectV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: { kind: "effect", id: "effect-missing", revision: 1 },
    }));
    expect(missing).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
  });
});
