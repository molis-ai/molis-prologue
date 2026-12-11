import { createEffectTreePause } from "./effect-tree-pause.js";
import { subagentResultMaterial } from "../../orchestration/core/index.js";
/**
 * **编排那一侧：子任务、会话簿记、投递与等待。**
 *
 * 这几张表只记这台 Runtime 的进程内事实，互相之间有依赖，所以顺序固定。
 */

import { admitEnvelopeScope, boardAllows, createSessionCreatorLinks, type BoardAccess, sameSessionTree, type SessionTreeEdgeSource, type StoredSessionLink } from "../../orchestration/core/index.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { isRuntimeReady, pushLedgerFailure } from "./runtime-support.js";
import { createSessionLifecycle, createSessionChildAccess, wasRunCancelled } from "../../session/core/index.js";
import { createModelResponses, validateAgainst, type JsonSchema } from "../../model/core/index.js";
import { createDeliveryBox, createNotifier, type StoredEnvelope } from "../../delivery/core/index.js";
import {
  type StoredSubagent,
  createSubagentRegistry,
  type StoredGoal,
  type StoredBoardRow,
  type StoredTask,
  createBackgroundRegistry,
  type StoredBackgroundTask,
  createWaitOwner,
  createWaitRetention,
  type StoredWait,
  type WaitSources,
  createGoalRegistry,
  createHeartbeatRegistry,
  createLocalQueue,
  createRunBoard,
  type LocalQueue,
} from "../../orchestration/core/index.js";

/** Queued work kinds the Runtime keeps for itself: the App's queue refuses them. */
const RUNTIME_QUEUE_PREFIX = "prologue:";
const WAIT_CHECK_KIND = `${RUNTIME_QUEUE_PREFIX}wait-check`;
import { armBoundedTimeout, createPrologueError, isPrologueError, mintRef } from "../../kernel/core/index.js";
import { createRegistryStore } from "../../runtime/core/index.js";
import { createChildStartBarrier } from "../../orchestration/core/index.js";
import { createContinuationDriver } from "../../orchestration/core/index.js";
import { createContinuationMaterial } from "../../delivery/core/index.js";
import type { ConditionCheckers } from "../../orchestration/core/index.js";
import { createParkedRuns } from "../../orchestration/core/index.js";
import { releaseSessionPackBinding } from "../../scenario-pack/core/index.js";
import type { Effect, EffectChain, Pending } from "../../effect-policy/core/index.js";

/**
 * 子任务登记：并发名额、谱系深度、落盘账、起始闸，以及登记表本身。
 *
 * 名额和谱系是**一台 Runtime 一份**：每一层派出都改同一份，不能每层重置后绕过上限。
 */
export function assembleSubagents(
  scope: Pick<
    RuntimeScope,
    | "cells"
    | "effects"
    | "input"
    | "ledgerFailures"
    | "random"
    | "recordAudit"
    | "store"
    | "dispatchHold"
    | "runtimeConfig"
  >,
): Pick<
  RuntimeScope,
  | "subagentConcurrent"
  | "subagentLineage"
  | "subagentParents"
  | "subagentRowsUnreadable"
  | "lineageUnknown"
  | "subagentStore"
  | "childStartBarrier"
  | "subagentRegistry"
  | "sessionLinks"
  | "sessionTreeEdges"
  | "effectTreePause"
> {
  const { input, cells, ledgerFailures, store, random, effects, recordAudit } = scope;

  /**
   * 并发名额 Runtime 共享。每一层派出都改这一份，不能每层重置后绕过上限。
   * 深度按谱系记在 session id 上，根运行是 0，一次真实派出是父深度 + 1。
   */
  const subagentConcurrent = { running: 0 };
  const subagentLineage = new Map<string, number>();
  /**
   * A dispatched child's parent Session, noted when the child Session is forked: the child's first run freezes before the
   * registry holds its row, and its lineage (who it may read Session memory from) must already name its parent.
   */
  const subagentParents = new Map<string, string>();
  const subagentRowsUnreadable = new Map<string, string | undefined>();
  const subagentStore = createRegistryStore<StoredSubagent>({ store, kind: "subagents" });
  /**
   * 已经派出去的那几个子运行。**一台 Runtime 一本**——同一个父
   * Session/Run 下同一个子键只出一个；展示键撞车的两个父亲不共用。
   */
  const childStartBarrier = createChildStartBarrier();
  // Only an unknown write keeps a child in reconciliation: an unknown read changes nothing outside (floor #3). A stored effect
  // of this session that could not be read and may be such a write counts as one until the App clears it.
  //
  // 说不清的和板上那一道（`unknownWritesCheck`）一样算有：整本效果账读不出、读不出的那一条说不出归属、会话树表整张读不出
  // 时还开着任何一笔未知写——这几种每一个孩子都按有。会话树里单独坏了一行（`unplaced` 里点了名的会话）要按树根认，登记表
  // 投影这里拿不到完整的树（取树会回头刷新投影），没有跟上，见未做清单。
  const sessionNeedsReconcile = (sessionId: string): boolean => {
    const unreadable = (effects.unreadableRecords?.() ?? []).filter((one) => one.unknownOutcome);
    const writes = effects.openEffects().filter((one) => one.proposal.kind !== "read");
    if (effects.effectRecoveryIssue !== undefined || unreadable.some((one) => one.session === undefined)) return true;
    if (sessionTreeEdges.unplaced?.() === "any" && (writes.length > 0 || unreadable.length > 0)) return true;
    return writes.some((one) => one.proposal.origin?.session === sessionId) || unreadable.some((one) => one.session === sessionId);
  };
  const subagentRegistry = createSubagentRegistry({
    newId: () => {
      cells.nextId += 1;
      return `sub-${cells.nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
    },
    now: async () => (await input.host.readClock()).monotonicMs,
    // 等待只在超时上挂一个定时器（叫醒由登记表自己的事件来），叫醒或返回时收掉。**只有这一处用定时器**，
    // 时刻本身仍然走 Host 的钟。
    sleep: (ms: number, signal?: AbortSignal) =>
      new Promise<void>((resolve) => {
        if (signal?.aborted === true) return resolve();
        // 超过 JS 定时器上限的分段挂（`armBoundedTimeout`），不会立刻触发。
        const disarm = armBoundedTimeout(ms, resolve, { keepAlive: true });
        signal?.addEventListener("abort", () => { disarm(); resolve(); }, { once: true });
      }),
    maxSteerChars: scope.runtimeConfig.orchestration.subagent.maxSteerChars,
    store: subagentStore,
    sessionNeedsReconcile,
    // 模型新建的那一种边（下面那张表）：和板上、停写同一份会话树。
    treeEdges: () => sessionLinks.edges(),
    onPersistFailure: (error) => {
      const entry = pushLedgerFailure(ledgerFailures, {
        kind: "ledger-write-failed",
        detail: "subagent-registry",
        code: (error as { code?: string } | undefined)?.code ?? "STORAGE_UNAVAILABLE",
      });
      try {
        recordAudit(entry);
      } catch {
        // 落点坏了不是业务失败。
      }
    },
  });
  /*
   * 模型新建的会话挂在建它的会话底下，和子任务登记落在同一个 Host 存储里（重启读回）。会话树的边 = 派出 + 模型新建。
   */
  const sessionLinks = createSessionCreatorLinks({ store: createRegistryStore<StoredSessionLink>({ store, kind: "session-links" }) });
  const sessionTreeEdges: SessionTreeEdgeSource = Object.assign(() => [...subagentRegistry.list(), ...sessionLinks.edges()], {
    // 读回时坏了那一行、不知道挂在谁底下的会话：只给停写与未知写判定收紧用（`session-tree.ts`）。
    // 子任务登记表有读不出的那一行时，那个孩子挂在谁底下不知道：每一条会话都按说不清算。
    unplaced: () => (subagentRowsUnreadable.size > 0 ? "any" : sessionLinks.unplaced()),
  });
  const lineageUnknown = (sessionId: string): boolean => subagentRowsUnreadable.size > 0 && !subagentLineage.has(sessionId) &&
    !sessionLinks.edges().some((edge) => edge.session.id === sessionId);
  /*
   * 一棵会话树里有结果未知的写时整棵树暂停改写（`effect-tree-pause.ts`）。派出之后看一眼有没有新的未知写，有就当场
   * 告诉那棵树里正在跑的 Run；收口之后投影跟着刷新，人确认已经发生的告诉它们别再做。
   */
  const effectTreePause = createEffectTreePause({ effects, edges: sessionTreeEdges });
  // 派出前最后一道：这一笔所在的会话树里有结果未知的写就先停着（会话之间的投递照常，见 `pausedNotice`）。
  scope.dispatchHold.current = (effect) => {
    const session = effect.proposal.origin?.session;
    const subject = effect.proposal.subject;
    return session === undefined ? undefined
      : effectTreePause.pausedNotice(session, { name: subject.what === "tool" ? subject.name : subject.what, kind: effect.proposal.kind });
  };
  const originalReconcile = effects.reconcile.bind(effects);
  const originalDispatch = effects.dispatch.bind(effects);
  const originalClearUnreadable = effects.clearUnreadable?.bind(effects);
  Object.assign(effects, {
    // 一条读不出的记录收了口：和 `reconcile` 一样记审计（被拒的那次也记），投影跟着刷新（它挂着的停写下一次过门就放行）。
    ...(originalClearUnreadable === undefined ? {} : {
      clearUnreadable: async (ref: Parameters<NonNullable<EffectChain["clearUnreadable"]>>[0], proof?: Parameters<NonNullable<EffectChain["clearUnreadable"]>>[1]) => {
        const said = `${ref.kind} ${ref.id} (unreadable): ${proof?.kind ?? "no proof"}`;
        const record = effects.unreadableRecords?.().find((one) => one.kind === ref.kind && one.id === ref.id);
        try {
          await originalClearUnreadable(ref, proof);
        } catch (error) {
          recordAudit({ kind: "effect-reconciled", seq: 0, detail: `${said} -> refused`, ...(isPrologueError(error) ? { code: error.code } : {}) });
          throw error;
        }
        // 人确认已经发生的：和 `reconcile` 一样告诉那棵树里正在跑的 Run 别再做一遍。
        if (record?.unknownOutcome === true && proof?.kind === "person-confirmed-happened") effectTreePause.settledUnreadable(record);
        subagentRegistry.refreshCurrentProjection();
        recordAudit({ kind: "effect-reconciled", seq: 0, detail: `${said} -> cleared` });
      },
    }),
    dispatch: async (
      ref: Parameters<EffectChain["dispatch"]>[0],
      request: Parameters<EffectChain["dispatch"]>[1],
    ) => {
      try {
        return await originalDispatch(ref, request);
      } finally {
        effectTreePause.announce();
      }
    },
    reconcile: async (
      ref: Parameters<EffectChain["reconcile"]>[0],
      proof: Parameters<EffectChain["reconcile"]>[1],
    ) => {
      // 审计分得清「Host 回执」「已知没发生」「人确认已经发生」：哪一种证明、收成了什么；被拒的那次也记。
      let result: Awaited<ReturnType<EffectChain["reconcile"]>>;
      try {
        result = await originalReconcile(ref, proof);
      } catch (error) {
        recordAudit({ kind: "effect-reconciled", seq: 0, detail: `effect ${ref.id}: ${proof.kind} -> refused`,
          ...(isPrologueError(error) ? { code: error.code } : {}) });
        throw error;
      }
      subagentRegistry.refreshCurrentProjection();
      if (result.state !== "reconcile-required") effectTreePause.settled(result);
      recordAudit({ kind: "effect-reconciled", seq: 0,
        detail: `effect ${result.ref.id}: ${proof.kind} -> ${result.state}${result.confirmedBy === undefined ? "" : " (confirmed by person)"}` });
      return result;
    },
  });
  return {
    subagentConcurrent,
    subagentLineage,
    subagentParents,
    subagentRowsUnreadable,
    lineageUnknown,
    subagentStore,
    childStartBarrier,
    subagentRegistry,
    sessionLinks,
    sessionTreeEdges,
    effectTreePause,
  };
}

/**
 * 会话簿记（知道的、跑着的、恢复中的、正在起的）、Goal、任务板、心跳、本机队列。
 *
 * 这几张表只记**这台 Runtime 的进程内事实**；落盘的那部分在 `restoreDurableState` 里读回来。
 */
export function assembleSessionState(
  scope: Pick<
    RuntimeScope,
    | "cells"
    | "effects"
    | "input"
    | "random"
    | "receipt"
    | "store" | "sessionPacks" | "activePackBindings" | "providedExecutorNames" | "runtime" | "sessionDynamicTools" | "subagentLineage" | "subagentParents" | "runPermissions"
    | "runtimeConfig"
  >,
): Pick<
  RuntimeScope,
  | "sessionLifecycle"
  | "knownSessions"
  | "liveRuns"
  | "recoveringSessions"
  | "parkedRuns"
  | "runSeals"
  | "startingSessions"
  | "domainId"
  | "goals"
  | "boards"
  | "boardWatching"
  | "heartbeats"
  | "queue"
  | "modelResponses"
> {
  const { input, receipt, cells, store, random, effects } = scope;

  /**
   * 这台 Runtime 上建过或打开过的 Session。
   *
   * 投递用它判「收件人存在且有权」。**按身份隔离的存储已经保证了
   * 打不开别人的 Session**，所以这里只需要「见过没见过」。
   */
  const sessionLifecycle = createSessionLifecycle({
    onEphemeralReleased: (id) => {
      const releasedPack = scope.sessionPacks.get(id);
      scope.sessionPacks.delete(id);
      if (releasedPack !== undefined) {
        releaseSessionPackBinding({
          released: releasedPack,
          remaining: scope.activePackBindings(),
          providedExecutorNames: scope.providedExecutorNames,
          characters: scope.runtime.characters,
        });
      }
      scope.sessionDynamicTools.delete(id);
      scope.subagentLineage.delete(id);
      scope.subagentParents.delete(id);
      void scope.runPermissions?.forgetSession(id);
    },
  });
  const knownSessions = new Set<string>();
  /**
   * 这一次进程里还没对外发布终态的 Run。
   *
   * 模型和 Agent 都从 Session 的 `track` 进来，终态（含 tripped）离开。
   * 跨进程那一半由 Session 的未结束记录提供；这里不猜旧进程还在不在。
   */
  const liveRuns = new Map<string, { session: string; startedAtMs: number }>();
  const recoveringSessions = new Set<string>();
  const parkedRuns = createParkedRuns();
  const runSeals = new Map<string, () => Promise<void>>();
  const startingSessions = new Map<string, number>();
  const domainId = () => nextDomainId(cells, random);
  /**
   * Goal 落盘。
   *
   * **跨进程还在**是这一册的完成门：一张只活在内存里的 Goal 表，重启
   * 之后人昨天定下的目标就没了。装配根在这里把真的那份存储接上去，
   * `orchestration` 那一侧只认一个窄口（不然两个模块会成环）。
   */
  const goals = createGoalRegistry(
    createRegistryStore<StoredGoal>({ store, kind: "goals" }),
  );
  /**
   * 任务图落盘。**跨进程还在**是这一册的完成门，理由同 Goal。上界是 `config.orchestration.board`：App 直接调板也按它。
   * 裁已结束的步骤时留下还在等的等待盯着的那几步（等待登记在板之后才建，所以经 `boardWatching` 晚一点接上）。
   */
  const boardWatching: RuntimeScope["boardWatching"] = { of: () => new Set() };
  const boards = createRunBoard(
    domainId,
    createRegistryStore<StoredBoardRow>({ store, kind: "taskboards" }),
    scope.runtimeConfig.orchestration.board,
    (board) => boardWatching.of(board),
  );
  /**
   * 进程还在时按节奏续上原会话。
   *
   * **三个口都窄**：活没活着只有装配根答得出；「还有几笔结果未知」问
   * 的是同一条副作用链（不是另开一本账）；定时器由环境给——时钟是
   * Host 的，这一册两样都不自己造。
   */
  const heartbeats = createHeartbeatRegistry({
    newId: () => {
      cells.nextId += 1;
      return `${cells.nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
    },
    alive: () => isRuntimeReady(cells),
    unsettled: () => effects.openEffects().length,
    // **不拖住进程退出。** 一条五分钟的心跳不该让 CI 多等五分钟。超过 24.85 天的延时分段挂接，不会立刻触发。
    arm: armBoundedTimeout,
  });
  /**
   * 本机后台队列。**跨重启还在**，所以它落盘，而且用**墙钟**——
   * 单调钟一重启就从头开始，「今晚三点」会变成「开机三小时后」。
   */
  const localQueue = createLocalQueue({
    newId: () => {
      cells.nextId += 1;
      return `${cells.nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
    },
    now: async () => (await input.host.readClock()).wallTimeMs,
    // **照实说**：这台 Host 在窗口关掉之后还在不在，只有它自己知道。
    detached: () => receipt.manifest.detached,
    runner: async (task, signal) => {
      if (input.onQueuedWork === undefined) {
        throw createPrologueError(
          "RUNTIME_OPTIONS_INVALID",
          "This Runtime has no queued-work runner; nothing was run.",
        );
      }
      await input.onQueuedWork(task, signal);
    },
    arm: armBoundedTimeout,
    // **跨重启还在**是这一册的完成门，所以它落盘，理由同任务图。
    store: createRegistryStore<StoredTask>({ store, kind: "queued-tasks" }),
  });
  // The App's queue takes the App's kinds; the prefix "prologue:" is the Runtime's own (the wait checks run in their own lane).
  const appQueue: LocalQueue = {
    ...localQueue,
    enqueue: (task, options) => {
      if (task.work.kind.startsWith(RUNTIME_QUEUE_PREFIX)) {
        return Promise.reject(createPrologueError("QUEUE_KIND_RESERVED", `Queued work kinds starting with "${RUNTIME_QUEUE_PREFIX}" are the Runtime's own.`));
      }
      return localQueue.enqueue(task, options);
    },
  };
  /**
   * 浏览器与桌面控制。**不落盘**：一台开着的浏览器跨不过重启，把它的
   * 引用写下来，下一个进程读回来的会是一个指向不存在窗口的目标。
   *
   * 派出走的是同一条 `effects` 链，所以「关掉 Runtime 之后动作为零」
   * 不用在这一册再写一遍——封口之后链本身就不派了。
   */
  const modelResponses = createModelResponses(input.host);
  return {
    sessionLifecycle, knownSessions,
    liveRuns,
    recoveringSessions,
    parkedRuns,
    runSeals,
    startingSessions,
    domainId,
    goals,
    boards,
    boardWatching,
    heartbeats,
    queue: appQueue,
    modelResponses,
  };
}

/**
 * 通知投递、后台命令、等待登记。
 *
 * 等待登记依赖板和投递，所以排在它们之后；三者在这里互相接上，重启后的读回在
 * `restoreDurableState` 里做。
 */
export function assembleDeliveryAndWaits(
  scope: Pick<
    RuntimeScope,
    | "sessionLifecycle"
    | "boards"
    | "boardWatching"
    | "domainId"
    | "effects"
    | "input"
    | "knownSessions"
    | "liveRuns"
    | "recordAudit"
    | "runtimeConfig"
    | "startingSessions"
    | "store"
    | "subagentRegistry"
    | "subagentParents"
    | "sessionTreeEdges"
    | "sessionLinks"
    | "runPermissions"
    | "ledgerFailures"
    | "runtime"
    | "receipt"
    | "cells"
    | "random"
  >,
): Pick<
  RuntimeScope,
  | "checkLane"
  | "notifier"
  | "delivery"
  | "clockMs"
  | "background"
  | "purgeOrchestrationRecords"
  | "waits"
  | "cancelRunWaits"
  | "queueWaitBoardSettle"
  | "lineageOf"
  | "toldTasks"
  | "continuations"
  | "detachSubscriptions"
> {
  const {
    input, runtimeConfig, store, recordAudit, subagentRegistry, knownSessions, domainId, boards, effects, ledgerFailures, receipt, cells, random,
  } = scope;

  /**
   * 投递只在**同一个 App 主人**内。收件人必须是这台 Runtime 上活着的
   * Session——不存在、已关、越权都在发出前拒绝，不入队再退。
   */
  /**
   * 终态通知。**引擎发**，App 只决定弹不弹。
   *
   * 档位走配置（默认关）；落点是 App 传进来的那个进程内回调——
   * 任意网址在 `notify` 那一侧就拒了，这里没有第二条路。
   */
  const notifier = createNotifier({
    level: runtimeConfig.delivery.notify,
    ...(input.onRunSettled === undefined ? {} : { sink: input.onRunSettled }),
    onFailure: (error: unknown) => {
      /*
       * **通知发不出去不改 Run 的终态。**
       *
       * 记进审计，和落账失败同一条路——那件事同样是「附加物没做成」，
       * 而不是「这一跑没做成」。
       */
      try {
        recordAudit({
          kind: "notify-failed",
          seq: 0,
          detail: (error as { message?: string } | undefined)?.message ?? "notify failed",
          code: (error as { code?: string } | undefined)?.code ?? "NOTIFY_SINK_UNTYPED",
        });
      } catch {
        // 落点坏了不是业务失败。
      }
    },
  });

  const delivery = createDeliveryBox({
    newId: domainId,
    // Envelopes outlive the process, like the task boards: a request and the wait on it survive a restart.
    store: createRegistryStore<StoredEnvelope>({ store, kind: "envelopes" }),
    // 这台 Runtime 上建过或打开过的 Session 才收得到信（模型寄信 / 注入时，盘上在的会话先由 `surfaces.ts` 认下，OM-C16）。
    // **一个从没见过的引用不该收信**——那要么是打错了，要么是别的应用的。
    canReceive: (session) => knownSessions.has(session.id) || (scope.sessionLifecycle.ephemeral(session.id) !== undefined && scope.sessionLifecycle.ephemeral(session.id) !== "purged"),
    // agents 受众的信只在同一作用域里走（同一棵会话树，或同在一张图上持有步骤）；带了说不准的位置也不入队。
    admitScope: (request, original) => admitEnvelopeScope(boards, input.boardAccess, request, original,
      (a, b) => sameSessionTree(a, b, scope.sessionTreeEdges()), input.sessionsReach),
    limits: runtimeConfig.delivery,
  });
  const clockMs = async (): Promise<number> => (await input.host.readClock()).wallTimeMs;
  /**
   * Background commands, as the sessions that started them know them. Kept across a restart, so a session waiting
   * on one learns it was cut off rather than waiting for ever.
   */
  const background = createBackgroundRegistry({
    host: {
      wait: (id) => input.host.waitBackgroundCommand(id),
      read: (id, cursor) => input.host.readBackgroundOutput({ commandId: id, ...(cursor === undefined ? {} : { cursor }) }),
      cancel: (id) => input.host.cancelCommand(id),
    },
    now: clockMs,
    limits: runtimeConfig.background,
    store: createRegistryStore<StoredBackgroundTask>({ store, kind: "background-tasks" }),
  });
  /**
   * The external conditions' looks: the local queue, in a lane of the Runtime's own (`prologue:wait-check`), apart from the
   * App's queued work so a slow checker never holds that up. An entry holds the wait, the looks' generation and when it is due.
   */
  const checkLane = createLocalQueue({
    newId: () => {
      cells.nextId += 1;
      return `${cells.nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
    },
    now: clockMs,
    detached: () => receipt.manifest.detached,
    runner: async (task) => {
      const { wait, generation } = task.work.payload as { wait?: unknown; generation?: unknown };
      if (typeof wait === "string" && typeof generation === "number") await waits.runCheck({ wait, generation, dueAtMs: task.dueAtMs });
    },
    arm: armBoundedTimeout,
    store: createRegistryStore<StoredTask>({ store, kind: "wait-checks" }),
  });
  /** Steps waiting for a group of things — commands, answers, other steps, questions — with their runs over. */
  const waitStore = createRegistryStore<StoredWait>({ store, kind: "waits" });
  const sessionAccess = createSessionChildAccess(store, scope.sessionLifecycle, () => {
    if ((cells.state !== "starting" && cells.state !== "ready") || cells.stopping === true || cells.shutdownPromise !== undefined) throw createPrologueError("RUNTIME_NOT_READY", "Runtime is closed.");
  });
  const waitOwner = createWaitOwner({
    // 登记时先按检查器自己给的 schema 核参数，再轮到它自己的规则。
    ...(input.conditionCheckers === undefined ? {} : { checkers: checkedAgainstParams(input.conditionCheckers) }),
    checkLane: {
      enqueue: async ({ key, session, dueAtMs, wait, generation }) => {
        await checkLane.enqueue({ key, sessionRef: session, work: { kind: WAIT_CHECK_KIND, payload: { wait, generation } }, dueAtMs, maxAttempts: 1 });
      },
    },
    newId: domainId,
    now: clockMs,
    limits: runtimeConfig.waits,
    store: waitStore,
    // The step's side: its wait reference and continuation, written on the board before the wait and settled after it.
    board: {
      arm: ({ scope: at, wait, target, auto, ends }) => boards.armWait({ ref: mintRef("task-board", at.board), scope: { node: at.node, generation: at.generation }, wait, target, auto,
        ...(ends === undefined ? {} : { ends }) }),
      settle: ({ board, node, wait, outcome, onFailure, reason, atMs }) => boards.settleWait({ ref: mintRef("task-board", board), nodeId: node, wait, outcome, onFailure,
        ...(reason === undefined ? {} : { reason }), ...(atMs === undefined ? {} : { atMs }) }),
      // Going on early with onEarlyContinue "cancel": the step ends cancelled, and a subagent still working on it is stopped.
      // The wait's own note says why; the step only records that it ended cancelled.
      cancelStep: async ({ board, node }) => {
        const ref = mintRef("task-board", board);
        const step = boards.get(ref).nodes.find((one) => one.id === node);
        if (step === undefined || ["succeeded", "failed", "cancelled"].includes(step.state)) return;
        const holder = step.assignee?.kind === "session" ? step.assignee.id : undefined;
        await boards.transition({ ref, nodeId: node, to: "cancelled" });
        const child = holder === undefined ? undefined : subagentRegistry.list().find((one) => one.session.id === holder && one.state === "running");
        if (child !== undefined) await subagentRegistry.cancel(child.ref).catch(() => undefined);
      },
    },
    sources: waitSources(background, delivery, boards, effects, subagentRegistry, scope.subagentParents, input.boardAccess),
  }, { access: sessionAccess, retention: createWaitRetention(waitStore), wasRunCancelled: (session, run) => wasRunCancelled(store, session, run) });
  const waits = waitOwner.registry;
  // A finished step a waiting wait watches stays on its board until that wait has seen how it ended (`keepFinished` boards).
  scope.boardWatching.of = (board) => new Set(waits.list({ states: ["waiting"] })
    .flatMap((wait) => wait.on.flatMap((condition) => condition.kind === "node" && condition.board === board ? [condition.node] : [])));
  /*
   * 事件一来就复查等待。**没有在等的就不查**；一阵事件里已经排着一次没开始的，就不再多排一次——排着的那一次开始
   * 时读的是最新的事实（OM-C16）。按条件精准唤醒要等待那一册自己建索引，这里只省掉空转。
   */
  let recheckQueued = false;
  const recheckWaits = (): void => {
    if (recheckQueued || waits.list({ states: ["waiting"] }).length === 0) return;
    recheckQueued = true;
    void clockMs().then((at) => { recheckQueued = false; return waits.check(at); }, (error: unknown) => { recheckQueued = false; throw error; })
      .catch(() => undefined);
  };
  const unsubs: Array<() => void> = [
    background.subscribe((event) => { if (event.type === "ended") recheckWaits(); }),
    delivery.subscribe(() => { recheckWaits(); }),
    boards.subscribe(() => { recheckWaits(); }),
    effects.pendings.subscribe(() => { recheckWaits(); }),
  ];
  const lineageOf = (id: string) => sessionLineage(subagentRegistry, scope.subagentParents, id);
  const toldTasks = new Set<string>();
  unsubs.push(waits.subscribe((event) => {
    if (event.type !== "settled") return;
    event.wait.on.forEach((condition, index) => {
      const seen = event.wait.observations[index]?.status;
      if (condition.kind === "command" && (seen === "satisfied" || seen === "failed")) toldTasks.add(condition.task);
    });
  }));
  /** Once a step's wait is over, who goes on with it and how (docs/slices/taskboard-collaboration.md, 接续). */
  const continuations = createContinuationDriver({
    // A continuation starts or feeds a turn: an archived session takes none, so the App is not asked for one.
    authorizeSession: (session) => sessionAccess.authorize(session, { active: true }),
    boards,
    waits,
    // The wait's word goes into the session's next turn the way a subagent's report does: delivered, then taken in by
    // the session's own write entry (once per key).
    material: createContinuationMaterial({ delivery, sessions: { open: ref => scope.runtime.sessions.open(ref) }, access: sessionAccess, clockMs }),
    // The subagents whose runs worked on a step, once they ended: their reports as the writeback words them, under its key.
    reportsOf: async (board, node) => {
      let nodes: ReturnType<typeof boards.get>["nodes"];
      try {
        nodes = boards.get(mintRef("task-board", board)).nodes;
      } catch (error) {
        if (isPrologueError(error) && error.code === "TASKBOARD_NOT_FOUND") return [];
        throw error;
      }
      const step = nodes.find((one) => one.id === node);
      const runs = new Set((step?.attempts ?? []).flatMap((one) => (one.run === undefined ? [] : [one.run.id])));
      const out: ReturnType<typeof subagentResultMaterial>[] = [];
      for (const child of subagentRegistry.list().filter((one) => runs.has(one.run.id))) {
        const report = await (subagentRegistry.settledOf(child.ref) ?? Promise.resolve(subagentRegistry.reportOf(child.ref)));
        if (report !== undefined) out.push(subagentResultMaterial(child, report));
      }
      return out;
    },
    ...(input.collaborationHost === undefined ? {} : { host: input.collaborationHost }),
    // A session runs one round at a time: a start is asked for only once it has none going or starting.
    sessionBusy: (session) => scope.startingSessions.has(session) || [...scope.liveRuns.values()].some((run) => run.session === session),
    onFailure: (what, error) => {
      pushLedgerFailure(ledgerFailures, {
        kind: "continuation-failed",
        detail: `${what}: ${(error as Error | undefined)?.message ?? "unknown reason"}`,
        ...(isPrologueError(error) ? { code: error.code } : {}),
      });
    },
  });
  unsubs.push(boards.subscribe((event) => {
    if (event.type === "wait" && event.state === "eligible") {
      void continuations.push(event.board, event.nodeId).catch((error: unknown) => {
        pushLedgerFailure(ledgerFailures, { kind: "continuation-failed", detail: `continuation-push: ${(error as Error | undefined)?.message ?? "unknown reason"}`,
          ...(isPrologueError(error) ? { code: error.code } : {}) });
      });
    }
  }));
  const detachSubscriptions = (): void => { for (const off of unsubs.splice(0)) off(); };
  /** 一条会话被清除：编排这边记着它的都删——它的等待，以及它在会话树里挂靠的那几行（作为被建的、作为建它的）。 */
  const purgeOrchestrationRecords: RuntimeScope["purgeOrchestrationRecords"] = async (ref, current) => {
    await waitOwner.purgeSession(ref, current);
    await scope.sessionLinks.purge(ref.id, current);
    await scope.runPermissions?.forgetSession(ref.id);
  };
  return {
    checkLane, notifier, delivery, clockMs, background,
    waits, cancelRunWaits: waitOwner.cancelRunWaits, queueWaitBoardSettle: waitOwner.queueBoardSettle, purgeOrchestrationRecords, lineageOf, toldTasks, continuations, detachSubscriptions,
  };
}

/** Where the wait registry looks at what it waits on: each owner's own read, nothing copied. */
function waitSources(background: RuntimeScope["background"], delivery: RuntimeScope["delivery"], boards: RuntimeScope["boards"],
  effects: RuntimeScope["effects"], subagentRegistry: RuntimeScope["subagentRegistry"], parents: ReadonlyMap<string, string>,
  access: BoardAccess | undefined): WaitSources {
  return {
    // A step on another board: the App's board rule says whether this session may read it.
    readsBoard: (session, board) => boardAllows(access, { session: mintRef("session", session) }, board, "read"),
    // A run's wait reaches its own session, the ones it descends from, and every subagent below it.
    related: (session) => {
      const children = subagentRegistry.list();
      const below = new Set([session]);
      for (let grew = true; grew; ) {
        grew = false;
        for (const child of children) {
          if (below.has(child.parentSession.id) && !below.has(child.session.id)) { below.add(child.session.id); grew = true; }
        }
      }
      return new Set([...sessionLineage(subagentRegistry, parents, session), ...below]);
    },
    command: (id) => background.get(id),
    commandOutput: (id, cursor, match, errCursor) => background.peek(id, cursor, match, errCursor),
    envelope: (id) => {
      try {
        const one = delivery.get(mintRef("envelope", id));
        return { state: one.state, from: one.from.id, to: one.to.id };
      } catch {
        return undefined;
      }
    },
    replyTo: (id) => {
      let asked;
      try { asked = delivery.get(mintRef("envelope", id)); } catch { return undefined; }
      const reply = delivery.list({ to: asked.from }).find((one) => one.inReplyTo?.id === id);
      return reply === undefined ? undefined : { id: reply.ref.id };
    },
    holds: (board, node, wait) => {
      try {
        return boards.get(mintRef("task-board", board)).nodes.find((one) => one.id === node)?.wait?.ref.id === wait;
      } catch {
        return false;
      }
    },
    // A step holder's question: an open one of its session, never an approval (that is the decision of its own effect).
    question: (board, node) => {
      let step;
      try { step = boards.get(mintRef("task-board", board)).nodes.find((one) => one.id === node); } catch { return undefined; }
      if (step?.assignee?.kind !== "session") return undefined;
      const asked = effects.pendings.openOf(step.assignee.id).filter((one) => one.kind !== "effect-approval").sort((a, b) => b.preparedAtMs - a.preparedAtMs)[0];
      return asked === undefined ? undefined : { id: asked.ref.id, revision: 1, askedAtMs: asked.preparedAtMs };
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
    node: (board, node) => {
      try {
        const found = boards.get(mintRef("task-board", board)).nodes.find((one) => one.id === node);
        return found === undefined ? undefined : { state: found.state, ...(found.endedAtMs === undefined ? {} : { endedAtMs: found.endedAtMs }),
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

function nextDomainId(cells: Pick<RuntimeScope["cells"], "nextId">, random: RuntimeScope["random"]): string {
  cells.nextId += 1;
  return `${cells.nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
}

function sessionLineage(subagentRegistry: RuntimeScope["subagentRegistry"], parents: ReadonlyMap<string, string>, sessionId: string): Set<string> {
    const seen = new Set([sessionId]);
    for (let id: string | undefined = sessionId; id !== undefined; ) {
      const at: string = id;
      id = subagentRegistry.list().find((one) => one.session.id === at)?.parentSession.id ?? parents.get(at);
      if (id === undefined || seen.has(id)) break;
      seen.add(id);
    }
    return seen;
}

/**
 * 登记等待时先按检查器自己给的 schema 核参数（宽容：认不得的关键字不管），对上了才轮到它自己的规则。
 *
 * 逐项转给 App 的那一份，不展开它：App 的检查器可能是一个类的实例，展开会丢掉原型上的方法。
 */
function checkedAgainstParams(checkers: ConditionCheckers): ConditionCheckers {
  return {
    describe: (id, version) => {
      const descriptor = checkers.describe(id, version);
      const schema = descriptor?.params;
      if (descriptor === undefined || schema === undefined) return descriptor;
      return {
        readOnly: descriptor.readOnly,
        params: schema,
        checkParams: (params) => {
          const bad = validateAgainst(params, schema as JsonSchema);
          if (bad.length > 0) return bad.slice(0, 3).map((one) => `${one.path}: ${one.why}`).join("; ");
          return descriptor.checkParams(params);
        },
      };
    },
    ...(checkers.list === undefined ? {} : { list: () => checkers.list?.() ?? [] }),
    check: (request, signal) => checkers.check(request, signal),
  };
}
