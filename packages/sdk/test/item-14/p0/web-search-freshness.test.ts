import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyWebSearchFreshnessV1 } from "../../../src/tool/core/domain/web-search-freshness.js";

type Expected = Readonly<{
  status: "ok" | "error";
  freshness?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "freshness";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-14-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-14/web-search-freshness.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/tool/core/domain/web-search-freshness.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "day",
  "week",
  "month",
  "year",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-14-008-A classifyWebSearchFreshnessV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("freshness");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyWebSearchFreshnessV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { freshness: row.expected.freshness },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["freshness"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden includeDomains", () => {
    expect(classifyWebSearchFreshnessV1({})).toEqual({
      status: "error",
      code: "TOOL_INPUT_INVALID",
    });
    expect(classifyWebSearchFreshnessV1({ freshness: "" })).toEqual({
      status: "error",
      code: "TOOL_INPUT_INVALID",
    });
    expect(
      classifyWebSearchFreshnessV1({
        freshness: "day",
        includeDomains: ["example.test"],
      }),
    ).toEqual({ status: "error", code: "TOOL_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyWebSearchFreshnessV1");
    expect(SOURCE).toContain("day");
    expect(SOURCE).toContain("week");
    expect(SOURCE).toContain("month");
    expect(SOURCE).toContain("year");
    expect(SOURCE).toContain("TOOL_INPUT_INVALID");
    expect(SOURCE).not.toContain("WEB_SEARCH_FRESHNESS_INVALID");
    expect(SOURCE).not.toContain("WEB_SEARCH_RESULT_INVALID");
    expect(SOURCE).not.toContain("sibling-cancel");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
