/**
 * **模型想过的，跟着它那一段回复走。**
 *
 * 有的协议、有的 App 要求一步连同它背后的思考一起送回去。思考只在两处：循环自己的历史里，和 `session/core/kept-thinking.ts`
 * 替会话留着的那一份——都在内存里。事件账、导出、摘要器的材料、给 App 看的请求正文里都没有它。能不能带由 `thinking-carry.ts` 判；
 * 这里是对历史做的几件事：开场时接上前几跑的、前面换过就拿掉、该全走的时候一起走、走了之后那几步改用数据说。
 */
import { answersOnly, compactionProjection, shownExcerpt, type AgentHistoryRecord, type NativeContinuationTarget } from "./compaction-history.js";
import { RECEIPT_ORIGIN, wrapHistoricalData } from "../../context/core/index.js";
import type { KeptStep } from "../../session/core/index.js";
import { sameJsonValue, sameNativeTarget, type ModelParams, type NativeContentBlock, type ToolCall } from "../../model/core/index.js";

type Blocks = readonly NativeContentBlock[];
type Steps = ReadonlyMap<string, KeptStep>;

/**
 * 内置循环和装配之间的一条窄缝。**不在 `AgentLoopInput` 上**：那一份 App 换循环时拿得到，思考不给它看。
 */
export interface RunThinking {
  /** 这一跑。改用数据说的步骤写明是哪一跑做的，下一跑照账写出来才是同样的字。 */
  readonly run: string;
  /** 前几跑留下的，按写下它的那次模型调用。 */
  readonly earlier: Steps;
  /**
   * 发出前、压缩前各问一次：给模型看过的（记忆、资源、存下的输出、方法）有没有哪样已经撤了、删了。
   * 然后把这一份历史里新出现的也记上。
   */
  refresh(history: readonly AgentHistoryRecord[], nowMs: number, signal?: AbortSignal): Promise<boolean>;
  /** 同一个问题，派出那一刻同步再问一次。 */
  lost(nowMs: number): boolean;
  /**
   * 照着整份请求写的摘要，看得见历史里的思考，思考又可能引到它看过的每一样：这些都记成摘要的来源，撤了哪样摘要就作废。
   * `undefined`：看过摘要不许留的东西（记忆、方法的正文），那就不照整份请求写。
   */
  quotable(nowMs: number): readonly string[] | undefined;
  /** 这一跑停了：历史里还带着的，留给下一跑。 */
  keep(history: readonly AgentHistoryRecord[], target: NativeContinuationTarget): void;
}

const isThinking = (block: NativeContentBlock): boolean => block.type !== "tool_use" && block.type !== "text";
/** 签过名的：对方会拿它前面的每一个字去核。 */
export const isSigned = (block: NativeContentBlock): boolean => block.type === "thinking" || block.type === "redacted_thinking";

export function hasThinking(record: AgentHistoryRecord): boolean {
  return record.kind !== "tool-result" && record.native?.some(isThinking) === true;
}

/** 这几块说的就是这几条调用。工具名是线上的写法，由协议适配器去对。 */
function sameCalls(blocks: Blocks, calls: readonly Pick<ToolCall, "id" | "input">[]): boolean {
  const own = blocks.filter(block => block.type === "tool_use");
  return own.length === calls.length && own.every((block, at) => block.id === calls[at]!.id && sameJsonValue(block.input, calls[at]!.input));
}

/** 这个目标会不会拒收一条不带思考的调用：Messages 协议开着思考时，和 App 说了 `reasoningReplay` 的 Chat 端点。 */
export function wantsThinking(target: Pick<NativeContinuationTarget, "protocol">, params: ModelParams = {}): boolean {
  return params.thinking !== "disabled" &&
    (target.protocol === "anthropic-compatible" || (target.protocol === "openai-compatible" && params.reasoningReplay === true));
}

/**
 * 前几跑的回复接上它自己的思考。留着的那一份字和调用都和这一段一样才接，所以接上去只会多出思考，说过的话一个字不会变；
 * 一段回复的正文和调用没有落在同一条里（整理停在它们中间，前面那句已经不在了），也不接。
 *
 * 思考在手上的那一步还能不能以调用的样子送，只在这里定：接不上的，这个目标可能会拒收，改用数据说（`tellGoneSteps`）。
 */
export function bringThinking(history: AgentHistoryRecord[], earlier: RunThinking["earlier"], target: NativeContinuationTarget): void {
  for (const [at, record] of history.entries()) {
    const step = record.reply === undefined ? undefined : earlier.get(record.reply);
    if (step === undefined || record.kind === "tool-result") continue;
    if (step.text === record.text && sameCalls(step.native, record.kind === "text" ? [] : record.calls)) history[at] = { ...record, ...step, nativeTarget: target };
    else if (record.kind === "assistant-tools") history[at] = { ...record, nativeTarget: target };
  }
}

/**
 * 想过的拿掉，这一段照旧。签过名的几块可以单独拿掉，剩下的正文和调用原样送，对方写明收。`reasoning_content` 不行：
 * 拿掉了就只能改用数据说（`tellGoneSteps`）。
 */
function withoutThought(record: AgentHistoryRecord): AgentHistoryRecord {
  return record.kind !== "tool-result" && record.native?.some(isSigned)
    ? { ...record, native: record.native.filter(block => !isSigned(block)) } : answersOnly(record, true);
}

/**
 * 签过名的思考只在它前面和签的时候一个字不差时才带。前面换过（系统提示、工具、开场、缩短的旧结果、压缩），从第一处不同往后的都拿掉；
 * 换过之后才想的，前面就是换过的那一份，照带。`fronts` 是这次请求里每一行前面的摘要（`frontsOf`）。
 */
export function leaveUnbound(history: AgentHistoryRecord[], fronts: readonly string[]): boolean {
  let changed = false;
  for (const [at, record] of history.entries()) {
    if (record.front === undefined || record.front === fronts[at] || !hasThinking(record)) continue;
    history[at] = withoutThought(record);
    changed = true;
  }
  return changed;
}

/** 放不下的时候：这几次模型调用想过的先走，写下的照旧。 */
export function leaveThinking(history: AgentHistoryRecord[], of: { has(reply: string): boolean }): boolean {
  let changed = false;
  for (const [at, record] of history.entries()) {
    if (!hasThinking(record) || !of.has(record.reply ?? "")) continue;
    history[at] = withoutThought(record);
    changed = true;
  }
  return changed;
}

/** 想过的，在或已经拿掉的，对方收到这一段都可能去找它。 */
export const thoughtOver = (record: AgentHistoryRecord): boolean => hasThinking(record) || record.front !== undefined;

/**
 * 到此为止想过的全部走，不只是可能引到的那一段：看过的东西撤了，或者对方不收。想过的那几步不再以调用的样子送——
 * 有的服务照着调用编号自己把思考找回来，找不回来就拒收。
 */
export function dropThinking(history: AgentHistoryRecord[]): boolean {
  let changed = false;
  for (const [at, record] of history.entries()) {
    if (!thoughtOver(record)) continue;
    history[at] = answersOnly(record, true);
    changed = true;
  }
  return changed;
}

/** 思考不在手上、对方又要它的那几步，改用数据说：调用一行、结果一行，和重启之后续聊的写法一样。 */
export function tellGoneSteps(history: AgentHistoryRecord[], target: NativeContinuationTarget, params: ModelParams, run?: string): boolean {
  if (!wantsThinking(target, params)) return false;
  let changed = false;
  for (let at = 0; at < history.length; at += 1) {
    const step = history[at]!;
    if (step.kind !== "assistant-tools" || step.native || !step.nativeTarget || !sameNativeTarget(step.nativeTarget, target)) continue;
    let end = at + 1;
    while (history[end]?.kind === "tool-result") end += 1;
    // Every earlier Run ends in a row that names it, so the first name from here on is the Run this step belongs to. None: it is this one.
    const of = history.slice(at).find(record => record.cursor?.runId !== undefined)?.cursor?.runId ?? run;
    const rows = asData(history.slice(at, end), of === undefined ? RECEIPT_ORIGIN : `run:${of}`);
    history.splice(at, end - at, ...rows);
    at += rows.length - 1;
    changed = true;
  }
  return changed;
}

function asData(step: readonly AgentHistoryRecord[], origin: string): AgentHistoryRecord[] {
  const toolRound = `step:${step[0]!.reply ?? ""}:${JSON.stringify(step[1]?.cursor?.through ?? "")}`;
  const kept = compactionProjection(step);
  return step.flatMap((record, at): AgentHistoryRecord[] => {
    const { whole, settled, receipt, receiptWithdrawn, standing } = kept[at]!;
    const row = { kind: "text" as const, role: "user" as const, toolRound, ...((whole || settled) && { preserve: true }),
      ...(settled && { settled }), ...(receipt !== undefined && { receipt }), ...(receiptWithdrawn !== undefined && { receiptWithdrawn }), ...(standing && { standing }), ...(record.sent && { sent: record.sent }) };
    if (record.kind === "assistant-tools") {
      return [...(record.text ? [{ kind: "text" as const, role: "assistant" as const, text: record.text, source: "assistant" as const, ...(record.sent && { sent: record.sent }) }] : []),
        ...record.calls.map(call => ({ ...row, source: "context-data" as const, toolCall: true as const,
          text: wrapHistoricalData({ source: "context-data", origin, fact: { kind: "tool-call", name: call.name, callId: call.id, input: call.input } }) }))];
    }
    if (record.kind !== "tool-result") return [record];
    const { kind, callId, name, text, image: _image, imageRef: _picture, toolReferences: _tools, reminderStart: _offset, [shownExcerpt]: excerpt, ...facts } = record;
    const said = (words: string) => wrapHistoricalData({ source: "tool-result", origin,
      fact: { kind, name, callId, ...(record.failed && { outcome: "failed" }), text: words, ...(record.resourceRef && { resourceRef: record.resourceRef }) } });
    return [{ ...facts, ...row, source: "tool-result", text: said(text), ...(excerpt !== undefined && { [shownExcerpt]: said(excerpt) }) }];
  });
}

/**
 * 留给下一跑的：历史里还在的、写给这个目标的那几段。压缩拿走的、换目标时丢掉的，这里就没有了。
 * Responses 的密文不在内：那一协议的状态只在一跑之内续接。Messages 协议上没想过的那几步也不在内：账上看得出来，照账写就是原样；
 * 想过、又拿掉了的在内：下一跑要照这一跑送过的样子送。
 */
export function thinkingToKeep(history: readonly AgentHistoryRecord[], target: NativeContinuationTarget): Steps {
  const steps = new Map<string, KeptStep>();
  for (const record of history) {
    if (record.kind === "tool-result" || record.reply === undefined || !record.native || !record.nativeTarget) continue;
    if (target.protocol === "anthropic-compatible" && !thoughtOver(record)) continue;
    if (!sameNativeTarget(record.nativeTarget, target) || record.native.some(block => block.type === "reasoning" || block.type === "compaction")) continue;
    // Messages sends these blocks as the whole reply: they are kept only where they say what it said.
    if (target.protocol === "anthropic-compatible" && record.native.flatMap(block => block.type === "text" ? [block.text] : []).join("") !== record.text) continue;
    steps.set(record.reply, { text: record.text, native: record.native, ...(record.front !== undefined && { front: record.front }) });
  }
  return steps;
}
