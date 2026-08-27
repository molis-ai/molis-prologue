import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyExecutorKindV1 } from "../../../src/character/core/domain/executor-kind.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "kind";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/executor-kind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/domain/executor-kind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["character", "default", "unknown-literal", "extra-key"]);

describe("WO-ITEM-18-001-D classifyExecutorKindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("kind");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyExecutorKindV1(row.input);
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

  it("rejects missing field, empty string, and forbidden bindings extra-key", () => {
    expect(classifyExecutorKindV1({})).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(classifyExecutorKindV1({ kind: "" })).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(
      classifyExecutorKindV1({
        kind: "character",
        bindings: {},
      }),
    ).toEqual({ status: "error", code: "CHARACTER_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyExecutorKindV1");
    expect(SOURCE).toContain("character");
    expect(SOURCE).toContain("default");
    expect(SOURCE).toContain("CHARACTER_INPUT_INVALID");
    expect(SOURCE).not.toContain("CHARACTER_EXECUTOR_KIND_INVALID");
    expect(SOURCE).not.toContain("CHARACTER_SNAPSHOT_UNAVAILABLE");
    expect(SOURCE).not.toContain("CHARACTER_NOT_FOUND");
    expect(SOURCE).not.toContain("binding-availability");
    expect(SOURCE).not.toContain("list-limit");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
