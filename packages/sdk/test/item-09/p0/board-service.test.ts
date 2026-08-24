import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { deriveOwnerNamespaceDigest } from "../../../src/kernel/identity.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import { computeAtomicCommitFingerprint } from "../../../src/kernel/store.js";
import {
  TASK_BOARD_CANONICAL_LIMITS_V1,
  TASK_BOARD_COMBINED_WIRE_CAP_V1,
  TASK_BOARD_ENTRY_STORE_CODEC,
  type BoardSnapshotEnvelopeV1,
  digestHexV1,
  encodeTaskBoardCanonicalV1,
  encodeTaskBoardEntryStoreBytesV1,
  sha256FramedCanonicalV1,
} from "../../../src/taskboard/application/board-codec.js";

import {
  createTaskBoardApplicationV1,
  type TaskBoardApplicationV1,
} from "../../../src/taskboard/application/board-service.js";
import { persistBoardGoalWriteV1 } from "../../../src/taskboard/application/persist-goal.js";
import { prepareBoardAddNodesV1 } from "../../../src/taskboard/domain/add-nodes.js";
import { TASK_BOARD_MUTATION_EVENT_PAYLOAD_DESCRIPTOR_V1 } from "../../../src/taskboard/ports/board-events.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../../src/testing/virtual-clock.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/board-service.v1.json", import.meta.url), "utf8"),
) as {
  readonly fixtureId: "FX-ITEM-09-040";
  readonly canonicalMaxLegalAddNodes: { readonly bytes: number; readonly nodes: number };
  readonly combinedWireCap: number;
  readonly combinedWireProbes: readonly number[];
  readonly allMaxBytes: number;
};
const SERVICE_SOURCE = readFileSync(
  new URL("../../../src/taskboard/application/board-service.ts", import.meta.url),
  "utf8",
);
const CODEC_SOURCE = readFileSync(
  new URL("../../../src/taskboard/application/board-codec.ts", import.meta.url),
  "utf8",
);
const PORT_SOURCE = readFileSync(
  new URL("../../../src/taskboard/ports/board-events.ts", import.meta.url),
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

function runRoots(overrides?: {
  readonly impl?: (input: unknown) => Promise<unknown>;
}) {
  return Object.freeze({
    async get(input: { readonly runRef: typeof RUN_REF }) {
      if (overrides?.impl !== undefined) return overrides.impl(input);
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

function boardEvents(overrides?: {
  readonly append?: (input: unknown) => Promise<unknown>;
  readonly events?: Array<{
    readonly schemaVersion: 1;
    readonly streamRef: unknown;
    readonly eventId: string;
    readonly eventCursor: string;
    readonly occurredAtMs: number;
    readonly payload: unknown;
  }>;
}) {
  const cursors = new Map<string, string>();
  return Object.freeze({
    async append(input: { readonly intent: { readonly streamRef: { readonly kind: string; readonly id: string; readonly revision: number }; readonly eventId: string } }) {
      if (overrides?.append !== undefined) return overrides.append(input);
      const cursor = cursors.get(input.intent.eventId) ?? `cur_${input.intent.eventId}`;
      cursors.set(input.intent.eventId, cursor);
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          schemaVersion: 1 as const,
          streamRef: input.intent.streamRef,
          eventId: input.intent.eventId,
          eventCursor: cursor,
        }),
      });
    },
    subscribe(input: { readonly streamRef: { readonly kind: string; readonly id: string; readonly revision: number } }) {
      const items = (overrides?.events ?? []).slice();
      let index = 0;
      const iterator = {
        async next() {
          if (index >= items.length) return Object.freeze({ done: true as const, value: undefined });
          const event = items[index];
          index += 1;
          return Object.freeze({
            done: false as const,
            value: Object.freeze({ status: "ok" as const, value: event }),
          });
        },
        async return() {
          index = items.length;
          return Object.freeze({ done: true as const, value: undefined });
        },
        [Symbol.asyncIterator]() {
          return iterator;
        },
      };
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze(iterator),
      });
    },
  });
}

function createHarness(options?: {
  readonly owner?: { readonly appId: string; readonly ownerSubjectId: string };
  readonly runRoots?: ReturnType<typeof runRoots>;
  readonly boardEvents?: ReturnType<typeof boardEvents>;
  readonly clock?: { now(): unknown };
}) {
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const virtual = createVirtualClock({
    schemaVersion: 1,
    seed: CLOCK_SEED,
    wallTimeMs: 1_000,
    monotonicMs: 1_000,
  });
  const clock = options?.clock ?? wrapClock(virtual);
  const created = createTaskBoardApplicationV1({
    schemaVersion: 1,
    runtimeOwner: options?.owner ?? OWNER,
    store,
    clock,
    runRoots: options?.runRoots ?? runRoots(),
    boardEvents: options?.boardEvents ?? boardEvents(),
  });
  return { store, virtual, created };
}

function mustApp(created: ReturnType<typeof createTaskBoardApplicationV1>): TaskBoardApplicationV1 {
  expect(created.status).toBe("ok");
  if (created.status !== "ok") throw new Error("factory");
  return created.value;
}

async function createBoard(app: TaskBoardApplicationV1, key = "create-1") {
  const result = await app.create({
    runRef: RUN_REF,
    failurePolicy: "fail-dependents",
    idempotencyKey: key,
  });
  expect(result.status).toBe("ok");
  if (result.status !== "ok") throw new Error("create");
  return result.value;
}

function nodeDraft(clientNodeKey: string, extra?: { readonly optional?: boolean }) {
  const draft: {
    clientNodeKey: string;
    kind: "agent";
    titleSummary: string;
    optional: boolean;
    inputResourceRefs: readonly [];
  } = {
    clientNodeKey,
    kind: "agent",
    titleSummary: `node ${clientNodeKey}`,
    optional: extra?.optional === true,
    inputResourceRefs: Object.freeze([]),
  };
  return draft;
}

function uniqueCtrlKey(index: number): string {
  const six = [1, 2, 3, 4, 5, 6, 7, 11, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31];
  return (
    String.fromCharCode(six[index % six.length] ?? 1) +
    String.fromCharCode(six[Math.floor(index / six.length)] ?? 1) +
    "\u0001".repeat(62)
  );
}

function maxLegalAddNodesCommand() {
  const ctrl = "\u0001";
  const nodes = [];
  for (let index = 0; index < 32; index += 1) {
    const refs = [];
    for (let refIndex = 0; refIndex < 32; refIndex += 1) {
      const id = `r${index.toString(16).padStart(2, "0")}${refIndex.toString(16).padStart(2, "0")}`.padEnd(256, "a");
      refs.push(Object.freeze({ kind: "result-resource" as const, id, revision: 2147483647 }));
    }
    nodes.push({
      clientNodeKey: uniqueCtrlKey(index),
      kind: "checkpoint" as const,
      titleSummary: ctrl.repeat(1024),
      optional: false,
      inputResourceRefs: refs,
      assigneeRef: Object.freeze({
        kind: "character" as const,
        id: `c${index}`.padEnd(256, "b"),
        revision: 2147483647,
      }),
    });
  }
  const keys = nodes.map((node) => node.clientNodeKey);
  const dependencies = [];
  let made = 0;
  for (let index = 0; index < keys.length - 1 && made < 64; index += 1) {
    dependencies.push({
      fromClientNodeKey: keys[index],
      toClientNodeKey: keys[index + 1],
    });
    made += 1;
  }
  for (let span = 2; made < 64; span += 1) {
    for (let index = 0; index + span < keys.length && made < 64; index += 1) {
      dependencies.push({
        fromClientNodeKey: keys[index],
        toClientNodeKey: keys[index + span],
      });
      made += 1;
    }
  }
  return {
    kind: "add-nodes" as const,
    boardRef: Object.freeze({ kind: "task-board" as const, id: "b".repeat(256), revision: 2147483647 }),
    expectedRevision: 2147483647,
    idempotencyKey: ctrl.repeat(256),
    nodes,
    dependencies,
  };
}

function canonicalNodeCount(value: unknown): number {
  let low = 1;
  let high = 8192;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const encodedMid = encodeCanonicalJsonValueV1({
      schemaVersion: 1,
      value,
      limits: { ...TASK_BOARD_CANONICAL_LIMITS_V1, maxNodes: mid },
    });
    if (encodedMid.status === "valid") {
      found = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }
  return found;
}

describe("FX-ITEM-09-040 Board authoritative application", () => {
  it("fixture header", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-040");
    expect(FIXTURE.canonicalMaxLegalAddNodes).toEqual({ bytes: 596864, nodes: 4618 });
    expect(FIXTURE.combinedWireCap).toBe(1_048_576);
    expect(FIXTURE.allMaxBytes).toBe(1_112_400);
  });

  it("factory malformed is HOST_RESPONSE_INVALID with Port calls=0", () => {
    let runCalls = 0;
    const roots = Object.freeze({
      async get() {
        runCalls += 1;
        return Object.freeze({ status: "error" as const, code: "RUN_NOT_FOUND" as const });
      },
    });
    const result = createTaskBoardApplicationV1({
      schemaVersion: 1,
      runtimeOwner: OWNER,
      store: createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }),
      clock: wrapClock(
        createVirtualClock({ schemaVersion: 1, seed: CLOCK_SEED, wallTimeMs: 1, monotonicMs: 1 }),
      ),
      runRoots: roots,
      boardEvents: boardEvents(),
      extra: true,
    });
    expect(result).toEqual({ status: "error", code: "HOST_RESPONSE_INVALID" });
    expect(runCalls).toBe(0);
  });

  it("create, add-nodes, start, complete, get, listNodes", async () => {
    const app = mustApp(createHarness().created);
    const created = await createBoard(app);
    expect(created.boardRevision).toBe(1);
    expect(created.changedNodeRefs).toEqual([]);
    expect(typeof created.eventCursor).toBe("string");
    const added = await app.mutate({
      kind: "add-nodes",
      boardRef: created.boardRef,
      expectedRevision: 1,
      idempotencyKey: "add-1",
      nodes: [nodeDraft("n1"), nodeDraft("n2")],
      dependencies: [{ fromClientNodeKey: "n1", toClientNodeKey: "n2" }],
    });
    expect(added.status).toBe("ok");
    if (added.status !== "ok") return;
    expect(added.value.changedNodeRefs).toHaveLength(2);
    expect(added.value.changedNodeRefs[0]?.id.startsWith("node_")).toBe(true);
    expect(added.value.changedNodeRefs[0]?.id.length).toBe(69);
    const snapshot = await app.get({ boardRef: added.value.boardRef });
    expect(snapshot.status).toBe("ok");
    if (snapshot.status !== "ok") return;
    expect(snapshot.value.state).toBe("waiting");
    const listed = await app.listNodes({
      boardRef: added.value.boardRef,
      limit: 10,
    });
    expect(listed.status).toBe("ok");
    if (listed.status !== "ok") return;
    expect(listed.value.items).toHaveLength(2);
    const ready = listed.value.items.find((item) => item.state === "ready")?.ref;
    expect(ready).toBeDefined();
    if (ready === undefined) return;
    const start = await app.mutate({
      kind: "start-node",
      boardRef: added.value.boardRef,
      expectedRevision: added.value.boardRevision,
      idempotencyKey: "start-1",
      nodeRef: ready,
      expectedNodeRevision: ready.revision,
      attemptRef: Object.freeze({ kind: "attempt" as const, id: "att.1", revision: 1 }),
    });
    expect(start.status).toBe("ok");
    if (start.status !== "ok") return;
    const afterStart = await app.listNodes({ boardRef: start.value.boardRef, limit: 10 });
    expect(afterStart.status).toBe("ok");
    if (afterStart.status !== "ok") return;
    const running = afterStart.value.items.find((item) => item.state === "running")?.ref;
    expect(running).toBeDefined();
    if (running === undefined) return;
    const complete = await app.mutate({
      kind: "complete-node",
      boardRef: start.value.boardRef,
      expectedRevision: start.value.boardRevision,
      idempotencyKey: "complete-1",
      nodeRef: running,
      expectedNodeRevision: running.revision,
      resultRefs: [],
    });
    expect(complete.status).toBe("ok");
  });

  it("fail-node writes error and cancel-node writes bounded reason without leaking into events", async () => {
    const recorded: unknown[] = [];
    const events = boardEvents({
      append: async (input) => {
        recorded.push(input);
        const intent = (input as { intent: { streamRef: unknown; eventId: string } }).intent;
        return Object.freeze({
          status: "ok" as const,
          value: Object.freeze({
            schemaVersion: 1 as const,
            streamRef: intent.streamRef,
            eventId: intent.eventId,
            eventCursor: `cur_${intent.eventId}`,
          }),
        });
      },
    });
    const app = mustApp(createHarness({ boardEvents: events }).created);
    const created = await createBoard(app);
    const added = await app.mutate({
      kind: "add-nodes",
      boardRef: created.boardRef,
      expectedRevision: 1,
      idempotencyKey: "add-1",
      nodes: [nodeDraft("n1")],
      dependencies: [],
    });
    expect(added.status).toBe("ok");
    if (added.status !== "ok") return;
    const nodeRef = added.value.changedNodeRefs[0];
    expect(nodeRef).toBeDefined();
    if (nodeRef === undefined) return;
    const start = await app.mutate({
      kind: "start-node",
      boardRef: added.value.boardRef,
      expectedRevision: added.value.boardRevision,
      idempotencyKey: "start-1",
      nodeRef,
      expectedNodeRevision: nodeRef.revision,
      attemptRef: Object.freeze({ kind: "attempt" as const, id: "att.1", revision: 1 }),
    });
    expect(start.status).toBe("ok");
    if (start.status !== "ok") return;
    const started = start.value.changedNodeRefs[0] ?? nodeRef;
    const failed = await app.mutate({
      kind: "fail-node",
      boardRef: start.value.boardRef,
      expectedRevision: start.value.boardRevision,
      idempotencyKey: "fail-1",
      nodeRef: started,
      expectedNodeRevision: started.revision,
      errorRef: Object.freeze({ kind: "error-record" as const, id: "err.1", revision: 1 }),
    });
    expect(failed.status).toBe("ok");
    const cancelled = await app.mutate({
      kind: "cancel-node",
      boardRef: failed.status === "ok" ? failed.value.boardRef : start.value.boardRef,
      expectedRevision: failed.status === "ok" ? failed.value.boardRevision : start.value.boardRevision,
      idempotencyKey: "cancel-secret",
      nodeRef: Object.freeze({
        kind: "task-node" as const,
        id: "node_missing",
        revision: 1,
      }),
      expectedNodeRevision: 1,
      reasonCode: "secret-reason",
    });
    expect(cancelled.status).toBe("error");
    const created2 = await createBoard(app, "create-secret");
    const added2 = await app.mutate({
      kind: "add-nodes",
      boardRef: created2.boardRef,
      expectedRevision: 1,
      idempotencyKey: "add-secret",
      nodes: [nodeDraft("n-secret")],
      dependencies: [],
    });
    expect(added2.status).toBe("ok");
    if (added2.status !== "ok") return;
    const secretNode = added2.value.changedNodeRefs[0];
    if (secretNode === undefined) return;
    recorded.length = 0;
    const secretCancel = await app.mutate({
      kind: "cancel-node",
      boardRef: added2.value.boardRef,
      expectedRevision: added2.value.boardRevision,
      idempotencyKey: "cancel-secret-2",
      nodeRef: secretNode,
      expectedNodeRevision: secretNode.revision,
      reasonCode: "secret-reason",
    });
    expect(secretCancel.status).toBe("ok");
    const serialized = JSON.stringify(recorded);
    expect(serialized).not.toContain("secret-reason");
  });

  it("cancel-node cancels a not-started node", async () => {
    const app = mustApp(createHarness().created);
    const created = await createBoard(app);
    const added = await app.mutate({
      kind: "add-nodes",
      boardRef: created.boardRef,
      expectedRevision: 1,
      idempotencyKey: "add-1",
      nodes: [nodeDraft("n1")],
      dependencies: [],
    });
    expect(added.status).toBe("ok");
    if (added.status !== "ok") return;
    const nodeRef = added.value.changedNodeRefs[0];
    expect(nodeRef).toBeDefined();
    if (nodeRef === undefined) return;
    const cancelled = await app.mutate({
      kind: "cancel-node",
      boardRef: added.value.boardRef,
      expectedRevision: added.value.boardRevision,
      idempotencyKey: "cancel-1",
      nodeRef,
      expectedNodeRevision: nodeRef.revision,
      reasonCode: "user-stop",
    });
    expect(cancelled.status).toBe("ok");
    if (cancelled.status !== "ok") return;
    const listed = await app.listNodes({ boardRef: cancelled.value.boardRef, limit: 10 });
    expect(listed.status).toBe("ok");
    if (listed.status !== "ok") return;
    expect(listed.value.items[0]?.state).toBe("cancelled");
  });

  it("replace-dependencies isolates a node as ready and cancel-board gates in-progress", async () => {
    const app = mustApp(createHarness().created);
    const created = await createBoard(app);
    const added = await app.mutate({
      kind: "add-nodes",
      boardRef: created.boardRef,
      expectedRevision: 1,
      idempotencyKey: "add-1",
      nodes: [nodeDraft("n1"), nodeDraft("n2")],
      dependencies: [{ fromClientNodeKey: "n1", toClientNodeKey: "n2" }],
    });
    expect(added.status).toBe("ok");
    if (added.status !== "ok") return;
    const listed = await app.listNodes({ boardRef: added.value.boardRef, limit: 10 });
    expect(listed.status).toBe("ok");
    if (listed.status !== "ok") return;
    const waiting = listed.value.items.find((item) => item.state === "waiting-dependencies");
    expect(waiting).toBeDefined();
    if (waiting === undefined) return;
    const replaced = await app.mutate({
      kind: "replace-dependencies",
      boardRef: added.value.boardRef,
      expectedRevision: added.value.boardRevision,
      idempotencyKey: "rep-1",
      nodeRef: waiting.ref,
      dependencyRefs: [],
    });
    expect(replaced.status).toBe("ok");
    if (replaced.status !== "ok") return;
    const after = await app.listNodes({ boardRef: replaced.value.boardRef, limit: 10 });
    expect(after.status).toBe("ok");
    if (after.status !== "ok") return;
    const isolated = after.value.items.find((item) => item.ref.id === waiting.ref.id);
    expect(isolated?.state).toBe("ready");
    const started = after.value.items.find((item) => item.state === "ready");
    expect(started).toBeDefined();
    if (started === undefined) return;
    const start = await app.mutate({
      kind: "start-node",
      boardRef: replaced.value.boardRef,
      expectedRevision: replaced.value.boardRevision,
      idempotencyKey: "start-1",
      nodeRef: started.ref,
      expectedNodeRevision: started.revision,
      attemptRef: Object.freeze({ kind: "attempt" as const, id: "att.1", revision: 1 }),
    });
    expect(start.status).toBe("ok");
    if (start.status !== "ok") return;
    const cancel = await app.mutate({
      kind: "cancel-board",
      boardRef: start.value.boardRef,
      expectedRevision: start.value.boardRevision,
      idempotencyKey: "cancel-board-1",
      reasonCode: "stop",
    });
    expect(cancel).toEqual({ status: "error", code: "NODE_TRANSITION_INVALID" });
  });

  it("Goal set-update-clear and raw succeeded waits", async () => {
    const app = mustApp(createHarness().created);
    const created = await createBoard(app);
    const set = await persistBoardGoalWriteV1({
      application: app,
      command: "set",
      envelope: {
        boardRef: created.boardRef,
        expectedRevision: 1,
        idempotencyKey: "goal-set",
        goal: {
          outcome: "Ship",
          constraints: [],
          verification: { algorithm: "goal-v1" },
        },
      },
    });
    expect(set.status).toBe("ok");
    if (set.status !== "ok") return;
    const updated = await persistBoardGoalWriteV1({
      application: app,
      command: "update",
      envelope: {
        boardRef: set.value.boardRef,
        expectedRevision: set.value.boardRevision,
        idempotencyKey: "goal-update",
        goal: {
          outcome: "Ship now",
          constraints: [],
          verification: { algorithm: "goal-v1" },
        },
      },
    });
    expect(updated.status).toBe("ok");
    if (updated.status !== "ok") return;
    const afterUpdate = await app.getGoal({ boardRef: updated.value.boardRef });
    expect(afterUpdate.status).toBe("ok");
    if (afterUpdate.status !== "ok") return;
    expect("goal" in afterUpdate.value && afterUpdate.value.goal.outcome).toBe("Ship now");
    const added = await app.mutate({
      kind: "add-nodes",
      boardRef: updated.value.boardRef,
      expectedRevision: updated.value.boardRevision,
      idempotencyKey: "add-1",
      nodes: [nodeDraft("n1")],
      dependencies: [],
    });
    expect(added.status).toBe("ok");
    if (added.status !== "ok") return;
    const nodeRef = added.value.changedNodeRefs[0];
    if (nodeRef === undefined) return;
    const start = await app.mutate({
      kind: "start-node",
      boardRef: added.value.boardRef,
      expectedRevision: added.value.boardRevision,
      idempotencyKey: "start-1",
      nodeRef,
      expectedNodeRevision: nodeRef.revision,
      attemptRef: Object.freeze({ kind: "attempt" as const, id: "att.1", revision: 1 }),
    });
    expect(start.status).toBe("ok");
    if (start.status !== "ok") return;
    const complete = await app.mutate({
      kind: "complete-node",
      boardRef: start.value.boardRef,
      expectedRevision: start.value.boardRevision,
      idempotencyKey: "complete-1",
      nodeRef: start.value.changedNodeRefs[0] ?? nodeRef,
      expectedNodeRevision: (start.value.changedNodeRefs[0] ?? nodeRef).revision,
      resultRefs: [],
    });
    expect(complete.status).toBe("ok");
    if (complete.status !== "ok") return;
    const snapshot = await app.get({ boardRef: complete.value.boardRef });
    expect(snapshot.status).toBe("ok");
    if (snapshot.status !== "ok") return;
    expect(snapshot.value.state).toBe("waiting");
    const gotGoal = await persistBoardGoalWriteV1({
      application: app,
      command: "clear",
      envelope: {
        boardRef: complete.value.boardRef,
        expectedRevision: complete.value.boardRevision,
        idempotencyKey: "goal-clear",
      },
    });
    expect(gotGoal.status).toBe("ok");
    if (gotGoal.status !== "ok") return;
    const afterClear = await app.getGoal({ boardRef: gotGoal.value.boardRef });
    expect(afterClear).toEqual({ status: "error", code: "GOAL_NOT_SET" });
  });

  it("same caller key on two boards both succeed", async () => {
    const app = mustApp(createHarness().created);
    const first = await createBoard(app, "board-a");
    const second = await createBoard(app, "board-b");
    const addA = await app.mutate({
      kind: "add-nodes",
      boardRef: first.boardRef,
      expectedRevision: 1,
      idempotencyKey: "shared-key",
      nodes: [nodeDraft("n1")],
      dependencies: [],
    });
    const addB = await app.mutate({
      kind: "add-nodes",
      boardRef: second.boardRef,
      expectedRevision: 1,
      idempotencyKey: "shared-key",
      nodes: [nodeDraft("n1")],
      dependencies: [],
    });
    expect(addA.status).toBe("ok");
    expect(addB.status).toBe("ok");
  });

  it("same-key replay and changed-input conflict", async () => {
    let clockCalls = 0;
    const virtual = createVirtualClock({
      schemaVersion: 1,
      seed: CLOCK_SEED,
      wallTimeMs: 1_000,
      monotonicMs: 1_000,
    });
    const clock = Object.freeze({
      now() {
        clockCalls += 1;
        return virtual.now();
      },
    });
    const app = mustApp(createHarness({ clock }).created);
    const created = await createBoard(app);
    clockCalls = 0;
    const first = await app.mutate({
      kind: "add-nodes",
      boardRef: created.boardRef,
      expectedRevision: 1,
      idempotencyKey: "add-1",
      nodes: [nodeDraft("n1")],
      dependencies: [],
    });
    const replay = await app.mutate({
      kind: "add-nodes",
      boardRef: created.boardRef,
      expectedRevision: 1,
      idempotencyKey: "add-1",
      nodes: [nodeDraft("n1")],
      dependencies: [],
    });
    expect(first.status).toBe("ok");
    expect(clockCalls).toBe(1);
    clockCalls = 0;
    expect(replay.status).toBe("ok");
    if (first.status !== "ok" || replay.status !== "ok") return;
    expect(replay.value.eventCursor).toBe(first.value.eventCursor);
    expect(clockCalls).toBe(0);
    const conflict = await app.mutate({
      kind: "add-nodes",
      boardRef: created.boardRef,
      expectedRevision: 1,
      idempotencyKey: "add-1",
      nodes: [nodeDraft("n2")],
      dependencies: [],
    });
    expect(conflict).toEqual({ status: "error", code: "IDEMPOTENCY_CONFLICT" });
  });

  it("append failure after CAS is RECONCILIATION_REQUIRED and retry drains", async () => {
    let appends = 0;
    const events = boardEvents({
      append: async (input) => {
        appends += 1;
        if (appends === 1) {
          return Object.freeze({ status: "error" as const, code: "STORAGE_UNAVAILABLE" as const });
        }
        const intent = (input as { intent: { streamRef: unknown; eventId: string } }).intent;
        return Object.freeze({
          status: "ok" as const,
          value: Object.freeze({
            schemaVersion: 1 as const,
            streamRef: intent.streamRef,
            eventId: intent.eventId,
            eventCursor: `cur_${intent.eventId}`,
          }),
        });
      },
    });
    const app = mustApp(createHarness({ boardEvents: events }).created);
    const created = await app.create({
      runRef: RUN_REF,
      failurePolicy: "fail-dependents",
      idempotencyKey: "create-1",
    });
    expect(created).toEqual({ status: "error", code: "RECONCILIATION_REQUIRED" });
    const retry = await app.create({
      runRef: RUN_REF,
      failurePolicy: "fail-dependents",
      idempotencyKey: "create-1",
    });
    expect(retry.status).toBe("ok");
  });

  it("legacy row without run seed is BOARD_MIGRATION_REQUIRED for mutate and get", async () => {
    const { store, created } = createHarness();
    const app = mustApp(created);
    const boardId = "board_" + "11".repeat(32);
    const envelope = {
      boardRef: Object.freeze({ kind: "task-board" as const, id: boardId, revision: 1 }),
      expectedRevision: 1,
      idempotencyKey: "legacy-1",
      goal: {
        outcome: "Ship",
        constraints: [],
        verification: { algorithm: "goal-v1" },
      },
    };
    const { prepareBoardGoalPersistIntentV1 } = await import(
      "../../../src/taskboard/domain/goal-persist-intent.js"
    );
    const prepared = prepareBoardGoalPersistIntentV1({ command: "set", envelope });
    expect(prepared.status).toBe("ok");
    if (prepared.status !== "ok") return;
    const stored = Object.freeze({
      schemaVersion: 1 as const,
      boardRef: envelope.boardRef,
      persistIntent: prepared.value.persistIntent,
      lastCommand: Object.freeze({
        idempotencyKey: "legacy-1",
        command: "set" as const,
        inputFingerprint: prepared.value.inputFingerprint,
      }),
    });
    const { computeAtomicCommitFingerprint } = await import("../../../src/kernel/store.js");
    const core = Object.freeze({
      owner: OWNER,
      kind: "task-board-entry",
      id: boardId,
      expectedRevision: 0,
      value: stored,
      codec: TASK_BOARD_ENTRY_STORE_CODEC,
    });
    await store.commit(Object.freeze({
      ...core,
      idempotencyKey: "legacy-1",
      inputFingerprint: computeAtomicCommitFingerprint(core),
    }));
    const got = await app.get({ boardRef: envelope.boardRef });
    expect(got).toEqual({ status: "error", code: "BOARD_MIGRATION_REQUIRED" });
    const mutated = await app.mutate({
      kind: "add-nodes",
      boardRef: envelope.boardRef,
      expectedRevision: 1,
      idempotencyKey: "add-1",
      nodes: [nodeDraft("n1")],
      dependencies: [],
    });
    expect(mutated).toEqual({ status: "error", code: "BOARD_MIGRATION_REQUIRED" });
    const goal = await app.getGoal({ boardRef: envelope.boardRef });
    expect(goal.status).toBe("ok");
  });

  it("absent create Run malformed is HOST_RESPONSE_INVALID and throw is STORAGE_UNAVAILABLE", async () => {
    const malformed = mustApp(
      createHarness({
        runRoots: runRoots({
          impl: async () => Object.freeze({ status: "ok", value: { extra: true } }),
        }),
      }).created,
    );
    const first = await malformed.create({
      runRef: RUN_REF,
      failurePolicy: "fail-dependents",
      idempotencyKey: "create-1",
    });
    expect(first).toEqual({ status: "error", code: "HOST_RESPONSE_INVALID" });
    const throwing = mustApp(
      createHarness({
        runRoots: runRoots({
          impl: async () => {
            throw Object.freeze({ code: "RUN_NOT_FOUND" });
          },
        }),
      }).created,
    );
    const second = await throwing.create({
      runRef: RUN_REF,
      failurePolicy: "fail-dependents",
      idempotencyKey: "create-2",
    });
    expect(second).toEqual({ status: "error", code: "STORAGE_UNAVAILABLE" });
  });

  it("listNodes absent states normalize to [] and afterCursor is not fed to validator", async () => {
    const app = mustApp(createHarness().created);
    const created = await createBoard(app);
    const added = await app.mutate({
      kind: "add-nodes",
      boardRef: created.boardRef,
      expectedRevision: 1,
      idempotencyKey: "add-1",
      nodes: [nodeDraft("n1")],
      dependencies: [],
    });
    expect(added.status).toBe("ok");
    if (added.status !== "ok") return;
    const listed = await app.listNodes({
      boardRef: added.value.boardRef,
      limit: 10,
    });
    expect(listed.status).toBe("ok");
    const cursor = await app.listNodes({
      boardRef: added.value.boardRef,
      limit: 10,
      afterCursor: "not-a-cursor",
    });
    expect(cursor).toEqual({ status: "error", code: "CURSOR_INVALID" });
  });

  it("subscribe is lazy, buffer bounds, concurrent next, and return", async () => {
    let openCalls = 0;
    let getCalls = 0;
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const countingStore = Object.freeze({
      list: store.list.bind(store),
      async get(input: Parameters<typeof store.get>[0]) {
        getCalls += 1;
        return store.get(input);
      },
      commit: store.commit.bind(store),
    });
    const events = Object.freeze({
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
        openCalls += 1;
        const iterator = {
          async next() {
            return Object.freeze({ done: true as const, value: undefined });
          },
          async return() {
            return Object.freeze({ done: true as const, value: undefined });
          },
          [Symbol.asyncIterator]() {
            return iterator;
          },
        };
        return Object.freeze({ status: "ok" as const, value: Object.freeze(iterator) });
      },
    });
    const created = createTaskBoardApplicationV1({
      schemaVersion: 1,
      runtimeOwner: OWNER,
      store: countingStore,
      clock: wrapClock(
        createVirtualClock({ schemaVersion: 1, seed: CLOCK_SEED, wallTimeMs: 1, monotonicMs: 1 }),
      ),
      runRoots: runRoots(),
      boardEvents: events,
    });
    const app = mustApp(created);
    const board = await createBoard(app);
    getCalls = 0;
    const zero = app.subscribe({
      boardRef: board.boardRef,
      bufferSize: 0,
    });
    expect(zero).toEqual({ status: "error", code: "SUBSCRIPTION_INVALID" });
    const over = app.subscribe({
      boardRef: board.boardRef,
      bufferSize: 257,
    });
    expect(over).toEqual({ status: "error", code: "SUBSCRIPTION_INVALID" });
    const beforeGets = getCalls;
    const beforeOpens = openCalls;
    const sub = app.subscribe({
      boardRef: board.boardRef,
      bufferSize: 8,
    });
    expect(sub.status).toBe("ok");
    expect(getCalls).toBe(beforeGets);
    expect(openCalls).toBe(beforeOpens);
    if (sub.status !== "ok") return;
    const first = sub.value.next();
    const second = sub.value.next();
    const [a, b] = await Promise.all([first, second]);
    const codes = [a, b].map((item) =>
      item.done === false && item.value.status === "error" ? item.value.code : item.done === true ? "done" : "ok",
    );
    expect(codes).toContain("SUBSCRIPTION_CONCURRENT_NEXT");
    const again = await sub.value.next();
    expect(again.done).toBe(true);
    const returned = app.subscribe({
      boardRef: board.boardRef,
      bufferSize: 8,
    });
    expect(returned.status).toBe("ok");
    if (returned.status !== "ok") return;
    const done = await returned.value.return();
    expect(done.done).toBe(true);
    const after = await returned.value.next();
    expect(after.done).toBe(true);
  });

  it("AbortSignal already aborted is SUBSCRIPTION_CANCELLED with Store=0", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    let getCalls = 0;
    let openCalls = 0;
    let appendCalls = 0;
    const countingStore = Object.freeze({
      list: store.list.bind(store),
      async get(input: Parameters<typeof store.get>[0]) {
        getCalls += 1;
        return store.get(input);
      },
      commit: store.commit.bind(store),
    });
    const events = Object.freeze({
      async append(input: { readonly intent: { readonly streamRef: unknown; readonly eventId: string } }) {
        appendCalls += 1;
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
        openCalls += 1;
        return Object.freeze({
          status: "error" as const,
          code: "SUBSCRIPTION_UNAVAILABLE" as const,
        });
      },
    });
    const created = createTaskBoardApplicationV1({
      schemaVersion: 1,
      runtimeOwner: OWNER,
      store: countingStore,
      clock: wrapClock(
        createVirtualClock({ schemaVersion: 1, seed: CLOCK_SEED, wallTimeMs: 1, monotonicMs: 1 }),
      ),
      runRoots: runRoots(),
      boardEvents: events,
    });
    const app = mustApp(created);
    const board = await createBoard(app);
    getCalls = 0;
    appendCalls = 0;
    openCalls = 0;
    const fake = Object.freeze({
      aborted: true,
      addEventListener() {},
      removeEventListener() {},
      [Symbol.toStringTag]: "AbortSignal",
    });
    const forged = app.subscribe({
      boardRef: board.boardRef,
      bufferSize: 8,
      signal: fake,
    });
    expect(forged).toEqual({ status: "error", code: "SUBSCRIPTION_INVALID" });
    expect(getCalls).toBe(0);
    expect(openCalls).toBe(0);
    const signal = new AbortController();
    signal.abort();
    const result = app.subscribe({
      boardRef: board.boardRef,
      bufferSize: 8,
      signal: signal.signal,
    });
    expect(result).toEqual({ status: "error", code: "SUBSCRIPTION_CANCELLED" });
    expect(getCalls).toBe(0);
    expect(appendCalls).toBe(0);
    expect(openCalls).toBe(0);
  });

  it("application object and receipts are frozen", async () => {
    const app = mustApp(createHarness().created);
    expect(Object.isFrozen(app)).toBe(true);
    const created = await createBoard(app);
    expect(Object.isFrozen(created)).toBe(true);
    expect(Object.isFrozen(created.boardRef)).toBe(true);
  });

  it("aggregate 32 nodes succeed and 33 reject before Clock", async () => {
    let clockCalls = 0;
    const virtual = createVirtualClock({
      schemaVersion: 1,
      seed: CLOCK_SEED,
      wallTimeMs: 1_000,
      monotonicMs: 1_000,
    });
    const clock = Object.freeze({
      now() {
        clockCalls += 1;
        return virtual.now();
      },
    });
    const app = mustApp(createHarness({ clock }).created);
    const created = await createBoard(app);
    const nodes31 = Array.from({ length: 31 }, (_, index) => nodeDraft(`n${index}`));
    const first = await app.mutate({
      kind: "add-nodes",
      boardRef: created.boardRef,
      expectedRevision: 1,
      idempotencyKey: "add-31",
      nodes: nodes31,
      dependencies: [],
    });
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    clockCalls = 0;
    const add32 = await app.mutate({
      kind: "add-nodes",
      boardRef: first.value.boardRef,
      expectedRevision: first.value.boardRevision,
      idempotencyKey: "add-32",
      nodes: [nodeDraft("n31")],
      dependencies: [],
    });
    expect(add32.status).toBe("ok");
    expect(clockCalls).toBe(1);
    if (add32.status !== "ok") return;
    clockCalls = 0;
    const add33 = await app.mutate({
      kind: "add-nodes",
      boardRef: add32.value.boardRef,
      expectedRevision: add32.value.boardRevision,
      idempotencyKey: "add-33",
      nodes: [nodeDraft("n32")],
      dependencies: [],
    });
    expect(add33).toEqual({ status: "error", code: "BOARD_LIMIT_EXCEEDED" });
    expect(clockCalls).toBe(0);
  });

  it("accepted max-legal-add-nodes is 596864 bytes / 4618 canonical nodes", () => {
    const command = maxLegalAddNodesCommand();
    const prepared = prepareBoardAddNodesV1(command);
    expect(prepared.status).toBe("ok");
    if (prepared.status !== "ok") return;
    const encoded = encodeTaskBoardCanonicalV1(prepared.value);
    expect(encoded.status).toBe("valid");
    if (encoded.status !== "valid") return;
    expect(encoded.bytes.byteLength).toBe(596864);
    expect(canonicalNodeCount(prepared.value)).toBe(4618);
  });

  it("codec new/legacy roundtrip and old writer fail-closed", async () => {
    const app = mustApp(createHarness().created);
    const created = await createBoard(app);
    const got = await app.get({ boardRef: created.boardRef });
    expect(got.status).toBe("ok");
    const { prepareBoardGoalPersistIntentV1 } = await import(
      "../../../src/taskboard/domain/goal-persist-intent.js"
    );
    const envelope = {
      boardRef: Object.freeze({ kind: "task-board" as const, id: "legacy-board-1", revision: 1 }),
      expectedRevision: 1,
      idempotencyKey: "legacy-1",
      goal: {
        outcome: "Ship",
        constraints: [],
        verification: { algorithm: "goal-v1" },
      },
    };
    const prepared = prepareBoardGoalPersistIntentV1({ command: "set", envelope });
    expect(prepared.status).toBe("ok");
    if (prepared.status !== "ok") return;
    const legacy = Object.freeze({
      schemaVersion: 1 as const,
      boardRef: envelope.boardRef,
      persistIntent: prepared.value.persistIntent,
      lastCommand: Object.freeze({
        idempotencyKey: "legacy-1",
        command: "set" as const,
        inputFingerprint: prepared.value.inputFingerprint,
      }),
    });
    const encoded = TASK_BOARD_ENTRY_STORE_CODEC.encode(legacy);
    const decoded = TASK_BOARD_ENTRY_STORE_CODEC.decode(encoded);
    const roundtrip = TASK_BOARD_ENTRY_STORE_CODEC.encode(decoded);
    expect(Buffer.from(roundtrip)).toEqual(Buffer.from(encoded));
    expect(() =>
      TASK_BOARD_ENTRY_STORE_CODEC.encode({
        ...legacy,
        recordType: "board-snapshot",
      } as never),
    ).toThrow();
  });

  it("payload descriptor accepts 32 refs and rejects oversize", () => {
    const refs = Array.from({ length: 32 }, (_, index) =>
      Object.freeze({
        kind: "task-node" as const,
        id: `node_${index.toString(16).padStart(64, "0")}`,
        revision: 1,
      }),
    ).sort((left, right) => (left.id < right.id ? -1 : 1));
    const payload = Object.freeze({
      schemaVersion: 1 as const,
      kind: "taskboard.board_mutation" as const,
      boardRef: Object.freeze({ kind: "task-board" as const, id: `board_${"11".repeat(32)}`, revision: 1 }),
      mutationKind: "replace-dependencies" as const,
      changedNodeRefs: refs,
    });
    const valid = TASK_BOARD_MUTATION_EVENT_PAYLOAD_DESCRIPTOR_V1.validate(payload);
    expect(valid.ok).toBe(true);
    if (!valid.ok) return;
    expect(canonicalNodeCount(payload)).toBeLessThanOrEqual(512);
    expect(canonicalNodeCount(payload)).toBeLessThanOrEqual(137);
    const over = TASK_BOARD_MUTATION_EVENT_PAYLOAD_DESCRIPTOR_V1.validate(
      Object.freeze({
        ...payload,
        changedNodeRefs: Object.freeze([
          ...refs,
          Object.freeze({
            kind: "task-node" as const,
            id: `node_${"ff".repeat(32)}`,
            revision: 1,
          }),
        ]),
      }),
    );
    expect(over).toEqual({ ok: false, code: "BOARD_LIMIT_EXCEEDED" });
  });

  it("source does not copy ITEM-04 cursor/digest codec", () => {
    expect(SERVICE_SOURCE).not.toContain("CanonicalEventIntentV1");
    expect(SERVICE_SOURCE).not.toContain("filterDigest");
    expect(SERVICE_SOURCE).not.toContain("lastEventDigest");
    expect(SERVICE_SOURCE).not.toContain("journalGeneration");
    expect(CODEC_SOURCE).not.toContain("CanonicalEventIntentV1");
    expect(CODEC_SOURCE).not.toContain("filterDigest");
    expect(PORT_SOURCE).not.toContain("filterDigest");
    expect(PORT_SOURCE).not.toContain("journalGeneration");
    expect(TASK_BOARD_COMBINED_WIRE_CAP_V1).toBe(1_048_576);
  });

  it("aggregate 64 dependencies succeed and 65 reject before Clock", async () => {
    let clockCalls = 0;
    const virtual = createVirtualClock({
      schemaVersion: 1,
      seed: CLOCK_SEED,
      wallTimeMs: 1_000,
      monotonicMs: 1_000,
    });
    const clock = Object.freeze({
      now() {
        clockCalls += 1;
        return virtual.now();
      },
    });
    const app = mustApp(createHarness({ clock }).created);
    const created = await createBoard(app);
    const nodes = Array.from({ length: 16 }, (_, index) => nodeDraft(`n${index}`));
    const deps63: Array<{ fromClientNodeKey: string; toClientNodeKey: string }> = [];
    for (let index = 1; index < 15; index += 1) {
      deps63.push({ fromClientNodeKey: `n${index}`, toClientNodeKey: `n${index + 1}` });
    }
    for (let span = 2; deps63.length < 63; span += 1) {
      for (let index = 1; index + span < 16 && deps63.length < 63; index += 1) {
        deps63.push({ fromClientNodeKey: `n${index}`, toClientNodeKey: `n${index + span}` });
      }
    }
    const first = await app.mutate({
      kind: "add-nodes",
      boardRef: created.boardRef,
      expectedRevision: 1,
      idempotencyKey: "add-16",
      nodes,
      dependencies: deps63,
    });
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    const listed = await app.listNodes({ boardRef: first.value.boardRef, limit: 16 });
    expect(listed.status).toBe("ok");
    if (listed.status !== "ok") return;
    const isolated = listed.value.items.find((item) => item.safeSummary === "node n0");
    const extra = listed.value.items.find((item) => item.safeSummary === "node n1");
    const another = listed.value.items.find((item) => item.safeSummary === "node n2");
    const target = isolated;
    expect(target).toBeDefined();
    expect(extra).toBeDefined();
    if (target === undefined || extra === undefined) return;
    clockCalls = 0;
    const add64 = await app.mutate({
      kind: "replace-dependencies",
      boardRef: first.value.boardRef,
      expectedRevision: first.value.boardRevision,
      idempotencyKey: "dep-64",
      nodeRef: target.ref,
      dependencyRefs: [extra.ref],
    });
    expect(add64.status).toBe("ok");
    expect(clockCalls).toBe(1);
    if (add64.status !== "ok") return;
    expect(another).toBeDefined();
    if (another === undefined) return;
    const listed64 = await app.listNodes({ boardRef: add64.value.boardRef, limit: 16 });
    expect(listed64.status).toBe("ok");
    if (listed64.status !== "ok") return;
    const target64 = listed64.value.items.find((item) => item.safeSummary === "node n0");
    const extra64 = listed64.value.items.find((item) => item.safeSummary === "node n1");
    const another64 = listed64.value.items.find((item) => item.safeSummary === "node n2");
    expect(target64).toBeDefined();
    expect(extra64).toBeDefined();
    expect(another64).toBeDefined();
    if (target64 === undefined || extra64 === undefined || another64 === undefined) return;
    clockCalls = 0;
    const add65 = await app.mutate({
      kind: "replace-dependencies",
      boardRef: add64.value.boardRef,
      expectedRevision: add64.value.boardRevision,
      idempotencyKey: "dep-65",
      nodeRef: target64.ref,
      dependencyRefs: [extra64.ref, another64.ref],
    });
    expect(add65).toEqual({ status: "error", code: "BOARD_LIMIT_EXCEEDED" });
    expect(clockCalls).toBe(0);
  });

  it("combined wire cap and all-max Domain envelope", () => {
    const allMax = buildAllMaxEnvelope(1024);
    const allMaxBytes = encodeTaskBoardEntryStoreBytesV1(allMax);
    expect(allMax.snapshot.state).toBe("waiting");
    expect(allMaxBytes.byteLength).toBe(FIXTURE.allMaxBytes);
    expect(() => TASK_BOARD_ENTRY_STORE_CODEC.encode(allMax)).toThrow();
    const below = padEnvelope(allMax, 1_048_575);
    const at = padEnvelope(allMax, 1_048_576);
    const above = padEnvelope(allMax, 1_048_577);
    expect(TASK_BOARD_ENTRY_STORE_CODEC.encode(below).byteLength).toBe(1_048_575);
    expect(TASK_BOARD_ENTRY_STORE_CODEC.encode(at).byteLength).toBe(1_048_576);
    expect(encodeTaskBoardEntryStoreBytesV1(above).byteLength).toBe(1_048_577);
    expect(() => TASK_BOARD_ENTRY_STORE_CODEC.encode(above)).toThrow();
    const roundAt = TASK_BOARD_ENTRY_STORE_CODEC.decode(TASK_BOARD_ENTRY_STORE_CODEC.encode(at));
    expect(TASK_BOARD_ENTRY_STORE_CODEC.encode(roundAt).byteLength).toBe(1_048_576);
    const commitSlice = SERVICE_SOURCE.slice(
      SERVICE_SOURCE.indexOf("async function commitEnvelope"),
      SERVICE_SOURCE.indexOf("function sameMutation"),
    );
    expect(commitSlice.indexOf("preflightEnvelope")).toBeGreaterThan(-1);
    expect(commitSlice.indexOf("preflightEnvelope")).toBeLessThan(commitSlice.indexOf("clockNow"));
    expect(commitSlice).toContain("BOARD_LIMIT_EXCEEDED");
  });

  it("listNodes calls 002-M with exact three keys", async () => {
    expect(SERVICE_SOURCE).toContain("validateBoardListLimitV1");
    expect(SERVICE_SOURCE).toContain("states: normalizedStates");
    expect(SERVICE_SOURCE).not.toMatch(/validateBoardListLimitV1\([\s\S]{0,200}afterCursor/);
    expect(SERVICE_SOURCE).toContain("id: node.clientNodeKey");
    const app = mustApp(createHarness().created);
    const created = await createBoard(app);
    const missing = await app.get({
      boardRef: Object.freeze({ kind: "task-board" as const, id: "board_missing", revision: 1 }),
    });
    expect(missing).toEqual({ status: "error", code: "BOARD_NOT_FOUND" });
    const malformed = await app.get({ boardRef: created.boardRef, extra: true } as never);
    expect(malformed).toEqual({ status: "error", code: "BOARD_NOT_FOUND" });
    const stale = await app.get({
      boardRef: Object.freeze({
        kind: "task-board" as const,
        id: created.boardRef.id,
        revision: 99,
      }),
    });
    expect(stale).toEqual({ status: "error", code: "BOARD_NOT_FOUND" });
  });

  it("subscribe first next is read then drain then Port open", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const order: string[] = [];
    let liveBoardRef: { readonly kind: "task-board"; readonly id: string; readonly revision: number } | undefined;
    const countingStore = Object.freeze({
      list: store.list.bind(store),
      async get(input: Parameters<typeof store.get>[0]) {
        order.push("get");
        return store.get(input);
      },
      commit: store.commit.bind(store),
    });
    const events = Object.freeze({
      async append(input: { readonly intent: { readonly streamRef: unknown; readonly eventId: string } }) {
        order.push("append");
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
      subscribe(input: { readonly streamRef: { readonly id: string } }) {
        order.push("open");
        const event = Object.freeze({
          schemaVersion: 1 as const,
          streamRef: Object.freeze({
            kind: "event-stream" as const,
            id: input.streamRef.id,
            revision: 1,
          }),
          eventId: "evt_board_node",
          eventCursor: "opaque-cursor",
          occurredAtMs: 1,
          payload: Object.freeze({
            schemaVersion: 1 as const,
            kind: "taskboard.board_mutation" as const,
            boardRef: Object.freeze(
              liveBoardRef ?? { kind: "task-board" as const, id: "pending", revision: 2 },
            ),
            mutationKind: "start-node" as const,
            changedNodeRefs: Object.freeze([
              Object.freeze({ kind: "task-node" as const, id: `node_${"aa".repeat(32)}`, revision: 1 }),
            ]),
          }),
        });
        let sent = false;
        const iterator = {
          async next() {
            if (sent) return Object.freeze({ done: true as const, value: undefined });
            sent = true;
            return Object.freeze({
              done: false as const,
              value: Object.freeze({ status: "ok" as const, value: event }),
            });
          },
          async return() {
            return Object.freeze({ done: true as const, value: undefined });
          },
          [Symbol.asyncIterator]() {
            return iterator;
          },
        };
        return Object.freeze({ status: "ok" as const, value: Object.freeze(iterator) });
      },
    });
    const created = createTaskBoardApplicationV1({
      schemaVersion: 1,
      runtimeOwner: OWNER,
      store: countingStore,
      clock: wrapClock(
        createVirtualClock({ schemaVersion: 1, seed: CLOCK_SEED, wallTimeMs: 1, monotonicMs: 1 }),
      ),
      runRoots: runRoots(),
      boardEvents: events,
    });
    const app = mustApp(created);
    const board = await createBoard(app);
    const added = await app.mutate({
      kind: "add-nodes",
      boardRef: board.boardRef,
      expectedRevision: 1,
      idempotencyKey: "add-1",
      nodes: [nodeDraft("n1")],
      dependencies: [],
    });
    expect(added.status).toBe("ok");
    if (added.status !== "ok") return;
    liveBoardRef = added.value.boardRef;
    order.length = 0;
    const sub = app.subscribe({ boardRef: added.value.boardRef, bufferSize: 8 });
    expect(sub.status).toBe("ok");
    expect(order).toEqual([]);
    if (sub.status !== "ok") return;
    const first = await sub.value.next();
    expect(order[0]).toBe("get");
    expect(order).toContain("append");
    expect(order[order.length - 1]).toBe("open");
    expect(first.done).toBe(false);
    if (first.done === true) return;
    expect(first.value.status).toBe("ok");
    if (first.value.status !== "ok") return;
    expect(first.value.value.kind).toBe("node-state");
    expect(first.value.value.eventCursor).toBe("opaque-cursor");
  });

  it("live abort during Store read is SUBSCRIPTION_CANCELLED", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const controller = new AbortController();
    let armed = false;
    const liveStore = Object.freeze({
      list: store.list.bind(store),
      async get(input: Parameters<typeof store.get>[0]) {
        if (armed) controller.abort();
        return store.get(input);
      },
      commit: store.commit.bind(store),
    });
    const liveApp = mustApp(
      createTaskBoardApplicationV1({
        schemaVersion: 1,
        runtimeOwner: OWNER,
        store: liveStore,
        clock: wrapClock(
          createVirtualClock({ schemaVersion: 1, seed: CLOCK_SEED, wallTimeMs: 1, monotonicMs: 1 }),
        ),
        runRoots: runRoots(),
        boardEvents: boardEvents(),
      }),
    );
    const liveBoard = await liveApp.create({
      runRef: RUN_REF,
      failurePolicy: "fail-dependents",
      idempotencyKey: "create-live",
    });
    expect(liveBoard.status).toBe("ok");
    if (liveBoard.status !== "ok") return;
    armed = true;
    const sub = liveApp.subscribe({
      boardRef: liveBoard.value.boardRef,
      bufferSize: 8,
      signal: controller.signal,
    });
    expect(sub.status).toBe("ok");
    if (sub.status !== "ok") return;
    const first = await sub.value.next();
    expect(first.done).toBe(false);
    if (first.done === true) return;
    expect(first.value).toEqual({ status: "error", code: "SUBSCRIPTION_CANCELLED" });
    const drainController = new AbortController();
    let drainArmed = false;
    const drainStore = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const drainEvents = Object.freeze({
      async append(input: { readonly intent: { readonly streamRef: unknown; readonly eventId: string } }) {
        if (drainArmed) drainController.abort();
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
        return Object.freeze({
          status: "error" as const,
          code: "SUBSCRIPTION_UNAVAILABLE" as const,
        });
      },
    });
    const drainApp = mustApp(
      createTaskBoardApplicationV1({
        schemaVersion: 1,
        runtimeOwner: OWNER,
        store: drainStore,
        clock: wrapClock(
          createVirtualClock({ schemaVersion: 1, seed: CLOCK_SEED, wallTimeMs: 1, monotonicMs: 1 }),
        ),
        runRoots: runRoots(),
        boardEvents: drainEvents,
      }),
    );
    const drainBoard = await drainApp.create({
      runRef: RUN_REF,
      failurePolicy: "fail-dependents",
      idempotencyKey: "create-drain-abort",
    });
    expect(drainBoard.status).toBe("ok");
    if (drainBoard.status !== "ok") return;
    drainArmed = true;
    const drainSub = drainApp.subscribe({
      boardRef: drainBoard.value.boardRef,
      bufferSize: 8,
      signal: drainController.signal,
    });
    expect(drainSub.status).toBe("ok");
    if (drainSub.status !== "ok") return;
    const drainFirst = await drainSub.value.next();
    expect(drainFirst.done).toBe(false);
    if (drainFirst.done === true) return;
    expect(drainFirst.value).toEqual({ status: "error", code: "SUBSCRIPTION_CANCELLED" });
  });

  it("concurrent commit loser is BOARD_REVISION_CONFLICT", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    let mutateCommits = 0;
    const wrapped = Object.freeze({
      list: store.list.bind(store),
      get: store.get.bind(store),
      async commit(request: Parameters<typeof store.commit>[0]) {
        if (request.expectedRevision === 0) return store.commit(request);
        mutateCommits += 1;
        if (mutateCommits === 1) return store.commit(request);
        throw Object.freeze({ code: "REVISION_CONFLICT" as const });
      },
    });
    const created = createTaskBoardApplicationV1({
      schemaVersion: 1,
      runtimeOwner: OWNER,
      store: wrapped,
      clock: wrapClock(
        createVirtualClock({ schemaVersion: 1, seed: CLOCK_SEED, wallTimeMs: 1, monotonicMs: 1 }),
      ),
      runRoots: runRoots(),
      boardEvents: boardEvents(),
    });
    const app = mustApp(created);
    const board = await createBoard(app);
    const [a, b] = await Promise.all([
      app.mutate({
        kind: "add-nodes",
        boardRef: board.boardRef,
        expectedRevision: 1,
        idempotencyKey: "add-a",
        nodes: [nodeDraft("na")],
        dependencies: [],
      }),
      app.mutate({
        kind: "add-nodes",
        boardRef: board.boardRef,
        expectedRevision: 1,
        idempotencyKey: "add-b",
        nodes: [nodeDraft("nb")],
        dependencies: [],
      }),
    ]);
    const codes = [a, b].map((row) => (row.status === "error" ? row.code : "ok"));
    expect(codes).toContain("ok");
    expect(codes).toContain("BOARD_REVISION_CONFLICT");
    const winner = a.status === "ok" ? a.value : b.status === "ok" ? b.value : undefined;
    expect(winner).toBeDefined();
    if (winner === undefined) return;
    const snapshot = await app.get({ boardRef: winner.boardRef });
    expect(snapshot.status).toBe("ok");
  });

  it("exact-id adoption replaces legacy wire and legacy Run throw is BOARD_MIGRATION_REQUIRED", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const ownerDigest = deriveOwnerNamespaceDigest(OWNER);
    const idempotencyKey = "adopt-1";
    const boardId = `board_${digestHexV1(
      sha256FramedCanonicalV1(
        "prologue.taskboard.board-id.v1\0",
        Object.freeze({
          schemaVersion: 1,
          ownerNamespaceDigest: ownerDigest,
          runRef: RUN_REF,
          idempotencyKey,
        }),
      ),
    )}`;
    const envelope = {
      boardRef: Object.freeze({ kind: "task-board" as const, id: boardId, revision: 1 }),
      expectedRevision: 1,
      idempotencyKey,
      goal: {
        outcome: "Ship",
        constraints: [],
        verification: { algorithm: "goal-v1" },
      },
    };
    const { prepareBoardGoalPersistIntentV1 } = await import(
      "../../../src/taskboard/domain/goal-persist-intent.js"
    );
    const prepared = prepareBoardGoalPersistIntentV1({ command: "set", envelope });
    expect(prepared.status).toBe("ok");
    if (prepared.status !== "ok") return;
    const stored = Object.freeze({
      schemaVersion: 1 as const,
      boardRef: envelope.boardRef,
      persistIntent: prepared.value.persistIntent,
      lastCommand: Object.freeze({
        idempotencyKey,
        command: "set" as const,
        inputFingerprint: prepared.value.inputFingerprint,
      }),
    });
    const core = Object.freeze({
      owner: OWNER,
      kind: "task-board-entry",
      id: boardId,
      expectedRevision: 0,
      value: stored,
      codec: TASK_BOARD_ENTRY_STORE_CODEC,
    });
    await store.commit(
      Object.freeze({
        ...core,
        idempotencyKey: "plant-legacy",
        inputFingerprint: computeAtomicCommitFingerprint(core),
      }),
    );
    const throwRoots = runRoots({
      impl: async () => {
        throw Object.freeze({ code: "STORAGE_UNAVAILABLE" });
      },
    });
    const throwing = createTaskBoardApplicationV1({
      schemaVersion: 1,
      runtimeOwner: OWNER,
      store,
      clock: wrapClock(
        createVirtualClock({ schemaVersion: 1, seed: CLOCK_SEED, wallTimeMs: 1, monotonicMs: 1 }),
      ),
      runRoots: throwRoots,
      boardEvents: boardEvents(),
    });
    const throwApp = mustApp(throwing);
    const migrated = await throwApp.create({
      runRef: RUN_REF,
      failurePolicy: "fail-dependents",
      idempotencyKey,
    });
    expect(migrated).toEqual({ status: "error", code: "BOARD_MIGRATION_REQUIRED" });
    const created = createTaskBoardApplicationV1({
      schemaVersion: 1,
      runtimeOwner: OWNER,
      store,
      clock: wrapClock(
        createVirtualClock({ schemaVersion: 1, seed: CLOCK_SEED, wallTimeMs: 1, monotonicMs: 1 }),
      ),
      runRoots: runRoots(),
      boardEvents: boardEvents(),
    });
    const app = mustApp(created);
    const adopted = await app.create({
      runRef: RUN_REF,
      failurePolicy: "fail-dependents",
      idempotencyKey,
    });
    expect(adopted.status).toBe("ok");
    if (adopted.status !== "ok") return;
    expect(adopted.value.boardRevision).toBe(1);
    expect(adopted.value.boardRef.id).toBe(boardId);
    const got = await app.get({ boardRef: adopted.value.boardRef });
    expect(got.status).toBe("ok");
    if (got.status !== "ok") return;
    expect(got.value.revision).toBe(1);
    expect(got.value.goal?.outcome).toBe("Ship");
  });
});

function hex64(value: number, fill = "0"): string {
  return value.toString(16).padStart(64, fill);
}

const MAX_REV = 2147483647;

function makeRef<K extends string>(kind: K, id: string, revision = MAX_REV) {
  return Object.freeze({ kind, id, revision });
}

function buildAllMaxEnvelope(titleCtrl: number): BoardSnapshotEnvelopeV1 {
  const ctrl = "\u0001";
  const boardId = `board_${hex64(1)}`;
  const mutationHex = "ab".repeat(32);
  const mutationId = `sha256:${mutationHex}` as const;
  const mutationFingerprint = `sha256:${"cd".repeat(32)}` as const;
  const boardRef = makeRef("task-board" as const, boardId, MAX_REV);
  const nodes = [];
  for (let index = 0; index < 32; index += 1) {
    const nodeId = `node_${hex64(index)}`;
    const input = [];
    const output = [];
    for (let refIndex = 0; refIndex < 32; refIndex += 1) {
      const infix = `${index.toString(16).padStart(2, "0")}${refIndex.toString(16).padStart(2, "0")}`;
      input.push(makeRef("result-resource" as const, `i${infix}`.padEnd(256, "a")));
      output.push(makeRef("result-resource" as const, `o${infix}`.padEnd(256, "b")));
    }
    nodes.push(
      Object.freeze({
        ref: makeRef("task-node" as const, nodeId, MAX_REV),
        clientNodeKey: uniqueCtrlKey(index),
        kind: "checkpoint" as const,
        titleSummary: ctrl.repeat(titleCtrl) + "t".repeat(Math.max(0, 1024 - titleCtrl)),
        inputResourceRefs: Object.freeze(input),
        optional: false,
        assigneeRef: makeRef("character" as const, `c${index}`.padEnd(256, "d")),
        state: "succeeded" as const,
        attemptRef: makeRef("attempt" as const, `a${index}`.padEnd(256, "e")),
        resultRefs: Object.freeze(output),
        revision: MAX_REV,
      }),
    );
  }
  const deps: Array<{ fromNodeId: string; toNodeId: string }> = [];
  for (let index = 0; index < 31; index += 1) {
    deps.push({ fromNodeId: `node_${hex64(index)}`, toNodeId: `node_${hex64(index + 1)}` });
  }
  for (let span = 2; deps.length < 64; span += 1) {
    for (let index = 0; index + span < 32 && deps.length < 64; index += 1) {
      deps.push({ fromNodeId: `node_${hex64(index)}`, toNodeId: `node_${hex64(index + span)}` });
    }
  }
  deps.sort((left, right) =>
    left.fromNodeId < right.fromNodeId
      ? -1
      : left.fromNodeId > right.fromNodeId
        ? 1
        : left.toNodeId < right.toNodeId
          ? -1
          : 1,
  );
  const changed = nodes.map((node) => node.ref);
  const constraints = Array.from({ length: 32 }, () => Object.freeze({ summary: ctrl.repeat(1024) }));
  const snapshot = Object.freeze({
    schemaVersion: 1 as const,
    ref: boardRef,
    runRef: makeRef("agent-run" as const, "r".repeat(256)),
    sessionRef: makeRef("session" as const, "s".repeat(256)),
    state: "waiting" as const,
    failurePolicy: "fail-dependents" as const,
    titleSummary: ctrl.repeat(1024),
    nodes: Object.freeze(nodes),
    dependencies: Object.freeze(deps.map((dep) => Object.freeze(dep))),
    currentPlanRef: makeRef("plan-snapshot" as const, "p".repeat(256)),
    goal: Object.freeze({
      outcome: ctrl.repeat(1024),
      constraints: Object.freeze(constraints),
      verification: Object.freeze({ algorithm: "goal-v1" as const }),
      budgetCeiling: Object.freeze({
        maxIterations: 256,
        maxInputTokens: 2_000_000,
        maxOutputTokens: 2_000_000,
        maxCostMicrounits: 9007199254740991,
        wallTimeMs: 86_400_000,
      }),
    }),
    revision: MAX_REV,
  });
  const payload = Object.freeze({
    schemaVersion: 1 as const,
    kind: "taskboard.board_mutation" as const,
    boardRef,
    mutationKind: "replace-dependencies" as const,
    changedNodeRefs: Object.freeze(changed),
  });
  const lastMutation = Object.freeze({
    schemaVersion: 1 as const,
    idempotencyKey: ctrl.repeat(256),
    mutationKind: "replace-dependencies" as const,
    mutationId,
    mutationFingerprint,
    acceptedAt: Object.freeze({
      wallTimeMs: 9007199254740991,
      monotonicMs: 9007199254740991,
      clockFingerprint: `A${"a".repeat(255)}`,
    }),
    boardRef,
    changedNodeRefs: Object.freeze(changed),
    receiptRef: makeRef("board-mutation-receipt" as const, `bmr_${mutationHex}`, 1),
    eventIntent: Object.freeze({
      schemaVersion: 1 as const,
      eventId: `evt_board_${mutationHex}`,
      streamRef: makeRef("event-stream" as const, "s".repeat(256), 1),
      occurredAtMs: 9007199254740991,
      kind: "taskboard.board_mutation" as const,
      payloadSchemaVersion: 1 as const,
      safePayload: payload,
      source: Object.freeze({
        kind: "board-mutation-fact" as const,
        ref: boardRef,
        mutationId,
        mutationFingerprint,
      }),
    }),
  });
  return Object.freeze({
    schemaVersion: 1 as const,
    recordType: "board-snapshot" as const,
    snapshot,
    lastMutation,
  });
}

function cloneSnapshotEnvelope(
  base: Parameters<typeof encodeTaskBoardEntryStoreBytesV1>[0],
): Record<string, unknown> {
  return JSON.parse(new TextDecoder().decode(encodeTaskBoardEntryStoreBytesV1(base))) as Record<string, unknown>;
}

function padEnvelope(base: BoardSnapshotEnvelopeV1, target: number): BoardSnapshotEnvelopeV1 {
  const titles = base.snapshot.nodes.map((node) => node.titleSummary);
  let need = encodeTaskBoardEntryStoreBytesV1(base).byteLength - target;
  if (need === 0) return base;
  if (need < 0) throw new Error(`cannot grow ${-need}`);
  const consume = (action: "shorten" | "ascii") => {
    for (let index = 0; index < titles.length; index += 1) {
      const title = titles[index];
      if (title === undefined || !title.includes("\u0001")) continue;
      if (action === "shorten") {
        titles[index] = title.replace(/\u0001$/, "") || title.slice(0, -1);
        need -= 6;
        return true;
      }
      titles[index] = title.replace("\u0001", "t");
      need -= 5;
      return true;
    }
    return false;
  };
  while (need % 5 !== 0 && need >= 6) {
    if (!consume("shorten")) break;
  }
  while (need >= 5) {
    if (!consume("ascii")) break;
  }
  const result = Object.freeze({
    schemaVersion: 1 as const,
    recordType: "board-snapshot" as const,
    snapshot: Object.freeze({
      ...base.snapshot,
      nodes: Object.freeze(
        base.snapshot.nodes.map((node, index) =>
          Object.freeze({
            ...node,
            titleSummary: titles[index] ?? node.titleSummary,
          }),
        ),
      ),
    }),
    lastMutation: base.lastMutation,
  });
  const size = encodeTaskBoardEntryStoreBytesV1(result).byteLength;
  if (size !== target) throw new Error(`cannot pad ${size} to ${target}`);
  return result;
}

