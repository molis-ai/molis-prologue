import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateArtifactMutationIntentCoreV1 } from "../../../src/artifact/core/domain/mutation-intent-core.js";
import { validateArtifactMutationIntentExpiryV1 } from "../../../src/artifact/core/domain/mutation-intent-expiry.js";
import { validateArtifactMutationIntentJoinV1 } from "../../../src/artifact/core/domain/mutation-intent-join.js";
import { validateArtifactMutationIntentPolicyV1 } from "../../../src/artifact/core/domain/mutation-intent-policy.js";
import { validateArtifactMutationIntentPreviewV1 } from "../../../src/artifact/core/domain/mutation-intent-preview.js";

type Expected = Readonly<{
  status: "ok" | "error";
  intentId?: string;
  artifactId?: string;
  expectedRevision?: string;
  policyRevision?: string;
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
  fixtureId: "FX-ITEM-23-024";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-23/mutation-intent-join.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/artifact/core/domain/mutation-intent-join.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-expire",
  "extra-hash",
  "missing-preview",
  "missing-policy",
  "wrong-kind",
  "extra-root",
  "extra-persist",
] as const;

const LEGAL_INTENT = Object.freeze({
  ref: Object.freeze({ kind: "artifact-mutation-intent" as const, id: "mut.note", revision: 1 }),
  artifactRef: Object.freeze({ kind: "artifact" as const, id: "art.note", revision: 1 }),
  expectedRevision: "1",
});

const LEGAL_POLICY = Object.freeze({
  ...LEGAL_INTENT,
  policyRevision: "pol.1",
});

const LEGAL_PREVIEW_REF = Object.freeze({
  kind: "result-resource" as const,
  id: "res.1",
  revision: 1,
});

const LEGAL_JOIN = Object.freeze({
  ...LEGAL_POLICY,
  previewRef: LEGAL_PREVIEW_REF,
});

const LEGAL_EXPIRE = Object.freeze({
  ...LEGAL_POLICY,
  expiresAt: "exp.1",
});

const LEGAL_PREVIEW = Object.freeze({
  ...LEGAL_EXPIRE,
  previewRef: LEGAL_PREVIEW_REF,
});

describe("FX-ITEM-23-024 Artifact mutation intent POLICY+previewRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-23-024");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateArtifactMutationIntentJoinV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("ARTIFACT_JOIN_INVALID");
      expect(result.status === "error" && result.code).not.toBe("ARTIFACT_PREVIEW_INVALID");
      expect(result.status === "error" && result.code).not.toBe("ARTIFACT_POLICY_INVALID");
      expect(result.status === "error" && result.code).not.toBe("ARTIFACT_INTENT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("ARTIFACT_INTENT_EXPIRED");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.previewRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "ref",
      "artifactRef",
      "expectedRevision",
      "policyRevision",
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
    expect(result.value.previewRef).toEqual({
      kind: "result-resource",
      id: row.expected.previewId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "expiresAt")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "mutationHash")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
  });

  it("POLICY four-key, EXPIRE five-key, PREVIEW six-key and INTENT three-key envelopes are independently illegal here", () => {
    expect(validateArtifactMutationIntentCoreV1(LEGAL_INTENT).status).toBe("ok");
    expect(validateArtifactMutationIntentPolicyV1(LEGAL_POLICY).status).toBe("ok");
    expect(validateArtifactMutationIntentExpiryV1(LEGAL_EXPIRE).status).toBe("ok");
    expect(validateArtifactMutationIntentPreviewV1(LEGAL_PREVIEW).status).toBe("ok");
    expect(validateArtifactMutationIntentJoinV1(LEGAL_INTENT)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    expect(validateArtifactMutationIntentJoinV1(LEGAL_POLICY)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    expect(validateArtifactMutationIntentJoinV1(LEGAL_EXPIRE)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    expect(validateArtifactMutationIntentJoinV1(LEGAL_PREVIEW)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    expect(validateArtifactMutationIntentPolicyV1(LEGAL_JOIN)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    const result = validateArtifactMutationIntentJoinV1(LEGAL_JOIN);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.previewRef).toEqual(LEGAL_PREVIEW_REF);
    expect(result.value.policyRevision).toBe("pol.1");
  });

  it("previewRef.revision=-0 is ARTIFACT_SCHEMA_INVALID", () => {
    expect(
      validateArtifactMutationIntentJoinV1({
        ...LEGAL_JOIN,
        previewRef: { kind: "result-resource", id: "res.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "ARTIFACT_SCHEMA_INVALID" });
  });

  it("source extracts POLICY and does not invent join codes", () => {
    expect(SOURCE).toContain("validateArtifactMutationIntentPolicyV1");
    expect(SOURCE).not.toContain("validateArtifactMutationIntentExpiryV1");
    expect(SOURCE).not.toContain("validateArtifactMutationIntentPreviewV1");
    expect(SOURCE).not.toContain("validateArtifactMutationIntentCoreV1");
    expect(SOURCE).not.toContain("validateArtifactSnapshotAssetV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("ARTIFACT_JOIN_INVALID");
    expect(SOURCE).not.toContain("ARTIFACT_PREVIEW_INVALID");
    expect(SOURCE).not.toContain("ARTIFACT_INTENT_EXPIRED");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("hooks/domain");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("ui-control/domain");
  });
});
