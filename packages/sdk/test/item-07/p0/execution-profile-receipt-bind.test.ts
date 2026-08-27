import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { resolveExecutionProfileReceiptBindV1 } from "../../../src/agent/core/application/resolve-execution-profile-bind.js";
import { resolveExecutionProfileReceiptV1 } from "../../../src/agent/core/application/resolve-execution-profile.js";

type Expected = Readonly<{
  status: "ok" | "error";
  preset?: string;
  modelReasoningEffort?: string;
  sandboxMode?: string;
  refinement?: "on" | "off";
  strategy?: "standard";
  bound?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "profile-receipt-bind";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-07-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-07/execution-profile-receipt-bind.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/resolve-execution-profile-bind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "refinement-on-bind",
  "extra-key",
  "illegal-kind",
]);

const RUNTIME = Object.freeze({
  preset: "default",
  effort: "medium",
  sandboxMode: "read_only",
  refinement: "on",
});

const LEGAL_REF = Object.freeze({
  kind: "strategy-resolution",
  id: "sr_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  revision: 1,
});

describe("WO-ITEM-07-009-G resolveExecutionProfileReceiptBindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-07-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("profile-receipt-bind");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = resolveExecutionProfileReceiptBindV1(row.input);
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
    expect(result.value.strategy).toBe("standard");
    expect(result.value.strategyResolutionRef).toEqual(LEGAL_REF);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "preset",
      "modelReasoningEffort",
      "sandboxMode",
      "refinement",
      "profileFingerprint",
      "strategy",
      "strategyResolutionRef",
    ]);
  });

  it("refinement off omits the ref and 009-F stays reachable", () => {
    const clipped = resolveExecutionProfileReceiptBindV1({
      runtime: RUNTIME,
      chosenLayer: "runtime",
      host: { refinement: "off" },
      strategyResolutionRef: LEGAL_REF,
    });
    expect(clipped.status).toBe("ok");
    if (clipped.status !== "ok") return;
    expect(clipped.value.refinement).toBe("off");
    expect(Object.hasOwn(clipped.value, "strategy")).toBe(false);
    expect(Object.hasOwn(clipped.value, "strategyResolutionRef")).toBe(false);
    const unbound = resolveExecutionProfileReceiptBindV1({
      runtime: RUNTIME,
      chosenLayer: "default",
    });
    expect(unbound.status).toBe("ok");
    if (unbound.status !== "ok") return;
    expect(Object.hasOwn(unbound.value, "strategyResolutionRef")).toBe(false);
    expect(unbound.value.strategy).toBe("standard");
    expect(
      resolveExecutionProfileReceiptV1({
        runtime: RUNTIME,
        chosenLayer: "default",
      }).status,
    ).toBe("ok");
  });

  it("source stays in agent/application and does not import composition", () => {
    expect(SOURCE).toContain("resolveExecutionProfileReceiptBindV1");
    expect(SOURCE).toContain("resolveExecutionProfileReceiptV1");
    expect(SOURCE).toContain("strategy-resolution");
    expect(SOURCE).not.toContain("composition/");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("character/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("FRAME");
  });
});
