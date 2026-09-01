import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyArtifactPublicationV1 } from "../../../src/artifact/core/domain/publication.js";

type Expected = Readonly<{
  status: "ok" | "error";
  publication?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "publication";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-23-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-23/publication.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/artifact/core/domain/publication.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["draft", "published", "archived", "unknown-literal", "extra-key"]);

describe("WO-ITEM-23-001-C classifyArtifactPublicationV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-23-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("publication");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyArtifactPublicationV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { publication: row.expected.publication },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["publication"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden fields extra-key", () => {
    expect(classifyArtifactPublicationV1({})).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    expect(classifyArtifactPublicationV1({ publication: "" })).toEqual({
      status: "error",
      code: "ARTIFACT_SCHEMA_INVALID",
    });
    expect(
      classifyArtifactPublicationV1({
        publication: "draft",
        fields: {},
      }),
    ).toEqual({ status: "error", code: "ARTIFACT_SCHEMA_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyArtifactPublicationV1");
    expect(SOURCE).toContain("draft");
    expect(SOURCE).toContain("published");
    expect(SOURCE).toContain("archived");
    expect(SOURCE).toContain("ARTIFACT_SCHEMA_INVALID");
    expect(SOURCE).not.toContain("ARTIFACT_PUBLICATION_INVALID");
    expect(SOURCE).not.toContain("ARTIFACT_TYPE_UNKNOWN");
    expect(SOURCE).not.toContain("ARTIFACT_RELATION_INVALID");
    expect(SOURCE).not.toContain("memory");
    expect(SOURCE).not.toContain("context-source");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
