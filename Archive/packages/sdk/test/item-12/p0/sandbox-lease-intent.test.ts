import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  SANDBOX_EFFECT_REVISION_MAX,
  SANDBOX_EFFECT_REVISION_MIN,
  compileAssertSandboxBindingV1,
  compileRevokeSandboxLeaseInputV1,
} from "../../../src/policy/core/domain/sandbox-lease-intent.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "revoke" | "assert";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-12-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-12/sandbox-lease-intent.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/policy/core/domain/sandbox-lease-intent.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-revoke",
  "revoke-extra-key",
  "revoke-origin-forbidden",
  "legal-assert",
  "assert-executor-ref-forbidden",
  "assert-revision-mismatch",
  "assert-digest-forbidden",
  "assert-wrong-fence-kind",
]);

describe("WO-ITEM-12-005-B sandbox lease Domain envelopes", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-015");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SANDBOX_EFFECT_REVISION_MIN).toBe(1);
    expect(SANDBOX_EFFECT_REVISION_MAX).toBe(2147483647);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(["revoke", "assert"]).toContain(row.operation);
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = row.operation === "revoke"
      ? compileRevokeSandboxLeaseInputV1(row.input)
      : compileAssertSandboxBindingV1(row.input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "SANDBOX_INPUT_INVALID" });
      return;
    }
    if (row.operation === "revoke") {
      expect(result).toEqual({
        status: "ok",
        value: {
          schemaVersion: 1,
          ref: row.input.ref,
          idempotencyKey: row.input.idempotencyKey,
        },
      });
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        policyReceiptRef: row.input.policyReceiptRef,
        effectRef: row.input.effectRef,
        effectRevision: row.input.effectRevision,
        dispatchFenceRef: row.input.dispatchFenceRef,
      },
    });
  });

  it("source stays off Host and does not invent digest or executor", () => {
    expect(SOURCE).toContain("compileRevokeSandboxLeaseInputV1");
    expect(SOURCE).toContain("compileAssertSandboxBindingV1");
    expect(SOURCE).toContain("decodeExactRefV1");
    expect(SOURCE).toContain("SANDBOX_INPUT_INVALID");
    expect(SOURCE).toContain("executorRef");
    expect(SOURCE).toContain("expectedCapabilityDigest");
    expect(SOURCE).not.toContain("createTauriHostSandboxPort");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });
});
