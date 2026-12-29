/**
 * **重启恢复：把落盘的东西读回来。**
 *
 * 异步，且顺序有意义。读不出来的那几类不拦住建 Runtime，由 `listOpenWork` 如实报「查不到」；单条读不出的记录（Run、效果、
 * 等待、会话树的边）单独跳过、记一条 `stored-row-skipped`，别的照常读回（113-7 R4-10）。
 */

import type { RuntimeScope } from "./runtime-scope.js";
import { registryRecordId } from "../../runtime/core/index.js";
import { pushLedgerFailure } from "./runtime-support.js";
import { assertClockAdvanced, redactPublicText } from "../../kernel/core/index.js";
import { openSession, listUnfinishedRuns, restoreWriteHandoffs, runRecordId } from "../../session/core/index.js";
import { parkedQuestionState, recoverSubagents, canRestoreSubagent } from "../../orchestration/core/index.js";
import { recoverSubagentMessages } from "./subagent-message-recovery.js";
import { recoverAttempts, unknownWritesCheck } from "../../orchestration/core/index.js";

/**
 * 把落盘的东西读回来：血缘、尝试账、Goal、资产、板、投递、后台命令、等待、队列、
 * 副作用链，以及子任务关系。
 *
 * **不读就等于每次重启都是空的**。这一相是异步的，而且**顺序有意义**：后台命令要先于
 * 等待读回，等待检查要在读回之后，子任务恢复要在 Session 依赖就位之后。
 */
export async function restoreDurableState(scope: Pick<RuntimeScope, "artifacts" | "background" | "boards" | "cells" | "clockMs" | "delivery" | "effects" | "input" | "ledgerFailures" | "queue" | "resources" | "runtimeConfig" | "sessionDeps" | "store" | "subagentRegistry" | "subagentStore" | "subagentRowsUnreadable" | "sessionLinks" | "sessionTreeEdges" | "subagentLineage" | "knownSessions" | "waits" | "queueWaitBoardSettle" | "continuations" | "checkLane" | "parkedRuns" | "runPermissions">): Promise<void> {
  const {
    input, runtimeConfig, cells, store, resources, effects, subagentStore, subagentRegistry,
    boards, queue, delivery, clockMs, background, waits, artifacts, sessionDeps, ledgerFailures, continuations, checkLane, parkedRuns,
  } = scope;

  const skipped = (detail: string): void => {
    pushLedgerFailure(ledgerFailures, { kind: "stored-row-skipped", detail });
  };
  const unreadableBoards = new Set<string>();
  const readBoards = boards.hydrate(one => {
    if (one) unreadableBoards.add(one.board);
    skipped(one?.cell === undefined
      ? "An unreadable task board row was skipped. The stored rows were retained."
      : `stored task board ${one.board} lists step row ${String(one.cell)}, ` +
        "which is not stored; the board was not restored and its rows are left as they are. Opening its key again makes a new board");
  });
  // Each owner has its own storage kind. A rejected branch must not outlive startup or race shutdown.
  // Both queues are still suspended. Waiting reads and rearming depend on all their sources being ready.
  const restored = await Promise.allSettled([
    resources.hydrate().then(() => artifacts.hydrate()),
    readBoards,
    delivery.hydrate(() => skipped("An unreadable delivery was skipped. Its storage address remains reserved.")),
    clockMs().then(now => background.hydrate(now, () => skipped("An unreadable background task was skipped."))),
    checkLane.hydrate(() => skipped("An unreadable queued wait check was skipped. Its key remains reserved.")),
    queue.hydrate(() => skipped("An unreadable queued task was skipped. Its key remains reserved.")),
    scope.runPermissions?.hydrate(),
  ]);
  for (const result of restored) if (result.status === "rejected") throw result.reason;
  await effects.hydrate(
    assertClockAdvanced(cells.lastClock, (cells.lastClock = await input.host.readClock())),
  );
  const owners = new Set(effects.openEffects().flatMap(one => one.proposal.origin?.session ?? []));
  // 效果账里单独跳过的坏行：别的照常读回，这几条留痕（它们挂着的停写与对账见 `effects.unreadableRecords`）。
  for (const one of effects.unreadableRecords?.() ?? []) {
    if (one.unknownOutcome && one.session) owners.add(one.session);
    skipped(`stored ${one.kind} ${one.id}${one.session === undefined ? "" : ` of session ${one.session}`} could not be read` +
      (one.unknownOutcome ? "; it may be a write with an unknown outcome, so writes in its session tree stay paused until the App clears it" : ""));
  }
  // A session handed on while a child's write was unknown owns no such write itself, but the step it worked on last still asks for its tree.
  // Only a succeeded step is never opened again: a failed or cancelled one can be retried, its attempts kept.
  if (owners.size > 0) {
    for (const ref of boards.refs()) for (const node of boards.get(ref).nodes) {
      const last = node.state === "succeeded" ? undefined : node.attempts.findLast((one) => one.run !== undefined);
      if (last !== undefined) owners.add(last.session.id);
    }
  }
  await restoreWriteHandoffs(store, owners, scope.sessionTreeEdges.recordWriteHandoff,
    id => skipped(`The handoff record of session ${id} could not be verified. Any unknown write it left remains open.`));
  /*
   * 子任务关系从 Host 读回来。Runtime 创建完成后，同步 list/get 就能
   * 查到；终态以原子 Run 的已提交事实为准，没有可靠终态的收成失败——子树里有结果未知的写时投影仍是对账——不自动重派。
   * 效果账读不全时说不清有没有未知写，那几笔照旧落对账。
   */
  const effectsReadable = effects.effectRecoveryIssue === undefined &&
    !(effects.unreadableRecords?.() ?? []).some((one) => one.unknownOutcome && one.session === undefined);
  /*
   * 那本账读不出来**不拦住建 Runtime**。
   *
   * 拦住的话，「查不到和没有打开的分得开」这句话就没机会说了——连
   * `listOpenWork()` 都问不出来。读不出来时每一笔子任务按 `unknown`
   * 处理，也就是全部落到对账上；当成空集才是错的那一种。
   */
  /*
   * 单独一条 Run 记录读不出：跳过、留痕，那一跑（读得出编号时）按没结束算——说不清它有没有终态，就不当它有，它的孩子与
   * 板上的尝试按被截断收（子树里有未知写照样进对账）。只有整种列不出来才是 `unknown`。
   */
  const damagedRuns: string[] = [];
  // 信封整个读不出的那几条只有盘上编号（`<会话>.<跑>`）：下面按板上的尝试与子任务行认出它是哪一跑。
  const damagedRecords = new Set<string>();
  const unfinished = await listUnfinishedRuns(store, (row) => {
    if (row.runId !== undefined) damagedRuns.push(row.runId);
    else damagedRecords.add(row.recordId);
    skipped(`stored run record ${row.recordId}${row.sessionId === undefined ? "" : ` of session ${row.sessionId}`} could not be read; it is treated as not ended`);
  }).then((rows) => rows, () => "unknown" as const);
  /*
   * 子任务那本账逐行读：一行正文坏了不让建 Runtime 失败，那一行留痕、不装回（它的孩子不在登记表里，它的会话与跑照常按
   * 上面那几道规矩收）。整本列不出来照旧失败。
   */
  const skipRegistration = (id: string | undefined, record: string, at: number | "damaged") => {
    scope.subagentRowsUnreadable.set(record, { id, at });
    skipped("A stored subagent could not be restored. Its parent is unknown. Inspect runtime.subagents.unreadable before clearing.");
  };
  const global = { kind: "global" } as const;
  const subagentRows = [];
  for (const row of await subagentStore.list(global, { reportAllRejected: true, onUnreadable: skipRegistration })) {
    if (canRestoreSubagent(row.id, row.value)) subagentRows.push(row.value);
    else skipRegistration(row.id, registryRecordId(global, row.id), row.at);
  }
  if (damagedRecords.size > 0) {
    for (const row of subagentRows) if (damagedRecords.has(runRecordId(row.runSessionId ?? row.sessionId, row.runId))) damagedRuns.push(row.runId);
    for (const ref of boards.refs()) {
      for (const node of boards.get(ref).nodes) {
        for (const attempt of node.attempts) {
          if (attempt.run !== undefined && damagedRecords.has(runRecordId(attempt.session.id, attempt.run.id))) damagedRuns.push(attempt.run.id);
        }
      }
    }
  }
  const unfinishedRunIds = unfinished === "unknown" ? unfinished : new Set([...unfinished.map((one) => one.runId), ...damagedRuns]);
  // Runs parked on a question at the last shutdown (`run-parking.ts`): they block new runs in their session until answered
  // or closed, and the steps they hold stay `running` (below). Not knowing which are parked at all (the run records could not
  // be listed) refuses every start instead; one unreadable record does not.
  if (unfinished === "unknown") parkedRuns.unknown = true;
  else for (const one of unfinished) if (one.parkedOn !== undefined) parkedRuns.byRun.set(one.runId, { session: one.sessionId, pending: one.parkedOn });
  // Release an attempt only on an observed terminal decision about the original question.
  if (parkedRuns.byRun.size > 0) {
    await effects.pendings.sweep(assertClockAdvanced(cells.lastClock, (cells.lastClock = await input.host.readClock())));
    for (const [runId, one] of parkedRuns.byRun) {
      try {
        const state = await parkedQuestionState(effects, runId, one);
        if (state === "expired" || state === "cancelled") parkedRuns.byRun.delete(runId);
      } catch {
        skipped(`the question for run ${runId} could not be verified. The run remains parked.`);
      }
    }
  }
  // 模型新建的会话挂在谁底下：读回来之后，停写和同一作用域照旧按建它的那棵树认。坏了的那一行留痕，那条会话的未知写算进
  // 每一棵树（`session-tree.ts` 的 `unplaced`）。
  await scope.sessionLinks.hydrate((session) => skipped(session === undefined
    ? "a stored session link could not be read; unknown writes of sessions whose parent is unknown count in every session tree"
    : `the stored link of session ${session} could not be read; its unknown writes count in every session tree`));
  await recoverSubagents({
    rows: subagentRows,
    restore: (entry) => subagentRegistry.restore(entry),
    openSession: (ref) => openSession(sessionDeps(), ref),
    unfinishedRunIds,
    effectsReadable,
    parkedRunIds: new Set(parkedRuns.byRun.keys()),
    maxSummaryChars: runtimeConfig.orchestration.maxReportSummaryChars,
    // Keep the known depth even if an intermediate registration is missing; rebuild it from the persisted parent chain so a continuation after
    // restart keeps the sandbox ceiling and the maxDepth accounting it had at dispatch time.
    noteDepth: (sessionId, depth) => scope.subagentLineage.set(sessionId, depth),
  });
  // Installing open questions can notify subscribers. Start observing only once their step holders are restored.
  await waits.hydrate(() => skipped("An unreadable wait or its board was skipped. Its original step remains attached."), unreadableBoards);
  /*
   * 重开对账（统一协作合同「等待」）：节点挂着 armed 的接续、盘上却没有那个等待——接续作废、节点按有没有活着的尝试回
   * running / ready；等待已经落定而接续还 armed——按等待的终态推出去。了结步骤的等待（`wait.ends`，没有接续）同样：
   * 落定了的按终态结束这一步，没有了的只清引用。然后对还在等的只补一次当前检查，不追赶错过的。
   */
  const deferredReopenSettles: Parameters<RuntimeScope["queueWaitBoardSettle"]>[0][] = [];
  for (const ref of boards.refs()) {
    for (const node of boards.get(ref).nodes) {
      if (node.wait === undefined || (node.continuation?.state !== "armed" && node.wait.ends !== true)) continue;
      const linked = waits.get(node.wait.ref.id);
      if (!linked && waits.unreadable?.(node.wait.ref.id)) continue;
      const wait = linked?.scope.kind === "board-step" && linked.scope.board === ref.id && linked.scope.node === node.id ? linked : undefined;
      if (wait?.state === "waiting") continue;
      const outcome = wait === undefined ? "cancelled" : wait.continued === true ? "continued" : wait.state;
      const onFailure = wait?.onFailure ?? "block";
      const reason = wait === undefined ? { code: "WAIT_MISSING_ON_REOPEN" } : undefined;
      try {
        await boards.settleWait({
          ref,
          nodeId: node.id,
          wait: node.wait.ref,
          outcome,
          onFailure,
          ...(reason === undefined ? {} : { reason }),
          ...(wait?.settledAtMs === undefined ? {} : { atMs: wait.settledAtMs }),
        });
      } catch (error) {
        const why = redactPublicText(error instanceof Error ? error.message : String(error)).slice(0, 200);
        skipped(`wait ${node.wait.ref.id} on task board ${ref.id} step ${node.id} could not settle during reopen: ${why}`);
        deferredReopenSettles.push({
          board: ref.id,
          node: node.id,
          waitRef: node.wait.ref,
          onFailure,
          ...(wait === undefined ? {} : { session: wait.session }),
          outcome,
          ...(reason === undefined ? {} : { reason }),
          ...(wait?.settledAtMs === undefined ? {} : { atMs: wait.settledAtMs }),
          nowMs: await clockMs(),
          error,
        });
      }
    }
  }
  // A second reopen can already have returned a reserved step to its parent. Check waits with the child registry restored.
  try {
    await waits.check(await clockMs());
  } catch (error) {
    const why = redactPublicText(error instanceof Error ? error.message : String(error)).slice(0, 200);
    skipped(`waits could not finish settling during reopen: ${why}`);
  }
  // 瞬态重开结算失败在初次 check 后入队退避重试，避免立即在同一次启动里同步重抛阻断 createRuntime。
  for (const deferred of deferredReopenSettles) {
    scope.queueWaitBoardSettle(deferred);
  }
  // The message pass reads the complete registry once and projects all restored relationships.
  await recoverSubagentMessages(scope);
  // 板上没收场的尝试在这里关账：Run 不会复活，所以不留永远 `running` 的尝试。被截断的跑只有带着结果未知的写才进对账。
  // 续跑交回孩子、还没起跑的那几步放回续跑之前的样子（登记表里那个孩子跟着记下新一代）。
  await recoverAttempts({ boards, unfinishedRunIds, parkedRunIds: new Set(parkedRuns.byRun.keys()), subagents: subagentRegistry, nowMs: await clockMs(), ledgerFailures,
    noteLedgerFailure: (entry) => pushLedgerFailure(ledgerFailures, entry),
    unknownWrites: unknownWritesCheck(effects, scope.sessionTreeEdges) });
  await subagentRegistry.flush();
  // Continuations claimed when the process went: one whose run was bound is started, the rest go back to eligible (only the
  // board moves here; they go on once the handle is out, see createRuntime).
  await continuations.recover();
}
