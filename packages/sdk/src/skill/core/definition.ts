import {
  createPrologueError,
  fingerprintText,
  mintRef,
  versionedKey,
  type ExactRef,
} from "../../kernel/core/index.js";
import type { JsonSchema } from "../../model/core/index.js";
import { assertRecipeShape, type Recipe } from "./recipe.js";
import { MAX_SKILL_BODY_CHARS } from "./invoke.js";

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
   * 一句说明。**目录里给人看的那一行，不是正文。**
   *
   * 自动选用与 `find-skills` 只读元数据，正文要 `read-skill`／`invoke-skill` 才读。
   */
  readonly description?: string;
  /**
   * 什么时候该选它。每条一句；命中的那几条就是选择理由的一部分。
   *
   * **可解释**：理由要说得出来是哪一条命中的，不能只说「相关度高」。
   */
  readonly whenToUse?: readonly string[];
  /** 什么时候不该选它。命中一条就不自动选——理由同样写出来。 */
  readonly whenNotToUse?: readonly string[];
  /**
   * 适用条件：任务文字里出现、或本轮工具面里有的标签。
   *
   * 这是可机读的一层；`whenToUse` 是给人看的一句话，两者可以都给。
   */
  readonly appliesTo?: readonly string[];
  /**
   * 参考与脚本。**按需读取**，不跟着目录或正文整包进上下文。
   *
   * 路径相对这一份 Skill 自己的根：不以 `/` 开头、不含 `..`，否则登记
   * 就被拒。读的时候按精确引用（`id@version`）取，不跨版本。
   */
  readonly resources?: readonly SkillResource[];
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

/** 一份参考或脚本。`path` 是这一份 Skill 自己根下的相对路径。 */
export interface SkillResource {
  readonly path: string;
  readonly kind: "reference" | "script";
  readonly text: string;
}

/** 一条目录项：**只有元数据，没有正文**。`find-skills` 交的就是这个。 */
export interface SkillFound {
  readonly id: string;
  readonly version: number;
  readonly label: string;
  readonly description?: string;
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

/** 读出来的一段。**带精确版本**：不跨版本读。 */
export interface SkillReadResult {
  readonly ref: ExactRef<"skill">;
  readonly id: string;
  readonly version: number;
  readonly part: SkillPart;
  readonly text: string;
}

export interface SkillCatalogEntry {
  readonly ref: ExactRef<"skill">;
  readonly id: string;
  readonly version: number;
  readonly label: string;
  readonly shape: SkillShape;
  readonly humanInvocable: boolean;
  readonly autoSelectable: boolean;
  /** 元数据，不是正文：`find-skills` 与选择器只交这些。 */
  readonly description?: string;
  readonly whenToUse?: readonly string[];
  readonly whenNotToUse?: readonly string[];
  readonly appliesTo?: readonly string[];
  /** 它想用的工具。**⊆ 父亲 ∩ Host ∩ 策略**，列出来不等于给得出。 */
  readonly tools: readonly string[];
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
  /**
   * 首批自动选用的选择器：**只选 ≤ maxSelected 份，而且说得出理由**。
   *
   * 它是**纯函数**：只看目录元数据、任务文字和标签，不调模型、不读正文、
   * 不产生副作用。选出来的那几份再经 `agent.skillNames` 进这一跑；没选中
   * 的也给出「为什么没选」，否则界面上的「为什么没选它」无从回答。
   */
  router(input: SkillRouterInput): SkillRouterResult;
  /**
   * 读一段：正文，或某一份参考/脚本。
   *
   * **按精确引用读，不跨版本**；路径逃逸、缺失的那一份、没有正文的
   * Skill 都在这里拒。
   */
  read(input: { readonly ref: ExactRef<"skill">; readonly part: SkillPart }): SkillReadResult;
}

export interface SkillRouterInput {
  /** 这一次要做的事（人或 App 给的任务文字）。 */
  readonly task: string;
  /** 本轮能交的能力，和 `catalog` 同一套。 */
  readonly capabilities: readonly string[];
  /** 最多选几份。缺省 3，最多 8。 */
  readonly maxSelected?: number;
  /** 本轮工具面，按名字参与标签命中。 */
  readonly tools?: readonly string[];
}

export interface SkillSelection {
  readonly ref: ExactRef<"skill">;
  readonly id: string;
  readonly version: number;
  readonly label: string;
  /** 命中的条件原文，按命中顺序。 */
  readonly matched: readonly string[];
  /** 一句理由，直接给模型和人看，不含正文。 */
  readonly reason: string;
}

export interface SkillRouterResult {
  readonly maxSelected: number;
  readonly selected: readonly SkillSelection[];
  /** 看过的每一份为什么没选。 */
  readonly passedOver: readonly { readonly id: string; readonly version: number; readonly reason: string }[];
  /** 目录指纹：同一批可选、同样顺序给同一个值。 */
  readonly fingerprint: string;
}

/** 选择器最多选几份，以及不点名时的默认。**有界**：短名单不该长成第二个目录。 */
export const MAX_SELECTED = 8;
export const DEFAULT_MAX_SELECTED = 3;

/**
 * 一个 `appliesTo` 标签命不命中。
 *
 * ASCII 标签按整词比，避免 "api" 命中 "capital"；非 ASCII（中文等）按
 * 包含比——那些语言没有空格分词。工具名整名比。
 */
function tagMatches(tag: string, taskText: string, tools: ReadonlySet<string>): boolean {
  const lowered = tag.toLowerCase();
  if (tools.has(lowered)) return true;
  if (/^[\x20-\x7e]+$/.test(lowered)) {
    return new RegExp(`(^|[^a-z0-9_-])${lowered.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9_-]|$)`).test(taskText);
  }
  return taskText.includes(lowered);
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
    ...(manifest.description === undefined ? {} : { description: manifest.description }),
    ...(manifest.whenToUse === undefined ? {} : { whenToUse: [...manifest.whenToUse] }),
    ...(manifest.whenNotToUse === undefined ? {} : { whenNotToUse: [...manifest.whenNotToUse] }),
    ...(manifest.appliesTo === undefined ? {} : { appliesTo: [...manifest.appliesTo] }),
    ...(manifest.resources === undefined
      ? {}
      : { resources: manifest.resources.map((one) => ({ path: one.path, kind: one.kind, text: one.text })) }),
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


/**
 * 选择器：**纯函数、有界、说得清理由**。
 *
 * 只看目录元数据、任务文字和工具面，不调模型、不读正文、不产生副作用。
 * 命中了哪几条就是理由；没选的也说得出为什么（`passedOver`）。
 */
function routeSkills(entries: readonly SkillCatalogEntry[], fingerprint: string, input: SkillRouterInput): SkillRouterResult {
  const wanted = input.maxSelected;
  const maxSelected = typeof wanted === "number" && Number.isInteger(wanted)
    ? Math.min(MAX_SELECTED, Math.max(1, wanted))
    : DEFAULT_MAX_SELECTED;
  const taskText = input.task.toLowerCase();
  const tools = new Set((input.tools ?? []).map((one) => one.toLowerCase()));
  const scored: { entry: SkillCatalogEntry; matched: string[] }[] = [];
  const passedOver: { id: string; version: number; reason: string }[] = [];
  for (const entry of entries) {
    const refused = (entry.whenNotToUse ?? []).filter((phrase) => phrase.trim().length > 1).find((phrase) => taskText.includes(phrase.toLowerCase()));
    if (refused !== undefined) {
      passedOver.push({ id: entry.id, version: entry.version, reason: `whenNotToUse matched: "${refused}"` });
      continue;
    }
    const matched = matchedConditions(entry, taskText, tools);
    if (matched.length === 0) {
      passedOver.push({ id: entry.id, version: entry.version, reason: noConditionReason(entry) });
      continue;
    }
    scored.push({ entry, matched });
  }
  // 命中多的先选；同分按精确引用排，顺序确定，同一个输入永远同一个结果。
  scored.sort((a, b) => b.matched.length - a.matched.length || (a.entry.ref.id < b.entry.ref.id ? -1 : a.entry.ref.id > b.entry.ref.id ? 1 : 0));
  const selected: SkillSelection[] = [];
  for (const one of scored) {
    if (selected.length >= maxSelected) {
      passedOver.push({ id: one.entry.id, version: one.entry.version, reason: `over the cap of ${maxSelected}; ${one.matched.length} condition(s) matched` });
      continue;
    }
    selected.push({ ref: one.entry.ref, id: one.entry.id, version: one.entry.version, label: one.entry.label, matched: [...one.matched], reason: one.matched.join("; ") });
  }
  return { maxSelected, selected, passedOver, fingerprint };
}

function matchedConditions(entry: SkillCatalogEntry, taskText: string, tools: ReadonlySet<string>): string[] {
  const matched: string[] = [];
  for (const phrase of entry.whenToUse ?? []) {
    if (phrase.length > 1 && taskText.includes(phrase.toLowerCase())) matched.push(`whenToUse: ${phrase}`);
  }
  for (const tag of entry.appliesTo ?? []) {
    if (tagMatches(tag, taskText, tools)) matched.push(`appliesTo: ${tag}`);
  }
  return matched;
}

function noConditionReason(entry: SkillCatalogEntry): string {
  const conditions = [...(entry.whenToUse ?? []).map((one) => `whenToUse "${one}"`), ...(entry.appliesTo ?? []).map((one) => `appliesTo "${one}"`)];
  return conditions.length === 0
    ? "declares no whenToUse or appliesTo, so it is never auto-selected"
    : `no condition matched (${conditions.join(", ")})`;
}

/** 按精确引用与精确路径读一段：不在这个版本里的路径就是没有，不做路径拼接。 */
function readSkillPart(ref: ExactRef<"skill">, skill: Skill | undefined, part: SkillPart): SkillReadResult {
  if (skill === undefined) {
    throw createPrologueError("SKILL_NOT_FOUND", `Skill "${ref.id}" is not registered at that exact version.`);
  }
  const manifest = skill.manifest;
  if (part.kind === "body") {
    if (manifest.body === undefined || manifest.body.trim().length === 0) {
      throw createPrologueError("SKILL_BODY_MISSING", `Skill "${manifest.id}@${manifest.version}" has no body to read.`);
    }
    if (manifest.body.length > MAX_SKILL_BODY_CHARS) {
      throw createPrologueError("SKILL_MANIFEST_INVALID", `Skill "${manifest.id}@${manifest.version}" has a body above ${MAX_SKILL_BODY_CHARS} characters; it is not readable through find/read.`);
    }
    return { ref: skill.ref, id: manifest.id, version: manifest.version, part, text: manifest.body };
  }
  const found = (manifest.resources ?? []).find((one) => one.path === part.path);
  if (found === undefined) {
    throw createPrologueError("SKILL_RESOURCE_NOT_FOUND", `Skill "${manifest.id}@${manifest.version}" has no resource "${part.path}".`);
  }
  return { ref: skill.ref, id: manifest.id, version: manifest.version, part, text: found.text };
}

/**
 * 登记时查：版本、配方形状与**有界的元数据**。
 *
 * 元数据是给目录和选择器看的，所以它得小；正文不在这儿管——`body` 本来就按
 * `MAX_SKILL_BODY_CHARS` 限。
 */
function assertSkillManifest(manifest: SkillManifest): void {
  if (!Number.isInteger(manifest.version) || manifest.version < 1) {
    throw createPrologueError("SKILL_VERSION_REQUIRED", "A skill version must be a positive integer.");
  }
  const boundedOne = (value: unknown, what: string, max: number): void => {
    if (value !== undefined && (typeof value !== "string" || value.length < 1 || value.length > max)) {
      throw createPrologueError("SKILL_MANIFEST_INVALID", `${what} must be a non-empty string of at most ${max} characters.`);
    }
  };
  const boundedList = (value: unknown, what: string, maxItems: number, max: number): void => {
    if (value === undefined) return;
    if (!Array.isArray(value) || value.length > maxItems || value.some((one) => typeof one !== "string" || (one as string).length < 1 || (one as string).length > max)) {
      throw createPrologueError("SKILL_MANIFEST_INVALID", `${what} must be at most ${maxItems} non-empty strings of at most ${max} characters.`);
    }
  };
  boundedOne(manifest.description, "description", 2_000);
  boundedList(manifest.whenToUse, "whenToUse", 16, 500);
  boundedList(manifest.whenNotToUse, "whenNotToUse", 16, 500);
  boundedList(manifest.appliesTo, "appliesTo", 32, 64);
  if (manifest.resources !== undefined) {
    if (!Array.isArray(manifest.resources) || manifest.resources.length > 64) {
      throw createPrologueError("SKILL_MANIFEST_INVALID", "resources must be at most 64 entries.");
    }
    const seen = new Set<string>();
    for (const resource of manifest.resources) {
      if (typeof resource !== "object" || resource === null) {
        throw createPrologueError("SKILL_MANIFEST_INVALID", "Every resource must be an object with a path, kind and text.");
      }
      const path = resource.path;
      // 路径只能在这一份 Skill 自己的根里：绝对路径与 `..` 都是逃逸。
      if (typeof path !== "string" || path.length < 1 || path.length > 512 || path.startsWith("/") ||
        path.split("/").some((piece) => piece === ".." || piece === "." || piece.length === 0)) {
        throw createPrologueError("SKILL_RESOURCE_PATH_INVALID", `Resource path "${String(path)}" of skill "${manifest.id}" must be relative to the skill and contain no "." or ".." segments.`);
      }
      if (resource.kind !== "reference" && resource.kind !== "script") {
        throw createPrologueError("SKILL_MANIFEST_INVALID", `Resource "${path}" must be a reference or a script.`);
      }
      if (typeof resource.text !== "string" || resource.text.length > 200_000) {
        throw createPrologueError("SKILL_MANIFEST_INVALID", `Resource "${path}" must carry text of at most 200000 characters.`);
      }
      if (seen.has(path)) {
        throw createPrologueError("SKILL_MANIFEST_INVALID", `Resource "${path}" is listed twice.`);
      }
      seen.add(path);
    }
  }
  if (manifest.recipe !== undefined) {
    // 配方**登记时就查**形状（非空、有界、步骤不重名）；「这一跑给不给这几件工具」归 recipe 那一册。
    if (manifest.shape !== "bounded") {
      throw createPrologueError("RECIPE_INVALID", `Skill "${manifest.id}" declares a recipe but its shape is "${manifest.shape}"; only a bounded skill runs fixed steps.`);
    }
    assertRecipeShape(manifest.recipe);
  }
}

export function createSkillRegistry(): SkillRegistry {
  const byKey = new Map<string, Skill>();

  const shapeOf = (manifest: SkillManifest): Skill => ({
    ref: mintRef("skill", versionedKey(manifest.id, manifest.version)),
    manifest,
  });

  const validate = (manifest: SkillManifest): void => assertSkillManifest(manifest);

  return {
    register(manifest): Skill {
      validate(manifest);
      const key = versionedKey(manifest.id, manifest.version);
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
      const key = versionedKey(manifest.id, manifest.version);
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
          tools: [...manifest.tools],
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

    router(input): SkillRouterResult {
      const { entries, fingerprint } = this.catalog({ capabilities: input.capabilities, forAutoSelection: true });
      return routeSkills(entries, fingerprint, input);
    },

    read(input): SkillReadResult {
      return readSkillPart(input.ref, byKey.get(input.ref.id), input.part);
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
