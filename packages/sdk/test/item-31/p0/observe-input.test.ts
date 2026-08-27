import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateUiObserveInputV1 } from "../../../src/ui-control/core/domain/observe-input.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kindCount?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-31-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/observe-input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/ui-control/core/domain/observe-input.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-dom",
  "legal-two",
  "extra-bounds",
  "empty-kinds",
  "unknown-kind",
  "empty-id",
  "extra-root",
  "extra-ref",
] as const;

describe("FX-ITEM-31-015 UI-control observe envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-31-015");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateUiObserveInputV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.targetRef)).toBe(true);
    expect(Object.isFrozen(result.value.kinds)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["targetRef", "kinds"]);
    expect(result.value.targetRef.kind).toBe("ui-target");
    expect(result.value.kinds).toHaveLength(row.expected.kindCount ?? 0);
  });

  it("targetRef revision -0 is UI_OBSERVATION_INVALID", () => {
    const result = validateUiObserveInputV1({
      targetRef: { kind: "ui-target", id: "tgt.1", revision: -0 },
      kinds: ["dom"],
    });
    expect(result).toEqual({ status: "error", code: "UI_OBSERVATION_INVALID" });
  });

  it("source calls KINDS and does not wrap wait or invent digest", () => {
    expect(SOURCE).toContain("validateUiObservationKindsV1");
    expect(SOURCE).not.toContain("validateUiActionNavigateV1");
    expect(SOURCE).not.toContain("UI_TARGET_INVALID");
    expect(SOURCE).not.toContain("UI_OBSERVE_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
