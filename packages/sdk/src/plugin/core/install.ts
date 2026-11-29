import { createPrologueError } from "../../kernel/core/index.js";
import { assertSkillSource, type SkillSource } from "../../skill/core/index.js";
import {
  bindManifest,
  validateManifest,
  type BoundPlugin,
  type PluginManifest,
  type ValidatedManifest,
} from "./manifest.js";

/**
 * 把一包装上、启用、停用、卸掉。**没有商店。**
 *
 * 不拥有：清单语义、Skill 定义、商店运营。
 *
 * 两条贯穿全篇：
 *
 * **安装过程零执行 payload。** 取来的是字节，校验的是摘要，映射出来的
 * 是一份数据草稿——从头到尾没有一个地方叫得动包里的代码。净室笔记里
 * 「不学安装时跑脚本『初始化』」说的就是它：那一步跑起来的时候，人还
 * 没看过这包要什么权限。
 *
 * **失败不得半启用。** 各域登记要么全成，要么一个都不留：登记了一半的
 * Skill 在目录上看得见，调用时才发现它半个身子在外面。
 */

export type InstallState =
  /** 拿到了，还没启用。 */
  | "installed"
  | "enabled"
  | "disabled"
  /** 卸了。**贡献必须已经消失。** */
  | "uninstalled";

export interface PluginSource {
  /**
   * 从哪儿取。**和 Skill 那一册用同一个类型、同一条来源规则**（`assertSkillSource`）：
   * 本机目录，或者 git 仓库加任意引用；只拒参数注入与会跑命令的传输。
   * 两处各写一份判断的话，哪天放松了其中一处，另一处会安静地继续严着
   * ——而没有人说得出哪一处才是真的规矩。
   */
  readonly from: SkillSource;
  /** 期望的内容摘要。**对不上就整包不装。** */
  readonly digest: string;
}

/** 取回来的一包。**摘要 + 一份还没校验过的清单。** */
export interface FetchedPlugin {
  readonly digest: string;
  readonly manifest: PluginManifest;
}

/** 扫描器的结论。**App 提供**，SDK 不做杀软。 */
export interface ScanVerdict {
  readonly safe: boolean;
  readonly why: string;
}

export interface InstalledPlugin {
  readonly id: string;
  readonly version: string;
  readonly source: PluginSource;
  readonly state: InstallState;
  /** 这一次真的挂上的东西。**停用和卸载之后是空的。** */
  readonly bound: BoundPlugin | undefined;
}

/**
 * 各域登记的那一口：工具目录、技能集合这类**运行时执行注册**。
 *
 * **窄到只有两个动作**：收下这一包的贡献、把这一包的贡献全撤下。
 * 「登记了一半」就是靠 `withdraw` 在失败路径上收口的。
 *
 * **权限层不是一域。** 停用、卸载、同一个 `id` 重装都只动运行时注册，从不让权限层收回人给过的
 * 长期授权：授权按稳定主体与能力记在 App 的权限服务里，包撤下了调用不到，装回来照样认。
 * 不要把授权账本接成一个 `DomainRegistrar`——那等于让「停用插件」变成「撤销用户授权」。
 */
export interface DomainRegistrar {
  readonly domain: string;
  /**
   * 收下。抛出去表示这一域没收成——整包回滚。
   *
   * **抛出来那句话会进回滚的报错**，所以它得是能给人看的安全文本：
   * 各域是 App 自己的登记表，这一册不替它脱敏（脱不了——它认不出
   * 哪一段是那个域的内部细节）。
   */
  admit(bound: BoundPlugin): Promise<void>;
  /**
   * 撤下这一包在本域的全部运行时贡献（之后调用不到）。只撤注册，不碰授权。
   *
   * **要能重复叫**：回滚时它会被叫到那些其实还没 `admit` 过的域上。
   */
  withdraw(pluginId: string): Promise<void>;
}

export interface InstallDeps {
  /**
   * 去取。**App 或插件提供**——SDK 不认识 git，也不自营商店。
   *
   * 它只负责把字节拿回来并读出清单；**不许执行包里任何东西**。
   */
  readonly fetch: (source: PluginSource) => Promise<FetchedPlugin>;
  /**
   * 内容扫描。**可选**——App 提供，SDK 不做杀软。
   *
   * 签名管来源完整，扫描管内容启发，**不能互相替代**：摘要对得上只
   * 说明拿到的是发布者发的那一份，不说明那一份是安全的。
   */
  readonly scan?: (fetched: FetchedPlugin) => Promise<ScanVerdict>;
  /** 各域登记。启用时按顺序叫，任何一域失败就整包回滚。 */
  readonly registrars: readonly DomainRegistrar[];
}

export interface InstallRequest {
  readonly source: PluginSource;
  /** 中途放弃。**放弃了就卸干净**，不留半包。 */
  readonly cancelled?: () => boolean;
}

export interface PluginInstaller {
  /**
   * 装。**取 → 校验摘要 → 可选扫描 → 校验清单**，全程零执行。
   *
   * 装完是 `installed`，**还没启用**——贡献这时一个都还没进各域。
   */
  install(request: InstallRequest): Promise<InstalledPlugin>;
  /**
   * 启用。**这一次提供了哪几个执行器，一起交进来。**
   *
   * 各域按顺序登记；任何一域失败，**已经登记过的那几域全撤掉**，
   * 状态退回 `installed`。
   */
  enable(input: { readonly id: string; readonly executors: readonly string[] }): Promise<InstalledPlugin>;
  /** 停用。贡献从各域撤下，包还在。**人给过的长期授权不动。** */
  disable(id: string): Promise<InstalledPlugin>;
  /** 卸载。**贡献必须已经消失**；人给过的长期授权不动，同一个 `id` 重装接着认。 */
  uninstall(id: string): Promise<InstalledPlugin>;
  get(id: string): InstalledPlugin | undefined;
  list(): readonly InstalledPlugin[];
  /**
   * 重启之后按已启用集合重新挂接。
   *
   * **重挂不是「读回来就算在」**：执行器要当场再提供一次，没提供的
   * 那几样照实报不可用。
   */
  rehydrate(input: {
    readonly enabled: readonly { readonly id: string; readonly executors: readonly string[] }[];
  }): Promise<readonly InstalledPlugin[]>;
}

export function createPluginInstaller(deps: InstallDeps): PluginInstaller {
  interface Held {
    readonly source: PluginSource;
    readonly validated: ValidatedManifest;
    state: InstallState;
    bound: BoundPlugin | undefined;
  }
  const held = new Map<string, Held>();

  const view = (id: string, one: Held): InstalledPlugin => ({
    id,
    version: one.validated.manifest.version,
    source: one.source,
    state: one.state,
    bound: one.bound,
  });

  const mustHave = (id: string): Held => {
    const found = held.get(id);
    if (found === undefined) {
      throw createPrologueError("PLUGIN_INSTALL_FAILED", `No plugin called "${id}" is installed.`);
    }
    return found;
  };

  /** 把这一包的运行时注册从**每一域**撤下。回滚、停用、卸载都走它；不碰授权。 */
  const withdrawEverywhere = async (id: string): Promise<void> => {
    for (const registrar of deps.registrars) {
      /*
       * **一域撤不掉不许挡住别的域。**
       *
       * 撤到一半停下来，剩下那几域就永远留着这一包的贡献——而状态表
       * 上写的是「已停用」。宁可每一域都试一次。
       */
      await registrar.withdraw(id).catch(() => undefined);
    }
  };

  return {
    async install(request): Promise<InstalledPlugin> {
      try {
        /*
         * **分支名不算固定来源。**
         *
         * 今天装的和明天装的可以是两份完全不同的代码，而摘要和权限
         * 并集都是照今天那一份算的。判断**借的是 Skill 那一册那条**，
         * 不在这里另写一遍。
         */
        assertSkillSource(request.source.from);
      } catch (error) {
        // 码换成这一册的，理由原样带过来——两样都要，缺一个就不好查。
        throw createPrologueError(
          "PLUGIN_INSTALL_FAILED",
          `That plugin source is not pinned: ${(error as { safeMessage?: string } | undefined)?.safeMessage ?? ""}`,
        );
      }
      if (request.cancelled?.() === true) {
        // 开始之前就放弃：**一个字节都没取**，也没有半包要卸。
        throw createPrologueError("CANCELLED", "That install was cancelled before anything was fetched.");
      }

      const fetched = await deps.fetch(request.source);
      if (fetched.digest !== request.source.digest) {
        /*
         * **摘要对不上整包不装。**
         *
         * 这一步只说明「拿到的是发布者发的那一份」——它不说明那一份
         * 是安全的，那是扫描那一步的事，两者不能互相替代。
         */
        throw createPrologueError(
          "PLUGIN_INSTALL_FAILED",
          "That package's digest does not match the source; nothing was installed.",
        );
      }
      if (request.cancelled?.() === true) {
        throw createPrologueError("CANCELLED", "That install was cancelled; nothing was registered.");
      }
      if (deps.scan !== undefined) {
        const verdict = await deps.scan(fetched);
        if (!verdict.safe) {
          // **危险默认拦住。** 扫描器说不安全就是不装。
          throw createPrologueError(
            "PLUGIN_INSTALL_FAILED",
            `That package was refused by the content scanner: ${verdict.why}`,
          );
        }
      }

      const validated = validateManifest(fetched.manifest);
      const id = validated.manifest.id;
      if (held.get(id)?.state === "enabled") {
        throw createPrologueError(
          "PLUGIN_INSTALL_FAILED",
          `"${id}" is enabled; disable it before installing over it.`,
        );
      }
      /*
       * 装完是 `installed`，**贡献一个都还没进各域**。
       *
       * 分册那句「安装过程不执行包内代码」的另一半就是它：装 ≠ 启用。
       */
      const entry: Held = { source: request.source, validated, state: "installed", bound: undefined };
      held.set(id, entry);
      return view(id, entry);
    },

    async enable({ id, executors }): Promise<InstalledPlugin> {
      const entry = mustHave(id);
      if (entry.state === "enabled") {
        return view(id, entry);
      }
      const bound = bindManifest(entry.validated, executors);
      try {
        for (const registrar of deps.registrars) {
          await registrar.admit(bound);
        }
      } catch (error) {
        /*
         * **整包回滚。**
         *
         * 只撤已经收下的那几域是不够的——一个 `admit` 可能在抛出之前
         * 已经写了一半，所以每一域都撤一遍。撤不掉的那一域不挡住别的。
         */
        await withdrawEverywhere(id);
        /*
         * **状态不动。**
         *
         * 之前写的是「退回 `installed`」——那在原本就是 `installed` 的
         * 路径上什么也没改，却会把一个 `disabled` 的包在**启用失败之后**
         * 悄悄提成 `installed`。没成功就是没成功，它该留在原来那一档。
         * `bound` 也不用清：它只在成功之后才被写上。
         */
        throw createPrologueError(
          "PLUGIN_INSTALL_FAILED",
          `Enabling "${id}" failed and every domain was rolled back: ${
            (error as { message?: string } | undefined)?.message ?? ""
          }`,
        );
      }
      entry.state = "enabled";
      entry.bound = bound;
      return view(id, entry);
    },

    async disable(id): Promise<InstalledPlugin> {
      const entry = mustHave(id);
      await withdrawEverywhere(id);
      entry.state = "disabled";
      // **贡献从这一刻起不算在。**
      entry.bound = undefined;
      return view(id, entry);
    },

    async uninstall(id): Promise<InstalledPlugin> {
      const entry = mustHave(id);
      await withdrawEverywhere(id);
      entry.state = "uninstalled";
      entry.bound = undefined;
      const gone = view(id, entry);
      held.delete(id);
      return gone;
    },

    get(id): InstalledPlugin | undefined {
      const found = held.get(id);
      return found === undefined ? undefined : view(id, found);
    },

    list(): readonly InstalledPlugin[] {
      return Object.freeze([...held.entries()].map(([id, one]) => view(id, one)));
    },

    async rehydrate({ enabled }): Promise<readonly InstalledPlugin[]> {
      const out: InstalledPlugin[] = [];
      for (const one of enabled) {
        const entry = held.get(one.id);
        if (entry === undefined) {
          /*
           * 上一次启用过，这一次这包不在了。**跳过，不报「还在」。**
           *
           * 报还在的话，目录上看得见而调用时才发现整包没了。
           */
          continue;
        }
        entry.state = "installed";
        entry.bound = undefined;
        out.push(await this.enable(one));
      }
      return Object.freeze(out);
    },
  };
}
