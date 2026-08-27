import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyUiActionKindV1 } from "../../../src/ui-control/core/domain/action-kind.js";
import { validateUiActionV1 } from "../../../src/ui-control/core/domain/action.js";
import { validateUiActionWaitV1 } from "../../../src/ui-control/core/domain/action-wait.js";

type Expected = Readonly<{
  status: "ok" | "error";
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
  fixtureId: "FX-ITEM-31-026";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/action-wait.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/ui-control/core/domain/action-wait.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-zero",
  "legal-ms",
  "pointer-kind",
  "unknown-kind",
  "extra-condition",
  "nan-timeout",
  "extra-root",
  "missing-timeout",
] as const;

const LEGAL_WAIT = Object.freeze({
  action: Object.freeze({ kind: "wait" as const, timeoutMs: 0 }),
});

const ACTION_WAIT_KIND = Object.freeze({
  action: Object.freeze({
    kind: "wait" as const,
    condition: Object.freeze({ type: "idle" }),
    timeoutMs: 1000,
  }),
});

const LEGAL_POINTER = Object.freeze({
  action: Object.freeze({
    kind: "pointer" as const,
    point: Object.freeze({ x: 0, y: 0 }),
    button: "primary" as const,
  }),
});

describe("FX-ITEM-31-026 UI-control wait action", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-31-026");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateUiActionWaitV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("UI_WAIT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["kind", "timeoutMs"]);
    expect(result.value.kind).toBe("wait");
    expect(result.value.timeoutMs).toBe(row.expected.timeoutMs);
    expect(Object.prototype.hasOwnProperty.call(result.value, "condition")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "modifiers")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "bounds")).toBe(false);
  });

  it("timeoutMs -0 is UI_ACTION_INVALID", () => {
    const result = validateUiActionWaitV1({
      action: { kind: "wait", timeoutMs: -0 },
    });
    expect(result).toEqual({ status: "error", code: "UI_ACTION_INVALID" });
  });

  it("ACTION wait extra and 001-B wait kind are independently observable", () => {
    expect(classifyUiActionKindV1({ kind: "wait" }).status).toBe("ok");
    expect(validateUiActionWaitV1(LEGAL_WAIT).status).toBe("ok");
    expect(validateUiActionV1(LEGAL_WAIT)).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    expect(validateUiActionV1(ACTION_WAIT_KIND)).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    expect(validateUiActionWaitV1(ACTION_WAIT_KIND)).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    expect(validateUiActionV1(LEGAL_POINTER).status).toBe("ok");
    expect(validateUiActionWaitV1(LEGAL_POINTER)).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    expect(validateUiActionWaitV1({ action: { kind: "wait" } })).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
  });

  it("source calls 001-B and does not wrap ACTION or invent wait dialect", () => {
    expect(SOURCE).toContain("classifyUiActionKindV1");
    expect(SOURCE).not.toContain("validateUiActionV1");
    expect(SOURCE).not.toContain("validateUiActionPointerV1");
    expect(SOURCE).not.toContain("validateUiActionKeyV1");
    expect(SOURCE).not.toContain("validateUiActionTextV1");
    expect(SOURCE).not.toContain("validateUiActionNavigateV1");
    expect(SOURCE).not.toContain("validateUiObserveInputV1");
    expect(SOURCE).not.toContain("UI_WAIT_INVALID");
    expect(SOURCE).not.toContain("UI_ACTION_UNSUPPORTED");
    expect(SOURCE).not.toContain("UI_CONTROL_UNAVAILABLE");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
