import { createPrologueError } from "../../kernel/core/index.js";

/*
 * 折叠过的组留下的记号（私用区，和下面转义 / 字符类的记号不重叠）。外层只看得见记号，
 * 看不见组里写了什么——所以「组里有量词」要靠记号往外传。
 */
/** 组里有不定次数的重复（`*`、`+`、`{m,}`），或组本身被这样重复。 */
const UNBOUNDED = "";
/** 组里只有有界的重复（`{m,n}`），或组本身被这样重复。 */
const BOUNDED = "";
/** 组里有「至多一次」的 `?`，或组本身带 `?`。 */
const OPTIONAL = "";
/** 组里没有量词。 */
const PLAIN = "";
const MARKERS = [UNBOUNDED, BOUNDED, OPTIONAL, PLAIN];

/** 最里层的一个组，连同紧跟着的量词（含惰性 `?`）。 */
const INNERMOST_GROUP = /\(([^()]*)\)(\s*)(\*|\+|\?|\{\d+(?:,\d*)?\})?\??/;

type Repetition = "none" | "optional" | "bounded" | "unbounded";

function repetitionOf(quantifier: string | undefined): Repetition {
  if (quantifier === undefined) return "none";
  if (quantifier === "?") return "optional";
  if (quantifier === "*" || quantifier === "+") return "unbounded";
  // `{m}` 与 `{m,n}` 有界；`{m,}` 不定。
  return /^\{\d+,\}$/.test(quantifier) ? "unbounded" : "bounded";
}

function refuse(): never {
  throw createPrologueError(
    "RUNTIME_OPTIONS_INVALID",
    "That pattern nests a quantifier inside a quantified group, which can backtrack " +
      "catastrophically; rewrite it without the nested quantifier.",
  );
}

/**
 * 一个模式会不会灾难性回溯。
 *
 * **JS 正则没有超时**，所以某些嵌套量词在一条不长的行上就能把进程挂死（`L5`）。真正安全的做法是丢进
 * worker 跑并掐表；在那之前，这里从最里层的组往外一层层折叠，拒掉已知的灾难形状——一个被**不定次数**
 * 重复（`*`、`+`、`{m,}`）套住的组里：
 *
 * - 有任何重复（`*`、`+`、`{m,n}`），包括更里层组带上来的：`(a+)+`、`((a+))+`、`(?:x(a+))+`、`(?:[^/]+)+`；
 * - 有两个以上「至多一次」的 `?`：`(a?a?)+`、`(\s?\w?)+`——一段输入有指数多种拆法；
 * - 有分支 `|`，而各分支不全是首字符互不相同的纯字面串：`(a|aa)+`、`(\d|\w)+`、`(?:a|a)+`。
 *
 * 被**有界**重复（`{m}` / `{m,n}`）套住的组里有不定次数的重复也拒（`(a+){3}`）；里外都有界的放行
 * （`(\d{1,3}\.){3}`）。转义的字面字符（`\+`、`\.`）、字符类里的字符（`[+*]`）、只有一个 `?`（`https?`）、
 * 组开头的 `(?:` / `(?<名>` / 断言前缀都不算量词——`(?:https?:\/\/)+`、`(foo|bar)+` 这类正常写法不拒（`W-07`）。
 * 拒得**明确**：报错说得出为什么，而不是让人对着一个卡住的进程猜。
 */
export function assertPatternIsSafe(pattern: string): void {
  try {
    new RegExp(pattern);
  } catch {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "That pattern is not a valid regular expression.");
  }
  /*
   * 先把转义和字符类各换成一个不带元字符的记号：它们里面的 `+` / `*` / `?` / `|` / `(` 是字面字符。
   * 记号按原文区分；`\d`、`\w` 这类和字符类不是字面串，记下来，判分支时用。
   */
  const tokens = new Map<string, string>();
  const notLiteral = new Set<string>();
  const token = (text: string): string => {
    let held = tokens.get(text);
    if (held === undefined) {
      held = String.fromCharCode(0xe000 + tokens.size);
      tokens.set(text, held);
      if (text.startsWith("[") || /^\\[A-Za-z0-9]/.test(text)) notLiteral.add(held);
    }
    return held;
  };
  const isLiteralBranch = (branch: string): boolean =>
    branch.length > 0 &&
    [...branch].every((char) => !"*+?{}.^$".includes(char) && !notLiteral.has(char) && !MARKERS.includes(char));

  let shape = pattern.replace(/\\./g, token).replace(/\[(?:[^\]])*\]/g, token);
  for (let found = INNERMOST_GROUP.exec(shape); found !== null; found = INNERMOST_GROUP.exec(shape)) {
    const body = (found[1] as string).replace(/^\?(?:[:=!]|<[=!]|<[^>]*>)/, "");
    const outer = repetitionOf(found[3]);
    const unbounded = /[*+]|\{\d+,\}/.test(body) || body.includes(UNBOUNDED);
    const bounded = /\{\d+,\d+\}/.test(body) || body.includes(BOUNDED);
    const optionals = (body.match(/\?/g)?.length ?? 0) + [...body].filter((char) => char === OPTIONAL).length;
    if (outer === "unbounded") {
      const branches = body.split("|");
      const literalBranches =
        branches.length === 1 ||
        (branches.every(isLiteralBranch) && new Set(branches.map((branch) => branch[0])).size === branches.length);
      if (unbounded || bounded || optionals >= 2 || !literalBranches) refuse();
    } else if (outer === "bounded" && unbounded) {
      refuse();
    }
    const marker =
      unbounded || outer === "unbounded"
        ? UNBOUNDED
        : bounded || outer === "bounded"
          ? BOUNDED
          : optionals > 0 || outer === "optional"
            ? OPTIONAL
            : PLAIN;
    shape = shape.slice(0, found.index) + marker + shape.slice(found.index + found[0].length);
  }
}
