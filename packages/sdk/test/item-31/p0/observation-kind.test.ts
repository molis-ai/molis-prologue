import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyUiObservationKindV1 } from "../../../src/ui-control/core/domain/observation-kind.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "observation-kind";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-31-007";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/observation-kind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/ui-control/core/domain/observation-kind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "dom",
  "accessibility-tree",
  "screenshot",
  "window-metadata",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-31-001-A classifyUiObservationKindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-31-007");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("observation-kind");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyUiObservationKindV1(row.input);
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

  it("rejects missing field, empty string, and forbidden bounds", () => {
    expect(classifyUiObservationKindV1({})).toEqual({
      status: "error",
      code: "UI_OBSERVATION_INVALID",
    });
    expect(classifyUiObservationKindV1({ kind: "" })).toEqual({
      status: "error",
      code: "UI_OBSERVATION_INVALID",
    });
    expect(
      classifyUiObservationKindV1({
        kind: "dom",
        bounds: { maxBytes: 1 },
      }),
    ).toEqual({ status: "error", code: "UI_OBSERVATION_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyUiObservationKindV1");
    expect(SOURCE).toContain("dom");
    expect(SOURCE).toContain("accessibility-tree");
    expect(SOURCE).toContain("screenshot");
    expect(SOURCE).toContain("window-metadata");
    expect(SOURCE).toContain("UI_OBSERVATION_INVALID");
    expect(SOURCE).not.toContain("UI_OBSERVATION_KIND_INVALID");
    expect(SOURCE).not.toContain("UI_CONTROL_UNAVAILABLE");
    expect(SOURCE).not.toContain("context-source");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
    expect(SOURCE).not.toContain("Playwright");
  });
});
