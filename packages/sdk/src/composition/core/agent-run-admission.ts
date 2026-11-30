/**
 * **开始一次 Agent 运行的第一段：准入。**
 *
 * 从 `startAgentRun` 里拆出来的（见 `composition/README.md`）：那个函数原来是 1800 行的一条直线，现在它是
 * 一条编排——按顺序接起几个同步段，**所有 `await` 都留在编排里**，这样拆开以后每一步的先后和微任务次数
 * 都和原来一样。
 */

import type { RuntimeScope } from "./runtime-scope.js";
import { APP_MODE_SURFACE_TOOLS, APP_MODE_SYSTEM_TOOLS, assertReady } from "./runtime-support.js";
import { freezeAgentGrants } from "../../agent/core/index.js";
import { admitGrantTools } from "./agent-run-recipe.js";
import { freezeSessionPackBinding } from "../../scenario-pack/core/index.js";
import { createPrologueError } from "../../kernel/core/index.js";
import { assertAssembled, assertSlotReady } from "../../runtime/core/index.js";
import { mergeDynamicTools, overlayFrozenToolCatalog } from "../../tool/core/index.js";
import type { AgentLaunch } from "./agent-run-launch.js";
import { freezeQueuedChoice } from "../../agent/core/index.js";
import { checkCollaboration, freezeCollaboration } from "../../orchestration/core/index.js";

/**
 * **零、准入：这一次 Agent 运行能不能开始。**
 *
 * 解出开始输入、核工作区模式（根 / 无工作区 / 只用 App 自己的工具）、核前置状态（会话没在恢复、历史模式、
 * 副作用账、子任务对账、槽、摘要器），再读这条会话装的那个包。**开跑这一刻读一次，之后这一轮就认它**——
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
    | "effects"
    | "workspace"
    | "tools"
    | "sessionPacks"
    | "sessionDynamicTools"
    | "subagentRegistry"
    | "recoveringSessions"
    | "surfaces"
    | "boards"
  >,
  launch: Pick<AgentLaunch, "startInput">,
  trustedChildContinuation = false,
): Pick<
  AgentLaunch,
  | "rootRef"
  | "session"
  | "start"
  | "agent"
  | "runTool"
  | "runCompactor"
  | "input_context"
  | "history"
  | "readOpening"
  | "queuedChoice"
  | "subagentOptions"
  | "collaboration"
  | "noWorkspace"
  | "appMode"
  | "rootless"
  | "grants"
  | "installed"
  | "dynamicTools"
  | "appModeAllowed"
> {
  const {
    assembled, assembly, cells, effects, workspace, tools, sessionPacks, sessionDynamicTools, subagentRegistry,
    recoveringSessions, surfaces, boards,
  } = scope;
  const { startInput } = launch;

  // `rootRef` 下面会按工作区模式改写，其余照原样解出来。
  let { rootRef } = startInput;
  const {
    session,
    workspace: workspaceMode,
    grants: requestedGrants,
    start,
    agent,
    runTool,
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
  const collaboration = freezeCollaboration(startInput.collaboration);
  if (collaboration !== undefined) {
    checkCollaboration(boards, collaboration, { session: session.ref, character: agent.characterRef });
  }
  const noWorkspace = workspaceMode === "none";
  // No root, but the App's own tools. Everything that needs a root stays out, exactly as for "none".
  const appMode = workspaceMode === "app";
  const rootless = noWorkspace || appMode;
  const grants = freezeAgentGrants(requestedGrants);
  if (rootRef !== undefined) rootRef = Object.freeze({ ...rootRef });
  if (workspaceMode !== undefined && workspaceMode !== "required" && !rootless) {
    throw createPrologueError("AGENT_START_INVALID", "Unknown Agent workspace mode.");
  }
  if (appMode) {
    const refused = appModeRefusal({ grants, rootRef, start, runTool, agent, subagentOptions, ...(input_context === undefined ? {} : { input_context }) });
    if (refused !== undefined) throw createPrologueError("AGENT_START_INVALID", refused);
  } else if (noWorkspace) {
    if (grants !== undefined || rootRef !== undefined || start.rootRef !== undefined || runTool !== undefined ||
        subagentOptions !== undefined || agent.toolNames === undefined || agent.toolNames.length !== 0 ||
        agent.workingDirectory !== undefined || (agent.skillNames?.length ?? 0) > 0 ||
        (agent.mcpConnections?.length ?? 0) > 0 || (agent.mount?.sources?.length ?? 0) > 0 ||
        (agent.mount?.artifacts?.length ?? 0) > 0 ||
        Object.keys(input_context ?? {}).some((key) => !["windowTokens", "compactAboveTokens", "continueWhenCompactionFails", "dynamicInstructions"].includes(key))) {
      throw createPrologueError("AGENT_START_INVALID", "A workspace-free Agent requires explicit toolNames: [] and cannot carry a root, tools, subagents, or workspace context.");
    }
  } else if (rootRef === undefined || workspace.get(rootRef) === undefined) {
    throw createPrologueError("ROOT_NOT_FOUND", "An Agent needs an available authorized workspace root.");
  }
  if (recoveringSessions.has(session.ref.id)) throw createPrologueError("SESSION_RECOVERY_BUSY", "This session is being recovered; start a new run only after recovery finishes.");
  assertAgentHistory({ history, readOpening, start }, trustedChildContinuation && Array.isArray(queuedChoice) && queuedChoice.length > 0);
  if (effects.effectRecoveryIssue !== undefined) {
    throw createPrologueError(
      "EFFECT_RECONCILE_REQUIRED",
      "This session's side-effect ledger could not be recovered; reconcile before continuing.",
    );
  }
  if (subagentRegistry.requiresReconciliation(session.ref.id)) {
    throw createPrologueError(
      "EFFECT_RECONCILE_REQUIRED",
      "This session has an unsettled side effect; reconcile it before starting another agent run.",
    );
  }
  /*
   * 槽也要核。**只报状态不拦调用的话，`disabled` 就是一句谎话**
   * ——App 明确关掉了，回执照实报了，然后那段逻辑照跑。
   */
  assertSlotReady(assembly, "agent-loop", "Running an Agent");
  assertSlotReady(assembly, "context-pack", "Running an Agent");
  assertSlotReady(assembly, "model-protocol", "Running an Agent");
  if (!noWorkspace) assertSlotReady(assembly, "tool-executor", "Running an Agent");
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
  const dynamicTools = mergeDynamicTools(sessionDynamicTools.get(session.ref.id), startInput.tools, tools.limits);
  if (dynamicTools.length > 0) overlayFrozenToolCatalog(tools.freeze(), dynamicTools.map((one) => one.registration));
  if (noWorkspace && ((installed?.pack.tools?.length ?? 0) > 0 || dynamicTools.length > 0)) {
    throw createPrologueError("AGENT_START_INVALID", "A workspace-free Agent cannot use a Session pack or dynamic tools.");
  }
  const appModeAllowed: readonly string[] = surfaces.list().some((one) => one.open && (one.owner === undefined || one.owner.id === session.ref.id))
    ? [...APP_MODE_SYSTEM_TOOLS, ...APP_MODE_SURFACE_TOOLS] : APP_MODE_SYSTEM_TOOLS;
  if (appMode) {
    const own = new Set([
      ...(installed?.pack.tools?.map((one) => one.registration.name) ?? []),
      ...dynamicTools.map((one) => one.registration.name),
    ]);
    const allowed = appModeAllowed;
    const outside = (agent.toolNames ?? []).filter((name) => !own.has(name) && !allowed.includes(name));
    if (outside.length > 0) {
      throw createPrologueError("AGENT_START_INVALID", `An App-tools Agent cannot use ${outside.sort().join(", ")}: only this Session's pack or dynamic tools and ${allowed.join(", ")}.`);
    }
  }

  return { rootRef, session, start, agent, runTool, runCompactor, input_context, history, readOpening, queuedChoice, subagentOptions, collaboration, noWorkspace, appMode, rootless, grants: admitGrantTools(grants, tools, dynamicTools), installed, dynamicTools, appModeAllowed };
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

/**
 * An App-tools Agent names its own tools and carries no workspace context. **Bounded sub-tasks are allowed** — a child
 * inherits this App's tools and stays rootless — so what stays out is exactly what needs a root: a child directory
 * grant, a required child workspace, and the parent reading one.
 */
function appModeRefusal(input: {
  readonly grants: unknown;
  readonly rootRef: unknown;
  readonly start: { readonly rootRef?: unknown };
  readonly runTool: unknown;
  readonly agent: { readonly toolNames?: readonly string[]; readonly workingDirectory?: unknown; readonly skillNames?: readonly string[]; readonly mcpConnections?: readonly unknown[]; readonly mount?: { readonly sources?: readonly unknown[]; readonly artifacts?: readonly unknown[] } };
  readonly subagentOptions?: { readonly workspaces?: readonly unknown[]; readonly requireWorkspace?: boolean; readonly parentReads?: boolean } | undefined;
  readonly input_context?: object | undefined;
}): string | undefined {
  if (input.grants !== undefined || input.rootRef !== undefined || input.start.rootRef !== undefined || input.runTool !== undefined ||
      input.agent.toolNames === undefined ||
      (input.subagentOptions?.workspaces?.length ?? 0) > 0 || input.subagentOptions?.requireWorkspace === true ||
      input.subagentOptions?.parentReads === true ||
      input.agent.workingDirectory !== undefined || (input.agent.skillNames?.length ?? 0) > 0 ||
      (input.agent.mcpConnections?.length ?? 0) > 0 || (input.agent.mount?.sources?.length ?? 0) > 0 ||
      (input.agent.mount?.artifacts?.length ?? 0) > 0 ||
      Object.keys((input.input_context ?? {}) as Readonly<Record<string, unknown>>).some((key) => !["windowTokens", "compactAboveTokens", "continueWhenCompactionFails", "dynamicInstructions"].includes(key))) {
    return "An App-tools Agent names its tools explicitly and cannot carry a root, runner, child workspaces, skills, MCP, mounts, or workspace context.";
  }
  return undefined;
}
