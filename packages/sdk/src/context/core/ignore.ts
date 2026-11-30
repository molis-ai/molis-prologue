import { createPrologueError } from "../../kernel/core/index.js";

/**
 * 忽略规则：哪些路径**默认**不进搜索和读取集合。写法类似 gitignore。
 *
 * 被忽略不等于「磁盘上没有」，只是默认看不见。
 */
export interface IgnoreRules {
  /** 这条路径默认可见吗。 */
  isVisible(relativePath: string): boolean;
  /** 为什么不可见。可见时 `undefined`。 */
  hiddenBecause(relativePath: string): string | undefined;
}

/**
 * 硬敏感路径。**即使被误写进允许名单也不进默认集合**——
 * 一份写错的配置不该让真实 `.env` 或私钥进模型上下文。
 *
 * **只收真东西**：真实 `.env`、`.env.<环境>` 与任何以 `.env` 结尾的文件
 * （`prod.env`）、`~/.ssh`、`~/.aws`、`.npmrc`（按路径分不出里面有没有
 * `_authToken`，按带凭据处理）、私钥文件（`id_rsa` / `id_ed25519` /
 * `id_ecdsa` / `id_dsa` 本体）、登录凭据文件（`.netrc`、`.git-credentials`、
 * `.pypirc`、`.pgpass`）、`.pem`（按路径分不出是不是私钥，默认按私钥处理）、
 * `.p12` / `.pfx` 证书包。
 * 模板（`.env.example` / `.env.sample` / `.env.template`）、`.pub` 公钥、
 * 公认的公开证书名（`cert.pem`、`ca.pem`、`chain.pem`、`fullchain.pem`、
 * 名字带 `pub` 的）、名字里带 `credentials` 的源码目录都是项目正常要读要改的
 * 文件，不在此列。
 */
export const HARD_SENSITIVE = [
  ".env",
  ".npmrc",
  ".netrc",
  ".git-credentials",
  ".pypirc",
  ".pgpass",
  "id_rsa",
  "id_ed25519",
  "id_ecdsa",
  "id_dsa",
  ".pem",
  ".p12",
  ".pfx",
  ".aws",
  ".ssh",
] as const;

/** `.env` 的模板后缀。它们是写给人看的样例，不带真值。 */
const ENV_TEMPLATE_SUFFIXES = [".example", ".sample", ".template"] as const;

/** 公认只装公开证书的 `.pem` 名字。其余 `.pem` 一律按私钥处理。 */
const PUBLIC_PEM_NAMES = ["cert.pem", "ca.pem", "chain.pem", "fullchain.pem"] as const;

function segments(relativePath: string): readonly string[] {
  return relativePath
    .trim()
    .replaceAll("\\", "/")
    .replace(/^\.\//, "")
    .split("/")
    .filter((part) => part !== "" && part !== ".");
}

/** 这条路径有没有一段撞在硬敏感名单上。`effect-policy` 的硬拒绝表用同一份判据，不另抄名单。 */
export function hitsHardSensitive(relativePath: string): boolean {
  const parts = segments(relativePath);
  return parts.some((rawPart) => {
    const part = rawPart.toLowerCase();
    if (part.startsWith(".env.")) {
      return !ENV_TEMPLATE_SUFFIXES.some((suffix) => part.endsWith(suffix));
    }
    if (part.endsWith(".pem")) {
      return !PUBLIC_PEM_NAMES.some((name) => part === name) && !part.includes("pub");
    }
    return HARD_SENSITIVE.some((pattern) =>
      pattern === ".env" || pattern === ".p12" || pattern === ".pfx" ? part.endsWith(pattern) : part === pattern,
    );
  });
}

const REGEX_META = /[.+?^${}()|[\]\\]/g;
const GLOBSTAR_MARK = "\0";

function escapeGitignorePattern(pattern: string): string {
  return pattern
    .replaceAll("**", GLOBSTAR_MARK)
    .replace(REGEX_META, "\\$&")
    .replaceAll("*", "[^/]*")
    .replaceAll(GLOBSTAR_MARK, ".*");
}

/**
 * 一行规则的**判据**。空行、注释和 `!` 前缀在 `parseLines` 里就分好了，
 * 这里只管「这一行配不配得上这条路径」——所以不再重判一次空行。
 */
function lineMatches(pattern: string, relativePath: string): boolean {
  const clean = pattern.trim().replace(/\/+$/, "");
  const parts = segments(relativePath);
  if (!clean.includes("/") && !clean.includes("*") && !clean.includes("?")) {
    return parts.includes(clean);
  }
  const body = clean.startsWith("/") ? clean.slice(1) : clean;
  const escaped = escapeGitignorePattern(body);
  const anchored = clean.startsWith("/") ? `^${escaped}` : `(^|/)${escaped}`;
  return new RegExp(`${anchored}($|/)`).test(parts.join("/"));
}

/**
 * 一行规则拆成「配什么」和「是不是反选」。
 *
 * 注释和空行在这里丢掉——留到匹配那一层的话，每判一条路径都要把整份
 * `.gitignore` 的注释重扫一遍。
 */
interface ParsedLine {
  readonly pattern: string;
  /** `!` 开头：把前面忽略掉的又捞回来。**捞不回硬敏感。** */
  readonly negated: boolean;
}

function parseLines(lines: readonly string[]): readonly ParsedLine[] {
  const parsed: ParsedLine[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) {
      continue;
    }
    // App 配置（`config.context.ignored`）或直接传进来的越根行拒：那是装配时写错，当场说清。
    // 授权根上的忽略文件不走到这里——`loadIgnoreFiles` 读的时候就跳过了那几行。
    if (segments(line.replace(/^!/, "")).includes("..")) {
      throw createPrologueError(
        "CONTEXT_IGNORE_INVALID",
        `An ignore rule may not point outside the authorized root: "${line}".`,
      );
    }
    parsed.push(
      Object.freeze({ pattern: line.replace(/^!/, ""), negated: line.startsWith("!") }),
    );
  }
  return parsed;
}

export function createIgnoreRules(input: {
  /** 忽略文件里的行。 */
  readonly patterns?: readonly string[];
  /** 用户或开始输入显式点名的路径。**盖不过硬敏感。** */
  readonly explicitlyAllowed?: readonly string[];
  /**
   * 默认忽略哪些目录。由装配根按 `config.context.ignored` 发下来。
   *
   * **这不是硬敏感名单**——那一份在 `HARD_SENSITIVE`，配不掉，也不
   * 从这里进来。换一个场景（写文章的仓库里没有 `node_modules`）这份
   * 会变，那一份永远不变。
   */
  readonly ignored?: readonly string[];
} = {}): IgnoreRules {
  const patterns = parseLines([...(input.ignored ?? []), ...(input.patterns ?? [])]);
  const allowed = input.explicitlyAllowed ?? [];

  const reason = (relativePath: string): string | undefined => {
    // 硬敏感先判，且**在允许名单之前**——写错的名单盖不过它。
    if (hitsHardSensitive(relativePath)) {
      return "this path is always excluded as hard-sensitive";
    }
    if (allowed.some((name) => relativePath === name || relativePath.startsWith(`${name}/`))) {
      return undefined;
    }
    /*
     * **后面的行盖前面的**，和 gitignore 一样——所以从后往前找第一条
     * 配得上的，它就是说了算的那条。找到 `!` 就是「捞回来了」。
     *
     * 从前往后找会让 `node_modules` + `!node_modules/mine` 里的那条
     * 反选永远轮不上。
     */
    for (let at = patterns.length - 1; at >= 0; at -= 1) {
      const line = patterns[at] as ParsedLine;
      if (!lineMatches(line.pattern, relativePath)) {
        continue;
      }
      return line.negated ? undefined : `ignored by rule "${line.pattern}"`;
    }
    return undefined;
  };

  return {
    isVisible: (relativePath) => reason(relativePath) === undefined,
    hiddenBecause: reason,
  };
}

/**
 * 授权根上的忽略文件，**按这个顺序**。
 *
 * 后面的盖前面的，所以 `.ignore` 排在 `.gitignore` 之后：`.gitignore` 是
 * 给 git 用的，`.ignore` 是给搜索工具用的，后者更贴近「模型该看见什么」。
 */
export const IGNORE_FILES = [".gitignore", ".ignore"] as const;

/**
 * 从授权根上读忽略文件。
 *
 * **读不到就是没有**，不是失败：绝大多数项目没有 `.ignore`，把它当失败
 * 会让一次正常的运行起不来。**一行指到根外（`../secrets`）只跳过那一行**（`W-07`）：
 * 根外本来就不在这份授权里（越根由 Host 硬拦，`C-03`），这一行管不到任何根内路径；
 * 为它让整份授权失败，等于一个写坏的 `.gitignore` 让整个项目打不开。其余行照常生效。
 */
export async function loadIgnoreFiles(
  read: (path: string) => Promise<{ readonly text: string }>,
): Promise<readonly string[]> {
  const lines: string[] = [];
  for (const name of IGNORE_FILES) {
    let text: string;
    try {
      text = (await read(name)).text;
    } catch {
      continue;
    }
    lines.push(...text.split("\n").filter((line) => !segments(line.trim().replace(/^!/, "")).includes("..")));
  }
  return Object.freeze(lines);
}
