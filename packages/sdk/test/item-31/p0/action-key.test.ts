import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateUiActionKeyV1 } from "../../../src/ui-control/core/domain/action-key.js";

type Expected = Readonly<{
  status: "ok" | "error";
  key?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-31-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/action-key.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/ui-control/core/domain/action-key.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-enter",
  "text-kind",
  "unknown-kind",
  "extra-modifiers",
  "empty-key",
  "extra-root",
] as const;

describe("FX-ITEM-31-012 UI-control key action", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-31-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateUiActionKeyV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["kind", "key"]);
    expect(result.value.kind).toBe("key");
    expect(result.value.key).toBe(row.expected.key);
  });

  it("NUL key is UI_ACTION_INVALID", () => {
    const result = validateUiActionKeyV1({
      action: { kind: "key", key: "Ent\0er" },
    });
    expect(result).toEqual({ status: "error", code: "UI_ACTION_INVALID" });
  });

  it("source calls 001-B and does not wrap TEXT or invent digest", () => {
    expect(SOURCE).toContain("classifyUiActionKindV1");
    expect(SOURCE).not.toContain("validateUiActionTextV1");
    expect(SOURCE).not.toContain("classifyUiPointerButtonV1");
    expect(SOURCE).not.toContain("UI_KEY_INVALID");
    expect(SOURCE).not.toContain("UI_ACTION_UNSUPPORTED");
    expect(SOURCE).not.toContain("UI_CONTROL_UNAVAILABLE");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
