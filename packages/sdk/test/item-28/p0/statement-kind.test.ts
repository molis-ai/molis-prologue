import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyQueryStatementKindV1 } from "../../../src/data-source/core/domain/statement-kind.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "statement-kind";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-28-008";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/statement-kind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/data-source/core/domain/statement-kind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["read", "mutation", "unknown", "unknown-literal", "extra-key"]);

describe("WO-ITEM-28-001-B classifyQueryStatementKindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-28-008");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("statement-kind");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyQueryStatementKindV1(row.input);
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

  it("rejects missing field, empty string, and forbidden expectedKind extra-key", () => {
    expect(classifyQueryStatementKindV1({})).toEqual({
      status: "error",
      code: "DATA_QUERY_INVALID",
    });
    expect(classifyQueryStatementKindV1({ kind: "" })).toEqual({
      status: "error",
      code: "DATA_QUERY_INVALID",
    });
    expect(
      classifyQueryStatementKindV1({
        kind: "read",
        expectedKind: "read",
      }),
    ).toEqual({ status: "error", code: "DATA_QUERY_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyQueryStatementKindV1");
    expect(SOURCE).toContain("read");
    expect(SOURCE).toContain("mutation");
    expect(SOURCE).toContain("unknown");
    expect(SOURCE).toContain("DATA_QUERY_INVALID");
    expect(SOURCE).not.toContain("DATA_QUERY_KIND_INVALID");
    expect(SOURCE).not.toContain("DATA_QUERY_READ_ONLY_UNPROVEN");
    expect(SOURCE).not.toContain("DATA_SOURCE_INVALID");
    expect(SOURCE).not.toContain("source-state");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
