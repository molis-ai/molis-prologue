import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { getPendingRecordV1 } from "../../../src/agent/application/get-pending.js";
import { persistOpenPendingV1 } from "../../../src/agent/application/persist-pending.js";
import { persistOrdinaryPendingTerminalV1 } from "../../../src/agent/application/persist-pending-terminal.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { bindMockHitlTerminalV1 } from "../../../src/testing/mock-hitl-terminal.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "bind" | "bind-ok" | "cancel-ok" | "expire-ok" | "bind-capture";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-035";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/mock-hitl-terminal.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/testing/mock-hitl-terminal.ts", import.meta.url),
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
  "cancel-ok",
  "expire-ok",
  "extra-key",
  "bind-capture",
]);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const TERMINAL_KEYS = Object.freeze(["persistOpen", "persistTerminal", "getRecord"]);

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

function getRecordInput(row: FixtureCase, revision: number) {
  const record = row.input.record;
  const ref =
    typeof record === "object" && record !== null && "ref" in record
      ? (record as { ref: { kind: unknown; id: unknown } }).ref
      : undefined;
  return Object.freeze({
    runtimeOwner: OWNER,
    pendingRef: Object.freeze({
      kind: ref?.kind,
      id: ref?.id,
      revision,
    }),
  });
}

function terminalInput(row: FixtureCase) {
  return Object.freeze({
    runtimeOwner: OWNER,
    command: row.input.command,
    idempotencyKey: row.input.terminalIdempotencyKey,
  });
}

function bindTerminal(store: ReturnType<typeof createAtomicStoreKernel> | object) {
  return bindMockHitlTerminalV1({
    schemaVersion: 1,
    store,
  });
}

describe("WO-ITEM-10-006-D bindMockHitlTerminalV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-035");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    if (row.operation === "bind") {
      const result = bindMockHitlTerminalV1(row.input);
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
      const bound = bindTerminal(store);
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
      const got = await bound.value.getRecord(getRecordInput(row, 1));
      expect(got.status).toBe("ok");
      if (got.status !== "ok" || persisted.status !== "ok") return;
      expect(got.value.record).toEqual(persisted.value.record);
      return;
    }

    const store = makeStore();
    const bound = bindTerminal(store);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(Object.isFrozen(bound)).toBe(true);
    expect(Object.isFrozen(bound.value)).toBe(true);
    expect(Object.keys(bound.value)).toEqual([...TERMINAL_KEYS]);
    expect(typeof bound.value.persistOpen).toBe("function");
    expect(typeof bound.value.persistTerminal).toBe("function");
    expect(typeof bound.value.getRecord).toBe("function");

    if (row.operation === "cancel-ok" || row.operation === "expire-ok") {
      const other = makeStore();
      const opened = await bound.value.persistOpen(persistOpenInput(row));
      const standaloneOpen = await persistOpenPendingV1({
        store: other,
        ...persistOpenInput(row),
      });
      expect(opened).toEqual(standaloneOpen);
      const terminated = await bound.value.persistTerminal(terminalInput(row));
      const standaloneTerminal = await persistOrdinaryPendingTerminalV1({
        store: other,
        ...terminalInput(row),
      });
      expect(terminated).toEqual(standaloneTerminal);
      expect(terminated.status).toBe("ok");
      const after = await bound.value.getRecord(getRecordInput(row, 2));
      const standaloneAfter = await getPendingRecordV1({
        store: other,
        ...getRecordInput(row, 2),
      });
      expect(after).toEqual(standaloneAfter);
      expect(after.status).toBe("ok");
      return;
    }

    const other = makeStore();
    const persisted = await bound.value.persistOpen(persistOpenInput(row));
    const got = await bound.value.getRecord(getRecordInput(row, 1));
    const standalonePersist = await persistOpenPendingV1({
      store: other,
      ...persistOpenInput(row),
    });
    const standaloneGet = await getPendingRecordV1({
      store: other,
      ...getRecordInput(row, 1),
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
      expect(bindMockHitlTerminalV1(input)).toEqual({
        status: "error",
        code: "RUNTIME_OPTIONS_INVALID",
      });
    }
  });

  it("persist extra-key stays PENDING_INVALID from 004-C/E", async () => {
    const legal = FIXTURE.cases[0]?.input;
    const cancel = FIXTURE.cases[1]?.input;
    expect(legal).toBeTruthy();
    expect(cancel).toBeTruthy();
    if (!legal || !cancel) return;
    const bound = bindTerminal(makeStore());
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const extraOpen = Object.freeze({
      runtimeOwner: OWNER,
      record: legal.record,
      idempotencyKey: legal.idempotencyKey,
      respond: true,
    });
    const mockedOpen = await bound.value.persistOpen(extraOpen);
    const standaloneOpen = await persistOpenPendingV1({
      store: makeStore(),
      ...extraOpen,
    });
    expect(mockedOpen).toEqual({ status: "error", code: "PENDING_INVALID" });
    expect(mockedOpen).toEqual(standaloneOpen);
    const extraTerminal = Object.freeze({
      runtimeOwner: OWNER,
      command: cancel.command,
      idempotencyKey: cancel.terminalIdempotencyKey,
      boundEffect: true,
    });
    const mockedTerminal = await bound.value.persistTerminal(extraTerminal);
    const standaloneTerminal = await persistOrdinaryPendingTerminalV1({
      store: makeStore(),
      ...extraTerminal,
    });
    expect(mockedTerminal).toEqual({ status: "error", code: "PENDING_INVALID" });
    expect(mockedTerminal).toEqual(standaloneTerminal);
  });

  it("source calls 004-C/E and does not rewrite reducer", () => {
    expect(SOURCE).toContain("persistOpenPendingV1");
    expect(SOURCE).toContain("persistOrdinaryPendingTerminalV1");
    expect(SOURCE).toContain("getPendingRecordV1");
    expect(SOURCE).toContain("persist-pending-terminal");
    expect(SOURCE).toContain("Function.prototype.bind");
    expect(SOURCE).not.toContain("proposePendingTransitionV1");
    expect(SOURCE).not.toContain("import(new URL");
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
