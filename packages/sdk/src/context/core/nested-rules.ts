import { createPrologueError } from "../../kernel/core/index.js";
import { contextItem, type ContextItem } from "./provenance.js";

/**
 * 嵌套规则：子目录可以给自己的约定，**按路径匹配再生效**。
 *
 * monorepo 里 `packages/web` 规定用不同的测试命令——在那个目录干活
 * 才带上，在别的包里不带。
 */
export interface NestedRule {
  /** 相对授权根的目录。`.` 表示整仓。 */
  readonly directory: string;
  readonly text: string;
}

function depth(directory: string): number {
  return directory === "." ? 0 : directory.split("/").filter((part) => part !== "").length;
}

function appliesTo(rule: NestedRule, workingDirectory: string): boolean {
  if (rule.directory === ".") {
    return true;
  }
  const here = workingDirectory.replace(/^\.\//, "");
  return here === rule.directory || here.startsWith(`${rule.directory}/`);
}

/**
 * 解析出这次真正生效的规则。
 *
 * - 更深的目录**覆盖**父级：父级那条不再当有效。
 * - **同级两份打架就失败**，不随便挑一份——挑错会让人以为另一份生效了。
 */
export function resolveNestedRules(input: {
  readonly rules: readonly NestedRule[];
  readonly workingDirectory: string;
}): { readonly items: readonly ContextItem[]; readonly overridden: readonly string[] } {
  const matching = input.rules.filter((rule) => appliesTo(rule, input.workingDirectory));
  if (matching.length === 0) {
    return { items: [], overridden: [] };
  }

  const deepest = Math.max(...matching.map((rule) => depth(rule.directory)));
  const winners = matching.filter((rule) => depth(rule.directory) === deepest);

  if (winners.length > 1) {
    throw createPrologueError(
      "CONTEXT_RULE_CONFLICT",
      `${winners.length} nested rules at the same depth apply here (${winners
        .map((rule) => rule.directory)
        .sort()
        .join(", ")}); resolve the conflict instead of picking one.`,
    );
  }

  const winner = winners[0] as NestedRule;
  return {
    items: [contextItem({ source: "developer", text: `${winner.directory}\n${winner.text}` })],
    // 被更深那条覆盖掉的父级，留痕。
    overridden: matching
      .filter((rule) => rule !== winner)
      .map((rule) => rule.directory)
      .sort(),
  };
}
