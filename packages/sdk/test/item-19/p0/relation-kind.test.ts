import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyMemoryArtifactRelationKindV1 } from "../../../src/memory/core/domain/relation-kind.js";

type Expected = Readonly<{
  status: "ok" | "error";
  relationKind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "relation-kind";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-19/relation-kind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/memory/core/domain/relation-kind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "evidence",
  "source",
  "derived-from",
  "related",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-19-001-G classifyMemoryArtifactRelationKindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-015");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("relation-kind");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyMemoryArtifactRelationKindV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { relationKind: row.expected.relationKind },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["relationKind"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden state/artifactRef", () => {
    expect(classifyMemoryArtifactRelationKindV1({})).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(classifyMemoryArtifactRelationKindV1({ relationKind: "" })).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(
      classifyMemoryArtifactRelationKindV1({
        relationKind: "evidence",
        state: "active",
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
    expect(
      classifyMemoryArtifactRelationKindV1({
        relationKind: "source",
        artifactRef: "artifact-1",
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyMemoryArtifactRelationKindV1");
    expect(SOURCE).toContain("derived-from");
    expect(SOURCE).toContain("MEMORY_INVALID_INPUT");
    expect(SOURCE).not.toContain("MEMORY_RELATION_KIND_INVALID");
    expect(SOURCE).not.toContain("MEMORY_ARTIFACT_RELATION_DENIED");
    expect(SOURCE).not.toContain("stale");
    expect(SOURCE).not.toContain("revoked");
    expect(SOURCE).not.toContain("entry-state");
    expect(SOURCE).not.toContain("scope-delete-reason");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
