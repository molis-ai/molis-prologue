import { createPrologueError } from "../../kernel/core/index.js";

/** 一个量词把它前面那一项重复几次。`{m}`（m ≥ 2）是定长重复：不放大分支数，但仍是「重复」。 */
type Repeat = "once" | "optional" | "exact" | "bounded" | "unbounded";

/** 一个组折叠完的摘要。外层只看摘要，看不见组里写了什么——所以「组里有什么」要靠摘要往外传。 */
interface GroupSummary {
  /** 组里（含更里层）有不定次数的重复（`*`、`+`、`{m,}`）。 */
  unbounded: boolean;
  /** 组里（含更里层）有有界的范围重复（`{m,n}`）。 */
  bounded: boolean;
  /** 组里（含更里层）带 `?` 的项有几个。 */
  optionals: number;
  /** 组里（含更里层）有一处分支不全是首字符互不相同的纯字面串。 */
  ambiguous: boolean;
  /** 组的最外一层：各分支是不是纯字面串；是的话首字符。 */
  readonly branches: BranchState[];
}

interface BranchState {
  /** 这一分支到目前为止全是不带量词的字面字符。 */
  literal: boolean;
  /** 第一个字面字符；空分支是 `undefined`。 */
  first: string | undefined;
  /** 有一项不带量词的字面字符——每一圈都必须走过它，是一道必经的分隔符。 */
  separator: boolean;
  empty: boolean;
}

/** 刚读到、还在等量词的那一项。 */
type Pending =
  | { readonly kind: "literal"; readonly char: string }
  | { readonly kind: "other" }
  | { readonly kind: "group"; readonly summary: GroupSummary };

function freshBranch(): BranchState {
  return { literal: true, first: undefined, separator: false, empty: true };
}

function freshGroup(): GroupSummary {
  return { unbounded: false, bounded: false, optionals: 0, ambiguous: false, branches: [freshBranch()] };
}

function refuse(): never {
  throw createPrologueError(
    "RUNTIME_OPTIONS_INVALID",
    "That pattern nests a quantifier inside a quantified group, which can backtrack " +
      "catastrophically; rewrite it without the nested quantifier.",
  );
}

/** 一组分支是不是首字符互不相同的纯字面串（只有一支时总是）。 */
function distinctLiteralBranches(branches: readonly BranchState[]): boolean {
  if (branches.length === 1) return true;
  const firsts = new Set<string>();
  for (const branch of branches) {
    if (!branch.literal || branch.empty || branch.first === undefined || firsts.has(branch.first)) return false;
    firsts.add(branch.first);
  }
  return true;
}

/** 读 `{m}` / `{m,}` / `{m,n}`。不是这几种写法的 `{` 是字面字符，交回 `undefined`。 */
function readBraces(pattern: string, at: number): { readonly repeat: Repeat; readonly end: number } | undefined {
  const found = /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(at, at + 24));
  if (found === null) return undefined;
  const min = Number(found[1]);
  const end = at + found[0].length;
  if (found[2] === undefined) return { repeat: min >= 2 ? "exact" : "once", end };
  if (found[3] === "") return { repeat: "unbounded", end };
  const max = Number(found[3]);
  return { repeat: max <= 1 ? (min === 0 ? "optional" : "once") : "bounded", end };
}

/**
 * 一个模式会不会灾难性回溯。
 *
 * **JS 正则没有超时**，所以某些嵌套量词在一条不长的行上就能把进程挂死（`L5`）。这里一遍扫描、用一个栈
 * 逐个折叠组（O(n)，模式再长也是线性），拒掉已知的灾难形状——一个被**重复**（`*`、`+`、`{m,}`、`{m}`、
 * `{m,n}`）套住的组里：
 *
 * - 有不定次数的重复（含更里层组带上来的）：`(a+)+`、`((a+))+`、`(?:x(a+))+`、`(a+){3}`；
 * - 有两个以上「至多一次」的 `?`：`(a?a?)+`、`(a?a?){20}`；
 * - 有一处分支不全是首字符互不相同的纯字面串：`(a|aa)+`、`(\d|\w)+`、`(a|a){25}`；
 * - 有有界的范围重复（`{m,n}`），而外层是不定次数重复：`(?:a{1,3})+`；外层也有界时，只在组里有一道
 *   必经的字面分隔符时放行（`(\d{1,3}\.){3}` 放行，`(\d{1,3}){3}` 拒）。
 *
 * 转义的字面字符（`\+`、`\.`）、字符类里的字符（`[+*]`）、只有一个 `?`（`https?`）、组开头的 `(?:` /
 * `(?<名>` / 断言前缀都不算量词——`(?:https?:\/\/)+`、`(foo|bar)+` 这类正常写法不拒（`W-07`）。
 *
 * **语法判据拒不全**：同一层上一串彼此重叠的不定量词（`\d*\d*\d*x`）是多项式回溯，这里不管。根本解法是把检索
 * 正则放进 worker 并掐时（或换线性引擎），见 `not-done.md`。
 */
export function assertPatternIsSafe(pattern: string): void {
  try {
    new RegExp(pattern);
  } catch {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "That pattern is not a valid regular expression.");
  }
  const stack: GroupSummary[] = [freshGroup()];
  let pending: Pending | undefined;

  const top = (): GroupSummary => stack[stack.length - 1] as GroupSummary;
  const branch = (): BranchState => {
    const branches = top().branches;
    return branches[branches.length - 1] as BranchState;
  };

  /** 把等量词的那一项连同它的量词落进当前分支。 */
  const settle = (repeat: Repeat): void => {
    const item = pending;
    pending = undefined;
    if (item === undefined) return;
    const group = top();
    const here = branch();
    const firstItem = here.empty;
    here.empty = false;
    if (item.kind === "group") {
      const inner = item.summary;
      const ambiguous = inner.ambiguous || !distinctLiteralBranches(inner.branches);
      if (repeat !== "once" && repeat !== "optional") {
        // 这个组被重复了：按组里有什么判。
        if (inner.unbounded || inner.optionals >= 2 || ambiguous) refuse();
        if (inner.bounded) {
          if (repeat === "unbounded") refuse();
          const separated = inner.branches.length === 1 && (inner.branches[0] as BranchState).separator;
          if (!separated) refuse();
        }
      }
      group.unbounded ||= inner.unbounded || repeat === "unbounded";
      group.bounded ||= inner.bounded || repeat === "bounded";
      group.optionals += inner.optionals + (repeat === "optional" ? 1 : 0);
      group.ambiguous ||= ambiguous;
      here.literal = false;
      return;
    }
    if (repeat === "unbounded") group.unbounded = true;
    if (repeat === "bounded") group.bounded = true;
    if (repeat === "optional") group.optionals += 1;
    if (item.kind === "literal" && (repeat === "once" || repeat === "exact")) {
      if (firstItem) here.first = item.char;
      if (repeat === "once") here.separator = true;
      if (repeat === "exact") here.literal = false;
      return;
    }
    here.literal = false;
  };

  for (let at = 0; at < pattern.length; at += 1) {
    const char = pattern[at] as string;
    if (char === "*" || char === "+" || char === "?" || char === "{") {
      const braces = char === "{" ? readBraces(pattern, at) : undefined;
      if (char !== "{" || braces !== undefined) {
        const repeat: Repeat = char === "?" ? "optional" : char === "{" ? (braces as { repeat: Repeat }).repeat : "unbounded";
        if (braces !== undefined) at = braces.end - 1;
        // 惰性后缀不改变回溯的形状。
        if (pattern[at + 1] === "?") at += 1;
        settle(repeat);
        continue;
      }
    }
    settle("once");
    if (char === "\\") {
      const next = pattern[at + 1] ?? "";
      at += 1;
      // `\d`、`\w`、`\b`、`\1`、`\x41`、`\u…`、`\p{…}` 这类不是一个确定的字面字符。
      pending = /[A-Za-z0-9]/.test(next) ? { kind: "other" } : { kind: "literal", char: next };
      if (/[pPu]/.test(next) && pattern[at + 1] === "{") at = pattern.indexOf("}", at);
      continue;
    }
    if (char === "[") {
      // 字符类整个是一项：里面的 `+` / `*` / `|` / `(` 都是字面字符。
      let end = at + 1;
      if (pattern[end] === "^") end += 1;
      if (pattern[end] === "]") end += 1;
      while (end < pattern.length && pattern[end] !== "]") end += pattern[end] === "\\" ? 2 : 1;
      at = end;
      pending = { kind: "other" };
      continue;
    }
    if (char === "(") {
      // 组前缀（`?:`、`?=`、`?!`、`?<=`、`?<!`、`?<名>`）不是量词。
      if (pattern[at + 1] === "?") {
        const prefix = /^\?(?::|=|!|<=|<!|<[^>]*>)/.exec(pattern.slice(at + 1, at + 1 + 256));
        if (prefix !== null) at += prefix[0].length;
      }
      stack.push(freshGroup());
      continue;
    }
    if (char === ")") {
      const closed = stack.pop() as GroupSummary;
      pending = { kind: "group", summary: closed };
      continue;
    }
    if (char === "|") {
      top().branches.push(freshBranch());
      continue;
    }
    pending = char === "." || char === "^" || char === "$" ? { kind: "other" } : { kind: "literal", char };
  }
  settle("once");
}
