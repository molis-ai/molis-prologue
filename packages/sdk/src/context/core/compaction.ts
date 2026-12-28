import type { UsageReceipt } from "../../model/core/index.js";
import { createPrologueError } from "../../kernel/core/index.js";
import { boundaryNonce, contextItem, workingSnapshotText, wrapGeneratedSummary, type ContextItem } from "./provenance.js";
import { packContext, type ContextPack } from "./pack.js";
import type { TokenCounter } from "./budget.js";
import type { SegmentLimits } from "./segment-limits.js";
import { wrapPage, wrapSegment, wrapTitles, type StretchLabel, type StretchTitle } from "./stretch-text.js";

/**
 * 压缩用一份摘要替换**模型看见的旧段**。
 *
 * 它不删 Session 里已经落账的消息、工具调用和结束原因——那是审计事实。
 * 压缩改的是下一次请求的前缀，不是历史。
 */
export interface CompactionInput {
  readonly items: readonly ContextItem[];
  /** 从这一条开始的原文保留下来。它之前的换成摘要。 */
  readonly firstKept: number;
  /** 摘要正文。**它是数据**，按来源与权限处理，不得提权。 */
  readonly summary: string;
  readonly windowTokens: number;
  readonly counter: TokenCounter;
}

export interface CompactionReceipt {
  /** 新前缀。原子切换的结果——**要么完全是它，要么完全是旧包**。 */
  readonly pack: ContextPack;
  /** 换掉了多少条原文。 */
  readonly replaced: number;
  /** 旧包的指纹。用来让本地 Prompt cache 失效。 */
  readonly previousFingerprint: string;
}

/**
 * 新前缀必须仍然含有的东西。
 *
 * 少了任何一样，模型就会在**不知道自己少了什么**的情况下继续干活：
 * 不知道当前档位、不知道有一笔还没批的写入、不知道那份必需引用。
 */
export interface CompactionInvariants {
  /** 当前档位所需的说明条目。 */
  readonly postureItems: readonly ContextItem[];
  /** 待处理副作用与等待。 */
  readonly pendingItems: readonly ContextItem[];
  /** 必需引用。**放不下就整包失败**，不偷偷丢。 */
  readonly requiredItems: readonly ContextItem[];
}

/**
 * 压缩一次。
 *
 * 这个函数**不改任何东西**：它返回一个新包。切换是否原子由调用方保证
 * ——它拿到新包才替换，中间失败就还用旧包。这样「半新半旧」在结构上
 * 就不可能出现。
 */
export function compact(
  input: CompactionInput,
  invariants: CompactionInvariants,
  previous: ContextPack,
): CompactionReceipt {
  if (!Number.isInteger(input.firstKept) || input.firstKept < 0 || input.firstKept > input.items.length) {
    throw createPrologueError("CONTEXT_COMPACTION_INVALID", "firstKept is out of range.");
  }
  if (input.summary.trim().length < 1) {
    // 空摘要等于「把旧段删了什么也不留」。那不是压缩，是丢历史。
    throw createPrologueError(
      "CONTEXT_COMPACTION_INVALID",
      "A compaction needs a summary; dropping the old prefix without one is not compaction.",
    );
  }

  const kept = input.items.slice(input.firstKept);
  const replaced = input.firstKept;

  // 摘要**按数据入包**。它是模型自己写的东西，不能因为我们把它叫做
  // 「摘要」就当成指令。
  //
  // 来源用 `cross-session`：来源种类是闭集，而需求把「读回来的标题和
  // 摘要」明确归在这一类里。**不为摘要新开一种来源**——那会让闭集
  // 变成一个可以随需要加一格的清单。
  const summaryItem = contextItem({
    source: "cross-session",
    origin: "compaction",
    text: input.summary,
    required: true,
  });

  // 不变量先进包，且都标必需。放不下就整包失败——**这正是我们要的**：
  // 发一个少了档位说明的请求，比不发更坏。
  const merged = dedupe([
    ...invariants.postureItems,
    ...invariants.pendingItems,
    ...invariants.requiredItems,
    summaryItem,
    ...kept,
  ]);

  const pack = packContext({
    items: merged,
    windowTokens: input.windowTokens,
    counter: input.counter,
  });

  assertInvariantsHeld(pack, invariants);

  return { pack, replaced, previousFingerprint: previous.fingerprint };
}

/** 同一条文字进两次没意义，而且会让指纹随重复次数变化。 */
function dedupe(items: readonly ContextItem[]): readonly ContextItem[] {
  const seen = new Set<string>();
  const out: ContextItem[] = [];
  for (const item of items) {
    const key = `${item.source}\0${item.text}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * 新包成型之后再核一遍。
 *
 * 前面已经把不变量标成必需了，`packContext` 放不下必需项时会失败。这里
 * 是第二道：**万一将来有人改了打包规则**，这条仍然会红。
 */
export function assertInvariantsHeld(pack: ContextPack, invariants: CompactionInvariants): void {
  const texts = new Set(pack.items.map((item) => item.text));
  for (const [what, required] of [
    ["the current posture", invariants.postureItems],
    ["a pending effect", invariants.pendingItems],
    ["a required reference", invariants.requiredItems],
  ] as const) {
    for (const item of required) {
      if (!texts.has(item.text)) {
        throw createPrologueError(
          "CONTEXT_COMPACTION_INVALID",
          `The compacted prefix lost ${what}; the old prefix is still in force.`,
        );
      }
    }
  }
}

/** 每次请求前的窗口默认。`compactAboveTokens` 只是触发点，不是这个数。 */
export const DEFAULT_WORKING_WINDOW = Object.freeze({ triggerRatio: 0.75, keepTailRatio: 0.18, beforeCompactionTimeoutMs: 5000 });
export const DEFAULT_CONTEXT_WINDOW_TOKENS = 120_000;

/**
 * 压缩记录的来源。**闭集**，由 Runtime / Agent 赋予，摘要器不能改标。
 *
 * 和打包那一侧的 `ContextSource` 不是同一套：这里只回答「这段在压缩
 * 里算谁的」，不回答「进包时算指令还是数据」。
 */
const COMPACTION_SOURCES = [
  "user", "assistant", "tool-result", "generated-summary", "cross-session", "context-data", "runtime",
] as const;
export type ContextCompactionSource = (typeof COMPACTION_SOURCES)[number];

/**
 * 交给摘要器的一条。`role` / `text` 沿现役；`source` / `origin` 由运行时
 * 从真实打包和历史来源填，**不靠正文前缀猜**。
 */
export interface ContextCompactionRecord {
  readonly role: string;
  readonly text: string;
  readonly source?: ContextCompactionSource;
  readonly origin?: string;
}

/** 模型选出的一条原文。`record` 是本次 `older` 的从零索引。 */
export interface ContextCompactionExcerpt {
  readonly record: number;
  readonly text: string;
}

/**
 * 摘要器的返回。string 必须非空，按实际窗口和显式预算核算；excerpts 走原文选择。
 * 显式 `{ excerpts: [] }` 是一次有效选择：这次没有新增保留原文。
 * 它不等于缺失结果、空 string，也不是「必须已有 retained」。
 * 两种都不是「把对象当字符串用」。
 */
export type ContextCompactionResult =
  | string
  | { readonly excerpts: readonly ContextCompactionExcerpt[] };

export interface ValidatedCompactionExcerpt {
  readonly record: number;
  readonly text: string;
  readonly start: number;
}

/**
 * 把旧段收成一份摘要的那个人。**由装配提供**（`context-compaction` 槽）。
 *
 * 模块不自动装一个：写摘要要么调模型（那是产品判断：用哪个模型、
 * 花多少钱），要么按规则截（那样的「摘要」不如不压）。可选的同模型
 * 摘要器在 `plugin/same-model-compactor.ts`，App 显式装才有。没装就是
 * **压不了**——那时超预算是一次明确的失败，不是悄悄丢掉一半历史。
 *
 * 只消费 `older` 的现役实现仍可被调用。`instructions` / `retained` 只
 * 提供当前指示与上次选择，成功提交后只留新快照。
 */
export interface ContextCompactor {
  (input: ContextCompactionRequest): Promise<ContextCompactionResult>;
  /**
   * Has the earlier conversation written stretch by stretch instead (`segments.ts`): what is written of a stretch is not written again
   * when more is compacted, and one page beside them says where things stand. Without it every compaction writes one snapshot anew.
   */
  readonly segments?: SegmentWriting;
}

/** Writes one text at a time. What is asked for, where it is cut and what becomes of it is decided outside. */
export interface SegmentWriting {
  readonly limits: SegmentLimits;
  /** One stretch. The first line is its title. */
  stretch(input: StretchRequest): Promise<string>;
  /** The page on where things stand, in the place of the one before it. It is asked as a whole snapshot is. */
  page(input: ContextCompactionRequest & { readonly maxTokens: number }): Promise<string>;
}

export interface StretchRequest extends Pick<ContextCompactionRequest, "signal" | "fitsWindow" | "assertSources" | "reportUsage"> {
  /** The stretch as it was recorded, in order, the person's own words in it included. */
  readonly records: readonly ContextCompactionRecord[];
  /** What the person had said before it. */
  readonly before: readonly string[];
  readonly maxTokens: number;
  /**
   * Asks behind the last request, cut off where the stretch ends: read at the cached price, with nothing of what came later in sight.
   * `begins` says where in it the stretch begins. Absent where that request did not hold all of it: then `records` is what there is.
   */
  readonly summarizeWithPrefix?: NonNullable<ContextCompactionRequest["summarizeWithPrefix"]>;
  readonly begins?: string;
}

export interface ContextCompactionRequest {
  /** 要收起来的那一段，按顺序。只含切点前真正可被替换的记录。 */
  readonly older: readonly ContextCompactionRecord[];
  /**
   * 本 Run 的取消信号。真实 Agent 路径必须提供；只消费 `older` 的
   * 实现仍可被调用，分支摘要调用保持原样。
   */
  readonly signal?: AbortSignal;
  /** Measure a cold summary request against the caller's actual token window. */
  readonly fitsWindow?: (system: string, user: string) => boolean;
  /** Optional App allowance for the final escaped and wrapped snapshot. */
  readonly maxSummaryBytes?: number;
  /** 本 Run 当前用户原话与已生效 steer，按原顺序。 */
  readonly instructions?: readonly string[];
  /** 上一次提交的快照或摘录，供本次融合替换。 */
  readonly retained?: readonly ContextCompactionRecord[];
  /** Recheck the source permissions after async preparation, immediately before sending material. */
  readonly assertSources?: () => Promise<void | (() => void)>;
  /** One same-target text-only request. Undefined means that the prefix is unsuitable.
   * Uses the parent Runtime ledger and reports attribution itself. */
  readonly summarizeWithPrefix?: (request: {
    readonly target: import("../../model/core/index.js").ModelTarget;
    readonly instruction: string;
    readonly timeoutMs?: number;
  }) => Promise<string | undefined>;
  /** Forward finalized calls already charged by the same Runtime; await persistence.
   * This attributes to the parent Run only, never charges the Runtime again. */
  readonly reportUsage?: (entry: { readonly callId: string; readonly receipt: UsageReceipt }) => Promise<void>;
}

export function isContextCompactionExcerptResult(
  value: unknown,
): value is { readonly excerpts: readonly ContextCompactionExcerpt[] } {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as { readonly excerpts?: unknown }).excerpts)
  );
}

export function asContextCompactionResult(value: unknown): ContextCompactionResult | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (isContextCompactionExcerptResult(value)) {
    return value;
  }
  return undefined;
}

function compactionInvalid(why: string): never {
  throw createPrologueError("CONTEXT_COMPACTION_INVALID", why);
}

/** 空白归一后的文字，以及每个字符在原文里的位置。 */
interface CollapsedText {
  readonly text: string;
  readonly at: readonly number[];
}

/** 首尾空白不计、连续空白当一个空格。线性一遍，不建正则。 */
function collapseWhitespace(source: string): CollapsedText {
  let text = "";
  const at: number[] = [];
  let pendingSpace = -1;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index] as string;
    if (/\s/u.test(char)) {
      if (pendingSpace < 0) pendingSpace = index;
      continue;
    }
    if (pendingSpace >= 0 && text.length > 0) {
      text += " ";
      at.push(pendingSpace);
    }
    pendingSpace = -1;
    text += char;
    at.push(index);
  }
  return { text, at };
}

/**
 * 在原记录里找模型选出的那一段。先逐字找；找不到再按空白宽松归一
 * （首尾空白不计、连续空白当一个）找。命中的永远是**原记录里的那一段
 * 原文**，模型的写法只用来定位，不进上下文，也不进任何报错。
 */
function locateExcerpt(
  source: string,
  collapsed: () => CollapsedText,
  text: string,
): { readonly start: number; readonly end: number } | undefined {
  const exact = source.indexOf(text);
  if (exact >= 0) {
    return { start: exact, end: exact + text.length };
  }
  const wanted = collapseWhitespace(text).text;
  if (wanted.length < 1) {
    return undefined;
  }
  const haystack = collapsed();
  const found = haystack.text.indexOf(wanted);
  if (found < 0) {
    return undefined;
  }
  const first = haystack.at[found] as number;
  const last = haystack.at[found + wanted.length - 1] as number;
  return { start: first, end: last + 1 };
}

/**
 * 校验模型选出的原文。坏的那条跳过，好的照收。
 *
 * 显式空数组合法：零条新增摘录。非数组仍拒绝。交了摘录却**一条都对不上**
 * 也拒绝——那不是「这次不新增」，是选择失败，旧段不能就此被移走。
 * 不接受模型提供的 role / source / origin：正文从 `older` 里逐字拷贝。
 * 同一记录同一段只留一次，按原记录顺序、同记录中的原文位置排列。
 */
export function validateContextCompactionExcerpts(
  older: readonly ContextCompactionRecord[],
  excerpts: readonly ContextCompactionExcerpt[],
): readonly ValidatedCompactionExcerpt[] {
  if (!Array.isArray(excerpts)) {
    compactionInvalid("A compaction needs a summary or excerpts; the old prefix is still in force.");
  }
  const accepted: ValidatedCompactionExcerpt[] = [];
  const seen = new Set<string>();
  const collapsedByRecord = new Map<number, CollapsedText>();
  for (const item of excerpts) {
    if (item === null || typeof item !== "object") {
      continue;
    }
    const record = item.record;
    const text = item.text;
    if (typeof text !== "string" || text.length < 1 || !Number.isSafeInteger(record)) {
      continue;
    }
    const sourceText = older[record]?.text;
    if (typeof sourceText !== "string") {
      continue;
    }
    const found = locateExcerpt(sourceText, () => {
      const cached = collapsedByRecord.get(record);
      if (cached !== undefined) return cached;
      const made = collapseWhitespace(sourceText);
      collapsedByRecord.set(record, made);
      return made;
    }, text);
    if (found === undefined) {
      continue;
    }
    const slice = sourceText.slice(found.start, found.end);
    const key = `${record}\0${found.start}\0${slice}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    accepted.push({ record, start: found.start, text: slice });
  }
  if (excerpts.length > 0 && accepted.length < 1) {
    compactionInvalid("No excerpt matches its source record; the old prefix is still in force.");
  }
  return accepted.sort((left, right) => left.record - right.record || left.start - right.start);
}

/** 已提交摘录在模型可见上下文里的来源包装。正文本身仍是原记录逐字拷贝。 */
export function wrapRetainedExcerpt(record: {
  readonly source?: ContextCompactionSource;
  readonly origin?: string;
  readonly text: string;
}): string {
  const source = record.source ?? "context-data";
  const origin = boundedCompactionOrigin(record.origin);
  if (origin !== undefined) {
    return `[retained ${source} ${origin}]\n${record.text}`;
  }
  return `[retained ${source}]\n${record.text}`;
}

/** The raw part and the boundary drawn for it are durable; the wrapped text is made again from them. */
export type SnapshotPart =
  | { readonly kind: "summary"; readonly text: string; readonly boundary?: string }
  | { readonly kind: "excerpt"; readonly boundary?: string; readonly source: ContextCompactionSource; readonly origin?: string; readonly text: string }
  /** One stretch, written from its records. */
  | StretchLabel & { readonly kind: "segment"; readonly boundary?: string; readonly title: string; readonly text: string }
  /** The earliest stretches, a line each. */
  | { readonly kind: "titles"; readonly boundary?: string; readonly titles: readonly StretchTitle[] }
  /** Where things stand. It stands for no rows of its own: it goes and comes without anything being read again. */
  | { readonly kind: "page"; readonly boundary?: string; readonly text: string };
export interface ProjectedSnapshotPart {
  readonly part: SnapshotPart;
  readonly visible: string;
}

/** What a part says of itself, before it is marked as data. A snapshot and an excerpt only say so to the model: whoever writes the next one is given their text. */
export function snapshotText(part: SnapshotPart): string {
  return part.kind === "segment" ? wrapSegment(part) : part.kind === "titles" ? wrapTitles(part.titles) : part.kind === "page" ? wrapPage(part.text) : part.text;
}

export function projectSnapshotPart(part: SnapshotPart): ProjectedSnapshotPart {
  const data = part.kind === "summary" ? wrapGeneratedSummary(part.text) : part.kind === "excerpt" ? wrapRetainedExcerpt(part) : snapshotText(part);
  const boundary = part.boundary ?? boundaryNonce();
  return { part: { ...part, boundary }, visible: workingSnapshotText(data, boundary) };
}

function isLabel<Raw extends { readonly rounds?: unknown; readonly entry?: unknown }>(raw: Raw): raw is Raw & StretchLabel {
  return typeof raw.entry === "string" && Array.isArray(raw.rounds) && raw.rounds.length === 2 && raw.rounds.every(one => Number.isSafeInteger(one) && one > 0);
}
function isStretchTitle(raw: StretchTitle | null): raw is StretchTitle {
  return raw !== null && typeof raw === "object" && isLabel(raw) && (raw.title === undefined || typeof raw.title === "string") && (raw.point === undefined || typeof raw.point === "string") && (raw.of === undefined || Number.isSafeInteger(raw.of)) &&
    (raw.sources === undefined || (Array.isArray(raw.sources) && raw.sources.every(id => typeof id === "string")));
}

/** Storage can be stale or damaged. Invalid parts invalidate their coverage as well. */
export function restoreSnapshotParts(parts: unknown, maxBytes?: number): readonly ProjectedSnapshotPart[] | undefined {
  if (!Array.isArray(parts)) return undefined;
  const restored: ProjectedSnapshotPart[] = [];
  let bytes = 0;
  for (const raw of parts) {
    if (!raw || typeof raw !== "object" || (raw.kind !== "titles" && (typeof raw.text !== "string" || !raw.text.trim()))) return undefined;
    let part: SnapshotPart;
    if (raw.kind === "titles" && Array.isArray(raw.titles) && raw.titles.length > 0 && raw.titles.every(isStretchTitle)) part = { kind: "titles", titles: raw.titles };
    else if (raw.kind === "segment" && isLabel(raw) && typeof raw.title === "string") {
      part = { kind: "segment", rounds: raw.rounds, entry: raw.entry, title: raw.title, text: raw.text };
    } else if (raw.kind === "page") part = { kind: "page", text: raw.text };
    else if (raw.kind === "summary") part = { kind: "summary", text: raw.text };
    else if (raw.kind === "excerpt" && COMPACTION_SOURCES.includes(raw.source) &&
        (raw.origin === undefined || (typeof raw.origin === "string" && boundedCompactionOrigin(raw.origin) !== undefined))) {
      part = { kind: "excerpt", text: raw.text, source: raw.source, ...(raw.origin !== undefined && { origin: raw.origin }) };
    } else return undefined;
    // An unreadable boundary is only drawn again. The text is still what was stored.
    if (typeof raw.boundary === "string" && /^[0-9a-f]{16}$/.test(raw.boundary)) part = { ...part, boundary: raw.boundary };
    const projection = projectSnapshotPart(part);
    if (maxBytes !== undefined && (bytes += utf8ByteLength(projection.visible)) > maxBytes) return undefined;
    restored.push(projection);
  }
  return restored;
}

export { boundaryNonce, workingSnapshotText, wrapGeneratedSummary } from "./provenance.js";

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

const SUMMARY_TRUNCATED_MARK = "\n…[summary truncated]";

/** Escaping in workingSnapshotText after JSON serialization. The nonce has a fixed wire width. */
export function summaryRoom(maxBytes: number): number {
  return maxBytes - utf8ByteLength(workingSnapshotText(wrapGeneratedSummary("")));
}

export function summaryPrefix(text: string, room: number): { bytes: number; end: number } {
  let bytes = 0;
  let end = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    const size = code === 60 ? 6
      : code === 34 || code === 92 ? 2
      : code < 32 ? (code === 8 || code === 9 || code === 10 || code === 12 || code === 13 ? 2 : 6)
      : code < 128 ? 1 : code < 2048 ? 2
      : code >= 0xd800 && code <= 0xdfff ? 6 : code < 65536 ? 3 : 4;
    if (bytes + size > room) break;
    bytes += size;
    end += char.length;
  }
  return { bytes, end };
}

/** Count the actual escaped, nonce-delimited model data. Never split a code point. */
export function clampGeneratedSummary(summary: string, maxBytes?: number): string {
  if (maxBytes === undefined) return summary;
  const room = summaryRoom(maxBytes);
  if (summaryPrefix(summary, room).end === summary.length) return summary;
  const { end: cut } = summaryPrefix(summary, room - summaryPrefix(SUMMARY_TRUNCATED_MARK, Infinity).bytes);
  if (!summary.slice(0, cut).trim()) compactionInvalid("The configured summary allowance cannot fit a marked summary.");
  return `${summary.slice(0, cut)}${SUMMARY_TRUNCATED_MARK}`;
}

/**
 * 压缩元数据上的出处。只留有界引用：工具名与调用 id、授权根内的相对路径
 * （中文等任意文字的名字照留）。绝对路径、家目录、越根的 `..`（不论藏在
 * `名字:` 或 `@` 后面哪一段），以及会顶破 `[retained …]` 那一行的空白和括号，
 * 一律省略——不改原文、不编一个「看起来像出处」的替代值。
 */
export function boundedCompactionOrigin(origin: string | undefined, maxChars?: number): string | undefined {
  if (origin === undefined || origin.length < 1 || (maxChars !== undefined && origin.length > maxChars)) {
    return undefined;
  }
  if (!/^[\p{L}\p{M}\p{N}._:@\-/\\]+$/u.test(origin)) {
    return undefined;
  }
  // 按 `:` `/` `\` `@` 切段：任何一段为空（开头的 `/`、`//`、`:/`、`@/`、`C:\`）
  // 就是藏了一个绝对路径；任何一段是 `..` 就是越根。出现在哪儿都一样省略。
  if (origin.split(/[:\\/@]/).some((segment) => segment === "" || segment === "..")) {
    return undefined;
  }
  return origin;
}

/**
 * 把摘要器的返回收成有界文字。分支摘要复用同一份选择校验 / 来源包装，
 * 不引入跨轮摘录状态。空 excerpts 不能收成空正文摘要。
 */
export function renderContextCompactionResult(
  older: readonly ContextCompactionRecord[],
  result: ContextCompactionResult,
): string {
  if (typeof result === "string") {
    return result;
  }
  const validated = validateContextCompactionExcerpts(older, result.excerpts);
  if (validated.length < 1) {
    compactionInvalid(
      "A compaction needs a summary; dropping the old prefix without one is not compaction.",
    );
  }
  return validated
    .map((one) => {
      const record = older[one.record];
      if (record === undefined) {
        compactionInvalid("An excerpt record index is out of range.");
      }
      return wrapRetainedExcerpt({
        text: one.text,
        ...(record.source === undefined ? {} : { source: record.source }),
        ...(record.origin === undefined ? {} : { origin: record.origin }),
      });
    })
    .join("\n");
}

/**
 * 这一轮该不该压。
 *
 * 判据是**估出来的 token 数**过了阈值。用估的不用报的：报的那个数
 * 要等对方回话才有，而压缩要在发出之前做完。
 */
export function shouldCompact(input: {
  readonly text: string;
  readonly counter: TokenCounter;
  readonly aboveTokens: number;
}): boolean {
  return input.counter.count(input.text).tokens >= input.aboveTokens;
}

/**
 * 对方报的是不是「窗口装不下」。
 *
 * **只认明确说了的那几种**：把一切失败都当溢出，一次网络抖动会让
 * 历史被压掉一半，而压掉的那一半再也回不来（在模型看见的那一份里）。
 *
 * 首选 Host 在本机归好的闭集标签 `providerReason`（对方原文不出 Host）；
 * 没有标签的 Host 或替身才落到消息里的几句明话。
 */
export function isContextOverflow(error: {
  readonly code?: string;
  readonly message?: string;
  readonly providerReason?: string;
  readonly status?: number;
}): boolean {
  /*
   * 413 是对方说「这一次请求太大」：发送前不再本机卡字节数（HP-04），所以它就是「请求过大」的那句明话，
   * 走同一条压缩再续的路（压缩次数照样有上限），不原样重发。
   */
  if (error.providerReason === "context-overflow" || error.status === 413) {
    return true;
  }
  const said = (error.message ?? "").toLowerCase();
  return (
    said.includes("context length") ||
    said.includes("context_length_exceeded") ||
    said.includes("maximum context") ||
    said.includes("too many tokens")
  );
}

/**
 * 微压缩旧工具观察：**每轮发出前**的一层投影。
 *
 * 最近 `keepRecentTurns` 轮的工具观察全文保留；更早的、超过 `minBytes` 的
 * 收成一行短标记。**不调模型、不删事件账、不改循环里的历史**——它只改
 * 这一次送上线的那一份。真正的摘要压缩照旧，两者叠加。
 */
export interface MicroCompactionLimits {
  /** 最近几轮（按助手发出工具调用的批次数）保留全文。 */
  readonly keepRecentTurns: number;
  /** 小于这个字节数的观察不值得收——标记本身也占地方。 */
  readonly minBytes: number;
  /**
   * 阶梯分批步长：每累计满 `stepTurns` 轮旧工具观察才推进一次切点，
   * 使批次之间线上前缀保持稳定以命中 KV-Cache（`1` = 逐轮滚动）。
   * `DEFAULT_MICRO_COMPACTION.stepTurns` 与 Runtime `config.context.microCompaction.stepTurns` 默认均为 `4`；
   * 直接调用 `microCompactObservations(records, { keepRecentTurns, minBytes })` 省略本项时回落到 `1` 以保持向后兼容。
   */
  readonly stepTurns?: number;
}

export const DEFAULT_MICRO_COMPACTION: MicroCompactionLimits = Object.freeze({
  keepRecentTurns: 4,
  minBytes: 512,
  stepTurns: 4,
});

/** 这一层只认得的几个字段。Agent 的历史记录满足它，别的模块的也可以。 */
export interface MicroCompactible {
  readonly kind: string;
  readonly text?: string;
  readonly name?: string;
  readonly callId?: string;
  /** 明说要留的（当前用户原话、纠正、保留摘录）**不碰**。 */
  readonly preserve?: boolean;
  readonly retained?: boolean;
  /**
   * 这条观察能不能「再调一次」拿回来。`false`：它是一次改世界的调用（写、派出、对外投递）留下的回执，
   * 或者结果未知——再调一次就是再做一次，标记上那句「需要就再调」正是不能给的提示，所以**不碰**。
   * 不说就按原来的判据（只看大小与轮次）。
   */
  readonly rereadable?: boolean;
  /** 旧工具观察附带的窗口图引用：微压缩切过这一轮时同步过期移除，避免每轮重发旧截图。 */
  readonly imageRef?: unknown;
  readonly failed?: true;
  readonly resourceRef?: { readonly id: string };
}

export function observationReference(ref: { readonly id: string }): string {
  return `[observation compacted: read-resource ${JSON.stringify({ resource: ref.id, offset: 0 })}]`;
}

function kilobytes(bytes: number): string {
  return bytes < 1024 ? `${String(bytes)} B` : `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
}

/**
 * 把较旧的工具观察收成短标记。**纯函数**：回一份新数组，原记录一个字不改。
 *
 * 轮次按 `assistant-tools` 顺序切分：最后 `keepRecentTurns` 轮全文保留；更早的轮次按 `stepTurns`
 * 分批推进切点，切点之前的观察凡正文超过 `minBytes` 或携带 `imageRef` 的一律收成短标记并清除过期 `imageRef`。
 * 说了 `rereadable: false` 的回执不收：它拿不回来，再调就是再做一次。
 */
export function microCompactObservations<T extends MicroCompactible>(
  records: readonly T[],
  limits: MicroCompactionLimits = DEFAULT_MICRO_COMPACTION,
): readonly T[] {
  const keep = Number.isFinite(limits.keepRecentTurns)
    ? Math.max(0, Math.floor(limits.keepRecentTurns))
    : DEFAULT_MICRO_COMPACTION.keepRecentTurns;
  const minBytes = Number.isFinite(limits.minBytes)
    ? Math.max(0, Math.floor(limits.minBytes))
    : DEFAULT_MICRO_COMPACTION.minBytes;
  const rawStep = limits.stepTurns ?? 1;
  const step = Number.isFinite(rawStep) ? Math.max(1, Math.floor(rawStep)) : 1;
  const turnStarts: number[] = [];
  for (let index = 0; index < records.length; index += 1) {
    if (records[index]!.kind === "assistant-tools") turnStarts.push(index);
  }
  const eligible = turnStarts.length - keep;
  if (eligible < 1) return records;
  const compactTurns = Math.floor(eligible / step) * step;
  if (compactTurns < 1) return records;
  const cutoff = compactTurns < turnStarts.length ? turnStarts[compactTurns]! : records.length;
  let changed = false;
  const out = records.map((record, index) => {
    if (index >= cutoff || record.kind !== "tool-result" || record.preserve === true || record.retained === true) {
      return record;
    }
    const text = record.text ?? "";
    const bytes = utf8ByteLength(text);
    const hasImage = record.imageRef !== undefined;
    if (record.rereadable === false || record.failed) {
      // Preserve non-rereadable mutation receipts verbatim (never tell the model to call it again),
      // but expire any attached old window screenshot so it is not re-sent on every subsequent turn.
      if (!hasImage) return record;
      changed = true;
      const { imageRef: _expired, ...rest } = record;
      return {
        ...rest,
        text: text.length > 0 ? `${text}\n[window image expired]` : "[window image expired]",
      } as T;
    }
    if (bytes < minBytes && !hasImage) {
      return record;
    }
    changed = true;
    const who = `${record.name ?? "tool"}${record.callId === undefined ? "" : ` (${record.callId})`}`;
    const detail = hasImage ? `${kilobytes(bytes)}, image expired` : kilobytes(bytes);
    const { imageRef: _expired, ...rest } = record;
    return {
      ...rest,
      text: record.resourceRef ? observationReference(record.resourceRef) : `[observation compacted: ${who} — ${detail}; call it again if you need it]`,
    } as T;
  });
  return changed ? out : records;
}
