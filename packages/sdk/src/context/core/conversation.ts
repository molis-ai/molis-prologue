import type { ProjectedSnapshotPart, SnapshotPart } from "./compaction.js";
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
  | "cross-session"
  | "runtime";

export interface ConversationHistoryMessage {
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly origin: string;
  /** Projection only. Record boundaries come from events, never rendered text. */
  readonly toolRound?: string;
  readonly toolCall?: true;
  readonly observationIds?: readonly string[];
  readonly preserve?: boolean;
  readonly source?: ConversationHistorySource;
}

/** Session-only facts, never supplied by a context-pack implementation. */
export interface TrackedHistoryMessage extends ConversationHistoryMessage {
  readonly snapshot?: SnapshotPart;
  readonly cursor?: { readonly runId: string; readonly through: number | "end" };
}

/** A pack may transform its own view. Only an unchanged sequence still describes the recorded coverage. */
export function historyForPack(history: readonly TrackedHistoryMessage[]): readonly ConversationHistoryMessage[] {
  return Object.freeze(history.map(({ snapshot: _part, cursor: _position, ...message }) => Object.freeze({
    ...message,
    ...(message.observationIds && { observationIds: Object.freeze([...message.observationIds]) }),
  })));
}

export function keepsHistory(
  expected: readonly ConversationHistoryMessage[], actual: readonly ConversationHistoryMessage[],
): boolean {
  if (expected.length !== actual.length) return false;
  return expected.every((one, index) => {
    const next = actual[index];
    if (one === next) return true;
    if (!next || one.role !== next.role || one.text !== next.text || one.origin !== next.origin ||
        one.preserve !== next.preserve || one.source !== next.source ||
        one.toolRound !== next.toolRound || one.toolCall !== next.toolCall) return false;
    return one.observationIds === next.observationIds ||
      (one.observationIds?.length === next.observationIds?.length &&
        one.observationIds?.every((id, i) => next.observationIds?.[i] === id) === true);
  });
}

const HISTORY_ROLES: readonly ConversationHistoryMessage["role"][] = ["user", "assistant"];

const HISTORY_SOURCES: readonly ConversationHistorySource[] = [
  "user",
  "assistant",
  "tool-result",
  "context-data",
  "cross-session",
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
      /** 那一跑里没被读到。入模时正文不给，只留一条事实。 */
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
      readonly outcome?: "returned" | "failed";
      readonly errorCode?: string;
      readonly observationIds?: readonly string[];
      readonly skillBound?: true;
      readonly rereadable?: true;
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
export const DISCOVERY_OBSERVATION = "Use the current tool declarations for available matches and their exact parameters.";

export function historyFromTurns(turns: readonly HistoryTurn[]): readonly ConversationHistoryMessage[] {
  return historyWithCheckpoint(turns);
}

export function historyWithCheckpoint(turns: readonly HistoryTurn[], tracking?: {
  readonly snapshot?: { readonly parts: readonly ProjectedSnapshotPart[];
    readonly covered: readonly { readonly runId: string; readonly through: number | "end"; readonly keepOpening?: true }[] };
}): readonly TrackedHistoryMessage[] {
  const covered = new Map(tracking?.snapshot?.covered.map(entry => [entry.runId, entry]));
  const out: TrackedHistoryMessage[] = (tracking?.snapshot?.parts ?? []).map(({ part: snapshot, visible }) => ({
    role: "user", text: visible,
    origin: "compaction", source: "cross-session", snapshot,
  }));
  for (const turn of turns) {
    const start = out.length;
    let results = 0;
    const origin = `run:${turn.runRef.id}`;
    let batch = -1;
    let protect = false;
    const waiting = new Map<string, string>();
    const scopedScripts = new Set<string>();
    function finishRound() {
      if (batch < 0) return;
      const toolRound = `${origin}:${batch}`;
      for (let i = batch; i < out.length; i += 1) {
        out[i] = { ...out[i]!, toolRound, ...((protect || waiting.size) && { preserve: true }) };
      }
      waiting.clear();
      scopedScripts.clear();
      protect = false;
      batch = -1;
    }
    const answered = answeredCallIds(turn.entries);
    /** 没被读到、带进来的：它们自己那条说明已经说清了，`steer-applied` 不再另起一条。 */
    const quiet = new Set<string>();
    for (const entry of turn.entries) {
      if (entry.kind === "recovery") {
        out.push({ ...dataMessage(origin, "runtime", { kind: "run-recovery", text: entry.text }), preserve: true });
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
          out.push(dataMessage(origin, "runtime", { kind: "input-unread", steerId: entry.steerId }));
          continue;
        }
        out.push(entry.source === undefined
          ? { role: "user", text: entry.text, origin, source: "user" }
          : dataMessage(origin, "context-data", { kind: "input-note", source: entry.source, text: entry.text }));
        if (tracking && (entry.steerId || entry.carried)) out[out.length - 1] = { ...out[out.length - 1]!, preserve: true };
        if (entry.steerId !== undefined && entry.carried !== undefined) {
          quiet.add(entry.steerId);
          out.push(dataMessage(origin, "runtime", { kind: "input-carried", steerId: entry.steerId }));
        } else if (entry.steerId !== undefined) {
          out.push(dataMessage(origin, "runtime", { kind: "steer-received", steerId: entry.steerId }));
        }
        continue;
      }
      if (entry.kind === "steer-applied") {
        if (quiet.has(entry.steerId)) continue;
        out.push(dataMessage(origin, "runtime", { kind: "steer-applied", steerId: entry.steerId }));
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
        if (batch < 0) batch = out.length;
        if (waiting.has(entry.callId)) protect = true;
        if (entry.name === "run-script") {
          const steps = entry.input.steps;
          if (!Array.isArray(steps) || steps.some(step => !step || typeof step !== "object" ||
            ["run-script", "invoke-skill", "read-skill", "find-skills", "read-resource", "grep-resource"].includes(step.call))) {
            scopedScripts.add(entry.callId);
          }
        }
        waiting.set(entry.callId, entry.name);
        out.push(
          { ...dataMessage(origin, "context-data", {
            kind: "tool-call",
            name: entry.name,
            callId: entry.callId,
            input: entry.input,
          }), toolCall: true },
        );
        continue;
      }
      if (batch < 0) batch = out.length;
      // Older Session packages do not carry provenance flags. Built-in Skill
      // results are scoped to the original Run regardless of their event version.
      const skillBound = entry.skillBound || entry.name === "invoke-skill" || entry.name === "read-skill" || entry.name === "find-skills" ||
        (!entry.observationIds?.length && (entry.name === "read-resource" || entry.name === "grep-resource" ||
          (entry.name === "run-script" && (scopedScripts.has(entry.callId) || !waiting.has(entry.callId)))));
      if (waiting.get(entry.callId) !== entry.name || entry.outcome !== "returned" || !entry.rereadable) protect = true;
      waiting.delete(entry.callId);
      out.push(
        dataMessage(origin, "tool-result", {
          kind: "tool-result",
          name: entry.name,
          callId: entry.callId,
          ...(entry.outcome === "failed" && { outcome: entry.outcome, errorCode: entry.errorCode }),
          text: skillBound ? "[Previous skill use. Consult this run's authorized catalog for the current method.]"
            : entry.name === "find-tools" ? DISCOVERY_OBSERVATION : entry.text,
          ...(skillBound || entry.name === "find-tools" || entry.resourceRef === undefined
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
      const dependencies = [...entry.observationIds ?? [], ...(entry.resourceRef && entry.rereadable ? [entry.resourceRef.id] : [])];
      if (!skillBound && dependencies.length) {
        out[out.length - 1] = { ...out[out.length - 1]!, observationIds: dependencies };
      }
      results++;
      if (!waiting.size) {
        finishRound();
        if (tracking) out[out.length - 1] = { ...out[out.length - 1]!, cursor: { runId: turn.runRef.id, through: results } };
      }
    }
    finishRound();
    for (const entry of turn.entries) {
      if (entry.kind !== "tool-call" || answered.has(entry.callId)) {
        continue;
      }
      out.push({
        ...dataMessage(origin, "tool-result", {
          kind: "tool-result",
          name: entry.name,
          callId: entry.callId,
          recorded: false,
          text: NO_RECORDED_TOOL_RESULT,
        }),
        preserve: true,
      });
    }
    out.push(
      dataMessage(origin, "runtime", {
        kind: "run-terminal",
        state: turn.state,
        ...(turn.state === "failed" && turn.errorCode !== undefined ? { code: turn.errorCode } : {}),
      }),
    );
    if (!tracking) continue;
    const runId = turn.runRef.id;
    const end = out.length - 1;
    out[end] = { ...out[end]!, cursor: { runId, through: "end" }, ...(turn.state !== "completed" && { preserve: true }) };
    const through = covered.get(runId)?.through;
    let boundary = through === "end" ? end : -1;
    for (let i = start; i <= end; i++) {
      const item = out[i]!;
      if (typeof through === "number" && item.cursor?.through === through) boundary = i;
      // Keep live task anchors in a partially summarized Run. Older completed
      // turns still participate in the normal history compaction policy.
      if (!item.toolRound && i !== end && (item.source === "runtime" ||
          (covered.get(runId)?.keepOpening && item.source !== "assistant"))) out[i] = { ...item, preserve: true };
    }
    if (boundary >= start) {
      let at = start;
      for (let i = start; i <= end; i++) if (i > boundary || out[i]!.preserve) out[at++] = out[i]!;
      out.length = at;
    }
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
  readonly preserve: boolean;
  readonly toolRound?: string;
  readonly toolCall?: true;
  readonly observationIds?: readonly string[];
  readonly origin: string;
}[] {
  return history.map((message) => ({
    role: message.role,
    text: message.text,
    source: message.source ?? (message.role === "user" ? "user" : "assistant"),
    preserve: message.preserve === true,
    ...(message.observationIds && { observationIds: message.observationIds }),
    ...(message.toolCall && { toolCall: true as const }),
    ...(message.toolRound && { toolRound: message.toolRound }),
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
