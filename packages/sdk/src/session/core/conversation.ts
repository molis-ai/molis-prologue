import { createPrologueError, isPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { withoutLiftedCalls, inputAcceptedAt, snapshotInputOriginal, type InputOriginal, type ModelEvent, type OpeningTold } from "../../model/core/index.js";
import { projectOpening, type SessionOpeningOmission, type SessionOpeningReader } from "./opening.js";
import { isTerminalEventType, type TerminalRunState } from "./run.js";

/**
 * 一轮已提交对话里，人说的那几句。
 *
 * **只收人说的。** 系统提示、召回的记忆如果当时被记成了 `prompt` 且
 * `role` 不是 `user`，不会出现在这里。
 */
export interface ConversationUserMessage {
  readonly text: string;
  readonly atMs: number;
  readonly acceptedAtMs?: number;
  readonly original?: InputOriginal;
  readonly steerId?: string;
  /** 不是人说的：应用通知或同伴会话交来的话。缺省是人。 */
  readonly source?: "app" | "peer";
  /**
   * 这一跑里**没被读到**的那一条补充（没有哪段被留下的回复带着它）。App 看得见全文；
   * 后续入模的历史里它只剩一条不带正文的说明——历史可见不等于获准消费。
   * 别的会话来的信（没有 `steerId`）：开场放不下，这一跑没看见它。它已经收下，下一跑读得到全文，排在这一跑后面。
   */
  readonly unread?: true;
  /** 开跑时从会话排队里带进来的。 */
  readonly carried?: { readonly from?: string };
}

/**
 * 一轮已提交事件账上的一条公开事实。
 *
 * 按事件顺序排列：用户原文、相邻助手正文、工具调用、工具结果。
 * 系统提示、隐藏推理、未知 Provider 帧不在这里。
 */
export type ConversationFact =
  | { readonly kind: "recovery"; readonly text: string }
  | {
      readonly kind: "user";
      readonly text: string;
      readonly atMs: number;
      readonly acceptedAtMs?: number;
      readonly original?: InputOriginal;
      readonly steerId?: string;
      readonly source?: "app" | "peer";
      readonly unread?: true;
      readonly carried?: { readonly from?: string };
    }
  /** 开场时说过、留在会话里的几样，按说的先后。资料和记忆只有引用。 */
  | { readonly kind: "told"; readonly items: readonly OpeningTold[] }
  | { readonly kind: "steer-applied"; readonly steerId: string }
  /** 运行时自己对模型说的一句。 */
  | { readonly kind: "runtime-said"; readonly text: string }
  | { readonly kind: "assistant"; readonly text: string }
  | {
      readonly kind: "tool-call";
      readonly name: string;
      readonly callId: string;
      readonly input: Readonly<Record<string, unknown>>;
    }
  | {
      readonly outcome?: "returned" | "failed";
      readonly errorCode?: string;
      readonly observationIds?: readonly string[];
      readonly skillBound?: true;
      readonly rereadable?: true;
      readonly kind: "tool-result";
      readonly name: string;
      readonly callId: string;
      readonly text: string;
      readonly resourceRef?: ExactRef<"resource">;
    };

/**
 * 一次已终态 Run 投影出来的双方文本。
 *
 * 终态写在 `state` 上：**取消和失败不是完整答案**，部分模型输出仍可读。
 * `user` / `assistant` 是给既有消费者的聚合字段；入模走 `entries`。
 */
export interface ConversationTurn {
  readonly runRef: ExactRef<"run">;
  readonly state: TerminalRunState;
  readonly user: readonly ConversationUserMessage[];
  /** 这一轮模型吐出的正文。没有就是没有，不编一句。 */
  readonly assistant: string | undefined;
  /** 按事件顺序的语义条目。工具前后的正文和中途用户话不会被重排。 */
  readonly entries: readonly ConversationFact[];
  /** 仅失败终态：已有的安全机器码。没有失败事件就没有这一项。 */
  readonly errorCode?: string;
  /** 这一轮 `find-tools` 交出过形状的延后工具。接着这段历史的 Run 照样声明它们；一个都没有就没有这一项。 */
  readonly toolsFound?: readonly string[];
}

/** 一条会话上已提交的对话投影。**不是第二本聊天账。** */
export interface SessionConversation {
  readonly sessionRef: ExactRef<"session">;
  readonly turns: readonly ConversationTurn[];
  /** Only supplied when a requested caller-opening projection omitted unattributed opening material. */
  readonly omittedOpenings?: readonly SessionOpeningOmission[];
}

/** The model call that wrote something. All but `thought` are missing when the ledger has no bill for it. `thought`: it showed some
 * of its reasoning on the way. That it did is all this says; the reasoning itself is not read back from here. */
export interface ReplySource { readonly run?: string; readonly callId?: string; readonly protocol?: string; readonly model?: string; readonly thought?: true }
/** Which reply this is, among all of a conversation. The ids of model calls start over in every process, those of Runs do not. */
export const replyKey = ({ run, callId }: Pick<ReplySource, "run" | "callId">): string | undefined =>
  callId === undefined ? undefined : JSON.stringify([run ?? null, callId]);
export interface ReplyPiece { readonly text: string; readonly reply: ReplySource }
/** Adjacent assistant text, still told apart by reply. */
interface AssistantDraft { readonly kind: "assistant-draft"; pieces: { text: string; readonly reply: ReplySource }[] }

/** Not on the public facts: only the next Run's history asks which reply wrote what. */
const written = new WeakMap<object, readonly ReplyPiece[]>();
/** The replies an assistant or tool-call fact came from, in order. A tool call came from one, with no text of its own. */
export function writtenBy(fact: object): readonly ReplyPiece[] {
  return written.get(fact) ?? [];
}
function noteWritten(fact: ConversationFact, pieces: readonly ReplyPiece[]): ConversationFact {
  written.set(fact, pieces);
  return Object.freeze(fact);
}

function terminalOf(events: readonly ModelEvent[]): TerminalRunState {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event === undefined) {
      continue;
    }
    if (isTerminalEventType(event.type)) {
      return event.type;
    }
  }
  throw createPrologueError(
    "SESSION_HISTORY_UNAVAILABLE",
    "A listed run has no terminal event; history cannot be invented.",
  );
}

function failedCodeOf(events: readonly ModelEvent[]): string | undefined {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event?.type === "failed") {
      return event.error.code;
    }
  }
  return undefined;
}

/**
 * 从一本已提交事件账投影一轮对话。
 *
 * 聚合字段仍只收用户 `prompt` 和模型 `text-delta`。有序 `entries`
 * 另外保留工具调用与结果；系统提示、隐藏推理、未知帧不进投影。
 */
export function projectConversationTurn(
  runRef: ExactRef<"run">,
  events: readonly ModelEvent[],
): ConversationTurn {
  const { user, assistant, entries, found } = projectEntries(runRef, events);
  const state = terminalOf(events);
  const errorCode = state === "failed" ? failedCodeOf(events) : undefined;
  return Object.freeze({
    runRef,
    state,
    user: Object.freeze(user),
    assistant: assistant.length > 0 ? assistant : undefined,
    entries,
    ...(errorCode === undefined ? {} : { errorCode }),
    ...(found.size === 0 ? {} : { toolsFound: Object.freeze([...found]) }),
  });
}

/** The same facts, of a Run that may still be going on. */
export function projectEntries(runRef: ExactRef<"run">, events: readonly ModelEvent[]) {
  const user: ConversationUserMessage[] = [];
  const entries: (ConversationFact | AssistantDraft)[] = [];
  let assistant = "";
  let pendingAssistant: AssistantDraft["pieces"] = [];
  /** The model call whose reply is being read. Its own bill, the last thing it leaves in the ledger, says which it was. */
  let reply: ReplySource = {};

  const flushAssistant = (): void => {
    if (pendingAssistant.length < 1) {
      return;
    }
    entries.push({ kind: "assistant-draft", pieces: pendingAssistant });
    pendingAssistant = [];
  };

  // 撤回的那一条没进过模型视野：投影里也不出现，下一跑的历史里就不会冒出来。
  const withdrawn = new Set<string>();
  const read = new Set<string>();
  const found = new Set<string>();
  for (const event of events) {
    if (event.type === "steer-withdrawn") withdrawn.add(event.steerId);
    if (event.type === "steer-read") for (const id of event.steerIds) read.add(id);
    if (event.type === "tools-found") for (const name of event.names) found.add(name);
  }
  for (const event of events) {
    if (event.type === "prompt" && event.role === "user") {
      if (event.steerId !== undefined && withdrawn.has(event.steerId)) {
        continue;
      }
      flushAssistant();
      const acceptedAtMs = inputAcceptedAt(event);
      const message = Object.freeze({ text: event.text, atMs: event.atMs,
        ...(acceptedAtMs === undefined ? {} : { acceptedAtMs }),
        ...(event.original === undefined ? {} : { original: snapshotInputOriginal(event.original, event.source, "SESSION_INPUT_INVALID")! }),
        ...(event.steerId === undefined ? {} : { steerId: event.steerId }),
        ...(event.source === "app" || event.source === "peer" ? { source: event.source } : {}),
        ...((event.steerId === undefined ? event.unread : !read.has(event.steerId)) && { unread: true as const }),
        ...(event.carried === undefined ? {} : { carried: Object.freeze({ ...event.carried }) }) });
      user.push(message);
      entries.push(Object.freeze({ kind: "user", ...message }));
      continue;
    }
    if (event.type === "opening-told") {
      entries.push(Object.freeze({ kind: "told", items: event.items }));
      continue;
    }
    if (event.type === "steer-applied") {
      flushAssistant();
      entries.push(Object.freeze({ kind: "steer-applied", steerId: event.steerId }));
      continue;
    }
    if (event.type === "runtime-said") {
      flushAssistant();
      entries.push(Object.freeze({ kind: "runtime-said", text: event.text }));
      continue;
    }
    if (event.type === "run-recovered") {
      flushAssistant();
      const questions = event.questions ?? [];
      const answered = questions.filter(question => question.answered === true).map(({ answered: _answered, ...question }) => question);
      entries.push(Object.freeze({ kind: "recovery", text: JSON.stringify({
        transcript: event.transcript,
        operations: event.operations,
        unansweredQuestions: questions.filter(question => question.answered !== true).map(question => ({
          ...question,
          state: "closed-without-answer",
        })),
        ...(answered.length === 0 ? {} : { answeredQuestions: answered.map(question => ({ ...question, state: "answered-after-interruption" })) }),
        note: (event.transcript === "durable-prefix"
          ? "The persisted event prefix was recovered; any unreported tail or usage remains unknown. "
          : "Streaming output and usage were not recovered. ")
          + "Completed operations must not be replayed; failed does not mean rolled back. "
          + (event.operations.some(operation => operation.outcome === "unknown") ? "An operation with an unknown outcome may or may not have happened: never do it again before the person or the App has said which. " : "")
          + "Re-read current files before deciding how to continue. Listed questions were already asked; their waits have ended without a submitted answer. They are not active and must not be described as unasked or still waiting."
          + (answered.length === 0 ? "" : " An answered question was answered after the interruption. The next input carries the answer with its original source.")
          + " An unsent draft is not a user answer or instruction. Missing stream events do not prove that an action never happened.",
      }) }));
      continue;
    }
    if (event.type === "text-delta") {
      const last = pendingAssistant.at(-1);
      if (last?.reply === reply) last.text += event.text;
      else if (event.text.length > 0) pendingAssistant.push({ text: event.text, reply });
      assistant += event.text;
      continue;
    }
    if (event.type === "reasoning-delta") {
      Object.assign(reply, { thought: true });
      continue;
    }
    if (event.type === "usage-recorded" && event.toolCallId === undefined) {
      Object.assign(reply, { run: runRef.id, callId: event.callId, ...(event.attempt && { protocol: event.attempt.protocol, model: event.attempt.model }) });
      reply = {};
      continue;
    }
    if (event.type === "tool-call") {
      flushAssistant();
      // An accepted steer may have flushed any number of pieces of this reply.
      // Count only its assistant text, never the user's interleaved messages.
      if (event.lifted) {
        let laterChars = 0;
        for (let i = entries.length - 1; i >= 0 && laterChars < event.lifted.sourceChars; --i) {
          const { [i]: entry } = entries;
          if (entry?.kind === "tool-call" || entry?.kind === "tool-result") break;
          if (entry?.kind !== "assistant-draft") continue;
          for (const piece of [...entry.pieces].reverse()) {
            if (laterChars >= event.lifted.sourceChars) break;
            const text = withoutLiftedCalls(piece.text, event.lifted, laterChars);
            laterChars += piece.text.length;
            piece.text = text;
          }
          entry.pieces = entry.pieces.filter(piece => piece.text.length > 0);
          if (entry.pieces.length < 1) entries.splice(i, 1);
        }
      }
      entries.push(
        noteWritten({
          kind: "tool-call",
          name: event.call.name,
          callId: event.call.id,
          input: event.call.input,
        }, [{ text: "", reply }]),
      );
      continue;
    }
    if (event.type === "tool-result") {
      flushAssistant();
      // A call the model made is billed before its result. One without a bill by now was lifted out of its text: no call wrote it.
      reply = {};
      entries.push(
        Object.freeze({
          ...(event.outcome && { outcome: event.outcome }),
          ...(event.errorCode && { errorCode: event.errorCode }),
          ...(event.observationIds && { observationIds: [...event.observationIds] }),
          ...(event.skillBound && { skillBound: true as const }),
          ...(event.rereadable && { rereadable: true as const }),
          ...(event.unknownOutcome && { unknownOutcome: true as const }),
          kind: "tool-result",
          name: event.name,
          callId: event.callId,
          text: event.text,
          ...(event.resourceRef === undefined ? {} : { resourceRef: event.resourceRef }),
        }),
      );
    }
  }
  flushAssistant();
  return { user, assistant, found, entries: Object.freeze(entries.map((entry): ConversationFact => entry.kind !== "assistant-draft" ? entry
    : noteWritten({ kind: "assistant", text: entry.pieces.map(piece => piece.text).join("") }, entry.pieces))) };
}

export function conversationRunRef(runId: string): ExactRef<"run"> {
  return mintRef("run", runId);
}


/** Read committed ledgers through their Session owner, then project only attested openings. */
export async function readConversation(
  sessionRef: ExactRef<"session">,
  runIds: readonly string[],
  replay: (runRef: ExactRef<"run">) => Promise<readonly ModelEvent[]>,
  readOpening?: SessionOpeningReader,
  check?: () => void,
): Promise<SessionConversation> {
  if (readOpening !== undefined && typeof readOpening !== "function") throw createPrologueError("SESSION_HISTORY_UNAVAILABLE", "The caller opening reader is unavailable.");
  const turns: ConversationTurn[] = [];
  const omittedOpenings: SessionOpeningOmission[] = [];
  for (const runId of runIds) {
    const runRef = conversationRunRef(runId);
    let events: readonly ModelEvent[];
    try { events = await replay(runRef); }
    catch (error) {
      if (isPrologueError(error) && error.code === "RUN_NOT_REPLAYABLE") {
        throw createPrologueError("SESSION_HISTORY_UNAVAILABLE", "A committed run is listed but its ledger cannot be read; history cannot be invented.");
      }
      throw error;
    }
    if (readOpening !== undefined) {
      check?.();
      const projected = await projectOpening(sessionRef, runRef, events, readOpening);
      events = projected.events;
      if (projected.omission !== undefined) omittedOpenings.push(projected.omission);
    }
    turns.push(projectConversationTurn(runRef, events));
  }
  return Object.freeze({ sessionRef, turns: Object.freeze(turns),
    ...(omittedOpenings.length === 0 ? {} : { omittedOpenings: Object.freeze(omittedOpenings) }) });
}
