import { createPrologueError, isPrologueError, type PrologueError } from "../../kernel/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";
import type { ScopedStorage, ScopedStorageReader } from "../../runtime/core/index.js";
import type { StorageRecord, StorageCommitInput } from "../../host/core/index.js";
import { deserializeEvents, serializeEvents } from "./export.js";
import { isTerminalRunState, storedRunState, type TerminalRunState } from "./run.js";
import { RUN_BLOCK_KIND, RUN_KIND, SESSION_KIND, readPersisted, runRecordId, type ParkedStep, type PersistedRun } from "./records.js";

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
  if (typeof held.sessionId !== "string" || typeof held.runId !== "string" || typeof held.state !== "string") {
    return undefined;
  }
  return {
    sessionId: held.sessionId,
    runId: held.runId,
    state: storedRunState(held.state),
    ...(typeof held.startedAtMs === "number" ? { startedAtMs: held.startedAtMs } : {}),
    ...(Number.isSafeInteger(held.through) && (held.through as number) >= 0 ? { through: held.through as number } : {}),
    ...(Number.isSafeInteger(held.nextBlock) && (held.nextBlock as number) >= 0 ? { nextBlock: held.nextBlock as number } : {}),
    ...(parkedOf(held.parked) === undefined ? {} : { parked: parkedOf(held.parked)! }),
  };
}

/** 有明确非终态才算未结束。 */
export function isUnfinishedRun(held: PersistedRun): boolean {
  return !isTerminalRunState(held.state);
}

function asMetadata(held: PersistedRun): Record<string, unknown> {
  return {
    sessionId: held.sessionId,
    runId: held.runId,
    state: held.state,
    ...(held.startedAtMs === undefined ? {} : { startedAtMs: held.startedAtMs }),
    ...(held.through === undefined ? {} : { through: held.through }),
    ...(held.nextBlock === undefined ? {} : { nextBlock: held.nextBlock }),
    ...(held.parked === undefined ? {} : { parked: { pending: held.parked.pending, ...(held.parked.step === undefined ? {} : { step: { ...held.parked.step } }) } }),
  };
}

const encodeEvents = (events: readonly ModelEvent[]): Uint8Array => new TextEncoder().encode(serializeEvents(events));

async function decryptEvents(store: ScopedStorageReader, kind: string, id: string): Promise<ModelEvent[]> {
  const bytes = await store.readSecure({ kind, id });
  try { return [...deserializeEvents(new TextDecoder().decode(bytes))]; }
  finally { bytes.fill(0); }
}

async function forEachRecord(
  store: ScopedStorageReader,
  kind: string,
  visit: (record: StorageRecord) => void | Promise<void>,
): Promise<void> {
  let cursor: string | undefined;
  for (;;) {
    const page = await store.list(
      cursor === undefined ? { kind, limit: PAGE } : { kind, limit: PAGE, cursor },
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

/** 还没收场的那条 Run 记录；拿不到就是这一跑已经不许再写。 */
async function unfinishedHead(store: ScopedStorageReader, sessionId: string, runId: string) {
  const record = await store.get({ kind: RUN_KIND, id: runRecordId(sessionId, runId) });
  const held = record && readPersistedRun(record.metadata);
  return record && !record.tombstoned && held && held.sessionId === sessionId && held.runId === runId && isUnfinishedRun(held)
    ? { record, held } : undefined;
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
        through: input.events.length,
      }),
      secureBody: encodeEvents(input.events),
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

/** 一块过程：账上 `[from, from + events.length)` 那几条。`prefix` 给出账上到这块末尾为止的全部，并块时用。 */
export interface RunProgressBlock {
  readonly from: number;
  readonly events: readonly ModelEvent[];
  readonly prefix: () => readonly ModelEvent[];
}

/**
 * 块的身份：会话、跑、块号（这一跑写的第几块，从 0 起）。读的时候从 Run 记录的 `nextBlock` 起按块号往下找，
 * 起止号首尾相接；块号连续，所以中间少一块时，后面那块仍能按号拿到、看得出接不上。
 */
function runBlockId(sessionId: string, runId: string, seq: number): string {
  return `${sessionId}.${runId}.${seq}`;
}

interface BlockMetadata { readonly sessionId: string; readonly runId: string; readonly from: number; readonly to: number }

function blockOf(record: StorageRecord | undefined): BlockMetadata | undefined {
  if (record === undefined || record.tombstoned) return undefined;
  const { sessionId, runId, from, to } = record.metadata as Record<string, unknown>;
  return typeof sessionId === "string" && typeof runId === "string" && Number.isSafeInteger(from) && Number.isSafeInteger(to)
    && (from as number) >= 0 && (to as number) > (from as number)
    ? { sessionId, runId, from: from as number, to: to as number } : undefined;
}

/** 读到断口时交出的诊断：只有起止号，不带正文。 */
export type RunGapReport = (error: PrologueError) => void;

/** 一次照着某一版 Run 记录读下来的结果。`gap`：读到了断口。 */
interface PrefixRead { readonly events: ModelEvent[]; readonly nextBlock: number; readonly gap: boolean }

/** 照着这一版记录读一遍：正文，接上从 `nextBlock` 起首尾相接的块。中途记录被并块换了版，读到的东西可能对不上、可能抛。 */
async function readPrefixOnce(store: ScopedStorageReader, sessionId: string, runId: string, held: PersistedRun): Promise<PrefixRead> {
  const events = await decryptEvents(store, RUN_KIND, runRecordId(sessionId, runId));
  let at = held.through ?? events.length;
  if (at !== events.length) {
    throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "A stored run record does not match its own event count.");
  }
  const blockAt = async (seq: number) => {
    const block = blockOf(await store.get({ kind: RUN_BLOCK_KIND, id: runBlockId(sessionId, runId, seq) }));
    return block !== undefined && block.sessionId === sessionId && block.runId === runId ? block : undefined;
  };
  for (let seq = held.nextBlock ?? 0; ; seq += 1) {
    const block = await blockAt(seq);
    if (block === undefined) return { events, nextBlock: seq, gap: await blockAt(seq + 1) !== undefined };
    const more = block.from === at ? await decryptEvents(store, RUN_BLOCK_KIND, runBlockId(sessionId, runId, seq)) : undefined;
    if (more === undefined || more.length !== block.to - block.from) return { events, nextBlock: seq, gap: true };
    events.push(...more);
    at = block.to;
  }
}

/** 读的同时有人并块，最多重读几遍。 */
const READ_ATTEMPTS = 3;

const gapError = (at: number): PrologueError => createPrologueError("STORAGE_RECONCILE_REQUIRED",
  `This run's saved progress breaks after event ${at}; it was read up to there and the rest is missing.`);

/**
 * 一跑**还没收场**时已存下的全部事件：Run 记录的正文，接上它后面首尾相接的过程块。**接不上就读到那儿为止**，不会读出
 * 重复或跳号的账；已并回记录的旧块块号在 `nextBlock` 之前，从这里读不到。记录已不是未结束的（或不在）就是 `undefined`。
 *
 * **读与并块并发**（同进程另一条写链、或另一台 Runtime 读同一份存储）：并块先换掉 Run 记录、再删旧块，读的人可能拿着
 * 旧版的 `through` / `nextBlock` 去找已删的块。所以读完再取一次记录：版本没变才算数，变了就从头重读；读块时抛错也先
 * 核版本，变了就重读，不当断口、不外抛，版本没变才是真的读不出来。重读 `READ_ATTEMPTS` 遍仍在变，交回最后读到的前缀并
 * 按断口报。
 *
 * 断口要让人知道，不悄悄少字：手上这一块的起始号接不上前一块的末尾，或者该有的那一块不在、而下一块号却在，就经
 * `onGap` 报一次（`STORAGE_RECONCILE_REQUIRED`，只说断在第几条）。只多看下一块号这一条，不整种列块。
 */
export async function readUnfinishedRun(store: ScopedStorageReader, sessionId: string, runId: string, onGap?: RunGapReport):
  Promise<{ readonly record: StorageRecord; readonly held: PersistedRun; readonly events: ModelEvent[]; readonly nextBlock: number } | undefined> {
  const id = runRecordId(sessionId, runId);
  let last: { readonly record: StorageRecord; readonly held: PersistedRun; readonly read: PrefixRead } | undefined;
  for (let attempt = 0; attempt < READ_ATTEMPTS; attempt += 1) {
    const head = await unfinishedHead(store, sessionId, runId);
    if (head === undefined) return undefined;
    let read: PrefixRead;
    try {
      read = await readPrefixOnce(store, sessionId, runId, head.held);
    } catch (error) {
      if ((await store.get({ kind: RUN_KIND, id }))?.version === head.record.version) throw error;
      continue;
    }
    if ((await store.get({ kind: RUN_KIND, id }))?.version === head.record.version) {
      if (read.gap) onGap?.(gapError(read.events.length));
      return { record: head.record, held: head.held, events: read.events, nextBlock: read.nextBlock };
    }
    last = { ...head, read };
  }
  if (last === undefined) {
    // 每一遍都撞上并块：只按记录本身交回（它自己总是一份完整的前缀），并按断口报。
    const head = await unfinishedHead(store, sessionId, runId);
    if (head === undefined) return undefined;
    const events = await decryptEvents(store, RUN_KIND, id);
    onGap?.(gapError(events.length));
    return { record: head.record, held: head.held, events, nextBlock: head.held.nextBlock ?? 0 };
  }
  onGap?.(gapError(last.read.events.length));
  return { record: last.record, held: last.held, events: last.read.events, nextBlock: last.read.nextBlock };
}

/** 没并的块至少攒到这么多才按块数并。 */
const MIN_FOLD_BLOCKS = 32;
/** 按块数并的门随已并条数长：已并条数的 1/8。 */
const FOLD_GROWTH = 8;

/**
 * 一跑的过程追加写。**只在会话写链里调用**：「这一跑还没收场、会话没被清除」的检查和这一笔写之间没有别的写。
 *
 * 每块一行、CAS 新建，和「消费注入」同一笔提交。满足下面任一条就从内存里的账并回 Run 记录（整份一次写，带上 `through`
 * 与 `nextBlock`），再删掉并过的块：
 *
 * - 没并的字节追上了 Run 记录本身（倍增）；
 * - 没并的块数到 `max(32, 已并条数 / 8)`。
 *
 * 两条门都随账长长，每次并都让 Run 记录至少长 1/8，所以整份重写的总量是几何级数：**总写量摊还线性**——流式文字为主时
 * 约为终账字节的 4 倍以内，全是边界事件、每块一条时约 10 倍以内（块各写一次 + 并块 ≤ 9 倍 + 终态一次）。代价是恢复、
 * 续读时要读的块数上界随账长长：**最多 `max(32, through / 8)` 块**（`through` 是 Run 记录里已并的条数）。
 *
 * 并块失败不算写失败：块已经存下了，并不成就留着块，下次再并。删不掉的块留着：块号在 `nextBlock` 之前，读不到；
 * 收场后再删，清除会话时一并清。
 */
export class RunBlockJournal {
  private unmerged: string[] = [];
  private unmergedBytes = 0;
  private headBytes: number | undefined;
  /** Run 记录里已并的条数（第一块之前就是开场那几条）。 */
  private headEvents: number | undefined;
  private readonly stale = new Set<string>();
  /** 下一块的块号。开始记录没有块，从 0 起。 */
  private nextSeq = 0;

  constructor(
    private readonly store: ScopedStorage,
    private readonly sessionId: string,
    private readonly runId: string,
  ) {}

  async append(block: RunProgressBlock, consumeInjection?: StorageCommitInput): Promise<void> {
    if (await unfinishedHead(this.store, this.sessionId, this.runId) === undefined) {
      throw createPrologueError("SESSION_LEDGER_COMMIT_FAILED", "The active Run record is no longer writable; progress was not published.");
    }
    // 块号写不写得上都往前走：一个说不清的号不再复用。
    const id = runBlockId(this.sessionId, this.runId, this.nextSeq++);
    const secureBody = encodeEvents(block.events);
    const write: StorageCommitInput = { kind: RUN_BLOCK_KIND, id, expectedVersion: 0,
      metadata: { sessionId: this.sessionId, runId: this.runId, from: block.from, to: block.from + block.events.length }, secureBody };
    try {
      if (consumeInjection === undefined) await this.store.commit(write);
      else await this.store.commitBatch([write, consumeInjection]);
    } catch (error) {
      // 写没写上说不清的这一块也是这一跑的：收场后一并删。
      this.stale.add(id);
      throw error;
    }
    // 第一块之前 Run 记录装的就是开场那几条。
    this.headEvents ??= block.from;
    this.headBytes ??= encodeEvents(block.prefix().slice(0, block.from)).byteLength;
    this.unmerged.push(id);
    this.unmergedBytes += secureBody.byteLength;
    if (this.unmerged.length >= Math.max(MIN_FOLD_BLOCKS, this.headEvents / FOLD_GROWTH) || this.unmergedBytes >= this.headBytes) {
      try {
        await this.fold(block.prefix());
      } catch {
        // 并块是省读的事：这一块已经存下了。并不成（读记录、写记录、删旧块哪一步挂了都一样）就留着块，下次再并。
      }
    }
  }

  private async fold(prefix: readonly ModelEvent[]): Promise<void> {
    const head = await unfinishedHead(this.store, this.sessionId, this.runId);
    if (head === undefined) return;
    const secureBody = encodeEvents(prefix);
    await this.store.commit({ kind: RUN_KIND, id: head.record.id, expectedVersion: head.record.version,
      metadata: asMetadata({ ...head.held, state: "running", through: prefix.length, nextBlock: this.nextSeq }), secureBody });
    this.headBytes = secureBody.byteLength;
    this.headEvents = prefix.length;
    for (const id of this.unmerged) this.stale.add(id);
    this.unmerged = [];
    this.unmergedBytes = 0;
    await this.discardStale();
  }

  /** 终态已落盘：这一跑的块全是旧的了。 */
  async settle(): Promise<void> {
    for (const id of this.unmerged) this.stale.add(id);
    this.unmerged = [];
    this.unmergedBytes = 0;
    await this.discardStale();
  }

  private async discardStale(): Promise<void> {
    for (const id of [...this.stale]) {
      try {
        await this.store.discard({ kind: RUN_BLOCK_KIND, id });
        this.stale.delete(id);
      } catch {
        // 留到下一次；清除会话时连同没登记的一起清。
      }
    }
  }
}

/**
 * 删掉一跑块号 `[0, through]` 的过程块：读到的块链在 `nextBlock` 处断，再多删一个号（断口后面那块）。按号直接删，不在的
 * 也算删掉；不整种列块。删不掉的留给清除会话。
 */
export async function discardRunBlockRange(store: ScopedStorage, sessionId: string, runId: string, nextBlock: number): Promise<void> {
  for (let seq = 0; seq <= nextBlock + 1; seq += 1) {
    try { await store.discard({ kind: RUN_BLOCK_KIND, id: runBlockId(sessionId, runId, seq) }); }
    catch { /* 留给清除会话。 */ }
  }
}

/** 清除会话时删掉它名下所有过程块，包括崩在「已并、未删」之间、或断口后面留下的。只有这里整种列块。 */
export async function discardSessionRunBlocks(store: ScopedStorage, sessionId: string, beforeWrite: () => void): Promise<void> {
  const ids: string[] = [];
  await forEachRecord(store, RUN_BLOCK_KIND, (record) => {
    const block = blockOf(record);
    if (block === undefined ? record.id.startsWith(`${sessionId}.`) : block.sessionId === sessionId) ids.push(record.id);
  });
  for (const id of ids) {
    beforeWrite();
    await store.discard({ kind: RUN_BLOCK_KIND, id });
  }
}

/**
 * 正常关机时把这一跑停放在一道题上：已存的块并回同一条记录，只多一个标记。执行者此前已封口——封口时已把推过的都存下——
 * 不会再有进度写入。记录已不是未结束的就什么都不写：那一跑在封口前已经收场了。
 */
export async function parkRunRecord(store: ScopedStorage, sessionId: string, runId: string, pending: string, step?: ParkedStep,
  onGap?: RunGapReport): Promise<boolean> {
  const read = await readUnfinishedRun(store, sessionId, runId, onGap);
  if (read === undefined) return false;
  await store.commit({ kind: RUN_KIND, id: read.record.id, expectedVersion: read.record.version,
    metadata: asMetadata({ ...read.held, through: read.events.length, nextBlock: read.nextBlock,
      parked: { pending, ...(step === undefined ? {} : { step }) } }),
    secureBody: encodeEvents(read.events) });
  await discardRunBlockRange(store, sessionId, runId, read.nextBlock);
  return true;
}

/** Incomplete stored prefix, never a terminal replay or a restarted executor. */
export async function readRunProgress(store: ScopedStorage, sessionId: string, runId: string, onGap?: RunGapReport): Promise<readonly ModelEvent[]> {
  const read = await readUnfinishedRun(store, sessionId, runId, onGap);
  if (read === undefined) {
    throw createPrologueError("RUN_NOT_REPLAYABLE", "Only this session's unfinished Run has a readable progress prefix.");
  }
  return read.events;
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
      }),
      secureBody: encodeEvents(input.events),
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
    secureBody: encodeEvents(input.events),
  });
}

/** 只读未结束记录。完整分页；不改记录、不倒推时刻。身份读不出则源失败。 */
export async function listUnfinishedRuns(store: ScopedStorage): Promise<readonly UnfinishedRunRecord[]> {
  const out: UnfinishedRunRecord[] = [];
  await forEachRecord(store, RUN_KIND, async (record) => {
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
  await forEachRecord(store, RUN_KIND, (record) => {
    if (belongsToSession(record, sessionId)) {
      out.push(record);
    }
  });
  return out;
}

/** 清掉这条 Session 名下的过程块和 Run 记录，包括还没到终态的。 */
export async function purgeSessionRunRecords(store: ScopedStorage, sessionId: string, beforeWrite: () => void): Promise<void> {
  await discardSessionRunBlocks(store, sessionId, beforeWrite);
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
