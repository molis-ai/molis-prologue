import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyUiActionKindV1 } from "../../../src/ui-control/core/domain/action-kind.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "action-kind";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-31-008";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/action-kind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/ui-control/core/domain/action-kind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "pointer",
  "key",
  "text",
  "navigate",
  "wait",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-31-001-B classifyUiActionKindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-31-008");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("action-kind");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyUiActionKindV1(row.input);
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

  it("rejects missing field, empty string, and forbidden condition", () => {
    expect(classifyUiActionKindV1({})).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    expect(classifyUiActionKindV1({ kind: "" })).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    expect(
      classifyUiActionKindV1({
        kind: "wait",
        condition: "visible",
      }),
    ).toEqual({ status: "error", code: "UI_ACTION_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyUiActionKindV1");
    expect(SOURCE).toContain("pointer");
    expect(SOURCE).toContain("key");
    expect(SOURCE).toContain("text");
    expect(SOURCE).toContain("navigate");
    expect(SOURCE).toContain("wait");
    expect(SOURCE).toContain("UI_ACTION_INVALID");
    expect(SOURCE).not.toContain("UI_ACTION_KIND_INVALID");
    expect(SOURCE).not.toContain("UI_ACTION_UNSUPPORTED");
    expect(SOURCE).not.toContain("UI_CONTROL_UNAVAILABLE");
    expect(SOURCE).not.toContain("observation-kind");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("Playwright");
  });
});
