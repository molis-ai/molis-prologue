import type { ObservationGrant, ObservationSource } from "../../resource/core/index.js";
import { childWaitLifecycle } from "../../orchestration/core/index.js";
import { assertChildInputAuthority } from "../../orchestration/core/index.js";
/**
 * **开始一次 Agent 运行的接线之一：这一次 Run 的协作者。**
 *
 * 只造**定义**（闭包和对象），开跑之前一次也不调用。
 */

import { withObservationSources } from "../../tool/core/index.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { isDefaultExecutor } from "../../character/core/index.js";
import { createSubagentTracker } from "../../orchestration/core/index.js";
import type { SessionPackBinding } from "../../scenario-pack/core/index.js";
import { type ModelEvent, type ModelMessage, assertParamsSupported, paramsForTarget } from "../../model/core/index.js";
import { createRunEvidence } from "../../observability/core/index.js";
import { assertSynchronousPreparation } from "../../effect-policy/core/index.js";
import { armBoundedTimeout, createPrologueError, fingerprintText, mintRef, stableStringify } from "../../kernel/core/index.js";
import { assertSlotReady } from "../../runtime/core/index.js";
import { type Run, isTerminalRunState } from "../../session/core/index.js";
import { type AgentContextOptions, type SteerInput, createRunControl, namedSourceUsable, switchedTarget, createTodoList } from "../../agent/core/index.js";
import { subagentDispatcher } from "./surfaces.js";
import { subagentWriteback } from "./runtime-subagents.js";
import type { AgentLaunch, RunCells } from "./agent-run-launch.js";
import { runningStepOf } from "../../orchestration/core/index.js";

function snapshotParentForSubagent(
  promptMessages: readonly ModelMessage[],
  context: AgentContextOptions | undefined,
): { readonly parentPromptMessages: readonly ModelMessage[]; readonly parentContext?: AgentContextOptions } {
  const parentPromptMessages = Object.freeze(promptMessages.map((m) => Object.freeze({ ...m })));
  if (context === undefined) return { parentPromptMessages };
  const parentContext: AgentContextOptions = Object.freeze({
    ...(context.timeZone === undefined ? {} : { timeZone: context.timeZone }),
    ...(context.microCompaction === undefined ? {} : { microCompaction: Object.freeze({ ...context.microCompaction }) }),
    ...(context.keepTailRatio === undefined ? {} : { keepTailRatio: context.keepTailRatio }),
    ...(context.projectTrusted === undefined ? {} : { projectTrusted: context.projectTrusted }),
    ...(context.homeInstructions === undefined
      ? {}
      : { homeInstructions: Object.freeze(context.homeInstructions.map((one) => Object.freeze({ ...one }))) }),
    ...(context.projectTrusted === true && context.nestedRules !== undefined
      ? { nestedRules: Object.freeze(context.nestedRules.map((one) => Object.freeze({ ...one }))) }
      : {}),
  });
  return { parentPromptMessages, parentContext };
}

/** Who may read an output again: the same session, role and folders. An App's own tool runner limits it to its own Run. */
export function observationScopeOf(workspace: Pick<RuntimeScope["workspace"], "get">, of: {
  readonly session: string; readonly character: string; readonly run: string | null | undefined;
  readonly rootRef: AgentLaunch["rootRef"]; readonly workspaces: AgentLaunch["frozenWorkspaces"];
}): Pick<ObservationGrant, "scope" | "readers"> {
  const roots = [of.rootRef, ...(of.workspaces?.parentReads ? of.workspaces.workspaces.map(one => one.rootRef) : [])]
    .map(ref => ref && { ref, held: workspace.get(ref) });
  const by = (root: (one: NonNullable<typeof roots[number]>) => readonly unknown[]) => JSON.stringify([of.session, of.character, of.run, roots.map(one => one && root(one))]);
  const lasting = by(({ ref, held }) => [held?.durableKey ?? ref.id, held?.trusted]);
  // Twice, from two starts: it only has to tell two readers of one session apart, and whoever could forge it can write the text itself.
  return { scope: by(({ ref, held }) => [ref.id, ref.revision, held?.trusted]), readers: fingerprintText(lasting) + fingerprintText(`readers ${lasting}`) };
}

/** A Skill as the directory lists it right now, with a digest of that entry. Undefined when this Run may not see it. */
export function skillEntryOf(workspace: Pick<RuntimeScope["workspace"], "get">, of: {
  readonly visible: ReadonlySet<string>;
  readonly skillNames: readonly string[] | undefined;
  readonly skillSnapshot: AgentLaunch["skillSnapshot"];
}, id: string): { readonly ref: object; readonly listing: string } | undefined {
  if (of.skillNames && !of.skillNames.includes(id)) return undefined;
  const entry = of.skillSnapshot.catalog({ capabilities: [...of.visible], ids: [id] }).entries[0];
  if (entry === undefined || (entry.fromRoot && !workspace.get(entry.fromRoot)?.trusted)) return undefined;
  return { ref: entry.ref, listing: fingerprintText(stableStringify(entry)) };
}

/**
 * What stands behind each source of a stored output right now: the same registered tool, the same Skill. An output whose source
 * is gone, replaced or not `visible` here may not be used, whatever its text still says.
 */
export function observationBindings(workspace: Pick<RuntimeScope["workspace"], "get">, of: {
  readonly visible: ReadonlySet<string>;
  readonly registrationOf: (name: string) => object | undefined;
  readonly dynamicTools: AgentLaunch["dynamicTools"];
  readonly skillNames: readonly string[] | undefined;
  readonly skillSnapshot: AgentLaunch["skillSnapshot"];
}): (source: ObservationSource) => object | undefined {
  const { visible } = of;
  const skills = new Map<string, object | undefined>();
  return (source) => {
    if (typeof source === "string") {
      if (!visible.has(source) || source === "find-tools") return undefined;
      return of.dynamicTools.find(one => one.registration.name === source)?.registration ?? of.registrationOf(source);
    }
    if ("check" in source) {
      try { source.check(); return source; }
      catch { return undefined; }
    }
    if ("resource" in source || "given" in source) return source; // life and scope checked by the resource owner
    if (!skills.has(source.skill)) skills.set(source.skill, skillEntryOf(workspace, of, source.skill)?.ref);
    return skills.get(source.skill);
  };
}

/** Whether what the session was given of a stored output may still be quoted. Which tool gave it is in the session's own ledger. */
export function outputStands(id: string, by: {
  readonly told: Pick<AgentLaunch["told"], "toolOf">;
  readonly observations: Pick<RuntimeScope["observations"], "stands">;
  readonly reads: ReturnType<typeof observationScopeOf>;
  readonly bindingOf: ReturnType<typeof observationBindings>;
}): boolean {
  const { told, observations, reads, bindingOf } = by;
  return observations.stands(id, reads, (name, binding) => bindingOf(name) === binding, () => bindingOf(told.toolOf(id) ?? "") !== undefined);
}

/**
 * **接线一：这一次 Run 的协作者。**
 *
 * 控制面（暂停 / 转向 / 睡眠 / 换模型）、证据账、待办、工具调用器、已提醒的记账、子任务写回和派出。
 * 它们都只是**定义**，开跑之前一次也不调用；彼此靠 `runCells` 和 `launch` 里晚一点才有的引用（`run`、
 * `packed`）连起来，所以那些读都放在闭包里，调用的时候它们早就有了。
 */

export function wireRunCollaborators(
  scope: Pick<
    RuntimeScope,
    | "runtime"
    | "input"
    | "assembly"
    | "domainId"
    | "runtimeConfig"
    | "ledgerFailures"
    | "live"
    | "selectAdapter"
    | "fireObserved"
    | "subagentConcurrent"
    | "lineageUnknown"
    | "subagentLineage"
    | "subagentParents"
    | "childStartBarrier"
    | "parkedRuns"
    | "subagentRegistry" | "subagentPosts"
    | "effectTreePause"
    | "boards" | "clockMs"
    | "delivery"
    | "resources" | "observations" | "workspace"
    | "buildInvoker" | "sessionPacks" | "sessionDynamicTools" | "runtimeToolRunner"
    | "runPermissions"
  >,
  launch: Pick<
    AgentLaunch,
    | "startInput" | "rootRef" | "session" | "start" | "promptMessages" | "input_context" | "agent" | "subagentOptions"
    | "config" | "heldCompactor" | "compactAboveTokens" | "windowTokens" | "continueWhenCompactionFails"
    | "frozenWorkspaces" | "frozen" | "lineageDepth" | "runEffects" | "packed" | "run"
    | "told" | "carried" | "knownKeys" | "installed" | "sessionTools" | "dynamicTools" | "runTool" | "runSystemTools"
    | "splitSpecs" | "visibleCatalog" | "grants" | "skillSnapshot"
  >,
  runCells: RunCells,
  startChild: Parameters<typeof subagentDispatcher>[0]["startChild"],
): Pick<
  AgentLaunch,
  | "control"
  | "takeTurnChecks"
  | "evidence"
  | "todo"
  | "canReadObservation"
  | "mayShow"
  | "readObservation"
  | "invoker"
  | "remindedSkills"
  | "remindedSubagents"
  | "writeback"
  | "parentIntent"
  | "dispatchChild"
> {
  const {
    runtimeConfig, live, selectAdapter, fireObserved,
    subagentConcurrent, subagentLineage, subagentParents, childStartBarrier, subagentRegistry, boards, parkedRuns,
    buildInvoker,
  } = scope;
  const systemTools = launch.runSystemTools;
  const {
    rootRef, session, start, subagentOptions, config, heldCompactor,
    compactAboveTokens, windowTokens, continueWhenCompactionFails, frozenWorkspaces, frozen,
    lineageDepth, runEffects, carried, knownKeys,
  } = launch; const subagentParent = snapshotParentForSubagent(launch.promptMessages, launch.input_context);

  runCells.requestRunCancel = async () => undefined;
  runCells.flushRunProgress = undefined;
  let inheritedStart = start;
  const control = createRunControl(frozen, {
    maxInputOriginalChars: runtimeConfig.session.maxInputOriginalChars,
    onStop: (_reason, replyOnly) => {
      // Also with none of its own: what an earlier run dispatched still comes back to the session.
      if (replyOnly) runCells.preserveChildren = new Set(runCells.backgroundChildren);
      void runCells.requestRunCancel();
    },
    onSteer: async (steerId, input) => {
      const atMs = (await scope.runtime.readClock()).wallTimeMs;
      assertChildInputAuthority(scope.boards, subagentRegistry, session.ref.id, runCells.currentRunId, runCells.assertCurrent);
      if (control.shouldStop() || isTerminalRunState(launch.run.state) || !runCells.emitToRun || !runCells.flushRunProgress) {
        throw createPrologueError("RUN_NOT_RUNNING", "The run ended before this steer could be accepted; keep the input for a new run.");
      }
      runCells.emitToRun(acceptedSteerPrompt(steerId, input, atMs));
      await runCells.flushRunProgress("current");
    },
    onSteerApplied: (steerId) => {
      runCells.appliedSteers++;
      runCells.emitToRun?.({ type: "steer-applied", steerId });
    },
    /*
     * 编号跨 Run 不重复：和 Run 的编号同一个来源。后面要拿它指回旧输入（纠正）、
     * 要让没读到的那一条带着同一个身份进下一跑——每一跑都从 steer-1 数起的话，两件事都做不成。
     */
    newSteerId: () => `steer-${scope.domainId()}`,
    onSteerWithdrawn: async (steerId) => {
      if (control.shouldStop() || isTerminalRunState(launch.run.state) || !runCells.emitToRun || !runCells.flushRunProgress) {
        throw createPrologueError("RUN_NOT_RUNNING", "The run ended before this withdrawal could be recorded.");
      }
      runCells.emitToRun({ type: "steer-withdrawn", steerId });
      await runCells.flushRunProgress("current");
    },
    onSteerRead: (steerIds, callId) => {
      // 没真正带进来的排队输入不算被读到。
      const read = steerIds.filter((id) => !runCells.carryDropped.has(id));
      if (read.length > 0) runCells.emitToRun?.({ type: "steer-read", steerIds: read, callId });
    },
    /*
     * 换模型先核两样：协议装了没有、这一跑冻住的 params 新协议支不支持。
     * 和一次调用同一条判据——发出前失败，不删字段、不降级。
     */
    onModelSwitch: async (target) => {
      const adapter = selectAdapter(target.protocol);
      assertParamsSupported(adapter, paramsForTarget(launch.packed, target));
    },
    /*
     * 睡眠的定时器在这儿：域这一层不碰时钟也不起定时器。到点只是
     * `resume()`——中途被取消、被人提前叫醒的，到点再来就是空操作。
     * `unref`：一条十分钟的睡眠不该拖住进程退出。
     * 「现在几点」**从 Host 的钟读**，不直取系统时钟——`untilMs` 才对得上账。
     */
    maxSleepMs: config.agent.sleep.maxMs,
    onSleep: async (ms, wake?: () => void) => {
      const nowMs = (await scope.runtime.readClock()).wallTimeMs;
      const disarm = armBoundedTimeout(ms, () => {
        if (wake !== undefined) {
          wake();
        } else if (control.state === "sleeping") {
          control.resume();
        }
      });
      return { nowMs, disarm };
    },
  }, {
    // 带进来的那几条开场即在上下文里：撤不回来，第一段被留下的回复读到它们。会话已知的键起头键表。
    applied: carried.map((one) => one.inputId),
    keys: knownKeys,
  }, switched => {
    const target = switchedTarget(start, switched);
    const { credentialRef: _previous, ...common } = start;
    inheritedStart = { ...common, ...target, ...(start.params && { params: paramsForTarget(start, target) }) };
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
  const { ledger: evidence, takeTurnChecks } = createRunEvidence();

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
  let todoSeq = 0;
  /** 事件出口在 Run 开跑那一刻才有。清单只可能在跑起来之后被写。 */
  runCells.emitToRun = undefined;
  const todo = createTodoList({
    emit: (event) => runCells.emitToRun?.(event),
    newId: () => `todo-${(todoSeq += 1)}`,
    limits: config.agent.todo,
  });
  /*
   * 观察上限和池宽用**这一次**那份：包配得动它。
   *
   * 归属**每次过门现取**：这一条 Run 里接管过的话，之后那几笔待批
   * 记的是新角色——冻在这里的话，人看到的永远是开跑时那个人。
   */
  const outputScope = () => observationScopeOf(scope.workspace, { session: session.ref.id, character: runCells.character.ref.id,
    run: launch.runTool ? runCells.currentRunId : null, rootRef, workspaces: frozenWorkspaces });
  const currentBindings = () => observationBindings(scope.workspace, {
    visible: new Set(launch.splitSpecs().all.map(tool => tool.name)),
    registrationOf: name => invoker.registrationOf?.(name),
    dynamicTools: launch.dynamicTools, skillNames: launch.frozen.skillNames, skillSnapshot: launch.skillSnapshot,
  });
  const listing = (id: string) => skillEntryOf(scope.workspace, { visible: new Set(launch.splitSpecs().all.map(tool => tool.name)),
    skillNames: launch.frozen.skillNames, skillSnapshot: launch.skillSnapshot }, id)?.listing;
  const namedUsable = (id: string, nowMs: number) => namedSourceUsable(id, { resources: scope.resources, listing }, nowMs);
  const canReadObservation = (id: string, nowMs: number, use: "history" | "projection" | "confirm" = "history") => {
    const named = launch.told.usable(id, nowMs) ?? namedUsable(id, nowMs);
    if (named !== undefined) return named;
    const bindingOf = currentBindings();
    if (use === "projection") return outputStands(id, { told: launch.told, observations: scope.observations, reads: outputScope(), bindingOf });
    return bindingOf("read-resource") !== undefined &&
      scope.observations.available(id, outputScope().scope, (name, binding) => bindingOf(name) === binding, nowMs,
        use === "confirm" ? config.tool.observation.maxBytes : undefined);
  };
  const mayShow: AgentLaunch["mayShow"] = nowMs => {
    const by = { told: launch.told, observations: scope.observations, bindingOf: currentBindings(), reads: outputScope() }, { bindingOf } = by;
    return { output: id => launch.told.usable(id, nowMs) ?? namedUsable(id, nowMs) ?? outputStands(id, by),
      skill: id => bindingOf({ skill: id }), listing };
  };
  const readObservation: AgentLaunch["readObservation"] = (page, nowMs) => {
    const bindingOf = currentBindings();
    const sources: ObservationSource[] = [{ resource: page.resource }];
    const text = scope.observations.page(page, outputScope().scope, (name, binding) => {
      if (bindingOf(name) !== binding) return false;
      sources.push(name);
      return true;
    }, nowMs, config.tool.observation);
    return withObservationSources({ text }, sources);
  };
  // Recheck catalog collisions at the same synchronous boundary that freezes the executor.
  if (launch.subagentOptions?.dispatchAs) launch.visibleCatalog();
  const invoker: AgentLaunch["invoker"] = buildInvoker(config.tool, () => {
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
  }, runEffects, launch.dynamicTools.map((one) => one.registration), builtinAnswers(launch, scope.runtimeToolRunner), systemTools,
    { available: (id, nowMs) => canReadObservation(id, nowMs, "confirm"), bind(names, nowMs) {
      const bindingOf = currentBindings();
      const sources: { name: ObservationSource; binding: object }[] = [];
      for (const name of new Set(names)) {
        if (typeof name !== "string" && "resource" in name && (nowMs === undefined || !canReadObservation(name.resource, nowMs, "projection"))) {
          throw createPrologueError("RESOURCE_NOT_PUBLISHED", "The source output was withdrawn before publication.");
        }
        // A discovery result may contain declarations that have since been withdrawn.
        const binding = bindingOf(name);
        if (!binding) {
          if (typeof name !== "string" && "check" in name) {
            throw createPrologueError("RESOURCE_NOT_PUBLISHED", "The original observation is no longer available.");
          }
          if (typeof name !== "string") throw createPrologueError("SKILL_NOT_FOUND", "The method was withdrawn before publication.");
          return;
        }
        sources.push({ name, binding });
      }
      return ref => scope.observations.remember(ref, { sources, ...outputScope() });
    } });
  /*
   * 报过的不再报。**按这一次 Run 记**——一次新的 Run 该重新看见
   * 当前有哪些 Skill，而不是继承上一次的「已经说过了」。
   */
  const remindedSkills = new Set<string>();
  /** 已经报过的检查数。**只报新的**，不把同一条跟着每次调用重复。 */
  const remindedSubagents = new Set<string>();
  /*
   * 孩子的结果自己回到父亲手上。父跑还在跑就靠上面那份提醒；父跑
   * 收工了就进 Session 下一轮。父亲那一步要不要接着干只由它的等待与
   * 接续决定。它只组合已有主人，见 `subagent-writeback.ts`。
   */
  const writeback = subagentWriteback(scope, session.ref, session);
  const appAdmission = subagentOptions?.admission === "app" && typeof subagentOptions.onStarted === "function";
  const runSubagents = createSubagentTracker(
    {
      // 这一跑那份配置链（App › 场景包 › 模块默认）说了算，不再和 Runtime 那份取小（OM-C15）。
      maxDepth: config.orchestration.subagent.maxDepth,
      maxConcurrent: appAdmission ? Number.MAX_SAFE_INTEGER : config.orchestration.subagent.maxConcurrent,
    },
    lineageDepth,
    appAdmission ? undefined : subagentConcurrent,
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
      async startChild(...args) {
        const scope = subagentOptions?.childScope;
        if (!scope) return startChild(...args);
        // The App chooses only the async context. An exception or a late / second enter cannot start a Run.
        let open = true, accepted = false;
        let result: Promise<Awaited<ReturnType<typeof startChild>> | undefined> | undefined;
        const invalid = () => createPrologueError("AGENT_START_INVALID", "Enter the child scope synchronously once.");
        try {
          assertSynchronousPreparation(() => scope(() => {
            if (!open || result) throw invalid();
            result = Promise.resolve().then(() => accepted ? startChild(...args) : undefined);
          }));
          if (!result) throw invalid();
          accepted = true;
        } finally { open = false; }
        return (await result)!;
      },
      subagents: runSubagents,
      backgroundAccepted: id => { (runCells.backgroundChildren ??= new Set()).add(id); },
      registry: subagentRegistry,
      workspace: scope.workspace,
      parentRun: () => {
        if (runCells.currentRunId === undefined) {
          throw createPrologueError(
            "RUN_NOT_RUNNING",
            "A subagent can only be dispatched from a running parent.",
          );
        }
        return mintRef("run", runCells.currentRunId);
      },
      assertTreeReady: () => {
        const paused = scope.effectTreePause.pausedNotice(session.ref.id);
        if (paused !== undefined) throw createPrologueError("EFFECT_PAUSED_FOR_RECONCILE", paused);
      },
      assertParentMayDispatch: () => {
        runCells.assertCurrent?.();
        if (scope.lineageUnknown(session.ref.id) && Number.isFinite(config.orchestration.subagent.maxDepth)) {
          throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The parent depth is unavailable. Recover its registration before delegating.");
        }
        assertSlotReady(scope.assembly, "collaboration", "Dispatching a subagent");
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
        /*
         * 这棵会话树里（按树根认，兄弟也算）还有结果未知的写：先对账，不派新的孩子——换个幂等键再派一次同样的活，
         * 就是把一笔可能已经发生的写再做一遍（底线 #3）。同键重派仍拿回原来那个孩子，不走这里。父 Run 照常往下走。
         */
        const paused = scope.effectTreePause.pausedNotice(session.ref.id);
        if (paused !== undefined) throw createPrologueError("EFFECT_PAUSED_FOR_RECONCILE", paused);
      },
      noteChildDepth: (sessionId) => {
        subagentLineage.set(sessionId, lineageDepth + 1);
        subagentParents.set(sessionId, session.ref.id);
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
      systemTools,
      // 孩子承接的是父亲这一跑授权的全部工具（含插件 / 场景包 / 动态 / MCP 与延后的），派出那一刻现取。
      parentTools: () => launch.splitSpecs().all.map((one) => one.name),
      toolEffects: () => new Map<string, string>([
        ...launch.visibleCatalog().map((one): [string, string] => [one.name, one.effectKind]),
        ...systemTools.map((one): [string, string] => [one.name, one.registration.effectKind]),
      ]),
      ...(launch.grants === undefined ? {} : { grants: launch.grants }),
      ...(launch.startInput.resolveCheck && { resolveCheck: launch.startInput.resolveCheck }),
      ...(launch.startInput.resolveBatchChecks && { resolveBatchChecks: launch.startInput.resolveBatchChecks }),
      ...(launch.runTool === undefined ? {} : { runTool: launch.runTool }),
      frozen,
      config,
      ...(launch.installed && { childPackId: launch.installed.pack.id }),
      ...(launch.startInput.tools && { childRunTools: launch.startInput.tools }),
      bindChildPack: childPackSharing(scope.sessionPacks, scope.sessionDynamicTools, launch.installed, launch.sessionTools),
      ...(rootRef === undefined ? {} : { rootRef }),
      runtime: scope.runtime,
      session,
      get start() { return inheritedStart; }, ...subagentParent,
      ...(frozenWorkspaces === undefined ? {} : { workspaces: frozenWorkspaces }),
      ...(subagentOptions?.onStarted === undefined
        ? {}
        : { onStarted: subagentOptions.onStarted }),
      ...(heldCompactor === undefined ? {} : { compactor: heldCompactor }),
      compactAboveTokens,
      continueWhenCompactionFails,
      windowTokens,
      // 派出在这一跑绑的节点底下：孩子的步骤是它的后代。
      collaboration: () => runCells.collaboration?.binding,
      ...(scope.input.collaborationHost === undefined ? {} : { collaborationHost: scope.input.collaborationHost }),
      ...(scope.input.boardAccess === undefined ? {} : { boardAccess: scope.input.boardAccess }),
      boards: {
        store: boards,
        limits: config.orchestration.board,
        // Terminal handback and rollback drain after public admission has closed.
        now: scope.clockMs,
      },
      parentCharacter: () => (isDefaultExecutor(runCells.character) ? undefined : runCells.character.ref),
      ...(scope.runPermissions === undefined
        ? {}
        : { rememberChild: (child: { readonly kind: "subagent" | "fork"; readonly session: string }) => scope.runPermissions!.rememberChild(runCells.currentRunId, child) }),
    });
  };

  return { control, evidence, takeTurnChecks, todo, invoker, canReadObservation, mayShow, readObservation, remindedSkills, remindedSubagents, writeback, parentIntent, dispatchChild };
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
 * A child keeps this Session's pack binding and dynamic tools — same pack, same executors — so it can call the tools it
 * inherits, and the after-write check the round declares runs on the child's writes too (K-1/BL-302). What a child may
 * call is still the intersection of tools; a bound pack adds no callable name to it.
 */
function childPackSharing(
  sessionPacks: Pick<RuntimeScope, "sessionPacks">["sessionPacks"],
  sessionDynamicTools: Pick<RuntimeScope, "sessionDynamicTools">["sessionDynamicTools"],
  // An empty binding is also a snapshot. A new pack on the parent belongs to its next Run.
  binding: SessionPackBinding | undefined,
  dynamic: readonly import("../../tool/core/index.js").DynamicTool[],
): (childSessionId: string) => void {
  return (childSessionId) => {
    if (binding !== undefined) sessionPacks.set(childSessionId, binding);
    if (dynamic.length > 0) sessionDynamicTools.set(childSessionId, dynamic);
  };
}

/** 这一跑的工具是不是由内置执行器答（同 `agent-run-tool-runner.ts` 的 `handOff`）：是，有主人的那几样才交给主人过门。 */
function builtinAnswers(launch: Pick<AgentLaunch, "runTool">, runtimeToolRunner: unknown): boolean {
  return launch.runTool === undefined && runtimeToolRunner === undefined;
}
