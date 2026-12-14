import { type PrologueHost } from "../../host/core/index.js";
import { createPrologueError } from "../../kernel/core/index.js";
import { type ScopedStorage } from "../../runtime/core/index.js";
import {
  snapshotEntry,
  nextEntrySeq,
  retainEntries,
  type EntryLimits,
  type SessionEntry,
  type SessionEntryInput,
} from "./entries.js";
import {
  applyMetadataPatch,
  EMPTY_METADATA,
  type SessionMetadata,
  type SessionMetadataPatch,
} from "./metadata.js";
import {
  readEntries,
  readPersisted,
  SESSION_KIND,
  writeEntries,
  type Persisted
} from "./records.js";
import type { Session, SessionCommands } from './session.js';

export function adoptedEntries(
  existing: readonly SessionEntry[], entries: readonly SessionEntry[],
  limits: EntryLimits, knowsRun: (id: string) => boolean,
): readonly SessionEntry[] {
  const adopted = [...existing];
  for (const one of entries) {
    const entry = snapshotEntry(one, limits);
    if (one.about !== undefined && !knowsRun(one.about.run.id)) {
      throw createPrologueError(
        "SESSION_ENTRY_INVALID",
        "That entry points at a run this session does not have; nothing was adopted.",
      );
    }
    adopted.push(Object.freeze({ ...entry, atMs: one.atMs, seq: nextEntrySeq(adopted) }));
  }
  return retainEntries(adopted, limits);
}

export function metadataFrom(held: Persisted["meta"]): SessionMetadata {
  if (held === undefined) {
    return EMPTY_METADATA;
  }
  return Object.freeze({
    tags: Object.freeze([...(held.tags ?? [])]),
    favorite: held.favorite ?? false,
    title: held.title,
    privacy: held.privacy ?? false,
  });
}

/** App-owned annotations and labels; Session owns the record commit lane. */
export class SessionAnnotations {
  private readonly ephemeralEntries: SessionEntry[] = [];
  private meta: SessionMetadata;
  constructor(
    private readonly seed: { id: string; ephemeral: boolean; meta: SessionMetadata },
    private readonly deps: { store: ScopedStorage; host: Pick<PrologueHost, 'readClock'>; entryLimits: EntryLimits; assertMutable?: () => void },
    private readonly assertNotPurged: (what: string) => void,
    private readonly knowsRun: (id: string) => boolean,
    private readonly commitPersisted: (patch: Partial<Persisted>) => Promise<void>,
  ) { this.meta = seed.meta; }
  get privacy(): boolean { return this.meta.privacy; }
  syncMeta(next: SessionMetadata): void { this.meta = next; }
  clear(): void { this.ephemeralEntries.length = 0; }
  /** Ephemeral Sessions only; persisted entries are checked on their record. */
  get isEmpty(): boolean { return this.ephemeralEntries.length === 0; }
  entries: Session["entries"] = async (query) => {
    this.assertNotPurged("read");
    const held = this.seed.ephemeral ? this.ephemeralEntries : (await readEntries(this.deps.store, this.seed.id)).entries;
    return Object.freeze(
      held
        .filter(
          (one) =>
            (query?.key === undefined || one.key === query.key) &&
            (query?.run === undefined || one.about?.run.id === query.run.id),
        )
        .map((one) => Object.freeze({ ...one })),
    );
  };

  appendEntry: Session["appendEntry"] = async (input: SessionEntryInput) => {
    this.assertNotPurged("annotated");
    const current = this.seed.ephemeral
      ? { entries: this.ephemeralEntries, version: undefined }
      : await readEntries(this.deps.store, this.seed.id);
    const { data } = input;
    if (input.about !== undefined && !this.knowsRun(input.about.run.id)) {
      throw createPrologueError(
        "SESSION_ENTRY_INVALID",
        "That entry points at a run this session does not have; nothing was recorded.",
      );
    }
    // **时刻由 Host 的钟说了算**，和账上别的时刻同一口钟。
    const atMs = (await this.deps.host.readClock()).wallTimeMs;
    this.deps.assertMutable?.();
    const entry: SessionEntry = Object.freeze({
      seq: nextEntrySeq(current.entries),
      atMs,
      key: input.key,
      data,
      ...(input.about === undefined ? {} : { about: input.about }),
    });
    // 满了先进先出：丢最老的，不拒新的。
    const next = retainEntries([...current.entries, entry], this.deps.entryLimits);
    if (this.seed.ephemeral) {
      this.ephemeralEntries.length = 0;
      for (const entry of next) this.ephemeralEntries.push(entry);
    } else {
      await writeEntries(this.deps.store, this.seed.id, next, current.version);
    }
    return entry;
  };

  adoptEntries: SessionCommands["adoptEntries"] = async (entries: readonly SessionEntry[]) => {
    this.assertNotPurged("annotated");
    if (entries.length === 0) return;
    const current = this.seed.ephemeral
      ? { entries: this.ephemeralEntries, version: undefined }
      : await readEntries(this.deps.store, this.seed.id);
    const next = adoptedEntries(current.entries, entries, this.deps.entryLimits, this.knowsRun);
    this.deps.assertMutable?.();
    if (this.seed.ephemeral) {
      this.ephemeralEntries.length = 0;
      for (const entry of next) this.ephemeralEntries.push(entry);
    } else {
      await writeEntries(this.deps.store, this.seed.id, next, current.version);
    }
  };

  metadata: Session["metadata"] = async () => {
    if (this.seed.ephemeral) {
      return this.meta;
    }
    // 落盘的那种**从盘上读**，不吃闭包里的旧值——别的实例改过的，
    // 这里要看得见。
    const record = await this.deps.store.get({ kind: SESSION_KIND, id: this.seed.id });
    const held = readPersisted(record);
    this.meta = metadataFrom(held?.meta);
    return this.meta;
  };

  updateMetadata: Session["updateMetadata"] = async (patch: SessionMetadataPatch) => {
    // 已清除的会话没有元数据可改——记录本身已经作废了。
    this.assertNotPurged("relabelled");
    const next = applyMetadataPatch(await this.metadata(), patch);
    this.deps.assertMutable?.();
    if (!this.seed.ephemeral) {
      await this.commitPersisted({
        meta: {
          tags: [...next.tags],
          favorite: next.favorite,
          ...(next.title === undefined ? {} : { title: next.title }),
          privacy: next.privacy,
        },
      });
    }
    this.meta = next;
    return next;
  };

}
