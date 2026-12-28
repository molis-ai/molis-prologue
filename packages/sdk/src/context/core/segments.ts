/**
 * **按事情分段。** 旧对话切成一段一段，每段的摘要只从账上那一段原文写，写成以后不跟着后面的压缩重写；
 * 另有一页「现在的情况」，每次整页重写。这里是纯的那一半：账上有哪些行、切在哪、一段怎么说自己是哪几轮。
 *
 * 切在哪由账决定，不问模型：一段从人提出一件事开始，到那一轮做完；太短的并进后面一件，太长的在一步做完处切开。
 */

import type { OpeningTold } from "../../model/core/index.js";
import { boundedCompactionOrigin, utf8ByteLength, type ContextCompactionRecord } from "./compaction.js";
import { DISCOVERY_OBSERVATION, isSkillBound, type HistoryPlace, type HistoryTurn } from "./conversation.js";
import { wrapInputNote } from "./provenance.js";
import type { StretchLabel, StretchTitle } from "./stretch-text.js";
import { outcomeUnknown, toolCallFact } from "./tool-receipt.js";

/** Where in the recorded conversation: which Run, and how many of its entries are behind. A Run that ended has its end behind `Infinity`. */
export interface LedgerSpot { readonly run: number; readonly entries: number }
export const compareSpots = (one: LedgerSpot, next: LedgerSpot): number => one.run - next.run || (one.entries === next.entries ? 0 : one.entries - next.entries);

/** One thing in the ledger, as a summary is written from it. */
export interface LedgerRow {
  readonly spot: LedgerSpot;
  /** None where there is nothing to tell: a Run simply ended there, or an input that was never read. */
  readonly record?: ContextCompactionRecord;
  /**
   * Word for word what was said or given back here. A stretch is only written behind a request that still holds this of each of its rows:
   * what the writer does not see is lost for good. Absent where the conversation says it in other words, or has its own way to say it again.
   */
  readonly body?: string;
  /** What it was given from. Once one of them may no longer be used, neither may its text. */
  readonly sources?: readonly string[];
  /** The person's own words. They stand in the conversation whatever becomes of the rest. */
  readonly words?: true;
  /** No call is waiting for its result behind this row: a stretch may end here. */
  readonly ends?: true;
  /** A step of the task board came to its end here. */
  readonly done?: true;
}

/** The whole conversation as it was recorded, the running Run included, and where in it a place of the model's history is. */
export interface RecordedConversation {
  readonly rows: readonly LedgerRow[];
  readonly runs: readonly string[];
  /** How many rounds the session had before the first of these: one that does not look back holds none of them, and is not the first for that. */
  readonly before: number;
  spotOf(place: HistoryPlace): LedgerSpot | undefined;
}

/** What stays in the conversation word for word is all still there. A summary needs to know what it was about, not every line of it. */
const WORDS_GIVEN = 2_000;
export function clipWords(text: string, most = WORDS_GIVEN): string {
  const points = text.length > most ? Array.from(text) : undefined;
  return points === undefined || points.length <= most ? text
    : `${points.slice(0, most).join("")}\n[${String(points.length - most)} more characters, still in the conversation]`;
}

/** Whether there is anything to write of: what the person said stands in the conversation anyway. */
export const hasToTell = (rows: readonly LedgerRow[]): boolean => rows.some(row => row.record !== undefined && !row.words);

/** Where a stretch begins, for a reader who has the whole conversation before him up to where it ends. */
export function beginningOf(rows: readonly LedgerRow[]): string {
  const first = rows.find(row => row.record), said = rows.filter(row => row.words && row.record).length;
  if (!first?.record) return "the user's last message";
  const start = JSON.stringify(Array.from(first.record.text).slice(0, 160).join(""));
  return first.words ? `the user's message that starts ${start}, ${said > 1 ? `the first of the last ${String(said)}` : "the last"} of the user's messages` : `the step right behind what was written of before, which starts ${start}`;
}

/** What a stretch says of a memory: it is Memory's to give, now as then, and a summary may not outlast the right to read it. */
const MEMORY_GIVEN = "[A memory was given here. It is not repeated: Memory gives it again where it is needed.]";
const METHOD_GIVEN = "[A Skill's method was read here. It is not repeated: read it again where it is needed.]";
const BOARD_ENDS: ReadonlySet<unknown> = new Set(["succeeded", "failed", "cancelled"]);

/** `textOf`: what the App gave there by name, as the model read it. The ledger only says which text it was. */
export function ledgerRows(turns: readonly HistoryTurn[], running: boolean, textOf?: (item: OpeningTold) => string | undefined): LedgerRow[] {
  const rows: LedgerRow[] = [];
  for (const [run, turn] of turns.entries()) {
    const open = new Map<string, { count: number; input: Readonly<Record<string, unknown>> }>();
    /** What was added while the Run worked is read where it took effect. */
    const arriving = new Map<string, Omit<LedgerRow, "spot">>();
    for (const [at, entry] of turn.entries.entries()) {
      const spot = { run, entries: at + 1 }, key = "callId" in entry ? JSON.stringify([entry.name, entry.callId]) : "";
      const push = (row: Omit<LedgerRow, "spot" | "ends">): void => {
        rows.push({ spot, ...row, ...(open.size < 1 && !(entry.kind === "assistant" && turn.entries[at + 1]?.kind === "tool-call") && { ends: true as const }) });
      };
      switch (entry.kind) {
        case "user": {
          const said: Omit<LedgerRow, "spot"> = entry.source === undefined ? { record: { role: "user", source: "user", text: clipWords(entry.text) }, body: entry.text, words: true }
            // A letter does not stay: what is written here is all there will be of it.
            : { record: { role: "user", source: "context-data", text: wrapInputNote(entry.source, entry.source === "peer" && !entry.steerId && !entry.carried ? entry.text : clipWords(entry.text)) }, body: entry.text };
          // What a Run never read stands behind it: a letter whole, of anything else only that it came.
          if (entry.unread) { arriving.set(entry.steerId ?? `letter:${String(at)}`, entry.steerId === undefined ? said : {}); push({}); }
          else if (entry.steerId !== undefined && entry.carried === undefined) { arriving.set(entry.steerId, said); push({}); }
          else push(said);
          break;
        }
        case "steer-applied":
          push(arriving.get(entry.steerId) ?? {});
          arriving.delete(entry.steerId);
          break;
        case "told":
          for (const item of entry.items) {
            const text = item.kind === "memory" ? MEMORY_GIVEN : item.kind === "text" ? textOf?.(item) : item.text;
            // Taken back since, a text leaves no trace.
            push(text ? { record: { role: "user", source: item.kind === "runtime" ? "runtime" : "context-data", text }, ...(item.kind !== "memory" && { body: text }), ...(item.kind === "text" && { sources: [item.resource] }) } : {});
          }
          break;
        case "recovery":
          // Whatever was waited for when the Run broke off, nothing waits for it any more.
          open.clear();
          push({ record: { role: "user", source: "runtime", text: entry.text } });
          break;
        case "assistant":
          push({ record: { role: "assistant", source: "assistant", text: entry.text }, body: entry.text });
          break;
        case "tool-call":
          open.set(key, { count: (open.get(key)?.count ?? 0) + 1, input: entry.input });
          push({ record: { role: "assistant", source: "assistant", text: JSON.stringify(toolCallFact({ id: entry.callId, name: entry.name, input: entry.input })) } });
          break;
        case "tool-result": {
          const call = open.get(key), method = isSkillBound(entry, call?.input), origin = boundedCompactionOrigin(`${entry.name}:${entry.callId}`), failed = entry.outcome === "failed";
          if (call && --call.count < 1) open.delete(key);
          const sources = method ? [] : [...entry.observationIds ?? [], ...(entry.resourceRef && entry.rereadable ? [entry.resourceRef.id] : [])];
          const text = method ? METHOD_GIVEN : entry.name === "find-tools" ? DISCOVERY_OBSERVATION : entry.text;
          const unknown = entry.unknownOutcome || entry.outcome === undefined || (failed && !entry.rereadable && outcomeUnknown(entry.errorCode));
          const ended = unknown ? "nobody knows whether this was done" : failed ? "failed" : undefined;
          push({ record: { role: "tool-result", source: "tool-result", ...(origin !== undefined && { origin }), text: ended ? `[${ended}${entry.errorCode ? `: ${entry.errorCode}` : ""}]\n${text}` : text },
            ...(text === entry.text && { body: text }), ...(sources.length > 0 && { sources }), ...(!failed && entry.name === "board-report" && BOARD_ENDS.has(call?.input.state) && { done: true as const }) });
          break;
        }
        // What the runtime said to move the model on has done its job.
        case "runtime-said":
          push({});
      }
    }
    if (running && run === turns.length - 1) continue;
    for (const [at, row] of [...arriving.values()].entries()) rows.push({ spot: { run, entries: turn.entries.length + 1 + at }, ends: true, ...row });
    rows.push({ spot: { run, entries: Infinity }, ends: true, ...(turn.state !== "completed" && {
      record: { role: "user", source: "runtime", text: `[This round ended: ${turn.state}${turn.errorCode ? ` (${turn.errorCode})` : ""}]` } }) });
  }
  return rows;
}

/**
 * Where the stretches of `rows` end. Each is at least `shortest` where there is another to go with, and holds whole steps only.
 * One step longer than `longest` stays whole. What the person said is never a stretch by itself: it goes with what came of it. The short
 * rest of a round that was cut goes with what stands before it in that round, not with the next matter.
 */
export function splitStretch(rows: readonly LedgerRow[], tokensOf: (row: LedgerRow) => number, limits: { readonly shortest: number; readonly longest: number }): (readonly LedgerRow[])[] {
  type Piece = { rows: LedgerRow[]; tokens: number; done?: boolean };
  const sum = (pieces: readonly Piece[]): Piece => ({ rows: pieces.flatMap(one => one.rows), tokens: pieces.reduce((total, one) => total + one.tokens, 0) });
  const matters: Piece[] = [];
  for (let start = 0; start < rows.length;) {
    let end = start;
    while (end < rows.length && rows[end]!.spot.run === rows[start]!.spot.run) end += 1;
    const steps: Piece[] = [];
    let step: Piece = { rows: [], tokens: 0 };
    for (const row of rows.slice(start, end)) {
      step.rows.push(row);
      step.tokens += tokensOf(row);
      step.done ||= row.done === true;
      if (row.ends) { steps.push(step); step = { rows: [], tokens: 0 }; }
    }
    if (step.rows.length > 0) steps.push(step);
    let held: Piece[] = [];
    const before = matters.length;
    for (const next of steps) {
      if (held.length > 0 && sum(held).tokens + next.tokens > limits.longest) {
        // Where the task board says a step was done comes first, as long as what stands before it is a stretch of its own.
        const board = held.findLastIndex((one, at) => one.done && sum(held.slice(0, at + 1)).tokens >= limits.shortest);
        const cut = board < 0 ? held.length : board + 1;
        matters.push(sum(held.slice(0, cut)));
        held = held.slice(cut);
      }
      held.push(next);
    }
    if (held.length > 0) matters.push(matters.length > before && sum(held).tokens < limits.shortest ? sum([matters.pop()!, ...held]) : sum(held));
    start = end;
  }
  const out: Piece[] = [];
  let short: Piece | undefined;
  for (const matter of matters) {
    const one = short ? sum([short, matter]) : matter;
    short = one.tokens < limits.shortest || !hasToTell(one.rows) ? one : undefined;
    if (!short) out.push(one);
  }
  // Nothing comes behind the last one here: it goes with the one before it.
  if (short) out.push(sum([...out.splice(-1), short]));
  return out.map(one => one.rows);
}

/** The stretch behind `after` up to and with `through`, as a part keeps it. */
export function stretchName(runs: readonly string[], after: LedgerSpot | undefined, through: LedgerSpot): string {
  // From where a Run ended on is from the start of the next one.
  const from = after === undefined ? { run: 0, entries: 0 } : after.entries === Infinity ? { run: after.run + 1, entries: 0 } : after;
  return `${runs[from.run]}:${String(from.entries)}..${runs[through.run]}:${through.entries === Infinity ? "end" : String(through.entries)}`;
}

export function stretchOf(name: string, runs: readonly string[]): { readonly after: LedgerSpot; readonly through: LedgerSpot } | undefined {
  const ends = name.split("..").map((one): LedgerSpot | undefined => {
    const at = one.lastIndexOf(":"), run = runs.indexOf(one.slice(0, at)), entries = one.slice(at + 1) === "end" ? Infinity : /^\d{1,9}$/u.test(one.slice(at + 1)) ? Number(one.slice(at + 1)) : NaN;
    return at < 1 || run < 0 || Number.isNaN(entries) ? undefined : { run, entries };
  });
  const [after, through] = ends;
  return ends.length === 2 && after && through && compareSpots(after, through) < 0 ? { after, through } : undefined;
}

/** What is kept of a stretch besides its title when its summary goes: the lines its writer put first for just that. Nothing is written anew. */
const BRIEF = { lines: 6, bytes: 1_200 } as const, hasWords = /[\p{L}\p{N}]/u;
export function briefOf({ title, text }: { readonly title: string; readonly text: string }): string | undefined {
  const kept: string[] = [];
  let bytes = 0;
  for (const line of text.split("\n").map(one => one.trim())) {
    // Neither a rule nor the title once more, and an empty line ends it only where more than one stands before it.
    if (!hasWords.test(line) || (kept.length < 1 && line === title)) { if (kept.length > 1) break; continue; }
    if (kept.length === BRIEF.lines || (bytes += utf8ByteLength(line)) > BRIEF.bytes) break;
    kept.push(line);
  }
  // One line is what a line of its own says as well.
  return kept.length > 1 ? kept.join("\n") : undefined;
}

/** And when they go too: the first of them. */
const MAIN_POINT_BYTES = 450;
export function mainPointOf({ title, text }: { readonly title: string; readonly text: string }): string | undefined {
  const main = (text.split("\n").find(line => hasWords.test(line)) ?? "").replace(/^(?:[-*•>#]+\s+)+/u, "").trim();
  if (!main || main === title) return undefined;
  // Told in bytes, a sentence may be as long in one language as in another.
  let bytes = 0;
  const kept = Array.from(main).filter(point => (bytes += utf8ByteLength(point)) <= MAIN_POINT_BYTES).join("");
  return kept === main ? main : `${kept}…`;
}

/** One step shorter, the earliest first: a few lines become one, then a line keeps its title alone, and where none has more than that, the two earliest are told as one. */
export function shorterTitles(titles: readonly StretchTitle[]): readonly StretchTitle[] | undefined {
  const several = titles.findIndex(one => one.brief !== undefined);
  if (several >= 0) {
    const { brief, ...line } = titles[several]!, point = mainPointOf({ title: line.title ?? "", text: brief! });
    return titles.toSpliced(several, 1, { ...line, ...(point !== undefined && { point }) });
  }
  const full = titles.findIndex(one => one.point !== undefined);
  if (full >= 0) { const { point: _point, ...line } = titles[full]!; return titles.toSpliced(full, 1, line); }
  const [first, second, ...rest] = titles;
  return first && second && [{ rounds: [first.rounds[0], second.rounds[1]], of: (first.of ?? 1) + (second.of ?? 1), entry: `${first.entry.split("..")[0]!}..${second.entry.split("..")[1]!}` }, ...rest];
}

/** Whether one stretch begins right where the one before it ended. */
export function follows(before: StretchLabel, next: StretchLabel): boolean {
  const end = before.entry.split("..")[1]!, start = next.entry.split("..")[0]!;
  return end === start || (end.endsWith(":end") && start.endsWith(":0") && before.rounds[1] + 1 === next.rounds[0]);
}

/** The first line says what it was about. What a model puts around a title is not part of it. */
export function titleAndText(written: string): { readonly title: string; readonly text: string } {
  const lines = written.trim().split("\n"), first = lines[0]!.replace(/^[#>*\s]+|[*\s]+$/gu, "").trim(), rest = lines.slice(1).join("\n").trim();
  const title = Array.from(first), short = title.length > 100 ? `${title.slice(0, 100).join("")}…` : first;
  // One paragraph and no title: its beginning serves as one, and the paragraph stays whole.
  return rest && title.length <= 100 ? { title: short, text: rest } : { title: short, text: written.trim() };
}
