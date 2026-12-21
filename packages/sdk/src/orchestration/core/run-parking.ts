/**
 * **等人回答的那一跑活过正常关机**（[切片](../../../../../docs/slices/ask-user-parked-restart.md)）。
 *
 * 关机时，一跑若只在等人回答一道题（`ask-user`），就停放在那道题上：执行者封口，题在盘上仍开着，这一跑的记录多一个
 * 停放标记。之后由 `sessions.answerInterrupted` 回答它，答案交给下一跑。停放期间这条会话不开新的一跑。
 *
 * 这里只做两件事：关机时判定并停放；记着哪些跑停放着，挡住新的一跑。回答与补做在 `session-recovery.ts`。
 */

import { createPrologueError, isPrologueError, mintRef, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import type { AuditEntry } from "../../observability/core/index.js";
import type { EffectChain } from "../../effect-policy/core/index.js";
import { sessionTreeDescendants, type SessionTreeEdgeSource } from "./session-tree.js";
import type { BackgroundRegistry } from "./background.js";
import type { SubagentRegistry } from "./subagent.js";
import type { RunBoard } from "./taskboard.js";
import type { ScopedStorage } from "../../runtime/core/index.js";
import { parkRunRecord, type Run } from "../../session/core/index.js";
import { closeInterruptedAttempt, unknownWritesCheck, type UnknownWritesCheck } from "./attempt-recovery.js";

/** 停放着的那几跑：启动时从盘上读出，回答交出或关掉后去掉。一个 Home 只有一个执行进程，所以记在内存里。 */
export interface ParkedRuns {
  /** 启动时读不出哪些跑没结束：不知道哪条会话有停放的跑，就不开新的一跑。 */
  unknown: boolean;
  /** 跑的编号 → 它的会话和停在哪道题上。 */
  readonly byRun: Map<string, { readonly session: string; readonly pending: string }>;
  /** In-process seal lifecycle only. A sealed Run may have failed to persist its parked marker. */
  isSealed(runId: string): boolean;
  onSealed(runId: string, listener: () => void): () => void;
  noteSealed(runId: string): void;
}

export function createParkedRuns(): ParkedRuns {
  const listeners = new Map<string, Set<() => void>>(), sealed = new Set<string>();
  return { unknown: false, byRun: new Map(), isSealed: runId => sealed.has(runId),
    onSealed(runId, listener) {
      let group = listeners.get(runId); if (!group) listeners.set(runId, group = new Set());
      group.add(listener);
      return () => { group.delete(listener); if (!group.size) listeners.delete(runId); };
    },
    noteSealed(runId) { sealed.add(runId); for (const listener of [...listeners.get(runId) ?? []]) listener(); },
  };
}

/** 一跑在板上绑着、还在 `running` 的那次尝试（停放时记下的就是它）。没有就是 `undefined`。 */
export function runningAttemptOf(boards: RunBoard, run: ExactRef<"run">) {
  const at = boards.attemptOf(run);
  if (at === undefined) return undefined;
  const node = boards.get(at.board).nodes.find((one) => one.id === at.node);
  const attempt = node?.attempts.find((one) => one.id === at.attempt && one.state === "running");
  return node === undefined || attempt === undefined ? undefined : { ref: at.board, node, attempt };
}

/**
 * 停放的跑不再等它的题（题过期或被取消，或不带答案关掉）：它绑着的那次尝试按被截断收场（`closeInterruptedAttempt`），
 * 不再挡这条会话。停放的跑自己没有在飞的写（停放的前提，见 `parkWaitingRuns`），一道没人答的题也不改外界；但停放之后它
 * 会话子树里别的会话（模型建出的会话、早先收场的孩子）可能还留着结果未知的写，所以照样按此刻的子树判：没有就尝试
 * `settled`（`RUN_INTERRUPTED`）、节点回 `blocked`、孩子的步骤交还派出方（113-7 `OM-O10`）；有就进对账（底线 #3）。这一跑
 * 的记录照旧留着，可以 `recoverRun` 关掉。同一跑再来一次不再动任何东西。
 */
export async function releaseParkedRun(
  input: { readonly boards: RunBoard; readonly parked: ParkedRuns; readonly atMs: number; readonly unknownWrites: UnknownWritesCheck },
  run: ExactRef<"run">,
): Promise<void> {
  const held = runningAttemptOf(input.boards, run);
  if (held !== undefined) {
    await closeInterruptedAttempt(input.boards, held.ref, held.node.id, held.attempt, input.atMs, input.unknownWrites);
  }
  input.parked.byRun.delete(run.id);
}

/** A read gap or a different origin never proves that the original wait ended. */
export async function parkedQuestionState(effects: EffectChain, runId: string, one: { session: string; pending: string }) {
  const ref = mintRef("pending", one.pending);
  const question = (await effects.pendings.readSettlement(ref))?.pending;
  if (question === undefined || question.ref.id !== ref.id || question.ref.revision !== ref.revision ||
      question.origin?.session !== one.session || question.origin.run !== runId ||
      (question.kind !== "text" && question.kind !== "questionnaire")) {
    throw createPrologueError("SESSION_HISTORY_UNAVAILABLE", "The original parked question could not be verified.");
  }
  return question.state;
}

/**
 * 这条会话能不能开新的一跑。没有停放的跑时同步返回 `undefined`（不多一次等待）；有就先按 Host 的钟把过期的题定死，再看：
 * 题还开着是 `SESSION_RUN_PARKED`；已回答、还没交出（补做还没跑完）是 `SESSION_RECOVERY_BUSY`。拒绝时什么都没写。
 * 题已经过期或取消了，这一跑就不再等它：板上按被截断那样收账（`releaseParkedRun`），不再挡着。
 */
export function parkedRunCheck(
  input: { readonly parked: ParkedRuns; readonly effects: EffectChain; readonly boards: RunBoard; readonly readClock: () => Promise<ClockReading>;
    readonly unknownWrites: UnknownWritesCheck },
  sessionId: string,
): Promise<void> | undefined {
  if (input.parked.unknown) {
    throw createPrologueError("SESSION_HISTORY_UNAVAILABLE", "Which runs of this runtime are parked on a question could not be read; nothing was started.");
  }
  const mine = [...input.parked.byRun.entries()].filter(([, one]) => one.session === sessionId);
  if (mine.length === 0) return undefined;
  return (async () => {
    const now = await input.readClock();
    await input.effects.pendings.sweep(now);
    const ended: string[] = [];
    for (const [runId, one] of mine) {
      // From disk as well as memory: an answer taken before a restart is not back in memory.
      const state = await parkedQuestionState(input.effects, runId, one);
      if (state === "open") {
        throw createPrologueError("SESSION_RUN_PARKED", "This session has a run parked on an unanswered question; answer it or close that run before starting another.");
      }
      if (state === "settled") {
        throw createPrologueError("SESSION_RECOVERY_BUSY", "This session's parked question was answered and is still being handed over; try again shortly.");
      }
      ended.push(runId);
    }
    for (const runId of ended) {
      await releaseParkedRun({ boards: input.boards, parked: input.parked, atMs: now.wallTimeMs, unknownWrites: input.unknownWrites }, mintRef("run", runId));
    }
  })();
}

/**
 * 关机时停放只在等人回答的那几跑，回它们停在哪几道题上（交给 `endLiveWaits` 的 `park`，那几道不结束）。
 *
 * 一跑够格，只当它唯一在飞的是这一道题：这一跑本进程里只有这一个活的等待，是文字或问卷题；没有结果未知的写；没有还在
 * 跑的子任务或后台命令；它落盘（有封口）。`ask-user` 不提前开跑，等它时模型流已经结束、同一批的别的
 * 工具也都跑完了，所以这几条就是这一跑的全部在飞集合。不够格的照今天的规则结束。
 *
 * 顺序：先封口（之后执行者不再写任何东西），再写标记。标记写不下去，这道题照今天的规则取消，这一跑留成崩溃那样的孤儿，
 * 记一条失败。
 */
export async function parkWaitingRuns(input: {
  readonly live: Set<Run>;
  readonly liveRuns: Map<string, { readonly session: string; readonly startedAtMs: number; readonly canAct?: () => boolean }>;
  readonly runSeals: Map<string, () => Promise<void>>;
  readonly effects: EffectChain;
  readonly subagents: SubagentRegistry;
  /** 含子任务与 `session-create`/`session-fork` 边及 `unplaced` 状态的会话树源；不传时退回到子任务边。 */
  readonly sessionTreeEdges?: SessionTreeEdgeSource;
  readonly background: BackgroundRegistry;
  readonly boards: RunBoard;
  readonly store: ScopedStorage;
  readonly parked: ParkedRuns;
  readonly ledgerFailures: AuditEntry[];
  readonly noteLedgerFailure?: (entry: Omit<AuditEntry, "seq">) => void;
}): Promise<readonly ExactRef<"pending">[]> {
  const noteFailure = (entry: Omit<AuditEntry, "seq">): void => {
    if (input.noteLedgerFailure !== undefined) {
      input.noteLedgerFailure(entry);
      return;
    }
    const lastSeq = input.ledgerFailures.at(-1)?.seq ?? 0;
    input.ledgerFailures.push({ ...entry, seq: lastSeq + 1 });
    if (input.ledgerFailures.length > 256) {
      input.ledgerFailures.splice(0, input.ledgerFailures.length - 256);
    }
  };
  const children = input.subagents.list();
  const queued = new Map(children.filter(child => child.queued).map(child => [child.run.id, child]));
  const edges: SessionTreeEdgeSource = input.sessionTreeEdges ?? (() => children);
  const hasUnknownWrites = unknownWritesCheck(input.effects, edges);
  const parked: ExactRef<"pending">[] = [];
  for (const run of [...input.live]) {
    const origin = input.liveRuns.get(run.ref.id);
    const seal = input.runSeals.get(run.ref.id);
    if (origin === undefined || seal === undefined) continue;
    const child = queued.get(run.ref.id);
    if (run.state !== "running" && !(run.state === "prepared" && child && input.subagents.get(child.ref)?.queued)) continue;
    // 整棵会话子树（含 `session-create`/`session-fork` 后代及不可读/未归位记录）存在未知写时不得停放，与恢复口径一致。
    if (hasUnknownWrites({ session: origin.session, run: run.ref.id })) continue;
    const descendants = sessionTreeDescendants(origin.session, edges());
    descendants.delete(origin.session);
    if (children.some(one => descendants.has(one.session.id) && !["completed", "failed", "cancelled"].includes(one.state))) continue;
    if ([...input.liveRuns.entries()].some(([runId, info]) => runId !== run.ref.id && descendants.has(info.session))) continue;
    if (input.background.list({ session: origin.session, running: true }).some((one) => one.run?.id === run.ref.id)) continue;
    let pending: ExactRef<"pending">;
    try {
      // The reservation already identifies the unopened driver on disk. Seal in place: no synthetic
      // question or cancellation event. Re-read after other runs were sealed to avoid a stale snapshot.
      if (child && origin.canAct?.() && input.subagents.get(child.ref)?.queued) {
        input.parked.noteSealed(run.ref.id);
        await seal();
        input.runSeals.delete(run.ref.id);
        input.live.delete(run);
        input.liveRuns.delete(run.ref.id);
        continue;
      }
      const waits = (await input.effects.pendings.readByOrigin({ session: origin.session, run: run.ref.id }))
        .filter((one) => one.state === "open" && input.effects.pendings.hasLiveWaiter(one.ref));
      const only = waits.length === 1 ? waits[0]! : undefined;
      if (only === undefined || (only.kind !== "text" && only.kind !== "questionnaire")) continue;
      pending = only.ref;
      await seal();
      input.runSeals.delete(run.ref.id);
      input.parked.noteSealed(run.ref.id);
      // The step this run holds, as it stands now: answering later checks the step is still there at this generation.
      const held = input.boards.attemptOf(run.ref);
      const step = held === undefined ? undefined : { board: held.board.id, node: held.node, generation: held.generation };
      // 已存的过程块读到断口：和事件账落不下去同一种记录（只有起止号），停放照样按读到的前缀做。
      const gap = (error: unknown) => noteFailure({ kind: "ledger-write-failed",
        detail: `run ${run.ref.id}`, ...(isPrologueError(error) ? { code: error.code } : {}) });
      if (!(await parkRunRecord(input.store, origin.session, run.ref.id, only.ref.id, step, gap))) continue;
    } catch (error) {
      noteFailure({
        kind: "run-park-failed",
        detail: `run ${run.ref.id} could not be parked on its question; the question ends as it would without parking`,
        ...(isPrologueError(error) ? { code: error.code } : {}),
      });
      continue;
    }
    input.live.delete(run);
    input.liveRuns.delete(run.ref.id);
    input.parked.byRun.set(run.ref.id, { session: origin.session, pending: pending.id });
    parked.push(pending);
  }
  return parked;
}

/** Narrow lifecycle ports used by a parent's original foreground wait. */
export function childWaitLifecycle(parked: ParkedRuns, parent: { isCancelled(): boolean; onCancel(listener: () => void): () => void }) {
  return { parentCancelled: () => parent.isCancelled(), onParentCancel: (listener: () => void) => parent.onCancel(listener),
    isChildSealed: (run: ExactRef<"run">) => parked.isSealed(run.id),
    onChildSealed: (run: ExactRef<"run">, listener: () => void) => parked.onSealed(run.id, listener) };
}
