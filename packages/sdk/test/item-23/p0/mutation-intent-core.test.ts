import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateArtifactMutationIntentCoreV1 } from "../../../src/artifact/core/domain/mutation-intent-core.js";
import { validateArtifactSnapshotOwnerV1 } from "../../../src/artifact/core/domain/snapshot-owner.js";

type Expected = Readonly<{
  status: "ok" | "error";
  intentId?: string;
  artifactId?: string;
  expectedRevision?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-23-018";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-23/mutation-intent-core.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/artifact/core/domain/mutation-intent-core.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-expires",
  "missing-ref",
  "missing-revision",
  "wrong-kind",
  "extra-root",
  "empty-id",
] as const;

const LEGAL_INTENT = Object.freeze({
  ref: Object.freeze({ kind: "artifact-mutation-intent", id: "mut.note", revision: 1 }),
  artifactRef: Object.freeze({ kind: "artifact", id: "art.note", revision: 1 }),
  expectedRevision: "1",
});

const LEGAL_OWNER = Object.freeze({
  typeRef: Object.freeze({ kind: "artifact-type", id: "type.note", revision: 1 }),
  title: "Meeting notes",
  publication: "draft",
  ref: Object.freeze({ kind: "artifact", id: "art.note", revision: 1 }),
  owner: Object.freeze({ appId: "app.local", ownerSubjectId: "user.1" }),
});

describe("FX-ITEM-23-018 Artifact mutation intent core", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-23-018");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateArtifactMutationIntentCoreV1(row.input);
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
    expect(Object.keys(result.value)).toEqual(["ref", "artifactRef", "expectedRevision"]);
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
  });

  it("OWNER five-key envelope is independently illegal here", () => {
    expect(validateArtifactSnapshotOwnerV1(LEGAL_OWNER).status).toBe("ok");
    expect(validateArtifactMutationIntentCoreV1(LEGAL_OWNER)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    expect(validateArtifactSnapshotOwnerV1(LEGAL_INTENT)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    const result = validateArtifactMutationIntentCoreV1(LEGAL_INTENT);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.expectedRevision).toBe("1");
  });

  it("ref.revision=-0 is ARTIFACT_SCHEMA_INVALID", () => {
    expect(
      validateArtifactMutationIntentCoreV1({
        ...LEGAL_INTENT,
        ref: { kind: "artifact-mutation-intent", id: "mut.note", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "ARTIFACT_SCHEMA_INVALID" });
  });

  it("numeric expectedRevision is ARTIFACT_SCHEMA_INVALID", () => {
    expect(
      validateArtifactMutationIntentCoreV1({
        ...LEGAL_INTENT,
        expectedRevision: 1,
      }),
    ).toEqual({ status: "error", code: "ARTIFACT_SCHEMA_INVALID" });
  });

  it("source does not call OWNER or invent intent codes", () => {
    expect(SOURCE).not.toContain("validateArtifactSnapshotOwnerV1");
    expect(SOURCE).not.toContain("validateArtifactSnapshotRefV1");
    expect(SOURCE).not.toContain("validateArtifactSnapshotCoreV1");
    expect(SOURCE).not.toContain("ARTIFACT_INTENT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("mcp/domain");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
  });
});
