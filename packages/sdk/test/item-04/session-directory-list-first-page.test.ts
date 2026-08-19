import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { bindSessionDirectoryListFirstPageV1 } from "../../src/session/application/session-directory-list-first-page.js";
import { compileSessionDirectoryFirstPageV1 } from "../../src/session/domain/session-directory-first-page.js";

type Query = Readonly<{
  schemaVersion: 1;
  sort: string;
  limit: number;
  favorite?: boolean;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-106";
  contractVersion: 1;
  query: Query;
  emptyQuery: Query;
  entries: readonly Record<string, unknown>[];
  dupEntries: readonly Record<string, unknown>[];
  cases: readonly { id: string }[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-list-first-page.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL(
    "../../src/session/application/session-directory-list-first-page.ts",
    import.meta.url,
  ),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "bind-ok",
  "filter-unsupported",
  "dup-ref",
  "extra-key",
  "bind-capture",
]);

function standalone(query: unknown, entries: readonly unknown[]) {
  const first = compileSessionDirectoryFirstPageV1({
    schemaVersion: 1,
    query,
    entries,
  });
  if (first.status !== "ok") return first;
  const seen = new Set<string>();
  for (const item of first.value.items) {
    const key = `${item.ref.kind}\0${item.ref.id}\0${item.ref.revision}`;
    if (seen.has(key)) {
      return { status: "error" as const, code: "SESSION_INVALID" as const };
    }
    seen.add(key);
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    items: first.value.items,
  });
}

describe("WO-ITEM-04-012-AD directory list first-page Application", () => {
  it("fixture root, 012-M/V imports, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "query",
      "emptyQuery",
      "entries",
      "dupEntries",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-106");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compileSessionDirectoryFirstPageV1");
    expect(SOURCE).not.toContain("compileSessionDirectoryPageOrderV1");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("listDirectory");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("nextCursor");
    expect(SOURCE).not.toContain("hasMore");
  });

  it("bind-ok", () => {
    const bound = bindSessionDirectoryListFirstPageV1({
      schemaVersion: 1,
      entries: FIXTURE.entries,
    });
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(Object.isFrozen(bound)).toBe(true);
    expect(Object.isFrozen(bound.value)).toBe(true);
    expect(Object.keys(bound.value)).toEqual(["listFirstPage"]);
    const page = bound.value.listFirstPage(FIXTURE.query);
    expect(page).toEqual(standalone(FIXTURE.query, FIXTURE.entries));
    expect(page).toMatchObject({
      schemaVersion: 1,
      items: [{ ref: { id: "sessC" } }, { ref: { id: "sessB" } }],
    });
    const emptyBound = bindSessionDirectoryListFirstPageV1({
      schemaVersion: 1,
      entries: [],
    });
    expect(emptyBound.status).toBe("ok");
    if (emptyBound.status !== "ok") return;
    const emptyPage = emptyBound.value.listFirstPage(FIXTURE.emptyQuery);
    const emptyExpected = standalone(FIXTURE.emptyQuery, []);
    expect(emptyPage).toEqual(emptyExpected);
    expect(emptyPage).toEqual({ schemaVersion: 1, items: [] });
    expect(Object.isFrozen(emptyPage)).toBe(true);
    expect(Object.keys(emptyPage)).toEqual(["schemaVersion", "items"]);
    expect(Object.prototype.hasOwnProperty.call(emptyPage, "nextCursor")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(emptyPage, "hasMore")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(emptyPage, "queryDigest")).toBe(false);
  });

  it("filter-unsupported", () => {
    const bound = bindSessionDirectoryListFirstPageV1({
      schemaVersion: 1,
      entries: FIXTURE.entries,
    });
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const query = {
      schemaVersion: 1 as const,
      sort: "updated_desc",
      limit: 10,
      favorite: false,
    };
    const first = compileSessionDirectoryFirstPageV1({
      schemaVersion: 1,
      query,
      entries: FIXTURE.entries,
    });
    expect(first).toEqual({ status: "error", code: "SESSION_FILTER_UNSUPPORTED" });
    expect(bound.value.listFirstPage(query)).toEqual(first);
  });

  it("dup-ref", () => {
    const bound = bindSessionDirectoryListFirstPageV1({
      schemaVersion: 1,
      entries: FIXTURE.dupEntries,
    });
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const first = compileSessionDirectoryFirstPageV1({
      schemaVersion: 1,
      query: FIXTURE.emptyQuery,
      entries: FIXTURE.dupEntries,
    });
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    expect(first.value.items).toHaveLength(2);
    expect(first.value.items[0]?.ref).toEqual(first.value.items[1]?.ref);
    expect(bound.value.listFirstPage(FIXTURE.emptyQuery)).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(standalone(FIXTURE.emptyQuery, FIXTURE.dupEntries)).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
  });

  it("extra-key", () => {
    expect(
      bindSessionDirectoryListFirstPageV1({
        schemaVersion: 1,
        entries: FIXTURE.entries,
        list: [],
      }),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
  });

  it("bind-capture", () => {
    const entries: Record<string, unknown>[] = [];
    const bound = bindSessionDirectoryListFirstPageV1({
      schemaVersion: 1,
      entries,
    });
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    entries.push(...FIXTURE.entries);
    const page = bound.value.listFirstPage(FIXTURE.emptyQuery);
    expect(page).toEqual({ schemaVersion: 1, items: [] });
    expect(page).toEqual(standalone(FIXTURE.emptyQuery, []));
    expect(page).not.toEqual(standalone(FIXTURE.emptyQuery, FIXTURE.entries));
  });

  it("rejects title, cursor, Date, token, accessor, and non-Object.prototype", () => {
    const legal = {
      schemaVersion: 1 as const,
      entries: [] as const,
    };
    expect(bindSessionDirectoryListFirstPageV1({ ...legal, title: "no" })).toEqual({
      status: "error",
      code: "RUNTIME_OPTIONS_INVALID",
    });
    expect(bindSessionDirectoryListFirstPageV1({ ...legal, cursor: "no" })).toEqual({
      status: "error",
      code: "RUNTIME_OPTIONS_INVALID",
    });
    expect(bindSessionDirectoryListFirstPageV1({ ...legal, Date: 1 })).toEqual({
      status: "error",
      code: "RUNTIME_OPTIONS_INVALID",
    });
    expect(bindSessionDirectoryListFirstPageV1({ ...legal, token: "no" })).toEqual({
      status: "error",
      code: "RUNTIME_OPTIONS_INVALID",
    });
    expect(bindSessionDirectoryListFirstPageV1(Object.create(null))).toEqual({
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
    expect(bindSessionDirectoryListFirstPageV1(accessor)).toEqual({
      status: "error",
      code: "RUNTIME_OPTIONS_INVALID",
    });
    expect(
      bindSessionDirectoryListFirstPageV1({
        schemaVersion: 1,
        entries: { length: 0 },
      }),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
  });
});
