import { childWaitLifecycle } from "../../orchestration/core/index.js";
import { assertChildInputAuthority } from "../../orchestration/core/index.js";
/**
 * **开始一次 Agent 运行的接线之一：这一次 Run 的协作者。**
 *
 * 只造**定义**（闭包和对象），开跑之前一次也不调用。
 */

import type { RuntimeScope } from "./runtime-scope.js";
import { isDefaultExecutor } from "../../character/core/index.js";
import { createSubagentTracker } from "../../orchestration/core/index.js";
import type { SessionPackBinding } from "../../scenario-pack/core/index.js";
import { type ModelEvent, type ModelMessage, assertParamsSupported } from "../../model/core/index.js";
import { createEvidenceLedger } from "../../observability/core/index.js";
import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { type Run, isTerminalRunState } from "../../session/core/index.js";
import { type AgentContextOptions, type SteerInput, createAgentControl, createInputHandling, createTodoList } from "../../agent/core/index.js";
import { objectiveJudge, subagentDispatcher } from "./surfaces.js";
import { subagentWriteback } from "./runtime-subagents.js";
import type { AgentLaunch, RunCells } from "./agent-run-launch.js";
import type { FrozenToolView } from "../../tool/core/index.js";
import { runningStepOf } from "../../orchestration/core/index.js";

function snapshotParentForSubagent(
  promptMessages: readonly ModelMessage[],
  context: AgentContextOptions | undefined,
): { readonly parentPromptMessages: readonly ModelMessage[]; readonly parentContext?: AgentContextOptions } {
  const parentPromptMessages = Object.freeze(promptMessages.map((m) => Object.freeze({ ...m })));
  if (context === undefined) return { parentPromptMessages };
  const parentContext: AgentContextOptions = Object.freeze({
    ...(context.projectTrusted === true ? { projectTrusted: true } : {}),
    ...(context.homeInstructions === undefined
      ? {}
      : { homeInstructions: Object.freeze(context.homeInstructions.map((one) => Object.freeze({ ...one }))) }),
    ...(context.nestedRules === undefined
      ? {}
      : { nestedRules: Object.freeze(context.nestedRules.map((one) => Object.freeze({ ...one }))) }),
  });
  return { parentPromptMessages, parentContext };
}

/**
 * **接线一：这一次 Run 的协作者。**
 *
 * 控制面（暂停 / 转向 / 睡眠 / 换模型）、证据账、待办、工具调用器、已提醒的记账、子任务写回和派出。
 * 它们都只是**定义**，开跑之前一次也不调用；彼此靠 `runCells` 和 `launch` 里晚一点才有的引用（`run`、
 * `packed`）连起来，所以那些读都放在闭包里，调用的时候它们早就有了。
 */
/** 这一跑看目录的视野：别的会话的包贡献的名字看不见，自己会话包里的登记钉在绑包那一刻那一份（见 `FrozenToolView`）。 */
function runToolView(launch: Pick<AgentLaunch, "visibleHere" | "installed">): FrozenToolView {
  return { visible: launch.visibleHere, pinned: launch.installed?.pack.tools?.map((one) => one.registration) ?? [] };
}

export function wireRunCollaborators(
  scope: Pick<
    RuntimeScope,
    | "runtime"
    | "input"
    | "domainId"
    | "runtimeConfig"
    | "ledgerFailures"
    | "live"
    | "systemTools" | "tools"
    | "selectAdapter"
    | "fireObserved"
    | "subagentConcurrent"
    | "subagentLineage"
    | "childStartBarrier"
    | "parkedRuns"
    | "subagentRegistry"
    | "boards"
    | "effects"
    | "delivery"
    | "buildInvoker" | "sessionPacks" | "sessionDynamicTools"
  >,
  launch: Pick<
    AgentLaunch,
    | "startInput" | "rootRef" | "session" | "start" | "promptMessages" | "input_context" | "agent" | "subagentOptions"
    | "config" | "heldCompactor" | "compactAboveTokens" | "windowTokens" | "continueWhenCompactionFails"
    | "frozenWorkspaces" | "frozen" | "lineageDepth" | "runEffects" | "packed" | "run" | "visibleHere"
    | "carried" | "knownKeys" | "installed" | "dynamicTools"
  >,
  runCells: RunCells,
): Pick<
  AgentLaunch,
  | "control"
  | "inputHandling"
  | "evidence"
  | "judgeAgainstObjective"
  | "todo"
  | "invoker"
  | "remindedSkills"
  | "remindedSubagents"
  | "writeback"
  | "parentIntent"
  | "dispatchChild"
> {
  const {
    runtimeConfig, live, systemTools, selectAdapter, fireObserved,
    subagentConcurrent, subagentLineage, childStartBarrier, subagentRegistry, boards, effects, parkedRuns,
    buildInvoker,
  } = scope;
  const {
    rootRef, session, start, subagentOptions, config, heldCompactor,
    compactAboveTokens, windowTokens, continueWhenCompactionFails, frozenWorkspaces, frozen,
    lineageDepth, runEffects, carried, knownKeys,
  } = launch; const subagentParent = snapshotParentForSubagent(launch.promptMessages, launch.input_context);

  runCells.requestRunCancel = async () => undefined;
  runCells.flushRunProgress = undefined;
  /*
   * 输入处理说明账。事件出口在 Run 开跑那一刻才有（和待办清单同一条路）；解析器绑上这一跑的会话与 Run。
   * 开场带进来的排队输入已经在上下文里。
   */
  const inputHandling = createInputHandling({
    emit: (event) => runCells.emitToRun?.(event),
    limits: config.agent.inputReminders,
    isCancelled: () => control.shouldStop(),
    // 第四刀：任务图节点、待办、问题是这个 SDK 自己的事实，说明账经这几个窄口读，不 import 它们的实现。
    session: session.ref.id,
    todoIds: () => todo.items.map((one) => one.id),
    nodeExists: async (board, node) => boards.get(mintRef("task-board", board)).nodes.some((one) => one.id === node),
    pendingExists: async (id) => (await effects.pendings.read(mintRef("pending", id)))?.origin?.session === session.ref.id,
    ...(scope.input.appRefs === undefined
      ? {}
      : {
          resolveAppRef: (ref: string) =>
            scope.input.appRefs!.resolve(ref, { session: session.ref.id, run: runCells.currentRunId ?? "" }),
        }),
  });
  for (const one of carried) inputHandling.noteApplied(one.inputId);
  const control = createAgentControl(frozen, {
    maxInputOriginalChars: runtimeConfig.session.maxInputOriginalChars,
    onStop: () => {
      void runCells.requestRunCancel();
    },
    onSteer: async (steerId, input) => {
      const atMs = (await scope.runtime.readClock()).wallTimeMs;
      if (control.shouldStop() || isTerminalRunState(launch.run.state) || !runCells.emitToRun || !runCells.flushRunProgress) {
        throw createPrologueError("RUN_NOT_RUNNING", "The run ended before this steer could be accepted; keep the input for a new run.");
      }
      assertChildInputAuthority(scope.boards, subagentRegistry, session.ref.id, runCells.currentRunId, runCells.assertCurrent);
      inputHandling.noteAccepted(steerId);
      runCells.emitToRun(acceptedSteerPrompt(steerId, input, atMs));
      await runCells.flushRunProgress();
    },
    onSteerApplied: (steerId) => {
      inputHandling.noteApplied(steerId);
      runCells.emitToRun?.({ type: "steer-applied", steerId });
    },
    /*
     * 编号跨 Run 不重复：和 Run 的编号同一个来源。后面要拿它指回旧输入（纠正）、
     * 要让没读到的那一条带着同一个身份进下一跑——每一跑都从 steer-1 数起的话，两件事都做不成。
     */
    newSteerId: () => `steer-${scope.domainId()}`,
    onSteerWithdrawn: async (steerId) => {
      inputHandling.noteWithdrawn(steerId);
      if (control.shouldStop() || isTerminalRunState(launch.run.state) || !runCells.emitToRun || !runCells.flushRunProgress) {
        throw createPrologueError("RUN_NOT_RUNNING", "The run ended before this withdrawal could be recorded.");
      }
      runCells.emitToRun({ type: "steer-withdrawn", steerId });
      await runCells.flushRunProgress();
    },
    onSteerRead: (steerIds, callId) => {
      inputHandling.noteRead(steerIds, callId);
      runCells.emitToRun?.({ type: "steer-read", steerIds, callId });
    },
    onReplyKept: (callId) => inputHandling.noteReplyKept(callId),
    /*
     * 换模型先核两样：协议装了没有、这一跑冻住的 params 新协议支不支持。
     * 和一次调用同一条判据——发出前失败，不删字段、不降级。
     */
    onModelSwitch: async (target) => {
      const adapter = selectAdapter(target.protocol);
      assertParamsSupported(adapter, launch.packed.params ?? {});
    },
    /*
     * 睡眠的定时器在这儿：域这一层不碰时钟也不起定时器。到点只是
     * `resume()`——中途被取消、被人提前叫醒的，到点再来就是空操作。
     * `unref`：一条十分钟的睡眠不该拖住进程退出。
     * 「现在几点」**从 Host 的钟读**，不直取系统时钟——`untilMs` 才对得上账。
     */
    maxSleepMs: config.agent.sleep.maxMs,
    onSleep: async (ms) => {
      const nowMs = (await scope.runtime.readClock()).wallTimeMs;
      const timer = setTimeout(() => {
        if (control.state === "sleeping") control.resume();
      }, ms);
      timer.unref?.();
      return { nowMs };
    },
  }, {
    // 带进来的那几条开场即在上下文里：撤不回来，第一段被留下的回复读到它们。会话已知的键起头键表。
    applied: carried.map((one) => one.inputId),
    keys: knownKeys,
  });
  /*
   * 待办清单挂在这一跑上。**变化走 Run 的事件流**——另开一条订阅
   * 通道的话，界面要接两根线，而这两根线的先后顺序谁也说不准。
   */
  /*
   * 这一跑的完成证据账。
   *
   * **只引用真实回执**：它是一份投影，发明不出「测试已过」。
   * 收口时对着它核——缺回执就是未解决，而不是按模型说的话标完成。
   */
  const evidence = createEvidenceLedger();

  /**
   * 每一轮到收工那一步问一次：这条会话上的目标准不准收。
   *
   * 判在这里而不在循环里：循环不认识证据账，也不认识 Session。
   * 它只拿到「能不能收 / 还差什么 / 要不要交给人」三个答案。
   *
   * 没登记目标就一律放行——**绝大多数会话没有目标**，这时这一整
   * 段等于不存在。
   */
  // 目标裁判连回执基线一起搬到了 `surfaces.ts`——它有自己的状态。
  const judgeAgainstObjective = objectiveJudge({ session, evidence });
  let todoSeq = 0;
  /** 事件出口在 Run 开跑那一刻才有。清单只可能在跑起来之后被写。 */
  runCells.emitToRun = undefined;
  const todo = createTodoList({
    emit: (event) => runCells.emitToRun?.(event),
    newId: () => `todo-${(todoSeq += 1)}`,
  });
  /*
   * 观察上限用**这一次**那份：包配得动它。
   *
   * 归属**每次过门现取**：这一条 Run 里接管过的话，之后那几笔待批
   * 记的是新角色——冻在这里的话，人看到的永远是开跑时那个人。
   */
  const invoker = buildInvoker(config.tool.observation, () => {
    if (runCells.currentRunId === undefined) return undefined;
    // 绑了板的跑，每次过门现看板：绑定节点在跑、代次还是这一跑的才盖，否则不盖（`runningStepOf`）。
    const binding = runCells.collaboration?.binding;
    const step = binding === undefined ? undefined : runningStepOf(boards, binding);
    return {
      session: session.ref.id,
      run: runCells.currentRunId,
      // 没绑档案就是没有人。**不编一个**——默认执行者不是一份
      // 隐形档案，凭空写个名字等于替 App 认了一个角色。
      ...(isDefaultExecutor(runCells.character) ? {} : { character: runCells.character.ref.id }),
      ...(step === undefined ? {} : { step }),
    };
  }, runEffects, launch.dynamicTools.map((one) => one.registration), runToolView(launch));
  /*
   * 报过的不再报。**按这一次 Run 记**——一次新的 Run 该重新看见
   * 当前有哪些 Skill，而不是继承上一次的「已经说过了」。
   */
  const remindedSkills = new Set<string>();
  /** 已经报过的检查数。**只报新的**，不把同一条跟着每次调用重复。 */
  runCells.remindedChecks = 0;
  const remindedSubagents = new Set<string>();
  /*
   * 孩子的结果自己回到父亲手上。父跑还在跑就靠上面那份提醒；父跑
   * 收工了就进 Session 下一轮。父亲那一步要不要接着干只由它的等待与
   * 接续决定。它只组合已有主人，见 `subagent-writeback.ts`。
   */
  const writeback = subagentWriteback(scope, session.ref, session);
  const runSubagents = createSubagentTracker(
    {
      maxDepth: Math.min(
        runtimeConfig.orchestration.subagent.maxDepth,
        config.orchestration.subagent.maxDepth,
      ),
      maxConcurrent: Math.min(
        runtimeConfig.orchestration.subagent.maxConcurrent,
        config.orchestration.subagent.maxConcurrent,
      ),
    },
    lineageDepth,
    subagentConcurrent,
  );
  const parentIntent = {
    isCancelled: (): boolean => false,
    onCancel: (_listener: () => void): (() => void) => () => undefined,
  };
  const parentRunObject = (): Run | undefined => {
    if (runCells.currentRunId === undefined) {
      return undefined;
    }
    for (const one of live) {
      if (one.ref.id === runCells.currentRunId) {
        return one;
      }
    }
    return undefined;
  };
  const dispatchChild = (): ReturnType<typeof subagentDispatcher> => {
    return subagentDispatcher({
      subagents: runSubagents,
      registry: subagentRegistry,
      parentRun: () => {
        if (runCells.currentRunId === undefined) {
          throw createPrologueError(
            "RUN_NOT_RUNNING",
            "A subagent can only be dispatched from a running parent.",
          );
        }
        return mintRef("run", runCells.currentRunId);
      },
      notifyParentUncertain: () => {
        const held = parentRunObject();
        if (held !== undefined && isTerminalRunState(held.state)) {
          return;
        }
        control.markReconcileRequired();
      },
      assertParentMayDispatch: () => {
        const held = parentRunObject();
        if (held !== undefined && isTerminalRunState(held.state)) {
          throw createPrologueError(
            "RUN_NOT_RUNNING",
            "A subagent can only be dispatched from a running parent.",
          );
        }
        if (control.state === "reconcile-required" || control.shouldStop()) {
          throw createPrologueError(
            "AGENT_CONTROL_INVALID",
            "This parent cannot dispatch another subagent; nothing was dispatched.",
          );
        }
      },
      descendantNeedsReconcile: (sessionId) => subagentRegistry.requiresReconciliation(sessionId),
      noteChildDepth: (sessionId) => {
        subagentLineage.set(sessionId, lineageDepth + 1);
      },
      holdChildStart: (sessionId) => childStartBarrier.hold(sessionId),
      releaseChildStart: (sessionId) => childStartBarrier.release(sessionId),
      abortChildStart: (sessionId) => childStartBarrier.abort(sessionId),
      ...childWaitLifecycle(parkedRuns, parentIntent),
      durable: session.ephemeral !== true,
      // 原来这一处**两样归属都没有**，于是子 Agent 那两个点是全场
      // 唯一说不出「这是谁的」的触发。
      fireSubagent: (when, key) =>
        fireObserved(`subagent-${when}`, { key }, {
          session: session.ref.id,
          ...(runCells.currentRunId === undefined ? {} : { run: runCells.currentRunId }),
        }),
      emitToRun: (event) => runCells.emitToRun?.(event),
      onChildSettled: (handle, report) => {
        void writeback.onChildSettled(handle, report);
      },
      onChildInput: (handle, inputId) => writeback.onUserInput(handle, inputId),
      systemTools, catalogTools: scope.tools.list(),
      frozen,
      config,
      ...childPackDeps(childPackSharing(scope.sessionPacks, scope.sessionDynamicTools, session.ref.id, launch.installed, launch.dynamicTools), rootRef),
      runtime: scope.runtime,
      session,
      start, ...subagentParent,
      ...(frozenWorkspaces === undefined ? {} : { workspaces: frozenWorkspaces }),
      ...(subagentOptions?.onStarted === undefined
        ? {}
        : { onStarted: subagentOptions.onStarted }),
      ...(heldCompactor === undefined ? {} : { compactor: heldCompactor }),
      compactAboveTokens,
      ...(continueWhenCompactionFails ? { continueWhenCompactionFails } : {}),
      windowTokens,
      // 派出在这一跑绑的节点底下：孩子的步骤是它的后代。
      collaboration: () => runCells.collaboration?.binding,
      ...(scope.input.collaborationHost === undefined ? {} : { collaborationHost: scope.input.collaborationHost }),
      boards: {
        store: boards,
        limits: config.orchestration.board,
        now: async () => (await scope.runtime.readClock()).wallTimeMs,
      },
      parentCharacter: () => (isDefaultExecutor(runCells.character) ? undefined : runCells.character.ref),
    });
  };

  return { control, inputHandling, evidence, judgeAgainstObjective, todo, invoker, remindedSkills, remindedSubagents, writeback, parentIntent, dispatchChild };
}

/** Persist the accepted input, including its original, without adding that original to model text. */
function acceptedSteerPrompt(steerId: string, input: SteerInput, atMs: number): Extract<ModelEvent, { type: "prompt" }> {
  return {
    type: "prompt", role: "user", text: input.text, atMs, acceptedAtMs: atMs, steerId,
    ...(input.source === undefined || input.source === "person" ? {} : { source: input.source }),
    ...(input.about === undefined ? {} : { about: input.about }),
    ...(input.key === undefined ? {} : { key: input.key }),
    ...(input.original === undefined ? {} : { original: input.original }),
  };
}

/**
 * A child keeps this Session's pack binding — same pack, same executors — so the after-write check the round declares
 * runs on the child's writes too (K-1/BL-302), and an App-tools child keeps the App's own tools. What a child may call is
 * still the intersection of tools; a bound pack adds no callable name to it. `tools` is for an App-tools parent, whose
 * children work with these business tools rather than a directory.
 */
function childPackDeps(
  sharing: ReturnType<typeof childPackSharing>,
  rootRef: ExactRef<"authorized-root"> | undefined,
): {
  readonly bindChildPack: (childSessionId: string) => void;
  readonly appTools?: readonly string[];
  readonly appToolEffects?: ReadonlyMap<string, string>;
  readonly rootRef?: ExactRef<"authorized-root">;
} {
  const appToolEffects = sharing.toolEffects();
  return rootRef === undefined
    ? { bindChildPack: sharing.bind, appTools: sharing.tools(), appToolEffects }
    : { bindChildPack: sharing.bind, rootRef, appToolEffects };
}

function childPackSharing(
  sessionPacks: Pick<RuntimeScope, "sessionPacks">["sessionPacks"],
  sessionDynamicTools: Pick<RuntimeScope, "sessionDynamicTools">["sessionDynamicTools"],
  parentSessionId: string,
  /** The binding frozen when this Run was admitted; used instead of the live map, which a mid-run `sessions.open` replaces. */
  frozen?: SessionPackBinding,
  frozenDynamic?: readonly import("../../tool/core/index.js").DynamicTool[],
): {
  readonly bind: (childSessionId: string) => void;
  readonly tools: () => readonly string[];
  readonly toolEffects: () => ReadonlyMap<string, string>;
} {
  const held = () => frozen ?? sessionPacks.get(parentSessionId);
  const heldDynamic = () => frozenDynamic ?? sessionDynamicTools.get(parentSessionId) ?? [];
  return {
    bind: (childSessionId) => {
      const binding = held();
      if (binding !== undefined) sessionPacks.set(childSessionId, binding);
      const dynamic = heldDynamic();
      if (dynamic.length > 0) sessionDynamicTools.set(childSessionId, dynamic);
    },
    tools: () => [
      ...(held()?.pack.tools?.map((tool) => tool.registration.name) ?? []),
      ...heldDynamic().map((tool) => tool.registration.name),
    ],
    toolEffects: () => {
      const effects = new Map<string, string>();
      for (const tool of held()?.pack.tools ?? []) effects.set(tool.registration.name, tool.registration.effectKind);
      for (const tool of heldDynamic()) effects.set(tool.registration.name, tool.registration.effectKind);
      return effects;
    },
  };
}
