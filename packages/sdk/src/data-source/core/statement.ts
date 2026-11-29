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

/**
 * 一条 `WITH` 语句写不写，看它各段的领头动词：某个 CTE 体以写动词开头（`AS (DELETE …`），
 * 或 CTE 列表之后的主句是写（`…) INSERT …`）。只认段首，不扫整句——`SELECT replace(…)`
 * 里的 `replace` 是函数，不是改写。
 */
const WITH_WRITE_RE = /(?:\bas\s*(?:not\s+)?(?:materialized\s*)?\(|\))\s*(?:insert|update|delete|merge|upsert|replace\s+into)\b/i;

export function withStatementWrites(skeleton: string): boolean {
  return WITH_WRITE_RE.test(skeleton);
}

/** `EXPLAIN ANALYZE` 真的会执行后面那一句。 */
export function explainExecutes(skeleton: string): boolean {
  return /\banalyze\b/i.test(skeleton);
}

const READ_ONLY_LEADING = new Set(["select", "values", "show", "describe", "desc", "with", "explain", "pragma"]);

/**
 * 只读路径的分流：**按语句级形状分，不扫整句里的词。**
 *
 * 领头动词得是读；`WITH` 的各段不许以写开头；`EXPLAIN ANALYZE` 和 `PRAGMA x = y` 会真的改东西；
 * 结果不许写进 Host 文件。这几条只是把明显的写语句分到改写那条路上——**真正的只读保证在驱动
 * 那一侧的只读事务 / 只读连接**（见 `DataSourceDriver.read`），文本分类不是沙箱。
 */
export function assertReadOnlyStatement(skeleton: string): void {
  const first = leadingVerb(skeleton);
  if (!READ_ONLY_LEADING.has(first)) {
    throw createPrologueError(
      "DATA_SOURCE_STATEMENT_INVALID",
      "Read-only queries only allow read statements; write statements must use the mutation path.",
    );
  }
  if (first === "explain" && explainExecutes(skeleton)) {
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
  if (first === "pragma" && skeleton.includes("=")) {
    throw createPrologueError(
      "DATA_SOURCE_STATEMENT_INVALID",
      "A PRAGMA assignment changes the database; write statements must use the mutation path.",
    );
  }
  if (/\binto\s+(?:outfile|dumpfile)\b/i.test(skeleton)) {
    throw createPrologueError(
      "DATA_SOURCE_STATEMENT_INVALID",
      "Writing query results to host files is not permitted on the read-only query path.",
    );
  }
}
