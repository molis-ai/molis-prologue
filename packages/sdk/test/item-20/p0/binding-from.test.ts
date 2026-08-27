import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyFiniteStepBindingFromV1 } from "../../../src/skill/core/domain/binding-from.js";

type Expected = Readonly<{
  status: "ok" | "error";
  from?: Readonly<Record<string, string>>;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "from";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-021";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/binding-from.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/binding-from.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "args",
  "step",
  "unknown-kind",
  "args-with-stepId",
  "extra-key",
]);

describe("WO-ITEM-20-001-J classifyFiniteStepBindingFromV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-021");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("from");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyFiniteStepBindingFromV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { from: row.expected.from },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["from"]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.from)).toBe(true);
    if (result.value.from.kind === "args") {
      expect(Object.keys(result.value.from)).toEqual(["kind"]);
      return;
    }
    expect(Object.keys(result.value.from)).toEqual(["kind", "stepId"]);
  });

  it("rejects missing field, empty stepId, NUL, wrap, and forbidden pointer/DAG keys", () => {
    expect(classifyFiniteStepBindingFromV1({})).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(classifyFiniteStepBindingFromV1({ kind: "step" })).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(classifyFiniteStepBindingFromV1({ kind: "step", stepId: "" })).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(classifyFiniteStepBindingFromV1({ kind: "step", stepId: "step\0id" })).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(classifyFiniteStepBindingFromV1({ from: { kind: "args" } })).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(
      classifyFiniteStepBindingFromV1({
        kind: "step",
        stepId: "step-1",
        sourcePointer: "/args",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    expect(
      classifyFiniteStepBindingFromV1({
        kind: "args",
        targetPointer: "/input",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    expect(
      classifyFiniteStepBindingFromV1({
        kind: "args",
        dependsOn: ["step-1"],
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyFiniteStepBindingFromV1");
    expect(SOURCE).toContain("SKILL_INVALID_MANIFEST");
    expect(SOURCE).toContain("sourcePointer");
    expect(SOURCE).not.toContain("SKILL_BINDING_FROM_INVALID");
    expect(SOURCE).not.toContain("SKILL_DAG_CYCLE");
    expect(SOURCE).not.toContain("on-error");
    expect(SOURCE).not.toContain("source-entry-kind");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
