import { createPrologueError } from "../../kernel/core/index.js";
/**
 * 这一轮手上装了哪几样，**只看模式关心的那几项**。
 *
 * 不引 `runtime` 那份完整的装配表：agent 反过来是 runtime 的下游，
 * 引它就成环了。窄口只列 agent 真正要问的问题——「能不能改文件、
 * 能不能跑命令」这一层只取决于工作区在不在。
 */
export interface ModeCapabilities {
  readonly workspace: boolean;
}
import type { Posture, SandboxPosture } from "../../effect-policy/core/index.js";

/**
 * 执行模式。
 *
 * - `plan`：**连命令一起禁止改世界**。不能只禁编辑工具而放行 shell——
 *   那样 plan 就是个假承诺。模型出网与工具出网分开计数：想问模型可以，
 *   让工具出网不行。
 * - `build`：默认可写，仍受策略和 Host 约束。
 * - `ask`：**只问不改**，而且**没有出口**——和 plan 的区别就在这儿。
 *   plan 是「先想清楚再动手」，所以给一个 `leave-plan`；ask 是
 *   「回答一个问题」，中途冒出一个能转成可写的出口不是它该有的东西。
 * - `debug`：**只允许点名的诊断动作**。查问题要跑命令，但那是
 *   `git status` 这一类，不是任意 shell——「为了查问题」不该变成
 *   一张万能通行证。文件照样不许改。
 *
 * 名字认得、但这台构建没装起来的，**明确不可用**，不是悄悄退回 build。
 */
export type AgentMode = "plan" | "build" | "ask" | "debug";

export const KNOWN_MODE_NAMES = ["plan", "build", "ask", "debug"] as const;
export type KnownModeName = (typeof KNOWN_MODE_NAMES)[number];

/**
 * `debug` 默认认哪几条诊断命令。
 *
 * 都是**只读的查看类**：它们说得出「现在是什么状态」，说不出「把状态
 * 改成什么」。装配根可以按 `config.agent.diagnosticCommands` 换一份。
 */
export const DEFAULT_DIAGNOSTIC_COMMANDS = [
  "git status",
  "git log",
  "git diff",
  "git show",
  "ls",
  "cat",
  "ps",
  "env",
  "node --version",
  "npm ls",
] as const;

/** 这一轮模式下，哪些事被允许。全是「不能扩大」的方向。 */
export interface ModeLimits {
  readonly mode: AgentMode;
  /** plan 下必须是 `false`。 */
  readonly mayMutateFiles: boolean;
  /** plan 下必须是 `false`——连 shell 一起禁。 */
  readonly mayRunCommands: boolean;
  /** plan 下必须是 `false`。**模型出网不受它管**，那是另一根计数器。 */
  readonly mayToolEgress: boolean;
  /** 有效沙箱档位：模式 ∩ Host/父亲。模式名字**不得扩大**磁盘或网络。 */
  readonly sandbox: SandboxPosture;
  /**
   * 有没有「离开计划」这个出口。**只有 `plan` 有。**
   *
   * ask 不给出口是它和 plan 唯一的实质区别——两者都只读，但一个是
   * 「想清楚再动手」，另一个是「回答完就完了」。
   */
  readonly mayLeavePlan: boolean;
  /**
   * 命令白名单。`undefined` 表示模式这一层不额外限制（仍受策略和
   * 沙箱管）。`debug` 下是**点名的那几条**。
   */
  readonly diagnosticCommands: readonly string[] | undefined;
}

/**
 * 名字认不认得、这台构建装没装起来。
 *
 * 两件事分开报：**不认识**是拼错了或版本对不上，**没装起来**是这台
 * 构建缺了它要的模块。混成一种的话，一个装配问题会被当成打字错误查。
 *
 * `debug` 要跑诊断命令，所以缺了工作区就用不了——那时**明确不可用**，
 * 不是悄悄退回一个能跑任意命令的模式。
 */
export function assertModeAvailable(name: string, assembled?: ModeCapabilities): AgentMode {
  if (!(KNOWN_MODE_NAMES as readonly string[]).includes(name)) {
    throw createPrologueError("AGENT_MODE_UNKNOWN", `There is no execution mode named "${name}".`);
  }
  if (name === "debug" && assembled !== undefined && !assembled.workspace) {
    throw createPrologueError(
      "AGENT_MODE_UNAVAILABLE",
      'The "debug" mode needs the workspace module to run its diagnostics; this build did not assemble it.',
    );
  }
  return name as AgentMode;
}

/**
 * 求交，永远只收紧。
 *
 * plan 把三件事按死成零；build 仍要和 Host/父亲的档位求交——
 * 换个模式名字不能让磁盘或网络变宽。
 */
export function resolveModeLimits(input: {
  readonly mode: AgentMode;
  readonly posture: Posture;
  readonly assembled: ModeCapabilities;
  /** `debug` 认哪几条命令。不给用 `DEFAULT_DIAGNOSTIC_COMMANDS`。 */
  readonly diagnosticCommands?: readonly string[];
}): ModeLimits {
  const narrowest = (a: SandboxPosture, b: SandboxPosture): SandboxPosture => {
    const rank: Record<SandboxPosture, number> = {
      "read-only": 0,
      "workspace-write": 1,
      "danger-full-access": 2,
    };
    return rank[a] <= rank[b] ? a : b;
  };

  if (input.mode === "plan" || input.mode === "ask") {
    return Object.freeze({
      mode: input.mode,
      mayMutateFiles: false,
      mayRunCommands: false,
      mayToolEgress: false,
      // plan / ask 自己就是只读，和外面求交之后还是只读。
      sandbox: "read-only",
      // **只有 plan 有出口。**
      mayLeavePlan: input.mode === "plan",
      diagnosticCommands: undefined,
    });
  }

  if (input.mode === "debug") {
    return Object.freeze({
      mode: "debug",
      // 查问题不改文件。**改文件是 build 的事**，两件事混在一个模式里，
      // 「我只是看看」就成了一次写入的理由。
      mayMutateFiles: false,
      mayRunCommands: input.assembled.workspace,
      mayToolEgress: false,
      sandbox: "read-only",
      mayLeavePlan: false,
      diagnosticCommands: Object.freeze([
        ...(input.diagnosticCommands ?? DEFAULT_DIAGNOSTIC_COMMANDS),
      ]),
    });
  }

  const sandbox = narrowest("danger-full-access", input.posture.sandbox);
  return Object.freeze({
    mode: "build",
    mayLeavePlan: false,
    diagnosticCommands: undefined,
    mayMutateFiles: sandbox !== "read-only" && input.assembled.workspace,
    mayRunCommands: sandbox !== "read-only" && input.assembled.workspace,
    mayToolEgress: input.posture.network,
    sandbox,
  });
}

/**
 * 一条命令在这一轮的模式下跑不跑得了。
 *
 * 比的是**开头**：`git status --short` 算 `git status` 那一条。整条精确
 * 匹配的话，一条多带了参数的诊断命令就跑不了；而按子串比又会让
 * `rm -rf /` 后面缀一句 `git status` 混过去。
 */
export function isCommandAllowed(limits: ModeLimits, command: string): boolean {
  if (limits.diagnosticCommands === undefined) {
    return true;
  }
  const normalized = command.trim().replace(/\s+/g, " ");
  return limits.diagnosticCommands.some(
    (one) => normalized === one || normalized.startsWith(`${one} `),
  );
}

/**
 * 离开计划的专用出口。**绑当前计划和策略指纹**——
 * 换了计划或换了策略，旧的「离开计划」就不算数。
 *
 * 而且：**离开计划不等于批准任何一次具体写入。** 每一笔写入仍单独过门。
 */
export interface LeavePlanTicket {
  readonly planFingerprint: string;
  readonly policyFingerprint: string;
}

export function leavePlan(input: {
  readonly ticket: LeavePlanTicket;
  readonly currentPlanFingerprint: string;
  readonly currentPolicyFingerprint: string;
  /** 这一轮的模式限制。**没有出口的模式不给出口。** */
  readonly limits?: ModeLimits;
}): AgentMode {
  if (input.limits !== undefined && !input.limits.mayLeavePlan) {
    throw createPrologueError(
      "AGENT_MODE_UNAVAILABLE",
      `The "${input.limits.mode}" mode has no exit to build; only "plan" does.`,
    );
  }
  if (
    input.ticket.planFingerprint !== input.currentPlanFingerprint ||
    input.ticket.policyFingerprint !== input.currentPolicyFingerprint
  ) {
    throw createPrologueError(
      "AGENT_LEAVE_PLAN_STALE",
      "That exit was issued for a different plan or policy; look at the plan again before leaving.",
    );
  }
  return "build";
}
