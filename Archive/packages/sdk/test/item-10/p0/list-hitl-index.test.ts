import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { listEffectSessionIndexV1 } from "../../../src/agent/core/application/list-effect-session-index.js";
import { listPendingSessionIndexV1 } from "../../../src/agent/core/application/list-pending-session-index.js";
import { persistEffectSessionIndexV1 } from "../../../src/agent/core/application/persist-effect-session-index.js";
import { persistPreparedEffectV1 } from "../../../src/agent/core/application/persist-effect.js";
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
  fixtureId: "FX-ITEM-10-041";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/list-hitl-index.v1.json", import.meta.url), "utf8"),
) as Fixture;
const EFFECT_SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/list-effect-session-index.ts", import.meta.url),
  "utf8",
);
const PENDING_SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/list-pending-session-index.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "empty-page",
  "extra-key",
  "bad-limit",
  "two-page",
  "cursor-replay",
]);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const PREPARE_BASE = Object.freeze({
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
});

function wrapStore(
  store: ReturnType<typeof createAtomicStoreKernel>,
  counts: { list: number; commit: number },
) {
  return {
    get: store.get.bind(store),
    async list(request: Parameters<typeof store.list>[0]) {
      counts.list += 1;
      return store.list(request);
    },
    async commit(request: Parameters<typeof store.commit>[0]) {
      counts.commit += 1;
      return store.commit(request);
    },
  };
}

async function seedPrepared(
  store: ReturnType<typeof wrapStore>,
  effectId: string,
  prepareKey: string,
  persistKey: string,
): Promise<void> {
  const seeded = await persistPreparedEffectV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    prepare: Object.freeze({
      ...PREPARE_BASE,
      idempotencyKey: prepareKey,
    }),
    effectRef: Object.freeze({ kind: "effect" as const, id: effectId, revision: 1 }),
    idempotencyKey: persistKey,
  }));
  expect(seeded.status).toBe("ok");
}

async function seedEffectIndex(
  store: ReturnType<typeof wrapStore>,
  effectId: string,
  prepareKey: string,
  persistKey: string,
  indexKey: string,
): Promise<void> {
  await seedPrepared(store, effectId, prepareKey, persistKey);
  const indexed = await persistEffectSessionIndexV1(Object.freeze({
    store,
    runtimeOwner: OWNER,
    effectRef: Object.freeze({ kind: "effect" as const, id: effectId, revision: 1 }),
    idempotencyKey: indexKey,
  }));
  expect(indexed.status).toBe("ok");
}

describe("WO-ITEM-10-004 listEffectSessionIndexV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-041");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(EFFECT_SOURCE).toContain("prologue.effect.list.v1");
    expect(EFFECT_SOURCE).toContain("EFFECT_SESSION_INDEX_CODEC");
    expect(EFFECT_SOURCE).not.toContain("new Date");
    expect(EFFECT_SOURCE).not.toContain("host/");
    expect(EFFECT_SOURCE).not.toContain("https://");
    expect(EFFECT_SOURCE).not.toContain("fetch(");
    expect(EFFECT_SOURCE).not.toContain("authorization_grant");
    expect(EFFECT_SOURCE).not.toContain("consume_authorization_grant");
    expect(EFFECT_SOURCE).not.toContain("policy/");
    expect(PENDING_SOURCE).toContain("prologue.pending.list.v1");
    expect(PENDING_SOURCE).toContain("PENDING_SESSION_INDEX_CODEC");
    expect(PENDING_SOURCE).not.toContain("new Date");
    expect(PENDING_SOURCE).not.toContain("host/");
    expect(PENDING_SOURCE).not.toContain("https://");
    expect(PENDING_SOURCE).not.toContain("fetch(");
    expect(PENDING_SOURCE).not.toContain("authorization_grant");
    expect(PENDING_SOURCE).not.toContain("consume_authorization_grant");
    expect(PENDING_SOURCE).not.toContain("policy/");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const counts = { list: 0, commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    if (row.operation === "empty") {
      const result = await listEffectSessionIndexV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        limit: 1,
      }));
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.value.items).toEqual([]);
      expect(result.value.nextCursor).toBeUndefined();
      expect(counts.list).toBe(1);
      return;
    }
    if (row.operation === "extra-key") {
      const result = await listEffectSessionIndexV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        limit: 1,
        states: [],
      }));
      expect(result).toEqual(row.expected);
      expect(counts.list).toBe(0);
      return;
    }
    if (row.operation === "bad-limit") {
      const result = await listEffectSessionIndexV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        limit: 0,
      }));
      expect(result).toEqual(row.expected);
      expect(counts.list).toBe(0);
      return;
    }
    await seedEffectIndex(store, "effect-1", "prepare-1", "persist-1", "index-1");
    await seedEffectIndex(store, "effect-2", "prepare-2", "persist-2", "index-2");
    const pageOne = await listEffectSessionIndexV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      limit: 1,
    }));
    expect(pageOne.status).toBe("ok");
    if (pageOne.status !== "ok") return;
    expect(pageOne.value.items).toHaveLength(1);
    expect(typeof pageOne.value.nextCursor).toBe("string");
    const pageTwo = await listEffectSessionIndexV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      limit: 1,
      cursor: pageOne.value.nextCursor,
    }));
    expect(pageTwo.status).toBe("ok");
    if (pageTwo.status !== "ok") return;
    expect(pageTwo.value.items).toHaveLength(1);
    expect(pageTwo.value.nextCursor).toBeUndefined();
    const ids = [
      pageOne.value.items[0]?.effectId,
      pageTwo.value.items[0]?.effectId,
    ];
    expect(new Set(ids)).toEqual(new Set(["effect-1", "effect-2"]));
    if (row.operation === "two-page") {
      expect(row.expected.status).toBe("ok");
      return;
    }
    if (row.operation === "cursor-replay") {
      const replay = await listEffectSessionIndexV1(Object.freeze({
        store,
        runtimeOwner: OWNER,
        limit: 1,
        cursor: pageOne.value.nextCursor,
      }));
      expect(replay).toEqual(row.expected);
      return;
    }
    throw new Error(`unhandled ${row.operation}`);
  });

  it("lists pending session index empty page", async () => {
    const counts = { list: 0, commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const empty = await listPendingSessionIndexV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      limit: 1,
    }));
    expect(empty.status).toBe("ok");
    if (empty.status !== "ok") return;
    expect(empty.value.items).toEqual([]);
    const pending = await persistOpenPendingV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      record: Object.freeze({
        schemaVersion: 1 as const,
        ref: Object.freeze({ kind: "pending" as const, id: "pending-text", revision: 1 }),
        sessionRef: PREPARE_BASE.sessionRef,
        operationRef: PREPARE_BASE.operationRef,
        state: "open" as const,
        kind: "text" as const,
        safePromptSummary: "ask text",
        expiresAt: "2026-08-13T00:00:00.000Z",
        textMaxUtf8Bytes: 64,
      }),
      idempotencyKey: "pending-1",
    }));
    expect(pending.status).toBe("ok");
    if (pending.status !== "ok") return;
    const indexed = await persistPendingSessionIndexV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      pendingRef: pending.value.pendingRef,
      idempotencyKey: "pending-index-1",
    }));
    expect(indexed.status).toBe("ok");
    const listed = await listPendingSessionIndexV1(Object.freeze({
      store,
      runtimeOwner: OWNER,
      limit: 1,
    }));
    expect(listed.status).toBe("ok");
    if (listed.status !== "ok") return;
    expect(listed.value.items).toHaveLength(1);
    expect(listed.value.items[0]?.pendingId).toBe("pending-text");
  });
});
