import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { persistPreparedEffectV1 } from "../../../src/agent/core/application/persist-effect.js";
import { getOpenPendingV1 } from "../../../src/agent/core/application/get-pending.js";
import { persistOpenPendingV1 } from "../../../src/agent/core/application/persist-pending.js";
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
  fixtureId: "FX-ITEM-10-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/persist-pending.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/persist-pending.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-text", "extra-key", "approval-missing-effect"]);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const TEXT_PENDING = Object.freeze({
  schemaVersion: 1 as const,
  ref: Object.freeze({ kind: "pending" as const, id: "pending-text", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 }),
  state: "open" as const,
  kind: "text" as const,
  safePromptSummary: "ask text",
  expiresAt: "2026-08-13T00:00:00.000Z",
  textMaxUtf8Bytes: 64,
});
const APPROVAL_PENDING = Object.freeze({
  schemaVersion: 1 as const,
  ref: Object.freeze({ kind: "pending" as const, id: "pending-approval", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 }),
  state: "open" as const,
  kind: "effect_approval" as const,
  safePromptSummary: "approve effect",
  expiresAt: "2026-08-13T00:00:00.000Z",
  effectRef: Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 }),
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

describe("WO-ITEM-10-004-C persistOpenPendingV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-014");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("decodePendingRecordV1");
    expect(SOURCE).toContain("getPreparedEffectV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    if (row.operation === "persist-text") {
      const result = await persistOpenPendingV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        record: TEXT_PENDING,
        idempotencyKey: "pending-1",
      }));
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.value.record.kind).toBe("text");
      expect(counts.commit).toBe(1);
      return;
    }
    if (row.operation === "persist-extra") {
      const result = await persistOpenPendingV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        record: TEXT_PENDING,
        idempotencyKey: "pending-1",
        respond: true,
      }));
      expect(result).toEqual({ status: "error", code: "PENDING_INVALID" });
      expect(counts.commit).toBe(0);
      return;
    }
    const result = await persistOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      record: APPROVAL_PENDING,
      idempotencyKey: "pending-approval",
    }));
    expect(result).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
    expect(counts.commit).toBe(0);
  });

  it("replays same key, gets text, and accepts approval after 004-A", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const first = await persistOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      record: TEXT_PENDING,
      idempotencyKey: "pending-1",
    }));
    expect(first.status).toBe("ok");
    const before = counts.commit;
    const replay = await persistOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      record: TEXT_PENDING,
      idempotencyKey: "pending-1",
    }));
    expect(replay.status).toBe("ok");
    expect(counts.commit).toBe(before);
    const got = await getOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: TEXT_PENDING.ref,
    }));
    expect(got.status).toBe("ok");
    const missing = await getOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: { kind: "pending", id: "pending-missing", revision: 1 },
    }));
    expect(missing).toEqual({ status: "error", code: "PENDING_NOT_FOUND" });
    const seeded = await persistPreparedEffectV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      prepare: PREPARE,
      effectRef: APPROVAL_PENDING.effectRef,
      idempotencyKey: "persist-1",
    }));
    expect(seeded.status).toBe("ok");
    const approval = await persistOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      record: APPROVAL_PENDING,
      idempotencyKey: "pending-approval",
    }));
    expect(approval.status).toBe("ok");
  });
});
