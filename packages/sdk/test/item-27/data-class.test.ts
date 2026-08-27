import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyAppDataClassV1 } from "../../src/app-data/core/domain/data-class.js";

type Expected = Readonly<{
  status: "ok" | "error";
  dataClass?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "data-class";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-27-033";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("./fixtures/data-class.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/app-data/core/domain/data-class.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "metadata",
  "secure_content",
  "mixed",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-27-001-A classifyAppDataClassV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-27-033");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("data-class");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyAppDataClassV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { dataClass: row.expected.dataClass },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["dataClass"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, hyphen literal, and forbidden schema extra-key", () => {
    expect(classifyAppDataClassV1({})).toEqual({
      status: "error",
      code: "APP_DATA_COLLECTION_INVALID",
    });
    expect(classifyAppDataClassV1({ dataClass: "" })).toEqual({
      status: "error",
      code: "APP_DATA_COLLECTION_INVALID",
    });
    expect(classifyAppDataClassV1({ dataClass: "metadata-secure" })).toEqual({
      status: "error",
      code: "APP_DATA_COLLECTION_INVALID",
    });
    expect(
      classifyAppDataClassV1({
        dataClass: "mixed",
        schema: {},
      }),
    ).toEqual({ status: "error", code: "APP_DATA_COLLECTION_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyAppDataClassV1");
    expect(SOURCE).toContain("metadata");
    expect(SOURCE).toContain("secure_content");
    expect(SOURCE).toContain("mixed");
    expect(SOURCE).toContain("APP_DATA_COLLECTION_INVALID");
    expect(SOURCE).not.toContain("APP_DATA_CLASS_INVALID");
    expect(SOURCE).not.toContain("collection.ts");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
