import {
  createPrologueError,
  mintRef,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";
import type { Effect, Held } from './chain.js';
import type { PolicyDecision } from "./rules.js";
import {
  answerHeldPending,
  cancelHeldPending,
  expireHeldIfDue,
  viewPending,
  type HeldPending
} from "./pending-state.js";
import {
  assertBeforeAnswer,
  createPendingBook,
  type Pending,
  type PendingAnswer,
  type PendingAnswerOptions,
  type PendingOutcome
} from "./pending.js";
import { RememberedRules } from "./remembered-rules.js";
import type { QuestionnaireLimits } from "./questionnaire.js";
interface PendingEffectPort {
  readonly held: Map<string, Held>; readonly book: ReturnType<typeof createPendingBook>;
  persist(batch: { readonly effects?: readonly { readonly id: string; readonly entry: Held }[]; readonly pendings?: readonly { readonly id: string; readonly held: HeldPending }[] }): Promise<void>;
  load(ref: ExactRef<'effect'>): { id: string; entry: Held };
  view(id: string, entry: Held): Effect;
  wake(id: string, effect: Effect): void;
  rejectIfReviewUnavailable(entry: Held): Promise<void>;
  readonly remembered: Pick<RememberedRules, 'applyRemember'>;
  /** 这一笔用的是 App 的哪条授权（「允许并记住」交给 App 记下后交回的编号）。 */
  noteGrant(id: string, grantId: string): Promise<void>;
}
/** Linked pending/effect transitions commit atomically through the chain's sole persistence port. */
export class PendingEffects {
  constructor(
    private readonly port: PendingEffectPort,
    private readonly newId: () => string,
    private readonly questionnaireLimits?: QuestionnaireLimits,
  ) { }
  linkedEffect = (pending: HeldPending): { id: string; entry: Held } | undefined => {
    const { held } = this.port;
    const effectId = pending.effectRef?.id;
    if (effectId === undefined) {
      return undefined;
    }
    const entry = held.get(effectId);
    if (entry === undefined) {
      return undefined;
    }
    return { id: effectId, entry };
  };
  answerOne = async (
    ref: ExactRef<"pending">,
    answer: PendingAnswer,
    now: ClockReading,
    options?: PendingAnswerOptions,
  ): Promise<PendingOutcome> => {
    const { held, book, persist, view, wake, rejectIfReviewUnavailable, remembered, noteGrant } = this.port;
    const entry = book.peek(ref.id);
    if (entry === undefined) {
      throw createPrologueError("PENDING_ALREADY_SETTLED", "There is no such pending.");
    }
    const due = expireHeldIfDue(entry, now);
    if (due.state === "expired" && entry.state === "open") {
      await this.expireLinked(now);
      throw createPrologueError("PENDING_EXPIRED", "This pending is expired; answering it changes nothing.");
    }
    const answered = answerHeldPending(entry, answer, now, this.newId, this.questionnaireLimits);
    const linked = entry.kind === "effect-approval" ? this.linkedEffect(entry) : undefined;
    if (entry.kind === "effect-approval") {
      if (linked === undefined || linked.entry.pendingRef?.id !== ref.id) {
        throw createPrologueError(
          "PENDING_KIND_MISMATCH",
          "This approval is not the unique pending currently linked to its effect.",
        );
      }
      if (linked.entry.state !== "awaiting-approval") {
        throw createPrologueError(
          "EFFECT_NOT_AUTHORIZED",
          `This effect is ${linked.entry.state}; it is not waiting on a person.`,
        );
      }
      if (answered.outcome.authorized) {
        await rejectIfReviewUnavailable(linked.entry);
      }
    }

    const nextEffect: Held | undefined =
      linked === undefined
        ? undefined
        : {
          ...linked.entry,
          state: answered.outcome.authorized
            ? "authorized"
            : answered.reopened !== undefined
              ? "awaiting-approval"
              : "denied",
          pendingRef:
            answered.reopened === undefined
              ? linked.entry.pendingRef
              : mintRef("pending", answered.reopened.id),
        };

    const pendings = [{ id: ref.id, held: answered.held }];
    if (answered.reopened !== undefined) {
      pendings.push({ id: answered.reopened.id, held: answered.reopened.held });
    }
    // The last check, in this critical section with no await before the write it guards.
    assertBeforeAnswer(options);
    await persist({
      pendings,
      effects: nextEffect === undefined || linked === undefined ? [] : [{ id: linked.id, entry: nextEffect }],
    });
    book.install(ref.id, answered.held);
    book.notifyCommitted(ref.id);
    if (answered.reopened !== undefined) {
      book.install(answered.reopened.id, answered.reopened.held);
    }
    // 「记住」没记成（说不出是谁、没有稳定根、这类动作没有目标、或记账失败）就只批这一次：审批结果照实说 `once`。
    let lifespan = answered.outcome.lifespan;
    let authorized = answered.outcome.authorized;
    if (linked !== undefined && nextEffect !== undefined) {
      held.set(linked.id, nextEffect);
      if (answered.outcome.authorized) {
        lifespan = await remembered.applyRemember(nextEffect, answered.outcome.remember, now.wallTimeMs, (grantId) => noteGrant(linked.id, grantId));
      }
      const current = held.get(linked.id) ?? nextEffect;
      if (authorized && current.state !== "authorized") {
        authorized = false;
        lifespan = undefined;
      }
      if (answered.reopened === undefined) {
        wake(linked.id, view(linked.id, current));
      }
    }
    const { lifespan: _initialLifespan, ...restOutcome } = answered.outcome;
    return {
      pending: viewPending(ref.id, answered.held),
      ...restOutcome,
      authorized,
      ...(lifespan === undefined ? {} : { lifespan }),
      ...(answered.reopened === undefined
        ? {}
        : { reopened: viewPending(answered.reopened.id, answered.reopened.held) }),
    };
  };
  cancelPendingOne = async (ref: ExactRef<"pending">): Promise<Pending> => {
    const { held, book, persist, view, wake } = this.port;
    const entry = book.peek(ref.id);
    if (entry === undefined) {
      throw createPrologueError("PENDING_ALREADY_SETTLED", "There is no such pending.");
    }
    const next = cancelHeldPending(entry);
    const linked = entry.kind === "effect-approval" ? this.linkedEffect(entry) : undefined;
    const nextEffect =
      linked !== undefined &&
        linked.entry.pendingRef?.id === ref.id &&
        linked.entry.state === "awaiting-approval" &&
        linked.entry.dispatches === 0
        ? { ...linked.entry, state: "cancelled" as const }
        : undefined;
    await persist({
      pendings: [{ id: ref.id, held: next }],
      effects: nextEffect === undefined || linked === undefined ? [] : [{ id: linked.id, entry: nextEffect }],
    });
    book.install(ref.id, next);
    book.notifyCommitted(ref.id);
    if (linked !== undefined && nextEffect !== undefined) {
      held.set(linked.id, nextEffect);
      wake(linked.id, view(linked.id, nextEffect));
    }
    return viewPending(ref.id, next);
  };
  expireLinked = async (now: ClockReading): Promise<readonly Pending[]> => {
    const { held, book, persist, view, wake } = this.port;
    const expired: Pending[] = [];
    const pendings: { id: string; held: HeldPending }[] = [];
    const effects: { id: string; entry: Held }[] = [];
    const wakes: string[] = [];
    for (const id of book.ids()) {
      const entry = book.peek(id);
      if (entry === undefined) {
        continue;
      }
      const next = expireHeldIfDue(entry, now);
      if (entry.state !== "open" || next.state !== "expired") {
        continue;
      }
      pendings.push({ id, held: next });
      expired.push(viewPending(id, next));
      const linked = next.kind === "effect-approval" ? this.linkedEffect(next) : undefined;
      if (
        linked !== undefined &&
        linked.entry.pendingRef?.id === id &&
        linked.entry.state === "awaiting-approval" &&
        linked.entry.dispatches === 0
      ) {
        const denied = { ...linked.entry, state: "denied" as const };
        effects.push({ id: linked.id, entry: denied });
        wakes.push(linked.id);
      }
    }
    if (pendings.length === 0 && effects.length === 0) {
      return expired;
    }
    await persist({ pendings, effects });
    for (const one of pendings) {
      book.install(one.id, one.held);
      book.notifyCommitted(one.id);
    }
    for (const one of effects) {
      held.set(one.id, one.entry);
    }
    for (const id of wakes) {
      const entry = held.get(id);
      if (entry !== undefined) {
        wake(id, view(id, entry));
      }
    }
    return expired;
  };
  /** 复用时此刻规则说拒：未派出的那一笔改成拒，开着的审批一并关。 */
  denyCached = async (id: string, entry: Held, decision: PolicyDecision): Promise<Held> => {
    const { held, book, persist, view, wake } = this.port;
    const open = entry.pendingRef === undefined ? undefined : book.peek(entry.pendingRef.id);
    const pending = open?.state === "open" && entry.pendingRef !== undefined
      ? { id: entry.pendingRef.id, held: cancelHeldPending(open) } : undefined;
    const next: Held = { ...entry, state: "denied", decision };
    await persist({ effects: [{ id, entry: next }], pendings: pending === undefined ? [] : [pending] });
    if (pending !== undefined) {
      book.install(pending.id, pending.held);
      book.notifyCommitted(pending.id);
    }
    held.set(id, next);
    wake(id, view(id, next));
    return next;
  };
  /** 一跑结束：关掉它还开着的等待（有无等待者都关），取消它已批未派的。已派出、结果未知的不动。 */
  endRun = async (run: ExactRef<"run">): Promise<void> => {
    const { held, book, persist, view, wake } = this.port;
    for (const id of book.ids()) {
      const entry = book.peek(id);
      if (entry?.state === "open" && entry.origin?.run === run.id) await this.cancelPendingOne(mintRef("pending", id));
    }
    const ended: { id: string; entry: Held }[] = [];
    for (const [id, entry] of held) {
      if (entry.state === "authorized" && entry.dispatches === 0 && entry.proposal.origin?.run === run.id) {
        ended.push({ id, entry: { ...entry, state: "cancelled" } });
      }
    }
    if (ended.length === 0) return;
    await persist({ effects: ended });
    for (const one of ended) {
      held.set(one.id, one.entry);
      wake(one.id, view(one.id, one.entry));
    }
  };
  cancelEffectOne = async (ref: ExactRef<"effect">): Promise<Effect> => {
    const { held, book, persist, load, view, wake } = this.port;
    const { id, entry } = load(ref);
    if (entry.dispatches > 0 || entry.state === "dispatching") {
      throw createPrologueError(
        "EFFECT_ALREADY_DISPATCHED",
        "This effect was already dispatched; cancelling cannot pretend it did not happen.",
      );
    }
    if (
      entry.state === "completed" ||
      entry.state === "denied" ||
      entry.state === "cancelled" ||
      entry.state === "failed" ||
      entry.state === "reconcile-required"
    ) {
      return view(id, entry);
    }
    let pendingHeld: { id: string; held: HeldPending } | undefined;
    if (entry.pendingRef !== undefined) {
      const pending = book.peek(entry.pendingRef.id);
      if (pending?.state === "open") {
        pendingHeld = { id: entry.pendingRef.id, held: cancelHeldPending(pending) };
      }
    }
    const next: Held = { ...entry, state: "cancelled" };
    await persist({
      effects: [{ id, entry: next }],
      pendings: pendingHeld === undefined ? [] : [pendingHeld],
    });
    if (pendingHeld !== undefined) {
      book.install(pendingHeld.id, pendingHeld.held);
      book.notifyCommitted(pendingHeld.id);
    }
    held.set(id, next);
    const cancelled = view(id, next);
    wake(id, cancelled);
    return cancelled;
  };
}
