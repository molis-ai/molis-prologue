import type { ExactRef } from "../../kernel/core/index.js";
import type { IgnoreRules } from "../../context/core/index.js";

/**
 * 从约定目录发现出来的候选。
 *
 * **发现不等于登记。** 这里出来的东西还没有权限，真正登记仍走定义册。
 */
export interface SkillCandidate {
  /** 相对授权根的路径。 */
  readonly path: string;
  readonly name: string;
  /** 一句说明。**有界**——目录里不放正文。 */
  readonly summary: string;
}

export interface DiscoveryIndex {
  readonly candidates: readonly SkillCandidate[];
}

/** 读一个目录。**只读**——`payload` 一次也不跑。 */
export type DirectoryReader = (path: string) => Promise<readonly { readonly path: string; readonly text: string }[]>;

/** 约定目录。App 可以配，但默认就是这几个。 */
export const DEFAULT_SKILL_DIRS: readonly string[] = [".prologue/skills", "skills"];

/**
 * 扫一遍约定目录。
 *
 * **这个函数不执行任何东西。** 它的入口只有一个「读文件」的 Port，
 * 结构上就没有跑脚本的可能——需求要求「发现时把脚本跑一遍看看是不是
 * 坏了，次数必须为零」，而挡住它最可靠的办法是**不给它这个能力**。
 */
/**
 * 一句说明（目录摘要、隔离执行交回的报告摘要）缺省留多长。`config.skill.maxSummaryChars` 改它。
 *
 * 不是两百字那种「一行」：从 SKILL.md 摘出来的那段说明常常就是三五句，截在半句上模型挑技能时读到的是半句话。
 */
export const DEFAULT_SKILL_SUMMARY_CHARS = 8_000;

export async function discoverSkills(input: {
  readonly read: DirectoryReader;
  readonly dirs?: readonly string[];
  readonly ignore?: IgnoreRules;
  /**
   * 一句说明留多长。目录是给人扫一眼的，不是正文。
   * 装配根按 `config.skill.maxSummaryChars` 发下来。
   */
  readonly maxSummaryChars: number;
}): Promise<DiscoveryIndex> {
  const candidates: SkillCandidate[] = [];
  const seen = new Set<string>();

  for (const dir of input.dirs ?? DEFAULT_SKILL_DIRS) {
    let files: readonly { path: string; text: string }[];
    try {
      files = await input.read(dir);
    } catch {
      // 目录不存在不是错。约定目录本来就可能没有。
      continue;
    }
    for (const file of files) {
      // 遵守忽略规则。被忽略的依赖目录里那些 SKILL.md 不该出现。
      if (input.ignore !== undefined && !input.ignore.isVisible(file.path)) {
        continue;
      }
      if (!/(?:^|\/)SKILL\.md$/i.test(file.path)) {
        continue;
      }
      if (seen.has(file.path)) {
        continue;
      }
      seen.add(file.path);
      candidates.push({
        path: file.path,
        name: nameFrom(file.path),
        summary: summaryFrom(file.text, input.maxSummaryChars),
      });
    }
  }

  candidates.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { candidates };
}

function nameFrom(path: string): string {
  const parts = path.split("/");
  return parts.at(-2) ?? parts.at(-1) ?? path;
}

/**
 * 从正文里取第一行当说明，**截断**。
 *
 * 整篇正文要看的时候经资源引用给，不整包灌进消息。
 */
function summaryFrom(text: string, maxSummaryChars: number): string {
  const cleaned = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const lines = cleaned.split(/\r?\n/);
  let start = 0;
  // Skip YAML Frontmatter (`---` ... `---` / `...`) so standard SKILL.md files do not yield `"---"`.
  if (lines[0]?.trim() === "---") {
    let close = -1;
    let fmDescription: string | undefined;
    for (let i = 1; i < lines.length; i += 1) {
      const rawLine = lines[i]!;
      const trimmed = rawLine.trim();
      if (trimmed === "---" || trimmed === "...") {
        close = i;
        break;
      }
      if (fmDescription === undefined) {
        // 仅匹配顶层（无前导缩进）的 `description:`，不误抓 `metadata:\n  description:` 等嵌套字段。
        const match = /^description\s*:\s*(.+)$/.exec(rawLine);
        if (match !== null) {
          const raw = match[1]!.trim();
          if (!/^[|>][-+]?$/.test(raw)) {
            const unquoted = raw.replace(/^(['"])(.*)\1$/, "$2").trim();
            if (unquoted.length > 0) fmDescription = unquoted;
          }
        }
      }
    }
    if (close >= 0) {
      if (fmDescription !== undefined) return fmDescription.slice(0, maxSummaryChars);
      start = close + 1;
    }
  }
  for (let i = start; i < lines.length; i += 1) {
    const trimmed = lines[i]!.replace(/^#+\s*/, "").trim();
    if (trimmed.length > 0) {
      return trimmed.slice(0, maxSummaryChars);
    }
  }
  return "";
}

/**
 * 查看某个候选的正文。
 *
 * **经资源引用**，不把整包塞进消息。返回的是引用，不是文字。
 */
export type SkillBodyReader = (candidate: SkillCandidate) => Promise<ExactRef<"resource">>;
