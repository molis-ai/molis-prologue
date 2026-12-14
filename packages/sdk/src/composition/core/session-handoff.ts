import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { assertStorageSegment } from "../../host/core/index.js";
import { prepareRegistryRow } from "../../runtime/core/index.js";
import { transferSessionState } from "../../session/core/index.js";
import { sessionTreeDescendants, unknownWritesCheck } from "../../orchestration/core/index.js";
import type { RuntimeScope } from "./runtime-scope.js";
import type { Runtime } from "./runtime.js";
import { subagentWriteback } from "./runtime-subagents.js";
import { assertReady } from "./runtime-support.js";

type Request = Parameters<Runtime["handoffSession"]>[0];

function invalid(): never {
  throw createPrologueError("SESSION_INPUT_INVALID", "Name a persisted Session, an idempotency key and, optionally, boards to transfer.");
}

function ref<K extends "session" | "task-board">(value: ExactRef<K>, kind: K) {
  if (value?.kind !== kind || value.revision !== 1) invalid();
  return mintRef(kind, assertStorageSegment(value.id, "id"));
}

function select(value: Request["boards"]) {
  if (value === undefined || value === "assigned") return value;
  if (!Array.isArray(value)) invalid();
  const refs = new Map<string, ExactRef<"task-board">>();
  for (const one of value) {
    const board = ref(one, "task-board");
    refs.set(board.id, board);
  }
  return [...refs.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function busy(): never {
  throw createPrologueError("SESSION_HANDOFF_BUSY", "Settle active work, pending decisions and uncertain writes before handing off this Session.");
}

export function assertQuiescent(scope: Pick<RuntimeScope, "sessionTreeEdges" | "cells" | "lineageUnknown" | "effects" | "liveRuns" |
  "recoveringSessions" | "startingSessions" | "parkedRuns" | "subagentRegistry" | "background" | "waits" | "boards">, id: string) {
  assertReady(scope.cells);
  const tree = sessionTreeDescendants(id, scope.sessionTreeEdges());
  if (scope.parkedRuns.unknown || scope.lineageUnknown(id) ||
      [...scope.liveRuns.values(), ...scope.parkedRuns.byRun.values()].some(one => tree.has(one.session)) ||
      unknownWritesCheck(scope.effects, scope.sessionTreeEdges)({ session: id, run: "" })) busy();
  for (const session of tree) {
    if (scope.startingSessions.has(session) || scope.recoveringSessions.has(session) ||
        scope.effects.pendings.openOf(session).length || scope.subagentRegistry.hasUnfinishedChild(session) ||
        scope.background.list({ session, running: true }).length ||
        scope.waits.list({ session, states: ["waiting", "needs-reconciliation"] }).some(wait => wait.scope.kind === "board-step")) busy();
    scope.boards.assertSessionIdle(session);
  }
}

export async function handoffSession(scope: RuntimeScope, input: Request) {
  assertReady(scope.cells);
  const key = input?.idempotencyKey;
  if (typeof key !== "string" || !key.trim()) invalid();
  const from = ref(input.from, "session");
  const boards = select(input.boards);
  const request = JSON.stringify([key, boards]);
  // Finish accepted child messages through the original Session before entering its input lane.
  await scope.deliveryControl.repair(from);
  const writer = subagentWriteback(scope, from);
  if (writer.hasPending()) await writer.flush();
  return transferSessionState(scope.sessionDeps(), from, request, async (to, commit) => {
    const beforeDispatch = () => {
      assertQuiescent(scope, from.id);
      if (writer.hasPending() || scope.delivery.accepting(from)) busy();
    };
    beforeDispatch();
    await scope.boards.transferSession({
      from, to, ...(boards === undefined ? {} : { boards }),
      async commit(rows, moved) {
        const batch = [];
        for (const row of rows) {
          batch.push(await prepareRegistryRow({ store: scope.store, kind: "taskboards" }, row));
        }
        const children = await scope.subagentRegistry.prepareHandoff(from.id, to, moved);
        const links = scope.sessionLinks.prepareHandoff(from.id, to.id);
        for (const row of children.rows) batch.push(await prepareRegistryRow({ store: scope.store, kind: "subagents" }, row));
        for (const row of links.rows) batch.push(await prepareRegistryRow({ store: scope.store, kind: "session-links" }, row));
        const committed = await commit(batch, () => {
          beforeDispatch();
          children.assertCurrent();
          links.assertCurrent();
        });
        children.apply();
        links.apply();
        for (const [child, parent] of scope.subagentParents) if (parent === from.id) scope.subagentParents.set(child, to.id);
        const parent = scope.subagentParents.get(from.id);
        if (parent) scope.subagentParents.set(to.id, parent);
        const depth = scope.subagentLineage.get(from.id);
        if (depth !== undefined) scope.subagentLineage.set(to.id, depth);
        scope.knownSessions.add(to.id);
        return committed.slice(0, rows.length).map(one => ({ at: one.version }));
      },
    });
  });
}
