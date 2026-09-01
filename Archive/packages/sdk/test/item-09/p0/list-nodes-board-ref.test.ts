import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateBoardListBoardRefV1 } from "../../../src/taskboard/core/domain/list-nodes-board-ref.js";
import { validateBoardNodeStatesFilterV1 } from "../../../src/taskboard/core/domain/node-states-filter.js";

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
  fixtureId: "FX-ITEM-09-038";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/list-nodes-board-ref.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/list-nodes-board-ref.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "missing-ref",
  "wrong-kind",
  "extra-limit",
  "extra-cursor",
  "unknown-state",
  "extra-root",
  "extra-persist",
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

describe("FX-ITEM-09-038 listNodes 002-K+boardRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-038");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateBoardListBoardRefV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).toBe("LIMIT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("BOARD_REF_INVALID");
      expect(result.status === "error" && result.code).not.toBe("STATES_INVALID");
      expect(result.status === "error" && result.code).not.toBe("BOARD_NOT_FOUND");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.states)).toBe(true);
    expect(Object.isFrozen(result.value.boardRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["states", "boardRef"]);
    expect(result.value.states).toEqual([]);
    expect(result.value.boardRef).toEqual({
      kind: "task-board",
      id: "board.1",
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "limit")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "afterCursor")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
  });

  it("002-K one-key and L two-key envelopes are independently illegal across siblings", () => {
    const filter = validateBoardNodeStatesFilterV1(LEGAL_K);
    expect(filter.status).toBe("ok");
    if (filter.status !== "ok") throw new Error("expected ok");
    expect(filter.value.states).toEqual([]);
    expect(Object.keys(filter.value)).toEqual(["states"]);
    expect(validateBoardListBoardRefV1(LEGAL_K)).toEqual({
      status: "error",
      code: "LIMIT_INVALID",
    });
    const envelope = validateBoardListBoardRefV1(LEGAL_L);
    expect(envelope.status).toBe("ok");
    if (envelope.status !== "ok") throw new Error("expected ok");
    expect(envelope.value.states).toEqual([]);
    expect(envelope.value.boardRef).toEqual(LEGAL_BOARD_REF);
    expect(Object.keys(envelope.value)).toEqual(["states", "boardRef"]);
    expect(validateBoardNodeStatesFilterV1(LEGAL_L)).toEqual({
      status: "error",
      code: "LIMIT_INVALID",
    });
  });

  it("boardRef.revision=-0 is LIMIT_INVALID", () => {
    expect(
      validateBoardListBoardRefV1({
        states: [],
        boardRef: { kind: "task-board", id: "board.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "LIMIT_INVALID" });
  });

  it("source extracts 002-K and does not invent list codes", () => {
    expect(SOURCE).toContain("validateBoardNodeStatesFilterV1");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).not.toContain("validateBoardQueryLimitV1");
    expect(SOURCE).not.toContain("validateExactRef");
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
