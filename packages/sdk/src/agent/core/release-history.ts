/**
 * **装满了，丢掉旧内容接着做。** 不调模型，同样的历史总是收成同样的样子。
 *
 * 用在三处：压完还放不下、摘要没写成而窗口已满、对方说这次请求太大。一档一档收，放得下就停：
 *
 *   0. 分段压缩过的，最早的几段先只留标题和写它时放在最前面的几行；这样还不够，就先不动它们：写成的只写一次，旧的步骤账上还有，下次能补；
 *   1. 旧的步骤只留做完的写入和命令，各一行；
 *   2. 只留模型还没答的那一段是全的，技能正文按需再读；还不够，才收各段，收短了的也再缩短；
 *   3. 那一段里的长结果也截短，说明少了多少、怎么再要；
 *   4. 那些行从最早的起合成一条数目，一次一半；
 *   5. 最早的几条原话改成开头加出处。这一轮的任务、固定资料（前几跑说过、这一跑还挂着的也算）和跑中插的话不动。
 *
 * 结局不明的写入和人的回答始终原样留。都收了还放不下，就是这一轮必需的内容本身太大，照旧失败。
 */

import { answeredByPerson, createConservativeCounter, isReceiptLine, wrapHistoricalData, type TokenCounter } from "../../context/core/index.js";
import { giveWay, shrinkEarliest } from "./segmented-compaction.js";
import {
  compactTailCut,
  compactionProjection,
  observationText,
  reduceBefore,
  releasedNote,
  withObservationText,
  type AgentHistoryRecord,
} from "./compaction-history.js";

type Rows = readonly AgentHistoryRecord[];
export interface ReleasedHistory {
  readonly history: Rows;
  /** 从这里往前的都收过了。 */
  readonly cut: number;
}

/** 模型还没答的那一段从哪开始：最近一步，或者它最近那句回复（人接下来的话往往指着那一句说）。 */
function newestStep(history: Rows): number {
  for (let at = history.length - 1; at >= 0; at -= 1) {
    const record = history[at]!;
    if (record.kind === "assistant-tools" || (record.kind === "text" && record.role === "assistant" && record.toolRound === undefined)) return at;
    // 那一步已经收过时，夹在它中间的话还带着它的编号，但那句话不是一步。
    if (record.toolRound === undefined || (record.source !== "tool-result" && !record.toolCall)) continue;
    while (at > 0 && history[at - 1]!.toolRound === record.toolRound) at -= 1;
    return at;
  }
  return history.length;
}

/** 能截短的：工具结果和模型自己的长回复。人的回答、结局不明的那一条、调用的参数都不动。 */
function canShorten(record: AgentHistoryRecord): boolean {
  if (record.kind === "tool-result") return !answeredByPerson(record.name) && !record.unknownOutcome;
  if (record.kind !== "text") return false;
  // 上一跑停在这里的结果，重开时是一行文字。原样留着的那几种（没结局的、人的回答）不动。
  return record.role === "assistant" || (record.source === "tool-result" && !isReceiptLine(record) && (!record.preserve || record.settled === true));
}

const SHORTEST_RESULT = 400;

function shorten(record: AgentHistoryRecord, limit: number): AgentHistoryRecord {
  const text = observationText(record);
  if (!canShorten(record) || text.length <= limit) return record;
  const points = Array.from(text);
  const half = Math.floor(limit / 2);
  return withObservationText(record, `${points.slice(0, half).join("")}\n` +
    `[cut to fit this window: ${String(points.length - 2 * half)} of ${String(points.length)} characters are left out here; ask for a smaller part if you need them]\n` +
    points.slice(-half).join(""));
}

const QUOTED_WORDS = 120;

function pointAt(record: AgentHistoryRecord): AgentHistoryRecord {
  const said = Array.from(record.text);
  return { kind: "text", role: "user", source: "runtime", preserve: true, ...(record.sent && { sent: true as const }), ...(record.origin === undefined ? {} : { origin: record.origin }),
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
  /** How many tokens the summaries of all earlier stretches may take. */
  readonly partsRoom?: number | undefined;
}): ReleasedHistory | undefined {
  const { fits } = input;
  const given = input.history, { partsRoom, counter = createConservativeCounter() } = input;
  const crowded = (lines: AgentHistoryRecord): boolean => partsRoom !== undefined && counter.count(lines.snapshot!.visible).tokens > partsRoom / 2;
  /** The parts as short as it takes, or as short as they get by that step. */
  const shrunk = (rows: Rows, step: (rows: Rows) => Rows | undefined): { readonly rows: Rows; readonly enough: boolean } => {
    let left = rows;
    for (let shorter = step(left); shorter; shorter = step(left)) { left = shorter; if (fits(left)) return { rows: left, enough: true }; }
    return { rows: left, enough: false };
  };
  // The few lines are all that is left of a stretch: they do not go for want of a little room.
  const parts = shrunk(given, shrinkEarliest);
  if (parts.enough) return { history: parts.rows, cut: 0 };
  const history = compactionProjection(given);
  const reduce = (rows: Rows, cut: number): Rows => reduceBefore({
    history: rows, cut,
    // 以前的摘要还在就接着用，留在原来的位置；它们没盖到的那些拿掉了，照样要说一声。
    keepSnapshots: true, standsIn: cut < 1 ? [] : [releasedNote()],
  });

  const newest = newestStep(history);
  const tail = Math.min(newest, compactTailCut(history, input.windowTokens, input.keepTailRatio, input.counter, input.threshold, input.observed) ?? newest);
  const first = reduce(history, tail);
  if (tail > 0 && fits(first)) return { history: first, cut: tail };

  let candidate = reduce(compactionProjection(given, newest), newest);
  if (fits(candidate)) return { history: candidate, cut: newest };
  const short = shrunk(candidate, rows => giveWay(rows, crowded));
  candidate = short.rows;
  if (short.enough) return { history: candidate, cut: newest };

  const latest = newestStep(candidate);
  const longest = Math.max(0, ...candidate.slice(latest).map(record => canShorten(record) ? observationText(record).length : 0));
  for (let limit = Math.floor(longest / 2); limit >= SHORTEST_RESULT; limit = Math.floor(limit / 2)) {
    const shorter = candidate.map((record, index) => index < latest ? record : shorten(record, limit));
    if (fits(shorter)) return { history: shorter, cut: newest };
    if (limit < SHORTEST_RESULT * 2) candidate = shorter;
  }

  for (let keep = Math.floor(candidate.filter(isReceiptLine).length / 2); ; keep = Math.floor(keep / 2)) {
    const counted = reduceBefore({ history: candidate, cut: 0, standsIn: [], keepReceipts: keep });
    if (fits(counted)) return { history: counted, cut: newest };
    if (keep === 0) { candidate = counted; break; }
  }

  // 任务之后的话都是这一轮的：只动它前面的。
  const task = candidate.findIndex(record => record.attachHere);
  const words = candidate.flatMap((record, index) => index < task && record.kind === "text" && record.preserve && !record.told && !record.receipt &&
    record.folded === undefined && !record.toolCall && (record.source === "user" || record.source === "context-data") &&
    record.text.length > QUOTED_WORDS * 4 ? [index] : []);
  for (let count = 1; words.length > 0; count = Math.min(words.length, count * 2)) {
    const pointed = new Set(words.slice(0, count));
    const rows = candidate.map((record, index) => pointed.has(index) ? pointAt(record) : record);
    if (fits(rows)) return { history: rows, cut: newest };
    if (count === words.length) return undefined;
  }
  return undefined;
}
