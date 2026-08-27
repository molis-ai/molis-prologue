import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateHookDefinitionP0V1 } from "../../../src/hooks/core/domain/hook-definition.js";
import { validateHookDefinitionTimedV1 } from "../../../src/hooks/core/domain/hook-definition-timed.js";

type Expected = Readonly<{
  status: "ok" | "error";
  hasFilter?: boolean;
  timeoutMs?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-15-034";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-15/hook-definition-timed.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/hooks/core/domain/hook-definition-timed.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-no-filter",
  "legal-filter",
  "extra-island",
  "extra-origin",
  "missing-timeout",
  "timeout-zero",
  "p1-event",
  "http-handler",
] as const;

const LEGAL_DEF = Object.freeze({
  id: "hook.pre-tool",
  version: "1.0.0",
  priority: 10,
  events: Object.freeze(["PreToolUse"]),
  handler: Object.freeze({ kind: "callback", callbackId: "cb.1" }),
  retrySafety: "pure",
});

const LEGAL_TIMED = Object.freeze({
  ...LEGAL_DEF,
  timeoutMs: 1000,
});

const LEGAL_TIMED_FILTER = Object.freeze({
  ...LEGAL_DEF,
  filter: Object.freeze({}),
  timeoutMs: 1,
});

describe("FX-ITEM-15-034 HookDefinition timeout envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-15-034");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateHookDefinitionTimedV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("HOOK_TIMEOUT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(result.value.id).toBe("hook.pre-tool");
    expect(result.value.handler).toEqual({ kind: "callback", callbackId: "cb.1" });
    expect(result.value.timeoutMs).toBe(row.expected.timeoutMs);
    expect(Object.hasOwn(result.value, "filter")).toBe(row.expected.hasFilter === true);
    expect(Object.prototype.hasOwnProperty.call(result.value, "capabilityIsland")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "deliveryKey")).toBe(false);
  });

  it("DEF six-key and timed legal envelopes are independently illegal on the other surface", () => {
    expect(validateHookDefinitionP0V1(LEGAL_DEF).status).toBe("ok");
    expect(validateHookDefinitionTimedV1(LEGAL_DEF)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(validateHookDefinitionP0V1(LEGAL_TIMED)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    const timed = validateHookDefinitionTimedV1(LEGAL_TIMED);
    expect(timed.status).toBe("ok");
    if (timed.status !== "ok") throw new Error("expected ok");
    expect(timed.value.timeoutMs).toBe(1000);
    expect(Object.hasOwn(timed.value, "filter")).toBe(false);
    const filtered = validateHookDefinitionTimedV1(LEGAL_TIMED_FILTER);
    expect(filtered.status).toBe("ok");
    if (filtered.status !== "ok") throw new Error("expected ok");
    expect(filtered.value.timeoutMs).toBe(1);
    expect(Object.hasOwn(filtered.value, "filter")).toBe(true);
  });

  it("timeoutMs -0, 120001, and extra Date are HOOK_OUTPUT_INVALID", () => {
    expect(
      validateHookDefinitionTimedV1({
        ...LEGAL_DEF,
        timeoutMs: -0,
      }),
    ).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
    expect(
      validateHookDefinitionTimedV1({
        ...LEGAL_DEF,
        timeoutMs: 120001,
      }),
    ).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
    expect(
      validateHookDefinitionTimedV1({
        ...LEGAL_TIMED,
        Date: true,
      }),
    ).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
  });

  it("source extracts DEF and does not invent timeout codes", () => {
    expect(SOURCE).toContain("validateHookDefinitionP0V1");
    expect(SOURCE).not.toContain("HOOK_TIMEOUT_INVALID");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("FX-ITEM-15-001");
    expect(SOURCE).not.toContain("001-TIMEOUT");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("character/domain");
    expect(SOURCE).not.toContain("session/domain");
    expect(SOURCE).not.toContain("skill/domain");
    expect(
      existsSync(
        new URL(
          "../../../../../docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-TIMEOUT.md",
          import.meta.url,
        ),
      ),
    ).toBe(false);
  });
});
