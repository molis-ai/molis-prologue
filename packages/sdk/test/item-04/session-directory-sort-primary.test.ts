import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { compileSessionDirectorySortPrimaryV1 } from "../../src/session/extensions/directory/domain/query.js";

type Expected = Readonly<{
  status: "ok" | "error";
  sort?: string;
  primary?: string;
  direction?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-085";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-sort-primary.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/extensions/directory/domain/query.ts", import.meta.url),
  "utf8",
);
const DECLARATION = declarationSource(
  SOURCE,
  "compileSessionDirectorySortPrimaryV1",
);

function declarationSource(source: string, name: string): string {
  const file = ts.createSourceFile("query.ts", source, ts.ScriptTarget.ESNext, true);
  const declaration = file.statements.find(
    (statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === name,
  );
  if (declaration === undefined) throw new Error(`missing declaration: ${name}`);
  return source.slice(declaration.getStart(file), declaration.end);
}

const REQUIRED_IDS = Object.freeze([
  "updated-desc",
  "created-desc",
  "unknown-sort",
  "schema-version",
  "extra-key",
]);

const EXPECTED_PRIMARY = Object.freeze({
  updated_desc: "lastActivityAtMs",
  created_desc: "createdAtMs",
} as const);

describe("WO-ITEM-04-012-H directory sort primary", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-085");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(DECLARATION).not.toContain("Date.now");
    expect(DECLARATION).not.toContain("HMAC");
    expect(DECLARATION).not.toContain("cursor");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = compileSessionDirectorySortPrimaryV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    if (row.input.sort === "updated_desc" || row.input.sort === "created_desc") {
      expect(row.expected.primary).toBe(EXPECTED_PRIMARY[row.input.sort]);
    }
    expect(row.expected.direction).toBe("descending");
    expect(result).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        sort: row.expected.sort,
        primary: row.expected.primary,
        direction: "descending",
      },
    });
  });
});
