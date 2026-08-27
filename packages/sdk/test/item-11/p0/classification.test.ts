import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyContextClassificationV1 } from "../../../src/agent/core/domain/classification.js";

type Expected = Readonly<{
  status: "ok" | "error";
  classification?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "classification";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-11-010";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-11/classification.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/classification.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "system",
  "private",
  "untrusted",
  "public",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-11-001-B classifyContextClassificationV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-11-010");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("classification");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyContextClassificationV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { classification: row.expected.classification },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["classification"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden kind", () => {
    expect(classifyContextClassificationV1({})).toEqual({
      status: "error",
      code: "CONTEXT_PACK_INPUT_INVALID",
    });
    expect(classifyContextClassificationV1({ classification: "" })).toEqual({
      status: "error",
      code: "CONTEXT_PACK_INPUT_INVALID",
    });
    expect(
      classifyContextClassificationV1({
        classification: "public",
        kind: "memory",
      }),
    ).toEqual({ status: "error", code: "CONTEXT_PACK_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyContextClassificationV1");
    expect(SOURCE).toContain("system");
    expect(SOURCE).toContain("private");
    expect(SOURCE).toContain("untrusted");
    expect(SOURCE).toContain("public");
    expect(SOURCE).toContain("CONTEXT_PACK_INPUT_INVALID");
    expect(SOURCE).not.toContain("CONTEXT_CLASSIFICATION_INVALID");
    expect(SOURCE).not.toContain("CONTEXT_SOURCE_DENIED");
    expect(SOURCE).not.toContain("context-pack");
    expect(SOURCE).not.toContain("rule-mode");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
