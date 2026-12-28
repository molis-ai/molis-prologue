import { ledgerRows, projectSnapshotPart, reachDepth, restoreSnapshotParts, type HistoryTurn, type PlacedPart, type RecordedConversation, type RunReach, type SnapshotPart, type StandingPart, type StretchTitle, withoutTitle } from "../../context/core/index.js";
import { writtenBy } from "./conversation.js";
import { RUN_KIND, runRecordId } from "./records.js";
import { readPersistedRun } from "./run-journal.js";
import { createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import { isPlainRecord } from "../../host/core/index.js";
import type { ScopedStorage } from "../../runtime/core/index.js";

export const CHECKPOINT_KIND = "compaction-checkpoint";

/** How far into a Run a compaction reached, counted in its immutable ledger. Never describes editable transcript indexes. */
type Coverage = { readonly keepOpening?: true; readonly runId: string; readonly through: RunReach;
  /** What this Run was told at its opening and is still there word for word, by name. */
  readonly told?: readonly string[];
  /** Stretches of it that are read as they were recorded: the part that stood for them is gone, and no later compaction took them yet. */
  readonly open?: readonly { readonly after?: RunReach; readonly through: RunReach }[] };
/**
 * What a later Run opens from. The covered stretch is left out only because the parts, or the note that content was `released`,
 * stand in for it. Each part stands for what was taken between the part before it and its own place.
 */
type WorkingSnapshot = { readonly parts: readonly StandingPart[]; readonly covered: readonly Coverage[]; readonly released?: true };

export interface SessionCheckpoint {
  readonly snapshot: WorkingSnapshot | undefined;
  /**
   * A part made from an output that may no longer be used goes, and what it stood for is read from the recorded turns again. The other
   * parts stay. With none left, or where it cannot be told what a part stood for, everything is. One told short only loses its
   * title and those lines, and the page on where things stand stood for no rows: it goes by itself.
   */
  forget(usable: (source: string) => boolean): void;
  replace(
    parentRunId: string, anchorSeq: number,
    /**
     * `volatile`: the parts may not outlive this Run. Nothing is saved then: with neither them nor the turns they stand for, a
     * later Run would see less than this one did. What was saved before still holds and stays.
     */
    next: { readonly volatile: boolean; readonly released?: true; readonly parts: readonly PlacedPart[]; readonly covered: readonly { readonly runId?: string; readonly through: RunReach }[];
      /** What was told at an opening and is still in the history, of this Run (no `runId`) or an earlier one. */
      readonly told?: readonly { readonly runId?: string; readonly name: string }[] },
    beforeDispatch: () => void,
  ): Promise<void>;
}

type Entries = readonly { readonly kind: string }[];
const resultsIn = (entries: Entries): number => entries.filter(entry => entry.kind === "tool-result").length;
const within = (value: unknown, least: number, most: number): boolean => Number.isSafeInteger(value) && (value as number) >= least && (value as number) <= most;

/** Behind the last entry come the inputs that Run never read, one by one. */
function validReach(reach: unknown, entries: Entries): reach is RunReach {
  if (reach === "end") return true;
  if (!isPlainRecord(reach)) return false;
  return "entries" in reach ? within(reach.entries, 1, entries.length + entries.filter(entry => entry.kind === "user").length)
    : within(reach.results, 0, resultsIn(entries)) && (reach.reply === undefined || typeof reach.reply === "string");
}

/** What a Run counted while it ran, in the entries of the ledger it left. None when the ledger does not hold it: then nothing of that
 * Run is left out. */
function inEntries(reach: RunReach, entries: Entries): RunReach | undefined {
  if (reach === "end" || "entries" in reach) return reach;
  let seen = 0;
  const result = reach.results < 1 ? -1 : entries.findIndex(entry => entry.kind === "tool-result" && ++seen === reach.results);
  const reply = reach.reply === undefined ? -1 : entries.findLastIndex(entry => writtenBy(entry).some(piece => piece.reply.callId === reach.reply));
  const last = Math.max(result, reply);
  return last < 0 ? undefined : { entries: last + 1 };
}

/** The conversation as it was recorded, for summaries that are written from it. The last turn has no state while it is still going on. `textOf`: see `ledgerRows`. */
export function recordedConversation(turns: readonly (Omit<HistoryTurn, "state"> & { readonly state?: string })[], textOf?: Parameters<typeof ledgerRows>[2], before = 0): RecordedConversation {
  const runs = turns.map(turn => turn.runRef.id), last = turns.at(-1), running = last !== undefined && last.state === undefined;
  return {
    runs, before,
    rows: ledgerRows(turns.map(turn => ({ ...turn, state: turn.state ?? "running" })), running, textOf),
    spotOf({ runId, through }) {
      const run = runId === undefined ? running ? runs.length - 1 : -1 : runs.indexOf(runId);
      const reach = run < 0 ? undefined : inEntries(through, turns[run]!.entries);
      return reach && { run, entries: reachDepth(reach) };
    },
  };
}

/** A later compaction may take a row from in front of an earlier one's cut: that does not bring back what is gone behind it. */
function further(one: RunReach | undefined, next: RunReach): RunReach {
  if (one === undefined || next === "end") return next;
  if (one === "end") return one;
  if ("entries" in one) return "entries" in next && next.entries < one.entries ? one : next;
  return "entries" in next || next.results < one.results || (next.results === one.results && next.reply === undefined) ? one : next;
}

const reachOf = (entries: number): RunReach => entries === Infinity ? "end" : { entries };

/**
 * The snapshot without the parts that are `lost`: what each stood for is open again. Behind the last part that stands, everything is.
 * None where nothing stands any more, or where the places do not say what a part stood for.
 */
function withoutLost(snapshot: WorkingSnapshot, lost: ReadonlySet<StandingPart>, order: readonly string[]): WorkingSnapshot | undefined {
  const { parts, covered } = snapshot, places = parts.map(one => one.place && { run: order.indexOf(one.place.runId ?? ""), row: reachDepth(one.place.through) });
  const last = parts.findLastIndex(one => !lost.has(one));
  if (last < 0 || !places.every((one, at) => one !== undefined && (at === 0 || one.run > places[at - 1]!.run || (one.run === places[at - 1]!.run && one.row >= places[at - 1]!.row)))) return undefined;
  // Parts at one place stand for the same stretch, the step they were picked from: with one of them gone it is read again.
  const before = (at: number) => places.slice(0, at).findLast(one => one!.run !== places[at]!.run || one!.row !== places[at]!.row) ?? { run: -1, row: 0 };
  const gone = parts.flatMap((one, at) => lost.has(one) ? [{ after: before(at), through: at > last ? { run: Infinity, row: Infinity } : places[at]! }] : []);
  return { ...snapshot, parts: parts.filter(one => !lost.has(one)), covered: covered.flatMap((item): Coverage[] => {
    const run = order.indexOf(item.runId);
    const open = gone.filter(one => one.after.run <= run && run <= one.through.run)
      .map(one => ({ after: one.after.run === run ? one.after.row : 0, through: one.through.run === run ? one.through.row : Infinity })).filter(one => one.through > one.after);
    if (open.some(one => one.after === 0 && one.through >= reachDepth(item.through))) return [];
    const all = [...item.open ?? [], ...open.map(one => ({ ...(one.after > 0 && { after: reachOf(one.after) }), through: reachOf(one.through) }))];
    return [{ ...item, ...(all.length > 0 && { open: all }) }];
  }) };
}

/** The list stands as long as its lines do. What it was made from is what the titles left in it were made from. */
function withoutLostTitles({ sources: _sources, part, ...one }: StandingPart, titles: readonly StretchTitle[]): StandingPart {
  const sources = [...new Set(titles.flatMap(title => title.sources ?? []))];
  return { ...one, ...projectSnapshotPart({ ...part, kind: "titles", titles } as SnapshotPart), ...(sources.length > 0 && { sources }) };
}

type Saved = { covered: readonly Coverage[]; stands: readonly { readonly part: unknown; readonly place?: { readonly runId: string; readonly through: RunReach }; readonly sources?: readonly string[] }[]; released?: true; parentRunId: string; anchorSeq: number };
function validSnapshot(data: unknown, binding: string, turns: ReadonlyMap<string, Entries>): data is Saved {
  if (!isPlainRecord(data) || data.binding !== binding || typeof data.parentRunId !== "string" ||
      !turns.has(data.parentRunId) || !Number.isSafeInteger(data.anchorSeq) || Number(data.anchorSeq) < 1 ||
      !Array.isArray(data.stands) || !data.stands.every((one: unknown) => isPlainRecord(one) &&
        (one.sources === undefined || (Array.isArray(one.sources) && one.sources.every(id => typeof id === "string"))) &&
        (one.place === undefined || (isPlainRecord(one.place) && typeof one.place.runId === "string" && turns.has(one.place.runId) && validReach(one.place.through, turns.get(one.place.runId)!)))) ||
      (data.released !== undefined && data.released !== true) ||
      !Array.isArray(data.covered) || data.covered.length > turns.size) return false;
  const seen = new Set<string>();
  for (const item of data.covered as unknown[]) {
    if (!isPlainRecord(item) || (item.keepOpening !== undefined && item.keepOpening !== true) ||
        (item.told !== undefined && !(Array.isArray(item.told) && item.told.every(name => typeof name === "string"))) || typeof item.runId !== "string" || seen.has(item.runId)) return false;
    const entries = turns.get(item.runId);
    if (entries === undefined || !validReach(item.through, entries) || (item.open !== undefined && !(Array.isArray(item.open) && item.open.every((one: unknown) =>
      isPlainRecord(one) && validReach(one.through, entries) && (one.after === undefined || validReach(one.after, entries)))))) return false;
    seen.add(item.runId);
  }
  return true;
}

/** The version read with this opening belongs to this writer. A concurrent
 * replacement cannot silently rebase a summary made from a different prefix.
 * `contested`: a running Run is the newest thing in its session, so it writes its own whole snapshot over one saved while it was
 * starting. An idle compaction gives way instead. */
export async function openSessionCheckpoint(input: {
  readonly store: ScopedStorage;
  readonly sessionId: string;
  readonly binding: string;
  readonly turns?: readonly { readonly runRef: { readonly id: string }; readonly entries: readonly { readonly kind: string }[] }[];
  readonly maxBytes?: number;
  readonly contested: "replace" | "give-way";
}): Promise<SessionCheckpoint> {
  const { store, sessionId: id, turns, binding } = input;
  const address = { kind: CHECKPOINT_KIND, id };
  const record = await store.get(address);
  let version = record?.version ?? 0;
  let snapshot: WorkingSnapshot | undefined;
  if (turns && record && !record.tombstoned) {
    const body = await store.readSecure(address);
    try {
      const data: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
      const ledger = new Map(turns.map(turn => [turn.runRef.id, turn.entries]));
      if (validSnapshot(data, binding, ledger) && record.metadata.sessionId === id &&
          record.metadata.parentRunId === data.parentRunId && record.metadata.anchorSeq === data.anchorSeq) {
        const parent = await store.get({ kind: RUN_KIND, id: runRecordId(id, data.parentRunId) });
        const run = parent && !parent.tombstoned && readPersistedRun(parent.metadata);
        if (run && run.sessionId === id && run.runId === data.parentRunId &&
            (run.through ?? 0) >= data.anchorSeq && (await store.get(address))?.version === version) {
          const placed = <Place extends { readonly runId: string; readonly through: RunReach }>(item: Place): Place[] => {
            const through = inEntries(item.through, ledger.get(item.runId)!);
            return through ? [{ ...item, through }] : [];
          };
          const parts = restoreSnapshotParts(data.stands.map(one => one.part), input.maxBytes);
          if (parts) snapshot = { covered: data.covered.flatMap(placed), ...(data.released && { released: true as const }), parts: parts.map((part, at) => {
            const { place, sources } = data.stands[at]!, [stands] = place ? placed(place) : [];
            return { ...part, ...(stands && { place: stands }), ...(sources?.length && { sources }) };
          }) };
        }
      }
    } catch (error) {
      // A damaged projection may never replace the authoritative conversation.
      if (!(error instanceof SyntaxError || error instanceof TypeError)) throw error;
    } finally { body.fill(0); }
  }
  let coverage = new Map(snapshot?.covered.map(item => [item.runId, item]));
  return {
    get snapshot() { return snapshot; },
    forget(usable) {
      const isLost = (one: { readonly sources?: readonly string[] }): boolean => one.sources?.some(id => !usable(id)) === true;
      if (!snapshot?.parts.some(one => isLost(one) || (one.part.kind === "titles" && one.part.titles.some(isLost)))) return;
      const page = snapshot.parts.filter(one => one.part.kind === "page" && !isLost(one)), parts = snapshot.parts.flatMap(one => one.part.kind === "page" ? [] : one.part.kind !== "titles" ? [one]
        : [withoutLostTitles(one, one.part.titles.map(title => isLost(title) ? withoutTitle(title) : title))]);
      const lost = new Set(parts.filter(isLost));
      const left = lost.size < 1 ? { ...snapshot, parts } : withoutLost({ ...snapshot, parts }, lost, turns!.map(turn => turn.runRef.id));
      snapshot = left && { ...left, parts: [...left.parts, ...page] };
      coverage = new Map(snapshot?.covered.map(item => [item.runId, item]));
    },
    async replace(parentRunId, anchorSeq, next, beforeDispatch) {
      beforeDispatch();
      if (next.volatile) return;
      const merged = new Map(coverage);
      for (const item of next.covered) {
        const runId = item.runId ?? parentRunId;
        const held = merged.get(runId), keepOpening = !item.runId || held?.keepOpening;
        // What had come back is closed as far as it is taken again, row by row. The rest of it is still there word for word.
        const open = held?.open?.map(one => ({ ...one, after: further(one.after, item.through) })).filter(one => reachDepth(one.after) < reachDepth(one.through));
        merged.set(runId, { runId, through: further(held?.through, item.through), ...(keepOpening && { keepOpening: true }), ...(open?.length && { open }) });
      }
      for (const [runId, { told: _before, ...item }] of merged) {
        const told = [...new Set(next.told?.flatMap(one => (one.runId ?? parentRunId) === runId ? [one.name] : []))];
        merged.set(runId, { ...item, ...(told.length > 0 && { told }) });
      }
      const secureBody = new TextEncoder().encode(JSON.stringify({
        binding, parentRunId, anchorSeq, covered: [...merged.values()], ...(next.released && { released: true }),
        stands: next.parts.map(({ part, place, sources }) => ({ part, ...(place && { place: { runId: place.runId ?? parentRunId, through: place.through } }), ...(sources?.length && { sources }) })),
      }));
      const save = () => store.commit({ ...address, expectedVersion: version,
        metadata: { sessionId: id, parentRunId, anchorSeq }, secureBody }, { beforeDispatch });
      try {
        const saved = await save().catch(async (error: unknown) => {
          if (input.contested !== "replace" || !isPrologueError(error) || error.code !== "STORAGE_CONFLICT") throw error;
          version = (await store.get(address))?.version ?? 0;
          return save();
        });
        version = saved.version;
        coverage = merged;
      } catch (error) {
        // A rejected dispatch gate is not a storage failure.
        if (isPrologueError(error) && error.code === "SOURCE_REVISION_REVOKED") throw error;
        throw createPrologueError("CONTEXT_COMPACTION_INVALID", "The working snapshot could not be saved. No retry was sent.");
      } finally { secureBody.fill(0); }
    },
  };
}
