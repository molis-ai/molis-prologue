import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateHookHandlerV1 } from "../../../src/hooks/core/domain/hook-handler.js";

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
  fixtureId: "FX-ITEM-15-018";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-15/hook-handler.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/hooks/core/domain/hook-handler.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-callback",
  "legal-command",
  "extra-key",
  "p1-http",
  "empty-callback-id",
] as const;

describe("FX-ITEM-15-018 Hook P0 handler Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-15-018");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateHookHandlerV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.handler)).toBe(true);
    expect(result.value.handler.kind === "callback" || result.value.handler.kind === "command").toBe(
      true,
    );
  });

  it("command template with wrong kind is HOOK_OUTPUT_INVALID", () => {
    const result = validateHookHandlerV1({
      handler: {
        kind: "command",
        commandTemplateRef: { kind: "tool", id: "tpl.1", revision: 1 },
      },
    });
    expect(result).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
  });

  it("source does not wrap 001-G or persist", () => {
    expect(SOURCE).not.toContain("validateHookEventsV1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
