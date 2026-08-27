import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyContextProvenanceKindV1 } from "../../../src/agent/core/domain/provenance-kind.js";

type Expected = Readonly<{
  status: "ok" | "error";
  provenanceKind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "provenance-kind";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-11-011";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-11/provenance-kind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/provenance-kind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "explicit-resource",
  "authorized-root",
  "memory",
  "transcript",
  "rule",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-11-001-C classifyContextProvenanceKindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-11-011");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("provenance-kind");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyContextProvenanceKindV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { provenanceKind: row.expected.provenanceKind },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["provenanceKind"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, explicitResource/source literals, and forbidden fingerprint extra-key", () => {
    expect(classifyContextProvenanceKindV1({})).toEqual({
      status: "error",
      code: "CONTEXT_PACK_INPUT_INVALID",
    });
    expect(classifyContextProvenanceKindV1({ provenanceKind: "" })).toEqual({
      status: "error",
      code: "CONTEXT_PACK_INPUT_INVALID",
    });
    expect(classifyContextProvenanceKindV1({ provenanceKind: "explicitResource" })).toEqual({
      status: "error",
      code: "CONTEXT_PACK_INPUT_INVALID",
    });
    expect(classifyContextProvenanceKindV1({ provenanceKind: "source" })).toEqual({
      status: "error",
      code: "CONTEXT_PACK_INPUT_INVALID",
    });
    expect(
      classifyContextProvenanceKindV1({
        provenanceKind: "rule",
        fingerprint: "sha256:00",
      }),
    ).toEqual({ status: "error", code: "CONTEXT_PACK_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyContextProvenanceKindV1");
    expect(SOURCE).toContain("explicit-resource");
    expect(SOURCE).toContain("authorized-root");
    expect(SOURCE).toContain("CONTEXT_PACK_INPUT_INVALID");
    expect(SOURCE).not.toContain("CONTEXT_PROVENANCE_INVALID");
    expect(SOURCE).not.toContain("context-pack.ts");
    expect(SOURCE).not.toContain("classification.ts");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
