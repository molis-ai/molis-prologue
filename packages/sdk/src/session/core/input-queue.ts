import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { decodeMetadata, isPlainRecord, listAllOfKind, type StorageCommitInput, type StorageRecord } from "../../host/core/index.js";
import { inputFingerprint, snapshotInput, snapshotInputOriginal, validInputOriginal, DEFAULT_INPUT_ORIGINAL_CHARS, type InputOriginal, type ModelEvent, type SteerSource } from "../../model/core/index.js";
import type { ScopedStorage } from "../../runtime/core/index.js";
import { projectInputReceipts } from "./input-receipts.js";
import { isTerminalRunState, storedRunState, type TerminalRunState } from "./run.js";

/**
 * 会话级持久排队（[合同](../../../../../docs/slices/input-queue.md)）。
 *
 * 一条会话一份输入记录：排着的、离开队列的（带进了哪一跑 / 撤回了），以及键表。
 * 这里只有**形状与纯规则**；读写盘、写链、和终态 / 开跑同一笔提交，归 `session.ts`。
 * 正文只进加密体，明文元数据里没有一个字。
 */
export const INPUTS_KIND = "inputs";

/** 下一跑默认带不带排着的输入。`ask`：不带（App 先问人）；`auto`：App 开的 Agent 跑默认全带。 */
export type QueuedInputCarry = "ask" | "auto";

/** App 直接交给会话的一句。规则同补充（S1）。 */
export interface QueuedInputRequest {
  readonly text: string;
  /** App 的幂等键。整条会话里同键同内容只算一次，同键异内容冲突。 */
  readonly key?: string;
  /** 谁说的。缺省是人；`app`、`peer` 带进一跑时以数据入模。 */
  readonly source?: SteerSource;
  /** App-attested person original; requires source:app, not an authorization. */
  readonly original?: InputOriginal;
  /** 它针对的那条旧输入。只记，不解释。 */
  readonly about?: string;
}

export interface QueuedInputReceipt {
  /** 这一条的编号，与补充的 `steerId` 同一个身份空间。 */
  readonly inputId: string;
  /** 同键同内容的重复提交：回的是原来那一条，什么都没多。 */
  readonly replayed: boolean;
}

/** 一条还排着的输入。 */
export interface QueuedInput {
  readonly inputId: string;
  readonly text: string;
  readonly source: SteerSource;
  readonly original?: InputOriginal;
  readonly key?: string;
  readonly about?: string;
  /** 既有队列展示时间；旧 carried 恢复可能只有搬运时间，原件时间以 acceptedAtMs 为准。 */
  readonly atMs: number;
  /** 原件首次被 Host 收下的时刻；无法证明的旧记录省略。 */
  readonly acceptedAtMs?: number;
  /**
   * 留下它的那一跑：它在那一跑里没被读到。`applied` 分清「一直在队里」和「进了上下文没等到回复」。
   * App 直接交来、还没进过任何一跑的没有这一项。
   */
  readonly from?: {
    readonly run: string;
    readonly applied: boolean;
    readonly endedBy: { readonly state: TerminalRunState; readonly code?: string };
  };
}

/** 一条离开了队列的输入。 */
export interface SettledInput {
  readonly inputId: string;
  readonly outcome: "carried" | "withdrawn";
  /** `carried`：带进了哪一跑。 */
  readonly run?: string;
  /** 离开队列的时刻。 */
  readonly atMs: number;
  readonly acceptedAtMs?: number;
}

export interface InputQueueView {
  readonly carry: QueuedInputCarry;
  /** 现在排着的，按进队顺序。**空就是空。** */
  readonly queued: readonly QueuedInput[];
  /** 已经离开队列的，按发生顺序；只留最近 `maxInputRecords` 条。 */
  readonly settled: readonly SettledInput[];
}

/** Current location in this Session's retained input book; not a source approval or a history search. */
export type SessionInputLocation =
  | { readonly state: "queued"; readonly input: QueuedInput }
  | { readonly state: "withdrawn"; readonly inputId: string }
  | { readonly state: "run"; readonly inputId: string; readonly run: ExactRef<"run"> };

/** The Session input owner's commands and readonly projections; no separate store or lifecycle. */
export interface SessionInputs {
  /**
   * 交给会话排着一句话，等 App 决定带进哪一跑。**不开跑。**
   *
   * 一跑结束时没读到的补充会自己进来（编号不变），这里是 App 直接交来的那一种：例如没有
   * 合适的一跑，或一跑刚结束、补充被 `RUN_NOT_RUNNING` 退回。整条会话里同键同内容只算一次，
   * 同键异内容冲突。见 [合同](../../../../../docs/slices/input-queue.md)。
   */
  queueInput(input: QueuedInputRequest): Promise<QueuedInputReceipt>;
  /** 现在排着什么、离开队列的去哪了、下一跑默认带不带。 */
  inputQueue(): Promise<InputQueueView>;
  /** Locate one retained input in this Session; missing/trimmed or unsettled direct inputs stay unknown. No Run search. */
  locateInput(inputId: string): Promise<SessionInputLocation | undefined>;
  /** 撤回一条还排着的。已撤回的原样成功；已被带走、或没有这一条，`SESSION_INPUT_NOT_QUEUED`。 */
  withdrawQueuedInput(inputId: string): Promise<void>;
  /**
   * 下一跑默认带不带排着的输入。缺省 `ask`：不带，App 先问人。`auto`：App 开的 Agent 跑默认全带。
   * 子任务完成后 SDK 叫醒的续跑**一律不带**，设成 `auto` 也一样。
   */
  setQueuedInputCarry(carry: QueuedInputCarry): Promise<void>;
  /** 装配根用的：开跑时给控制面键表起头的那份（键 → 编号与内容指纹）。 */
  knownInputKeys(): Promise<ReadonlyMap<string, { readonly inputId: string; readonly fingerprint: string }>>;
}

export interface InputQueueLimits {
  /** App 直接交来、还排着的上限。一跑留下的不受它挡。 */
  readonly maxQueued: number;
  /** 已离开队列的记录与键表一共留多少条。超了丢最老的——键的去重窗口就这么长。 */
  readonly maxRecords: number;
  /** New original admission only. Omitted for direct module consumers uses the default. */
  readonly maxOriginalChars?: number;
}

export const DEFAULT_INPUT_QUEUE_LIMITS: InputQueueLimits = Object.freeze({ maxQueued: Number.MAX_SAFE_INTEGER, maxRecords: Number.MAX_SAFE_INTEGER, maxOriginalChars: DEFAULT_INPUT_ORIGINAL_CHARS });

type EndedBy = NonNullable<QueuedInput["from"]>["endedBy"];

/**
 * 盘上一条。
 *
 * - `queued`：排着，带全文。
 * - `carried` / `withdrawn`：离开了队列；正文不再留（它在账上），只留键与指纹给去重用。
 * - `delivered`：带键的一句留在了它那一跑里（读到了，或撤回在先），没进过队列——只为键表留着。
 */
export type InputRecord =
  | {
      readonly id: string;
      readonly state: "queued";
      readonly text: string;
      readonly source: SteerSource;
      readonly original?: InputOriginal;
      readonly key?: string;
      readonly about?: string;
      readonly fingerprint?: string;
      readonly atMs: number;
      readonly acceptedAtMs?: number;
      readonly from?: { readonly run: string; readonly applied: boolean; readonly endedBy: EndedBy };
    }
  | {
      readonly id: string;
      readonly state: "carried" | "withdrawn";
      readonly atMs: number;
      readonly settledAtMs: number;
      readonly acceptedAtMs?: number;
      readonly run?: string;
      readonly key?: string;
      readonly fingerprint?: string;
    }
  | { readonly id: string; readonly state: "delivered"; readonly run: string; readonly key: string; readonly fingerprint: string };

type Queued = Extract<InputRecord, { state: "queued" }>;

interface InputPosition { readonly order: number; readonly version: number }

/** 一条会话的输入记录，连同读到它时的版本（还没有记录就是 `undefined`）。 */
export interface InputBook {
  readonly carry: QueuedInputCarry;
  readonly records: readonly InputRecord[];
  readonly version: number | undefined;
  readonly incomplete?: boolean;
  readonly sequence?: number;
  readonly rows?: ReadonlyMap<string, InputPosition>;
}

export const EMPTY_INPUT_BOOK: InputBook = Object.freeze({ carry: "ask", records: Object.freeze([]), version: undefined });

const SOURCES: readonly SteerSource[] = ["person", "app", "peer"];
/** 和补充（S1）、开始输入的幂等键同一条规则：一个寻址片段。 */
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/;

const isSegment = (value: unknown): value is string => typeof value === "string" && SEGMENT.test(value);
const optional = (value: unknown, check: (one: unknown) => boolean): boolean => value === undefined || check(value);

function isEndedBy(value: unknown): boolean {
  if (!isPlainRecord(value) || typeof value.state !== "string") return false;
  // 刚解析出来的这一份：退役终态就地按读盘规则改成现役的。
  const state = storedRunState(value.state);
  value.state = state;
  return isTerminalRunState(state) && optional(value.code, (one) => typeof one === "string");
}

function isRecord(value: unknown): value is InputRecord {
  if (!isPlainRecord(value) || typeof value.id !== "string" || value.id.length < 1) return false;
  const keyed = optional(value.key, isSegment) && optional(value.fingerprint, (one) => typeof one === "string")
    && optional(value.acceptedAtMs, Number.isFinite);
  switch (value.state) {
    case "queued":
      return typeof value.text === "string" && SOURCES.includes(value.source as SteerSource) && keyed
        && validInputOriginal(value.original, value.source)
        && optional(value.about, isSegment) && Number.isFinite(value.atMs)
        && optional(value.from, (one) => isPlainRecord(one) && typeof one.run === "string"
          && typeof one.applied === "boolean" && isEndedBy(one.endedBy));
    case "carried":
    case "withdrawn":
      return keyed && Number.isFinite(value.atMs) && Number.isFinite(value.settledAtMs)
        && optional(value.run, (one) => typeof one === "string");
    case "delivered":
      return typeof value.run === "string" && isSegment(value.key) && typeof value.fingerprint === "string";
    default:
      return false;
  }
}

const isInputsMetadata = (value: unknown): value is { sessionId: string; carry: QueuedInputCarry; sequence: number } =>
  isPlainRecord(value) && typeof value.sessionId === "string" && (value.carry === "ask" || value.carry === "auto")
  && Number.isSafeInteger(value.sequence) && (value.sequence as number) >= 0;

export const inputRowsKind = (sessionId: string) => "inputs." + sessionId;

function decodeInput(id: string, bytes: Uint8Array): InputRecord | undefined {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (isRecord(value) && value.id === id) return value;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  } finally { bytes.fill(0); }
}

export async function locateStoredInput(store: ScopedStorage, sessionId: string, inputId: string) {
  if (!isSegment(inputId) || inputId.includes("~")) return undefined;
  const key = { kind: inputRowsKind(sessionId), id: inputId };
  const row = await store.get(key);
  if (!row || row.tombstoned || !row.hasSecureBody) return undefined;
  return locationOf(decodeInput(inputId, await store.readSecure(key)), inputId);
}

/** Header CAS covers the full batch, including reordering and removals. */
export async function readInputBook(store: ScopedStorage, sessionId: string, previous?: InputBook): Promise<InputBook> {
  const header = { kind: INPUTS_KIND, id: sessionId };
  const record = await store.get(header);
  if (!record || record.tombstoned) return { ...EMPTY_INPUT_BOOK, version: record?.version };
  if (previous?.version === record.version) return previous;
  const meta = decodeMetadata(record, isInputsMetadata, "session input");
  if (meta.sessionId !== sessionId) throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The input queue belongs to another Session.");
  const kind = inputRowsKind(sessionId), rows = new Map<string, InputPosition>();
  const records: InputRecord[] = [];
  let incomplete = false;
  const active = (row: StorageRecord) => {
    if (row.tombstoned) return false;
    if (!row.hasSecureBody) incomplete = true;
    return row.hasSecureBody;
  };
  const add = (row: StorageRecord, bytes: Uint8Array) => {
    const value = decodeInput(row.id, bytes), order = row.metadata.order;
    if (!value || typeof order !== "number" || !Number.isSafeInteger(order) || order <= 0 || order > meta.sequence) { incomplete = true; return; }
    records.push(value);
    rows.set(row.id, { order, version: row.version });
  };
  const observed = store.observations?.(kind);
  if (observed) {
    let cursor: string | undefined;
    do {
      const page = await observed.page({ limit: 200, ...(cursor === undefined ? {} : { cursor }) });
      if (page.damaged?.length || page.observation.damaged?.length) incomplete = true;
      for (const row of page.observation.records) {
        if (row && active(row)) add(row, page.observation.readSecure(row.id));
      }
      if (page.cursor !== undefined && page.cursor === cursor) throw createPrologueError("HOST_RESPONSE_INVALID", "Session input paging did not advance.");
      cursor = page.cursor;
    } while (cursor !== undefined);
  } else {
    for (const row of await listAllOfKind(store, kind, () => { incomplete = true; })) {
      if (active(row)) add(row, await store.readSecure({ kind, id: row.id }));
    }
  }
  if ((await store.get(header))?.version !== record.version) {
    throw createPrologueError("STORAGE_CONFLICT", "The input queue changed during this read.");
  }
  records.sort((a, b) => rows.get(a.id)!.order - rows.get(b.id)!.order);
  return { carry: meta.carry, records, rows, incomplete, sequence: meta.sequence, version: record.version };
}

/** Every new or moved row goes to the end. A receipt refresh keeps the existing position. */
export function inputBookCommit(sessionId: string, read: InputBook,
  next: Pick<InputBook, "carry" | "records">) {
  const before = new Map(read.records.map(row => [row.id, row]));
  const kind = inputRowsKind(sessionId), rows = new Map<string, InputPosition>();
  let sequence = read.sequence ?? 0, queued = 0;
  const writes: StorageCommitInput[] = [];
  for (const item of next.records) {
    if (item.state === "queued") queued++;
    const prior = before.get(item.id), position = read.rows?.get(item.id);
    before.delete(item.id);
    if (position && item === prior) { rows.set(item.id, position); continue; }
    const order = position && item.state === prior?.state ? position.order : ++sequence;
    const expectedVersion = position?.version ?? 0;
    rows.set(item.id, { order, version: expectedVersion + 1 });
    writes.push({ kind, id: item.id, expectedVersion, metadata: { order }, secureBody: new TextEncoder().encode(JSON.stringify(item)) });
  }
  for (const id of before.keys()) {
    const expectedVersion = read.rows!.get(id)!.version;
    writes.push({ kind, id, expectedVersion, batchAction: "discard", metadata: {} });
  }
  const expectedVersion = read.version ?? 0;
  writes.push({ kind: INPUTS_KIND, id: sessionId, expectedVersion, metadata: { sessionId, carry: next.carry, queued, sequence } });
  return { writes, book: { ...next, rows, sequence, version: expectedVersion + 1 } };
}
/** 校验并复制交来的一句。在第一次 `await` 之前调：调用方事后改自己的对象，改不了这一条。 */
export function assertQueueInput(input: QueuedInputRequest, maxOriginalChars = DEFAULT_INPUT_ORIGINAL_CHARS): QueuedInputRequest & { readonly source: SteerSource } {
  return snapshotInput(input, "SESSION_INPUT_INVALID", maxOriginalChars);
}

/** 每个键最早的那一条。键表就是它。 */
function firstByKey(records: readonly InputRecord[]): Map<string, { readonly inputId: string; readonly fingerprint: string }> {
  const keys = new Map<string, { readonly inputId: string; readonly fingerprint: string }>();
  for (const one of records) {
    if (one.key !== undefined && one.fingerprint !== undefined && !keys.has(one.key)) {
      keys.set(one.key, { inputId: one.id, fingerprint: one.fingerprint });
    }
  }
  return keys;
}

/** 键表：开跑时交给控制面起头，这一跑里以已知的键再作补充就回原来那一条。 */
export function knownKeys(records: readonly InputRecord[]): ReadonlyMap<string, { readonly inputId: string; readonly fingerprint: string }> {
  return firstByKey(records);
}

/** 只留最近 `maxRecords` 条已离开队列的；排着的一条不丢。 */
function trim(records: readonly InputRecord[], maxRecords: number): readonly InputRecord[] {
  const settled = records.filter((one) => one.state !== "queued").length;
  let drop = settled - maxRecords;
  if (drop <= 0) return records;
  return records.filter((one) => {
    if (one.state === "queued" || drop <= 0) return true;
    drop -= 1;
    return false;
  });
}

/** App 直接交来一句。同键同内容回原来那条（`next` 为空），同键异内容冲突，满了拒。 */
export function queueDirect(
  records: readonly InputRecord[],
  input: QueuedInputRequest & { readonly source: SteerSource },
  inputId: string,
  atMs: number,
  limits: InputQueueLimits,
): { readonly next: readonly InputRecord[] | undefined; readonly receipt: QueuedInputReceipt } {
  const fingerprint = input.key === undefined ? undefined : inputFingerprint(input.text, input.source, input.about, input.original);
  if (input.key !== undefined) {
    const earlier = firstByKey(records).get(input.key);
    if (earlier !== undefined) {
      if (earlier.fingerprint !== fingerprint) {
        throw createPrologueError(
          "RUNTIME_IDEMPOTENCY_CONFLICT",
          `The input key "${input.key}" was already used for a different input in this session.`,
        );
      }
      return { next: undefined, receipt: { inputId: earlier.inputId, replayed: true } };
    }
  }
  const direct = records.filter((one) => one.state === "queued" && one.from === undefined).length;
  if (direct >= limits.maxQueued) {
    throw createPrologueError(
      "SESSION_INPUT_QUEUE_FULL",
      `This session already holds ${String(limits.maxQueued)} queued inputs from the app; nothing was queued.`,
    );
  }
  const record: Queued = {
    id: inputId,
    state: "queued",
    text: input.text,
    source: input.source,
    ...(input.original === undefined ? {} : { original: input.original }),
    ...(input.key === undefined || fingerprint === undefined ? {} : { key: input.key, fingerprint }),
    ...(input.about === undefined ? {} : { about: input.about }),
    atMs,
    acceptedAtMs: atMs,
  };
  return { next: trim([...records, record], limits.maxRecords), receipt: { inputId, replayed: false } };
}

/** 撤回一条排着的。已撤回的回 `undefined`（原样成功）；不在队列里的报错。 */
export function withdrawQueued(
  records: readonly InputRecord[],
  inputId: string,
  atMs: number,
  limits: InputQueueLimits,
): readonly InputRecord[] | undefined {
  const index = records.findIndex((one) => one.id === inputId);
  const held = records[index];
  if (held?.state === "withdrawn") return undefined;
  if (held?.state !== "queued") {
    throw createPrologueError(
      "SESSION_INPUT_NOT_QUEUED",
      held?.state === "carried"
        ? "That input was already carried into a run; send a correction to that run instead."
        : "This session has no queued input with that id.",
    );
  }
  const next = [...records];
  next.splice(index, 1);
  next.push(settledFrom(held, "withdrawn", atMs));
  return trim(next, limits.maxRecords);
}

function settledFrom(held: Queued, outcome: "carried" | "withdrawn", settledAtMs: number, run?: string): InputRecord {
  const acceptedAtMs = queuedAcceptedAt(held);
  return {
    id: held.id,
    state: outcome,
    atMs: held.atMs,
    settledAtMs,
    ...(acceptedAtMs === undefined ? {} : { acceptedAtMs }),
    ...(run === undefined ? {} : { run }),
    ...(held.key === undefined || held.fingerprint === undefined ? {} : { key: held.key, fingerprint: held.fingerprint }),
  };
}

/** 点名的这几条里此刻还排着的那几条，按点名的顺序。撤回了的、已被别的一跑带走的不在里面。 */
export function stillQueued(records: readonly InputRecord[], ids: readonly string[]): readonly string[] {
  return ids.filter((id) => records.find((one) => one.id === id)?.state === "queued");
}

/**
 * 把这几条带进 `runId` 这一跑。任何一条已经不在队列里，整次失败，什么都不改。
 *
 * 调用方（Session 开跑）先用 `stillQueued` 挑出此刻还排着的，再在同一条写链里带走：撤回走的也是这条写链，所以
 * 两次之间不会有一条被撤走；真不在了就是账对不上，不悄悄跳过。装配根按 Session 交回的「真正带走的那几条」定发给
 * 模型的内容，撤回的那一句不会进模型。
 */
export function takeQueued(
  records: readonly InputRecord[],
  ids: readonly string[],
  runId: string,
  atMs: number,
  limits: InputQueueLimits,
): { readonly next: readonly InputRecord[]; readonly taken: readonly Queued[] } {
  const taken: Queued[] = [];
  for (const id of ids) {
    const held = records.find((one) => one.id === id);
    if (held?.state !== "queued") {
      throw createPrologueError(
        "STORAGE_CONFLICT",
        "A queued input this run was to carry was withdrawn or carried elsewhere; this run was not dispatched.",
      );
    }
    taken.push(held);
  }
  const chosen = new Set(ids);
  const next = [
    ...records.filter((one) => !chosen.has(one.id)),
    ...taken.map((one) => settledFrom(one, "carried", atMs, runId)),
  ];
  return { next: trim(next, limits.maxRecords), taken };
}

/**
 * 一跑走到终态：没读到的进队列（编号不变），带键的进键表。没有变化回 `undefined`。
 *
 * 写在终态落盘之前（崩在两笔之间，重启收口时再走一遍），所以要能**重复走**：
 * - 已经因为这一跑排着的：只按这一次的终态刷新 `from`；
 * - 带进了**这一跑**又没读到的：回到队列；
 * - 之后已经离开队列的（带进了别的一跑、撤回了）：不动——那是后来的事实，不能被一次迟到的收口改回去；
 * - 键已经指向另一条同内容输入的（回执丢了、App 用同一个键又排了一次）：它就是那一条，不重复入队。
 */
export function settleRunInputs(
  records: readonly InputRecord[],
  runId: string,
  events: readonly ModelEvent[],
  limits: InputQueueLimits,
): readonly InputRecord[] | undefined {
  const receipts = projectInputReceipts(events);
  if (receipts.length < 1) return undefined;
  const next = [...records];
  let changed = false;
  for (const receipt of receipts) {
    const index = next.findIndex((one) => one.id === receipt.steerId);
    const existing = next[index];
    const fingerprint = receipt.key === undefined ? undefined : inputFingerprint(receipt.text, receipt.source, receipt.about, receipt.original);
    const keyedElsewhere = receipt.key === undefined ? undefined : firstByKey(next).get(receipt.key);
    const sameAsAnother = keyedElsewhere !== undefined && keyedElsewhere.inputId !== receipt.steerId;
    if (receipt.state === "unread" && receipt.endedBy !== undefined) {
      const from = { run: runId, applied: receipt.applied, endedBy: receipt.endedBy };
      if (existing?.state === "queued") {
        if (existing.from?.run === runId) {
          next[index] = { ...existing, from };
          changed = true;
        }
        continue;
      }
      const backFromThisRun = existing?.state === "carried" && existing.run === runId;
      if (existing !== undefined && !backFromThisRun) continue;
      if (existing === undefined && sameAsAnother && keyedElsewhere.fingerprint === fingerprint) continue;
      const acceptedAtMs = receipt.acceptedAtMs ?? (existing?.state === "carried" ? existing.acceptedAtMs : undefined);
      const queued: Queued = {
        id: receipt.steerId,
        state: "queued",
        text: receipt.text,
        source: receipt.source,
        ...(receipt.original === undefined ? {} : { original: receipt.original }),
        ...(receipt.key === undefined || fingerprint === undefined ? {} : { key: receipt.key, fingerprint }),
        ...(receipt.about === undefined ? {} : { about: receipt.about }),
        // 原件时间已知时即使 carried 记录被裁剪也不变；未知旧记录只保留展示时间。
        atMs: acceptedAtMs ?? (existing?.state === "carried" ? existing.atMs : receipt.atMs),
        ...(acceptedAtMs === undefined ? {} : { acceptedAtMs }),
        from,
      };
      if (index >= 0) next.splice(index, 1);
      next.push(queued);
      changed = true;
      continue;
    }
    if (existing === undefined && receipt.key !== undefined && fingerprint !== undefined && !sameAsAnother) {
      next.push({ id: receipt.steerId, state: "delivered", run: runId, key: receipt.key, fingerprint });
      changed = true;
    }
  }
  return changed ? trim(next, limits.maxRecords) : undefined;
}

/**
 * 停放在一道题上的那一跑，回答交进会话排队：保留来源，带着那一跑的身份（`from`），像一跑留下没读到的那几条一样不占
 * App 直排的名额。以题号为键：同一道题交几次都只有这一条（补做、重复交都靠它），已经离开队列的也不再进来。
 */
export const answerInputId = (pendingId: string): string => `answer.${pendingId}`;

export function queueParkedAnswer(
  records: readonly InputRecord[],
  answer: { readonly inputId: string; readonly pendingId: string; readonly runId: string; readonly text: string; readonly atMs: number; readonly source: "person" | "peer";
    /** How the run that asked it ended. */ readonly code: string },
  limits: InputQueueLimits,
): readonly InputRecord[] | undefined {
  const key = answerInputId(answer.pendingId);
  if (records.some(record => record.id === answer.inputId)) return undefined;
  // A caller-supplied key is not the identity of an SDK-issued answer.
  const keyed = !firstByKey(records).has(key);
  const record: Queued = {
    id: answer.inputId,
    state: "queued",
    text: answer.text,
    source: answer.source,
    ...(keyed && { key, fingerprint: inputFingerprint(answer.text, answer.source, undefined) }),
    atMs: answer.atMs,
    acceptedAtMs: answer.atMs,
    from: { run: answer.runId, applied: false, endedBy: { state: "failed", code: answer.code } },
  };
  return trim([...records, record], limits.maxRecords);
}

/** 带进这一跑的那几条在账上的样子：同一个编号、标着带进来、开场即放进上下文。 */
export function carriedOpening(taken: readonly Queued[], startedAtMs: number): readonly ModelEvent[] {
  const prompts: ModelEvent[] = taken.map((one) => ({
    type: "prompt",
    role: "user",
    text: one.text,
    atMs: startedAtMs,
    ...(queuedAcceptedAt(one) === undefined ? {} : { acceptedAtMs: queuedAcceptedAt(one)! }),
    steerId: one.id,
    ...(one.source === "person" ? {} : { source: one.source }),
    ...(one.original === undefined ? {} : { original: snapshotInputOriginal(one.original, one.source, "SESSION_INPUT_INVALID")! }),
    ...(one.about === undefined ? {} : { about: one.about }),
    ...(one.key === undefined ? {} : { key: one.key }),
    carried: one.from === undefined ? {} : { from: one.from.run },
  }));
  return [...prompts, ...taken.map((one): ModelEvent => ({ type: "steer-applied", steerId: one.id }))];
}

/** Only an old direct queue record (never carried) can derive its origin from atMs. */
function queuedAcceptedAt(record: Queued): number | undefined {
  return record.acceptedAtMs ?? (record.from === undefined ? record.atMs : undefined);
}

function queuedView(record: Queued): QueuedInput {
  const acceptedAtMs = queuedAcceptedAt(record);
  return Object.freeze({
    inputId: record.id,
    text: record.text,
    source: record.source,
    ...(record.original === undefined ? {} : { original: snapshotInputOriginal(record.original, record.source, "SESSION_INPUT_INVALID")! }),
    ...(record.key === undefined ? {} : { key: record.key }),
    ...(record.about === undefined ? {} : { about: record.about }),
    atMs: record.atMs,
    ...(acceptedAtMs === undefined ? {} : { acceptedAtMs }),
    ...(record.from === undefined ? {} : { from: Object.freeze({ ...record.from }) }),
  });
}

/** A missing/trimmed record stays unknown; Run receipts remain the owner of delivered input content and status. */
export function locateInput(book: InputBook, inputId: string): SessionInputLocation | undefined {
  return locationOf(book.records.find(one => one.id === inputId), inputId);
}

function locationOf(record: InputRecord | undefined, inputId: string): SessionInputLocation | undefined {
  if (record === undefined) return undefined;
  if (record.state === "queued") return Object.freeze({ state: "queued", input: queuedView(record) });
  if (record.state === "withdrawn") return Object.freeze({ state: "withdrawn", inputId });
  return record.run ? Object.freeze({ state: "run", inputId, run: mintRef("run", record.run) }) : undefined;
}

export function inputQueueView(book: InputBook): InputQueueView {
  const queued: QueuedInput[] = [];
  const settled: SettledInput[] = [];
  for (const one of book.records) {
    if (one.state === "queued") queued.push(queuedView(one));
    else if (one.state === "carried" || one.state === "withdrawn") {
      settled.push(Object.freeze({
        inputId: one.id,
        outcome: one.state,
        ...(one.run === undefined ? {} : { run: one.run }),
        atMs: one.settledAtMs,
        ...(one.acceptedAtMs === undefined ? {} : { acceptedAtMs: one.acceptedAtMs }),
      }));
    }
  }
  return Object.freeze({ carry: book.carry, queued: Object.freeze(queued), settled: Object.freeze(settled) });
}

/** A queued answer is the sole state that can start a Run. The original input remains its identity. */
export function answerDisposition(inputId: string, place: SessionInputLocation | undefined, needsRecovery: boolean):
  { readonly status: "withdrawn" | "recovery-required"; readonly inputId: string } |
  { readonly status: "already-answered"; readonly carriedBy?: ExactRef<"run"> } | undefined {
  if (place?.state === "withdrawn") return { status: "withdrawn", inputId };
  if (place?.state === "run") return { status: "already-answered", carriedBy: place.run };
  if (!place) return needsRecovery ? { status: "recovery-required", inputId } : { status: "already-answered" };
  // Its id is fixed by the original pending. from.run describes the latest (possibly cancelled) carrier.
  return undefined;
}
