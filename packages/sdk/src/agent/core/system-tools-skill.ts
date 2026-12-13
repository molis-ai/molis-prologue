import { withObservationSources } from "../../tool/core/index.js";
/**
 * `find-skills` 与 `read-skill` 的两个工具结果：只排版，不扩权。
 *
 * 从 `system-tools-agent.ts` 拆出来——那一个函数已经贴着质量棘轮的线。
 */

import { createPrologueError } from "../../kernel/core/index.js";
import type { SkillFound, SkillReadResult } from "../../skill/core/index.js";

/** `find-skills`：一行一份，只给元数据。**正文不在这儿**——要正文就 `read-skill`。 */
export function findSkillsResult(
  find: ((request: { readonly query?: string; readonly limit?: number }) => Promise<readonly SkillFound[]>) | undefined,
  args: Readonly<Record<string, unknown>>,
  remember = false,
) {
  if (find === undefined) {
    throw createPrologueError("TOOL_UNAVAILABLE", 'The "find-skills" tool has no executor wired on this Runtime.');
  }
  return find({
    ...(typeof args.query === "string" && args.query.length > 0 ? { query: args.query } : {}),
    ...(typeof args.limit === "number" ? { limit: args.limit } : {}),
  }).then((found) => {
    if (found.length === 0) return "no skill in this run matches; none was selected";
    const text = found.map((one) => [
      `${one.id} — ${one.label}`,
      one.summary === undefined ? undefined : `  summary: ${one.summary}`,
      one.argumentHint === undefined ? undefined : `  arguments: ${one.argumentHint}`,
      one.nativeOnlyReason === undefined ? undefined : `  native: ${one.nativeOnlyReason}`,
      one.connectorCategories === undefined ? undefined : `  connectors: ${one.connectorCategories.join(", ")}`,
      one.description === undefined ? undefined : `  what: ${one.description}`,
      one.whenToUse === undefined ? undefined : `  when: ${one.whenToUse.join(" | ")}`,
      one.whenNotToUse === undefined ? undefined : `  not when: ${one.whenNotToUse.join(" | ")}`,
      one.appliesTo === undefined ? undefined : `  applies to: ${one.appliesTo.join(", ")}`,
      `  tools: ${one.tools.length === 0 ? "(none)" : one.tools.join(", ")}`,
      `  why listed: ${one.reason}`,
    ].filter((line): line is string => line !== undefined).join("\n")).join("\n\n");
    return remember ? withObservationSources({ text }, found.map(one => ({ skill: one.id }))) : text;
  });
}

/** `read-skill`：正文或某一份参考/脚本。 */
export function readSkillResult(
  read: ((request: { readonly skill: string; readonly part?: string }) => Promise<SkillReadResult>) | undefined,
  args: Readonly<Record<string, unknown>>,
  remember = false,
) {
  if (read === undefined) {
    throw createPrologueError("TOOL_UNAVAILABLE", 'The "read-skill" tool has no executor wired on this Runtime.');
  }
  const skill = typeof args.skill === "string" ? args.skill : "";
  return read({
    skill,
    ...(typeof args.part === "string" && args.part.length > 0 ? { part: args.part } : {}),
  }).then((result) => {
    const where = result.part.kind === "body" ? "body" : `${result.part.kind}:${result.part.path}`;
    const text = `skill ${result.id} ${where}\n\n${result.text}`;
    return remember ? withObservationSources({ text }, [{ skill: result.id }]) : text;
  });
}

/**
 * `invoke-skill` 的回执行：跑的是哪一份、谁点的、成没成、为什么选它。
 * **不带正文**——正文只在 `read-skill` 或内联展开那一处出现。
 */
export function skillReceiptText(receipt: {
  readonly skillRef: { readonly id: string };
  readonly contentFingerprint: string;
  readonly mode: string;
  readonly status: string;
  readonly source: string;
  readonly selectionReason?: string;
  readonly usage?: { readonly toolCalls: number };
  readonly summary: string;
  readonly refs: readonly { readonly id: string }[];
}): string {
  return [
    `skill ${receipt.skillRef.id} (${receipt.mode}, ${receipt.status}): ${receipt.summary}`,
    `asked by: ${receipt.source}`,
    `content: ${receipt.contentFingerprint}`,
    ...(receipt.selectionReason === undefined ? [] : [`why selected: ${receipt.selectionReason}`]),
    ...(receipt.usage === undefined ? [] : [`tool calls: ${receipt.usage.toolCalls}`]),
    ...receipt.refs.map((ref) => `resource ${ref.id}`),
  ].join("\n");
}
