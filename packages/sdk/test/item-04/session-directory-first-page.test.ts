import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileSessionDirectoryEntryV1 } from "../../src/session/domain/session-directory-entry.js";
import { compileSessionDirectoryFirstPageV1 } from "../../src/session/domain/session-directory-first-page.js";
import { compileSessionDirectoryQueryV1 } from "../../src/session/domain/session-directory-query.js";
import { compileSessionDirectorySortPrimaryV1 } from "../../src/session/domain/session-directory-sort-primary.js";

type Expected = Readonly<{
  status: "ok" | "error";
  ids?: readonly string[];
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: {
    schemaVersion: 1;
    query: Record<string, unknown>;
    entries: readonly Record<string, unknown>[];
    cursor?: unknown;
  };
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-089";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-first-page.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/session-directory-first-page.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "limit-cut",
  "filter-state",
  "favorite-false",
  "extra-key",
]);

describe("WO-ITEM-04-012-M directory P0 first page", () => {
  it("fixture root, 012-J/L/H imports, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-089");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compileSessionDirectoryQueryV1");
    expect(SOURCE).toContain("compileSessionDirectoryEntryV1");
    expect(SOURCE).toContain("compileSessionDirectorySortPrimaryV1");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("nextCursor");
    expect(SOURCE).not.toContain("Date.now");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.expected.status === "ok") {
      expect(compileSessionDirectoryQueryV1(row.input.query).status).toBe("ok");
      expect(
        compileSessionDirectorySortPrimaryV1({
          schemaVersion: 1,
          sort: row.input.query.sort,
        }).status,
      ).toBe("ok");
      for (const entry of row.input.entries) {
        expect(compileSessionDirectoryEntryV1(entry).status).toBe("ok");
      }
    }
    const result = compileSessionDirectoryFirstPageV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.items)).toBe(true);
    expect(Object.keys(result.value)).toEqual(["schemaVersion", "items"]);
    expect(Object.prototype.hasOwnProperty.call(result.value, "nextCursor")).toBe(false);
    expect(result.value.items.map((item) => item.ref.id)).toEqual(row.expected.ids);
  });

  it("filters updatedAfterMs strictly greater than updatedAtMs", () => {
    const base = {
      schemaVersion: 1,
      ref: { kind: "session", id: "sess1", revision: 1 },
      state: "active",
      persistence: "encrypted",
      createdAtMs: 10,
      lastActivity: {
        schemaVersion: 1,
        sessionUpdatedAtMs: 50,
        operationUpdatedAtMs: [],
        eventOccurredAtMs: [],
      },
      operations: { schemaVersion: 1, states: [] },
    };
    const result = compileSessionDirectoryFirstPageV1({
      schemaVersion: 1,
      query: {
        schemaVersion: 1,
        sort: "updated_desc",
        limit: 10,
        updatedAfterMs: 50,
      },
      entries: [
        { ...base, updatedAtMs: 50 },
        { ...base, ref: { kind: "session", id: "sess2", revision: 1 }, updatedAtMs: 51 },
      ],
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.items.map((item) => item.ref.id)).toEqual(["sess2"]);
  });
});
