import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyContractDirectionV1 } from "../../src/function/core/domain/contract-direction.js";

type Expected = Readonly<{
  status: "ok" | "error";
  direction?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "contract-direction";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-019";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/contract-direction.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/contract-direction.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["input", "output", "unknown-literal", "extra-key"]);

describe("WO-ITEM-05-001-B classifyContractDirectionV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-019");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("contract-direction");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyContractDirectionV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { direction: row.expected.direction },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["direction"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, both/in literals, and forbidden fingerprint extra-key", () => {
    expect(classifyContractDirectionV1({})).toEqual({
      status: "error",
      code: "CONTRACT_DIRECTION_INVALID",
    });
    expect(classifyContractDirectionV1({ direction: "" })).toEqual({
      status: "error",
      code: "CONTRACT_DIRECTION_INVALID",
    });
    expect(classifyContractDirectionV1({ direction: "both" })).toEqual({
      status: "error",
      code: "CONTRACT_DIRECTION_INVALID",
    });
    expect(classifyContractDirectionV1({ direction: "in" })).toEqual({
      status: "error",
      code: "CONTRACT_DIRECTION_INVALID",
    });
    expect(
      classifyContractDirectionV1({
        direction: "output",
        fingerprint: "sha256:00",
      }),
    ).toEqual({ status: "error", code: "CONTRACT_DIRECTION_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyContractDirectionV1");
    expect(SOURCE).toContain("input");
    expect(SOURCE).toContain("output");
    expect(SOURCE).toContain("CONTRACT_DIRECTION_INVALID");
    expect(SOURCE).not.toContain("CONTRACT_DIRECTION_UNKNOWN");
    expect(SOURCE).not.toContain("contract.ts");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
