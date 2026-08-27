import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validatePlanIngestResourceV1 } from "../../../src/taskboard/core/domain/plan-ingest-resource.js";
import { validatePlanIngestTurnV1 } from "../../../src/taskboard/core/domain/plan-ingest-turn.js";

type Expected = Readonly<{
  status: "ok" | "error";
  nodeCount?: number;
  dependencyCount?: number;
  runId?: string;
  turnId?: string;
  resourceId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-035";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/plan-ingest-resource.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/plan-ingest-resource.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-budget",
  "missing-resource",
  "missing-turn",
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
const LEGAL_RESOURCE_REF = Object.freeze({
  kind: "result-resource" as const,
  id: "rr.1",
  revision: 1,
});
const LEGAL_D = Object.freeze({
  ...LEGAL_DRAFT,
  runRef: LEGAL_RUN_REF,
  turnRef: LEGAL_TURN_REF,
});
const LEGAL_E = Object.freeze({
  ...LEGAL_D,
  planResourceRef: LEGAL_RESOURCE_REF,
});

describe("FX-ITEM-09-035 Plan ingest 003-D+planResourceRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-035");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validatePlanIngestResourceV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("PLAN_INGEST_INVALID");
      expect(result.status === "error" && result.code).not.toBe("PLAN_RESOURCE_INVALID");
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
    expect(Object.isFrozen(result.value.planResourceRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "nodes",
      "dependencies",
      "runRef",
      "turnRef",
      "planResourceRef",
    ]);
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
    expect(result.value.planResourceRef).toEqual({
      kind: "result-resource",
      id: row.expected.resourceId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "planHash")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "budget")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "failurePolicy")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
  });

  it("003-D four-key and E five-key envelopes are independently illegal across siblings", () => {
    const turn = validatePlanIngestTurnV1(LEGAL_D);
    expect(turn.status).toBe("ok");
    if (turn.status !== "ok") throw new Error("expected ok");
    expect(turn.value.runRef).toEqual(LEGAL_RUN_REF);
    expect(turn.value.turnRef).toEqual(LEGAL_TURN_REF);
    expect(turn.value.nodes).toHaveLength(1);
    expect(turn.value.dependencies).toEqual([]);
    expect(Object.keys(turn.value)).toEqual(["nodes", "dependencies", "runRef", "turnRef"]);
    expect(validatePlanIngestResourceV1(LEGAL_D)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
    const resource = validatePlanIngestResourceV1(LEGAL_E);
    expect(resource.status).toBe("ok");
    if (resource.status !== "ok") throw new Error("expected ok");
    expect(resource.value.runRef).toEqual(LEGAL_RUN_REF);
    expect(resource.value.turnRef).toEqual(LEGAL_TURN_REF);
    expect(resource.value.planResourceRef).toEqual(LEGAL_RESOURCE_REF);
    expect(resource.value.nodes).toHaveLength(1);
    expect(resource.value.dependencies).toEqual([]);
    expect(Object.keys(resource.value)).toEqual([
      "nodes",
      "dependencies",
      "runRef",
      "turnRef",
      "planResourceRef",
    ]);
    expect(validatePlanIngestTurnV1(LEGAL_E)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
  });

  it("planResourceRef.revision=-0 is PLAN_INVALID", () => {
    expect(
      validatePlanIngestResourceV1({
        ...LEGAL_E,
        planResourceRef: { kind: "result-resource", id: "rr.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("source extracts 003-D and does not invent ingest codes", () => {
    expect(SOURCE).toContain("validatePlanIngestTurnV1");
    expect(SOURCE).not.toContain("validatePlanIngestRunV1");
    expect(SOURCE).not.toContain("validatePlanGraphDraftsV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("PLAN_INGEST_INVALID");
    expect(SOURCE).not.toContain("PLAN_RESOURCE_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
