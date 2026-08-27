import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { prepareBoardAddNodesV1 } from "../../../src/taskboard/core/domain/add-nodes.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/add-nodes.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/add-nodes.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-one",
  "extra-key",
  "unknown-kind",
  "dangling-edge",
  "cycle-two",
] as const;

const NODE_ONE = {
  clientNodeKey: "n1",
  kind: "agent",
  titleSummary: "Draft the next node",
  optional: false,
  inputResourceRefs: [],
} as const;

describe("FX-ITEM-09-016 Board add-nodes Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-016");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = prepareBoardAddNodesV1(row.input);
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
    expect(result.value.kind).toBe("add-nodes");
    expect(result.value.boardRef).toEqual({ kind: "task-board", id: "b1", revision: 1 });
    expect(result.value.expectedRevision).toBe(1);
    expect(result.value.nodes).toHaveLength(1);
    expect(result.value.nodes[0]?.clientNodeKey).toBe("n1");
    expect(result.value.dependencies).toEqual([]);
  });

  it("duplicate clientNodeKey is DEPENDENCY_INVALID", () => {
    const result = prepareBoardAddNodesV1({
      kind: "add-nodes",
      boardRef: { kind: "task-board", id: "b1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "add-1",
      nodes: [NODE_ONE, { ...NODE_ONE }],
      dependencies: [],
    });
    expect(result).toEqual({ status: "error", code: "DEPENDENCY_INVALID" });
  });

  it("source must call draft validators and must not persist", () => {
    expect(SOURCE).toContain("validateTaskNodeDraftV1");
    expect(SOURCE).toContain("validateDependencyDraftV1");
    expect(SOURCE).not.toContain("reduceBoardDagV1");
    expect(SOURCE).not.toContain("prepareBoardCreateV1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
