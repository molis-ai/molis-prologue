import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { getOpenPendingV1, getPendingRecordV1 } from "../../../src/agent/application/get-pending.js";
import { persistOpenPendingV1 } from "../../../src/agent/application/persist-pending.js";
import { persistOrdinaryPendingRespondV1 } from "../../../src/agent/application/persist-pending-respond.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { bindMockHitlControllerV1 } from "../../../src/testing/mock-hitl-controller.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "bind" | "bind-ok" | "respond-ok" | "get-miss" | "bind-capture";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-033";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/mock-hitl-controller.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/testing/mock-hitl-controller.ts", import.meta.url),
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
  "get-miss",
  "extra-key",
  "bind-capture",
]);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const CONTROLLER_KEYS = Object.freeze([
  "persistOpen",
  "getOpen",
  "respondOrdinary",
  "getRecord",
]);

function makeStore() {
  return createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
}

function persistOpenInput(row: FixtureCase) {
  return Object.freeze({
    runtimeOwner: OWNER,
    record: row.input.record,
    idempotencyKey: row.input.idempotencyKey,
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

function bindController(store: ReturnType<typeof createAtomicStoreKernel> | object) {
  return bindMockHitlControllerV1({
    schemaVersion: 1,
    store,
  });
}

describe("WO-ITEM-10-006-B bindMockHitlControllerV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-033");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    if (row.operation === "bind") {
      const result = bindMockHitlControllerV1(row.input);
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
      const bound = bindController(store);
      expect(bound.status).toBe("ok");
      if (bound.status !== "ok") return;
      store.get = async () => {
        throw new Error("mutated-get");
      };
      store.commit = async () => {
        throw new Error("mutated-commit");
      };
      const persisted = await bound.value.persistOpen(persistOpenInput(row));
      expect(persisted.status).toBe("ok");
      const got = await bound.value.getOpen(getOpenInput(row));
      expect(got.status).toBe("ok");
      if (got.status !== "ok" || persisted.status !== "ok") return;
      expect(got.value.record).toEqual(persisted.value.record);
      return;
    }

    const store = makeStore();
    const bound = bindController(store);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(Object.isFrozen(bound)).toBe(true);
    expect(Object.isFrozen(bound.value)).toBe(true);
    expect(Object.keys(bound.value)).toEqual([...CONTROLLER_KEYS]);
    expect(typeof bound.value.persistOpen).toBe("function");
    expect(typeof bound.value.getOpen).toBe("function");
    expect(typeof bound.value.respondOrdinary).toBe("function");
    expect(typeof bound.value.getRecord).toBe("function");

    if (row.operation === "get-miss") {
      const missing = await bound.value.getOpen(getOpenInput(row));
      expect(missing).toEqual({ status: "error", code: "PENDING_NOT_FOUND" });
      const standalone = await getOpenPendingV1({
        store: makeStore(),
        runtimeOwner: OWNER,
        pendingRef: row.input.pendingRef,
      });
      expect(missing).toEqual(standalone);
      return;
    }

    if (row.operation === "respond-ok") {
      const other = makeStore();
      const opened = await bound.value.persistOpen(persistOpenInput(row));
      const standaloneOpen = await persistOpenPendingV1({
        store: other,
        ...persistOpenInput(row),
      });
      expect(opened).toEqual(standaloneOpen);
      const responded = await bound.value.respondOrdinary(respondInput(row));
      const standaloneRespond = await persistOrdinaryPendingRespondV1({
        store: other,
        ...respondInput(row),
      });
      expect(responded).toEqual(standaloneRespond);
      expect(responded.status).toBe("ok");
      const after = await bound.value.getRecord(
        Object.freeze({
          runtimeOwner: OWNER,
          pendingRef: afterRef(row),
        }),
      );
      const standaloneAfter = await getPendingRecordV1({
        store: other,
        runtimeOwner: OWNER,
        pendingRef: afterRef(row),
      });
      expect(after).toEqual(standaloneAfter);
      expect(after.status).toBe("ok");
      return;
    }

    const other = makeStore();
    const persisted = await bound.value.persistOpen(persistOpenInput(row));
    const got = await bound.value.getOpen(getOpenInput(row));
    const standalonePersist = await persistOpenPendingV1({
      store: other,
      ...persistOpenInput(row),
    });
    const standaloneGet = await getOpenPendingV1({
      store: other,
      runtimeOwner: OWNER,
      pendingRef: getOpenInput(row).pendingRef,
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
      expect(bindMockHitlControllerV1(input)).toEqual({
        status: "error",
        code: "RUNTIME_OPTIONS_INVALID",
      });
    }
  });

  it("persist extra-key stays PENDING_INVALID from 004-C", async () => {
    const legal = FIXTURE.cases[0]?.input;
    expect(legal).toBeTruthy();
    if (!legal) return;
    const bound = bindController(makeStore());
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const extra = Object.freeze({
      runtimeOwner: OWNER,
      ...legal,
      respond: true,
    });
    const mocked = await bound.value.persistOpen(extra);
    const standalone = await persistOpenPendingV1({
      store: makeStore(),
      ...extra,
    });
    expect(mocked).toEqual({ status: "error", code: "PENDING_INVALID" });
    expect(mocked).toEqual(standalone);
  });

  it("source calls 004-C/D and does not rewrite reducer", () => {
    expect(SOURCE).toContain("persistOpenPendingV1");
    expect(SOURCE).toContain("getOpenPendingV1");
    expect(SOURCE).toContain("persistOrdinaryPendingRespondV1");
    expect(SOURCE).toContain("getPendingRecordV1");
    expect(SOURCE).toContain("persist-pending-respond");
    expect(SOURCE).toContain("Function.prototype.bind");
    expect(SOURCE).not.toContain("proposePendingTransitionV1");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("persistPair");
    expect(SOURCE).not.toContain("listPending");
    expect(SOURCE).not.toContain("effect_approval");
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
