import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validatePlanGraphDraftsV1 } from "../../../src/taskboard/core/domain/plan-graph-drafts.js";

type Expected = Readonly<{
  status: "ok" | "error";
  nodeCount?: number;
  dependencyCount?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-032";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/plan-graph-drafts.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/plan-graph-drafts.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "legal-path",
  "too-many-nodes",
  "extra-key",
  "duplicate-key",
  "dangling-edge",
  "cycle",
  "bad-draft",
] as const;

describe("FX-ITEM-09-032 Plan graph drafts envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-032");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validatePlanGraphDraftsV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.nodes)).toBe(true);
    expect(Object.isFrozen(result.value.dependencies)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["nodes", "dependencies"]);
    expect(result.value.nodes).toHaveLength(row.expected.nodeCount ?? 0);
    expect(result.value.dependencies).toHaveLength(row.expected.dependencyCount ?? 0);
  });

  it("empty graph is ok; duplicate edge is DEPENDENCY_INVALID", () => {
    const empty = validatePlanGraphDraftsV1({ nodes: [], dependencies: [] });
    expect(empty.status).toBe("ok");
    if (empty.status !== "ok") throw new Error("expected ok");
    expect(empty.value.nodes).toEqual([]);
    expect(empty.value.dependencies).toEqual([]);
    const duplicateEdge = validatePlanGraphDraftsV1({
      nodes: [
        {
          clientNodeKey: "n1",
          kind: "agent",
          titleSummary: "Draft the next node",
          optional: false,
          inputResourceRefs: [],
        },
        {
          clientNodeKey: "n2",
          kind: "tool",
          titleSummary: "Run the tool",
          optional: false,
          inputResourceRefs: [],
        },
      ],
      dependencies: [
        { fromClientNodeKey: "n1", toClientNodeKey: "n2" },
        { fromClientNodeKey: "n1", toClientNodeKey: "n2" },
      ],
    });
    expect(duplicateEdge).toEqual({ status: "error", code: "DEPENDENCY_INVALID" });
  });

  it("source calls 003-A / 002-B / 002-C and does not wrap 002-D", () => {
    expect(SOURCE).toContain("validatePlanGraphSizeV1");
    expect(SOURCE).toContain("validateTaskNodeDraftV1");
    expect(SOURCE).toContain("validateDependencyDraftV1");
    expect(SOURCE).not.toContain("prepareBoardAddNodesV1");
    expect(SOURCE).not.toContain("reduceBoardDagV1");
    expect(SOURCE).not.toContain("PLAN_GRAPH_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
