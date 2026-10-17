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
import type { BackgroundRegistry, SubagentRegistry, TaskBoardStore } from "../../orchestration/core/index.js";
import type { ScopedStorage } from "../../runtime/core/index.js";
import { parkRunRecord, type Run } from "../../session/core/index.js";

/** 停放着的那几跑：启动时从盘上读出，回答交出或关掉后去掉。一个 Home 只有一个执行进程，所以记在内存里。 */
export interface ParkedRuns {
  /** 启动时读不出哪些跑没结束：不知道哪条会话有停放的跑，就不开新的一跑。 */
  unknown: boolean;
  /** 跑的编号 → 它的会话和停在哪道题上。 */
  readonly byRun: Map<string, { readonly session: string; readonly pending: string }>;
}

export function createParkedRuns(): ParkedRuns {
  return { unknown: false, byRun: new Map() };
}

/**
 * 这条会话能不能开新的一跑。没有停放的跑时同步返回 `undefined`（不多一次等待）；有就先按 Host 的钟把过期的题定死，再看：
 * 题还开着是 `SESSION_RUN_PARKED`；已回答、还没交出（补做还没跑完）是 `SESSION_RECOVERY_BUSY`；题已经过期或取消了，
 * 这一跑就和崩溃留下的一样，不再挡着。拒绝时什么都没写。
 */
export function parkedRunCheck(
  input: { readonly parked: ParkedRuns; readonly effects: EffectChain; readonly readClock: () => Promise<ClockReading> },
  sessionId: string,
): Promise<void> | undefined {
  if (input.parked.unknown) {
    throw createPrologueError("SESSION_HISTORY_UNAVAILABLE", "Which runs of this runtime are parked on a question could not be read; nothing was started.");
  }
  const mine = [...input.parked.byRun.values()].filter((one) => one.session === sessionId);
  if (mine.length === 0) return undefined;
  return (async () => {
    await input.effects.pendings.sweep(await input.readClock());
    for (const one of mine) {
      const state = input.effects.pendings.get(mintRef("pending", one.pending))?.state;
      if (state === "open") {
        throw createPrologueError("SESSION_RUN_PARKED", "This session has a run parked on an unanswered question; answer it or close that run before starting another.");
      }
      if (state === "settled") {
        throw createPrologueError("SESSION_RECOVERY_BUSY", "This session's parked question was answered and is still being handed over; try again shortly.");
      }
    }
  })();
}

/**
 * 关机时停放只在等人回答的那几跑，回它们停在哪几道题上（交给 `endLiveWaits` 的 `park`，那几道不结束）。
 *
 * 一跑够格，只当它唯一在飞的是这一道题：这一跑本进程里只有这一个活的等待，是文字或问卷题；没有结果未知的操作；没有还在
 * 跑的子任务或后台命令；它自己不是子任务；它落盘（有封口）。`ask-user` 不提前开跑，等它时模型流已经结束、同一批的别的
 * 工具也都跑完了，所以这几条就是这一跑的全部在飞集合。不够格的照今天的规则结束。
 *
 * 顺序：先封口（之后执行者不再写任何东西），再写标记。标记写不下去，这道题照今天的规则取消，这一跑留成崩溃那样的孤儿，
 * 记一条失败。
 */
export async function parkWaitingRuns(input: {
  readonly live: Set<Run>;
  readonly liveRuns: Map<string, { readonly session: string; readonly startedAtMs: number }>;
  readonly runSeals: Map<string, () => Promise<void>>;
  readonly effects: EffectChain;
  readonly subagents: SubagentRegistry;
  readonly background: BackgroundRegistry;
  readonly boards: TaskBoardStore;
  readonly store: ScopedStorage;
  readonly parked: ParkedRuns;
  readonly ledgerFailures: AuditEntry[];
}): Promise<readonly ExactRef<"pending">[]> {
  const children = input.subagents.list();
  const unknownRuns = new Set(input.effects.openEffects().flatMap((one) => one.proposal.origin?.run ?? []));
  const parked: ExactRef<"pending">[] = [];
  for (const run of [...input.live]) {
    const origin = input.liveRuns.get(run.ref.id);
    const seal = input.runSeals.get(run.ref.id);
    if (run.state !== "running" || origin === undefined || seal === undefined || unknownRuns.has(run.ref.id)) continue;
    if (children.some((one) => one.run.id === run.ref.id || (one.parentRun.id === run.ref.id && !["completed", "failed", "cancelled"].includes(one.state)))) continue;
    if (input.background.list({ session: origin.session, running: true }).some((one) => one.run?.id === run.ref.id)) continue;
    const waits = (await input.effects.pendings.readByOrigin({ session: origin.session, run: run.ref.id }))
      .filter((one) => one.state === "open" && input.effects.pendings.hasLiveWaiter(one.ref));
    const only = waits.length === 1 ? waits[0]! : undefined;
    if (only === undefined || (only.kind !== "text" && only.kind !== "questionnaire")) continue;
    await seal();
    // The step this run holds, as it stands now: answering later checks the step is still there at this generation.
    const held = input.boards.attemptOf(run.ref);
    const step = held === undefined ? undefined : { board: held.board.id, node: held.node, generation: held.generation };
    try {
      if (!(await parkRunRecord(input.store, origin.session, run.ref.id, only.ref.id, step))) continue;
    } catch (error) {
      input.ledgerFailures.push({
        seq: input.ledgerFailures.length + 1,
        kind: "run-park-failed",
        detail: `run ${run.ref.id} could not be parked on its question; the question ends as it would without parking`,
        ...(isPrologueError(error) ? { code: error.code } : {}),
      });
      continue;
    }
    input.live.delete(run);
    input.liveRuns.delete(run.ref.id);
    input.parked.byRun.set(run.ref.id, { session: origin.session, pending: only.ref.id });
    parked.push(only.ref);
  }
  return parked;
}
