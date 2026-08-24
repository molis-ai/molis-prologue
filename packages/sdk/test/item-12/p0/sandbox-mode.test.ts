import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySandboxModeV1 } from "../../../src/policy/core/domain/sandbox-mode.js";

type Expected = Readonly<{
  status: "ok" | "error";
  sandboxMode?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "sandbox-mode";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-12-009";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/sandbox-mode.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/policy/core/domain/sandbox-mode.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "read_only",
  "workspace_write",
  "danger_full_access",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-12-001-A classifySandboxModeV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-009");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("sandbox-mode");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifySandboxModeV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { sandboxMode: row.expected.sandboxMode },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["sandboxMode"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden lease extra-key", () => {
    expect(classifySandboxModeV1({})).toEqual({
      status: "error",
      code: "POLICY_INPUT_INVALID",
    });
    expect(classifySandboxModeV1({ sandboxMode: "" })).toEqual({
      status: "error",
      code: "POLICY_INPUT_INVALID",
    });
    expect(
      classifySandboxModeV1({
        sandboxMode: "workspace_write",
        lease: "x",
      }),
    ).toEqual({ status: "error", code: "POLICY_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifySandboxModeV1");
    expect(SOURCE).toContain("read_only");
    expect(SOURCE).toContain("workspace_write");
    expect(SOURCE).toContain("danger_full_access");
    expect(SOURCE).toContain("POLICY_INPUT_INVALID");
    expect(SOURCE).not.toContain("SANDBOX_MODE_INVALID");
    expect(SOURCE).not.toContain("profile");
    expect(SOURCE).not.toContain("hard-deny");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
