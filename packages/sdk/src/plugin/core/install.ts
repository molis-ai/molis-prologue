import { createPrologueError, type PackageSource } from "../../kernel/core/index.js";
import { assertSkillSource } from "../../skill/core/index.js";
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
 * **安装过程零执行 payload。** 取来的是字节，映射出来的
 * 是一份数据草稿——从头到尾没有一个地方叫得动包里的代码。净室笔记里
 * 「不学安装时跑脚本『初始化』」说的就是它：那一步跑起来的时候，人还
 * 没看过这包要什么权限。
 *
 * **没有签名、发布者信任分级、强制摘要或扫描硬拒门**——那些属于将来的插件市场服务。
 * 外部插件要直接用本机文件或网络，由消费 App 在安装时问一次、记成长期授权。
 *
 * **失败不得半启用。** 各域登记要么全成，要么一个都不留：登记了一半的
 * Skill 在目录上看得见，调用时才发现它半个身子在外面。
 */

/**
 * 一个包来源能不能用。插件、场景包共用；git 来源**借 Skill 那一册那条来源规则**（`assertSkillSource`：
 * 只拒参数注入与会跑命令的传输，任意分支 / 标签 / 提交都收），不在这里另写一遍——两处各写一份的话，
 * 放松了其中一处，另一处会安静地继续严着。`inline` 不取包，没有要核的。
 */
export function assertPackageSource(source: PackageSource): void {
  if (source.kind === "inline") return;
  assertSkillSource(
    source.kind === "directory"
      ? source
      : {
          kind: "git",
          repository: source.repository,
          commit: source.ref,
          ...(source.subdirectory === undefined ? {} : { subdirectory: source.subdirectory }),
        },
  );
}

export type InstallState =
  /** 拿到了，还没启用。 */
  | "installed"
  | "enabled"
  | "disabled"
  | "withdrawal-pending"
  /** 卸了。**贡献必须已经消失。** */
  | "uninstalled";

export interface PluginSource {
  /** 从哪儿取。插件、场景包、技能共用 `PackageSource`；Git 可以是分支、标签或提交。 */
  readonly from: PackageSource;
  /**
   * 可选的内容摘要。**App 给了才核**：取回来的摘要对不上就不装——那是 App 自己要求的完整性。
   * 不给就不核。
   */
  readonly digest?: string;
}

/** 取回来的一包：一份还没校验过的清单，取包那一层算得出摘要时一起带上。 */
export interface FetchedPlugin {
  readonly digest?: string;
  readonly manifest: PluginManifest;
}

export interface InstalledPlugin {
  readonly id: string;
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
   * 装。**取 → （App 给了摘要才核）→ 校验清单**，全程零执行。
   *
   * 装完是 `installed`，**还没启用**——贡献这时一个都还没进各域。
   * 同一个 `id` 再装一次就是这包回来了：换上新清单，原来启用着的按上次那几个执行器重新挂上。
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
  const registrars = [...deps.registrars];
  const checkCancellation = (cancelled?: () => boolean) => {
    if (cancelled?.()) throw createPrologueError("CANCELLED", "Plugin installation was cancelled.");
  };
  interface Held {
    readonly source: PluginSource;
    readonly validated: ValidatedManifest;
    state: InstallState;
    bound: BoundPlugin | undefined;
    /** 上一次启用时交进来的执行器名。同一个 `id` 重装时按它们重新挂上。 */
    executors: readonly string[];
  }
  const held = new Map<string, Held>();
  const tails = new Map<string, Promise<void>>();

  /** Serialize async state transitions per plugin id so concurrent enable/disable/install/uninstall cannot interleave. */
  const serially = <T>(id: string, work: () => Promise<T>): Promise<T> => {
    const previous = tails.get(id) ?? Promise.resolve();
    const run = previous.then(work, work);
    const wrapped = run.then(
      () => undefined,
      () => undefined,
    ).finally(() => {
      if (tails.get(id) === wrapped) tails.delete(id);
    });
    tails.set(id, wrapped);
    return run;
  };

  const view = (id: string, one: Held): InstalledPlugin => ({
    id,
    source: one.source,
    state: one.state,
    bound: one.bound && structuredClone(one.bound),
  });

  const mustHave = (id: string): Held => {
    const found = held.get(id);
    if (found === undefined) {
      throw createPrologueError("PLUGIN_INSTALL_FAILED", `No plugin called "${id}" is installed.`);
    }
    return found;
  };

  /** 把这一包的运行时注册从**每一域**撤下。回滚、停用、卸载都走它；不碰授权。 */
  const cleanupError = (id: string) => createPrologueError(
    "PLUGIN_INSTALL_FAILED", `Some registrations for "${id}" could not be removed. Retry disable or uninstall.`,
  );

  const withdrawEverywhere = async (id: string, entry: Held): Promise<void> => {
    entry.bound = undefined;
    const prior = entry.state;
    entry.state = "withdrawal-pending";
    let failed = false;
    for (const registrar of registrars) {
      try {
        await registrar.withdraw(id);
      } catch {
        failed = true;
      }
    }
    if (failed) throw cleanupError(id);
    entry.state = prior === "installed" ? "installed" : "disabled";
  };

  const enableUnlocked = async (
    { id, executors }: { readonly id: string; readonly executors: readonly string[] },
    cancelled?: () => boolean,
  ): Promise<InstalledPlugin> => {
    const entry = mustHave(id);
    if (entry.state === "withdrawal-pending") throw cleanupError(id);
    if (entry.state === "enabled") {
      return view(id, entry);
    }
    const bound = bindManifest(entry.validated, executors);
    try {
      for (const registrar of registrars) {
        checkCancellation(cancelled);
        await registrar.admit(structuredClone(bound));
      }
      checkCancellation(cancelled);
    } catch (error) {
      await withdrawEverywhere(id, entry);
      checkCancellation(cancelled);
      throw createPrologueError(
        "PLUGIN_INSTALL_FAILED",
        `Enabling "${id}" failed and every domain was rolled back: ${
          (error as { message?: string } | undefined)?.message ?? ""
        }`,
      );
    }
    entry.state = "enabled";
    entry.bound = bound;
    entry.executors = Object.freeze([...executors]);
    return view(id, entry);
  };

  const disableUnlocked = async (id: string): Promise<InstalledPlugin> => {
    const entry = mustHave(id);
    await withdrawEverywhere(id, entry);
    entry.state = "disabled";
    return view(id, entry);
  };

  const uninstallUnlocked = async (id: string): Promise<InstalledPlugin> => {
    const entry = mustHave(id);
    await withdrawEverywhere(id, entry);
    entry.state = "uninstalled";
    entry.bound = undefined;
    const gone = view(id, entry);
    held.delete(id);
    return gone;
  };

  /*
   * 方法之间互相叫时叫的是 `installer`，不是 `this`：App 把方法解构出来单独传（`const { install } = installer`）也照样能用。
   */
  const installer: PluginInstaller = {
    async install(request): Promise<InstalledPlugin> {
      request = { ...request, source: Object.freeze({ ...request.source, from: Object.freeze({ ...request.source.from }) }) };
      try {
        // 判在取包之前：会注入参数或跑命令的 git 来源一个字节都不取（见 `assertPackageSource`）。
        assertPackageSource(request.source.from);
      } catch (error) {
        // 码换成这一册的，理由原样带过来——两样都要，缺一个就不好查。
        throw createPrologueError(
          "PLUGIN_INSTALL_FAILED",
          `That plugin source is not allowed: ${(error as { safeMessage?: string } | undefined)?.safeMessage ?? ""}`,
        );
      }
      if (request.cancelled?.() === true) {
        // 开始之前就放弃：**一个字节都没取**，也没有半包要卸。
        throw createPrologueError("CANCELLED", "That install was cancelled before anything was fetched.");
      }

      const fetched = await deps.fetch(request.source);
      if (request.source.digest !== undefined && fetched.digest !== request.source.digest) {
        // App 自己要求了这份摘要，对不上就不装。
        throw createPrologueError(
          "PLUGIN_INSTALL_FAILED",
          "That package's digest does not match the one the App asked for; nothing was installed.",
        );
      }
      if (request.cancelled?.() === true) {
        throw createPrologueError("CANCELLED", "That install was cancelled; nothing was registered.");
      }
      const validated = validateManifest(structuredClone(fetched.manifest));
      const id = validated.manifest.id;
      return serially(id, async () => {
        if (request.cancelled?.() === true) {
          throw createPrologueError("CANCELLED", "That install was cancelled; nothing was registered.");
        }
        const previous = held.get(id);
        if (previous?.state === "withdrawal-pending") throw cleanupError(id);
        const wasEnabled = previous?.state === "enabled";
        if (wasEnabled) await disableUnlocked(id);
        checkCancellation(request.cancelled);
        const entry: Held = {
          source: request.source,
          validated,
          state: "installed",
          bound: undefined,
          executors: previous?.executors ?? [],
        };
        held.set(id, entry);
        if (!wasEnabled || previous === undefined) return view(id, entry);
        try {
          return await enableUnlocked({ id, executors: entry.executors }, request.cancelled);
        } catch (error) {
          if (entry.state === "withdrawal-pending") {
            previous.state = "withdrawal-pending";
            held.set(id, previous);
            throw error;
          }
          held.set(id, previous);
          checkCancellation(request.cancelled);
          const restored = await enableUnlocked({ id, executors: previous.executors }).then(() => true, () => false);
          if (restored) throw error;
          if (mustHave(id).state === "withdrawal-pending") throw cleanupError(id);
          // 原来那一版也挂不回去：照实说它现在是停用着的，别让 App 以为旧版本还在跑。
          throw createPrologueError(
            "PLUGIN_INSTALL_FAILED",
            `Reinstalling "${id}" failed, and the previous version could not be re-enabled; it is now disabled: ${
              (error as { message?: string } | undefined)?.message ?? ""
            }`,
          );
        }
      });
    },

    enable(input): Promise<InstalledPlugin> {
      const snapshot = { id: input.id, executors: [...input.executors] };
      return serially(snapshot.id, () => enableUnlocked(snapshot));
    },

    disable(id): Promise<InstalledPlugin> {
      return serially(id, () => disableUnlocked(id));
    },

    uninstall(id): Promise<InstalledPlugin> {
      return serially(id, () => uninstallUnlocked(id));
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
      for (const one of enabled.map(({ id, executors }) => ({ id, executors: [...executors] }))) {
        const restored = await serially(one.id, async () => {
          const entry = held.get(one.id);
          if (entry === undefined) {
            /*
             * 上一次启用过，这一次这包不在了。**跳过，不报「还在」。**
             *
             * 报还在的话，目录上看得见而调用时才发现整包没了。
             */
            return undefined;
          }
          if (entry.state === "withdrawal-pending") return undefined;
          try {
            if (entry.state === "enabled") await disableUnlocked(one.id);
            return await enableUnlocked(one);
          } catch {
            // Isolate single-plugin failure so remaining plugins still rehydrate cleanly.
            return undefined;
          }
        });
        if (restored !== undefined) out.push(restored);
      }
      return Object.freeze(out);
    },
  };
  return installer;
}
