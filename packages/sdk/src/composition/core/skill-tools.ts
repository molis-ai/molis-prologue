/**
 * 两件只读 Skill 工具的执行口：只按元数据找、按精确版本读。
 *
 * 从 `agent-run-tool-runner.ts` 拆出来是因为那一个函数已经贴着质量棘轮
 * 的线；这里只组合已经冻好的目录与登记，不新增权限。
 */

import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { FrozenStart } from "../../agent/core/index.js";
import type { SystemToolInput } from "./system-tools-context.js";
import type { SkillFound, SkillReadResult, SkillRegistry } from "../../skill/core/index.js";

/** `find-skills`：只交元数据，正文一个字节不带。 */
export function skillFinder(input: {
  readonly skills: SkillRegistry;
  readonly frozen: FrozenStart;
  readonly capabilities: () => readonly string[];
}): (request: { readonly query?: string; readonly limit?: number }) => Promise<readonly SkillFound[]> {
  return async (request) => {
    // Without an App-named list this is the auto-selection surface: a skill marked "not auto-selectable" must not be
    // discoverable through it either (the same rule the first-prompt catalog applies).
    const { entries } = input.skills.catalog({ capabilities: input.capabilities(), forAutoSelection: input.frozen.skillNames === undefined });
    const onList = input.frozen.skillNames === undefined
      ? entries
      : entries.filter((entry) => (input.frozen.skillNames as readonly string[]).includes(entry.id));
    const limit = Math.min(32, Math.max(1, Math.trunc(request.limit ?? 8)));
    const query = request.query?.trim().toLowerCase();
    const words = query === undefined ? [] : query.split(/\s+/).filter((word) => word.length > 0);
    const found: SkillFound[] = [];
    for (const entry of onList) {
      const reason = listingReason(entry, words, request.query);
      if (reason === undefined) continue;
      found.push({
        id: entry.id, version: entry.version, label: entry.label,
        ...(entry.description === undefined ? {} : { description: entry.description }),
        ...(entry.whenToUse === undefined ? {} : { whenToUse: entry.whenToUse }),
        ...(entry.whenNotToUse === undefined ? {} : { whenNotToUse: entry.whenNotToUse }),
        ...(entry.appliesTo === undefined ? {} : { appliesTo: entry.appliesTo }),
        tools: entry.tools,
        reason,
      });
    }
    return found.slice(0, limit);
  };
}

/** 为什么列这一份；`undefined` = 查询词没命中，不列。 */
function listingReason(
  entry: { readonly id: string; readonly label: string; readonly description?: string; readonly whenToUse?: readonly string[]; readonly appliesTo?: readonly string[] },
  words: readonly string[],
  query: string | undefined,
): string | undefined {
  if (words.length === 0) return "no query: every skill this run may use";
  const haystack = [entry.id, entry.label, entry.description ?? "", ...(entry.whenToUse ?? []), ...(entry.appliesTo ?? [])]
    .join(" ").toLowerCase();
  if (!words.every((word) => haystack.includes(word))) return undefined;
  const conditions = [...(entry.whenToUse ?? []), ...(entry.appliesTo ?? [])]
    .filter((condition) => words.some((word) => condition.toLowerCase().includes(word)));
  return conditions.length === 0 ? `matches "${query ?? ""}"` : `matches ${conditions.map((one) => `"${one}"`).join(", ")}`;
}

/** `read-skill`：正文或某一份参考／脚本，按精确版本读。 */
export function skillReader(input: {
  readonly skills: SkillRegistry;
  readonly frozen: FrozenStart;
}): (request: { readonly skill: string; readonly part?: string }) => Promise<SkillReadResult> {
  return async (request) => {
    const { ref, id } = parseExactSkillRef(request.skill);
    if (input.frozen.skillNames !== undefined && !input.frozen.skillNames.includes(id)) {
      // A named list is the whole set. An unnamed run may read any skill its Session carries: `find-skills` is what
      // auto-select gates, not an explicit exact reference the App's own instructions can name.
      throw createPrologueError("AGENT_START_WIDENS_ACCESS", `This run may only invoke ${input.frozen.skillNames.join(", ")}; "${id}" is not on its list.`);
    }
    return input.skills.read({ ref, part: skillPart(request.part) });
  };
}

/** One exact skill reference: exactly one `@`, a non-empty id and a positive integer version. */
export function parseExactSkillRef(value: string): { readonly ref: ExactRef<"skill">; readonly id: string; readonly version: number } {
  const pieces = value.split("@");
  const [id, versionText] = pieces;
  const version = versionText === undefined || !/^[1-9][0-9]*$/u.test(versionText) ? undefined : Number(versionText);
  if (pieces.length !== 2 || id === undefined || id.length === 0 || version === undefined) {
    throw createPrologueError("SKILL_VERSION_REQUIRED", 'A skill reference must be exact, as "id@version"; there is no "latest by name".');
  }
  return { ref: mintRef("skill", `${id}@${version}`), id, version };
}

function skillPart(part: string | undefined) {
  if (part === undefined) return { kind: "body" as const };
  const [kind, ...rest] = part.split(":");
  const path = rest.join(":");
  if ((kind !== "reference" && kind !== "script") || path.length === 0) {
    throw createPrologueError("SKILL_RESOURCE_PATH_INVALID", 'part must be "reference:<path>" or "script:<path>", or omitted for the body.');
  }
  return { kind: "resource" as const, path };
}

/**
 * 两件工具的执行口。**每一次 Run 都给**：根无关的轮次也能找、能读——它们不碰目录。
 * 系统工具有可用性判断，所以缺装配时工具报不可用，不从这里消失。
 */
export function skillToolsPorts(input: {
  readonly skills: SkillRegistry;
  readonly frozen: FrozenStart;
  readonly capabilities: () => readonly string[];
}): {
  readonly findSkills: ReturnType<typeof skillFinder>;
  readonly readSkill: ReturnType<typeof skillReader>;
} {
  return { findSkills: skillFinder(input), readSkill: skillReader({ skills: input.skills, frozen: input.frozen }) };
}


/**
 * The two ports, only for a run that may look for Skills: auto-selection on, or the App named a list. A run with neither
 * gets no ports, so the tools answer `TOOL_UNAVAILABLE` instead of turning the catalog into a browsing surface.
 */
export function skillToolsFor(input: {
  readonly skills: SkillRegistry;
  readonly frozen: FrozenStart;
  readonly capabilities: () => readonly string[];
  readonly autoSelect: boolean;
}): Partial<Pick<SystemToolInput, "findSkills" | "readSkill">> {
  if (!input.autoSelect && input.frozen.skillNames === undefined) return {};
  return skillToolsPorts(input);
}
