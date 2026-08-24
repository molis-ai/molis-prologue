import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyOperationKindV1 } from "../../src/session/core/index.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "operation-kind";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-028";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/operation-kind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/core/domain/operation-classification.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "model_call",
  "product_function",
  "agent_run",
  "tool_execution",
  "effect",
  "app_data",
  "background",
  "unknown-literal",
  "hyphen-literal",
  "extra-key",
]);

describe("WO-ITEM-04-003-B classifyOperationKindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-028");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("operation-kind");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyOperationKindV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { kind: row.expected.kind },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["kind"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, function literal, and forbidden sessionRef extra-key", () => {
    expect(classifyOperationKindV1({})).toEqual({
      status: "error",
      code: "OPERATION_INVALID",
    });
    expect(classifyOperationKindV1({ kind: "" })).toEqual({
      status: "error",
      code: "OPERATION_INVALID",
    });
    expect(classifyOperationKindV1({ kind: "function" })).toEqual({
      status: "error",
      code: "OPERATION_INVALID",
    });
    expect(
      classifyOperationKindV1({
        kind: "effect",
        sessionRef: {},
      }),
    ).toEqual({ status: "error", code: "OPERATION_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyOperationKindV1");
    expect(SOURCE).toContain("model_call");
    expect(SOURCE).toContain("background");
    expect(SOURCE).toContain("OPERATION_INVALID");
    expect(SOURCE).not.toContain("OPERATION_KIND_INVALID");
    expect(SOURCE).not.toContain("operation.ts");
    expect(SOURCE).not.toContain("session.ts");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
