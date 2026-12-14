import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { ResourceStore } from "../../resource/core/index.js";
import {
  redactDriverError,
  type DataSourceRegistry,
  type QueryBlock,
  type QueryValue,
} from "./registry.js";
import { assertParameterised, assertReadOnlyStatement } from "./statement.js";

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

/**
 * App-supplied bounds. Infinity means the driver must omit that bound.
 * 行和字节到顶是截断（`truncated: true`），不是失败；列和时间到顶是失败。
 */
export interface QueryLimits {
  readonly maxRows: number;
  readonly maxColumns: number;
  readonly maxMillis: number;
  readonly maxBytes: number;
}

export const DEFAULT_QUERY_LIMITS: QueryLimits = Object.freeze({
  maxRows: Infinity,
  maxColumns: Infinity,
  maxMillis: Infinity,
  maxBytes: Infinity,
});

/**
 * 一条游标。**是数据，不是活句柄。**
 *
 * 里面没有连接、没有驱动迭代器，只有「哪次查询、已发布的块在哪」。
 * 已发布的块是物化好的快照：重启之后、库结构变了之后照样读得出来——
 * 读的是**已发布的那几块**，不是接着往下拉。
 */
export interface QueryCursor {
  readonly queryId: string;
  readonly sourceRef: ExactRef<"data-source">;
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
export type QueryFailure = "column-limit" | "time-limit" | "driver";

/**
 * 一次查询的终态。
 *
 * 三个状态都带游标：**取消和失败都不代表已经到的块读不出来**。
 * `completed` 带 `truncated: true` 时说的是「行或字节到了上限，后面还有，
 * 只给到这儿」——是一份说清了的部分结果，不冒充整表。
 */
export type QueryOutcome =
  | { readonly state: "completed"; readonly cursor: QueryCursor; readonly truncated?: true }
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
  readonly store: Pick<ResourceStore, "stage">;
  readonly newId: () => string;
  readonly now: () => Promise<number>;
}

export interface QueryRequest {
  readonly ref: ExactRef<"data-source">;
  /**
   * 可选：这次查询绑哪份结构。给了就先核它还是当前那一份（对不上不问驱动）；
   * 不给就直接查——**不强制先 `inspect`**。
   */
  readonly fingerprint?: string;
  /** 带占位符的语句。**这一侧从头到尾不往里填东西。** */
  readonly statement: string;
  readonly params: readonly QueryValue[];
  readonly limits?: Partial<QueryLimits>;
  readonly cancelled?: () => boolean;
}

/** 读回来的一块。 */
export interface QueryBlockView {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly QueryValue[])[];
}

function encodeBlock(block: QueryBlock): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ columns: block.columns, rows: block.rows }));
}

/**
 * 把一块落成一份已发布的资源。
 *
 * 查询的每一块、改写带回来的那一份，走的都是这一条——**事件、错误、
 * 任务图里从此只有引用**，没有整段正文。
 */
export function publishBlock(
  store: Pick<ResourceStore, "stage">,
  label: string,
  block: QueryBlock,
): { readonly ref: ExactRef<"resource">; readonly byteLength: number } {
  const encoded = encodeBlock(block);
  const stage = store.stage({ mediaKind: "json", byteLength: encoded.byteLength, label });
  stage.write(encoded);
  return { ref: stage.publish().ref, byteLength: encoded.byteLength };
}

/**
 * 按引用把一块读回来。**不核结构**——核结构是游标那一侧的事。
 *
 * 一块可能大过 `maxChunkBytes`，所以得**循环到 `done`**：只读第一段
 * 的话，读回来的是一份 JSON 前缀，`JSON.parse` 当场就炸。
 */
export function readResultBlock(store: Pick<ResourceStore, "read">, ref: ExactRef<"resource">): QueryBlockView {
  const parts: Uint8Array[] = [];
  let offset = 0;
  for (;;) {
    const chunk = store.read(ref, offset);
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

/** 这一块里最多前几行塞得进剩下的字节。 */
function fitBytes(columns: readonly string[], rows: readonly (readonly QueryValue[])[], room: number): number {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (encodeBlock({ columns, rows: rows.slice(0, mid), done: false }).byteLength <= room) low = mid;
    else high = mid - 1;
  }
  return low;
}

/**
 * 跑一次有界的参数化只读查询。
 *
 * 先核能力、再核语句（给了指纹再核结构），**一关没过就一次都不问驱动**
 * ——分册那句「查询次数为零」说的就是它。过了之后每收一块就当场落进
 * Resource：行或字节到顶就截在那儿、标 `truncated`；取消或列、时间超限时，
 * **已经落下去的块照样读得出来，但这一趟不叫成功**。
 */
export async function runQuery(deps: QueryDeps, request: QueryRequest): Promise<QueryOutcome> {
  request = { ...request, ref: Object.freeze({ ...request.ref }), params: Object.freeze([...request.params]),
    ...(request.limits && { limits: { ...request.limits } }) };
  const source = deps.registry.get(request.ref);
  if (!source.truth.requested.read || !source.truth.effective.read) {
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
  const skeleton = assertParameterised({ statement: request.statement, params: request.params, dialect: source.dialect });
  assertReadOnlyStatement(skeleton, source.dialect);
  // 调用方绑了结构就先核：按一份过期的形状取出来的列，装到面板上是错位的。
  if (request.fingerprint !== undefined) deps.registry.assertFresh(request.ref, request.fingerprint);

  const {
    maxRows = DEFAULT_QUERY_LIMITS.maxRows, maxColumns = DEFAULT_QUERY_LIMITS.maxColumns,
    maxMillis = DEFAULT_QUERY_LIMITS.maxMillis, maxBytes = DEFAULT_QUERY_LIMITS.maxBytes,
  } = request.limits ?? DEFAULT_QUERY_LIMITS;
  if (![maxRows, maxColumns, maxBytes].every(value => value === Infinity || (Number.isInteger(value) && value >= 0))
    || typeof maxMillis !== "number" || !(maxMillis >= 0)) {
    throw createPrologueError("DATA_SOURCE_STATEMENT_INVALID", "Query counts must be whole, non-negative values and time cannot be negative. Omit a bound to leave it open.");
  }
  const limits = { maxRows, maxColumns, maxMillis, maxBytes };
  const queryId = deps.newId();
  const blocks: ExactRef<"resource">[] = [];
  let columns: readonly string[] = [];
  let rows = 0;
  let bytes = 0;
  const cursorOf = (): QueryCursor => ({
    queryId,
    sourceRef: request.ref,
    columns: Object.freeze([...columns]),
    blocks: Object.freeze([...blocks]),
    rows,
  });

  if (request.cancelled?.() === true) {
    // 开跑之前就取消了：**一次都不问驱动**，也就没有半份结果要交代。
    return { state: "cancelled", cursor: cursorOf() };
  }

  const current = () => {
    deps.registry.get(request.ref);
    if (request.fingerprint !== undefined) deps.registry.assertFresh(request.ref, request.fingerprint);
  };
  if (limits.maxRows === 0 || limits.maxBytes === 0) return { state: "completed", cursor: cursorOf(), truncated: true };
  const startedAt = await deps.now();
  if (request.cancelled?.()) return { state: "cancelled", cursor: cursorOf() };
  current();
  const timeout = (): QueryOutcome => ({
    state: "failed", cursor: cursorOf(), failure: "time-limit",
    why: "The query exceeded its time budget. Previously published blocks may be incomplete.",
  });
  let settled: QueryOutcome | undefined;
  try {
    const stream = driver.read({
      statement: request.statement,
      params: request.params,
      // 抄一份给驱动，好让它把 LIMIT 推到库里。**判超限的还是这一侧。**
      bounds: { maxRows: limits.maxRows, maxBytes: limits.maxBytes, maxMillis: limits.maxMillis },
    });
    for await (const block of stream) {
      if (request.cancelled?.()) return { state: "cancelled", cursor: cursorOf() };
      current();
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
      // 行和字节到顶：**截在那儿**，塞得下的那几行照样发布，然后停——不再向驱动要下一块。
      let take = block.rows.slice(0, Math.max(0, limits.maxRows - rows));
      let encoded = encodeBlock({ ...block, rows: take });
      if (bytes + encoded.byteLength > limits.maxBytes) {
        take = take.slice(0, fitBytes(block.columns, take, limits.maxBytes - bytes));
        encoded = encodeBlock({ ...block, rows: take });
      }
      const truncated = take.length < block.rows.length;
      if (take.length > 0) {
        const stage = deps.store.stage({
          mediaKind: "json",
          byteLength: encoded.byteLength,
          label: `query ${queryId} block ${String(blocks.length)}`,
        });
        stage.write(encoded);
        blocks.push(stage.publish().ref);
        rows += take.length;
        bytes += encoded.byteLength;
      }
      if (truncated || (!block.done && (rows >= limits.maxRows || bytes >= limits.maxBytes))) {
        settled = { state: "completed", cursor: cursorOf(), truncated: true };
        break;
      }
      if (block.done) break;
      // Stop before requesting another block, even if the driver would keep streaming.
      const elapsed = (await deps.now()) - startedAt;
      if (request.cancelled?.()) return { state: "cancelled", cursor: cursorOf() };
      current();
      if (elapsed > limits.maxMillis) return timeout();
    }
    // The final next() may return no block. Iterator cleanup also belongs to this query.
    const elapsed = settled?.state !== "failed" && limits.maxMillis !== Infinity ? (await deps.now()) - startedAt : 0;
    if (request.cancelled?.()) return { state: "cancelled", cursor: cursorOf() };
    current();
    if (elapsed > limits.maxMillis) return timeout();
  } catch (error) {
    if (request.cancelled?.()) return { state: "cancelled", cursor: cursorOf() };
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
 * 已发布的块是物化好的快照，**不因库里结构后来变了而作废**——读的是
 * 当时那份结果，列名就是游标上那一份。
 */
export function readQueryBlock(
  deps: { readonly store: Pick<ResourceStore, "read"> },
  cursor: QueryCursor,
  at: number,
): QueryBlockView {
  const ref = cursor.blocks[at];
  if (ref === undefined) {
    throw createPrologueError(
      "DATA_SOURCE_CURSOR_INVALID",
      `That cursor has ${String(cursor.blocks.length)} published block(s); block ${String(at)} is not one of them.`,
    );
  }
  return readResultBlock(deps.store, ref);
}
