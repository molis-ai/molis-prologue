import { assertStorageSegment, encodeMetadata, type StorageRecord } from "../../host/core/index.js";
import { createPrologueError, mintRef } from "../../kernel/core/index.js";
import type { ScopedStorageReader } from "../../runtime/core/index.js";
import { INPUTS_KIND } from "./input-queue.js";
import { ENTRIES_KIND, readPersisted, SESSION_KIND } from "./records.js";
import { listSessionRunRecords, purgeSessionRunRecords, readPersistedRun, scanSessionRuns, type SessionRunScan } from "./run-journal.js";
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
export async function previewSessionPurge(store: ScopedStorageReader, id: string, reviewsOf?: ReviewsOf): Promise<PurgePreview> {
  return (await previewSessionPurges(store, [id], reviewsOf))[0]!;
}

/** 一批会话的预览共用一次扫盘（删一个项目时几百条会话，逐条扫就是平方级读盘）。任何一条不在了整批失败。 */
export async function previewSessionPurges(store: ScopedStorageReader, ids: readonly string[], reviewsOf?: ReviewsOf): Promise<readonly PurgePreview[]> {
  const before = await Promise.all(ids.map(id => assertSessionPresent(store, id)));
  const scan = await scanSessionRuns(store, new Set(ids));
  const previews: PurgePreview[] = [];
  for (const [at, id] of ids.entries()) {
    const records = scan.records.get(id) ?? [];
    const after = await assertSessionPresent(store, id);
    if (before[at]!.version !== after.version) throw stale();
    previews.push(snapshotPurgePreview({ sessionRef: mintRef("session", id), runs: records.filter(one => !one.tombstoned).length,
      resources: heldResourceCount(id, runResources(records, true), reviewsOf), destroysKey: true, atVersion: after.version }));
  }
  return previews;
}

type PurgeDeps = Pick<SessionDeps, "store" | "lifecycle" | "assertMutable" | "purgeOrchestrationRecords" | "onPurge"
  | "reviewResourcesOf" | "purgeResources">;

/** Session owns the original decision, irreversible barrier, child cleanup and terminal receipt. */
export async function purgeSession(deps: PurgeDeps, submitted: PurgePreview): Promise<SessionPurgeReceipt> {
  return (await runPurge(deps, [submitted], false))![0]!;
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
  if ((await listSessionRunRecords(store, record.id)).some(one => !one.tombstoned)) return false;
  for (const kind of [ENTRIES_KIND, INPUTS_KIND]) {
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
  const previews = submitted.map(snapshotPurgePreview), ids = previews.map(one => one.sessionRef.id);
  if (new Set(ids).size !== ids.length || previews.some(one => !one.destroysKey || one.atVersion < 1)) throw stale();
  deps.assertMutable?.();
  // A conditional purge starts its lifecycle transition only once it knows it will purge: a Session that turns out
  // to hold something must not invalidate concurrent reads or starts on it.
  const finishes = onlyIfEmpty ? [] : ids.map(id => deps.lifecycle.begin(id));
  try {
    return await inLanes(deps.lifecycle, [...ids].sort(), async () => {
      deps.assertMutable?.();
      // 先把每一条都核完，再落第一道屏障：一条过期，整批什么都不动。
      const records: StorageRecord[] = [];
      for (const preview of previews) {
        const record = await deps.store.get({ kind: SESSION_KIND, id: preview.sessionRef.id });
        if (!record || record.tombstoned) throw reconcile();
        if (readPersisted(record)?.state === "purged") {
          if (!samePreview(preview, readPurgeDecision(record).preview)) throw stale();
        } else if (onlyIfEmpty && (record.version !== preview.atVersion || !await holdsNothing(deps.store, record))) {
          return undefined;
        } else if (record.version !== preview.atVersion) throw stale();
        records.push(record);
      }
      if (onlyIfEmpty) finishes.push(deps.lifecycle.begin(ids[0]!));
      const decisions: { readonly record: StorageRecord; readonly decision: PurgeRecord }[] = [];
      for (const [at, preview] of previews.entries()) {
        let record = records[at]!;
        if (readPersisted(record)?.state !== "purged") {
          deps.assertMutable?.();
          record = await deps.store.commit({ kind: SESSION_KIND, id: record.id, expectedVersion: preview.atVersion,
            metadata: encodeMetadata({ state: "purged", purge: { preview, phase: "cleaning" } }) });
        }
        decisions.push({ record, decision: readPurgeDecision(record) });
      }
      const cleaning = new Set(ids.filter((_, at) => decisions[at]!.decision.phase === "cleaning"));
      const scan = cleaning.size === 0 ? undefined : await scanSessionRuns(deps.store, cleaning);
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
            metadata: encodeMetadata({ state: "purged", purge: { preview, phase: "complete" } }) });
        }
        deps.onPurge?.(id);
        receipts.push(Object.freeze({ state: "purged", preview: decision.preview, version: record.version }));
      }
      return receipts;
    });
  } finally { for (const finish of finishes) finish(); }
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
  const sharedRun = (run: string) => [...scan.holders.get(run) ?? []].some(holder => live.has(holder));
  const revoke = revocable(id, runs, sharedRun, deps.reviewResourcesOf);
  if (revoke.length > 0) await deps.purgeResources?.(revoke, current);
  await purgeSessionRunRecords(deps.store, scan, id, current);
  for (const kind of [ENTRIES_KIND, INPUTS_KIND]) {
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
export async function purgeEphemeralSession(deps: Pick<SessionDeps, "lifecycle" | "assertMutable" | "purgeOrchestrationRecords" | "onPurge"
  | "reviewResourcesOf" | "purgeResources">,
  preview: PurgePreview, version: number, held: { readonly runs: () => ReadonlyMap<string, readonly string[]>; readonly markPurged: () => void },
  admit?: () => boolean): Promise<boolean> {
  const id = preview.sessionRef.id;
  // As above: a conditional purge begins its transition only after its condition holds, inside the lane.
  let finish = admit === undefined ? deps.lifecycle.begin(id) : undefined;
  try {
    if (preview.atVersion !== version || preview.destroysKey) throw stale();
    return await deps.lifecycle.serialize(id, async () => {
      if (admit !== undefined && !admit()) return false;
      finish ??= deps.lifecycle.begin(id);
      deps.assertMutable?.();
      // 先把自己标成「正在清」再看别人：两条同时清时后看的那条看得见先标的，至少有一条撤掉共用的那几份。
      const leaving = deps.lifecycle.leaveEphemeral(id);
      try {
        const revoke = revocable(id, held.runs(), run => leaving.elsewhere.has(run), deps.reviewResourcesOf);
        if (revoke.length > 0) await deps.purgeResources?.(revoke, () => deps.assertMutable?.());
        deps.assertMutable?.();
      } catch (error) { leaving.stay(); throw error; }
      held.markPurged();
      await deps.purgeOrchestrationRecords?.(preview.sessionRef, () => deps.assertMutable?.());
      deps.onPurge?.(id);
      return true;
    });
  } finally { finish?.(); }
}
