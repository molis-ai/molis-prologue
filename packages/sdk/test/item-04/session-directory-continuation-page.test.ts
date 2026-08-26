import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { compileSessionDirectoryContinuationPageV1 } from "../../src/session/extensions/directory/domain/page.js";
import { compileSessionDirectoryCursorBindV1 } from "../../src/session/extensions/directory/domain/cursor.js";
import { compileSessionDirectoryCursorWindowV1 } from "../../src/session/extensions/directory/domain/cursor.js";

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
    cursor: Record<string, unknown>;
    entries: readonly Record<string, unknown>[];
  };
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-094";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-continuation-page.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/extensions/directory/domain/page.ts", import.meta.url),
  "utf8",
);
const DECLARATION = declarationSource(
  SOURCE,
  "compileSessionDirectoryContinuationPageV1",
);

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
  "after-keep",
  "equal-drop",
  "limit-cut",
  "sort-mismatch",
  "over-bound",
  "favorite-false",
]);

const LEGAL_CURSOR = Object.freeze({
  schemaVersion: 1 as const,
  ownerNamespaceDigest:
    "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  queryDigest: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  sort: "updated_desc",
  snapshotGeneration: 1,
  snapshotUpperBoundAtMs: 1000,
  lastPrimaryAtMs: 500,
  lastSessionId: "sess1",
  lastRevision: 2,
});

describe("WO-ITEM-04-012-R directory continuation page", () => {
  it("fixture root, 012-N/P/Q/L/H imports, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-094");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(DECLARATION).toContain("compileSessionDirectoryCursorBindV1");
    expect(DECLARATION).toContain("compileSessionDirectoryCursorWindowV1");
    expect(DECLARATION).toContain("classifySessionDirectoryAfterCursorV1");
    expect(DECLARATION).toContain("compileSessionDirectoryEntryV1");
    expect(DECLARATION).toContain("compileSessionDirectorySortPrimaryV1");
    expect(DECLARATION).not.toContain("compileSessionDirectoryFirstPageV1");
    expect(DECLARATION).not.toContain("createHmac");
    expect(DECLARATION).not.toContain("createHash");
    expect(DECLARATION).not.toContain("Date.now");
    expect(DECLARATION).not.toContain("nextCursor");
    expect(DECLARATION).not.toContain("base64");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const bindGate = compileSessionDirectoryCursorBindV1({
      schemaVersion: 1,
      query: row.input.query,
      cursor: row.input.cursor,
    });
    const windowGate = compileSessionDirectoryCursorWindowV1(row.input.cursor);
    if (row.expected.status === "ok") {
      expect(bindGate.status).toBe("ok");
      expect(windowGate.status).toBe("ok");
    }
    if (row.id === "over-bound") {
      expect(bindGate.status).toBe("ok");
      expect(windowGate).toEqual({ status: "error", code: "CURSOR_INVALID" });
    }
    if (row.id === "sort-mismatch") {
      expect(bindGate).toEqual({ status: "error", code: "CURSOR_INVALID" });
    }
    if (row.id === "favorite-false") {
      expect(bindGate).toEqual({ status: "error", code: "SESSION_FILTER_UNSUPPORTED" });
    }
    const result = compileSessionDirectoryContinuationPageV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.prototype.hasOwnProperty.call(result, "value")).toBe(false);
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

  it("maps extra-key token to SESSION_INVALID before bind", () => {
    expect(
      compileSessionDirectoryContinuationPageV1({
        schemaVersion: 1,
        query: { schemaVersion: 1, sort: "updated_desc", limit: 10 },
        cursor: LEGAL_CURSOR,
        entries: [],
        token: "no",
      }),
    ).toEqual({ status: "error", code: "SESSION_INVALID" });
  });
});
