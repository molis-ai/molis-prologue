import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateArtifactSnapshotCoreV1 } from "../../../src/artifact/core/domain/snapshot-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  publication?: string;
  title?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-23-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-23/snapshot-core.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/artifact/core/domain/snapshot-core.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-draft",
  "legal-archived",
  "unknown-publication",
  "extra-fields",
  "empty-title",
  "wrong-kind",
  "empty-id",
  "extra-root",
] as const;

describe("FX-ITEM-23-015 Artifact snapshot core envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-23-015");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateArtifactSnapshotCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.typeRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["typeRef", "title", "publication"]);
    expect(result.value.publication).toBe(row.expected.publication);
    expect(result.value.title).toBe(row.expected.title);
    expect(result.value.typeRef).toEqual({
      kind: "artifact-type",
      id: "type.note",
      revision: 1,
    });
  });

  it("NUL title and -0 revision are ARTIFACT_SCHEMA_INVALID", () => {
    expect(
      validateArtifactSnapshotCoreV1({
        typeRef: { kind: "artifact-type", id: "type.note", revision: 1 },
        title: "Meeting\0notes",
        publication: "draft",
      }),
    ).toEqual({ status: "error", code: "ARTIFACT_SCHEMA_INVALID" });
    expect(
      validateArtifactSnapshotCoreV1({
        typeRef: { kind: "artifact-type", id: "type.note", revision: -0 },
        title: "Meeting notes",
        publication: "draft",
      }),
    ).toEqual({ status: "error", code: "ARTIFACT_SCHEMA_INVALID" });
  });

  it("source calls 001-C and does not invent TYPE_UNKNOWN or persist", () => {
    expect(SOURCE).toContain("classifyArtifactPublicationV1");
    expect(SOURCE).not.toContain("ARTIFACT_TYPE_UNKNOWN");
    expect(SOURCE).not.toContain("ARTIFACT_TITLE_INVALID");
    expect(SOURCE).not.toContain("ARTIFACT_PUBLICATION_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
