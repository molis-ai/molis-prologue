import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CONTEXT_SOURCE_SEARCH_LIMIT_MAX,
  CONTEXT_SOURCE_SEARCH_LIMIT_MIN,
  validateContextSourceSearchLimitV1,
} from "../../../src/context-source/domain/search-limit.js";

type Expected = Readonly<{
  status: "ok" | "error";
  limit?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "search-limit";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-32-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/search-limit.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/context-source/domain/search-limit.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["limit-1", "limit-200", "limit-201", "extra-key"]);

describe("WO-ITEM-32-001-E validateContextSourceSearchLimitV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-32-015");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("search-limit");
    }
    expect(CONTEXT_SOURCE_SEARCH_LIMIT_MIN).toBe(1);
    expect(CONTEXT_SOURCE_SEARCH_LIMIT_MAX).toBe(200);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateContextSourceSearchLimitV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { limit: row.expected.limit },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["limit"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects -0, zero, missing field, and forbidden hash", () => {
    expect(validateContextSourceSearchLimitV1({ limit: -0 })).toEqual({
      status: "error",
      code: "SOURCE_INPUT_DENIED",
    });
    expect(validateContextSourceSearchLimitV1({ limit: 0 })).toEqual({
      status: "error",
      code: "SOURCE_INPUT_DENIED",
    });
    expect(validateContextSourceSearchLimitV1({})).toEqual({
      status: "error",
      code: "SOURCE_INPUT_DENIED",
    });
    expect(
      validateContextSourceSearchLimitV1({
        limit: 1,
        hash: "canonical",
      }),
    ).toEqual({ status: "error", code: "SOURCE_INPUT_DENIED" });
  });

  it("source stays a pure domain validator", () => {
    expect(SOURCE).toContain("validateContextSourceSearchLimitV1");
    expect(SOURCE).toContain("200");
    expect(SOURCE).toContain("SOURCE_INPUT_DENIED");
    expect(SOURCE).not.toContain("SOURCE_LIMIT_INVALID");
    expect(SOURCE).not.toContain("SOURCE_CURSOR_INVALID");
    expect(SOURCE).not.toContain("redirect-limit");
    expect(SOURCE).not.toContain("max-files");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
