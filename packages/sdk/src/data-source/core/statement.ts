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
export function skeletonOf(statement: string): string {
  let out = "";
  let at = 0;
  while (at < statement.length) {
    const ch = statement[at];
    if (ch === "'" || ch === '"' || ch === "`") {
      at += 1;
      while (at < statement.length) {
        if (statement[at] !== ch) {
          at += 1;
          continue;
        }
        at += 1;
        break;
      }
      out += " ";
      continue;
    }
    if (ch === "-" && statement[at + 1] === "-") {
      while (at < statement.length && statement[at] !== "\n") {
        at += 1;
      }
      out += " ";
      continue;
    }
    if (ch === "/" && statement[at + 1] === "*") {
      at += 2;
      while (at < statement.length && !(statement[at] === "*" && statement[at + 1] === "/")) {
        at += 1;
      }
      at += 2;
      out += " ";
      continue;
    }
    out += ch;
    at += 1;
  }
  return out;
}

/**
 * 这句里有几个坑，编号对不对得上。
 *
 * **只认两种占位法**：Postgres 的 `$1`，其余方言的 `?`。要具名参数
 * 就得改这里——比让每家 App 自己发明一套好，那样最后总有一家是拼的。
 */
export function holesOf(skeleton: string, dialect: SqlDialect): number {
  if (dialect === "postgres") {
    const seen = new Set<number>();
    for (const hit of skeleton.matchAll(/\$(\d+)/g)) {
      seen.add(Number(hit[1]));
    }
    let highest = 0;
    for (const one of seen) {
      highest = Math.max(highest, one);
    }
    /*
     * `$1, $1, $3` 这种：最大编号是 3，但只给了两个坑。**按最大编号
     * 要参数**，缺的那个当场说出来——不然驱动会拿到一个 `undefined`。
     */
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

/**
 * 出库前把语句和参数核一遍。
 *
 * 核的是**形状**。核不出「这句想干什么」。
 */
export function assertParameterised(input: {
  readonly statement: string;
  readonly params: readonly QueryValue[];
  readonly dialect: SqlDialect;
}): string {
  const skeleton = skeletonOf(input.statement);
  if (/;\s*\S/.test(skeleton)) {
    /*
     * 一次一条。
     *
     * **不是因为它能防注入**——是因为行数、字节数、影响上限、取消这
     * 几笔账都是按「一条语句」记的：三条语句挤一次调用，`maxRows`
     * 该算谁的？顺带堵上了「后面接一条改写」这条最老的路。
     */
    throw createPrologueError(
      "DATA_SOURCE_STATEMENT_INVALID",
      "That request carries more than one statement; run them one at a time.",
    );
  }
  const holes = holesOf(skeleton, input.dialect);
  if (holes !== input.params.length) {
    /*
     * 参数比坑多，多出来的那几个只能是已经拼进语句里了；参数比坑少，
     * 驱动会拿到一个空洞。**两边都在出库之前失败。**
     */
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
