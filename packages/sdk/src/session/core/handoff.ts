import { createPrologueError, isPrologueError, isWireIdentifier, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { encodeMetadata, isPlainRecord, type StorageCommitInput, type StorageRecord } from "../../host/core/index.js";
import type { ScopedStorageReader } from "../../runtime/core/index.js";
import { EMPTY_INPUT_BOOK, inputBookCommit, readInputBook } from "./input-queue.js";
import { assertSessionPresent } from "./purge.js";
import { readPersisted, secureBodyFor, SESSION_KIND, type Persisted } from "./records.js";
import { openSession, type Session, type SessionDeps } from "./session.js";

export interface UnknownForHandoff {
  readonly run: ExactRef<"run">;
  readonly effect: ExactRef<"effect">;
  /** The exact fingerprint returned by effects.inspectDispatch(effect). May contain tool input. */
  readonly dispatchFingerprint: string;
}

export interface SessionHandoff {
  readonly sessionSuccessor: ExactRef<"session">;
  /** In order from the initial session through this handoff, including both ends. */
  readonly handoffChain: readonly ExactRef<"session">[];
  /** Original references at handoff time. Inspect each effect for the current outcome. */
  readonly checkFirst: readonly UnknownForHandoff[];
  readonly replayed: boolean;
}

const broken = () => createPrologueError("STORAGE_RECONCILE_REQUIRED", "This handoff has incomplete or inconsistent Session records.");

/** Snapshot before yielding. Store only the three fields, never caller-owned objects. */
export function snapshotCheckFirst(value: unknown, refuse: () => never): readonly UnknownForHandoff[] {
  if (!Array.isArray(value)) return refuse();
  const seen = new Set<string>();
  const items: UnknownForHandoff[] = [];
  for (const item of value) {
    if (!isPlainRecord(item)) return refuse();
    const { run, effect, dispatchFingerprint } = item;
    if (!isPlainRecord(run) || run.kind !== "run" || run.revision !== 1 || !isWireIdentifier(run.id) ||
        !isPlainRecord(effect) || effect.kind !== "effect" || effect.revision !== 1 || !isWireIdentifier(effect.id) ||
        typeof dispatchFingerprint !== "string" || seen.has(effect.id)) return refuse();
    seen.add(effect.id);
    items.push(Object.freeze({ run: Object.freeze(mintRef("run", run.id)), effect: Object.freeze(mintRef("effect", effect.id)), dispatchFingerprint }));
  }
  return Object.freeze(items);
}

async function readCheckFirst(store: ScopedStorageReader, id: string) {
  const bytes = await store.readSecure({ kind: SESSION_KIND, id });
  try {
    const body: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!isPlainRecord(body) || body.sessionId !== id) throw broken();
    const items = snapshotCheckFirst(body.checkFirst, () => { throw broken(); });
    if (!items.length) throw broken();
    return items;
  } catch { throw broken(); }
  finally { bytes.fill(0); }
}

/** Rebuild only the write holds that can still matter, without scanning unrelated Sessions. */
export async function restoreWriteHandoffs(store: ScopedStorageReader, owners: Set<string>,
  link: (from: string, to: string | undefined) => void) {
  for (const id of owners) {
    let successor: string;
    try {
      const row = await store.get({ kind: SESSION_KIND, id });
      if (!row || row.tombstoned) continue;
      const next = readPersisted(row)?.sessionSuccessor;
      if (!next?.hasCheckFirst) continue;
      if (readPersisted(await assertSessionPresent(store, next.id))?.handoffPredecessor !== id) throw broken();
      successor = next.id;
    } catch {
      link(id, undefined);
      continue;
    }
    link(id, successor);
    owners.add(successor);
  }
}

async function* predecessors(store: ScopedStorageReader, id: string, source: Persisted) {
  const seen = new Set([id]);
  let next = id;
  for (let current = source; current.handoffPredecessor !== undefined;) {
    const previous = current.handoffPredecessor;
    if (seen.has(previous)) throw broken();
    seen.add(previous);
    current = readPersisted(await assertSessionPresent(store, previous))!;
    if (current.sessionSuccessor?.id !== next) throw broken();
    yield mintRef("session", previous);
    next = previous;
  }
}

/** One sequential reader per restored child. Only walk back when a Run is missing locally. */
export async function handoffRunReader(deps: SessionDeps, current: Session) {
  const owners = new Map((await current.terminalRuns()).map(run => [run.id, current]));
  const sessions = [current];
  async function* earlier() {
    const source = readPersisted(await assertSessionPresent(deps.store, current.ref.id))!;
    for await (const ref of predecessors(deps.store, current.ref.id, source)) {
      const archived = await openSession(deps, ref);
      if (!archived) throw broken();
      yield archived;
    }
  }
  const history = earlier();
  return async (run: ExactRef<"run">) => {
    while (!owners.has(run.id)) {
      const next = await history.next();
      if (next.done) break;
      sessions.push(next.value);
      for (const ref of await next.value.terminalRuns()) owners.set(ref.id, next.value);
    }
    const owner = owners.get(run.id);
    if (owner) return { session: owner.ref, events: await owner.replay(run) };
    // Interrupted attempts have no terminal entry. Preserve any committed user input.
    for (const session of sessions) {
      try {
        return { session: session.ref, events: await session.readRunProgress(run) };
      } catch (error) {
        if (!isPrologueError(error) || error.code !== "RUN_NOT_REPLAYABLE") throw error;
      }
    }
    throw broken();
  };
}

/** The Session owner holds the input lane until the single durable commit has finished. */
export function transferSessionState(
  deps: SessionDeps,
  from: ExactRef<"session">,
  request: string,
  checkFirst: readonly UnknownForHandoff[],
  transfer: (successor: ExactRef<"session">, commit: (
    additions: readonly StorageCommitInput[], current: () => void, afterAuthorization?: () => Promise<void>,
  ) => Promise<readonly StorageRecord[]>) => Promise<void>,
): Promise<SessionHandoff> {
  const { store, lifecycle } = deps;
  const id = from.id;
  let started: string | undefined;
  return lifecycle.serialize(id, async () => {
    deps.assertMutable?.();
    const record = await assertSessionPresent(store, id);
    const source = readPersisted(record)!;
    const chain = [mintRef("session", id)];
    for await (const previous of predecessors(store, id, source)) chain.push(previous);
    chain.reverse();
    if (source.sessionSuccessor) {
      if (source.sessionSuccessor.request !== request) {
        throw createPrologueError("RUNTIME_IDEMPOTENCY_CONFLICT", "This Session has already been handed off by another request.");
      }
      const next = source.sessionSuccessor.id;
      if (readPersisted(await assertSessionPresent(store, next))?.handoffPredecessor !== id) throw broken();
      const original = source.sessionSuccessor.hasCheckFirst ? await readCheckFirst(store, id) : Object.freeze([]);
      if (checkFirst.length) {
        const listed = new Map(checkFirst.map(item => [item.effect.id, item]));
        if (listed.size !== original.length || original.some(item => {
          const supplied = listed.get(item.effect.id);
          return supplied?.run.id !== item.run.id || supplied.dispatchFingerprint !== item.dispatchFingerprint;
        })) throw createPrologueError("RUNTIME_IDEMPOTENCY_CONFLICT", "This Session was handed off with a different set of unknown writes.");
      }
      lifecycle.markHandoff(id);
      const sessionSuccessor = mintRef("session", next);
      return Object.freeze({ sessionSuccessor, handoffChain: Object.freeze([...chain, sessionSuccessor]), checkFirst: original, replayed: true });
    }
    if (source.state !== "active") throw createPrologueError("SESSION_NOT_ACTIVE", "Only an active, persisted Session can be handed off.");
    const finish = lifecycle.begin(id);
    try {
      const book = await readInputBook(store, id);
      if (book.incomplete) throw broken();
      const sessionSuccessor = mintRef("session", deps.newId());
      const next = sessionSuccessor.id;
      const objective = source.objective;
      const carriedObjective = objective && (objective.state === "open" || objective.state === "stalled")
        ? (({ changedAt: _predecessorVersion, ...rest }) => rest)(objective)
        : undefined;
      // Move only accepted, unread input. The original envelope and acknowledgment remain with their recipient.
      const injected = source.injected?.filter(one => deps.canCarryInjection?.(next, one.envelope) !== false);
      const successor: Persisted = {
        state: "active", handoffPredecessor: id,
        ...(injected?.length && { injected, injectionReceipts: injected.map(one => ({ envelope: one.envelope, beforeRun: 1 })) }),
        ...(source.pack && { pack: source.pack }),
        ...(source.meta?.privacy !== undefined && { meta: { privacy: source.meta.privacy } }),
        ...(carriedObjective && { objective: carriedObjective }),
      };
      const writes: StorageCommitInput[] = [
        { kind: SESSION_KIND, id, expectedVersion: record.version, secureBody: secureBodyFor(id, checkFirst),
          metadata: encodeMetadata({ ...source, ...(source.injected && { injected: [] }), state: "archived",
            sessionSuccessor: { id: next, request, ...(checkFirst.length && { hasCheckFirst: true }) } } satisfies Persisted) },
        { kind: SESSION_KIND, id: next, expectedVersion: 0, secureBody: secureBodyFor(next), metadata: encodeMetadata(successor) },
      ];
      const queued = book.records.filter(one => one.state === "queued");
      // Even the first input can race this handoff in another Runtime.
      writes.push(...inputBookCommit(id, book, { carry: book.carry, records: book.records.filter(one => one.state !== "queued") }).writes);
      if (queued.length || book.carry !== EMPTY_INPUT_BOOK.carry) {
        writes.push(...inputBookCommit(next, EMPTY_INPUT_BOOK, { carry: book.carry, records: queued }).writes);
      }
      let lost: { error: unknown } | undefined;
      await transfer(sessionSuccessor, async (additions, beforeDispatch, afterAuthorization) => {
        try {
          return (await store.commitBatch([...writes, ...additions], { beforeDispatch, ...(afterAuthorization && { afterAuthorization }) })).slice(writes.length);
        } catch (error) {
          // A Host may have committed the whole batch before the reply was lost.
          // Rebuild local projections from the committed rows, never issue a second write.
          const actual = readPersisted(await store.get({ kind: SESSION_KIND, id }))?.sessionSuccessor;
          if (actual?.id !== next || actual.request !== request) {
            if (checkFirst.length && isPrologueError(error) && error.code === "STORAGE_CONFLICT") {
              throw createPrologueError("SESSION_HANDOFF_BUSY", "The Session or an acknowledged write changed during handoff.");
            }
            throw error;
          }
          lost = { error };
          return Promise.all(additions.map(async ({ kind, id }) => {
            const row = await store.get({ kind, id });
            if (!row || row.tombstoned) throw broken();
            return row;
          }));
        }
      });
      lifecycle.markHandoff(id);
      started = next;
      if (lost) throw lost.error;
      return Object.freeze({ sessionSuccessor, handoffChain: Object.freeze([...chain, sessionSuccessor]), checkFirst, replayed: false });
    } finally { finish(); }
  }).finally(async () => {
    if (started === undefined) return;
    await deps.onSessionTransition?.(id, "session-end");
    await deps.onSessionTransition?.(started, "session-start");
  });
}
