/**
 * 把落盘的子任务关系读回来，并用原子 Run 的已提交事实对账。
 *
 * 登记表自己只是引用索引。终态以 Session/Run 账为准：能确认的写成 completed / failed / cancelled。
 * 原来活跃、却没有可靠终态的（进程没了时它还在跑、它的会话已经不在、它的历史读不出来）**收成失败**
 * （`RUN_INTERRUPTED`）：它不会自己复活，结果未知的写由效果链说——子树里还开着未知写，登记表投影照样是
 * `reconcile-required`（底线 #3），没有就不进对账，父会话不被一个没人能收口的孩子永远挡住（113-7 `OM-O02`）。
 * 落盘时已经记下终态的孩子照它的终态收，不因为会话没了或历史读不出来改判。效果账本身读不全时说不清有没有未知写，
 * 这几种仍不给回报、投影成对账。不调用 Provider，不执行工具，不自动重派。
 *
 * 同一份还握着派出前那道闸：关系没落盘之前，同一个子 Run 不能进
 * Provider / 工具。取消或起始提交失败要把闸放开，不能把驱动器挂住。
 */

import { createPrologueError, isPrologueError, mintRef, type ExactRef, type PrologueErrorCode } from "../../kernel/core/index.js";
import type { StoredSubagent } from "./subagent-persistence.js";
import type { SubagentHandle, SubagentRegistry, SubagentReport, SubagentState, SubagentTerminalState } from "./subagent.js";
import type { ModelEvent } from "../../model/core/index.js";
import { isTerminalEventType, type Session } from "../../session/core/index.js";

type ChildHistory = Pick<Session, "ref" | "replay">;

/**
 * 把 Session/Run 的终态事件收成子任务回报能持久化的那三种。
 *
 * 护栏绊停在 Run 上仍是独立终态；子任务落盘只有完成 / 失败 / 取消，
 * 所以它在回报里记成失败，不另开一本名单。
 */
export function subagentReportStateFromEvent(type: string): SubagentTerminalState | undefined {
  if (!isTerminalEventType(type)) {
    return undefined;
  }
  if (type === "completed" || type === "cancelled") {
    return type;
  }
  return "failed";
}

/** The parent's report covers only the last assistant answer. Keep it bounded even for long streaming runs. */
export function attemptReport(sessionRef: ExactRef<"session">, maxChars: number, uncertain?: () => boolean) {
  let text = "";
  let finished = false;
  function finish(state: SubagentTerminalState, code?: PrologueErrorCode): SubagentReport {
    finished = true;
    const summary = text.trimEnd() || `the subagent ended as ${state} without saying anything`;
    return Object.freeze({
      sessionRef, state, terminal: true as const, refs: Object.freeze([]), summary: summary.slice(0, maxChars),
      ...(code === undefined ? {} : { error: Object.freeze({ code }) }),
      ...(uncertain?.() === true ? { reconcileRequired: true as const } : {}),
    });
  }
  return {
    finish,
    observe(event: ModelEvent): SubagentReport | undefined {
      if (finished) return;
      if (event.type === "tool-call" || event.type === "steer-applied" || (event.type === "model-response-repair" && event.reason === "stop-held") ||
          (event.type === "objective-checked" && event.status === "continue")) text = "";
      if (event.type === "text-delta" && text.length < maxChars) {
        const delta = text.length ? event.text : event.text.trimStart();
        text += delta.slice(0, maxChars - text.length);
      }
      const state = subagentReportStateFromEvent(event.type);
      if (state) return finish(state, event.type === "failed" ? event.error.code : undefined);
    },
  };
}

/** The registration key must identify the same child before any parent index or run projection sees it. */
export function canRestoreSubagent(id: string, value: unknown): boolean {
  const row = value as StoredSubagent;
  if (!row || id !== row.id || typeof row.key !== "string" || typeof row.parent !== "string" ||
      !["running", "completed", "failed", "cancelled"].includes(row.state) ||
      (row.unstartedRun !== undefined && (row.attempts?.[0]?.id !== row.unstartedRun || (row.unstartedRun === row.runId && row.state !== "cancelled"))) ||
      (row.queued !== undefined && (typeof row.queued !== "string" || !row.queued.length || row.queued.length > 200 || row.state !== "running")) ||
      (row.depth !== undefined && (!Number.isSafeInteger(row.depth) || row.depth < 1)) ||
      (row.tools !== undefined && (!Array.isArray(row.tools) || row.tools.some(tool => typeof tool !== "string"))) ||
      (row.attempts !== undefined && (!Array.isArray(row.attempts) ||
        row.attempts.some(attempt => typeof attempt?.id !== "string" || !Number.isSafeInteger(attempt.revision))))) return false;
  if (row.packRole !== undefined && (!row.characterId || typeof row.packRole?.packId !== "string" ||
    !row.packRole.packId || typeof row.packRole.role !== "string" || !row.packRole.role)) return false;
  try { handleFrom(row, "reconcile-required"); return true; }
  catch { return false; }
}

function handleFrom(row: StoredSubagent, state: SubagentState): SubagentHandle {
  return Object.freeze({
    ...(row.unstartedRun && { unstartedRun: row.unstartedRun }),
    ref: mintRef("subagent", row.id),
    key: row.key,
    parent: row.parent,
    parentSession: mintRef("session", row.parentSessionId, row.parentSessionRevision),
    parentRun: mintRef("run", row.parentRunId, row.parentRunRevision),
    ...(row.runSessionId && { runSession: mintRef("session", row.runSessionId) }),
    session: mintRef("session", row.sessionId, row.sessionRevision),
    run: mintRef("run", row.runId, row.runRevision),
    ...(row.tools === undefined ? {} : { tools: Object.freeze([...row.tools]) }),
    ...(row.rootId === undefined
      ? {}
      : { root: mintRef("authorized-root", row.rootId, row.rootRevision === undefined ? 1 : row.rootRevision) }),
    ...(row.attempts === undefined ? {} : { attempts: Object.freeze(row.attempts.map((one) => mintRef("run", one.id, one.revision))) }),
    ...(row.envelope === undefined ? {} : { envelope: Object.freeze({ ...row.envelope, network: { ...row.envelope.network } }) }),
    ...(row.authority === undefined ? {} : { authority: Object.freeze({ ...row.authority, board: Object.freeze({ ...row.authority.board }) }) }),
    ...(row.packRole && { packRole: Object.freeze({ ...row.packRole }) }),
    ...(row.characterId === undefined
      ? {}
      : {
          character: mintRef(
            "character",
            row.characterId,
            row.characterRevision === undefined ? 1 : row.characterRevision,
          ),
        }),
    ...(row.workspaceId === undefined || row.workspaceRootId === undefined
      ? {}
      : {
          workspace: Object.freeze({
            id: row.workspaceId,
            rootRef: mintRef(
              "authorized-root",
              row.workspaceRootId,
              row.workspaceRootRevision === undefined ? 1 : row.workspaceRootRevision,
            ),
          }),
        }),
    state,
    startedAtMs: row.startedAtMs,
  });
}

/**
 * 哪几条 Run 还没走完。**`"unknown"` 是「那本账读不出来」**，不是空集。
 *
 * 两者分开是这一册的立场：空集说的是「都走完了」，而读不出来时那句话
 * 谁也不知道对不对。读不出来时每一行都去回放它自己那一跑，回放里没有终态就当作被截断。
 */
type UnfinishedRunIds = ReadonlySet<string> | "unknown";

function recoveredReport(
  row: StoredSubagent,
  state: SubagentTerminalState,
  summary: string,
  maxSummaryChars: number,
  error?: { readonly code: PrologueErrorCode },
): { readonly handle: SubagentHandle; readonly report: SubagentReport } {
  return {
    handle: handleFrom(row, state),
    report: {
      sessionRef: mintRef("session", row.runSessionId ?? row.sessionId, row.sessionRevision),
      state,
      summary: summary.slice(0, maxSummaryChars),
      refs: [],
      terminal: true,
      ...(error === undefined ? {} : { error }),
    },
  };
}

async function inspectRow(input: {
  readonly row: StoredSubagent;
  readonly openSession: (ref: ExactRef<"session">) => Promise<ChildHistory | undefined>;
  readonly unfinishedRunIds: UnfinishedRunIds;
  readonly maxSummaryChars: number;
  /**
   * 没有可靠终态的孩子收成失败。只在效果账读全了时给 `true`：那时子树里有没有未知写由效果链现查，投影说了算。
   * `false` 时不给回报（投影成对账），和以前一样。
   */
  readonly settleWithoutTerminal: boolean;
  /** 停放在一道题上的跑：还在等人回答，不当成被截断；回答交出、这一跑关掉时由 `refreshClosedSubagentRuns` 补终态。 */
  readonly parkedRunIds?: ReadonlySet<string>;
}): Promise<{
  readonly handle: SubagentHandle;
  readonly report?: SubagentReport;
}> {
  const { row, unfinishedRunIds, maxSummaryChars } = input;
  /** 落盘时已经记下的终态。**已终态的孩子不改判、不重放**：会话没了或历史读不出来，照它记下的收。 */
  const recorded: SubagentTerminalState | undefined = row.state === "running" ? undefined : row.state;
  if (row.unstartedRun === row.runId && recorded === "cancelled") {
    return recoveredReport(row, recorded, "The assignment was withdrawn before admission.", maxSummaryChars);
  }
  const interrupted = (why: string, code: PrologueErrorCode = "RUN_INTERRUPTED") => {
    if (recorded !== undefined) {
      return recoveredReport(row, recorded, `the subagent ended as ${recorded}; ${why}`, maxSummaryChars);
    }
    if (!input.settleWithoutTerminal) {
      return { handle: handleFrom(row, "reconcile-required") };
    }
    return recoveredReport(
      row,
      "failed",
      `the subagent's outcome could not be read (${why}); it may have done part of the work — look at what it left before continuing it or dispatching anything again`,
      maxSummaryChars,
      { code },
    );
  };
  // Parked on a question (`run-parking.ts`): not cut off — it waits for an answer, and closing it fills the terminal in.
  if (recorded === undefined && input.parkedRunIds?.has(row.runId) === true) {
    return { handle: handleFrom(row, "reconcile-required") };
  }
  if (recorded === undefined && unfinishedRunIds !== "unknown" && unfinishedRunIds.has(row.runId)) {
    if (row.queued && input.settleWithoutTerminal) {
      const closed = recoveredReport(row, "failed", "The child was still awaiting admission.", maxSummaryChars);
      return { ...closed, handle: Object.freeze({ ...closed.handle, queued: row.queued }) };
    }
    return interrupted("it was cut off when the process stopped");
  }
  let child: ChildHistory | undefined;
  try {
    child = await input.openSession(mintRef("session", row.runSessionId ?? row.sessionId, row.sessionRevision));
  } catch (error) {
    return interrupted("its session could not be opened", isPrologueError(error) ? error.code : "RUN_INTERRUPTED");
  }
  if (child === undefined) {
    return interrupted("its session is no longer there");
  }
  const runRef = mintRef("run", row.runId, row.runRevision);
  let events: readonly ModelEvent[];
  try {
    events = await child.replay(runRef);
  } catch (error) {
    return interrupted("its history could not be read", isPrologueError(error) ? error.code : "RUN_NOT_REPLAYABLE");
  }
  const summary = attemptReport(child.ref, maxSummaryChars,
    () => events.some(event => event.type === "run-recovered" && event.operations.some(operation => operation.outcome === "unknown")));
  for (const event of events) {
    const report = summary.observe(event);
    if (report) {
      const handle = handleFrom(row, report.state);
      return { handle: row.queued && event.type === "failed" && event.error.code === "RUN_INTERRUPTED" && input.settleWithoutTerminal
        ? Object.freeze({ ...handle, queued: row.queued }) : handle, report };
    }
  }
  if (recorded === undefined) return interrupted("it was cut off when the process stopped");
  return { handle: handleFrom(row, recorded), report: summary.finish(recorded) };
}

/**
 * A subtask whose interrupted run was just closed by recovery: read its outcome again.
 *
 * At startup such a child is `reconcile-required` because its run had no terminal event. Closing the run writes
 * one, but the registry only reads rows at startup — so without this the parent session stays blocked ("an
 * unsettled side effect") until the next restart, even though the person already reconciled it.
 */
export async function refreshClosedSubagentRuns(input: {
  readonly rows: readonly StoredSubagent[];
  readonly registry: Pick<SubagentRegistry, "reportOf" | "recoverTerminal">;
  readonly openSession: (ref: ExactRef<"session">) => Promise<ChildHistory | undefined>;
  readonly maxSummaryChars: number;
  readonly sessionId: string;
}): Promise<void> {
  for (const row of input.rows) {
    if (row.sessionId !== input.sessionId || input.registry.reportOf(mintRef("subagent", row.id))) continue;
    // Only a terminal the run now has counts here: history still unreadable gives no report, as before.
    const inspected = await inspectRow({ row, openSession: input.openSession, unfinishedRunIds: new Set(), maxSummaryChars: input.maxSummaryChars, settleWithoutTerminal: false });
    if (inspected.report) input.registry.recoverTerminal(inspected.handle, inspected.report);
  }
}

export async function recoverSubagents(input: {
  readonly rows: readonly StoredSubagent[];
  readonly restore: SubagentRegistry["restore"];
  readonly openSession: (ref: ExactRef<"session">) => Promise<ChildHistory | undefined>;
  readonly unfinishedRunIds: UnfinishedRunIds;
  readonly maxSummaryChars: number;
  /**
   * 效果账读全了（没有恢复问题）。是：没有可靠终态的孩子收成失败，未知写由投影现查；否：它们不给回报、投影成对账。
   */
  readonly effectsReadable: boolean;
  /** 停放在一道题上的跑（`ParkedRuns`）：它们的孩子不收成失败，等回答交出。 */
  readonly parkedRunIds?: ReadonlySet<string>;
  /** Rebuild the in-process lineage depth map for each stored child (child of a child is one deeper). */
  readonly noteDepth?: (sessionId: string, depth: number) => void;
}): Promise<void> {
  if (input.noteDepth) {
    const parents = new Map(input.rows.map(row => [row.sessionId, row]));
    const depths = new Map<string, number>();
    for (const { sessionId } of input.rows) {
      if (!depths.has(sessionId)) {
        const path: string[] = [];
        const visited = new Map<string, number>();
        let id = sessionId;
        while (parents.has(id) && !depths.has(id)) {
          const cycle = visited.get(id);
          if (cycle !== undefined) {
            // Preserve the conservative repeated-node depth for every member of a damaged cycle.
            const depth = path.length - cycle + 1;
            for (const member of path.splice(cycle)) depths.set(member, depth);
            break;
          }
          visited.set(id, path.length);
          path.push(id);
          id = parents.get(id)!.parentSessionId;
        }
        let depth = depths.get(id) ?? 0;
        while (path.length) {
          const child = path.pop()!;
          depth = Math.max(depth + 1, parents.get(child)!.depth ?? 0);
          depths.set(child, depth);
        }
      }
      input.noteDepth(sessionId, depths.get(sessionId)!);
    }
  }
  const inspected = await mapBounded(input.rows, RECOVERY_READS, (row) => inspectRow({
    row,
    openSession: input.openSession,
    unfinishedRunIds: input.unfinishedRunIds,
    maxSummaryChars: input.maxSummaryChars,
    settleWithoutTerminal: input.effectsReadable,
    ...(input.parkedRunIds === undefined ? {} : { parkedRunIds: input.parkedRunIds }),
  }));
  for (const [index, one] of inspected.entries()) {
    const uncertainAtEnd = input.rows[index]?.attempts?.flatMap(run => run.reconcileRequired === true ? [run.id] : []) ?? [];
    // Closed while its write was unknown, and no row says so yet: what its parent is told asks here.
    if (one.report?.reconcileRequired && !uncertainAtEnd.includes(one.handle.run.id)) uncertainAtEnd.push(one.handle.run.id);
    const report = one.report && uncertainAtEnd.includes(one.handle.run.id)
      ? Object.freeze({ ...one.report, reconcileRequired: true as const }) : one.report;
    input.restore({
      handle: one.handle, uncertainAtEnd,
      ...(report === undefined ? {} : { report }),
      live: false,
    });
  }
}

/**
 * 恢复时同时在读的孩子历史最多几条。只为不在启动那一下把几百个会话的读同时压给 Host（文件句柄、内存），不是业务上限：
 * 多少个孩子都会读完，只是分批。
 */
const RECOVERY_READS = 8;

/** 按顺序交回每一条的结果；同时在跑的不超过 `width`。 */
async function mapBounded<T, R>(items: readonly T[], width: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++;
      out[index] = await work(items[index] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, lane));
  return out;
}

/**
 * 同一个子 Run 在关系落盘之前不许进 Provider。
 *
 * 闸按子 Session 认：派出时 fork 之后立刻挂上，驱动器在出网前等它，
 * 起始提交成功再放行。取消或提交失败必须 abort，否则驱动器会一直等。
 */
export interface ChildStartBarrier {
  hold(sessionId: string): void;
  wait(sessionId: string): Promise<void>;
  release(sessionId: string): void;
  abort(sessionId: string, reason?: unknown): void;
}

interface HeldStart {
  readonly wait: Promise<void>;
  release(): void;
  abort(reason?: unknown): void;
}

export function createChildStartBarrier(): ChildStartBarrier {
  const held = new Map<string, HeldStart>();

  const gate = (sessionId: string): HeldStart => {
    const existing = held.get(sessionId);
    if (existing !== undefined) {
      return existing;
    }
    let settle: () => void = () => undefined;
    let fail: (reason: unknown) => void = () => undefined;
    let closed = false;
    const wait = new Promise<void>((resolve, reject) => {
      settle = resolve;
      fail = reject;
    });
    void wait.catch(() => undefined);
    const created: HeldStart = {
      wait,
      release() {
        if (closed) {
          return;
        }
        closed = true;
        held.delete(sessionId);
        settle();
      },
      abort(reason) {
        if (closed) {
          return;
        }
        closed = true;
        held.delete(sessionId);
        fail(
          reason ??
            createPrologueError(
              "SUBAGENT_NOT_RUNNING",
              "That child was aborted before its relationship was committed.",
            ),
        );
      },
    };
    held.set(sessionId, created);
    return created;
  };

  return {
    hold(sessionId): void {
      gate(sessionId);
    },
    async wait(sessionId): Promise<void> {
      const current = held.get(sessionId);
      if (current === undefined) {
        return;
      }
      await current.wait;
    },
    release(sessionId): void {
      held.get(sessionId)?.release();
    },
    abort(sessionId, reason): void {
      held.get(sessionId)?.abort(reason);
    },
  };
}
