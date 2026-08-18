import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileSessionDirectoryCursorLogicalV1 } from "../../src/session/domain/session-directory-cursor-logical.js";
import { compileSessionDirectorySortPrimaryV1 } from "../../src/session/domain/session-directory-sort-primary.js";

type Expected = Readonly<{
  status: "ok" | "error";
  sort?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-086";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-cursor-logical.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/session-directory-cursor-logical.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "updated-legal",
  "created-legal",
  "bad-sort",
  "extra-key",
]);

const VALUE_KEYS = Object.freeze([
  "schemaVersion",
  "ownerNamespaceDigest",
  "queryDigest",
  "sort",
  "snapshotGeneration",
  "snapshotUpperBoundAtMs",
  "lastPrimaryAtMs",
  "lastSessionId",
  "lastRevision",
]);

describe("WO-ITEM-04-012-I directory cursor logical", () => {
  it("fixture root, 012-H import, and forbidden token bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-086");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compileSessionDirectorySortPrimaryV1");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("base64");
    expect(SOURCE).not.toContain("Date.now");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const sortGate = compileSessionDirectorySortPrimaryV1({
      schemaVersion: 1,
      sort: row.input.sort,
    });
    if (row.expected.status === "ok") {
      expect(sortGate.status).toBe("ok");
    }
    const result = compileSessionDirectoryCursorLogicalV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        ownerNamespaceDigest: row.input.ownerNamespaceDigest,
        queryDigest: row.input.queryDigest,
        sort: row.expected.sort,
        snapshotGeneration: row.input.snapshotGeneration,
        snapshotUpperBoundAtMs: row.input.snapshotUpperBoundAtMs,
        lastPrimaryAtMs: row.input.lastPrimaryAtMs,
        lastSessionId: row.input.lastSessionId,
        lastRevision: row.input.lastRevision,
      },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result.value)).toEqual([...VALUE_KEYS]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });
});
