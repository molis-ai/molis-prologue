import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { persistBoardGoalWriteV1 } from "../../../src/taskboard/application/persist-goal.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  storeRevision?: number;
  commitCalls?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  command: "set" | "clear";
  replay: boolean;
  extra: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-030";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/persist-goal.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/application/persist-goal.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = ["legal-set", "set-replay", "extra-key"] as const;
const OWNER = Object.freeze({ appId: "app.1", ownerSubjectId: "user.1" });
const STORE_EPOCH = `sha256:${"ab".repeat(32)}` as const;
const SET_ENVELOPE = Object.freeze({
  boardRef: Object.freeze({ kind: "task-board", id: "b1", revision: 1 }),
  expectedRevision: 1,
  idempotencyKey: "set-goal-1",
  goal: Object.freeze({
    outcome: "Ship",
    constraints: Object.freeze([]),
    verification: Object.freeze({ algorithm: "goal-v1" }),
  }),
});

function wrapStore(
  store: ReturnType<typeof createAtomicStoreKernel>,
  counts: { commit: number },
) {
  return {
    list: store.list.bind(store),
    get: store.get.bind(store),
    async commit(request: Parameters<typeof store.commit>[0]) {
      counts.commit += 1;
      return store.commit(request);
    },
  };
}

function persistInput(
  store: unknown,
  row: CaseInput,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    store,
    runtimeOwner: OWNER,
    command: row.command,
    envelope: SET_ENVELOPE,
  };
  if (row.extra === true) payload.current = true;
  return payload;
}

describe("FX-ITEM-09-030 Goal persist-intent AtomicStore CAS", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-030");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const first = persistInput(wrapped, row.input);
    const firstResult = await persistBoardGoalWriteV1(first);
    const result = row.input.replay === true
      ? await persistBoardGoalWriteV1(first)
      : firstResult;
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      if (row.expected.commitCalls !== undefined) {
        expect(counts.commit).toBe(row.expected.commitCalls);
      }
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.storeRevision).toBe(row.expected.storeRevision);
    expect(result.value.persistIntent.kind).toBe("task-board-entry");
    expect(result.value.persistIntent.codecId).toBe("task-board-entry-v1");
    expect(result.value.boardRef.kind).toBe("task-board");
    if (row.expected.commitCalls !== undefined) {
      expect(counts.commit).toBe(row.expected.commitCalls);
    }
  });

  it("stale expectedRevision is BOARD_REVISION_CONFLICT and write=0", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const first = await persistBoardGoalWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "set",
      envelope: SET_ENVELOPE,
    });
    expect(first.status).toBe("ok");
    const second = await persistBoardGoalWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "set",
      envelope: {
        ...SET_ENVELOPE,
        expectedRevision: 2,
        idempotencyKey: "set-goal-2",
        goal: { ...SET_ENVELOPE.goal, outcome: "Ship later" },
      },
    });
    expect(second).toEqual({ status: "error", code: "BOARD_REVISION_CONFLICT" });
    expect(counts.commit).toBe(1);
  });

  it("source calls 011-E and does not invent goal-entry", () => {
    expect(SOURCE).toContain("prepareBoardGoalPersistIntentV1(");
    expect(SOURCE).toContain("computeAtomicCommitFingerprint");
    expect(SOURCE).toContain("task-board-entry");
    expect(SOURCE).not.toContain("goal-entry");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("from \"../../storage");
  });
});
