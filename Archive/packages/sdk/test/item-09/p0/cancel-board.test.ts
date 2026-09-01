import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { prepareBoardCancelBoardV1 } from "../../../src/taskboard/core/domain/cancel-board.js";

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
  fixtureId: "FX-ITEM-09-022";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/cancel-board.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/cancel-board.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-cancel",
  "extra-key",
  "unknown-kind",
  "empty-reason",
  "zero-revision",
] as const;

describe("FX-ITEM-09-022 Board cancel-board Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-022");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = prepareBoardCancelBoardV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(result.value.kind).toBe("cancel-board");
    expect(result.value.boardRef).toEqual({ kind: "task-board", id: "b1", revision: 1 });
    expect(result.value.expectedRevision).toBe(1);
    expect(result.value.reasonCode).toBe("user-cancel");
  });

  it("NUL reasonCode is DEPENDENCY_INVALID", () => {
    const result = prepareBoardCancelBoardV1({
      kind: "cancel-board",
      boardRef: { kind: "task-board", id: "b1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "cancel-board-1",
      reasonCode: "user\0cancel",
    });
    expect(result).toEqual({ status: "error", code: "DEPENDENCY_INVALID" });
  });

  it("source does not persist or call 002-I / 002-H / 001-D", () => {
    expect(SOURCE).not.toContain("prepareBoardCancelNodeV1");
    expect(SOURCE).not.toContain("prepareBoardFailNodeV1");
    expect(SOURCE).not.toContain("reduceBoardDagV1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
