import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { Chunk, IndexBuild, SourceRegistry } from "./source.js";

/**
 * 把一份来源**摄进来**，变成可检索的资料版本。
 *
 * 本地目录和公开网页**走同一道门**：都在这一册里切块、都交给同一个
 * `build`、都要「全部成功才切就绪指针」。分两条路的话，两边的坏块
 * 隔离、上界、取消迟早会长得不一样。
 *
 * 不拥有：索引和搜索本身（那在 `source`）、出网闸、Host 的读文件。
 */

/** 切块的上界。**一份资料不该把一次索引撑爆。** */
export interface IngestLimits {
  /** 一块最多多少字。 */
  readonly maxChunkChars: number;
  /** 一份来源最多切几块。**超了就是超了**，不静默丢后面的。 */
  readonly maxChunks: number;
}

export const DEFAULT_INGEST_LIMITS: IngestLimits = { maxChunkChars: 2_000, maxChunks: 500 };

/**
 * 把一段正文切成块。
 *
 * **按空行切**，切完还太长的再按长度硬切。纯按长度切会把一句话从
 * 中间劈开，而命中之后人看到的就是半句话。
 */
export function chunkText(
  text: string,
  origin: string,
  limits: IngestLimits = DEFAULT_INGEST_LIMITS,
): readonly Chunk[] {
  const out: Chunk[] = [];
  const push = (body: string): void => {
    const trimmed = body.trim();
    if (trimmed.length === 0) {
      return;
    }
    out.push({ id: `${origin}#${out.length}`, text: trimmed, origin });
  };
  for (const block of text.split(/\n\s*\n/)) {
    if (block.trim().length === 0) {
      continue;
    }
    if (block.length <= limits.maxChunkChars) {
      push(block);
      continue;
    }
    for (let at = 0; at < block.length; at += limits.maxChunkChars) {
      push(block.slice(at, at + limits.maxChunkChars));
    }
  }
  return Object.freeze(out);
}

/** 一次摄入的进度。**有进度**是这一册要求的。 */
export interface IngestProgress {
  /** 读到第几份了。 */
  readonly done: number;
  /** 一共几份。**取不到总数时是 `undefined`**，不编一个。 */
  readonly total: number | undefined;
  /** 刚读完的那一份。 */
  readonly at: string;
}

/** 一份待摄入的东西：一个文件、一页网页。 */
export interface IngestItem {
  readonly origin: string;
  /** 读它。抛出去就是**坏块**——隔离，不拖垮整源。 */
  read: () => Promise<string>;
}

export interface IngestReceipt {
  readonly build: IndexBuild;
  /** 读了几份。 */
  readonly read: number;
  /** 有几份读不了。**说出来**，不当它们不存在。 */
  readonly quarantined: number;
  /** 被取消了吗。**取消的半成品不是就绪。** */
  readonly cancelled: boolean;
}

/**
 * 摄入一批东西，建一版索引。
 *
 * **一次有界动作**：有进度、可取消、坏块隔离、失败不切就绪指针。
 * 最后那一条靠 `build`——它只在整份都成的时候才切。
 */
export async function ingest(input: {
  readonly registry: SourceRegistry;
  readonly ref: ExactRef<"source">;
  readonly items: readonly IngestItem[];
  readonly limits?: IngestLimits;
  readonly onProgress?: (progress: IngestProgress) => void;
  /** **每一份之间问一次**——一份读到一半不切断。 */
  readonly cancelled?: () => boolean;
}): Promise<IngestReceipt> {
  const limits = input.limits ?? DEFAULT_INGEST_LIMITS;
  const chunks: Chunk[] = [];
  const bad: { readonly id: string; readonly why: string }[] = [];
  let read = 0;

  for (const [at, item] of input.items.entries()) {
    if (input.cancelled?.() === true) {
      /*
       * **取消了就不建版本。**
       *
       * 拿读到一半的那几份去 `build`，切出来的东西看起来像一版完整
       * 索引——而它缺了后面全部内容，搜的人不会知道。
       */
      return {
        build: {
          sourceRef: input.ref,
          revision: 0,
          chunks: Object.freeze([]),
          quarantined: Object.freeze(bad),
          ready: false,
        },
        read,
        quarantined: bad.length,
        cancelled: true,
      };
    }
    let text: string;
    try {
      text = await item.read();
    } catch (error) {
      /*
       * **坏块隔离，不拖垮整源。**
       *
       * 一份读不了的文件（权限、坏字节、软链断了）不该让另外九十九
       * 份也进不来。它进隔离名单，人看得见。
       */
      bad.push({
        id: item.origin,
        why: error instanceof Error ? error.message : String(error),
      });
      input.onProgress?.({ done: at + 1, total: input.items.length, at: item.origin });
      continue;
    }
    read += 1;
    for (const chunk of chunkText(text, item.origin, limits)) {
      if (chunks.length >= limits.maxChunks) {
        /*
         * **超了就是超了。**
         *
         * 静默丢掉后面的话，搜不到的东西看起来只是「没有」——而它
         * 明明在源里。
         */
        throw createPrologueError(
          "SOURCE_LIMIT_EXCEEDED",
          `That source produced more than ${limits.maxChunks} chunks; nothing was indexed.`,
        );
      }
      chunks.push(chunk);
    }
    input.onProgress?.({ done: at + 1, total: input.items.length, at: item.origin });
  }

  const build = input.registry.build({
    ref: input.ref,
    chunks,
    limits: { maxChunkChars: limits.maxChunkChars, maxChunks: limits.maxChunks },
  });
  return {
    // 隔离名单要合上：`build` 只知道它自己判出来的那些。
    build: { ...build, quarantined: Object.freeze([...build.quarantined, ...bad]) },
    read,
    quarantined: bad.length,
    cancelled: false,
  };
}

/**
 * 抓一页公开网页，摄成一版资料。
 *
 * **默认不订阅**：这是一次抓取，不是一个盯着那个地址的东西。要更新
 * 就再摄一次——而那是人的决定。
 *
 * 出网走的是**同一条 `web` 通道**（`fetch` 这个 Port 背后就是那道
 * 闸）：网页地址闸（不吃回环开关、明文只给点了名的局域网主机）、重定向逐跳复核，那几条判据只有一份。
 */
export async function ingestWebPage(input: {
  readonly registry: SourceRegistry;
  readonly ref: ExactRef<"source">;
  readonly url: string;
  /** 抓一页。**装配根接上**——这一册自己出不了网。 */
  readonly fetch: (url: string) => Promise<{ readonly text: string; readonly truncated: boolean }>;
  readonly limits?: IngestLimits;
  readonly onProgress?: (progress: IngestProgress) => void;
}): Promise<IngestReceipt> {
  return ingest({
    registry: input.registry,
    ref: input.ref,
    items: [
      {
        origin: input.url,
        read: async () => {
          const page = await input.fetch(input.url);
          if (page.truncated) {
            /*
             * **截断的那一份不进索引。**
             *
             * 半页内容建出来的索引和整页的长得一模一样，而搜的人会
             * 以为「这一页里没有」——它可能就在被切掉的后半截里。
             */
            throw createPrologueError(
              "SOURCE_LIMIT_EXCEEDED",
              `That page was longer than this build will read; it was not indexed.`,
            );
          }
          return page.text;
        },
      },
    ],
    ...(input.limits === undefined ? {} : { limits: input.limits }),
    ...(input.onProgress === undefined ? {} : { onProgress: input.onProgress }),
  });
}
