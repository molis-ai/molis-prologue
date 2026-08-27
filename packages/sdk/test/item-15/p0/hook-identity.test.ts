import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateHookIdentityV1 } from "../../../src/hooks/core/domain/hook-identity.js";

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
  fixtureId: "FX-ITEM-15-020";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-15/hook-identity.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/hooks/core/domain/hook-identity.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-identity",
  "extra-key",
  "empty-id",
  "empty-version",
  "fraction-priority",
  "timeout-key",
] as const;

describe("FX-ITEM-15-020 hook identity", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-15-020");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateHookIdentityV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(result.value).toEqual({
      id: "hook.pre-tool",
      version: "1.0.0",
      priority: 10,
    });
  });

  it("priority -0 is HOOK_OUTPUT_INVALID", () => {
    const result = validateHookIdentityV1({
      id: "hook.pre-tool",
      version: "1.0.0",
      priority: -0,
    });
    expect(result).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
  });

  it("priority 0 is legal", () => {
    const result = validateHookIdentityV1({
      id: "hook.pre-tool",
      version: "1.0.0",
      priority: 0,
    });
    expect(result).toEqual({
      status: "ok",
      value: { id: "hook.pre-tool", version: "1.0.0", priority: 0 },
    });
    if (result.status !== "ok") return;
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("source does not wrap order/events/handler/filter or invent I/O", () => {
    expect(SOURCE).not.toContain("orderHooksV1");
    expect(SOURCE).not.toContain("validateHookEventsV1");
    expect(SOURCE).not.toContain("validateHookHandlerV1");
    expect(SOURCE).not.toContain("validateHookFilterV1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
