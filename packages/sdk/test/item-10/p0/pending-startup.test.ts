import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyPendingStartupV1 } from "../../../src/agent/core/domain/pending-startup.js";
import { classifyPersistedPendingStartupV1 } from "../../../src/agent/core/application/classify-pending-startup.js";
import { persistOpenPendingV1 } from "../../../src/agent/core/application/persist-pending.js";
import { persistOrdinaryPendingTerminalV1 } from "../../../src/agent/core/application/persist-pending-terminal.js";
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
  fixtureId: "FX-ITEM-10-029";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/pending-startup.v1.json", import.meta.url), "utf8"),
) as Fixture;
const DOMAIN_SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/pending-startup.ts", import.meta.url),
  "utf8",
);
const APP_SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/classify-pending-startup.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-open", "extra-key", "missing-row"]);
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

describe("WO-ITEM-10-004-P classifyPersistedPendingStartupV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-029");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(DOMAIN_SOURCE).toContain("decodePendingRecordV1");
    expect(APP_SOURCE).toContain("getPendingRecordV1");
    expect(APP_SOURCE).toContain("classifyPendingStartupV1");
    expect(DOMAIN_SOURCE).not.toContain("re-evaluate");
    expect(DOMAIN_SOURCE).not.toContain("reconcile");
    expect(DOMAIN_SOURCE).not.toContain("new Date");
    expect(APP_SOURCE).not.toContain("new Date");
    expect(APP_SOURCE).not.toContain("host/");
    expect(APP_SOURCE).not.toContain("https://");
    expect(APP_SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const pendingRef = TEXT_PENDING.ref;
    if (row.operation === "open") {
      const seeded = await persistOpenPendingV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        record: TEXT_PENDING,
        idempotencyKey: "pending-1",
      }));
      expect(seeded.status).toBe("ok");
      const commitsAfterSeed = counts.commit;
      const result = await classifyPersistedPendingStartupV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        pendingRef,
      }));
      expect(result.status).toBe("ok");
      if (result.status === "ok") {
        expect(result.value.class).toBe("recoverable-wait");
        expect(result.value.record.state).toBe("open");
      }
      expect(counts.commit).toBe(commitsAfterSeed);
      return;
    }
    if (row.operation === "extra") {
      const result = await classifyPersistedPendingStartupV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        pendingRef,
        inspect: true,
      }));
      expect(result).toEqual({ status: "error", code: "PENDING_INVALID" });
      expect(counts.commit).toBe(0);
      return;
    }
    const result = await classifyPersistedPendingStartupV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef,
    }));
    expect(result).toEqual({ status: "error", code: "PENDING_NOT_FOUND" });
    expect(counts.commit).toBe(0);
  });

  it("cancelled is local-replay and expiresAt does not change class", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const seeded = await persistOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      record: TEXT_PENDING,
      idempotencyKey: "pending-1",
    }));
    expect(seeded.status).toBe("ok");
    const cancelled = await persistOrdinaryPendingTerminalV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "cancel",
        pendingRef: TEXT_PENDING.ref,
      }),
      idempotencyKey: "cancel-1",
    }));
    expect(cancelled.status).toBe("ok");
    if (cancelled.status !== "ok") return;
    const commitsAfterCancel = counts.commit;
    const result = await classifyPersistedPendingStartupV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: cancelled.value.pendingRef,
    }));
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.value.class).toBe("local-replay");
      expect(result.value.record.state).toBe("cancelled");
    }
    expect(counts.commit).toBe(commitsAfterCancel);

    const domainExpired = classifyPendingStartupV1(Object.freeze({
      schemaVersion: 1,
      record: Object.freeze({
        ...TEXT_PENDING,
        state: "expired" as const,
      }),
    }));
    expect(domainExpired.status).toBe("ok");
    if (domainExpired.status === "ok") {
      expect(domainExpired.value.class).toBe("local-replay");
    }
  });
});
