import { createPrologueError, hitsHardSensitive } from "../../kernel/core/index.js";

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

export { HARD_SENSITIVE, hitsHardSensitive } from "../../kernel/core/index.js";

function segments(relativePath: string): readonly string[] {
  return relativePath
    .trim()
    .replaceAll("\\", "/")
    .replace(/^\.\//, "")
    .split("/")
    .filter((part) => part !== "" && part !== ".");
}

type GlobState =
  | Readonly<{ kind: "lit"; ch: string }>
  | Readonly<{ kind: "qmark" }>
  | Readonly<{ kind: "star" }>
  | Readonly<{ kind: "globstar" }>
  | Readonly<{ kind: "globstar-dir-enter" }>
  | Readonly<{ kind: "globstar-dir-body" }>;

type CompiledMatcher = (parts: readonly string[], joined: string) => boolean;

/** gitignore 反斜杠可转义的元字符（其余位置上的 `\` 视作 Windows 路径分隔符）。 */
const GITIGNORE_ESCAPABLE = new Set(["#", "!", "*", "?", "[", "]", "\\", " ", "/"]);

function isPathSeparatorAt(text: string, index: number): boolean {
  const ch = text[index];
  if (ch === "/") return true;
  return ch === "\\" && index + 1 < text.length && !GITIGNORE_ESCAPABLE.has(text[index + 1]!);
}

/**
 * 将单条 gitignore 模式预编译为确定性线性时间 NFA（`O(|pattern| * |path|)`），
 * 折叠连续 `**` / `**\/` 消除指数回溯 ReDoS（`L5`），且正确支持 `?` 匹配单个非斜杠字符与反斜杠转义。
 */
function compilePattern(pattern: string): CompiledMatcher {
  const clean = pattern.trim().replace(/\/+$/, "");
  if (clean === "") {
    return () => false;
  }
  if (!clean.includes("/") && !clean.includes("\\") && !clean.includes("*") && !clean.includes("?")) {
    return (parts) => parts.includes(clean);
  }
  const anchored = clean.startsWith("/");
  const body = anchored ? clean.slice(1) : clean;
  const states: GlobState[] = [];
  let i = 0;
  while (i < body.length) {
    const ch = body[i]!;
    if (ch === "\\") {
      const next = body[i + 1];
      if (next !== undefined && GITIGNORE_ESCAPABLE.has(next)) {
        states.push({ kind: "lit", ch: next });
        i += 2;
      } else if (next !== undefined) {
        states.push({ kind: "lit", ch: "/" });
        i += 1;
      } else {
        states.push({ kind: "lit", ch: "\\" });
        i += 1;
      }
      continue;
    }
    if (ch === "*") {
      let stars = 0;
      while (i < body.length && body[i] === "*") {
        stars += 1;
        i += 1;
      }
      if (stars >= 2) {
        const prev = states[states.length - 1];
        const atBoundary =
          states.length === 0 ||
          (prev?.kind === "lit" && prev.ch === "/") ||
          prev?.kind === "globstar-dir-body";
        if (atBoundary && i < body.length && isPathSeparatorAt(body, i)) {
          // 仅在段边界的 `**/` 才可匹配 0 个或多个目录段（并折叠相邻 `**/**/`）。
          while (i < body.length && isPathSeparatorAt(body, i)) i += 1;
          if (prev?.kind !== "globstar-dir-body" && prev?.kind !== "globstar") {
            states.push({ kind: "globstar-dir-enter" }, { kind: "globstar-dir-body" });
          }
        } else {
          if (prev?.kind === "star") {
            states[states.length - 1] = { kind: "globstar" };
          } else if (prev?.kind !== "globstar") {
            states.push({ kind: "globstar" });
          }
        }
      } else {
        const prev = states[states.length - 1];
        if (prev?.kind !== "star" && prev?.kind !== "globstar") {
          states.push({ kind: "star" });
        }
      }
      continue;
    }
    if (ch === "?") {
      states.push({ kind: "qmark" });
      i += 1;
      continue;
    }
    states.push({ kind: "lit", ch });
    i += 1;
  }

  const end = states.length;
  const epsilonClose = (active: Uint8Array): void => {
    for (let s = 0; s < end; s += 1) {
      if (active[s] !== 1) continue;
      const state = states[s]!;
      if (state.kind === "star" || state.kind === "globstar") {
        active[s + 1] = 1;
      } else if (state.kind === "globstar-dir-enter") {
        // `**/` 允许匹配 0 个目录段：直接跳过 enter+body 两个状态。
        active[s + 2] = 1;
      }
    }
  };

  return (_parts, joined) => {
    let curr = new Uint8Array(end + 1);
    let next = new Uint8Array(end + 1);
    curr[0] = 1;
    epsilonClose(curr);
    const len = joined.length;
    if (curr[end] === 1 && (len === 0 || joined[0] === "/")) {
      return true;
    }
    for (let pos = 0; pos < len; pos += 1) {
      const ch = joined[pos]!;
      next.fill(0);
      for (let s = 0; s < end; s += 1) {
        if (curr[s] !== 1) continue;
        const state = states[s]!;
        switch (state.kind) {
          case "lit":
            if (ch === state.ch) next[s + 1] = 1;
            break;
          case "qmark":
            if (ch !== "/") next[s + 1] = 1;
            break;
          case "star":
            if (ch !== "/") next[s] = 1;
            break;
          case "globstar":
            next[s] = 1;
            break;
          case "globstar-dir-enter":
            // 至少消费 1 个字符进入 body；若当前就是 `/` 也可立刻落到 `s + 2`。
            next[s + 1] = 1;
            if (ch === "/") next[s + 2] = 1;
            break;
          case "globstar-dir-body":
            next[s] = 1;
            if (ch === "/") next[s + 1] = 1;
            break;
        }
      }
      if (!anchored && ch === "/") {
        next[0] = 1;
      }
      epsilonClose(next);
      if (next[end] === 1 && (pos + 1 === len || joined[pos + 1] === "/")) {
        return true;
      }
      const swap = curr;
      curr = next;
      next = swap;
    }
    return false;
  };
}

/**
 * 一行规则拆成「配什么」和「是不是反选」，并在构建规则表时一次性预编译。
 *
 * 注释和空行在这里丢掉——留到匹配那一层的话，每判一条路径都要把整份
 * `.gitignore` 的注释重扫一遍。
 */
interface ParsedLine {
  readonly pattern: string;
  readonly match: CompiledMatcher;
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
    const body = line.replace(/^!/, "");
    if (segments(body).includes("..")) {
      throw createPrologueError(
        "CONTEXT_IGNORE_INVALID",
        `An ignore rule may not point outside the authorized root: "${line}".`,
      );
    }
    parsed.push(
      Object.freeze({ pattern: body, match: compilePattern(body), negated: line.startsWith("!") }),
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
    const parts = segments(relativePath);
    const joined = parts.join("/");
    for (let at = patterns.length - 1; at >= 0; at -= 1) {
      const line = patterns[at] as ParsedLine;
      if (!line.match(parts, joined)) {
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
    for (const line of text.split("\n")) {
      if (!segments(line.trim().replace(/^!/, "")).includes("..")) lines.push(line);
    }
  }
  return Object.freeze(lines);
}
