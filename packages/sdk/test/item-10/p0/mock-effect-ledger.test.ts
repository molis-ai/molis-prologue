import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { getPreparedEffectV1 } from "../../../src/agent/application/get-effect.js";
import { persistPreparedEffectV1 } from "../../../src/agent/application/persist-effect.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { bindMockEffectLedgerV1 } from "../../../src/testing/mock-effect-ledger.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "bind" | "bind-ok" | "get-miss" | "bind-capture";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-032";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/mock-effect-ledger.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/testing/mock-effect-ledger.ts", import.meta.url),
  "utf8",
);
const TEN_SIX = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-006.md",
    import.meta.url,
  ),
  "utf8",
);
const TEN_FOUR = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004.md",
    import.meta.url,
  ),
  "utf8",
);
const TEN_FIVE = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-005.md",
    import.meta.url,
  ),
  "utf8",
);
const TEN_THREE = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003.md",
    import.meta.url,
  ),
  "utf8",
);
const TEN_TWO = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-002.md",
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

const REQUIRED_IDS = Object.freeze([
  "bind-ok",
  "get-miss",
  "bad-store",
  "extra-key",
  "bind-capture",
]);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;

function makeStore() {
  return createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
}

function persistInput(row: FixtureCase) {
  return Object.freeze({
    runtimeOwner: OWNER,
    ...row.input,
  });
}

function getInput(row: FixtureCase) {
  return Object.freeze({
    runtimeOwner: OWNER,
    effectRef: row.input.effectRef,
  });
}

function bindLedger(store: ReturnType<typeof createAtomicStoreKernel> | object) {
  return bindMockEffectLedgerV1({
    schemaVersion: 1,
    store,
  });
}

describe("WO-ITEM-10-006-A bindMockEffectLedgerV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-032");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    if (row.operation === "bind") {
      const result = bindMockEffectLedgerV1(row.input);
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
      };
      const bound = bindLedger(store);
      expect(bound.status).toBe("ok");
      if (bound.status !== "ok") return;
      store.get = async () => {
        throw new Error("mutated-get");
      };
      store.commit = async () => {
        throw new Error("mutated-commit");
      };
      const persisted = await bound.value.persistPrepared(persistInput(row));
      expect(persisted.status).toBe("ok");
      const got = await bound.value.getPrepared(getInput(row));
      expect(got.status).toBe("ok");
      if (got.status !== "ok" || persisted.status !== "ok") return;
      expect(got.value.record.inputHash).toBe(persisted.value.record.inputHash);
      return;
    }

    const store = makeStore();
    const bound = bindLedger(store);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(Object.isFrozen(bound)).toBe(true);
    expect(Object.isFrozen(bound.value)).toBe(true);
    expect(Object.keys(bound.value)).toEqual(["persistPrepared", "getPrepared"]);
    expect(typeof bound.value.persistPrepared).toBe("function");
    expect(typeof bound.value.getPrepared).toBe("function");

    if (row.operation === "get-miss") {
      const missing = await bound.value.getPrepared(getInput(row));
      expect(missing).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
      const standalone = await getPreparedEffectV1({
        store: makeStore(),
        runtimeOwner: OWNER,
        effectRef: row.input.effectRef,
      });
      expect(missing).toEqual(standalone);
      return;
    }

    const other = makeStore();
    const persisted = await bound.value.persistPrepared(persistInput(row));
    const got = await bound.value.getPrepared(getInput(row));
    const standalonePersist = await persistPreparedEffectV1({
      store: other,
      ...persistInput(row),
    });
    const standaloneGet = await getPreparedEffectV1({
      store: other,
      runtimeOwner: OWNER,
      effectRef: row.input.effectRef,
    });
    expect(persisted).toEqual(standalonePersist);
    expect(got).toEqual(standaloneGet);
    expect(persisted.status).toBe("ok");
    expect(got.status).toBe("ok");
  });

  it("rejects accessor, Date, title, non-Object.prototype, and missing commit", () => {
    const kernel = makeStore();
    const accessor = {
      schemaVersion: 1,
      store: { get: kernel.get, commit: kernel.commit },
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
      store = { get: kernel.get, commit: kernel.commit };
    }
    const nullPrototype = Object.assign(Object.create(null) as Record<string, unknown>, {
      schemaVersion: 1,
      store: { get: kernel.get, commit: kernel.commit },
    });
    const symbol = {
      schemaVersion: 1,
      store: { get: kernel.get, commit: kernel.commit },
    };
    Object.defineProperty(symbol, Symbol("extra"), { enumerable: true, value: true });
    const exploding = new Proxy(
      { schemaVersion: 1, store: { get: kernel.get, commit: kernel.commit } },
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
      expect(bindMockEffectLedgerV1(input)).toEqual({
        status: "error",
        code: "RUNTIME_OPTIONS_INVALID",
      });
    }
  });

  it("persist extra-key stays EFFECT_INVALID from 004-A", async () => {
    const legal = FIXTURE.cases[0]?.input;
    expect(legal).toBeTruthy();
    if (!legal) return;
    const bound = bindLedger(makeStore());
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const extra = Object.freeze({
      runtimeOwner: OWNER,
      ...legal,
      grant: true,
    });
    const mocked = await bound.value.persistPrepared(extra);
    const standalone = await persistPreparedEffectV1({
      store: makeStore(),
      ...extra,
    });
    expect(mocked).toEqual({ status: "error", code: "EFFECT_INVALID" });
    expect(mocked).toEqual(standalone);
  });

  it("source calls 004-A persist/get and does not rewrite CAS", () => {
    expect(SOURCE).toContain("persistPreparedEffectV1");
    expect(SOURCE).toContain("getPreparedEffectV1");
    expect(SOURCE).toContain("Function.prototype.bind");
    expect(SOURCE).not.toContain("computeAtomicCommitFingerprint");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("mock-hitl-controller");
    expect(SOURCE).not.toContain("persistPair");
    expect(SOURCE).not.toContain("listPrepared");
    expect(TEN_SIX).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(TEN_SIX).toMatch(/\| 执行状态 \| `blocked` \|/);
    expect(TEN_FOUR).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(TEN_FOUR).toMatch(/\| 执行状态 \| `blocked` \|/);
    expect(TEN_FIVE).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(TEN_FIVE).toMatch(/\| 执行状态 \| `blocked` \|/);
    expect(TEN_THREE).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(TEN_THREE).toMatch(/\| 执行状态 \| `blocked` \|/);
    expect(TEN_TWO).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(TEN_TWO).toMatch(/\| 执行状态 \| `blocked` \|/);
    expect(TWELVE_FIVE).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(TWELVE_FIVE).toMatch(/\| 执行状态 \| `blocked` \|/);
  });
});
