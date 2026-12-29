import type { DeliveryBox } from "../../delivery/core/index.js";
import type { Effect, EffectChain, Pending } from "../../effect-policy/core/index.js";
import { mintRef } from "../../kernel/core/index.js";
import type { BackgroundRegistry } from "./background.js";
import { boardAllows, type BoardAccess } from "./board-access.js";
import { sessionTreeDescendants } from "./session-tree.js";
import type { SubagentRegistry } from "./subagent.js";
import type { NodeAttempt, RunBoard, TaskNode } from "./taskboard.js";
import type { WaitSources } from "./waits.js";

/** Dispatch and observation must agree on which open request belongs to this step. Approvals belong to their effects. */
export function openQuestion(pendings: readonly Pending[]) {
  return pendings.filter(one => one.kind !== "effect-approval").sort((a, b) => b.preparedAtMs - a.preparedAtMs)[0];
}

/** A handover preserves the last attempt, but it no longer belongs to the current holder. */
function stillHeld(step: TaskNode, attempt: NodeAttempt): boolean {
  return step.assignee?.kind === "session" && step.assignee.id === attempt.session.id && step.generation === attempt.generation;
}

function directParent(boards: Pick<RunBoard, "get" | "attemptOf">, run: string) {
  const at = boards.attemptOf({ kind: "run", id: run, revision: 1 });
  if (!at) return;
  const nodes = boards.get(at.board).nodes;
  const child = nodes.find(one => one.id === at.node && one.generation === at.generation);
  const parent = child?.parent && nodes.find(one => one.id === child.parent);
  return parent && parent.assignee?.kind === "session"
    ? { session: parent.assignee.id, generation: parent.generation } : undefined;
}

/** Offering and opening an information request use the same live, distinct recipient. */
export function questionParentOf(boards: RunBoard, run: string, session: string | undefined) {
  const parent = directParent(boards, run);
  return parent?.session === session ? undefined : parent;
}

/** Where the wait registry looks at what it waits on: each owner's own read, nothing copied. */
export function waitSources(background: Pick<BackgroundRegistry, "get" | "peek">, delivery: Pick<DeliveryBox, "factsAt" | "replyTo">,
  boards: Pick<RunBoard, "get" | "attemptOf">, effects: { get: EffectChain["get"]; pendings: Pick<EffectChain["pendings"], "get" | "openOf"> },
  subagentRegistry: Pick<SubagentRegistry, "links" | "linkForSession" | "reportOf" | "settledOf">, parents: ReadonlyMap<string, string>, access: BoardAccess | undefined): WaitSources {
  return {
    // A step on another board: the App's board rule says whether this session may read it.
    readsBoard: (session, board) => boardAllows(access, { session: mintRef("session", session) }, board, "read"),
    // A run's wait reaches its own session, the ones it descends from, and every subagent below it.
    related: (session) => {
      return sessionLineage(subagentRegistry, parents, session, true);
    },
    command: (id) => background.get(id),
    commandOutput: (id, cursor, match, stderrCursor, signal) => background.peek(id, cursor, match, stderrCursor, signal),
    envelope: (id, at) => {
      try {
        const one = delivery.factsAt(mintRef("envelope", id), at);
        return { state: one.state, from: one.from.id, to: one.to.id };
      } catch {
        return undefined;
      }
    },
    replyTo: async (id, at) => {
      const reply = await delivery.replyTo(mintRef("envelope", id), at);
      return reply && { id: reply.ref.id, atMs: reply.sentAtMs };
    },
    holds: (board, node, wait) => {
      try {
        return boards.get(mintRef("task-board", board)).nodes.find((one) => one.id === node)?.wait?.ref.id === wait;
      } catch {
        return false;
      }
    },
    // A step holder's question: an open one of its session, never an approval (that is the decision of its own effect).
    question: (board, node, dispatcher) => {
      let step;
      try { step = boards.get(mintRef("task-board", board)).nodes.find((one) => one.id === node); } catch { return undefined; }
      if (step?.assignee?.kind !== "session") return undefined;
      const asked = openQuestion(effects.pendings.openOf(step.assignee.id));
      if (!asked) return;
      // A manual observation follows the holder. A dispatcher's automatic wait follows the assigned work.
      const attempt = step.attempts.at(-1), run = asked.origin?.run;
      if (dispatcher && attempt && (!stillHeld(step, attempt) || attempt.run?.id !== run)) return;
      const child = dispatcher && run && subagentRegistry.linkForSession(step.assignee.id, run);
      const forPerson = child && child.parentSession.id === dispatcher && child.authority?.board.id === board
        && asked.purpose !== "information" && directParent(boards, child.run.id)?.session === child.session.id;
      return { id: asked.ref.id, revision: 1, askedAtMs: asked.preparedAtMs, ...(forPerson && { forPerson: true }) };
    },
    // A question's state, read from the ledger that owns it. An approval is followed through its effect: "later" settles the
    // approval it answered and links the effect to a new one, so the effect's current approval is the one that says how it
    // stands ("later" is not an answer); settled with the effect denied (deny, or adjust) is an answer that gave nothing.
    pending: (id) => {
      let question;
      try { question = effects.pendings.get(mintRef("pending", id)); } catch { return undefined; }
      if (question === undefined) return undefined;
      const session = question.origin?.session === undefined ? {} : { session: question.origin.session };
      if (question.kind !== "effect-approval" || question.effectRef === undefined) return { kind: question.kind, state: question.state, ...session };
      let effect;
      try { effect = effects.get(question.effectRef); } catch { return undefined; }
      const state = approvalWaitState(effect);
      return state === undefined ? undefined : { kind: question.kind, ...state, ...session };
    },
    node: (board, node, waiter) => {
      try {
        const found = boards.get(mintRef("task-board", board)).nodes.find((one) => one.id === node);
        // A refused attempt can lack a Run and displace the only retained attempt. Use its session,
        // never an older holder. The hand-back event may precede the registry's generation update.
        const attempt = found?.attempts.at(-1);
        const child = attempt && subagentRegistry.linkForSession(attempt.session.id, attempt.run?.id);
        const returned = child && found?.assignee?.kind === "session" && child.parentSession.id === found.assignee.id
          && child.authority?.board.id === board && child.authority.node === node
          && (child.authority.generation === found.generation || attempt?.generation === found.generation - 1);
        // A child may open a descendant. Its exact session and run identify the attempt there, even though
        // authority.node still names the step it was given. A queued dispatch already has an
        // attempt, including when recovery returned its step to the parent before admission.
        const observed = child && attempt?.run && child.authority?.board.id === board && child.parentSession.id === waiter
          && child.unstartedRun !== child.run.id && (returned || (found && stillHeld(found, attempt)));
        // The board may hand back a live cancellation before the registry settles.
        // Conversely recovery may know the outcome only from the exact child's report.
        const queued = returned && child.queued;
        // An aborted recovery can leave only a refused attempt with no run.
        const withdrawn = returned && !queued && (child.unstartedRun === child.run.id || (attempt?.run?.id === child.run.id
          && (attempt.reason?.code === "RUN_CANCELLED" || subagentRegistry.reportOf(child.ref)?.state === "cancelled")));
        // A child may finish its step before its final reply. Only a live attempt in
        // this exact step delays the dispatcher's implicit wait for that reply.
        const finishedStep = child && (found?.state === "succeeded" || found?.state === "failed")
          && attempt?.run?.id === child.run.id && child.authority?.board.id === board && child.authority.node === node
          && child.authority.generation === found.generation;
        // Back with the dispatcher without a word on the step: the run's own report says whether it went well.
        // A step it reported as blocked did not, however its run ended.
        const back = returned && found.state !== "blocked" && !queued && !withdrawn && attempt?.run?.id === child.run.id;
        const report = finishedStep || back ? subagentRegistry.reportOf(child.ref) : undefined;
        const reporting = (finishedStep || back) && !report && !!subagentRegistry.settledOf(child.ref);
        return found === undefined ? undefined : { state: found.state, ...(queued && { queued: true as const }),
          ...(observed && { attempt: attempt.id }),
          ...(reporting && { reportingTo: child.parentSession.id }), ...(back && report?.state === "completed" && { answered: true as const }),
          ...((withdrawn || report?.state === "cancelled") && { withdrawn: true as const }), ...(found.endedAtMs === undefined ? {} : { endedAtMs: found.endedAtMs }),
          ...(found.assignee?.kind === "session" ? { holder: found.assignee.id } : {}) };
      } catch {
        return undefined;
      }
    },
  };
}

/**
 * How an approval stands for a wait on it, read from its effect: the effect's current approval (a "later" replaced the one it
 * answered, so that one is not the answer), and `denied` when it settled with the effect denied (deny, or adjust). An effect,
 * or a current approval, that cannot be read is neither answered nor unanswered: `undefined` (unknown, said so), never the
 * original approval.
 */
export function approvalWaitState(effect: Pick<Effect, "state" | "pending"> | undefined): { readonly state: Pending["state"]; readonly denied?: true } | undefined {
  const current = effect?.pending;
  if (effect === undefined || current === undefined) return undefined;
  return { state: current.state, ...(current.state === "settled" && effect.state === "denied" ? { denied: true as const } : {}) };
}

/** The current run can see its ancestors and descendants. Siblings are outside the lineage. */
export function sessionLineage(registry: Pick<SubagentRegistry, "links" | "linkForSession">, parents: ReadonlyMap<string, string>,
  sessionId: string, descendants = false): Set<string> {
  const seen = descendants ? sessionTreeDescendants(sessionId, registry.links()) : new Set([sessionId]);
  for (let id = sessionId; ;) {
    const parent = registry.linkForSession(id)?.parentSession.id ?? parents.get(id);
    if (!parent || seen.has(parent)) break;
    seen.add(parent);
    id = parent;
  }
  return seen;
}
