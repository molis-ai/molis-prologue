import { createPrologueError } from "../../kernel/core/index.js";
import type { AssembledModules } from "../../runtime/core/index.js";
import type { Posture, SandboxPosture } from "../../effect-policy/core/index.js";

/**
 * 执行模式。
 *
 * - `plan`：**连命令一起禁止改世界**。不能只禁编辑工具而放行 shell——
 *   那样 plan 就是个假承诺。模型出网与工具出网分开计数：想问模型可以，
 *   让工具出网不行。
 * - `build`：默认可写，仍受策略和 Host 约束。
 *
 * `ask` / `debug` 是分册里的 `应有` 档：**名字在，但未装配时明确不可用**，
 * 不是「不认识这个名字」。
 */
export type AgentMode = "plan" | "build";

export const KNOWN_MODE_NAMES = ["plan", "build", "ask", "debug"] as const;
export type KnownModeName = (typeof KNOWN_MODE_NAMES)[number];

const ASSEMBLED_MODES: readonly KnownModeName[] = ["plan", "build"];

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
}

/** 未装配的模式名字：明确不可用，而不是当成不认识。 */
export function assertModeAvailable(name: string): AgentMode {
  if (!(KNOWN_MODE_NAMES as readonly string[]).includes(name)) {
    throw createPrologueError("AGENT_MODE_UNKNOWN", `There is no execution mode named "${name}".`);
  }
  if (!ASSEMBLED_MODES.includes(name as KnownModeName)) {
    throw createPrologueError(
      "AGENT_MODE_UNAVAILABLE",
      `The "${name}" mode is a known mode but this build did not assemble it.`,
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
  readonly assembled: AssembledModules;
}): ModeLimits {
  const narrowest = (a: SandboxPosture, b: SandboxPosture): SandboxPosture => {
    const rank: Record<SandboxPosture, number> = {
      "read-only": 0,
      "workspace-write": 1,
      "danger-full-access": 2,
    };
    return rank[a] <= rank[b] ? a : b;
  };

  if (input.mode === "plan") {
    return Object.freeze({
      mode: "plan",
      mayMutateFiles: false,
      mayRunCommands: false,
      mayToolEgress: false,
      // plan 自己就是只读，和外面求交之后还是只读。
      sandbox: "read-only",
    });
  }

  const sandbox = narrowest("danger-full-access", input.posture.sandbox);
  return Object.freeze({
    mode: "build",
    mayMutateFiles: sandbox !== "read-only" && input.assembled.workspace,
    mayRunCommands: sandbox !== "read-only" && input.assembled.workspace,
    mayToolEgress: input.posture.network,
    sandbox,
  });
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
}): AgentMode {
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
