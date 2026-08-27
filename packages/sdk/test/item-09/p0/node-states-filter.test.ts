import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateBoardNodeStatesFilterV1 } from "../../../src/taskboard/core/domain/node-states-filter.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-024";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/node-states-filter.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/node-states-filter.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-empty",
  "extra-key",
  "unknown-state",
  "duplicate-state",
  "too-many",
] as const;

describe("FX-ITEM-09-024 Board listNodes states filter Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-024");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateBoardNodeStatesFilterV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.states)).toBe(true);
    expect(result.value.states).toEqual([]);
  });

  it("array extra own key is LIMIT_INVALID", () => {
    const states = ["ready"] as unknown[];
    Object.defineProperty(states, "extra", {
      value: true,
      enumerable: true,
      configurable: true,
      writable: true,
    });
    const result = validateBoardNodeStatesFilterV1({ states });
    expect(result).toEqual({ status: "error", code: "LIMIT_INVALID" });
  });

  it("source does not persist or call 001-B / 001-D / 003-A", () => {
    expect(SOURCE).not.toContain("validateBoardQueryLimitV1");
    expect(SOURCE).not.toContain("reduceBoardDagV1");
    expect(SOURCE).not.toContain("validatePlanGraphSizeV1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
