import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyPluginLifecycleStateV1 } from "../../../src/plugin/core/domain/lifecycle-state.js";

type Expected = Readonly<{
  status: "ok" | "error";
  state?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "lifecycle-state";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-22-011";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/lifecycle-state.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/plugin/core/domain/lifecycle-state.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "installed-disabled",
  "enabled",
  "disabled",
  "uninstalled",
  "reconciliation-required",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-22-001-F classifyPluginLifecycleStateV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-22-011");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("lifecycle-state");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyPluginLifecycleStateV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { state: row.expected.state },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["state"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, inspected, and forbidden kind extra-key", () => {
    expect(classifyPluginLifecycleStateV1({})).toEqual({
      status: "error",
      code: "PLUGIN_INVALID_MANIFEST",
    });
    expect(classifyPluginLifecycleStateV1({ state: "" })).toEqual({
      status: "error",
      code: "PLUGIN_INVALID_MANIFEST",
    });
    expect(classifyPluginLifecycleStateV1({ state: "inspected" })).toEqual({
      status: "error",
      code: "PLUGIN_INVALID_MANIFEST",
    });
    expect(
      classifyPluginLifecycleStateV1({
        state: "enabled",
        kind: "environment",
      }),
    ).toEqual({ status: "error", code: "PLUGIN_INVALID_MANIFEST" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyPluginLifecycleStateV1");
    expect(SOURCE).toContain("installed-disabled");
    expect(SOURCE).toContain("enabled");
    expect(SOURCE).toContain("disabled");
    expect(SOURCE).toContain("uninstalled");
    expect(SOURCE).toContain("reconciliation-required");
    expect(SOURCE).toContain("PLUGIN_INVALID_MANIFEST");
    expect(SOURCE).not.toContain("PLUGIN_LIFECYCLE_INVALID");
    expect(SOURCE).not.toContain("PLUGIN_RECONCILIATION_REQUIRED");
    expect(SOURCE).not.toContain("PLUGIN_IN_USE");
    expect(SOURCE).not.toContain("PLUGIN_ACTIVATION_FAILED");
    expect(SOURCE).not.toContain("secret-kind");
    expect(SOURCE).not.toContain("secret-setup-status");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
