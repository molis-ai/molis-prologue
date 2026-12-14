import { createPrologueError, isPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { withoutLiftedCalls, inputAcceptedAt, snapshotInputOriginal, type InputOriginal, type ModelEvent } from "../../model/core/index.js";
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
  | { readonly kind: "steer-applied"; readonly steerId: string }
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
  const user: ConversationUserMessage[] = [];
  const entries: ConversationFact[] = [];
  let assistant = "";
  let pendingAssistant = "";

  const flushAssistant = (): void => {
    if (pendingAssistant.length < 1) {
      return;
    }
    entries.push(Object.freeze({ kind: "assistant", text: pendingAssistant }));
    pendingAssistant = "";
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
        ...(event.steerId === undefined || read.has(event.steerId) ? {} : { unread: true as const }),
        ...(event.carried === undefined ? {} : { carried: Object.freeze({ ...event.carried }) }) });
      user.push(message);
      entries.push(Object.freeze({ kind: "user", ...message }));
      continue;
    }
    if (event.type === "steer-applied") {
      flushAssistant();
      entries.push(Object.freeze({ kind: "steer-applied", steerId: event.steerId }));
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
          + "Completed operations must not be replayed; failed does not mean rolled back. Re-read current files before deciding how to continue. Listed questions were already asked; their waits have ended without a submitted answer. They are not active and must not be described as unasked or still waiting."
          + (answered.length === 0 ? "" : " An answered question was answered after the interruption; the person's answer is their next input, not a tool result.")
          + " An unsent draft is not a user answer or instruction. Missing stream events do not prove that an action never happened.",
      }) }));
      continue;
    }
    if (event.type === "text-delta") {
      pendingAssistant += event.text;
      assistant += event.text;
      continue;
    }
    if (event.type === "tool-call") {
      flushAssistant();
      // An accepted steer may have flushed any number of pieces of this reply.
      // Count only its assistant text, never the user's interleaved messages.
      if (event.lifted) {
        let laterChars = 0;
        for (let i = entries.length - 1; i >= 0 && laterChars < event.lifted.sourceChars; --i) {
          const piece = entries[i]!;
          if (piece.kind === "tool-call" || piece.kind === "tool-result") break;
          if (piece.kind !== "assistant") continue;
          const text = withoutLiftedCalls(piece.text, event.lifted, laterChars);
          laterChars += piece.text.length;
          if (!text) entries.splice(i, 1);
          else if (text !== piece.text) entries[i] = Object.freeze({ kind: "assistant", text });
        }
      }
      entries.push(
        Object.freeze({
          kind: "tool-call",
          name: event.call.name,
          callId: event.call.id,
          input: event.call.input,
        }),
      );
      continue;
    }
    if (event.type === "tool-result") {
      flushAssistant();
      entries.push(
        Object.freeze({
          ...(event.outcome && { outcome: event.outcome }),
          ...(event.errorCode && { errorCode: event.errorCode }),
          ...(event.observationIds && { observationIds: [...event.observationIds] }),
          ...(event.skillBound && { skillBound: true as const }),
          ...(event.rereadable && { rereadable: true as const }),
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

  const state = terminalOf(events);
  const errorCode = state === "failed" ? failedCodeOf(events) : undefined;
  return Object.freeze({
    runRef,
    state,
    user: Object.freeze(user),
    assistant: assistant.length > 0 ? assistant : undefined,
    entries: Object.freeze(entries),
    ...(errorCode === undefined ? {} : { errorCode }),
    ...(found.size === 0 ? {} : { toolsFound: Object.freeze([...found]) }),
  });
}

export function projectConversation(
  sessionRef: ExactRef<"session">,
  runs: readonly { readonly runRef: ExactRef<"run">; readonly events: readonly ModelEvent[] }[],
): SessionConversation {
  return Object.freeze({
    sessionRef,
    turns: Object.freeze(runs.map((run) => projectConversationTurn(run.runRef, run.events))),
  });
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
