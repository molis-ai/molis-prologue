import { createEffectTreePause } from "./effect-tree-pause.js";
import { sessionLineage, waitSources, checkedAgainstParams, stepReports, prepareWaitStepCancellation } from "../../orchestration/core/index.js";
/**
 * **编排那一侧：子任务、会话簿记、投递与等待。**
 *
 * 这几张表只记这台 Runtime 的进程内事实，互相之间有依赖，所以顺序固定。
 */

import { admitEnvelopeScope, assertModelEnvelopeReach, createSessionCreatorLinks, sameSessionTree, type SessionTreeEdge, type StoredSessionLink } from "../../orchestration/core/index.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { pushLedgerFailure } from "./runtime-support.js";
import { createSessionLifecycle, createSessionChildAccess, createThinkingStore, wasRunCancelled } from "../../session/core/index.js";
import { createModelResponses } from "../../model/core/index.js";
import { assertReady } from "./runtime-support.js";
import { createAppDelivery, createDeliveryBox, envelopeStorage, createNotifier, type StoredEnvelope } from "../../delivery/core/index.js";
import {
  type StoredSubagent,
  sessionTreeView,
  unknownWritesCheck,
  unknownWriteSessions,
  createSubagentRegistry,
  type StoredBoardRow,
  type StoredTask,
  createBackgroundRegistry,
  type StoredBackgroundTask,
  createWaitOwner,
  createWaitRetention,
  type StoredWait,
  createLocalQueue,
  queueStorage,
  createRunBoard,
} from "../../orchestration/core/index.js";

/** Queued work kinds the Runtime keeps for itself: the App's queue refuses them. */
const RUNTIME_QUEUE_PREFIX = "prologue:";
const WAIT_CHECK_KIND = `${RUNTIME_QUEUE_PREFIX}wait-check`;
import { armBoundedTimeout, createPrologueError, isPrologueError, mintRef } from "../../kernel/core/index.js";
import { createRegistryStore } from "../../runtime/core/index.js";
import { createChildStartBarrier } from "../../orchestration/core/index.js";
import { createContinuationDriver } from "../../orchestration/core/index.js";
import { createContinuationMaterial } from "../../delivery/core/index.js";
import { createParkedRuns } from "../../orchestration/core/index.js";
import { releaseSessionPackBinding } from "../../scenario-pack/core/index.js";
import type { EffectChain } from "../../effect-policy/core/index.js";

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
    | "ownerDeliveryEffects"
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
  | "subagentRegistry" | "subagentPosts"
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
  const subagentRowsUnreadable: RuntimeScope["subagentRowsUnreadable"] = new Map();
  const subagentStore = createRegistryStore<StoredSubagent>({ store, kind: "subagents" });
  /**
   * 已经派出去的那几个子运行。**一台 Runtime 一本**——同一个父
   * Session/Run 下同一个子键只出一个；展示键撞车的两个父亲不共用。
   */
  const childStartBarrier = createChildStartBarrier();
  const writeHandoffs = new Map<string, SessionTreeEdge>();
  const unplacedHandoffs = new Set<string>();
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
    depthOf: session => subagentLineage.get(session),
    store: subagentStore,
    unknownWriteSessions: () => unknownWriteSessions(effects, sessionTreeEdges),
    // 和任务板、停写共用未知写的归属。交接关系只参与停写，不扩大可达范围。
    treeEdges: () => [...writeHandoffs.values(), ...sessionLinks.edges()],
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
  const sessionTreeEdges = Object.assign(() => [...subagentRegistry.links(), ...sessionLinks.edges()], {
    writeHandoffs,
    recordWriteHandoff(from: string, to: string | undefined) {
      if (to === undefined) unplacedHandoffs.add(from);
      else {
        unplacedHandoffs.delete(from);
        writeHandoffs.set(from, { session: { id: from }, parentSession: { id: to } });
      }
    },
    forgetWriteHandoff(id: string) {
      writeHandoffs.delete(id);
      unplacedHandoffs.delete(id);
    },
    // 读回时坏了那一行、不知道挂在谁底下的会话：只给停写与未知写判定收紧用（`session-tree.ts`）。
    // 子任务登记表有读不出的那一行时，那个孩子挂在谁底下不知道：每一条会话都按说不清算。
    unplaced() {
      const lost = subagentRowsUnreadable.size > 0 ? "any" : sessionLinks.unplaced();
      return lost === "any" || !unplacedHandoffs.size ? lost : new Set([...lost, ...unplacedHandoffs]);
    },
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
    return effectTreePause.pausedNotice(session,
      { name: subject.what === "tool" ? subject.name : subject.what, kind: effect.proposal.kind,
        system: scope.ownerDeliveryEffects.has(effect.ref.id) }, effect.proposal.origin?.run);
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
    subagentPosts: new Map(),
    subagentRegistry,
    sessionLinks,
    sessionTreeEdges,
    effectTreePause,
  };
}

/**
 * 会话簿记（知道的、跑着的、恢复中的、正在起的）、任务板、本机队列。
 *
 * 这几张表只记**这台 Runtime 的进程内事实**；落盘的那部分在 `restoreDurableState` 里读回来。
 */
export function assembleSessionState(
  scope: Pick<
    RuntimeScope,
    | "cells"
    | "input"
    | "random"
    | "receipt"
    | "store" | "sessionPacks" | "activePackBindings" | "runtime" | "sessionDynamicTools" | "subagentLineage" | "subagentParents" | "runPermissions"
    | "runtimeConfig" | "effects" | "sessionTreeEdges"
  >,
): Pick<
  RuntimeScope,
  | "sessionLifecycle"
  | "keptThinking"
  | "knownSessions"
  | "liveRuns"
  | "recoveringSessions"
  | "parkedRuns"
  | "runSeals"
  | "startingSessions"
  | "domainId"
  | "boards"
  | "boardWatching"
  | "queue"
  | "modelResponses"
> {
  const { input, receipt, cells, store, random } = scope;

  /**
   * 这台 Runtime 上建过或打开过的 Session。
   *
   * 投递用它判「收件人存在且有权」。**按身份隔离的存储已经保证了
   * 打不开别人的 Session**，所以这里只需要「见过没见过」。
   */
  const keptThinking = createThinkingStore<import("../../agent/core/index.js").ShownToModel>();
  const sessionLifecycle = createSessionLifecycle({
    onTransition: keptThinking.drop,
    onEphemeralReleased: (id) => {
      keptThinking.drop(id);
      const releasedPack = scope.sessionPacks.get(id);
      scope.sessionPacks.delete(id);
      if (releasedPack !== undefined) {
        releaseSessionPackBinding({
          released: releasedPack,
          remaining: scope.activePackBindings(),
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
  const liveRuns: RuntimeScope["liveRuns"] = new Map();
  const recoveringSessions = new Set<string>();
  const parkedRuns = createParkedRuns();
  const runSeals = new Map<string, () => Promise<void>>();
  const startingSessions = new Map<string, number>();
  const domainId = () => nextDomainId(cells, random);
  /**
   * 任务图落盘。**跨进程还在**是这一册的完成门。上界是 `config.orchestration.board`：App 直接调板也按它。
   * 裁已结束的步骤时留下还在等的等待盯着的那几步（等待登记在板之后才建，所以经 `boardWatching` 晚一点接上）。
   * 上一个跑这一步的那条会话还留着结果未知的写时，别的会话树开不了它；判定和重启恢复同一份（`unknownWritesCheck`）。
   */
  const boardWatching: RuntimeScope["boardWatching"] = { of: () => new Set() };
  const boards = createRunBoard(
    domainId,
    createRegistryStore<StoredBoardRow>({ store, kind: "taskboards" }),
    scope.runtimeConfig.orchestration.board,
    (board) => boardWatching.of(board),
    (last, next) => {
      if (!unknownWritesCheck(scope.effects, scope.sessionTreeEdges)(last)) return false;
      const { root } = sessionTreeView(scope.sessionTreeEdges);
      return root(last.session) !== root(next);
    },
  );
  /**
   * 本机后台队列。**跨重启还在**，所以它落盘，而且用**墙钟**——
   * 单调钟一重启就从头开始，「今晚三点」会变成「开机三小时后」。
   */
  const localQueue = createLocalQueue({
    deferWake: true,
    newId: () => {
      cells.nextId += 1;
      return `${cells.nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
    },
    now: async () => (await input.host.readClock()).wallTimeMs,
    retry: scope.runtimeConfig.orchestration.queueRetry,
    // **照实说**：这台 Host 在窗口关掉之后还在不在，只有它自己知道。
    detached: () => receipt.manifest.detached,
    runner: async (task, signal) => {
      if (input.onQueuedWork === undefined) {
        throw createPrologueError(
          "RUNTIME_OPTIONS_INVALID",
          "This Runtime has no queued-work runner; nothing was run.",
        );
      }
      return input.onQueuedWork(task, signal);
    },
    arm: armBoundedTimeout,
    // **跨重启还在**是这一册的完成门，所以它落盘，理由同任务图。
    store: queueStorage(createRegistryStore<StoredTask>({ store, kind: "queued-tasks" })),
  });
  /**
   * 浏览器与桌面控制。**不落盘**：一台开着的浏览器跨不过重启，把它的
   * 引用写下来，下一个进程读回来的会是一个指向不存在窗口的目标。
   *
   * 派出走的是同一条 `effects` 链，所以「关掉 Runtime 之后动作为零」
   * 不用在这一册再写一遍——封口之后链本身就不派了。
   */
  const modelResponses = createModelResponses(input.host);
  return {
    sessionLifecycle, keptThinking, knownSessions,
    liveRuns,
    recoveringSessions,
    parkedRuns,
    runSeals,
    startingSessions,
    domainId,
    boards,
    boardWatching,
    queue: localQueue,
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
    | "patterns"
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
  | "deliveryControl"
  | "delivery"
  | "clockMs"
  | "background"
  | "purgeOrchestrationRecords"
  | "waits"
  | "cancelRunWaits"
  | "queueWaitBoardSettle"
  | "lineageOf"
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
    store: envelopeStorage(createRegistryStore<StoredEnvelope>({ store, kind: "envelopes" })),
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
      read: (id, cursor, stderrCursor) => input.host.readBackgroundOutput({ commandId: id, ...(stderrCursor === undefined ? {} : { stderrCursor }), ...(cursor === undefined ? {} : { cursor }) }),
      cancel: (id) => input.host.cancelCommand(id),
    },
    now: clockMs,
    patterns: scope.patterns,
    limits: runtimeConfig.background,
    store: createRegistryStore<StoredBackgroundTask>({ store, kind: "background-tasks" }),
  });
  /**
   * The external conditions' looks: the local queue, in a lane of the Runtime's own (`prologue:wait-check`), apart from the
   * App's queued work so a slow checker never holds that up. An entry holds the wait, the looks' generation and when it is due.
   */
  const checkLane = createLocalQueue({
    deferWake: true,
    newId: () => {
      cells.nextId += 1;
      return `${cells.nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
    },
    now: clockMs,
    detached: () => receipt.manifest.detached,
    runner: async (task) => {
      const { wait, generation } = task.work.payload as { wait?: unknown; generation?: unknown };
      if (typeof wait !== "string" || typeof generation !== "number") return;
      try {
        await waits.runCheck({ wait, generation, dueAtMs: task.dueAtMs });
      } catch (error) {
        const code = isPrologueError(error) ? error.code : undefined;
        if (code === "CANCELLED" || code === "RUNTIME_NOT_READY" || code === "SESSION_NOT_ACTIVE" ||
            code === "TASKBOARD_NOT_FOUND" || code === "TASKBOARD_CONFLICT") {
          return { outcome: "skip" };
        }
        return { outcome: "retry" };
      }
    },
    arm: armBoundedTimeout,
    store: queueStorage(createRegistryStore<StoredTask>({ store, kind: "wait-checks" })),
  });
  /** Steps waiting for a group of things — commands, answers, other steps, questions — with their runs over. */
  const waitStore = createRegistryStore<StoredWait>({ store, kind: "waits" });
  const sessionAccess = createSessionChildAccess(store, scope.sessionLifecycle, () => {
    if ((cells.state !== "starting" && cells.state !== "ready") || cells.stopping === true || cells.shutdownPromise !== undefined) throw createPrologueError("RUNTIME_NOT_READY", "Runtime is closed.");
  });
  const deliveryControl = createAppDelivery({
    box: delivery,
    now: clockMs,
    active: () => assertReady(cells),
    authorize: ref => sessionAccess.authorize(ref, { active: true }),
    session: async ref => scope.sessionLifecycle.ephemeralHandle(ref.id) ?? scope.runtime.sessions.open(ref),
    reach(from, to, kind, original) {
      if (input.sessionsReach || original) {
        assertModelEnvelopeReach(boards, input.boardAccess, from, to,
          (a, b) => !input.sessionsReach || a === b || sameSessionTree(a, b, scope.sessionTreeEdges()),
          original, kind, input.sessionsReach);
      }
    },
  });
  const waitOwner = createWaitOwner({
    onCommandExitObserved: background.acknowledgeExit,
    ownsRun: (session, run) => scope.liveRuns.get(run)?.session === session,
    // 登记时先按检查器自己给的 schema 核参数，再轮到它自己的规则。
    ...(input.conditionCheckers === undefined ? {} : { checkers: checkedAgainstParams(input.conditionCheckers) }),
    checkLane: {
      enqueue: async ({ key, session, dueAtMs, wait, generation }) => {
        await checkLane.enqueue({ key, sessionRef: session, work: { kind: WAIT_CHECK_KIND, payload: { wait, generation } }, dueAtMs, maxAttempts: Number.MAX_SAFE_INTEGER });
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
      prepareStepCancellation: at => prepareWaitStepCancellation(boards, subagentRegistry, at),
    },
    sources: waitSources(background, delivery, boards, effects, subagentRegistry, scope.subagentParents, input.boardAccess),
  }, { access: sessionAccess, retention: createWaitRetention(waitStore), wasRunCancelled: (session, run) => wasRunCancelled(store, session, run) });
  const waits = waitOwner.registry;
  // A finished step a waiting wait watches stays on its board until that wait has seen how it ended (`keepFinished` boards).
  scope.boardWatching.of = waitOwner.watchedNodes;
  const recheckWaits = waitOwner.recheck;
  const unsubs: Array<() => void> = [
    background.subscribe((event) => { if (event.type === "ended") recheckWaits(); }),
    delivery.mailbox.subscribe(() => { recheckWaits(); }),
    boards.subscribe(() => { recheckWaits(); }),
    subagentRegistry.subscribe(event => { if (event.type === "settled") recheckWaits(); }),
    effects.pendings.subscribe(() => { recheckWaits(); }),
  ];
  const lineageOf = (id: string) => sessionLineage(subagentRegistry, scope.subagentParents, id);
  const continuations = createContinuationDriver({
    coalesceMs: runtimeConfig.orchestration.continuationCoalesceMs,
    // A continuation starts or feeds a turn: an archived session takes none, so the App is not asked for one.
    authorizeSession: (session) => sessionAccess.authorize(session, { active: true }),
    boards,
    waits,
    // The wait's word goes into the session's next turn the way a subagent's report does: delivered, then taken in by
    // the session's own write entry (once per key).
    material: createContinuationMaterial({ delivery, sessions: { open: ref => scope.runtime.sessions.open(ref) }, access: sessionAccess, clockMs }),
    // The subagents whose runs worked on a step, once they ended: their reports as the writeback words them, under its key.
    reportsOf: (board, node) => stepReports(boards, subagentRegistry, board, node),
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
  unsubs.push(() => continuations.close());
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
    scope.sessionTreeEdges.forgetWriteHandoff(ref.id);
    await scope.runPermissions?.forgetSession(ref.id);
  };
  return {
    checkLane, notifier, delivery, deliveryControl, clockMs, background,
    waits, cancelRunWaits: waitOwner.cancelRunWaits, queueWaitBoardSettle: waitOwner.queueBoardSettle, purgeOrchestrationRecords, lineageOf, continuations, detachSubscriptions,
  };
}

function nextDomainId(cells: Pick<RuntimeScope["cells"], "nextId">, random: RuntimeScope["random"]): string {
  cells.nextId += 1;
  return `${cells.nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
}
