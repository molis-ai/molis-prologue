import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CHARACTER_LIST_LIMIT_MAX,
  CHARACTER_LIST_LIMIT_MIN,
  validateCharacterListLimitV1,
} from "../../../src/character/core/domain/list-limit.js";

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
  fixtureId: "FX-ITEM-18-009";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/list-limit.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/domain/list-limit.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["limit-1", "limit-200", "limit-201", "extra-key"]);

describe("WO-ITEM-18-001-A validateCharacterListLimitV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-009");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("limit");
    }
    expect(CHARACTER_LIST_LIMIT_MIN).toBe(1);
    expect(CHARACTER_LIST_LIMIT_MAX).toBe(200);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateCharacterListLimitV1(row.input);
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

  it("rejects -0, zero, missing field, and forbidden draft", () => {
    expect(validateCharacterListLimitV1({ limit: -0 })).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(validateCharacterListLimitV1({ limit: 0 })).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(validateCharacterListLimitV1({})).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(validateCharacterListLimitV1({ limit: 1, draft: {} })).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
  });

  it("source stays a pure domain validator", () => {
    expect(SOURCE).toContain("validateCharacterListLimitV1");
    expect(SOURCE).toContain("200");
    expect(SOURCE).toContain("CHARACTER_INPUT_INVALID");
    expect(SOURCE).not.toContain("CHARACTER_LIMIT_INVALID");
    expect(SOURCE).not.toContain("CHARACTER_NOT_FOUND");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
