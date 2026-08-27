import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateUiObservationKindsV1 } from "../../../src/ui-control/core/domain/observation-kinds.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kinds?: readonly string[];
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-31-010";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/observation-kinds.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/ui-control/core/domain/observation-kinds.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-dom",
  "legal-two",
  "empty",
  "extra-key",
  "unknown-kind",
  "duplicate",
  "too-long",
  "not-array",
] as const;

describe("FX-ITEM-31-010 UI-control observation kinds", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-31-010");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateUiObservationKindsV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.kinds)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["kinds"]);
    expect(result.value.kinds).toEqual(row.expected.kinds);
  });

  it("source calls 001-A and does not observe or invent digest", () => {
    expect(SOURCE).toContain("classifyUiObservationKindV1");
    expect(SOURCE).not.toContain("classifyUiActionKindV1");
    expect(SOURCE).not.toContain("classifyUiPointerButtonV1");
    expect(SOURCE).not.toContain("UI_KINDS_INVALID");
    expect(SOURCE).not.toContain("UI_CONTROL_UNAVAILABLE");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
