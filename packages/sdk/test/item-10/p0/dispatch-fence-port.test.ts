import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  createTauriDispatchFencePort,
  decodeDispatchFenceTransport,
} from "../../../src/host/tauri/dispatch-fence.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
  retry?: string;
  recovery?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "issue" | "inspect" | "revoke";
  input: Record<string, unknown>;
  wire?: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-011";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-10/dispatch-fence-port.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/host/tauri/dispatch-fence.ts", import.meta.url),
  "utf8",
);
const PORT_SOURCE = readFileSync(
  new URL("../../../src/agent/core/ports/dispatch-fence-port.ts", import.meta.url),
  "utf8",
);
const CONTRACT_SOURCE = readFileSync(
  new URL("../../../src/host/contract.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-issue",
  "issue-extra-key",
  "legal-inspect",
  "legal-revoke",
  "revoked-wire",
  "unavailable-wire",
]);

const HASH = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const SNAPSHOT = Object.freeze({
  schemaVersion: 1 as const,
  fenceVersion: "dispatch-fence-v1" as const,
  ref: Object.freeze({ kind: "dispatch-fence" as const, id: "fence:issued", revision: 1 }),
  effectRef: Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 }),
  effectRevision: 1,
  inputHash: HASH,
  status: "active" as const,
});

describe("WO-ITEM-10-003-A-F dispatch fence Port", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-011");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row).filter((key) => key !== "wire")).toEqual([
        "id",
        "operation",
        "input",
        "expected",
      ]);
    }
    expect(SOURCE).toContain("createTauriDispatchFencePort");
    expect(SOURCE).not.toContain("new Date");
    expect(PORT_SOURCE).not.toContain("assert(");
    expect(CONTRACT_SOURCE).not.toContain("dispatchFence:");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const calls: unknown[] = [];
    const port = createTauriDispatchFencePort(Object.freeze({
      getBridge: () => Object.freeze({
        async dispatchFenceIssue(input: unknown) {
          calls.push(input);
          if (row.wire && row.wire.error) {
            throw Object.freeze({ ...(row.wire.error as object), operation: "issue" });
          }
          return SNAPSHOT;
        },
        async dispatchFenceInspect(input: unknown) {
          calls.push(input);
          if (row.wire && row.wire.error) {
            throw Object.freeze({ ...(row.wire.error as object), operation: "inspect" });
          }
          return SNAPSHOT;
        },
        async dispatchFenceRevoke(input: unknown) {
          calls.push(input);
          if (row.wire && row.wire.error) {
            throw Object.freeze({ ...(row.wire.error as object), operation: "revoke" });
          }
          return Object.freeze({ ...SNAPSHOT, status: "revoked" as const });
        },
      }),
    }));
    try {
      const value = await port[row.operation](row.input);
      expect(row.expected.status).toBe("ok");
      expect(value.schemaVersion).toBe(1);
      expect(value.fenceVersion).toBe("dispatch-fence-v1");
      expect(value.ref.kind).toBe("dispatch-fence");
      expect(calls).toHaveLength(1);
    } catch (error) {
      expect(row.expected.status).toBe("error");
      expect(error).toMatchObject({
        code: row.expected.code,
        retry: row.expected.retry,
        recovery: row.expected.recovery,
        operation: row.operation,
      });
      if (row.id === "issue-extra-key") expect(calls).toHaveLength(0);
    }
  });

  it("does not expose assert on the Port", () => {
    const port = createTauriDispatchFencePort(Object.freeze({
      getBridge: () => Object.freeze({
        async dispatchFenceIssue() {
          return Object.freeze({ schemaVersion: 1, status: "ok", value: SNAPSHOT });
        },
        async dispatchFenceInspect() {
          return Object.freeze({ schemaVersion: 1, status: "ok", value: SNAPSHOT });
        },
        async dispatchFenceRevoke() {
          return Object.freeze({ schemaVersion: 1, status: "ok", value: SNAPSHOT });
        },
      }),
    }));
    expect(Object.keys(port).sort()).toEqual(["inspect", "issue", "revoke"]);
    expect(port).not.toHaveProperty("assert");
    expect(port).not.toHaveProperty("assertActive");
  });

  it("decodeDispatchFenceTransport maps revoked and unavailable envelopes", async () => {
    await expect(
      decodeDispatchFenceTransport(
        Promise.resolve({
          schemaVersion: 1,
          status: "error",
          error: { code: "FENCE_REVOKED", retry: "never", recovery: "fix_input" },
        }),
        "inspect",
      ),
    ).rejects.toMatchObject({
      code: "FENCE_REVOKED",
      retry: "never",
      recovery: "fix_input",
      operation: "inspect",
    });
    await expect(
      decodeDispatchFenceTransport(
        Promise.resolve({
          schemaVersion: 1,
          status: "error",
          error: { code: "FENCE_UNAVAILABLE", retry: "after_restart", recovery: "reopen_runtime" },
        }),
        "issue",
      ),
    ).rejects.toMatchObject({
      code: "FENCE_UNAVAILABLE",
      retry: "after_restart",
      recovery: "reopen_runtime",
      operation: "issue",
    });
  });
});
