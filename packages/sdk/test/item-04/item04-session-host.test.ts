import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createRuntimeHostError } from "../../src/host/errors.js";

type Operation = "get" | "commit" | "factory";

type FixtureCase = Readonly<{
  id: string;
  operation: Operation;
  input: Record<string, unknown>;
  expected: Readonly<{
    code: string;
    retry: string;
    recovery: string;
    bridgeCount: number;
  }>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-122";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

type Item04SessionModule = Readonly<{
  createTauriItem04SessionPort(input: unknown): Readonly<{
    getSession(input: unknown): Promise<never>;
    commitSession(input: unknown): Promise<never>;
  }>;
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/item04-session-host-v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;

const REQUIRED_IDS = Object.freeze([
  "get-legal-unavailable",
  "commit-legal-unavailable",
  "get-extra-key",
  "get-origin",
  "commit-path",
  "commit-fetch",
  "get-session-id-empty",
  "get-session-id-non-ascii",
  "get-session-id-too-long",
  "factory-generic-invoke",
]);

async function loadFactory(): Promise<Item04SessionModule> {
  return await import("../../src/host/tauri/item04-session.js") as Item04SessionModule;
}

function errorFor(code: "STORAGE_UNAVAILABLE") {
  return createRuntimeHostError(code);
}

describe("WO-ITEM-04-011 Host fail-closed Session port", () => {
  it("keeps FX-ITEM-04-122 root and case order closed", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-122");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(FIXTURE.cases[8]?.input.sessionId).toBe("a".repeat(257));
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    let getBridgeCount = 0;
    let genericInvokeCount = 0;
    const typedBridgeCalls: Array<Readonly<{ operation: "get" | "commit"; input: unknown }>> = [];
    const { createTauriItem04SessionPort } = await loadFactory();
    const getBridge = () => {
      getBridgeCount += 1;
      return Object.freeze({
        async item04SessionGet(input: unknown) {
          typedBridgeCalls.push(Object.freeze({ operation: "get", input }));
          throw errorFor("STORAGE_UNAVAILABLE");
        },
        async item04SessionCommit(input: unknown) {
          typedBridgeCalls.push(Object.freeze({ operation: "commit", input }));
          throw errorFor("STORAGE_UNAVAILABLE");
        },
      });
    };

    if (row.operation === "factory") {
      let thrown: unknown;
      try {
        createTauriItem04SessionPort(Object.freeze({
          getBridge,
          async invoke() {
            genericInvokeCount += 1;
          },
        }));
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toMatchObject({
        code: row.expected.code,
        retry: row.expected.retry,
        recovery: row.expected.recovery,
      });
      expect(getBridgeCount).toBe(0);
      expect(typedBridgeCalls).toHaveLength(0);
      expect(genericInvokeCount).toBe(0);
      return;
    }

    const port = createTauriItem04SessionPort(Object.freeze({ getBridge }));
    await expect(port[row.operation === "get" ? "getSession" : "commitSession"](row.input)).rejects.toMatchObject({
      code: row.expected.code,
      retry: row.expected.retry,
      recovery: row.expected.recovery,
    });
    expect(getBridgeCount).toBe(row.expected.bridgeCount);
    expect(typedBridgeCalls).toHaveLength(row.expected.bridgeCount);
    if (row.expected.bridgeCount === 1) {
      expect(typedBridgeCalls[0]?.operation).toBe(row.operation);
      expect(typedBridgeCalls[0]?.input).not.toBe(row.input);
      expect(typedBridgeCalls[0]?.input).toEqual({ schemaVersion: 1, sessionId: "session:one" });
      expect(Object.isFrozen(typedBridgeCalls[0]?.input)).toBe(true);
    }
  });

  it("rejects non-data inputs before getBridge", async () => {
    const { createTauriItem04SessionPort } = await loadFactory();
    let getBridgeCount = 0;
    let accessorReads = 0;
    const port = createTauriItem04SessionPort(Object.freeze({
      getBridge: () => {
        getBridgeCount += 1;
        throw new Error("must not reach bridge");
      },
    }));
    const accessor = { schemaVersion: 1 } as Record<string, unknown>;
    Object.defineProperty(accessor, "sessionId", {
      enumerable: true,
      get() {
        accessorReads += 1;
        return "session:one";
      },
    });
    const inherited = Object.create({ sessionId: "session:one" }) as Record<string, unknown>;
    inherited.schemaVersion = 1;
    const revoked = Proxy.revocable({ schemaVersion: 1, sessionId: "session:one" }, {});
    revoked.revoke();
    const candidates: readonly unknown[] = [
      null,
      Object.freeze({ schemaVersion: 1 }),
      Object.freeze({ schemaVersion: 2, sessionId: "session:one" }),
      accessor,
      inherited,
      revoked.proxy,
    ];
    for (const candidate of candidates) {
      await expect(port.getSession(candidate)).rejects.toMatchObject({
        code: "RUNTIME_OPTIONS_INVALID",
        retry: "never",
        recovery: "fix_input",
      });
    }
    expect(accessorReads).toBe(0);
    expect(getBridgeCount).toBe(0);
  });

  it("quarantines malformed success and error results", async () => {
    const { createTauriItem04SessionPort } = await loadFactory();
    const legal = Object.freeze({ schemaVersion: 1, sessionId: "session:one" });
    for (const bridge of [
      Object.freeze({
        async item04SessionGet() { return Object.freeze({}); },
        async item04SessionCommit() { return Object.freeze({}); },
      }),
      Object.freeze({
        async item04SessionGet() { throw Object.freeze({ code: "STORAGE_UNAVAILABLE", retry: "never", recovery: "fix_input" }); },
        async item04SessionCommit() { throw Object.freeze({ code: "STORAGE_UNAVAILABLE", retry: "never", recovery: "fix_input" }); },
      }),
    ]) {
      const port = createTauriItem04SessionPort(Object.freeze({ getBridge: () => bridge }));
      await expect(port.getSession(legal)).rejects.toMatchObject({
        code: "HOST_RESPONSE_INVALID",
        retry: "after_restart",
        recovery: "reopen_runtime",
      });
    }
  });

  it("stays source-internal and does not add a public Host field", async () => {
    const module = await loadFactory();
    expect(Object.keys(module)).toEqual(["createTauriItem04SessionPort"]);
    const publicTauri = readFileSync(new URL("../../src/host/tauri.ts", import.meta.url), "utf8");
    const publicContract = readFileSync(new URL("../../src/host/contract.ts", import.meta.url), "utf8");
    expect(publicTauri).not.toContain("createTauriItem04SessionPort");
    expect(publicContract).not.toContain("item04Session");
  });
});
