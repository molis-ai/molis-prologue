import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { compileSessionDirectoryCursorIdentityV1 } from "../../src/session/extensions/directory/domain/cursor.js";
import { compileSessionDirectoryCursorWindowV1 } from "../../src/session/extensions/directory/domain/cursor.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: {
    schemaVersion: 1;
    cursor: Record<string, unknown>;
    ownerNamespaceDigest: unknown;
    snapshotGeneration: unknown;
    queryDigest: unknown;
    token?: unknown;
  };
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-095";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-cursor-identity.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/extensions/directory/domain/cursor.ts", import.meta.url),
  "utf8",
);
const DECLARATION = declarationSource(
  SOURCE,
  "compileSessionDirectoryCursorIdentityV1",
);

function declarationSource(source: string, name: string): string {
  const file = ts.createSourceFile("cursor.ts", source, ts.ScriptTarget.ESNext, true);
  const declaration = file.statements.find(
    (statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === name,
  );
  if (declaration === undefined) throw new Error(`missing declaration: ${name}`);
  return source.slice(declaration.getStart(file), declaration.end);
}

const REQUIRED_IDS = Object.freeze([
  "identity-match",
  "owner-mismatch",
  "generation-mismatch",
  "query-mismatch",
  "over-bound",
  "extra-key",
]);

describe("WO-ITEM-04-012-S directory cursor identity", () => {
  it("fixture root, 012-P import, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-095");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(DECLARATION).toContain("compileSessionDirectoryCursorWindowV1");
    expect(DECLARATION).not.toContain("compileSessionDirectoryCursorLogicalV1");
    expect(DECLARATION).not.toContain("createHmac");
    expect(DECLARATION).not.toContain("createHash");
    expect(DECLARATION).not.toContain("Date.now");
    expect(DECLARATION).not.toContain("base64");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const window = compileSessionDirectoryCursorWindowV1(row.input.cursor);
    if (row.expected.status === "ok") {
      expect(window.status).toBe("ok");
    }
    if (row.id === "over-bound") {
      expect(window).toEqual({ status: "error", code: "CURSOR_INVALID" });
    }
    if (
      row.id === "owner-mismatch" ||
      row.id === "generation-mismatch" ||
      row.id === "query-mismatch"
    ) {
      expect(window.status).toBe("ok");
    }
    const result = compileSessionDirectoryCursorIdentityV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.prototype.hasOwnProperty.call(result, "value")).toBe(false);
      if (row.expected.code === "CURSOR_INVALID") {
        expect(result).not.toEqual({ status: "error", code: "SESSION_INVALID" });
      }
      if (row.id === "extra-key") {
        expect(window.status).toBe("ok");
        expect(result).not.toEqual({ status: "error", code: "CURSOR_INVALID" });
      }
      return;
    }
    expect(window.status).toBe("ok");
    if (window.status !== "ok") return;
    expect(result).toEqual({
      status: "ok",
      value: window.value,
    });
    if (result.status !== "ok") return;
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.keys(result.value)).toEqual(Object.keys(window.value));
    expect(Object.prototype.hasOwnProperty.call(result.value, "token")).toBe(false);
  });
});
