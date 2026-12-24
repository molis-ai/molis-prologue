import { restoreSnapshotParts, type ProjectedSnapshotPart, type RunReach, type SnapshotPart } from "../../context/core/index.js";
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
  readonly told?: readonly string[] };
/**
 * What a later Run opens from. It is used whole or not at all: the covered stretch is left out only because the parts, or the note
 * that content was `released`, stand in for it.
 * `sources`: outputs the parts were made from. Once one of them may no longer be used, the later Run opens from the recorded turns.
 */
type WorkingSnapshot = { readonly parts: readonly ProjectedSnapshotPart[]; readonly covered: readonly Coverage[]; readonly sources?: readonly string[]; readonly released?: true };

export interface SessionCheckpoint {
  readonly snapshot: WorkingSnapshot | undefined;
  /** Its sources can no longer be used: open from the recorded turns, all of them. The next replacement starts over too. */
  forget(): void;
  replace(
    parentRunId: string, anchorSeq: number,
    /**
     * `volatile`: the parts may not outlive this Run. Nothing is saved then: with neither them nor the turns they stand for, a
     * later Run would see less than this one did. What was saved before still holds and stays.
     */
    next: { readonly volatile: boolean; readonly released?: true; readonly sources?: readonly string[]; readonly parts: readonly SnapshotPart[]; readonly covered: readonly { readonly runId?: string; readonly through: RunReach }[];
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

/** A later compaction may take a row from in front of an earlier one's cut: that does not bring back what is gone behind it. */
function further(one: RunReach | undefined, next: RunReach): RunReach {
  if (one === undefined || next === "end") return next;
  if (one === "end") return one;
  if ("entries" in one) return "entries" in next && next.entries < one.entries ? one : next;
  return "entries" in next || next.results < one.results || (next.results === one.results && next.reply === undefined) ? one : next;
}

function validSnapshot(data: unknown, binding: string, turns: ReadonlyMap<string, Entries>): data is { covered: readonly Coverage[]; parts: unknown; sources?: readonly string[]; released?: true; parentRunId: string; anchorSeq: number } {
  if (!isPlainRecord(data) || data.binding !== binding || typeof data.parentRunId !== "string" ||
      !turns.has(data.parentRunId) || !Number.isSafeInteger(data.anchorSeq) || Number(data.anchorSeq) < 1 ||
      (data.sources !== undefined && !(Array.isArray(data.sources) && data.sources.every(id => typeof id === "string"))) ||
      (data.released !== undefined && data.released !== true) ||
      !Array.isArray(data.covered) || data.covered.length > turns.size) return false;
  const seen = new Set<string>();
  for (const item of data.covered as unknown[]) {
    if (!isPlainRecord(item) || (item.keepOpening !== undefined && item.keepOpening !== true) ||
        (item.told !== undefined && !(Array.isArray(item.told) && item.told.every(name => typeof name === "string"))) || typeof item.runId !== "string" || seen.has(item.runId)) return false;
    const entries = turns.get(item.runId);
    if (entries === undefined || !validReach(item.through, entries)) return false;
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
          const parts = restoreSnapshotParts(data.parts, input.maxBytes);
          if (parts) snapshot = { parts, covered: data.covered.flatMap(item => {
            const through = inEntries(item.through, ledger.get(item.runId)!);
            return through ? [{ ...item, through }] : [];
          }), ...(data.sources?.length && { sources: data.sources }), ...(data.released && { released: true as const }) };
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
    forget() { snapshot = undefined; coverage = new Map(); },
    async replace(parentRunId, anchorSeq, next, beforeDispatch) {
      beforeDispatch();
      if (next.volatile) return;
      const merged = new Map(coverage);
      for (const item of next.covered) {
        const runId = item.runId ?? parentRunId;
        const keepOpening = !item.runId || merged.get(runId)?.keepOpening;
        merged.set(runId, { runId, through: further(merged.get(runId)?.through, item.through), ...(keepOpening && { keepOpening: true }) });
      }
      for (const [runId, { told: _before, ...item }] of merged) {
        const told = [...new Set(next.told?.flatMap(one => (one.runId ?? parentRunId) === runId ? [one.name] : []))];
        merged.set(runId, { ...item, ...(told.length > 0 && { told }) });
      }
      const secureBody = new TextEncoder().encode(JSON.stringify({
        binding, parentRunId, anchorSeq, parts: next.parts, covered: [...merged.values()],
        ...(next.parts.length && next.sources?.length && { sources: next.sources }), ...(next.released && { released: true }),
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
