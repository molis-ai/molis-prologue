import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateArtifactMutationIntentCoreV1 } from "../../../src/artifact/core/domain/mutation-intent-core.js";
import { validateArtifactMutationIntentPolicyV1 } from "../../../src/artifact/core/domain/mutation-intent-policy.js";

type Expected = Readonly<{
  status: "ok" | "error";
  intentId?: string;
  artifactId?: string;
  expectedRevision?: string;
  policyRevision?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-23-019";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-23/mutation-intent-policy.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/artifact/core/domain/mutation-intent-policy.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-expires",
  "missing-policy",
  "empty-policy",
  "wrong-kind",
  "extra-root",
  "empty-id",
] as const;

const LEGAL_INTENT = Object.freeze({
  ref: Object.freeze({ kind: "artifact-mutation-intent", id: "mut.note", revision: 1 }),
  artifactRef: Object.freeze({ kind: "artifact", id: "art.note", revision: 1 }),
  expectedRevision: "1",
});

const LEGAL_POLICY = Object.freeze({
  ...LEGAL_INTENT,
  policyRevision: "pol.1",
});

describe("FX-ITEM-23-019 Artifact mutation intent policyRevision", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-23-019");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateArtifactMutationIntentPolicyV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.artifactRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "ref",
      "artifactRef",
      "expectedRevision",
      "policyRevision",
    ]);
    expect(result.value.ref).toEqual({
      kind: "artifact-mutation-intent",
      id: row.expected.intentId,
      revision: 1,
    });
    expect(result.value.artifactRef).toEqual({
      kind: "artifact",
      id: row.expected.artifactId,
      revision: 1,
    });
    expect(result.value.expectedRevision).toBe(row.expected.expectedRevision);
    expect(result.value.policyRevision).toBe(row.expected.policyRevision);
  });

  it("INTENT three-key envelope is independently illegal here", () => {
    expect(validateArtifactMutationIntentCoreV1(LEGAL_INTENT).status).toBe("ok");
    expect(validateArtifactMutationIntentPolicyV1(LEGAL_INTENT)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    expect(validateArtifactMutationIntentCoreV1(LEGAL_POLICY)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    const result = validateArtifactMutationIntentPolicyV1(LEGAL_POLICY);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.policyRevision).toBe("pol.1");
  });

  it("numeric policyRevision is ARTIFACT_SCHEMA_INVALID", () => {
    expect(
      validateArtifactMutationIntentPolicyV1({
        ...LEGAL_POLICY,
        policyRevision: 1,
      }),
    ).toEqual({ status: "error", code: "ARTIFACT_SCHEMA_INVALID" });
  });

  it("source calls INTENT and does not invent policy codes or ExactRef readers", () => {
    expect(SOURCE).toContain("validateArtifactMutationIntentCoreV1");
    expect(SOURCE).not.toContain("validateArtifactSnapshotOwnerV1");
    expect(SOURCE).not.toContain("validateArtifactSnapshotRefV1");
    expect(SOURCE).not.toContain("validateArtifactSnapshotCoreV1");
    expect(SOURCE).not.toContain("ARTIFACT_POLICY_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("mcp/domain");
    expect(SOURCE).not.toContain("ui-control/domain");
    expect(SOURCE).not.toContain("readExactRef");
  });
});
