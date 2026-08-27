import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateUiActionTextV1 } from "../../../src/ui-control/core/domain/action-text.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-31-011";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/action-text.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/ui-control/core/domain/action-text.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-text",
  "pointer-kind",
  "unknown-kind",
  "extra-url",
  "empty-id",
  "bad-ref-kind",
  "extra-root",
] as const;

describe("FX-ITEM-31-011 UI-control text action", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-31-011");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateUiActionTextV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.textResourceRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["kind", "textResourceRef"]);
    expect(result.value.kind).toBe("text");
    expect(result.value.textResourceRef.kind).toBe("result-resource");
  });

  it("revision -0 is UI_ACTION_INVALID", () => {
    const result = validateUiActionTextV1({
      action: {
        kind: "text",
        textResourceRef: { kind: "result-resource", id: "ui.text.1", revision: -0 },
      },
    });
    expect(result).toEqual({ status: "error", code: "UI_ACTION_INVALID" });
  });

  it("source calls 001-B and does not observe or invent digest", () => {
    expect(SOURCE).toContain("classifyUiActionKindV1");
    expect(SOURCE).not.toContain("classifyUiObservationKindV1");
    expect(SOURCE).not.toContain("classifyUiPointerButtonV1");
    expect(SOURCE).not.toContain("validateUiObservationKindsV1");
    expect(SOURCE).not.toContain("UI_TEXT_INVALID");
    expect(SOURCE).not.toContain("UI_ACTION_UNSUPPORTED");
    expect(SOURCE).not.toContain("UI_CONTROL_UNAVAILABLE");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
  });
});
