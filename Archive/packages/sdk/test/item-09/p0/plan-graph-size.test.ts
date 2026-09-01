import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validatePlanGraphSizeV1 } from "../../../src/taskboard/core/domain/plan-graph-size.js";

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
  fixtureId: "FX-ITEM-09-023";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/plan-graph-size.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/plan-graph-size.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-key",
  "too-many-nodes",
  "too-many-deps",
  "nodes-not-array",
] as const;

describe("FX-ITEM-09-023 Plan graph size Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-023");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validatePlanGraphSizeV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(result.value.nodeCount).toBe(row.expected.nodeCount);
    expect(result.value.dependencyCount).toBe(row.expected.dependencyCount);
  });

  it("array extra own key is PLAN_INVALID not PLAN_TOO_LARGE", () => {
    const nodes = [{}] as unknown[];
    Object.defineProperty(nodes, "extra", {
      value: true,
      enumerable: true,
      configurable: true,
      writable: true,
    });
    const result = validatePlanGraphSizeV1({
      nodes,
      dependencies: [],
    });
    expect(result).toEqual({ status: "error", code: "PLAN_INVALID" });
  });

  it("source does not persist or call 001-D / 002-D / draft", () => {
    expect(SOURCE).not.toContain("reduceBoardDagV1");
    expect(SOURCE).not.toContain("prepareBoardAddNodesV1");
    expect(SOURCE).not.toContain("validateTaskNodeDraftV1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
