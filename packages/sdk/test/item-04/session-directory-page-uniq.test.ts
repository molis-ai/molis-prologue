import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileSessionDirectoryEntryV1 } from "../../src/session/domain/session-directory-entry.js";
import { compileSessionDirectoryPageUniqV1 } from "../../src/session/domain/session-directory-page-uniq.js";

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
    entries: readonly Record<string, unknown>[];
    token?: unknown;
  };
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-097";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-page-uniq.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/session-directory-page-uniq.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "uniq-keep",
  "same-ref",
  "same-id-diff-revision",
  "empty",
  "bad-entry",
  "extra-key",
]);

describe("WO-ITEM-04-012-U directory page ref uniq", () => {
  it("fixture root, 012-L import, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-097");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compileSessionDirectoryEntryV1");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("nextCursor");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const compiledEntries = row.input.entries.map((entry) =>
      compileSessionDirectoryEntryV1(entry),
    );
    if (row.expected.status === "ok") {
      for (const compiled of compiledEntries) {
        expect(compiled.status).toBe("ok");
      }
    }
    const result = compileSessionDirectoryPageUniqV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.prototype.hasOwnProperty.call(result, "value")).toBe(false);
      if (row.id === "bad-entry") expect(compiledEntries[0]?.status).toBe("error");
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.items)).toBe(true);
    expect(Object.keys(result.value)).toEqual(["schemaVersion", "items"]);
    expect(Object.prototype.hasOwnProperty.call(result.value, "nextCursor")).toBe(false);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.items.map((item) => item.ref)).toEqual(row.expected.refs);
    expect(result.value.items).toEqual(
      compiledEntries.flatMap((compiled) =>
        compiled.status === "ok" ? [compiled.value] : [],
      ),
    );
  });

  it("rejects title, cursor, Date, non-Object.prototype, and non-Array.prototype", () => {
    const legal = {
      schemaVersion: 1 as const,
      entries: [] as const,
    };
    expect(compileSessionDirectoryPageUniqV1({ ...legal, title: "no" })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(compileSessionDirectoryPageUniqV1({ ...legal, cursor: "no" })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(compileSessionDirectoryPageUniqV1({ ...legal, Date: 1 })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(compileSessionDirectoryPageUniqV1(Object.create(null))).toEqual({
      status: "error",
      code: "SESSION_INVALID",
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
    expect(compileSessionDirectoryPageUniqV1(accessor)).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    class EntryList extends Array {}
    expect(
      compileSessionDirectoryPageUniqV1({
        schemaVersion: 1,
        entries: new EntryList(),
      }),
    ).toEqual({ status: "error", code: "SESSION_INVALID" });
  });
});
