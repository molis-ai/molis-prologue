import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { prepareBoardCreateV1 } from "../../../src/taskboard/core/domain/board-create.js";
import { validatePlanGraphDraftsV1 } from "../../../src/taskboard/core/domain/plan-graph-drafts.js";
import { validatePlanIngestRunV1 } from "../../../src/taskboard/core/domain/plan-ingest-run.js";

type Expected = Readonly<{
  status: "ok" | "error";
  nodeCount?: number;
  dependencyCount?: number;
  runId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-033";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/plan-ingest-run.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/plan-ingest-run.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-turn",
  "extra-hash",
  "missing-run",
  "missing-nodes",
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
const LEGAL_C = Object.freeze({
  ...LEGAL_DRAFT,
  runRef: LEGAL_RUN_REF,
});
const LEGAL_CREATE = Object.freeze({
  runRef: LEGAL_RUN_REF,
  failurePolicy: "fail-dependents",
  idempotencyKey: "board:c:1",
});

describe("FX-ITEM-09-033 Plan ingest 003-B+runRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-033");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validatePlanIngestRunV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("PLAN_INGEST_INVALID");
      expect(result.status === "error" && result.code).not.toBe("PLAN_RUN_INVALID");
      expect(result.status === "error" && result.code).not.toBe("BOARD_INPUT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.nodes)).toBe(true);
    expect(Object.isFrozen(result.value.dependencies)).toBe(true);
    expect(Object.isFrozen(result.value.runRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["nodes", "dependencies", "runRef"]);
    expect(result.value.nodes).toHaveLength(row.expected.nodeCount ?? 0);
    expect(result.value.dependencies).toHaveLength(row.expected.dependencyCount ?? 0);
    expect(result.value.runRef).toEqual({
      kind: "agent-run",
      id: row.expected.runId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "turnRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "planHash")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "budget")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "failurePolicy")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
  });

  it("003-B two-key, C three-key and 002-A legal create envelopes are independently illegal across siblings", () => {
    expect(validatePlanGraphDraftsV1(LEGAL_DRAFT).status).toBe("ok");
    expect(validatePlanIngestRunV1(LEGAL_DRAFT)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
    expect(validatePlanGraphDraftsV1(LEGAL_C)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
    const result = validatePlanIngestRunV1(LEGAL_C);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.runRef).toEqual(LEGAL_RUN_REF);
    expect(result.value.nodes).toHaveLength(1);
    expect(result.value.dependencies).toEqual([]);
    expect(prepareBoardCreateV1(LEGAL_CREATE).status).toBe("ok");
    expect(validatePlanIngestRunV1(LEGAL_CREATE)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
  });

  it("runRef.revision=-0 is PLAN_INVALID", () => {
    expect(
      validatePlanIngestRunV1({
        ...LEGAL_C,
        runRef: { kind: "agent-run", id: "run.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("source extracts 003-B and does not invent ingest codes", () => {
    expect(SOURCE).toContain("validatePlanGraphDraftsV1");
    expect(SOURCE).not.toContain("prepareBoardCreateV1");
    expect(SOURCE).not.toContain("validatePlanGraphSizeV1");
    expect(SOURCE).not.toContain("classifyBoardFailurePolicyV1");
    expect(SOURCE).not.toContain("reduceBoardDagV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("PLAN_INGEST_INVALID");
    expect(SOURCE).not.toContain("PLAN_RUN_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
