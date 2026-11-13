import type { AssembledModules } from "../../runtime/core/index.js";
import type { ToolRegistration } from "./catalog.js";
import type { SystemToolName } from "./system.js";

/**
 * Skill 的两件只读入口放在独立一册：`system.ts` 已经到质量棘轮的线上，
 * 再加两段就会推高它；闭集顺序仍按 `SYSTEM_TOOL_NAMES`，这里只交出蓝图。
 */
interface SkillBlueprint {
  readonly name: SystemToolName;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
  readonly effectKind: ToolRegistration["effectKind"];
  readonly needs: keyof AssembledModules | undefined;
}

export const SKILL_TOOL_BLUEPRINTS: readonly SkillBlueprint[] = [
  {
    name: "find-skills",
    description:
      "List the skills this run may use, by metadata only: id, version, what each is for, when to use it, " +
      "and the tools it would use. The body is not included — read it with read-skill or run it with " +
      "invoke-skill. Nothing listed here widens this run's permissions.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words from the task. Omit to list the skills this run may use." },
        limit: { type: "integer", description: "At most how many to list. Default 8, at most 32." },
      },
      required: [],
      additionalProperties: false,
    },
    // 只读目录：不出网、不碰盘、不展开正文。
    effectKind: "safe-read",
    needs: "agent",
  },
  {
    name: "read-skill",
    description:
      "Read one part of a registered skill at an exact version: its body, or one of its own references or " +
      'scripts (part: "reference:<path>" or "script:<path>"). Only paths that skill registered can be read.',
    parameters: {
      type: "object",
      properties: {
        skill: { type: "string", description: "Exact skill reference, as id@version." },
        part: { type: "string", description: "Omit for the body, or name one registered resource." },
      },
      required: ["skill"],
      additionalProperties: false,
    },
    effectKind: "safe-read",
    needs: "agent",
  },
];

/** App 模式与一般轮次都能点名的两件 Skill 入口，顺序与蓝图一致。 */
export const SKILL_TOOL_NAMES = ["find-skills", "read-skill"] as const;
