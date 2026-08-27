import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { prepareBoardCreateV1 } from "../../../src/taskboard/core/domain/board-create.js";

type Expected = Readonly<{
  status: "ok" | "error";
  revision?: number;
  boardState?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/board-create.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/board-create.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-create",
  "extra-key",
  "unknown-policy",
  "bad-run-kind",
  "empty-key",
] as const;

describe("FX-ITEM-09-013 Board create command Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-013");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = prepareBoardCreateV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(result.value.revision).toBe(1);
    expect(Object.is(result.value.revision, -0)).toBe(false);
    expect(result.value.boardState).toBe("created");
    expect(result.value.failurePolicy).toBe("fail-dependents");
    expect(result.value.runRef).toEqual({ kind: "agent-run", id: "run.1", revision: 1 });
    expect(result.value.idempotencyKey).toBe("board:c:1");
  });

  it("optional titleSummary round-trips", () => {
    const result = prepareBoardCreateV1({
      runRef: { kind: "agent-run", id: "run.1", revision: 1 },
      failurePolicy: "block-dependents",
      idempotencyKey: "board:c:2",
      titleSummary: "Plan the next slice",
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.titleSummary).toBe("Plan the next slice");
    expect(result.value.boardState).toBe("created");
    expect(result.value.failurePolicy).toBe("block-dependents");
  });

  it("source calls 001-A and does not reduce empty DAG or invent digest", () => {
    expect(SOURCE).toContain("classifyBoardFailurePolicyV1");
    expect(SOURCE).not.toContain("reduceBoardDagV1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("from \"../../../session");
    expect(SOURCE).not.toContain("from \"../../../host");
  });
});
