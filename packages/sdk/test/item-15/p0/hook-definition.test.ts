import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateHookDefinitionP0V1 } from "../../../src/hooks/core/domain/hook-definition.js";

type Expected = Readonly<{
  status: "ok" | "error";
  hasFilter?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-15-021";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-15/hook-definition.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/hooks/core/domain/hook-definition.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-no-filter",
  "legal-filter",
  "extra-timeout",
  "p1-event",
  "http-handler",
  "empty-id",
] as const;

describe("FX-ITEM-15-021 hook definition P0 envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-15-021");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateHookDefinitionP0V1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(result.value.id).toBe("hook.pre-tool");
    expect(result.value.handler).toEqual({ kind: "callback", callbackId: "cb.1" });
    expect(Object.hasOwn(result.value, "filter")).toBe(row.expected.hasFilter === true);
  });

  it("source calls five accepted domains and does not invent I/O", () => {
    expect(SOURCE).toContain("validateHookIdentityV1");
    expect(SOURCE).toContain("validateHookEventsV1");
    expect(SOURCE).toContain("validateHookHandlerV1");
    expect(SOURCE).toContain("classifyHookRetrySafetyV1");
    expect(SOURCE).toContain("validateHookFilterV1");
    expect(SOURCE).not.toContain("orderHooksV1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
