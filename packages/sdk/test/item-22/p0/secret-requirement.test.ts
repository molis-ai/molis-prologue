import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validatePluginSecretRequirementV1 } from "../../../src/plugin/core/domain/secret-requirement.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: string;
  sourceKind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-22-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/secret-requirement.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/plugin/core/domain/secret-requirement.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-plugin-env",
  "legal-skill-file",
  "unknown-kind",
  "extra-value",
  "empty-id",
  "required-one",
  "source-path",
  "skill-kind-tool",
] as const;

describe("FX-ITEM-22-012 PluginSecretRequirement envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-22-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validatePluginSecretRequirementV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.source)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "id",
      "source",
      "kind",
      "injectionName",
      "required",
      "setupHintCode",
    ]);
    expect(result.value.kind).toBe(row.expected.kind);
    if (row.expected.sourceKind === "plugin") {
      expect(result.value.source).toEqual({ kind: "plugin" });
      expect(Object.keys(result.value.source)).toEqual(["kind"]);
    } else {
      expect("skillRef" in result.value.source).toBe(true);
      if (!("skillRef" in result.value.source)) return;
      expect(Object.isFrozen(result.value.source.skillRef)).toBe(true);
      expect(Object.keys(result.value.source)).toEqual(["skillRef", "requirementId"]);
      expect(Object.keys(result.value.source.skillRef)).toEqual(["kind", "id", "revision"]);
      expect(result.value.source.skillRef.kind).toBe("skill");
    }
  });

  it("revision -0 is PLUGIN_INVALID_MANIFEST", () => {
    const result = validatePluginSecretRequirementV1({
      id: "skill-cert",
      source: {
        skillRef: { kind: "skill", id: "skill.writer", revision: -0 },
        requirementId: "writer-cert",
      },
      kind: "credential-file",
      injectionName: "WRITER_CERT",
      required: false,
      setupHintCode: "setup.writer",
    });
    expect(result).toEqual({ status: "error", code: "PLUGIN_INVALID_MANIFEST" });
  });

  it("source calls 001-D and does not inject or invent digest", () => {
    expect(SOURCE).toContain("classifyPluginSecretKindV1");
    expect(SOURCE).not.toContain("classifyPluginSecretSetupStatusV1");
    expect(SOURCE).not.toContain("classifyPluginLifecycleStateV1");
    expect(SOURCE).not.toContain("PLUGIN_SECRET_REQUIREMENT_INVALID");
    expect(SOURCE).not.toContain("PLUGIN_SETUP_REQUIRED");
    expect(SOURCE).not.toContain("PLUGIN_SECRET_REQUIREMENT_CONFLICT");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
  });
});
