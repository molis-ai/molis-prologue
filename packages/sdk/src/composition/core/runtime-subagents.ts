import type { Runtime } from "./runtime.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { assertSynchronousPreparation } from "../../effect-policy/core/index.js";
import { assertReady, pushLedgerFailure } from "./runtime-support.js";
import { prepareRegistryRow } from "../../runtime/core/index.js";
import { runtimeStartAgentRun } from "./start-agent-run.js";
import { continueSubagent } from "./subagent-continuation.js";
import { createSubagentWriteback } from "../../orchestration/core/index.js";
import { acceptSessionInjection } from "../../delivery/core/index.js";
import type { Session } from "../../session/core/index.js";
import { canRestoreSubagent, assertSubagentAuthority, requireSubagentTarget, sessionTreeRoot, type SubagentHandle } from "../../orchestration/core/index.js";
import { createPrologueError } from "../../kernel/core/index.js";

/** Trusted App controls expose the registry's original identities, never its dispatch/claim internals. */
export function runtimeSubagents(scope: RuntimeScope): Runtime["subagents"] {
  const { subagentRegistry: registry, boards, cells } = scope;
  return {
    list: () => registry.list(),
    get: ref => registry.get(ref),
    subscribe: listener => registry.subscribe(listener),
    async send(input) {
      assertReady(cells);
      const child = requireSubagentTarget(registry, input);
      assertSubagentAuthority(boards, child, registry);
      return registry.send(input, input);
    },
    async cancel(ref) { assertReady(cells); await registry.cancel(ref); await registry.settledOf(ref)?.catch(() => undefined); },
    unreadable: () => [...scope.subagentRowsUnreadable].map(([record, { id }]) => Object.freeze({ ...(id === undefined ? {} : { id }), record })),
    async clearUnreadable(record) {
      assertReady(cells);
      const row = scope.subagentRowsUnreadable.get(record);
      if (!row) return;
      if (!row.id) throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The original registration identity is unknown.");
      const assertCurrent = () => {
        assertReady(cells);
        // 断开之前：说不清属于谁的那几笔未知写要先收口，不然清掉之后它们不再停那个孩子的父树（底线 #3）。
        // 按树根判：丢了记录的孩子底下的孙子行还在、自己谱系说得清，可它的树根正是那个说不清的孩子——任何地方还开着可能相关的未知写就拒。
        const edges = scope.sessionTreeEdges();
        const unknownIn = (session: string | undefined): boolean => session === undefined || scope.lineageUnknown(sessionTreeRoot(session, edges));
        const open = scope.effects.openEffects().filter((one) => one.proposal.kind !== "read").some((one) => unknownIn(one.proposal.origin?.session)) ||
          (scope.effects.unreadableRecords?.() ?? []).some((one) => one.unknownOutcome && unknownIn(one.session));
        if (scope.effects.effectRecoveryIssue !== undefined || open) {
          throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "A write with an unknown outcome may belong to the subagent whose record could not be read; reconcile it before clearing.");
        }
      };
      assertCurrent();
      await scope.subagentStore.purge({ kind: "global" }, row.id, {
        unreadableAt: row.at, isReadable: value => canRestoreSubagent(row.id!, value), beforeCommit: async () => assertCurrent,
      });
      scope.subagentRowsUnreadable.delete(record);
      registry.refreshCurrentProjection();
    },
    async continue({ assertBeforeAccept, child, expected, ...options }) {
      const input = { ...options, child: structuredClone(child), ...(expected && { expected: structuredClone(expected) }) };
      if (assertBeforeAccept !== undefined && input.expected === undefined) {
        throw createPrologueError("SUBAGENT_ESCALATION", "A child acceptance guard needs the exact parent and attempt.");
      }
      const held = registry.get(input.child);
      if (held?.queued !== undefined || input.resumeReservation !== undefined) {
        if (!held?.queued || held.queued !== input.resumeReservation || !input.expected || !assertBeforeAccept || held.state !== "failed") {
          throw createPrologueError("SUBAGENT_NOT_RUNNING", "A recovered reservation needs the exact child and a fresh admission check.");
        }
        const original = assertBeforeAccept;
        assertBeforeAccept = () => {
          const paused = scope.effectTreePause.pausedNotice(held.parentSession.id);
          if (paused !== undefined) throw createPrologueError("EFFECT_PAUSED_FOR_RECONCILE", paused);
          assertSynchronousPreparation(original);
        };
        const check = () => {
          const current = requireSubagentTarget(registry, { ...input.expected!, child: input.child });
          registry.assertReservation(held);
          assertSubagentAuthority(boards, current, registry);
          assertSynchronousPreparation(assertBeforeAccept);
        };
        check();
        const recovery = await scope.runtime.sessions.inspectRecovery(held.session);
        const interrupted = recovery.runs.find(run => run.ref.id === held.run.id);
        if (interrupted) {
          if (!interrupted.canClose) throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "This child has an unresolved operation.");
          check();
          await scope.runtime.sessions.recoverRun(held.session, held.run, interrupted.version);
        }
        check();
      }
      return continueSubagent({
        roleRef(session, { packId, role }) {
          const binding = scope.sessionPacks.get(session);
          return binding?.pack.id === packId ? binding.roster.byRole.get(role) : undefined;
        },
        ...input, runtime: scope.runtime, workspace: scope.workspace, registry,
        maxReportSummaryChars: scope.runtimeConfig.orchestration.maxReportSummaryChars,
        // A continuation is the same child: with the App's permission port attached, its run is bound to the identity stored
        // against the child session when it was dispatched (see `RunPermissions.bind`), across the parent's end and restarts.
        prepareRow: row => prepareRegistryRow({ store: scope.store, kind: "subagents" }, row),
        startRun: (start, assertCurrent, profile, registration) => runtimeStartAgentRun(scope, start, assertCurrent,
          { assertBeforeAccept, allowQueuedOpening: input.expected !== undefined, registration }, profile),
        barrier: scope.childStartBarrier,
        boards: { store: boards, limits: scope.runtimeConfig.orchestration.board, now: async () => (await scope.runtime.readClock()).wallTimeMs },
        onSettled: (handle, report) => { void subagentWriteback(scope, handle.parentSession).onChildSettled(handle, report); },
        onInput: (handle, inputId) => subagentWriteback(scope, handle.parentSession).onUserInput(handle, inputId),
      });
    },
  };
}

/** One mailbox per parent Session; original parent Run remains attribution, not a restriction to a dead reader. */
export function subagentWriteback(scope: Pick<RuntimeScope, "runtime" | "delivery" | "ledgerFailures" | "subagentPosts">, parentSession: SubagentHandle["parentSession"], session?: Session) {
  return createSubagentWriteback({
    delivery: scope.delivery, parentSession, inFlight: scope.subagentPosts,
    readClock: () => scope.runtime.readClock(),
    acceptInjection: async envelope => session === undefined
      ? scope.runtime.acceptInjection({ envelope, accepted: true })
      : acceptSessionInjection({ delivery: scope.delivery, session, envelope, nowMs: (await scope.runtime.readClock()).wallTimeMs }),
    onFailure: () => { pushLedgerFailure(scope.ledgerFailures, { kind: "subagent-writeback-failed", detail: "Could not deliver a child update." }); },
  });
}
