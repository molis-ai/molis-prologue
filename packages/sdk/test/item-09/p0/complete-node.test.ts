import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { prepareBoardCompleteNodeV1 } from "../../../src/taskboard/core/domain/complete-node.js";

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
  fixtureId: "FX-ITEM-09-019";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/complete-node.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/complete-node.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-empty",
  "extra-key",
  "unknown-kind",
  "bad-result-kind",
  "zero-node-revision",
] as const;

describe("FX-ITEM-09-019 Board complete-node Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-019");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = prepareBoardCompleteNodeV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.resultRefs)).toBe(true);
    expect(result.value.kind).toBe("complete-node");
    expect(result.value.nodeRef).toEqual({ kind: "task-node", id: "n1", revision: 1 });
    expect(result.value.expectedNodeRevision).toBe(1);
    expect(result.value.resultRefs).toEqual([]);
  });

  it("duplicate result id is DEPENDENCY_INVALID", () => {
    const result = prepareBoardCompleteNodeV1({
      kind: "complete-node",
      boardRef: { kind: "task-board", id: "b1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "done-1",
      nodeRef: { kind: "task-node", id: "n1", revision: 1 },
      expectedNodeRevision: 1,
      resultRefs: [
        { kind: "result-resource", id: "res.1", revision: 1 },
        { kind: "result-resource", id: "res.1", revision: 2 },
      ],
    });
    expect(result).toEqual({ status: "error", code: "DEPENDENCY_INVALID" });
  });

  it("source does not persist or call 002-F / 001-D", () => {
    expect(SOURCE).not.toContain("prepareBoardStartNodeV1");
    expect(SOURCE).not.toContain("prepareBoardAddNodesV1");
    expect(SOURCE).not.toContain("reduceBoardDagV1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
