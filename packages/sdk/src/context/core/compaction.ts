import type { UsageReceipt } from "../../model/core/index.js";
import { createPrologueError } from "../../kernel/core/index.js";
import { contextItem, type ContextItem } from "./provenance.js";
import { packContext, type ContextPack } from "./pack.js";
import type { TokenCounter } from "./budget.js";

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
  /**
   * 系统工具闭集的名字。
   *
   * **未装配的显示为不可用，不得从清单消失后假装从来没有。**
   * 压缩、插件、材料都不能把它们关掉。
   */
  readonly systemToolNames: readonly string[];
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

  // 系统工具闭集：**未装配的要写成不可用，不能从清单里消失**。
  // 消失和「从来没有」在模型看来是一回事，那就等于压缩把它们关掉了。
  const blob = pack.items.map((item) => item.text).join("\n");
  for (const name of invariants.systemToolNames) {
    if (!blob.includes(name)) {
      throw createPrologueError(
        "CONTEXT_COMPACTION_INVALID",
        `The compacted prefix dropped the system tool "${name}"; ` +
          "an unassembled tool must show as unavailable, not vanish.",
      );
    }
  }
}

/** 成功摘要 / 已提交摘录的模型可见正文合计上限。超了整次拒绝。 */
export const MAX_COMPACTION_SUMMARY_BYTES = 64 * 1024;

/** 每次请求前的窗口默认。`compactAboveTokens` 只是触发点，不是这个数。 */
export const DEFAULT_CONTEXT_WINDOW_TOKENS = 120_000;

/**
 * 压缩记录的来源。**闭集**，由 Runtime / Agent 赋予，摘要器不能改标。
 *
 * 和打包那一侧的 `ContextSource` 不是同一套：这里只回答「这段在压缩
 * 里算谁的」，不回答「进包时算指令还是数据」。
 */
export type ContextCompactionSource =
  | "user"
  | "assistant"
  | "tool-result"
  | "generated-summary"
  | "context-data"
  | "runtime";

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
 * 摘要器的返回。string 沿现役非空 / 64KiB 路径；excerpts 走原文选择。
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
 * 模块自己不带一个：写摘要要么调模型（那是产品判断：用哪个模型、
 * 花多少钱），要么按规则截（那样的「摘要」不如不压）。没装就是
 * **压不了**——那时超预算是一次明确的失败，不是悄悄丢掉一半历史。
 *
 * 只消费 `older` 的现役实现仍可被调用。`instructions` / `retained` 只
 * 帮助选择，不属于可改写的旧段。
 */
export type ContextCompactor = (input: {
  /** 要收起来的那一段，按顺序。只含切点前真正可被替换的记录。 */
  readonly older: readonly ContextCompactionRecord[];
  /**
   * 本 Run 的取消信号。真实 Agent 路径必须提供；只消费 `older` 的
   * 实现仍可被调用，分支摘要调用保持原样。
   */
  readonly signal?: AbortSignal;
  /** 本 Run 当前用户原话与已生效 steer，按原顺序。 */
  readonly instructions?: readonly string[];
  /** 本 Run 已经提交、不可再改写的摘录。 */
  readonly retained?: readonly ContextCompactionRecord[];
  /** Forward finalized calls already charged by the same Runtime; await persistence.
   * This attributes to the parent Run only, never charges the Runtime again. */
  readonly reportUsage?: (entry: { readonly callId: string; readonly receipt: UsageReceipt }) => Promise<void>;
}) => Promise<ContextCompactionResult>;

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

/**
 * 校验模型选出的原文。整批拒绝，不择善提交。
 *
 * 显式空数组合法：零条新增摘录。非数组仍拒绝。条目仍要求非空原文切片。
 * 不接受模型提供的 role / source / origin：正文从 `older` 里逐字拷贝。
 * 同一记录同一文字只留一次，按原记录顺序、同记录中的原文位置排列。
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
  for (const item of excerpts) {
    if (item === null || typeof item !== "object") {
      compactionInvalid("Each excerpt must name a record and a contiguous slice of its text.");
    }
    const record = item.record;
    const text = item.text;
    if (typeof text !== "string" || text.length < 1) {
      compactionInvalid("An excerpt must be a non-empty contiguous slice of the source record.");
    }
    if (!Number.isSafeInteger(record) || record < 0 || record >= older.length) {
      compactionInvalid("An excerpt record index is out of range.");
    }
    const sourceText = older[record]?.text;
    if (typeof sourceText !== "string") {
      compactionInvalid("An excerpt record index is out of range.");
    }
    const start = sourceText.indexOf(text);
    if (start < 0) {
      compactionInvalid("An excerpt must match the source record verbatim.");
    }
    const key = `${record}\0${text}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    accepted.push({
      record,
      start,
      text: sourceText.slice(start, start + text.length),
    });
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

export function wrapGeneratedSummary(summary: string): string {
  return `[earlier conversation, summarised]\n${summary}`;
}

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

/**
 * 压缩元数据上的出处。只留有界引用；绝对路径、模型塞进 callId 的
 * 路径标签直接省略，不改原文、不编一个「看起来像出处」的替代值。
 */
export function boundedCompactionOrigin(origin: string | undefined): string | undefined {
  if (origin === undefined || origin.length < 1 || origin.length > 80) {
    return undefined;
  }
  if (origin.startsWith("/") || origin.startsWith("\\") || origin.startsWith("~")) {
    return undefined;
  }
  if (/^[A-Za-z]:[\\/]/.test(origin)) {
    return undefined;
  }
  if (origin.includes("/") || origin.includes("\\")) {
    return undefined;
  }
  if (!/^[A-Za-z0-9._:@-]+$/.test(origin)) {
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
    if (record.rereadable === false) {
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
      text: `[observation compacted: ${who} — ${detail}; call it again if you need it]`,
    } as T;
  });
  return changed ? out : records;
}
