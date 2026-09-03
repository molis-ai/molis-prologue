import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";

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
  /** 需要哪类密钥。**只声明类别，值由 Host 在派出后注入。** */
  readonly needsCredentials?: readonly string[];
  /** 只有具备这些能力时才出现在目录里。 */
  readonly requiresCapabilities?: readonly string[];
  /** 人可以点名调用。 */
  readonly humanInvocable?: boolean;
  /** 允许模型自动选用。**默认关**——不自动乱调全部 Skill。 */
  readonly autoSelectable?: boolean;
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
}

function keyOf(id: string, version: number): string {
  return `${id}@${version}`;
}

/** 目录指纹。同一批可见项、同样顺序，给同样的指纹。 */
function fingerprintOf(entries: readonly SkillCatalogEntry[]): string {
  const text = entries.map((entry) => `${entry.id}@${entry.version}:${entry.shape}`).join("|");
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at += 1) {
    hash ^= text.charCodeAt(at);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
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
  };
}
