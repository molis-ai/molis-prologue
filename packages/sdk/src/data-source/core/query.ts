import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { ResourceStore } from "../../resource/core/index.js";
import {
  redactDriverError,
  type DataSourceRegistry,
  type QueryBlock,
  type QueryValue,
  type SqlDialect,
} from "./registry.js";

/**
 * 把有界行集取出来，变成一份结果资源。
 *
 * 不拥有：改写、结构登记、界面里握着的数据库游标。
 *
 * 这一册的立场是「**界面不握驱动游标**」：结果分块落进 Resource，
 * 对外只有引用和一条可序列化的游标。旧版把 JDBC 游标漏给 WebView，
 * 于是进程一重启，面板手里那个东西就指向不存在的连接——而它看起来
 * 还是好的。
 */

/** 一次查询的上限。**行、列、时间、字节都有界。** */
export interface QueryLimits {
  readonly maxRows: number;
  readonly maxColumns: number;
  readonly maxMillis: number;
  readonly maxBytes: number;
}

export const DEFAULT_QUERY_LIMITS: QueryLimits = {
  maxRows: 10_000,
  maxColumns: 128,
  maxMillis: 30_000,
  maxBytes: 4 * 1024 * 1024,
};

/**
 * 一条游标。**是数据，不是活句柄。**
 *
 * 里面没有连接、没有驱动迭代器，只有「哪次查询、绑哪份结构、已发布
 * 的块在哪」。重启之后它照样能用——照样能读的是**已发布的那几块**，
 * 不是接着往下拉。
 */
export interface QueryCursor {
  readonly queryId: string;
  readonly sourceRef: ExactRef<"data-source">;
  /** 绑这次的结构指纹。**结构变了这条游标就死了。** */
  readonly fingerprint: string;
  /** 整个结果的列名。 */
  readonly columns: readonly string[];
  /** 已发布的块，按到达顺序。**一块一份资源引用。** */
  readonly blocks: readonly ExactRef<"resource">[];
  /** 已发布的行数。**不是「这条语句一共有多少行」。** */
  readonly rows: number;
}

/**
 * 没跑完是因为什么。**分档不分字符串**——上层要按它决定「还能不能
 * 再来一次」，而按报错文本分档的代码活不过下一次改文案。
 */
export type QueryFailure = "row-limit" | "column-limit" | "byte-limit" | "time-limit" | "driver";

/**
 * 一次查询的终态。
 *
 * 三个状态都带游标：**取消和失败都不代表已经到的块读不出来**。
 * 但也只有 `completed` 是成功——半份结果不许冒充整表。
 */
export type QueryOutcome =
  | { readonly state: "completed"; readonly cursor: QueryCursor }
  | { readonly state: "cancelled"; readonly cursor: QueryCursor }
  | {
      readonly state: "failed";
      readonly cursor: QueryCursor;
      readonly failure: QueryFailure;
      /** 为什么。**已脱敏**：不含 host、账号、内部栈。 */
      readonly why: string;
    };

export interface QueryDeps {
  readonly registry: DataSourceRegistry;
  readonly store: ResourceStore;
  readonly newId: () => string;
  readonly now: () => Promise<number>;
}

export interface QueryRequest {
  readonly ref: ExactRef<"data-source">;
  /**
   * 这次查询绑哪份结构。
   *
   * **要先看过结构才能查**：拿不出指纹就说明没看过，而没看过就没有
   * 「结构变了」这个判断的基准。
   */
  readonly fingerprint: string;
  /** 带占位符的语句。**这一侧从头到尾不往里填东西。** */
  readonly statement: string;
  readonly params: readonly QueryValue[];
  readonly limits?: QueryLimits;
  readonly cancelled?: () => boolean;
}

/** 读回来的一块。 */
export interface QueryBlockView {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly QueryValue[])[];
}

/**
 * 把字符串字面量和注释挖掉，只留骨架。
 *
 * 用来数占位符和找第二条语句——`SELECT '?'` 里那个问号不是占位符，
 * `-- ;` 里那个分号也不是语句边界。
 *
 * **它不是消毒器。** 只认标准 SQL 的「两个引号表示一个引号」，不认
 * MySQL 那种反斜杠转义；引号没闭合的语句在这里会被整段吃掉。安全边界
 * 是登记时判出来的读写能力，不是这几行文本处理——把它当消毒器用，
 * 就正好掉进「方便 query 当安全边界」那个坑里。
 */
function skeletonOf(statement: string): string {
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
        if (statement[at + 1] === ch) {
          // 两个引号是一个引号，字面量还没完。
          at += 2;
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
function holesOf(skeleton: string, dialect: SqlDialect): number {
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
 * 核的是**形状**：一次一条语句、坑和参数一一对上、参数是能 round-trip
 * 的标量。核不出「这句想干什么」——那从来不是文本能回答的。
 */
function assertParameterised(input: {
  readonly statement: string;
  readonly params: readonly QueryValue[];
  readonly dialect: SqlDialect;
}): void {
  const skeleton = skeletonOf(input.statement);
  if (/;\s*\S/.test(skeleton)) {
    /*
     * 一次一条。
     *
     * **不是因为它能防注入**——是因为行数、字节数、取消这几笔账都是
     * 按「一条语句」记的：三条语句挤一次调用，`maxRows` 该算谁的？
     * 顺带堵上了「后面接一条改写」这条最老的路。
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
}

function encodeBlock(block: QueryBlock): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ columns: block.columns, rows: block.rows }));
}

/**
 * 跑一次有界的参数化只读查询。
 *
 * 先核能力、再核语句、再核结构，**这三关一关没过就一次都不问驱动**
 * ——分册那句「查询次数为零」说的就是它。过了之后每收一块就当场落进
 * Resource：取消或超限时，**已经落下去的块照样读得出来，但这一趟不叫
 * 成功**。
 */
export async function runQuery(deps: QueryDeps, request: QueryRequest): Promise<QueryOutcome> {
  const source = deps.registry.get(request.ref);
  if (!source.truth.effective.read) {
    /*
     * **请求只读而驱动读不了，当场失败。**
     *
     * 不「先试试看」——试一次就已经在库上跑了一句，而我们本来就知道
     * 它不该跑。
     */
    throw createPrologueError(
      "DATA_SOURCE_CAPABILITY_MISSING",
      "That data source cannot read; no query was sent.",
    );
  }
  const driver = deps.registry.driverFor(request.ref);
  if (typeof driver.read !== "function") {
    throw createPrologueError(
      "DATA_SOURCE_CAPABILITY_MISSING",
      "That driver does not implement read; no query was sent and no other driver was substituted.",
    );
  }
  assertParameterised({ statement: request.statement, params: request.params, dialect: source.dialect });
  // 结构对不上就没必要跑：按一份过期的形状取出来的列，装到面板上是错位的。
  deps.registry.assertFresh(request.ref, request.fingerprint);

  const limits = request.limits ?? DEFAULT_QUERY_LIMITS;
  const queryId = deps.newId();
  const blocks: ExactRef<"resource">[] = [];
  let columns: readonly string[] = [];
  let rows = 0;
  let bytes = 0;
  const cursorOf = (): QueryCursor => ({
    queryId,
    sourceRef: request.ref,
    fingerprint: request.fingerprint,
    columns: Object.freeze([...columns]),
    blocks: Object.freeze([...blocks]),
    rows,
  });

  if (request.cancelled?.() === true) {
    // 开跑之前就取消了：**一次都不问驱动**，也就没有半份结果要交代。
    return { state: "cancelled", cursor: cursorOf() };
  }

  const startedAt = await deps.now();
  let settled: QueryOutcome | undefined;
  try {
    const stream = driver.read({
      statement: request.statement,
      params: Object.freeze([...request.params]),
      // 抄一份给驱动，好让它把 LIMIT 推到库里。**判超限的还是这一侧。**
      bounds: { maxRows: limits.maxRows, maxBytes: limits.maxBytes, maxMillis: limits.maxMillis },
    });
    for await (const block of stream) {
      if (blocks.length === 0) {
        if (block.columns.length > limits.maxColumns) {
          settled = {
            state: "failed",
            cursor: cursorOf(),
            failure: "column-limit",
            why: `That result has ${String(block.columns.length)} columns; at most ${String(limits.maxColumns)} are allowed.`,
          };
          break;
        }
        columns = Object.freeze([...block.columns]);
      } else if (
        block.columns.length !== columns.length ||
        block.columns.some((name, at) => name !== columns[at])
      ) {
        /*
         * 中途换列。
         *
         * 游标对外只报一份列名——真让它过去的话，第三块的数据会按第一
         * 块的列名画到面板上，**每一格都对得上位置，每一格都是错的**。
         */
        settled = {
          state: "failed",
          cursor: cursorOf(),
          failure: "driver",
          why: "That driver changed the result columns mid-stream; the cursor can only describe one shape.",
        };
        break;
      }
      if (rows + block.rows.length > limits.maxRows) {
        settled = {
          state: "failed",
          cursor: cursorOf(),
          failure: "row-limit",
          why: `That result passed the ${String(limits.maxRows)}-row ceiling; the rows already published are not a complete answer.`,
        };
        break;
      }
      const encoded = encodeBlock(block);
      if (bytes + encoded.byteLength > limits.maxBytes) {
        settled = {
          state: "failed",
          cursor: cursorOf(),
          failure: "byte-limit",
          why: `That result passed the ${String(limits.maxBytes)}-byte ceiling; the blocks already published are not a complete answer.`,
        };
        break;
      }
      const stage = deps.store.stage({
        mediaKind: "json",
        byteLength: encoded.byteLength,
        label: `query ${queryId} block ${String(blocks.length)}`,
      });
      stage.write(encoded);
      const handle = stage.publish();
      blocks.push(handle.ref);
      rows += block.rows.length;
      bytes += encoded.byteLength;
      if (block.done) {
        break;
      }
      /*
       * 取消和超时都在**向驱动要下一块之前**判。
       *
       * 判完 `break` 出去，异步迭代器就停在这里——不需要另发一个取消
       * 信号，也不会有「已经取消了还在拉」的那一块。
       */
      if (request.cancelled?.() === true) {
        settled = { state: "cancelled", cursor: cursorOf() };
        break;
      }
      if ((await deps.now()) - startedAt > limits.maxMillis) {
        settled = {
          state: "failed",
          cursor: cursorOf(),
          failure: "time-limit",
          why: `That query passed the ${String(limits.maxMillis)}ms ceiling; the blocks already published are not a complete answer.`,
        };
        break;
      }
    }
  } catch (error) {
    // 驱动炸了，或者资源库不收了。**已经发布的块留着**，但这一趟是失败。
    return {
      state: "failed",
      cursor: cursorOf(),
      failure: "driver",
      why: redactDriverError(error),
    };
  }
  return settled ?? { state: "completed", cursor: cursorOf() };
}

/**
 * 按游标读回已发布的一块。
 *
 * **这是游标唯一能用的地方**，也就是「结构变了旧游标失效」唯一落得
 * 到实处的地方：绕开它直接按资源引用去读，读到的是一份没人核对过
 * 结构的旧结果。
 */
export function readQueryBlock(
  deps: { readonly registry: DataSourceRegistry; readonly store: ResourceStore },
  cursor: QueryCursor,
  at: number,
): QueryBlockView {
  deps.registry.assertFresh(cursor.sourceRef, cursor.fingerprint);
  const ref = cursor.blocks[at];
  if (ref === undefined) {
    throw createPrologueError(
      "DATA_SOURCE_CURSOR_INVALID",
      `That cursor has ${String(cursor.blocks.length)} published block(s); block ${String(at)} is not one of them.`,
    );
  }
  const parts: Uint8Array[] = [];
  let offset = 0;
  for (;;) {
    const chunk = deps.store.read(ref, offset);
    parts.push(chunk.bytes);
    offset += chunk.bytes.byteLength;
    if (chunk.done) {
      break;
    }
  }
  const whole = new Uint8Array(offset);
  let cut = 0;
  for (const part of parts) {
    whole.set(part, cut);
    cut += part.byteLength;
  }
  const body = JSON.parse(new TextDecoder().decode(whole)) as QueryBlockView;
  return { columns: body.columns, rows: body.rows };
}
