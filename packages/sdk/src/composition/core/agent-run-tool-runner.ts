/**
 * **开始一次 Agent 运行的接线之二：这一轮谁来跑工具。**
 *
 * 只造**定义**，开跑之前一次也不调用。内置执行器那一处很长，是因为它在列一份依赖清单：系统工具闭集里每一样要的外部件，
 * 各归各的主人——它不是流程，拆开只会把一份清单撕成两半。
 */

import { isUnknownWriteError, observationSourcesOf } from "../../tool/core/index.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { pushLedgerFailure } from "./runtime-support.js";
import { sameSessionTree, sessionTreeDescendants, takeUpStep, type WaitCondition } from "../../orchestration/core/index.js";
import { characterRegistration, isDefaultExecutor, parseCharacterRef } from "../../character/core/index.js";
import { type ModelEvent } from "../../model/core/index.js";
import { type ClockReading, createPrologueError, isPrologueError, mintRef } from "../../kernel/core/index.js";
import { slotImpl } from "../../runtime/core/index.js";
import { HISTORY_FILTER_KINDS, prepareHandoff } from "../../agent/core/index.js";
import { sessionControlSurface, skillInvoker } from "./surfaces.js";
import { skillToolsPorts } from "../../agent/core/index.js";
import { createBatchCheck, createSystemToolRunner, type SystemToolInput } from "../../agent/core/index.js";
import type { TaskBoardSurface } from "../../agent/core/index.js";
import { awaitingEventsTo, packToMessages, type AgentControl, type InnerCallScope } from "../../agent/core/index.js";
import { type StepOutput, type ToolInvoker, type ToolRunner, findDeferredTools, runScopedCodeScript } from "../../tool/core/index.js";
import type { AgentLaunch, RunCells } from "./agent-run-launch.js";
import { readSessionState } from "../../session/core/index.js";

const AGENT_MODEL_PARAM_DEFAULTS = Symbol.for("prologue.agent.modelParamDefaults");

/**
 * **接线二：这一轮谁来跑工具。**
 *
 * 内置执行器（系统工具闭集，各归各的主人，同一个调用器、同一道门），然后**四级依次让位**：这一次给的 →
 * Runtime 装的 → 这条会话装的包 → 内置的。最后把开始输入装成循环要的 `packed`。
 * 换执行器换的是「怎么执行」，不是「要不要过门」。
 */
export function wireToolRunner(
  scope: Pick<
    RuntimeScope,
    | "runtime"
    | "input"
    | "posture"
    | "runtimeConfig"
    | "selectAdapter"
    | "assembly"
    | "resources"
    | "effects"
    | "workspace"
    | "speaks"
    | "runtimeToolRunner"
    | "mcp"
    | "callMcpTool"
    | "subagentRegistry"
    | "knownSessions"
    | "boards"
    | "clockMs"
    | "background"
    | "waits"
    | "lineageOf"
    | "characters"
    | "sessionDeps"
    | "sharedSystemToolDeps"
    | "store"
    | "sessionLifecycle"
    | "effectTreePause"
    | "sessionTreeEdges"
    | "sessionLinks"
    | "ledgerFailures"
    | "continuations"
  >,
  launch: Pick<
    AgentLaunch,
    | "rootRef"
    | "session"
    | "start"
    | "runTool"
    | "startInput"
    | "history"
    | "dynamicTools"
    | "config"
    | "skillSnapshot"
    | "frozenWorkspaces"
    | "frozen"
    | "lineageDepth"
    | "mutator"
    | "ceilingTools"
    | "splitSpecs"
    | "dispatchTool"
    | "toolSpecs"
    | "listedToolNames"
    | "available"
    | "promptMessages"
    | "packFor"
    | "assembledContext"
    | "splitPack"
    | "control"
    | "evidence"
    | "todo"
    | "readObservation"
    | "invoker"
    | "dispatchChild"
  >,
  runCells: RunCells,
): Pick<AgentLaunch, "runSignal" | "executor" | "packed" | "checkBatch"> {
  const {
    input, posture, runtimeConfig, assembly, resources, effects, workspace, speaks,
    runtimeToolRunner, mcp, callMcpTool, subagentRegistry, knownSessions, clockMs,
    background, waits, lineageOf, characters, sessionDeps, sharedSystemToolDeps, ledgerFailures,
  } = scope;
  const {
    rootRef, session, start, runTool, history, dynamicTools, config,
    skillSnapshot, frozenWorkspaces, frozen, lineageDepth, mutator, ceilingTools, available,
    splitSpecs, promptMessages, packFor, assembledContext, splitPack, control,
    evidence, todo, invoker, dispatchChild,
  } = launch;
  const dynamicByName = new Map(dynamicTools.map((one) => [one.registration.name, one]));
  /**
   * `board-open`: the run bound to a board takes up its next step (`takeUpStep`), and what follows a held step — the
   * wait, the continuation, the attribution, the attempt settled when the run ends — follows it there (all read
   * `runCells.collaboration`). One take-up at a time; refused while a subagent this run dispatched is still running,
   * since its step sits under the one held.
   */
  let opening = false;
  let opened = 0;
  const openStep: NonNullable<TaskBoardSurface["open"]> = async (step) => {
    const board = frozen.collaboration?.board;
    const runId = runCells.currentRunId;
    if (board === undefined || runId === undefined) {
      throw createPrologueError("TASKBOARD_NOT_BOUND", "Taking up a step needs a run bound to a task board; nothing changed.");
    }
    if (opening) throw createPrologueError("TASKBOARD_CONFLICT", "Another board-open of this run is still under way; nothing changed.");
    if (subagentRegistry.hasRunningChild(runId)) {
      throw createPrologueError("TASKBOARD_CONFLICT", "A subagent you dispatched is still running; wait for it or stop it before taking up another step. Nothing changed.");
    }
    opening = true;
    try {
      const run = mintRef("run", runId);
      const before = runCells.collaboration;
      opened += 1;
      const cell = await takeUpStep(scope.boards, {
        board,
        ...(runCells.assertCurrent === undefined ? {} : { assertCurrent: runCells.assertCurrent }),
        held: before,
        who: { session: session.ref, ...(isDefaultExecutor(runCells.character) ? {} : { character: runCells.character.ref }) },
        run,
        key: `${runId}/open-${String(opened)}`,
        step: "node" in step ? step : { add: step.add, version: step.version ?? scope.boards.get(mintRef("task-board", board)).version },
        limits: config.orchestration.board,
        now: clockMs,
      });
      runCells.collaboration = cell;
      if (before !== undefined) await scope.continuations.leave(runId);
      scope.continuations.enter({ run, session: session.ref, binding: cell.binding, cancel: () => runCells.requestRunCancel() });
      return scope.boards.get(mintRef("task-board", board));
    } finally {
      opening = false;
    }
  };
  /** Children's final reports this run already replayed, by terminal attempt (`run@revision`). Lives as long as the run. */
  const finalReports = new Map<string, string>();
  /** This session's lineage: the sessions above it (`lineageOf`) and the subagents below it. */
  const sameLineage = (id: string): ReadonlySet<string> =>
    new Set([...lineageOf(id), ...sessionTreeDescendants(id, subagentRegistry.links())]);
  /** 这一跑授权的全部工具名（`splitSpecs().all`：系统 + 插件 / 包 / MCP + 动态，含延后的），每轮现算；技能按实际授权复核。 */
  const authorizedToolNames = (): readonly string[] => splitSpecs().all.map((one) => one.name);

  /** A wait on this run's own step, written on the board and in the registry before the run is told it may yield. */
  const armStepWait = async (arrangement: { readonly on: readonly WaitCondition[]; readonly mode: "all" | "any"; readonly until: "success" | "settled";
    readonly onFailure: "block" | "continue"; readonly onEarlyContinue: "keep" | "cancel"; readonly deadlineInMs?: number }, reason: string) => {
    const binding = runCells.collaboration?.binding;
    if (binding === undefined || lineageDepth >= 1) {
      throw createPrologueError("TASKBOARD_NOT_BOUND", "Only a top-level run bound to a step of a task board waits with its run over; wait inside this run instead.");
    }
    const at = await clockMs();
    const { deadlineInMs, ...rest } = arrangement;
    const result = await waits.arm({ session: session.ref, ...(runCells.currentRunId === undefined ? {} : { run: mintRef("run", runCells.currentRunId) }), reason, by: "agent",
      arrangement: { ...rest, scope: { kind: "board-step", board: binding.board, node: binding.node, generation: binding.generation },
        ...(deadlineInMs === undefined ? {} : { deadlineMs: at + Math.min(deadlineInMs, config.waits.maxDeadlineMs) }),
        autoContinue: config.waits.autoContinue } }, at, config.waits);
    return result.already ? { already: result.wait } : { parked: result.wait };
  };

  /**
   * 内置那份：系统工具闭集里那些，各归各的主人。
   *
   * 给它一个名字，是因为下面那份要在它前面插一脚（包贡献的工具走
   * 自己的执行器），而 `?? createSystemToolRunner({…})` 那样内联着
   * 没法被引用。
   */
  const runSignal: { current: AbortSignal | undefined } = { current: undefined };
  const innerStep = innerStepRunner({ invoker, executor: () => executor, control, runSignal,
    start: now => {
      if (!runCells.startInnerTool) throw createPrologueError("CANCELLED", "This run is no longer active.");
      runCells.startInnerTool(now);
    },
    handedOff: () => runCells.historyDrop !== undefined,
    emit: (event) => runCells.emitToRun?.(event), now: () => scope.runtime.readClock() });
  const { resolveCheck, resolveBatchChecks } = launch.startInput;
  /*
   * 没有根时 `rootRef` / `mutator` 都不给：文件与命令工具在调用器门口就报不可用（`applyRootReadiness`），万一走到
   * 这里也是 `TOOL_UNAVAILABLE`（`createToolContext` 的 `noRoot`）；不碰工作区的那些照常答。
   */
  /** 模型给的会话引用可能根本不是一个合法键：认不出来就是不在，不把存储的报错递给模型。 */
  const sessionPresent = async (id: string): Promise<boolean> => {
    try {
      const state = scope.sessionLifecycle.ephemeral(id) ?? await readSessionState(scope.store, mintRef("session", id));
      return state !== undefined && state !== "purged";
    } catch {
      return false;
    }
  };
  const systemToolInput: SystemToolInput = {
      ...sharedSystemToolDeps({
        toolUsage: id => runCells.toolUsage?.(id),
        onResultMeta: (id, meta) => {
          runCells.resultMeta ??= new Map();
          runCells.resultMeta.set(id, meta);
        },
        rootRef,
        ignore: assembledContext.ignore,
        /*
         * 报进展记的是**现在**在跑的那个角色，不是开跑时那个：这一
         * 条 Run 里接管过的话，之后那几条进展写的是新角色。没绑档案
         * 就是没有人——凭空写个名字等于替 App 认了一个角色。
         */
        by: () => (isDefaultExecutor(runCells.character) ? undefined : runCells.character.ref),
        session: () => session.ref,
        collaboration: () => runCells.collaboration?.binding,
        openStep,
        ...(lineageDepth >= 1 && frozen.collaboration?.node !== undefined ? { reach: {
          board: frozen.collaboration.board, node: frozen.collaboration.node,
          ...(runCells.assertCurrent === undefined ? {} : { assertCurrent: runCells.assertCurrent }),
        } } : {}),
        ...(frozen.collaboration === undefined ? {} : { bound: frozen.collaboration.board }),
        sessionPresent,
        // A subagent reads by the reference the model got when dispatching it; a subagent's dispatcher, as such.
        name: (assignee) => {
          if (assignee.kind !== "session") return undefined;
          const child = subagentRegistry.linkForSession(assignee.id);
          if (child !== undefined) return `subagent ${child.ref.id}`;
          const self = subagentRegistry.linkForSession(session.ref.id);
          return self !== undefined && self.parentSession.id === assignee.id ? "the session that dispatched you" : undefined;
        },
        // 板的上界用**这一次**那份：包配得动它。
        boardLimits: config.orchestration.board,
        mcpConnections: frozen.mcpConnections,
        observation: config.tool.observation,
        surfaceLimits: config.tool.surface,
        imageLimits: config.model.images,
        uiLimits: config["ui-control"],
        maxImageBytes: config.tool.maxImageBytes ?? Infinity,
        intakeLimits: config.resource.intake,
      }),
      ...(resolveCheck && {
        afterWrite: {
          resolveCheck,
          maxTimeoutMs: config.tool.maxTimeoutMs,
          ...(config.workspace.commandTimeoutMs !== undefined && { commandTimeoutMs: config.workspace.commandTimeoutMs }),
          answerWithinMs: config.tool.quickTimeoutMs,
          runSignal: () => runSignal.current,
        },
      }),
      limits: frozen.limits,
      todo,
      evidence,
      session: () => session.ref, run: () => runCells.currentRunId === undefined ? undefined : mintRef("run", runCells.currentRunId),
      // 同一血缘：派它的上级、它自己、它派出的子任务。界面目标与后台命令在这一支里互通。
      lineage: () => sameLineage(session.ref.id),
      collaboration: () => runCells.collaboration?.binding,
      ...(frozen.collaboration === undefined ? {} : { boundBoard: frozen.collaboration.board }),
      background: {
        outlive: runtimeConfig.background.outliveRun,
        admit: () => background.admit(session.ref, config.background.maxPerSession),
        started: async (handle, summary, release) => {
          const now = await clockMs();
          release?.();
          background.started({ id: handle, session: session.ref, ...(runCells.currentRunId === undefined ? {} : { run: mintRef("run", runCells.currentRunId) }), summary }, now);
        },
        find: (handle) => {
          const task = background.get(handle);
          return task !== undefined && sameLineage(session.ref.id).has(task.session.id) ? task : undefined;
        },
        wait: ({ handles, ...options }) => background.waitForAgent(session.ref.id, { ...options, ids: handles, ...(config.background.maxWaitOutputChars !== undefined && { maxWaitOutputChars: config.background.maxWaitOutputChars }) }),
        stop: (handle) => background.stop(handle),
      },
      waits: {
        // Only a top-level run bound to a step yields: a subagent's run is what its parent waits for, and a run bound to no
        // step has no step to wait on (docs/slices/taskboard-collaboration.md, 等待). Both wait inside their runs. Read at the
        // call: the run is bound to its step after this runner is made, before its first request.
        maxReasonChars: config.waits.maxReasonChars,
        get canPark() { return lineageDepth < 1 && runCells.collaboration?.binding !== undefined; },
        // await-commands park and session-send wait: any of these, until it succeeds; a failure is the step's to handle.
        park: (on, reason) => armStepWait({ on, mode: "any", until: "success", onFailure: "continue", onEarlyContinue: "keep" }, reason),
        arm: (arrangement, reason) => armStepWait(arrangement, reason),
        yieldTo: (child) => control.requestYield(child),
      },
      // Read-only views of the children's workspaces, when the parent was granted them.
      ...(frozenWorkspaces?.parentReads
        ? { readRoots: frozenWorkspaces.workspaces.map(({ id, rootRef }) => ({ id, rootRef })) }
        : {}),
      onCommandProgress(callId, progress) {
        runCells.emitToRun?.({ type: "command-progress", callId, ...progress });
      },
      async onCommandReceipt(callId, record) {
        let stage: ReturnType<typeof resources.stage> | undefined;
        try {
          const bytes = new TextEncoder().encode(JSON.stringify(record));
          stage = resources.stage({ mediaKind: "json", byteLength: bytes.byteLength, label: "command-receipt" });
          const chunk = Math.max(1, config.resource.publish.maxChunkBytes);
          for (let offset = 0; offset < bytes.byteLength; offset += chunk) {
            stage.write(bytes.subarray(offset, Math.min(offset + chunk, bytes.byteLength)));
          }
          const receiptRef = (await stage.publishDurable()).ref;
          runCells.emitToRun?.({ type: "command-receipt", callId, commandId: record.receipt.commandId,
            effectRef: record.receipt.effectRef, receiptRef });
          await runCells.recordReceipt?.({ kind: "command", effectRef: record.receipt.effectRef,
            commandId: record.receipt.commandId, receiptRef });
        } catch (error) {
          stage?.discard();
          await runCells.recordReceipt?.({ kind: "command", effectRef: record.receipt.effectRef,
            commandId: record.receipt.commandId });
          // 命令照样交回结果（不锁对账）；这一份附带记录没落下，App 该知道。
          pushLedgerFailure(ledgerFailures, { kind: "ledger-write-failed",
            detail: `The receipt of command ${record.receipt.commandId} (call ${callId}) was not saved; the command ran and its result was returned.`,
            ...(isPrologueError(error) ? { code: error.code } : {}) });
          throw error;
        }
      },
      mutator,
      pendings: effects.pendings,
      inputWaitTtlMs: config.tool.inputWaitTtlMs,
      allowModelTextLimit: config.tool.allowModelTextLimit,
      ...(config.tool.askUserQuestionTypes === undefined ? {} : { askUserQuestionTypes: config.tool.askUserQuestionTypes }),
      // 这一跑带了自己的名单就核这一份，和模型看到的 `refKinds` 是同一份。
      ...(frozen.askUserReferenceKinds !== undefined ? { askUserReferenceKinds: frozen.askUserReferenceKinds }
        : config.tool.askUserReferenceKinds !== undefined ? { askUserReferenceKinds: config.tool.askUserReferenceKinds } : {}),
      now: () => scope.runtime.readClock(),
      /**
       * 派子 Agent。**同一个 Runtime、同一条副作用链、同一本事件账**
       * ——它是调度，不是第二套执行核。
       */
      /**
       * 等已经派出去的那几个、或者跟其中一个说话。
       *
       * 引用是字符串进来的（模型只会给字符串），在这里换回引用——
       * 认不出来就是**明确的失败**，不是「等了个空」。
       */
      callMcpTool: (held) =>
        callMcpTool({
          ...held,
          ...(runSignal.current === undefined ? {} : { signal: runSignal.current }),
        }),
      /**
       * 取延后了的那几份规格。**每一轮现算**——接管换了角色之后，
       * 延后的那一堆也跟着换。
       *
       * 一条都没延后的时候**不接**：那一项于是照实报「这台上没有
       * 延后的东西」，而不是回一份空名单让模型以为自己搜错了词。
       */
      /**
       * 这一轮还剩多少地方。**念的是这一次真的装出来那一包**。
       *
       * 不是按历史条数估：压缩之后条数一样而内容已经换了一份。
       */
      contextRemaining: () => ({
        used: assembledContext.pack.tokens,
        window: assembledContext.pack.windowTokens,
        basis: assembledContext.pack.basis,
      }),
      // 自节奏休眠落到这一跑的控制面；上限和形状在那儿核。
      sleep: (ms) => control.sleep(ms),
      inputsRead: { session: session.ref.id, has: (steerId) => control.hasRead(steerId) && !runCells.carryDropped.has(steerId) },
      readLimits: config.workspace.read,
      readObservation: launch.readObservation,
      findTools: (query, limit = config.tool.discovery.pageSize) => {
        const { all, split } = splitSpecs();
        return findDeferredTools({
          deferred: split.deferred.filter(note => !runCells.foundTools.has(note.name)),
          specs: all,
          query,
          limit,
        });
      },
      onToolsFound: names => {
        for (const name of names) runCells.foundTools.add(name);
        runCells.emitToRun?.({ type: "tools-found", names });
      },
      subagents: {
        readReport: async (ref, offset, signal) => {
          if (runCells.currentRunId === undefined) throw createPrologueError("RUN_NOT_RUNNING", "There is no active parent run.");
          const found = await subagentRegistry.wait({ refs: [mintRef("subagent", ref)], mode: "all", timeoutMs: 0, ...(signal && { signal }),
            parent: { session: session.ref, run: mintRef("run", runCells.currentRunId) } });
          const child = found.settled[0]?.handle;
          if (!child) throw createPrologueError("TOOL_ARGUMENTS_INVALID", "The child has no confirmed terminal report yet.");
          // A terminal attempt never changes: replay it once per parent run, later pages read the held text (OM-C09).
          const attempt = `${child.run.id}@${child.run.revision}`;
          let report = finalReports.get(attempt);
          if (report === undefined) {
            signal?.throwIfAborted();
            const childSession = await scope.runtime.sessions.open(child.runSession ?? child.session);
            signal?.throwIfAborted();
            const terminal = childSession && (await childSession.terminalRuns()).find(run => run.id === child.run.id && run.revision === child.run.revision);
            if (!childSession || !terminal) throw createPrologueError("TOOL_UNAVAILABLE", "The original terminal child record is unavailable.");
            // Only the final assistant segment is a report: prior conversation,
            // thought and tool output do not become parent context through this port.
            report = "";
            signal?.throwIfAborted();
            for (const event of await childSession.replay(terminal)) {
              if (event.type === "tool-call") report = "";
              else if (event.type === "text-delta") report += event.text;
            }
            signal?.throwIfAborted();
            finalReports.set(attempt, report);
          }
          // Reading past the end is the end of the report, not a mistake.
          if (offset >= report.length) return { text: "", offset, total: report.length, nextOffset: null, state: child.state };
          const end = Math.min(report.length, offset + Math.max(1, config.orchestration.maxReportSummaryChars));
          return { text: report.slice(offset, end), offset, total: report.length, nextOffset: end < report.length ? end : null, state: child.state };
        },
        wait: (waitInput) => {
          if (runCells.currentRunId === undefined) {
            throw createPrologueError(
              "RUN_NOT_RUNNING",
              "A parent can only wait for subagents from a running run.",
            );
          }
          return subagentRegistry.wait({
            ...(waitInput.refs === undefined
              ? {}
              : {
                  refs: waitInput.refs.map((one) =>
                    mintRef("subagent", one),
                  ),
                }),
            ...(waitInput.signal && { signal: waitInput.signal }),
            mode: waitInput.mode,
            timeoutMs: waitInput.timeoutMs,
            parent: {
              session: session.ref,
              run: mintRef("run", runCells.currentRunId),
            },
          });
        },
        steer: (ref, text, when) => {
          if (runCells.currentRunId === undefined) {
            throw createPrologueError(
              "RUN_NOT_RUNNING",
              "A parent can only steer a subagent from a running run.",
            );
          }
          return subagentRegistry.steer(mintRef("subagent", ref), text, when, {
            session: session.ref,
            run: mintRef("run", runCells.currentRunId),
          }, config.orchestration.subagent.maxSteerChars);
        },
      },
      dispatchSubagent: dispatchChild(),
      /**
       * 编排入口。**每一个都委托给已有主人**——这一层不另存一份
       * 消息账。它们和别的工具从同一个调用器进来、过同一道门；种类按真实
       * 副作用定（建会话、分叉是只读，发消息、归档是本机写）。
       *
       * **App 换得掉，也关得掉。** 关掉这一槽时不回落到内置：那样
       * 「已关闭」就是一句谎话——回执说 `disabled`，而那七个编排
       * 工具照样在开会话、发信、注入。这里干脆不给这个字段，于是
       * 它们报 `TOOL_UNAVAILABLE`（`system-tools.ts` 早就这么判了），
       * 和「系统工具闭集永远全员在场，装配缺了就标不可用」同一条：
       * 工具还在名单上，只是**这台 Runtime 没接**。
       */
      ...(assembly.slots.collaboration.state === "ready"
        ? {
            orchestration:
              slotImpl<Parameters<typeof createSystemToolRunner>[0]["orchestration"]>(
                assembly,
                input.slots,
                "collaboration",
              ) ??
              sessionControlSurface({
                knownSessions,
                assertCurrent() {
                  runCells.assertCurrent?.();
                  if (runSignal.current?.aborted || control.shouldStop() || session.state !== "active") {
                    throw createPrologueError("CANCELLED", "The run ended before sending the message.");
                  }
                },
                sessionDeps,
                runtime: scope.runtime,
                session,
                collaboration: () => runCells.collaboration?.binding,
                boards: scope.boards,
                sameTree: (to) => sameSessionTree(session.ref.id, to, scope.sessionTreeEdges()),
                ...(input.boardAccess === undefined ? {} : { boardAccess: input.boardAccess }),
                ...(input.sessionsReach === undefined ? {} : { sessionsReach: input.sessionsReach }),
                paused: (id) => scope.effectTreePause.pausedNotice(id),
                sessionLinks: scope.sessionLinks,
              }),
          }
        : {}),
      /*
       * 编排脚本里每一次调用**走这一轮工具调用走的同一条链**。
       *
       * 名单是 `frozen` 那份（这一次 Run 冻住的允许集），所以
       * 脚本点不到它够不着的东西；而每一次调用仍逐个过门——
       * 「已经在脚本里了」不是跳过策略求交的理由。
       */
      /*
       * 换个角色接着跑。
       *
       * **接管不扩权**：`prepareHandoff` 拿到的天花板就是这一次
       * 冻住那份，新角色的偏好同样只和它求交。绑定可用性走的是
       * `character/profile` 那一套，不在这儿重写。
       *
       * 失败**只抛不改**：`character` 那个变量一个字节不动，原
       * 角色接着跑——拒绝接管不是把 Run 弄死。
       */
      handOff: async ({ character: target, drop, why, signal }) => {
        // 格式的主人是 character 模块。派子 Agent 点角色走的是同一份
        // 解析——两处各写一遍就会漂移。
        const to = parseCharacterRef(target);
        if (to === undefined) {
          throw createPrologueError(
            "HANDOFF_TARGET_UNAVAILABLE",
            "A handoff target must name a character by its id.",
          );
        }
        /*
         * 交给现在这个角色：什么都不变，不发 `handed-off`（账上不出现一次没发生的换人）。`drop` 照样核闭集
         * （写错的类名和真接管一样报错），但不丢任何东西：没有换人，就没有「给新角色看的那份历史」。
         */
        if (to.id === runCells.character.ref.id) {
          const unknown = drop.filter((kind) => !(HISTORY_FILTER_KINDS as readonly string[]).includes(kind));
          if (unknown.length > 0) {
            throw createPrologueError("HANDOFF_FILTER_INVALID", `A handoff cannot drop ${unknown.map((one) => `"${one}"`).join(", ")}; history filters come from a closed set.`);
          }
          return { to: to.id, dropped: [], unchanged: true };
        }
        const registered = characterRegistration(characters, to);
        const outgoing = runCells.character;
        const receipt = prepareHandoff({
          from: runCells.character.ref,
          to,
          characters: {
            usable: registered,
            freeze: (one: Parameters<typeof characters.freeze>[0]) =>
              characters.freeze(one),
          },
          ceilingTools,
          ceilingSandbox: posture.sandbox,
          filter: { drop: drop as never },
          checks: {
            skill: ref => (!frozen.skillNames || frozen.skillNames.includes(ref.id)) &&
              skillSnapshot.catalog({ capabilities: ceilingTools, ids: [ref.id] }).entries.length > 0,
            mcp: (ref) => {
              const one = mcp.list().find((each) => each.ref.id === ref.id);
              return one !== undefined && one.enabled;
            },
            instructions: (ref) => resources.inspect(ref) !== undefined,
            model: ({ protocol }) => speaks.has(protocol),
          },
        });
        // 先把新角色和它的指令重打包成功，再原子切换角色与当前 Prompt；任何失败都不撕裂两者。
        const repacked = await packFor(receipt.frozen);
        runCells.assertCurrent?.();
        if (signal?.aborted || runSignal.current?.aborted || control.shouldStop() || session.state !== "active") {
          throw createPrologueError("CANCELLED", "The run ended before the character could take over.");
        }
        if (runCells.character !== outgoing || !registered()) {
          throw createPrologueError("HANDOFF_TARGET_UNAVAILABLE", "The active or requested character changed during handoff.");
        }
        const next = splitPack(repacked.pack);
        // Compare against the outgoing actor before switching. Carry only
        // newly visible, revocable data, never the original task or history.
        const added = next.opening.filter(item => item.skillAccess && !item.skillAccess());
        runCells.historyDrop = receipt.dropped;
        runCells.character = receipt.frozen;
        runCells.handoffMaterials = added.filter(item => item.skillAccess?.());
        runCells.currentPrompt = {
          messages: next.recipe,
          fingerprint: repacked.pack.fingerprint,
        };
        runCells.emitToRun?.({
          type: "handed-off",
          from: receipt.from.id,
          to: receipt.to.id,
          dropped: receipt.dropped,
          ...(why === undefined ? {} : { why }),
        });
        return { to: receipt.to.id, dropped: receipt.dropped };
      },
      runScript: async ({ script, ...outer }) =>
        runScopedCodeScript({
          script,
          limits: config.tool.code,
          allowed: [...launch.toolSpecs().map(one => one.name), ...launch.listedToolNames()],
          authorize: ({ call, args }) => {
            if (launch.dispatchTool?.name !== call) return;
            // Validate the actual child fields of literal and constructed objects before the first write.
            // A loop item or prior result only reveals its fields at execution. Check its grant here too.
            const value = args.subagent;
            if (!value || typeof value !== "object") { launch.dispatchTool.resolve(args); return; }
            const child = "literal" in value ? value.literal : "item" in value || "from" in value ? {}
              : "object" in value ? value.object : value.list;
            launch.dispatchTool.resolve({ ...args, subagent: child });
          },
          run: ({ tool, args }) => innerStep(launch.dispatchTool?.name === tool
            ? launch.dispatchTool.resolve(args) : { name: tool, args }, outer),
          // **单调读数**：墙钟往回跳一下就能让超时的脚本又「没超」。
          now: async () => (await scope.runtime.readClock()).monotonicMs,
        }, outer.signal),
      ...skillToolsPorts({ skills: skillSnapshot, frozen, capabilities: authorizedToolNames,
        isTrusted: root => workspace.get(root)?.trusted === true,
        assertRootTrusted: (ref, what) => workspace.assertTrusted(ref, what) }),
      onSkillInvoked: event => runCells.emitToRun?.(event),
      invokeSkill: skillInvoker({
        skills: skillSnapshot,
        assertRootTrusted: (ref, what) => workspace.assertTrusted(ref, what),
        /*
         * 权限岛跟普通工具同一份名单：`authorizedToolNames()` 每一轮现算（含延后的），
         * 接管换角色之后下一句 invoke 看见的是新名单。Host 那一层是开跑时算好的 `available`
         * （同样走冻住的 `visibleHere`），不另开一本。
         */
        parentTools: authorizedToolNames,
        hostTools: () => available,
        // 要凭据的技能：名字经 `runtime.credentials` 认得、Host 现在说 `ready` 的才算配好（只有名字，没有值）。
        credentialsReady: async (names) => {
          const snapshots = await scope.input.host.listCredentials();
          const ready = new Set(snapshots.filter((one) => one.state === "ready").map((one) => one.label));
          return names.filter((name) => ready.has(name));
        },
        frozen,
        config,
        /*
         * 配方的每一步走**这一轮工具调用走的同一条链**。
         *
         * `executor` 在下面几行才赋值，但这个箭头函数只在有人真的
         * 调一份配方时才跑，那时它早就有了。绕过它另接一条执行路径
         * 会好写得多，也正好是这一册不许有的那种路径：配方不是
         * 近路，它只是没有循环。
         */
        runRecipeStep: (step, outer) => innerStep({ name: step.tool, args: step.args }, outer),
        // `fork` 那条路复用子 Agent 那一套：同一个 `startAgentRun`、
        // 同一本事件账、同一条副作用链。
        dispatchSubagent: dispatchChild(),
      }),
  };
  const builtinRunner: ToolRunner = createSystemToolRunner(systemToolInput);

  // Run override, Runtime executor, session-local tool, then the built-in runner.
  /*
   * 「谁把副作用交给主人」由调用器的登记说（`subjectOf`）：只有内置执行器答这一跑的工具时，装配根才给
   * 闭集里有主人的那几样带上它（见 `agent-run-collaborators.ts`）。换执行器换的是「怎么执行」，不是
   * 「要不要过门」。
   *
   * 没有根的跑也是这四级：Runtime 级执行器即使绑在某个根上也够不着它——工作区文件 / 命令工具在这一跑的调用器
   * 门口就报不可用，一次也交不到任何执行器手上。
   */
  const handOff: ToolRunner = async (callInput) => {
    if (runCells.historyDrop !== undefined) {
      throw createPrologueError("AGENT_TOOL_NOT_ALLOWED", "The previous role already handed off this turn.");
    }
    if (runTool !== undefined) return runTool(callInput);
    if (runtimeToolRunner !== undefined) return runtimeToolRunner(callInput);
    const dynamic = dynamicByName.get(callInput.registration.name);
    if (dynamic !== undefined) return dynamic.run(callInput);
    const current = runSignal.current;
    if (!current || current === callInput.signal) return builtinRunner(callInput);
    const signal = callInput.signal ? AbortSignal.any([current, callInput.signal]) : current;
    return builtinRunner({ ...callInput, signal });
  };
  const executor: ToolRunner = handOff;

  // 这一跑的根只认 `startAgentRun` 上那一个：模型那层开始输入里另写的 `rootRef` 不进来（有根时被盖掉，没根时也不借它）。
  const { rootRef: _modelLayerRoot, ...startWithoutRoot } = start;
  const packed = {
    ...startWithoutRoot,
    ...(rootRef === undefined ? {} : { rootRef }),
    // 模型超时的默认档：按次给的盖它。
    ...(start.timeoutMs === undefined && config.model.timeoutMs !== undefined ? { timeoutMs: config.model.timeoutMs } : {}),
    ...(start.idleTimeoutMs === undefined && config.model.idleTimeoutMs !== undefined ? { idleTimeoutMs: config.model.idleTimeoutMs } : {}),
    // 仅保留本次显式传入的 params；来自 config.model 的默认档（reasoningEffort / maxOutputTokens / includeUsage）
    // 按每次实际命中的 target 协议在循环内动态解析，避免跨协议 switchModel / fallback 误伤或漏带默认档。
    params: start.params ?? {},
    // 循环仍收原已装配 recipe；Session 的开场记账由 start-agent-run 另交 caller 输入。
    // 续聊的原历史和 Context 沿 opening 接入，这里只交本轮新用户任务。
    messages:
      history === "session"
        ? promptMessages.filter((message) => message.role === "user")
        : packToMessages(assembledContext.pack),
  };
  const paramDefaults = Object.freeze({
    ...(config.model.reasoningEffort === undefined ? {} : { reasoningEffort: config.model.reasoningEffort }),
    ...(config.model.maxOutputTokens === undefined ? {} : { maxOutputTokens: config.model.maxOutputTokens }),
    ...(config.model.includeUsage === undefined ? {} : { includeUsage: config.model.includeUsage }),
  });
  if (Object.keys(paramDefaults).length > 0) {
    Object.defineProperty(packed, AGENT_MODEL_PARAM_DEFAULTS, {
      value: paramDefaults,
      enumerable: false,
    });
  }

  const runBatch = resolveBatchChecks && createBatchCheck(systemToolInput, {
    resolve: resolveBatchChecks,
    limits: {
      maxTimeoutMs: config.tool.maxTimeoutMs,
      ...(config.workspace.commandTimeoutMs !== undefined && { commandTimeoutMs: config.workspace.commandTimeoutMs }),
      answerWithinMs: config.tool.quickTimeoutMs,
    },
    observation: config.tool.observation,
    runSignal: () => runSignal.current,
    awaitApproval: async (waiting, at) => {
      if (runCells.emitToRun) awaitingEventsTo(runCells.emitToRun).onAwaiting?.(waiting);
      return effects.whenSettled(waiting.ref, at, runSignal.current);
    },
    batch: () => evidence.turnSoFar(),
  });
  const checkBatch: AgentLaunch["checkBatch"] = runBatch && (async (callId) => {
    try {
      const text = await runBatch(callId);
      return text === undefined ? undefined : { text };
    } catch (error) {
      if (!isPrologueError(error) || error.code !== "EFFECT_RECONCILE_REQUIRED") throw error;
      return { text: `${error.code}: ${error.safeMessage}`, unknown: true as const };
    }
  });
  return { runSignal, executor, packed, ...(checkBatch && { checkBatch }) };
}

/**
 * 脚本和配方里的一步：**走这一轮工具调用走的同一条链**（同一个调用器、同一个执行器），复核和循环同一句。
 *
 * 落到等人上时和循环一样停下来等、发同一种事件，不把询问读成拒绝；等的那一段外层的期限停表。外层停了
 * （超时、取消）、Run 取消或到了终态，这一步的等待随之撤掉——迟到的批准派不出任何东西。
 */
function innerStepRunner(deps: {
  readonly invoker: ToolInvoker;
  readonly start: (now: ClockReading) => void;
  readonly handedOff: () => boolean;
  readonly executor: () => ToolRunner;
  readonly control: Pick<AgentControl, "shouldStop" | "subscribe">;
  readonly runSignal: { readonly current: AbortSignal | undefined };
  readonly emit: (event: ModelEvent) => void;
  readonly now: () => Promise<ClockReading>;
}): (request: { readonly name: string; readonly args: Readonly<Record<string, unknown>> }, outer: InnerCallScope) => Promise<StepOutput> {
  const { control, runSignal } = deps;
  const events = awaitingEventsTo(deps.emit);
  return async (request, outer) => {
    if (deps.handedOff()) throw createPrologueError("AGENT_TOOL_NOT_ALLOWED", "Only the next role can request another step after a handoff.");
    const stop = new AbortController();
    const sources = [runSignal.current, outer.signal].filter((one): one is AbortSignal => one !== undefined);
    const halt = (): void => { if (!stop.signal.aborted) stop.abort(sources.find((one) => one.aborted)?.reason); };
    for (const one of sources) one.addEventListener("abort", halt, { once: true });
    if (sources.some((one) => one.aborted)) halt();
    const unwatch = control.subscribe(() => { if (control.shouldStop()) halt(); });
    let waited: (() => void) | undefined;
    const holdOuter = (): void => {
      if (waited !== undefined || outer.waitForInput === undefined) return;
      void outer.waitForInput(new Promise<void>((resolve) => { waited = resolve; })).catch(() => undefined);
    };
    const live = (): boolean => !deps.handedOff() && !control.shouldStop() && !stop.signal.aborted && runSignal.current?.aborted === false;
    try {
      const now = await deps.now();
      if (!live()) throw createPrologueError("CANCELLED", "The run ended before this step could start.");
      const paused = deps.invoker.pausedFor?.(request.name);
      if (paused) throw paused;
      deps.start(now);
      outer.usedSource?.(request.name);
      const result = await deps.invoker.invoke({
        request,
        // Only the executor sees the outer correlation. Inner requests keep their own effect and replay identities.
        run: outer.parentCallId && ["invoke-skill", "run-script", "generate-image", "web-search", "speak", "transcribe"].includes(request.name)
          ? (call => deps.executor()({ ...call, callId: outer.parentCallId! })) : deps.executor(),
        recheck: live,
        recheckInput: live,
        signal: stop.signal,
        onAwaiting: (effect) => { holdOuter(); events.onAwaiting?.(effect); },
        onAwaitingInput: (question) => { holdOuter(); events.onAwaitingInput?.(question); },
        ...(events.onAwaitingInputClosed === undefined ? {} : { onAwaitingInputClosed: events.onAwaitingInputClosed }),
        now,
      });
      if (result.unknownOutcome) outer.leftUnknown?.();
      const origins = observationSourcesOf(result);
      for (const name of origins) outer.usedSource?.(name);
      const text = typeof result === "string" ? result : JSON.stringify(result);
      return origins.some(name => typeof name !== "string") ? { scopedText: text } : text;
    } catch (error) {
      if (isUnknownWriteError(error)) outer.leftUnknown?.();
      throw error;
    } finally {
      waited?.();
      unwatch();
      for (const one of sources) one.removeEventListener("abort", halt);
    }
  };
}
