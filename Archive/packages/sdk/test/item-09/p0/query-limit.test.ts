import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  BOARD_QUERY_LIMIT_MAX,
  BOARD_QUERY_LIMIT_MIN,
  validateBoardQueryLimitV1,
} from "../../../src/taskboard/core/domain/query-limit.js";

type Expected = Readonly<{
  status: "ok" | "error";
  limit?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "limit";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-010";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/query-limit.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/query-limit.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["limit-1", "limit-500", "limit-501", "extra-key"]);

describe("WO-ITEM-09-001-B validateBoardQueryLimitV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-010");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("limit");
    }
    expect(BOARD_QUERY_LIMIT_MIN).toBe(1);
    expect(BOARD_QUERY_LIMIT_MAX).toBe(500);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateBoardQueryLimitV1(row.input);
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

  it("rejects -0, zero, missing field, and forbidden afterCursor", () => {
    expect(validateBoardQueryLimitV1({ limit: -0 })).toEqual({
      status: "error",
      code: "LIMIT_INVALID",
    });
    expect(validateBoardQueryLimitV1({ limit: 0 })).toEqual({
      status: "error",
      code: "LIMIT_INVALID",
    });
    expect(validateBoardQueryLimitV1({})).toEqual({
      status: "error",
      code: "LIMIT_INVALID",
    });
    expect(validateBoardQueryLimitV1({ limit: 1, afterCursor: "x" })).toEqual({
      status: "error",
      code: "LIMIT_INVALID",
    });
  });

  it("source stays a pure domain validator", () => {
    expect(SOURCE).toContain("validateBoardQueryLimitV1");
    expect(SOURCE).toContain("500");
    expect(SOURCE).toContain("LIMIT_INVALID");
    expect(SOURCE).not.toContain("CURSOR_INVALID");
    expect(SOURCE).not.toContain("FAILURE_POLICY_INVALID");
    expect(SOURCE).not.toContain("BOARD_LIMIT_INVALID");
    expect(SOURCE).not.toContain("BOARD_CYCLE");
    expect(SOURCE).not.toContain("failure-policy");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
