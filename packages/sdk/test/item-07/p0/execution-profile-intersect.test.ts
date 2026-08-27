import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  computeExecutionProfileFingerprintV1,
  intersectExecutionProfileV1,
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
  operation: "profile-intersect";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-07-008";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-07/execution-profile-intersect.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/execution-profile-resolution.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "no-ceiling",
  "host-refinement-off",
  "host-effort-mismatch",
  "extra-key",
]);

const PROFILE = Object.freeze({
  preset: "default",
  effort: "medium",
  sandboxMode: "read_only",
  refinement: "on",
});

describe("WO-ITEM-07-009-C intersectExecutionProfileV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-07-008");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("profile-intersect");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = intersectExecutionProfileV1(row.input);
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
    const direct = computeExecutionProfileFingerprintV1(row.input.profile);
    expect(direct.status).toBe("ok");
    if (direct.status !== "ok") return;
    expect(result.value.profileFingerprint).toBe(direct.value.profileFingerprint);
    expect(result.value.profile).toEqual(direct.value.profile);
  });

  it("parent preset mismatch, host sandbox mismatch, and 009-A/B stay green", () => {
    expect(
      intersectExecutionProfileV1({
        profile: PROFILE,
        parent: { preset: "worker" },
      }),
    ).toEqual({ status: "error", code: "POLICY_ESCALATION_DENIED" });
    expect(
      intersectExecutionProfileV1({
        profile: PROFILE,
        host: { sandboxMode: "workspace_write" },
      }),
    ).toEqual({ status: "error", code: "POLICY_ESCALATION_DENIED" });
    const hashed = computeExecutionProfileFingerprintV1(PROFILE);
    expect(hashed.status).toBe("ok");
    expect(
      mergeExecutionProfileV1({
        runtime: PROFILE,
      }).status,
    ).toBe("ok");
  });

  it("source stays in agent/domain and kernel", () => {
    expect(SOURCE).toContain("intersectExecutionProfileV1");
    expect(SOURCE).toContain("computeExecutionProfileFingerprintV1");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("character/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("FRAME");
  });
});
