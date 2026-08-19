import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileSessionDirectoryCursorBindV1 } from "../../src/session/domain/session-directory-cursor-bind.js";
import { compileSessionDirectoryCursorLogicalV1 } from "../../src/session/domain/session-directory-cursor-logical.js";
import { compileSessionDirectoryQueryV1 } from "../../src/session/domain/session-directory-query.js";

type Expected = Readonly<{
  status: "ok" | "error";
  sort?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: {
    schemaVersion: 1;
    query: Record<string, unknown>;
    cursor: Record<string, unknown>;
  };
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-090";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-cursor-bind.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/session-directory-cursor-bind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "sort-match",
  "sort-mismatch",
  "favorite-false",
  "bad-cursor",
]);

describe("WO-ITEM-04-012-N directory cursor bind", () => {
  it("fixture root, 012-J/I imports, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-090");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compileSessionDirectoryQueryV1");
    expect(SOURCE).toContain("compileSessionDirectoryCursorLogicalV1");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("prologue-session");
    expect(SOURCE).not.toMatch(/queryDigest\s*===/);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const queryGate = compileSessionDirectoryQueryV1(row.input.query);
    const cursorGate = compileSessionDirectoryCursorLogicalV1(row.input.cursor);
    if (row.expected.status === "ok") {
      expect(queryGate.status).toBe("ok");
      expect(cursorGate.status).toBe("ok");
    }
    const result = compileSessionDirectoryCursorBindV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      if (row.id === "favorite-false") expect(queryGate.status).toBe("error");
      if (row.id === "bad-cursor") {
        expect(queryGate.status).toBe("ok");
        expect(cursorGate.status).toBe("error");
      }
      return;
    }
    expect(queryGate.status).toBe("ok");
    expect(cursorGate.status).toBe("ok");
    if (queryGate.status !== "ok" || cursorGate.status !== "ok") return;
    expect(result).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        query: queryGate.value,
        cursor: cursorGate.value,
      },
    });
    if (result.status !== "ok") return;
    expect(result.value.query.sort).toBe(row.expected.sort);
    expect(result.value.cursor.sort).toBe(row.expected.sort);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(result.value, "queryDigest")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "token")).toBe(false);
  });

  it("maps extra-key token to SESSION_INVALID before query/cursor compile", () => {
    expect(
      compileSessionDirectoryCursorBindV1({
        schemaVersion: 1,
        query: { schemaVersion: 1, sort: "updated_desc", limit: 20 },
        cursor: {
          schemaVersion: 1,
          ownerNamespaceDigest:
            "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          queryDigest:
            "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          sort: "updated_desc",
          snapshotGeneration: 1,
          snapshotUpperBoundAtMs: 1000,
          lastPrimaryAtMs: 900,
          lastSessionId: "sess1",
          lastRevision: 2,
        },
        token: "no",
      }),
    ).toEqual({ status: "error", code: "SESSION_INVALID" });
  });
});
