/**
 * **句柄的生命周期：关机、列出还开着的活。**
 *
 * 从 `createRuntime` 的字面量里搬出来的，函数体原样；各自读 `RuntimeScope`。
 */

import type { ShutdownReceipt } from "./runtime.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { assertReady, pushLedgerFailure } from "./runtime-support.js";
import { type OpenWorkReport, listOpenWork } from "../../observability/core/index.js";
import { isPrologueError, redactPublicText } from "../../kernel/core/index.js";
import { type UnreadableRunRecord, listUnfinishedRuns, runRecordId } from "../../session/core/index.js";
import { parkWaitingRuns } from "../../orchestration/core/index.js";

export async function runtimeShutdown(
  scope: Pick<
    RuntimeScope,
    | "input"
    | "cells"
    | "live"
    | "resources"
    | "effects"
    | "mcpLifecycle"
    | "mcpShutdown"
    | "mcp"
    | "subagentRegistry"
    | "sessionTreeEdges"
    | "queue"
    | "workspace"
    | "patterns"
    | "modelResponses"
    | "settleDetachedSurfaces"
    | "clockMs"
    | "delivery"
    | "background"
    | "waits"
    | "checkLane"
    | "liveRuns"
    | "keptThinking"
    | "runSeals"
    | "runTeardowns"
    | "store"
    | "parkedRuns"
    | "ledgerFailures"
    | "recordAudit"
    | "boards"
    | "flushExports"
    | "detachSubscriptions"
    | "runPermissions"
    | "hooks"
  >,
): Promise<ShutdownReceipt> {
  const {
    input, cells, live, resources, effects, mcpLifecycle, mcpShutdown, mcp, subagentRegistry,
    queue, checkLane, modelResponses, clockMs, background, waits,
  } = scope;

  if (cells.shutdownPromise !== undefined) return cells.shutdownPromise;
  if (cells.state === "stopped") { await scope.workspace.closeWatches(); return { cancelled: 0, reconcileRequired: 0 }; }
  // 同步立起关机守卫：关机窗口期间及关机失败后，非 shutdown() 业务调用立刻被 assertReady 拒绝，绝不把已拆子系统当 "ready" 使用。
  cells.stopping = true;
  queue.detachTimers();
  checkLane.detachTimers();

  const shutdownWork = (async (): Promise<ShutdownReceipt> => {
    try {
      // Signal bounded calls before the first wait. A provider reply cannot publish during queue shutdown.
      const watches = scope.workspace.closeWatches().then(() => undefined, (error: unknown) => ({ error }));
      await Promise.all([scope.patterns.close(), modelResponses.close(), queue.settleStarts(), checkLane.settleStarts()]);
      const parked = await parkWaitingRuns({
        live, liveRuns: scope.liveRuns, runSeals: scope.runSeals, effects, subagents: subagentRegistry,
        sessionTreeEdges: scope.sessionTreeEdges, background,
        boards: scope.boards, store: scope.store, parked: scope.parkedRuns, ledgerFailures: scope.ledgerFailures,
        noteLedgerFailure: (entry) => pushLedgerFailure(scope.ledgerFailures, entry),
      });
      waits.close();
      // 后台钩子：不再起新的，排着的丢掉，在跑的发取消并限时等完——关机之后不该再有钩子去起进程或出网。
      await scope.hooks.close?.();
      // 关机之后 App 的撤销不再进来：进程里已经没有还会执行的东西，下次启动按 App 届时的回答求值。
      scope.runPermissions?.close();
      for (const id of background.close(await clockMs())) await input.host.cancelCommand(id).catch(() => false);
      await effects.pendings.endLiveWaits({ park: parked });
      scope.detachSubscriptions();
      if (!mcpShutdown.signal.aborted) mcpShutdown.abort();
      for (const one of mcp.list()) {
        try { mcp.disconnect(one.ref); } catch { /* already disconnected */ }
      }
      await mcpLifecycle.closeAll();

      let surfaceFailure: { readonly error: unknown } | undefined;
      try {
        await scope.settleDetachedSurfaces();
      } catch (error) {
        surfaceFailure = { error };
      }
      let cancelFailure: { readonly error: unknown } | undefined;
      let cancelled = 0;
      let reconcileRequired = 0;
      try {
        const publishing: Promise<void>[] = [];
        for (const run of [...live]) {
          try {
            const state = run.state;
            if (state === "prepared" || state === "running") {
              // Terminal publication removes the live entry during cancel.
              const dispatch = scope.liveRuns.get(run.ref.id)?.singleDispatched;
              await run.cancel();
              if (dispatch ? dispatch() : state === "running") reconcileRequired += 1;
              else cancelled += 1;
            } else {
              // Terminal cancel only joins publication. Never block a later Run's
              // pre-dispatch cancellation on an earlier Run's storage guard.
              publishing.push(run.cancel());
            }
            // 这一跑随关机结束：它留下的等待与已批未派的那几笔要在存储封闭前关上（终态订阅那一下不等它落盘）。
            await effects.endRun(run.ref);
          } catch (error) {
            cancelFailure = cancelFailure ?? { error };
          }
        }
        await Promise.all(publishing);
        live.clear();
        // A retryable save failure keeps the storage open, but cannot leave a live Run behind.
        await resources.settle({ shutdown: true });
        while (scope.runTeardowns.size > 0) {
          await Promise.allSettled([...scope.runTeardowns]);
        }
        cells.state = "stopped";
        scope.keptThinking.clear();
        await Promise.resolve();
        while (scope.runTeardowns.size > 0) {
          await Promise.allSettled([...scope.runTeardowns]);
        }
        await subagentRegistry.flush();
        await scope.runPermissions?.flush();
        const noteShutdownFlushFailure = (what: string, error: unknown): void => {
          const detail = `${what} flush failed during shutdown: ${redactPublicText(error instanceof Error ? error.message : String(error)).slice(0, 200)}`;
          const entry = pushLedgerFailure(scope.ledgerFailures, {
            kind: "ledger-write-failed",
            detail,
            ...(isPrologueError(error) ? { code: error.code } : { code: "STORAGE_WRITE_FAILED" }),
          });
          try {
            scope.recordAudit(entry);
          } catch {
            // 审计落点异常不阻断关机清理。
          }
        };
        await scope.delivery.flush().catch((error: unknown) => noteShutdownFlushFailure("delivery", error));
        await background.flush().catch((error: unknown) => noteShutdownFlushFailure("background", error));
        await scope.flushExports();
      } finally {
        if (cells.state === "stopped") scope.store.close();
      }
      const watchFailure = await watches;
      if (watchFailure !== undefined) throw watchFailure.error;
      if (surfaceFailure !== undefined) throw surfaceFailure.error;
      if (cancelFailure !== undefined) throw cancelFailure.error;
      return { cancelled, reconcileRequired };
    } catch (error) {
      if (cells.state !== "stopped") cells.state = "failed";
      throw error;
    }
  })().finally(() => {
    cells.shutdownPromise = undefined;
  });
  cells.shutdownPromise = shutdownWork;
  return shutdownWork;
}

export async function runtimeListOpenWork(
  scope: Pick<RuntimeScope, "cells" | "store" | "effects" | "liveRuns" | "runtime">,
): Promise<OpenWorkReport> {
  const { cells, store, effects, liveRuns } = scope;

  assertReady(cells);
  return listOpenWork({
    async runs() {
      /*
       * 没走到终态的 Run：持久未结束记录 ∪ 本次进程活着的，按 Run
       * 引用去重。查询只读，不猜旧进程还在跑，也不倒推时刻。
       */
      const items = new Map<
        string,
        {
          kind: "run";
          id: string;
          origin: {
            session: string | undefined;
            fingerprint: undefined;
            startedAtMs: number | undefined;
          };
          why: string;
        }
      >();
      const toItem = (
        id: string,
        session: string | undefined,
        startedAtMs: number | undefined,
        why = `run ${id} has not reached a terminal state`,
      ) => ({
        kind: "run" as const,
        id,
        origin: { session, fingerprint: undefined, startedAtMs },
        why,
      });
      // 读不出的那一条 Run 记录单独列出来（说不清它有没有终态，就不当它有），别的照常列。
      const unreadable: UnreadableRunRecord[] = [];
      for (const one of await listUnfinishedRuns(store, (row) => unreadable.push(row))) {
        items.set(one.runId, toItem(one.runId, one.sessionId, one.startedAtMs));
      }
      for (const [id, held] of liveRuns) {
        const existing = items.get(id);
        if (existing === undefined) {
          items.set(id, toItem(id, held.session, held.startedAtMs));
          continue;
        }
        if (existing.origin.startedAtMs === undefined) {
          items.set(id, toItem(id, existing.origin.session ?? held.session, held.startedAtMs));
        }
      }
      for (const one of unreadable) {
        // 这一进程里正跑着的那一跑已经照常列了；别的按记录里读得出的编号列（读不出就用盘上的记录编号）。
        if ([...liveRuns].some(([id, held]) => id === one.runId || runRecordId(held.session, id) === one.recordId)) continue;
        const id = one.runId ?? one.recordId;
        if (!items.has(id)) items.set(id, toItem(id, one.sessionId, undefined, `the stored record of run ${id} could not be read; whether it ended is unknown`));
      }
      return [...items.values()];
    },
    async pendings() {
      if (effects.pendingRecoveryIssue !== undefined) {
        throw effects.pendingRecoveryIssue;
      }
      const held = await scope.runtime.restorePendings();
      // 读不出的那一道等待单独列出来（交给 `effects.resolveUnreadable` 清掉），别的照常列。
      const unreadable = (effects.unreadableRecords?.() ?? []).filter((one) => one.kind === "pending").map((one) => ({
        kind: "pending" as const,
        id: one.id,
        origin: { session: one.session, fingerprint: undefined, startedAtMs: undefined, run: one.run, character: undefined },
        why: `the stored record of pending ${one.id} could not be read`,
      }));
      return [...unreadable, ...held.map((one) => {
        const linked =
          one.effectRef === undefined ? undefined : effects.get(one.effectRef);
        return {
          kind: "pending" as const,
          id: one.ref.id,
          origin: {
            session: one.origin?.session,
            fingerprint: linked?.proposal.inputFingerprint,
            startedAtMs: one.preparedAtMs,
            run: one.origin?.run,
            character: one.origin?.character,
          },
          why: one.why,
        };
      })];
    },
    async effects() {
      if (effects.effectRecoveryIssue !== undefined) {
        throw effects.effectRecoveryIssue;
      }
      /*
       * 已经派出、结果未知的那些。
       *
       * **状态由副作用链自己记**，而它是在 Host 报了「结果未知」
       * 之后才标成这一档的——JS 这一侧只知道「我发出去了」，
       * 知不知道对方收没收到只有 Host 说得清。
       */
      // 读不出、可能是一笔结果未知的写的那几条也在这里：读不出不等于没发生（交给 `effects.resolveUnreadable` 收口）。
      const unreadable = (effects.unreadableRecords?.() ?? []).filter((one) => one.kind === "effect" && one.unknownOutcome).map((one) => ({
        kind: "effect" as const,
        id: one.id,
        origin: { session: one.session, fingerprint: undefined, startedAtMs: undefined, run: one.run },
        why: `the stored record of effect ${one.id} could not be read; it may have been dispatched and its outcome is unknown`,
      }));
      return [...effects.openEffects().map((one) => ({
        kind: "effect" as const,
        id: one.ref.id,
        origin: {
          session: one.proposal.origin?.session,
          fingerprint: one.proposal.inputFingerprint,
          startedAtMs: one.preparedAtMs,
        },
        why: `${one.proposal.summary} was dispatched but its outcome is unknown`,
      })), ...unreadable];
    },
  });
}
