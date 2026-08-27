import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validatePlanIngestRunV1 } from "../../../src/taskboard/core/domain/plan-ingest-run.js";
import { validatePlanIngestTurnV1 } from "../../../src/taskboard/core/domain/plan-ingest-turn.js";

type Expected = Readonly<{
  status: "ok" | "error";
  nodeCount?: number;
  dependencyCount?: number;
  runId?: string;
  turnId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-034";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/plan-ingest-turn.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/plan-ingest-turn.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-resource",
  "extra-hash",
  "missing-turn",
  "missing-run",
  "wrong-kind",
  "extra-root",
  "extra-persist",
] as const;

const LEGAL_DRAFT = Object.freeze({
  nodes: Object.freeze([
    Object.freeze({
      clientNodeKey: "n1",
      kind: "agent" as const,
      titleSummary: "Draft the next node",
      optional: false,
      inputResourceRefs: Object.freeze([]),
    }),
  ]),
  dependencies: Object.freeze([]),
});
const LEGAL_RUN_REF = Object.freeze({
  kind: "agent-run" as const,
  id: "run.1",
  revision: 1,
});
const LEGAL_TURN_REF = Object.freeze({
  kind: "agent-turn" as const,
  id: "turn.1",
  revision: 1,
});
const LEGAL_C = Object.freeze({
  ...LEGAL_DRAFT,
  runRef: LEGAL_RUN_REF,
});
const LEGAL_D = Object.freeze({
  ...LEGAL_C,
  turnRef: LEGAL_TURN_REF,
});

describe("FX-ITEM-09-034 Plan ingest 003-C+turnRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-034");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validatePlanIngestTurnV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("PLAN_INGEST_INVALID");
      expect(result.status === "error" && result.code).not.toBe("PLAN_TURN_INVALID");
      expect(result.status === "error" && result.code).not.toBe("BOARD_INPUT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.nodes)).toBe(true);
    expect(Object.isFrozen(result.value.dependencies)).toBe(true);
    expect(Object.isFrozen(result.value.runRef)).toBe(true);
    expect(Object.isFrozen(result.value.turnRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["nodes", "dependencies", "runRef", "turnRef"]);
    expect(result.value.nodes).toHaveLength(row.expected.nodeCount ?? 0);
    expect(result.value.dependencies).toHaveLength(row.expected.dependencyCount ?? 0);
    expect(result.value.runRef).toEqual({
      kind: "agent-run",
      id: row.expected.runId,
      revision: 1,
    });
    expect(result.value.turnRef).toEqual({
      kind: "agent-turn",
      id: row.expected.turnId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "planResourceRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "planHash")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "budget")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
  });

  it("003-C three-key and D four-key envelopes are independently illegal across siblings", () => {
    const run = validatePlanIngestRunV1(LEGAL_C);
    expect(run.status).toBe("ok");
    if (run.status !== "ok") throw new Error("expected ok");
    expect(run.value.runRef).toEqual(LEGAL_RUN_REF);
    expect(run.value.nodes).toHaveLength(1);
    expect(run.value.dependencies).toEqual([]);
    expect(Object.keys(run.value)).toEqual(["nodes", "dependencies", "runRef"]);
    expect(validatePlanIngestTurnV1(LEGAL_C)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
    const turn = validatePlanIngestTurnV1(LEGAL_D);
    expect(turn.status).toBe("ok");
    if (turn.status !== "ok") throw new Error("expected ok");
    expect(turn.value.runRef).toEqual(LEGAL_RUN_REF);
    expect(turn.value.turnRef).toEqual(LEGAL_TURN_REF);
    expect(turn.value.nodes).toHaveLength(1);
    expect(turn.value.dependencies).toEqual([]);
    expect(Object.keys(turn.value)).toEqual(["nodes", "dependencies", "runRef", "turnRef"]);
    expect(validatePlanIngestRunV1(LEGAL_D)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
  });

  it("turnRef.revision=-0 is PLAN_INVALID", () => {
    expect(
      validatePlanIngestTurnV1({
        ...LEGAL_D,
        turnRef: { kind: "agent-turn", id: "turn.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("source extracts 003-C and does not invent ingest codes", () => {
    expect(SOURCE).toContain("validatePlanIngestRunV1");
    expect(SOURCE).not.toContain("validatePlanGraphDraftsV1");
    expect(SOURCE).not.toContain("prepareBoardCreateV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("PLAN_INGEST_INVALID");
    expect(SOURCE).not.toContain("PLAN_TURN_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
