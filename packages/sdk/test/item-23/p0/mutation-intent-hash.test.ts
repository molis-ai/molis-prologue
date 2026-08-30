import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateArtifactMutationIntentHashV1 } from "../../../src/artifact/core/domain/mutation-intent-hash.js";
import { validateArtifactMutationIntentJoinV1 } from "../../../src/artifact/core/domain/mutation-intent-join.js";
import { validateArtifactMutationIntentPreviewV1 } from "../../../src/artifact/core/domain/mutation-intent-preview.js";

type Expected = Readonly<{
  status: "ok" | "error";
  intentId?: string;
  artifactId?: string;
  expectedRevision?: string;
  policyRevision?: string;
  previewId?: string;
  mutationHash?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-23-025";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-23/mutation-intent-hash.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/artifact/core/domain/mutation-intent-hash.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-persist",
  "missing-hash",
  "missing-preview",
  "empty-hash",
  "extra-expire",
  "extra-execute",
] as const;

const LEGAL_POLICY = Object.freeze({
  ref: Object.freeze({ kind: "artifact-mutation-intent" as const, id: "mut.note", revision: 1 }),
  artifactRef: Object.freeze({ kind: "artifact" as const, id: "art.note", revision: 1 }),
  expectedRevision: "1",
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
const LEGAL_HASH = Object.freeze({
  ...LEGAL_JOIN,
  mutationHash: "hash.1",
});
const LEGAL_PREVIEW = Object.freeze({
  ...LEGAL_POLICY,
  expiresAt: "exp.1",
  previewRef: LEGAL_PREVIEW_REF,
});

describe("FX-ITEM-23-025 Artifact mutation intent JOIN+mutationHash envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-23-025");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateArtifactMutationIntentHashV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).toBe("ARTIFACT_SCHEMA_INVALID");
      expect(result.status === "error" && result.code).not.toBe("ARTIFACT_HASH_INVALID");
      expect(result.status === "error" && result.code).not.toBe("ARTIFACT_DIGEST_INVALID");
      expect(result.status === "error" && result.code).not.toBe("ARTIFACT_JOIN_INVALID");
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
      "mutationHash",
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
    expect(result.value.mutationHash).toBe(row.expected.mutationHash);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "expiresAt")).toBe(false);
  });

  it("JOIN five-key and HASH six-key envelopes are independently illegal across siblings", () => {
    const joined = validateArtifactMutationIntentJoinV1(LEGAL_JOIN);
    expect(joined.status).toBe("ok");
    expect(validateArtifactMutationIntentHashV1(LEGAL_JOIN)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    const hashed = validateArtifactMutationIntentHashV1(LEGAL_HASH);
    expect(hashed.status).toBe("ok");
    if (hashed.status !== "ok") throw new Error("expected ok");
    expect(hashed.value.mutationHash).toBe("hash.1");
    expect(Object.keys(hashed.value)).toEqual([
      "ref",
      "artifactRef",
      "expectedRevision",
      "policyRevision",
      "previewRef",
      "mutationHash",
    ]);
    expect(validateArtifactMutationIntentJoinV1(LEGAL_HASH)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
  });

  it("PREVIEW six-key envelope is ARTIFACT_SCHEMA_INVALID", () => {
    const previewed = validateArtifactMutationIntentPreviewV1(LEGAL_PREVIEW);
    expect(previewed.status).toBe("ok");
    expect(validateArtifactMutationIntentHashV1(LEGAL_PREVIEW)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
  });

  it("UTF-8 257 hash is ARTIFACT_SCHEMA_INVALID", () => {
    expect(
      validateArtifactMutationIntentHashV1({
        ...LEGAL_HASH,
        mutationHash: "a".repeat(257),
      }),
    ).toEqual({ status: "error", code: "ARTIFACT_SCHEMA_INVALID" });
  });

  it("NUL hash is ARTIFACT_SCHEMA_INVALID", () => {
    expect(
      validateArtifactMutationIntentHashV1({
        ...LEGAL_HASH,
        mutationHash: "hash\0.1",
      }),
    ).toEqual({ status: "error", code: "ARTIFACT_SCHEMA_INVALID" });
  });

  it("unpaired surrogate hash is ARTIFACT_SCHEMA_INVALID", () => {
    expect(
      validateArtifactMutationIntentHashV1({
        ...LEGAL_HASH,
        mutationHash: "hash.\uD800",
      }),
    ).toEqual({ status: "error", code: "ARTIFACT_SCHEMA_INVALID" });
  });

  it("source extracts JOIN, leftover-pins mutationHash locally, and does not invent digest", () => {
    expect(SOURCE).toContain("validateArtifactMutationIntentJoinV1");
    expect(SOURCE).not.toContain("validateArtifactMutationIntentPreviewV1");
    expect(SOURCE).not.toContain("validateArtifactMutationIntentExpiryV1");
    expect(SOURCE).not.toContain("validateArtifactMutationIntentPolicyV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("ARTIFACT_HASH_INVALID");
    expect(SOURCE).not.toContain("ARTIFACT_DIGEST_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../agent");
    expect(SOURCE).not.toContain("hooks/domain");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("session/domain");
  });
});
