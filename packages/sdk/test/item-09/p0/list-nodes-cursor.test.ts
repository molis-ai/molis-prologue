import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateBoardListCursorV1 } from "../../../src/taskboard/core/domain/list-nodes-cursor.js";
import { validateBoardListLimitV1 } from "../../../src/taskboard/core/domain/list-nodes-limit.js";

type Expected = Readonly<{
  status: "ok" | "error";
  afterCursor?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-043";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/list-nodes-cursor.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/list-nodes-cursor.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-persist",
  "missing-cursor",
  "missing-limit",
  "empty-cursor",
  "extra-root",
  "extra-execute",
] as const;

const LEGAL_BOARD_REF = Object.freeze({
  kind: "task-board" as const,
  id: "board.1",
  revision: 1,
});
const LEGAL_L = Object.freeze({
  states: Object.freeze([] as const),
  boardRef: LEGAL_BOARD_REF,
});
const LEGAL_M = Object.freeze({
  ...LEGAL_L,
  limit: 1,
});
const LEGAL_N = Object.freeze({
  ...LEGAL_M,
  afterCursor: "cur.1",
});

describe("FX-ITEM-09-043 listNodes 002-M+afterCursor envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-043");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateBoardListCursorV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).toBe("LIMIT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("LIST_CURSOR_INVALID");
      expect(result.status === "error" && result.code).not.toBe("CURSOR_INVALID");
      expect(result.status === "error" && result.code).not.toBe("BOARD_REF_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.states)).toBe(true);
    expect(Object.isFrozen(result.value.boardRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["states", "boardRef", "limit", "afterCursor"]);
    expect(result.value.states).toEqual([]);
    expect(result.value.boardRef).toEqual({
      kind: "task-board",
      id: "board.1",
      revision: 1,
    });
    expect(result.value.limit).toBe(1);
    expect(result.value.afterCursor).toBe(row.expected.afterCursor);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "cursor")).toBe(false);
  });

  it("002-M three-key and N four-key envelopes are independently illegal across siblings", () => {
    const limited = validateBoardListLimitV1(LEGAL_M);
    expect(limited.status).toBe("ok");
    if (limited.status !== "ok") throw new Error("expected ok");
    expect(Object.keys(limited.value)).toEqual(["states", "boardRef", "limit"]);
    expect(validateBoardListCursorV1(LEGAL_M)).toEqual({
      status: "error",
      code: "LIMIT_INVALID",
    });
    const cursor = validateBoardListCursorV1(LEGAL_N);
    expect(cursor.status).toBe("ok");
    if (cursor.status !== "ok") throw new Error("expected ok");
    expect(cursor.value.afterCursor).toBe("cur.1");
    expect(Object.keys(cursor.value)).toEqual(["states", "boardRef", "limit", "afterCursor"]);
    expect(validateBoardListLimitV1(LEGAL_N)).toEqual({
      status: "error",
      code: "LIMIT_INVALID",
    });
  });

  it("LEGAL_L plus afterCursor without limit is LIMIT_INVALID", () => {
    expect(
      validateBoardListCursorV1({
        ...LEGAL_L,
        afterCursor: "cur.1",
      }),
    ).toEqual({ status: "error", code: "LIMIT_INVALID" });
  });

  it("UTF-8 257 cursor is LIMIT_INVALID", () => {
    expect(
      validateBoardListCursorV1({
        ...LEGAL_N,
        afterCursor: "a".repeat(257),
      }),
    ).toEqual({ status: "error", code: "LIMIT_INVALID" });
  });

  it("NUL cursor is LIMIT_INVALID", () => {
    expect(
      validateBoardListCursorV1({
        ...LEGAL_N,
        afterCursor: "cur\0.1",
      }),
    ).toEqual({ status: "error", code: "LIMIT_INVALID" });
  });

  it("unpaired surrogate cursor is LIMIT_INVALID", () => {
    expect(
      validateBoardListCursorV1({
        ...LEGAL_N,
        afterCursor: "cur.\uD800",
      }),
    ).toEqual({ status: "error", code: "LIMIT_INVALID" });
  });

  it("source extracts 002-M, leftover-pins afterCursor locally, and does not invent cursor codes", () => {
    expect(SOURCE).toContain("validateBoardListLimitV1");
    expect(SOURCE).not.toContain("validateBoardListBoardRefV1");
    expect(SOURCE).not.toContain("validateBoardQueryLimitV1");
    expect(SOURCE).not.toContain("validateBoardNodeStatesFilterV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("LIST_CURSOR_INVALID");
    expect(SOURCE).not.toContain("CURSOR_INVALID");
    expect(SOURCE).not.toContain("BOARD_REF_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("session/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
