import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateUiActionV1 } from "../../../src/ui-control/core/domain/action.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: "pointer" | "key" | "text" | "navigate";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-31-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/action.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/ui-control/core/domain/action.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-pointer",
  "legal-key",
  "legal-text",
  "legal-navigate",
  "wait-kind",
  "extra-modifiers",
  "unknown-kind",
  "extra-root",
] as const;

describe("FX-ITEM-31-016 UI-control UiAction union envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-31-016");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateUiActionV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(result.value.kind).toBe(row.expected.kind);
  });

  it("source calls 001-B and four variants and does not wrap wait or OBSERVE", () => {
    expect(SOURCE).toContain("classifyUiActionKindV1");
    expect(SOURCE).toContain("validateUiActionPointerV1");
    expect(SOURCE).toContain("validateUiActionKeyV1");
    expect(SOURCE).toContain("validateUiActionTextV1");
    expect(SOURCE).toContain("validateUiActionNavigateV1");
    expect(SOURCE).not.toContain("validateUiObserveInputV1");
    expect(SOURCE).not.toContain("UI_ACTION_UNSUPPORTED");
    expect(SOURCE).not.toContain("UI_WAIT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("new URL");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
