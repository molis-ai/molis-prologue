import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validatePluginManifestIdentityV1 } from "../../../src/plugin/core/domain/manifest-identity.js";

type Expected = Readonly<{
  status: "ok" | "error";
  id?: string;
  version?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-22-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/manifest-identity.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/plugin/core/domain/manifest-identity.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-secrets",
  "extra-skills",
  "empty-id",
  "bad-schema",
  "schema-one",
  "extra-root",
  "empty-version",
] as const;

describe("FX-ITEM-22-013 PluginManifest identity envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-22-013");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validatePluginManifestIdentityV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["schemaVersion", "id", "version"]);
    expect(result.value.schemaVersion).toBe("1");
    expect(result.value.id).toBe(row.expected.id);
    expect(result.value.version).toBe(row.expected.version);
  });

  it("NUL id is PLUGIN_INVALID_MANIFEST", () => {
    expect(
      validatePluginManifestIdentityV1({
        schemaVersion: "1",
        id: "plugin\0local",
        version: "1.0.0",
      }),
    ).toEqual({ status: "error", code: "PLUGIN_INVALID_MANIFEST" });
  });

  it("source does not wrap REQ/classify or persist", () => {
    expect(SOURCE).not.toContain("classifyPluginSecretKindV1");
    expect(SOURCE).not.toContain("classifyPluginSecretSetupStatusV1");
    expect(SOURCE).not.toContain("classifyPluginLifecycleStateV1");
    expect(SOURCE).not.toContain("validatePluginSecretRequirementV1");
    expect(SOURCE).not.toContain("PLUGIN_ID_INVALID");
    expect(SOURCE).not.toContain("PLUGIN_NAME_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
  });
});
