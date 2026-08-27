import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { prepareBoardReplaceDependenciesV1 } from "../../../src/taskboard/core/domain/replace-dependencies.js";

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
  fixtureId: "FX-ITEM-09-017";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-09/replace-dependencies.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/replace-dependencies.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-empty",
  "extra-key",
  "unknown-kind",
  "self-ref",
  "bad-node-kind",
] as const;

describe("FX-ITEM-09-017 Board replace-dependencies Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-017");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = prepareBoardReplaceDependenciesV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.dependencyRefs)).toBe(true);
    expect(result.value.kind).toBe("replace-dependencies");
    expect(result.value.nodeRef).toEqual({ kind: "task-node", id: "n1", revision: 1 });
    expect(result.value.dependencyRefs).toEqual([]);
  });

  it("duplicate dependency id is DEPENDENCY_INVALID", () => {
    const result = prepareBoardReplaceDependenciesV1({
      kind: "replace-dependencies",
      boardRef: { kind: "task-board", id: "b1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "rep-1",
      nodeRef: { kind: "task-node", id: "n1", revision: 1 },
      dependencyRefs: [
        { kind: "task-node", id: "n2", revision: 1 },
        { kind: "task-node", id: "n2", revision: 2 },
      ],
    });
    expect(result).toEqual({ status: "error", code: "DEPENDENCY_INVALID" });
  });

  it("source does not persist or call add-nodes / 001-D", () => {
    expect(SOURCE).not.toContain("prepareBoardAddNodesV1");
    expect(SOURCE).not.toContain("reduceBoardDagV1");
    expect(SOURCE).not.toContain("validateDependencyDraftV1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
