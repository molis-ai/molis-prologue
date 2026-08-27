import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateUiActionPointerV1 } from "../../../src/ui-control/core/domain/action-pointer.js";

type Expected = Readonly<{
  status: "ok" | "error";
  button?: string;
  x?: number;
  y?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-31-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/action-pointer.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/ui-control/core/domain/action-pointer.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-primary",
  "legal-secondary",
  "key-kind",
  "unknown-button",
  "extra-url",
  "nan-x",
  "extra-root",
] as const;

describe("FX-ITEM-31-013 UI-control pointer action", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-31-013");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateUiActionPointerV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.point)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["kind", "point", "button"]);
    expect(Object.keys(result.value.point)).toEqual(["x", "y"]);
    expect(result.value.kind).toBe("pointer");
    expect(result.value.button).toBe(row.expected.button);
    expect(result.value.point.x).toBe(row.expected.x);
    expect(result.value.point.y).toBe(row.expected.y);
  });

  it("x -0 is UI_ACTION_INVALID", () => {
    const result = validateUiActionPointerV1({
      action: {
        kind: "pointer",
        point: { x: -0, y: 1 },
        button: "primary",
      },
    });
    expect(result).toEqual({ status: "error", code: "UI_ACTION_INVALID" });
  });

  it("source calls 001-B and 001-C and does not wrap KEY or invent digest", () => {
    expect(SOURCE).toContain("classifyUiActionKindV1");
    expect(SOURCE).toContain("classifyUiPointerButtonV1");
    expect(SOURCE).not.toContain("validateUiActionKeyV1");
    expect(SOURCE).not.toContain("validateUiActionTextV1");
    expect(SOURCE).not.toContain("UI_POINT_INVALID");
    expect(SOURCE).not.toContain("UI_ACTION_UNSUPPORTED");
    expect(SOURCE).not.toContain("UI_CONTROL_UNAVAILABLE");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
