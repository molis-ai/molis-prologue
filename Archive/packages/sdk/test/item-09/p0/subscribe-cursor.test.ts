import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateBoardListCursorV1 } from "../../../src/taskboard/core/domain/list-nodes-cursor.js";
import { validateBoardSubscribeBoardRefV1 } from "../../../src/taskboard/core/domain/subscribe-board-ref.js";
import { validateBoardSubscribeCursorV1 } from "../../../src/taskboard/core/domain/subscribe-cursor.js";

type Expected = Readonly<{
  status: "ok" | "error";
  bufferSize?: number;
  boardId?: string;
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
  fixtureId: "FX-ITEM-09-048";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/subscribe-cursor.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/subscribe-cursor.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-persist",
  "missing-cursor",
  "missing-board",
  "empty-cursor",
  "extra-signal",
  "extra-execute",
] as const;

const LEGAL_BOARD_REF = Object.freeze({
  kind: "task-board" as const,
  id: "board.1",
  revision: 1,
});
const LEGAL_P = Object.freeze({ bufferSize: 1 });
const LEGAL_Q = Object.freeze({
  ...LEGAL_P,
  boardRef: LEGAL_BOARD_REF,
});
const LEGAL_R = Object.freeze({
  ...LEGAL_Q,
  afterCursor: "cur.1",
});
const LEGAL_N = Object.freeze({
  states: Object.freeze([] as const),
  boardRef: LEGAL_BOARD_REF,
  limit: 1,
  afterCursor: "cur.1",
});

describe("FX-ITEM-09-048 Board subscribe 002-Q+afterCursor envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-048");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateBoardSubscribeCursorV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).toBe("SUBSCRIPTION_INVALID");
      expect(result.status === "error" && result.code).not.toBe("CURSOR_INVALID");
      expect(result.status === "error" && result.code).not.toBe("LIST_CURSOR_INVALID");
      expect(result.status === "error" && result.code).not.toBe("BUFFER_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.boardRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["bufferSize", "boardRef", "afterCursor"]);
    expect(result.value.bufferSize).toBe(row.expected.bufferSize);
    expect(result.value.boardRef).toEqual({
      kind: "task-board",
      id: row.expected.boardId,
      revision: 1,
    });
    expect(result.value.afterCursor).toBe(row.expected.afterCursor);
    expect(Object.prototype.hasOwnProperty.call(result.value, "signal")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "cursor")).toBe(false);
  });

  it("002-Q two-key and R three-key envelopes are independently illegal across siblings", () => {
    const boarded = validateBoardSubscribeBoardRefV1(LEGAL_Q);
    expect(boarded.status).toBe("ok");
    expect(validateBoardSubscribeCursorV1(LEGAL_Q)).toEqual({
      status: "error",
      code: "SUBSCRIPTION_INVALID",
    });
    const cursor = validateBoardSubscribeCursorV1(LEGAL_R);
    expect(cursor.status).toBe("ok");
    if (cursor.status !== "ok") throw new Error("expected ok");
    expect(cursor.value.afterCursor).toBe("cur.1");
    expect(Object.keys(cursor.value)).toEqual(["bufferSize", "boardRef", "afterCursor"]);
    expect(validateBoardSubscribeBoardRefV1(LEGAL_R)).toEqual({
      status: "error",
      code: "SUBSCRIPTION_INVALID",
    });
  });

  it("LEGAL_P plus afterCursor without boardRef is SUBSCRIPTION_INVALID", () => {
    expect(
      validateBoardSubscribeCursorV1({
        ...LEGAL_P,
        afterCursor: "cur.1",
      }),
    ).toEqual({ status: "error", code: "SUBSCRIPTION_INVALID" });
  });

  it("002-N four-key envelope is SUBSCRIPTION_INVALID", () => {
    const listed = validateBoardListCursorV1(LEGAL_N);
    expect(listed.status).toBe("ok");
    expect(validateBoardSubscribeCursorV1(LEGAL_N)).toEqual({
      status: "error",
      code: "SUBSCRIPTION_INVALID",
    });
  });

  it("UTF-8 257 cursor is SUBSCRIPTION_INVALID", () => {
    expect(
      validateBoardSubscribeCursorV1({
        ...LEGAL_R,
        afterCursor: "a".repeat(257),
      }),
    ).toEqual({ status: "error", code: "SUBSCRIPTION_INVALID" });
  });

  it("NUL cursor is SUBSCRIPTION_INVALID", () => {
    expect(
      validateBoardSubscribeCursorV1({
        ...LEGAL_R,
        afterCursor: "cur\0.1",
      }),
    ).toEqual({ status: "error", code: "SUBSCRIPTION_INVALID" });
  });

  it("unpaired surrogate cursor is SUBSCRIPTION_INVALID", () => {
    expect(
      validateBoardSubscribeCursorV1({
        ...LEGAL_R,
        afterCursor: "cur.\uD800",
      }),
    ).toEqual({ status: "error", code: "SUBSCRIPTION_INVALID" });
  });

  it("source extracts 002-Q, leftover-pins afterCursor locally, and does not wrap 002-N", () => {
    expect(SOURCE).toContain("validateBoardSubscribeBoardRefV1");
    expect(SOURCE).not.toContain("validateBoardSubscribeBufferV1");
    expect(SOURCE).not.toContain("validateBoardListCursorV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("CURSOR_INVALID");
    expect(SOURCE).not.toContain("LIST_CURSOR_INVALID");
    expect(SOURCE).not.toContain("BUFFER_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../agent");
    expect(SOURCE).not.toContain("list-nodes-cursor");
    expect(SOURCE).not.toContain("session/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
