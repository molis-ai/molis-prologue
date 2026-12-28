/**
 * **按事情分段压缩。** 每一段的摘要只写那一段，写成以后不再重写；另有一页「现在的情况」每次整页重写，排在各段后面。
 *
 * 上一次请求里还有那一段的全文，就接着那次请求写，只截到那一段为止：按缓存价读，后来的事它也看不到。没有了，就从事件账上那一段原文写。
 *
 * 从最早的一段算起，连续写成的才换上：没写成的那一段和它后面的留着原文，下次再写。各段加起来超过上限，最早的一段就只留标题和写它时就写好的
 * 几行；这样的也多了，最早的再缩成一行。
 * 摘要从来不从摘要写。
 *
 * 位置都按账算（`LedgerSpot`）：历史里的行会收走、会换成引用，账上的原文一直在。每一段从哪到哪写在它自己的入口里，所以切点之前
 * 哪里还没有人替，照账就看得出来：新来的、来源收回后空出来的、放不下时丢掉的，都在那一次一起写。
 */

import { createPrologueError } from "../../kernel/core/index.js";
import {
  beginningOf,
  boundedCompactionOrigin,
  clipWords,
  compareSpots,
  follows,
  hasToTell,
  briefOf,
  mainPointOf,
  shorterTitles,
  isReceiptLine,
  isResourceSource,
  projectSnapshotPart,
  snapshotText,
  splitStretch,
  stretchName,
  stretchOf,
  TAKEN_BACK_RESULT,
  titleAndText,
  utf8ByteLength,
  WITHDRAWN_OUTPUT,
  withoutTitle,
  type ContextCompactionRecord,
  type ContextCompactionRequest,
  type HistoryPlace,
  type LedgerRow,
  type LedgerSpot,
  type RecordedConversation,
  type SegmentWriting,
  type SnapshotPart,
  type StretchRequest,
  type StretchTitle,
  type TokenCounter,
} from "../../context/core/index.js";
import { isProtected, reduceBefore, stepStart, toCompactionRecord, type AgentHistoryRecord } from "./compaction-history.js";

type Rows = readonly AgentHistoryRecord[];
const partKind = (record: AgentHistoryRecord): SnapshotPart["kind"] | undefined => record.snapshot?.part.kind;
const isStretch = (record: AgentHistoryRecord): boolean => partKind(record) === "segment" || partKind(record) === "titles";
const isPage = (record: AgentHistoryRecord): boolean => partKind(record) === "page";

/** A stretch lost what stood for it, or the page is gone while the stretches it goes with are here. */
export const isTorn = (history: Rows): boolean => history.some(record => record.rewrite) || (history.some(isStretch) && !history.some(isPage));

/** Behind the last thing that stands for earlier rows. All in front of it was taken once, and is taken again when some of it came back. */
export const behindStretches = (history: Rows): number => history.findLastIndex(record => isStretch(record) || isPage(record) || record.rewrite === true) + 1;

/**
 * What Memory or a Skill gave this Run stays word for word while it works, whichever round it was first told in: neither a stretch nor
 * the page repeats it. A Run that does not ask for a memory is not shown it.
 */
export function withLentKept(history: Rows): AgentHistoryRecord[] {
  return history.map(record => record.memory !== undefined || record.skillAccess !== undefined ? { ...record, whole: true as const } : record);
}

/** Given to this Run alone: a later one is not told of it, and the ledger does not hold it. */
const isLent = (record: AgentHistoryRecord): boolean => record.source === "context-data" && !record.told && !record.cursor && !record.place;

function partRecord(part: SnapshotPart, sources: readonly string[], place?: HistoryPlace): AgentHistoryRecord {
  const snapshot = projectSnapshotPart(part);
  return { kind: "text", role: "user", text: snapshotText(part), sent: true, source: "cross-session", origin: "compaction", snapshot,
    ...(place && { place }), ...(sources.length > 0 && { observationIds: [...new Set(sources)] }) };
}

const sourcesOf = (titles: readonly StretchTitle[]): string[] => titles.flatMap(one => one.sources ?? []);
const titlesRecord = (titles: readonly StretchTitle[], place?: HistoryPlace): AgentHistoryRecord => partRecord({ kind: "titles", titles }, sourcesOf(titles), place);

/** The titles that were made from something lost go. The lines stay: which rounds, and where they open. */
export function withoutLostTitles(record: AgentHistoryRecord, usable: (source: string) => boolean): AgentHistoryRecord | undefined {
  const part = record.snapshot?.part;
  return part?.kind !== "titles" ? undefined : titlesRecord(part.titles.map(one => one.sources?.every(usable) === false ? withoutTitle(one) : one), record.place);
}

/** The earliest part in full is told in the few lines it begins with. No model is asked. None left: nothing. */
export function shrinkEarliest(history: Rows): Rows | undefined {
  const at = history.findIndex(record => partKind(record) === "segment"), record = history[at], part = record?.snapshot?.part;
  if (!record || part?.kind !== "segment") return undefined;
  const before = history.findIndex(one => partKind(one) === "titles"), earlier = history[before]?.snapshot?.part;
  // What stands between the two is not told of here: a list of titles covers all from its first to its last.
  if (before > at || (earlier?.kind === "titles" && !follows(earlier.titles.at(-1)!, part))) return undefined;
  const brief = briefOf(part), point = brief === undefined ? mainPointOf(part) : undefined;
  const line: StretchTitle = { rounds: part.rounds, entry: part.entry, title: part.title, ...(brief !== undefined && { brief }), ...(point !== undefined && { point }), ...(record.observationIds?.length && { sources: record.observationIds }) };
  const titles = [...earlier?.kind === "titles" ? earlier.titles : [], line];
  return history.flatMap((one, index) => index === before ? [] : index === at ? [titlesRecord(titles, record.place)] : [one]);
}

/** The titles one step shorter (`shorterTitles`). Nothing left to give: nothing. */
function shrinkTitles(history: Rows): Rows | undefined {
  const at = history.findIndex(record => partKind(record) === "titles"), part = history[at]?.snapshot?.part, shorter = part?.kind === "titles" ? shorterTitles(part.titles) : undefined;
  return shorter && history.toSpliced(at, 1, titlesRecord(shorter, history[at]!.place));
}

/**
 * What is told of earlier stretches, one step shorter, the earliest first. No model is asked. `crowded`: what is told short takes so much
 * already that it gets shorter before another part joins it: what is near stays in full. Nothing left to give: nothing.
 */
export function giveWay(history: Rows, crowded: (lines: AgentHistoryRecord) => boolean): Rows | undefined {
  const lines = history.find(record => partKind(record) === "titles");
  return (lines && crowded(lines) ? shrinkTitles(history) : undefined) ?? shrinkEarliest(history) ?? shrinkTitles(history);
}

/** So many stretches are written at once. */
const AT_ONCE = 4;
/** What the person said before a stretch: enough to know what it was about. */
const BEFORE = { each: 400, all: 8_000 } as const;
/** How much of the window one stretch may hold where many short matters go together: it is still read in one go, beside what is asked. */
const READ_AT_ONCE = 0.6;
/** How much of the room for all summaries those of one compaction are asked to share, marks and labels not counted. */
const AT_FIRST = 0.6;

interface Piece { readonly rows: readonly LedgerRow[]; readonly after: LedgerSpot | undefined; readonly through: LedgerSpot }
/** One part as it will stand. `at`: the row of the history it stands in the place of. None: it was written just now. */
interface Standing { readonly record: AgentHistoryRecord; readonly after: LedgerSpot | undefined; readonly through: LedgerSpot; readonly at?: AgentHistoryRecord }

/** Which stretch of the ledger a part tells of. Its entry says so. */
function ownStretch(record: AgentHistoryRecord, runs: readonly string[]): ReturnType<typeof stretchOf> {
  const part = record.snapshot?.part;
  if (part?.kind === "segment") return stretchOf(part.entry, runs);
  if (part?.kind !== "titles") return undefined;
  const first = stretchOf(part.titles[0]!.entry, runs), last = stretchOf(part.titles.at(-1)!.entry, runs);
  return first && last && { after: first.after, through: last.through };
}

/** Asking behind the last request, cut off behind one of its rows. */
export interface BehindRequest {
  readonly ask: NonNullable<ContextCompactionRequest["summarizeWithPrefix"]>;
  /** What an answer was made from: all that stood in it, not only what is written of. Nothing where there was none. */
  readonly sources: () => readonly string[];
}

export interface SegmentedInput {
  /** As it is projected for a compaction, what was lent to this Run kept (`withLentKept`). */
  readonly history: Rows;
  /** Everything in front of it that can be taken is. */
  readonly cut: number;
  /** Something was withdrawn: what is torn is mended, whether or not that makes the history shorter. */
  readonly mend: boolean;
  readonly recorded: RecordedConversation;
  readonly writing: SegmentWriting;
  readonly windowTokens: number;
  readonly counter: TokenCounter;
  /** The last request row by row, as `history` has them, and asking behind so many of its rows. */
  readonly sent?: { readonly rows: Rows; readonly behind: (through: number) => BehindRequest | undefined };
  /** Whether what a row was given from may still be used. */
  readonly usable: (source: string) => boolean;
  /** Told once what the stretches are written from, before the first is asked for. */
  readonly reading: (sources: readonly string[]) => void;
  readonly ask: Pick<StretchRequest, "signal" | "fitsWindow" | "assertSources" | "reportUsage">;
  /** `besides`: what the page has to know that no row of the history says any more. */
  readonly page: (maxTokens: number, besides: readonly ContextCompactionRecord[], told?: readonly ContextCompactionRecord[]) => Promise<string>;
  /** The page cannot be asked for behind the last request. It is written from what the stretches just said, not from their records once more. */
  readonly pageAlone?: boolean;
  /** What the page was made from. Asked once it is written. */
  readonly pageSources: () => readonly string[];
  readonly maxSummaryBytes?: number;
  /** How much of where a record comes from its label may say. */
  readonly maxOriginChars?: number | undefined;
}

/** Told of something the last request did not hold, the page cannot be asked for on top of it. */
export function withBesides(request: ContextCompactionRequest, besides: readonly ContextCompactionRecord[]): ContextCompactionRequest {
  if (besides.length < 1) return request;
  const { summarizeWithPrefix: _asSent, retained = [], ...rest } = request;
  return { ...rest, retained: [...retained, ...besides] };
}

/** `fills`: something nothing told of any more is told of again. That is worth having though the history grows by it. */
export async function compactInSegments(input: SegmentedInput): Promise<{ readonly history: Rows; readonly sources: readonly string[]; readonly fills: boolean }> {
  const { history, cut, recorded, writing: { limits }, writing, windowTokens, counter } = input;
  const spots = history.map(record => { const place = record.cursor ?? record.place; return place && recorded.spotOf(place); });
  const taken = history.map((record, index) => index < cut && !isProtected(record) && !isReceiptLine(record) && record.folded === undefined && !record.released && !record.nudge && !record.snapshot);
  const tokensIn = (text: string): number => counter.count(text).tokens;
  const counted = new Map<LedgerRow, number>();
  const tokensOf = (row: LedgerRow): number => {
    const known = counted.get(row) ?? (row.record ? tokensIn(row.record.text) : 0);
    counted.set(row, known);
    return known;
  };
  const rowsIn = (after: LedgerSpot | undefined, through: LedgerSpot): LedgerRow[] => recorded.rows.filter(row => (!after || compareSpots(row.spot, after) > 0) && compareSpots(row.spot, through) <= 0)
    .map(row => row.sources?.every(input.usable) === false && row.record
      ? { ...row, sources: [], record: { ...row.record, text: row.sources.some(one => isResourceSource(one) && !input.usable(one)) ? TAKEN_BACK_RESULT : WITHDRAWN_OUTPUT } } : row);

  const { runs, rows: ledger } = recorded, roundOf = (row: LedgerRow): number => recorded.before + row.spot.run + 1;
  const old: Standing[] = [];
  let reached: LedgerSpot | undefined;
  const reach = (spot: LedgerSpot | undefined): void => { if (spot && (!reached || compareSpots(spot, reached) > 0)) reached = spot; };
  for (const [index, record] of history.entries()) {
    if (isStretch(record)) {
      const own = ownStretch(record, runs);
      if (!own) throw createPrologueError("CONTEXT_COMPACTION_INVALID", "A part of the earlier conversation names no stretch of it. The old prefix is still in force.");
      old.push({ record, ...own, at: record });
      reach(own.through);
    } else if (taken[index] || record.rewrite || (record.released && index < cut)) reach(spots[index]);
  }
  // Up to where this reaches, every stretch nothing stands for is written.
  const gaps: { readonly after: LedgerSpot | undefined; readonly through: LedgerSpot; readonly rows: readonly LedgerRow[] }[] = [];
  const open = (after: LedgerSpot | undefined, through: LedgerSpot): void => { gaps.push({ after, through, rows: rowsIn(after, through) }); };
  let told: LedgerSpot | undefined;
  for (const { after, through } of old) {
    // In front of the first row of a Run is behind the last of the one before it.
    if (after && after.run + after.entries > 0) open(told, after.entries === 0 ? { run: after.run - 1, entries: Infinity } : after);
    told = through;
  }
  if (reached && (!told || compareSpots(reached, told) > 0)) open(told, reached);
  const cutBy = (shortest: number): readonly Piece[] => gaps.flatMap(({ after, through, rows }) => {
    let from = after;
    return splitStretch(rows, tokensOf, { shortest: windowTokens * shortest, longest: windowTokens * limits.longest }).map((own, at, all): Piece => {
      const piece = { rows: own, after: from, through: at === all.length - 1 ? through : own.at(-1)!.spot };
      from = piece.through;
      return piece;
    });
  });
  // More short matters at once than there is room to tell of: neighbours go together until each summary has the least it needs.
  const room = windowTokens * limits.total * AT_FIRST, coarsest = READ_AT_ONCE - limits.longest;
  let { shortest } = limits, pieces = cutBy(shortest);
  while (pieces.length > 1 && pieces.length * limits.leastTokens > room && shortest < coarsest) pieces = cutBy(shortest = Math.min(coarsest, shortest * 1.5));

  const reads = pieces.flatMap(piece => piece.rows.flatMap(row => row.sources ?? []));
  input.reading(reads);
  const lengthOf = (rows: readonly LedgerRow[], share: number): number => Math.max(limits.leastTokens, Math.ceil(rows.reduce((total, row) => total + tokensOf(row), 0) * share));
  // What together would be too long is asked to be shorter, each by its share.
  const asked = pieces.reduce((total, piece) => total + lengthOf(piece.rows, limits.summary), 0), fit = Math.min(1, room / Math.max(1, asked));
  const least = Math.min(limits.leastTokens, room / Math.max(1, pieces.length));
  const sameSpot = (one: LedgerSpot | undefined, other: LedgerSpot): boolean => one !== undefined && compareSpots(one, other) === 0;
  /** Behind how many rows of the last request a stretch ends, where that request held every word of it. */
  const shownThrough = ({ rows, after: from, through }: Piece): number | undefined => {
    const sent = input.sent?.rows, last = spots.findLastIndex(spot => spot !== undefined && compareSpots(spot, through) <= 0 && (!from || compareSpots(spot, from) > 0));
    if (!sent || last < 0) return undefined;
    const start = from ? spots.findLastIndex(spot => spot !== undefined && compareSpots(spot, from) <= 0) + 1 : 0, said = rows.flatMap(row => row.words && row.body !== undefined ? [row.body] : []);
    /** One of the person's messages that belong to it. The same words may stand there twice, or begin what comes next. */
    const isNext = (one: AgentHistoryRecord): boolean => { const at = one.source === "user" ? said.indexOf(one.text) : -1; if (at >= 0) said.splice(at, 1); return at >= 0; };
    let end = start;
    while (end <= last) isNext(sent[end++]!);
    // The results of one step stand together, and what the person added meanwhile right behind them, with no place of its own yet.
    while (sent[end]?.kind === "tool-result" || (spots[end] === undefined && sent[end] !== undefined && isNext(sent[end]!))) end += 1;
    if (said.length > 0) return undefined;
    const shown = sent.slice(0, end), own = shown.slice(start);
    // Lent to this Run alone, and nothing says from where: a stretch outlasts the right to it.
    if (shown.some(one => isLent(one) && !one.observationIds?.length)) return undefined;
    // Each is looked for among its own kind: an answer may repeat what the person asked, word for word.
    const mayHold = ({ record, spot }: LedgerRow): Rows => own.filter((one, index) => record?.role === "tool-result" ? sameSpot(spots[start + index], spot)
      : record?.role === "assistant" ? one.kind === "assistant-tools" || one.source === "assistant" : one.source !== "user");
    const holds = (row: LedgerRow): boolean => {
      const { body, words, sources = [] } = row;
      return (words || body === undefined || mayHold(row).some(one => one.text.includes(body) || one.text.includes(JSON.stringify(body).slice(1, -1))) ||
        own.filter(one => one.told && one.observationIds?.some(id => sources.includes(id))).map(one => one.text).join("\n") === body) && sources.every(id => own.some(one => one.observationIds?.includes(id)));
    };
    return rows.every(holds) ? end : undefined;
  };
  const labelled = ({ origin, ...record }: ContextCompactionRecord): ContextCompactionRecord => {
    const label = boundedCompactionOrigin(origin, input.maxOriginChars);
    return { ...record, ...(label !== undefined && { origin: label }) };
  };
  const writeStretch = async (piece: Piece): Promise<AgentHistoryRecord> => {
    const { rows, after: from, through } = piece;
    const before: string[] = [];
    let room = BEFORE.all;
    for (const row of ledger.toReversed()) {
      if (!row.words || !row.record || !from || compareSpots(row.spot, from) > 0) continue;
      const said = clipWords(row.record.text, BEFORE.each);
      if ((room -= said.length) < 0) break;
      before.unshift(said);
    }
    const maxTokens = Math.ceil(Math.max(least, lengthOf(rows, limits.summary) * fit)), end = shownThrough(piece), behind = end === undefined ? undefined : input.sent!.behind(end);
    const text = await writing.stretch({ ...input.ask, records: rows.flatMap(row => row.record ? [labelled(row.record)] : []), before, maxTokens,
      ...(behind && { summarizeWithPrefix: behind.ask, begins: beginningOf(rows) }) });
    if (typeof text !== "string" || !text.trim()) throw createPrologueError("CONTEXT_COMPACTION_INVALID", "The summary of a stretch came back empty. Its records stay in place.");
    return partRecord({ kind: "segment", rounds: [roundOf(rows[0]!), roundOf(rows.at(-1)!)], entry: stretchName(runs, from, through),
      ...titleAndText(clampTokens(text, maxTokens * 2, tokensIn)) }, [...rows.flatMap(row => row.sources ?? []), ...behind?.sources() ?? []]);
  };

  const written: (AgentHistoryRecord | undefined)[] = [];
  let failedAt = pieces.length, failure: unknown, next = 0;
  const writer = async (): Promise<void> => {
    // Behind one that failed nothing is used, so nothing more is asked for.
    for (let at = next++; at < failedAt; at = next++) {
      try { written[at] = hasToTell(pieces[at]!.rows) ? await writeStretch(pieces[at]!) : undefined; }
      catch (error) { if (at < failedAt) { failedAt = at; failure = error; } }
    }
  };
  const pageTokens = Math.max(limits.leastTokens, Math.min(limits.pageTokens, Math.ceil(windowTokens * limits.page)));
  // A stretch whose rows were let go, or whose summary was withdrawn, can only be told of by what is written now.
  const unseen = pieces.filter(({ rows, after: from, through }) => {
    if (!hasToTell(rows)) return false;
    const own = (index: number): boolean => spots[index] !== undefined && compareSpots(spots[index]!, through) <= 0 && (!from || compareSpots(spots[index]!, from) > 0);
    return !history.some((_, index) => taken[index] && own(index)) || history.some((record, index) => record.released && own(index));
  });
  const writers = Promise.all(Array.from({ length: Math.min(AT_ONCE, pieces.length) }, writer));
  // What is torn is mended whole or left as it is: a page beside the gap would hold over what the gap says.
  const assertWritten = (): void => { if (input.mend ? failedAt < pieces.length : failedAt === 0 && pieces.length > 0) throw failure; };
  const askPage = async (): Promise<string> => {
    if (unseen.length > 0 || input.pageAlone) { await writers; assertWritten(); }
    if (input.pageAlone && pieces.length > 0 && failedAt === pieces.length) {
      // What was lent to this Run alone is in no record of the conversation: only the page can still tell of it.
      const lent = history.flatMap((record, index) => taken[index] && isLent(record) ? [toCompactionRecord(record, input.maxOriginChars)] : []);
      return input.page(pageTokens, [], [...lent, ...written.flatMap(record => record ? [{ role: "user", source: "generated-summary" as const, text: record.text }] : [])]);
    }
    return input.page(pageTokens, unseen.map(piece => {
      // One that does not come to stand is not among what the page was made from: the page may not know it.
      const at = pieces.indexOf(piece), record = at < failedAt ? written[at] : undefined;
      return { role: "user", source: record ? "generated-summary" as const : "runtime" as const, text: record?.text ?? `[What happened in round ${String(roundOf(piece.rows[0]!))} could not be read this time. Do not take what other parts say of it for settled.]` };
    }));
  };
  // Nothing of it is used without the page. Those already asked are waited for: they are paid for, and the Run has to hear of it.
  const page = await askPage().catch(async (error: unknown) => { failedAt = 0; await writers; throw error; });
  await writers;
  if (typeof page !== "string" || !page.trim()) throw createPrologueError("CONTEXT_COMPACTION_INVALID", "The page on where things stand came back empty. The old prefix is still in force.");
  assertWritten();

  const accepted = pieces.slice(0, failedAt);
  let standing: Standing[] = [...old, ...accepted.flatMap((piece, at) => written[at] ? [{ record: written[at], after: piece.after, through: piece.through }] : [])]
    .sort((one, two) => compareSpots(one.through, two.through));
  const pageRecord = partRecord({ kind: "page", text: clampTokens(page, pageTokens * 2, tokensIn) }, [...input.pageSources(), ...standing.flatMap(one => one.record.observationIds ?? [])]);

  /** How much of the room these take, by whichever measure they take more of. */
  const share = (records: Rows): number => Math.max(records.reduce((total, one) => total + tokensIn(one.snapshot!.visible), 0) / (windowTokens * limits.total),
    input.maxSummaryBytes === undefined ? 0 : records.reduce((total, one) => total + utf8ByteLength(one.snapshot!.visible), 0) / Math.max(1, input.maxSummaryBytes - utf8ByteLength(pageRecord.snapshot!.visible)));
  const over = (): boolean => share(standing.map(one => one.record)) > 1;
  // A mend only puts back what is missing. What that makes too much gives way when more is compacted.
  while (!input.mend && over()) {
    const records = standing.map(one => one.record), shorter = giveWay(records, lines => share([lines]) > 0.5);
    if (!shorter) break;
    // The new line stands where the last of what it is made from stood, and tells of all of it.
    const gone = standing.filter(one => !shorter.includes(one.record)), { through, at } = gone.at(-1)!;
    standing = shorter.map(record => standing.find(one => one.record === record) ?? { record, after: gone[0]!.after, through, ...(at && { at }) });
  }
  if (input.maxSummaryBytes !== undefined && over() && [...standing.map(one => one.record), pageRecord].reduce((total, one) => total + utf8ByteLength(one.snapshot!.visible), 0) > input.maxSummaryBytes) {
    throw createPrologueError("CONTEXT_COMPACTION_INVALID", "The summaries exceed the configured summary byte allowance. The old prefix remains in force.");
  }
  const changed = assemble({ history, cut, spots, taken, standing, end: accepted.at(-1)?.through, whole: failedAt === pieces.length, runs, page: pageRecord });
  return { history: changed, sources: pageRecord.observationIds ?? [], fills: changed !== history && (isTorn(history) || accepted.some(piece => unseen.includes(piece))) };
}

/**
 * The rows that were written of are taken, and each part goes right behind the last of its own, so what stands in front of it does
 * not move. The page goes behind the last part.
 */
function assemble({ history, cut, spots, taken, standing, end, whole, runs, page }: {
  readonly history: Rows; readonly cut: number; readonly spots: readonly (LedgerSpot | undefined)[]; readonly taken: readonly boolean[];
  readonly standing: readonly Standing[];
  /** How far what was written now reaches. `whole`: nothing in front of the cut is left to write. */
  readonly end: LedgerSpot | undefined; readonly whole: boolean;
  readonly runs: readonly string[]; readonly page: AgentHistoryRecord;
}): Rows {
  const beyond = (index: number): boolean => spots[index] !== undefined && (end === undefined || compareSpots(spots[index]!, end) > 0);
  let until = whole ? cut : end === undefined ? 0 : history.findIndex((record, index) => (taken[index] || (record.released && (record.rewrite || index < cut))) && beyond(index));
  // A step is one: its calls stand in front of the first result that says where it is.
  until = stepStart(history, until < 0 ? cut : until);

  const placeOf = ({ run, entries }: LedgerSpot): HistoryPlace => ({ runId: runs[run]!, through: entries === Infinity ? "end" : { entries } });
  const loose = new Map<number, AgentHistoryRecord[]>(), behind = new Map<number, AgentHistoryRecord[]>();
  const put = (into: Map<number, AgentHistoryRecord[]>, at: number, record: AgentHistoryRecord): void => { into.set(at, [...into.get(at) ?? [], record]); };
  for (const { record, after, through, at: stood } of standing) {
    if (stood) continue;
    const own = history.findLastIndex((_, index) => taken[index] && spots[index] !== undefined && compareSpots(spots[index]!, through) <= 0 && (!after || compareSpots(spots[index]!, after) > 0));
    if (own >= 0) { put(behind, own, record); continue; }
    // None of its rows is here any more: they were let go, or what stood for them was withdrawn. It stands where that is said, or in front of what came after.
    const at = history.findIndex((one, index) => spots[index] !== undefined && compareSpots(spots[index]!, through) >= (one.released ? 0 : 1));
    put(loose, at < 0 ? until : stepStart(history, at), { ...record, place: placeOf(through) });
  }
  const base: AgentHistoryRecord[] = [], picked = new Map<number, AgentHistoryRecord[]>();
  let baseCut = 0;
  for (let index = 0; index <= history.length; index += 1) {
    base.push(...loose.get(index) ?? []);
    if (index === until) baseCut = base.length;
    const record = history[index];
    if (!record) break;
    if (isStretch(record)) {
      const stays = standing.find(one => one.at === record);
      if (stays) base.push(stays.record);
      continue;
    }
    // The page is written anew. A note that content was let go is answered for once everything up to it is written of.
    if (isPage(record) || (record.released && spots[index] !== undefined && (record.rewrite || index < cut) && (whole || !beyond(index)))) continue;
    base.push(record);
    const own = behind.get(index);
    if (own) picked.set(base.length - 1, own);
  }
  const next = [...reduceBefore({ history: base, cut: baseCut, standsIn: [], keepSnapshots: true, excerptsAt: index => picked.get(index) ?? [] })];
  const at = next.findLastIndex(isStretch), place = next[at]?.place;
  // Nothing in what would be taken was worth a word: nothing is taken.
  if (at < 0) return history;
  next.splice(at + 1, 0, { ...page, ...(place && { place }) });
  return next;
}

/** A summary asked to be short is let run to twice that. */
function clampTokens(text: string, most: number, tokensIn: (text: string) => number): string {
  let left = text;
  for (let tokens = tokensIn(left); tokens > most; tokens = tokensIn(left)) {
    const points = Array.from(left);
    left = points.slice(0, Math.max(1, Math.min(points.length - 1, Math.floor(points.length * most / tokens)))).join("");
  }
  return left === text ? text : `${left}\n…[summary truncated]`;
}
