import { createPrologueError } from "../../kernel/core/index.js";
import type { Posture, SandboxPosture } from "../../effect-policy/core/index.js";
import { isNamedCommand } from "../../workspace/core/index.js";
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

/**
 * 执行模式。只有两档。
 *
 * - `read-only`（别名 `plan`）：**不改世界**。文件不许改，命令只跑点名的只读那几条（`git status` 这一类），
 *   工具不出网；模型出网另算。有一个出口 `leave-plan`，离开后去 `build`。
 * - `build`：默认可写，仍受策略、审批档和 Host 约束。
 *
 * 问不问人归 `ApprovalPolicy`，不归模式。
 */
export type AgentMode = "read-only" | "build";

/** 认得的名字。`plan` 是 `read-only` 的别名。 */
export const KNOWN_MODE_NAMES = ["read-only", "plan", "build"] as const;
export type KnownModeName = (typeof KNOWN_MODE_NAMES)[number];

/**
 * `read-only` 认哪几条只读命令。
 *
 * 都是**查看类**：它们说得出「现在是什么状态」，说不出「把状态
 * 改成什么」。装配根可以按 `config.agent.diagnosticCommands` 换一份。
 * 按开头比（`git status --short` 算 `git status`）；以 `$` 结尾的只认整条（`node --version$`）。
 * 不收 `env`：`env 别的命令` 就是换个名字跑任意命令，还能塞动态库注入变量。
 */
export const DEFAULT_DIAGNOSTIC_COMMANDS = [
  "git status",
  "git log",
  "git diff",
  "git show",
  "ls",
  "cat",
  "ps",
  "node --version$",
  "npm ls",
] as const;

/** 这一轮模式下，哪些事被允许。全是「不能扩大」的方向。 */
export interface ModeLimits {
  readonly mode: AgentMode;
  /** `read-only` 下必须是 `false`。 */
  readonly mayMutateFiles: boolean;
  /** 能不能跑命令。`read-only` 下只跑 `diagnosticCommands` 点名的那几条。 */
  readonly mayRunCommands: boolean;
  /** `read-only` 下必须是 `false`。**模型出网不受它管**，那是另一根计数器。 */
  readonly mayToolEgress: boolean;
  /** 有效沙箱档位：模式 ∩ Host/父亲。模式名字**不得扩大**磁盘或网络。 */
  readonly sandbox: SandboxPosture;
  /** 有没有「离开计划」这个出口。只有 `read-only` 有。 */
  readonly mayLeavePlan: boolean;
  /**
   * 命令白名单。`undefined` 表示模式这一层不额外限制（仍受策略和
   * 沙箱管）。`read-only` 下是**点名的那几条只读命令**。
   */
  readonly diagnosticCommands: readonly string[] | undefined;
  /** 这一跑的审批档盖成 `ask-all`：旧的 `ask` 模式读回来就是这样。不给 = 跟 Runtime 的审批档。 */
  readonly approvalTier?: "ask-all";
}

/** 读回来的模式：新两档之一，外加这一跑要不要把审批档盖成 `ask-all`。 */
export interface ReadMode {
  readonly mode: AgentMode;
  readonly approvalTier?: "ask-all";
}

/**
 * 读一个模式名。新两档原样；`plan` 是 `read-only` 的别名；退役的两档按原意读回来，不因换了词就拒跑：
 * `debug`（只读 + 点名诊断命令）读成 `read-only`，`ask`（每件事都问）读成 `build` 加这一跑 `ask-all`。
 *
 * 真不认得的名字（拼错了）才报 `AGENT_MODE_UNKNOWN`。
 */
export function readAgentMode(name: string): ReadMode {
  switch (name) {
    case "read-only":
    case "plan":
    case "debug":
      return { mode: "read-only" };
    case "build":
      return { mode: "build" };
    case "ask":
      return { mode: "build", approvalTier: "ask-all" };
    default:
      throw createPrologueError("AGENT_MODE_UNKNOWN", `There is no execution mode named "${name}".`);
  }
}

/**
 * 求交，永远只收紧。
 *
 * `read-only` 把改文件和工具出网按死成零，命令只留点名的只读那几条；`build` 仍要和 Host/父亲的档位求交——
 * 换个模式名字不能让磁盘或网络变宽。
 */
export function resolveModeLimits(input: {
  readonly mode: AgentMode;
  readonly posture: Posture;
  readonly assembled: ModeCapabilities;
  /** `read-only` 认哪几条命令。不给用 `DEFAULT_DIAGNOSTIC_COMMANDS`。 */
  readonly diagnosticCommands?: readonly string[];
  /** 这一跑盖成 `ask-all`（旧的 `ask` 模式）。 */
  readonly approvalTier?: "ask-all";
}): ModeLimits {
  const tier = input.approvalTier === undefined ? {} : { approvalTier: input.approvalTier };
  if (input.mode === "read-only") {
    return Object.freeze({
      mode: "read-only",
      mayMutateFiles: false,
      // 只读命令照跑：目录只读拦的是写，不拦看。
      mayRunCommands: input.assembled.workspace,
      mayToolEgress: false,
      sandbox: "read-only",
      mayLeavePlan: true,
      diagnosticCommands: Object.freeze([...(input.diagnosticCommands ?? DEFAULT_DIAGNOSTIC_COMMANDS)]),
      ...tier,
    });
  }

  const sandbox = input.posture.sandbox;
  return Object.freeze({
    mode: "build",
    mayLeavePlan: false,
    diagnosticCommands: undefined,
    mayMutateFiles: sandbox !== "read-only" && input.assembled.workspace,
    mayRunCommands: sandbox !== "read-only" && input.assembled.workspace,
    mayToolEgress: input.posture.network,
    sandbox,
    ...tier,
  });
}

/** 一条命令在这一轮的模式下跑不跑得了。比法见工作区的 `isNamedCommand`（同一把尺，工作区那一侧也照它拦）。 */
export function isCommandAllowed(limits: ModeLimits, command: string): boolean {
  return isNamedCommand(limits.diagnosticCommands, command);
}

/**
 * 离开计划的专用出口。**没有出口的模式不给出口**；有出口就去 `build`。
 *
 * 不绑计划或策略指纹，也不设倒计时：计划改过、策略换过都不让人点过的头作废。
 * **离开计划不等于批准任何一次具体写入。** 每一笔写入仍单独过门（审批档默认放行本机写）。
 */
export function leavePlan(input: {
  /** 这一轮的模式限制。不给就不按模式拦。 */
  readonly limits?: ModeLimits | undefined;
}): AgentMode {
  if (input.limits !== undefined && !input.limits.mayLeavePlan) {
    throw createPrologueError(
      "AGENT_MODE_UNAVAILABLE",
      `The "${input.limits.mode}" mode has no exit to build; only "read-only" does.`,
    );
  }
  return "build";
}
