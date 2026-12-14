import { createPrologueError, isPrologueError, mintRef, type PrologueError } from "../../kernel/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";
import type { ScopedStorage, ScopedStorageReader } from "../../runtime/core/index.js";
import { readCommittedRecord, type StorageRecord, type StorageCommitInput } from "../../host/core/index.js";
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

/** 从事件账里抽出引用的唯一资源编号（不带正文），供 Run 元数据与清除预览共用。 */
export function eventResourceIds(events: readonly ModelEvent[]): readonly string[] {
  const seen = new Set<string>();
  for (const event of events) {
    if (event.type === "tool-result" && event.resourceRef !== undefined) {
      seen.add(event.resourceRef.id);
    } else if (event.type === "command-receipt") {
      seen.add(event.receiptRef.id);
    }
  }
  return [...seen];
}

const resourcesOf = (value: unknown): readonly string[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const ids = value.filter((one): one is string => typeof one === "string" && one.length > 0);
  return ids.length > 0 ? ids : undefined;
};

export function readPersistedRun(metadata: unknown): PersistedRun | undefined {
  if (metadata === null || typeof metadata !== "object") {
    return undefined;
  }
  const held = metadata as Record<string, unknown>;
  if (typeof held.sessionId !== "string" || typeof held.runId !== "string" || typeof held.state !== "string") {
    return undefined;
  }
  const parked = parkedOf(held.parked);
  const resources = resourcesOf(held.resources);
  return {
    sessionId: held.sessionId,
    runId: held.runId,
    state: storedRunState(held.state),
    ...(typeof held.startedAtMs === "number" ? { startedAtMs: held.startedAtMs } : {}),
    ...(Number.isSafeInteger(held.through) && (held.through as number) >= 0 ? { through: held.through as number } : {}),
    ...(Number.isSafeInteger(held.nextBlock) && (held.nextBlock as number) >= 0 ? { nextBlock: held.nextBlock as number } : {}),
    ...(parked === undefined ? {} : { parked }),
    ...(resources === undefined ? {} : { resources }),
  };
}

/** 有明确非终态才算未结束。 */
export function isUnfinishedRun(held: PersistedRun): boolean {
  return !isTerminalRunState(held.state);
}

/** A step wait can outlive a completed Run, but must honour a stop committed before shutdown. */
export async function wasRunCancelled(store: ScopedStorageReader, session: string, run: string): Promise<boolean> {
  const record = await store.get({ kind: RUN_KIND, id: runRecordId(session, run) });
  const held = record && !record.tombstoned ? readPersistedRun(record.metadata) : undefined;
  return held?.sessionId === session && held.runId === run && held.state === "cancelled";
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
    ...(held.resources === undefined || held.resources.length === 0 ? {} : { resources: [...held.resources] }),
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
  /** Host 报信封读不出的那几条（`StorageListPage.damaged`）：要知道「少了哪几条」的读者在这里收。 */
  onDamaged?: (id: string) => void | Promise<void>,
): Promise<void> {
  let cursor: string | undefined;
  for (;;) {
    const page = await store.list(
      cursor === undefined ? { kind, limit: PAGE } : { kind, limit: PAGE, cursor },
    );
    for (const record of page.records) {
      await visit(record);
    }
    if (onDamaged !== undefined) for (const id of page.damaged ?? []) await onDamaged(id);
    if (page.cursor === undefined) {
      break;
    }
    cursor = page.cursor;
  }
}

function belongsToSession(record: StorageRecord, sessionId: string): boolean {
  const held = readPersistedRun(record.metadata);
  return held !== undefined ? held.sessionId === sessionId : record.id.startsWith(`${sessionId}.`);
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
  readonly consume?: readonly StorageCommitInput[];
  readonly assertBeforeAccept: Parameters<ScopedStorage["commit"]>[1];
  readonly assertMutable: (() => void) | undefined;
}): Promise<void> {
  let refused = false;
  const fence = input.assertBeforeAccept;
  const check = fence === undefined ? undefined : () => {
    try { typeof fence === "function" ? fence() : fence.beforeDispatch(); }
    catch (error) { refused = true; throw error; }
  };
  const guard = typeof fence === "object" && check ? { ...fence, beforeDispatch: check } : check;
  const body = encodeEvents(input.events);
  const record = {
    kind: RUN_KIND,
    id: runRecordId(input.sessionId, input.runId),
    expectedVersion: 0,
    metadata: asMetadata({
      sessionId: input.sessionId, runId: input.runId, startedAtMs: input.startedAtMs,
      state: "prepared", through: input.events.length,
    }),
    secureBody: body,
  };
  input.assertMutable?.();
  try {
    if (input.consume?.length) await input.store.commitBatch([record, ...input.consume], guard);
    else await input.store.commit(record, guard);
  } catch (error) {
    if (refused || isPrologueError(error) && error.code === "STORAGE_CONFLICT") throw error;
    // The creation CAS is unique to this Run. Never retry it or delete a record whose input was taken.
    const unknown = createPrologueError("STORAGE_RECONCILE_REQUIRED", "Could not confirm this Run's acceptance. Inspect recovery before starting another Run.");
    Object.defineProperty(unknown, "subject", { value: Object.freeze(mintRef("run", input.runId)), enumerable: true });
    const key = { kind: RUN_KIND, id: record.id };
    const held = await input.store.get(key).catch(() => { throw unknown; });
    if (!held) {
      if (isPrologueError(error) && error.code === "SESSION_LEDGER_COMMIT_FAILED") throw error;
      // Ordinary journal creation has one error contract. A missing mandatory fence or an atomic
      // consumption batch also needs to tell the continuation owner that storage was unavailable.
      const coordinated = typeof fence === "function" || input.consume?.length;
      if (coordinated && error instanceof Error && "code" in error && error.code === "STORAGE_UNAVAILABLE") {
        throw createPrologueError("STORAGE_UNAVAILABLE", "Storage was unavailable when accepting this run; nothing was dispatched.");
      }
      throw createPrologueError("SESSION_LEDGER_COMMIT_FAILED", "A run could not be recorded before it started; nothing was dispatched.");
    }
    const meta = readPersistedRun(held.metadata);
    if (held.tombstoned || held.version !== 1 || meta?.state !== "prepared" || meta.sessionId !== input.sessionId ||
        meta.runId !== input.runId || meta.startedAtMs !== input.startedAtMs || meta.through !== input.events.length) throw unknown;
    const saved = await input.store.readSecure(key).catch(() => { throw unknown; });
    if (saved.length !== body.length || !saved.every((byte, index) => byte === body[index])) throw unknown;
  }
}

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
  /** 这一号上的块；号上有记录却认不出是这一跑的块，是 `"occupied"`（占着号、接不上）。 */
  const blockAt = async (seq: number) => {
    const record = await store.get({ kind: RUN_BLOCK_KIND, id: runBlockId(sessionId, runId, seq) });
    if (record === undefined || record.tombstoned) return undefined;
    const block = blockOf(record);
    return block !== undefined && block.sessionId === sessionId && block.runId === runId ? block : "occupied" as const;
  };
  for (let seq = held.nextBlock ?? 0; ; seq += 1) {
    let block = await blockAt(seq);
    if (block === "occupied") return { events, nextBlock: seq, gap: true };
    if (block === undefined) {
      if (await blockAt(seq + 1) === undefined) return { events, nextBlock: seq, gap: false };
      // 下一号在而这一号不在：也可能是看这一号时它还没写、看下一号时两块都写好了。再看一眼这一号。
      block = await blockAt(seq);
      if (block === undefined || block === "occupied") return { events, nextBlock: seq, gap: true };
    }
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
 * **读与并块并发**（同进程另一条写链、或另一台 Runtime 读同一份存储）：并块先换掉 Run 记录，**并过的块留两代再删**
 * （再并两次块时才删），拿着旧版记录的读者，期间并块不超过两次时，它要的块链仍完整。块从不改写，删的只会是新记录
 * `nextBlock` 之前的号。读完再取一次记录：
 *
 * - 版本没变：读到断口就是真断口，经 `onGap` 报一次；读块抛错就是真的读不出来，照抛。
 * - 版本变了（仍未收场）：这一遍没读到断口、停下的块号不在新记录的起点之前——不是因为块被删才停下——读到的就是一份
 *   完整前缀，交回。
 * - 其余（收场了、读到断口、读块撞上被删的块、停在新起点之前）：从头重读，不当断口、不外抛。
 *
 * 看到「这一号不在、下一号却在」时再看一眼这一号：看这一号时它可能还没写好，看下一号时两块都写好了。
 *
 * 重读 `READ_ATTEMPTS` 遍仍跟不上并块，就以可重试的 `STORAGE_UNAVAILABLE` 失败——**不报断口、不交回变短的前缀**。
 * 同进程的 `Session.readRunProgress` 碰到它会在会话写链里再读一遍（那里不会有并块，必然读稳）；其余读者（跨 Runtime 的，
 * 或不经会话写链的内部读，比如停放、收口——那时本进程已不会再并这一跑的块）才可能见到它。读的中途这一跑收场了或不在了，
 * 照「不是未结束的」交回 `undefined`，不报 `STORAGE_UNAVAILABLE`。
 *
 * 断口要让人知道，不悄悄少字：手上这一块的起始号接不上前一块的末尾，或者该有的那一块不在、而下一块号却在，就经
 * `onGap` 报一次（`STORAGE_RECONCILE_REQUIRED`，只说断在第几条），交回的 `gap` 为真。只多看下一块号这一条，不整种列块。
 */
export async function readUnfinishedRun(store: ScopedStorageReader, sessionId: string, runId: string, onGap?: RunGapReport):
  Promise<{ readonly record: StorageRecord; readonly held: PersistedRun; readonly events: ModelEvent[]; readonly nextBlock: number; readonly gap: boolean } | undefined> {
  for (let attempt = 0; attempt < READ_ATTEMPTS; attempt += 1) {
    const head = await unfinishedHead(store, sessionId, runId);
    if (head === undefined) return undefined;
    let read: PrefixRead | undefined;
    let failure: unknown;
    try {
      read = await readPrefixOnce(store, sessionId, runId, head.held);
    } catch (error) {
      failure = error;
    }
    const after = await unfinishedHead(store, sessionId, runId);
    if (after === undefined) return undefined;
    const changes = after.record.version - head.record.version;
    if (changes === 0) {
      if (read === undefined) throw failure;
      if (read.gap) onGap?.(gapError(read.events.length));
      return { record: head.record, held: head.held, events: read.events, nextBlock: read.nextBlock, gap: read.gap };
    }
    // 期间有人并过块：块从不改写，删的只是新记录 `nextBlock` 之前的号。读到的块链没断、停下的号不在新记录的起点之前，
    // 就不是被删掉才停下的——读到的是一份完整前缀；同时交回并块后的最新 `after.record`/`after.held`（含最新 CAS 版本）。
    if (read !== undefined && !read.gap && read.nextBlock >= (after.held.nextBlock ?? 0)) {
      return { record: after.record, held: after.held, events: read.events, nextBlock: read.nextBlock, gap: read.gap };
    }
  }
  throw createPrologueError("STORAGE_UNAVAILABLE",
    "This run's saved progress kept being merged while it was read; nothing was returned. Read it again.");
}

/** 没并的块至少攒到这么多才按块数并。 */
const MIN_FOLD_BLOCKS = 32;
/** 按块数并的门随已并条数长：已并条数的 1/8。 */
const FOLD_GROWTH = 8;
/** 并过的块留几代再删：拿着旧版记录、期间又碰上这么多次并块的读者仍接得上块链。 */
const RETAINED_GENERATIONS = 2;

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
 * 约为终账字节的 4 倍以内，全是边界事件、每块一条时约 11 倍以内（块各写一次 + 并块 ≤ 9 倍 + 终态一次）。代价是恢复、
 * 续读时要读的块数上界随账长长：**并块成功时最多 `max(32, through / 8)` 块**（`through` 是 Run 记录里已并的条数）。
 *
 * 并过的块**留两代再删**：这一次并过的，再并两次块（或收场）时才删，好让拿着旧版记录的读者仍接得上块链。
 *
 * 并块失败不算写失败：块已经存下了，并不成就留着块。第一次失败经 `onFoldFailure` 记一条（只有错误码）；之后退避——
 * 没并的块数翻倍才再试，不每块重写一次整账（试的次数随块数对数长）。一直并不成时恢复读量的上界不成立，只剩写量线性。
 * 删不掉的块留着：块号在 `nextBlock` 之前，读不到；收场后再删，清除会话时一并清。
 */
export class RunBlockJournal {
  /** 上一次并过、还没删的那一代块。 */
  private retiring: string[][] = [];
  /** 并块失败后，没并的块数到这么多才再试（几何退避）。 */
  private retryAt = 0;
  private foldFailed = false;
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
    /** 这一跑第一次并块失败时记一条。 */
    private readonly onFoldFailure?: (error: unknown) => void,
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
      if (isPrologueError(error) && error.code === "STORAGE_CONFLICT") throw error;
      // A lost acknowledgement is not a failed write. This block was created once, atomically
      // with any inbox consumption. Confirm its identity and bytes without replaying the batch.
      const unknown = () => {
        throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "Could not confirm saved run progress. Inspect recovery before resuming.");
      };
      if (!await readCommittedRecord(this.store, write).catch(unknown)) {
        if (await this.store.get({ kind: RUN_BLOCK_KIND, id }).catch(unknown)) unknown();
        throw error;
      }
    }
    // 第一块之前 Run 记录装的就是开场那几条。
    this.headEvents ??= block.from;
    this.headBytes ??= encodeEvents(block.prefix().slice(0, block.from)).byteLength;
    this.unmerged.push(id);
    this.unmergedBytes += secureBody.byteLength;
    const due = this.unmerged.length >= Math.max(MIN_FOLD_BLOCKS, this.headEvents / FOLD_GROWTH) || this.unmergedBytes >= this.headBytes;
    if (due && this.unmerged.length >= this.retryAt) {
      try {
        await this.fold(block.prefix());
        this.retryAt = 0;
      } catch (error) {
        // 并块是省读的事：这一块已经存下了。并不成（读记录、写记录哪一步挂了都一样）就留着块，翻倍后再试。
        this.retryAt = this.unmerged.length * 2;
        if (!this.foldFailed) {
          this.foldFailed = true;
          this.onFoldFailure?.(error);
        }
      }
    }
  }

  private async fold(prefix: readonly ModelEvent[]): Promise<void> {
    const head = await unfinishedHead(this.store, this.sessionId, this.runId);
    if (head === undefined) return;
    const secureBody = encodeEvents(prefix);
    const resources = eventResourceIds(prefix);
    await this.store.commit({ kind: RUN_KIND, id: head.record.id, expectedVersion: head.record.version,
      metadata: asMetadata({ ...head.held, state: "running", through: prefix.length, nextBlock: this.nextSeq,
        ...(resources.length === 0 ? {} : { resources }) }), secureBody });
    this.headBytes = secureBody.byteLength;
    this.headEvents = prefix.length;
    // 并过的块留 `RETAINED_GENERATIONS` 代再删，拿着旧版记录的读者还接得上。
    this.retiring.push(this.unmerged);
    while (this.retiring.length > RETAINED_GENERATIONS) for (const id of this.retiring.shift()!) this.stale.add(id);
    this.unmerged = [];
    this.unmergedBytes = 0;
    await this.discardStale();
  }

  /** 终态已落盘：这一跑的块全是旧的了。 */
  async settle(): Promise<void> {
    for (const id of [...this.retiring.flat(), ...this.unmerged]) this.stale.add(id);
    this.retiring = [];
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
 * 删掉一跑块号 `[0, nextBlock + 1]` 的过程块：读到的块链在 `nextBlock` 处断，再多删一个号（断口后面那块），再往上删到空号为止。按号直接删，
 * 不在的也算删掉；不整种列块。`keep` 是收口占住的栅栏号，留着。删不掉的留给清除会话。
 */
export async function discardRunBlockRange(store: ScopedStorage, sessionId: string, runId: string, nextBlock: number, keep?: number): Promise<void> {
  for (let seq = 0; seq <= nextBlock + 1; seq += 1) {
    if (seq === keep) continue;
    try { await store.discard({ kind: RUN_BLOCK_KIND, id: runBlockId(sessionId, runId, seq) }); }
    catch { /* 留给清除会话。 */ }
  }
  // 断口后面还连着的块：按号往上，碰到空号为止。
  for (let seq = nextBlock + 2; ; seq += 1) {
    const id = runBlockId(sessionId, runId, seq);
    try {
      if ((await store.get({ kind: RUN_BLOCK_KIND, id })) === undefined) return;
      await store.discard({ kind: RUN_BLOCK_KIND, id });
    } catch { return; }
  }
}

/**
 * 收口那一笔里一起写下的栅栏：以 CAS 新建占住下一块的块号。另一台 Runtime 上还在写的那一跑，下一块就落不下去
 * （`STORAGE_CONFLICT`，它以账失败收场）；它若抢先写下了这一块，收口那一笔整笔失败，重新核对再收。没有起止号，读块时当不在。
 */
export function runBlockFence(sessionId: string, runId: string, nextBlock: number): StorageCommitInput {
  return { kind: RUN_BLOCK_KIND, id: runBlockId(sessionId, runId, nextBlock), expectedVersion: 0, metadata: { sessionId, runId, closed: true } };
}

/**
 * 删掉这一跑的全部过程块（不知道写到第几块时用：按会话、跑编号扫一遍）。元数据读不出的块按编号认，且只认
 * `<会话>.<跑>.<序号>` 整个对上的那几块：前缀对上不够（`r1` 的前缀也是 `r1.x` 的前缀）。
 */
export async function discardRunBlocks(store: ScopedStorage, sessionId: string, runId: string): Promise<void> {
  const prefix = `${sessionId}.${runId}.`;
  const matches = (id: string) => id.startsWith(prefix) && /^\d+$/u.test(id.slice(prefix.length));
  const ids: string[] = [];
  await forEachRecord(store, RUN_BLOCK_KIND, record => {
    if (!matches(record.id)) return;
    const block = blockOf(record);
    if (!block || (block.sessionId === sessionId && block.runId === runId)) ids.push(record.id);
  }, id => { if (matches(id)) ids.push(id); });
  if (!ids.length) return;
  const owner = await store.get({ kind: RUN_KIND, id: runRecordId(sessionId, runId) });
  if (owner && !owner.tombstoned)
    throw createPrologueError("SESSION_HISTORY_UNAVAILABLE", "The run changed while its progress was being inspected.");
  for (const id of ids) await store.discard({ kind: RUN_BLOCK_KIND, id });
}

/**
 * 正常关机时把这一跑停放在一道题上：已存的块并回同一条记录，只多一个标记。执行者此前已封口——封口时已把推过的都存下——
 * 不会再有进度写入。记录已不是未结束的就什么都不写：那一跑在封口前已经收场了。
 */
export async function parkRunRecord(store: ScopedStorage, sessionId: string, runId: string, pending: string, step?: ParkedStep,
  onGap?: RunGapReport): Promise<boolean> {
  const read = await readUnfinishedRun(store, sessionId, runId, onGap);
  if (read === undefined) return false;
  const resources = eventResourceIds(read.events);
  await store.commit({ kind: RUN_KIND, id: read.record.id, expectedVersion: read.record.version,
    metadata: asMetadata({ ...read.held, through: read.events.length, nextBlock: read.nextBlock,
      parked: { pending, ...(step === undefined ? {} : { step }) },
      ...(resources.length === 0 ? {} : { resources }) }),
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

export function terminalWrite(input: {
  readonly sessionId: string;
  readonly runId: string;
  readonly events: readonly ModelEvent[];
  readonly state: TerminalRunState;
}, expectedVersion = 0, startedAtMs?: number): StorageCommitInput {
  const resources = eventResourceIds(input.events);
  return {
    kind: RUN_KIND, id: runRecordId(input.sessionId, input.runId), expectedVersion,
    metadata: asMetadata({
      sessionId: input.sessionId, runId: input.runId,
      ...(startedAtMs === undefined ? {} : { startedAtMs }),
      state: input.state, through: input.events.length,
      ...(resources.length === 0 ? {} : { resources }),
    }),
    secureBody: encodeEvents(input.events),
  };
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
  readonly returned?: readonly StorageCommitInput[];
  readonly directory: StorageCommitInput;
}): Promise<boolean> {
  const id = runRecordId(input.sessionId, input.runId);
  const current = await input.store.get({ kind: RUN_KIND, id });
  if (current?.tombstoned) return false;
  const previous = input.mode === "update" && current ? readPersistedRun(current.metadata) : undefined;
  if (input.mode === "update" && (!previous || !isUnfinishedRun(previous))) return false;
  const terminal = terminalWrite(input, current?.version, previous?.startedAtMs);
  try {
    await input.store.commitBatch([...(input.returned ?? []), terminal, input.directory]);
  } catch (error) {
    if (isPrologueError(error) && error.code === "STORAGE_CONFLICT") throw error;
    // A terminal CAS uniquely identifies this transaction. Later input edits are legitimate.
    if (!await readCommittedRecord(input.store, terminal).catch(() => undefined)) throw error;
    const directory = await input.store.get({ kind: SESSION_KIND, id: input.sessionId });
    if (!directory || directory.tombstoned || !readPersisted(directory)?.runs?.includes(input.runId)) throw error;
  }
  return true;
}

/** 一条读不出的 Run 记录：盘上的编号，和元数据里还读得出的会话 / 跑编号。 */
export interface UnreadableRunRecord {
  readonly recordId: string;
  readonly sessionId?: string;
  readonly runId?: string;
}

/**
 * 只读未结束记录。完整分页；不改记录、不倒推时刻。
 *
 * 单条记录读不出（元数据不像样）就跳过、交给 `onSkipped`（带上元数据里还读得出的编号），别的照常列——一条坏记录不让
 * 整次读失败（113-7 R4-10）。整种列不出来照旧失败。
 */
export async function listUnfinishedRuns(store: ScopedStorage, onSkipped?: (row: UnreadableRunRecord) => void): Promise<readonly UnfinishedRunRecord[]> {
  const out: UnfinishedRunRecord[] = [];
  await forEachRecord(store, RUN_KIND, async (record) => {
    if (record.tombstoned) {
      return;
    }
    const held = readPersistedRun(record.metadata);
    if (held === undefined) {
      const meta = record.metadata as Record<string, unknown> | undefined;
      const text = (value: unknown): string | undefined => typeof value === "string" && value.length > 0 ? value : undefined;
      const sessionId = text(meta?.sessionId);
      const runId = text(meta?.runId);
      if (sessionId !== undefined) {
        // 会话已经清掉了的，它的记录不再算数（和读得出的那几条同一条规矩）。
        const session = await store.get({ kind: SESSION_KIND, id: sessionId });
        if (!session || session.tombstoned || readPersisted(session)?.state === "purged") return;
      }
      onSkipped?.({ recordId: record.id, ...(sessionId === undefined ? {} : { sessionId }), ...(runId === undefined ? {} : { runId }) });
      return;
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
  }, (id) => {
    // 信封整个读不出：连元数据都没有，只知道盘上的编号（`<会话>.<跑>`）。照样报出来，调用方按编号认它是哪一跑。
    onSkipped?.({ recordId: id });
  });
  return out;
}

/** 这条会话名下、信封读不出的那几条 Run 记录的盘上编号（`<会话>.<跑>`）。 */
export async function listDamagedSessionRunIds(store: ScopedStorageReader, sessionId: string): Promise<readonly string[]> {
  const out: string[] = [];
  await forEachRecord(store, RUN_KIND, () => undefined, (id) => {
    if (id.startsWith(`${sessionId}.`)) out.push(id);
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

/** 一次清除要动的那几条会话名下的盘上东西，外加全库「哪一跑被哪几条会话握着」。 */
export interface SessionRunScan {
  /** 每条会话名下的 Run 记录（含墓碑和信封读不出元数据的）。 */
  readonly records: ReadonlyMap<string, readonly StorageRecord[]>;
  /** 每条会话名下、信封整个读不出的 Run 记录编号。 */
  readonly damaged: ReadonlyMap<string, readonly string[]>;
  /** 每条会话名下的过程块编号。 */
  readonly blocks: ReadonlyMap<string, readonly string[]>;
  /** 全库每一跑被哪几条会话的 Run 记录握着（分叉时子会话接过父会话的跑，编号不变）。 */
  readonly holders: ReadonlyMap<string, ReadonlySet<string>>;
}

/** 认不出元数据的那条按编号前缀归属；会话编号本身可能带点，取最长的那个前缀。 */
function ownerByPrefix(recordId: string, sessions: ReadonlySet<string>): string | undefined {
  let found: string | undefined;
  for (let at = recordId.indexOf("."); at > 0; at = recordId.indexOf(".", at + 1)) {
    const prefix = recordId.slice(0, at);
    if (sessions.has(prefix)) found = prefix;
  }
  return found;
}

/**
 * 一次扫完 Run 记录和过程块，给一批会话的清除共用（过程块只有这里整种列，崩在「已并、未删」之间或断口后面留下的也在内）。逐条会话各扫一遍，删 N 条会话就是 N 遍全库扫——
 * 删一个项目（几百条会话）时就是平方级读盘。
 */
export async function scanSessionRuns(store: ScopedStorageReader, sessions: ReadonlySet<string>): Promise<SessionRunScan> {
  const records = new Map<string, StorageRecord[]>(), damaged = new Map<string, string[]>(), blocks = new Map<string, string[]>();
  const holders = new Map<string, Set<string>>();
  const push = <T>(into: Map<string, T[]>, key: string | undefined, value: T): void => {
    if (key === undefined || !sessions.has(key)) return;
    const list = into.get(key);
    if (list === undefined) into.set(key, [value]); else list.push(value);
  };
  await forEachRecord(store, RUN_KIND, (record) => {
    const held = readPersistedRun(record.metadata);
    if (held !== undefined) {
      const holding = holders.get(held.runId);
      if (holding === undefined) holders.set(held.runId, new Set([held.sessionId])); else holding.add(held.sessionId);
    }
    push(records, held?.sessionId ?? ownerByPrefix(record.id, sessions), record);
  }, (id) => push(damaged, ownerByPrefix(id, sessions), id));
  await forEachRecord(store, RUN_BLOCK_KIND, (record) => {
    push(blocks, blockOf(record)?.sessionId ?? ownerByPrefix(record.id, sessions), record.id);
  });
  return { records, damaged, blocks, holders };
}

/** 清掉这条 Session 名下的过程块和 Run 记录（扫描里给的那几条），包括还没到终态的。 */
export async function purgeSessionRunRecords(store: ScopedStorage, scan: SessionRunScan, sessionId: string, beforeWrite: () => void): Promise<void> {
  for (const id of scan.blocks.get(sessionId) ?? []) {
    beforeWrite();
    await store.discard({ kind: RUN_BLOCK_KIND, id });
  }
  // 信封读不出的那几条墓碑不了（没有版本），整条删掉：会话都清了，它们不再算数。
  for (const id of scan.damaged.get(sessionId) ?? []) {
    beforeWrite();
    await store.discard({ kind: RUN_KIND, id });
  }
  for (const record of scan.records.get(sessionId) ?? []) {
    if (!record.tombstoned) {
      beforeWrite();
      await store.remove({ kind: RUN_KIND, id: record.id, expectedVersion: record.version });
    }
    beforeWrite();
    await store.purge({ kind: RUN_KIND, id: record.id });
  }
}
