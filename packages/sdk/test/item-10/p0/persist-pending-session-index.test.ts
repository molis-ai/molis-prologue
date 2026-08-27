import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getPendingSessionIndexV1 } from "../../../src/agent/core/application/get-pending-session-index.js";
import { persistOpenPendingV1 } from "../../../src/agent/core/application/persist-pending.js";
import { persistPendingSessionIndexV1 } from "../../../src/agent/core/application/persist-pending-session-index.js";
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
  fixtureId: "FX-ITEM-10-017";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-10/persist-pending-session-index.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/persist-pending-session-index.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-index", "missing-pending", "extra-key"]);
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

async function seedPending(
  store: ReturnType<typeof wrapStore>,
): Promise<void> {
  const seeded = await persistOpenPendingV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    record: TEXT_PENDING,
    idempotencyKey: "pending-1",
  }));
  expect(seeded.status).toBe("ok");
}

describe("WO-ITEM-10-004-F persistPendingSessionIndexV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-017");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("getPendingRecordV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    if (row.operation === "persist-index") {
      await seedPending(store);
      const before = counts.commit;
      const result = await persistPendingSessionIndexV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        pendingRef: TEXT_PENDING.ref,
        idempotencyKey: "index-1",
      }));
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.value.sessionRef).toEqual(TEXT_PENDING.sessionRef);
      expect(result.value.operationRef).toEqual(TEXT_PENDING.operationRef);
      expect(counts.commit).toBe(before + 1);
      return;
    }
    if (row.operation === "persist-index-missing") {
      const result = await persistPendingSessionIndexV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        pendingRef: TEXT_PENDING.ref,
        idempotencyKey: "index-1",
      }));
      expect(result).toEqual({ status: "error", code: "PENDING_NOT_FOUND" });
      expect(counts.commit).toBe(0);
      return;
    }
    await seedPending(store);
    const before = counts.commit;
    const result = await persistPendingSessionIndexV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: TEXT_PENDING.ref,
      idempotencyKey: "index-1",
      sessionRef: TEXT_PENDING.sessionRef,
    }));
    expect(result).toEqual({ status: "error", code: "PENDING_INVALID" });
    expect(counts.commit).toBe(before);
  });

  it("replays same key and gets the index", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    await seedPending(store);
    const first = await persistPendingSessionIndexV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: TEXT_PENDING.ref,
      idempotencyKey: "index-1",
    }));
    expect(first.status).toBe("ok");
    const before = counts.commit;
    const replay = await persistPendingSessionIndexV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: TEXT_PENDING.ref,
      idempotencyKey: "index-1",
    }));
    expect(replay.status).toBe("ok");
    expect(counts.commit).toBe(before);
    const second = await persistPendingSessionIndexV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: TEXT_PENDING.ref,
      idempotencyKey: "index-2",
    }));
    expect(second).toEqual({ status: "error", code: "PENDING_ALREADY_EXISTS" });
    const got = await getPendingSessionIndexV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: TEXT_PENDING.ref,
    }));
    expect(got.status).toBe("ok");
    if (got.status !== "ok") return;
    expect(got.value.sessionRef.id).toBe("session-1");
    const missing = await getPendingSessionIndexV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: { kind: "pending", id: "pending-missing", revision: 1 },
    }));
    expect(missing).toEqual({ status: "error", code: "PENDING_NOT_FOUND" });
  });
});
