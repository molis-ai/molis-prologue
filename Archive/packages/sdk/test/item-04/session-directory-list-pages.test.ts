import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { bindSessionDirectoryListContinuationV1 } from "../../src/session/extensions/directory/application/pages.js";
import { bindSessionDirectoryListFirstPageV1 } from "../../src/session/extensions/directory/application/pages.js";
import { bindSessionDirectoryListPagesV1 } from "../../src/session/extensions/directory/application/pages.js";

type Query = Readonly<{
  schemaVersion: 1;
  sort: string;
  limit: number;
  favorite?: boolean;
}>;

type Cursor = Readonly<{
  schemaVersion: 1;
  ownerNamespaceDigest: string;
  queryDigest: string;
  sort: string;
  snapshotGeneration: number;
  snapshotUpperBoundAtMs: number;
  lastPrimaryAtMs: number;
  lastSessionId: string;
  lastRevision: number;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-108";
  contractVersion: 1;
  query: Query;
  continuationQuery: Query;
  cursor: Cursor;
  firstPageEntries: readonly Record<string, unknown>[];
  continuationEntries: readonly Record<string, unknown>[];
  cases: readonly { id: string }[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-list-pages.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL(
    "../../src/session/extensions/directory/application/pages.ts",
    import.meta.url,
  ),
  "utf8",
);
const DECLARATION = declarationSource(SOURCE, "bindSessionDirectoryListPagesV1");

function declarationSource(source: string, name: string): string {
  const file = ts.createSourceFile("pages.ts", source, ts.ScriptTarget.ESNext, true);
  const declaration = file.statements.find(
    (statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === name,
  );
  if (declaration === undefined) throw new Error(`missing declaration: ${name}`);
  return source.slice(declaration.getStart(file), declaration.end);
}

const REQUIRED_IDS = Object.freeze([
  "bind-ok",
  "filter-unsupported",
  "cursor-invalid",
  "extra-key",
  "bind-capture",
]);

function continuationCall(query: unknown, cursor: unknown) {
  return {
    schemaVersion: 1 as const,
    query,
    cursor,
  };
}

describe("WO-ITEM-04-012-AF directory list pages kit", () => {
  it("fixture root, 012-AD/AE imports, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "query",
      "continuationQuery",
      "cursor",
      "firstPageEntries",
      "continuationEntries",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-108");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(DECLARATION).toContain("bindSessionDirectoryListFirstPageV1");
    expect(DECLARATION).toContain("bindSessionDirectoryListContinuationV1");
    expect(DECLARATION).not.toContain("compileSessionDirectoryFirstPageV1");
    expect(DECLARATION).not.toContain("compileSessionDirectoryContinuationPageV1");
    expect(DECLARATION).not.toContain("HMAC");
    expect(DECLARATION).not.toContain("listDirectory");
    expect(DECLARATION).not.toContain("AtomicStore");
    expect(DECLARATION).not.toContain("createHmac");
    expect(DECLARATION).not.toContain("Date.now");
    expect(DECLARATION).not.toContain("nextCursor");
    expect(DECLARATION).not.toContain(".slice");
    expect(DECLARATION).not.toContain("captureEntries");
  });

  it("bind-ok", () => {
    const firstKit = bindSessionDirectoryListPagesV1({
      schemaVersion: 1,
      entries: FIXTURE.firstPageEntries,
    });
    const firstOnly = bindSessionDirectoryListFirstPageV1({
      schemaVersion: 1,
      entries: FIXTURE.firstPageEntries,
    });
    expect(firstKit.status).toBe("ok");
    expect(firstOnly.status).toBe("ok");
    if (firstKit.status !== "ok" || firstOnly.status !== "ok") return;
    expect(Object.isFrozen(firstKit)).toBe(true);
    expect(Object.isFrozen(firstKit.value)).toBe(true);
    expect(Object.keys(firstKit.value)).toEqual(["listFirstPage", "listContinuation"]);
    const firstPage = firstKit.value.listFirstPage(FIXTURE.query);
    expect(firstPage).toEqual(firstOnly.value.listFirstPage(FIXTURE.query));
    expect(firstPage).toMatchObject({
      schemaVersion: 1,
      items: [{ ref: { id: "sessC" } }, { ref: { id: "sessB" } }],
    });
    expect(Object.prototype.hasOwnProperty.call(firstPage, "nextCursor")).toBe(false);

    const continuationKit = bindSessionDirectoryListPagesV1({
      schemaVersion: 1,
      entries: FIXTURE.continuationEntries,
    });
    const continuationOnly = bindSessionDirectoryListContinuationV1({
      schemaVersion: 1,
      entries: FIXTURE.continuationEntries,
    });
    expect(continuationKit.status).toBe("ok");
    expect(continuationOnly.status).toBe("ok");
    if (continuationKit.status !== "ok" || continuationOnly.status !== "ok") return;
    const continuationCallInput = continuationCall(
      FIXTURE.continuationQuery,
      FIXTURE.cursor,
    );
    const continuationPage = continuationKit.value.listContinuation(continuationCallInput);
    expect(continuationPage).toEqual(
      continuationOnly.value.listContinuation(continuationCallInput),
    );
    expect(continuationPage).toMatchObject({
      schemaVersion: 1,
      items: [{ ref: { id: "sess2" } }],
    });
    expect(Object.prototype.hasOwnProperty.call(continuationPage, "nextCursor")).toBe(
      false,
    );
    expect(Object.prototype.hasOwnProperty.call(continuationPage, "hasMore")).toBe(false);
  });

  it("filter-unsupported", () => {
    const bound = bindSessionDirectoryListPagesV1({
      schemaVersion: 1,
      entries: FIXTURE.firstPageEntries,
    });
    const firstOnly = bindSessionDirectoryListFirstPageV1({
      schemaVersion: 1,
      entries: FIXTURE.firstPageEntries,
    });
    expect(bound.status).toBe("ok");
    expect(firstOnly.status).toBe("ok");
    if (bound.status !== "ok" || firstOnly.status !== "ok") return;
    const query = {
      schemaVersion: 1 as const,
      sort: "updated_desc",
      limit: 10,
      favorite: false,
    };
    const expected = firstOnly.value.listFirstPage(query);
    expect(expected).toEqual({ status: "error", code: "SESSION_FILTER_UNSUPPORTED" });
    expect(bound.value.listFirstPage(query)).toEqual(expected);
    expect(
      bound.value.listContinuation(continuationCall(query, FIXTURE.cursor)),
    ).toEqual({ status: "error", code: "SESSION_FILTER_UNSUPPORTED" });
  });

  it("cursor-invalid", () => {
    const bound = bindSessionDirectoryListPagesV1({
      schemaVersion: 1,
      entries: FIXTURE.continuationEntries,
    });
    const continuationOnly = bindSessionDirectoryListContinuationV1({
      schemaVersion: 1,
      entries: FIXTURE.continuationEntries,
    });
    expect(bound.status).toBe("ok");
    expect(continuationOnly.status).toBe("ok");
    if (bound.status !== "ok" || continuationOnly.status !== "ok") return;
    const missingCursor = {
      schemaVersion: 1 as const,
      query: FIXTURE.continuationQuery,
    };
    expect(bound.value.listContinuation(missingCursor)).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(continuationOnly.value.listContinuation(missingCursor)).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
  });

  it("extra-key", () => {
    expect(
      bindSessionDirectoryListPagesV1({
        schemaVersion: 1,
        entries: FIXTURE.firstPageEntries,
        list: [],
      }),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
  });

  it("bind-capture", () => {
    const entries: Record<string, unknown>[] = [];
    const bound = bindSessionDirectoryListPagesV1({
      schemaVersion: 1,
      entries,
    });
    const firstOnly = bindSessionDirectoryListFirstPageV1({
      schemaVersion: 1,
      entries: [],
    });
    const continuationOnly = bindSessionDirectoryListContinuationV1({
      schemaVersion: 1,
      entries: [],
    });
    expect(bound.status).toBe("ok");
    expect(firstOnly.status).toBe("ok");
    expect(continuationOnly.status).toBe("ok");
    if (
      bound.status !== "ok" ||
      firstOnly.status !== "ok" ||
      continuationOnly.status !== "ok"
    ) {
      return;
    }
    entries.push(...FIXTURE.firstPageEntries, ...FIXTURE.continuationEntries);
    const firstPage = bound.value.listFirstPage(FIXTURE.query);
    expect(firstPage).toEqual({ schemaVersion: 1, items: [] });
    expect(firstPage).toEqual(firstOnly.value.listFirstPage(FIXTURE.query));
    const mutatedFirst = bindSessionDirectoryListFirstPageV1({
      schemaVersion: 1,
      entries,
    });
    expect(mutatedFirst.status).toBe("ok");
    if (mutatedFirst.status !== "ok") return;
    expect(firstPage).not.toEqual(mutatedFirst.value.listFirstPage(FIXTURE.query));
    const continuationPage = bound.value.listContinuation(
      continuationCall(FIXTURE.continuationQuery, FIXTURE.cursor),
    );
    expect(continuationPage).toEqual({ schemaVersion: 1, items: [] });
    expect(continuationPage).toEqual(
      continuationOnly.value.listContinuation(
        continuationCall(FIXTURE.continuationQuery, FIXTURE.cursor),
      ),
    );
  });

  it("rejects title, Date, token, accessor, and non-Object.prototype", () => {
    const legal = {
      schemaVersion: 1 as const,
      entries: [] as const,
    };
    expect(bindSessionDirectoryListPagesV1({ ...legal, title: "no" })).toEqual({
      status: "error",
      code: "RUNTIME_OPTIONS_INVALID",
    });
    expect(bindSessionDirectoryListPagesV1({ ...legal, Date: 1 })).toEqual({
      status: "error",
      code: "RUNTIME_OPTIONS_INVALID",
    });
    expect(bindSessionDirectoryListPagesV1({ ...legal, token: "no" })).toEqual({
      status: "error",
      code: "RUNTIME_OPTIONS_INVALID",
    });
    expect(bindSessionDirectoryListPagesV1(Object.create(null))).toEqual({
      status: "error",
      code: "RUNTIME_OPTIONS_INVALID",
    });
    const accessor = {};
    Object.defineProperty(accessor, "schemaVersion", {
      get: () => 1,
      enumerable: true,
    });
    Object.defineProperty(accessor, "entries", {
      value: [],
      enumerable: true,
    });
    expect(bindSessionDirectoryListPagesV1(accessor)).toEqual({
      status: "error",
      code: "RUNTIME_OPTIONS_INVALID",
    });
    expect(
      bindSessionDirectoryListPagesV1({
        schemaVersion: 1,
        entries: { length: 0 },
      }),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
    expect(bindSessionDirectoryListPagesV1({ schemaVersion: 2, entries: [] })).toEqual({
      status: "error",
      code: "RUNTIME_OPTIONS_INVALID",
    });
  });
});
