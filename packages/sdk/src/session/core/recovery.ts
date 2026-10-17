import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { decodeMetadata } from "../../host/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";
import type { ScopedStorage } from "../../runtime/core/index.js";
import { deserializeEvents, serializeEvents } from "./export.js";
import { RUN_KIND, SESSION_KIND, isPersisted, runRecordId, secureBodyFor } from "./records.js";
import { isUnfinishedRun, listSessionRunRecords, readPersistedRun } from "./run-journal.js";
import { isTerminalEventType } from "./run.js";
import { DEFAULT_INPUT_QUEUE_LIMITS, inputBookCommit, queueParkedAnswer, readInputBook, settleRunInputs, type InputQueueLimits, type InputRecord } from "./input-queue.js";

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
  /** 停放的那道题还开着、没有拦截：能回答，回答交给下一跑。 */
  readonly canAnswer: boolean;
}
export interface SessionRecoveryReport {
  readonly session: ExactRef<"session">;
  readonly runs: readonly RunRecoveryView[];
}

async function activeSession(store: ScopedStorage, ref: ExactRef<"session">) {
  if (ref.kind !== "session" || ref.revision !== 1) throw createPrologueError("SESSION_NOT_ACTIVE", "The session reference is not available for recovery.");
  const session = await store.get({ kind: SESSION_KIND, id: ref.id });
  if (!session || session.tombstoned || session.metadata.state !== "active") {
    throw createPrologueError("SESSION_NOT_ACTIVE", "Only a persisted active session can be recovered.");
  }
  return session;
}

/** Read the owner's records; no side effects or model requests. */
export async function interruptedRuns(store: ScopedStorage, session: ExactRef<"session">): Promise<readonly InterruptedRun[]> {
  await activeSession(store, session);
  const result: InterruptedRun[] = [];
  for (const record of await listSessionRunRecords(store, session.id)) {
    if (record.tombstoned) continue;
    const held = readPersistedRun(record.metadata);
    if (!held || held.sessionId !== session.id || record.id !== runRecordId(session.id, held.runId)) {
      throw createPrologueError("SESSION_HISTORY_UNAVAILABLE", "A run's stored ownership cannot be verified.");
    }
    if (isUnfinishedRun(held)) {
      result.push({ ref: mintRef("run", held.runId), version: record.version, startedAtMs: held.startedAtMs,
        ...(held.parked === undefined ? {} : { parked: { pending: mintRef("pending", held.parked.pending),
          ...(held.parked.step === undefined ? {} : { step: { ...held.parked.step, board: mintRef("task-board", held.parked.step.board) } }) } }) });
    }
  }
  return result;
}

/** A closed run keeps no parking marker: it waits on nothing any more. */
const withoutParked = (metadata: Readonly<Record<string, unknown>>): Record<string, unknown> => {
  const { parked: _parked, ...rest } = metadata;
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
   * 停放的那道题已经回答：它在事件里记成已回答，回答的话以人的身份、以题号为键，和终态同一笔进会话排队。
   * 正文由调用方按工具结果里渲染答案的那一段写好。
   */
  readonly answered?: { readonly pending: string; readonly text: string };
  /** 会话排队的上限。不给用模块默认。 */
  readonly inputLimits?: InputQueueLimits;
}): Promise<void> {
  const session = await activeSession(input.store, input.session);
  if (input.run.kind !== "run" || input.run.revision !== 1) throw createPrologueError("RUN_NOT_REPLAYABLE", "The run reference does not match this recovery.");
  const id = runRecordId(input.session.id, input.run.id);
  const record = await input.store.get({ kind: RUN_KIND, id });
  const held = record && readPersistedRun(record.metadata);
  if (!record || record.tombstoned || !held || held.sessionId !== input.session.id || held.runId !== input.run.id) {
    throw createPrologueError("RUN_NOT_REPLAYABLE", "The interrupted run does not belong to this session.");
  }
  const bytes = await input.store.readSecure({ kind: RUN_KIND, id });
  const opening = deserializeEvents(new TextDecoder().decode(bytes));
  const limits = input.inputLimits ?? DEFAULT_INPUT_QUEUE_LIMITS;
  const withAnswer = (records: readonly InputRecord[]) => input.answered === undefined ? undefined : queueParkedAnswer(records, {
    inputId: `answer.${input.answered.pending}`, pendingId: input.answered.pending, runId: input.run.id, text: input.answered.text, atMs: input.atMs,
  }, limits);
  if (!isUnfinishedRun(held)) {
    if (opening.some(event => event.type === "run-recovered")) return;
    throw createPrologueError("RUN_NOT_REPLAYABLE", "A terminal run cannot be changed by recovery.");
  }
  if (record.version !== input.expectedVersion || opening.some(event => isTerminalEventType(event.type))) {
    throw createPrologueError("SESSION_HISTORY_UNAVAILABLE", "The run changed after inspection; inspect it again.");
  }
  if (input.operations.some(operation => operation.outcome === "unknown")) {
    throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "An operation still has an unknown outcome; the run was not closed.");
  }
  const transcript = held.progressVersion === 1 ? "durable-prefix" : "opening-only";
  const questions = (input.questions ?? []).map(question => question.ref.id === input.answered?.pending ? { ...question, answered: true as const } : question);
  const events: ModelEvent[] = [...opening,
    { type: "run-recovered", atMs: input.atMs, transcript, operations: input.operations, questions },
    { type: "failed", error: createPrologueError("RUN_INTERRUPTED", transcript === "durable-prefix"
      ? "This run was interrupted. Its persisted event prefix and verified operation outcomes were preserved; an unreported tail or usage may still be missing. No operation was replayed."
      : "This run was interrupted. Only its opening and independently verified operation outcomes were recovered; streaming output and usage are incomplete. No operation was replayed.") },
  ];
  const metadata = decodeMetadata(session, isPersisted, "session");
  const runs = [...(metadata.runs ?? [])];
  if (!runs.includes(input.run.id)) runs.push(input.run.id);
  // 这一跑里没读到的补充，和记进目录同一笔进会话排队：收口不丢人说过的话，也不替人开下一跑。
  const inputs = await readInputBook(input.store, input.session.id);
  const unread = settleRunInputs(inputs.records, input.run.id, events, limits);
  const settled = withAnswer(unread ?? inputs.records) ?? unread;
  const queue = settled === undefined ? [] : [inputBookCommit(input.session.id, { carry: inputs.carry, records: settled }, inputs.version)];
  const closing = [
    { kind: RUN_KIND, id, expectedVersion: record.version, metadata: { ...withoutParked(record.metadata), state: "failed" }, secureBody: new TextEncoder().encode(serializeEvents(events)) },
    { kind: SESSION_KIND, id: session.id, expectedVersion: session.version, metadata: { ...session.metadata, runs }, secureBody: secureBodyFor(session.id) },
  ];
  // Neither an orphan terminal record nor a dangling Session directory is published. A batch rolls back when a write fails
  // but a process can still die between its writes (Node and Tauri write in order), so a handed-over answer is queued first:
  // dying after it leaves the run parked with its answer queued, and the repair closes it without queueing it again.
  await input.store.commitBatch(input.answered === undefined ? [...closing, ...queue] : [...queue, ...closing]);
}
