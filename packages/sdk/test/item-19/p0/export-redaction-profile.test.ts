import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyMemoryExportRedactionProfileV1 } from "../../../src/memory/core/domain/export-redaction-profile.js";

type Expected = Readonly<{
  status: "ok" | "error";
  redactionProfile?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "redactionProfile";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-19/export-redaction-profile.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/memory/core/domain/export-redaction-profile.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["standard", "private", "unknown-literal", "extra-key"]);

describe("WO-ITEM-19-001-H classifyMemoryExportRedactionProfileV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-016");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("redactionProfile");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyMemoryExportRedactionProfileV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { redactionProfile: row.expected.redactionProfile },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["redactionProfile"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden scope extra-key", () => {
    expect(classifyMemoryExportRedactionProfileV1({})).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(classifyMemoryExportRedactionProfileV1({ redactionProfile: "" })).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(
      classifyMemoryExportRedactionProfileV1({
        redactionProfile: "standard",
        scope: "session",
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyMemoryExportRedactionProfileV1");
    expect(SOURCE).toContain("standard");
    expect(SOURCE).toContain("private");
    expect(SOURCE).toContain("MEMORY_INVALID_INPUT");
    expect(SOURCE).not.toContain("MEMORY_REDACTION_INVALID");
    expect(SOURCE).not.toContain("MEMORY_SCOPE_DENIED");
    expect(SOURCE).not.toContain("MEMORY_CONTENT_TOO_LARGE");
    expect(SOURCE).not.toContain("relation-kind");
    expect(SOURCE).not.toContain("entry-state");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
