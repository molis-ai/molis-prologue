import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateArtifactSnapshotOwnerV1 } from "../../../src/artifact/core/domain/snapshot-owner.js";
import { validateArtifactSnapshotStampV1 } from "../../../src/artifact/core/domain/snapshot-stamp.js";

type Expected = Readonly<{
  status: "ok" | "error";
  title?: string;
  publication?: string;
  refId?: string;
  appId?: string;
  ownerSubjectId?: string;
  createdAt?: string;
  updatedAt?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-23-020";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-23/snapshot-stamp.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/artifact/core/domain/snapshot-stamp.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-fields",
  "extra-content",
  "missing-created",
  "missing-updated",
  "extra-root",
  "empty-created",
  "empty-updated",
] as const;

const LEGAL_OWNER = Object.freeze({
  typeRef: Object.freeze({ kind: "artifact-type", id: "type.note", revision: 1 }),
  title: "Meeting notes",
  publication: "draft",
  ref: Object.freeze({ kind: "artifact", id: "art.note", revision: 1 }),
  owner: Object.freeze({ appId: "app.local", ownerSubjectId: "user.1" }),
});

const LEGAL_STAMP = Object.freeze({
  ...LEGAL_OWNER,
  createdAt: "created.1",
  updatedAt: "updated.1",
});

describe("FX-ITEM-23-020 Artifact snapshot stamp envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-23-020");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateArtifactSnapshotStampV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.typeRef)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.owner)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "typeRef",
      "title",
      "publication",
      "ref",
      "owner",
      "createdAt",
      "updatedAt",
    ]);
    expect(result.value.title).toBe(row.expected.title);
    expect(result.value.publication).toBe(row.expected.publication);
    expect(result.value.typeRef).toEqual({
      kind: "artifact-type",
      id: "type.note",
      revision: 1,
    });
    expect(result.value.ref).toEqual({
      kind: "artifact",
      id: row.expected.refId,
      revision: 1,
    });
    expect(result.value.owner.appId).toBe(row.expected.appId);
    expect(result.value.owner.ownerSubjectId).toBe(row.expected.ownerSubjectId);
    expect(result.value.createdAt).toBe(row.expected.createdAt);
    expect(result.value.updatedAt).toBe(row.expected.updatedAt);
  });

  it("OWNER five-key envelope is independently illegal here", () => {
    expect(validateArtifactSnapshotOwnerV1(LEGAL_OWNER).status).toBe("ok");
    expect(validateArtifactSnapshotStampV1(LEGAL_OWNER)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    expect(validateArtifactSnapshotOwnerV1(LEGAL_STAMP)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    const result = validateArtifactSnapshotStampV1(LEGAL_STAMP);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.createdAt).toBe("created.1");
    expect(result.value.updatedAt).toBe("updated.1");
  });

  it("createdAt containing NUL is ARTIFACT_SCHEMA_INVALID", () => {
    expect(
      validateArtifactSnapshotStampV1({
        ...LEGAL_STAMP,
        createdAt: "created\0.1",
      }),
    ).toEqual({ status: "error", code: "ARTIFACT_SCHEMA_INVALID" });
  });

  it("source calls OWNER and does not call REF/CORE or invent stamp codes", () => {
    expect(SOURCE).toContain("validateArtifactSnapshotOwnerV1");
    expect(SOURCE).not.toContain("validateArtifactSnapshotRefV1");
    expect(SOURCE).not.toContain("validateArtifactSnapshotCoreV1");
    expect(SOURCE).not.toContain("classifyArtifactPublicationV1");
    expect(SOURCE).not.toContain("validateArtifactMutationIntentCoreV1");
    expect(SOURCE).not.toContain("ARTIFACT_STAMP_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("mcp/domain");
  });
});
