import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validatePlanIngestBoardRefV1 } from "../../../src/taskboard/core/domain/plan-ingest-board-ref.js";
import { validatePlanIngestRevisionV1 } from "../../../src/taskboard/core/domain/plan-ingest-revision.js";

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
  boardId?: string;
  expectedBoardRevision?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-045";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/plan-ingest-revision.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/plan-ingest-revision.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-persist",
  "missing-revision",
  "missing-board",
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
const LEGAL_BOARD_REF = Object.freeze({
  kind: "task-board" as const,
  id: "board.1",
  revision: 1,
});
const LEGAL_I = Object.freeze({
  ...LEGAL_DRAFT,
  runRef: LEGAL_RUN_REF,
  turnRef: LEGAL_TURN_REF,
  planResourceRef: LEGAL_RESOURCE_REF,
  failurePolicy: "fail-dependents" as const,
  idempotencyKey: "key.1",
  planHash: "hash.1",
  budget: LEGAL_BUDGET,
});
const LEGAL_J = Object.freeze({
  ...LEGAL_I,
  boardRef: LEGAL_BOARD_REF,
});
const LEGAL_K = Object.freeze({
  ...LEGAL_J,
  expectedBoardRevision: 1,
});

describe("FX-ITEM-09-045 Plan ingest 003-J+expectedBoardRevision envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-045");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validatePlanIngestRevisionV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).toBe("PLAN_INVALID");
      expect(result.status === "error" && result.code).not.toBe("PLAN_INGEST_INVALID");
      expect(result.status === "error" && result.code).not.toBe("PLAN_REVISION_INVALID");
      expect(result.status === "error" && result.code).not.toBe("BOARD_REVISION_CONFLICT");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.boardRef)).toBe(true);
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
      "boardRef",
      "expectedBoardRevision",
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
    expect(result.value.boardRef).toEqual({
      kind: "task-board",
      id: row.expected.boardId,
      revision: 1,
    });
    expect(result.value.expectedBoardRevision).toBe(row.expected.expectedBoardRevision);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
  });

  it("003-J ten-key and K eleven-key envelopes are independently illegal across siblings", () => {
    const boarded = validatePlanIngestBoardRefV1(LEGAL_J);
    expect(boarded.status).toBe("ok");
    if (boarded.status !== "ok") throw new Error("expected ok");
    expect(Object.keys(boarded.value)).toEqual([
      "nodes",
      "dependencies",
      "runRef",
      "turnRef",
      "planResourceRef",
      "failurePolicy",
      "idempotencyKey",
      "planHash",
      "budget",
      "boardRef",
    ]);
    expect(validatePlanIngestRevisionV1(LEGAL_J)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
    const revised = validatePlanIngestRevisionV1(LEGAL_K);
    expect(revised.status).toBe("ok");
    if (revised.status !== "ok") throw new Error("expected ok");
    expect(revised.value.expectedBoardRevision).toBe(1);
    expect(Object.keys(revised.value)).toEqual([
      "nodes",
      "dependencies",
      "runRef",
      "turnRef",
      "planResourceRef",
      "failurePolicy",
      "idempotencyKey",
      "planHash",
      "budget",
      "boardRef",
      "expectedBoardRevision",
    ]);
    expect(validatePlanIngestBoardRefV1(LEGAL_K)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
  });

  it("LEGAL_I plus expectedBoardRevision without boardRef is PLAN_INVALID", () => {
    expect(
      validatePlanIngestRevisionV1({
        ...LEGAL_I,
        expectedBoardRevision: 1,
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("expectedBoardRevision 0 is PLAN_INVALID", () => {
    expect(
      validatePlanIngestRevisionV1({
        ...LEGAL_K,
        expectedBoardRevision: 0,
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("expectedBoardRevision -0 is PLAN_INVALID", () => {
    expect(
      validatePlanIngestRevisionV1({
        ...LEGAL_K,
        expectedBoardRevision: -0,
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("expectedBoardRevision 2147483648 is PLAN_INVALID", () => {
    expect(
      validatePlanIngestRevisionV1({
        ...LEGAL_K,
        expectedBoardRevision: 2147483648,
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("source extracts 003-J, leftover-pins expectedBoardRevision locally, and does not invent revision codes", () => {
    expect(SOURCE).toContain("validatePlanIngestBoardRefV1");
    expect(SOURCE).not.toContain("validatePlanIngestBudgetV1");
    expect(SOURCE).not.toContain("prepareBoardAddNodesV1");
    expect(SOURCE).not.toContain("prepareBoardSetGoalV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("PLAN_INGEST_INVALID");
    expect(SOURCE).not.toContain("PLAN_REVISION_INVALID");
    expect(SOURCE).not.toContain("BOARD_REVISION_CONFLICT");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("2147_483_647");
    expect(SOURCE).not.toContain("from \"../../agent");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("session/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
