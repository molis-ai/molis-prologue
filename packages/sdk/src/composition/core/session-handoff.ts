import { createPrologueError, isPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { assertStorageSegment } from "../../host/core/index.js";
import { prepareRegistryRow } from "../../runtime/core/index.js";
import { snapshotCheckFirst, transferSessionState, type UnknownForHandoff } from "../../session/core/index.js";
import { sessionTreeView, unknownWritesCheck } from "../../orchestration/core/index.js";
import type { RuntimeScope } from "./runtime-scope.js";
import type { Runtime } from "./runtime.js";
import { subagentWriteback } from "./runtime-subagents.js";
import { assertReady } from "./runtime-support.js";

type Request = Parameters<Runtime["handoffSession"]>[0];

function invalid(): never {
  throw createPrologueError("SESSION_INPUT_INVALID", "Name a persisted Session and an idempotency key. Check any supplied boards and unknown write references.");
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
  "recoveringSessions" | "startingSessions" | "parkedRuns" | "subagentRegistry" | "background" | "waits" | "boards">,
  id: string, checkFirst: readonly UnknownForHandoff[] = []) {
  assertReady(scope.cells);
  const view = sessionTreeView(scope.sessionTreeEdges);
  const tree = view.descendants(id);
  const listed = new Map(checkFirst.map(item => [item.effect.id, item]));
  // Exclude only exact matches from this check. The real ledger (including unreadable rows) stays open.
  const remaining = scope.effects.openEffects().filter(({ ref, proposal }) => {
    const item = listed.get(ref.id);
    if (!item) return true;
    const origin = proposal.origin;
    if (proposal.kind === "read" || !origin?.session || !tree.has(origin.session) || view.unplaced(origin.session) ||
        origin.run !== item.run.id || ref.revision !== item.effect.revision || proposal.inputFingerprint !== item.dispatchFingerprint) busy();
    listed.delete(ref.id);
    return false;
  });
  const unlisted = {
    openEffects: () => remaining, effectRecoveryIssue: scope.effects.effectRecoveryIssue,
    unreadableRecords: () => scope.effects.unreadableRecords?.() ?? [],
  };
  if (scope.parkedRuns.unknown || scope.lineageUnknown(id) ||
      [...scope.liveRuns.values(), ...scope.parkedRuns.byRun.values()].some(one => tree.has(one.session)) ||
      listed.size || unknownWritesCheck(unlisted, scope.sessionTreeEdges)({ session: id, run: "" })) busy();
  for (const session of tree) {
    if (scope.startingSessions.has(session) || scope.recoveringSessions.has(session) ||
        scope.effects.pendings.openOf(session).length || scope.subagentRegistry.hasUnfinishedChild(session, { checkWritesSeparately: true }) ||
        scope.background.list({ session, running: true }).length ||
        scope.waits.list({ session, states: ["waiting", "needs-reconciliation"] }).some(wait => wait.scope.kind === "board-step")) busy();
    scope.boards.assertSessionIdle(session);
  }
  return tree;
}

export async function handoffSession(scope: RuntimeScope, input: Request) {
  assertReady(scope.cells);
  const key = input?.idempotencyKey;
  if (typeof key !== "string" || !key.trim()) invalid();
  const from = ref(input.from, "session");
  const boards = select(input.boards);
  const checkFirst = snapshotCheckFirst(input.acknowledgeUnknown === undefined ? [] : input.acknowledgeUnknown, invalid, busy);
  const request = JSON.stringify([key, boards]);
  // Finish accepted child messages through the original Session before entering its input lane.
  await scope.deliveryControl.repair(from);
  const writer = subagentWriteback(scope, from);
  if (writer.hasPending()) await writer.flush();
  return transferSessionState(scope.sessionDeps(), from, request, checkFirst, scope.sessionTreeEdges, async (to, commit) => {
    const beforeDispatch = () => {
      if (writer.hasPending() || scope.delivery.accepting(from)) busy();
      return assertQuiescent(scope, from.id, checkFirst);
    };
    const tree = beforeDispatch();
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
        for (const item of checkFirst) {
          batch.push(await scope.compareUnknown(item.effect, item.run.id, item.dispatchFingerprint));
        }
        const committed = await commit(batch, () => {
          const current = beforeDispatch();
          if (tree.size !== current.size || [...tree].some(id => !current.has(id))) busy();
          children.assertCurrent();
          links.assertCurrent();
        }, checkFirst.length ? async () => {
          for (const item of checkFirst) {
            // The Host receipt is sampled outside the batch. Only the Effect version is compared atomically.
            const receipt = await scope.effects.inspectDispatch(item.effect).catch((error: unknown) => {
              if (isPrologueError(error) && error.code === "EFFECT_NOT_AUTHORIZED") busy();
              throw error;
            });
            if (receipt.state !== "unknown") busy();
          }
        } : undefined);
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
