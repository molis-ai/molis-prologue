import { createPrologueError } from "../../kernel/core/index.js";

/**
 * 沙箱档位。**这是能不能逃出去**，和「问不问人」是两根独立的轴。
 *
 * - `read-only`：写和命令一律失败。
 * - `workspace-write`：授权根内可写，**默认不开网络**。
 * - `danger-full-access`：仍受硬拒绝和授权根约束——不是「什么都行」。
 */
export type SandboxPosture = "read-only" | "workspace-write" | "danger-full-access";

/**
 * 审批姿态。**这是问不问人**。
 *
 * - `untrusted`：几乎都问。
 * - `on-request`：越界才问。
 * - `never`：几乎不问。只把询问变成拒绝，**关不掉硬拒绝**。
 */
export type ApprovalPosture = "untrusted" | "on-request" | "never";

export interface Posture {
  readonly sandbox: SandboxPosture;
  readonly approval: ApprovalPosture;
  /** `workspace-write` 下默认无网；要出网得显式打开。 */
  readonly network: boolean;
}

/** 默认保守：只读 + 几乎都问 + 无网。「全自动」必须显式打开。 */
export const DEFAULT_POSTURE: Posture = {
  sandbox: "read-only",
  approval: "untrusted",
  network: false,
};

export interface PostureInput {
  readonly sandbox?: SandboxPosture;
  readonly approval?: ApprovalPosture;
  readonly network?: boolean;
}

/**
 * 两轴求交并冻住。
 *
 * 关键的一条：**`never` 不能叠在非全开的沙箱下**。那样会变成
 * 「既逃不出沙箱、又没人可问」——动作只能一直被拒，看起来像坏了。
 * 这种组合必须失败，直到升到 `danger-full-access`，或改回会问人的档。
 */
export function resolvePosture(input: PostureInput = {}): Posture {
  const sandbox = input.sandbox ?? DEFAULT_POSTURE.sandbox;
  const approval = input.approval ?? DEFAULT_POSTURE.approval;

  if (approval === "never" && sandbox !== "danger-full-access") {
    throw createPrologueError(
      "POSTURE_COMBINATION_INVALID",
      `The "never" approval posture cannot sit under "${sandbox}": nothing could escape the sandbox and nobody could be asked. ` +
        `Raise the sandbox to danger-full-access, or pick an approval posture that asks.`,
    );
  }

  // workspace-write 默认无网。要出网只能显式打开，不靠继承。
  const network = input.network ?? (sandbox === "danger-full-access");

  return Object.freeze({ sandbox, approval, network });
}

/** 计划态：**连命令一起禁**，不能只禁编辑工具而放行 shell。 */
export function isPlanPosture(posture: Posture): boolean {
  return posture.sandbox === "read-only";
}
