import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { compileSessionDirectoryPageOrderV1 } from "../../src/session/extensions/directory/domain/page.js";
import { compileSessionDirectoryPageUniqV1 } from "../../src/session/extensions/directory/domain/page.js";

type ExpectedRef = Readonly<{
  kind: "session";
  id: string;
  revision: number;
}>;

type Expected = Readonly<{
  status: "ok" | "error";
  refs?: readonly ExpectedRef[];
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: {
    schemaVersion: 1;
    sort: string;
    entries: readonly Record<string, unknown>[];
    token?: unknown;
  };
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-098";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-page-order.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/extensions/directory/domain/page.ts", import.meta.url),
  "utf8",
);
const DECLARATION = declarationSource(SOURCE, "compileSessionDirectoryPageOrderV1");

function declarationSource(source: string, name: string): string {
  const file = ts.createSourceFile("page.ts", source, ts.ScriptTarget.ESNext, true);
  const declaration = file.statements.find(
    (statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === name,
  );
  if (declaration === undefined) throw new Error(`missing declaration: ${name}`);
  return source.slice(declaration.getStart(file), declaration.end);
}

const REQUIRED_IDS = Object.freeze([
  "ordered-keep",
  "primary-invert",
  "id-invert",
  "same-ref",
  "empty",
  "extra-key",
]);

describe("WO-ITEM-04-012-V directory page order", () => {
  it("fixture root, 012-U/012-H imports, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-098");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(DECLARATION).toContain("compileSessionDirectoryPageUniqV1");
    expect(DECLARATION).toContain("compileSessionDirectorySortPrimaryV1");
    expect(DECLARATION).not.toContain("compileSessionDirectoryFirstPageV1");
    expect(DECLARATION).not.toContain("queryDigest");
    expect(DECLARATION).not.toContain("createHmac");
    expect(DECLARATION).not.toContain("Date.now");
    expect(DECLARATION).not.toContain("nextCursor");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const uniq = compileSessionDirectoryPageUniqV1({
      schemaVersion: 1,
      entries: row.input.entries,
    });
    if (row.expected.status === "ok") {
      expect(uniq.status).toBe("ok");
    }
    const result = compileSessionDirectoryPageOrderV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.prototype.hasOwnProperty.call(result, "value")).toBe(false);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok" || uniq.status !== "ok") return;
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.items)).toBe(true);
    expect(Object.keys(result.value)).toEqual(["schemaVersion", "items"]);
    expect(Object.prototype.hasOwnProperty.call(result.value, "nextCursor")).toBe(false);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.items.map((item) => item.ref)).toEqual(row.expected.refs);
    expect(result.value).toEqual(uniq.value);
  });

  it("rejects title, cursor, Date, non-Object.prototype, and non-data descriptors", () => {
    const legal = {
      schemaVersion: 1 as const,
      sort: "updated_desc",
      entries: [] as const,
    };
    expect(compileSessionDirectoryPageOrderV1({ ...legal, title: "no" })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(compileSessionDirectoryPageOrderV1({ ...legal, cursor: "no" })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(compileSessionDirectoryPageOrderV1({ ...legal, Date: 1 })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(compileSessionDirectoryPageOrderV1(Object.create(null))).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    const accessor = {};
    Object.defineProperty(accessor, "schemaVersion", {
      get: () => 1,
      enumerable: true,
    });
    Object.defineProperty(accessor, "sort", {
      value: "updated_desc",
      enumerable: true,
    });
    Object.defineProperty(accessor, "entries", {
      value: [],
      enumerable: true,
    });
    expect(compileSessionDirectoryPageOrderV1(accessor)).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
  });
});
