import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateParentLinkV1 } from "../../../src/subagent/core/domain/parent-link.js";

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
  fixtureId: "FX-ITEM-17-020";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/parent-link.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/parent-link.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-link",
  "extra-key",
  "bad-session-kind",
  "missing-assignment",
  "bad-revision",
] as const;

describe("FX-ITEM-17-020 ParentLink Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-020");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateParentLinkV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(result.value.parentSessionRef).toEqual({
      kind: "session",
      id: "s1",
      revision: 1,
    });
    expect(result.value.parentOperationRef).toEqual({
      kind: "operation",
      id: "op.1",
      revision: 1,
    });
    expect(result.value.assignmentRef).toEqual({
      kind: "task-assignment",
      id: "as.1",
      revision: 1,
    });
  });

  it("source does not persist or invent digest", () => {
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
