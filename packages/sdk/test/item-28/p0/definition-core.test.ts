import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateDataSourceDefinitionCoreV1 } from "../../../src/data-source/core/domain/definition-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  id?: string;
  enabled?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-28-009";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/definition-core.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/data-source/core/domain/definition-core.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-enabled",
  "legal-disabled",
  "extra-limits",
  "extra-connection",
  "empty-id",
  "enabled-one",
  "wrong-kind",
  "extra-root",
] as const;

describe("FX-ITEM-28-009 DataSource definition core envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-28-009");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateDataSourceDefinitionCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.driverRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["id", "enabled", "driverRef"]);
    expect(result.value.id).toBe(row.expected.id);
    expect(result.value.enabled).toBe(row.expected.enabled);
    expect(result.value.driverRef).toEqual({
      kind: "data-source-driver",
      id: "driver.sqlite",
      revision: 1,
    });
  });

  it("NUL id and -0 revision are DATA_SOURCE_INVALID", () => {
    expect(
      validateDataSourceDefinitionCoreV1({
        id: "ds\0local",
        enabled: true,
        driverRef: { kind: "data-source-driver", id: "driver.sqlite", revision: 1 },
      }),
    ).toEqual({ status: "error", code: "DATA_SOURCE_INVALID" });
    expect(
      validateDataSourceDefinitionCoreV1({
        id: "ds.local",
        enabled: true,
        driverRef: { kind: "data-source-driver", id: "driver.sqlite", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "DATA_SOURCE_INVALID" });
  });

  it("source does not wrap 001-A/B classify or persist", () => {
    expect(SOURCE).not.toContain("classifyDataSourceStateV1");
    expect(SOURCE).not.toContain("classifyQueryStatementKindV1");
    expect(SOURCE).not.toContain("DATA_SOURCE_NAME_INVALID");
    expect(SOURCE).not.toContain("DATA_SOURCE_DRIVER_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
