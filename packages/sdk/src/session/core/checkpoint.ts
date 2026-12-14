import { restoreSnapshotParts, type ProjectedSnapshotPart, type SnapshotPart } from "../../context/core/index.js";
import { RUN_KIND, runRecordId } from "./records.js";
import { readPersistedRun } from "./run-journal.js";
import { createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import { isPlainRecord } from "../../host/core/index.js";
import type { ScopedStorage } from "../../runtime/core/index.js";

export const CHECKPOINT_KIND = "compaction-checkpoint";

/** Last covered result, counted from the beginning of a Run. A terminal turn
 * can also be covered in full. Never describes editable transcript indexes. */
type Coverage = { readonly keepOpening?: true; readonly runId: string; readonly through: number | "end" };
type WorkingSnapshot = { readonly parts: readonly ProjectedSnapshotPart[]; readonly covered: readonly Coverage[] };

export interface SessionCheckpoint {
  readonly snapshot?: WorkingSnapshot;
  replace(
    parentRunId: string, anchorSeq: number,
    next: { readonly volatile: boolean; readonly parts: readonly SnapshotPart[]; readonly covered: readonly { readonly runId?: string; readonly through: number | "end" }[] },
    beforeDispatch: () => void,
  ): Promise<void>;
}

function validSnapshot(data: unknown, binding: string, turns: ReadonlyMap<string, number>): data is { covered: readonly Coverage[]; parts: unknown; parentRunId: string; anchorSeq: number } {
  if (!isPlainRecord(data) || data.binding !== binding || typeof data.parentRunId !== "string" ||
      !turns.has(data.parentRunId) || !Number.isSafeInteger(data.anchorSeq) || Number(data.anchorSeq) < 1 ||
      !Array.isArray(data.covered) || data.covered.length > turns.size) return false;
  const seen = new Set<string>();
  for (const item of data.covered as unknown[]) {
    if (!isPlainRecord(item) || (item.keepOpening !== undefined && item.keepOpening !== true) || typeof item.runId !== "string" || seen.has(item.runId)) return false;
    const count = turns.get(item.runId);
    if (count === undefined || (item.through !== "end" &&
        (typeof item.through !== "number" || !Number.isSafeInteger(item.through) || item.through <= 0 || item.through > count))) return false;
    seen.add(item.runId);
  }
  return true;
}

/** The version read with this opening belongs to this writer. A concurrent
 * replacement cannot silently rebase a summary made from a different prefix. */
export async function openSessionCheckpoint(input: {
  readonly store: ScopedStorage;
  readonly sessionId: string;
  readonly binding: string;
  readonly turns?: readonly { readonly runRef: { readonly id: string }; readonly entries: readonly { readonly kind: string }[] }[];
  readonly maxBytes?: number;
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
      const counts = new Map(turns.map(turn => [turn.runRef.id, turn.entries.reduce((n, entry) =>
        entry.kind === "tool-result" ? n + 1 : n, 0)]));
      if (validSnapshot(data, binding, counts) && record.metadata.sessionId === id &&
          record.metadata.parentRunId === data.parentRunId && record.metadata.anchorSeq === data.anchorSeq) {
        const parent = await store.get({ kind: RUN_KIND, id: runRecordId(id, data.parentRunId) });
        const run = parent && !parent.tombstoned && readPersistedRun(parent.metadata);
        if (run && run.sessionId === id && run.runId === data.parentRunId &&
            (run.through ?? 0) >= data.anchorSeq && (await store.get(address))?.version === version) {
          const parts = restoreSnapshotParts(data.parts, input.maxBytes);
          if (parts) snapshot = { parts, covered: data.covered };
        }
      }
    } catch (error) {
      // A damaged projection may never replace the authoritative conversation.
      if (!(error instanceof SyntaxError || error instanceof TypeError)) throw error;
    } finally { body.fill(0); }
  }
  let coverage = new Map(snapshot?.covered.map(item => [item.runId, item]));
  return {
    ...(snapshot && { snapshot }),
    async replace(parentRunId, anchorSeq, next, beforeDispatch) {
      beforeDispatch();
      if (next.volatile && !coverage.size && !snapshot?.parts.length && version > 0) return;
      const merged = next.volatile ? new Map<string, Coverage>() : new Map(coverage);
      if (!next.volatile) for (const item of next.covered) {
        const runId = item.runId ?? parentRunId;
        const keepOpening = !item.runId || merged.get(runId)?.keepOpening;
        merged.set(runId, { runId, through: item.through, ...(keepOpening && { keepOpening: true }) });
      }
      // Runtime-scoped grants cannot be reconstituted from a stored id. Retire
      // the previous projection without retaining material or suppressing history.
      const secureBody = new TextEncoder().encode(JSON.stringify({
        binding, parentRunId, anchorSeq, parts: next.volatile ? [] : next.parts, covered: [...merged.values()],
      }));
      try {
        const saved = await store.commit({ ...address, expectedVersion: version,
          metadata: { sessionId: id, parentRunId, anchorSeq }, secureBody }, { beforeDispatch });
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
