import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateBoardListBoardRefV1 } from "../../../src/taskboard/core/domain/list-nodes-board-ref.js";
import { validateBoardListLimitV1 } from "../../../src/taskboard/core/domain/list-nodes-limit.js";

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
  fixtureId: "FX-ITEM-09-039";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/list-nodes-limit.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/list-nodes-limit.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-cursor",
  "missing-limit",
  "limit-zero",
  "limit-too-big",
  "missing-ref",
  "extra-persist",
  "extra-root",
] as const;

const LEGAL_K = Object.freeze({
  states: Object.freeze([] as const),
});
const LEGAL_BOARD_REF = Object.freeze({
  kind: "task-board" as const,
  id: "board.1",
  revision: 1,
});
const LEGAL_L = Object.freeze({
  states: LEGAL_K.states,
  boardRef: LEGAL_BOARD_REF,
});
const LEGAL_M = Object.freeze({
  states: LEGAL_L.states,
  boardRef: LEGAL_BOARD_REF,
  limit: 1,
});

describe("FX-ITEM-09-039 listNodes 002-L+limit envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-039");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateBoardListLimitV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).toBe("LIMIT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("LIST_LIMIT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("BOARD_REF_INVALID");
      expect(result.status === "error" && result.code).not.toBe("STATES_INVALID");
      expect(result.status === "error" && result.code).not.toBe("CURSOR_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.states)).toBe(true);
    expect(Object.isFrozen(result.value.boardRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["states", "boardRef", "limit"]);
    expect(result.value.states).toEqual([]);
    expect(result.value.boardRef).toEqual({
      kind: "task-board",
      id: "board.1",
      revision: 1,
    });
    expect(result.value.limit).toBe(1);
    expect(Object.prototype.hasOwnProperty.call(result.value, "afterCursor")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "cursor")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "fingerprint")).toBe(false);
  });

  it("002-L two-key and M three-key envelopes are independently illegal across siblings", () => {
    const envelope = validateBoardListBoardRefV1(LEGAL_L);
    expect(envelope.status).toBe("ok");
    if (envelope.status !== "ok") throw new Error("expected ok");
    expect(envelope.value.states).toEqual([]);
    expect(envelope.value.boardRef).toEqual(LEGAL_BOARD_REF);
    expect(Object.keys(envelope.value)).toEqual(["states", "boardRef"]);
    expect(validateBoardListLimitV1(LEGAL_L)).toEqual({
      status: "error",
      code: "LIMIT_INVALID",
    });
    const limited = validateBoardListLimitV1(LEGAL_M);
    expect(limited.status).toBe("ok");
    if (limited.status !== "ok") throw new Error("expected ok");
    expect(limited.value.states).toEqual([]);
    expect(limited.value.boardRef).toEqual(LEGAL_BOARD_REF);
    expect(limited.value.limit).toBe(1);
    expect(Object.keys(limited.value)).toEqual(["states", "boardRef", "limit"]);
    expect(validateBoardListBoardRefV1(LEGAL_M)).toEqual({
      status: "error",
      code: "LIMIT_INVALID",
    });
  });

  it("limit=-0 is LIMIT_INVALID", () => {
    expect(
      validateBoardListLimitV1({
        states: [],
        boardRef: { kind: "task-board", id: "board.1", revision: 1 },
        limit: -0,
      }),
    ).toEqual({ status: "error", code: "LIMIT_INVALID" });
  });

  it("source extracts 002-L, leftover-pins limit via 001-B, and does not invent list codes", () => {
    expect(SOURCE).toContain("validateBoardListBoardRefV1");
    expect(SOURCE).toContain("validateBoardQueryLimitV1");
    expect(SOURCE).not.toContain("validateBoardQueryLimitV1(input)");
    expect(SOURCE).not.toContain("validateBoardListBoardRefV1(input)");
    expect(SOURCE).not.toContain("validateBoardNodeStatesFilterV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("LIST_LIMIT_INVALID");
    expect(SOURCE).not.toContain("BOARD_NOT_FOUND");
    expect(SOURCE).not.toContain("BOARD_REF_INVALID");
    expect(SOURCE).not.toContain("STATES_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
