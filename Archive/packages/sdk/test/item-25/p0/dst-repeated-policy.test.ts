import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyDstRepeatedLocalTimePolicyV1 } from "../../../src/headless/core/domain/dst-repeated-policy.js";

type Expected = Readonly<{
  status: "ok" | "error";
  dstRepeatedLocalTimePolicy?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "dst-repeated-policy";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-25-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/dst-repeated-policy.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/headless/core/domain/dst-repeated-policy.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["first", "second", "both", "unknown-literal", "extra-key"]);

describe("WO-ITEM-25-001-B classifyDstRepeatedLocalTimePolicyV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-25-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("dst-repeated-policy");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyDstRepeatedLocalTimePolicyV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { dstRepeatedLocalTimePolicy: row.expected.dstRepeatedLocalTimePolicy },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["dstRepeatedLocalTimePolicy"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden missedRunPolicy/tzdb", () => {
    expect(classifyDstRepeatedLocalTimePolicyV1({})).toEqual({
      status: "error",
      code: "SCHEDULE_INVALID",
    });
    expect(classifyDstRepeatedLocalTimePolicyV1({ dstRepeatedLocalTimePolicy: "" })).toEqual({
      status: "error",
      code: "SCHEDULE_INVALID",
    });
    expect(
      classifyDstRepeatedLocalTimePolicyV1({
        dstRepeatedLocalTimePolicy: "first",
        missedRunPolicy: "skip",
      }),
    ).toEqual({ status: "error", code: "SCHEDULE_INVALID" });
    expect(
      classifyDstRepeatedLocalTimePolicyV1({
        dstRepeatedLocalTimePolicy: "both",
        tzdb: "2024a",
      }),
    ).toEqual({ status: "error", code: "SCHEDULE_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyDstRepeatedLocalTimePolicyV1");
    expect(SOURCE).toContain("dstRepeatedLocalTimePolicy");
    expect(SOURCE).toContain("SCHEDULE_INVALID");
    expect(SOURCE).not.toContain("SCHEDULE_POLICY_INVALID");
    expect(SOURCE).not.toContain("SCHEDULE_DUPLICATE_TICK");
    expect(SOURCE).not.toContain("missed-run-policy");
    expect(SOURCE).not.toContain("tool/domain/schedule");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
