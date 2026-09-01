import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyUiPointerButtonV1 } from "../../../src/ui-control/core/domain/pointer-button.js";

type Expected = Readonly<{
  status: "ok" | "error";
  button?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "pointer-button";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-31-009";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/pointer-button.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/ui-control/core/domain/pointer-button.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["primary", "secondary", "unknown-literal", "extra-key"]);

describe("WO-ITEM-31-001-C classifyUiPointerButtonV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-31-009");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("pointer-button");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyUiPointerButtonV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { button: row.expected.button },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["button"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden kind", () => {
    expect(classifyUiPointerButtonV1({})).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    expect(classifyUiPointerButtonV1({ button: "" })).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    expect(
      classifyUiPointerButtonV1({
        button: "primary",
        kind: "pointer",
      }),
    ).toEqual({ status: "error", code: "UI_ACTION_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyUiPointerButtonV1");
    expect(SOURCE).toContain("primary");
    expect(SOURCE).toContain("secondary");
    expect(SOURCE).toContain("UI_ACTION_INVALID");
    expect(SOURCE).not.toContain("UI_BUTTON_INVALID");
    expect(SOURCE).not.toContain("UI_ACTION_UNSUPPORTED");
    expect(SOURCE).not.toContain("action-kind");
    expect(SOURCE).not.toContain("observation-kind");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("Playwright");
  });
});
