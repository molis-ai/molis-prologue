import { createPrologueError } from "../../kernel/core/index.js";
import { assertPinnedSource, type SkillSource } from "../../skill/core/index.js";
import type { PluginPermissions } from "./manifest.js";

/**
 * 一个只产「待校验草稿」的目录源。
 *
 * 不拥有：清单形状、安装启用、Skill 安装、商店运营。
 *
 * **它不运营商店**——没有评分、没有推荐、没有远端索引服务。它只回答
 * 「这里有哪些包，各是哪个提交」。装不装、启不启用是 `install` 那一册
 * 的事，所以那是两个状态机、两册。
 *
 * 还有一条：**默认不订阅、不后台拉**。刷新是一次动作，由人或 App 发起
 * ——不然就是让 SDK 自己上网，而那件事没有人点过头。
 */

/** 一个草稿。**不可执行，也不占任何权限。** */
export interface CatalogDraft {
  readonly name: string;
  /**
   * 这一项在哪一个确定的位置上。
   *
   * **和安装那一册同一个类型、同一条钉死规则**：本机目录，或者一次
   * 完整 40 位提交。
   */
  readonly at: SkillSource;
  /**
   * 它**声称**会要哪些权限。
   *
   * **只是它自己说的。** 真话由 `install` 那一册校验清单时判——这里
   * 摆出来只为了让人在点安装之前看一眼。
   */
  readonly claims: PluginPermissions;
}

export interface CatalogLimits {
  /** 一次最多列几项。超了**整份失败**，不给截断的半份清单。 */
  readonly maxDrafts: number;
}

export const DEFAULT_CATALOG_LIMITS: CatalogLimits = { maxDrafts: 200 };

/**
 * 去列一遍。**App 或插件提供**——SDK 不认识 git，也不自营索引。
 *
 * 它只回答「有什么」。**不许执行任何一项**。
 */
export type CatalogReader = (source: CatalogSource) => Promise<readonly CatalogDraft[]>;

export interface CatalogSource {
  readonly id: string;
  /** 从哪儿列。**分支名一律拒绝**，判断在登记那一刻。 */
  readonly at: SkillSource;
}

export interface CatalogListing {
  readonly sourceId: string;
  readonly drafts: readonly CatalogDraft[];
  /** 这一次列的时候有几项被上限挡在外面。**说出来**，不当只有这么多。 */
  readonly dropped: number;
}

export interface PluginCatalog {
  /**
   * 登记一个来源。**分支名在这一刻就被拒**，不是等到列的时候。
   *
   * 登记本身**不去列**：不然「加一个来源」就顺手上了一次网。
   */
  register(source: CatalogSource): void;
  sources(): readonly CatalogSource[];
  /**
   * 列一遍。**这是唯一会去问来源的动作。**
   *
   * 每一项都带确定的提交号，而且**不可执行、不占权限**。
   */
  refresh(input: {
    readonly sourceId: string;
    readonly limits?: CatalogLimits;
    readonly cancelled?: () => boolean;
  }): Promise<CatalogListing>;
  /** 上一次列出来的东西。**没列过就是空的**，不会替人偷偷列一次。 */
  lastListing(sourceId: string): CatalogListing | undefined;
}

export function createPluginCatalog(read: CatalogReader): PluginCatalog {
  const sources = new Map<string, CatalogSource>();
  const listings = new Map<string, CatalogListing>();

  return {
    register(source): void {
      if (source.id.length === 0) {
        throw createPrologueError("PLUGIN_CATALOG_INVALID", "A catalog source needs an id.");
      }
      if (sources.has(source.id)) {
        throw createPrologueError(
          "PLUGIN_CATALOG_INVALID",
          `A catalog source called "${source.id}" is already registered.`,
        );
      }
      try {
        /*
         * **分支名一律拒绝，而且在登记这一刻就拒。**
         *
         * 等到列的时候再拒的话，这个来源会先在界面上作为一个正常来源
         * 待着——人以为它只是还没刷新过。规则借的是 Skill 那一册那条。
         */
        assertPinnedSource(source.at);
      } catch (error) {
        throw createPrologueError(
          "PLUGIN_CATALOG_INVALID",
          `That catalog source is not pinned: ${(error as { safeMessage?: string } | undefined)?.safeMessage ?? ""}`,
        );
      }
      sources.set(source.id, source);
    },

    sources(): readonly CatalogSource[] {
      return Object.freeze([...sources.values()]);
    },

    async refresh({ sourceId, limits, cancelled }): Promise<CatalogListing> {
      const source = sources.get(sourceId);
      if (source === undefined) {
        throw createPrologueError("PLUGIN_CATALOG_INVALID", `No catalog source called "${sourceId}".`);
      }
      if (cancelled?.() === true) {
        // 开始之前就取消：**一次都不问来源。**
        throw createPrologueError("CANCELLED", "That refresh was cancelled before the source was read.");
      }
      const bounds = limits ?? DEFAULT_CATALOG_LIMITS;
      const all = await read(source);
      if (cancelled?.() === true) {
        /*
         * 列完了才取消。
         *
         * **不落这一份。** 读完之后取消的话，那份清单其实是完整的——
         * 但人点了取消，交出去等于当没看见。
         */
        throw createPrologueError("CANCELLED", "That refresh was cancelled; no drafts were kept.");
      }
      for (const draft of all) {
        if (draft.name.length === 0) {
          throw createPrologueError("PLUGIN_CATALOG_INVALID", "A draft in that listing has no name.");
        }
        try {
          /*
           * **每一项也要带确定的提交号。**
           *
           * 来源钉死了不等于里面每一项都钉死了：一个内部索引完全可能
           * 把某一项写成 `main`。
           */
          assertPinnedSource(draft.at);
        } catch (error) {
          throw createPrologueError(
            "PLUGIN_CATALOG_INVALID",
            `The draft "${draft.name}" is not pinned: ${
              (error as { safeMessage?: string } | undefined)?.safeMessage ?? ""
            }`,
          );
        }
      }
      const listing: CatalogListing = {
        sourceId,
        drafts: Object.freeze(all.slice(0, bounds.maxDrafts)),
        // **说出来**，不当这个来源只有这么几项。
        dropped: Math.max(0, all.length - bounds.maxDrafts),
      };
      listings.set(sourceId, listing);
      return listing;
    },

    lastListing(sourceId): CatalogListing | undefined {
      return listings.get(sourceId);
    },
  };
}
