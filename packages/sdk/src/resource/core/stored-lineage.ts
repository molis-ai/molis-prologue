import { mintRef, stableStringify } from "../../kernel/core/index.js";
import { listAllOfKind, readCommittedRecord, type StorageCommitInput } from "../../host/core/index.js";
import type { ScopedStorage } from "../../runtime/core/index.js";
import type { LineageEdge } from "./lineage.js";

export type LineageLink = "original" | LineageEdge;
export interface LineageRow {
  readonly id: string;
  readonly link?: LineageLink;
  readonly expiresAtMs?: number;
  /** A tool output the App took back. What the session says of it may not be quoted after a restart either. */
  readonly withdrawn?: true;
}
export interface ResourcePersistence {
  load(): Promise<readonly LineageRow[]>;
  save(changes: readonly LineageRow[], stopWaiting: AbortSignal): Promise<void | ReadonlySet<string>>;
  onSkipped(detail: string): void;
}

function decode(id: string, row: Readonly<Record<string, unknown>>): LineageRow | undefined {
  const { role, parent, kind, expiresAtMs } = row;
  if (expiresAtMs !== undefined && (typeof expiresAtMs !== "number" || !Number.isFinite(expiresAtMs))) return;
  const deadline = expiresAtMs === undefined ? {} : { expiresAtMs };
  const child = mintRef("resource", id);
  if (role === "withdrawn") return { id, withdrawn: true };
  if (role === "retention" && expiresAtMs !== undefined) return { id, expiresAtMs };
  if (role === "original") return { id, link: "original", ...deadline };
  if (role === "derived" && typeof parent === "string" && (kind === "preview" || kind === "output")) {
    return { id, link: { child, parent: mintRef("resource", parent), kind }, ...deadline };
  }
}

function encode({ link, expiresAtMs, withdrawn }: LineageRow): Record<string, unknown> {
  if (withdrawn) return { role: "withdrawn" };
  const deadline = expiresAtMs === undefined ? {} : { expiresAtMs };
  if (link === undefined) return { role: "retention", expiresAtMs };
  return link === "original" ? { role: link, ...deadline }
    : { role: "derived", parent: link.parent.id, kind: link.kind, ...deadline };
}

/** Revisions belong to the loaded rows. Never reread a newer revision to authorize an overwrite. */
export function createStoredLineage(storage: Pick<ScopedStorage, "list" | "commitBatch" | "get" | "readSecure">,
  onSkipped: ResourcePersistence["onSkipped"]): ResourcePersistence {
  const revisions = new Map<string, number>();
  const kind = "lineage";
  let uncertain: readonly StorageCommitInput[] | undefined;
  const acknowledge = (writes: readonly StorageCommitInput[]) => {
    for (const write of writes) {
      if (write.batchAction) revisions.delete(write.id);
      else revisions.set(write.id, write.expectedVersion + 1);
    }
  };
  // Keep the exact input until the entire atomic batch can be compared. A
  // later mutation of one id cannot tell us which revision the Host owns.
  const reconcile = async (writes: readonly StorageCommitInput[]) => {
    const advanced = new Set<string>();
    let complete = true;
    for (const write of writes) {
      const key = { kind, id: write.id };
      if (write.batchAction ? !await storage.get(key) : await readCommittedRecord(storage, write)) {
        advanced.add(write.id);
        continue;
      }
      complete = false;
      if (((await storage.get(key))?.version ?? 0) !== write.expectedVersion) advanced.add(write.id);
    }
    uncertain = undefined;
    if (complete) {
      acknowledge(writes);
      return new Map(writes.map(write => [write.id, write.metadata]));
    }
    if (writes.some(w => !w.expectedVersion && advanced.has(w.id))) {
      for (const write of writes) if (!write.expectedVersion) advanced.add(write.id);
    }
    return advanced;
  };
  return {
    onSkipped,
    async load() {
      const output: LineageRow[] = [];
      const unreadable = () => onSkipped("An unreadable lineage envelope was skipped.");
      for (const record of await listAllOfKind(storage, kind, unreadable)) {
        revisions.set(record.id, record.version);
        if (record.tombstoned) continue;
        let row: LineageRow | undefined;
        try { row = decode(record.id, record.metadata); }
        catch { /* Invalid persisted reference. Keep the failure local to its row. */ }
        if (row) output.push(row);
        else {
          onSkipped("An invalid resource lineage item was skipped.");
          output.push({ id: record.id });
        }
      }
      return output;
    },
    async save(changes, stopWaiting) {
      const previous = uncertain && await reconcile(uncertain);
      if (previous instanceof Set && previous.size) return previous;
      const writes = changes.flatMap(item => {
        const expectedVersion = revisions.get(item.id) ?? 0;
        const discard = item.link === undefined && item.expiresAtMs === undefined && !item.withdrawn;
        if (discard && !expectedVersion) return [];
        const metadata = discard ? {} : encode(item);
        if (previous instanceof Map && previous.has(item.id) &&
            stableStringify(previous.get(item.id)) === stableStringify(metadata)) return [];
        return [{
          kind, id: item.id, expectedVersion, metadata,
          ...(discard && { batchAction: "discard" as const }),
        }];
      });
      if (!writes.length) return;
      let dispatched = false;
      try {
        await storage.commitBatch(writes, {
          beforeDispatch: () => { dispatched = true; }, observeOnly: true, stopWaiting,
        });
        acknowledge(writes);
      } catch (error) {
        if (!dispatched) throw error;
        uncertain = writes;
        const outcome = await reconcile(writes);
        if (outcome instanceof Map) return;
        if (!outcome.size) throw error;
        return outcome;
      }
    },
  };
}
