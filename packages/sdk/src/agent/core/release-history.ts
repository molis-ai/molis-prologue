/**
 * **装满了，丢掉旧内容接着做。** 不调模型，同样的历史总是收成同样的样子。
 *
 * 用在三处：压完还放不下、摘要没写成而窗口已满、对方说这次请求太大。一档一档收，放得下就停：
 *
 *   1. 旧的步骤只留做完的写入和命令，各一行；
 *   2. 只留最近一步是全的，更早的那些行合成一条数目，技能正文按需再读；
 *   3. 最近一步的长结果也截短，说明少了多少、怎么再要；
 *   4. 最早的几条原话改成开头加出处。这一轮的任务、固定资料和跑中插的话不动。
 *
 * 结局不明的写入始终原样留。都收了还放不下，就是这一轮必需的内容本身太大，照旧失败。
 */

import { RELEASED_NOTE, wrapHistoricalData, type TokenCounter } from "../../context/core/index.js";
import {
  compactTailCut,
  compactionProjection,
  observationText,
  reduceBefore,
  withObservationText,
  type AgentHistoryRecord,
} from "./compaction-history.js";

type Rows = readonly AgentHistoryRecord[];
export interface ReleasedHistory {
  readonly history: Rows;
  /** 从这里往前的都收过了。 */
  readonly cut: number;
}

function releasedNote(): AgentHistoryRecord {
  return { kind: "text", role: "user", source: "runtime", origin: "compaction",
    text: wrapHistoricalData({ source: "runtime", origin: "compaction", fact: RELEASED_NOTE }) };
}

/** 最近一步从哪开始：模型还没看过它的结果，不能先丢了。 */
function newestStep(history: Rows): number {
  for (let at = history.length - 1; at >= 0; at -= 1) {
    const record = history[at]!;
    if (record.kind === "assistant-tools") return at;
    if (record.toolRound === undefined) continue;
    while (at > 0 && history[at - 1]!.toolRound === record.toolRound) at -= 1;
    return at;
  }
  return history.length;
}

const SHORTEST_RESULT = 400;

function shorten(record: AgentHistoryRecord, limit: number): AgentHistoryRecord {
  const text = observationText(record);
  if (record.kind !== "tool-result" || text.length <= limit) return record;
  const points = Array.from(text);
  const half = Math.floor(limit / 2);
  return withObservationText(record, `${points.slice(0, half).join("")}\n` +
    `[cut to fit this window: ${String(points.length - 2 * half)} of ${String(points.length)} characters are left out here; ask for a smaller part if you need them]\n` +
    points.slice(-half).join(""));
}

const QUOTED_WORDS = 120;

function pointAt(record: AgentHistoryRecord): AgentHistoryRecord {
  const said = Array.from(record.text);
  return { kind: "text", role: "user", source: "runtime", preserve: true, ...(record.origin === undefined ? {} : { origin: record.origin }),
    text: wrapHistoricalData({ source: "runtime", origin: record.origin ?? "conversation", fact: {
      kind: "earlier-message-not-shown", from: record.source === "user" ? "person" : "note", characters: said.length,
      starts: said.slice(0, QUOTED_WORDS).join(""),
      text: "This message no longer fits here. Read it in the conversation records before relying on it.",
    } }) };
}

export function releaseHistory(input: {
  readonly history: Rows;
  readonly fits: (candidate: Rows) => boolean;
  readonly windowTokens: number;
  readonly keepTailRatio?: number | undefined;
  readonly counter?: TokenCounter | undefined;
  readonly threshold?: number | undefined;
  /** 窗口的数不可信（对方刚说放不下），按看到的历史留尾。 */
  readonly observed?: boolean;
}): ReleasedHistory | undefined {
  const { fits } = input;
  const history = compactionProjection(input.history);
  const reduce = (rows: Rows, cut: number, foldAll = false): Rows => reduceBefore({
    history: rows, cut, foldAll,
    // 上一份摘要还在，就接着用它；没有才说一声旧内容拿掉了。
    standsIn: cut < 1 ? [] : rows.slice(0, cut).some(record => record.snapshot) ? rows.slice(0, cut).filter(record => record.snapshot) : [releasedNote()],
  });

  const newest = newestStep(history);
  const tail = Math.min(newest, compactTailCut(history, input.windowTokens, input.keepTailRatio, input.counter, input.threshold, input.observed) ?? newest);
  const first = reduce(history, tail);
  if (tail > 0 && fits(first)) return { history: first, cut: tail };

  let candidate = reduce(compactionProjection(input.history, newest), newest, true);
  if (fits(candidate)) return { history: candidate, cut: newest };

  const latest = newestStep(candidate);
  const longest = Math.max(0, ...candidate.slice(latest).map(record => record.kind === "tool-result" ? observationText(record).length : 0));
  for (let limit = Math.floor(longest / 2); limit >= SHORTEST_RESULT; limit = Math.floor(limit / 2)) {
    const shorter = candidate.map((record, index) => index < latest ? record : shorten(record, limit));
    if (fits(shorter)) return { history: shorter, cut: newest };
    if (limit < SHORTEST_RESULT * 2) candidate = shorter;
  }

  // 任务之后的话都是这一轮的：只动它前面的。
  const task = candidate.findIndex(record => record.attachHere);
  const words = candidate.flatMap((record, index) => index < task && record.kind === "text" && record.preserve && !record.receipt &&
    record.folded === undefined && !record.toolRound && (record.source === "user" || record.source === "context-data") &&
    record.text.length > QUOTED_WORDS * 4 ? [index] : []);
  for (let count = 1; words.length > 0; count = Math.min(words.length, count * 2)) {
    const pointed = new Set(words.slice(0, count));
    const rows = candidate.map((record, index) => pointed.has(index) ? pointAt(record) : record);
    if (fits(rows)) return { history: rows, cut: newest };
    if (count === words.length) return undefined;
  }
  return undefined;
}
