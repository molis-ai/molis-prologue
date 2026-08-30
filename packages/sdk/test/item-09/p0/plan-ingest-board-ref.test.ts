import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateBoardListBoardRefV1 } from "../../../src/taskboard/core/domain/list-nodes-board-ref.js";
import { validatePlanIngestBoardRefV1 } from "../../../src/taskboard/core/domain/plan-ingest-board-ref.js";
import { validatePlanIngestBudgetV1 } from "../../../src/taskboard/core/domain/plan-ingest-budget.js";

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
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-044";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/plan-ingest-board-ref.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/plan-ingest-board-ref.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-persist",
  "missing-board",
  "missing-budget",
  "extra-root",
  "extra-execute",
  "extra-revision",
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
const LEGAL_H = Object.freeze({
  ...LEGAL_DRAFT,
  runRef: LEGAL_RUN_REF,
  turnRef: LEGAL_TURN_REF,
  planResourceRef: LEGAL_RESOURCE_REF,
  failurePolicy: "fail-dependents" as const,
  idempotencyKey: "key.1",
  planHash: "hash.1",
});
const LEGAL_I = Object.freeze({
  ...LEGAL_H,
  budget: LEGAL_BUDGET,
});
const LEGAL_J = Object.freeze({
  ...LEGAL_I,
  boardRef: LEGAL_BOARD_REF,
});
const LEGAL_L = Object.freeze({
  states: Object.freeze([] as const),
  boardRef: LEGAL_BOARD_REF,
});

describe("FX-ITEM-09-044 Plan ingest 003-I+boardRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-044");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validatePlanIngestBoardRefV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).toBe("PLAN_INVALID");
      expect(result.status === "error" && result.code).not.toBe("PLAN_INGEST_INVALID");
      expect(result.status === "error" && result.code).not.toBe("PLAN_BOARD_INVALID");
      expect(result.status === "error" && result.code).not.toBe("BOARD_REF_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.boardRef)).toBe(true);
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
      "boardRef",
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
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "expectedBoardRevision")).toBe(false);
  });

  it("003-I nine-key and J ten-key envelopes are independently illegal across siblings", () => {
    const budgeted = validatePlanIngestBudgetV1(LEGAL_I);
    expect(budgeted.status).toBe("ok");
    if (budgeted.status !== "ok") throw new Error("expected ok");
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
    expect(validatePlanIngestBoardRefV1(LEGAL_I)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
    const boarded = validatePlanIngestBoardRefV1(LEGAL_J);
    expect(boarded.status).toBe("ok");
    if (boarded.status !== "ok") throw new Error("expected ok");
    expect(boarded.value.boardRef).toEqual(LEGAL_BOARD_REF);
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
    expect(validatePlanIngestBudgetV1(LEGAL_J)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
  });

  it("LEGAL_H plus boardRef without budget is PLAN_INVALID", () => {
    expect(
      validatePlanIngestBoardRefV1({
        ...LEGAL_H,
        boardRef: LEGAL_BOARD_REF,
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("002-L two-key envelope is PLAN_INVALID", () => {
    const listed = validateBoardListBoardRefV1(LEGAL_L);
    expect(listed.status).toBe("ok");
    expect(validatePlanIngestBoardRefV1(LEGAL_L)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
  });

  it("wrong boardRef kind is PLAN_INVALID", () => {
    expect(
      validatePlanIngestBoardRefV1({
        ...LEGAL_J,
        boardRef: { kind: "task-node", id: "board.1", revision: 1 },
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("empty boardRef id is PLAN_INVALID", () => {
    expect(
      validatePlanIngestBoardRefV1({
        ...LEGAL_J,
        boardRef: { kind: "task-board", id: "", revision: 1 },
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("boardRef revision 0 is PLAN_INVALID", () => {
    expect(
      validatePlanIngestBoardRefV1({
        ...LEGAL_J,
        boardRef: { kind: "task-board", id: "board.1", revision: 0 },
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("boardRef revision -0 is PLAN_INVALID", () => {
    expect(
      validatePlanIngestBoardRefV1({
        ...LEGAL_J,
        boardRef: { kind: "task-board", id: "board.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("source extracts 003-I, leftover-pins boardRef locally, and does not invent board codes", () => {
    expect(SOURCE).toContain("validatePlanIngestBudgetV1");
    expect(SOURCE).not.toContain("validatePlanIngestHashV1");
    expect(SOURCE).not.toContain("validateBoardListBoardRefV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("PLAN_INGEST_INVALID");
    expect(SOURCE).not.toContain("PLAN_BOARD_INVALID");
    expect(SOURCE).not.toContain("BOARD_REF_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../agent");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("session/domain");
    expect(SOURCE).not.toContain("subagent/domain");
    expect(SOURCE).not.toContain("list-nodes-board-ref");
  });
});
