import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  MEMORY_TAGS_MAX_COUNT,
  MEMORY_TAG_MAX_UTF8,
  validateMemoryTagsV1,
} from "../../../src/memory/core/domain/tags.js";

type Expected = Readonly<{
  status: "ok" | "error";
  count?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "tags";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-009";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-19/tags.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(new URL("../../../src/memory/core/domain/tags.ts", import.meta.url), "utf8");

const REQUIRED_IDS = Object.freeze([
  "empty-tags",
  "count-64",
  "count-65",
  "item-128",
  "extra-key",
]);

describe("WO-ITEM-19-001-A validateMemoryTagsV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-009");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("tags");
    }
    expect(MEMORY_TAGS_MAX_COUNT).toBe(64);
    expect(MEMORY_TAG_MAX_UTF8).toBe(128);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateMemoryTagsV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.tags).toHaveLength(row.expected.count ?? 0);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["tags"]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.tags)).toBe(true);
  });

  it("rejects NUL, 129-byte item, holey array, and forbidden content", () => {
    expect(validateMemoryTagsV1({ tags: ["ok\0no"] })).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(validateMemoryTagsV1({ tags: ["a".repeat(129)] })).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    const holey: unknown[] = [];
    holey[1] = "x";
    expect(validateMemoryTagsV1({ tags: holey })).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(validateMemoryTagsV1({ tags: [], content: "x" })).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
  });

  it("source stays a pure domain validator", () => {
    expect(SOURCE).toContain("validateMemoryTagsV1");
    expect(SOURCE).toContain("64");
    expect(SOURCE).toContain("128");
    expect(SOURCE).toContain("MEMORY_INVALID_INPUT");
    expect(SOURCE).not.toContain("MEMORY_CONTENT_TOO_LARGE");
    expect(SOURCE).not.toContain("MEMORY_TAGS_INVALID");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
