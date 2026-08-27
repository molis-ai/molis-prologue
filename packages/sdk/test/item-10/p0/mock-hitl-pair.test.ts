import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { persistHitlPairV1 } from "../../../src/agent/core/application/persist-hitl-pair.js";
import { persistPreparedEffectV1 } from "../../../src/agent/core/application/persist-effect.js";
import { listEffectSessionIndexV1 } from "../../../src/agent/core/application/list-effect-session-index.js";
import { listPendingSessionIndexV1 } from "../../../src/agent/core/application/list-pending-session-index.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { bindMockHitlPairV1 } from "../../../src/testing/mock-hitl-pair.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "bind" | "bind-ok" | "bind-capture";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-043";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/mock-hitl-pair.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/testing/mock-hitl-pair.ts", import.meta.url),
  "utf8",
);
const TEN_SIX = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-006.md",
    import.meta.url,
  ),
  "utf8",
);
const TEN_THREE_A = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A.md",
    import.meta.url,
  ),
  "utf8",
);
const TWELVE_FIVE = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005.md",
    import.meta.url,
  ),
  "utf8",
);
const FOUR_ELEVEN = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-011.md",
    import.meta.url,
  ),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "bind-ok",
  "extra-key",
  "extra-origin",
  "extra-grant",
  "bad-store",
  "bind-capture",
]);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const PAIR_KEYS = Object.freeze(["persistPair", "listEffects", "listPendings"]);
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
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });

function makeStore() {
  return createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
}

function bindPair(store: ReturnType<typeof createAtomicStoreKernel> | object) {
  return bindMockHitlPairV1({
    schemaVersion: 1,
    store,
  });
}

function persistPairInput(row: FixtureCase) {
  return Object.freeze({
    runtimeOwner: OWNER,
    command: row.input.command,
    pendingCreate: row.input.pendingCreate,
    idempotencyKey: row.input.idempotencyKey,
  });
}

function listInput() {
  return Object.freeze({
    runtimeOwner: OWNER,
    limit: 1,
  });
}

async function seedPrepared(store: ReturnType<typeof makeStore> | object): Promise<void> {
  const seeded = await persistPreparedEffectV1(
    Object.freeze({
      store,
      runtimeOwner: OWNER,
      prepare: PREPARE,
      effectRef: EFFECT_REF,
      idempotencyKey: "persist-1",
    }),
  );
  expect(seeded.status).toBe("ok");
}

describe("WO-ITEM-10-006 leftover bindMockHitlPairV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-043");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    if (row.operation === "bind") {
      const result = bindMockHitlPairV1(row.input);
      expect(Object.isFrozen(result)).toBe(true);
      expect(result).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }

    if (row.operation === "bind-capture") {
      const kernel = makeStore();
      const store = {
        get: kernel.get,
        commit: kernel.commit,
        list: kernel.list,
      };
      const bound = bindPair(store);
      expect(bound.status).toBe("ok");
      if (bound.status !== "ok") return;
      await seedPrepared(store);
      store.get = async () => {
        throw new Error("mutated-get");
      };
      store.commit = async () => {
        throw new Error("mutated-commit");
      };
      store.list = async () => {
        throw new Error("mutated-list");
      };
      const persisted = await bound.value.persistPair(persistPairInput(row));
      expect(persisted.status).toBe("ok");
      const listed = await bound.value.listEffects(listInput());
      expect(listed.status).toBe("ok");
      const pendingListed = await bound.value.listPendings(listInput());
      expect(pendingListed.status).toBe("ok");
      return;
    }

    const store = makeStore();
    const bound = bindPair(store);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(Object.isFrozen(bound)).toBe(true);
    expect(Object.isFrozen(bound.value)).toBe(true);
    expect(Object.keys(bound.value)).toEqual([...PAIR_KEYS]);
    expect(typeof bound.value.persistPair).toBe("function");
    expect(typeof bound.value.listEffects).toBe("function");
    expect(typeof bound.value.listPendings).toBe("function");

    await seedPrepared(store);
    const other = makeStore();
    await seedPrepared(other);
    const persisted = await bound.value.persistPair(persistPairInput(row));
    const standalone = await persistHitlPairV1({
      store: other,
      ...persistPairInput(row),
    });
    expect(persisted).toEqual(standalone);
    expect(persisted.status).toBe("ok");
    const listed = await bound.value.listEffects(listInput());
    const standaloneList = await listEffectSessionIndexV1({
      store: other,
      ...listInput(),
    });
    expect(listed).toEqual(standaloneList);
    expect(listed.status).toBe("ok");
    const pendingListed = await bound.value.listPendings(listInput());
    const standalonePending = await listPendingSessionIndexV1({
      store: other,
      ...listInput(),
    });
    expect(pendingListed).toEqual(standalonePending);
    expect(pendingListed.status).toBe("ok");
  });

  it("rejects accessor, Date, title, non-Object.prototype, and missing commit", () => {
    const kernel = makeStore();
    const accessor = {
      schemaVersion: 1,
      store: { get: kernel.get, commit: kernel.commit, list: kernel.list },
    };
    Object.defineProperty(accessor, "schemaVersion", {
      enumerable: true,
      get(): number {
        return 1;
      },
    });
    const storeAccessor = {
      schemaVersion: 1,
      store: {},
    };
    Object.defineProperty(storeAccessor.store, "get", {
      enumerable: true,
      get() {
        return kernel.get;
      },
    });
    Object.defineProperty(storeAccessor.store, "commit", {
      enumerable: true,
      value: kernel.commit,
    });
    class InputClass {
      schemaVersion = 1;
      store = { get: kernel.get, commit: kernel.commit, list: kernel.list };
    }
    const nullPrototype = Object.assign(Object.create(null) as Record<string, unknown>, {
      schemaVersion: 1,
      store: { get: kernel.get, commit: kernel.commit, list: kernel.list },
    });
    const symbol = {
      schemaVersion: 1,
      store: { get: kernel.get, commit: kernel.commit, list: kernel.list },
    };
    Object.defineProperty(symbol, Symbol("extra"), { enumerable: true, value: true });
    const exploding = new Proxy(
      { schemaVersion: 1, store: { get: kernel.get, commit: kernel.commit, list: kernel.list } },
      {
        ownKeys(): never {
          throw new Error("raw-proxy-canary");
        },
      },
    );
    for (const input of [
      accessor,
      storeAccessor,
      new InputClass(),
      nullPrototype,
      symbol,
      exploding,
      { schemaVersion: 1, store: kernel, title: "mock" },
      { schemaVersion: 1, store: kernel, Date: 1 },
      { schemaVersion: 2, store: kernel },
      { schemaVersion: 1 },
      { schemaVersion: 1, store: { get: kernel.get } },
      { schemaVersion: 1, store: new Date() },
      null,
      [],
      1,
    ]) {
      expect(bindMockHitlPairV1(input)).toEqual({
        status: "error",
        code: "RUNTIME_OPTIONS_INVALID",
      });
    }
  });

  it("list extra origin stays fail-closed from shipped list", async () => {
    const bound = bindPair(makeStore());
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const extra = Object.freeze({
      runtimeOwner: OWNER,
      limit: 1,
      origin: "https://example.invalid",
    });
    const mockedEffects = await bound.value.listEffects(extra);
    const standaloneEffects = await listEffectSessionIndexV1({
      store: makeStore(),
      ...extra,
    });
    expect(mockedEffects).toEqual({ status: "error", code: "EFFECT_INVALID" });
    expect(mockedEffects).toEqual(standaloneEffects);
    const mockedPendings = await bound.value.listPendings(extra);
    const standalonePendings = await listPendingSessionIndexV1({
      store: makeStore(),
      ...extra,
    });
    expect(mockedPendings).toEqual({ status: "error", code: "PENDING_INVALID" });
    expect(mockedPendings).toEqual(standalonePendings);
  });

  it("persist extra origin stays fail-closed from shipped pair", async () => {
    const legal = FIXTURE.cases[0]?.input;
    expect(legal).toBeTruthy();
    if (!legal) return;
    const bound = bindPair(makeStore());
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const extra = Object.freeze({
      runtimeOwner: OWNER,
      command: legal.command,
      pendingCreate: legal.pendingCreate,
      idempotencyKey: legal.idempotencyKey,
      origin: true,
    });
    const mocked = await bound.value.persistPair(extra);
    const standalone = await persistHitlPairV1({
      store: makeStore(),
      ...extra,
    });
    expect(mocked).toEqual({ status: "error", code: "EFFECT_INVALID" });
    expect(mocked).toEqual(standalone);
  });

  it("source calls shipped pair/list and does not rewrite CAS", () => {
    expect(SOURCE).toContain("persistHitlPairV1");
    expect(SOURCE).toContain("listEffectSessionIndexV1");
    expect(SOURCE).toContain("listPendingSessionIndexV1");
    expect(SOURCE).toContain("Function.prototype.bind");
    expect(SOURCE).not.toContain("computeAtomicCommitFingerprint");
    expect(SOURCE).not.toContain("proposePendingTransitionV1");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("FX-ITEM-10-002");
    expect(SOURCE).not.toContain("FX-ITEM-10-003");
    expect(SOURCE).not.toContain("FX-ITEM-10-039");
    expect(SOURCE).not.toContain("006-E");
    expect(TEN_SIX).toMatch(/\| 设计状态 \| `ready` \|/);
    expect(TEN_SIX).toMatch(/\| 执行状态 \| `done` \|/);
    expect(TEN_THREE_A).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(TEN_THREE_A).toMatch(/\| 执行状态 \| `blocked` \|/);
    expect(TWELVE_FIVE).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(TWELVE_FIVE).toMatch(/\| 执行状态 \| `blocked` \|/);
    expect(FOUR_ELEVEN).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(FOUR_ELEVEN).toMatch(/\| 执行状态 \| `blocked` \|/);
  });
});
