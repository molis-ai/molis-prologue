import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { queryCharacterCatalogSourceV1 } from "../../../src/character/core/domain/catalog-source.js";

type Expected = Readonly<{
  status: "ok" | "error";
  command?: "list" | "resolve";
  count?: number;
  id?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-028";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/catalog-source.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/domain/catalog-source.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-list",
  "legal-resolve",
  "unassembled",
  "extra-key",
  "latest-id",
  "missing-entry",
  "extra-callback",
] as const;
const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const GUIDE = Object.freeze({
  ref: Object.freeze({ kind: "character-catalog-entry", id: "guide.1", revision: 1 }),
  semanticVersion: "1.0.0",
  safeMetadata: Object.freeze({ name: "Guide" }),
  contentDigest: DIGEST,
  provenance: "prologue-house",
  licenseId: "Apache-2.0",
});

describe("FX-ITEM-18-028 catalog source list/resolve", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-028");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = queryCharacterCatalogSourceV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(result.command).toBe(row.expected.command);
    expect(result.assembled).toBe(true);
    if (result.command === "list") {
      expect(result.items).toHaveLength(row.expected.count ?? 0);
      expect("nextCursor" in result).toBe(false);
      expect(Object.isFrozen(result.items)).toBe(true);
      return;
    }
    expect(result.entry.ref.id).toBe(row.expected.id);
    expect(Object.isFrozen(result.entry)).toBe(true);
  });

  it("resolve without draft is legal", () => {
    const result = queryCharacterCatalogSourceV1({
      catalog: { assembled: true, entries: [GUIDE] },
      command: "resolve",
      resolve: { ref: GUIDE.ref },
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok" || result.command !== "resolve") {
      throw new Error("expected resolve ok");
    }
    expect(result.entry.draft).toBeUndefined();
    expect(result.entry.contentDigest).toBe(DIGEST);
  });

  it("legal-list draft arrays are recursively frozen", () => {
    const row = FIXTURE.cases.find((item) => item.id === "legal-list");
    if (!row) throw new Error("missing legal-list");
    const result = queryCharacterCatalogSourceV1(row.input);
    expect(result.status).toBe("ok");
    if (result.status !== "ok" || result.command !== "list") {
      throw new Error("expected list ok");
    }
    const draft = result.items[0]?.draft;
    expect(draft).toBeDefined();
    expect(Object.isFrozen(draft)).toBe(true);
    expect(Object.isFrozen(draft?.skillRefs)).toBe(true);
    expect(Object.isFrozen(draft?.toolRefs)).toBe(true);
    expect(Object.isFrozen(draft?.mcpServerRefs)).toBe(true);
  });

  it("unassembled legal list is CHARACTER_CATALOG_UNAVAILABLE", () => {
    const result = queryCharacterCatalogSourceV1({
      catalog: { assembled: false },
      command: "list",
      list: { limit: 10 },
    });
    expect(result).toEqual({ status: "error", code: "CHARACTER_CATALOG_UNAVAILABLE" });
  });

  it("duplicate catalog refs are CHARACTER_CATALOG_ENTRY_INVALID", () => {
    const result = queryCharacterCatalogSourceV1({
      catalog: { assembled: true, entries: [GUIDE, GUIDE] },
      command: "list",
      list: { limit: 10 },
    });
    expect(result).toEqual({ status: "error", code: "CHARACTER_CATALOG_ENTRY_INVALID" });
  });

  it("list limit 201 is CHARACTER_INPUT_INVALID via 001-A", () => {
    const result = queryCharacterCatalogSourceV1({
      catalog: { assembled: true, entries: [GUIDE] },
      command: "list",
      list: { limit: 201 },
    });
    expect(result).toEqual({ status: "error", code: "CHARACTER_INPUT_INVALID" });
  });

  it("list first page omits leftover items and nextCursor", () => {
    const second = Object.freeze({
      ...GUIDE,
      ref: Object.freeze({ kind: "character-catalog-entry", id: "guide.2", revision: 1 }),
      safeMetadata: Object.freeze({ name: "Guide" }),
    });
    const result = queryCharacterCatalogSourceV1({
      catalog: { assembled: true, entries: [GUIDE, second] },
      command: "list",
      list: { limit: 1 },
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok" || result.command !== "list") {
      throw new Error("expected list ok");
    }
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.ref.id).toBe("guide.1");
    expect("nextCursor" in result).toBe(false);
  });

  it("source calls 001-A and does not wrap 008-A or invent digest", () => {
    expect(SOURCE).toContain("validateCharacterListLimitV1");
    expect(SOURCE).not.toContain("intersectAndPrepareCharacterCatalogInstallV1");
    expect(SOURCE).not.toContain("intersectAndPrepareCharacterWriteV1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("readFile");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("from \"../../memory");
    expect(SOURCE).not.toContain("from \"../../skill");
  });
});
