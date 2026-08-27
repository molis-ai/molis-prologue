import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getEffectRecoveryViewV1 } from "../../../src/agent/core/application/get-effect-recovery-view.js";
import { persistPreparedEffectAuthorizeByPolicyV1 } from "../../../src/agent/core/application/persist-effect-authorize.js";
import { persistPreparedEffectV1 } from "../../../src/agent/core/application/persist-effect.js";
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
  fixtureId: "FX-ITEM-10-027";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/get-effect-recovery-view.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/get-effect-recovery-view.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-prepared", "extra-key", "missing-row"]);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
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

function wrapStore(store: ReturnType<typeof createAtomicStoreKernel>) {
  return {
    list: store.list.bind(store),
    get: store.get.bind(store),
    commit: store.commit.bind(store),
  };
}

describe("WO-ITEM-10-005-B getEffectRecoveryViewV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-027");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("classifyEffectStartupV1");
    expect(SOURCE).toContain("projectEffectSnapshotV1");
    expect(SOURCE).toContain("getEffectRecordV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }));
    if (row.operation === "prepared") {
      const seeded = await persistPreparedEffectV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        prepare: PREPARE,
        effectRef: EFFECT_REF,
        idempotencyKey: "persist-1",
      }));
      expect(seeded.status).toBe("ok");
      const result = await getEffectRecoveryViewV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        effectRef: EFFECT_REF,
      }));
      expect(result.status).toBe("ok");
      if (result.status === "ok") {
        expect(result.value.class).toBe("recoverable-wait");
        expect(result.value.snapshot.state).toBe("prepared");
        expect(result.value.snapshot).not.toHaveProperty("canonicalInput");
        expect(result.value.snapshot).not.toHaveProperty("terminal");
      }
      return;
    }
    if (row.operation === "extra") {
      const result = await getEffectRecoveryViewV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        effectRef: EFFECT_REF,
        inspect: true,
      }));
      expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
      return;
    }
    const result = await getEffectRecoveryViewV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: EFFECT_REF,
    }));
    expect(result).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
  });

  it("authorized citation is re-evaluate without canonicalInput", async () => {
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }));
    const seeded = await persistPreparedEffectV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      prepare: PREPARE,
      effectRef: EFFECT_REF,
      idempotencyKey: "persist-1",
    }));
    expect(seeded.status).toBe("ok");
    const authorized = await persistPreparedEffectAuthorizeByPolicyV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "authorize-by-policy",
        effectRef: EFFECT_REF,
        policyReceiptRef: RECEIPT_REF,
      }),
      idempotencyKey: "auth-1",
    }));
    expect(authorized.status).toBe("ok");
    if (authorized.status !== "ok") return;
    const result = await getEffectRecoveryViewV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: authorized.value.effectRef,
    }));
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.value.class).toBe("re-evaluate");
      expect(result.value.snapshot.state).toBe("authorized");
      expect(result.value.snapshot).not.toHaveProperty("canonicalInput");
      expect(JSON.stringify(result.value.snapshot)).not.toContain("\"k\":\"v\"");
    }
  });
});
