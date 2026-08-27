import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { resolveExecutionProfileReceiptV1 } from "../../../src/agent/core/application/resolve-execution-profile.js";
import {
  clipExecutionProfileV1,
  computeExecutionProfileFingerprintV1,
  resolveExecutionProfileV1,
} from "../../../src/agent/core/domain/execution-profile-resolution.js";

type Expected = Readonly<{
  status: "ok" | "error";
  preset?: string;
  modelReasoningEffort?: string;
  sandboxMode?: string;
  refinement?: "on" | "off";
  strategy?: "standard";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "profile-receipt";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-07-011";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-07/execution-profile-receipt.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/resolve-execution-profile.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "runtime-default-standard",
  "start-refinement-deny",
  "extra-key",
]);

const RUNTIME = Object.freeze({
  preset: "default",
  effort: "medium",
  sandboxMode: "read_only",
  refinement: "on",
});

describe("WO-ITEM-07-009-F resolveExecutionProfileReceiptV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-07-011");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("profile-receipt");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = resolveExecutionProfileReceiptV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.preset).toBe(row.expected.preset);
    expect(result.value.modelReasoningEffort).toBe(row.expected.modelReasoningEffort);
    expect(result.value.sandboxMode).toBe(row.expected.sandboxMode);
    expect(result.value.refinement).toBe(row.expected.refinement);
    if (row.expected.refinement === "on") {
      expect(result.value.strategy).toBe("standard");
    } else {
      expect(Object.hasOwn(result.value, "strategy")).toBe(false);
    }
    const hashed = computeExecutionProfileFingerprintV1({
      preset: result.value.preset,
      effort: result.value.modelReasoningEffort,
      sandboxMode: result.value.sandboxMode,
      refinement: result.value.refinement,
    });
    expect(hashed.status).toBe("ok");
    if (hashed.status !== "ok") return;
    expect(result.value.profileFingerprint).toBe(hashed.value.profileFingerprint);
  });

  it("runtime clips refinement off and unknown strategy is unavailable", () => {
    const clipped = resolveExecutionProfileReceiptV1({
      runtime: RUNTIME,
      chosenLayer: "runtime",
      host: { refinement: "off" },
    });
    expect(clipped.status).toBe("ok");
    if (clipped.status !== "ok") return;
    expect(clipped.value.refinement).toBe("off");
    expect(Object.hasOwn(clipped.value, "strategy")).toBe(false);
    const hashed = computeExecutionProfileFingerprintV1({
      preset: "default",
      effort: "medium",
      sandboxMode: "read_only",
      refinement: "off",
    });
    expect(hashed.status).toBe("ok");
    if (hashed.status !== "ok") return;
    expect(clipped.value.profileFingerprint).toBe(hashed.value.profileFingerprint);
    expect(
      resolveExecutionProfileReceiptV1({
        runtime: RUNTIME,
        chosenLayer: "default",
        strategy: "custom",
      }),
    ).toEqual({ status: "error", code: "REFINEMENT_STRATEGY_UNAVAILABLE" });
    expect(
      clipExecutionProfileV1({
        profile: RUNTIME,
        chosenLayer: "start",
        host: { refinement: "off" },
      }),
    ).toEqual({ status: "error", code: "POLICY_ESCALATION_DENIED" });
    expect(
      resolveExecutionProfileV1({
        runtime: RUNTIME,
      }).status,
    ).toBe("ok");
  });

  it("source stays in agent/application and same-domain domain", () => {
    expect(SOURCE).toContain("resolveExecutionProfileReceiptV1");
    expect(SOURCE).toContain("mergeExecutionProfileV1");
    expect(SOURCE).toContain("clipExecutionProfileV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("character/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("FRAME");
    expect(SOURCE).not.toContain("storage/");
  });
});
