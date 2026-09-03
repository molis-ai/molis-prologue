import type { ExactRef } from "../../kernel/core/index.js";
import { createPrologueError } from "../../kernel/core/index.js";
import type { NetworkAllowance } from "../../host/core/index.js";
import type { AssembledModules } from "../../runtime/core/index.js";
import type { Posture } from "../../effect-policy/core/index.js";
import { assertModeAvailable, resolveModeLimits, type AgentMode, type ModeLimits } from "./modes.js";

/**
 * 一次 Agent 开始的输入。
 *
 * **必带幂等键**：同一键同一内容只产生一次 Run，同一键不同内容冲突。
 * 其余字段都是「可以更窄」的方向——**任一层都不能突破父亲 ∩ Host ∩ 策略**。
 */
export interface AgentStartInput {
  readonly idempotencyKey: string;
  /** 不给就用 `plan`——默认不改世界。 */
  readonly mode?: string;
  /** 本轮工具名单。**不给表示不限制到更窄**，给了就只有这些能调。 */
  readonly toolNames?: readonly string[];
  /** 可选。**不绑 Character 也能跑**，走默认执行者。 */
  readonly characterName?: string;
  /**
   * 精确的 Character 引用。
   *
   * 给了就冻住那一份档案，**并且只能收紧**——档案要的工具或沙箱比这一次
   * 的天花板宽，是扩权尝试，创建就失败。不给就是默认执行者。
   */
  readonly characterRef?: ExactRef<"character">;
  /** 想要的出网。只能比 Runtime 的更窄。 */
  readonly network?: NetworkAllowance;
  /** 相对授权根的工作目录。冻住之后转向改不了。 */
  readonly workingDirectory?: string;
  readonly budget?: { readonly maxTurns?: number; readonly maxTokens?: number };
}

/** 冻住的这一轮配方。转向和续跑都改不了它。 */
export interface FrozenStart {
  readonly idempotencyKey: string;
  readonly limits: ModeLimits;
  /** 有效工具名单。`undefined` 表示不额外收窄。 */
  readonly toolNames: readonly string[] | undefined;
  readonly characterName: string | undefined;
  readonly network: NetworkAllowance;
  readonly workingDirectory: string;
  readonly maxTurns: number;
  readonly maxTokens: number | undefined;
  /** 内容指纹。幂等键碰撞时用它判「同键不同内容」。 */
  readonly fingerprint: string;
}

const DEFAULT_MAX_TURNS = 8;

function fingerprintOf(value: unknown): string {
  const text = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** 出网只能求交：开始输入想放开 Runtime 没给的通道，直接失败。 */
function intersectNetwork(wanted: NetworkAllowance | undefined, ceiling: NetworkAllowance): NetworkAllowance {
  if (wanted === undefined) {
    return ceiling;
  }
  for (const channel of ["model", "web", "loopback"] as const) {
    if (wanted[channel] === true && ceiling[channel] !== true) {
      throw createPrologueError(
        "AGENT_START_WIDENS_ACCESS",
        `Start input asked for "${channel}" egress, which this Runtime never allowed.`,
      );
    }
  }
  return {
    model: wanted.model === true && ceiling.model === true,
    web: wanted.web === true && ceiling.web === true,
    loopback: wanted.loopback === true && ceiling.loopback === true,
  };
}

/**
 * 解析并冻住。
 *
 * 所有「可带字段」都在这里求交一次；求交之后**这一轮的权限就定了**，
 * 转向、续跑都只能在这个范围里走。
 */
export function freezeStart(input: {
  readonly start: AgentStartInput;
  readonly posture: Posture;
  readonly assembled: AssembledModules;
  /** Runtime 的出网上限。 */
  readonly networkCeiling: NetworkAllowance;
  /** 已装配的工具名单，用来核对开始输入点的名字。 */
  readonly availableToolNames: readonly string[];
}): FrozenStart {
  const { start } = input;
  if (typeof start.idempotencyKey !== "string" || start.idempotencyKey.length < 1) {
    throw createPrologueError(
      "AGENT_START_INVALID",
      "An Agent start needs an idempotency key so the same request cannot become two runs.",
    );
  }

  const mode: AgentMode = assertModeAvailable(start.mode ?? "plan");
  const limits = resolveModeLimits({ mode, posture: input.posture, assembled: input.assembled });
  const network = intersectNetwork(start.network, input.networkCeiling);

  let toolNames: readonly string[] | undefined;
  if (start.toolNames !== undefined) {
    const unknown = start.toolNames.filter((name) => !input.availableToolNames.includes(name));
    if (unknown.length > 0) {
      // 点了不存在的工具就是配错了。静默忽略会让人以为它在名单里。
      throw createPrologueError(
        "AGENT_START_INVALID",
        `Start input listed tools this Runtime does not have: ${unknown.sort().join(", ")}.`,
      );
    }
    toolNames = Object.freeze([...start.toolNames]);
  }

  const workingDirectory = start.workingDirectory ?? ".";
  if (workingDirectory.startsWith("/") || workingDirectory.split("/").includes("..")) {
    throw createPrologueError(
      "AGENT_START_WIDENS_ACCESS",
      "A working directory must stay inside the authorized root.",
    );
  }

  const frozen = {
    idempotencyKey: start.idempotencyKey,
    limits,
    toolNames,
    characterName: start.characterName,
    network,
    workingDirectory,
    maxTurns: start.budget?.maxTurns ?? DEFAULT_MAX_TURNS,
    maxTokens: start.budget?.maxTokens,
  };
  return Object.freeze({ ...frozen, fingerprint: fingerprintOf(frozen) });
}

/**
 * 这一轮允许调的工具。开始输入给了名单就只有名单里的，
 * **名单之外调用为零**。
 */
export function isToolAllowed(frozen: FrozenStart, name: string): boolean {
  return frozen.toolNames === undefined || frozen.toolNames.includes(name);
}
