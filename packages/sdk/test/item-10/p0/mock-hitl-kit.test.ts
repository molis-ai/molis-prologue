import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { bindMockEffectLedgerV1 } from "../../../src/testing/mock-effect-ledger.js";
import { bindMockHitlControllerV1 } from "../../../src/testing/mock-hitl-controller.js";
import { bindMockHitlKitV1 } from "../../../src/testing/mock-hitl-kit.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "bind" | "bind-ok" | "respond-ok" | "bind-capture";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-034";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/mock-hitl-kit.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/testing/mock-hitl-kit.ts", import.meta.url),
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
  "respond-ok",
  "extra-key",
  "bad-store",
  "bind-capture",
]);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const KIT_KEYS = Object.freeze([
  "persistPrepared",
  "getPrepared",
  "persistOpen",
  "getOpen",
  "respondOrdinary",
  "getRecord",
]);

function makeStore() {
  return createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
}

function persistPreparedInput(row: FixtureCase) {
  return Object.freeze({
    runtimeOwner: OWNER,
    prepare: row.input.prepare,
    effectRef: row.input.effectRef,
    idempotencyKey: row.input.idempotencyKey,
  });
}

function getPreparedInput(row: FixtureCase) {
  return Object.freeze({
    runtimeOwner: OWNER,
    effectRef: row.input.effectRef,
  });
}

function persistOpenInput(row: FixtureCase) {
  return Object.freeze({
    runtimeOwner: OWNER,
    record: row.input.record,
    idempotencyKey: row.input.pendingIdempotencyKey,
  });
}

function getOpenInput(row: FixtureCase) {
  const record = row.input.record;
  const pendingRef =
    row.input.pendingRef ??
    (typeof record === "object" && record !== null && "ref" in record
      ? (record as { ref: unknown }).ref
      : undefined);
  return Object.freeze({
    runtimeOwner: OWNER,
    pendingRef,
  });
}

function respondInput(row: FixtureCase) {
  return Object.freeze({
    runtimeOwner: OWNER,
    command: row.input.command,
    idempotencyKey: row.input.respondIdempotencyKey,
  });
}

function afterRef(row: FixtureCase) {
  const record = row.input.record;
  const ref =
    typeof record === "object" && record !== null && "ref" in record
      ? (record as { ref: { kind: unknown; id: unknown } }).ref
      : undefined;
  return Object.freeze({
    kind: ref?.kind,
    id: ref?.id,
    revision: 2,
  });
}

function bindKit(store: ReturnType<typeof createAtomicStoreKernel> | object) {
  return bindMockHitlKitV1({
    schemaVersion: 1,
    store,
  });
}

function bindLedger(store: ReturnType<typeof createAtomicStoreKernel> | object) {
  return bindMockEffectLedgerV1({
    schemaVersion: 1,
    store,
  });
}

function bindController(store: ReturnType<typeof createAtomicStoreKernel> | object) {
  return bindMockHitlControllerV1({
    schemaVersion: 1,
    store,
  });
}

describe("WO-ITEM-10-006-C bindMockHitlKitV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-034");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    if (row.operation === "bind") {
      const result = bindMockHitlKitV1(row.input);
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
      const bound = bindKit(store);
      expect(bound.status).toBe("ok");
      if (bound.status !== "ok") return;
      store.get = async () => {
        throw new Error("mutated-get");
      };
      store.commit = async () => {
        throw new Error("mutated-commit");
      };
      const persisted = await bound.value.persistPrepared(persistPreparedInput(row));
      expect(persisted.status).toBe("ok");
      const got = await bound.value.getPrepared(getPreparedInput(row));
      expect(got.status).toBe("ok");
      if (got.status !== "ok" || persisted.status !== "ok") return;
      expect(got.value.record.inputHash).toBe(persisted.value.record.inputHash);
      const opened = await bound.value.persistOpen(persistOpenInput(row));
      expect(opened.status).toBe("ok");
      const openGot = await bound.value.getOpen(getOpenInput(row));
      expect(openGot.status).toBe("ok");
      if (openGot.status !== "ok" || opened.status !== "ok") return;
      expect(openGot.value.record).toEqual(opened.value.record);
      return;
    }

    const store = makeStore();
    const bound = bindKit(store);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(Object.isFrozen(bound)).toBe(true);
    expect(Object.isFrozen(bound.value)).toBe(true);
    expect(Object.keys(bound.value)).toEqual([...KIT_KEYS]);
    expect(typeof bound.value.persistPrepared).toBe("function");
    expect(typeof bound.value.getPrepared).toBe("function");
    expect(typeof bound.value.persistOpen).toBe("function");
    expect(typeof bound.value.getOpen).toBe("function");
    expect(typeof bound.value.respondOrdinary).toBe("function");
    expect(typeof bound.value.getRecord).toBe("function");

    if (row.operation === "respond-ok") {
      const other = makeStore();
      const standalone = bindController(other);
      expect(standalone.status).toBe("ok");
      if (standalone.status !== "ok") return;
      const opened = await bound.value.persistOpen(persistOpenInput(row));
      const standaloneOpen = await standalone.value.persistOpen(persistOpenInput(row));
      expect(opened).toEqual(standaloneOpen);
      const responded = await bound.value.respondOrdinary(respondInput(row));
      const standaloneRespond = await standalone.value.respondOrdinary(respondInput(row));
      expect(responded).toEqual(standaloneRespond);
      expect(responded.status).toBe("ok");
      const after = await bound.value.getRecord(
        Object.freeze({
          runtimeOwner: OWNER,
          pendingRef: afterRef(row),
        }),
      );
      const standaloneAfter = await standalone.value.getRecord(
        Object.freeze({
          runtimeOwner: OWNER,
          pendingRef: afterRef(row),
        }),
      );
      expect(after).toEqual(standaloneAfter);
      expect(after.status).toBe("ok");
      return;
    }

    const ledgerStore = makeStore();
    const controllerStore = makeStore();
    const ledger = bindLedger(ledgerStore);
    const controller = bindController(controllerStore);
    expect(ledger.status).toBe("ok");
    expect(controller.status).toBe("ok");
    if (ledger.status !== "ok" || controller.status !== "ok") return;
    const persisted = await bound.value.persistPrepared(persistPreparedInput(row));
    const got = await bound.value.getPrepared(getPreparedInput(row));
    const standalonePersist = await ledger.value.persistPrepared(persistPreparedInput(row));
    const standaloneGet = await ledger.value.getPrepared(getPreparedInput(row));
    expect(persisted).toEqual(standalonePersist);
    expect(got).toEqual(standaloneGet);
    expect(persisted.status).toBe("ok");
    expect(got.status).toBe("ok");
    const opened = await bound.value.persistOpen(persistOpenInput(row));
    const openGot = await bound.value.getOpen(getOpenInput(row));
    const standaloneOpen = await controller.value.persistOpen(persistOpenInput(row));
    const standaloneOpenGet = await controller.value.getOpen(getOpenInput(row));
    expect(opened).toEqual(standaloneOpen);
    expect(openGot).toEqual(standaloneOpenGet);
    expect(opened.status).toBe("ok");
    expect(openGot.status).toBe("ok");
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
      expect(bindMockHitlKitV1(input)).toEqual({
        status: "error",
        code: "RUNTIME_OPTIONS_INVALID",
      });
    }
  });

  it("source composes 006-A and 006-B and does not rewrite them", () => {
    expect(SOURCE).toContain("bindMockEffectLedgerV1");
    expect(SOURCE).toContain("bindMockHitlControllerV1");
    expect(SOURCE).not.toContain("persistPreparedEffectV1");
    expect(SOURCE).not.toContain("persistOpenPendingV1");
    expect(SOURCE).not.toContain("persistOrdinaryPendingRespondV1");
    expect(SOURCE).not.toContain("proposePendingTransitionV1");
    expect(SOURCE).not.toContain("Function.prototype.bind");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("persistPair");
    expect(SOURCE).not.toContain("listPrepared");
    expect(SOURCE).not.toContain("listPending");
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
