import { createPrologueError } from "../../kernel/core/index.js";

/**
 * 进模型的一条会话历史。
 *
 * **角色原样保留。** 不能把 assistant 改写成 user——那会让上一轮的
 * 回答看起来像人新下的指令。
 *
 * `origin` 指回那一次 Run。`source` 是这条在压缩和安全投影里的来源：
 * 历史工具事实是数据，不能被标成新的用户指令。
 */
export type ConversationHistorySource =
  | "user"
  | "assistant"
  | "tool-result"
  | "context-data"
  | "runtime";

export interface ConversationHistoryMessage {
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly origin: string;
  readonly source?: ConversationHistorySource;
}

const HISTORY_ROLES: readonly ConversationHistoryMessage["role"][] = ["user", "assistant"];

const HISTORY_SOURCES: readonly ConversationHistorySource[] = [
  "user",
  "assistant",
  "tool-result",
  "context-data",
  "runtime",
];

/** 调用没有已记录结果时，入模用的那句。不把它说成失败或成功。 */
export const NO_RECORDED_TOOL_RESULT = "No recorded result.";

type HistoryTurn = {
  readonly runRef: { readonly id: string };
  readonly state: string;
  readonly errorCode?: string;
  readonly entries: readonly HistoryFact[];
};

type HistoryFact =
  | { readonly kind: "recovery"; readonly text: string }
  | {
      readonly kind: "user";
      readonly text: string;
      readonly steerId?: string;
      /** 不是人说的：应用通知或同伴会话交来的话。缺省是人。 */
      readonly source?: "app" | "peer";
      /** 那一跑里没被读到。入模时正文不给，只留一条说明。 */
      readonly unread?: true;
      /** 开跑时从会话排队里带进来的。 */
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
      readonly kind: "tool-result";
      readonly name: string;
      readonly callId: string;
      readonly text: string;
      readonly resourceRef?: { readonly kind: "resource"; readonly id: string; readonly revision: number };
    };

/**
 * 历史执行数据的入模包裹。来源在第一行，正文是 JSON，工具原文改不了来源。
 */
export function wrapHistoricalData(input: {
  readonly source: Exclude<ConversationHistorySource, "user" | "assistant">;
  readonly origin: string;
  readonly fact: unknown;
}): string {
  return `[historical ${input.source} ${input.origin}]\n${JSON.stringify(input.fact)}`;
}

/**
 * 应用或同伴会话交来的一条补充入模时的包裹。来源在第一行，正文是 JSON——正文里写什么都改不了来源，
 * 一句「任务图有更新」不会被模型当成人下的新指示。
 */
export function wrapInputNote(source: "app" | "peer", text: string): string {
  return `[${source} note, not the person's words]\n${JSON.stringify({ text })}`;
}

function dataMessage(
  origin: string,
  source: Exclude<ConversationHistorySource, "user" | "assistant">,
  fact: unknown,
): ConversationHistoryMessage {
  return {
    role: "user",
    text: wrapHistoricalData({ source, origin, fact }),
    origin,
    source,
  };
}

function answeredCallIds(entries: readonly HistoryFact[]): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const entry of entries) {
    if (entry.kind === "tool-result") {
      ids.add(entry.callId);
    }
  }
  return ids;
}

/** 装配层交来的一轮，压成进包的历史条目。旧聚合字段不入模。 */
export function historyFromTurns(turns: readonly HistoryTurn[]): readonly ConversationHistoryMessage[] {
  const out: ConversationHistoryMessage[] = [];
  for (const turn of turns) {
    const origin = `run:${turn.runRef.id}`;
    const answered = answeredCallIds(turn.entries);
    /** 没被读到、带进来的：它们自己那条说明已经说清了，`steer-applied` 不再另起一条。 */
    const quiet = new Set<string>();
    for (const entry of turn.entries) {
      if (entry.kind === "recovery") {
        out.push(dataMessage(origin, "runtime", { kind: "run-recovery", text: entry.text }));
        continue;
      }
      if (entry.kind === "user") {
        if (entry.steerId !== undefined && entry.unread === true) {
          /*
           * **历史可见不等于获准消费。** 这一跑没读到的那一句，正文不进后续任何一跑的模型历史——
           * 不论以人的身份还是以数据。它留在会话排队里，App 明说带进哪一跑，才在那一跑里出现。
           * 否则任何一次续聊（包括子任务完成后 SDK 叫醒的那一跑）都会替人消费掉它。
           */
          quiet.add(entry.steerId);
          out.push(dataMessage(origin, "runtime", { kind: "input-unread", steerId: entry.steerId,
            note: "An input arrived during this run but was not read before the run ended. Its text is withheld: it is not an instruction for this conversation unless the app carries it into a later run. Do not guess its content or act on it." }));
          continue;
        }
        out.push(entry.source === undefined
          ? { role: "user", text: entry.text, origin, source: "user" }
          : dataMessage(origin, "context-data", { kind: "input-note", source: entry.source, text: entry.text }));
        if (entry.steerId !== undefined && entry.carried !== undefined) {
          quiet.add(entry.steerId);
          out.push(dataMessage(origin, "runtime", { kind: "input-carried", steerId: entry.steerId,
            note: "The preceding input was queued earlier and carried into this run at the app's request. It is not an answer to a pending question." }));
        } else if (entry.steerId !== undefined) {
          out.push(dataMessage(origin, "runtime", { kind: "steer-received", steerId: entry.steerId,
            note: "The preceding user instruction was received during this run. Receipt alone does not prove application. It is not an answer to a pending question." }));
        }
        continue;
      }
      if (entry.kind === "steer-applied") {
        if (quiet.has(entry.steerId)) continue;
        out.push(dataMessage(origin, "runtime", { kind: "steer-applied", steerId: entry.steerId,
          note: "Added to subsequent model context; this does not prove compliance, task completion, or reversal of earlier operations." }));
        continue;
      }
      if (entry.kind === "assistant") {
        if (entry.text.length < 1) {
          continue;
        }
        out.push({ role: "assistant", text: entry.text, origin, source: "assistant" });
        continue;
      }
      if (entry.kind === "tool-call") {
        out.push(
          dataMessage(origin, "context-data", {
            kind: "tool-call",
            name: entry.name,
            callId: entry.callId,
            input: entry.input,
          }),
        );
        continue;
      }
      out.push(
        dataMessage(origin, "tool-result", {
          kind: "tool-result",
          name: entry.name,
          callId: entry.callId,
          text: entry.text,
          ...(entry.resourceRef === undefined
            ? {}
            : {
                resourceRef: {
                  kind: entry.resourceRef.kind,
                  id: entry.resourceRef.id,
                  revision: entry.resourceRef.revision,
                },
              }),
        }),
      );
    }
    for (const entry of turn.entries) {
      if (entry.kind !== "tool-call" || answered.has(entry.callId)) {
        continue;
      }
      out.push(
        dataMessage(origin, "tool-result", {
          kind: "tool-result",
          name: entry.name,
          callId: entry.callId,
          recorded: false,
          text: NO_RECORDED_TOOL_RESULT,
        }),
      );
    }
    out.push(
      dataMessage(origin, "runtime", {
        kind: "run-terminal",
        state: turn.state,
        ...(turn.state === "failed" && turn.errorCode !== undefined ? { code: turn.errorCode } : {}),
      }),
    );
  }
  return Object.freeze(out);
}

export function conversationToMessages(
  history: readonly ConversationHistoryMessage[],
): readonly { readonly role: "user" | "assistant"; readonly text: string }[] {
  return history.map((one) => ({ role: one.role, text: one.text }));
}

export function historyToOpening(history: readonly ConversationHistoryMessage[]): readonly {
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly source: ConversationHistorySource;
  readonly preserve: false;
  readonly origin: string;
}[] {
  return history.map((message) => ({
    role: message.role,
    text: message.text,
    source: message.source ?? (message.role === "user" ? "user" : "assistant"),
    preserve: false,
    origin: message.origin,
  }));
}

export function assertConversationHistory(
  history: readonly ConversationHistoryMessage[],
): readonly ConversationHistoryMessage[] {
  for (const message of history) {
    if (!HISTORY_ROLES.includes(message.role)) {
      throw createPrologueError(
        "CONTEXT_SOURCE_MISSING",
        `Session history cannot use role "${String(message.role)}"; only user and assistant are packed.`,
      );
    }
    if (typeof message.text !== "string") {
      throw createPrologueError("CONTEXT_SOURCE_MISSING", "A history message needs text.");
    }
    if (typeof message.origin !== "string" || message.origin.length < 1) {
      throw createPrologueError(
        "CONTEXT_SOURCE_MISSING",
        "A history message must say which run it came from.",
      );
    }
    if (message.source !== undefined && !HISTORY_SOURCES.includes(message.source)) {
      throw createPrologueError(
        "CONTEXT_SOURCE_MISSING",
        `Session history cannot use source "${String(message.source)}".`,
      );
    }
  }
  return history;
}
