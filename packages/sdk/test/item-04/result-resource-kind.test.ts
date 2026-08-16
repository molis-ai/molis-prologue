import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyResultResourceKindV1 } from "../../src/session/domain/result-resource-kind.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "result-resource-kind";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-029";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/result-resource-kind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/result-resource-kind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "text",
  "binary",
  "json",
  "multimodal",
  "evidence",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-04-007-D classifyResultResourceKindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-029");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("result-resource-kind");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyResultResourceKindV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { kind: row.expected.kind },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["kind"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, blob/mime literals, and forbidden digest extra-key", () => {
    expect(classifyResultResourceKindV1({})).toEqual({
      status: "error",
      code: "RESOURCE_INVALID",
    });
    expect(classifyResultResourceKindV1({ kind: "" })).toEqual({
      status: "error",
      code: "RESOURCE_INVALID",
    });
    expect(classifyResultResourceKindV1({ kind: "blob" })).toEqual({
      status: "error",
      code: "RESOURCE_INVALID",
    });
    expect(classifyResultResourceKindV1({ kind: "text/plain" })).toEqual({
      status: "error",
      code: "RESOURCE_INVALID",
    });
    expect(
      classifyResultResourceKindV1({
        kind: "json",
        digest: "sha256:00",
      }),
    ).toEqual({ status: "error", code: "RESOURCE_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyResultResourceKindV1");
    expect(SOURCE).toContain("text");
    expect(SOURCE).toContain("evidence");
    expect(SOURCE).toContain("RESOURCE_INVALID");
    expect(SOURCE).not.toContain("RESOURCE_KIND_INVALID");
    expect(SOURCE).not.toContain("result-resource.ts");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
