import { createPrologueError } from "../../kernel/core/index.js";
import type { QueryValue, SqlDialect } from "./registry.js";

/**
 * 语句的形状检查。只读查询和改写共用这一份。
 *
 * **这里的每一行都不是消毒器。** 它们回答的是「这一次调用的形状对不
 * 对」——一条语句、坑和参数一一对上、参数是能 round-trip 的标量。
 * 「这句想干什么」从来不是文本能回答的，安全边界在登记时判出来的
 * 读写能力和那条副作用门上。净室笔记里「不学把文本扫描当成数据库
 * 沙箱」说的就是别把这几行当边界。
 */

/**
 * 把字符串字面量和注释挖掉，只留骨架。
 *
 * 用来数占位符、认领头动词、找第二条语句——`SELECT '?'` 里那个问号
 * 不是占位符，`-- ;` 里那个分号也不是语句边界。
 *
 * **不需要认「两个引号表示一个引号」。** 这里只关心每个字面量**盖住
 * 哪一段**：把 `'it''s'` 读成三个引号对，切出来的是首尾相接的两个
 * 字面量，盖住的还是同一段——写过那条分支，拿四十万条随机串比过，
 * 挖出来的骨架一个字都不差。
 *
 * 不认的是 MySQL 那种反斜杠转义：`'a\' ; DROP'` 在这里会被当成字面量
 * 提前结束，于是后面那截露出来，多条语句那一关会拒掉它。**宁可误拒
 * 一条合法的 MySQL 语句**，也不放过一个看起来像第二条语句的东西。
 */
function unclosed(what: string): never {
  throw createPrologueError(
    "DATA_SOURCE_STATEMENT_INVALID",
    `That statement has an unclosed ${what}; nothing was sent to the database.`,
  );
}

function dollarTagAt(statement: string, at: number): string | undefined {
  const rest = statement.slice(at);
  const match = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(rest);
  return match?.[0];
}

export function skeletonOf(statement: string, dialect: SqlDialect): string {
  let out = "";
  let at = 0;
  while (at < statement.length) {
    const ch = statement[at];
    // Postgres E'...' or standard / MySQL single-quoted string; handle backslash escapes fail-closed.
    const isPgEscape =
      dialect === "postgres" &&
      (ch === "E" || ch === "e") &&
      statement[at + 1] === "'" &&
      (at === 0 || !/[A-Za-z0-9_$]/.test(statement[at - 1] ?? ""));
    if (isPgEscape || ch === "'" || ch === '"' || ch === "`") {
      const quote = isPgEscape ? "'" : (ch as string);
      const allowBackslash = isPgEscape || (quote === "'" && dialect === "mysql");
      at += isPgEscape ? 2 : 1;
      let closed = false;
      while (at < statement.length) {
        if (allowBackslash && statement[at] === "\\") {
          at += 2;
          continue;
        }
        if (statement[at] === quote) {
          if (statement[at + 1] === quote) {
            at += 2;
            continue;
          }
          at += 1;
          closed = true;
          break;
        }
        at += 1;
      }
      if (!closed) unclosed("quoted literal or identifier");
      // 保留引号占位（'' 表示字符串，"" 表示引号标识符），让后续语法检查能区分被挖空的引号目标与裸别名。
      out += quote === "'" ? " '' " : ' "" ';
      continue;
    }
    // Postgres dollar-quoted strings: $$...$$ or $tag$...$tag$.
    if (dialect === "postgres" && ch === "$") {
      const tag = dollarTagAt(statement, at);
      if (tag !== undefined) {
        const end = statement.indexOf(tag, at + tag.length);
        if (end < 0) unclosed("dollar-quoted string");
        at = end + tag.length;
        out += " '' ";
        continue;
      }
    }
    // SQLite bracketed identifiers: [ident]
    if (dialect === "sqlite" && ch === "[") {
      const end = statement.indexOf("]", at + 1);
      if (end < 0) unclosed("bracketed identifier");
      at = end + 1;
      out += ' "" ';
      continue;
    }
    if (ch === "-" && statement[at + 1] === "-") {
      while (at < statement.length && statement[at] !== "\n") at += 1;
      out += " ";
      continue;
    }
    // MySQL # line comment.
    if (dialect === "mysql" && ch === "#") {
      while (at < statement.length && statement[at] !== "\n") at += 1;
      out += " ";
      continue;
    }
    if (ch === "/" && statement[at + 1] === "*") {
      // MySQL executable comment /*!50000 ... */ executes its body; expose it to the skeleton!
      if (dialect === "mysql" && statement[at + 2] === "!") {
        at += 3;
        while (at < statement.length && /\d/.test(statement[at] ?? "")) at += 1;
        out += " ";
        continue;
      }
      let depth = 1;
      at += 2;
      while (at < statement.length && depth > 0) {
        if (dialect === "postgres" && statement[at] === "/" && statement[at + 1] === "*") {
          depth += 1;
          at += 2;
        } else if (statement[at] === "*" && statement[at + 1] === "/") {
          depth -= 1;
          at += 2;
        } else {
          at += 1;
        }
      }
      if (depth !== 0) unclosed("block comment");
      out += " ";
      continue;
    }
    if (dialect === "mysql" && ch === "*" && statement[at + 1] === "/") {
      at += 2;
      out += " ";
      continue;
    }
    out += ch;
    at += 1;
  }
  return out;
}

function holesOf(skeleton: string, dialect: SqlDialect): number {
  if (dialect === "postgres") {
    const seen = new Set<number>();
    for (const hit of skeleton.matchAll(/(?<![A-Za-z0-9_])\$(\d+)\b/g)) {
      const num = Number(hit[1]);
      if (num < 1) {
        throw createPrologueError(
          "DATA_SOURCE_STATEMENT_INVALID",
          "PostgreSQL parameter numbers must start at $1.",
        );
      }
      seen.add(num);
    }
    let highest = 0;
    for (const one of seen) {
      highest = Math.max(highest, one);
    }
    for (let want = 1; want <= highest; want += 1) {
      if (!seen.has(want)) {
        throw createPrologueError(
          "DATA_SOURCE_STATEMENT_INVALID",
          `That statement uses $${String(highest)} but never $${String(want)}; parameter numbers must run 1..n.`,
        );
      }
    }
    return highest;
  }
  return (skeleton.match(/\?/g) ?? []).length;
}

export function assertParameterised(input: {
  readonly statement: string;
  readonly params: readonly QueryValue[];
  readonly dialect: SqlDialect;
}): string {
  const skeleton = skeletonOf(input.statement, input.dialect);
  if (/;\s*\S/.test(skeleton)) {
    throw createPrologueError(
      "DATA_SOURCE_STATEMENT_INVALID",
      "That request carries more than one statement; run them one at a time.",
    );
  }
  const holes = holesOf(skeleton, input.dialect);
  if (holes !== input.params.length) {
    throw createPrologueError(
      "DATA_SOURCE_STATEMENT_INVALID",
      `That statement has ${String(holes)} placeholder(s) but ${String(input.params.length)} parameter(s) were given; nothing was sent to the database.`,
    );
  }
  for (let at = 0; at < input.params.length; at += 1) {
    const one = input.params[at];
    const fine =
      one === null ||
      typeof one === "string" ||
      typeof one === "boolean" ||
      (typeof one === "number" && Number.isFinite(one));
    if (!fine) {
      throw createPrologueError(
        "DATA_SOURCE_STATEMENT_INVALID",
        `Parameter ${String(at + 1)} is not a finite scalar; only string, finite number, boolean and null can be sent.`,
      );
    }
  }
  return skeleton;
}

/** 领头那个词，小写。骨架里取，所以前面的注释不算数。 */
export function leadingVerb(skeleton: string): string {
  return (/[A-Za-z_][A-Za-z0-9_$]*/.exec(skeleton)?.[0] ?? "").toLowerCase();
}

/** 改行的那几个动词。`WITH` 的主句与 CTE 体、`EXPLAIN ANALYZE` 的内句都按它判。 */
export const WRITE_VERBS: readonly string[] = ["insert", "update", "delete", "merge", "replace", "upsert"];

type PgToken =
  | { readonly kind: "word"; readonly text: string; readonly lower: string }
  | { readonly kind: "string"; readonly value: string }
  | { readonly kind: "quoted-ident" }
  | { readonly kind: "punct"; readonly text: string };

function scanPostgresTokens(sql: string): readonly PgToken[] {
  const tokens: PgToken[] = [];
  let at = 0;
  while (at < sql.length) {
    const ch = sql[at]!;
    if (/\s/.test(ch)) {
      at += 1;
      continue;
    }
    if (ch === "-" && sql[at + 1] === "-") {
      while (at < sql.length && sql[at] !== "\n") at += 1;
      continue;
    }
    if (ch === "/" && sql[at + 1] === "*") {
      let depth = 1;
      at += 2;
      while (at < sql.length && depth > 0) {
        if (sql[at] === "/" && sql[at + 1] === "*") {
          depth += 1;
          at += 2;
        } else if (sql[at] === "*" && sql[at + 1] === "/") {
          depth -= 1;
          at += 2;
        } else {
          at += 1;
        }
      }
      continue;
    }
    const isPgEscape =
      (ch === "E" || ch === "e") &&
      sql[at + 1] === "'" &&
      (at === 0 || !/[A-Za-z0-9_$]/.test(sql[at - 1] ?? ""));
    if (isPgEscape || ch === "'") {
      at += isPgEscape ? 2 : 1;
      let inner = "";
      while (at < sql.length) {
        if (isPgEscape && sql[at] === "\\") {
          inner += sql[at + 1] ?? "";
          at += 2;
          continue;
        }
        if (sql[at] === "'") {
          if (sql[at + 1] === "'") {
            inner += "'";
            at += 2;
            continue;
          }
          at += 1;
          break;
        }
        inner += sql[at]!;
        at += 1;
      }
      tokens.push({ kind: "string", value: inner });
      continue;
    }
    if (ch === '"' || ch === "`") {
      at += 1;
      while (at < sql.length) {
        if (sql[at] === ch) {
          if (sql[at + 1] === ch) {
            at += 2;
            continue;
          }
          at += 1;
          break;
        }
        at += 1;
      }
      tokens.push({ kind: "quoted-ident" });
      continue;
    }
    if (ch === "$") {
      const tag = dollarTagAt(sql, at);
      if (tag !== undefined) {
        const end = sql.indexOf(tag, at + tag.length);
        if (end < 0) {
          tokens.push({ kind: "string", value: sql.slice(at + tag.length) });
          break;
        }
        tokens.push({ kind: "string", value: sql.slice(at + tag.length, end) });
        at = end + tag.length;
        continue;
      }
    }
    if (/[A-Za-z_]/.test(ch)) {
      let end = at + 1;
      while (end < sql.length && /[A-Za-z0-9_$]/.test(sql[end]!)) end += 1;
      const text = sql.slice(at, end);
      tokens.push({ kind: "word", text, lower: text.toLowerCase() });
      at = end;
      continue;
    }
    if (ch === "|" && sql[at + 1] === "|") {
      tokens.push({ kind: "punct", text: "||" });
      at += 2;
      continue;
    }
    tokens.push({ kind: "punct", text: ch });
    at += 1;
  }
  return tokens;
}

/**
 * 仅提取 Postgres `CREATE FUNCTION` / `CREATE PROCEDURE` 顶层 `AS` 之后紧跟的函数体字面量
 * （`$$...$$` / `$tag$...$tag$` / `'...'` / `E'...'`），不误扫参数 `DEFAULT '...'` 等非函数体字面量。
 */
export function extractPostgresAsBodies(statement: string): readonly string[] {
  const tokens = scanPostgresTokens(statement);
  const bodies: string[] = [];
  let parenDepth = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    if (tok.kind === "punct") {
      if (tok.text === "(") parenDepth += 1;
      else if (tok.text === ")") parenDepth = Math.max(0, parenDepth - 1);
      continue;
    }
    if (parenDepth === 0 && tok.kind === "word" && tok.lower === "as") {
      const next = tokens[i + 1];
      if (next?.kind === "string") {
        if (next.value.trim().length > 0) bodies.push(next.value);
        i += 1;
      }
    }
  }
  return bodies;
}

const EXECUTE_STOP_WORDS = new Set(["into", "using", "end", "exception", "else", "elsif", "elseif", "when"]);

/**
 * 从 Postgres 函数/过程体内提取嵌套动态 SQL（`EXECUTE '...'` / `EXECUTE $q$...$q$` / `EXECUTE format(...)`）
 * 与嵌套匿名代码块（`DO [LANGUAGE ...] $$...$$`）的语句体，不误扫普通 `SELECT '...'` 或 `ON CONFLICT DO ...`。
 */
export function extractPostgresDynamicSqlBodies(body: string): readonly string[] {
  const tokens = scanPostgresTokens(body);
  const bodies: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    if (tok.kind !== "word") continue;
    if (tok.lower === "do") {
      let at = i + 1;
      const maybeLang = tokens[at];
      if (maybeLang?.kind === "word" && maybeLang.lower === "language") {
        at += 1;
        const langName = tokens[at];
        if (langName?.kind === "word" || langName?.kind === "quoted-ident") {
          at += 1;
        }
      }
      const next = tokens[at];
      if (next?.kind === "string") {
        if (next.value.trim().length > 0) bodies.push(next.value);
        i = at;
      }
      continue;
    }
    if (tok.lower === "execute") {
      const after = tokens[i + 1];
      if (after?.kind === "word" && (after.lower === "function" || after.lower === "procedure")) {
        continue;
      }
      let at = i + 1;
      let relDepth = 0;
      let pendingConcat: string | undefined;
      const flush = (): void => {
        if (pendingConcat !== undefined && pendingConcat.trim().length > 0) {
          bodies.push(pendingConcat);
        }
        pendingConcat = undefined;
      };
      while (at < tokens.length) {
        const cur = tokens[at]!;
        if (relDepth === 0) {
          if (cur.kind === "punct" && cur.text === ";") break;
          if (cur.kind === "word" && EXECUTE_STOP_WORDS.has(cur.lower)) break;
        }
        if (cur.kind === "punct" && cur.text === "(") {
          flush();
          relDepth += 1;
          at += 1;
          continue;
        }
        if (cur.kind === "punct" && cur.text === ")") {
          flush();
          if (relDepth === 0) break;
          relDepth -= 1;
          at += 1;
          continue;
        }
        if (cur.kind === "string") {
          pendingConcat = pendingConcat === undefined ? cur.value : `${pendingConcat}${cur.value}`;
          at += 1;
          continue;
        }
        if (cur.kind === "punct" && cur.text === "||" && pendingConcat !== undefined) {
          at += 1;
          continue;
        }
        flush();
        at += 1;
      }
      flush();
      i = at - 1;
    }
  }
  return bodies;
}

/** `WITH` 主句和 CTE 体里只读的领头动词。 */
const READ_ONLY_WITH_VERBS = new Set(["select", "values", "table"]);
const WITH_MAIN_VERBS = new Set([...READ_ONLY_WITH_VERBS, ...WRITE_VERBS, "with"]);
const MAX_WITH_DEPTH = 16;

interface WithToken {
  readonly text: string;
  readonly lower: string;
  readonly index: number;
}

function skipBalancedParens(tokens: readonly WithToken[], openAt: number): number {
  let depth = 0;
  for (let i = openAt; i < tokens.length; i += 1) {
    const text = tokens[i]!.text;
    if (text === "(") depth += 1;
    else if (text === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parseWithStatement(
  skeleton: string,
): { readonly bodies: readonly string[]; readonly mainSlice: string } | undefined {
  const tokens: WithToken[] = [];
  for (const hit of skeleton.matchAll(/[A-Za-z_][A-Za-z0-9_$]*|[(),]/g)) {
    const text = hit[0];
    tokens.push({ text, lower: text.toLowerCase(), index: hit.index ?? 0 });
  }
  if (tokens[0]?.lower !== "with") return undefined;
  let i = 1;
  if (tokens[i]?.lower === "recursive") i += 1;

  const bodies: string[] = [];
  for (;;) {
    // CTE 名（带引号的 CTE 名在骨架里已被挖成空格，这里允许省略）。
    if (
      i < tokens.length &&
      tokens[i]!.text !== "(" &&
      tokens[i]!.text !== ")" &&
      tokens[i]!.text !== "," &&
      tokens[i]!.lower !== "as"
    ) {
      i += 1;
    }
    // 可选列清单 `cte(col1, col2)`——不是 CTE 体，跳过。
    if (tokens[i]?.text === "(") {
      const closeCols = skipBalancedParens(tokens, i);
      if (closeCols < 0) return undefined;
      i = closeCols + 1;
    }
    if (tokens[i]?.lower !== "as") return undefined;
    i += 1;
    if (tokens[i]?.lower === "not") i += 1;
    if (tokens[i]?.lower === "materialized") i += 1;
    if (tokens[i]?.text !== "(") return undefined;
    const openTok = tokens[i]!;
    const closeAt = skipBalancedParens(tokens, i);
    if (closeAt < 0) return undefined;
    const closeTok = tokens[closeAt]!;
    bodies.push(skeleton.slice(openTok.index + 1, closeTok.index));
    i = closeAt + 1;

    // Postgres 可选 `SEARCH ... SET col` 与 `CYCLE ... SET col ... USING path` 子句。
    // 带引号的目标列在骨架里已被挖成空格，遇到 `,` / `(` / 主句动词 / 紧跟的 `CYCLE` 子句时不再吞掉它们。
    if (tokens[i]?.lower === "search") {
      i += 1;
      while (i < tokens.length && tokens[i]!.lower !== "set") i += 1;
      if (tokens[i]?.lower !== "set") return undefined;
      i += 1;
      const next = tokens[i];
      if (
        next !== undefined &&
        next.text !== "," &&
        next.text !== "(" &&
        !WITH_MAIN_VERBS.has(next.lower) &&
        (next.lower !== "cycle" ||
          tokens[i + 1]?.text === "," ||
          tokens[i + 1]?.text === "(" ||
          tokens[i + 1]?.lower === "cycle" ||
          WITH_MAIN_VERBS.has(tokens[i + 1]?.lower ?? ""))
      ) {
        i += 1;
      }
    }
    if (tokens[i]?.lower === "cycle") {
      i += 1;
      while (i < tokens.length && tokens[i]!.lower !== "using") i += 1;
      if (tokens[i]?.lower !== "using") return undefined;
      i += 1;
      const next = tokens[i];
      if (
        next !== undefined &&
        next.text !== "," &&
        next.text !== "(" &&
        !WITH_MAIN_VERBS.has(next.lower)
      ) {
        i += 1;
      }
    }

    if (tokens[i]?.text === ",") {
      i += 1;
      continue;
    }
    break;
  }

  if (bodies.length === 0 || i >= tokens.length) return undefined;
  return { bodies, mainSlice: skeleton.slice(tokens[i]!.index) };
}

function withQuerySliceWrites(slice: string, depth: number): boolean {
  if (depth > MAX_WITH_DEPTH) return true;
  const unwrapped = slice.replace(/^[\s(]+/, "");
  const lead = leadingVerb(unwrapped);
  if (lead === "") return true;
  if (lead === "with") return withStatementWrites(unwrapped, depth + 1);
  return WRITE_VERBS.includes(lead) || !READ_ONLY_WITH_VERBS.has(lead);
}

/**
 * 拆一条 `WITH` 语句：严格按 `WITH [RECURSIVE] [name] [(cols)] AS [[NOT] MATERIALIZED] (body) [SEARCH|CYCLE ...] (, ...)* main`
 * 解析深度 0 的 CTE 列表，把列清单和 CTE 体区分开，把逗号后的 CTE 名（哪怕叫 `table` / `select`）和主句区分开，
 * 并递归检查嵌套 `WITH` 和多层括号包起来的写 CTE 体。解析失败一律 fail-closed 当写处理。
 */
export function withStatementWrites(skeleton: string, depth = 0): boolean {
  if (depth > MAX_WITH_DEPTH) return true;
  const parsed = parseWithStatement(skeleton);
  if (parsed === undefined) return true;
  if (parsed.bodies.some((body) => withQuerySliceWrites(body, depth + 1))) return true;
  return withQuerySliceWrites(parsed.mainSlice, depth + 1);
}

function unwrapOuterParens(slice: string): string {
  let current = slice.trim();
  while (current.startsWith("(") && current.endsWith(")")) {
    let depth = 0;
    let wrapsWhole = true;
    for (let i = 0; i < current.length; i += 1) {
      const ch = current[i];
      if (ch === "(") depth += 1;
      else if (ch === ")") {
        depth -= 1;
        if (depth === 0 && i < current.length - 1) {
          wrapsWhole = false;
          break;
        }
        if (depth < 0) {
          wrapsWhole = false;
          break;
        }
      }
    }
    if (!wrapsWhole || depth !== 0) break;
    current = current.slice(1, -1).trim();
  }
  return current;
}

/**
 * 跟在 `into` 后面时不可能启动 `SELECT ... INTO <target>` 目标表/变量的词或符号：
 * 子句边界、列表分隔、比较与算术运算符、排序/分组/条件关键字。
 * 注意带引号的目标表（例如 `SELECT * INTO "from"`）在骨架里已保留为 `""`，不在此表内，仍会被严拦。
 */
const SELECT_INTO_NON_TARGET_NEXT = new Set([
  ",", ";", ")",
  "from", "where", "group", "having", "window", "order", "limit", "offset", "fetch", "for",
  "union", "intersect", "except", "as", "join", "inner", "left", "right", "full", "cross",
  "natural", "outer", "on", "using", "returning",
  "+", "-", "*", "/", "%", "=", "!", "<", ">", "|", "&", "~", "^", ":",
  "is", "in", "not", "and", "or", "like", "ilike", "similar", "between",
  "asc", "desc", "nulls", "collate", "when", "then", "else", "end", "over", "filter", "within",
]);

/**
 * 语法感知的顶层 `SELECT ... INTO` 检测：只认主句顶层（括号深度 0）作为子句的 `INTO`，
 * 放行裸列名（`SELECT into FROM t` / `WHERE into = 1`）、带或不带 `AS` 的别名（`SELECT a AS into FROM t` / `SELECT a into FROM t`）、
 * 点分字段（`rec.into` / `into.id`）、含 `$` 标识符及子查询内合法用法，
 * 仍严拦顶层 `SELECT ... INTO target_table`（含带引号表名与 `TEMP/UNLOGGED/TABLE/@var`）及 `WITH ... SELECT ... INTO target_table`。
 */
function selectHasTopLevelInto(skeleton: string, depth = 0): boolean {
  if (depth > MAX_WITH_DEPTH) return true;
  const unwrapped = unwrapOuterParens(skeleton);
  const lead = leadingVerb(unwrapped);
  if (lead === "with") {
    const parsed = parseWithStatement(unwrapped);
    if (parsed === undefined) return true;
    return selectHasTopLevelInto(parsed.mainSlice, depth + 1);
  }
  if (lead !== "select") return false;
  const tokens: { readonly text: string; readonly lower: string }[] = [];
  for (const hit of unwrapped.matchAll(/[\p{ID_Start}_$][\p{ID_Continue}$]*|""|''|\S/gu)) {
    const text = hit[0];
    tokens.push({ text, lower: text.toLowerCase() });
  }
  let parenDepth = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    if (tok.text === "(") {
      parenDepth += 1;
      continue;
    }
    if (tok.text === ")") {
      parenDepth = Math.max(0, parenDepth - 1);
      continue;
    }
    if (parenDepth === 0 && tok.lower === "into") {
      const prev = tokens[i - 1]?.lower;
      const next = tokens[i + 1]?.lower;
      if (prev === "as" || prev === "." || next === ".") {
        continue;
      }
      if (next === undefined || SELECT_INTO_NON_TARGET_NEXT.has(next)) {
        continue;
      }
      return true;
    }
  }
  return false;
}

/** `EXPLAIN` 后面、内句之前可能出现的关键字（MySQL / SQLite / Postgres 的不带括号写法）。 */
const EXPLAIN_OPTION_WORDS = new Set([
  "analyze", "analyse", "verbose", "extended", "partitions", "format", "json", "tree", "traditional",
  "query", "plan", "for", "connection",
]);

/** Postgres `EXPLAIN (ANALYZE false|0|off)` 明确关闭实际执行的布尔字面量（仅认裸值，不猜引号串）。 */
const EXPLAIN_FALSY_VALUES = new Set(["false", "0", "off"]);

function parenExplainAnalyzes(parenOptions: string): boolean {
  for (const rawItem of parenOptions.split(",")) {
    const item = rawItem.trim();
    if (item.length === 0) continue;
    const match = /^analy[sz]e(?:\s+([\s\S]+))?$/i.exec(item);
    if (match === null) continue;
    const value = match[1]?.trim().toLowerCase();
    if (value === undefined || !EXPLAIN_FALSY_VALUES.has(value)) {
      return true;
    }
  }
  return false;
}

/**
 * 拆一条 `EXPLAIN`：选项里有没有会真的执行内句的 `ANALYZE` / `ANALYSE`，以及内句本身。
 *
 * 选项可以是括号组（`EXPLAIN (ANALYSE, BUFFERS) …`；`ANALYZE false|0|off` 明确不执行）或一串关键字
 * （`EXPLAIN ANALYZE VERBOSE …`）；第一个不是选项关键字的词起就是内句。未闭合括号 fail-closed。
 */
export function explainParts(skeleton: string): { readonly executes: boolean; readonly inner: string } {
  let body = skeleton.replace(/^\s*explain\b/i, "").trimStart();
  let executes = false;
  if (body.startsWith("(")) {
    const close = body.indexOf(")");
    if (close < 0) {
      return { executes: /\banaly[sz]e\b/i.test(body), inner: "" };
    }
    executes = parenExplainAnalyzes(body.slice(1, close));
    body = body.slice(close + 1);
  }
  const innerAt = [...body.matchAll(/[A-Za-z_]+/g)]
    .find((hit) => !EXPLAIN_OPTION_WORDS.has(hit[0].toLowerCase()))?.index;
  const inner = innerAt === undefined ? "" : body.slice(innerAt);
  const bareOptions = innerAt === undefined ? body : body.slice(0, innerAt);
  if (/\banaly[sz]e\b/i.test(bareOptions)) {
    executes = true;
  }
  return { executes, inner };
}

/**
 * 带参数（`PRAGMA name(arg)`）时也只读的那几个 SQLite PRAGMA。其余带参数或赋值（`= x`）的一律按写算。
 * `schema_version` / `user_version` 不在这里：它们不带参数是读，带了就是改。
 */
const READ_ONLY_ARG_PRAGMAS = new Set([
  "table_info", "table_xinfo", "index_list", "index_info", "index_xinfo", "foreign_key_list",
  "database_list", "collation_list", "compile_options", "function_list", "pragma_list", "table_list",
]);

/** 不带参数也会改库状态或触盘的 SQLite PRAGMA。 */
const SIDE_EFFECT_PRAGMAS = new Set([
  "optimize",
  "wal_checkpoint",
  "incremental_vacuum",
  "shrink_memory",
]);

/** `PRAGMA [schema.]name(arg)` 或 `PRAGMA [schema.]name = x` 会改库吗。 */
export function pragmaWrites(skeleton: string): boolean {
  const match = /^\s*pragma\s+(?:[A-Za-z_][A-Za-z0-9_]*\s*\.\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*([(=])?/i.exec(skeleton);
  if (match === null) return true;
  const name = (match[1] ?? "").toLowerCase();
  if (SIDE_EFFECT_PRAGMAS.has(name)) return true;
  const takesArgument = match[2] !== undefined;
  return takesArgument && !READ_ONLY_ARG_PRAGMAS.has(name);
}

const READ_ONLY_LEADING = new Set(["select", "values", "show", "describe", "desc", "with", "explain", "pragma"]);

// SQLite treats non-ASCII characters as identifier letters. Represent the whole name like
// a quoted identifier for keyword checks. A BOM at the start of a token is whitespace.
function sqliteKeywordSkeleton(skeleton: string): string {
  const nonAscii = /\P{ASCII}/u;
  if (!nonAscii.test(skeleton)) return skeleton;
  return skeleton.replace(/\uFEFF|[A-Za-z_\P{ASCII}][A-Za-z0-9_$\P{ASCII}]*/gu, (token) => {
    if (token === "\uFEFF") return " ";
    return nonAscii.test(token) ? ' "" ' : token;
  });
}

/**
 * 只读路径的分流：**按语句级形状分，不扫整句里的词。**
 *
 * 领头动词得是读；`WITH` 的主句和各 CTE 体不许以写开头；`EXPLAIN ANALYZE` / `EXPLAIN (ANALYSE …)`
 * 和带参数或赋值的 PRAGMA（只读名单之外）会真的改东西；结果不许写进 Host 文件。这几条只是把明显的写
 * 语句分到改写那条路上——**真正的只读保证在驱动那一侧以只读方式打开的连接**（见
 * `DataSourceDriver.read`），文本分类不是沙箱。
 */
export function assertReadOnlyStatement(skeleton: string, dialect?: SqlDialect): void {
  const first = leadingVerb(skeleton);
  if (!READ_ONLY_LEADING.has(first)) {
    throw createPrologueError(
      "DATA_SOURCE_STATEMENT_INVALID",
      "Read-only queries only allow read statements; write statements must use the mutation path.",
    );
  }
  if (first === "explain" && explainParts(skeleton).executes) {
    throw createPrologueError(
      "DATA_SOURCE_STATEMENT_INVALID",
      "EXPLAIN ANALYZE executes the statement and is not permitted on the read-only query path.",
    );
  }
  if (first === "with" && withStatementWrites(skeleton)) {
    throw createPrologueError(
      "DATA_SOURCE_STATEMENT_INVALID",
      "That WITH statement writes; write statements must use the mutation path.",
    );
  }
  if (first === "pragma" && pragmaWrites(skeleton)) {
    throw createPrologueError(
      "DATA_SOURCE_STATEMENT_INVALID",
      "That PRAGMA changes the database; write statements must use the mutation path.",
    );
  }
  const intoSkeleton = dialect === "sqlite" ? sqliteKeywordSkeleton(skeleton) : skeleton;
  if (/(?<![\p{ID_Continue}$])into\s+(?:outfile|dumpfile)(?![\p{ID_Continue}$])/iu.test(intoSkeleton)) {
    throw createPrologueError(
      "DATA_SOURCE_STATEMENT_INVALID",
      "Writing query results to host files is not permitted on the read-only query path.",
    );
  }
  if ((first === "select" || first === "with") && selectHasTopLevelInto(intoSkeleton)) {
    throw createPrologueError(
      "DATA_SOURCE_STATEMENT_INVALID",
      "SELECT INTO writes a new table and is not permitted on the read-only query path.",
    );
  }
}
