import { parseSkillMarkdown, type SkillMetadata } from "./markdown.js";
import { isPrologueError, type ExactRef } from "../../kernel/core/index.js";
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
  readonly metadata?: SkillMetadata;
}

export interface DiscoveryIndex {
  readonly candidates: readonly SkillCandidate[];
  readonly problems?: readonly { readonly path: string; readonly code: "invalid-header" | "duplicate-name" | "unreadable" }[];
}

/** 读一个目录。**只读**——`payload` 一次也不跑。 */
export type DirectoryReader = (path: string) => Promise<readonly { readonly path: string; readonly text: string }[]>;
type SkillFile = Awaited<ReturnType<DirectoryReader>>[number];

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
  readonly read: DirectoryReader | ((path: string) => AsyncIterable<SkillFile>);
  readonly dirs?: readonly string[];
  readonly ignore?: IgnoreRules;
  /**
   * 一句说明留多长。目录是给人扫一眼的，不是正文。
   * 装配根按 `config.skill.maxSummaryChars` 发下来。
   */
  readonly maxSummaryChars: number;
}): Promise<DiscoveryIndex> {
  const candidates: SkillCandidate[] = [];
  const problems: NonNullable<DiscoveryIndex["problems"]>[number][] = [];
  const seen = new Set<string>();

  function index(file: SkillFile): void {
    const { path } = file;
    if (!/(?:^|\/)SKILL\.md$/i.test(path) || seen.has(path) || (input.ignore && !input.ignore.isVisible(path))) return;
    seen.add(path);
    let parsed: ReturnType<typeof parseSkillMarkdown>;
    try {
      parsed = parseSkillMarkdown(file.text);
    } catch {
      problems.push({ path, code: "invalid-header" });
      return;
    }
    const { metadata, body } = parsed;
    const summary = metadata.summary ?? metadata.description ?? firstLine(body);
    const bounded = summary.slice(0, input.maxSummaryChars);
    // Sliced strings can retain the entire SKILL.md in V8. Copy only the index.
    candidates.push(structuredClone({
      path,
      name: metadata.id ?? nameFrom(path),
      summary: /[\uD800-\uDBFF]$/.test(bounded) ? bounded.slice(0, -1) : bounded,
      ...(Object.keys(metadata).length > 0 && { metadata }),
    }));
  }

  for (const dir of [...(input.dirs ?? DEFAULT_SKILL_DIRS)]) {
    try {
      const files = await input.read(dir);
      for await (const file of files) index(file);
    } catch (error) {
      if (isPrologueError(error)) {
        if (error.code !== "ROOT_NOT_FOUND") throw error;
      } else {
        problems.push({ path: dir, code: "unreadable" });
      }
    }
  }

  candidates.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const names = new Map<string, number>();
  for (const { name } of candidates) names.set(name, (names.get(name) ?? 0) + 1);
  for (const { name, path } of candidates) {
    if (names.get(name)! > 1) problems.push({ path, code: "duplicate-name" });
  }
  return { candidates, ...(problems.length > 0 && { problems }) };
}

function nameFrom(path: string): string {
  const parts = path.split("/");
  return parts.at(-2) ?? parts.at(-1) ?? path;
}

function firstLine(body: string): string {
  const first = /\S/u.exec(body);
  if (!first) return "";
  const end = body.indexOf("\n", first.index);
  return body.slice(first.index, end === -1 ? undefined : end).replace(/^#+\s*/u, "").trim();
}

/**
 * 查看某个候选的正文。
 *
 * **经资源引用**，不把整包塞进消息。返回的是引用，不是文字。
 */
export type SkillBodyReader = (candidate: SkillCandidate) => Promise<ExactRef<"resource">>;
