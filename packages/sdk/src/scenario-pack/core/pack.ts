import { createPrologueError, isPackageId, isSemanticVersion } from "../../kernel/core/index.js";
import type { MemoryScope } from "../../memory/core/index.js";
import type { PluginPermissions } from "../../plugin/core/index.js";
import { assertSkillSource, type SkillSource } from "../../skill/core/index.js";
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

/** 计划怎么配。**只选用谁规划、怎么拆、默认是否先计划。** */
export interface PlanningProfile {
  /** 谁来规划。角色名，必须是舰队里的一槽。 */
  readonly plannedBy: string;
  /** 默认是否先计划。 */
  readonly planFirst: boolean;
}

/**
 * 一个包要什么才跑得起来。
 *
 * **缺依赖就是整体不可用**，不得假装部分已开——半开的包比装不上更难
 * 查：模型点名一个工具，而它背后那半截不在。
 */
export interface PackNeeds {
  /** 要哪些 Host 能力。名字和 `HOST_CAPABILITIES` 那张表对齐。 */
  readonly hostCapabilities: readonly string[];
  /** 要哪些执行器（由插件缝提供）。 */
  readonly executors: readonly string[];
}

/**
 * 包贡献的一个工具。
 *
 * **登记项本体就是 `ToolRegistration`**——包不另开一套形状，也就不可能
 * 给自己的工具开旁路：它和别的工具进的是同一本目录，过的是同一道门。
 */
export interface PackTool {
  readonly registration: ToolRegistration;
  /** 执行器来自哪个插件缝。**缺了报不可用，不从目录里消失。** */
  readonly executor: string;
  /**
   * **可选缝**：这一样的执行器缺了，只是这一样标不可用，**不算包缺依赖**
   * ——绑到会话上照样成立。不标就是必需：缺了整包绑不上。
   */
  readonly optional?: boolean;
  /**
   * **这一样是这个包的写后检查**（`composition/core/after-write-check.ts`）。会话装了这个包、也有人答它（这条会话给了
   * 它的执行器，或这一次 / Runtime 给了整份执行器；App 模式下只认这条会话自己给的执行器），每次 `write` / `edit`
   * 落盘后，SDK 就直接调它的执行器，问这一次该跑哪条检查命令。给执行器的合同：
   *
   * - 参数总是 `{ path }`：刚写的那个文件，相对授权根。
   * - 入参里带着 `afterWriteCheck`（这一次检查的身份，见 `ToolRunner`），就是 SDK 在问；模型直接调这一样时没有它。
   * - 回 JSON：`{ "command": { executable, argv, cwd?, timeoutMs? } }`（`executable` 是裸名，`cwd` 在授权根里，
   *   `timeoutMs` 不超过 `config.tool.maxTimeoutMs`，不许带 `grants` / `escalate`），或 `{ "unchecked": "<原因>" }`。
   *   只解析，不执行：命令由 SDK 核过，再经命令审查去跑；在登记的 `timeoutMs` 里没答，就记成没查。
   * - 只能是 `effectKind: "read"`：SDK 这一问不过工具那道门（没有策略、审批、Effect、钩子），过审查的只有回来的命令。
   * - `optional` 照常决定执行器缺了挡不挡绑包：标了，缺了就是不查；不标，缺了整包绑不上。
   *
   * 名字由包定。一个包至多标一样；值只有 `true`，别的工具不写这一栏。
   */
  readonly afterWriteCheck?: true;
}

/**
 * 这一包从哪来。
 *
 * `pinned` 那一档**借的是 Skill 那一册那条来源规则**（`assertSkillSource`）——
 * 本机目录，或者 git 仓库加任意引用。三处（Skill 安装、Plugin 安装、这里）用同一条，
 * 放松了其中一处不会让另外两处安静地继续严着。
 */
export type PackSource =
  /** App 或 SDK 自己带的。两个官方样例包就是这一档。 */
  | Readonly<{ kind: "app-embedded" }>
  | Readonly<{ kind: "pinned"; at: SkillSource }>;

/**
 * 这一包的记忆能写到哪、能不能写。
 *
 * **没有「默认自动记」这一档。** 闭集里就没有那个值，而且这一整块是
 * **必填**的——包作者必须自己决定一次。省略掉默认成「随便记」的话，
 * 一个只想换套提示词的包会顺手拿到写用户级记忆的权力。
 */
export interface PackMemory {
  /** 写到哪一层。用的是 `memory/` 那个闭集，不另开一套。 */
  readonly scope: MemoryScope;
  readonly write: "deny" | "explicit-only" | "policy-governed";
}

export interface ScenarioPack {
  readonly id: string;
  readonly version: string;
  /** 从哪来。**校验包形状时要核**。 */
  readonly source: PackSource;
  readonly needs: PackNeeds;
  /**
   * 这一包装上之后会拿到什么。
   *
   * **和 Plugin 清单同一个形状**——「装上等于扩展信任边界」是同一件事，
   * 两处各写一份的话，安装那一侧算出来的并集会漏掉场景包这一半。
   */
  readonly permissions: PluginPermissions;
  readonly memory: PackMemory;
  readonly roster: readonly RosterSlot[];
  readonly planning: PlanningProfile;
  /** 按模块分组的配置。**选值，不改语义。** */
  readonly config: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  readonly tools: readonly PackTool[];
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
  readonly version: string;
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
    ...(input.pack ?? {}),
    ...(input.app ?? {}),
    ...(input.floor ?? {}),
  });
}

/** 校验一个包的形状。**不合法就没有「部分可用」这回事。** */
export function validatePack(pack: ScenarioPack): void {
  if (!isPackageId(pack.id)) {
    throw createPrologueError("SCENARIO_PACK_INVALID", "That pack id is not a valid identifier.");
  }
  if (!isSemanticVersion(pack.version)) {
    throw createPrologueError("SCENARIO_PACK_INVALID", "That pack version is not a valid version.");
  }
  if (pack.source.kind === "pinned") {
    try {
      // 借的是 Skill 那一册那条：只拒参数注入与会跑命令的传输。
      assertSkillSource(pack.source.at);
    } catch (error) {
      throw createPrologueError(
        "SCENARIO_PACK_INVALID",
        `That pack's source is not pinned: ${(error as { safeMessage?: string } | undefined)?.safeMessage ?? ""}`,
      );
    }
  }
  const writes = new Set(["deny", "explicit-only", "policy-governed"]);
  if (!writes.has(pack.memory.write)) {
    /*
     * **没有「默认自动记」这一档。**
     *
     * 从 JSON 读进来的包完全可能写一个 `auto`——闭集里没有它，运行时
     * 也得拦一次。一个只想换套提示词的包不该顺手拿到写记忆的权力。
     */
    throw createPrologueError(
      "SCENARIO_PACK_INVALID",
      `"${String(pack.memory.write)}" is not a memory write policy; a pack must choose deny, explicit-only, or policy-governed.`,
    );
  }
  if (pack.roster.length === 0) {
    throw createPrologueError(
      "SCENARIO_PACK_INVALID",
      "A scenario pack needs at least one role in its roster; a pack without a roster is just a config file.",
    );
  }
  const roles = new Set<string>();
  for (const slot of pack.roster) {
    if (slot.role.length === 0) {
      throw createPrologueError("SCENARIO_PACK_INVALID", "A roster slot has no role name.");
    }
    if (roles.has(slot.role)) {
      throw createPrologueError(
        "SCENARIO_PACK_INVALID",
        `This pack declares the role "${slot.role}" twice.`,
      );
    }
    roles.add(slot.role);
  }
  if (!roles.has(pack.planning.plannedBy)) {
    /*
     * **规划者得是舰队里的一槽。**
     *
     * 不核的话，「谁来规划」指向一个不存在的角色——而那一次 Run 会在
     * 要开始规划的那一刻才失败。
     */
    throw createPrologueError(
      "SCENARIO_PACK_INVALID",
      `This pack plans with "${pack.planning.plannedBy}", which is not one of its roles.`,
    );
  }
  const marked = pack.tools.filter((tool) => tool.afterWriteCheck === true).map((tool) => `"${tool.registration.name}"`);
  if (marked.length > 1) {
    // 写后检查一次写入只问一个执行器：标了几样的话，问哪一个说不清。
    throw createPrologueError(
      "SCENARIO_PACK_INVALID",
      `This pack marks ${marked.join(", ")} as after-write checks; a pack contributes at most one after-write check.`,
    );
  }
  const names = new Set<string>();
  for (const tool of pack.tools) {
    if (tool.executor.length === 0) {
      throw createPrologueError(
        "SCENARIO_PACK_INVALID",
        `The tool "${tool.registration.name}" does not say which executor provides it.`,
      );
    }
    if ((SYSTEM_TOOL_NAMES as readonly string[]).includes(tool.registration.name)) {
      /*
       * **系统工具闭集里那几个名字占不走。**
       *
       * 占走之后模型看到的还是那个名字，而背后换成了包的实现——那不是
       * 换剖面，那是顶替。
       */
      throw createPrologueError(
        "SCENARIO_PACK_INVALID",
        `"${tool.registration.name}" is a system tool; a pack contributes tools but cannot take that name.`,
      );
    }
    if (names.has(tool.registration.name)) {
      throw createPrologueError(
        "SCENARIO_PACK_INVALID",
        `This pack contributes the tool "${tool.registration.name}" twice.`,
      );
    }
    if (tool.afterWriteCheck !== undefined && tool.afterWriteCheck !== true) {
      /*
       * 标记只收 `true`，和上面记忆写策略那一条一样按值核。从 JSON 读进来的包可能写 `"true"`、`1`：
       * 当成没标，这个包的写入就悄悄不查了。`false` 也拒——它和不写说的是同一件事，留两种写法的话，
       * 同一份声明在 `packsAreCompatible` 那里就成了两份。
       */
      throw createPrologueError(
        "SCENARIO_PACK_INVALID",
        `The tool "${tool.registration.name}" sets afterWriteCheck to ${JSON.stringify(tool.afterWriteCheck)}, which is not a marker; mark the after-write check with true and leave the field out on every other tool.`,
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
    if (!pack.permissions.tools.includes(tool.registration.name)) {
      /*
       * **声明和贡献要对得上**，和 Plugin 清单那一册同一条。
       *
       * 不核的话，「装上之后会拿到什么」那一份和实际装进去的就是两回
       * 事——而人是照着前者点的头。
       */
      throw createPrologueError(
        "SCENARIO_PACK_INVALID",
        `The tool "${tool.registration.name}" is contributed but not declared in this pack's permissions.`,
      );
    }
    names.add(tool.registration.name);
  }
  for (const rule of pack.rules ?? []) {
    // 旧包里的 `hard-deny` 是带地板的拒绝，照收。
    const effect: string = rule.effect;
    if (effect !== "deny" && effect !== "ask" && effect !== "hard-deny") {
      throw createPrologueError(
        "SCENARIO_PACK_INVALID",
        "A pack may only contribute rules that tighten policy; it cannot contribute an allow.",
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
  /** 卸载。这一包的工具从目录里退役（立墓碑，撤不掉）。 */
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

/**
 * 同一身份、同一版本、同一份声明才能复用已有登记。
 *
 * 不同内容占同一个包身份/版本，不是热升级——这一项不协调卸载。
 */
function packsAreCompatible(left: ScenarioPack, right: ScenarioPack): boolean {
  return JSON.stringify(clonePack(left)) === JSON.stringify(clonePack(right));
}

export function createPackRegistry(deps: PackDeps): PackRegistry {
  interface Held {
    readonly pack: ScenarioPack;
    state: PackState;
    tools: readonly string[];
    unavailable: readonly string[];
    why: string | undefined;
    /**
     * 这一包的登记是不是已经在目录里了。
     *
     * 停用**不把登记摘掉**（摘掉就是「从闭集里消失」），所以再启用时
     * 要开的是那几条已有的登记，不是再登记一遍——再登记一遍会撞上
     * 「同名已存在」，于是一个停用过的包就再也启用不起来了。
     */
    registered: boolean;
  }
  const held = new Map<string, Held>();

  const view = (id: string, one: Held): InstalledPack => ({
    id,
    version: one.pack.version,
    state: one.state,
    tools: one.tools,
    unavailable: one.unavailable,
    why: one.why,
  });

  const mustHave = (id: string): Held => {
    const found = held.get(id);
    if (found === undefined) {
      throw createPrologueError("SCENARIO_PACK_INVALID", `No scenario pack called "${id}" is prepared.`);
    }
    return found;
  };

  const activeOne = (): Held | undefined => [...held.values()].find((one) => one.state === "enabled");

  return {
    prepare(pack): InstalledPack {
      validatePack(pack);
      const existing = held.get(pack.id);
      if (existing !== undefined) {
        /*
         * **兼容的同一包可以复用。**
         *
         * 再 prepare 一遍若覆盖成 `registered: false`，下一次 enable
         * 会把已经在目录里的工具再登记一次，撞上「同名已存在」，然后
         * 失败清理还可能把别人正在用的那一份撤掉。
         *
         * 不同内容占同一身份/版本则明确拒绝，已有登记一个字不改。
         */
        if (!packsAreCompatible(existing.pack, pack)) {
          throw createPrologueError(
            "SCENARIO_PACK_INVALID",
            `A scenario pack called "${pack.id}"@${existing.pack.version} is already prepared; this declaration is not compatible with the one already registered.`,
          );
        }
        return view(pack.id, existing);
      }
      // **这一步不往目录里写任何东西。** 准备 ≠ 启用。
      const entry: Held = {
        pack: clonePack(pack),
        state: "prepared",
        tools: Object.freeze([]),
        unavailable: Object.freeze([]),
        why: undefined,
        registered: false,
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
      const missing = entry.pack.needs.hostCapabilities.filter((one) => !have.has(one));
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

      const provided = new Set(deps.executors());
      const live: string[] = [];
      const dark: string[] = [];
      const written: string[] = [];
      try {
        for (const tool of entry.pack.tools) {
          /*
           * **不管执行器在不在，登记都写进去。**
           *
           * 「执行器缺了报不可用而不从闭集里消失」——所以它必须先在
           * 目录里，然后被标成不可调。
           *
           * 停用过一次的包，登记还在目录里（停用不摘登记），这时要开的
           * 是那几条，不是再登记一遍。
           */
          if (!entry.registered) {
            deps.catalog.register(tool.registration);
            written.push(tool.registration.name);
          }
          const ready = provided.has(tool.executor);
          deps.catalog.setDisabled(tool.registration.name, !ready);
          (ready ? live : dark).push(tool.registration.name);
        }
      } catch (error) {
        // **整包回滚。** 这一次写进目录的全撤掉，不留半启用。
        for (const name of written) {
          deps.catalog.unregister(name);
        }
        entry.why = `Enabling this pack failed and its tools were rolled back: ${
          (error as { message?: string } | undefined)?.message ?? ""
        }`;
        throw createPrologueError("SCENARIO_PACK_INVALID", entry.why);
      }
      entry.state = "enabled";
      entry.registered = true;
      entry.tools = Object.freeze(live);
      entry.unavailable = Object.freeze(dark);
      entry.why = undefined;
      return view(id, entry);
    },

    disable(id): InstalledPack {
      const entry = mustHave(id);
      if (entry.registered) {
        for (const tool of entry.pack.tools) {
          // **留在目录里，标成不可调。** 不是从目录里拿掉。
          deps.catalog.setDisabled(tool.registration.name, true);
        }
      }
      entry.state = "disabled";
      entry.tools = Object.freeze([]);
      entry.unavailable = Object.freeze(entry.pack.tools.map((one) => one.registration.name));
      return view(id, entry);
    },

    uninstall(id): InstalledPack {
      const entry = mustHave(id);
      // 没启用过就没往目录里写过——没有形状要退役。
      for (const tool of entry.registered ? entry.pack.tools : []) {
        /*
         * **立墓碑，不是删掉。**
         *
         * 删掉的话，这条形状可以被另一个包用同一个名字悄悄复活，而
         * 模型的历史里还留着对旧那一份的调用。
         */
        deps.catalog.tombstone(tool.registration.name);
      }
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
