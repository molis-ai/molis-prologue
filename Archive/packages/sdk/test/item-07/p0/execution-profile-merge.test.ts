import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  computeExecutionProfileFingerprintV1,
  mergeExecutionProfileV1,
} from "../../../src/agent/core/domain/execution-profile-resolution.js";

type Expected = Readonly<{
  status: "ok" | "error";
  preset?: string;
  effort?: string;
  sandboxMode?: string;
  refinement?: "on" | "off";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "profile-merge";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-07-007";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-07/execution-profile-merge.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/execution-profile-resolution.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "runtime-only",
  "start-overrides-character",
  "missing-refinement-defaults-on",
  "missing-preset",
  "extra-key-parent",
  "layer-unknown-effort",
]);

describe("WO-ITEM-07-009-B mergeExecutionProfileV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-07-007");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("profile-merge");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = mergeExecutionProfileV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    const direct = computeExecutionProfileFingerprintV1({
      preset: row.expected.preset,
      effort: row.expected.effort,
      sandboxMode: row.expected.sandboxMode,
      refinement: row.expected.refinement,
    });
    expect(result).toEqual(direct);
    expect(result.status).toBe("ok");
  });

  it("source stays in agent/domain and does not invent digest", () => {
    expect(SOURCE).toContain("mergeExecutionProfileV1");
    expect(SOURCE).toContain("computeExecutionProfileFingerprintV1");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("character/");
    expect(SOURCE).not.toContain("policy/");
  });
});
