import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validatePlanIngestBudgetV1 } from "../../../src/taskboard/core/domain/plan-ingest-budget.js";
import { validatePlanIngestHashV1 } from "../../../src/taskboard/core/domain/plan-ingest-hash.js";

type Expected = Readonly<{
  status: "ok" | "error";
  nodeCount?: number;
  dependencyCount?: number;
  runId?: string;
  turnId?: string;
  resourceId?: string;
  failurePolicy?: string;
  idempotencyKey?: string;
  planHash?: string;
  maxIterations?: number;
  maxInputTokens?: number;
  maxOutputTokens?: number;
  wallTimeMs?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-042";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/plan-ingest-budget.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/plan-ingest-budget.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-persist",
  "missing-budget",
  "missing-hash",
  "extra-root",
  "extra-execute",
  "extra-path",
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
const LEGAL_BUDGET = Object.freeze({
  maxIterations: 1,
  maxInputTokens: 1,
  maxOutputTokens: 1,
  wallTimeMs: 1000,
});
const LEGAL_G = Object.freeze({
  ...LEGAL_DRAFT,
  runRef: LEGAL_RUN_REF,
  turnRef: LEGAL_TURN_REF,
  planResourceRef: LEGAL_RESOURCE_REF,
  failurePolicy: "fail-dependents" as const,
  idempotencyKey: "key.1",
});
const LEGAL_H = Object.freeze({
  ...LEGAL_G,
  planHash: "hash.1",
});
const LEGAL_I = Object.freeze({
  ...LEGAL_H,
  budget: LEGAL_BUDGET,
});

describe("FX-ITEM-09-042 Plan ingest 003-H+budget envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-042");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validatePlanIngestBudgetV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("PLAN_INGEST_INVALID");
      expect(result.status === "error" && result.code).not.toBe("PLAN_BUDGET_INVALID");
      expect(result.status === "error" && result.code).not.toBe("GOAL_BUDGET_INVALID");
      if (row.id === "missing-budget") {
        expect(result.status === "error" && result.code).toBe("PLAN_INVALID");
      }
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.budget)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "nodes",
      "dependencies",
      "runRef",
      "turnRef",
      "planResourceRef",
      "failurePolicy",
      "idempotencyKey",
      "planHash",
      "budget",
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
    expect(result.value.failurePolicy).toBe(row.expected.failurePolicy);
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
    expect(result.value.planHash).toBe(row.expected.planHash);
    expect(result.value.budget).toEqual({
      maxIterations: row.expected.maxIterations,
      maxInputTokens: row.expected.maxInputTokens,
      maxOutputTokens: row.expected.maxOutputTokens,
      wallTimeMs: row.expected.wallTimeMs,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value.budget, "maxCostMicrounits")).toBe(false);
  });

  it("003-H eight-key and I nine-key envelopes are independently illegal across siblings", () => {
    const hashed = validatePlanIngestHashV1(LEGAL_H);
    expect(hashed.status).toBe("ok");
    if (hashed.status !== "ok") throw new Error("expected ok");
    expect(Object.keys(hashed.value)).toEqual([
      "nodes",
      "dependencies",
      "runRef",
      "turnRef",
      "planResourceRef",
      "failurePolicy",
      "idempotencyKey",
      "planHash",
    ]);
    expect(validatePlanIngestBudgetV1(LEGAL_H)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
    const budgeted = validatePlanIngestBudgetV1(LEGAL_I);
    expect(budgeted.status).toBe("ok");
    if (budgeted.status !== "ok") throw new Error("expected ok");
    expect(budgeted.value.budget).toEqual(LEGAL_BUDGET);
    expect(Object.keys(budgeted.value)).toEqual([
      "nodes",
      "dependencies",
      "runRef",
      "turnRef",
      "planResourceRef",
      "failurePolicy",
      "idempotencyKey",
      "planHash",
      "budget",
    ]);
    expect(validatePlanIngestHashV1(LEGAL_I)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
  });

  it("LEGAL_G plus budget without planHash is PLAN_INVALID", () => {
    expect(
      validatePlanIngestBudgetV1({
        ...LEGAL_G,
        budget: LEGAL_BUDGET,
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("budget maxIterations 0 is PLAN_INVALID", () => {
    expect(
      validatePlanIngestBudgetV1({
        ...LEGAL_I,
        budget: { ...LEGAL_BUDGET, maxIterations: 0 },
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("budget maxIterations 257 is PLAN_INVALID", () => {
    expect(
      validatePlanIngestBudgetV1({
        ...LEGAL_I,
        budget: { ...LEGAL_BUDGET, maxIterations: 257 },
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("budget wallTimeMs -0 is PLAN_INVALID", () => {
    expect(
      validatePlanIngestBudgetV1({
        ...LEGAL_I,
        budget: { ...LEGAL_BUDGET, wallTimeMs: -0 },
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("budget missing wallTimeMs is PLAN_INVALID", () => {
    expect(
      validatePlanIngestBudgetV1({
        ...LEGAL_I,
        budget: {
          maxIterations: 1,
          maxInputTokens: 1,
          maxOutputTokens: 1,
        },
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("optional maxCostMicrounits 0 is accepted", () => {
    const result = validatePlanIngestBudgetV1({
      ...LEGAL_I,
      budget: { ...LEGAL_BUDGET, maxCostMicrounits: 0 },
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.budget.maxCostMicrounits).toBe(0);
  });

  it("source extracts 003-H, leftover-pins budget locally, and does not invent budget codes", () => {
    expect(SOURCE).toContain("validatePlanIngestHashV1");
    expect(SOURCE).not.toContain("validatePlanIngestIdempotencyV1");
    expect(SOURCE).not.toContain("validatePlanIngestPolicyV1");
    expect(SOURCE).not.toContain("validateGoalClosedTypesV1");
    expect(SOURCE).not.toContain("agentBudgetBounds");
    expect(SOURCE).not.toContain("persistAgentBudgetV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("PLAN_INGEST_INVALID");
    expect(SOURCE).not.toContain("PLAN_BUDGET_INVALID");
    expect(SOURCE).not.toContain("GOAL_BUDGET_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../agent");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("session/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
