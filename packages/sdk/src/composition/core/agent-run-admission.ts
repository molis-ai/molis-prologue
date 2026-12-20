/**
 * **开始一次 Agent 运行的第一段：准入。**
 *
 * 从 `startAgentRun` 里拆出来的（见 `composition/README.md`）：那个函数原来是 1800 行的一条直线，现在它是
 * 一条编排——按顺序接起几个同步段，**所有 `await` 都留在编排里**，这样拆开以后每一步的先后和微任务次数
 * 都和原来一样。
 */

import type { RuntimeScope } from "./runtime-scope.js";
import { assertReady } from "./runtime-support.js";
import { applyRootReadiness, applyToolReadiness } from "./system-tool-readiness.js";
import { freezeAgentGrants } from "../../agent/core/index.js";
import { admitGrantTools } from "./agent-run-recipe.js";
import { freezeSessionPackBinding } from "../../scenario-pack/core/index.js";
import { createPrologueError } from "../../kernel/core/index.js";
import { assertAssembled, assertSlotReady } from "../../runtime/core/index.js";
import { mergeDynamicTools, assertDynamicNames } from "../../tool/core/index.js";
import type { AgentLaunch } from "./agent-run-launch.js";
import { freezeQueuedChoice } from "../../agent/core/index.js";
import { checkCollaboration, freezeCollaboration } from "../../orchestration/core/index.js";

/**
 * **零、准入：这一次 Agent 运行能不能开始。**
 *
 * 解出开始输入、核根（给了就得是这台 Runtime 上可用的授权根；不给就是没有工作区）、核前置状态（会话没在恢复、
 * 历史模式、子任务对账、槽、摘要器），再读这条会话装的那个包。**开跑这一刻读一次，之后这一轮就认它**——
 * 「换装只对下一个 Run 生效」就是这么成立的。
 *
 * 全部同步，一个外部副作用都没有：核不过就是**这一次起不来**，不留半个 Run。
 */
export function admitAgentStart(
  scope: Pick<
    RuntimeScope,
    | "assembled"
    | "assembly"
    | "cells"
    | "workspace"
    | "tools"
    | "systemTools"
    | "images"
    | "webSearch"
    | "speech"
    | "sessionPacks"
    | "sessionDynamicTools"
    | "recoveringSessions"
    | "boards"
  >,
  launch: Pick<AgentLaunch, "startInput">,
  trustedQueuedContinuation = false,
): Pick<
  AgentLaunch,
  | "rootRef"
  | "session"
  | "start"
  | "agent"
  | "runTool"
  | "beforeCompaction"
  | "runCompactor"
  | "input_context"
  | "history"
  | "readOpening"
  | "queuedChoice"
  | "subagentOptions"
  | "collaboration"
  | "grants"
  | "installed"
  | "dynamicTools" | "sessionTools"
  | "runSystemTools"
> {
  const {
    assembled, assembly, cells, workspace, tools, systemTools, images, webSearch, speech, sessionPacks, sessionDynamicTools,
    recoveringSessions, boards,
  } = scope;
  const { startInput } = launch;
  const {
    session,
    grants: requestedGrants,
    start,
    agent,
    runTool,
    beforeCompaction,
    compactor: runCompactor,
    context: input_context,
    history,
    readOpening,
    subagents: subagentOptions,
  } = startInput;
  assertReady(cells);
  assertAssembled(assembled, "agent", "Running an Agent");
  // 会话排队里的输入带不带：形状在这里核、在这里冻（见 `agent-run-inputs.ts`）。
  const queuedChoice = freezeQueuedChoice(startInput.queued);
  // 绑任务图节点：形状在这里核、在这里冻；板与节点此刻的样子也核（核不过这一次起不来、不消耗开始键）。
  if (startInput.collaboration !== undefined) {
    assertSlotReady(assembly, "collaboration", "Running an Agent with task-board collaboration");
  }
  const collaboration = freezeCollaboration(startInput.collaboration);
  if (collaboration !== undefined) {
    checkCollaboration(boards, collaboration, { session: session.ref, character: agent.characterRef });
  }
  if (subagentOptions !== undefined) {
    assertSlotReady(assembly, "collaboration", "Running an Agent with subagents");
    if (subagentOptions.admission === "app" && typeof subagentOptions.onStarted !== "function") {
      throw createPrologueError("AGENT_START_INVALID", "App admission requires a child start observer.");
    }
  }
  const grants = freezeAgentGrants(requestedGrants);
  const rootRef = startInput.rootRef === undefined ? undefined : Object.freeze({ ...startInput.rootRef });
  if (rootRef !== undefined && workspace.get(rootRef) === undefined) {
    throw createPrologueError("ROOT_NOT_FOUND", "An Agent needs an available authorized workspace root.");
  }
  /*
   * 没有根时，只有**本来就落在根上**的那两样没有着落：路径授权（`paths: ["."]` 指的就是这一跑的根）和子任务目录
   * （按父根核、父读子也要父根）。悄悄丢掉一份 App 明确给的授权会让人以为它生效了，所以照实拒；别的都照常。
   */
  if (rootRef === undefined && (grants?.paths.length ?? 0) > 0) {
    throw createPrologueError("AGENT_START_INVALID", "A path grant needs this run's own authorized root; pass rootRef or grant only tools.");
  }
  if (rootRef === undefined && ((subagentOptions?.workspaces?.length ?? 0) > 0 ||
      subagentOptions?.requireWorkspace === true || subagentOptions?.parentReads === true)) {
    throw createPrologueError("AGENT_START_INVALID", "Subagent workspaces need this run's own authorized root; pass rootRef or leave them out.");
  }
  if (recoveringSessions.has(session.ref.id)) throw createPrologueError("SESSION_RECOVERY_BUSY", "This session is being recovered; start a new run only after recovery finishes.");
  assertAgentHistory({ history, readOpening, start }, trustedQueuedContinuation && Array.isArray(queuedChoice) && queuedChoice.length > 0);
  /*
   * 这条会话所在的树里有结果未知的写时**照常开跑**：改写类调用与新派出由树停写（`effect-tree-pause.ts`）在调用器门口与
   * 效果链派出前停住，读、提问和给人的那段话照常——人在这条会话里还能问「刚才到底怎么了」。效果账读不全也一样（113-7
   * R4-10）：读不出的那一条停它所在的树，整本读不出停每一棵树，不再在这里让整台 Runtime 拒跑。
   */
  /*
   * 槽也要核。**只报状态不拦调用的话，`disabled` 就是一句谎话**
   * ——App 明确关掉了，回执照实报了，然后那段逻辑照跑。
   *
   * 显式点了空工具名单的跑（纯推理）一个工具也调不到，不需要工具执行器。
   */
  assertSlotReady(assembly, "agent-loop", "Running an Agent");
  assertSlotReady(assembly, "context-pack", "Running an Agent");
  assertSlotReady(assembly, "model-protocol", "Running an Agent");
  if (agent.toolNames?.length !== 0) assertSlotReady(assembly, "tool-executor", "Running an Agent");
  /*
   * 显式摘要器可以填补未装配的默认槽，不能绕过明确关掉的槽。
   */
  if (
    runCompactor !== undefined &&
    assembly.slots["context-compaction"].state === "disabled"
  ) {
    throw createPrologueError(
      "RUNTIME_MODULE_UNAVAILABLE",
      'Running an Agent needs the "context-compaction" slot, which is disabled.',
    );
  }
  if (
    input_context?.compactAboveTokens !== undefined &&
    (!Number.isInteger(input_context.compactAboveTokens) ||
      input_context.compactAboveTokens < 1)
  ) {
    throw createPrologueError(
      "AGENT_START_INVALID",
      "compactAboveTokens must be a positive integer.",
    );
  }

  const installed = freezeSessionPackBinding(sessionPacks.get(session.ref.id));
  const sessionTools = sessionDynamicTools.get(session.ref.id) ?? [];
  const dynamicTools = mergeDynamicTools(sessionTools, startInput.tools);
  if (dynamicTools.length > 0) assertDynamicNames(tools.freeze(), dynamicTools.map((one) => one.registration));

  const runSystemTools = applyToolReadiness(applyRootReadiness(systemTools, rootRef), { images, webSearch, speech });
  return { rootRef, session, start: structuredClone(start), agent, runTool, beforeCompaction, runCompactor, input_context, history, readOpening, queuedChoice, subagentOptions, collaboration, grants: admitGrantTools(grants, tools, dynamicTools), installed, sessionTools, dynamicTools, runSystemTools };
}

/** History mode, caller-original access and the new task are one admission decision. */
function assertAgentHistory({ history, readOpening, start }: Pick<AgentLaunch, "history" | "readOpening" | "start">, hasExactQueuedOpening: boolean): void {
  if (history !== undefined && history !== "session") {
    throw createPrologueError(
      "AGENT_START_INVALID",
      `Unknown history mode "${String(history)}"; only "session" continues a conversation.`,
    );
  }
  if (readOpening !== undefined && (history !== "session" || typeof readOpening !== "function")) {
    throw createPrologueError("AGENT_START_INVALID", "A caller opening reader requires session history.");
  }
  if (history === "session" && !hasExactQueuedOpening && start.messages.every((message) => message.role !== "user")) {
    throw createPrologueError(
      "AGENT_START_INVALID",
      "A continuation still needs a new user task.",
    );
  }
}
