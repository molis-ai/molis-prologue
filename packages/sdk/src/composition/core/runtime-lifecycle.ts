/**
 * **句柄的生命周期：关机、列出还开着的活、收一条投递。**
 *
 * 从 `createRuntime` 的字面量里搬出来的，函数体原样；各自读 `RuntimeScope`。
 */

import type { ShutdownReceipt } from "./runtime.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { assertReady } from "./runtime-support.js";
import { type OpenWorkReport, listOpenWork } from "../../observability/core/index.js";
import { type ExactRef, createPrologueError } from "../../kernel/core/index.js";
import { type InjectionReceipt, listUnfinishedRuns } from "../../session/core/index.js";
import { acceptSessionInjection } from "./session-injection.js";
import { parkWaitingRuns } from "./run-parking.js";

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
    | "heartbeats"
    | "queue"
    | "modelResponses"
    | "settleDetachedSurfaces"
    | "clockMs"
    | "background"
    | "waits"
    | "checkLane"
    | "liveRuns"
    | "runSeals"
    | "store"
    | "parkedRuns"
    | "ledgerFailures"
    | "boards"
  >,
): Promise<ShutdownReceipt> {
  const {
    input, cells, live, resources, effects, mcpLifecycle, mcpShutdown, mcp, subagentRegistry,
    heartbeats, queue, checkLane, modelResponses, clockMs, background, waits,
  } = scope;

  /*
   * **先停放只在等人回答的那几跑**（`run-parking.ts`）：在任何东西被切断之前判定，它们的题不在下面结束，它们也不在最后被取消。
   * 判定要看后台命令还在不在跑，所以排在切断命令之前。
   */
  const parked = await parkWaitingRuns({
    live, liveRuns: scope.liveRuns, runSeals: scope.runSeals, effects, subagents: subagentRegistry, background,
    boards: scope.boards, store: scope.store, parked: scope.parkedRuns, ledgerFailures: scope.ledgerFailures,
  });
  // Commands still running are cut off, not left behind: they do not outlive the Runtime that watches them.
  waits.close();
  for (const id of background.close(await clockMs())) await input.host.cancelCommand(id).catch(() => false);
  await modelResponses.close();
  await effects.pendings.endLiveWaits({ park: parked });
  /*
   * **心跳第一个停。**
   *
   * 排在落盘后面的话，`settle()` 那一段 await 里定时器还会醒——
   * 那一跳会去续一条正在关的会话。光靠 `alive()` 也拦不住它：那时
   * `state` 还是 `ready`。
   *
   * 顺带把排着的定时器拆了：留着的话，长跑的宿主里会攒下一串
   * 永远清不掉的定时器，每个都醒来做一件已经注定不做的事。
   */
  heartbeats.stopAll();
  if (!mcpShutdown.signal.aborted) {
    mcpShutdown.abort();
  }
  for (const one of mcp.list()) {
    try {
      mcp.disconnect(one.ref);
    } catch {
      // 已经不在表上。
    }
  }
  await mcpLifecycle.closeAll();
  /*
   * 队列的定时器也拆掉，**但一条任务的状态都不动**。
   *
   * 队列是跨重启的：把「排着的」在关机时改成别的，下一个进程读回
   * 来的就是一份被这次关机改过的账。关机只是这个进程不再管它们。
   */
  queue.detachTimers();
  checkLane.detachTimers();
  /*
   * 挂着的界面都关掉。
   *
   * 和队列那一条相反，理由也相反：队列是跨重启的账，关机不该动它；
   * 一台开着的浏览器**跨不过这个进程**，不关就是留一个没人管的窗口
   * 在那儿。关不上不拦住关机——驱动已经崩了是最常见的那种。
   */
  let surfaceFailure: { readonly error: unknown } | undefined;
  try {
    await scope.settleDetachedSurfaces();
  } catch (error) {
    // Still close the Runtime, but never report unknown cleanup as successful.
    surfaceFailure = { error };
  }
  // 血缘落盘落完再关。**关机不该把最后一条边丢掉。**
  await resources.settle();
  // 先封口再排空：封口之后任何新的派出都会 RUNTIME_NOT_READY。
  cells.state = "stopped";
  let cancelled = 0;
  let reconcileRequired = 0;
  for (const run of live) {
    if (run.state === "prepared") {
      // 还没派出，取消掉就是干净的。
      await run.cancel();
      cancelled += 1;
    } else if (run.state === "running") {
      // 已经派出。取消请求发得出去，但**结果未知**——
      // 不能写成取消成功，也不能假装没发生。
      await run.cancel();
      reconcileRequired += 1;
    }
  }
  live.clear();
  /*
   * 子任务关系 / 终态落下再关。取消之后的终态写入可能还在微任务里，
   * 先让它们挂上再等。不能 fire-and-forget 报完成之后掉账。
   */
  await Promise.resolve();
  await subagentRegistry.flush();
  await background.flush().catch(() => undefined);
  scope.store.close();
  if (surfaceFailure !== undefined) throw surfaceFailure.error;
  return { cancelled, reconcileRequired };
}

export async function runtimeListOpenWork(
  scope: Pick<RuntimeScope, "cells" | "store" | "effects" | "liveRuns" | "runtime">,
): Promise<OpenWorkReport> {
  const { cells, store, effects, liveRuns } = scope;

  assertReady(cells.state);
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
      ) => ({
        kind: "run" as const,
        id,
        origin: { session, fingerprint: undefined, startedAtMs },
        why: `run ${id} has not reached a terminal state`,
      });
      for (const one of await listUnfinishedRuns(store)) {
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
      return [...items.values()];
    },
    async pendings() {
      if (effects.pendingRecoveryIssue !== undefined) {
        throw effects.pendingRecoveryIssue;
      }
      const held = await scope.runtime.restorePendings();
      return held.map((one) => {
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
      });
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
      return effects.openEffects().map((one) => ({
        kind: "effect" as const,
        id: one.ref.id,
        origin: {
          session: one.proposal.origin?.session,
          fingerprint: one.proposal.inputFingerprint,
          startedAtMs: one.preparedAtMs,
        },
        why: `${one.proposal.summary} was dispatched but its outcome is unknown`,
      }));
    },
  });
}

export async function runtimeAcceptInjection(
  scope: Pick<RuntimeScope, "cells" | "delivery" | "runtime">,
  acceptInput: {
      readonly envelope: ExactRef<"envelope">;
      readonly accepted: boolean;
    },
): Promise<InjectionReceipt | undefined> {
  const { cells, delivery } = scope;

  assertReady(cells.state);
  const envelope = delivery.get(acceptInput.envelope);
  if (envelope.kind !== "inject") {
    throw createPrologueError(
      "DELIVERY_RECIPIENT_INVALID",
      "That envelope is not an injection; only injections land in a session's next turn.",
    );
  }
  const now = (await scope.runtime.readClock()).wallTimeMs;
  if (!acceptInput.accepted) {
    // **拒绝就是零注入。** 目标 Session 一个字没多。
    delivery.respond(acceptInput.envelope, false, now);
    return undefined;
  }
  const target = await scope.runtime.sessions.open(envelope.to);
  if (target === undefined) {
    throw createPrologueError(
      "SESSION_NOT_ACTIVE",
      "That injection's target session is gone; nothing was written.",
    );
  }
  // 经目标 Session **自己的**写入口收下——不直写它的账。
  return acceptSessionInjection({
    delivery,
    session: target,
    envelope: envelope.ref,
    nowMs: now,
  });
}
