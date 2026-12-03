import { assertGlobIsUsable, globToRegExp } from "../../kernel/core/index.js";
import { contextItem, type ContextItem } from "./provenance.js";

/**
 * 一条嵌套规则**什么时候生效**。四种，各管各的场合：
 *
 * - `always`：这个目录下就带上。整仓的约定、包自己的测试命令。
 * - `path`：按通配挑。「碰 `*.sql` 的时候提醒一句迁移怎么写」——
 *   目录对不上号，但文件类型对得上。
 * - `auto`：交给一个**判官**决定。引擎自己判不了「相关不相关」，
 *   所以没装判官时**一条都不选**，并说明为什么。
 * - `manual`：**这一轮点名才带**。危险操作的清单、很长的风格指南，
 *   平时不该占着窗口。
 */
export type RuleActivation =
  | Readonly<{ when: "always" }>
  | Readonly<{ when: "path"; globs: readonly string[] }>
  | Readonly<{ when: "auto" }>
  | Readonly<{ when: "manual" }>;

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
  /** 不给就是 `always`——一条不说什么时候生效的规则，就是一直生效。 */
  readonly activation?: RuleActivation;
  /** 点名用的名字。`manual` 和 `auto` 都靠它被指到。 */
  readonly name?: string;
}

/**
 * 判「这条 `auto` 规则这一轮相关吗」的那个人。
 *
 * **由场景包装**，模块自己不带一个。引擎手上只有工作目录和规则正文，
 * 拿这两样判相关性，判出来的东西不比「一直生效」多，只是多了一层
 * 看起来聪明的伪装。
 */
export type RelevanceJudge = (rule: NestedRule) => boolean;

/** 一条规则这一轮为什么没进包。**说得出理由**，不是悄悄没了。 */
export interface SkippedRule {
  readonly directory: string;
  readonly why: string;
}

export interface NestedResolution {
  readonly items: readonly ContextItem[];
  /** 被更深那条覆盖掉的父级。留痕免得人以为没读到。 */
  readonly overridden: readonly string[];
  /** 匹配上目录、但生效方式没让它进来的。 */
  readonly skipped: readonly SkippedRule[];
}

function depth(directory: string): number {
  return directory === "." ? 0 : directory.split("/").filter((part) => part !== "").length;
}

function underDirectory(rule: NestedRule, workingDirectory: string): boolean {
  if (rule.directory === ".") {
    return true;
  }
  const here = workingDirectory.replace(/^\.\//, "");
  return here === rule.directory || here.startsWith(`${rule.directory}/`);
}

/**
 * 生效方式这一关过不过得去。
 *
 * 过不去就给一句为什么——**「匹配失败的 glob 不进包，也不报成已经
 * 生效」**，而人得看得出是哪一种没过。
 */
function activated(
  rule: NestedRule,
  input: { readonly paths: readonly string[]; readonly named: readonly string[]; readonly judge?: RelevanceJudge },
): { readonly ok: true } | { readonly ok: false; readonly why: string } {
  const activation = rule.activation ?? { when: "always" };
  switch (activation.when) {
    case "always":
      return { ok: true };
    case "path": {
      // 写坏的通配（空的、越根的）**单条跳过**，不炸整轮：别的规则和
      // 这条里写对的通配照常生效。跳过的写进理由，作者看得出是哪一条没用上。
      const usable: string[] = [];
      const broken: string[] = [];
      for (const glob of activation.globs) {
        try {
          assertGlobIsUsable(glob);
          usable.push(glob);
        } catch {
          broken.push(JSON.stringify(String(glob)));
        }
      }
      const hit = usable.some((glob) =>
        input.paths.some((path) => globToRegExp(glob).test(path.replace(/^\.\//, ""))),
      );
      if (hit) {
        return { ok: true };
      }
      const why = [
        ...(usable.length < 1 ? [] : [`no path in play matches ${usable.join(", ")}`]),
        ...(broken.length < 1 ? [] : [`unusable glob skipped: ${broken.join(", ")}`]),
      ];
      return { ok: false, why: why.join("; ") };
    }
    case "auto": {
      if (input.judge === undefined) {
        // **没装判官就一条都不选。** 默认带上等于把 `auto` 写成
        // `always`，那这四种就只剩三种了。
        return { ok: false, why: "auto rules need a relevance judge; none is assembled" };
      }
      return input.judge(rule) ? { ok: true } : { ok: false, why: "the relevance judge said no" };
    }
    case "manual":
      return rule.name !== undefined && input.named.includes(rule.name)
        ? { ok: true }
        : { ok: false, why: "manual rules only come in when this run names them" };
  }
}

/**
 * 解析出这次真正生效的规则。
 *
 * - **先过生效方式，再比深浅。** 反过来的话，一条更深但这一轮没被
 *   点名的 `manual` 规则会把父级那条挤掉，于是两条都不在包里——
 *   而父级那条本该生效。
 * - 更深的目录**覆盖**父级：父级那条不再当有效。
 * - **同级几份一起生效**，按目录、名字、给定顺序排成确定的先后——
 *   同一目录放了两份说明（比如 `AGENTS.md` 和 `CLAUDE.md`）是常事，
 *   拒跑只会让工具没法用；顺序确定，指纹和模型看到的先后才稳定。
 */
export function resolveNestedRules(input: {
  readonly rules: readonly NestedRule[];
  readonly workingDirectory: string;
  /**
   * 这一轮手上有哪些路径。`path` 规则按它判。
   *
   * 不给就只有工作目录本身——一条 `**\/*.sql` 的规则在没有具体文件时
   * 不该凭空生效。
   */
  readonly paths?: readonly string[];
  /** 这一轮点名要哪几条。`manual` 规则靠它进来。 */
  readonly named?: readonly string[];
  readonly judge?: RelevanceJudge;
}): NestedResolution {
  const here = input.workingDirectory.replace(/^\.\//, "");
  const gate = {
    paths: input.paths ?? [here],
    named: input.named ?? [],
    ...(input.judge === undefined ? {} : { judge: input.judge }),
  };

  const inDirectory = input.rules.filter((rule) => underDirectory(rule, input.workingDirectory));
  const skipped: SkippedRule[] = [];
  const matching: NestedRule[] = [];
  for (const rule of inDirectory) {
    const verdict = activated(rule, gate);
    if (verdict.ok) {
      matching.push(rule);
      continue;
    }
    skipped.push(Object.freeze({ directory: rule.directory, why: verdict.why }));
  }

  if (matching.length === 0) {
    return { items: [], overridden: [], skipped: Object.freeze(skipped) };
  }

  const deepest = Math.max(...matching.map((rule) => depth(rule.directory)));
  const winners = matching.filter((rule) => depth(rule.directory) === deepest);

  // 码点序，不用 `localeCompare`：换一台机器的语言设置不该换掉规则的先后。
  const byCodePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  const ordered = winners
    .map((rule, index) => ({ rule, index }))
    .sort((a, b) =>
      byCodePoint(a.rule.directory, b.rule.directory)
      || byCodePoint(a.rule.name ?? "", b.rule.name ?? "")
      || a.index - b.index)
    .map((entry) => entry.rule);
  return {
    items: ordered.map((rule) =>
      contextItem({
        source: "project-instructions",
        origin: rule.directory,
        text: `${rule.directory}\n${rule.text}`,
      }),
    ),
    // 被更深那条覆盖掉的父级，留痕。
    overridden: matching
      .filter((rule) => !winners.includes(rule))
      .map((rule) => rule.directory)
      .sort(),
    skipped: Object.freeze(skipped),
  };
}
