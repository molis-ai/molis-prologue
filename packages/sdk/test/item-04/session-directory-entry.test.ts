import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileSessionDirectoryEntryV1 } from "../../src/session/domain/session-directory-entry.js";
import { compileSessionDirectoryLastActivityV1 } from "../../src/session/domain/session-directory-last-activity.js";
import { compileSessionDirectoryOperationCountsV1 } from "../../src/session/domain/session-directory-operation-counts.js";

type Expected = Readonly<{
  status: "ok" | "error";
  lastActivityAtMs?: number;
  active?: number;
  terminal?: number;
  reconciliationRequired?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-088";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-entry.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/session-directory-entry.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "active-legal",
  "purged-state",
  "extra-key",
  "bad-ref",
]);

describe("WO-ITEM-04-012-L directory P0 entry", () => {
  it("fixture root, 012-E/F imports, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-088");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compileSessionDirectoryLastActivityV1");
    expect(SOURCE).toContain("compileSessionDirectoryOperationCountsV1");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("Date.now");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.expected.status === "ok") {
      expect(compileSessionDirectoryLastActivityV1(row.input.lastActivity).status).toBe("ok");
      expect(compileSessionDirectoryOperationCountsV1(row.input.operations).status).toBe("ok");
    }
    const result = compileSessionDirectoryEntryV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    const ref = row.input.ref as { id: string; revision: number };
    expect(result).toEqual({
      status: "ok",
      value: {
        ref: { kind: "session", id: ref.id, revision: ref.revision },
        state: row.input.state,
        persistence: row.input.persistence,
        tags: [],
        favorite: false,
        createdAtMs: row.input.createdAtMs,
        updatedAtMs: row.input.updatedAtMs,
        lastActivityAtMs: row.expected.lastActivityAtMs,
        operationCounts: {
          active: row.expected.active,
          terminal: row.expected.terminal,
          reconciliationRequired: row.expected.reconciliationRequired,
        },
      },
    });
    if (result.status !== "ok") return;
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.tags)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(result.value, "safeTitle")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "queryDigest")).toBe(false);
  });
});
