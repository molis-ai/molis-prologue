import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getBoardGoalWriteV1 } from "../../../src/taskboard/application/get-goal.js";
import { persistBoardGoalWriteV1 } from "../../../src/taskboard/application/persist-goal.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  storeRevision?: number;
  getCalls?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  seed: "set" | "none";
  extra: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-031";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/get-goal.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/application/get-goal.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = ["get-after-set", "missing", "extra-key"] as const;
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
const MISSING_REF = Object.freeze({
  kind: "task-board" as const,
  id: "missing-board-1",
  revision: 1,
});

function wrapStore(
  store: ReturnType<typeof createAtomicStoreKernel>,
  counts: { get: number; commit: number },
) {
  return {
    list: store.list.bind(store),
    async get(request: Parameters<typeof store.get>[0]) {
      counts.get += 1;
      return store.get(request);
    },
    async commit(request: Parameters<typeof store.commit>[0]) {
      counts.commit += 1;
      return store.commit(request);
    },
  };
}

async function seedSet(
  store: unknown,
  row: CaseInput,
): Promise<Extract<Awaited<ReturnType<typeof persistBoardGoalWriteV1>>, { status: "ok" }>["value"] | undefined> {
  if (row.seed !== "set") return undefined;
  const created = await persistBoardGoalWriteV1({
    store,
    runtimeOwner: OWNER,
    command: "set",
    envelope: SET_ENVELOPE,
  });
  if (created.status !== "ok") return undefined;
  return created.value;
}

function getInput(
  store: unknown,
  row: CaseInput,
  seeded?: { boardRef: { kind: "task-board"; id: string; revision: number } },
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    store,
    runtimeOwner: OWNER,
    boardRef: seeded?.boardRef ?? MISSING_REF,
  };
  if (row.extra === true) payload.latest = true;
  return payload;
}

describe("FX-ITEM-09-031 Goal persist-intent exact-ref get", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-031");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { get: 0, commit: 0 };
    const wrapped = wrapStore(store, counts);
    const seeded = await seedSet(wrapped, row.input);
    const getCountAfterSeed = counts.get;
    const result = await getBoardGoalWriteV1(getInput(wrapped, row.input, seeded));
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      if (row.expected.getCalls !== undefined) {
        expect(counts.get - getCountAfterSeed).toBe(row.expected.getCalls);
      }
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok" || seeded === undefined) return;
    expect(result.value.storeRevision).toBe(row.expected.storeRevision);
    expect(result.value.persistIntent).toEqual(seeded.persistIntent);
    expect(result.value.boardRef).toEqual(seeded.boardRef);
    expect(result.value.persistIntent.kind).toBe("task-board-entry");
    expect(result.value.persistIntent.codecId).toBe("task-board-entry-v1");
  });

  it("stale revision is BOARD_NOT_FOUND and not silent latest", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const wrapped = wrapStore(store, { get: 0, commit: 0 });
    const first = await persistBoardGoalWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "set",
      envelope: SET_ENVELOPE,
    });
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    const stale = await getBoardGoalWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      boardRef: { kind: "task-board", id: first.value.boardRef.id, revision: 2 },
    });
    expect(stale).toEqual({ status: "error", code: "BOARD_NOT_FOUND" });
    const current = await getBoardGoalWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      boardRef: first.value.boardRef,
    });
    expect(current.status).toBe("ok");
    if (current.status !== "ok") return;
    expect(current.value.persistIntent).toEqual(first.value.persistIntent);
    expect(current.value.storeRevision).toBe(1);
  });

  it("other runtime owner cannot observe the row", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const wrapped = wrapStore(store, { get: 0, commit: 0 });
    const first = await persistBoardGoalWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "set",
      envelope: SET_ENVELOPE,
    });
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    const result = await getBoardGoalWriteV1({
      store: wrapped,
      runtimeOwner: { appId: "app.1", ownerSubjectId: "other" },
      boardRef: first.value.boardRef,
    });
    expect(result).toEqual({ status: "error", code: "BOARD_NOT_FOUND" });
  });

  it("source reuses 011-F codec and does not invent goal-entry", () => {
    expect(SOURCE).toContain("getBoardGoalWriteV1");
    expect(SOURCE).toContain("TASK_BOARD_ENTRY_STORE_CODEC");
    expect(SOURCE).not.toContain("persistBoardGoalWriteV1");
    expect(SOURCE).not.toContain("goal-entry");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("from \"../../storage");
  });
});
