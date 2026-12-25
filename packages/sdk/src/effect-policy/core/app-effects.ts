import { createPrologueError, validateExactRef, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import { fromStoredProposal, type Effect, type EffectChain, type EffectProposal } from "./chain.js";
import { assertSynchronousPreparation } from "./effect-persistence.js";
import type { PendingAnswer, PendingAnswerOptions, PendingLedger, PendingOutcome } from "./pending.js";
import { parseProposal } from "./stored-policy.js";

/** A trusted App declares its action. Run provenance and elevated grants belong to the engine. */
export type AppEffectProposal = Pick<EffectProposal,
  "kind" | "subject" | "summary" | "inputFingerprint" | "reviewRef" | "approvalTtlMs">;

export interface AppEffects extends Pick<EffectChain, "get" | "find" | "openEffects" | "cancel" | "inspectDispatch" |
  "reconcile" | "dispatch" | "remember" | "remembered" | "forget" | "readRecovery"> {
  readonly pendings: Pick<PendingLedger, "get" | "read" | "readByOrigin" | "openOf" | "subscribe" | "hasLiveWaiter">;
  submit(proposal: AppEffectProposal, options?: { readonly restrict?: "ask" | "deny"; readonly assertCurrent?: () => void }): Promise<Effect>;
  answer(ref: ExactRef<"pending">, answer: PendingAnswer, options?: PendingAnswerOptions): Promise<PendingOutcome>;
  unreadableRecords(): readonly import("./chain.js").UnreadableRecord[];
  resolveUnreadable(ref: ExactRef<"effect"> | ExactRef<"pending">, proof?: Parameters<EffectChain["reconcile"]>[1]): Promise<void>;
  waitForDecision(ref: ExactRef<"effect">, signal?: AbortSignal): Promise<Effect>;
  /**
   * A change whose outcome was not known has one now (`completed` or `failed`): from a proof given to `reconcile`, or from the
   * runner that learned late how it ended. What asked the person to check it can go.
   */
  subscribeSettled(listener: (effect: Effect) => void): () => void;
}

function operation(ref: ExactRef<"effect">): ExactRef<"effect"> {
  const exact = validateExactRef(ref, "effect");
  if (exact.revision !== 1) throw createPrologueError("EFFECT_NOT_AUTHORIZED", "Use the original effect reference.");
  return exact;
}

function submitted(input: AppEffectProposal): EffectProposal {
  const proposal = parseProposal(input);
  if (!proposal || !proposal.inputFingerprint.trim() || !proposal.summary.trim() || proposal.origin !== undefined
    || (proposal.subject.what === "command" && proposal.subject.afterWrite !== undefined)
    || proposal.escalation !== undefined || proposal.grants !== undefined) {
    throw createPrologueError("EFFECT_NOT_AUTHORIZED", "Submit a named App action without engine provenance or sandbox grants.");
  }
  return { ...fromStoredProposal(proposal), executor: "app" };
}

/** One ledger. A caller sees only its public operations, even when it retains the handle past shutdown. */
export function appEffects(chain: EffectChain, clock: () => Promise<ClockReading>, ready: () => void, subscribeSettled: AppEffects["subscribeSettled"]): AppEffects {
  const pending = chain.pendings;
  const now = async () => { ready(); const reading = await clock(); ready(); return reading; };
  const face: AppEffects = {
    get: ref => ref.kind === "effect" && ref.revision === 1 ? chain.get(ref) : undefined, find: chain.find, openEffects: chain.openEffects, remembered: chain.remembered,
    subscribeSettled,
    readRecovery: chain.readRecovery, async inspectDispatch(ref) { return chain.inspectDispatch(operation(ref)); },
    pendings: Object.freeze({
      get: (ref: ExactRef<"pending">) => ref.kind === "pending" && ref.revision === 1 ? pending.get(ref) : undefined,
      read: pending.read, readByOrigin: pending.readByOrigin, openOf: pending.openOf,
      hasLiveWaiter: (ref: ExactRef<"pending">) => ref.kind === "pending" && ref.revision === 1 && pending.hasLiveWaiter(ref),
      subscribe: pending.subscribe,
    }),
    async submit(request, { restrict, assertCurrent } = {}) {
      const proposal = submitted(request);
      if (restrict !== undefined && restrict !== "ask" && restrict !== "deny") {
        throw createPrologueError("EFFECT_NOT_AUTHORIZED", "The App may only tighten the effect decision.");
      }
      return chain.prepare(proposal, await now(), restrict, () => { ready(); assertSynchronousPreparation(assertCurrent); });
    },
    async answer(ref, answer, { assertBeforeAnswer } = {}) {
      const exact = validateExactRef(ref, "pending");
      if (exact.revision !== 1) throw createPrologueError("PENDING_KIND_MISMATCH", "Use the original pending reference.");
      let value: PendingAnswer;
      try { value = structuredClone(answer); }
      catch { throw createPrologueError("PENDING_KIND_MISMATCH", "The answer must be a data value."); }
      return pending.answer(exact, value, await now(), { assertBeforeAnswer: () => { ready(); return assertBeforeAnswer?.(); } });
    },
    unreadableRecords: () => chain.unreadableRecords?.() ?? [],
    async resolveUnreadable(ref, proof) {
      ready();
      const exact = ref.kind === "effect" ? operation(ref) : validateExactRef(ref, "pending");
      if (exact.revision !== 1 || !chain.clearUnreadable) {
        throw createPrologueError("STORAGE_CONFLICT", "Use the original unreadable record.");
      }
      return chain.clearUnreadable(exact, proof);
    },
    async waitForDecision(ref, signal) {
      const exact = operation(ref), at = await now();
      ready();
      return chain.whenSettled(exact, at, signal);
    },
    async dispatch(ref, { run, recheck, timeoutMs }) {
      ready();
      const exact = operation(ref);
      if (chain.get(exact)?.proposal.executor !== "app" || typeof recheck !== "function" || typeof run !== "function") {
        throw createPrologueError("EFFECT_NOT_AUTHORIZED", "Only a submitted App action with a current execution check may be dispatched here.");
      }
      return chain.dispatch(exact, {
        recheck: async effect => { const current = await recheck(effect); ready(); return current === true; },
        run: (effect, late) => { ready(); return run(effect, late); },
        ...(timeoutMs !== undefined && { timeoutMs }),
      });
    },
    async cancel(ref) { ready(); return chain.cancel(operation(ref)); },
    async reconcile(ref, proof) { ready(); return chain.reconcile(operation(ref), proof); },
    remember(rule, options) { ready(); chain.remember(rule, options); },
    forget(match) { ready(); return chain.forget(match); },
  };
  return Object.freeze(face);
}
