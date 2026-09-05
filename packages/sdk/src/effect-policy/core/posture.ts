import type { PermissionMode } from "./rules.js";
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

/**
 * 三个人看得懂的名字。
 *
 * 人在界面上点的是「严格 / 自动 / 危险」，不是「`workspace-write` ×
 * `on-request` × 一串规则」。名字这一层归这里，**不另建一套计算器**
 * ——它只是展开成已有的沙箱档、审批档和权限模式，然后照原路走。
 *
 * - `strict`：只读 + 几乎都问 + 无网。**默认就是这一档。**
 * - `auto`：授权根内可写、越界才问、仍无网（要出网得显式开）。
 * - `dangerous`：全开沙箱 + 几乎不问。**仍受硬拒绝和授权根约束**
 *   ——它不是「什么都行」，`rm -rf /` 在这一档下照样拒。
 */
export type PosturePresetName = "strict" | "auto" | "dangerous";

/** 一个名字展开成什么。**只是已有那几档的组合，没有新语义。** */
export interface PosturePreset {
  readonly posture: PostureInput;
  readonly permissionMode: PermissionMode;
}

const PRESETS: Readonly<Record<PosturePresetName, PosturePreset>> = Object.freeze({
  strict: Object.freeze({
    posture: Object.freeze({ sandbox: "read-only", approval: "untrusted", network: false }),
    permissionMode: Object.freeze({ mode: "ask-always" }),
  }),
  auto: Object.freeze({
    posture: Object.freeze({ sandbox: "workspace-write", approval: "on-request", network: false }),
    permissionMode: Object.freeze({ mode: "ask-on-escalation" }),
  }),
  dangerous: Object.freeze({
    /*
     * `never` 只能叠在全开沙箱上——`resolvePosture` 会拒别的组合。
     * 「几乎不问」把询问变成拒绝，**变不出允许**：这一档快，不是宽。
     */
    posture: Object.freeze({ sandbox: "danger-full-access", approval: "never", network: true }),
    // 自动允许必须是**显式名单**。危险档也不给一张空白通行证。
    permissionMode: Object.freeze({ mode: "auto-allow", allow: [] }),
  }),
});

/**
 * 把名字展开。
 *
 * `overrides` 让 App 在名字之上再拧一两个旋钮——**只在同一套语义里**，
 * 拧不出新档位；非法组合仍由 `resolvePosture` 在创建时拒掉。
 */
export function expandPosturePreset(
  name: PosturePresetName,
  overrides: PostureInput = {},
): PosturePreset {
  const held = PRESETS[name];
  if (held === undefined) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", `Unknown posture preset "${name}".`);
  }
  return Object.freeze({
    posture: Object.freeze({ ...held.posture, ...strip(overrides) }),
    permissionMode: held.permissionMode,
  });
}

/**
 * 去掉值为 `undefined` 的键。
 *
 * 不去的话，`{ network: undefined }` 会把预设里那个真值盖成
 * `undefined`——一个「我没意见」的写法变成了「这里不许有值」。
 */
function strip(overrides: PostureInput): PostureInput {
  return Object.fromEntries(
    Object.entries(overrides).filter(([, value]) => value !== undefined),
  ) as PostureInput;
}
