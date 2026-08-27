import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileNextTurnObservationEnvelopeV1 } from "../../../src/agent/core/domain/next-turn-observations.js";

type ObservationRef = Readonly<{
  kind: "tool-observation";
  id: string;
  revision: number;
}>;

type Expected = Readonly<{
  status: "ok" | "error";
  decision?: "continue" | "reconcile";
  observationRefs?: readonly ObservationRef[];
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "compile-envelope";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-020";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/next-turn-observations.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/next-turn-observations.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "succeeded-match",
  "reverse-index-order",
  "succeeded-missing-observation",
  "cancelled-with-observation",
  "extra-observation",
  "index-mismatch",
  "reconciliation-required",
  "unknown-with-mismatch",
  "dispatching",
  "empty-calls",
  "path-extra",
  "all-cancelled",
]);

const RUN_REF = Object.freeze({ kind: "agent-run" as const, id: "run.1", revision: 2 });
const TURN_REF = Object.freeze({ kind: "agent-turn" as const, id: "turn-1", revision: 1 });
const CALL_REF = Object.freeze({ kind: "tool-call" as const, id: "call.1", revision: 1 });
const OBSERVATION_REF = Object.freeze({
  kind: "tool-observation" as const,
  id: "obs.1",
  revision: 1,
});

function legalInput(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1 as const,
    runRef: RUN_REF,
    turnRef: TURN_REF,
    calls: [
      Object.freeze({
        ref: CALL_REF,
        logicalIndex: 1,
        state: "succeeded" as const,
      }),
    ],
    observations: [
      Object.freeze({
        observationRef: OBSERVATION_REF,
        callRef: CALL_REF,
        logicalIndex: 1,
      }),
    ],
    ...overrides,
  };
}

describe("WO-ITEM-08-004-A compileNextTurnObservationEnvelopeV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-020");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("compile-envelope");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = compileNextTurnObservationEnvelopeV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.runRef).toEqual(RUN_REF);
    expect(result.value.turnRef).toEqual(TURN_REF);
    expect(result.value.decision).toBe(row.expected.decision);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.isFrozen(result.value)).toBe(true);
    if (result.value.decision === "reconcile") {
      expect(Object.keys(result.value)).toEqual(["schemaVersion", "decision", "runRef", "turnRef"]);
      expect("observationRefs" in result.value).toBe(false);
      return;
    }
    expect(result.value.observationRefs).toEqual(row.expected.observationRefs ?? []);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "decision",
      "runRef",
      "turnRef",
      "observationRefs",
    ]);
    expect(Object.isFrozen(result.value.observationRefs)).toBe(true);
  });

  it("freezes output and separates caller aliases", () => {
    const input = legalInput();
    const result = compileNextTurnObservationEnvelopeV1(input);
    expect(result.status).toBe("ok");
    if (result.status !== "ok" || result.value.decision !== "continue") return;
    expect(result.value).not.toBe(input);
    expect(result.value.runRef).not.toBe(input.runRef);
    expect(result.value.turnRef).not.toBe(input.turnRef);
    expect(result.value.observationRefs[0]).not.toBe(OBSERVATION_REF);
    expect(result.value.observationRefs).not.toBe(input.observations);
  });

  it("rejects in-flight, unknown state, and -0 index as protocol", () => {
    expect(compileNextTurnObservationEnvelopeV1(legalInput({
      calls: [{ ref: CALL_REF, logicalIndex: 1, state: "authorized" }],
      observations: [],
    }))).toEqual({ status: "error", code: "LOOP_PROTOCOL_VIOLATION" });
    expect(compileNextTurnObservationEnvelopeV1(legalInput({
      calls: [{ ref: CALL_REF, logicalIndex: 1, state: "pending" }],
      observations: [],
    }))).toEqual({ status: "error", code: "LOOP_PROTOCOL_VIOLATION" });
    expect(compileNextTurnObservationEnvelopeV1(legalInput({
      calls: [{ ref: CALL_REF, logicalIndex: -0, state: "succeeded" }],
    }))).toEqual({ status: "error", code: "LOOP_PROTOCOL_VIOLATION" });
  });

  it("duplicate call identity is mismatch unless reconcile already won", () => {
    const duplicate = compileNextTurnObservationEnvelopeV1(legalInput({
      calls: [
        { ref: CALL_REF, logicalIndex: 1, state: "succeeded" },
        { ref: CALL_REF, logicalIndex: 2, state: "failed" },
      ],
      observations: [
        { observationRef: OBSERVATION_REF, callRef: CALL_REF, logicalIndex: 1 },
      ],
    }));
    expect(duplicate).toEqual({ status: "error", code: "TOOL_OBSERVATION_INVALID" });
    const unknownFirst = compileNextTurnObservationEnvelopeV1(legalInput({
      calls: [
        { ref: CALL_REF, logicalIndex: 1, state: "reconciliation-required" },
        { ref: CALL_REF, logicalIndex: 1, state: "succeeded" },
      ],
      observations: [],
    }));
    expect(unknownFirst.status).toBe("ok");
    if (unknownFirst.status !== "ok") return;
    expect(unknownFirst.value.decision).toBe("reconcile");
    expect("observationRefs" in unknownFirst.value).toBe(false);
  });

  it("source stays a pure domain compiler", () => {
    expect(SOURCE).toContain("compileNextTurnObservationEnvelopeV1");
    expect(SOURCE).toContain("copyExactRefForAgent");
    expect(SOURCE).toContain("readClosedDataObject");
    expect(SOURCE).toContain("freezeDeep");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("classifyToolCompletionOrderV1");
    expect(SOURCE).not.toContain("transitionToolCallExecuteV1");
    expect(SOURCE).not.toContain("transitionAgentV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("tool/");
    expect(SOURCE).not.toContain("agent/application");
    expect(SOURCE).not.toContain("agent/ports");
    expect(SOURCE).not.toContain("lifecycle.ts");
    expect(SOURCE).not.toContain("agent-loop");
  });
});
