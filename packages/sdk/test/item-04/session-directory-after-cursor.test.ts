import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySessionDirectoryAfterCursorV1 } from "../../src/session/domain/session-directory-after-cursor.js";
import { compileSessionDirectoryCursorWindowV1 } from "../../src/session/domain/session-directory-cursor-window.js";
import { compileSessionDirectoryEntryV1 } from "../../src/session/domain/session-directory-entry.js";

type Expected = Readonly<{
  status: "ok" | "error";
  relation?: "before" | "equal" | "after";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: {
    schemaVersion: 1;
    cursor: Record<string, unknown>;
    observation: Record<string, unknown>;
  };
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-093";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-after-cursor.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/session-directory-after-cursor.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "after-primary",
  "equal-tuple",
  "before-primary",
  "after-id",
  "bad-cursor",
  "bad-observation",
]);

describe("WO-ITEM-04-012-Q directory after-cursor", () => {
  it("fixture root, 012-P/L/H imports, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-093");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compileSessionDirectoryCursorWindowV1");
    expect(SOURCE).toContain("compileSessionDirectoryEntryV1");
    expect(SOURCE).toContain("compileSessionDirectorySortPrimaryV1");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("base64");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const cursorGate = compileSessionDirectoryCursorWindowV1(row.input.cursor);
    const observationGate = compileSessionDirectoryEntryV1(row.input.observation);
    if (row.expected.status === "ok") {
      expect(cursorGate.status).toBe("ok");
      expect(observationGate.status).toBe("ok");
    }
    const result = classifySessionDirectoryAfterCursorV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.prototype.hasOwnProperty.call(result, "value")).toBe(false);
      if (row.id === "bad-cursor") {
        expect(cursorGate.status).toBe("error");
        expect(result).not.toEqual({ status: "error", code: "SESSION_INVALID" });
      }
      if (row.id === "bad-observation") {
        expect(cursorGate.status).toBe("ok");
        expect(observationGate.status).toBe("error");
        expect(result).not.toEqual({ status: "error", code: "CURSOR_INVALID" });
      }
      return;
    }
    expect(cursorGate.status).toBe("ok");
    expect(observationGate.status).toBe("ok");
    expect(result).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        relation: row.expected.relation,
      },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result.value)).toEqual(["schemaVersion", "relation"]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(result.value, "token")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "queryDigest")).toBe(false);
  });

  it("maps extra-key token to SESSION_INVALID before cursor compile", () => {
    expect(
      classifySessionDirectoryAfterCursorV1({
        schemaVersion: 1,
        cursor: {
          schemaVersion: 1,
          ownerNamespaceDigest:
            "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          queryDigest:
            "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          sort: "updated_desc",
          snapshotGeneration: 1,
          snapshotUpperBoundAtMs: 1000,
          lastPrimaryAtMs: 500,
          lastSessionId: "sess1",
          lastRevision: 2,
        },
        observation: {
          schemaVersion: 1,
          ref: { kind: "session", id: "sess1", revision: 2 },
          state: "active",
          persistence: "encrypted",
          createdAtMs: 100,
          updatedAtMs: 400,
          lastActivity: {
            schemaVersion: 1,
            sessionUpdatedAtMs: 400,
            operationUpdatedAtMs: [500],
            eventOccurredAtMs: [300],
          },
          operations: {
            schemaVersion: 1,
            states: ["prepared", "completed", "reconciliation_required"],
          },
        },
        token: "no",
      }),
    ).toEqual({ status: "error", code: "SESSION_INVALID" });
  });
});
