import { assertStorageSegment, encodeMetadata, type StorageRecord } from "../../host/core/index.js";
import { createPrologueError, mintRef } from "../../kernel/core/index.js";
import type { ScopedStorageReader } from "../../runtime/core/index.js";
import { INPUTS_KIND } from "./input-queue.js";
import { ENTRIES_KIND, readPersisted, SESSION_KIND } from "./records.js";
import { listSessionRunRecords, purgeSessionRunRecords } from "./run-journal.js";
import type { PurgePreview, SessionDeps } from "./session.js";

/** The same original decision can recover or reread this body-free terminal result. */
export interface SessionPurgeReceipt {
  readonly state: "purged";
  readonly preview: PurgePreview;
  readonly version: number;
}

type PurgeRecord = { readonly preview: PurgePreview; readonly phase: "cleaning" | "complete" };
const stale = () => createPrologueError("SESSION_PURGE_PREVIEW_STALE", "This purge decision does not match the Session; obtain a current preview before a new decision.");
const reconcile = () => createPrologueError("STORAGE_RECONCILE_REQUIRED", "The Session has no verifiable purge decision; absence is not proof of completion.");

/** Copy the bounded public decision before the first await. No caller-owned object is retained. */
export function snapshotPurgePreview(input: PurgePreview): PurgePreview {
  if (!input) throw stale();
  const { sessionRef, runs, resources, destroysKey, atVersion } = input;
  const { kind, id, revision } = sessionRef ?? {};
  if (kind !== "session" || revision !== 1 || typeof id !== "string" || typeof destroysKey !== "boolean"
    || ![runs, resources, atVersion].every(value => Number.isSafeInteger(value) && value >= 0)) throw stale();
  const safeId = assertStorageSegment(id, "id");
  return Object.freeze({ sessionRef: mintRef("session", safeId), runs, resources, destroysKey, atVersion });
}

function samePreview(a: PurgePreview, b: PurgePreview): boolean {
  return a.sessionRef.id === b.sessionRef.id && a.sessionRef.kind === b.sessionRef.kind
    && a.sessionRef.revision === b.sessionRef.revision && a.atVersion === b.atVersion
    && a.runs === b.runs && a.resources === b.resources && a.destroysKey === b.destroysKey;
}

export function readPurgeDecision(record: StorageRecord): PurgeRecord {
  const held = record.metadata as { state?: unknown; purge?: PurgeRecord };
  if (held.state !== "purged" || !held.purge || !["cleaning", "complete"].includes(held.purge.phase)) throw reconcile();
  let preview: PurgePreview;
  try { preview = snapshotPurgePreview(held.purge.preview); } catch { throw reconcile(); }
  if (preview.sessionRef.id !== record.id || !preview.destroysKey || preview.atVersion < 1
    || record.version !== preview.atVersion + (held.purge.phase === "cleaning" ? 1 : 2)
    || record.hasSecureBody) throw reconcile();
  return { preview, phase: held.purge.phase };
}

export async function assertSessionPresent(store: ScopedStorageReader, id: string): Promise<StorageRecord> {
  const record = await store.get({ kind: SESSION_KIND, id });
  if (!record || record.tombstoned || readPersisted(record)?.state === "purged") {
    throw createPrologueError("SESSION_NOT_ACTIVE", "A permanently ended Session cannot be read or changed.");
  }
  return record;
}

/** Counts and the root version are one decision; a changed root requires a new preview. */
export async function previewSessionPurge(store: ScopedStorageReader, id: string): Promise<PurgePreview> {
  const before = await assertSessionPresent(store, id);
  const records = await listSessionRunRecords(store, id);
  const resourceIds = new Set<string>();
  let runs = 0;
  for (const record of records) {
    if (record.tombstoned) continue;
    runs++;
    const held = record.metadata as { resources?: unknown };
    if (Array.isArray(held.resources)) {
      for (const item of held.resources) {
        if (typeof item === "string" && item.length > 0) resourceIds.add(item);
      }
    }
  }
  const resources = resourceIds.size;
  const after = await assertSessionPresent(store, id);
  if (before.version !== after.version) throw stale();
  return snapshotPurgePreview({ sessionRef: mintRef("session", id), runs, resources, destroysKey: true, atVersion: after.version });
}

type PurgeDeps = Pick<SessionDeps, "store" | "lifecycle" | "assertMutable" | "purgeOrchestrationRecords" | "onPurge">;

/** Session owns the original decision, irreversible barrier, child cleanup and terminal receipt. */
export async function purgeSession(deps: PurgeDeps, submitted: PurgePreview): Promise<SessionPurgeReceipt> {
  return (await runPurge(deps, submitted, false))!;
}

/**
 * Purge a Session that holds nothing yet, in one step and without an App-held preview. Emptiness is checked
 * inside the Session lane, right before the irreversible barrier: no Run in any state, no pending injection,
 * no App entry and no input record. Anything there, or any write since `preview`, leaves it untouched (`undefined`).
 */
export async function purgeSessionIfEmpty(deps: PurgeDeps, preview: PurgePreview): Promise<SessionPurgeReceipt | undefined> {
  return runPurge(deps, preview, true);
}

async function holdsNothing(store: ScopedStorageReader, record: StorageRecord): Promise<boolean> {
  const held = readPersisted(record);
  if ((held?.runs?.length ?? 0) > 0 || (held?.injected?.length ?? 0) > 0) return false;
  if ((await listSessionRunRecords(store, record.id)).some(one => !one.tombstoned)) return false;
  for (const kind of [ENTRIES_KIND, INPUTS_KIND]) {
    const child = await store.get({ kind, id: record.id });
    if (child && !child.tombstoned) return false;
  }
  return true;
}

async function runPurge(deps: PurgeDeps, submitted: PurgePreview, onlyIfEmpty: boolean): Promise<SessionPurgeReceipt | undefined> {
  const preview = snapshotPurgePreview(submitted), id = preview.sessionRef.id;
  if (!preview.destroysKey || preview.atVersion < 1) throw stale();
  deps.assertMutable?.();
  // A conditional purge starts its lifecycle transition only once it knows it will purge: a Session that turns out
  // to hold something must not invalidate concurrent reads or starts on it.
  let finish = onlyIfEmpty ? undefined : deps.lifecycle.begin(id);
  try {
    return await deps.lifecycle.serialize(id, async () => {
      deps.assertMutable?.();
      let record = await deps.store.get({ kind: SESSION_KIND, id });
      if (!record || record.tombstoned) throw reconcile();
      const purged = readPersisted(record)?.state === "purged";
      if (!purged && onlyIfEmpty && (record.version !== preview.atVersion || !await holdsNothing(deps.store, record))) return undefined;
      finish ??= deps.lifecycle.begin(id);
      if (!purged) {
        if (record.version !== preview.atVersion) throw stale();
        deps.assertMutable?.();
        record = await deps.store.commit({ kind: SESSION_KIND, id, expectedVersion: preview.atVersion,
          metadata: encodeMetadata({ state: "purged", purge: { preview, phase: "cleaning" } }) });
      }
      const decision = readPurgeDecision(record);
      if (!samePreview(preview, decision.preview)) throw stale();
      if (decision.phase === "cleaning") {
        await purgeSessionRunRecords(deps.store, id, () => deps.assertMutable?.());
        for (const kind of [ENTRIES_KIND, INPUTS_KIND]) {
          const child = await deps.store.get({ kind, id });
          if (!child) continue;
          deps.assertMutable?.();
          if (!child.tombstoned) await deps.store.remove({ kind, id, expectedVersion: child.version });
          deps.assertMutable?.();
          await deps.store.purge({ kind, id });
        }
      }
      await deps.purgeOrchestrationRecords?.(preview.sessionRef, () => deps.assertMutable?.());
      deps.assertMutable?.();
      if (decision.phase === "cleaning") {
        record = await deps.store.commit({ kind: SESSION_KIND, id, expectedVersion: record.version,
          metadata: encodeMetadata({ state: "purged", purge: { preview, phase: "complete" } }) });
      }
      deps.onPurge?.(id);
      return Object.freeze({ state: "purged", preview: decision.preview, version: record.version });
    });
  } finally { finish?.(); }
}


/** Ephemeral state stays with its original Session handle; only its child effects share the existing lane. */
export async function purgeEphemeralSession(deps: Pick<SessionDeps, "lifecycle" | "assertMutable" | "purgeOrchestrationRecords" | "onPurge">,
  preview: PurgePreview, version: number, markPurged: () => void, admit?: () => boolean): Promise<boolean> {
  // As above: a conditional purge begins its transition only after its condition holds, inside the lane.
  let finish = admit === undefined ? deps.lifecycle.begin(preview.sessionRef.id) : undefined;
  try {
    if (preview.atVersion !== version || preview.destroysKey) throw stale();
    return await deps.lifecycle.serialize(preview.sessionRef.id, async () => {
      if (admit !== undefined && !admit()) return false;
      finish ??= deps.lifecycle.begin(preview.sessionRef.id);
      deps.assertMutable?.(); markPurged();
      await deps.purgeOrchestrationRecords?.(preview.sessionRef, () => deps.assertMutable?.());
      deps.onPurge?.(preview.sessionRef.id);
      return true;
    });
  } finally { finish?.(); }
}
