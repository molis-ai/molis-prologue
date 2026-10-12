import { createPrologueError, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import type { EffectChain, Pending } from "../../effect-policy/core/index.js";
import { closeInterruptedRun, interruptedRuns, type RunRecoveryOperation, type SessionRecoveryReport } from "../../session/core/index.js";
import type { ScopedStorage } from "../../runtime/core/index.js";

/** Connect owners; never create a second Run or Effect ledger. */
export function sessionRecovery(input: {
  readonly store: ScopedStorage;
  readonly effects: EffectChain;
  readonly assertReady: () => void;
  readonly liveSession: (id: string) => boolean;
  readonly pending: () => Promise<readonly Pending[]>;
  readonly readClock: () => Promise<ClockReading>;
  readonly recovering: Set<string>;
  /** 收口那一笔里没读到的补充进会话排队，按同一份上限。 */
  readonly inputLimits?: { readonly maxQueued: number; readonly maxRecords: number };
}) {
  const inspect = async (session: ExactRef<"session">): Promise<SessionRecoveryReport> => {
    input.assertReady();
    const runs = await interruptedRuns(input.store, session);
    const ledger = await input.effects.readRecovery();
    const pending = await input.pending();
    const live = input.liveSession(session.id);
    return { session, runs: await Promise.all(runs.map(async run => {
      const waits = pending.filter(item => item.origin?.session === session.id && item.origin.run === run.ref.id);
      const blockers = ledger.unavailable.map(item => `${item.kind}: ${item.why}`);
      if (live || waits.some(item => input.effects.pendings.hasLiveWaiter(item.ref))) blockers.push("This session still has an active executor; stop it through its live controls.");
      const operations: RunRecoveryOperation[] = [];
      for (const effect of ledger.effects.filter(item => item.proposal.origin?.session === session.id && item.proposal.origin.run === run.ref.id)) {
        const receipt = await input.effects.inspectDispatch(effect.ref);
        const outcome = effect.state === "completed" ? "completed"
          : receipt.state === "dispatched" && receipt.ok !== undefined ? receipt.ok ? "completed" : "failed"
          : receipt.state === "not-dispatched" ? "not-dispatched" : "unknown";
        operations.push({ effect_id: effect.ref.id, kind: effect.proposal.kind, summary: effect.proposal.summary, outcome });
        if (outcome === "unknown") blockers.push(`Operation ${effect.ref.id} still has an unknown outcome; it must not be replayed.`);
      }
      return { ...run, live, operations, questions: (await input.effects.pendings.readByOrigin({ session: session.id, run: run.ref.id })).filter(item => item.state !== "settled" && (item.kind === "text" || item.kind === "questionnaire")).map(item => ({ ref: item.ref, kind: item.kind, prompt: item.why })), waiting: waits.length, blockers, canClose: blockers.length === 0 };
    })) };
  };
  return {
    inspect,
    async close(session: ExactRef<"session">, run: ExactRef<"run">, expectedVersion: number): Promise<SessionRecoveryReport> {
      input.assertReady();
      if (run.kind !== "run" || run.revision !== 1 || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
        throw createPrologueError("RUN_NOT_REPLAYABLE", "An exact run reference and inspected version are required.");
      }
      if (input.recovering.has(session.id) || input.liveSession(session.id)) throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "This session is busy; it cannot be recovered now.");
      input.recovering.add(session.id);
      try {
        const before = (await inspect(session)).runs.find(item => item.ref.id === run.id);
        if (before && (!before.canClose || before.version !== expectedVersion)) throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "Recovery is blocked or its inspection is stale; inspect the run again.");
        if (before) {
          const ledger = await input.effects.readRecovery();
          if (ledger.unavailable.length) throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "The operation ledger is unreadable; no run was closed.");
          for (const effect of ledger.effects.filter(item => item.proposal.origin?.session === session.id && item.proposal.origin.run === run.id)) {
            if (["prepared", "awaiting-approval", "authorized"].includes(effect.state)) await input.effects.cancel(effect.ref);
            if (effect.state === "reconcile-required") {
              const receipt = await input.effects.inspectDispatch(effect.ref);
              if (receipt.state === "dispatched" && receipt.receiptId && receipt.ok !== undefined) {
                await input.effects.reconcile(effect.ref, { kind: "host-receipt", receiptId: receipt.receiptId });
              } else if (receipt.state === "not-dispatched") {
                await input.effects.reconcile(effect.ref, { kind: "known-not-happened", why: "Host inspectDispatch confirms this operation was not dispatched." });
              }
            }
          }
          for (const pending of await input.pending()) {
            if (pending.origin?.session === session.id && pending.origin.run === run.id) {
              if (input.effects.pendings.hasLiveWaiter(pending.ref)) throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "An active executor still owns this wait.");
              await input.effects.pendings.cancel(pending.ref);
            }
          }
        }
        const checked = (await inspect(session)).runs.find(item => item.ref.id === run.id);
        if (checked && (!checked.canClose || checked.waiting || input.liveSession(session.id))) throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "The run still has unresolved work; it was not closed.");
        await closeInterruptedRun({ store: input.store, session, run, expectedVersion,
          ...(input.inputLimits === undefined ? {} : { inputLimits: input.inputLimits }),
          atMs: (await input.readClock()).wallTimeMs, operations: checked?.operations ?? [], questions: before?.questions ?? [] });
        return inspect(session);
      } finally {
        input.recovering.delete(session.id);
      }
    },
  };
}
