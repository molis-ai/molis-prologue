import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getEffectSnapshotV1 } from "../../../src/agent/core/application/get-effect-snapshot.js";
import { getPendingSnapshotV1 } from "../../../src/agent/core/application/get-pending-snapshot.js";
import { persistPreparedEffectV1 } from "../../../src/agent/core/application/persist-effect.js";
import { persistOpenPendingV1 } from "../../../src/agent/core/application/persist-pending.js";
import { persistOrdinaryPendingRespondV1 } from "../../../src/agent/core/application/persist-pending-respond.js";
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
  fixtureId: "FX-ITEM-10-019";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/get-hitl-snapshot.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/get-pending-snapshot.ts", import.meta.url),
  "utf8",
);
const EFFECT_SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/get-effect-snapshot.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-pending", "extra-key", "missing-row"]);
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

function wrapStore(store: ReturnType<typeof createAtomicStoreKernel>) {
  return {
    list: store.list.bind(store),
    get: store.get.bind(store),
    commit: store.commit.bind(store),
  };
}

describe("WO-ITEM-10-005-A getPendingSnapshotV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-019");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("projectPendingSnapshotV1");
    expect(SOURCE).toContain("getPendingRecordV1");
    expect(EFFECT_SOURCE).toContain("projectEffectSnapshotV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }));
    if (row.operation === "pending-open") {
      const opened = await persistOpenPendingV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        record: TEXT_PENDING,
        idempotencyKey: "pending-1",
      }));
      expect(opened.status).toBe("ok");
      const result = await getPendingSnapshotV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        pendingRef: TEXT_PENDING.ref,
      }));
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.value.snapshot.state).toBe("open");
      expect(result.value.snapshot.kind).toBe("text");
      expect(result.value.snapshot).not.toHaveProperty("text");
      expect(result.value.snapshot).not.toHaveProperty("acceptedResponse");
      return;
    }
    if (row.operation === "pending-extra") {
      const result = await getPendingSnapshotV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        pendingRef: TEXT_PENDING.ref,
        text: "nope",
      }));
      expect(result).toEqual({ status: "error", code: "PENDING_INVALID" });
      return;
    }
    const result = await getPendingSnapshotV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: TEXT_PENDING.ref,
    }));
    expect(result).toEqual({ status: "error", code: "PENDING_NOT_FOUND" });
  });

  it("projects resolved pending without body and prepared effect", async () => {
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }));
    const opened = await persistOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      record: TEXT_PENDING,
      idempotencyKey: "pending-1",
    }));
    expect(opened.status).toBe("ok");
    const responded = await persistOrdinaryPendingRespondV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      command: Object.freeze({
        kind: "respond",
        pendingRef: TEXT_PENDING.ref,
        response: Object.freeze({ kind: "text", text: "hello" }),
      }),
      idempotencyKey: "respond-1",
    }));
    expect(responded.status).toBe("ok");
    const pending = await getPendingSnapshotV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: { kind: "pending", id: "pending-text", revision: 2 },
    }));
    expect(pending.status).toBe("ok");
    if (pending.status === "ok") {
      expect(pending.value.snapshot.state).toBe("resolved");
      expect(pending.value.snapshot).not.toHaveProperty("text");
      expect(pending.value.snapshot).not.toHaveProperty("acceptedResponse");
      expect(JSON.stringify(pending.value.snapshot)).not.toContain("hello");
    }
    const seeded = await persistPreparedEffectV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      prepare: PREPARE,
      effectRef: EFFECT_REF,
      idempotencyKey: "persist-1",
    }));
    expect(seeded.status).toBe("ok");
    const effect = await getEffectSnapshotV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      effectRef: EFFECT_REF,
    }));
    expect(effect.status).toBe("ok");
    if (effect.status === "ok") {
      expect(effect.value.snapshot.state).toBe("prepared");
      expect(effect.value.snapshot).not.toHaveProperty("terminal");
      expect(effect.value.snapshot).not.toHaveProperty("canonicalInput");
    }
  });
});
