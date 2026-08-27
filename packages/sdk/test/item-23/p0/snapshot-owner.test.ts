import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateArtifactSnapshotOwnerV1 } from "../../../src/artifact/core/domain/snapshot-owner.js";

type Expected = Readonly<{
  status: "ok" | "error";
  title?: string;
  publication?: string;
  refId?: string;
  appId?: string;
  ownerSubjectId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-23-017";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-23/snapshot-owner.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/artifact/core/domain/snapshot-owner.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-fields",
  "extra-content",
  "missing-owner",
  "empty-app",
  "extra-owner",
  "extra-root",
  "empty-subject",
] as const;

describe("FX-ITEM-23-017 Artifact snapshot owner envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-23-017");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateArtifactSnapshotOwnerV1(row.input);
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
    expect(Object.keys(result.value)).toEqual(["typeRef", "title", "publication", "ref", "owner"]);
    expect(Object.keys(result.value.owner)).toEqual(["appId", "ownerSubjectId"]);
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
  });

  it("NUL appId and empty title pass REF error through", () => {
    expect(
      validateArtifactSnapshotOwnerV1({
        typeRef: { kind: "artifact-type", id: "type.note", revision: 1 },
        title: "Meeting notes",
        publication: "draft",
        ref: { kind: "artifact", id: "art.note", revision: 1 },
        owner: { appId: "app\0local", ownerSubjectId: "user.1" },
      }),
    ).toEqual({ status: "error", code: "ARTIFACT_SCHEMA_INVALID" });
    expect(
      validateArtifactSnapshotOwnerV1({
        typeRef: { kind: "artifact-type", id: "type.note", revision: 1 },
        title: "",
        publication: "draft",
        ref: { kind: "artifact", id: "art.note", revision: 1 },
        owner: { appId: "app.local", ownerSubjectId: "user.1" },
      }),
    ).toEqual({ status: "error", code: "ARTIFACT_SCHEMA_INVALID" });
  });

  it("source calls REF and does not invent OWNER_INVALID or wrap CORE", () => {
    expect(SOURCE).toContain("validateArtifactSnapshotRefV1");
    expect(SOURCE).not.toContain("validateArtifactSnapshotCoreV1");
    expect(SOURCE).not.toContain("classifyArtifactPublicationV1");
    expect(SOURCE).not.toContain("ARTIFACT_OWNER_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("persist");
  });
});
