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

function skeletonOf(statement: string, dialect: SqlDialect): string {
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
      out += " ";
      continue;
    }
    // Postgres dollar-quoted strings: $$...$$ or $tag$...$tag$.
    if (dialect === "postgres" && ch === "$") {
      const tag = dollarTagAt(statement, at);
      if (tag !== undefined) {
        const end = statement.indexOf(tag, at + tag.length);
        if (end < 0) unclosed("dollar-quoted string");
        at = end + tag.length;
        out += " ";
        continue;
      }
    }
    // SQLite bracketed identifiers: [ident]
    if (dialect === "sqlite" && ch === "[") {
      const end = statement.indexOf("]", at + 1);
      if (end < 0) unclosed("bracketed identifier");
      at = end + 1;
      out += " ";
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
  return (/[A-Za-z_]+/.exec(skeleton)?.[0] ?? "").toLowerCase();
}

/** 改行的那几个动词。`WITH` 的主句与 CTE 体、`EXPLAIN ANALYZE` 的内句都按它判。 */
export const WRITE_VERBS: readonly string[] = ["insert", "update", "delete", "merge", "replace", "upsert"];

/** `WITH` 的 CTE 列表之后，主句可能以这些词领头。 */
const MAIN_STATEMENT_VERBS = new Set([...WRITE_VERBS, "select", "values", "table"]);

/**
 * 拆一条 `WITH` 语句：每个括号组（CTE 体、列清单）的领头词，和 CTE 列表之后括号深度 0 处的主句动词。
 *
 * 主句是「某个括号组关上之后、深度 0 处第一个能当主句的词」：`RECURSIVE`、`AS`、`MATERIALIZED`、
 * `SEARCH … SET …`、`CYCLE … USING …` 都不是主句动词，自然被跳过。找不到主句就是 `undefined`。
 */
function withParts(skeleton: string): { readonly groupLeads: readonly string[]; readonly main: string | undefined } {
  const groupLeads: string[] = [];
  let main: string | undefined;
  let depth = 0;
  let groupStart = -1;
  let closedOne = false;
  const words = /[A-Za-z_][A-Za-z0-9_]*|[()]/g;
  for (const hit of skeleton.matchAll(words)) {
    const token = hit[0];
    if (token === "(") {
      if (depth === 0) groupStart = (hit.index ?? 0) + 1;
      depth += 1;
      continue;
    }
    if (token === ")") {
      depth = Math.max(0, depth - 1);
      if (depth === 0 && groupStart >= 0) {
        groupLeads.push(leadingVerb(skeleton.slice(groupStart, hit.index)));
        groupStart = -1;
        closedOne = true;
      }
      continue;
    }
    if (depth === 0 && closedOne && main === undefined && MAIN_STATEMENT_VERBS.has(token.toLowerCase())) {
      main = token.toLowerCase();
    }
  }
  return { groupLeads, main };
}

/**
 * 一条 `WITH` 语句写不写：CTE 列表之后的主句以写动词领头，或某个 CTE 体以写动词领头（`AS (DELETE …`）。
 * 只认段首，不扫整句——`SELECT replace(…)` 里的 `replace` 是函数，不是改写。找不到主句按写算。
 */
export function withStatementWrites(skeleton: string): boolean {
  const { groupLeads, main } = withParts(skeleton);
  return main === undefined || WRITE_VERBS.includes(main) || groupLeads.some((lead) => WRITE_VERBS.includes(lead));
}

/** `EXPLAIN` 后面、内句之前可能出现的关键字（MySQL / SQLite / Postgres 的不带括号写法）。 */
const EXPLAIN_OPTION_WORDS = new Set([
  "analyze", "analyse", "verbose", "extended", "partitions", "format", "json", "tree", "traditional",
  "query", "plan", "for", "connection",
]);

/**
 * 拆一条 `EXPLAIN`：选项里有没有 `ANALYZE` / `ANALYSE`（会真的执行内句），以及内句本身。
 *
 * 选项可以是括号组（`EXPLAIN (ANALYSE, BUFFERS) …`）或一串关键字（`EXPLAIN ANALYZE VERBOSE …`）；
 * 第一个不是选项关键字的词起就是内句。
 */
export function explainParts(skeleton: string): { readonly executes: boolean; readonly inner: string } {
  let body = skeleton.replace(/^\s*explain\b/i, "").trimStart();
  let options = "";
  if (body.startsWith("(")) {
    const close = body.indexOf(")");
    options = close < 0 ? body : body.slice(1, close);
    body = close < 0 ? "" : body.slice(close + 1);
  }
  const innerAt = [...body.matchAll(/[A-Za-z_]+/g)]
    .find((hit) => !EXPLAIN_OPTION_WORDS.has(hit[0].toLowerCase()))?.index;
  const inner = innerAt === undefined ? "" : body.slice(innerAt);
  options += ` ${innerAt === undefined ? body : body.slice(0, innerAt)}`;
  return { executes: /\banaly[sz]e\b/i.test(options), inner };
}

/**
 * 带参数（`PRAGMA name(arg)`）时也只读的那几个 SQLite PRAGMA。其余带参数或赋值（`= x`）的一律按写算。
 * `schema_version` / `user_version` 不在这里：它们不带参数是读，带了就是改。
 */
const READ_ONLY_ARG_PRAGMAS = new Set([
  "table_info", "table_xinfo", "index_list", "index_info", "index_xinfo", "foreign_key_list",
  "database_list", "collation_list", "compile_options", "function_list", "pragma_list", "table_list",
]);

/** `PRAGMA [schema.]name(arg)` 或 `PRAGMA [schema.]name = x` 会改库吗。 */
export function pragmaWrites(skeleton: string): boolean {
  const match = /^\s*pragma\s+(?:[A-Za-z_][A-Za-z0-9_]*\s*\.\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*([(=])?/i.exec(skeleton);
  if (match === null) return true;
  const takesArgument = match[2] !== undefined;
  return takesArgument && !READ_ONLY_ARG_PRAGMAS.has((match[1] ?? "").toLowerCase());
}

const READ_ONLY_LEADING = new Set(["select", "values", "show", "describe", "desc", "with", "explain", "pragma"]);

/**
 * 只读路径的分流：**按语句级形状分，不扫整句里的词。**
 *
 * 领头动词得是读；`WITH` 的主句和各 CTE 体不许以写开头；`EXPLAIN ANALYZE` / `EXPLAIN (ANALYSE …)`
 * 和带参数或赋值的 PRAGMA（只读名单之外）会真的改东西；结果不许写进 Host 文件。这几条只是把明显的写
 * 语句分到改写那条路上——**真正的只读保证在驱动那一侧以只读方式打开的连接**（见
 * `DataSourceDriver.read`），文本分类不是沙箱。
 */
export function assertReadOnlyStatement(skeleton: string): void {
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
  if (/\binto\s+(?:outfile|dumpfile)\b/i.test(skeleton)) {
    throw createPrologueError(
      "DATA_SOURCE_STATEMENT_INVALID",
      "Writing query results to host files is not permitted on the read-only query path.",
    );
  }
}
