import { filterHistory, type HistoryEntry, type HistoryFilterKind } from "./handoff.js";
import { sameNativeTarget } from "../../model/core/index.js";
import { clipHeadTail } from "../../tool/core/index.js";
import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { replyKey } from "../../session/core/index.js";
import {
  conservativeTokensForBytes,
  createConservativeCounter,
  contextMemoryReference,
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  DEFAULT_WORKING_WINDOW,
  projectSnapshotPart,
  snapshotText,
  type SnapshotPart,
  type ProjectedSnapshotPart,
  observationReference,
  asContextCompactionResult,
  boundedCompactionOrigin,
  utf8ByteLength,
  validateContextCompactionExcerpts,
  wrapInputNote,
  answeredByPerson,
  foldedReceiptsFact,
  foldReceipts,
  RELEASED_NOTE,
  standingReceipt,
  isReceiptLine,
  isResourceSource,
  READ_FROM_ANOTHER,
  RECEIPT_ORIGIN,
  toolCallFact,
  toolReceiptFact,
  WITHDRAWN_OUTPUT,
  type HistoryWire,
  wrapHistoricalData,
  type ContextCompactionRecord,
  type ContextCompactionResult,
  type ContextCompactionSource,
  type ContextMemoryProjection,
  type MemoryMessageProjection,
  type HistoryPlace,
  type PlacedPart,
  type TokenCounter,
  leftToLetters,
} from "../../context/core/index.js";
import type {
  ModelProtocol,
  SteerSource,
  ToolCall,
  ToolSpec,
  WireMessage,
} from "../../model/core/index.js";

/** 这一次模型调用里一条工具结果带的窗口图：占位串和图的类型。只服务这一次调用，不写进历史。 */
export type WindowPicture = NonNullable<Extract<WireMessage, { kind: "tool-result" }>["image"]>;

/**
 * 循环自己的历史。元数据只活在这里，送上线时剥掉——**不改 WireMessage**。
 *
 * `preserve` 保护用户证据和不可重读的完整工具批次。上一份快照只供下次融合，
 * 不再固定。仅在接受时包装一次，授权复核、计数和模型读取同一份数据。
 */
export type NativeContinuationTarget = {
  readonly protocol: ModelProtocol;
  readonly endpoint: string;
  readonly model: string;
  readonly credentialRef?: ExactRef<"credential">;
};

/** Carried only in live history. Neither the protocol adapter nor checkpoints receive a callback. */
export const dispatchReceipt = Symbol("dispatchReceipt");
/** What a letter that came in during the Run says, without its wrapping. Live only: see `leaveToLetters`. */
export const letterText = Symbol("letterText");
/**
 * 一条长结果换成「在哪份资源」以后，留给摘要看的一小段：模型看过的开头和结尾，不含附在后面的提醒。只在这一跑的历史里，不送上线、不进检查点。
 * 每条有长度上限，一次只带最近的 `EXCERPTS_GIVEN` 条：攒下再多引用，写摘要的那次请求也只多这么一点（见 `recordsToSum`）。
 */
export const shownExcerpt = Symbol("shownExcerpt");
/** 整理时没换成引用、原样留给模型先看一次的那一条。只在这一跑的历史里，见 `nameWhatWasUsed`。 */
export const givenOnce = Symbol("givenOnce");
const EXCERPT = { maxLines: 40, maxUnits: 1_200, unit: "chars" } as const;
const EXCERPTS_GIVEN = 32;
type Dispatchable = { readonly [shownExcerpt]?: string; readonly [givenOnce]?: true | undefined; readonly [dispatchReceipt]?: { acknowledge?: () => void } };

export type AgentHistoryRecord = WireMessage & Dispatchable & {
  readonly source?: ContextCompactionSource;
  readonly memory?: ContextMemoryProjection;
  readonly origin?: string;
  readonly preserve?: boolean;
  readonly toolRound?: string;
  readonly toolCall?: true;
  readonly observationIds?: readonly string[];
  readonly cursor?: HistoryPlace;
  /** Where what stands for taken rows stands: behind the last of them. */
  readonly place?: HistoryPlace;
  /** Told at an opening, to stay there. Withdrawn, it goes without a trace: nothing answers to it on the wire. */
  readonly told?: { readonly name: string; readonly runId?: string };
  /** Run-local. Skill data is never carried into another Run by replay. */
  readonly skillAccess?: () => boolean;
  readonly snapshot?: ProjectedSnapshotPart;
  readonly failed?: true;
  readonly resourceRef?: ExactRef<"resource">;
  /** Permanent anchor for `start.attachments` on this run's original user task record. */
  readonly attachHere?: true;
  /** 工具观察：`false` 表示它是改世界那一笔的回执（或结果未知），微压缩不收。见 `MicroCompactible.rereadable`。 */
  readonly rereadable?: boolean;
  /** 派出去了，不知道成没成。它那一步原样留着，不收成一行。 */
  readonly unknownOutcome?: true;
  /** 这一步每一笔都有了结局：离开窗口时可以只留它的那几行。 */
  readonly settled?: true;
  /** 这一步整步原样留。和 `settled` 一样，每次收之前重算。 */
  readonly whole?: true;
  /** 这条结果收起后留下的那一行。正文就是它的，已经是收起后的样子。 */
  readonly receipt?: string;
  /** 来源不能再用时换成这一行：做过什么照说，拿回来的一个字不提。没带着它，那时就一行都不留。 */
  readonly receiptWithdrawn?: string;
  readonly standing?: true;
  /** 送给模型过。没送过的它还没看过：压缩不越过它。跟着记录走，历史中途少了行也不会数错。 */
  readonly sent?: true;
  /** 运行时催的一句：还没做完、什么都没说、被截断、收工钩子的理由、重复提醒。 */
  readonly nudge?: true;
  /** 「旧内容拿掉了」那句说明。拿掉过一次，之后每一份历史和存下的检查点都带着它。 */
  readonly released?: true;
  /** 这句说明站的地方原来是一段摘要，来源收回了：下一次请求前照账重写。 */
  readonly rewrite?: true;
  /** 这一条替多少行更早的收据。 */
  readonly folded?: number;
  readonly reminderStart?: number;
  /**
   * 产出这组原生块的目标。换协议/地址/模型时不能把旧思考当新目标原生内容。
   * 只有它、没有 `native`：这个目标在这一步想过，那一段已经不在手上了。
   */
  readonly nativeTarget?: NativeContinuationTarget;
  /** 写下这一段回复的那次模型调用。 */
  readonly reply?: string;
  /** 对方给这一段的思考签过名：那次请求整份的摘要（见 `frontsOf`）。它前面的东西和这一份对不上，签名就不作数。 */
  readonly front?: string;
  /** 这一步的窗口图。送上线时换成当次占位串，不把字节留在历史里。 */
  readonly imageRef?: ExactRef<"resource">;
};

export type AgentOpeningMessage = {
  readonly skillAccess?: () => boolean;
  readonly snapshot?: SnapshotPart;
  /** An earlier Run's step as the loop had it. `text` says the same thing as data, for a loop that does not read this. */
  readonly wire?: HistoryWire;
  readonly told?: { readonly name: string; readonly runId?: string };
  readonly role: "system" | "user" | "assistant";
  readonly text: string;
  readonly source?: ContextCompactionSource;
  readonly memory?: ContextMemoryProjection;
  readonly origin?: string;
  readonly preserve?: boolean;
  readonly toolRound?: string;
  readonly toolCall?: true;
  readonly observationIds?: readonly string[];
  readonly cursor?: HistoryPlace;
  /** Where a part of an earlier snapshot stands. */
  readonly place?: HistoryPlace;
  readonly settled?: true;
  readonly receipt?: string;
  readonly receiptWithdrawn?: string;
  readonly standing?: true;
  readonly released?: true;
  readonly nudge?: true;
  readonly folded?: number;
  readonly attachHere?: true;
};

type CompactCandidate =
  | { readonly kind: "skip" }
  | {
      readonly kind: "next";
      readonly history: readonly AgentHistoryRecord[];
      readonly replaced: number;
    };

export function isProtected(record: AgentHistoryRecord): boolean {
  return record.whole === true || (record.preserve === true && record.settled !== true) || record.attachHere === true || isAddressableMemory(record);
}

/** This association was validated against this Run's canonical context before compaction. */
function isAddressableMemory(record: AgentHistoryRecord): boolean {
  return record.memory?.form === "entry" && record.memory.sources.length === 1
    && record.memory.sources[0]?.modelIdentity !== undefined;
}

function toolOrigin(name: string, callId: string): string | undefined {
  return boundedCompactionOrigin(`${name}:${callId}`);
}

/**
 * 直接旧 loop 调用：没标来源的真实 user 默认保护。材料必须显式标
 * `context-data` 且 `preserve=false`，不能靠线路 role=user 钉住。
 */
export function openingToHistory(
  opening: readonly (AgentOpeningMessage & Dispatchable)[],
  options?: { readonly assignAnchor?: boolean },
): AgentHistoryRecord[] {
  const assignAnchor = options?.assignAnchor !== false;
  const hasExplicitAnchor = opening.some((message) => message.attachHere === true);
  let fallbackAnchor = -1;
  if (assignAnchor && !hasExplicitAnchor) {
    for (let i = opening.length - 1; i >= 0; i -= 1) {
      const message = opening[i]!;
      const source: ContextCompactionSource =
        message.source ??
        (message.role === "assistant" ? "assistant" : message.role === "user" ? "user" : "runtime");
      const preserve = message.preserve ?? source === "user";
      if (message.role === "user" && source === "user" && preserve) {
        fallbackAnchor = i;
        break;
      }
    }
  }
  /** The reply the last record came from. */
  let reply: string | undefined;
  return opening.reduce<AgentHistoryRecord[]>((out, message, index) => {
    const { wire } = message;
    if (wire && (wire.kind !== "reply" || wire.pieces.length > 0)) {
      reply = pushAsWritten(out, wire, reply, message);
      return out;
    }
    reply = undefined;
    const source: ContextCompactionSource =
      message.source ??
      (message.role === "assistant" ? "assistant" : message.role === "user" ? "user" : "runtime");
    const preserve = message.preserve ?? source === "user";
    const origin = boundedCompactionOrigin(message.origin);
    const attachHere = message.attachHere === true || index === fallbackAnchor;
    out.push({
      kind: "text" as const,
      role: message.role,
      text: message.text,
      source,
      ...(origin === undefined ? {} : { origin }),
      preserve,
      ...(message.snapshot !== undefined && { text: snapshotText(message.snapshot), snapshot: { part: message.snapshot, visible: message.text } }),
      ...(message[dispatchReceipt] && { [dispatchReceipt]: message[dispatchReceipt] }),
      ...(message.skillAccess && { skillAccess: message.skillAccess }),
      ...(message.observationIds && { observationIds: message.observationIds }),
      ...(message.cursor && { cursor: message.cursor }),
      ...(message.place && { place: message.place }),
      ...(message.told && { told: message.told }),
      ...(message.toolCall && { toolCall: true as const }),
      ...(message.toolRound && { toolRound: message.toolRound }),
      ...(message.settled && { settled: true as const }),
      ...(message.receipt !== undefined && { receipt: message.receipt }),
      ...(message.receiptWithdrawn !== undefined && { receiptWithdrawn: message.receiptWithdrawn }),
      ...(message.standing && { standing: true as const }),
      ...(message.released && { released: true as const }),
      ...(message.nudge && { nudge: true as const }),
      ...(message.folded !== undefined && { folded: message.folded }),
      ...(attachHere ? { attachHere: true as const } : {}),
      ...(message.memory === undefined ? {} : { memory: copyMemoryProjection(message.memory) }),
    });
    return out;
  }, []);
}

/** One reply is one record, however many rows tell it: its text, then its calls. Returns the reply the last record belongs to. */
function pushAsWritten(out: AgentHistoryRecord[], wire: HistoryWire, reply: string | undefined,
  from: Pick<AgentOpeningMessage, "cursor" | "observationIds" | "preserve">): string | undefined {
  if (wire.kind === "result") {
    out.push({ ...toolResultRecord(wire), ...(from.cursor && { cursor: from.cursor }), ...(from.observationIds && { observationIds: from.observationIds }) });
    return undefined;
  }
  for (const piece of wire.kind === "reply" ? wire.pieces : [{ text: "", reply: wire.reply }]) {
    const key = replyKey(piece.reply), last = reply !== undefined && reply === key ? out.pop() : undefined;
    const text = (last?.text ?? "") + piece.text;
    const calls = [...(last?.kind === "assistant-tools" ? last.calls : []), ...(wire.kind === "call" ? [wire.call] : [])];
    reply = key;
    // Kept word for word on its own account only: with its calls, how the step ended decides (`compactionProjection`).
    out.push({ ...(calls.length > 0 ? assistantToolsRecord(text, calls) : { kind: "text", role: "assistant", text, source: "assistant", ...(from.preserve && { preserve: true }) }), ...(reply !== undefined && { reply }), ...(from.cursor && { cursor: from.cursor }) });
  }
  return reply;
}

function toWireMessage(
  record: AgentHistoryRecord,
  target?: NativeContinuationTarget,
  images?: ReadonlyMap<AgentHistoryRecord | string, WindowPicture>,
): WireMessage {
  const native = record.kind !== "tool-result" && record.native?.length && record.nativeTarget !== undefined && target !== undefined &&
    sameNativeTarget(record.nativeTarget, target) ? record.native : undefined;
  if (record.kind === "assistant-tools") {
    return {
      kind: "assistant-tools",
      text: record.text,
      calls: record.calls,
      ...(native === undefined ? {} : { native }),
    };
  }
  if (record.kind === "tool-result") {
    if (record.imageRef === undefined) {
      return { kind: "tool-result", callId: record.callId, name: record.name, text: record.text,
        ...(record.toolReferences && { toolReferences: record.toolReferences }) };
    }
    const picture = images?.get(record) ?? images?.get(record.callId);
    if (picture === undefined) {
      throw createPrologueError(
        "RESOURCE_NOT_PUBLISHED",
        "This step's window picture could not be attached, so the turn stops without sending a picture on every step.",
      );
    }
    return {
      kind: "tool-result",
      callId: record.callId,
      name: record.name,
      text: record.text,
      image: { placeholder: picture.placeholder, mediaType: picture.mediaType },
    };
  }
  return {
    kind: "text",
    role: record.role,
    text: record.snapshot?.visible ?? record.text,
    ...(record.attachHere === true ? { attachHere: true as const } : {}),
    ...(native && { native }),
  };
}

export function historyToWire(
  history: readonly AgentHistoryRecord[],
  target?: NativeContinuationTarget,
  images?: ReadonlyMap<AgentHistoryRecord | string, WindowPicture>,
): readonly WireMessage[] {
  return history.map((record) => toWireMessage(record, target, images));
}

/** Snapshot the actual wire messages and their provenance together, after all text wrappers. */
export function historyToRequest(
  prefix: readonly WireMessage[],
  history: readonly AgentHistoryRecord[],
  target?: NativeContinuationTarget,
  images?: ReadonlyMap<AgentHistoryRecord | string, WindowPicture>,
): { readonly transcript: readonly WireMessage[]; readonly messages: readonly MemoryMessageProjection[] } {
  const sent = historyToWire(history, target, images);
  return {
    transcript: [...prefix, ...sent],
    messages: Object.freeze([
      ...prefix.map((message) => Object.freeze({ text: wireMessageVisible(message) })),
      ...sent.map((message, index) => {
        const memory = history[index]?.memory;
        return Object.freeze({ text: wireMessageVisible(message),
          ...(memory === undefined ? {} : { memory: copyMemoryProjection(memory) }) });
      }),
    ]),
  };
}

function copyMemoryProjection(memory: ContextMemoryProjection): ContextMemoryProjection {
  return Object.freeze({ form: memory.form, sources: Object.freeze(memory.sources.map(contextMemoryReference)) });
}

/** The reply in its portable form. The target stays behind only where it would now refuse the calls without what is `gone`:
 * always with `reasoning_content`, which its provider wants back on every call. */
export function answersOnly(record: AgentHistoryRecord, gone = record.kind !== "tool-result" && record.native?.some(block => block.type === "reasoning_content") === true): AgentHistoryRecord {
  if (record.kind === "tool-result") return record;
  const { native: _private, nativeTarget, front: _signedBehind, ...portable } = record;
  return { ...portable, ...(gone && nativeTarget && { nativeTarget }) };
}

/** Project only this run's model history. The immutable event ledger remains untouched. */
export function filterRunHistory(history: AgentHistoryRecord[], dropped: readonly HistoryFilterKind[]): void {
  if (!dropped.length) return;
  const tools = dropped.includes("tool-results");
  const reminders = dropped.includes("reminders");
  const projected: (HistoryEntry & { record: AgentHistoryRecord })[] = [];
  for (let record of history) {
    // A fused summary may include native reasoning as well as observations or reminders.
    if (record.snapshot) continue;
    if (record.kind === "assistant-tools") {
      if (tools) {
        if (!record.text) continue;
        record = { kind: "text", text: record.text, role: "assistant", source: "assistant" };
      } else if (record.native && (dropped.includes("reasoning") || record.native.some(one => one.type === "compaction"))) {
        // Reconstruct the same calls from their typed representation, never split a signed provider group.
        record = answersOnly(record);
      }
    } else if (dropped.includes("reasoning")) record = answersOnly(record);
    if (reminders && record.reminderStart !== undefined) {
      const { reminderStart, [dispatchReceipt]: _unreported, ...plain } = record;
      record = { ...plain, text: record.text.slice(0, reminderStart) };
    }
    const kind = record.kind === "tool-result" || record.source === "tool-result" || record.toolCall
      ? "tool-result" : record.nudge ? "reminder" : "text";
    projected.push({ kind, text: record.text, record });
  }
  const next = filterHistory(projected, dropped);
  history.length = 0;
  for (const { record } of next) history.push(record);
}

/** Switching away invalidates opaque history even if a later turn switches back. */
export function forgetForeignState(history: AgentHistoryRecord[], target: NativeContinuationTarget): boolean {
  let changed = false;
  for (const [index, record] of history.entries()) {
    if (record.kind !== "tool-result" && record.native && record.nativeTarget && !sameNativeTarget(record.nativeTarget, target)) {
      history[index] = answersOnly(record);
      changed = true;
    }
  }
  return changed;
}

export function toCompactionRecord(record: AgentHistoryRecord, maxOriginChars?: number): ContextCompactionRecord {
  const origin = boundedCompactionOrigin(record.origin, maxOriginChars);
  return {
    role: record.kind === "text" ? record.role : record.kind,
    text: record.kind === "assistant-tools" ? [record.text, ...record.calls.map(call => JSON.stringify(toolCallFact(call)))].filter(Boolean).join("\n") : record.text,
    ...(record.source === undefined ? {} : { source: record.source }),
    ...(origin === undefined ? {} : { origin }),
  };
}
/** What a summary is written from. The latest results that became references say a little of what they held; an earlier one says only where it is. */
export function recordsToSum(records: readonly AgentHistoryRecord[], maxOriginChars?: number): ContextCompactionRecord[] {
  let left = EXCERPTS_GIVEN;
  return records.toReversed().map(record => {
    const given = toCompactionRecord(record, maxOriginChars), excerpt = record[shownExcerpt];
    return excerpt === undefined || left-- <= 0 ? given : { ...given, text: `${given.text}\n${excerpt}` };
  }).reverse();
}

function wireMessageVisible(message: WireMessage): string {
  if (message.kind === "text") {
    return message.text;
  }
  if (message.kind === "tool-result") {
    return [message.name, message.callId, message.text].join("\n");
  }
  const calls = message.calls.map((call) =>
    JSON.stringify({ id: call.id, name: call.name, arguments: call.input }),
  );
  return [message.text, ...calls].join("\n");
}

/** Opaque replay data affects the model window, not memory, summaries or App token counters. */
function privateBytes(history: readonly AgentHistoryRecord[]): number {
  let total = 0;
  for (const record of history) {
    if (record.kind === "tool-result" || !record.native) continue;
    for (const block of record.native) {
      switch (block.type) {
        case "thinking":
          total += utf8ByteLength(block.thinking) + utf8ByteLength(block.signature);
          break;
        case "reasoning_content":
          total += utf8ByteLength(block.content);
          break;
        case "redacted_thinking":
          total += utf8ByteLength(block.data);
          break;
        case "reasoning":
        case "compaction":
          total += utf8ByteLength(block.encrypted_content);
          if (block.type === "reasoning") for (const part of block.summary) total += utf8ByteLength(part.text);
          break;
      }
    }
  }
  return total;
}

function historyRecordVisible(record: AgentHistoryRecord): string {
  if (record.kind === "assistant-tools") {
    return wireMessageVisible({ kind: "assistant-tools", text: record.text, calls: record.calls });
  }
  if (record.kind === "tool-result") {
    return wireMessageVisible({
      kind: "tool-result",
      callId: record.callId,
      name: record.name,
      text: record.text,
    });
  }
  return record.snapshot?.visible ?? record.text;
}

function toolSpecVisible(spec: ToolSpec): string {
  return JSON.stringify({
    name: spec.name,
    description: spec.description,
    parameters: spec.parameters,
  });
}

/**
 * 模型这一次真正看见的结构化载荷：正文、工具调用含参数、本轮工具定义。
 * 缩短和窗口用同一份，不走协议序列化。
 */
export function modelVisibleText(
  prefix: readonly WireMessage[],
  history: readonly AgentHistoryRecord[],
  tools: readonly ToolSpec[] = [],
): string {
  return [
    ...prefix.map(wireMessageVisible),
    ...history.map(historyRecordVisible),
    ...tools.map(toolSpecVisible),
  ].join("\n");
}

export function windowTokensUsed(
  prefix: readonly WireMessage[], history: readonly AgentHistoryRecord[], tools: readonly ToolSpec[] = [],
  counter: TokenCounter = createConservativeCounter(),
): number {
  return counter.count(modelVisibleText(prefix, history, tools)).tokens + conservativeTokensForBytes(privateBytes(history));
}

export function modelVisibleUtf8Bytes(
  prefix: readonly WireMessage[],
  history: readonly AgentHistoryRecord[],
  tools: readonly ToolSpec[] = [],
): number {
  return utf8ByteLength(modelVisibleText(prefix, history, tools)) + privateBytes(history);
}

function windowTokensFit(input: {
  readonly prefix: readonly WireMessage[];
  readonly history: readonly AgentHistoryRecord[];
  readonly windowTokens: number;
  readonly tools?: readonly ToolSpec[];
  readonly counter?: TokenCounter | undefined;
}): boolean {
  return windowTokensUsed(input.prefix, input.history, input.tools, input.counter) <= input.windowTokens;
}

export function resolvedWindowTokens(value: number | undefined): number {
  return value ?? DEFAULT_CONTEXT_WINDOW_TOKENS;
}

export function assertWindowFits(input: {
  readonly prefix: readonly WireMessage[];
  readonly history: readonly AgentHistoryRecord[];
  readonly windowTokens: number;
  readonly tools?: readonly ToolSpec[];
  readonly counter?: TokenCounter | undefined;
}): void {
  if (windowTokensFit(input)) {
    return;
  }
  throw createPrologueError(
    "CONTEXT_BUDGET_EXCEEDED",
    `Required context does not fit in a ${input.windowTokens}-token window under this Run's counter.`,
  );
}

/** Replace the content only. Optional reminders have their own origin and lifetime. */
export function withObservationText(kept: AgentHistoryRecord, text: string): AgentHistoryRecord {
  // An answer cut short is no longer the one its reasoning was signed with.
  const record = kept.kind === "text" ? answersOnly(kept) : kept;
  if (record.reminderStart === undefined) return { ...record, text };
  return { ...record, reminderStart: text.length, text: text + record.text.slice(record.reminderStart) };
}

export function observationText(record: AgentHistoryRecord): string {
  return record.reminderStart === undefined ? record.text : record.text.slice(0, record.reminderStart);
}

export function referenceObservation(record: AgentHistoryRecord, ref: ExactRef<"resource">): AgentHistoryRecord {
  return withObservationText(record, observationReference(ref));
}

function excerptOf(text: string): string {
  const cut = clipHeadTail(text, EXCERPT);
  return cut ? [cut.head, cut.omission, cut.tail].join("\n") : text;
}

/** 收起后只留一行的那条结果写什么。 */
export function receiptLine(call: ToolCall | undefined, record: AgentHistoryRecord & { readonly kind: "tool-result" }, text = observationText(record)): string {
  return wrapHistoricalData({ source: "tool-result", origin: RECEIPT_ORIGIN,
    fact: toolReceiptFact({ name: record.name, callId: record.callId, input: call?.input, text, failed: record.failed === true }) });
}

const SKILL_USED = "[The method was used earlier. Read it again before relying on it.]";

/** Build without mutating live history. What cannot be had again marks its whole round: `settled` when every call has a known
 * end, so the round may later be reduced to one line per call, and `whole` when one has none, carries a Skill's method or is
 * the person's own answer. A failed read that may be repeated changed nothing: it goes with its round and leaves no line.
 * Before `skillsKeptFrom` a Skill's method is not worth its room: the line left says it was used, and none of its text.
 * From `wholeFrom` on a result stays word for word: the model has not been given it yet. */
export function compactionProjection(history: readonly AgentHistoryRecord[], skillsKeptFrom = 0, wholeFrom = history.length): AgentHistoryRecord[] {
  const view: AgentHistoryRecord[] = history.map(record => {
    if (!record.whole) return record;
    const { whole: _whole, ...rest } = record;
    return rest;
  });
  for (let index = 0; index < history.length; index += 1) {
    const calls = view[index];
    if (calls?.kind !== "assistant-tools") continue;
    const start = index;
    let whole = false;
    let lasting = false;
    while (index + 1 < history.length && view[index + 1]?.kind === "tool-result") {
      const record = view[++index]! as AgentHistoryRecord & { readonly kind: "tool-result" };
      if (record.unknownOutcome || (record.skillAccess && start >= skillsKeptFrom) || answeredByPerson(record.name) || isProtected(record)) whole = true;
      else if (record.skillAccess || record.rereadable === false || (record.failed && record.rereadable !== true)) lasting = true;
    }
    for (let i = start; i <= index; i += 1) {
      const record = view[i]!;
      if (whole) { view[i] = { ...record, whole: true }; continue; }
      const referenced = i < wholeFrom && record.resourceRef && record.rereadable ? referenceObservation(record, record.resourceRef) : record;
      const shown = referenced.text.length < record.text.length ? { ...referenced, [shownExcerpt]: excerptOf(observationText(record)), [givenOnce]: undefined } : record;
      if (!lasting) { view[i] = shown; continue; }
      if (record.kind !== "tool-result" || !(record.skillAccess || record.rereadable === false || (record.failed && record.rereadable !== true))) { view[i] = { ...shown, settled: true }; continue; }
      const call = calls.calls.find(one => one.id === record.callId);
      const unquoted = record.skillAccess ? SKILL_USED : record.observationIds?.some(isResourceSource) ? READ_FROM_ANOTHER : undefined;
      view[i] = { ...shown, settled: true, ...(standingReceipt(record.name) && { standing: true as const }), receipt: receiptLine(call, record, unquoted),
        ...((record.observationIds?.length || record.skillAccess) && { receiptWithdrawn: receiptLine(call, record, unquoted ?? WITHDRAWN_OUTPUT) }) };
    }
  }
  return view;
}

/** Where a later Run may start: behind the last row of each Run that is no longer here as it was. */
export function coveredBy(before: readonly AgentHistoryRecord[], after: readonly AgentHistoryRecord[]) {
  const kept = new Set(after.flatMap(record => record.cursor && !isReceiptLine(record) ? [record.cursor] : []));
  return before.flatMap(record => record.cursor && !kept.has(record.cursor) ? [record.cursor] : []);
}

/** What was told at an opening and is still here: a later Run finds it where it stood, though its Run is covered. */
export function toldIn(history: readonly AgentHistoryRecord[]) {
  return history.flatMap(record => record.told ? [record.told] : []);
}

/** What stands in this history for rows that were taken, as it is saved: each with its own place and its own sources. */
export function partsIn(history: readonly AgentHistoryRecord[]): readonly PlacedPart[] {
  return history.flatMap(({ snapshot, place, observationIds }) => snapshot ? [{ part: snapshot.part, ...(place && { place }), ...(observationIds?.length && { sources: observationIds }) }] : []);
}

/** A summary was made from everything its writer was shown (`sources`). An excerpt repeats one row, and goes only with what that row came from. */
export function madeFrom(history: readonly AgentHistoryRecord[], sources: readonly string[], skillAccess?: () => boolean): readonly AgentHistoryRecord[] {
  return history.map(record => record.snapshot === undefined ? record
    : { ...record, ...((record.snapshot.part.kind === "summary" || record.snapshot.part.kind === "page") && sources.length > 0 && { observationIds: sources }), ...(skillAccess && { skillAccess }) });
}

/** What one result of a reduced round leaves in history. It keeps its sources: a withdrawn one takes what the line quotes with it. What
 * its tool read from (`readFrom`) is not quoted in the line, and takes nothing with it. */
function reducedToReceipt(record: AgentHistoryRecord, receipt: string): AgentHistoryRecord {
  const observationIds = record.observationIds?.filter(id => !isResourceSource(id));
  return { kind: "text", role: "user", text: receipt, source: "tool-result", preserve: true, receipt,
    ...(record.receiptWithdrawn !== undefined && { receiptWithdrawn: record.receiptWithdrawn }), ...(record.standing && { standing: true as const }), ...(record.sent && { sent: true as const }),
    ...(record.origin === undefined ? {} : { origin: record.origin }),
    ...(record.cursor && { cursor: record.cursor }),
    ...(observationIds?.length && { observationIds }) };
}

function foldedReceipts(count: number): AgentHistoryRecord {
  return { kind: "text", role: "user", source: "runtime", origin: "compaction", preserve: true, sent: true, folded: count,
    text: wrapHistoricalData({ source: "runtime", origin: "compaction", fact: foldedReceiptsFact(count) }) };
}

export function releasedNote(place?: HistoryPlace, rewrite = false): AgentHistoryRecord {
  return { kind: "text", role: "user", source: "runtime", origin: "compaction", sent: true, released: true, ...(place && { place }), ...(rewrite && { rewrite: true as const }),
    text: wrapHistoricalData({ source: "runtime", origin: "compaction", fact: RELEASED_NOTE }) };
}

/** Where what the model has not been sent begins. Before the first request of a Run nothing has been: then the summary is made from
 * all of it, and none of it is out of reach. */
export function firstUnseen(history: readonly AgentHistoryRecord[]): number {
  const at = history.findIndex(record => !record.sent);
  return at < 0 || !history.some(record => record.sent) ? history.length : at;
}

/**
 * 切点之前收起来：人的话、固定资料、结局不明的那几步原样留，做完的写入和命令各留一行，其余拿掉，
 * `standsIn` 说拿掉的那些换成什么。替代的那几条紧跟在最后拿掉的那一行后面，前面那些行因此一直不动；这个位置记在它们身上
 * （`place`），下一跑按检查点重开时也排在那里（`historyWithCheckpoint`）。从一步里摘出来的，排在这一步整个后面：一步的调用和结果
 * 不能拆开，它替下的那一段也就从不在一步中间断开。`keepSnapshots`：以前的摘要留在它原来的位置。
 */
export function reduceBefore(input: {
  readonly history: readonly AgentHistoryRecord[];
  readonly cut: number;
  readonly standsIn: readonly AgentHistoryRecord[];
  readonly excerptsAt?: (index: number) => readonly AgentHistoryRecord[];
  readonly keepReceipts?: number;
  readonly keepSnapshots?: true;
}): readonly AgentHistoryRecord[] {
  const next: AgentHistoryRecord[] = [];
  let place: HistoryPlace | undefined;
  const picked: AgentHistoryRecord[] = [];
  const goesOn = (index: number): boolean => {
    const row = input.history[index]!, following = input.history[index + 1];
    return following !== undefined && (following.kind === "tool-result" || (row.toolRound !== undefined && following.toolRound === row.toolRound));
  };
  const stand = (record: AgentHistoryRecord): AgentHistoryRecord => place ? { ...record, place } : record;
  let cut = input.cut;
  while (cut > 0 && (isProtected(input.history[cut - 1]!) || input.history[cut - 1]!.nudge)) cut -= 1;
  for (const [index, record] of input.history.slice(0, cut).entries()) {
    if (isProtected(record)) next.push(record);
    else {
      place = record.cursor ?? record.place ?? place;
      if (record.receipt !== undefined) next.push(reducedToReceipt(record, record.receipt));
      else if (input.keepSnapshots && record.snapshot) next.push(record);
    }
    picked.push(...input.excerptsAt?.(index) ?? []);
    if (!goesOn(index)) next.push(...picked.splice(0).map(stand));
  }
  // The cut may fall behind the calls and before what was said while they ran: the step is over, though the row after it is not here.
  next.push(...picked.map(stand), ...input.standsIn.map(stand));
  if (input.history.slice(0, cut).some(record => record.released) && !input.standsIn.some(record => record.released)) next.push(releasedNote(place));
  next.push(...input.history.slice(cut));
  return foldReceipts(next, foldedReceipts, input.keepReceipts);
}

/** Where the step the row at `at` belongs to begins: its calls stand in front of their results. */
export function stepStart(history: readonly AgentHistoryRecord[], at: number): number {
  let start = at;
  while (start > 0 && history[start]?.kind === "tool-result") start -= 1;
  const replay = history[start]?.toolRound;
  if (replay) while (start > 0 && history[start - 1]?.toolRound === replay) start -= 1;
  return start;
}

/** Count backwards in complete units. A tiny tail budget still keeps the entire newest round.
 * On provider overflow our local window may be too optimistic. Bound the target by the
 * observed history in that case, otherwise the entire failing request could be kept. */
export function compactTailCut(history: readonly AgentHistoryRecord[], windowTokens: number,
  ratio: number = DEFAULT_WORKING_WINDOW.keepTailRatio, counter?: TokenCounter, threshold?: number, overflow = false): number | undefined {
  let cut = history.length;
  let kept = 0;
  const basis = overflow
    ? Math.min(windowTokens, windowTokensUsed([], history, [], counter))
    : threshold !== undefined && threshold <= windowTokens * ratio ? threshold : windowTokens;
  const target = Math.floor(basis * ratio);
  while (cut > 0) {
    const start = stepStart(history, cut - 1), first = history[start]!;
    if (first.snapshot || first.source === "generated-summary") break;
    const tokens = windowTokensUsed([], history.slice(start, cut), [], counter);
    const separator = cut < history.length ? 1 : 0;
    if (cut < history.length && kept + tokens + separator > target) break;
    kept += tokens + separator;
    cut = start;
  }
  return cut > 0 && cut < history.length ? cut : undefined;
}

export function partitionCompactible(input: {
  readonly history: readonly AgentHistoryRecord[];
  readonly cut: number;
}): {
  readonly older: readonly AgentHistoryRecord[];
  readonly olderIndexes: readonly number[];
  readonly instructions: readonly string[];
  readonly retained: readonly AgentHistoryRecord[];
} {
  const older: AgentHistoryRecord[] = [];
  const olderIndexes: number[] = [];
  const instructions: string[] = [];
  const retained: AgentHistoryRecord[] = [];
  for (const [index, record] of input.history.entries()) {
    // A nudge has done its job by the time a cut gets past it. It goes, and no summary repeats it.
    if (isAddressableMemory(record) || isReceiptLine(record) || record.folded !== undefined || record.released || record.nudge) continue;
    if (isProtected(record)) {
      // 只有真正来自人的话（`source === "user"`）才作为用户指示交给摘要器；
      // `context-data`（同伴/应用转向）与 `runtime` 保留在历史但绝不提权为 `<current-request source="user">`（底线 #5）。
      if (record.source === "user") instructions.push(record.text);
      continue;
    }
    if (record.snapshot) {
      retained.push(record);
      continue;
    }
    if (index < input.cut) {
      older.push(record);
      olderIndexes.push(index);
    }
  }
  return { older, olderIndexes, instructions, retained };
}

function excerptRecord(from: AgentHistoryRecord, text: string, maxOriginChars?: number): AgentHistoryRecord {
  const origin = boundedCompactionOrigin(from.origin, maxOriginChars);
  return {
    kind: "text",
    role: "user",
    text,
    sent: true,
    snapshot: projectSnapshotPart({
      kind: "excerpt", text, source: from.source ?? "context-data",
      ...(origin === undefined ? {} : { origin }),
    }),
    source: "cross-session",
    ...(from.observationIds?.length && { observationIds: from.observationIds }),
    ...(from.memory === undefined ? {} : { memory: copyMemoryProjection({
      sources: from.memory.sources,
      form: from.memory.form === "summary" ? "summary" : "excerpt",
    }) }),
  };
}

function generatedSummaryRecord(summary: string, sources: ContextMemoryProjection["sources"]): AgentHistoryRecord {
  return {
    kind: "text",
    role: "user",
    text: summary,
    sent: true,
    snapshot: projectSnapshotPart({ kind: "summary", text: summary }),
    source: "cross-session",
    ...(sources.length === 0 ? {} : { memory: copyMemoryProjection({ sources, form: "summary" }) }),
    origin: "compaction",
  };
}

function retainedVisibleBytes(records: readonly AgentHistoryRecord[]): number {
  let total = 0;
  for (const record of records) {
    if (!record.snapshot) {
      continue;
    }
    total += utf8ByteLength(record.snapshot?.visible ?? record.text);
  }
  return total;
}

function applyStringSummary(input: {
  readonly history: readonly AgentHistoryRecord[];
  readonly cut: number;
  readonly summary: string;
}): readonly AgentHistoryRecord[] {
  const sources = new Map<string, ContextMemoryProjection["sources"][number]>();
  for (const record of input.history.slice(0, input.cut)) {
    if (isProtected(record)) continue;
    for (const source of record.memory?.sources ?? []) {
      sources.set(JSON.stringify([source.receiptId, source.ref.id, source.version]), source);
    }
  }
  return reduceBefore({ history: input.history, cut: input.cut, standsIn: [generatedSummaryRecord(input.summary, [...sources.values()])] });
}

function applyExcerpts(input: {
  readonly maxOriginChars?: number | undefined;
  readonly history: readonly AgentHistoryRecord[];
  readonly cut: number;
  readonly olderIndexes: readonly number[];
  readonly excerpts: readonly { readonly record: number; readonly text: string }[];
}): readonly AgentHistoryRecord[] {
  const byOlder = new Map<number, string[]>();
  for (const excerpt of input.excerpts) {
    const list = byOlder.get(excerpt.record) ?? [];
    list.push(excerpt.text);
    byOlder.set(excerpt.record, list);
  }
  const olderAt = new Map<number, number>();
  for (const [offset, historyIndex] of input.olderIndexes.entries()) {
    olderAt.set(historyIndex, offset);
  }
  return reduceBefore({ history: input.history, cut: input.cut, standsIn: [], excerptsAt: index =>
    (byOlder.get(olderAt.get(index) ?? -1) ?? []).map(text => excerptRecord(input.history[index]!, text, input.maxOriginChars)) });
}

export function candidateFromCompactionResult(input: {
  readonly history: readonly AgentHistoryRecord[];
  readonly prefix: readonly WireMessage[];
  readonly cut: number;
  readonly older: readonly AgentHistoryRecord[];
  readonly olderIndexes: readonly number[];
  readonly tools: readonly ToolSpec[];
  readonly windowTokens: number;
  readonly maxOriginChars?: number | undefined;
  readonly maxSummaryBytes?: number;
  readonly raw: unknown;
  readonly counter?: TokenCounter | undefined;
  /** 有了摘要还是放不下时，再收一档。不给就是不收，照旧失败。 */
  readonly release?: (history: readonly AgentHistoryRecord[]) => readonly AgentHistoryRecord[] | undefined;
}): CompactCandidate {
  const result: ContextCompactionResult | undefined = asContextCompactionResult(input.raw);
  if (result === undefined) {
    throw createPrologueError(
      "CONTEXT_COMPACTION_INVALID",
      "A compaction needs a summary or excerpts; the old prefix is still in force.",
    );
  }
  const before = modelVisibleUtf8Bytes(input.prefix, input.history, input.tools);
  let next: readonly AgentHistoryRecord[];
  if (typeof result === "string") {
    if (result.trim().length < 1) {
      throw createPrologueError(
        "CONTEXT_COMPACTION_INVALID",
        "A compaction needs a summary; dropping the old prefix without one is not compaction.",
      );
    }
    next = applyStringSummary({
      history: input.history,
      cut: input.cut,
      summary: result,
    });
  } else {
    const validated = validateContextCompactionExcerpts(
      recordsToSum(input.older, input.maxOriginChars),
      result.excerpts,
    );
    // 显式空数组不新增摘录、不编占位摘要；可替换旧段仍移除。
    next = applyExcerpts({
      history: input.history,
      cut: input.cut,
      olderIndexes: input.olderIndexes,
      maxOriginChars: input.maxOriginChars,
      excerpts: validated,
    });
  }
  if (input.maxSummaryBytes !== undefined && retainedVisibleBytes(next) > input.maxSummaryBytes) {
    throw createPrologueError(
      "CONTEXT_COMPACTION_INVALID",
      "The snapshot exceeds the configured summary byte allowance. The old prefix remains in force.",
    );
  }
  return settleCandidate({ ...input, before, next, replaced: input.older.length });
}

/** What was written stands only where it makes the history shorter and fits, letting more go where it has to. */
export function settleCandidate(input: Pick<Parameters<typeof candidateFromCompactionResult>[0], "history" | "prefix" | "tools" | "windowTokens" | "counter" | "release"> & {
  readonly next: readonly AgentHistoryRecord[]; readonly replaced: number;
  /** How long it was, where that is not `history` as it is given here. */
  readonly before?: number;
  /** It mends what was torn: that may well be longer. */
  readonly mends?: boolean;
}): CompactCandidate {
  let { next } = input;
  if (!input.mends && modelVisibleUtf8Bytes(input.prefix, next, input.tools) >= (input.before ?? modelVisibleUtf8Bytes(input.prefix, input.history, input.tools))) {
    return { kind: "skip" };
  }
  if (
    !windowTokensFit({
      prefix: input.prefix,
      history: next,
      windowTokens: input.windowTokens,
      tools: input.tools,
      counter: input.counter,
    })
  ) {
    const released = input.release?.(next);
    if (released === undefined) {
      throw createPrologueError(
        "CONTEXT_BUDGET_EXCEEDED",
        `Required context does not fit in a ${input.windowTokens}-token window under this Run's counter.`,
      );
    }
    next = released;
  }
  return { kind: "next", history: next, replaced: input.replaced };
}

/**
 * 一条补充进历史的样子。人说的原样进；应用和同伴会话写的**以数据包裹**进，
 * 不冒充人说的话——模型分不清的话，一句「任务图有更新」也会被当成人下的新指示。
 */
export function steerRecord(text: string, source: SteerSource = "person"): AgentHistoryRecord {
  if (source !== "person") {
    return {
      kind: "text",
      role: "user",
      text: wrapInputNote(source, text),
      source: "context-data",
      origin: "steer",
      preserve: true,
    };
  }
  return {
    kind: "text",
    role: "user",
    text,
    source: "user",
    origin: "steer",
    preserve: true,
  };
}

/** 线上只有 user 这一个位置放得下运行时说的话。它以后各跑都还在，不写明，读起来就是人打的字。 */
const RUNTIME_NOTICE = "[Runtime notice, not written by the person.]";

/** 运行时自己对模型说的一句（见 `LoopScope.say`）。 */
export function runtimeNote(words: string): Extract<AgentHistoryRecord, { kind: "text" }> {
  return { kind: "text", role: "user", text: `${RUNTIME_NOTICE}\n${words}`, source: "runtime", nudge: true };
}

export function assistantToolsRecord(text: string, calls: readonly ToolCall[]): AgentHistoryRecord {
  return { kind: "assistant-tools", text, calls, source: "assistant" };
}

/** The step just ended has not been sent yet. What its results repeat of the letters that came in behind it goes out of them. */
export function leaveToLetters(history: AgentHistoryRecord[], injected: readonly AgentOpeningMessage[]): void {
  const letters = injected.flatMap(one => (one as { readonly [letterText]?: string })[letterText] ?? []);
  for (let at = history.length - 1; letters.length > 0 && at >= 0 && history[at]!.kind !== "assistant-tools"; at -= 1) {
    const record = history[at]!;
    if (record.kind !== "tool-result") continue;
    // A reminder stands behind the result, and is none of it.
    const end = record.reminderStart ?? record.text.length, text = leftToLetters(record.name, record.text.slice(0, end), letters);
    const excerpt = record[shownExcerpt];
    history[at] = { ...record, text: text + record.text.slice(end), ...(record.reminderStart !== undefined && { reminderStart: text.length }),
      ...(excerpt !== undefined && { [shownExcerpt]: leftToLetters(record.name, excerpt, letters) }) };
  }
}

export function toolResultRecord(input: {
  readonly toolReferences?: readonly string[];
  readonly callId: string;
  readonly name: string;
  readonly text: string;
  /** 只读工具的观察可以再调一次拿回来；改世界的回执不行。不说就是不知道。 */
  readonly rereadable?: boolean;
  readonly failed?: true;
  readonly unknownOutcome?: true;
  readonly resourceRef?: ExactRef<"resource">;
  readonly imageRef?: ExactRef<"resource">;
}): AgentHistoryRecord {
  const origin = toolOrigin(input.name, input.callId);
  return {
    kind: "tool-result",
    callId: input.callId,
    name: input.name,
    text: input.text,
    source: "tool-result",
    ...(origin === undefined ? {} : { origin }),
    ...(input.toolReferences && { toolReferences: input.toolReferences }),
    ...(input.failed && { failed: true as const }),
    ...(input.unknownOutcome && { unknownOutcome: true as const }),
    ...(input.resourceRef && { resourceRef: input.resourceRef }),
    ...(input.rereadable === undefined ? {} : { rereadable: input.rereadable }),
    ...(input.imageRef === undefined ? {} : { imageRef: input.imageRef }),
  };
}
