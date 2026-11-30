import { createPrologueError } from "../../kernel/core/index.js";

/**
 * 会话上的一小组**给人用的元数据**：标签、收藏、标题，加一个隐私开关。
 *
 * 它们不是产品功能，是让 App 能做出列表和过滤的最小事实。
 * **界面怎么画归 App。**
 *
 * **模型写不了这里。** 让模型给自己打标签或收藏，等于让它影响人下次
 * 检索时看到什么——那是人的视野，不该由被检索的一方来调。
 */
export interface SessionMetadata {
  /** 有界的一组标签。**按加入顺序，不重复。** */
  readonly tags: readonly string[];
  readonly favorite: boolean;
  /** 人写的标题。**引擎不自动生成**——要自动生成是 App 的事。 */
  readonly title: string | undefined;
  /**
   * 隐私模式。
   *
   * 打开后推理过程和调试细节**不进对外事件**；**事件账里仍然完整**
   * ——账是审计事实，隐私开关管的是「谁看得见」，不是「发生过没有」。
   */
  readonly privacy: boolean;
}

/** 一条会话最多挂多少个标签；多出来的按加入顺序留前面这些。 */
export const MAX_TAGS = 32;
/** 一个标签最长多少字；超了截断。 */
export const MAX_TAG_CHARS = 64;
/** 标题最长多少字；超了截断。 */
export const MAX_TITLE_CHARS = 200;

/**
 * 控制字符和换行。
 *
 * 不为寻址安全——标签不进路径——是为**显示**：一个带换行的标签在任何按行画的界面里都能装成两行，
 * 看起来像两个标签。所以不拒，而是换成一个空格再收拢空白。
 */
const CONTROL_RUNS = /[\u0000-\u001F\u007F]+/g;

export const EMPTY_METADATA: SessionMetadata = Object.freeze({
  tags: Object.freeze([]),
  favorite: false,
  title: undefined,
  privacy: false,
});

/** 把一段给人看的字收成一行：控制字符与换行换成空格、去首尾空白、按字符（不拆代理对）截到上限。 */
function oneLine(value: unknown, what: string, maxChars: number): string {
  if (typeof value !== "string") {
    throw createPrologueError("SESSION_METADATA_INVALID", `A ${what} must be text.`);
  }
  const line = value.replace(CONTROL_RUNS, " ").trim();
  const chars = Array.from(line);
  return chars.length > maxChars ? chars.slice(0, maxChars).join("").trimEnd() : line;
}

/**
 * 一个标签收成什么样。
 *
 * **不用寻址片段那套规则**：那一套只认 ASCII，而这个产品的用户会用中文打标签。任何 Unicode 文字都行；
 * 换行收成空格、超长截断。收完是空的（`" "` 在界面上看不见、点不着）返回 `undefined`，由整组丢掉。
 */
export function normalizeTag(value: string): string | undefined {
  const tag = oneLine(value, "tag", MAX_TAG_CHARS);
  return tag.length === 0 ? undefined : tag;
}

/** 一整组标签：逐个收拢，去重（打两遍是一遍，人手滑不是错误），按加入顺序留前 `MAX_TAGS` 个。 */
export function normalizeTags(values: readonly string[]): readonly string[] {
  const out: string[] = [];
  for (const one of values) {
    const tag = normalizeTag(one);
    if (tag !== undefined && !out.includes(tag)) out.push(tag);
    if (out.length === MAX_TAGS) break;
  }
  return Object.freeze(out);
}

/** 标题收成一行并截断。空标题就是没有标题——不存空串，空串和「没设过」在界面上长得一样。 */
export function normalizeTitle(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const title = oneLine(value, "title", MAX_TITLE_CHARS);
  return title.length === 0 ? undefined : title;
}

/** 一次改动。没给的那几样**保持原样**，不是清空。 */
export interface SessionMetadataPatch {
  readonly tags?: readonly string[];
  readonly favorite?: boolean;
  /** 给 `null` 是清掉标题；不给是不动。 */
  readonly title?: string | null;
  readonly privacy?: boolean;
}

export function applyMetadataPatch(
  held: SessionMetadata,
  patch: SessionMetadataPatch,
): SessionMetadata {
  return Object.freeze({
    tags: patch.tags === undefined ? held.tags : normalizeTags(patch.tags),
    favorite: patch.favorite ?? held.favorite,
    title:
      patch.title === undefined
        ? held.title
        : patch.title === null
          ? undefined
          : normalizeTitle(patch.title),
    privacy: patch.privacy ?? held.privacy,
  });
}

/**
 * 隐私模式下这条事件还发不发给订阅方。
 *
 * **只影响对外事件。** 账那一侧不经过这里——事件账要完整，否则一次
 * 事后审计会发现「那段推理从来没发生过」，而它明明发生了。
 */
export function visibleUnderPrivacy<T extends { readonly type: string }>(
  event: T,
  privacy: boolean,
): T | undefined {
  if (!privacy) {
    return event;
  }
  if (event.type === "reasoning-delta") {
    // 推理过程。**整条不发**——截一半发出去还是发出去了。
    return undefined;
  }
  if (event.type === "unknown") {
    /*
     * 没读懂的原始帧。帧里可能带着对方服务端的调试字段，所以**正文
     * 不发**；但「来过一个读不懂的帧」这件事要留着——整条吞掉的话，
     * 人就查不出流里到底来过什么。
     */
    return { ...event, frame: "" } as unknown as T;
  }
  return event;
}
