import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateHookFilterV1 } from "../../../src/hooks/core/domain/hook-filter.js";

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
  fixtureId: "FX-ITEM-15-019";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-15/hook-filter.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/hooks/core/domain/hook-filter.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-empty",
  "legal-one-kind",
  "extra-key",
  "empty-string",
  "duplicate",
] as const;

describe("FX-ITEM-15-019 HookFilter Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-15-019");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateHookFilterV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.filter)).toBe(true);
    if (row.id === "legal-empty") {
      expect(Object.keys(result.value.filter)).toEqual([]);
    }
    if (row.id === "legal-one-kind") {
      expect(result.value.filter.subjectKinds).toEqual(["tool"]);
    }
  });

  it("root extra-key is HOOK_OUTPUT_INVALID", () => {
    const result = validateHookFilterV1({
      filter: {},
      events: true,
    });
    expect(result).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
  });

  it("source does not wrap HANDLER or persist", () => {
    expect(SOURCE).not.toContain("validateHookEventsV1");
    expect(SOURCE).not.toContain("validateHookHandlerV1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
