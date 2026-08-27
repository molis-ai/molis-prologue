import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyMemoryExportIncludeContentV1 } from "../../../src/memory/core/domain/export-include-content.js";

type Expected = Readonly<{
  status: "ok" | "error";
  includeContent?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "includeContent";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-017";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-19/export-include-content.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/memory/core/domain/export-include-content.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["none", "authorized", "unknown-literal", "extra-key"]);

describe("WO-ITEM-19-001-I classifyMemoryExportIncludeContentV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-017");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("includeContent");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyMemoryExportIncludeContentV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { includeContent: row.expected.includeContent },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["includeContent"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden scope extra-key", () => {
    expect(classifyMemoryExportIncludeContentV1({})).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(classifyMemoryExportIncludeContentV1({ includeContent: "" })).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(
      classifyMemoryExportIncludeContentV1({
        includeContent: "none",
        scope: "session",
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyMemoryExportIncludeContentV1");
    expect(SOURCE).toContain("none");
    expect(SOURCE).toContain("authorized");
    expect(SOURCE).toContain("MEMORY_INVALID_INPUT");
    expect(SOURCE).not.toContain("MEMORY_INCLUDE_CONTENT_INVALID");
    expect(SOURCE).not.toContain("MEMORY_SCOPE_DENIED");
    expect(SOURCE).not.toContain("MEMORY_CONTENT_TOO_LARGE");
    expect(SOURCE).not.toContain("export-redaction-profile");
    expect(SOURCE).not.toContain("relation-kind");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
