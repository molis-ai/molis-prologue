import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validatePlanIngestPolicyV1 } from "../../../src/taskboard/core/domain/plan-ingest-policy.js";
import { validatePlanIngestResourceV1 } from "../../../src/taskboard/core/domain/plan-ingest-resource.js";

type Expected = Readonly<{
  status: "ok" | "error";
  nodeCount?: number;
  dependencyCount?: number;
  runId?: string;
  turnId?: string;
  resourceId?: string;
  failurePolicy?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-036";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/plan-ingest-policy.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/plan-ingest-policy.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-budget",
  "missing-policy",
  "missing-resource",
  "unknown-policy",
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
const LEGAL_F = Object.freeze({
  ...LEGAL_E,
  failurePolicy: "fail-dependents" as const,
});

describe("FX-ITEM-09-036 Plan ingest 003-E+failurePolicy envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-036");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validatePlanIngestPolicyV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("PLAN_INGEST_INVALID");
      expect(result.status === "error" && result.code).not.toBe("PLAN_POLICY_INVALID");
      expect(result.status === "error" && result.code).not.toBe("PLAN_POLICY_DENIED");
      if (row.id === "missing-policy") {
        expect(result.status === "error" && result.code).not.toBe("FAILURE_POLICY_INVALID");
      }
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
      "failurePolicy",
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
    expect(Object.prototype.hasOwnProperty.call(result.value, "planHash")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "budget")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "idempotencyKey")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
  });

  it("003-E five-key and F six-key envelopes are independently illegal across siblings", () => {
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
    expect(validatePlanIngestPolicyV1(LEGAL_E)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
    const policy = validatePlanIngestPolicyV1(LEGAL_F);
    expect(policy.status).toBe("ok");
    if (policy.status !== "ok") throw new Error("expected ok");
    expect(policy.value.runRef).toEqual(LEGAL_RUN_REF);
    expect(policy.value.turnRef).toEqual(LEGAL_TURN_REF);
    expect(policy.value.planResourceRef).toEqual(LEGAL_RESOURCE_REF);
    expect(policy.value.failurePolicy).toBe("fail-dependents");
    expect(policy.value.nodes).toHaveLength(1);
    expect(policy.value.dependencies).toEqual([]);
    expect(Object.keys(policy.value)).toEqual([
      "nodes",
      "dependencies",
      "runRef",
      "turnRef",
      "planResourceRef",
      "failurePolicy",
    ]);
    expect(validatePlanIngestResourceV1(LEGAL_F)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
  });

  it("LEGAL_D plus failurePolicy without planResourceRef is PLAN_INVALID", () => {
    expect(
      validatePlanIngestPolicyV1({
        ...LEGAL_D,
        failurePolicy: "fail-dependents",
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("empty-string policy is FAILURE_POLICY_INVALID", () => {
    expect(
      validatePlanIngestPolicyV1({
        ...LEGAL_F,
        failurePolicy: "",
      }),
    ).toEqual({ status: "error", code: "FAILURE_POLICY_INVALID" });
  });

  it("source extracts 003-E, leftover-pins failurePolicy via 001-A, and does not invent ingest codes", () => {
    expect(SOURCE).toContain("validatePlanIngestResourceV1");
    expect(SOURCE).toContain("classifyBoardFailurePolicyV1");
    expect(SOURCE).not.toContain("classifyBoardFailurePolicyV1(input)");
    expect(SOURCE).not.toContain("validatePlanIngestTurnV1");
    expect(SOURCE).not.toContain("validatePlanIngestRunV1");
    expect(SOURCE).not.toContain("validatePlanGraphDraftsV1");
    expect(SOURCE).not.toContain("prepareBoardCreateV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("PLAN_INGEST_INVALID");
    expect(SOURCE).not.toContain("PLAN_POLICY_INVALID");
    expect(SOURCE).not.toContain("PLAN_POLICY_DENIED");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("session/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
