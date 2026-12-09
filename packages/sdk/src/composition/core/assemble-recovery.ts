/**
 * **重启恢复：把落盘的东西读回来。**
 *
 * 异步，且顺序有意义。读不出来的那几类不拦住建 Runtime，由 `listOpenWork` 如实报「查不到」；单条读不出的记录（Run、效果、
 * 等待、会话树的边）单独跳过、记一条 `stored-row-skipped`，别的照常读回（113-7 R4-10）。
 */

import type { RuntimeScope } from "./runtime-scope.js";
import { pushLedgerFailure } from "./runtime-support.js";
import { assertClockAdvanced, mintRef, redactPublicText } from "../../kernel/core/index.js";
import { openSession, listUnfinishedRuns, runRecordId } from "../../session/core/index.js";
import { recoverSubagents } from "../../orchestration/core/index.js";
import { recoverSubagentMessages } from "./subagent-message-recovery.js";
import { recoverAttempts, unknownWritesCheck } from "../../orchestration/core/index.js";

/**
 * 把落盘的东西读回来：血缘、尝试账、Goal、资产、板、投递、后台命令、等待、队列、
 * 副作用链，以及子任务关系。
 *
 * **不读就等于每次重启都是空的**。这一相是异步的，而且**顺序有意义**：后台命令要先于
 * 等待读回，等待检查要在读回之后，子任务恢复要在 Session 依赖就位之后。
 */
export async function restoreDurableState(scope: Pick<RuntimeScope, "artifacts" | "background" | "boards" | "cells" | "clockMs" | "delivery" | "effects" | "functionEngine" | "goals" | "input" | "ledgerFailures" | "queue" | "resources" | "runtimeConfig" | "sessionDeps" | "store" | "subagentRegistry" | "subagentStore" | "subagentRowsUnreadable" | "sessionLinks" | "sessionTreeEdges" | "subagentLineage" | "knownSessions" | "waits" | "queueWaitBoardSettle" | "continuations" | "checkLane" | "parkedRuns" | "runPermissions">): Promise<void> {
  const {
    input, runtimeConfig, cells, store, resources, effects, subagentStore, subagentRegistry, goals,
    boards, queue, delivery, clockMs, background, waits, artifacts, functionEngine, sessionDeps, ledgerFailures, continuations, checkLane, parkedRuns,
  } = scope;

  const skipped = (detail: string): void => {
    pushLedgerFailure(ledgerFailures, { kind: "stored-row-skipped", detail });
  };
  // 把已发布的血缘和保留窗口读回来。**不读就等于每次重启血缘都是空的**
  // ——一份预览会因为「找不到父母」被判成断链，明明它的原件还在。
  // 这几本账一本接一本读：并起来读时，后面读回等待撞上过「读的时候那一行变了」，原因查清之前不并。
  await resources.hydrate();
  // 函数结果缓存读回来：带键成功过的，重启后同键同内容照样回放。读不出的那一条跳过（只是缓存）。
  await functionEngine.hydrate();
  // **重启后先把 Goal 读回来**，否则这张表只剩这个进程里发生过的。
  await goals.hydrate();
  await artifacts.hydrate();
  // 一张板的格缺了行：那张板不读回、行留在盘上，别的板照常；同一个键再开是一张新板。
  await boards.hydrate((one) => skipped(`stored task board ${one.board} lists step row ${String(one.cell)}, ` +
    "which is not stored; the board was not restored and its rows are left as they are. Opening its key again makes a new board"));
  await delivery.hydrate();
  // Commands recorded running by the process that is gone are cut off; waits are read back here and looked at once the
  // questions they may rest on are back too (below).
  await background.hydrate(await clockMs());
  // The check lane first: a look it had in flight is void once the waits read back move their looks to a new generation.
  await checkLane.hydrate();
  await waits.hydrate();
  /*
   * **队列也读回来。** 不读的话，「重启恢复队列」就只是一句注释——
   * 排在盘上的那几条会安静地永远不跑，而 App 那边显示它们还排着。
   */
  await queue.hydrate();
  // 派出过的孩子会话在 App 权限口里是谁：续跑与恢复按它认，重启不改成 Runtime 级身份。
  await scope.runPermissions?.hydrate();
  await effects.hydrate(
    assertClockAdvanced(cells.lastClock, (cells.lastClock = await input.host.readClock())),
  );
  // 效果账里单独跳过的坏行：别的照常读回，这几条留痕（它们挂着的停写与对账见 `effects.unreadableRecords`）。
  for (const one of effects.unreadableRecords?.() ?? []) {
    skipped(`stored ${one.kind} ${one.id}${one.session === undefined ? "" : ` of session ${one.session}`} could not be read` +
      (one.unknownOutcome ? "; it may be a write with an unknown outcome, so writes in its session tree stay paused until the App clears it" : ""));
  }
  /*
   * 重开对账（统一协作合同「等待」）：节点挂着 armed 的接续、盘上却没有那个等待——接续作废、节点按有没有活着的尝试回
   * running / ready；等待已经落定而接续还 armed——按等待的终态推出去。了结步骤的等待（`wait.ends`，没有接续）同样：
   * 落定了的按终态结束这一步，没有了的只清引用。然后对还在等的只补一次当前检查，不追赶错过的。
   */
  const deferredReopenSettles: Parameters<RuntimeScope["queueWaitBoardSettle"]>[0][] = [];
  for (const ref of boards.refs()) {
    for (const node of boards.get(ref).nodes) {
      if (node.wait === undefined || (node.continuation?.state !== "armed" && node.wait.ends !== true)) continue;
      const wait = waits.get(node.wait.ref.id);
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
  const subagentRows = (await subagentStore.list({ kind: "global" }, {
    onUnreadable: (rowId, recordId) => {
      scope.subagentRowsUnreadable.set(recordId, rowId);
      skipped(`the stored subagent ${rowId ?? recordId} could not be read; it was not restored. Unknown writes count in every session ` +
        "tree and sessions without a known parent run under a child's sandbox ceiling until the App clears it (runtime.subagents.clearUnreadable)");
    },
  })).map((row) => row.value);
  if (damagedRecords.size > 0) {
    for (const row of subagentRows) if (damagedRecords.has(runRecordId(row.sessionId, row.runId))) damagedRuns.push(row.runId);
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
  // A parked run whose question expired or was cancelled while nobody was here waits on nothing: it is let go here, so the
  // attempt recovery below closes its step as it does a crash orphan's. Only a question still open, or answered and not yet
  // handed over (the handle's first inspect hands it over and settles the attempt), keeps its run parked. A question whose
  // record cannot be read lets its run go the same way (noted), instead of failing the whole start.
  if (parkedRuns.byRun.size > 0) {
    await effects.pendings.sweep(assertClockAdvanced(cells.lastClock, (cells.lastClock = await input.host.readClock())));
    for (const [runId, one] of [...parkedRuns.byRun]) {
      let state: string | undefined;
      try {
        state = (await effects.pendings.readSettlement(mintRef("pending", one.pending)))?.pending.state;
      } catch {
        skipped(`the question run ${runId} was parked on (pending ${one.pending}) could not be read; the run is no longer held parked`);
      }
      if (state !== "open" && state !== "settled") parkedRuns.byRun.delete(runId);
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
    // Depth lives only in the process that dispatched; rebuild it from the persisted parent chain so a continuation after
    // restart keeps the sandbox ceiling and the maxDepth accounting it had at dispatch time.
    noteDepth: (sessionId, depth) => scope.subagentLineage.set(sessionId, depth),
  });
  subagentRegistry.refreshCurrentProjection();
  await recoverSubagentMessages(scope);
  // 板上没收场的尝试在这里关账：Run 不会复活，所以不留永远 `running` 的尝试。被截断的跑只有带着结果未知的写才进对账。
  // 续跑交回孩子、还没起跑的那几步放回续跑之前的样子（登记表里那个孩子跟着记下新一代）。
  await recoverAttempts({ boards, unfinishedRunIds, parkedRunIds: new Set(parkedRuns.byRun.keys()), subagents: subagentRegistry, nowMs: await clockMs(), ledgerFailures,
    unknownWrites: unknownWritesCheck(effects, scope.sessionTreeEdges) });
  await subagentRegistry.flush();
  // Continuations claimed when the process went: one whose run was bound is started, the rest go back to eligible (only the
  // board moves here; they go on once the handle is out, see createRuntime).
  await continuations.recover();
}
