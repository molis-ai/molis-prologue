import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { persistBoardGoalWriteV1 } from "../../../src/taskboard/core/application/persist-goal.js";
import { createTaskBoardApplicationV1 } from "../../../src/taskboard/core/application/board-service.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../../src/testing/virtual-clock.js";

const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/application/persist-goal.ts", import.meta.url),
  "utf8",
);
const OWNER = Object.freeze({ appId: "app.1", ownerSubjectId: "user.1" });
const STORE_EPOCH = `sha256:${"ab".repeat(32)}` as const;
const CLOCK_SEED = `sha256:${"cd".repeat(32)}` as const;
const RUN_REF = Object.freeze({ kind: "agent-run" as const, id: "run.1", revision: 1 });

function wrapClock(clock: ReturnType<typeof createVirtualClock>) {
  return Object.freeze({
    now() {
      return clock.now();
    },
  });
}

function runRoots() {
  return Object.freeze({
    async get(input: { readonly runRef: { readonly kind: "agent-run"; readonly id: string; readonly revision: number } }) {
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

describe("FX-ITEM-09-040 Goal persist consumer", () => {
  it("legal set goes through 011-E then mutateGoal", async () => {
    const application = createApp();
    const created = await application.create({
      runRef: RUN_REF,
      failurePolicy: "fail-dependents",
      idempotencyKey: "create-1",
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    let mutateCalls = 0;
    const wrapped = Object.freeze({
      async mutateGoal(input: unknown) {
        mutateCalls += 1;
        return application.mutateGoal(input);
      },
    });
    const envelope = Object.freeze({
      boardRef: created.value.boardRef,
      expectedRevision: created.value.boardRevision,
      idempotencyKey: "set-goal-1",
      goal: Object.freeze({
        outcome: "Ship",
        constraints: Object.freeze([]),
        verification: Object.freeze({ algorithm: "goal-v1" }),
      }),
    });
    const result = await persistBoardGoalWriteV1({
      application: wrapped,
      command: "set",
      envelope,
    });
    expect(result.status).toBe("ok");
    expect(mutateCalls).toBe(1);
    if (result.status !== "ok") return;
    expect(result.value.boardRevision).toBe(created.value.boardRevision + 1);
  });

  it("set replay does not create a second mutation", async () => {
    const application = createApp();
    const created = await application.create({
      runRef: RUN_REF,
      failurePolicy: "fail-dependents",
      idempotencyKey: "create-1",
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const envelope = Object.freeze({
      boardRef: created.value.boardRef,
      expectedRevision: created.value.boardRevision,
      idempotencyKey: "set-goal-1",
      goal: Object.freeze({
        outcome: "Ship",
        constraints: Object.freeze([]),
        verification: Object.freeze({ algorithm: "goal-v1" }),
      }),
    });
    const first = await persistBoardGoalWriteV1({ application, command: "set", envelope });
    const second = await persistBoardGoalWriteV1({ application, command: "set", envelope });
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(second.value.boardRevision).toBe(first.value.boardRevision);
    expect(second.value.eventCursor).toBe(first.value.eventCursor);
  });

  it("extra root key is GOAL_INVALID and application is not called", async () => {
    let mutateCalls = 0;
    const application = Object.freeze({
      async mutateGoal() {
        mutateCalls += 1;
        return Object.freeze({ status: "ok" as const, value: Object.freeze({}) });
      },
    });
    const result = await persistBoardGoalWriteV1({
      application,
      command: "set",
      envelope: Object.freeze({
        boardRef: Object.freeze({ kind: "task-board", id: "b1", revision: 1 }),
        expectedRevision: 1,
        idempotencyKey: "set-goal-1",
        goal: Object.freeze({
          outcome: "Ship",
          constraints: Object.freeze([]),
          verification: Object.freeze({ algorithm: "goal-v1" }),
        }),
      }),
      current: true,
    });
    expect(result).toEqual({ status: "error", code: "GOAL_INVALID" });
    expect(mutateCalls).toBe(0);
  });

  it("source calls 011-E and no longer owns Store or codec", () => {
    expect(SOURCE).toContain("prepareBoardGoalPersistIntentV1(");
    expect(SOURCE).toContain("\"application\"");
    expect(SOURCE).not.toContain("goal-entry");
    expect(SOURCE).not.toContain("computeAtomicCommitFingerprint");
    expect(SOURCE).not.toContain("TASK_BOARD_ENTRY_STORE_CODEC");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("from \"../../storage");
  });
});
