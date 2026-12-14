import {
  createPrologueError,
  fingerprintText,
  mintRef,
  type ExactRef,
} from "../../kernel/core/index.js";
import type { JsonSchema } from "../../model/core/index.js";
import { assertRecipeShape, type Recipe } from "./recipe.js";

/**
 * 有限 Skill 还是完整包。**不用手写，从清单推出来**（`shapeOf`）：带
 * `recipe` 的是 `bounded`（按钉死的步骤跑完就完），不带的是
 * `full-package`（正文展开）。
 */
export type SkillShape = "bounded" | "full-package";

/** 由清单推出形状：有配方就是有限步骤。 */
function shapeOf(manifest: Pick<SkillManifest, "recipe">): SkillShape {
  return manifest.recipe === undefined ? "full-package" : "bounded";
}

/**
 * 一份 Skill 的定义。
 *
 * **只有最新版。** 身份就是 `id`，没有版本号；同一个 `id` 再登记一次就
 * 原地覆盖，保存即生效。防乱改归消费 App 权限层的「谁能修改」，不归这里。
 * 进行中的 Run 握的是开跑那一刻的快照（`SkillRegistry.snapshot()`），
 * 之后的覆盖只影响下一次 Run。
 */
export interface SkillManifest {
  readonly id: string;
  readonly label: string;
  /**
   * 这个 Skill 想用的工具名单。
   * 调用时和这一跑真正开着的工具**求交**：这一跑没有的就不给，不报错。
   */
  readonly tools: readonly string[];
  /**
   * 有限配方：一份**钉死的步骤清单**。
   *
   * 带了它的 Skill 就是有限 Skill，跑起来走配方那一条路——按步骤跑完
   * 就完了，**不展开进会话,也不派子 Agent**。
   */
  readonly recipe?: Recipe;
  /** 需要哪类密钥。**只声明类别，值由 Host 在派出后注入。** */
  readonly needsCredentials?: readonly string[];
  /** 只有具备这些能力时才出现在目录里。 */
  readonly requiresCapabilities?: readonly string[];
  /** 人可以点名调用。 */
  readonly humanInvocable?: boolean;
  /**
   * 一句说明。**目录里给人看的那一行，不是正文。**
   *
   * 自动选用与 `find-skills` 只读元数据，正文要 `read-skill`／`invoke-skill` 才读。
   */
  readonly description?: string;
  readonly summary?: string;
  readonly argumentHint?: string;
  readonly nativeOnlyReason?: string;
  readonly connectorCategories?: readonly string[];
  /** 适用与排除条件供人和模型按原文判断。 */
  readonly whenToUse?: readonly string[];
  readonly whenNotToUse?: readonly string[];
  /** 应用声明的适用标签。 */
  readonly appliesTo?: readonly string[];
  /**
   * 参考与脚本。**按需读取**，不跟着目录或正文整包进上下文。
   *
   * 路径相对这一份 Skill 自己的根：不以 `/` 开头、不含 `..`，否则登记
   * 就被拒。
   */
  readonly resources?: readonly SkillResource[];
  /**
   * 正文：这个 Skill 到底让人干什么。
   *
   * **它才是 Skill 本身**，清单其余部分都是围着它的元数据。执行时
   * 参数占位按参数填进去（见 `invoke`）。
   *
   * 不给就是没有正文——那样的 Skill **调不动**，`invoke` 会当场失败。
   * 登记时不拦，是因为一份还没写正文的清单也该能先占住 id。
   */
  readonly body?: string;
  /**
   * 参数形状。给了就先校验参数再填；不给也能带参数，原样填进正文。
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

/** 一份参考或脚本。`path` 是这一份 Skill 自己根下的相对路径。 */
export interface SkillResource {
  readonly path: string;
  /** 自由标签（如 `reference`、`script`），只给人看，不改变读法。 */
  readonly kind?: string;
  readonly text: string;
}

/** 一条目录项：**只有元数据，没有正文**。`find-skills` 交的就是这个。 */
export interface SkillFound {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly summary?: string;
  readonly argumentHint?: string;
  readonly nativeOnlyReason?: string;
  readonly connectorCategories?: readonly string[];
  readonly whenToUse?: readonly string[];
  readonly whenNotToUse?: readonly string[];
  readonly appliesTo?: readonly string[];
  /** 它想用的工具。列出来不等于给得出。 */
  readonly tools: readonly string[];
  /** 为什么列它：命中了哪几条，或「没有查询词，全部列出」。 */
  readonly reason: string;
}

/** 读哪一段：正文，或某一份参考/脚本。 */
export type SkillPart = { readonly kind: "body" } | { readonly kind: "resource"; readonly path: string };

/** 读出来的一段。 */
export interface SkillReadResult {
  readonly ref: ExactRef<"skill">;
  readonly id: string;
  readonly part: SkillPart;
  readonly text: string;
}

export interface SkillCatalogEntry {
  readonly requiresCapabilities?: readonly string[];
  /** Declared prerequisites only. No body, resources, or credential values. */
  readonly fromRoot?: ExactRef<"authorized-root">;
  readonly needsCredentials?: readonly string[];
  readonly parameters?: JsonSchema;
  readonly ref: ExactRef<"skill">;
  readonly id: string;
  readonly label: string;
  /** 由清单推出（`shapeOf`）。 */
  readonly shape: SkillShape;
  readonly humanInvocable: boolean;
  /** 元数据，不是正文：`find-skills` 与目录只交这些。 */
  readonly description?: string;
  readonly summary?: string;
  readonly argumentHint?: string;
  readonly nativeOnlyReason?: string;
  readonly connectorCategories?: readonly string[];
  readonly whenToUse?: readonly string[];
  readonly whenNotToUse?: readonly string[];
  readonly appliesTo?: readonly string[];
  /** 它想用的工具。调用时和这一跑开着的工具求交，列出来不等于给得出。 */
  readonly tools: readonly string[];
}

export interface SkillRegistry {
  /** 登记。**同一个 `id` 再登记就原地覆盖**：只留最新版，保存即生效。 */
  register(manifest: SkillManifest): Skill;
  /** 覆盖一份已登记的。没登记过就是 `SKILL_NOT_FOUND`（防手误另建一份）。 */
  update(manifest: SkillManifest): Skill;
  unregister(ref: ExactRef<"skill">): void;
  /** 按 `id` 取当前那一份。 */
  resolve(ref: ExactRef<"skill">): Skill;
  /**
   * 本轮目录。
   *
   * 缺能力的不出现；其余已登记的全部可发现、可读、可调。
   * **能力变了目录指纹就变**——那样调用方能看出「可选的东西不一样了」。
   */
  catalog(input: {
    readonly capabilities: readonly string[];
    /** Ask only for these frozen declarations. Empty means none. */
    readonly ids?: readonly string[];
  }): { readonly entries: readonly SkillCatalogEntry[]; readonly fingerprint: string };
  /**
   * 这一刻所有已登记定义的隔离副本，含嵌套的参数 / 配方 / 工具名单。
   *
   * 之后的登记、覆盖、注销和对原对象的修改都碰不到这份。进行中的
   * Run 握的是派出时这一份，不是活的登记表。
   */
  snapshot(ids?: readonly string[]): SkillRegistry;
  /**
   * 读一段：正文，或某一份参考/脚本。
   *
   * 缺失的那一份、没有正文的 Skill 在这里拒。
   */
  read(input: { readonly ref: ExactRef<"skill">; readonly part: SkillPart }): SkillReadResult;
}

/** 目录指纹。同一批可见项、同样顺序，给同样的指纹。 */
function fingerprintOf(entries: readonly SkillCatalogEntry[]): string {
  return fingerprintText(
    entries.map((entry) => `${entry.id}:${entry.shape}`).join("|"),
  );
}

/** 按精确路径读一段：清单里没有的路径就是没有，不做路径拼接。 */
function readSkillPart(ref: ExactRef<"skill">, skill: Skill | undefined, part: SkillPart): SkillReadResult {
  if (skill === undefined) {
    throw createPrologueError("SKILL_NOT_FOUND", `Skill "${ref.id}" is not registered.`);
  }
  const manifest = skill.manifest;
  if (part.kind === "body") {
    if (manifest.body === undefined || manifest.body.trim().length === 0) {
      throw createPrologueError("SKILL_BODY_MISSING", `Skill "${manifest.id}" has no body to read.`);
    }
    return { ref: skill.ref, id: manifest.id, part, text: manifest.body };
  }
  const found = (manifest.resources ?? []).find((one) => one.path === part.path);
  if (found === undefined) {
    throw createPrologueError("SKILL_RESOURCE_NOT_FOUND", `Skill "${manifest.id}" has no resource "${part.path}".`);
  }
  return { ref: skill.ref, id: manifest.id, part, text: found.text };
}

/** Disk installation additionally checks protected directories. */
export function isRelativeSkillPath(path: unknown): path is string {
  return typeof path === "string" && path.trim().length > 0 && !path.includes("\0") &&
    !path.includes("\\") && path[1] !== ":" &&
    path.split("/").every(part => part && part !== "." && part !== "..");
}

function assertSkillManifest(manifest: SkillManifest): void {
  if (!Array.isArray(manifest.tools) || manifest.tools.some(tool => typeof tool !== "string" || !tool.trim())
    || (manifest.humanInvocable !== undefined && typeof manifest.humanInvocable !== "boolean")) {
    throw createPrologueError("SKILL_MANIFEST_INVALID", "A Skill needs a list of tool names and a boolean invocation flag when provided.");
  }
  for (const value of [manifest.description, manifest.summary, manifest.argumentHint, manifest.nativeOnlyReason]) {
    if (value !== undefined && (typeof value !== "string" || !value.trim())) {
      throw createPrologueError("SKILL_MANIFEST_INVALID", "Skill hints must be non-empty strings.");
    }
  }
  for (const field of ["whenToUse", "whenNotToUse", "appliesTo", "connectorCategories", "requiresCapabilities"] as const) {
    const list = manifest[field];
    if (list !== undefined && (!Array.isArray(list) || list.some(one => typeof one !== "string" || !one.trim()))) {
      throw createPrologueError("SKILL_MANIFEST_INVALID", `${field} must be a list of nonempty strings.`);
    }
  }
  if (manifest.resources !== undefined) {
    if (!Array.isArray(manifest.resources)) {
      throw createPrologueError("SKILL_MANIFEST_INVALID", "resources must be a list.");
    }
    const seen = new Set<string>();
    for (const resource of manifest.resources) {
      if (typeof resource !== "object" || resource === null) {
        throw createPrologueError("SKILL_MANIFEST_INVALID", "Every resource must be an object with a path and text.");
      }
      const path = resource.path;
      // 路径只能在这一份 Skill 自己的根里：绝对路径与 `..` 都是逃逸。
      if (!isRelativeSkillPath(path)) {
        throw createPrologueError("SKILL_RESOURCE_PATH_INVALID", "A resource path must be relative to the Skill and contain no empty or dot segments.");
      }
      if (typeof resource.text !== "string") {
        throw createPrologueError("SKILL_MANIFEST_INVALID", "A Skill resource must carry text.");
      }
      if (seen.has(path)) {
        throw createPrologueError("SKILL_MANIFEST_INVALID", "A Skill resource path is listed twice.");
      }
      seen.add(path);
    }
  }
  if (manifest.recipe !== undefined) {
    // 配方**登记时就查**形状（非空、有界、步骤不重名）；「这一跑给不给这几件工具」归 recipe 那一册。
    assertRecipeShape(manifest.recipe);
  }
}

export function createSkillRegistry(): SkillRegistry {
  return registryWith(new Map());
}

// Each write replaces an entry. Only a frozen ref escapes the private map directly.
// A snapshot can therefore share registrations without sharing the mutable directory.
function registryWith(byId: Map<string, Skill>): SkillRegistry {

  const store = (manifest: SkillManifest): Skill => {
    assertSkillManifest(manifest);
    const copy = structuredClone(manifest);
    const skill: Skill = { ref: Object.freeze(mintRef("skill", copy.id)), manifest: copy };
    byId.set(copy.id, skill);
    return structuredClone(skill);
  };

  return {
    register(manifest): Skill {
      // 只留最新版：同一个 id 再登记就是原地覆盖。
      return store(manifest);
    },

    update(manifest): Skill {
      if (!byId.has(manifest.id)) {
        throw createPrologueError("SKILL_NOT_FOUND", `Skill "${manifest.id}" is not registered.`);
      }
      return store(manifest);
    },

    unregister(ref): void {
      // 注销只影响之后的解析。**进行中的 Run 不换**——它握着的是
      // 派出时冻住的那一份，那份不在这张表里。
      byId.delete(ref.id);
    },

    resolve(ref): Skill {
      const held = byId.get(ref.id);
      if (held === undefined) {
        throw createPrologueError("SKILL_NOT_FOUND", `Skill "${ref.id}" is not registered.`);
      }
      return structuredClone(held);
    },

    catalog(input): { entries: readonly SkillCatalogEntry[]; fingerprint: string } {
      const have = new Set(input.capabilities);
      const entries: SkillCatalogEntry[] = [];
      const candidates = input.ids === undefined ? byId.values() : Array.from(new Set(input.ids), id => byId.get(id));
      for (const skill of candidates) {
        if (!skill) continue;
        const manifest = skill.manifest;
        // 缺能力的**不进本轮目录**。列出来再说「用不了」等于让模型
        // 反复去试一件做不到的事。
        const needed = manifest.requiresCapabilities ?? [];
        if (needed.some((capability) => !have.has(capability))) {
          continue;
        }
        entries.push({
          ref: skill.ref,
          id: manifest.id,
          label: manifest.label,
          ...(needed.length && { requiresCapabilities: [...needed] }),
          ...(manifest.fromRoot && { fromRoot: { ...manifest.fromRoot } }),
          ...(manifest.needsCredentials && { needsCredentials: [...manifest.needsCredentials] }),
          ...(manifest.parameters && { parameters: structuredClone(manifest.parameters) }),
          shape: shapeOf(manifest),
          humanInvocable: manifest.humanInvocable !== false,
          tools: [...manifest.tools],
          ...(manifest.summary === undefined ? {} : { summary: manifest.summary }),
          ...(manifest.argumentHint === undefined ? {} : { argumentHint: manifest.argumentHint }),
          ...(manifest.nativeOnlyReason === undefined ? {} : { nativeOnlyReason: manifest.nativeOnlyReason }),
          ...(manifest.connectorCategories === undefined ? {} : { connectorCategories: [...manifest.connectorCategories] }),
          ...(manifest.description === undefined ? {} : { description: manifest.description }),
          ...(manifest.whenToUse === undefined ? {} : { whenToUse: [...manifest.whenToUse] }),
          ...(manifest.whenNotToUse === undefined ? {} : { whenNotToUse: [...manifest.whenNotToUse] }),
          ...(manifest.appliesTo === undefined ? {} : { appliesTo: [...manifest.appliesTo] }),
        });
      }
      // 顺序确定，否则指纹会无故变化。
      entries.sort((a, b) => (a.ref.id < b.ref.id ? -1 : a.ref.id > b.ref.id ? 1 : 0));
      return { entries, fingerprint: fingerprintOf(entries) };
    },

    read(input): SkillReadResult {
      return readSkillPart(input.ref, byId.get(input.ref.id), input.part);
    },

    snapshot(ids?: readonly string[]): SkillRegistry {
      if (ids === undefined) return registryWith(new Map(byId));
      const visible = new Map<string, Skill>();
      for (const id of ids) {
        const skill = byId.get(id);
        if (skill) visible.set(id, skill);
      }
      return registryWith(visible);
    },
  };
}
