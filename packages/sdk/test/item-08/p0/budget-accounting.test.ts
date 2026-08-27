import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { transitionAgentBudgetV1 } from "../../../src/agent/core/domain/budget-accounting.js";

type Remaining = Readonly<{
  iterations: number;
  inputTokens: number;
  outputTokens: number;
  wallTimeMs: number;
  costMicrounits?: number;
}>;

type Expected = Readonly<{
  status: "ok" | "error";
  accounting?: string;
  remaining?: Remaining;
  openCount?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "budget-accounting";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-010";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/budget-accounting.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/budget-accounting.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "reserve-model-turn",
  "reserve-exhausted",
  "commit-known-refund",
  "commit-unknown-full",
  "release-unused",
  "extra-key",
  "commit-missing-reservation",
]);

describe("WO-ITEM-08-006-A transitionAgentBudgetV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-010");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("budget-accounting");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = transitionAgentBudgetV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.accounting).toBe(row.expected.accounting);
    expect(result.value.ledger.remaining).toEqual(row.expected.remaining);
    expect(result.value.ledger.openReservations).toHaveLength(row.expected.openCount ?? 0);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["ledger", "accounting"]);
    expect(Object.isFrozen(result.value.ledger)).toBe(true);
    expect(Object.isFrozen(result.value.ledger.remaining)).toBe(true);
  });

  it("unknown usage with amounts is invalid", () => {
    const planted = FIXTURE.cases.find((row) => row.id === "commit-unknown-full");
    if (!planted) throw new Error("missing unknown fixture");
    const result = transitionAgentBudgetV1({
      ...planted.input,
      facts: {
        usage: {
          status: "unknown",
          iterations: 0,
          inputTokens: 0,
          outputTokens: 0,
          wallTimeMs: 0,
          costMicrounits: 0,
        },
      },
    });
    expect(result).toEqual({ status: "error", code: "BUDGET_INVALID" });
  });

  it("source stays a pure domain reducer", () => {
    expect(SOURCE).toContain("transitionAgentBudgetV1");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("budget-ledger");
    expect(SOURCE).not.toContain("ClockPort");
    expect(SOURCE).not.toContain("controlAgentRunV1");
    expect(SOURCE).not.toContain("prepareUsageCostV1");
  });
});
