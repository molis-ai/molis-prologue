import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyAuditGateV1 } from "../../src/observability/core/domain/audit-gate.js";

type Expected = Readonly<{
  status: "ok" | "error";
  auditGate?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "audit-gate";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-24-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("./fixtures/audit-gate.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/observability/core/domain/audit-gate.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "auditBeforeCommit",
  "auditAfterCommitRecoverable",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-24-001-D classifyAuditGateV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-24-013");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("audit-gate");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyAuditGateV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { auditGate: row.expected.auditGate },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["auditGate"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden event extra-key", () => {
    expect(classifyAuditGateV1({})).toEqual({
      status: "error",
      code: "OBS_EVENT_INVALID",
    });
    expect(classifyAuditGateV1({ auditGate: "" })).toEqual({
      status: "error",
      code: "OBS_EVENT_INVALID",
    });
    expect(
      classifyAuditGateV1({
        auditGate: "auditAfterCommitRecoverable",
        event: {},
      }),
    ).toEqual({ status: "error", code: "OBS_EVENT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyAuditGateV1");
    expect(SOURCE).toContain("auditBeforeCommit");
    expect(SOURCE).toContain("auditAfterCommitRecoverable");
    expect(SOURCE).toContain("OBS_EVENT_INVALID");
    expect(SOURCE).not.toContain("OBS_AUDIT_GATE_INVALID");
    expect(SOURCE).not.toContain("OBS_AUDIT_UNAVAILABLE");
    expect(SOURCE).not.toContain("schemas");
    expect(SOURCE).not.toContain("privacy-profile");
    expect(SOURCE).not.toContain("secret-scan");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
