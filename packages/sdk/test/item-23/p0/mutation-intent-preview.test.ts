import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateArtifactMutationIntentPreviewV1 } from "../../../src/artifact/core/domain/mutation-intent-preview.js";
import { validateArtifactMutationIntentExpiryV1 } from "../../../src/artifact/core/domain/mutation-intent-expiry.js";

type Expected = Readonly<{
  status: "ok" | "error";
  intentId?: string;
  artifactId?: string;
  expectedRevision?: string;
  policyRevision?: string;
  expiresAt?: string;
  previewId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-23-023";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-23/mutation-intent-preview.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/artifact/core/domain/mutation-intent-preview.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-persist",
  "missing-preview",
  "missing-expiry",
  "wrong-kind",
  "extra-root",
  "empty-expiry",
] as const;

const LEGAL_EXPIRE = Object.freeze({
  ref: Object.freeze({ kind: "artifact-mutation-intent", id: "mut.note", revision: 1 }),
  artifactRef: Object.freeze({ kind: "artifact", id: "art.note", revision: 1 }),
  expectedRevision: "1",
  policyRevision: "pol.1",
  expiresAt: "exp.1",
});

const LEGAL_PREVIEW = Object.freeze({
  ...LEGAL_EXPIRE,
  previewRef: Object.freeze({ kind: "result-resource", id: "res.1", revision: 1 }),
});

describe("FX-ITEM-23-023 Artifact mutation intent previewRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-23-023");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateArtifactMutationIntentPreviewV1(row.input);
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
    expect(Object.isFrozen(result.value.previewRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "ref",
      "artifactRef",
      "expectedRevision",
      "policyRevision",
      "expiresAt",
      "previewRef",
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
    expect(result.value.expiresAt).toBe(row.expected.expiresAt);
    expect(result.value.previewRef).toEqual({
      kind: "result-resource",
      id: row.expected.previewId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "mutationHash")).toBe(false);
  });

  it("EXPIRE five-key envelope is independently illegal here", () => {
    expect(validateArtifactMutationIntentExpiryV1(LEGAL_EXPIRE).status).toBe("ok");
    expect(validateArtifactMutationIntentPreviewV1(LEGAL_EXPIRE)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    expect(validateArtifactMutationIntentExpiryV1(LEGAL_PREVIEW)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    const result = validateArtifactMutationIntentPreviewV1(LEGAL_PREVIEW);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.previewRef.id).toBe("res.1");
    expect(result.value.expiresAt).toBe("exp.1");
  });

  it("previewRef.revision=-0 is ARTIFACT_SCHEMA_INVALID", () => {
    expect(
      validateArtifactMutationIntentPreviewV1({
        ...LEGAL_PREVIEW,
        previewRef: { kind: "result-resource", id: "res.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "ARTIFACT_SCHEMA_INVALID" });
  });

  it("source calls EXPIRE and does not call POLICY/INTENT/STAMP/ASSET", () => {
    expect(SOURCE).toContain("validateArtifactMutationIntentExpiryV1");
    expect(SOURCE).not.toContain("validateArtifactMutationIntentPolicyV1");
    expect(SOURCE).not.toContain("validateArtifactMutationIntentCoreV1");
    expect(SOURCE).not.toContain("validateArtifactSnapshotStampV1");
    expect(SOURCE).not.toContain("validateArtifactSnapshotAssetV1");
    expect(SOURCE).not.toContain("ARTIFACT_PREVIEW_INVALID");
    expect(SOURCE).not.toContain("ARTIFACT_INTENT_EXPIRED");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("ui-control/domain");
  });
});
