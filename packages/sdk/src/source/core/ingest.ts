import { redactPublicText, type ExactRef } from "../../kernel/core/index.js";
import { beginSourceRead, type Chunk, type IndexBuild, type SourceRegistry } from "./source.js";

/**
 * 把一份来源**摄进来**，变成可检索的资料版本。
 *
 * 本地目录和公开网页**走同一道门**：都在这一册里切块、都交给同一个
 * `build`、都按「有一块好的就切就绪指针」。分两条路的话，两边的坏块
 * 隔离、上界、取消迟早会长得不一样。
 *
 * 不拥有：索引和搜索本身（那在 `source`）、出网闸、Host 的读文件。
 */

/** 切块的上界。**一份资料不该把一次索引撑爆。** */
export interface IngestLimits {
  /** 一块最多多少字。 */
  readonly maxChunkChars: number;
  /** 一份来源最多切几块。超了只收前面那么多，回执标 `truncated`——**不静默丢，也不整份拒**。 */
  readonly maxChunks: number;
}

export const DEFAULT_INGEST_LIMITS: IngestLimits = { maxChunkChars: 2_000, maxChunks: Infinity };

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
  return takeChunks(text, origin, limits, Number.POSITIVE_INFINITY);
}

/** Stop at the caller's evidence of overflow instead of allocating every block of the file. */
export function takeChunks(text: string, origin: string, limits: IngestLimits, count: number): readonly Chunk[] {
  const maxChunkChars = Number.isFinite(limits.maxChunkChars)
    ? Math.max(1, Math.floor(limits.maxChunkChars))
    : DEFAULT_INGEST_LIMITS.maxChunkChars;
  const out: Chunk[] = [];
  const push = (body: string): void => {
    const trimmed = body.trim();
    if (trimmed.length === 0) {
      return;
    }
    out.push({ id: `${origin}#${out.length}`, text: trimmed, origin });
  };
  for (const block of text.split(/\n\s*\n/)) {
    if (out.length >= count) break;
    if (block.trim().length === 0) {
      continue;
    }
    if (block.length <= maxChunkChars) {
      push(block);
      continue;
    }
    let at = 0;
    while (at < block.length && out.length < count) {
      let end = Math.min(block.length, at + maxChunkChars);
      if (end < block.length) {
        const code = block.charCodeAt(end - 1);
        if (code >= 0xd800 && code <= 0xdbff) {
          // 守住 UTF-16 代理对边界：不把 emoji / 增补字符劈成孤立代理码元；cap=1 时带全整对防死循环。
          end = end - 1 > at ? end - 1 : Math.min(block.length, end + 1);
        }
      }
      push(block.slice(at, end));
      at = end;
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
  /**
   * 没装下全部内容：块数到了上限、后面那几份没再读；或者网页长过这次抓取读的上限、
   * 只索引了前面那一截。`build.truncated` 同样标着。装全了时不出现。
   */
  readonly truncated?: boolean;
}

/**
 * 摄入一批东西，建一版索引。
 *
 * **一次有界动作**：有进度、可取消、坏块隔离、一块好的都没有就不切就绪指针。
 * 最后那一条靠 `build`。块数到了上限就不再往下读，已经切好的照样建成一版、标 `truncated`。
 */
export async function ingest(input: {
  readonly registry: SourceRegistry;
  readonly ref: ExactRef<"source">;
  readonly items: readonly IngestItem[];
  readonly limits?: IngestLimits;
  readonly onProgress?: (progress: IngestProgress) => void;
  /** **每一份之间问一次**——一份读到一半不切断。 */
  readonly cancelled?: () => boolean;
  readonly signal?: AbortSignal;
}): Promise<IngestReceipt> {
  return ingestItems({ ...input }, beginSourceRead(input.registry, input.ref));
}

async function ingestItems(input: Parameters<typeof ingest>[0], target: ReturnType<typeof beginSourceRead>): Promise<IngestReceipt> {
  const rawLimits = input.limits ?? DEFAULT_INGEST_LIMITS;
  const limits: IngestLimits = {
    maxChunkChars: Number.isFinite(rawLimits.maxChunkChars)
      ? Math.max(1, Math.floor(rawLimits.maxChunkChars))
      : DEFAULT_INGEST_LIMITS.maxChunkChars,
    maxChunks: Number.isFinite(rawLimits.maxChunks)
      ? Math.max(0, Math.floor(rawLimits.maxChunks))
      : DEFAULT_INGEST_LIMITS.maxChunks,
  };
  const chunks: Chunk[] = [];
  const bad: { readonly id: string; readonly why: string }[] = [];
  let read = 0;
  let truncated = false;

  const stopped = (): IngestReceipt => ({
    build: { sourceRef: target.ref, revision: 0, chunks: Object.freeze([]), quarantined: Object.freeze(bad), ready: false },
    read, quarantined: bad.length, cancelled: true,
  });

  for (const [at, item] of input.items.entries()) {
    if (truncated || chunks.length >= limits.maxChunks) {
      truncated = true;
      // 装满了。后面那几份不再读——读了也进不来。
      break;
    }
    if (input.signal?.aborted || input.cancelled?.()) return stopped();
    let text: string;
    try {
      text = await item.read();
      if (input.signal?.aborted) return stopped();
    } catch (error) {
      if (input.signal?.aborted) return stopped();
      /*
       * **坏块隔离，不拖垮整源。**
       *
       * 一份读不了的文件（权限、坏字节、软链断了）不该让另外九十九
       * 份也进不来。它进隔离名单，人看得见。
       */
      bad.push({
        id: item.origin,
        why: redactPublicText(error instanceof Error ? error.message : String(error)),
      });
      input.onProgress?.({ done: at + 1, total: input.items.length, at: item.origin });
      continue;
    }
    read += 1;
    for (const chunk of takeChunks(text, item.origin, limits, limits.maxChunks - chunks.length + 1)) {
      if (chunks.length >= limits.maxChunks) {
        /*
         * **超了只收前面那么多，并且说出来。**
         *
         * 整份拒的话，一个大目录永远建不出可搜的一版；静默丢的话，搜不到的东西
         * 看起来只是「没有」。标 `truncated`，人知道后面还有没进来的。
         */
        truncated = true;
        break;
      }
      chunks.push(chunk);
    }
    input.onProgress?.({ done: at + 1, total: input.items.length, at: item.origin });
  }

  if (input.signal?.aborted) return stopped();
  target.assertCurrent();
  const build = input.registry.build({
    ref: target.ref,
    chunks,
    limits: { maxChunkChars: limits.maxChunkChars, maxChunks: limits.maxChunks },
  });
  const short = truncated || build.truncated === true;
  const allQuarantined = Object.freeze([...build.quarantined, ...bad]);
  return {
    // 隔离名单要合上：`build` 只知道它自己判出来的那些。
    build: {
      ...build,
      quarantined: allQuarantined,
      ...(short ? { truncated: true } : {}),
    },
    read,
    quarantined: allQuarantined.length,
    cancelled: false,
    ...(short ? { truncated: true } : {}),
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
  readonly signal?: AbortSignal;
  readonly fetch: (url: string, signal?: AbortSignal, assertCurrent?: () => void) => Promise<{ readonly text: string; readonly truncated: boolean }>;
  readonly limits?: IngestLimits;
  readonly onProgress?: (progress: IngestProgress) => void;
}): Promise<IngestReceipt> {
  const target = beginSourceRead(input.registry, input.ref, "web-page");
  const { fetch, url, signal } = input;
  let pageTruncated = false;
  const receipt = await ingestItems({
    ...(input.signal && { signal: input.signal }),
    registry: input.registry,
    ref: input.ref,
    items: [
      {
        origin: input.url,
        read: async () => {
          const page = await fetch(url, signal, target.assertCurrent);
          /*
           * **长网页照样进索引，只是说出来。** 整页拒的话，一篇长文档永远搜不了；
           * 前面那一截照样建成一版，回执标 `truncated`——搜的人知道后半截没进来。
           */
          pageTruncated = page.truncated;
          return page.text;
        },
      },
    ],
    ...(input.limits === undefined ? {} : { limits: input.limits }),
    ...(input.onProgress === undefined ? {} : { onProgress: input.onProgress }),
  }, target);
  return pageTruncated && receipt.truncated !== true
    ? { ...receipt, build: { ...receipt.build, truncated: true }, truncated: true }
    : receipt;
}
