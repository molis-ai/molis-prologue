import { createPrologueError, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import type { StorageRecord } from "../../host/core/index.js";
import type { ScopedStorageReader } from "../../runtime/core/index.js";
import { SESSION_KIND, readPersisted } from "./records.js";
import { previewSessionPurge, readPurgeDecision } from "./purge.js";
import type { PurgePreview } from "./session.js";

export interface SessionTermination {
  readonly preview: PurgePreview;
  readonly phase: "cleaning" | "complete";
  readonly version: number;
}
export type SessionInspection =
  | { readonly state: "present"; readonly preview: PurgePreview; readonly sessionState: "active" | "archived" }
  | { readonly state: "purged"; readonly termination: SessionTermination }
  | { readonly state: "absent" };
export interface SessionTerminationPage {
  readonly items: readonly SessionTermination[];
  readonly cursor?: string;
  readonly exhausted: boolean;
}
type Verified<T> = { readonly value: T; readonly verify: () => Promise<void> };
const invalid = () => createPrologueError("STORAGE_RECONCILE_REQUIRED", "The Session has no verifiable canonical state.");
const check = (signal?: AbortSignal) => { if (signal?.aborted) throw createPrologueError("CANCELLED", "Session inspection was cancelled."); };
function state(record: StorageRecord) {
  if (record.tombstoned || !Number.isSafeInteger(record.version) || record.version < 1) throw invalid();
  const held = readPersisted(record);
  if (!held) throw invalid();
  if (held.state === "purged") readPurgeDecision(record);
  return held.state;
}

/** Session owns both terminal decoding and target previews; this reader never opens a Session. */
export function createSessionRecoveryInspection(store: ScopedStorageReader) {
  const observed = new Map<string, number | undefined>();
  const remember = (id: string, version: number | undefined) => {
    if (observed.has(id) && observed.get(id) !== version)
      throw createPrologueError("STORAGE_CONFLICT", "A Session changed during offline inspection.");
    observed.set(id, version);
  };
  const refOf = (input: ExactRef<"session">) => {
    const ref = validateExactRef(input, "session");
    if (ref.revision !== 1) throw invalid();
    return ref;
  };
  const read = async (input: ExactRef<"session">) => {
    const ref = refOf(input), record = await store.get({ kind: SESSION_KIND, id: ref.id });
    if (record !== undefined) state(record);
    remember(ref.id, record?.version);
    return record;
  };
  return {
    async state(ref: ExactRef<"session">) { const record = await read(ref); return record === undefined ? undefined : state(record); },
    async inspect(input: { readonly ref: ExactRef<"session">; readonly signal?: AbortSignal }): Promise<Verified<SessionInspection>> {
      check(input.signal);
      const ref = refOf(input.ref), record = await read(ref);
      check(input.signal);
      const result = (value: SessionInspection): Verified<SessionInspection> => Object.freeze({ value: Object.freeze(value),
        async verify() { check(input.signal); await read(ref); check(input.signal); } });
      if (record === undefined) return result({ state: "absent" });
      const sessionState = state(record);
      if (sessionState === "purged") return result({ state: "purged", termination: Object.freeze({ ...readPurgeDecision(record), version: record.version }) });
      const preview = await previewSessionPurge(store, ref.id);
      await read(ref); check(input.signal);
      return result({ state: "present", preview, sessionState });
    },
    async terminations(input: { readonly limit?: number; readonly cursor?: string; readonly signal?: AbortSignal }): Promise<Verified<SessionTerminationPage>> {
      const limit = input.limit ?? 100;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000)
        throw createPrologueError("STORAGE_KEY_INVALID", "Session inspection requires a page limit from 1 to 1000.");
      const readPage = async () => {
        check(input.signal);
        const page = await store.list({ kind: SESSION_KIND, limit, ...(input.cursor === undefined ? {} : { cursor: input.cursor }) });
        check(input.signal);
        if (page.records.length > limit || page.cursor !== undefined && page.cursor === input.cursor)
          throw createPrologueError("HOST_RESPONSE_INVALID", "Session inspection could not continue its bounded scan.");
        return page;
      };
      /** The page's terminations as `id@version`: the only part of a page this answer depends on. */
      const terminationsOf = (records: readonly StorageRecord[]): string[] =>
        records.filter(record => state(record) === "purged").map(record => `${record.id}@${record.version}`);
      const page = await readPage();
      const items: SessionTermination[] = [];
      for (const record of page.records) {
        if (state(record) !== "purged") continue;
        remember(record.id, record.version);
        items.push(Object.freeze({ ...readPurgeDecision(record), version: record.version }));
      }
      const observed = terminationsOf(page.records).join("\n");
      const value = Object.freeze({ items: Object.freeze(items), exhausted: page.cursor === undefined,
        ...(page.cursor === undefined ? {} : { cursor: page.cursor }) });
      return Object.freeze({ value, async verify() {
        // Reread the page and compare only its terminations: one that changed, or a Session purged meanwhile, is a
        // conflict; other Sessions on the page may be written freely.
        if (terminationsOf((await readPage()).records).join("\n") !== observed)
          throw createPrologueError("STORAGE_CONFLICT", "A Session termination on this page changed during inspection.");
      } });
    },
  };
}
