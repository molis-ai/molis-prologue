import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateUiActionNavigateV1 } from "../../../src/ui-control/core/domain/action-navigate.js";

type Expected = Readonly<{
  status: "ok" | "error";
  url?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-31-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/action-navigate.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/ui-control/core/domain/action-navigate.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-page",
  "pointer-kind",
  "unknown-kind",
  "extra-timeout",
  "empty-url",
  "extra-root",
] as const;

describe("FX-ITEM-31-014 UI-control navigate action", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-31-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateUiActionNavigateV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["kind", "url"]);
    expect(result.value.kind).toBe("navigate");
    expect(result.value.url).toBe(row.expected.url);
  });

  it("NUL url is UI_ACTION_INVALID", () => {
    const result = validateUiActionNavigateV1({
      action: { kind: "navigate", url: "https://example.invalid/\0page" },
    });
    expect(result).toEqual({ status: "error", code: "UI_ACTION_INVALID" });
  });

  it("source calls 001-B and does not parse URL or wrap POINTER", () => {
    expect(SOURCE).toContain("classifyUiActionKindV1");
    expect(SOURCE).not.toContain("validateUiActionPointerV1");
    expect(SOURCE).not.toContain("validateUiActionKeyV1");
    expect(SOURCE).not.toContain("validateUiActionTextV1");
    expect(SOURCE).not.toContain("new URL");
    expect(SOURCE).not.toContain("UI_URL_INVALID");
    expect(SOURCE).not.toContain("UI_ACTION_UNSUPPORTED");
    expect(SOURCE).not.toContain("BROWSER_NAVIGATION_DENIED");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
