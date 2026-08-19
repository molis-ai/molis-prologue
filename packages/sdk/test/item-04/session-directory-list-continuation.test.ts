import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { bindSessionDirectoryListContinuationV1 } from "../../src/session/application/session-directory-list-continuation.js";
import { compileSessionDirectoryContinuationPageV1 } from "../../src/session/domain/session-directory-continuation-page.js";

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
  fixtureId: "FX-ITEM-04-107";
  contractVersion: 1;
  query: Query;
  cursor: Cursor;
  overBoundCursor: Cursor;
  entries: readonly Record<string, unknown>[];
  equalDropEntries: readonly Record<string, unknown>[];
  dupEntries: readonly Record<string, unknown>[];
  cases: readonly { id: string }[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-list-continuation.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL(
    "../../src/session/application/session-directory-list-continuation.ts",
    import.meta.url,
  ),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "bind-ok",
  "equal-drop",
  "cursor-invalid",
  "extra-key",
  "bind-capture",
]);

function standalone(
  query: unknown,
  cursor: unknown,
  entries: readonly unknown[],
) {
  const page = compileSessionDirectoryContinuationPageV1({
    schemaVersion: 1,
    query,
    cursor,
    entries,
  });
  if (page.status !== "ok") return page;
  const seen = new Set<string>();
  for (const item of page.value.items) {
    const key = `${item.ref.kind}\0${item.ref.id}\0${item.ref.revision}`;
    if (seen.has(key)) {
      return { status: "error" as const, code: "SESSION_INVALID" as const };
    }
    seen.add(key);
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    items: page.value.items,
  });
}

describe("WO-ITEM-04-012-AE directory list continuation Application", () => {
  it("fixture root, 012-R import, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "query",
      "cursor",
      "overBoundCursor",
      "entries",
      "equalDropEntries",
      "dupEntries",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-107");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compileSessionDirectoryContinuationPageV1");
    expect(SOURCE).not.toContain("compileSessionDirectoryPageOrderV1");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("listDirectory");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("nextCursor");
    expect(SOURCE).not.toContain("hasMore");
    expect(SOURCE).not.toContain("FRAME");
  });

  it("bind-ok", () => {
    const bound = bindSessionDirectoryListContinuationV1({
      schemaVersion: 1,
      entries: FIXTURE.entries,
    });
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(Object.isFrozen(bound)).toBe(true);
    expect(Object.isFrozen(bound.value)).toBe(true);
    expect(Object.keys(bound.value)).toEqual(["listContinuation"]);
    const page = bound.value.listContinuation({
      schemaVersion: 1,
      query: FIXTURE.query,
      cursor: FIXTURE.cursor,
    });
    expect(page).toEqual(standalone(FIXTURE.query, FIXTURE.cursor, FIXTURE.entries));
    expect(page).toMatchObject({
      schemaVersion: 1,
      items: [{ ref: { id: "sess2" } }],
    });
    const emptyBound = bindSessionDirectoryListContinuationV1({
      schemaVersion: 1,
      entries: [],
    });
    expect(emptyBound.status).toBe("ok");
    if (emptyBound.status !== "ok") return;
    const emptyPage = emptyBound.value.listContinuation({
      schemaVersion: 1,
      query: FIXTURE.query,
      cursor: FIXTURE.cursor,
    });
    const emptyExpected = standalone(FIXTURE.query, FIXTURE.cursor, []);
    expect(emptyPage).toEqual(emptyExpected);
    expect(emptyPage).toEqual({ schemaVersion: 1, items: [] });
    expect(Object.isFrozen(emptyPage)).toBe(true);
    expect(Object.keys(emptyPage)).toEqual(["schemaVersion", "items"]);
    expect(Object.prototype.hasOwnProperty.call(emptyPage, "nextCursor")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(emptyPage, "hasMore")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(emptyPage, "queryDigest")).toBe(false);
  });

  it("equal-drop", () => {
    const bound = bindSessionDirectoryListContinuationV1({
      schemaVersion: 1,
      entries: FIXTURE.equalDropEntries,
    });
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const page = bound.value.listContinuation({
      schemaVersion: 1,
      query: FIXTURE.query,
      cursor: FIXTURE.cursor,
    });
    const expected = standalone(FIXTURE.query, FIXTURE.cursor, FIXTURE.equalDropEntries);
    expect(page).toEqual(expected);
    expect(page).toEqual({ schemaVersion: 1, items: [] });
    expect(expected).toEqual({ schemaVersion: 1, items: [] });
  });

  it("cursor-invalid", () => {
    const bound = bindSessionDirectoryListContinuationV1({
      schemaVersion: 1,
      entries: FIXTURE.entries,
    });
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(
      bound.value.listContinuation({
        schemaVersion: 1,
        query: FIXTURE.query,
      }),
    ).toEqual({ status: "error", code: "SESSION_INVALID" });
    expect(
      bound.value.listContinuation({
        schemaVersion: 1,
        query: FIXTURE.query,
        cursor: {},
      }),
    ).toEqual({ status: "error", code: "CURSOR_INVALID" });
    const overBound = compileSessionDirectoryContinuationPageV1({
      schemaVersion: 1,
      query: FIXTURE.query,
      cursor: FIXTURE.overBoundCursor,
      entries: FIXTURE.entries,
    });
    expect(overBound).toEqual({ status: "error", code: "CURSOR_INVALID" });
    expect(
      bound.value.listContinuation({
        schemaVersion: 1,
        query: FIXTURE.query,
        cursor: FIXTURE.overBoundCursor,
      }),
    ).toEqual(overBound);
  });

  it("extra-key", () => {
    expect(
      bindSessionDirectoryListContinuationV1({
        schemaVersion: 1,
        entries: FIXTURE.entries,
        list: [],
      }),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
  });

  it("bind-capture", () => {
    const entries: Record<string, unknown>[] = [];
    const bound = bindSessionDirectoryListContinuationV1({
      schemaVersion: 1,
      entries,
    });
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    entries.push(...FIXTURE.entries);
    const page = bound.value.listContinuation({
      schemaVersion: 1,
      query: FIXTURE.query,
      cursor: FIXTURE.cursor,
    });
    expect(page).toEqual({ schemaVersion: 1, items: [] });
    expect(page).toEqual(standalone(FIXTURE.query, FIXTURE.cursor, []));
    expect(page).not.toEqual(standalone(FIXTURE.query, FIXTURE.cursor, FIXTURE.entries));
  });

  it("dup-ref on projected items is SESSION_INVALID", () => {
    const bound = bindSessionDirectoryListContinuationV1({
      schemaVersion: 1,
      entries: FIXTURE.dupEntries,
    });
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const page = compileSessionDirectoryContinuationPageV1({
      schemaVersion: 1,
      query: FIXTURE.query,
      cursor: FIXTURE.cursor,
      entries: FIXTURE.dupEntries,
    });
    expect(page.status).toBe("ok");
    if (page.status !== "ok") return;
    expect(page.value.items).toHaveLength(2);
    expect(page.value.items[0]?.ref).toEqual(page.value.items[1]?.ref);
    expect(
      bound.value.listContinuation({
        schemaVersion: 1,
        query: FIXTURE.query,
        cursor: FIXTURE.cursor,
      }),
    ).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(standalone(FIXTURE.query, FIXTURE.cursor, FIXTURE.dupEntries)).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
  });

  it("rejects title, Date, token, accessor, and non-Object.prototype", () => {
    const legal = {
      schemaVersion: 1 as const,
      entries: [] as const,
    };
    expect(bindSessionDirectoryListContinuationV1({ ...legal, title: "no" })).toEqual({
      status: "error",
      code: "RUNTIME_OPTIONS_INVALID",
    });
    expect(bindSessionDirectoryListContinuationV1({ ...legal, Date: 1 })).toEqual({
      status: "error",
      code: "RUNTIME_OPTIONS_INVALID",
    });
    expect(bindSessionDirectoryListContinuationV1({ ...legal, token: "no" })).toEqual({
      status: "error",
      code: "RUNTIME_OPTIONS_INVALID",
    });
    expect(bindSessionDirectoryListContinuationV1(Object.create(null))).toEqual({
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
    expect(bindSessionDirectoryListContinuationV1(accessor)).toEqual({
      status: "error",
      code: "RUNTIME_OPTIONS_INVALID",
    });
    expect(
      bindSessionDirectoryListContinuationV1({
        schemaVersion: 1,
        entries: { length: 0 },
      }),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
    const bound = bindSessionDirectoryListContinuationV1(legal);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(
      bound.value.listContinuation({
        schemaVersion: 1,
        query: { schemaVersion: 1, sort: "updated_desc", limit: 10, favorite: false },
        cursor: FIXTURE.cursor,
      }),
    ).toEqual({ status: "error", code: "SESSION_FILTER_UNSUPPORTED" });
    expect(
      bound.value.listContinuation({
        schemaVersion: 1,
        query: FIXTURE.query,
        cursor: FIXTURE.cursor,
        list: [],
      }),
    ).toEqual({ status: "error", code: "SESSION_INVALID" });
  });
});
