import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyMemoryScopeDeleteReasonV1 } from "../../../src/memory/core/domain/scope-delete-reason.js";

type Expected = Readonly<{
  status: "ok" | "error";
  reason?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "reason";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-19/scope-delete-reason.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/memory/core/domain/scope-delete-reason.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "owner-request",
  "scope-retention",
  "policy-expiry",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-19-001-F classifyMemoryScopeDeleteReasonV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("reason");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyMemoryScopeDeleteReasonV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { reason: row.expected.reason },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["reason"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden scope/preview", () => {
    expect(classifyMemoryScopeDeleteReasonV1({})).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(classifyMemoryScopeDeleteReasonV1({ reason: "" })).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(
      classifyMemoryScopeDeleteReasonV1({
        reason: "owner-request",
        scope: { kind: "session" },
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
    expect(
      classifyMemoryScopeDeleteReasonV1({
        reason: "policy-expiry",
        preview: "digest",
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyMemoryScopeDeleteReasonV1");
    expect(SOURCE).toContain("scope-retention");
    expect(SOURCE).toContain("MEMORY_INVALID_INPUT");
    expect(SOURCE).not.toContain("MEMORY_DELETE_REASON_INVALID");
    expect(SOURCE).not.toContain("IDEMPOTENCY_CONFLICT");
    expect(SOURCE).not.toContain("entry-state");
    expect(SOURCE).not.toContain("candidate-state");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
