import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateBoardListBoardRefV1 } from "../../../src/taskboard/core/domain/list-nodes-board-ref.js";
import { validateBoardSubscribeBoardRefV1 } from "../../../src/taskboard/core/domain/subscribe-board-ref.js";
import { validateBoardSubscribeBufferV1 } from "../../../src/taskboard/core/domain/subscribe-buffer.js";

type Expected = Readonly<{
  status: "ok" | "error";
  bufferSize?: number;
  boardId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-047";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/subscribe-board-ref.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/subscribe-board-ref.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-persist",
  "missing-board",
  "missing-buffer",
  "extra-cursor",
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
const LEGAL_L = Object.freeze({
  states: Object.freeze([] as const),
  boardRef: LEGAL_BOARD_REF,
});

describe("FX-ITEM-09-047 Board subscribe 002-P+boardRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-047");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateBoardSubscribeBoardRefV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).toBe("SUBSCRIPTION_INVALID");
      expect(result.status === "error" && result.code).not.toBe("BUFFER_INVALID");
      expect(result.status === "error" && result.code).not.toBe("BOARD_REF_INVALID");
      expect(result.status === "error" && result.code).not.toBe("LIMIT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.boardRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["bufferSize", "boardRef"]);
    expect(result.value.bufferSize).toBe(row.expected.bufferSize);
    expect(result.value.boardRef).toEqual({
      kind: "task-board",
      id: row.expected.boardId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "afterCursor")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "signal")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
  });

  it("002-P one-key and Q two-key envelopes are independently illegal across siblings", () => {
    const buffered = validateBoardSubscribeBufferV1(LEGAL_P);
    expect(buffered.status).toBe("ok");
    expect(validateBoardSubscribeBoardRefV1(LEGAL_P)).toEqual({
      status: "error",
      code: "SUBSCRIPTION_INVALID",
    });
    const boarded = validateBoardSubscribeBoardRefV1(LEGAL_Q);
    expect(boarded.status).toBe("ok");
    if (boarded.status !== "ok") throw new Error("expected ok");
    expect(boarded.value.boardRef).toEqual(LEGAL_BOARD_REF);
    expect(Object.keys(boarded.value)).toEqual(["bufferSize", "boardRef"]);
    expect(validateBoardSubscribeBufferV1(LEGAL_Q)).toEqual({
      status: "error",
      code: "SUBSCRIPTION_INVALID",
    });
  });

  it("002-L two-key envelope is SUBSCRIPTION_INVALID", () => {
    const listed = validateBoardListBoardRefV1(LEGAL_L);
    expect(listed.status).toBe("ok");
    expect(validateBoardSubscribeBoardRefV1(LEGAL_L)).toEqual({
      status: "error",
      code: "SUBSCRIPTION_INVALID",
    });
  });

  it("wrong boardRef kind is SUBSCRIPTION_INVALID", () => {
    expect(
      validateBoardSubscribeBoardRefV1({
        ...LEGAL_Q,
        boardRef: { kind: "task-node", id: "board.1", revision: 1 },
      }),
    ).toEqual({ status: "error", code: "SUBSCRIPTION_INVALID" });
  });

  it("empty boardRef id is SUBSCRIPTION_INVALID", () => {
    expect(
      validateBoardSubscribeBoardRefV1({
        ...LEGAL_Q,
        boardRef: { kind: "task-board", id: "", revision: 1 },
      }),
    ).toEqual({ status: "error", code: "SUBSCRIPTION_INVALID" });
  });

  it("boardRef revision 0 is SUBSCRIPTION_INVALID", () => {
    expect(
      validateBoardSubscribeBoardRefV1({
        ...LEGAL_Q,
        boardRef: { kind: "task-board", id: "board.1", revision: 0 },
      }),
    ).toEqual({ status: "error", code: "SUBSCRIPTION_INVALID" });
  });

  it("boardRef revision -0 is SUBSCRIPTION_INVALID", () => {
    expect(
      validateBoardSubscribeBoardRefV1({
        ...LEGAL_Q,
        boardRef: { kind: "task-board", id: "board.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SUBSCRIPTION_INVALID" });
  });

  it("source extracts 002-P, leftover-pins boardRef locally, and does not wrap 002-L", () => {
    expect(SOURCE).toContain("validateBoardSubscribeBufferV1");
    expect(SOURCE).not.toContain("validateBoardListBoardRefV1");
    expect(SOURCE).not.toContain("validateBoardQueryLimitV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("BUFFER_INVALID");
    expect(SOURCE).not.toContain("BOARD_REF_INVALID");
    expect(SOURCE).not.toContain("LIMIT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../agent");
    expect(SOURCE).not.toContain("list-nodes-board-ref");
    expect(SOURCE).not.toContain("session/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
