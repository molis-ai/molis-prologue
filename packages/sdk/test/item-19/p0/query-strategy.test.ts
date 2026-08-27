import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyMemoryQueryStrategyV1 } from "../../../src/memory/core/domain/query-strategy.js";

type Expected = Readonly<{
  status: "ok" | "error";
  strategy?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "strategy";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-011";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-19/query-strategy.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/memory/core/domain/query-strategy.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "keyword",
  "full_text",
  "vector",
  "auto",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-19-001-C classifyMemoryQueryStrategyV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-011");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("strategy");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyMemoryQueryStrategyV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { strategy: row.expected.strategy },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["strategy"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden effectiveStrategy/cursor", () => {
    expect(classifyMemoryQueryStrategyV1({})).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(classifyMemoryQueryStrategyV1({ strategy: "" })).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(
      classifyMemoryQueryStrategyV1({
        strategy: "auto",
        effectiveStrategy: "keyword",
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
    expect(
      classifyMemoryQueryStrategyV1({
        strategy: "keyword",
        cursor: "after-1",
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyMemoryQueryStrategyV1");
    expect(SOURCE).toContain("full_text");
    expect(SOURCE).toContain("MEMORY_INVALID_INPUT");
    expect(SOURCE).not.toContain("MEMORY_STRATEGY_INVALID");
    expect(SOURCE).not.toContain("IDEMPOTENCY_CONFLICT");
    expect(SOURCE).not.toContain("query-limit");
    expect(SOURCE).not.toContain("tags");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
