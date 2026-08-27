import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyPluginSecretKindV1 } from "../../../src/plugin/core/domain/secret-kind.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "kind";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-22-009";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/secret-kind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/plugin/core/domain/secret-kind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "environment",
  "credential-file",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-22-001-D classifyPluginSecretKindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-22-009");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("kind");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyPluginSecretKindV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { kind: row.expected.kind },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["kind"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden source/path", () => {
    expect(classifyPluginSecretKindV1({})).toEqual({
      status: "error",
      code: "PLUGIN_INVALID_MANIFEST",
    });
    expect(classifyPluginSecretKindV1({ kind: "" })).toEqual({
      status: "error",
      code: "PLUGIN_INVALID_MANIFEST",
    });
    expect(
      classifyPluginSecretKindV1({
        kind: "environment",
        source: { kind: "plugin" },
      }),
    ).toEqual({ status: "error", code: "PLUGIN_INVALID_MANIFEST" });
    expect(
      classifyPluginSecretKindV1({
        kind: "credential-file",
        path: "/tmp/secret",
      }),
    ).toEqual({ status: "error", code: "PLUGIN_INVALID_MANIFEST" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyPluginSecretKindV1");
    expect(SOURCE).toContain("credential-file");
    expect(SOURCE).toContain("PLUGIN_INVALID_MANIFEST");
    expect(SOURCE).not.toContain("PLUGIN_SECRET_KIND_INVALID");
    expect(SOURCE).not.toContain("PLUGIN_SETUP_REQUIRED");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
