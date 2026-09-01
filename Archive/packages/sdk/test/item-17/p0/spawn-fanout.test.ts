import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSpawnFanoutV1 } from "../../../src/subagent/core/domain/spawn-fanout.js";

type Expected = Readonly<{
  status: "ok" | "error";
  activeChildCount?: number;
  maxConcurrent?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-021";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/spawn-fanout.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/spawn-fanout.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-zero",
  "legal-seven",
  "extra-key",
  "child-spawn",
  "at-cap",
] as const;

describe("FX-ITEM-17-021 spawn fanout Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-021");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSpawnFanoutV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(result.value.parentDepth).toBe(0);
    expect(result.value.maxDepth).toBe(1);
    expect(result.value.maxConcurrent).toBe(8);
    expect(result.value.activeChildCount).toBe(row.expected.activeChildCount);
  });

  it("negative zero activeChildCount is SUBAGENT_ASSIGNMENT_INVALID", () => {
    const result = validateSpawnFanoutV1({
      parentDepth: 0,
      activeChildCount: -0,
    });
    expect(result).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source does not persist or invent digest", () => {
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
