import { createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";
import type { ScopedStorage, ScopedStorageReader } from "../../runtime/core/index.js";
import type { StorageRecord, StorageCommitInput } from "../../host/core/index.js";
import { deserializeEvents, serializeEvents } from "./export.js";
import { isTerminalRunState, type TerminalRunState } from "./run.js";
import { RUN_KIND, SESSION_KIND, readPersisted, runRecordId, type ParkedStep, type PersistedRun } from "./records.js";

const PAGE = 100;

export interface UnfinishedRunRecord {
  readonly sessionId: string;
  readonly runId: string;
  readonly startedAtMs: number | undefined;
  /** 停放在哪道题上。没有就是崩溃或别的中断留下的。 */
  readonly parkedOn?: string;
}

const stepOf = (value: unknown): ParkedStep | undefined => {
  if (value === null || typeof value !== "object") return undefined;
  const { board, node, generation } = value as { board?: unknown; node?: unknown; generation?: unknown };
  return typeof board === "string" && typeof node === "string" && Number.isSafeInteger(generation)
    ? { board, node, generation: generation as number } : undefined;
};

const parkedOf = (value: unknown): PersistedRun["parked"] => {
  if (value === null || typeof value !== "object" || typeof (value as { pending?: unknown }).pending !== "string") return undefined;
  const step = stepOf((value as { step?: unknown }).step);
  return { pending: (value as { pending: string }).pending, ...(step === undefined ? {} : { step }) };
};

export function readPersistedRun(metadata: unknown): PersistedRun | undefined {
  if (metadata === null || typeof metadata !== "object") {
    return undefined;
  }
  const held = metadata as Record<string, unknown>;
  if (typeof held.sessionId !== "string" || typeof held.runId !== "string") {
    return undefined;
  }
  return {
    sessionId: held.sessionId,
    runId: held.runId,
    ...(typeof held.startedAtMs === "number" ? { startedAtMs: held.startedAtMs } : {}),
    ...(typeof held.state === "string" ? { state: held.state } : {}),
    ...(held.progressVersion === 1 ? { progressVersion: 1 as const } : {}),
    ...(parkedOf(held.parked) === undefined ? {} : { parked: parkedOf(held.parked)! }),
  };
}

/** 有明确非终态才算未结束。缺 `state` 的旧记录按已终态处理。 */
export function isUnfinishedRun(held: PersistedRun): boolean {
  return held.state !== undefined && !isTerminalRunState(held.state);
}

function asMetadata(held: PersistedRun): Record<string, unknown> {
  return {
    sessionId: held.sessionId,
    runId: held.runId,
    ...(held.startedAtMs === undefined ? {} : { startedAtMs: held.startedAtMs }),
    ...(held.state === undefined ? {} : { state: held.state }),
    ...(held.progressVersion === undefined ? {} : { progressVersion: held.progressVersion }),
    ...(held.parked === undefined ? {} : { parked: { pending: held.parked.pending, ...(held.parked.step === undefined ? {} : { step: { ...held.parked.step } }) } }),
  };
}

async function forEachRunRecord(
  store: ScopedStorageReader,
  visit: (record: StorageRecord) => void | Promise<void>,
): Promise<void> {
  let cursor: string | undefined;
  for (;;) {
    const page = await store.list(
      cursor === undefined ? { kind: RUN_KIND, limit: PAGE } : { kind: RUN_KIND, limit: PAGE, cursor },
    );
    for (const record of page.records) {
      await visit(record);
    }
    if (page.cursor === undefined) {
      break;
    }
    cursor = page.cursor;
  }
}

function belongsToSession(record: StorageRecord, sessionId: string): boolean {
  const held = readPersistedRun(record.metadata);
  return held?.sessionId === sessionId || record.id.startsWith(`${sessionId}.`);
}

/** 执行前写下同一条 Run 记录。失败则调用方不得开驱动。 */
export async function persistRunStart(input: {
  readonly store: ScopedStorage;
  readonly sessionId: string;
  readonly runId: string;
  readonly startedAtMs: number;
  readonly events: readonly ModelEvent[];
  readonly assertBeforeAccept: (() => void) | undefined;
  readonly assertMutable: (() => void) | undefined;
}): Promise<void> {
  let refused = false;
  const check = input.assertBeforeAccept === undefined ? undefined : () => {
    try { input.assertBeforeAccept!(); } catch (error) { refused = true; throw error; }
  };
  try {
    input.assertMutable?.();
    await input.store.commit({
      kind: RUN_KIND,
      id: runRecordId(input.sessionId, input.runId),
      expectedVersion: 0,
      metadata: asMetadata({
        sessionId: input.sessionId,
        runId: input.runId,
        startedAtMs: input.startedAtMs,
        state: "prepared",
        progressVersion: 1,
      }),
      secureBody: new TextEncoder().encode(serializeEvents(input.events)),
    }, check);
  } catch (error) {
    if (refused || isPrologueError(error) && (error.code === "SESSION_LEDGER_COMMIT_FAILED" || check !== undefined && error.code === "STORAGE_UNAVAILABLE")) throw error;
    throw createPrologueError("SESSION_LEDGER_COMMIT_FAILED", "A run could not be recorded before it started; nothing was dispatched.");
  }
}

/** 派出前准备失败；只撤销本次尚未交给驱动的开始记录。 */
export async function abandonRunStart(store: ScopedStorage, sessionId: string, runId: string): Promise<void> {
  const id = runRecordId(sessionId, runId);
  const record = await store.get({ kind: RUN_KIND, id });
  if (record === undefined) return;
  if (!record.tombstoned) await store.remove({ kind: RUN_KIND, id, expectedVersion: record.version });
  await store.purge({ kind: RUN_KIND, id });
}

/** Update the same encrypted Run; callers serialize progress and terminal writes. */
export async function persistRunProgress(input: {
  readonly store: ScopedStorage;
  readonly sessionId: string;
  readonly runId: string;
  readonly events: readonly ModelEvent[];
  readonly consumeInjection?: StorageCommitInput;
}): Promise<void> {
  const id = runRecordId(input.sessionId, input.runId);
  const current = await input.store.get({ kind: RUN_KIND, id });
  const held = current && readPersistedRun(current.metadata);
  if (!current || current.tombstoned || !held || held.sessionId !== input.sessionId
    || held.runId !== input.runId || !isUnfinishedRun(held)) {
    throw createPrologueError("SESSION_LEDGER_COMMIT_FAILED", "The active Run record is no longer writable; progress was not published.");
  }
  const progress = { kind: RUN_KIND, id, expectedVersion: current.version,
    metadata: asMetadata({ ...held, state: "running", progressVersion: 1 }),
    secureBody: new TextEncoder().encode(serializeEvents(input.events)),
  };
  if (input.consumeInjection === undefined) await input.store.commit(progress);
  else await input.store.commitBatch([progress, input.consumeInjection]);
}

/**
 * 正常关机时把这一跑停放在一道题上：同一条记录、同一份正文，只多一个标记。执行者此前已封口，不会再有进度写入。
 * 记录已不是未结束的就什么都不写：那一跑在封口前已经收场了。
 */
export async function parkRunRecord(store: ScopedStorage, sessionId: string, runId: string, pending: string, step?: ParkedStep): Promise<boolean> {
  const id = runRecordId(sessionId, runId);
  const current = await store.get({ kind: RUN_KIND, id });
  const held = current && readPersistedRun(current.metadata);
  if (!current || current.tombstoned || !held || held.sessionId !== sessionId || held.runId !== runId || !isUnfinishedRun(held)) {
    return false;
  }
  const bytes = await store.readSecure({ kind: RUN_KIND, id });
  try {
    await store.commit({ kind: RUN_KIND, id, expectedVersion: current.version,
      metadata: asMetadata({ ...held, parked: { pending, ...(step === undefined ? {} : { step }) } }), secureBody: bytes });
  } finally {
    bytes.fill(0);
  }
  return true;
}

/** Incomplete stored prefix, never a terminal replay or a restarted executor. */
export async function readRunProgress(store: ScopedStorage, sessionId: string, runId: string): Promise<readonly ModelEvent[]> {
  const id = runRecordId(sessionId, runId);
  const record = await store.get({ kind: RUN_KIND, id });
  const held = record && readPersistedRun(record.metadata);
  if (!record || record.tombstoned || !held || held.sessionId !== sessionId || held.runId !== runId || !isUnfinishedRun(held)) {
    throw createPrologueError("RUN_NOT_REPLAYABLE", "Only this session's unfinished Run has a readable progress prefix.");
  }
  const bytes = await store.readSecure({ kind: RUN_KIND, id });
  try { return deserializeEvents(new TextDecoder().decode(bytes)); }
  finally { bytes.fill(0); }
}

/**
 * 终态更新同一条记录。
 *
 * `update`：记录必须已在，CAS 用盘上的真实版本；缺记录或已墓碑则不重建。
 * `adopt`：分叉/导入接一本已终态账，按首次创建写。
 */
export async function persistRunTerminal(input: {
  readonly store: ScopedStorage;
  readonly sessionId: string;
  readonly runId: string;
  readonly events: readonly ModelEvent[];
  readonly state: TerminalRunState;
  readonly mode: "update" | "adopt";
}): Promise<void> {
  const id = runRecordId(input.sessionId, input.runId);
  const current = await input.store.get({ kind: RUN_KIND, id });
  if (input.mode === "update") {
    if (current === undefined || current.tombstoned) {
      return;
    }
    const previous = readPersistedRun(current.metadata);
    if (previous === undefined || !isUnfinishedRun(previous)) {
      return;
    }
    await input.store.commit({
      kind: RUN_KIND,
      id,
      expectedVersion: current.version,
      metadata: asMetadata({
        sessionId: input.sessionId,
        runId: input.runId,
        ...(previous.startedAtMs === undefined ? {} : { startedAtMs: previous.startedAtMs }),
        state: input.state,
        ...(previous.progressVersion === undefined ? {} : { progressVersion: previous.progressVersion }),
      }),
      secureBody: new TextEncoder().encode(serializeEvents(input.events)),
    });
    return;
  }
  if (current !== undefined && current.tombstoned) {
    return;
  }
  await input.store.commit({
    kind: RUN_KIND,
    id,
    expectedVersion: current?.version ?? 0,
    metadata: asMetadata({
      sessionId: input.sessionId,
      runId: input.runId,
      state: input.state,
    }),
    secureBody: new TextEncoder().encode(serializeEvents(input.events)),
  });
}

/** 只读未结束记录。完整分页；不改记录、不倒推时刻。身份读不出则源失败。 */
export async function listUnfinishedRuns(store: ScopedStorage): Promise<readonly UnfinishedRunRecord[]> {
  const out: UnfinishedRunRecord[] = [];
  await forEachRunRecord(store, async (record) => {
    if (record.tombstoned) {
      return;
    }
    const held = readPersistedRun(record.metadata);
    if (held === undefined) {
      throw createPrologueError(
        "STORAGE_UNAVAILABLE",
        "A stored run record could not be read.",
      );
    }
    if (!isUnfinishedRun(held)) {
      return;
    }
    const session = await store.get({ kind: SESSION_KIND, id: held.sessionId });
    if (!session || session.tombstoned || readPersisted(session)?.state === "purged") return;
    out.push({
      sessionId: held.sessionId,
      runId: held.runId,
      startedAtMs: held.startedAtMs,
      ...(held.parked === undefined ? {} : { parkedOn: held.parked.pending }),
    });
  });
  return out;
}

export async function listSessionRunRecords(
  store: ScopedStorageReader,
  sessionId: string,
): Promise<readonly StorageRecord[]> {
  const out: StorageRecord[] = [];
  await forEachRunRecord(store, (record) => {
    if (belongsToSession(record, sessionId)) {
      out.push(record);
    }
  });
  return out;
}

/** 清掉这条 Session 名下的 Run 记录，包括还没到终态的。 */
export async function purgeSessionRunRecords(store: ScopedStorage, sessionId: string, beforeWrite: () => void): Promise<void> {
  const records = await listSessionRunRecords(store, sessionId);
  for (const record of records) {
    if (!record.tombstoned) {
      beforeWrite();
      await store.remove({ kind: RUN_KIND, id: record.id, expectedVersion: record.version });
    }
    beforeWrite();
    await store.purge({ kind: RUN_KIND, id: record.id });
  }
}
