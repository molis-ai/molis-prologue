import { createPrologueError, isPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { decodeMetadata } from "../../host/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";
import type { ScopedStorage } from "../../runtime/core/index.js";
import { deserializeEvents, serializeEvents } from "./export.js";
import { RUN_KIND, SESSION_KIND, isPersisted, runRecordId, secureBodyFor } from "./records.js";
import { discardRunBlockRange, discardRunBlocks, isUnfinishedRun, listDamagedSessionRunIds, listSessionRunRecords, readPersistedRun, readUnfinishedRun, runBlockFence, type RunGapReport } from "./run-journal.js";
import { isTerminalEventType } from "./run.js";
import { answerInputId, DEFAULT_INPUT_QUEUE_LIMITS, inputBookCommit, queueParkedAnswer, readInputBook, settleRunInputs, type InputQueueLimits, type InputRecord } from "./input-queue.js";

export type RunRecoveryOperation = Extract<ModelEvent, { type: "run-recovered" }>["operations"][number];
export interface InterruptedRun {
  readonly ref: ExactRef<"run">;
  readonly version: number;
  readonly startedAtMs: number | undefined;
  /**
   * 正常关机时停放在这道题上（崩溃留下的没有）。回答它走 `answerInterrupted`。`step` 是停放时这一跑绑着的板上一步：
   * 回答时这一步须还在、没结束、代次没变。
   */
  readonly parked?: {
    readonly pending: ExactRef<"pending">;
    readonly step?: { readonly board: ExactRef<"task-board">; readonly node: string; readonly generation: number };
  };
}
export interface RunRecoveryView extends InterruptedRun {
  readonly live: boolean;
  readonly operations: readonly RunRecoveryOperation[];
  readonly questions: NonNullable<Extract<ModelEvent, { type: "run-recovered" }>["questions"]>;
  readonly waiting: number;
  readonly blockers: readonly string[];
  readonly canClose: boolean;
  /** 停放的那道题还开着、没有拦截、名下没有结果未知的写（看 `operations`）：能回答，回答交给下一跑。 */
  readonly canAnswer: boolean;
}
/**
 * 这条会话名下一条读不出的 Run 记录（元数据读不出、归属对不上，或信封整个读不出）。它说不清有没有结束、事件是什么，所以
 * 不能照常收口；出口是 `recoverRun(session, ref, version)`：没有拦截（`canClose`）时把这一条墓碑掉（信封读不出时整条删掉，
 * 这时 `version` 是 `0`），它那一跑名下还在等的效果与等待照常收掉，结果未知的那几笔照常挡着（底线 #3）。
 */
export interface UnreadableRunView {
  readonly ref: ExactRef<"run">;
  /** 盘上的版本；信封读不出、没有版本时是 `0`。 */
  readonly version: number;
  readonly why: string;
  readonly blockers: readonly string[];
  readonly canClose: boolean;
}
export interface SessionRecoveryReport {
  readonly session: ExactRef<"session">;
  readonly runs: readonly RunRecoveryView[];
  /** 读不出的那几条 Run 记录（113-7 R4-10）。没有就不带。 */
  readonly unreadable?: readonly UnreadableRunView[];
}

/** 读不出的那一条：它是哪一跑（按盘上编号 `<会话>.<跑>` 认）、版本（信封读不出是 `0`）、为什么。 */
export interface UnreadableRun {
  readonly ref: ExactRef<"run">;
  readonly version: number;
  readonly why: string;
}

async function activeSession(store: ScopedStorage, ref: ExactRef<"session">) {
  if (ref.kind !== "session" || ref.revision !== 1) throw createPrologueError("SESSION_NOT_ACTIVE", "The session reference is not available for recovery.");
  const session = await store.get({ kind: SESSION_KIND, id: ref.id });
  if (!session || session.tombstoned || session.metadata.state !== "active") {
    throw createPrologueError("SESSION_NOT_ACTIVE", "Only a persisted active session can be recovered.");
  }
  return session;
}

/**
 * Read the owner's records; no side effects or model requests. 读不出或归属对不上的那一条不让整条会话收不了口：单独放进
 * `unreadable`（按盘上编号认是哪一跑），别的照常列（113-7 R4-10）。
 */
export async function interruptedRuns(store: ScopedStorage, session: ExactRef<"session">): Promise<{
  readonly runs: readonly InterruptedRun[]; readonly unreadable: readonly UnreadableRun[];
}> {
  await activeSession(store, session);
  const result: InterruptedRun[] = [];
  const unreadable: UnreadableRun[] = [];
  const prefix = `${session.id}.`;
  for (const id of await listDamagedSessionRunIds(store, session.id)) {
    unreadable.push({ ref: mintRef("run", id.slice(prefix.length)), version: 0, why: "Its stored record could not be read at all." });
  }
  for (const record of await listSessionRunRecords(store, session.id)) {
    if (record.tombstoned) continue;
    const held = readPersistedRun(record.metadata);
    if (!held || held.sessionId !== session.id || record.id !== runRecordId(session.id, held.runId)) {
      if (record.id.startsWith(prefix) && record.id.length > prefix.length) {
        unreadable.push({ ref: mintRef("run", record.id.slice(prefix.length)), version: record.version,
          why: held === undefined ? "Its stored identity could not be read; whether it ended is unknown." : "Its stored ownership cannot be verified." });
      }
      continue;
    }
    if (isUnfinishedRun(held)) {
      result.push({ ref: mintRef("run", held.runId), version: record.version, startedAtMs: held.startedAtMs,
        ...(held.parked === undefined ? {} : { parked: { pending: mintRef("pending", held.parked.pending),
          ...(held.parked.step === undefined ? {} : { step: { ...held.parked.step, board: mintRef("task-board", held.parked.step.board) } }) } }) });
    }
  }
  return { runs: result, unreadable };
}

/**
 * 读不出的那一条 Run 记录的出口：墓碑掉（信封读不出、没有版本时整条删掉）。只对还读不出的那一条做；读得出了照常收口，
 * 变过了重新查看。已去掉的记录仍可重试清理对应过程块。效果与等待由调用方先按查看时的结果收好。
 */
export async function dropUnreadableRun(input: {
  readonly store: ScopedStorage;
  readonly session: ExactRef<"session">;
  readonly run: ExactRef<"run">;
  readonly expectedVersion: number;
}): Promise<void> {
  await activeSession(input.store, input.session);
  const id = runRecordId(input.session.id, input.run.id);
  let record: Awaited<ReturnType<ScopedStorage["get"]>>;
  try {
    record = await input.store.get({ kind: RUN_KIND, id });
  } catch (error) {
    // 只有「这一条信封坏了」才整条删；存储一时读不了照实交回，不删。
    if (input.expectedVersion !== 0 || !isPrologueError(error) || error.code !== "STORAGE_RECONCILE_REQUIRED") throw error;
    await input.store.purge({ kind: RUN_KIND, id });
    await discardRunBlocks(input.store, input.session.id, input.run.id);
    return;
  }
  if (record === undefined || record.tombstoned) return;
  const held = readPersistedRun(record.metadata);
  if (held && held.sessionId === input.session.id && held.runId === input.run.id) {
    throw createPrologueError("RUN_NOT_REPLAYABLE", "This run's stored record is readable; close it the ordinary way.");
  }
  if (record.version !== input.expectedVersion) {
    throw createPrologueError("SESSION_HISTORY_UNAVAILABLE", "The run changed after inspection; inspect it again.");
  }
  await input.store.remove({ kind: RUN_KIND, id, expectedVersion: record.version });
  // 这一跑的过程块一起清掉：记录没了，它们不再有人读。
  await discardRunBlocks(input.store, input.session.id, input.run.id);
}

/** A closed run keeps no parking marker (it waits on nothing any more) and no progress watermark (it has no blocks). */
const withoutParked = (metadata: Readonly<Record<string, unknown>>): Record<string, unknown> => {
  const { parked: _parked, through: _through, nextBlock: _nextBlock, ...rest } = metadata;
  return rest;
};

/** Only composition supplies checked Effect facts; Session alone writes its records. */
export async function closeInterruptedRun(input: {
  readonly store: ScopedStorage;
  readonly session: ExactRef<"session">;
  readonly run: ExactRef<"run">;
  readonly expectedVersion: number;
  readonly atMs: number;
  readonly operations: readonly RunRecoveryOperation[];
  readonly questions?: RunRecoveryView["questions"];
  /**
   * 停放的那道题已经回答，答复保留本人或同伴来源，以题号为键，和终态同一笔进会话排队。
   * 正文由调用方按工具结果里渲染答案的那一段写好。
   */
  readonly answered?: { readonly pending: string; readonly text: string; readonly source: "person" | "peer" };
  /** 会话排队的上限。不给用模块默认。 */
  readonly inputLimits?: InputQueueLimits;
  /** 已存的过程块读到断口时报一次（只有起止号）。收口照样按读到的前缀做。 */
  readonly onGap?: RunGapReport;
}): Promise<void> {
  const session = await activeSession(input.store, input.session);
  if (input.run.kind !== "run" || input.run.revision !== 1) throw createPrologueError("RUN_NOT_REPLAYABLE", "The run reference does not match this recovery.");
  const id = runRecordId(input.session.id, input.run.id);
  const record = await input.store.get({ kind: RUN_KIND, id });
  if ((!record && input.expectedVersion === 0) ||
      (record?.tombstoned && record.version === input.expectedVersion + 1)) {
    await discardRunBlocks(input.store, session.id, input.run.id);
    return;
  }
  if (input.expectedVersion === 0)
    throw createPrologueError("RUN_NOT_REPLAYABLE", "A readable run cannot be discarded without its inspected version.");
  const held = record && readPersistedRun(record.metadata);
  if (!record || record.tombstoned || !held || held.sessionId !== input.session.id || held.runId !== input.run.id) {
    throw createPrologueError("RUN_NOT_REPLAYABLE", "The interrupted run does not belong to this session.");
  }
  if (!isUnfinishedRun(held)) {
    // 已终态的只解记录正文，不碰块：收口提交后、删块前崩溃留下的旧块不是断口。
    const bytes = await input.store.readSecure({ kind: RUN_KIND, id });
    let closed: readonly ModelEvent[];
    try { closed = deserializeEvents(new TextDecoder().decode(bytes)); } finally { bytes.fill(0); }
    if (closed.some(event => event.type === "run-recovered")) return;
    throw createPrologueError("RUN_NOT_REPLAYABLE", "A terminal run cannot be changed by recovery.");
  }
  // 未收场的这一跑：记录正文接上已存的过程块，并回这一条一起收口。
  const read = await readUnfinishedRun(input.store, input.session.id, input.run.id, input.onGap);
  if (read === undefined) throw createPrologueError("SESSION_HISTORY_UNAVAILABLE", "The run changed after inspection; inspect it again.");
  const opening = read.events;
  // The same end as a live run whose write nobody knows the outcome of.
  const ended = input.operations.some(operation => operation.outcome === "unknown")
    ? createPrologueError("EFFECT_RECONCILE_REQUIRED", "This run was interrupted while an operation was under way; whether it happened is unknown. It was not replayed and must be reconciled.")
    : createPrologueError("RUN_INTERRUPTED",
      "This run was interrupted. Its persisted event prefix and verified operation outcomes were preserved; an unreported tail or usage may still be missing. No operation was replayed.");
  const limits = input.inputLimits ?? DEFAULT_INPUT_QUEUE_LIMITS;
  const withAnswer = (records: readonly InputRecord[]) => input.answered === undefined ? undefined : queueParkedAnswer(records, {
    inputId: answerInputId(input.answered.pending), pendingId: input.answered.pending, runId: input.run.id, text: input.answered.text,
    source: input.answered.source, atMs: input.atMs, code: ended.code,
  }, limits);
  if (read.record.version !== input.expectedVersion || opening.some(event => isTerminalEventType(event.type))) {
    throw createPrologueError("SESSION_HISTORY_UNAVAILABLE", "The run changed after inspection; inspect it again.");
  }
  const questions = (input.questions ?? []).map(question => question.ref.id === input.answered?.pending ? { ...question, answered: true as const } : question);
  const events: ModelEvent[] = [...opening,
    { type: "run-recovered", atMs: input.atMs, transcript: "durable-prefix", operations: input.operations, questions },
    { type: "failed", error: ended },
  ];
  const metadata = decodeMetadata(session, isPersisted, "session");
  const runs = [...(metadata.runs ?? [])];
  if (!runs.includes(input.run.id)) runs.push(input.run.id);
  // 这一跑里没读到的补充，和记进目录同一笔进会话排队：收口不丢人说过的话，也不替人开下一跑。
  const inputs = await readInputBook(input.store, input.session.id);
  const unread = settleRunInputs(inputs.records, input.run.id, events, limits);
  const settled = withAnswer(unread ?? inputs.records) ?? unread;
  const queue = settled === undefined ? [] : inputBookCommit(input.session.id, inputs, { carry: inputs.carry, records: settled }).writes;
  const closing = [
    { kind: RUN_KIND, id, expectedVersion: read.record.version, metadata: { ...withoutParked(read.record.metadata), state: "failed" }, secureBody: new TextEncoder().encode(serializeEvents(events)) },
    { kind: SESSION_KIND, id: session.id, expectedVersion: session.version, metadata: { ...session.metadata, runs }, secureBody: secureBodyFor(session.id) },
    // 栅栏：占住下一块的块号，别处还在写的那一跑落不下下一块（会话层没有跨进程租约，这是收口这一侧能守的）。读到断口时不放：
    // 那个号可能正被接不上的坏块占着（CAS 新建只会一直冲突、永远收不了口），这时栅栏本来也挡不住写者；照读到的前缀收口。
    ...(read.gap ? [] : [runBlockFence(input.session.id, input.run.id, read.nextBlock)]),
  ];
  // Always persist queued unread inputs / handed-over answers before closing the run so a crash between batch items never loses them.
  await input.store.commitBatch([...queue, ...closing]);
  // 收口那一份已带全部事件；按块号删块（放了栅栏就留着它，断口处的坏块照删），删不掉的留给清除会话，读终态账时看不见它们。
  await discardRunBlockRange(input.store, input.session.id, input.run.id, read.nextBlock, read.gap ? undefined : read.nextBlock);
}
