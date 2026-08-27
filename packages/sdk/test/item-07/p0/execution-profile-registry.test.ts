import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { resolveExecutionProfileRegistryV1 } from "../../../src/agent/core/application/resolve-execution-profile-registry.js";
import { resolveExecutionProfileReceiptBindV1 } from "../../../src/agent/core/application/resolve-execution-profile-bind.js";

type Expected = Readonly<{
  status: "ok" | "error";
  preset?: string;
  refinement?: "on" | "off";
  bound?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "profile-registry";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-07-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-07/execution-profile-registry.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/resolve-execution-profile-registry.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "registry-ready-bind",
  "extra-key",
  "port-unavailable",
]);

const LEGAL_REF = Object.freeze({
  kind: "strategy-resolution",
  id: "sr_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  revision: 1,
});

const RUNTIME = Object.freeze({
  preset: "default",
  effort: "medium",
  sandboxMode: "read_only",
  refinement: "on",
});

function scriptedPort(available: boolean): (input: unknown) => unknown {
  return () => Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      ref: LEGAL_REF,
      refinementAvailable: available,
    }),
  });
}

function hydrate(input: Record<string, unknown>): unknown {
  const envelope: Record<string, unknown> = {
    runtime: input.runtime,
    chosenLayer: input.chosenLayer,
    runtimeInstanceId: input.runtimeInstanceId,
    runRef: input.runRef,
    resolveStrategies: scriptedPort(input.portAvailable === true),
  };
  if (input.latest !== undefined) envelope.latest = input.latest;
  return envelope;
}

describe("WO-ITEM-07-009-H resolveExecutionProfileRegistryV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-07-013");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("profile-registry");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = resolveExecutionProfileRegistryV1(hydrate(row.input));
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.preset).toBe(row.expected.preset);
    expect(result.value.refinement).toBe("on");
    expect(result.value.strategy).toBe("standard");
    expect(result.value.strategyResolutionRef).toEqual(LEGAL_REF);
  });

  it("refinement off skips the port and 009-G stays reachable", () => {
    let called = 0;
    const result = resolveExecutionProfileRegistryV1({
      runtime: RUNTIME,
      chosenLayer: "runtime",
      host: { refinement: "off" },
      resolveStrategies: () => {
        called += 1;
        return { status: "error", code: "STRATEGY_UNAVAILABLE" };
      },
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.refinement).toBe("off");
    expect(Object.hasOwn(result.value, "strategyResolutionRef")).toBe(false);
    expect(called).toBe(0);
    expect(
      resolveExecutionProfileReceiptBindV1({
        runtime: RUNTIME,
        chosenLayer: "default",
        strategyResolutionRef: LEGAL_REF,
      }).status,
    ).toBe("ok");
  });

  it("source stays in agent and does not import composition", () => {
    expect(SOURCE).toContain("resolveExecutionProfileRegistryV1");
    expect(SOURCE).toContain("resolveExecutionProfileReceiptBindV1");
    expect(SOURCE).toContain("resolveExecutionProfileReceiptV1");
    expect(SOURCE).not.toContain("composition/");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("character/");
    expect(SOURCE).not.toContain("policy/");
  });
});
