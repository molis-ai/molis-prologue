import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyDstNonexistentLocalTimePolicyV1 } from "../../../src/headless/core/domain/dst-nonexistent-policy.js";

type Expected = Readonly<{
  status: "ok" | "error";
  dstNonexistentLocalTimePolicy?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "dst-nonexistent-policy";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-25-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/dst-nonexistent-policy.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/headless/core/domain/dst-nonexistent-policy.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["skip", "next_valid", "unknown-literal", "extra-key"]);

describe("WO-ITEM-25-001-C classifyDstNonexistentLocalTimePolicyV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-25-013");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("dst-nonexistent-policy");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyDstNonexistentLocalTimePolicyV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { dstNonexistentLocalTimePolicy: row.expected.dstNonexistentLocalTimePolicy },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["dstNonexistentLocalTimePolicy"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden repeated/cron keys", () => {
    expect(classifyDstNonexistentLocalTimePolicyV1({})).toEqual({
      status: "error",
      code: "SCHEDULE_INVALID",
    });
    expect(classifyDstNonexistentLocalTimePolicyV1({ dstNonexistentLocalTimePolicy: "" })).toEqual({
      status: "error",
      code: "SCHEDULE_INVALID",
    });
    expect(
      classifyDstNonexistentLocalTimePolicyV1({
        dstNonexistentLocalTimePolicy: "skip",
        dstRepeatedLocalTimePolicy: "first",
      }),
    ).toEqual({ status: "error", code: "SCHEDULE_INVALID" });
    expect(
      classifyDstNonexistentLocalTimePolicyV1({
        dstNonexistentLocalTimePolicy: "next_valid",
        cron: "* * * * *",
      }),
    ).toEqual({ status: "error", code: "SCHEDULE_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyDstNonexistentLocalTimePolicyV1");
    expect(SOURCE).toContain("next_valid");
    expect(SOURCE).toContain("SCHEDULE_INVALID");
    expect(SOURCE).not.toContain("SCHEDULE_POLICY_INVALID");
    expect(SOURCE).not.toContain("SCHEDULE_DUPLICATE_TICK");
    expect(SOURCE).not.toContain("missed-run-policy");
    expect(SOURCE).not.toContain("dst-repeated-policy");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
