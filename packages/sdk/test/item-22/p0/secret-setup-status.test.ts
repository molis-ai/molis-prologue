import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyPluginSecretSetupStatusV1 } from "../../../src/plugin/core/domain/secret-setup-status.js";

type Expected = Readonly<{
  status: "ok" | "error";
  setupStatus?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "setup-status";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-22-010";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/secret-setup-status.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/plugin/core/domain/secret-setup-status.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "configured",
  "missing",
  "denied",
  "unavailable",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-22-001-E classifyPluginSecretSetupStatusV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-22-010");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("setup-status");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyPluginSecretSetupStatusV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { status: row.expected.setupStatus },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["status"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden value", () => {
    expect(classifyPluginSecretSetupStatusV1({})).toEqual({
      status: "error",
      code: "PLUGIN_INVALID_MANIFEST",
    });
    expect(classifyPluginSecretSetupStatusV1({ status: "" })).toEqual({
      status: "error",
      code: "PLUGIN_INVALID_MANIFEST",
    });
    expect(
      classifyPluginSecretSetupStatusV1({
        status: "configured",
        value: "secret",
      }),
    ).toEqual({ status: "error", code: "PLUGIN_INVALID_MANIFEST" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyPluginSecretSetupStatusV1");
    expect(SOURCE).toContain("configured");
    expect(SOURCE).toContain("missing");
    expect(SOURCE).toContain("denied");
    expect(SOURCE).toContain("unavailable");
    expect(SOURCE).toContain("PLUGIN_INVALID_MANIFEST");
    expect(SOURCE).not.toContain("PLUGIN_SETUP_STATUS_INVALID");
    expect(SOURCE).not.toContain("PLUGIN_SETUP_REQUIRED");
    expect(SOURCE).not.toContain("secret-kind");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
