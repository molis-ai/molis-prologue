import { createPrologueError, isPackageIdentity, type PackageSource } from "../../kernel/core/index.js";
import type { MemoryScope } from "../../memory/core/index.js";
import { assertPackageSource, type ContributedTool, type PluginPermissions } from "../../plugin/core/index.js";
import { SYSTEM_TOOL_NAMES, type ToolCatalog, type ToolRegistration } from "../../tool/core/index.js";

/**
 * 给同一套 SDK 换一套专业剖面。
 *
 * 不拥有：编码如何读改文件、研究产品的 Claim、商店、Runtime 装哪些引擎
 * 模块。
 *
 * **不是「再多装几个 Skill」。** 一个包带三样：槽实现、按模块分组的
 * 配置、贡献的工具与技能与规则。它**提供实现，不拥有窄口**；**选值，
 * 不改语义**。
 *
 * 谁盖得住谁，按这一条链，没有例外：
 *
 * ```text
 * 硬边界 › 组织与项目地板 › App 显式 config › 场景包 config › 模块默认
 * ```
 *
 * 包压不过 App——App 是最终装配者；但盖得住模块默认。包**永远**压不过
 * 硬边界和地板。净室笔记里「不学把 Coding / Research 产品壳打进 SDK」
 * 说的是：**机制在核心，场景特有的那一层由包贡献、插件出执行器。**
 */

export type PackState = "prepared" | "enabled" | "disabled" | "uninstalled";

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

/**
 * 一个包要什么才跑得起来。
 *
 * **缺 Host 能力就是整体不可用**，不得假装部分已开。执行器不在这里：
 * 哪一样工具的执行器缺了，只是那一样标不可用，整包照常。
 */
export interface PackNeeds {
  /** 要哪些 Host 能力。名字和 `HOST_CAPABILITIES` 那张表对齐。 */
  readonly hostCapabilities: readonly string[];
}

/**
 * 包贡献的一个工具。和 Plugin 清单同一个形状（`ContributedTool`）：
 * **登记项本体就是 `ToolRegistration`**——包不另开一套形状，也就不可能
 * 给自己的工具开旁路：它和别的工具进的是同一本目录，过的是同一道门。
 *
 * 执行器缺了，只是这一样标不可用，整包照常。
 */
export interface PackTool extends ContributedTool {
  /**
   * **这一样是这个包的写后检查**（`composition/core/after-write-check.ts`）。会话装了这个包、也有人答它（这条会话给了
   * 它的执行器，或这一次 / Runtime 给了整份执行器），每次 `write` / `edit`
   * 落盘后，SDK 就直接调它的执行器，问这一次该跑哪条检查命令。给执行器的合同：
   *
   * - 参数总是 `{ path }`：刚写的那个文件，相对授权根。
   * - 入参里带着 `afterWriteCheck`（这一次检查的身份，见 `ToolRunner`），就是 SDK 在问；模型直接调这一样时没有它。
   * - 回 JSON：`{ "command": { executable, argv, cwd?, timeoutMs? } }`（`executable` 是裸名，`cwd` 在授权根里，
   *   `timeoutMs` 不超过 `config.tool.maxTimeoutMs`，不许带 `grants` / `escalate`），或 `{ "unchecked": "<原因>" }`。
   *   只解析，不执行：命令由 SDK 核过，再经命令审查去跑；在登记的 `timeoutMs` 里没答，就记成没查。
   * - 只能是 `effectKind: "read"`：SDK 这一问不过工具那道门（没有策略、审批、Effect、钩子），过审查的只有回来的命令。
   * - 执行器缺了就是不查。
   *
   * 名字由包定。一个包至多标一样；值只有 `true`，别的工具不写这一栏。
   */
  readonly afterWriteCheck?: true;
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
  readonly tools?: readonly PackTool[];
  readonly skills?: readonly string[];
  /**
   * 想往策略里加的规则。**只能加严。**
   *
   * 和 Plugin 清单那一册同一条立场：想把一条硬拒绝变成放行的，校验直接
   * 失败——那不是「这个包权限大」，那是这个包想把地板拆了。
   */
  readonly rules?: readonly { readonly effect: "deny" | "ask"; readonly floor?: true; readonly why: string }[];
}

export interface InstalledPack {
  readonly id: string;
  readonly state: PackState;
  /** 这一次真的挂上的工具。**停用之后是空的**（但工具还在目录里）。 */
  readonly tools: readonly string[];
  /** 声明了、这一次没人提供执行器的。**照实报不可用。** */
  readonly unavailable: readonly string[];
  /** 为什么整体不可用。缺 Host 能力时是这一句。 */
  readonly why: string | undefined;
}

/**
 * 按那条链把配置求出来。
 *
 * **App 盖得住包，包盖得住模块默认，谁都盖不住地板。** 顺序写死在这
 * 一个函数里，不散在各处——散开的话，某一处少写一层就成了「包压过了
 * App」，而那一处看起来和别处一模一样。
 */
function definedEntries(record: Readonly<Record<string, unknown>> | undefined): Record<string, unknown> {
  if (record === undefined) return {};
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
}

export function resolvePackConfig(input: {
  /** 模块自己的默认值。最底下一层。 */
  readonly moduleDefault: Readonly<Record<string, unknown>>;
  /** 场景包选的值。盖得住模块默认。 */
  readonly pack?: Readonly<Record<string, unknown>>;
  /** App 显式写的。盖得住包。 */
  readonly app?: Readonly<Record<string, unknown>>;
  /** 组织与项目地板。**盖得住 App**，也就盖得住其余全部。 */
  readonly floor?: Readonly<Record<string, unknown>>;
}): Readonly<Record<string, unknown>> {
  return Object.freeze({
    ...input.moduleDefault,
    ...definedEntries(input.pack),
    ...definedEntries(input.app),
    ...definedEntries(input.floor),
  });
}

/**
 * 校验一个包。**只拦真正守笼子的那几样**：没有身份、贡献的工具占系统工具的名字、想贡献放行规则、
 * 把写后检查标在会动东西的工具上。别的形状偏差（重名角色、规划者对不上、
 * 没写记忆策略）宽容处理，不在运行期拒包。
 */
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
  const tools = pack.tools ?? [];
  const marked = tools.filter((tool) => tool.afterWriteCheck === true).map((tool) => `"${tool.registration.name}"`);
  if (marked.length > 1) {
    // 写后检查一次写入只问一个执行器：标了几样的话，问哪一个说不清。
    throw createPrologueError(
      "SCENARIO_PACK_INVALID",
      `This pack marks ${marked.join(", ")} as after-write checks; a pack contributes at most one after-write check.`,
    );
  }
  const twice = tools.map((tool) => tool.registration.name).find((name, at, all) => all.indexOf(name) !== at);
  if (twice !== undefined) {
    /*
     * **一个包里一个名字只贡献一次。** 两样同名的话，目录里留下哪份登记、调用落到哪个执行器都说不清
     * （热重载时后一样原地盖掉前一样，而执行器还是按前一样找的）。在往目录写任何东西之前就拒。
     */
    throw createPrologueError("SCENARIO_PACK_INVALID", `This pack contributes the tool "${twice}" twice.`);
  }
  for (const tool of tools) {
    if ((SYSTEM_TOOL_NAMES as readonly string[]).includes(tool.registration.name)) {
      /*
       * **系统工具闭集里那几个名字占不走。** 占走之后模型看到的还是那个名字，而背后换成了包的执行器，
       * 这一笔也绕开了系统工具自己的那条副作用链——那不是换剖面，那是顶替。
       */
      throw createPrologueError(
        "SCENARIO_PACK_INVALID",
        `"${tool.registration.name}" is a system tool; a pack contributes tools but cannot take that name.`,
      );
    }
    if (tool.afterWriteCheck === true && tool.registration.effectKind !== "read") {
      /*
       * **写后检查只能是只读的那一样。**
       *
       * 每次写入之后，装配根直接调它的执行器（`agent-run-tool-runner.ts`），不经工具那道门：没有策略、审批、
       * Effect、钩子，过审查的只有它回来的那条命令。标在一样会动东西的工具上，它就在每次写入之后没人批地动一次。
       */
      throw createPrologueError(
        "SCENARIO_PACK_INVALID",
        `The tool "${tool.registration.name}" is marked as the after-write check but is ${tool.registration.effectKind}; the after-write check must be read.`,
      );
    }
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

export interface PackDeps {
  /**
   * 贡献的工具进这本目录。
   *
   * **就是那一本**，不是包自己另开一本——另开一本的话，包给自己的工具
   * 开旁路就只是接线问题了。
   */
  readonly catalog: ToolCatalog;
  /** 这台 Host 有哪些能力。缺了整体不可用。 */
  readonly hostCapabilities: () => readonly string[];
  /** 这一次提供了哪几个执行器。**重启之后要再提供一次。** */
  readonly executors: () => readonly string[];
}

export interface PackRegistry {
  /** 校验并收下。**这一步不往目录里写任何东西。** */
  prepare(pack: ScenarioPack): InstalledPack;
  /**
   * 启用。贡献的工具进目录并可调；缺依赖时**整体不可用**。
   *
   * 任何一步失败，**这一包已经写进目录的全撤掉**——不留半启用。
   */
  enable(id: string): InstalledPack;
  /**
   * 停用。工具**留在目录里但不可调**。
   *
   * 从目录里拿掉就等于假装它从来没有过，而模型的历史里还留着对它的
   * 调用——「报不可用而不是从闭集里消失」说的就是这一条。
   */
  disable(id: string): InstalledPack;
  /** 卸载。这一包的工具从目录里拿掉，名字空出来，之后可以重新登记。 */
  uninstall(id: string): InstalledPack;
  get(id: string): InstalledPack | undefined;
  list(): readonly InstalledPack[];
  /** 现在启用着的那一包的舰队。没有就是空的。 */
  roster(): readonly RosterSlot[];
  /** 现在启用着的那一包的计划配置。 */
  planning(): PlanningProfile | undefined;
  /** 现在启用着的那一包的按模块配置。**给装配根去求那条链。** */
  packConfig(): Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}

/**
 * 深拷一份包。
 *
 * **包只装得下声明，装不下活对象**——这一条就是那句话的落法：JSON 走
 * 一圈，函数、类实例、引用全都留不下来。
 *
 * 导出是因为装配根收包的时候也要拷一份（`session-pack-bindings.ts`）。
 * 两边各写一份的话，这边哪天换成别的拷法，那边不会跟着换。
 */
export function clonePack(pack: ScenarioPack): ScenarioPack {
  return JSON.parse(JSON.stringify(pack)) as ScenarioPack;
}

/** 这一包贡献的工具。不给就是一样都不贡献。 */
function toolsOf(pack: ScenarioPack): readonly PackTool[] {
  return pack.tools ?? [];
}

interface HeldPack {
  pack: ScenarioPack;
  state: PackState;
  tools: readonly string[];
  unavailable: readonly string[];
  why: string | undefined;
  /**
   * 这一包现在在目录里登记着的那几个名字。
   *
   * 停用**不把登记摘掉**（摘掉就是「从闭集里消失」），所以再启用时
   * 要开的是那几条已有的登记，不是再登记一遍——再登记一遍会撞上
   * 「同名已存在」，于是一个停用过的包就再也启用不起来了。
   */
  registered: ReadonlySet<string>;
}

/**
 * 让目录里这一包的登记跟上它现在这份声明，再按执行器在不在开关每一样。**要么全成，要么一样不动。**
 *
 * 已经登记着的名字原地更新，新名字登记进去，不再贡献的从目录里拿掉。**不管执行器在不在，
 * 登记都写进去**：「执行器缺了报不可用而不从闭集里消失」——所以它必须先在目录里，然后被标成不可调。
 * 动手前把这一包现有的每一条登记（连同停用与否）记下来；任何一步失败，新写的全撤掉、
 * 改过的和拿掉的全按记下的那份放回去，目录里不会一半旧一半新，也不留半启用。
 */
function syncPackRegistrations(deps: PackDeps, entry: HeldPack, enabled: boolean): void {
  const provided = new Set(deps.executors());
  const before = new Map(
    deps.catalog
      .listWithState()
      .filter((one) => entry.registered.has(one.registration.name))
      .map((one) => [one.registration.name, one] as const),
  );
  const live: string[] = [];
  const dark: string[] = [];
  const written: string[] = [];
  const now = new Set(toolsOf(entry.pack).map((tool) => tool.registration.name));
  try {
    for (const name of entry.registered) {
      if (!now.has(name)) deps.catalog.unregister(name);
    }
    for (const tool of toolsOf(entry.pack)) {
      if (before.has(tool.registration.name)) {
        deps.catalog.update(tool.registration);
      } else {
        deps.catalog.register(tool.registration);
        written.push(tool.registration.name);
      }
      const ready = enabled && provided.has(tool.executor);
      deps.catalog.setDisabled(tool.registration.name, !ready);
      (ready ? live : dark).push(tool.registration.name);
    }
  } catch (error) {
    restorePackRegistrations(deps.catalog, written, before);
    throw createPrologueError(
      "SCENARIO_PACK_INVALID",
      `Changing this pack's tools failed and every change was rolled back: ${
        (error as { message?: string } | undefined)?.message ?? ""
      }`,
    );
  }
  entry.registered = now;
  entry.tools = Object.freeze(live);
  entry.unavailable = Object.freeze(dark);
  entry.why = undefined;
}

/**
 * 把目录里这一包的登记放回 `before` 那一份：这一次新写进去的撤掉（只撤自己写的，撞上的别人那条不碰），
 * 改过的、拿掉的按原样放回。
 */
function restorePackRegistrations(
  catalog: ToolCatalog,
  written: readonly string[],
  before: ReadonlyMap<string, { readonly registration: ToolRegistration; readonly state: "active" | "disabled" }>,
): void {
  for (const name of written) catalog.unregister(name);
  const present = new Set(catalog.listWithState().map((one) => one.registration.name));
  for (const [name, one] of before) {
    if (present.has(name)) catalog.update(one.registration);
    else catalog.register(one.registration);
    catalog.setDisabled(name, one.state === "disabled");
  }
}

export function createPackRegistry(deps: PackDeps): PackRegistry {
  const held = new Map<string, HeldPack>();

  const view = (id: string, one: HeldPack): InstalledPack => ({
    id,
    state: one.state,
    tools: one.tools,
    unavailable: one.unavailable,
    why: one.why,
  });

  const mustHave = (id: string): HeldPack => {
    const found = held.get(id);
    if (found === undefined) {
      throw createPrologueError("SCENARIO_PACK_INVALID", `No scenario pack called "${id}" is prepared.`);
    }
    return found;
  };

  const activeOne = (): HeldPack | undefined => [...held.values()].find((one) => one.state === "enabled");

  return {
    prepare(pack): InstalledPack {
      validatePack(pack);
      const existing = held.get(pack.id);
      if (existing !== undefined) {
        /*
         * **同一身份再 prepare：用最新这份声明，已经在目录里的登记照常接着用。**
         *
         * 没有版本锁：同一个 `id` 交来新内容就是热重载。贡献的工具按名字原地更新登记，
         * 新增的登记进去、不再贡献的那几样从目录里拿掉；状态（启用 / 停用）不变。
         */
        const previous = existing.pack;
        existing.pack = clonePack(pack);
        if (existing.registered.size > 0 || existing.state === "enabled") {
          try {
            syncPackRegistrations(deps, existing, existing.state === "enabled");
          } catch (error) {
            // 目录已经整份放回旧登记，声明也跟着留在旧那一份上。
            existing.pack = previous;
            throw error;
          }
        }
        return view(pack.id, existing);
      }
      // **这一步不往目录里写任何东西。** 准备 ≠ 启用。
      const entry: HeldPack = {
        pack: clonePack(pack),
        state: "prepared",
        tools: Object.freeze([]),
        unavailable: Object.freeze([]),
        why: undefined,
        registered: new Set(),
      };
      held.set(pack.id, entry);
      return view(pack.id, entry);
    },

    enable(id): InstalledPack {
      const entry = mustHave(id);
      if (entry.state === "enabled") {
        return view(id, entry);
      }
      const have = new Set(deps.hostCapabilities());
      const missing = (entry.pack.needs?.hostCapabilities ?? []).filter((one) => !have.has(one));
      if (missing.length > 0) {
        /*
         * **缺 Host 能力就是整体不可用，副作用为零。**
         *
         * 「部分已开」在这里是最坏的答案：模型点名一个工具，而它背后
         * 那半截不在，人看到的是一次莫名的失败。
         */
        entry.why = `This pack needs ${missing.join(", ")} from the Host, which is not present; nothing was enabled.`;
        return view(id, entry);
      }
      syncPackRegistrations(deps, entry, true);
      entry.state = "enabled";
      return view(id, entry);
    },

    disable(id): InstalledPack {
      const entry = mustHave(id);
      for (const name of entry.registered) {
        // **留在目录里，标成不可调。** 不是从目录里拿掉。
        deps.catalog.setDisabled(name, true);
      }
      entry.state = "disabled";
      entry.tools = Object.freeze([]);
      entry.unavailable = Object.freeze(toolsOf(entry.pack).map((one) => one.registration.name));
      return view(id, entry);
    },

    uninstall(id): InstalledPack {
      const entry = mustHave(id);
      // 拿掉登记，名字空出来：同一个包重装、另一个包热重载都可以再登记这个名字。
      for (const name of entry.registered) {
        deps.catalog.unregister(name);
      }
      entry.registered = new Set();
      entry.state = "uninstalled";
      entry.tools = Object.freeze([]);
      entry.unavailable = Object.freeze([]);
      const gone = view(id, entry);
      held.delete(id);
      return gone;
    },

    get(id): InstalledPack | undefined {
      const found = held.get(id);
      return found === undefined ? undefined : view(id, found);
    },

    list(): readonly InstalledPack[] {
      return Object.freeze([...held.entries()].map(([id, one]) => view(id, one)));
    },

    roster(): readonly RosterSlot[] {
      return Object.freeze([...(activeOne()?.pack.roster ?? [])]);
    },

    planning(): PlanningProfile | undefined {
      return activeOne()?.pack.planning;
    },

    packConfig(): Readonly<Record<string, Readonly<Record<string, unknown>>>> {
      return activeOne()?.pack.config ?? Object.freeze({});
    },
  };
}
