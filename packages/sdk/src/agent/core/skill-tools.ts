/**
 * 两件只读 Skill 工具的执行口：只按元数据找、按 `id` 读。
 *
 * 从 `agent-run-tool-runner.ts` 拆出来是因为那一个函数已经贴着质量棘轮
 * 的线；这里只组合已经冻好的目录与登记，不新增权限。
 */

import type { FrozenCharacter } from "../../character/core/index.js";
import { contextItem, type ContextItem } from "../../context/core/index.js";
import { createPrologueError, mintRef, stableStringify, type ExactRef } from "../../kernel/core/index.js";
import type { FrozenStart } from "./start-input.js";
import type { SystemToolInput } from "./system-tools-context.js";
import type { SkillFound, SkillPart, SkillReadResult, SkillRegistry } from "../../skill/core/index.js";

/** Preload, explicit discovery and reminders share the same effective directory. */
export function visibleSkillCatalog(
  skills: SkillRegistry, frozen: FrozenStart, capabilities: readonly string[],
  isTrusted?: (root: ExactRef<"authorized-root">) => boolean,
) {
  const { entries } = skills.catalog({ capabilities, ...(frozen.skillNames && { ids: frozen.skillNames }) });
  return entries.filter(entry => !entry.fromRoot || isTrusted?.(entry.fromRoot));
}

/** App declarations can be packed as instructions. Source-backed entries
 * remain Runtime-owned data, so display names cannot grant or lose access. */
export function createSkillPreload(input: {
  readonly skills: SkillRegistry;
  readonly frozen: FrozenStart;
  readonly capabilities: (actor: FrozenCharacter) => readonly string[];
  readonly registered: (name: string) => boolean;
  readonly active: () => FrozenCharacter;
  readonly trusted: (root: ExactRef<"authorized-root">) => boolean;
  readonly maxChars: number | undefined;
  /** What the directory put in front of the model is about to name. */
  readonly onListed?: (entries: readonly { readonly id: string; readonly ref: ExactRef<"skill"> }[]) => void;
}) {
  const access = new WeakMap<ContextItem, () => boolean>();
  const visible = new WeakMap<FrozenCharacter, Set<string>>();
  return {
    access,
    project(actor: FrozenCharacter) {
      const declarations: { origin: string; text: string }[] = [];
      const materials: ContextItem[] = [];
      const materialIds = new Set<string>();
      const catalog = visibleSkillCatalog(input.skills, input.frozen, input.capabilities(actor), input.trusted);
      input.onListed?.(catalog);
      for (const { id, shape, label, parameters, fromRoot, requiresCapabilities } of catalog) {
        const origin = `skill:${id}`;
        const summary = `skill ${id} (${shape}): ${label}`;
        const text = parameters === undefined ? summary : `${summary}\nparameters: ${stableStringify(parameters)}`;
        // Only catalog registrations can be disabled in place. A role change
        // rebuilds the static declarations from the incoming actor's ceiling.
        const live = requiresCapabilities?.filter(input.registered) ?? [];
        if (!fromRoot && !live.length) { declarations.push({ origin, text }); continue; }
        const item = contextItem({ source: "source-hit", origin, text,
          ...(input.maxChars !== undefined && { maxChars: input.maxChars }) });
        materials.push(item);
        materialIds.add(id);
        access.set(item, () => (!fromRoot || input.trusted(fromRoot)) &&
          live.every(input.registered) && visible.get(input.active())?.has(id) === true);
      }
      visible.set(actor, materialIds);
      return { declarations, materials };
    },
  };
}

/** `find-skills`：只交元数据，正文一个字节不带。 */
export function skillFinder(input: {
  readonly isTrusted?: (root: ExactRef<"authorized-root">) => boolean;
  readonly skills: SkillRegistry;
  readonly frozen: FrozenStart;
  readonly capabilities: () => readonly string[];
}): (request: { readonly query?: string; readonly limit?: number }) => Promise<readonly SkillFound[]> {
  return async (request) => {
    const onList = visibleSkillCatalog(input.skills, input.frozen, input.capabilities(), input.isTrusted);
    const limit = request.limit === undefined ? undefined : Math.max(0, Math.trunc(request.limit));
    const query = request.query?.trim().toLowerCase();
    const words = query === undefined ? [] : query.split(/\s+/).filter((word) => word.length > 0);
    // 命中几个词就排多前；一个都没命中的不列。同分保持目录顺序。
    const found: (SkillFound & { readonly score: number })[] = [];
    for (const entry of onList) {
      const listed = listingReason(entry, words, request.query);
      if (listed === undefined) continue;
      const { reason, score } = listed;
      found.push({
        score,
        id: entry.id, label: entry.label,
        ...(entry.summary && { summary: entry.summary }),
        ...(entry.argumentHint && { argumentHint: entry.argumentHint }),
        ...(entry.nativeOnlyReason && { nativeOnlyReason: entry.nativeOnlyReason }),
        ...(entry.connectorCategories && { connectorCategories: entry.connectorCategories }),
        ...(entry.description === undefined ? {} : { description: entry.description }),
        ...(entry.whenToUse === undefined ? {} : { whenToUse: entry.whenToUse }),
        ...(entry.whenNotToUse === undefined ? {} : { whenNotToUse: entry.whenNotToUse }),
        ...(entry.appliesTo === undefined ? {} : { appliesTo: entry.appliesTo }),
        tools: entry.tools,
        reason,
      });
    }
    return found.sort((one, two) => two.score - one.score).slice(0, limit).map(({ score: _score, ...one }) => one);
  };
}

/** 为什么列这一份、命中了几个查询词；`undefined` = 一个词都没命中，不列。 */
function listingReason(
  entry: { readonly id: string; readonly label: string; readonly summary?: string; readonly description?: string; readonly whenToUse?: readonly string[]; readonly appliesTo?: readonly string[] },
  words: readonly string[],
  query: string | undefined,
): { readonly reason: string; readonly score: number } | undefined {
  if (words.length === 0) return { reason: "no query: every skill this run may use", score: 0 };
  const haystack = [entry.id, entry.label, entry.summary ?? "", entry.description ?? "", ...(entry.whenToUse ?? []), ...(entry.appliesTo ?? [])]
    .join(" ").toLowerCase();
  const score = words.filter((word) => haystack.includes(word)).length;
  if (score === 0) return undefined;
  const conditions = [...(entry.whenToUse ?? []), ...(entry.appliesTo ?? [])]
    .filter((condition) => words.some((word) => condition.toLowerCase().includes(word)));
  const reason = conditions.length === 0 ? `matches "${query ?? ""}"` : `matches ${conditions.map((one) => `"${one}"`).join(", ")}`;
  return { reason: score < words.length ? `${reason} (${String(score)} of ${String(words.length)} words)` : reason, score };
}

/** `read-skill`：正文或某一份参考／脚本，按 `id` 读当前那一份。 */
export function skillReader(input: Parameters<typeof requireSkill>[0]): (request: { readonly skill: string; readonly part?: string }) => Promise<SkillReadResult> {
  return async (request) => {
    const { ref, id } = parseSkillRef(request.skill);
    requireSkill(input, id);
    return input.skills.read({ ref, part: skillPart(request.part) });
  };
}

/** A frozen definition never freezes live access to its source. */
export function requireSkill(input: {
  readonly skills: SkillRegistry;
  readonly frozen: FrozenStart;
  readonly capabilities: () => readonly string[];
  readonly assertRootTrusted: (ref: ExactRef<"authorized-root">, what: string) => void;
}, id: string) {
  if (input.frozen.skillNames && !input.frozen.skillNames.includes(id)) {
    throw createPrologueError("AGENT_START_WIDENS_ACCESS", `Skill "${id}" is not on this run's list.`);
  }
  const entry = input.skills.catalog({ capabilities: input.capabilities(), ids: [id] }).entries[0];
  if (!entry) throw createPrologueError("SKILL_NOT_FOUND", `Skill "${id}" is not available to this run.`);
  if (entry.fromRoot) input.assertRootTrusted(entry.fromRoot, `The skill "${id}"`);
  return entry;
}

/** 模型给的那个 Skill 名字：就是它的 `id`。认不出来就是没有这份 Skill。 */
export function parseSkillRef(value: string): { readonly ref: ExactRef<"skill">; readonly id: string } {
  const id = value.trim();
  try {
    return { ref: mintRef("skill", id), id };
  } catch {
    throw createPrologueError("SKILL_NOT_FOUND", `There is no skill named "${value}".`);
  }
}

/**
 * 读哪一段。不给（或 `body`）是正文；否则是资源路径，前面可以带一个
 * 标签前缀（`reference:`、`script:` 之类），带不带都行。
 */
function skillPart(part: string | undefined): SkillPart {
  if (part === undefined || part === "body") return { kind: "body" };
  const labelled = /^[A-Za-z][A-Za-z-]*:(.+)$/u.exec(part);
  return { kind: "resource", path: labelled?.[1] ?? part };
}

/**
 * 两件工具的执行口。**每一次 Run 都给**：已登记的 Skill 默认可发现、可读；
 * 根无关的轮次也能找、能读——它们不碰目录。
 */
export function skillToolsPorts(input: Parameters<typeof requireSkill>[0] & {
  readonly isTrusted: (root: ExactRef<"authorized-root">) => boolean;
}): Pick<SystemToolInput, "findSkills" | "readSkill"> {
  return { findSkills: skillFinder(input), readSkill: skillReader(input) };
}
