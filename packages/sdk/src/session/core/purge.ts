import { CHECKPOINT_KIND } from "./checkpoint.js";
import { assertStorageSegment, encodeMetadata, listAllOfKind, type StorageRecord } from "../../host/core/index.js";
import { createPrologueError, isPrologueError, mintRef, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import type { ScopedStorageReader } from "../../runtime/core/index.js";
import { INPUTS_KIND, inputRowsKind } from "./input-queue.js";
import { ENTRIES_KIND, readPersisted, SESSION_KIND } from "./records.js";
import { listSessionRunRecords, purgeSessionRunRecords, readPersistedRun, scanSessionRuns, type SessionRunScan } from "./run-journal.js";
import type { PurgePreview, SessionDeps } from "./session.js";

/** The same original decision can recover or reread this body-free terminal result. */
export interface SessionPurgeReceipt {
  readonly state: "purged";
  readonly preview: PurgePreview;
  readonly version: number;
}

type PurgeRecord = { readonly preview: PurgePreview; readonly chainRoot?: string; readonly phase: "cleaning" | "complete" };
const stale = () => createPrologueError("SESSION_PURGE_PREVIEW_STALE", "This purge decision does not match the Session; obtain a current preview before a new decision.");
const reconcile = () => createPrologueError("STORAGE_RECONCILE_REQUIRED", "The Session has no verifiable purge decision; absence is not proof of completion.");

/** Copy the bounded public decision before the first await. No caller-owned object is retained. */
function snapshotSingle(input: PurgePreview): PurgePreview {
  if (!input) throw stale();
  const { sessionRef, runs, resources, destroysKey, atVersion } = input;
  const { kind, id, revision } = sessionRef ?? {};
  if (kind !== "session" || revision !== 1 || typeof id !== "string" || typeof destroysKey !== "boolean"
    || ![runs, resources, atVersion].every(value => Number.isSafeInteger(value) && value >= 0)) throw stale();
  const safeId = assertStorageSegment(id, "id");
  return Object.freeze({ sessionRef: mintRef("session", safeId), runs, resources, destroysKey, atVersion });
}

export function snapshotPurgePreview(input: PurgePreview): PurgePreview {
  const own = snapshotSingle(input);
  if (input.handoffChain === undefined && input.relatedBoards === undefined) return own;
  if (!Array.isArray(input.handoffChain) || input.handoffChain.length < 2 || !Array.isArray(input.relatedBoards)) throw stale();
  const ids = new Set<string>();
  const handoffChain = input.handoffChain.map(one => {
    if (!one || !Number.isSafeInteger(one.inputsVersion) || one.inputsVersion < 0 ||
        !Number.isSafeInteger(one.entriesVersion) || one.entriesVersion < 0) throw stale();
    const { sessionRef, runs, resources, atVersion } = snapshotSingle({ ...one, destroysKey: true });
    if (ids.has(sessionRef.id) || !atVersion) throw stale();
    ids.add(sessionRef.id);
    return Object.freeze({ sessionRef, runs, resources, atVersion, inputsVersion: one.inputsVersion as number, entriesVersion: one.entriesVersion as number });
  });
  const self = handoffChain.find(one => one.sessionRef.id === own.sessionRef.id);
  if (!self || self.atVersion !== own.atVersion || !own.destroysKey ||
      handoffChain.reduce((n, one) => n + one.runs, 0) !== own.runs ||
      handoffChain.reduce((n, one) => n + one.resources, 0) !== own.resources) throw stale();
  const relatedBoards = input.relatedBoards.map(entry => {
    if (entry?.ref?.kind !== "task-board" || entry.ref.revision !== 1 ||
        !Number.isSafeInteger(entry.version) || entry.version < 0) throw stale();
    return Object.freeze({ ref: mintRef("task-board", assertStorageSegment(entry.ref.id, "id")), version: entry.version as number });
  });
  return Object.freeze({ ...own, handoffChain: Object.freeze(handoffChain), relatedBoards: Object.freeze(relatedBoards) });
}

function sameBoards(a: PurgePreview["relatedBoards"], b: PurgePreview["relatedBoards"]) {
  return a?.length === b?.length && (a ?? []).every((item, i) =>
    item.ref.id === b![i]!.ref.id && item.version === b![i]!.version);
}

function samePreview(a: PurgePreview, b: PurgePreview): boolean {
  return a.sessionRef.id === b.sessionRef.id && a.sessionRef.kind === b.sessionRef.kind
    && a.sessionRef.revision === b.sessionRef.revision && a.atVersion === b.atVersion
    && a.runs === b.runs && a.resources === b.resources && a.destroysKey === b.destroysKey
    && a.handoffChain?.length === b.handoffChain?.length && sameBoards(a.relatedBoards, b.relatedBoards)
    && (a.handoffChain ?? []).every((item, index) => {
      const other = b.handoffChain![index]!;
      return item.sessionRef.id === other.sessionRef.id && item.atVersion === other.atVersion &&
        item.inputsVersion === other.inputsVersion && item.entriesVersion === other.entriesVersion && item.runs === other.runs && item.resources === other.resources;
    });
}

export function readPurgeDecision(record: StorageRecord): PurgeRecord {
  const held = record.metadata as { state?: unknown; purge?: PurgeRecord };
  if (held.state !== "purged" || !held.purge || !["cleaning", "complete"].includes(held.purge.phase)) throw reconcile();
  let preview: PurgePreview;
  try { preview = snapshotPurgePreview(held.purge.preview); } catch { throw reconcile(); }
  if (preview.sessionRef.id !== record.id || !preview.destroysKey || preview.atVersion < 1
    || record.version !== preview.atVersion + (held.purge.phase === "cleaning" ? 1 : 2)
    || record.hasSecureBody) throw reconcile();
  const { chainRoot } = held.purge;
  if (chainRoot !== undefined && (typeof chainRoot !== "string" || !chainRoot)) throw reconcile();
  return { preview, phase: held.purge.phase, ...(chainRoot && { chainRoot }) };
}

export async function assertSessionPresent(store: ScopedStorageReader, id: string): Promise<StorageRecord> {
  const record = await store.get({ kind: SESSION_KIND, id });
  if (!record || record.tombstoned || readPersisted(record)?.state === "purged") {
    throw createPrologueError("SESSION_NOT_ACTIVE", "A permanently ended Session cannot be read or changed.");
  }
  return record;
}

type ReviewsOf = SessionDeps["reviewResourcesOf"];

/** 一条 Run 记录里记着的跑和资源；元数据读不出的不算（它引用了什么也说不清）。 */
function runResources(records: readonly StorageRecord[], includeTombstoned: boolean): Map<string, readonly string[]> {
  const out = new Map<string, readonly string[]>();
  for (const record of records) {
    if (record.tombstoned && !includeTombstoned) continue;
    const held = readPersistedRun(record.metadata);
    if (held !== undefined) out.set(held.runId, held.resources ?? []);
  }
  return out;
}

/**
 * 预览数的是这条会话**握着**的资源（和清除时看的是同一批 Run 记录）：它 Run 记录里的回执与卸出的工具结果，加上它名下的审阅（效果链上 `origin.session`
 * 是它、或 `origin.run` 是它的某一跑）。分叉出去还没清的子会话也握着的那几份照样数在里面——真清的时候它们留到最后一个
 * 握着的会话清掉才撤（见 `revocable`）。
 */
export function heldResourceCount(session: string, runs: ReadonlyMap<string, readonly string[]>, reviewsOf?: ReviewsOf): number {
  const ids = new Set<string>();
  for (const resources of runs.values()) for (const id of resources) ids.add(id);
  for (const review of reviewsOf?.({ session, runs: new Set(runs.keys()) }) ?? []) ids.add(review.id);
  return ids.size;
}

/**
 * 清这条会话时真正撤掉的：它握着的里头，没被别的会话的同一跑握着的那些。分叉让子会话接过父会话的跑（编号不变、事件
 * 照抄），所以共用只发生在跑这一级：那一跑上的回执、工具结果和审阅一起留下。
 */
export function revocable(session: string, runs: ReadonlyMap<string, readonly string[]>, sharedRun: (run: string) => boolean,
  reviewsOf?: ReviewsOf): readonly string[] {
  const revoke = new Set<string>(), kept = new Set<string>();
  for (const [run, resources] of runs) for (const id of resources) (sharedRun(run) ? kept : revoke).add(id);
  for (const review of reviewsOf?.({ session, runs: new Set(runs.keys()) }) ?? []) {
    (review.run !== undefined && sharedRun(review.run) ? kept : revoke).add(review.id);
  }
  return [...revoke].filter(id => !kept.has(id));
}

/** Counts and the root version are one decision; a changed root requires a new preview. */
type HandoffPurge = SessionDeps["handoffPurge"];
export async function previewSessionPurge(store: ScopedStorageReader, id: string, reviewsOf?: ReviewsOf, related?: HandoffPurge): Promise<PurgePreview> {
  return (await previewSessionPurges(store, [id], reviewsOf, related))[0]!;
}

function counts(id: string, scan: SessionRunScan, reviewsOf?: ReviewsOf) {
  const records = scan.records.get(id) ?? [];
  return { runs: records.filter(one => !one.tombstoned).length,
    resources: heldResourceCount(id, runResources(records, true), reviewsOf) };
}

/** Read each member at most once per pass. Shared run history is still scanned just once. */
export async function previewSessionPurges(store: ScopedStorageReader, ids: readonly string[], reviewsOf?: ReviewsOf, related?: HandoffPurge): Promise<readonly PurgePreview[]> {
  const before = new Map<string, StorageRecord>();
  const read = async (id: string) => {
    const record = before.get(id) ?? await assertSessionPresent(store, id);
    before.set(id, record);
    return readPersisted(record)!;
  };
  const chains = new Map<string, string[]>();
  for (const id of ids) {
    if (chains.has(id)) continue;
    const source = await read(id);
    if (!source.handoffPredecessor && !source.sessionSuccessor) continue;
    const members = [id], seen = new Set(members);
    let left = source, right = source;
    while (left.handoffPredecessor) {
      const previous = left.handoffPredecessor;
      if (seen.has(previous)) throw reconcile();
      left = await read(previous);
      if (left.sessionSuccessor?.id !== members.at(-1)) throw reconcile();
      seen.add(previous); members.push(previous);
    }
    members.reverse();
    while (right.sessionSuccessor) {
      const next = right.sessionSuccessor.id;
      if (seen.has(next)) throw reconcile();
      right = await read(next);
      if (right.handoffPredecessor !== members.at(-1)) throw reconcile();
      seen.add(next); members.push(next);
    }
    for (const member of members) chains.set(member, members);
  }
  const scan = await scanSessionRuns(store, new Set(before.keys()));
  const previews = new Map<string, PurgePreview>();
  for (const id of before.keys()) {
    const after = await assertSessionPresent(store, id);
    if (before.get(id)!.version !== after.version) throw stale();
    previews.set(id, snapshotSingle({ sessionRef: mintRef("session", id), ...counts(id, scan, reviewsOf),
      destroysKey: true, atVersion: after.version }));
  }
  for (const members of new Set(chains.values())) {
    const handoffChain = await Promise.all(members.map(async id => {
      const { sessionRef, atVersion, runs, resources } = previews.get(id)!;
      const inputsVersion = (await store.get({ kind: INPUTS_KIND, id }))?.version ?? 0;
      const entriesVersion = (await store.get({ kind: ENTRIES_KIND, id }))?.version ?? 0;
      return Object.freeze({ sessionRef, atVersion, runs, resources, inputsVersion, entriesVersion });
    }));
    const root = snapshotPurgePreview({ ...previews.get(members[0]!)!, handoffChain,
      runs: handoffChain.reduce((n, p) => n + p.runs, 0), resources: handoffChain.reduce((n, p) => n + p.resources, 0),
      relatedBoards: related?.boards(new Set(members)) ?? [] });
    for (const member of handoffChain) {
      previews.set(member.sessionRef.id, Object.freeze({ ...root, sessionRef: member.sessionRef, atVersion: member.atVersion }));
    }
  }
  return ids.map(id => previews.get(id)!);
}

type PurgeDeps = Pick<SessionDeps, "onSessionTransition" | "store" | "handoffPurge" | "lifecycle" | "assertMutable" | "purgeOrchestrationRecords" | "onPurge"
  | "reviewResourcesOf" | "purgeResources">;

/** A direct retry can name any member. Only the root holds the full accepted handoff decision. */
async function directDecision(deps: PurgeDeps, ref: ExactRef<"session">): Promise<PurgePreview> {
  const { id, revision } = validateExactRef(ref, "session");
  if (revision !== 1) throw stale();
  try {
    return await previewSessionPurge(deps.store, id, deps.reviewResourcesOf, deps.handoffPurge);
  } catch (error) {
    if (!isPrologueError(error) || error.code !== "SESSION_NOT_ACTIVE") throw error;
  }
  const accepted = async (member: string) => {
    const record = await deps.store.get({ kind: SESSION_KIND, id: member });
    if (!record || record.tombstoned) throw reconcile();
    return readPurgeDecision(record);
  };
  const own = await accepted(id);
  if (!own.chainRoot) return own.preview;
  const root = own.chainRoot === id ? own : await accepted(own.chainRoot);
  const chain = root.preview.handoffChain;
  if (!chain || chain[0]?.sessionRef.id !== own.chainRoot || root.chainRoot !== own.chainRoot ||
      !chain.some(member => member.sessionRef.id === id)) throw reconcile();
  return snapshotPurgePreview({ ...root.preview, sessionRef: own.preview.sessionRef, atVersion: own.preview.atVersion });
}

/** Session owns the original decision, irreversible barrier, child cleanup and terminal receipt. */
export async function purgeSession(deps: PurgeDeps, submitted: PurgePreview | ExactRef<"session">): Promise<SessionPurgeReceipt> {
  const preview = submitted && "kind" in submitted && !("sessionRef" in submitted)
    ? await directDecision(deps, submitted) : submitted as PurgePreview;
  return (await runPurge(deps, [preview], false))![0]!;
}

/**
 * 一批会话一次清：各自的决定照单条那样核、各自的屏障照样落，但 Run 记录和过程块只扫一遍，「哪一跑还被谁握着」也是
 * 这一遍里得出的。同一批里的会话屏障都先落了，彼此不算握着，父子会话一起清时共用的那几份由先清的那条撤掉。编号重复的整批按过期拒。
 */
export async function purgeSessions(deps: PurgeDeps, submitted: readonly PurgePreview[]): Promise<readonly SessionPurgeReceipt[]> {
  return (await runPurge(deps, submitted, false))!;
}

/**
 * Purge a Session that holds nothing yet, in one step and without an App-held preview. Emptiness is checked
 * inside the Session lane, right before the irreversible barrier: no Run in any state, no pending injection,
 * no App entry and no input record. Anything there, or any write since `preview`, leaves it untouched (`undefined`).
 */
export async function purgeSessionIfEmpty(deps: PurgeDeps, preview: PurgePreview): Promise<SessionPurgeReceipt | undefined> {
  return (await runPurge(deps, [preview], true))?.[0];
}

async function holdsNothing(store: ScopedStorageReader, record: StorageRecord): Promise<boolean> {
  const held = readPersisted(record);
  if ((held?.runs?.length ?? 0) > 0 || (held?.injected?.length ?? 0) > 0) return false;
  if ((await store.list({ kind: inputRowsKind(record.id), limit: 1 })).records.length) return false;
  if ((await listSessionRunRecords(store, record.id)).some(one => !one.tombstoned)) return false;
  for (const kind of [ENTRIES_KIND, INPUTS_KIND, CHECKPOINT_KIND]) {
    const child = await store.get({ kind, id: record.id });
    if (child && !child.tombstoned) return false;
  }
  return true;
}

/** 依次进每条会话的写链（按编号排好，两批同时清不会互相等死），在最里面干活。 */
function inLanes<T>(lifecycle: PurgeDeps["lifecycle"], ids: readonly string[], work: () => Promise<T>): Promise<T> {
  const [first, ...rest] = ids;
  return first === undefined ? work() : lifecycle.serialize(first, () => inLanes(lifecycle, rest, work));
}

async function runPurge(deps: PurgeDeps, submitted: readonly PurgePreview[], onlyIfEmpty: boolean): Promise<readonly SessionPurgeReceipt[] | undefined> {
  const requested = submitted.map(snapshotPurgePreview);
  if (new Set(requested.map(one => one.sessionRef.id)).size !== requested.length ||
      requested.some(one => !one.destroysKey || one.atVersion < 1)) throw stale();
  const byId = new Map<string, PurgePreview>();
  const links = new Map<string, { chainRoot: string; previous?: string | undefined; next?: string | undefined; inputsVersion: number; entriesVersion: number }>();
  const add = (one: PurgePreview) => {
    const known = byId.get(one.sessionRef.id);
    if (known && !samePreview(known, one)) throw stale();
    byId.set(one.sessionRef.id, one);
  };
  for (const request of requested) {
    const chain = request.handoffChain;
    if (!chain) { add(request); continue; }
    if (onlyIfEmpty) return undefined;
    for (const [index, item] of chain.entries()) {
      const { sessionRef, atVersion, inputsVersion } = item;
      const chainRoot = chain[0]!.sessionRef.id;
      const existing = links.get(sessionRef.id);
      if (existing && existing.chainRoot !== chainRoot) throw stale();
      links.set(sessionRef.id, { chainRoot, previous: chain[index - 1]?.sessionRef.id, next: chain[index + 1]?.sessionRef.id, inputsVersion, entriesVersion: item.entriesVersion });
      // Only the first receipt carries the whole decision. The rest stay constant-size.
      add(index === 0 ? Object.freeze({ ...request, sessionRef, atVersion }) : snapshotSingle({ ...item, destroysKey: true }));
    }
  }
  const previews = [...byId.values()], ids = [...byId.keys()];
  deps.assertMutable?.();
  // A conditional purge starts its lifecycle transition only once it knows it will purge: a Session that turns out
  // to hold something must not invalidate concurrent reads or starts on it.
  const ended: string[] = [];
  // A purge decision can outlive both the Host response and any later cleanup failure.
  const recordDecision = async <T>(prior: readonly StorageRecord[], commit: () => Promise<T>): Promise<T> => {
    const active = prior.filter(row => readPersisted(row)?.state === "active");
    try {
      const receipt = await commit();
      for (const { id } of active) ended.push(id);
      return receipt;
    } catch (error) {
      if (!(isPrologueError(error) && error.code === "STORAGE_CONFLICT")) {
        for (const { id } of active) {
          const saved = await deps.store.get({ kind: SESSION_KIND, id }).then(row => {
            if (!row || row.tombstoned) return false;
            const decision = readPurgeDecision(row);
            return decision.chainRoot === links.get(id)?.chainRoot && samePreview(decision.preview, byId.get(id)!);
          }).catch(() => false);
          if (saved) ended.push(id);
        }
      }
      throw error;
    }
  };
  const finishes = onlyIfEmpty ? [] : ids.map(id => deps.lifecycle.begin(id));
  try {
    return await inLanes(deps.lifecycle, [...ids].sort(), async () => {
      deps.assertMutable?.();
      // 先把每一条都核完，再落第一道屏障：一条过期，整批什么都不动。
      const records: StorageRecord[] = [];
      for (const preview of previews) {
        const record = await deps.store.get({ kind: SESSION_KIND, id: preview.sessionRef.id });
        if (!record || record.tombstoned) throw reconcile();
        const held = readPersisted(record)!;
        const link = links.get(record.id);
        if (held.state === "purged") {
          const stored = readPurgeDecision(record);
          if (stored.chainRoot !== link?.chainRoot || !samePreview(preview, stored.preview)) throw stale();
        } else if (onlyIfEmpty && (record.version !== preview.atVersion || !await holdsNothing(deps.store, record))) {
          return undefined;
        } else {
          if (record.version !== preview.atVersion || held.handoffPredecessor !== link?.previous || held.sessionSuccessor?.id !== link?.next) throw stale();
          if (link && (((await deps.store.get({ kind: INPUTS_KIND, id: record.id }))?.version ?? 0) !== link.inputsVersion ||
              ((await deps.store.get({ kind: ENTRIES_KIND, id: record.id }))?.version ?? 0) !== link.entriesVersion)) throw stale();
        }
        records.push(record);
      }
      if (onlyIfEmpty) finishes.push(deps.lifecycle.begin(ids[0]!));
      // A plausible count supplied by the caller is not the scope of the decision.
      // Reuse this scan during cleanup. Already committed decisions can be half
      // cleaned and must be matched against their stored receipt, never recounted.
      const fresh = new Set(records.filter(row => readPersisted(row)?.state !== "purged").map(row => row.id));
      const verified = fresh.size ? await scanSessionRuns(deps.store, new Set(ids)) : undefined;
      const groups = previews.filter(one => one.handoffChain && fresh.has(one.sessionRef.id));
      if (verified) for (const preview of previews) {
        if (!fresh.has(preview.sessionRef.id)) continue;
        const expected = preview.handoffChain?.[0] ?? preview;
        const actual = counts(preview.sessionRef.id, verified, deps.reviewResourcesOf);
        if (actual.runs !== expected.runs || actual.resources !== expected.resources) throw stale();
      }
      if (links.size) {
        const linked = records.filter(row => links.has(row.id) && readPersisted(row)?.state !== "purged");
        if (linked.length) {
          const check = () => {
            deps.assertMutable?.();
            for (const group of groups) {
              const current = deps.handoffPurge?.boards(new Set(group.handoffChain!.map(item => item.sessionRef.id))) ?? [];
              if (!sameBoards(group.relatedBoards, current)) throw stale();
            }
            for (const { id } of linked) deps.handoffPurge?.assertIdle(id);
          };
          check();
          const committed = await recordDecision(linked, () => deps.store.commitBatch(linked.map(row => ({
            kind: SESSION_KIND, id: row.id, expectedVersion: row.version,
            metadata: encodeMetadata({ state: "purged", purge: { preview: byId.get(row.id)!, chainRoot: links.get(row.id)!.chainRoot, phase: "cleaning" } }),
          })), { beforeDispatch: check }));
          const changed = new Map(committed.map(row => [row.id, row]));
          for (const [at, row] of records.entries()) records[at] = changed.get(row.id) ?? row;
        }
      }
      const decisions: { readonly record: StorageRecord; readonly decision: PurgeRecord }[] = [];
      for (const [at, preview] of previews.entries()) {
        let record = records[at]!;
        const previous = readPersisted(record)?.state;
        if (previous !== "purged") {
          deps.assertMutable?.();
          record = await recordDecision([record], () => deps.store.commit({ kind: SESSION_KIND, id: record.id, expectedVersion: preview.atVersion,
            metadata: encodeMetadata({ state: "purged", purge: { preview, phase: "cleaning" } }) }));
        }
        decisions.push({ record, decision: readPurgeDecision(record) });
      }
      for (const id of ids) deps.lifecycle.markPurged(id);
      const cleaning = new Set(ids.filter((_, at) => decisions[at]!.decision.phase === "cleaning"));
      for (const root of previews) {
        if (root.handoffChain && cleaning.has(root.sessionRef.id)) {
          await deps.handoffPurge?.remove(new Set(root.handoffChain.map(item => item.sessionRef.id)), root.relatedBoards ?? []);
        }
      }
      const scan = cleaning.size === 0 ? undefined : verified ?? await scanSessionRuns(deps.store, cleaning);
      const receipts: SessionPurgeReceipt[] = [];
      for (const [at, preview] of previews.entries()) {
        const id = preview.sessionRef.id;
        let { record } = decisions[at]!;
        const { decision } = decisions[at]!;
        if (scan !== undefined && cleaning.has(id)) await cleanSession(deps, scan, id);
        await deps.purgeOrchestrationRecords?.(preview.sessionRef, () => deps.assertMutable?.());
        deps.assertMutable?.();
        if (decision.phase === "cleaning") {
          record = await deps.store.commit({ kind: SESSION_KIND, id, expectedVersion: record.version,
            metadata: encodeMetadata({ state: "purged", purge: { ...decision, phase: "complete" } }) });
        }
        deps.onPurge?.(id);
        receipts.push(Object.freeze({ state: "purged", preview: decision.preview, version: record.version }));
      }
      if (!links.size) return receipts;
      const results = new Map(receipts.map(item => [item.preview.sessionRef.id, item]));
      return requested.map(preview => Object.freeze({ ...results.get(preview.sessionRef.id)!, preview }));
    });
  } finally {
    for (const id of ended) deps.lifecycle.markPurged(id);
    for (const finish of finishes) finish();
    await Promise.all(ended.map(id => deps.onSessionTransition?.(id, "session-end")));
  }
}

/**
 * 一条已落屏障的会话的盘上清理。**先撤资源，再删 Run 记录**：资源编号只记在 Run 记录里，反过来做，中途崩了编号就
 * 没处找了。撤过的再撤什么都不做，所以崩在两步之间、拿同一个决定再来一次，会把没删完的删完，不多报错。
 */
async function cleanSession(deps: PurgeDeps, scan: SessionRunScan, id: string): Promise<void> {
  const current = () => deps.assertMutable?.();
  const runs = runResources(scan.records.get(id) ?? [], true);
  // 握着同一跑的别的会话，只算还没落屏障的：落了屏障的那条迟早要清（崩了也按原决定续），不再算握着。两条同时清时，
  // 各自先落自己的屏障再来这里看对方，后看的那条一定看得见先落的屏障，于是至少有一条撤掉共用的那几份。
  const others = new Set<string>();
  for (const run of runs.keys()) for (const holder of scan.holders.get(run) ?? []) if (holder !== id) others.add(holder);
  const live = new Set<string>();
  for (const holder of others) if (await stillHolding(deps.store, holder)) live.add(holder);
  const temporary = deps.lifecycle.ephemeralRuns();
  const sharedRun = (run: string) => temporary.has(run) || [...scan.holders.get(run) ?? []].some(holder => live.has(holder));
  const revoke = revocable(id, runs, sharedRun, deps.reviewResourcesOf);
  if (revoke.length > 0) await deps.purgeResources?.(revoke, current);
  await purgeSessionRunRecords(deps.store, scan, id, current);
  const partition = inputRowsKind(id);
  const items = await listAllOfKind(deps.store, partition, () => {
    throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "A damaged input row remains in the Session.");
  });
  for (const item of items) {
    const key = { kind: partition, id: item.id };
    current();
    if (!item.tombstoned) await deps.store.remove({ ...key, expectedVersion: item.version });
    current();
    await deps.store.purge(key);
  }
  for (const kind of [ENTRIES_KIND, INPUTS_KIND, CHECKPOINT_KIND]) {
    const child = await deps.store.get({ kind, id });
    if (!child) continue;
    current();
    if (!child.tombstoned) await deps.store.remove({ kind, id, expectedVersion: child.version });
    current();
    await deps.store.purge({ kind, id });
  }
}

async function stillHolding(store: ScopedStorageReader, id: string): Promise<boolean> {
  const record = await store.get({ kind: SESSION_KIND, id });
  return record !== undefined && !record.tombstoned && readPersisted(record)?.state !== "purged";
}


/**
 * Ephemeral state stays with its original Session handle; only its child effects share the existing lane.
 * 持久回执和会话是不是临时的无关：临时会话清掉时同样撤它握着的资源，别的还没清的临时会话（分叉的子会话）也握着的那几跑留下。
 */
export interface EphemeralPurge {
  readonly runs: () => ReadonlyMap<string, readonly string[]>;
  readonly markPurged: () => boolean;
  decision?: PurgeRecord;
}

export async function purgeEphemeralSession(deps: Pick<SessionDeps, "onSessionTransition" | "store" | "lifecycle" | "assertMutable" | "purgeOrchestrationRecords" | "onPurge"
  | "reviewResourcesOf" | "purgeResources">,
  preview: PurgePreview, version: number, held: EphemeralPurge,
  admit?: () => boolean): Promise<boolean> {
  const id = preview.sessionRef.id;
  // As above: a conditional purge begins its transition only after its condition holds, inside the lane.
  let ended = false;
  let finish = admit === undefined ? deps.lifecycle.begin(id) : undefined;
  try {
    if (preview.atVersion !== version || preview.destroysKey) throw stale();
    return await deps.lifecycle.serialize(id, async () => {
      deps.assertMutable?.();
      if (held.decision) {
        if (!samePreview(preview, held.decision.preview)) throw stale();
        if (held.decision.phase === "complete") return true;
      } else {
        if (admit !== undefined && !admit()) return false;
        const runs = held.runs();
        const resources = heldResourceCount(id, runs, deps.reviewResourcesOf);
        if (admit !== undefined && (runs.size || resources)) return false;
        if (preview.runs !== runs.size || preview.resources !== resources) throw stale();
        finish ??= deps.lifecycle.begin(id);
        // Leave the sharing set first, so overlapping removals cannot both keep the same resource.
        const leaving = deps.lifecycle.leaveEphemeral(id);
        try {
          for (const peer of leaving.peers ?? []) {
            const record = await deps.store.get({ kind: SESSION_KIND, id: peer });
            const directory = record && !record.tombstoned ? readPersisted(record) : undefined;
            if (directory && directory.state !== "purged") {
              for (const run of directory.runs ?? []) if (runs.has(run)) leaving.elsewhere.add(run);
            }
          }
          const revoke = revocable(id, runs, run => leaving.elsewhere.has(run), deps.reviewResourcesOf);
          if (revoke.length > 0) await deps.purgeResources?.(revoke, () => deps.assertMutable?.());
          deps.assertMutable?.();
        } catch (error) { leaving.stay(); throw error; }
        ended = held.markPurged();
        held.decision = { preview, phase: "cleaning" };
      }
      await deps.purgeOrchestrationRecords?.(preview.sessionRef, () => deps.assertMutable?.());
      deps.onPurge?.(id);
      held.decision = { preview, phase: "complete" };
      return true;
    });
  } finally {
    finish?.();
    if (ended) await deps.onSessionTransition?.(id, "session-end");
  }
}
