import { createPrologueError, isPackageIdentity, type PackageSource } from "../../kernel/core/index.js";
import type { MemoryScope } from "../../memory/core/index.js";
import { assertPackageSource, type PluginPermissions } from "../../plugin/core/index.js";
/** 一个角色槽。**实体仍是 Character**，这里只说这一槽带什么技能。 */
export interface RosterSlot {
  readonly role: string;
  readonly skills: readonly string[];
  /** 这一槽默认能不能写。**只读的工人**就是它。 */
  readonly writes: boolean;
}

/** 计划怎么配。**只选用谁规划、默认是否先计划。** 两样都可省。 */
export interface PlanningProfile {
  /** 谁来规划。角色名；对不上舰队里任何一槽就是没有指定规划者。 */
  readonly plannedBy?: string;
  /** 默认是否先计划。不给就是先计划。 */
  readonly planFirst?: boolean;
}

/** 缺少声明的 Host 能力时整包不可用。 */
export interface PackNeeds {
  /** 要哪些 Host 能力。名字和 `HOST_CAPABILITIES` 那张表对齐。 */
  readonly hostCapabilities: readonly string[];
}

/**
 * 这一包的记忆能写到哪、能不能写。**只是声明**，不放宽 Runtime 的记忆策略。
 *
 * **没有「默认自动记」这一档**：闭集里就没有那个值，模型也永远不自批正式记忆。
 */
export interface PackMemory {
  /** 写到哪一层。用的是 `memory/` 那个闭集，不另开一套。 */
  readonly scope: MemoryScope;
  readonly write: "deny" | "explicit-only" | "policy-governed";
}

export interface ScenarioPack {
  /** 唯一身份（推荐 UUID）。**没有版本号**：改了内容还是这个 `id`，升级成另一个包就换一个 `id`。 */
  readonly id: string;
  /** 展示用的名字。可以和别的包重名。 */
  readonly name?: string;
  /** 展示标签：App 随应用自带的官方清单。**零行为差异。** */
  readonly official?: boolean;
  /** 从哪来。只是出处，不分信任档。不给就是 App 在进程里直接交进来的（`inline`）。 */
  readonly source?: PackageSource;
  readonly needs?: PackNeeds;
  /**
   * 这一包装上之后会拿到什么，**给人看的那一份**。和 Plugin 清单同一个形状。
   *
   * 不用把包自己贡献的工具、同作用域已启用的工具再抄一遍：同作用域默认放行，
   * 真正的门在策略和 Host 那一侧。
   */
  readonly permissions?: PluginPermissions;
  readonly memory?: PackMemory;
  /** 角色舰队。不给就是这一包不带角色。 */
  readonly roster?: readonly RosterSlot[];
  readonly planning?: PlanningProfile;
  /** 按模块分组的配置。**选值，不改语义。** */
  readonly config?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  readonly skills?: readonly string[];
  /**
   * 想往策略里加的规则。**只能加严。**
   *
   * 和 Plugin 清单那一册同一条立场：想把一条硬拒绝变成放行的，校验直接
   * 失败——那不是「这个包权限大」，那是这个包想把地板拆了。
   */
  readonly rules?: readonly { readonly effect: "deny" | "ask"; readonly floor?: true; readonly why: string }[];
}

export function validatePack(pack: ScenarioPack): void {
  if (!isPackageIdentity(pack.id)) {
    throw createPrologueError("SCENARIO_PACK_INVALID", "A scenario pack needs a non-empty id.");
  }
  if (pack.source !== undefined) {
    try {
      // 会注入参数或跑命令的 git 来源不收，和 Plugin 安装同一条（`assertPackageSource`）。
      assertPackageSource(pack.source);
    } catch (error) {
      throw createPrologueError(
        "SCENARIO_PACK_INVALID",
        `That pack's source is not allowed: ${(error as { safeMessage?: string } | undefined)?.safeMessage ?? ""}`,
      );
    }
  }
  if ("tools" in pack) {
    throw createPrologueError("SCENARIO_PACK_INVALID", "Pass DynamicTool entries to the session's tools option, outside the pack.");
  }
  for (const rule of pack.rules ?? []) {
    const effect: string = rule.effect;
    if (effect !== "deny" && effect !== "ask") {
      throw createPrologueError(
        "SCENARIO_PACK_INVALID",
        `A pack may only contribute rules that tighten policy: effect must be "deny" (with floor: true for a hard floor) or "ask", not ${JSON.stringify(effect)}.`,
      );
    }
  }
}

/** Capture preset data without serializing or altering numeric configuration. */
export function clonePack(pack: ScenarioPack): ScenarioPack {
  return structuredClone(pack);
}
