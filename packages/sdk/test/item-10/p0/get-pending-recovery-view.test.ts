import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getPendingRecoveryViewV1 } from "../../../src/agent/core/application/get-pending-recovery-view.js";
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
  fixtureId: "FX-ITEM-10-030";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/get-pending-recovery-view.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/get-pending-recovery-view.ts", import.meta.url),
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

function wrapStore(store: ReturnType<typeof createAtomicStoreKernel>) {
  return {
    list: store.list.bind(store),
    get: store.get.bind(store),
    commit: store.commit.bind(store),
  };
}

describe("WO-ITEM-10-005-C getPendingRecoveryViewV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-030");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("getPendingRecordV1");
    expect(SOURCE).toContain("classifyPendingStartupV1");
    expect(SOURCE).toContain("projectPendingSnapshotV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }));
    if (row.operation === "open") {
      const seeded = await persistOpenPendingV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        record: TEXT_PENDING,
        idempotencyKey: "pending-1",
      }));
      expect(seeded.status).toBe("ok");
      const result = await getPendingRecoveryViewV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        pendingRef: TEXT_PENDING.ref,
      }));
      expect(result.status).toBe("ok");
      if (result.status === "ok") {
        expect(result.value.class).toBe("recoverable-wait");
        expect(result.value.snapshot.state).toBe("open");
        expect(result.value.snapshot).not.toHaveProperty("text");
        expect(result.value.snapshot).not.toHaveProperty("acceptedResponse");
      }
      return;
    }
    if (row.operation === "extra") {
      const result = await getPendingRecoveryViewV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        pendingRef: TEXT_PENDING.ref,
        inspect: true,
      }));
      expect(result).toEqual({ status: "error", code: "PENDING_INVALID" });
      return;
    }
    const result = await getPendingRecoveryViewV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: TEXT_PENDING.ref,
    }));
    expect(result).toEqual({ status: "error", code: "PENDING_NOT_FOUND" });
  });

  it("cancelled is local-replay without text", async () => {
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }));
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
    const result = await getPendingRecoveryViewV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: cancelled.value.pendingRef,
    }));
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.value.class).toBe("local-replay");
      expect(result.value.snapshot.state).toBe("cancelled");
      expect(result.value.snapshot).not.toHaveProperty("text");
    }
  });
});
