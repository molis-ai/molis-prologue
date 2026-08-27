import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  clipExecutionProfileV1,
  computeExecutionProfileFingerprintV1,
  intersectExecutionProfileV1,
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
  operation: "profile-clip";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-07-010";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-07/execution-profile-clip.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/execution-profile-resolution.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "start-refinement-deny",
  "runtime-refinement-clip",
  "extra-key",
]);

const PROFILE = Object.freeze({
  preset: "default",
  effort: "medium",
  sandboxMode: "read_only",
  refinement: "on",
});

describe("WO-ITEM-07-009-E clipExecutionProfileV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-07-010");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("profile-clip");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = clipExecutionProfileV1(row.input);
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
    const hashed = computeExecutionProfileFingerprintV1({
      preset: result.value.profile.preset,
      effort: result.value.profile.effort,
      sandboxMode: result.value.profile.sandboxMode,
      refinement: result.value.profile.refinement,
    });
    expect(hashed.status).toBe("ok");
    if (hashed.status !== "ok") return;
    expect(result.value.profileFingerprint).toBe(hashed.value.profileFingerprint);
  });

  it("default clips refinement and runtime effort mismatch still denies", () => {
    const clipped = clipExecutionProfileV1({
      profile: PROFILE,
      chosenLayer: "default",
      host: { refinement: "off" },
    });
    expect(clipped.status).toBe("ok");
    if (clipped.status !== "ok") return;
    expect(clipped.value.profile.refinement).toBe("off");
    expect(
      clipExecutionProfileV1({
        profile: PROFILE,
        chosenLayer: "runtime",
        host: { effort: "high" },
      }),
    ).toEqual({ status: "error", code: "MODEL_REASONING_EFFORT_UNSUPPORTED" });
    expect(
      intersectExecutionProfileV1({
        profile: PROFILE,
        host: { refinement: "off" },
      }),
    ).toEqual({ status: "error", code: "POLICY_ESCALATION_DENIED" });
    expect(
      resolveExecutionProfileV1({
        runtime: PROFILE,
      }).status,
    ).toBe("ok");
  });

  it("source stays in agent/domain and kernel", () => {
    expect(SOURCE).toContain("clipExecutionProfileV1");
    expect(SOURCE).toContain("intersectExecutionProfileV1");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("character/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("FRAME");
  });
});
