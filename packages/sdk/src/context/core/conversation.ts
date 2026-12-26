import type { ProjectedSnapshotPart, SnapshotPart } from "./compaction.js";
import type { ContextMemoryProjection } from "./memory-projection.js";
import type { OpeningTold } from "../../model/core/index.js";
import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { contextItem, isResourceSource, leftToLetters, wrapInputNote } from "./provenance.js";
import { answeredByPerson, foldedReceiptsFact, foldReceipts, outcomeUnknown, READ_FROM_ANOTHER, RECEIPT_ORIGIN, RELEASED_NOTE, standingReceipt, toolReceiptFact } from "./tool-receipt.js";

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

/** Which model call wrote a reply, and which model that was. Missing when the ledger does not say. `thought`: the ledger saw it reason. */
interface ReplySource { readonly run?: string; readonly callId?: string; readonly protocol?: string; readonly model?: string; readonly thought?: true }
type StepCall = { readonly id: string; readonly name: string; readonly input: Readonly<Record<string, unknown>> };
/**
 * How the loop itself had this row: the reply as the model wrote it, the result as it was handed back. The next Run sends that same
 * writing, so a provider that caches by prefix reads the earlier Run at its cached price. `text` beside it is what a context pack sees.
 */
export type HistoryWire =
  | { readonly kind: "reply"; readonly pieces: readonly { readonly text: string; readonly reply: ReplySource }[] }
  | { readonly kind: "call"; readonly reply: ReplySource; readonly call: StepCall }
  | { readonly kind: "result"; readonly callId: string; readonly name: string; readonly text: string; readonly rereadable: boolean;
      readonly failed?: true; readonly unknownOutcome?: true; readonly resourceRef?: ExactRef<"resource"> };

/** A row told at an earlier Run's opening that stays: a named text of the App's, a recalled memory, or the runtime's own notice. */
export interface ToldRow extends Pick<TrackedHistoryMessage, "text" | "origin" | "source" | "observationIds" | "memory"> {
  /** Under which name, and in which telling: a text cut into parts is several rows, counted from 0. */
  readonly told: { readonly name: string; readonly telling: object; readonly part?: number };
}
/** The name of one such row. */
export const toldRow = (name: string, part = 0): string => part > 0 ? `${name}/${String(part)}` : name;

/**
 * How far into a Run something reaches: up to and with one row the model read. Two rows a compaction may take apart never share a
 * position. An earlier Run is counted in the entries its ledger reads as, then in what comes behind them one by one, or to its `end`;
 * rows told by one entry go by name as well (`toldRow`). The running one
 * counts its own `results` and names the `reply` without a tool that came behind them; a later Run reads that as entries.
 */
export type RunReach = "end" | { readonly entries: number } | { readonly results: number; readonly reply?: string };

/** Session-only facts, never supplied by a context-pack implementation. */
export interface TrackedHistoryMessage extends ConversationHistoryMessage {
  readonly told?: ToldRow["told"] & { readonly runId: string };
  readonly memory?: ContextMemoryProjection;
  readonly wire?: HistoryWire;
  readonly snapshot?: SnapshotPart;
  readonly cursor?: { readonly runId: string; readonly through: RunReach };
  /** Every call of this step has a known end, so the step may be reduced to its receipts. */
  readonly settled?: true;
  /** The line this result leaves behind when its step is reduced. A row whose text is its receipt already was. */
  readonly receipt?: string;
  readonly standing?: true;
  /** The note that content was taken out with nothing standing for it. */
  readonly released?: true;
  /** What the runtime told the model to move it on. It stands where it was said until a compaction gets past it. */
  readonly nudge?: true;
  /** How many earlier receipt lines this row stands for. */
  readonly folded?: number;
}

/** A pack may transform its own view. Only an unchanged sequence still describes the recorded coverage. */
export function historyForPack(history: readonly TrackedHistoryMessage[]): readonly ConversationHistoryMessage[] {
  return Object.freeze(history.map(({ snapshot: _part, cursor: _position, settled: _settled, wire: _wire, receipt: _receipt, standing: _standing, released: _released, nudge: _nudge, folded: _folded, told: _told, memory: _memory, ...message }) => Object.freeze({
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
  | { readonly kind: "told"; readonly items: readonly OpeningTold[] }
  | { readonly kind: "steer-applied"; readonly steerId: string }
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
      readonly unknownOutcome?: true;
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

/** 装配层交来的一轮，压成进包的历史条目。旧聚合字段不入模。 */
export const DISCOVERY_OBSERVATION = "Use the current tool declarations for available matches and their exact parameters.";

export function historyFromTurns(turns: readonly HistoryTurn[]): readonly ConversationHistoryMessage[] {
  return historyWithCheckpoint(turns);
}

/** Whom the next Run asks. Steps the same model wrote go back as they were written; no other has them cached, nor need take them. */
interface SameWriting {
  readonly protocol: string;
  readonly model: string;
  readonly writtenBy: (fact: object) => readonly { readonly text: string; readonly reply: ReplySource }[];
  /** Whether that Run can page through a stored result. */
  readonly pages: boolean;
  /** Whether the provider takes this step as it was written: with the reasoning behind it where it asks for that and it is at hand. */
  readonly takes: (reply: ReplySource) => boolean;
}

/**
 * Whether these rows can go back as one step: one reply of that model with its calls, and right behind it their results. A provider
 * takes calls in no other shape; what does not fit it stays data. Takes the ids it sends.
 */
function isOneStep(rows: readonly TrackedHistoryMessage[], same: SameWriting, sentIds: Set<string>): boolean {
  const wires = rows.map(row => row.wire);
  const answers = wires.findIndex(wire => wire?.kind === "result");
  const said = wires.slice(0, answers).flatMap(wire => wire?.kind === "call" ? [wire.reply] : wire?.kind === "reply" ? wire.pieces.map(piece => piece.reply) : [{}]);
  const calls = wires.flatMap(wire => wire?.kind === "call" ? [wire.call] : []), ids = calls.map(call => call.id);
  if (!wires.slice(answers).every(wire => wire?.kind === "result") || said[0]?.callId === undefined ||
      said.some(one => one.callId !== said[0]!.callId || one.protocol !== same.protocol || one.model !== same.model) ||
      new Set(ids).size !== ids.length || ids.some(id => sentIds.has(id)) || !same.takes(said[0])) return false;
  for (const id of ids) sentIds.add(id);
  return true;
}

export function historyWithCheckpoint(turns: readonly HistoryTurn[], tracking?: {
  readonly sameWriting?: SameWriting;
  /** What a thing told at an opening reads as now. None when it was withdrawn since. */
  readonly told?: (item: OpeningTold) => readonly ToldRow[];
  /** The App's limit for one piece of data. What a Run opened with was cut to it. */
  readonly maxUntrustedChars?: number;
  readonly snapshot?: { readonly parts: readonly ProjectedSnapshotPart[]; readonly sources?: readonly string[]; readonly released?: true;
    /** `told`: what that Run was told at its opening and the compaction left standing, by name. */
    readonly covered: readonly { readonly runId: string; readonly through: RunReach; readonly keepOpening?: true; readonly told?: readonly string[] }[] } | undefined;
}): readonly TrackedHistoryMessage[] {
  const covered = new Map(tracking?.snapshot?.covered.map(entry => [entry.runId, entry]));
  const out: TrackedHistoryMessage[] = [];
  /** The calls that go back as calls. A provider refuses an id it sees twice. */
  const sentIds = new Set<string>();
  /** What the runtime said last still holds. No compaction takes it. */
  const notice = turns.flatMap(turn => turn.entries.flatMap(entry => entry.kind === "told" ? entry.items.filter(item => item.kind === "runtime") : [])).at(-1);
  /** Where the covered stretch ends. What stands in for it goes here, so the lines before it never move. */
  let coveredEnd = 0;
  for (const turn of turns) {
    const start = out.length;
    /** How many rows stand once each ledger entry has been read. */
    const ends: number[] = [];
    const origin = `run:${turn.runRef.id}`;
    let batch = -1;
    /** Something in this step cannot be had again: it is kept, whole or as one line. */
    let lasting = false;
    /** Something in this step has no known end, or is the person's own answer: it is kept word for word. */
    let whole = false;
    const waiting = new Map<string, { name: string; callId: string; count: number; input: unknown }>();
    const keyOf = (entry: { name: string; callId: string }) => JSON.stringify([entry.name, entry.callId]);
    const scopedScripts = new Set<string>();
    const same = tracking?.sameWriting;
    function finishRound() {
      if (batch < 0) return;
      for (const { name, callId, count } of waiting.values()) {
        whole = true;
        for (let i = 0; i < count; i++) {
          out.push({ ...dataMessage(origin, "tool-result", { kind: "tool-result", name, callId, recorded: false, text: NO_RECORDED_TOOL_RESULT }),
            ...(same && { wire: { kind: "result", callId, name, text: NO_RECORDED_TOOL_RESULT, rereadable: false, unknownOutcome: true } as const }) });
        }
      }
      waiting.clear();
      // What a reply said right before its calls is part of that step: kept word for word, the step keeps it too.
      const lead = out[batch - 1];
      if (whole && batch > start && lead?.source === "assistant") out[batch - 1] = { ...lead, preserve: true };
      const toolRound = `${origin}:${batch}`;
      const native = !orphan && same !== undefined && isOneStep(out.slice(batch), same, sentIds);
      for (let i = batch; i < out.length; i += 1) {
        const { receipt, wire, ...row } = out[i]!;
        // 夹在这一步中间的话排在它里面，但不是它的一部分：这一步收成一行，那句话照样留着。
        out[i] = { ...row, toolRound, ...((lasting || whole) && { preserve: true }), ...(native && wire && { wire }),
          ...(tracking && lasting && !whole && !row.preserve && { settled: true as const, ...(receipt !== undefined && { receipt }) }) };
      }
      orphan = false;
      scopedScripts.clear();
      lasting = false;
      whole = false;
      batch = -1;
    }
    /** A result whose call this ledger does not hold. */
    let orphan = false;
    /** 跑中补的话：模型在下一次请求里才看到它，就排在那里（`steer-applied`），不排在收到它的那一刻。 */
    const arriving = new Map<string, ConversationHistoryMessage>();
    /** Letters this Run opened with, ahead of its task. The ones that came later were not cut. */
    const task = turn.entries.findIndex(one => one.kind !== "user" || one.source !== "peer" || one.steerId !== undefined || one.unread);
    const letters = task < 0 ? turn.entries.length : task;
    /** The letters that came in right behind the step this result is of. */
    const lettersBehind = (at: number): readonly string[] => {
      const next = turn.entries.findIndex((one, index) => index > at && (one.kind === "assistant" || one.kind === "tool-call"));
      return turn.entries.slice(Math.max(at + 1, letters), next < 0 ? undefined : next)
        .flatMap(one => one.kind === "user" && one.source === "peer" && one.steerId === undefined && !one.unread ? [one.text] : []);
    };
    for (const [at, entry] of turn.entries.entries()) {
      if (at > 0) ends.push(out.length);
      if (entry.kind === "recovery") {
        finishRound();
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
          arriving.set(entry.steerId, dataMessage(origin, "runtime", { kind: "input-unread", steerId: entry.steerId }));
          continue;
        }
        const said: ConversationHistoryMessage = entry.source === undefined
          ? { role: "user", text: entry.text, origin, source: "user" }
          : { role: "user", text: wrapInputNote(entry.source, (at < letters || entry.unread) && tracking?.maxUntrustedChars !== undefined
            ? contextItem({ source: "cross-session", origin, text: entry.text, maxChars: tracking.maxUntrustedChars }).text : entry.text), origin, source: "context-data" };
        // 人说过的话一句不丢，哪一轮说的都一样：后说的盖过先说的，而哪一句被盖过了，摘要说了不算。
        // App 隐去一部分之后留下的开场也标着 app，那里面还是人的话；隐去的那些根本到不了这里。
        const row = tracking && (entry.source !== "peer" || entry.steerId || entry.carried) ? { ...said, preserve: true } : said;
        // A letter this Run had no room for is news to the next one: behind everything this one said, not in front of its task.
        if (entry.unread) arriving.set(`letter:${String(at)}`, row);
        else if (entry.steerId === undefined || entry.carried !== undefined) out.push(row);
        else arriving.set(entry.steerId, row);
        continue;
      }
      if (entry.kind === "runtime-said") {
        out.push({ role: "user", text: entry.text, origin, source: "runtime", nudge: true });
        continue;
      }
      if (entry.kind === "told") {
        out.push(...entry.items.flatMap(item => (tracking?.told?.(item) ?? []).map(row => ({ role: "user" as const, ...row, told: { ...row.told, runId: turn.runRef.id }, ...(item === notice && { preserve: true }) }))));
        continue;
      }
      if (entry.kind === "steer-applied") {
        const row = arriving.get(entry.steerId);
        if (row !== undefined) out.push(row);
        arriving.delete(entry.steerId);
        continue;
      }
      if (entry.kind === "assistant") {
        if (entry.text.length < 1) {
          continue;
        }
        out.push({ role: "assistant", text: entry.text, origin, source: "assistant",
          ...(same && { wire: { kind: "reply", pieces: same.writtenBy(entry) } as const }) });
        continue;
      }
      if (entry.kind === "tool-call") {
        if (batch < 0) batch = out.length;
        const key = keyOf(entry);
        const prior = waiting.get(key);
        if (prior) whole = true;
        if (entry.name === "run-script") {
          const steps = entry.input.steps;
          if (!Array.isArray(steps) || steps.some(step => !step || typeof step !== "object" ||
            ["run-script", "invoke-skill", "read-skill", "find-skills", "read-resource", "grep-resource"].includes(step.call))) {
            scopedScripts.add(entry.callId);
          }
        }
        waiting.set(key, { name: entry.name, callId: entry.callId, count: (prior?.count ?? 0) + 1, input: entry.input });
        out.push(
          { ...dataMessage(origin, "context-data", {
            kind: "tool-call",
            name: entry.name,
            callId: entry.callId,
            input: entry.input,
          }), toolCall: true,
            ...(same && { wire: { kind: "call", reply: same.writtenBy(entry)[0]?.reply ?? {}, call: { id: entry.callId, name: entry.name, input: entry.input } } as const }) },
        );
        continue;
      }
      const key = keyOf(entry);
      const pending = waiting.get(key);
      if (batch < 0) batch = out.length;
      // Older Session packages do not carry provenance flags. Built-in Skill
      // results are scoped to the original Run regardless of their event version.
      const skillBound = entry.skillBound || entry.name === "invoke-skill" || entry.name === "read-skill" || entry.name === "find-skills" ||
        (!entry.observationIds?.length && (entry.name === "read-resource" || entry.name === "grep-resource" ||
          (entry.name === "run-script" && (scopedScripts.has(entry.callId) || !pending))));
      const failed = entry.outcome === "failed";
      if (!entry.rereadable) lasting = true;
      if (!pending) orphan = true;
      const unknown = entry.unknownOutcome || (failed && !entry.rereadable && outcomeUnknown(entry.errorCode));
      if (!pending || entry.outcome === undefined || answeredByPerson(entry.name) || unknown) whole = true;
      if (pending && --pending.count === 0) waiting.delete(key);
      const shown = skillBound ? "[Previous skill use. Consult this run's authorized catalog for the current method.]"
        : entry.name === "find-tools" ? DISCOVERY_OBSERVATION : leftToLetters(entry.name, entry.text, lettersBehind(at));
      out.push(
        { ...dataMessage(origin, "tool-result", {
          kind: "tool-result",
          name: entry.name,
          callId: entry.callId,
          ...(failed && { outcome: entry.outcome, errorCode: entry.errorCode }),
          text: shown,
          ...(skillBound || entry.name === "find-tools" || entry.resourceRef === undefined
            ? {}
            : {
                resourceRef: {
                  kind: entry.resourceRef.kind,
                  id: entry.resourceRef.id,
                  revision: entry.resourceRef.revision,
                },
              }),
        }), ...(same && { wire: { kind: "result", callId: entry.callId, name: entry.name, text: shown, rereadable: entry.rereadable === true,
            ...(failed && { failed }), ...((unknown || entry.outcome === undefined) && { unknownOutcome: true }),
            ...(!skillBound && same.pages && entry.resourceRef && { resourceRef: entry.resourceRef }) } as const }),
          ...(tracking && !entry.rereadable && standingReceipt(entry.name) && { standing: true as const }),
          ...(tracking && !entry.rereadable && { receipt: wrapHistoricalData({ source: "tool-result", origin: RECEIPT_ORIGIN,
          fact: toolReceiptFact({ name: entry.name, callId: entry.callId, input: pending?.input, text: entry.observationIds?.some(isResourceSource) && !skillBound ? READ_FROM_ANOTHER : shown, failed }) }) }) },
      );
      const dependencies = [...entry.observationIds ?? [], ...(entry.resourceRef && entry.rereadable ? [entry.resourceRef.id] : [])];
      if (!skillBound && dependencies.length) {
        out[out.length - 1] = { ...out[out.length - 1]!, observationIds: dependencies };
      }
      if (!waiting.size) finishRound();
    }
    finishRound();
    ends.push(out.length);
    const read = out.length;
    for (const row of arriving.values()) {
      out.push(row);
      ends.push(out.length);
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
    const reach = covered.get(runId), through = reach?.through;
    const boundary = through === "end" ? end : through && "entries" in through ? (ends[through.entries - 1] ?? end) - 1 : -1;
    for (let i = start, entries = 1; i < end; i++) {
      while (entries <= ends.length && ends[entries - 1]! <= i) entries += 1;
      const item = out[i] = { ...out[i]!, cursor: { runId, through: { entries } } };
      // Keep live task anchors in a partially summarized Run. Older completed
      // turns still participate in the normal history compaction policy. What the runtime itself noted has done its job by then,
      // and neither what was told to stay nor a letter it opened with is an anchor: the compaction took it. One it never read is none.
      if (!item.toolRound && !item.told && i - start >= letters && i < read && reach?.keepOpening && item.source !== "assistant" && item.source !== "runtime") out[i] = { ...item, preserve: true };
    }
    if (reach) {
      let at = start;
      for (let i = start; i <= end; i++) {
        const item = out[i]!;
        if ((item.told ? reach.told?.includes(toldRow(item.told.name, item.told.part)) : i > boundary) || (item.preserve && !item.settled)) {
          out[at++] = item;
          continue;
        }
        if (item.settled && item.receipt !== undefined) {
          const observationIds = item.observationIds?.filter(id => !isResourceSource(id));
          out[at++] = { role: "user", text: item.receipt, origin: item.origin, source: "tool-result", preserve: true, receipt: item.receipt,
            ...(item.standing && { standing: true as const }), ...(observationIds?.length && { observationIds }) };
        }
        // Right behind the last row that was taken, as `reduceBefore` puts it.
        if (i <= boundary) coveredEnd = at;
      }
      out.length = at;
    }
  }
  if (tracking?.snapshot?.covered.length) {
    const { parts, sources, released } = tracking.snapshot;
    const standsIn: TrackedHistoryMessage[] = parts.map(({ part: snapshot, visible }) => ({ role: "user", text: visible, origin: "compaction", source: "cross-session", snapshot,
      ...(sources && { observationIds: sources }) }));
    if (released || !parts.length) standsIn.push({ ...dataMessage("compaction", "runtime", RELEASED_NOTE), released: true });
    out.splice(coveredEnd, 0, ...standsIn);
    return Object.freeze(foldReceipts(out, count => ({ ...dataMessage("compaction", "runtime", foldedReceiptsFact(count)), preserve: true, folded: count })));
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
