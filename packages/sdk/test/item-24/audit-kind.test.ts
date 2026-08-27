import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyCriticalAuditKindV1 } from "../../src/observability/core/domain/audit-kind.js";

type Expected = Readonly<{
  status: "ok" | "error";
  auditKind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "audit-kind";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-24-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("./fixtures/audit-kind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/observability/core/domain/audit-kind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "host_handshake",
  "credential_lifecycle",
  "policy_deny",
  "policy_grant",
  "approval_decision",
  "effect_prepare",
  "effect_dispatch",
  "effect_terminal",
  "effect_reconcile",
  "secret_scan_decision",
  "secret_scan_override",
  "secure_delete",
  "key_destroy",
  "migration_cutover",
  "release_verdict",
  "unknown-literal",
  "hyphen-literal",
  "extra-key",
]);

describe("WO-ITEM-24-001-E classifyCriticalAuditKindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-24-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("audit-kind");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyCriticalAuditKindV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { auditKind: row.expected.auditKind },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["auditKind"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden event extra-key", () => {
    expect(classifyCriticalAuditKindV1({})).toEqual({
      status: "error",
      code: "OBS_EVENT_INVALID",
    });
    expect(classifyCriticalAuditKindV1({ auditKind: "" })).toEqual({
      status: "error",
      code: "OBS_EVENT_INVALID",
    });
    expect(
      classifyCriticalAuditKindV1({
        auditKind: "key_destroy",
        event: {},
      }),
    ).toEqual({ status: "error", code: "OBS_EVENT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyCriticalAuditKindV1");
    expect(SOURCE).toContain("host_handshake");
    expect(SOURCE).toContain("release_verdict");
    expect(SOURCE).toContain("OBS_EVENT_INVALID");
    expect(SOURCE).not.toContain("OBS_AUDIT_KIND_INVALID");
    expect(SOURCE).not.toContain("OBS_AUDIT_UNAVAILABLE");
    expect(SOURCE).not.toContain("schemas");
    expect(SOURCE).not.toContain("privacy-profile");
    expect(SOURCE).not.toContain("audit-gate");
    expect(SOURCE).not.toContain("secret-scan");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
