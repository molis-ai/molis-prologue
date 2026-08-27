import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getBoardGoalWriteV1 } from "../../../src/taskboard/core/application/get-goal.js";
import { persistBoardGoalWriteV1 } from "../../../src/taskboard/core/application/persist-goal.js";
import { createTaskBoardApplicationV1 } from "../../../src/taskboard/core/application/board-service.js";
import { TASK_BOARD_ENTRY_STORE_CODEC } from "../../../src/taskboard/core/application/board-codec.js";
import { prepareBoardGoalPersistIntentV1 } from "../../../src/taskboard/core/domain/goal-persist-intent.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { computeAtomicCommitFingerprint } from "../../../src/kernel/atomic-commit-fingerprint.js";
import { createVirtualClock } from "../../../src/testing/virtual-clock.js";

const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/application/get-goal.ts", import.meta.url),
  "utf8",
);
const OWNER = Object.freeze({ appId: "app.1", ownerSubjectId: "user.1" });
const STORE_EPOCH = `sha256:${"ab".repeat(32)}` as const;
const CLOCK_SEED = `sha256:${"cd".repeat(32)}` as const;
const RUN_REF = Object.freeze({ kind: "agent-run" as const, id: "run.1", revision: 1 });
const BOARD_REF = Object.freeze({ kind: "task-board" as const, id: "board_legacy_1", revision: 1 });

function wrapClock(clock: ReturnType<typeof createVirtualClock>) {
  return Object.freeze({
    now() {
      return clock.now();
    },
  });
}

function runRoots() {
  return Object.freeze({
    async get(input: { readonly runRef: typeof RUN_REF }) {
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          schemaVersion: 1 as const,
          runRef: input.runRef,
          sessionRef: Object.freeze({ kind: "session" as const, id: "session.1", revision: 1 }),
          operationRef: Object.freeze({ kind: "operation" as const, id: "op.1", revision: 1 }),
          state: "running" as const,
        }),
      });
    },
  });
}

function boardEvents() {
  return Object.freeze({
    async append(input: { readonly intent: { readonly streamRef: unknown; readonly eventId: string } }) {
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          schemaVersion: 1 as const,
          streamRef: input.intent.streamRef,
          eventId: input.intent.eventId,
          eventCursor: `cur_${input.intent.eventId}`,
        }),
      });
    },
    subscribe() {
      return Object.freeze({ status: "error" as const, code: "SUBSCRIPTION_UNAVAILABLE" as const });
    },
  });
}

function createApp() {
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const clock = wrapClock(
    createVirtualClock({
      schemaVersion: 1,
      seed: CLOCK_SEED,
      wallTimeMs: 1_000,
      monotonicMs: 1_000,
    }),
  );
  const created = createTaskBoardApplicationV1({
    schemaVersion: 1,
    runtimeOwner: OWNER,
    store,
    clock,
    runRoots: runRoots(),
    boardEvents: boardEvents(),
  });
  if (created.status !== "ok") throw new Error("factory");
  return created.value;
}

describe("FX-ITEM-09-040 Goal query consumer", () => {
  it("reads authoritative goal after set", async () => {
    const application = createApp();
    const created = await application.create({
      runRef: RUN_REF,
      failurePolicy: "fail-dependents",
      idempotencyKey: "create-1",
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const persisted = await persistBoardGoalWriteV1({
      application,
      command: "set",
      envelope: Object.freeze({
        boardRef: created.value.boardRef,
        expectedRevision: created.value.boardRevision,
        idempotencyKey: "set-goal-1",
        goal: Object.freeze({
          outcome: "Ship",
          constraints: Object.freeze([]),
          verification: Object.freeze({ algorithm: "goal-v1" }),
        }),
      }),
    });
    expect(persisted.status).toBe("ok");
    if (persisted.status !== "ok") return;
    const result = await getBoardGoalWriteV1({
      application,
      boardRef: persisted.value.boardRef,
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect("goal" in result.value).toBe(true);
    if (!("goal" in result.value)) return;
    expect(result.value.goal.outcome).toBe("Ship");
    expect(result.value.boardRef).toEqual(persisted.value.boardRef);
  });

  it("missing board is BOARD_NOT_FOUND", async () => {
    const application = createApp();
    const result = await getBoardGoalWriteV1({
      application,
      boardRef: Object.freeze({ kind: "task-board" as const, id: "missing-board-1", revision: 1 }),
    });
    expect(result).toEqual({ status: "error", code: "BOARD_NOT_FOUND" });
  });

  it("extra root key is GOAL_INVALID and application is not called", async () => {
    let getCalls = 0;
    const application = Object.freeze({
      async getGoal() {
        getCalls += 1;
        return Object.freeze({ status: "error" as const, code: "BOARD_NOT_FOUND" as const });
      },
    });
    const result = await getBoardGoalWriteV1({
      application,
      boardRef: BOARD_REF,
      latest: true,
    });
    expect(result).toEqual({ status: "error", code: "GOAL_INVALID" });
    expect(getCalls).toBe(0);
  });

  it("stale revision is BOARD_NOT_FOUND and not silent latest", async () => {
    const application = createApp();
    const created = await application.create({
      runRef: RUN_REF,
      failurePolicy: "fail-dependents",
      idempotencyKey: "create-1",
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const persisted = await persistBoardGoalWriteV1({
      application,
      command: "set",
      envelope: Object.freeze({
        boardRef: created.value.boardRef,
        expectedRevision: created.value.boardRevision,
        idempotencyKey: "set-goal-1",
        goal: Object.freeze({
          outcome: "Ship",
          constraints: Object.freeze([]),
          verification: Object.freeze({ algorithm: "goal-v1" }),
        }),
      }),
    });
    expect(persisted.status).toBe("ok");
    if (persisted.status !== "ok") return;
    const stale = await getBoardGoalWriteV1({
      application,
      boardRef: Object.freeze({
        kind: "task-board" as const,
        id: persisted.value.boardRef.id,
        revision: persisted.value.boardRef.revision + 1,
      }),
    });
    expect(stale).toEqual({ status: "error", code: "BOARD_NOT_FOUND" });
  });

  it("legacy exact row returns persistIntent with write=0", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const envelope = Object.freeze({
      boardRef: BOARD_REF,
      expectedRevision: 1,
      idempotencyKey: "legacy-set-1",
      goal: Object.freeze({
        outcome: "Ship",
        constraints: Object.freeze([]),
        verification: Object.freeze({ algorithm: "goal-v1" }),
      }),
    });
    const prepared = prepareBoardGoalPersistIntentV1(Object.freeze({ command: "set", envelope }));
    expect(prepared.status).toBe("ok");
    if (prepared.status !== "ok") return;
    const stored = Object.freeze({
      schemaVersion: 1 as const,
      boardRef: BOARD_REF,
      persistIntent: prepared.value.persistIntent,
      lastCommand: Object.freeze({
        idempotencyKey: "legacy-set-1",
        command: "set" as const,
        inputFingerprint: prepared.value.inputFingerprint,
      }),
    });
    const core = Object.freeze({
      owner: OWNER,
      kind: "task-board-entry",
      id: BOARD_REF.id,
      expectedRevision: 0,
      value: stored,
      codec: TASK_BOARD_ENTRY_STORE_CODEC,
    });
    await store.commit(Object.freeze({
      ...core,
      idempotencyKey: "legacy-set-1",
      inputFingerprint: computeAtomicCommitFingerprint(core),
    }));
    const clock = wrapClock(
      createVirtualClock({
        schemaVersion: 1,
        seed: CLOCK_SEED,
        wallTimeMs: 1_000,
        monotonicMs: 1_000,
      }),
    );
    const created = createTaskBoardApplicationV1({
      schemaVersion: 1,
      runtimeOwner: OWNER,
      store,
      clock,
      runRoots: runRoots(),
      boardEvents: boardEvents(),
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const result = await getBoardGoalWriteV1({
      application: created.value,
      boardRef: BOARD_REF,
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect("persistIntent" in result.value).toBe(true);
    if (!("persistIntent" in result.value)) return;
    expect(result.value.persistIntent).toEqual(prepared.value.persistIntent);
    expect(result.value.storeRevision).toBe(1);
  });

  it("source does not import codec or Store", () => {
    expect(SOURCE).toContain("getBoardGoalWriteV1");
    expect(SOURCE).not.toContain("persistBoardGoalWriteV1");
    expect(SOURCE).not.toContain("TASK_BOARD_ENTRY_STORE_CODEC");
    expect(SOURCE).not.toContain("goal-entry");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("from \"../../storage");
  });
});
