import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validatePlanIngestHashV1 } from "../../../src/taskboard/core/domain/plan-ingest-hash.js";
import { validatePlanIngestIdempotencyV1 } from "../../../src/taskboard/core/domain/plan-ingest-idempotency.js";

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
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-041";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/plan-ingest-hash.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/plan-ingest-hash.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-budget",
  "missing-hash",
  "missing-key",
  "empty-hash",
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
const LEGAL_F = Object.freeze({
  ...LEGAL_DRAFT,
  runRef: LEGAL_RUN_REF,
  turnRef: LEGAL_TURN_REF,
  planResourceRef: LEGAL_RESOURCE_REF,
  failurePolicy: "fail-dependents" as const,
});
const LEGAL_G = Object.freeze({
  ...LEGAL_F,
  idempotencyKey: "key.1",
});
const LEGAL_H = Object.freeze({
  ...LEGAL_G,
  planHash: "hash.1",
});

describe("FX-ITEM-09-041 Plan ingest 003-G+planHash envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-041");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validatePlanIngestHashV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("PLAN_INGEST_INVALID");
      expect(result.status === "error" && result.code).not.toBe("PLAN_HASH_INVALID");
      expect(result.status === "error" && result.code).not.toBe("PLAN_DIGEST_INVALID");
      if (row.id === "missing-hash") {
        expect(result.status === "error" && result.code).toBe("PLAN_INVALID");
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
      "idempotencyKey",
      "planHash",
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
    expect(Object.prototype.hasOwnProperty.call(result.value, "budget")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
  });

  it("003-G seven-key and H eight-key envelopes are independently illegal across siblings", () => {
    const ingest = validatePlanIngestIdempotencyV1(LEGAL_G);
    expect(ingest.status).toBe("ok");
    if (ingest.status !== "ok") throw new Error("expected ok");
    expect(ingest.value.idempotencyKey).toBe("key.1");
    expect(Object.keys(ingest.value)).toEqual([
      "nodes",
      "dependencies",
      "runRef",
      "turnRef",
      "planResourceRef",
      "failurePolicy",
      "idempotencyKey",
    ]);
    expect(validatePlanIngestHashV1(LEGAL_G)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
    const hashed = validatePlanIngestHashV1(LEGAL_H);
    expect(hashed.status).toBe("ok");
    if (hashed.status !== "ok") throw new Error("expected ok");
    expect(hashed.value.planHash).toBe("hash.1");
    expect(hashed.value.idempotencyKey).toBe("key.1");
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
    expect(validatePlanIngestIdempotencyV1(LEGAL_H)).toEqual({
      status: "error",
      code: "PLAN_INVALID",
    });
  });

  it("LEGAL_F plus planHash without idempotencyKey is PLAN_INVALID", () => {
    expect(
      validatePlanIngestHashV1({
        ...LEGAL_F,
        planHash: "hash.1",
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("UTF-8 257 hash is PLAN_INVALID", () => {
    expect(
      validatePlanIngestHashV1({
        ...LEGAL_H,
        planHash: "a".repeat(257),
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("NUL hash is PLAN_INVALID", () => {
    expect(
      validatePlanIngestHashV1({
        ...LEGAL_H,
        planHash: "hash\0.1",
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("unpaired surrogate hash is PLAN_INVALID", () => {
    expect(
      validatePlanIngestHashV1({
        ...LEGAL_H,
        planHash: "hash.\uD800",
      }),
    ).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("source extracts 003-G, leftover-pins planHash locally, and does not invent digest codes", () => {
    expect(SOURCE).toContain("validatePlanIngestIdempotencyV1");
    expect(SOURCE).not.toContain("validatePlanIngestPolicyV1");
    expect(SOURCE).not.toContain("validatePlanIngestResourceV1");
    expect(SOURCE).not.toContain("validatePlanIngestTurnV1");
    expect(SOURCE).not.toContain("validatePlanIngestRunV1");
    expect(SOURCE).not.toContain("validatePlanGraphDraftsV1");
    expect(SOURCE).not.toContain("prepareBoardCreateV1");
    expect(SOURCE).not.toContain("classifyBoardFailurePolicyV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("PLAN_INGEST_INVALID");
    expect(SOURCE).not.toContain("PLAN_HASH_INVALID");
    expect(SOURCE).not.toContain("PLAN_DIGEST_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("session/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
