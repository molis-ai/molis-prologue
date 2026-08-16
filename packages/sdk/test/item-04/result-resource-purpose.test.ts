import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyResultResourceUsePurposeV1 } from "../../src/session/domain/result-resource-purpose.js";

type Expected = Readonly<{
  status: "ok" | "error";
  purpose?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "result-resource-purpose";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-030";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/result-resource-purpose.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/result-resource-purpose.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "model-input",
  "function-input",
  "tool-input",
  "artifact-read",
  "export",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-04-007-E classifyResultResourceUsePurposeV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-030");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("result-resource-purpose");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyResultResourceUsePurposeV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { purpose: row.expected.purpose },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["purpose"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, read/download literals, and forbidden digest extra-key", () => {
    expect(classifyResultResourceUsePurposeV1({})).toEqual({
      status: "error",
      code: "RESOURCE_INVALID",
    });
    expect(classifyResultResourceUsePurposeV1({ purpose: "" })).toEqual({
      status: "error",
      code: "RESOURCE_INVALID",
    });
    expect(classifyResultResourceUsePurposeV1({ purpose: "read" })).toEqual({
      status: "error",
      code: "RESOURCE_INVALID",
    });
    expect(classifyResultResourceUsePurposeV1({ purpose: "download" })).toEqual({
      status: "error",
      code: "RESOURCE_INVALID",
    });
    expect(
      classifyResultResourceUsePurposeV1({
        purpose: "model-input",
        digest: "sha256:00",
      }),
    ).toEqual({ status: "error", code: "RESOURCE_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyResultResourceUsePurposeV1");
    expect(SOURCE).toContain("model-input");
    expect(SOURCE).toContain("artifact-read");
    expect(SOURCE).toContain("RESOURCE_INVALID");
    expect(SOURCE).not.toContain("RESOURCE_PURPOSE_INVALID");
    expect(SOURCE).not.toContain("result-resource.ts");
    expect(SOURCE).not.toContain("result-resource-kind");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
