import { createPrologueError, isPrologueError, type PrologueError } from "../../kernel/core/index.js";
import { isStorageSegment, OWNER_SEPARATOR, decodeMetadata, encodeMetadata, isPlainRecord, type StorageRecord } from "../../host/core/index.js";
import type { ScopedStorage } from "./scope.js";

const LEDGER_KIND = "idempotency";

/**
 * 幂等账。碰撞范围是**应用身份 × 命令种类 × 键**——身份那一维由
 * `ScopedStorage` 的前缀带上，命令种类和键在这里拼。
 *
 * 同一键同一内容再来一次：不新长一份，回上次的结果。
 * 同一键**不同**内容：冲突，不覆盖。分册说得很清楚，
 * 「同一键不同内容冲突」是这一块的完成门之一。
 *
 * **占住了就一定有出口。** 回调抛错时键自动放开，下一次照常重跑——
 * 除非它报「结果未知」：回调抛 `outcomeUnknown(...)`（App 的具名出口），或者 SDK 自己的
 * 「需对账」码（`*_RECONCILE_REQUIRED`）从回调里冒出来。那说明结果真的未知，键留在 `pending`。`pending` 由 App 在确认上一次已经结束后调
 * `releaseIdempotent` 放开；本 Runtime 里正在跑的键放不开。回调里真正改
 * 外界的动作各自走副作用链和它自己的对账，不靠这本账把整条命令永久锁住。
 */
export interface IdempotentOutcome<T> {
  readonly value: T;
  /** `true` 表示这次没有真跑，是把上次的结果回放出来。 */
  readonly replayed: boolean;
}

/** Read the original command without claiming it or executing its callback. */
export type IdempotentInspection<T> =
  | { readonly state: "absent" }
  | { readonly state: "pending" }
  | { readonly state: "completed"; readonly value: T };

interface LedgerEntry {
  readonly command: string;
  readonly key: string;
  readonly fingerprint: string;
  readonly state: "claimed" | "completed";
  readonly outcome?: unknown;
}

/** 只核读者要比的那一项。`outcome` 是什么都行——结果是 `undefined` 时落盘就没有这个字段。 */
const isLedgerEntry = (value: unknown): value is LedgerEntry =>
  isPlainRecord(value) && typeof value.command === "string" && typeof value.key === "string" &&
  typeof value.fingerprint === "string" && (value.state === "claimed" || value.state === "completed");

function completedOutcome(entry: LedgerEntry): unknown {
  if (entry.state === "claimed") {
    throw createPrologueError(
      "STORAGE_RECONCILE_REQUIRED",
      "This command key is already claimed but has no committed result; it was not executed again. " +
        "If no attempt is still running anywhere, release the key and run it again.",
    );
  }
  return entry.outcome;
}

/**
 * 本 Runtime 里正在跑的键（按存储实例分开，记次数：同一键并发进来的两次各记一次）。
 * `releaseIdempotent` 看它：放开一把还在跑的键，等于让同一条命令并发再跑一份。
 * 别的进程里在不在跑，SDK 看不见，那是 App 的判断。
 */
const running = new WeakMap<ScopedStorage, Map<string, number>>();

function markRunning(store: ScopedStorage, id: string): () => void {
  let held = running.get(store);
  if (held === undefined) {
    held = new Map();
    running.set(store, held);
  }
  const counts = held;
  counts.set(id, (counts.get(id) ?? 0) + 1);
  return () => {
    const left = (counts.get(id) ?? 1) - 1;
    if (left > 0) counts.set(id, left);
    else counts.delete(id);
  };
}

/**
 * 「这一次的结果不知道，别放开这把幂等键」——`runtime.idempotent` 回调里的具名出口。
 *
 * 回调做了一件改外界的事、却拿不到它成没成（连接断在回执之前、对方超时），就 `throw outcomeUnknown("…")`：
 * 原错照样交回，键留在 `pending`，同键再来报 `STORAGE_RECONCILE_REQUIRED`、不自动重做；App 核实之后用
 * `releaseIdempotent` 放开。错误码是 `EFFECT_RECONCILE_REQUIRED`（结果未知、需对账）。`message` 进 `safeMessage`，
 * 不要放密钥或正文。
 */
export function outcomeUnknown(message: string): PrologueError {
  return createPrologueError("EFFECT_RECONCILE_REQUIRED", message);
}

/**
 * 回调报「结果未知」时不放开键：那正是 `pending` 该表达的状态。认的是 SDK 自己的码（`isPrologueError` 只认闭集），
 * 即 `outcomeUnknown` 造的那个与 SDK 内部冒出来的 `*_RECONCILE_REQUIRED`；App 自己的错误对象带同名 `code` 不算。
 */
function leavesOutcomeUnknown(error: unknown): boolean {
  return isPrologueError(error) && error.code.endsWith("_RECONCILE_REQUIRED");
}

/**
 * SDK 自己的命令账，App 不能经公开入口写，也不能抹掉已完成的结果（单一写主人）。
 * `agent-start` 记的是 Agent 开跑解析，归 `startAgentRun`；它卡在 `pending` 或坏掉时
 * App 仍可放开（那是这把键唯一的出口），已完成的不行。
 */
const SDK_COMMANDS: ReadonlySet<string> = new Set(["agent-start"]);

export function isSdkCommand(command: string): boolean {
  return SDK_COMMANDS.has(command);
}

/** 公开入口进来的命令先过这一道：SDK 自己的命令账不让 App 写。 */
export function assertAppCommand(command: string): void {
  if (isSdkCommand(command)) {
    throw createPrologueError(
      "RUNTIME_OPTIONS_INVALID",
      `The "${command}" command ledger belongs to the SDK; use a different command name.`,
    );
  }
}

async function ledgerAddress(command: string, key: string) {
  const name = `v2.${command.length}.${command}.${key}`;
  const id = isStorageSegment(name) && !name.includes(OWNER_SEPARATOR) ? name : await privateRowAddress([command, key]);
  return { kind: LEDGER_KIND, id };
}

type ResultAddress = { readonly kind: string; readonly id: string };

async function openResult(store: ScopedStorage, address: ResultAddress, expected: StorageRecord): Promise<LedgerEntry> {
  const bytes = await store.readSecure(address);
  try {
    const after = await store.get(address);
    if (!after || after.tombstoned || expected.version !== after.version)
      throw createPrologueError("STORAGE_CONFLICT", "The saved result changed during the read.");
    let value: unknown;
    try { value = JSON.parse(new TextDecoder().decode(bytes)); } catch { value = undefined; }
    if (!isLedgerEntry(value) || value.state !== "completed")
      throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The saved result was not readable.");
    return value;
  } finally { bytes.fill(0); }
}

async function readEntry(store: ScopedStorage, input: { readonly command: string; readonly key: string }, encrypted?: ResultAddress): Promise<{
  readonly address: ResultAddress;
  readonly held: StorageRecord | undefined;
  readonly entry: LedgerEntry | undefined;
}> {
  const { command, key } = input;
  const address = encrypted ?? await ledgerAddress(command, key);
  const held = await store.get(address);
  if (held === undefined || held.tombstoned) {
    return { address, held, entry: undefined };
  }
  const entry = encrypted ? await openResult(store, encrypted, held) : decodeMetadata(held, isLedgerEntry, "idempotency ledger");
  if (entry.command !== command || entry.key !== key) {
    throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "This stored command identity cannot be verified; nothing was replayed or dispatched.");
  }
  return { address, held, entry };
}

export async function runIdempotent<T>(
  store: ScopedStorage,
  input: {
    readonly command: string;
    readonly key: string;
    /** 输入的内容指纹。同键不同指纹就是冲突。 */
    readonly fingerprint: string;
  },
  run: () => Promise<T>,
): Promise<IdempotentOutcome<T>> {
  input = { command: input.command, key: input.key, fingerprint: input.fingerprint };
  const { address: { id }, held, entry } = await readEntry(store, input);

  if (entry !== undefined) {
    if (entry.fingerprint !== input.fingerprint) {
      throw createPrologueError(
        "RUNTIME_IDEMPOTENCY_CONFLICT",
        `This idempotency key was already used for different input; it will not be overwritten.`,
      );
    }
    return { value: completedOutcome(entry) as T, replayed: true };
  }

  // 先记「在跑」再占位：占位一落盘就有人能看到 pending，那一刻放开必须已经被挡住。
  const done = markRunning(store, id);
  try {
    // 先占位再跑：同一键并发只让一个回调进门。
    const claim = await store.commit({
      kind: LEDGER_KIND,
      id,
      expectedVersion: held?.version ?? 0,
      metadata: encodeMetadata({ command: input.command, key: input.key, fingerprint: input.fingerprint, state: "claimed" } satisfies LedgerEntry),
    });
    let value: T;
    try {
      value = await run();
    } catch (error) {
      // 回调自己说了「没成」：放开这把键，下一次照常重跑。它说「结果未知」就
      // 留着 pending。放不开（存储也坏了）就照原样交回原错，键留在 pending，
      // 由 `releaseIdempotent` 收口。
      if (!leavesOutcomeUnknown(error)) {
        await store.remove({ kind: LEDGER_KIND, id, expectedVersion: claim.version }).catch(() => undefined);
      }
      throw error;
    }
    await store.commit({
      kind: LEDGER_KIND,
      id,
      expectedVersion: claim.version,
      metadata: encodeMetadata({ command: input.command, key: input.key, fingerprint: input.fingerprint, state: "completed", outcome: value } satisfies LedgerEntry),
    });
    return { value, replayed: false };
  } finally {
    done();
  }
}

/**
 * 记下一个**现成的值**：同一个键同一个指纹只记一次，之后回放它；不同指纹冲突。
 *
 * 和 `runIdempotent` 的分别只在「中间有没有事要做」：那边先占位、再跑回调、最后写完成，占位挡的是同键并发进门的第二个
 * 回调；这里值已经算好了，没有回调可挡，占位就是一笔白写——直接一笔写成「完成」。两笔同键撞上时存储的版本判定
 * （`STORAGE_CONFLICT`）只让一笔进，输的那一笔重读一次，按回放或冲突走。永远不留 `pending`，所以也没有要放开的键。
 */
export async function recordIdempotent<T>(
  store: ScopedStorage,
  input: {
    readonly command: string;
    readonly key: string;
    /** 输入的内容指纹。同键不同指纹就是冲突。 */
    readonly fingerprint: string;
  },
  value: T,
  encrypted?: ResultAddress,
  guard?: { beforeDispatch(): void; readonly stopWaiting?: AbortSignal },
): Promise<IdempotentOutcome<T>> {
  input = { command: input.command, key: input.key, fingerprint: input.fingerprint };
  const settledBy = (entry: LedgerEntry): IdempotentOutcome<T> => {
    if (entry.fingerprint !== input.fingerprint) {
      throw createPrologueError(
        "RUNTIME_IDEMPOTENCY_CONFLICT",
        `This idempotency key was already used for different input; it will not be overwritten.`,
      );
    }
    return { value: completedOutcome(entry) as T, replayed: true };
  };
  const { address, held, entry } = await readEntry(store, input, encrypted);
  if (entry !== undefined) return settledBy(entry);
  const completed: LedgerEntry = { command: input.command, key: input.key, fingerprint: input.fingerprint, state: "completed", outcome: value };
  let dispatched = false;
  const body = encrypted ? new TextEncoder().encode(JSON.stringify(completed)) : undefined;
  try {
    await store.commit({
      ...address,
      expectedVersion: held?.version ?? 0,
      metadata: body ? {} : encodeMetadata(completed),
      ...(body && { secureBody: body }),
    }, encrypted ? {
      ...(guard ?? { observeOnly: true as const }),
      beforeDispatch() { guard?.beforeDispatch(); dispatched = true; },
    } : undefined);
    return { value, replayed: false };
  } catch (error) {
    // A lost encrypted commit reply can also be settled by reading the stored winner.
    // Never substitute a replay for a failure at the application write guard.
    if (!dispatched && (encrypted || !isPrologueError(error) || error.code !== "STORAGE_CONFLICT")) throw error;
    const again = await readEntry(store, input, encrypted);
    if (again.entry === undefined) throw error;
    return settledBy(again.entry);
  } finally { body?.fill(0); }
}

/**
 * 按键找回上一次提交的结果。
 *
 * 没提交过、或者被墓碑掉了，都是 `undefined`——**不编一份**：一次
 * 「查不到」和一次「查到一份空的」在排查时是两件完全不同的事。
 */
export async function findIdempotent<T>(
  store: ScopedStorage,
  input: { readonly command: string; readonly key: string },
): Promise<T | undefined> {
  const { entry } = await readEntry(store, input);
  if (entry === undefined) {
    return undefined;
  }
  return completedOutcome(entry) as T;
}

export async function inspectIdempotent<T>(
  store: ScopedStorage,
  input: { readonly command: string; readonly key: string },
): Promise<IdempotentInspection<T>> {
  const { entry } = await readEntry(store, input);
  if (entry === undefined) return { state: "absent" };
  if (entry.state === "claimed") return { state: "pending" };
  return { state: "completed", value: entry.outcome as T };
}

/**
 * 放开一把键：之后同一键当作从没用过，下一次照常执行。
 *
 * 这是 `pending`（进程崩在回调中途、结果没存上、回调报了需对账）和读不出的
 * 坏条目的**出口**，由 App 在确认上一次已经结束后调用；放开已完成的键等于让
 * 下一次重新执行。本 Runtime 里这把键还在跑就拒绝（`RUNTIME_IDEMPOTENCY_CONFLICT`）；
 * 别的进程里还在不在跑，由 App 判断。键不在也算成功——放开是幂等的。
 *
 * `keepCompleted`：已完成的结果不许放（SDK 自己的命令账经公开入口放开时用）。
 */
export async function releaseIdempotent(
  store: ScopedStorage,
  input: { readonly command: string; readonly key: string },
  options: { readonly keepCompleted?: boolean } = {},
): Promise<void> {
  const { command, key } = input;
  const { id } = await ledgerAddress(command, key);
  const assertIdle = () => {
    if (running.get(store)?.has(id)) {
      throw createPrologueError("RUNTIME_IDEMPOTENCY_CONFLICT", "This command key is still running in this Runtime; it was not released.");
    }
  };
  assertIdle();
  const held = await store.get({ kind: LEDGER_KIND, id });
  assertIdle();
  if (held === undefined || held.tombstoned) return;
  if (options.keepCompleted === true && isLedgerEntry(held.metadata) && held.metadata.state === "completed"
    && held.metadata.command === command && held.metadata.key === key) {
    throw createPrologueError(
      "RUNTIME_OPTIONS_INVALID",
      `The "${command}" command ledger belongs to the SDK; only a pending or unreadable key can be released.`,
    );
  }
  await store.remove({ kind: LEDGER_KIND, id, expectedVersion: held.version });
}

/** Bounded address within a storage kind. The body still owns the actual identity. */
export async function privateRowAddress(key: string | readonly string[]) {
  const bytes = new TextEncoder().encode(JSON.stringify(key));
  try {
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
  } finally { bytes.fill(0); }
}

export function createPrivateResults<T>(store: ScopedStorage, kind: string) {
  const address = async (command: string, key: string) => ({ kind, id: await privateRowAddress([command, key]) });
  return {
    async get(command: string, key: string) {
      const target = await address(command, key);
      const { entry, held } = await readEntry(store, { command, key }, target);
      if (!entry || !held) return undefined;
      return { fingerprint: entry.fingerprint, value: completedOutcome(entry) as T,
        discard: () => store.remove({ ...target, expectedVersion: held.version }) };
    },
    async record(command: string, key: string, fingerprint: string, value: T,
      guard?: { beforeDispatch(): void; readonly stopWaiting?: AbortSignal }) {
      return recordIdempotent(store, { command, key, fingerprint }, value, await address(command, key), guard);
    },
  };
}
