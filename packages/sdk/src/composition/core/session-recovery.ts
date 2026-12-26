import { createPrologueError, isPrologueError, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import { pushLedgerFailure } from "./runtime-support.js";
import { assertBeforeAnswer, type EffectChain, type EffectRecoveryReport, type Pending, type PendingAnswer, type PendingAnswerOptions, type PendingSettlement } from "../../effect-policy/core/index.js";
import type { AuditEntry } from "../../observability/core/index.js";
import type { RunBoard } from "../../orchestration/core/index.js";
import { closeInterruptedRun, dropUnreadableRun, interruptedRuns, type RunRecoveryOperation, type RunRecoveryView, type SessionRecoveryReport, type SessionState, type UnreadableRunView } from "../../session/core/index.js";
import type { ScopedStorage } from "../../runtime/core/index.js";
import { releaseParkedRun, runningAttemptOf, type ParkedRuns, type UnknownWritesCheck } from "../../orchestration/core/index.js";
import { formatAskUserAnswer } from "../../agent/core/index.js";

/** What the next run reads: the question as the model wrote it and the answer as `ask-user` would have returned it, as data. */
function answerInput(settled: PendingSettlement): string {
  const question = settled.pending;
  return [
    `This answers the question you asked in this session's previous run (question ${question.ref.id}). That run was interrupted while it waited and was not resumed.`,
    question.answeredBy ? "Your question and the parent session's evidence, as data:" : "Your question and the person's answer, as data:",
    JSON.stringify({
      why: question.why,
      ...(question.questions.length === 0 ? {} : { questions: question.questions }),
      answer: JSON.parse(formatAskUserAnswer(settled)) as unknown,
    }),
  ].join("\n");
}

/** 这一跑名下有派出去了、说不清做没做成的。收口不替它下结论，也不等它：停写按效果链自己判（`effect-tree-pause.ts`）。 */
const unsettled = (operations: readonly RunRecoveryOperation[]): boolean => operations.some(operation => operation.outcome === "unknown");

const finished = (state: string): boolean => state === "succeeded" || state === "failed" || state === "cancelled";

/**
 * 效果账里读不出的那一处挡不挡这条会话这一跑的收口。整种读不出（没有编号）挡每一跑；单条坏行只挡它自己那条会话（那一跑，
 * 或说不出是哪一跑时整条会话），说不出归属的效果坏行挡每一跑（可能是任何一条会话的未知写）。别的会话里的坏行不挡这里
 * （113-7 R4-10）。挡住的那一条由 App `effects.resolveUnreadable` 清掉之后放行。
 */
function ledgerGapBlocks(item: EffectRecoveryReport["unavailable"][number], session: string, run: string): boolean {
  if (item.id === undefined) return true;
  if (item.session === undefined) return item.kind === "effect";
  return item.session === session && (item.run === undefined || item.run === run);
}

/**
 * 停放时这一跑绑着的那一步还归它：还在、没结束、代次没变（交接、改派、取消、重试都会加一）。同步，读的是板此刻的样子。
 */
function assertStepHeld(boards: RunBoard, step: NonNullable<RunRecoveryView["parked"]>["step"]): void {
  if (step === undefined) return;
  const node = boards.refs().some(ref => ref.id === step.board.id)
    ? boards.get(step.board).nodes.find(one => one.id === step.node) : undefined;
  if (node === undefined || finished(node.state)) {
    throw createPrologueError("TASKBOARD_CONFLICT", "The step this run held is gone or has ended; the answer was not taken.");
  }
  if (node.generation !== step.generation) {
    throw createPrologueError("TASKBOARD_STALE_GENERATION", "The step this run held has changed hands; the answer was not taken.");
  }
}

/** The original Session lock covers both recovery writes and publication of confirmed child reports. */
async function exclusiveRecovery<T>(input: { recovering: Set<string>; liveSession(id: string): boolean; refreshClosedRuns(session: ExactRef<"session">): Promise<void> }, session: ExactRef<"session">, work: () => Promise<T>): Promise<T> {
  if (input.recovering.has(session.id) || input.liveSession(session.id)) throw createPrologueError("SESSION_RECOVERY_BUSY", "This session is busy (being recovered, or a run is executing); nothing was changed. Try again shortly.");
  input.recovering.add(session.id);
  try { const result = await work(); await input.refreshClosedRuns(session); return result; }
  finally { input.recovering.delete(session.id); }
}

/** Connect owners; never create a second Run or Effect ledger. */
export function sessionRecovery(input: {
  readonly store: ScopedStorage;
  readonly effects: EffectChain;
  readonly assertReady: () => void;
  readonly liveSession: (id: string) => boolean;
  /** 这条会话现在的状态；没有这条会话是 `undefined`。回答停放的题时现查。 */
  readonly sessionState: (session: ExactRef<"session">) => Promise<SessionState | undefined>;
  readonly captureSession: (session: ExactRef<"session">) => () => boolean;
  readonly readClock: () => Promise<ClockReading>;
  readonly recovering: Set<string>;
  /** Publish confirmed terminal child reports while the original Session recovery lock is held. */
  readonly refreshClosedRuns: (session: ExactRef<"session">) => Promise<void>;
  /** 停放的跑（`run-parking.ts`）：交出或关掉后从这里去掉。 */
  readonly parked: ParkedRuns;
  /** 停放的跑绑着步骤时：回答前核这一步还归它，交出时收掉那次尝试。 */
  readonly boards: RunBoard;
  /** 停放的跑不再等题时，它那一步按此刻子树里有没有结果未知的写收（`releaseParkedRun`）。 */
  readonly unknownWrites: UnknownWritesCheck;
  readonly ledgerFailures: AuditEntry[];
  /** 收口时已存的过程块读到断口：和事件账落不下去同一个出口报（只有起止号）。 */
  readonly onLedgerFailure?: (run: ExactRef<"run">, error: unknown) => void;
  /** 收口那一笔里没读到的补充进会话排队，按同一份上限。 */
  readonly inputLimits?: { readonly maxQueued: number; readonly maxRecords: number };
}) {
  /**
   * 查看一次，连同查看时读到的效果账与等待一起交回：收口那一步拿它们接着用，不再各读一遍（113-7 `OM-C18`）。
   */
  const inspectOnce = async (session: ExactRef<"session">): Promise<{
    readonly handovers: ReadonlyMap<string, PendingSettlement>;
    readonly report: SessionRecoveryReport; readonly ledger: EffectRecoveryReport; readonly pending: readonly Pending[];
  }> => {
    input.assertReady();
    const current = input.captureSession(session);
    const { runs, unreadable } = await interruptedRuns(input.store, session);
    const pending = await input.effects.pendings.restore(await input.readClock(), session.id);
    const ledger = await input.effects.readRecovery({ session: session.id });
    const live = input.liveSession(session.id);
    // 这一跑名下挡着收口的：读不全的账、还活着的执行者、结果未知的那几笔。读得出与读不出的 Run 记录同一套。
    const inspectRun = async (runId: string) => {
      const waits = pending.filter(item => item.origin?.session === session.id && item.origin.run === runId);
      const blockers = ledger.unavailable.filter(item => ledgerGapBlocks(item, session.id, runId)).map(item => `${item.kind}: ${item.why}`);
      if (live || waits.some(item => input.effects.pendings.hasLiveWaiter(item.ref))) blockers.push("This session still has an active executor; stop it through its live controls.");
      const operations: RunRecoveryOperation[] = [];
      for (const effect of ledger.effects.filter(item => item.proposal.origin?.session === session.id && item.proposal.origin.run === runId)) {
        const receipt = await input.effects.inspectDispatch(effect.ref);
        const outcome = effect.state === "completed" ? "completed"
          : receipt.state === "dispatched" && receipt.ok !== undefined ? receipt.ok ? "completed" : "failed"
          : receipt.state === "not-dispatched" ? "not-dispatched" : "unknown";
        operations.push({ effect_id: effect.ref.id, kind: effect.proposal.kind, summary: effect.proposal.summary, outcome });
      }
      return { waits, blockers, operations };
    };
    const handovers = new Map<string, PendingSettlement>();
    const views = await Promise.all(runs.map(async (run): Promise<RunRecoveryView> => {
      const { waits, blockers, operations } = await inspectRun(run.ref.id);
      const gap = ledger.unavailable.some(item => item.kind === "pending" && ledgerGapBlocks(item, session.id, run.ref.id));
      let asked: readonly Pending[] = [];
      if (!gap) {
        try {
          asked = (await input.effects.pendings.readByOrigin({ session: session.id, run: run.ref.id }))
            .filter(item => item.kind === "text" || item.kind === "questionnaire");
        } catch {
          blockers.push("The original questions could not be read. Inspect recovery before closing this Run.");
        }
      }
      // The parked question, once answered, stays listed until it is handed over, marked answered.
      const questions = asked.filter(item => item.state !== "settled" || item.ref.id === run.parked?.pending.id).map(item => ({
        ref: item.ref, kind: item.kind, prompt: item.why, ...(item.state === "settled" ? { answered: true as const } : {}) }));
      const original = asked.find(item => item.ref.id === run.parked?.pending.id && item.ref.revision === run.parked.pending.revision);
      if (run.parked && !original && !gap) blockers.push("The original question is missing or belongs to a different Run. No answer was handed over.");
      if (original?.state === "settled") {
        const reply = await input.effects.pendings.readSettlement(original.ref).catch(() => undefined);
        if (reply && !reply.unavailable && reply.pending.state === "settled" && reply.pending.kind === original.kind &&
            reply.pending.origin?.session === session.id && reply.pending.origin.run === run.ref.id) {
          handovers.set(run.ref.id, reply);
        } else {
          blockers.push("The original answer cannot be recovered. The Run must stay open.");
        }
      }
      const parkedOpen = original?.state === "open";
      return { ...run, live, operations, questions, waiting: waits.length, blockers,
        canClose: blockers.length === 0, canAnswer: parkedOpen && blockers.length === 0 && !unsettled(operations) };
    }));
    const unreadableViews = await Promise.all(unreadable.map(async (run): Promise<UnreadableRunView> => {
      const { blockers, operations } = await inspectRun(run.ref.id);
      // This record is dropped, not closed: nothing would be left to tell the next run of the operation.
      for (const { effect_id } of operations.filter(one => one.outcome === "unknown")) blockers.push(`Operation ${effect_id} still has an unknown outcome; it must not be replayed.`);
      return { ...run, blockers, canClose: blockers.length === 0 };
    }));
    if (await input.sessionState(session) !== "active" || !current()) {
      throw createPrologueError("SESSION_NOT_ACTIVE", "This Session changed while recovery was being inspected.");
    }
    return { handovers, report: { session, runs: views, ...(unreadableViews.length === 0 ? {} : { unreadable: unreadableViews }) }, ledger, pending };
  };
  const report = async (session: ExactRef<"session">): Promise<SessionRecoveryReport> => (await inspectOnce(session)).report;

  /**
   * 第 2 步，也是补做：已回答的停放题交给下一跑。这一跑在同一笔里收场（`RUN_INTERRUPTED`，题记成已回答），答案以题号为键进
   * 会话排队，所以同一道题做几次都只有一条。然后收掉它绑着的那次尝试；App 的下一跑照常在那一步上开新的尝试。
   */
  const deliver = async (session: ExactRef<"session">, view: RunRecoveryView, settled: PendingSettlement): Promise<void> => {
    // Use the question and answer from one observation. Never join two reads by id alone.
    const question = settled.pending;
    if (view.parked?.pending.id !== question.ref.id || view.parked.pending.revision !== question.ref.revision ||
        question.origin?.session !== session.id || question.origin.run !== view.ref.id ||
        (question.kind !== "text" && question.kind !== "questionnaire") || question.state !== "settled" || settled.unavailable) {
      throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "The original question and answer do not match this Run.");
    }
    const atMs = (await input.readClock()).wallTimeMs;
    await closeInterruptedRun({ store: input.store, session, run: view.ref, expectedVersion: view.version,
      onGap: (error) => input.onLedgerFailure?.(view.ref, error),
      ...(input.inputLimits === undefined ? {} : { inputLimits: input.inputLimits }),
      atMs, operations: view.operations, questions: view.questions,
      answered: { pending: question.ref.id, text: answerInput(settled), source: question.answeredBy ? "peer" : "person" } });
    if (unsettled(view.operations)) {
      // The answer is handed over all the same. The step is not free for anyone to take up: it ends as a cut-off run's does.
      await releaseParkedRun({ boards: input.boards, parked: input.parked, atMs, unknownWrites: input.unknownWrites }, view.ref);
      return;
    }
    const held = runningAttemptOf(input.boards, view.ref);
    if (held !== undefined) await input.boards.settleAttempt({ ref: held.ref, nodeId: held.node.id, attemptId: held.attempt.id, state: "settled", atMs });
    input.parked.byRun.delete(view.ref.id);
  };

  /**
   * 这条会话里的停放跑，按题此刻的样子收尾：已回答、还没交出的交出去；题过期或被取消的，板上按崩溃那样收账、不再挡着
   * （`releaseParkedRun`）。查看（重开时宿主也查看一次）、回答时都走这里；题还开着的不动。
   */
  const repair = async (session: ExactRef<"session">): Promise<SessionRecoveryReport | undefined> => {
    const { report: snapshot, handovers } = await inspectOnce(session);
    if (!snapshot.runs.some(view => view.parked !== undefined)) return snapshot;
    const now = await input.readClock();
    for (const view of snapshot.runs) {
      if (view.parked === undefined || view.blockers.length > 0 || unsettled(view.operations) || view.canAnswer) continue;
      const settled = handovers.get(view.ref.id);
      if (!settled) {
        await releaseParkedRun({ boards: input.boards, parked: input.parked, atMs: now.wallTimeMs, unknownWrites: input.unknownWrites }, view.ref);
        continue;
      }
      try {
        await deliver(session, view, settled);
      } catch (error) {
        pushLedgerFailure(input.ledgerFailures, { kind: "run-park-delivery-failed",
          detail: `run ${view.ref.id}: its answered question was not handed over yet; the next inspect, answer or restart tries again`,
          ...(isPrologueError(error) ? { code: error.code } : {}) });
      }
    }
  };

  /**
   * 收口前把这一跑名下还在等的收掉：没批的效果取消，Host 核得清的未知按回执收，还开着的等待取消。查看时读到的那份账接着用
   * （`OM-C18`）；读不全的账已经在 `canClose` 里挡过（同一份账，见 `ledgerGapBlocks`）。改了什么就回 `true`。
   */
  const settleRunWaits = async (session: ExactRef<"session">, run: ExactRef<"run">,
    first: { readonly ledger: EffectRecoveryReport; readonly pending: readonly Pending[] }): Promise<boolean> => {
    let changed = false;
    for (const effect of first.ledger.effects.filter(item => item.proposal.origin?.session === session.id && item.proposal.origin.run === run.id)) {
      if (["prepared", "awaiting-approval", "authorized"].includes(effect.state)) {
        await input.effects.cancel(effect.ref);
        changed = true;
      }
      if (effect.state === "reconcile-required") {
        const receipt = await input.effects.inspectDispatch(effect.ref);
        if (receipt.state === "dispatched" && receipt.receiptId && receipt.ok !== undefined) {
          await input.effects.reconcile(effect.ref, { kind: "host-receipt", receiptId: receipt.receiptId });
          changed = true;
        } else if (receipt.state === "not-dispatched") {
          await input.effects.reconcile(effect.ref, { kind: "known-not-happened", why: "Host inspectDispatch confirms this operation was not dispatched." });
          changed = true;
        }
      }
    }
    for (const pending of first.pending) {
      // 上面取消一笔待批的效果时，它那道审批已经跟着结束了：查看时读到的那份等待只用来找，结没结束看此刻的。
      const now = input.effects.pendings.get(pending.ref)?.state;
      if (now !== undefined && now !== "open") continue;
      if (pending.origin?.session === session.id && pending.origin.run === run.id) {
        if (input.effects.pendings.hasLiveWaiter(pending.ref)) throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "An active executor still owns this wait.");
        await input.effects.pendings.cancel(pending.ref);
        changed = true;
      }
    }
    return changed;
  };

  const busy = (session: ExactRef<"session">): boolean => input.recovering.has(session.id) || input.liveSession(session.id);
  const exclusive = <T>(session: ExactRef<"session">, work: () => Promise<T>) => exclusiveRecovery(input, session, work);

  return {
    async inspect(session: ExactRef<"session">): Promise<SessionRecoveryReport> {
      input.assertReady();
      if (busy(session)) return report(session);
      const current = input.captureSession(session);
      const snapshot = await exclusive(session, () => repair(session));
      return snapshot && current() && !busy(session) ? snapshot : report(session);
    },
    async close(session: ExactRef<"session">, run: ExactRef<"run">, expectedVersion: number): Promise<SessionRecoveryReport> {
      input.assertReady();
      session = { ...session };
      run = { ...run };
      // 版本 `0` 只给读不出、没有版本的那一条（`unreadable` 里报的就是 0）。
      if (run.kind !== "run" || run.revision !== 1 || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
        throw createPrologueError("RUN_NOT_REPLAYABLE", "An exact run reference and inspected version are required.");
      }
      return exclusive(session, async () => {
        const first = await inspectOnce(session);
        const broken = first.report.unreadable?.find(item => item.ref.id === run.id);
        if (broken !== undefined) {
          // 读不出的那一条：名下还在等的先收掉（同下面），没有拦截就墓碑掉。
          if (!broken.canClose || broken.version !== expectedVersion) throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "Recovery is blocked or its inspection is stale; inspect the run again.");
          await settleRunWaits(session, run, first);
          await dropUnreadableRun({ store: input.store, session, run, expectedVersion });
          return report(session);
        }
        const before = first.report.runs.find(item => item.ref.id === run.id);
        // A missing record can still own progress blocks after an interrupted cleanup.
        if (expectedVersion === 0 && before) {
          throw createPrologueError("RUN_NOT_REPLAYABLE", "An exact run reference and inspected version are required.");
        }
        if (before && (!before.canClose || before.version !== expectedVersion)) throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "Recovery is blocked or its inspection is stale; inspect the run again.");
        if (before?.parked !== undefined) {
          // An answered parked question is handed over, not dropped: closing such a run is its repair.
          const settled = first.handovers.get(run.id);
          if (settled) {
            await deliver(session, before, settled);
            return report(session);
          }
        }
        // 查看时读到的那份账接着用；只有这里真改了什么（取消、收口），才再查看一次。
        const changed = before ? await settleRunWaits(session, run, first) : false;
        const checked = changed ? (await report(session)).runs.find(item => item.ref.id === run.id) : before;
        if (checked && (!checked.canClose || checked.waiting || input.liveSession(session.id))) throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "The run still has unresolved work; it was not closed.");
        await closeInterruptedRun({ store: input.store, session, run, expectedVersion,
          onGap: (error) => input.onLedgerFailure?.(run, error),
          ...(input.inputLimits === undefined ? {} : { inputLimits: input.inputLimits }),
          atMs: (await input.readClock()).wallTimeMs, operations: checked?.operations ?? [], questions: before?.questions ?? [] });
        // Closed without its answer, a parked run ends as a crash orphan does: the step it held waits for a person.
        if (before?.parked !== undefined) await releaseParkedRun({ boards: input.boards, parked: input.parked, atMs: (await input.readClock()).wallTimeMs, unknownWrites: input.unknownWrites }, run);
        return report(session);
      });
    },
    /**
     * 回答停放在一道题上的那一跑，答案交给下一跑（只排队，不替 App 开跑）。身份与授权都按这一刻的事实判断：会话还在且是
     * 活的，题是这一跑问的、还开着，这一跑停放在它上面、版本没变、没有拦截。最后两项在等待账的临界区里、结算这道题那一笔的
     * 正前方同步核：停放时绑着的那一步还在、代次没变，然后是 App 的 `assertBeforeAnswer`。任何一项不过，什么都不写。过了，
     * 先在等待账里结算这道题，再一笔交出；两步之间崩了，补做从存着的答案接着做完。
     */
    async answerInterrupted(
      session: ExactRef<"session">,
      run: ExactRef<"run">,
      expectedVersion: number,
      pendingRef: ExactRef<"pending">,
      answer: PendingAnswer,
      options?: PendingAnswerOptions,
    ): Promise<SessionRecoveryReport> {
      input.assertReady();
      if (session.kind !== "session" || run.kind !== "run" || run.revision !== 1 || pendingRef.kind !== "pending"
        || pendingRef.revision !== 1 || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
        throw createPrologueError("RUN_NOT_REPLAYABLE", "An exact run reference, its inspected version and the exact question are required.");
      }
      return exclusive(session, async () => {
        if (await input.sessionState(session) !== "active") {
          throw createPrologueError("SESSION_NOT_ACTIVE", "This session is not active; its question cannot be answered.");
        }
        const known = await input.effects.pendings.readSettlement(pendingRef);
        if (known === undefined || known.pending.origin?.session !== session.id || known.pending.origin.run !== run.id) {
          throw createPrologueError("RUN_NOT_REPLAYABLE", "That question was not asked by this run.");
        }
        if (known.pending.state === "settled") {
          // Answered already, by an earlier call that may not have handed it over yet: finish that, then refuse this one.
          await repair(session);
          throw createPrologueError("PENDING_ALREADY_SETTLED", "This question was already answered; this answer changed nothing.");
        }
        if (known.pending.state === "expired") throw createPrologueError("PENDING_EXPIRED", "This question expired before it was answered.");
        if (known.pending.state !== "open") throw createPrologueError("PENDING_ALREADY_SETTLED", "This question has ended; it cannot be answered.");
        const view = (await report(session)).runs.find(item => item.ref.id === run.id);
        if (view?.parked?.pending.id !== pendingRef.id) throw createPrologueError("RUN_NOT_REPLAYABLE", "This run is not parked on that question.");
        if (view.version !== expectedVersion) throw createPrologueError("SESSION_HISTORY_UNAVAILABLE", "The run changed after inspection; inspect it again.");
        if (!view.canAnswer) throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "This run has unresolved work; answering it is blocked until that is reconciled.");
        const parked = view.parked;
        const outcome = await input.effects.pendings.answer(pendingRef, answer, await input.readClock(), {
          assertBeforeAnswer: () => {
            assertStepHeld(input.boards, parked.step);
            assertBeforeAnswer(options);
          },
        });
        try {
          await deliver(session, view, {
            pending: outcome.pending, authorized: false,
            ...(outcome.value === undefined ? {} : { value: outcome.value }),
            ...(outcome.picked === undefined ? {} : { picked: outcome.picked }),
          });
        } catch (error) {
          // The answer is taken (step 1 is on disk); handing it over is finished by the next inspect, answer or restart.
          pushLedgerFailure(input.ledgerFailures, { kind: "run-park-delivery-failed",
            detail: `run ${run.id}: the answer was taken but not handed over yet; the next inspect, answer or restart tries again`,
            ...(isPrologueError(error) ? { code: error.code } : {}) });
        }
        return report(session);
      });
    },
  };
}
