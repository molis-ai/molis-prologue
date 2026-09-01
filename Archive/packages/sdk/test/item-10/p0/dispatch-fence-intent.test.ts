import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  FENCE_EFFECT_REVISION_MAX,
  FENCE_EFFECT_REVISION_MIN,
  assertDispatchFenceActiveV1,
  compileIssueDispatchFenceIntentV1,
} from "../../../src/agent/core/domain/dispatch-fence-intent.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "compile-issue" | "assert-active";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-008";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-10/dispatch-fence-intent.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/dispatch-fence-intent.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-issue",
  "issue-extra-key",
  "assert-active-hit",
  "assert-mismatch",
  "assert-revoked",
]);

function expectedIssue(input: Record<string, unknown>) {
  return {
    schemaVersion: 1 as const,
    effectRef: input.effectRef,
    effectRevision: input.effectRevision,
    inputHash: input.inputHash,
    idempotencyKey: input.idempotencyKey,
  };
}

describe("WO-ITEM-10-003-A-A dispatch fence Domain", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-008");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(FENCE_EFFECT_REVISION_MIN).toBe(1);
    expect(FENCE_EFFECT_REVISION_MAX).toBe(2147483647);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(["compile-issue", "assert-active"]).toContain(row.operation);
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "compile-issue") {
      const result = compileIssueDispatchFenceIntentV1(row.input);
      if (row.expected.status === "error") {
        expect(result).toEqual({ status: "error", code: "FENCE_INPUT_INVALID" });
        return;
      }
      expect(result).toEqual({
        status: "ok",
        value: expectedIssue(row.input),
      });
      return;
    }
    const result = assertDispatchFenceActiveV1(row.input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result).toEqual({ status: "ok" });
  });

  it("revision drift, grant extra-key, and identity stay invalid", () => {
    const legal = FIXTURE.cases[0]?.input;
    expect(legal).toBeTruthy();
    if (!legal) return;
    expect(compileIssueDispatchFenceIntentV1({
      ...legal,
      effectRevision: 2,
    })).toEqual({
      status: "error",
      code: "FENCE_INPUT_INVALID",
    });
    expect(compileIssueDispatchFenceIntentV1({
      ...legal,
      grant: "x",
    })).toEqual({
      status: "error",
      code: "FENCE_INPUT_INVALID",
    });
    expect(assertDispatchFenceActiveV1({
      schemaVersion: 1,
      snapshot: (FIXTURE.cases[2]?.input as { snapshot: unknown }).snapshot,
      effectRef: legal.effectRef,
      effectRevision: 1,
      inputHash: legal.inputHash,
      identityFingerprint: "x",
    })).toEqual({
      status: "error",
      code: "FENCE_INPUT_INVALID",
    });
  });

  it("source stays off Host mint and identity tags", () => {
    expect(SOURCE).toContain("compileIssueDispatchFenceIntentV1");
    expect(SOURCE).toContain("assertDispatchFenceActiveV1");
    expect(SOURCE).toContain("requireExactRef");
    expect(SOURCE).not.toContain("prologue-effect-identity-v1");
    expect(SOURCE).not.toContain("prologue-effect-request-v1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("createTauriDispatchFencePort");
  });
});
