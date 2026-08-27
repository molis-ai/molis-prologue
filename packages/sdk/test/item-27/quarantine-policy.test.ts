import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyAppDataQuarantinePolicyV1 } from "../../src/app-data/core/domain/quarantine-policy.js";

type Expected = Readonly<{
  status: "ok" | "error";
  quarantinePolicy?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "quarantine-policy";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-27-034";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("./fixtures/quarantine-policy.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/app-data/core/domain/quarantine-policy.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "allow_healthy_records",
  "fail_collection",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-27-001-B classifyAppDataQuarantinePolicyV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-27-034");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("quarantine-policy");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyAppDataQuarantinePolicyV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { quarantinePolicy: row.expected.quarantinePolicy },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["quarantinePolicy"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, hyphen literal, and forbidden schema extra-key", () => {
    expect(classifyAppDataQuarantinePolicyV1({})).toEqual({
      status: "error",
      code: "APP_DATA_COLLECTION_INVALID",
    });
    expect(classifyAppDataQuarantinePolicyV1({ quarantinePolicy: "" })).toEqual({
      status: "error",
      code: "APP_DATA_COLLECTION_INVALID",
    });
    expect(
      classifyAppDataQuarantinePolicyV1({ quarantinePolicy: "allow-healthy-records" }),
    ).toEqual({
      status: "error",
      code: "APP_DATA_COLLECTION_INVALID",
    });
    expect(
      classifyAppDataQuarantinePolicyV1({
        quarantinePolicy: "allow_healthy_records",
        schema: {},
      }),
    ).toEqual({ status: "error", code: "APP_DATA_COLLECTION_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyAppDataQuarantinePolicyV1");
    expect(SOURCE).toContain("allow_healthy_records");
    expect(SOURCE).toContain("fail_collection");
    expect(SOURCE).toContain("APP_DATA_COLLECTION_INVALID");
    expect(SOURCE).not.toContain("APP_DATA_QUARANTINE_INVALID");
    expect(SOURCE).not.toContain("data-class");
    expect(SOURCE).not.toContain("collection.ts");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
