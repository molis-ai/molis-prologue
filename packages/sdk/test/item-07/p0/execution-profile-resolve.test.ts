import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  intersectExecutionProfileV1,
  mergeExecutionProfileV1,
  resolveExecutionProfileV1,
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
  operation: "profile-resolve";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-07-009";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-07/execution-profile-resolve.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/execution-profile-resolution.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "runtime-only",
  "start-then-host-deny",
  "extra-key",
]);

const RUNTIME = Object.freeze({
  preset: "default",
  effort: "medium",
  sandboxMode: "read_only",
  refinement: "on",
});

describe("WO-ITEM-07-009-D resolveExecutionProfileV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-07-009");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("profile-resolve");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = resolveExecutionProfileV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.profile.preset).toBe(row.expected.preset);
    expect(result.value.profile.effort).toBe(row.expected.effort);
    expect(result.value.profile.sandboxMode).toBe(row.expected.sandboxMode);
    expect(result.value.profile.refinement).toBe(row.expected.refinement);
    const mergeInput: Record<string, unknown> = { runtime: row.input.runtime };
    if (row.input.character !== undefined) mergeInput.character = row.input.character;
    if (row.input.start !== undefined) mergeInput.start = row.input.start;
    const merged = mergeExecutionProfileV1(mergeInput);
    expect(merged.status).toBe("ok");
    if (merged.status !== "ok") return;
    const intersectInput: Record<string, unknown> = {
      profile: {
        preset: merged.value.profile.preset,
        effort: merged.value.profile.effort,
        sandboxMode: merged.value.profile.sandboxMode,
        refinement: merged.value.profile.refinement,
      },
    };
    if (row.input.parent !== undefined) intersectInput.parent = row.input.parent;
    if (row.input.host !== undefined) intersectInput.host = row.input.host;
    if (row.input.policy !== undefined) intersectInput.policy = row.input.policy;
    const intersected = intersectExecutionProfileV1(intersectInput);
    expect(intersected.status).toBe("ok");
    if (intersected.status !== "ok") return;
    expect(result.value.profileFingerprint).toBe(intersected.value.profileFingerprint);
  });

  it("missing preset fails at merge and 009-B/C stay green", () => {
    expect(
      resolveExecutionProfileV1({
        runtime: { effort: "medium", sandboxMode: "read_only", refinement: "on" },
      }),
    ).toEqual({ status: "error", code: "EXECUTION_PROFILE_INVALID" });
    expect(mergeExecutionProfileV1({ runtime: RUNTIME }).status).toBe("ok");
    expect(
      intersectExecutionProfileV1({
        profile: RUNTIME,
      }).status,
    ).toBe("ok");
  });

  it("source stays in agent/domain and kernel", () => {
    expect(SOURCE).toContain("resolveExecutionProfileV1");
    expect(SOURCE).toContain("mergeExecutionProfileV1");
    expect(SOURCE).toContain("intersectExecutionProfileV1");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("character/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("FRAME");
  });
});
