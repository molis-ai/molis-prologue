import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySessionDirectoryP0FilterV1 } from "../../src/session/extensions/directory/domain/query.js";
import { compileSessionDirectoryQueryV1 } from "../../src/session/extensions/directory/domain/query.js";
import { compileSessionDirectorySortPrimaryV1 } from "../../src/session/extensions/directory/domain/query.js";

type Expected = Readonly<{
  status: "ok" | "error";
  states?: readonly string[];
  sort?: string;
  limit?: number;
  persistence?: string;
  updatedAfterMs?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-087";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-query.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/extensions/directory/domain/query.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "defaults",
  "states-reorder",
  "favorite-false",
  "purged-state",
  "extra-key",
]);

describe("WO-ITEM-04-012-J directory P0 query", () => {
  it("fixture root, 012-G/H imports, and forbidden digest bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-087");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("classifySessionDirectoryP0FilterV1");
    expect(SOURCE).toContain("compileSessionDirectorySortPrimaryV1");
    expect(SOURCE).toContain("classifySessionPersistenceV1");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("base64");
    expect(SOURCE).not.toContain("Date.now");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.expected.status === "ok") {
      expect(classifySessionDirectoryP0FilterV1(row.input).status).toBe("ok");
      expect(
        compileSessionDirectorySortPrimaryV1({
          schemaVersion: 1,
          sort: row.input.sort,
        }).status,
      ).toBe("ok");
    }
    const result = compileSessionDirectoryQueryV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    const value: {
      schemaVersion: 1;
      states: readonly string[];
      sort: string | undefined;
      limit: number | undefined;
      persistence?: string;
      updatedAfterMs?: number;
    } = {
      schemaVersion: 1,
      states: row.expected.states ?? [],
      sort: row.expected.sort,
      limit: row.expected.limit,
    };
    if (row.expected.persistence !== undefined) {
      value.persistence = row.expected.persistence;
    }
    if (row.expected.updatedAfterMs !== undefined) {
      value.updatedAfterMs = row.expected.updatedAfterMs;
    }
    expect(result).toEqual({ status: "ok", value });
    if (result.status !== "ok") return;
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.states)).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(result.value, "queryDigest")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "cursor")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persistence")).toBe(
      row.expected.persistence !== undefined,
    );
    expect(Object.prototype.hasOwnProperty.call(result.value, "updatedAfterMs")).toBe(
      row.expected.updatedAfterMs !== undefined,
    );
  });

  it("omits optional keys until present, and canonicalizes optional persistence", () => {
    const withPersistence = compileSessionDirectoryQueryV1({
      schemaVersion: 1,
      sort: "updated_desc",
      limit: 1,
      persistence: "encrypted",
    });
    expect(withPersistence).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        states: ["active", "archived", "purging"],
        sort: "updated_desc",
        limit: 1,
        persistence: "encrypted",
      },
    });
    if (withPersistence.status !== "ok") return;
    expect(Object.keys(withPersistence.value)).toEqual([
      "schemaVersion",
      "states",
      "sort",
      "limit",
      "persistence",
    ]);
    const withUpdated = compileSessionDirectoryQueryV1({
      schemaVersion: 1,
      sort: "created_desc",
      limit: 100,
      updatedAfterMs: 0,
    });
    expect(withUpdated).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        states: ["active", "archived", "purging"],
        sort: "created_desc",
        limit: 100,
        updatedAfterMs: 0,
      },
    });
    if (withUpdated.status !== "ok") return;
    expect(Object.keys(withUpdated.value)).toEqual([
      "schemaVersion",
      "states",
      "sort",
      "limit",
      "updatedAfterMs",
    ]);
  });

  it("rejects empty/duplicate states, -0 numbers, title extra-key, and missing limit", () => {
    const base = { schemaVersion: 1, sort: "updated_desc", limit: 20 };
    expect(compileSessionDirectoryQueryV1({ ...base, states: [] })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(compileSessionDirectoryQueryV1({ ...base, states: ["active", "active"] })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(compileSessionDirectoryQueryV1({ schemaVersion: 1, sort: "updated_desc", limit: -0 })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(compileSessionDirectoryQueryV1({ ...base, updatedAfterMs: -0 })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(compileSessionDirectoryQueryV1({ schemaVersion: 1, sort: "updated_desc" })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(compileSessionDirectoryQueryV1({ ...base, title: "x" })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(compileSessionDirectoryQueryV1({ ...base, Date: 1 })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(compileSessionDirectoryQueryV1({ ...base, persistence: "memory" })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
  });
});
