/**
 * **开始一次 Agent 运行的接线之二：这一轮谁来跑工具。**
 *
 * 只造**定义**，开跑之前一次也不调用。内置执行器那一处很长，是因为它在列一份依赖清单：系统工具闭集里每一样要的外部件，
 * 各归各的主人——它不是流程，拆开只会把一份清单撕成两半。
 */

import type { RuntimeScope } from "./runtime-scope.js";
import type { WaitCondition } from "../../orchestration/core/index.js";
import { isDefaultExecutor, parseCharacterRef } from "../../character/core/index.js";
import { withParamDefaults } from "../../model/core/index.js";
import { type ExactRef, createPrologueError, mintRef } from "../../kernel/core/index.js";
import { slotImpl } from "../../runtime/core/index.js";
import { isToolAllowed, prepareHandoff } from "../../agent/core/index.js";
import { sessionControlSurface, skillInvoker } from "./surfaces.js";
import { createSystemToolRunner } from "./system-tools.js";
import type { AfterWriteCheckAbout } from "./system-tools-context.js";
import { packToMessages } from "./agent-context.js";
import { type ToolRunner, FIND_TOOLS_MAX, findDeferredTools, runCodeScript } from "../../tool/core/index.js";
import type { AgentLaunch, RunCells } from "./agent-run-launch.js";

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
    | "assembly"
    | "resources"
    | "effects"
    | "workspace"
    | "systemTools"
    | "speaks"
    | "runtimeToolRunner"
    | "mcp"
    | "callMcpTool"
    | "subagentRegistry"
    | "knownSessions"
    | "delivery"
    | "boards"
    | "clockMs"
    | "background"
    | "waits"
    | "lineageOf"
    | "characters"
    | "sessionDeps"
    | "sharedSystemToolDeps"
  >,
  launch: Pick<
    AgentLaunch,
    | "rootRef"
    | "session"
    | "start"
    | "runTool"
    | "history"
    | "noWorkspace"
    | "appMode"
    | "rootless"
    | "installed"
    | "config"
    | "skillSnapshot"
    | "frozenWorkspaces"
    | "frozen"
    | "lineageDepth"
    | "mutator"
    | "visibleCatalog"
    | "ceilingTools"
    | "splitSpecs"
    | "toolSpecs"
    | "promptMessages"
    | "packFor"
    | "assembledContext"
    | "splitPack"
    | "control"
    | "inputHandling"
    | "evidence"
    | "todo"
    | "invoker"
    | "dispatchChild"
  >,
  runCells: RunCells,
): Pick<AgentLaunch, "runSignal" | "executor" | "packed"> {
  const {
    input, posture, runtimeConfig, assembly, resources, effects, workspace, systemTools, speaks,
    runtimeToolRunner, mcp, callMcpTool, subagentRegistry, knownSessions, delivery, clockMs,
    background, waits, lineageOf, characters, sessionDeps, sharedSystemToolDeps,
  } = scope;
  const {
    rootRef, session, start, runTool, history, noWorkspace, appMode, rootless, installed, config,
    skillSnapshot, frozenWorkspaces, frozen, lineageDepth, mutator, visibleCatalog, ceilingTools,
    splitSpecs, toolSpecs, promptMessages, packFor, assembledContext, splitPack, control, inputHandling,
    evidence, todo, invoker, dispatchChild,
  } = launch;

  /** A wait on this run's own step, written on the board and in the registry before the run is told it may yield. */
  const armStepWait = async (arrangement: { readonly on: readonly WaitCondition[]; readonly mode: "all" | "any"; readonly until: "success" | "settled";
    readonly onFailure: "block" | "continue"; readonly onEarlyContinue: "keep" | "cancel"; readonly deadlineInMs?: number }, reason: string) => {
    const binding = runCells.collaboration?.binding;
    if (binding === undefined || lineageDepth >= 1) {
      throw createPrologueError("TASKBOARD_NOT_BOUND", "Only a top-level run bound to a step of a task board waits with its run over; wait inside this run instead.");
    }
    if (appMode && arrangement.on.some(condition => condition.kind !== "external")) {
      throw createPrologueError("WAIT_CONDITION_INVALID", "App-tools waits use only the App's read-only external checkers, which recheck the current Session's authority.");
    }
    const at = await clockMs();
    const { deadlineInMs, ...rest } = arrangement;
    const result = await waits.arm({ session: session.ref, ...(runCells.currentRunId === undefined ? {} : { run: mintRef("run", runCells.currentRunId) }), reason, by: "agent",
      arrangement: { ...rest, scope: { board: binding.board, node: binding.node, generation: binding.generation },
        deadlineMs: at + Math.min(deadlineInMs ?? runtimeConfig.waits.maxDeadlineMs, runtimeConfig.waits.maxDeadlineMs), autoContinue: runtimeConfig.waits.autoContinue } }, at);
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
  /*
   * 写后检查由谁答：和下面 `handOff` 同一条让位顺序。这一次或 Runtime 给了整份执行器，就由它答；否则要这条
   * 会话的包里有一样标了写后检查，而且这条会话给了它的执行器（可选缝，缺了就是不查）。App 模式下只认后一种：
   * 整份执行器不算，只有这条会话自己给的执行器才答。按标记认，不按名字认。
   */
  const declaredChecker = installed?.pack.tools.find((one) => one.afterWriteCheck === true);
  const checker = declaredChecker !== undefined && !noWorkspace &&
    (!appMode && (runTool !== undefined || runtimeToolRunner !== undefined) || installed?.executors.has(declaredChecker.executor) === true)
    ? declaredChecker
    : undefined;
  const builtinRunner: ToolRunner = noWorkspace || !appMode && (rootRef === undefined || mutator === undefined)
    ? async () => { throw createPrologueError("TOOL_UNAVAILABLE", "A workspace-free Agent has no tools."); }
    : createSystemToolRunner({
      ...sharedSystemToolDeps({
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
        // A subagent reads by the reference the model got when dispatching it; a subagent's dispatcher, as such.
        name: (assignee) => {
          if (assignee.kind !== "session") return undefined;
          const all = subagentRegistry.list();
          const child = all.find((one) => one.session.id === assignee.id);
          if (child !== undefined) return `subagent ${child.ref.id}`;
          const self = all.find((one) => one.session.id === session.ref.id);
          return self !== undefined && self.parentSession.id === assignee.id ? "the session that dispatched you" : undefined;
        },
        // 板的上界用**这一次**那份：包配得动它。
        boardLimits: config.orchestration.board,
        mcpConnections: frozen.mcpConnections,
        observation: config.tool.observation,
      }),
      /*
       * 写后检查。会话的包里有标了 `afterWriteCheck` 的那一样、这条会话也有人答它，才给这个字段；否则零调用、观察里一个字不加。
       * 执行器只回一条命令：核和跑都在系统工具那边，走命令审查（`after-write-check.ts`）。
       */
      ...(checker === undefined
        ? {}
        : {
            afterWrite: {
              maxTimeoutMs: config.tool.maxTimeoutMs,
              answerWithinMs: checker.registration.timeoutMs,
              runSignal: () => runSignal.current,
              resolve: async (path: string, signal: AbortSignal, afterWriteCheck: AfterWriteCheckAbout): Promise<string> => {
                const answer = await executor({ registration: checker.registration, args: { path }, signal, afterWriteCheck });
                return typeof answer === "string" ? answer : answer.text;
              },
            },
          }),
      limits: frozen.limits,
      todo,
      evidence,
      session: () => session.ref,
      collaboration: () => runCells.collaboration?.binding,
      background: {
        outlive: runtimeConfig.background.outliveRun,
        admit: () => { background.admit(session.ref); },
        started: async (handle, summary) => {
          background.started({ id: handle, session: session.ref, ...(runCells.currentRunId === undefined ? {} : { run: mintRef("run", runCells.currentRunId) }), summary }, await clockMs());
        },
        find: (handle) => {
          const task = background.get(handle);
          return task !== undefined && lineageOf(session.ref.id).has(task.session.id) ? task : undefined;
        },
        wait: (request) => background.wait({ ids: request.handles, until: request.until, timeoutMs: request.timeoutMs,
          ...(request.match === undefined ? {} : { match: request.match }), ...(request.cursor === undefined ? {} : { cursor: request.cursor }),
          ...(request.signal === undefined ? {} : { signal: request.signal }) }),
        stop: (handle) => background.stop(handle),
      },
      waits: {
        // Only a top-level run bound to a step yields: a subagent's run is what its parent waits for, and a run bound to no
        // step has no step to wait on (docs/slices/taskboard-collaboration.md, 等待). Both wait inside their runs. Read at the
        // call: the run is bound to its step after this runner is made, before its first request.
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
      async onCommandReceipt(callId, record) {
        const bytes = new TextEncoder().encode(JSON.stringify(record));
        const stage = resources.stage({ mediaKind: "json", byteLength: bytes.byteLength, label: "command-receipt" });
        try {
          const chunk = Math.max(1, config.resource.publish.maxChunkBytes);
          for (let offset = 0; offset < bytes.byteLength; offset += chunk) {
            stage.write(bytes.subarray(offset, Math.min(offset + chunk, bytes.byteLength)));
          }
          const receiptRef = (await stage.publishDurable()).ref;
          runCells.emitToRun?.({ type: "command-receipt", callId, commandId: record.receipt.commandId,
            effectRef: record.receipt.effectRef, receiptRef });
        } catch (error) {
          stage.discard();
          throw error;
        }
      },
      mutator,
      pendings: effects.pendings,
      inputWaitTtlMs: config.tool.inputWaitTtlMs,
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
      /*
       * 收哪几种目标：认这一轮请求带出去的那一份（`requestTools` 冻住的），不在调用时另算：一轮中途 App 才写进清单的、
       * 同一批里接管或授权换了名单的，这一轮照样按请求里那一份。换掉了循环、又从不调 `requestTools` 的，才退回现算。
       */
      acknowledgeInputs: (items, at) =>
        inputHandling.acknowledge(items, { ...at, targets: runCells.acknowledgementTargets ?? splitSpecs().targets }),
      inputRefs: (ids) => inputHandling.inputRefs(ids),
      findTools: (query) => {
        const { all, split } = splitSpecs();
        if (split.deferred.length === 0) {
          return [];
        }
        const hits = findDeferredTools({
          deferred: split.deferred,
          // **在没分堆之前那一份里找**，而且是**同一次算出来的那一份**
          // ——`present` 里没有它们，正是因为它们被延后了。
          specs: all,
          query,
          limit: FIND_TOOLS_MAX,
        });
        // 交出去的形状记进这一跑：之后的请求声明它们（见 `toolSpecs`）。只记头一回交出的，账上不重复。
        const fresh = hits.map((one) => one.name).filter((name) => !runCells.foundTools.has(name));
        for (const name of fresh) runCells.foundTools.add(name);
        if (fresh.length > 0) runCells.emitToRun?.({ type: "tools-found", names: Object.freeze(fresh) });
        return hits;
      },
      subagents: {
        readReport: async (ref, offset) => {
          if (runCells.currentRunId === undefined) throw createPrologueError("RUN_NOT_RUNNING", "There is no active parent run.");
          const found = await subagentRegistry.wait({ refs: [mintRef("subagent", ref)], mode: "all", timeoutMs: 0,
            parent: { session: session.ref, run: mintRef("run", runCells.currentRunId) } });
          const child = found.settled[0]?.handle;
          if (!child) throw createPrologueError("TOOL_ARGUMENTS_INVALID", "The child has no confirmed terminal report yet.");
          const childSession = await scope.runtime.sessions.open(child.session);
          const terminal = childSession && (await childSession.terminalRuns()).find(run => run.id === child.run.id && run.revision === child.run.revision);
          if (!childSession || !terminal) throw createPrologueError("TOOL_UNAVAILABLE", "The original terminal child record is unavailable.");
          // Only the final assistant segment is a report: prior conversation,
          // thought and tool output do not become parent context through this port.
          let report = "";
          for (const event of await childSession.replay(terminal)) {
            if (event.type === "tool-call") report = "";
            else if (event.type === "text-delta") report += event.text;
          }
          if (offset > report.length) throw createPrologueError("TOOL_ARGUMENTS_INVALID", "Report offset is beyond the terminal result.");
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
          subagentRegistry.steer(mintRef("subagent", ref), text, when, {
            session: session.ref,
            run: mintRef("run", runCells.currentRunId),
          });
        },
      },
      /*
       * Every round dispatches, rootless ones included: an App-tools round hands its children the App's own tools and
       * never a directory, so "no root" no longer means "no child".
       */
      dispatchSubagent: dispatchChild(),
      /**
       * 编排入口。**每一个都委托给已有主人**——这一层不另存一份
       * 消息账。操作别人的 Session 要经策略，所以这些工具的
       * `effectKind` 是 `mutate-external`，它们走的是同一道门。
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
                sessionDeps,
                runtime: scope.runtime,
                delivery,
                session,
                collaboration: () => runCells.collaboration?.binding,
                boards: scope.boards,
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
       * 冻住那份，新角色同样只能在它之内收紧。绑定预检走的是
       * `character/profile` 那一套，不在这儿重写。
       *
       * 失败**只抛不改**：`character` 那个变量一个字节不动，原
       * 角色接着跑——拒绝接管不是把 Run 弄死。
       */
      handOff: async ({ character: target, drop, why }) => {
        // 格式的主人是 character 模块。派子 Agent 点角色走的是同一份
        // 解析——**两处各写一遍 `split("@")` 就会漂移**。
        const to = parseCharacterRef(target);
        if (to === undefined) {
          throw createPrologueError(
            "HANDOFF_TARGET_UNAVAILABLE",
            'A handoff target must be exact, as "id@version"; there is no "latest by name".',
          );
        }
        const receipt = prepareHandoff({
          from: runCells.character.ref,
          to,
          characters: {
            usable: (ref: ExactRef<"character">) => {
              try {
                return characters.resolve(ref).state === "published";
              } catch {
                return false;
              }
            },
            freeze: (one: Parameters<typeof characters.freeze>[0]) =>
              characters.freeze(one),
          },
          ceilingTools,
          ceilingSandbox: posture.sandbox,
          filter: { drop: drop as never },
          checks: {
            skill: (ref) => {
              try {
                skillSnapshot.resolve(ref);
                return true;
              } catch {
                return false;
              }
            },
            mcp: (ref) => {
              const one = mcp.list().find((each) => each.ref.id === ref.id);
              return one !== undefined && one.enabled;
            },
            instructions: (ref) => resources.inspect(ref) !== undefined,
            model: ({ protocol }) => speaks.has(protocol),
          },
        });
        /*
         * **到这一句才换。** 上面任何一步抛出来，原角色都还在。
         *
         * 换完之后 `toolSpecs()` 下一轮现取，拿到的就是新角色那份
         * 名单——「旧角色的配置不再生效」在这里成立。
         */
        runCells.character = receipt.frozen;
        /*
         * **人格也得跟着换。**
         *
         * 只换名单的话，模型手上是新角色的工具、自我认知还是旧
         * 角色的——它会接着按旧角色的假设去做新名单里没有的事，
         * 那比两样都不生效更坏。
         *
         * 重打一包：变的只有角色说明和它绑的长指令，项目约定、
         * 人的那句话、召回的材料都还是开跑时那一份。**指纹跟着
         * 换**，否则对方会拿旧前缀的缓存接着用。
         */
        const repacked = await packFor(runCells.character);
        runCells.currentPrompt = {
          messages: splitPack(repacked.pack).recipe,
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
      runScript: async ({ script }) =>
        runCodeScript({
          script,
          allowed: systemTools
            .filter((tool) => tool.available && isToolAllowed(frozen, tool.name))
            .map((tool) => tool.name),
          run: async ({ tool, args }) => {
            const result = await invoker.invoke({
              request: { name: tool, args },
              run: executor,
              recheck: () => true,
              recheckInput: () => !control.shouldStop() && runSignal.current?.aborted === false,
              ...(runSignal.current === undefined ? {} : { signal: runSignal.current }),
              now: await scope.runtime.readClock(),
            });
            return typeof result === "string" ? result : JSON.stringify(result);
          },
          // **单调读数**：墙钟往回跳一下就能让超时的脚本又「没超」。
          now: async () => (await scope.runtime.readClock()).monotonicMs,
        }),
      /*
       * 只按元数据找、按精确版本读。两件都**只读**：找不展开正文，读不
       * 扩权，也都不碰盘和网。名单外的 Skill 和 `invoke-skill` 用同一道
       * 边界：这一跑点了名单就只有名单里的。
       */
      findSkills: async (request) => {
        const { entries } = skillSnapshot.catalog({ capabilities: systemTools.filter((tool) => tool.available).map((tool) => tool.name) });
        const onList = frozen.skillNames === undefined ? entries : entries.filter((entry) => (frozen.skillNames as readonly string[]).includes(entry.id));
        const limit = Math.min(32, Math.max(1, Math.trunc(request.limit ?? 8)));
        const query = request.query?.trim().toLowerCase();
        const words = query === undefined ? [] : query.split(/\s+/).filter((word) => word.length > 0);
        const hit = (entry: (typeof onList)[number]): string | undefined => {
          if (words.length === 0) return "no query: every skill this run may use";
          const haystack = [entry.id, entry.label, entry.description ?? "", ...(entry.whenToUse ?? []), ...(entry.appliesTo ?? [])].join(" ").toLowerCase();
          if (!words.every((word) => haystack.includes(word))) return undefined;
          const conditions = [...(entry.whenToUse ?? []), ...(entry.appliesTo ?? [])].filter((condition) => words.some((word) => condition.toLowerCase().includes(word)));
          return conditions.length === 0 ? `matches "${request.query ?? ""}"` : `matches ${conditions.map((one) => `"${one}"`).join(", ")}`;
        };
        const found = [];
        for (const entry of onList) {
          const reason = hit(entry);
          if (reason === undefined) continue;
          found.push({ id: entry.id, version: entry.version, label: entry.label,
            ...(entry.description === undefined ? {} : { description: entry.description }),
            ...(entry.whenToUse === undefined ? {} : { whenToUse: entry.whenToUse }),
            ...(entry.whenNotToUse === undefined ? {} : { whenNotToUse: entry.whenNotToUse }),
            ...(entry.appliesTo === undefined ? {} : { appliesTo: entry.appliesTo }),
            tools: entry.tools, reason });
        }
        return found.slice(0, limit);
      },
      readSkill: async (request) => {
        const [id, version] = request.skill.split("@");
        if (id === undefined || version === undefined) {
          throw createPrologueError("SKILL_VERSION_REQUIRED", 'A skill reference must be exact, as "id@version"; there is no "latest by name".');
        }
        if (frozen.skillNames !== undefined && !(frozen.skillNames as readonly string[]).includes(id)) {
          throw createPrologueError("AGENT_START_WIDENS_ACCESS", `This run may only invoke ${frozen.skillNames.join(", ")}; "${id}" is not on its list.`);
        }
        const part = request.part === undefined
          ? { kind: "body" as const }
          : (() => {
            const [kind, ...rest] = request.part.split(":");
            const path = rest.join(":");
            if ((kind !== "reference" && kind !== "script") || path.length === 0) {
              throw createPrologueError("SKILL_RESOURCE_PATH_INVALID", 'part must be "reference:<path>" or "script:<path>", or omitted for the body.');
            }
            return { kind: "resource" as const, path };
          })();
        return skillSnapshot.read({ ref: mintRef("skill", `${id}@${version}`), part });
      },
      invokeSkill: skillInvoker({
        skills: skillSnapshot,
        assertRootTrusted: (ref, what) => workspace.assertTrusted(ref, what),
        /*
         * 权限岛跟普通工具同一套谓词：`toolSpecs()` 每一轮现算，
         * 接管换角色之后下一句 invoke 看见的是新名单。目录隔离仍
         * 走开跑时冻住的 `visibleHere`，不另开一本。
         */
        parentTools: () => toolSpecs().map((one) => one.name),
        hostTools: () => [
          ...systemTools.filter((tool) => tool.available).map((tool) => tool.name),
          ...visibleCatalog().map((one) => one.name),
        ],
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
        runRecipeStep: async (step) => {
          const result = await invoker.invoke({
            request: { name: step.tool, args: step.args },
            run: executor,
            recheck: () => true,
            recheckInput: () => !control.shouldStop() && runSignal.current?.aborted === false,
            ...(runSignal.current === undefined ? {} : { signal: runSignal.current }),
            now: await scope.runtime.readClock(),
          });
          return typeof result === "string" ? result : JSON.stringify(result);
        },
        // `fork` 那条路复用子 Agent 那一套：同一个 `startAgentRun`、
        // 同一本事件账、同一条副作用链。
        dispatchSubagent: dispatchChild(),
      }),
    });

  /**
   * 这一轮谁来跑工具。**四级依次让位。**
   *
   * 这一次给的 → Runtime 装的 → 这条会话装的包 → 内置的。前两级
   * 是「全包」：App 显式换掉执行器，就该由它答所有名字，包工具也
   * 不例外——它是最终装配者。
   *
   * 包那一级只认自己声明的那几个名字，别的原样交给内置。它**不是
   * 第二条链**：调用照旧从 `invoker.invoke` 进来，过同一道门、记
   * 同一本账，这里换的只是「最后谁干活」。
   */
  /**
   * 让位到哪一级，`ownedTools` / `asksUser` 就跟哪一级。
   *
   * 「谁把副作用交给主人」只有真正动手的那一位说得清。转发时把这
   * 句话丢掉的话，换执行器就等于把门也换掉了——而换执行器换的是
   * 「怎么执行」，不是「要不要过门」。包贡献的工具不在这行里：
   * 闭集里那三样有主人的名字轮不到它们答。内置提问者同样：丢掉
   * `asksUser` 会把普通提问重新变成一笔虚构 Effect。
   */
  // An App-tools run never reaches the Runtime-wide executor slot: that one may be bound to a workspace. Its pack
  // tools go to this Session's own executors and everything else to the root-free built-in runner.
  const handsOff = rootless ? builtinRunner : runTool ?? runtimeToolRunner ?? builtinRunner;

  const handOff: ToolRunner = async (callInput) => {
    if (noWorkspace) return builtinRunner(callInput);
    if (!appMode && runTool !== undefined) {
      return runTool(callInput);
    }
    if (!appMode && runtimeToolRunner !== undefined) {
      return runtimeToolRunner(callInput);
    }
    const contributed = installed?.pack.tools.find(
      (one) => one.registration.name === callInput.registration.name,
    );
    if (installed === undefined || contributed === undefined) {
      return builtinRunner(callInput);
    }
    const runner = installed.executors.get(contributed.executor);
    if (runner === undefined) {
      /*
       * 声明了执行器、这一条会话开跑时这份冻住的集合里没有。
       * **报不可用，而不是「没这个名字」**——名字是包声明的，它
       * 确实存在，只是这条会话没人干活。
       *
       * 不回全局表里再查一次：那张表若还握着回调，另一条会话后
       * 绑的同名执行器会串到已经开跑的这一次里。
       */
      throw createPrologueError(
        "TOOL_UNAVAILABLE",
        `The "${callInput.registration.name}" tool needs the "${contributed.executor}" executor, which this session did not provide.`,
      );
    }
    return runner(callInput);
  };
  const executor: ToolRunner = Object.assign(
    handOff,
    handsOff.ownedTools === undefined ? {} : { ownedTools: handsOff.ownedTools },
    handsOff.asksUser === true ? { asksUser: true as const } : {},
  );

  const packed = {
    ...start,
    ...(rootRef === undefined ? {} : { rootRef }),
    // 显式盖默认。循环那条路读的是这份 `recipe.start`，所以在这里合，
    // 不能只指望 Session 那一层——它合的那份循环看不见。
    params: withParamDefaults({ reasoningEffort: config.model.reasoningEffort }, start.params),
    // 循环仍收原已装配 recipe；Session 的开场记账由 start-agent-run 另交 caller 输入。
    // 续聊的原历史和 Context 沿 opening 接入，这里只交本轮新用户任务。
    messages:
      history === "session"
        ? promptMessages.filter((message) => message.role === "user")
        : packToMessages(assembledContext.pack),
  };

  return { runSignal, executor, packed };
}

