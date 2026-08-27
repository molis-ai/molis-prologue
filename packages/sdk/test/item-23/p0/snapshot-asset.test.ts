import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateArtifactSnapshotAssetV1 } from "../../../src/artifact/core/domain/snapshot-asset.js";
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
  contentId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-23-022";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-23/snapshot-asset.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/artifact/core/domain/snapshot-asset.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-fields",
  "extra-persist",
  "missing-content",
  "missing-created",
  "wrong-kind",
  "extra-root",
  "empty-created",
] as const;

const LEGAL_STAMP = Object.freeze({
  typeRef: Object.freeze({ kind: "artifact-type", id: "type.note", revision: 1 }),
  title: "Meeting notes",
  publication: "draft",
  ref: Object.freeze({ kind: "artifact", id: "art.note", revision: 1 }),
  owner: Object.freeze({ appId: "app.local", ownerSubjectId: "user.1" }),
  createdAt: "created.1",
  updatedAt: "updated.1",
});

const LEGAL_ASSET = Object.freeze({
  ...LEGAL_STAMP,
  contentRef: Object.freeze({ kind: "result-resource", id: "res.1", revision: 1 }),
});

describe("FX-ITEM-23-022 Artifact snapshot contentRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-23-022");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateArtifactSnapshotAssetV1(row.input);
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
    expect(Object.isFrozen(result.value.contentRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "typeRef",
      "title",
      "publication",
      "ref",
      "owner",
      "createdAt",
      "updatedAt",
      "contentRef",
    ]);
    expect(result.value.title).toBe(row.expected.title);
    expect(result.value.publication).toBe(row.expected.publication);
    expect(result.value.ref).toEqual({
      kind: "artifact",
      id: row.expected.refId,
      revision: 1,
    });
    expect(result.value.owner).toEqual({
      appId: row.expected.appId,
      ownerSubjectId: row.expected.ownerSubjectId,
    });
    expect(result.value.createdAt).toBe(row.expected.createdAt);
    expect(result.value.updatedAt).toBe(row.expected.updatedAt);
    expect(result.value.contentRef).toEqual({
      kind: "result-resource",
      id: row.expected.contentId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "fields")).toBe(false);
  });

  it("STAMP seven-key envelope is independently illegal here", () => {
    expect(validateArtifactSnapshotStampV1(LEGAL_STAMP).status).toBe("ok");
    expect(validateArtifactSnapshotAssetV1(LEGAL_STAMP)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    expect(validateArtifactSnapshotStampV1(LEGAL_ASSET)).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    const result = validateArtifactSnapshotAssetV1(LEGAL_ASSET);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.contentRef.id).toBe("res.1");
    expect(result.value.createdAt).toBe("created.1");
  });

  it("contentRef.revision=-0 is ARTIFACT_SCHEMA_INVALID", () => {
    expect(
      validateArtifactSnapshotAssetV1({
        ...LEGAL_ASSET,
        contentRef: { kind: "result-resource", id: "res.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "ARTIFACT_SCHEMA_INVALID" });
  });

  it("source calls STAMP and does not call OWNER/REF/CORE/EXPIRE", () => {
    expect(SOURCE).toContain("validateArtifactSnapshotStampV1");
    expect(SOURCE).not.toContain("validateArtifactSnapshotOwnerV1");
    expect(SOURCE).not.toContain("validateArtifactSnapshotRefV1");
    expect(SOURCE).not.toContain("validateArtifactSnapshotCoreV1");
    expect(SOURCE).not.toContain("validateArtifactMutationIntentExpiryV1");
    expect(SOURCE).not.toContain("ARTIFACT_ASSET_INVALID");
    expect(SOURCE).not.toContain("ARTIFACT_CONTENT_INVALID");
    expect(SOURCE).not.toContain("ARTIFACT_STAMP_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("plugin/domain");
  });
});
