import { createPrologueError } from "../../kernel/core/index.js";

/**
 * 工具**按需带 schema**。
 *
 * ## 为什么要有这件事
 *
 * 一份工具登记进模型的时候带着完整的 JSON Schema。一条登记几百 token，
 * 一台接了三四个 MCP 服务的 Runtime 轻易就有上百条——**每一轮都付一遍**。
 * 那笔钱没换来什么：一轮里模型真正会用的通常是两三个。
 *
 * 参照物里 Codex 的 `tool_search` 干的就是这件事。
 *
 * ## 延后的不是「不存在」
 *
 * **名字和那一句话照样进模型**，省掉的只有参数形状。这是有意的：模型
 * 看不见名字的话，它连该搜什么都不知道，而「这台机器上有没有能改日程
 * 的工具」这个问题它只能靠猜。
 *
 * 名字加一句话大约十几个 token，一份 schema 是它的几十倍——**省的是
 * 那几十倍，不是那十几个**。
 *
 * ## 闭集不延后
 *
 * 那是硬边界，不看登记怎么说。闭集是模型干活的地基：读、写、跑命令、
 * 派子 Agent——每一轮都要用，延后它等于每一轮先搜一次再干活。
 *
 * ## 没有「取过才准调」那道闩
 *
 * 模型直接调一个没取过 schema 的工具，**照常放行**。参数核对那一关本来
 * 就按真 schema 核，形状不对会当场失败并说出该长什么样——模型据此改一次
 * 就对了。
 *
 * 加那道闩要多记一本「这一轮它看过哪几份 schema」的账，而那本账**跨不过
 * 重启、也跨不过分支**：一条恢复出来的 Run 会突然「没看过」它上一轮刚用
 * 过的工具。一本会说谎的账比没有这本账坏。
 *
 * 放行要 Model 那道门也认：只列了名字的随请求一起给它（`listedTools`）。
 *
 * ## 取过的从下一次请求起照常声明
 *
 * 大多数模型不调 `tools` 里没有的名字。所以 `find-tools` 交出过形状的，
 * 之后的请求照常带上它——这只多一份声明，不拦没取过的。账记在 Run 的
 * `tools-found` 事件上，重启、分支、回放都照事件来（装配根的 `toolSpecs`）。
 */

export interface ToolSpec {
  readonly name: string;
  readonly description: string;
  readonly parameters: Readonly<Record<string, unknown>>;
}

/** 只报名字和一句话的那几条。**没有 `parameters`。** */
export interface DeferredToolNote {
  readonly name: string;
  readonly description: string;
}

export interface DeferredSplit {
  /** 这一轮带着 schema 进模型的。 */
  readonly present: readonly ToolSpec[];
  /** 这一轮只报名字和一句话的。 */
  readonly deferred: readonly DeferredToolNote[];
}

/**
 * 把这一轮的工具分成「带 schema」和「只报名字」两堆。
 *
 * `deferBeyond` 不给就是**一个都不延后**——这是默认，因为大多数装配的
 * 工具数量本来就不多，而延后是要模型多花一次调用的。
 *
 * 数的是**总数**（闭集也算），因为撑爆上下文的是总数。但延后只从闭集
 * 外面挑：闭集永远带着 schema。
 */
export function splitDeferredTools(input: {
  readonly specs: readonly ToolSpec[];
  /** 闭集那几个名字。**永远带 schema。** */
  readonly alwaysPresent: readonly string[];
  /** 超过这个数才开始延后。不给就一个都不延后。 */
  readonly deferBeyond?: number;
}): DeferredSplit {
  const beyond = input.deferBeyond;
  if (beyond === undefined || input.specs.length <= beyond) {
    return Object.freeze({ present: input.specs, deferred: Object.freeze([]) });
  }
  const closed = new Set(input.alwaysPresent);
  const present: ToolSpec[] = [];
  const deferred: DeferredToolNote[] = [];
  for (const spec of input.specs) {
    if (closed.has(spec.name)) {
      present.push(spec);
      continue;
    }
    deferred.push(Object.freeze({ name: spec.name, description: spec.description }));
  }
  /*
   * **要么全延后，要么全不延后。**
   *
   * 「留前 N 个」听起来更省事，但它要一个排序判据，而登记顺序是装配
   * 顺序——那对模型没有任何意义，却会让两台装配顺序不同的 Runtime 给
   * 模型看见不一样的工具面。
   */
  return Object.freeze({ present: Object.freeze(present), deferred: Object.freeze(deferred) });
}

/**
 * 在延后的那一堆里找，**按得分排**。
 *
 * 查询按空格拆开，每一段各自打分：名字正好是它最高，名字里有它其次，那句说明里有它再次。
 * 一段都没命中的不回；命中多、命中在名字上的排前面，同分按名册顺序。模型拼错一个词、
 * 多写一个词，照样找得到最接近的那几样，而不是一样都没有。
 * 一段都不给就是列全部——那正是「这台机器上还有什么」这个问题。
 */
export function findDeferredTools(input: {
  readonly deferred: readonly DeferredToolNote[];
  readonly specs: readonly ToolSpec[];
  readonly query: string;
  /** 最多回几条。回太多就等于没延后。 */
  readonly limit: number;
}): readonly ToolSpec[] {
  const terms = input.query
    .toLowerCase()
    .split(/\s+/)
    .filter((one) => one.length > 0);
  const byName = new Map(input.specs.map((one) => [one.name, one] as const));
  const scored: { readonly spec: ToolSpec; readonly score: number; readonly at: number }[] = [];
  input.deferred.forEach((note, at) => {
    const name = note.name.toLowerCase();
    const description = note.description.toLowerCase();
    const score = terms.reduce(
      (sum, term) => sum + (name === term ? 8 : name.includes(term) ? 4 : description.includes(term) ? 1 : 0),
      0,
    );
    if (terms.length > 0 && score === 0) {
      return;
    }
    const spec = byName.get(note.name);
    if (spec === undefined) {
      /*
       * 延后名单里有个名字，而这一轮的规格表里没有它。这只可能是这一层
       * 自己拼错了——**当场失败**，不悄悄少回一条：少回一条在模型那边
       * 看起来就是「没有这个工具」。
       */
      throw createPrologueError(
        "TOOL_REGISTRATION_INVALID",
        `"${note.name}" is listed as deferred but has no specification this turn.`,
      );
    }
    scored.push({ spec, score, at });
  });
  scored.sort((left, right) => right.score - left.score || left.at - right.at);
  return Object.freeze(scored.slice(0, input.limit).map((one) => one.spec));
}

/** Presentation defaults only. Search always considers the entire remaining visible catalog. */
export interface DiscoverySettings {
  readonly pageSize: number;
  readonly rosterSize: number;
  readonly summaryChars: number;
}
export const DEFAULT_DISCOVERY: DiscoverySettings = Object.freeze({ pageSize: 8, rosterSize: 60, summaryChars: 160 });

export function deferredRoster(
  deferred: readonly DeferredToolNote[],
  settings: DiscoverySettings = DEFAULT_DISCOVERY,
  native = false,
): string {
  const shown = deferred.slice(0, settings.rosterSize);
  const lines = shown.map(one => settings.summaryChars === 0 ? `- ${one.name}` :
    `- ${one.name}: ${firstSentence(one.description, settings.summaryChars)}`);
  const rest = deferred.length - shown.length;
  return [
    native
      ? `Initial catalog of ${deferred.length} deferred tools. Referenced tools are already loaded and excluded from further searches:`
      : `These ${String(deferred.length)} tools are available but their input shapes were left out of this turn:`,
    ...lines,
    // 列不下的那些**说出来有多少**，不是悄悄截断：悄悄截断之后模型会
    // 以为它看到的就是全部。
    ...(rest > 0 ? [`…and ${String(rest)} more; search for them by name or topic.`] : []),
  ].join("\n");
}

/** 取第一句。说明可能很长，而名册上一条只该占一行。 */
function firstSentence(description: string, chars: number): string {
  const flat = description.replace(/\s+/g, " ").trim();
  if (!Number.isFinite(chars)) return flat;
  const stop = flat.indexOf(". ");
  const cut = stop < 0 ? flat : flat.slice(0, stop + 1);
  if (cut.length <= chars) return cut;
  let end = chars - 1;
  if (end > 0 && /[\uD800-\uDBFF]/.test(cut[end - 1]!)) end--;
  return `${cut.slice(0, end)}…`;
}
