import {
  createPrologueError,
  fingerprintText,
  mintRef,
  type ExactRef,
} from "../../kernel/core/index.js";
import type { JsonSchema } from "../../model/core/index.js";
import { assertRecipeShape, type Recipe } from "./recipe.js";

/**
 * 有限 Skill 还是完整包。
 *
 * **登记时就要能看出来。** 一个「有限 Skill」和一个「开放 Agent 包」
 * 拿到的权限不是一回事，混在一张表里，点名的人分不清自己批的是哪种。
 */
export type SkillShape = "bounded" | "full-package";

export interface SkillManifest {
  readonly id: string;
  /** 精确版本。**禁止「同名最新」。** */
  readonly version: number;
  readonly label: string;
  readonly shape: SkillShape;
  /**
   * 这个 Skill 想用的工具名单。
   * **⊆ 父亲 ∩ Host ∩ 策略**——清单里写了也不等于给得出。
   */
  readonly tools: readonly string[];
  /**
   * 有限配方：一份**钉死的步骤清单**。
   *
   * 只有 `shape: "bounded"` 能带它。带了它的 Skill 跑起来走配方那一
   * 条路——按步骤跑完就完了，**不展开进会话,也不派子 Agent**。
   * 不带它的 `bounded` 仍然是「正文展开一次」的那种。
   */
  readonly recipe?: Recipe;
  /** 需要哪类密钥。**只声明类别，值由 Host 在派出后注入。** */
  readonly needsCredentials?: readonly string[];
  /** 只有具备这些能力时才出现在目录里。 */
  readonly requiresCapabilities?: readonly string[];
  /** 人可以点名调用。 */
  readonly humanInvocable?: boolean;
  /** 允许模型自动选用。**默认关**——不自动乱调全部 Skill。 */
  readonly autoSelectable?: boolean;
  /**
   * 正文：这个 Skill 到底让人干什么。
   *
   * **它才是 Skill 本身**，清单其余部分都是围着它的元数据。执行时
   * 参数占位按已校验的参数填进去（见 `invoke`）。
   *
   * 不给就是没有正文——那样的 Skill **调不动**，`invoke` 会当场失败。
   * 登记时不拦，是因为一份还没写正文的清单也该能先占住 id 和版本。
   */
  readonly body?: string;
  /**
   * 参数形状。
   *
   * **不给就是不收参数**：给了参数却没有 schema，「已校验」就无从谈起，
   * 而正文里填进去的东西没人核过。
   */
  readonly parameters?: JsonSchema;
  /**
   * 这一份是从**哪个授权根**里发现来的。
   *
   * 给了就意味着「它是那个仓库自带的」——调用之前要问一句那个根信不
   * 信得过。不给是 App 自己写死的 Skill：那不是仓库带来的东西，和信任
   * 门无关。
   *
   * 从网上克隆一个仓库，里面那份 `SKILL.md` 列得出来（发现只读），但
   * **没信任之前跑不起来**。
   */
  readonly fromRoot?: ExactRef<"authorized-root">;
}

export interface Skill {
  readonly ref: ExactRef<"skill">;
  readonly manifest: SkillManifest;
}

export interface SkillCatalogEntry {
  readonly ref: ExactRef<"skill">;
  readonly id: string;
  readonly version: number;
  readonly label: string;
  readonly shape: SkillShape;
  readonly humanInvocable: boolean;
  readonly autoSelectable: boolean;
}

export interface SkillRegistry {
  register(manifest: SkillManifest): Skill;
  update(manifest: SkillManifest): Skill;
  unregister(ref: ExactRef<"skill">): void;
  /** 按精确引用取。**没有「取最新」这个入口。** */
  resolve(ref: ExactRef<"skill">): Skill;
  /**
   * 本轮目录。
   *
   * 缺能力的不出现；`autoSelectable` 为假的不进自动选用集。
   * **能力变了目录指纹就变**——那样调用方能看出「可选的东西不一样了」。
   */
  catalog(input: {
    readonly capabilities: readonly string[];
    readonly forAutoSelection?: boolean;
  }): { readonly entries: readonly SkillCatalogEntry[]; readonly fingerprint: string };
  /**
   * 这一刻所有已登记定义的隔离副本，含嵌套的参数 / 配方 / 工具名单。
   *
   * 之后的登记、更新、注销和对原对象的修改都碰不到这份。进行中的
   * Run 握的是派出时这一份，不是活的登记表。
   */
  snapshot(): SkillRegistry;
}

function keyOf(id: string, version: number): string {
  return `${id}@${version}`;
}

/** 目录指纹。同一批可见项、同样顺序，给同样的指纹。 */
function fingerprintOf(entries: readonly SkillCatalogEntry[]): string {
  return fingerprintText(
    entries.map((entry) => `${entry.id}@${entry.version}:${entry.shape}`).join("|"),
  );
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * 嵌套可变字段单独拷开。原 manifest、返回对象、以及它们里面的
 * tools / recipe / parameters 被改掉之后，快照里仍是派出时那一份。
 */
function cloneManifest(manifest: SkillManifest): SkillManifest {
  return {
    id: manifest.id,
    version: manifest.version,
    label: manifest.label,
    shape: manifest.shape,
    tools: [...manifest.tools],
    ...(manifest.recipe === undefined
      ? {}
      : {
          recipe: {
            steps: manifest.recipe.steps.map((step) => ({
              id: step.id,
              tool: step.tool,
              args: cloneJson(step.args),
            })),
          },
        }),
    ...(manifest.needsCredentials === undefined
      ? {}
      : { needsCredentials: [...manifest.needsCredentials] }),
    ...(manifest.requiresCapabilities === undefined
      ? {}
      : { requiresCapabilities: [...manifest.requiresCapabilities] }),
    ...(manifest.humanInvocable === undefined ? {} : { humanInvocable: manifest.humanInvocable }),
    ...(manifest.autoSelectable === undefined ? {} : { autoSelectable: manifest.autoSelectable }),
    ...(manifest.body === undefined ? {} : { body: manifest.body }),
    ...(manifest.parameters === undefined ? {} : { parameters: cloneJson(manifest.parameters) }),
    ...(manifest.fromRoot === undefined
      ? {}
      : {
          fromRoot: {
            kind: manifest.fromRoot.kind,
            id: manifest.fromRoot.id,
            revision: manifest.fromRoot.revision,
          },
        }),
  };
}

export function createSkillRegistry(): SkillRegistry {
  const byKey = new Map<string, Skill>();

  const shapeOf = (manifest: SkillManifest): Skill => ({
    ref: mintRef("skill", keyOf(manifest.id, manifest.version)),
    manifest,
  });

  const validate = (manifest: SkillManifest): void => {
    if (!Number.isInteger(manifest.version) || manifest.version < 1) {
      throw createPrologueError("SKILL_VERSION_REQUIRED", "A skill version must be a positive integer.");
    }
    if (manifest.recipe !== undefined) {
      /*
       * 配方**登记时就查**，不等到跑起来。
       *
       * 一份点了不存在工具的配方，等到人点执行那一刻才失败，中间那段
       * 时间里它一直躺在目录里看起来是可用的。这里查的**只有形状**
       * （非空、有界、步骤不重名）；「这次 Run 给不给这几件工具」要等
       * 到那一次的名单冻住才存在，归 `recipe` 那一册。
       */
      if (manifest.shape !== "bounded") {
        throw createPrologueError(
          "RECIPE_INVALID",
          `Skill "${manifest.id}" declares a recipe but its shape is "${manifest.shape}"; only a bounded skill runs fixed steps.`,
        );
      }
      assertRecipeShape(manifest.recipe);
    }
  };

  return {
    register(manifest): Skill {
      validate(manifest);
      const key = keyOf(manifest.id, manifest.version);
      if (byKey.has(key)) {
        throw createPrologueError(
          "SKILL_VERSION_REQUIRED",
          `Skill "${manifest.id}" version ${manifest.version} already exists; publish a new version.`,
        );
      }
      const skill = shapeOf(manifest);
      byKey.set(key, skill);
      return skill;
    },

    update(manifest): Skill {
      validate(manifest);
      const key = keyOf(manifest.id, manifest.version);
      if (!byKey.has(key)) {
        throw createPrologueError("SKILL_NOT_FOUND", `Skill "${key}" is not registered.`);
      }
      const skill = shapeOf(manifest);
      byKey.set(key, skill);
      return skill;
    },

    unregister(ref): void {
      // 注销只影响之后的解析。**进行中的 Run 不换新版本**——它握着的是
      // 派出时冻住的那一份，那份不在这张表里。
      byKey.delete(ref.id);
    },

    resolve(ref): Skill {
      const held = byKey.get(ref.id);
      if (held === undefined) {
        throw createPrologueError(
          "SKILL_NOT_FOUND",
          `Skill "${ref.id}" is not registered at that exact version.`,
        );
      }
      return held;
    },

    catalog(input): { entries: readonly SkillCatalogEntry[]; fingerprint: string } {
      const have = new Set(input.capabilities);
      const entries: SkillCatalogEntry[] = [];
      for (const skill of byKey.values()) {
        const manifest = skill.manifest;
        // 缺能力的**不进本轮目录**。列出来再说「用不了」等于让模型
        // 反复去试一件做不到的事。
        const needed = manifest.requiresCapabilities ?? [];
        if (needed.some((capability) => !have.has(capability))) {
          continue;
        }
        const autoSelectable = manifest.autoSelectable === true;
        if (input.forAutoSelection === true && !autoSelectable) {
          continue;
        }
        entries.push({
          ref: skill.ref,
          id: manifest.id,
          version: manifest.version,
          label: manifest.label,
          shape: manifest.shape,
          humanInvocable: manifest.humanInvocable !== false,
          autoSelectable,
        });
      }
      // 顺序确定，否则指纹会无故变化。
      entries.sort((a, b) => (a.ref.id < b.ref.id ? -1 : a.ref.id > b.ref.id ? 1 : 0));
      return { entries, fingerprint: fingerprintOf(entries) };
    },

    snapshot(): SkillRegistry {
      const isolated = createSkillRegistry();
      for (const skill of byKey.values()) {
        isolated.register(cloneManifest(skill.manifest));
      }
      return isolated;
    },
  };
}
