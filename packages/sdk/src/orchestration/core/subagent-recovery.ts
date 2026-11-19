/**
 * 把落盘的子任务关系读回来，并用原子 Run 的已提交事实对账。
 *
 * 登记表自己只是引用索引。终态以 Session/Run 账为准：能确认的写成
 * completed / failed / cancelled；原来活跃但没有可靠终态的写成
 * reconcile-required。不调用 Provider，不执行工具，不自动重派。
 *
 * 同一份还握着派出前那道闸：关系没落盘之前，同一个子 Run 不能进
 * Provider / 工具。取消或起始提交失败要把闸放开，不能把驱动器挂住。
 */

import { createPrologueError, isPrologueError, mintRef, type ExactRef, type PrologueErrorCode } from "../../kernel/core/index.js";
import type { StoredSubagent } from "./subagent-persistence.js";
import type { SubagentHandle, SubagentRegistry, SubagentReport, SubagentState, SubagentTerminalState } from "./subagent.js";
import type { ModelEvent } from "../../model/core/index.js";
import { isTerminalEventType, type Session } from "../../session/core/index.js";

/**
 * 把 Session/Run 的终态事件收成子任务回报能持久化的那三种。
 *
 * 熔断、护栏绊停在 Run 上仍是独立终态；子任务落盘只有完成 / 失败 / 取消，
 * 所以后两种在回报里记成失败，不另开一本名单。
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

function lastTerminal(events: readonly ModelEvent[]): SubagentTerminalState | undefined {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event === undefined) {
      continue;
    }
    const held = subagentReportStateFromEvent(event.type);
    if (held !== undefined) {
      return held;
    }
  }
  return undefined;
}

function historicalReportError(
  events: readonly ModelEvent[],
): { readonly code: PrologueErrorCode } | undefined {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event?.type !== "failed") {
      continue;
    }
    return { code: event.error.code };
  }
  return undefined;
}


function boundedSummary(
  events: readonly ModelEvent[],
  state: SubagentTerminalState,
  maxChars: number,
): string {
  let text = "";
  for (const event of events) {
    if (event.type === "text-delta") {
      text += event.text;
    }
  }
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return `the subagent ended as ${state} without saying anything`;
  }
  return trimmed.slice(0, maxChars);
}

function handleFrom(row: StoredSubagent, state: SubagentState): SubagentHandle {
  return Object.freeze({
    ref: mintRef("subagent", row.id),
    key: row.key,
    parent: row.parent,
    parentSession: mintRef("session", row.parentSessionId, row.parentSessionRevision),
    parentRun: mintRef("run", row.parentRunId, row.parentRunRevision),
    session: mintRef("session", row.sessionId, row.sessionRevision),
    run: mintRef("run", row.runId, row.runRevision),
    ...(row.tools === undefined ? {} : { tools: Object.freeze([...row.tools]) }),
    ...(row.rootId === undefined
      ? {}
      : { root: mintRef("authorized-root", row.rootId, row.rootRevision === undefined ? 1 : row.rootRevision) }),
    ...(row.attempts === undefined ? {} : { attempts: Object.freeze(row.attempts.map((one) => mintRef("run", one.id, one.revision))) }),
    ...(row.envelope === undefined ? {} : { envelope: Object.freeze({ ...row.envelope, network: { ...row.envelope.network } }) }),
    ...(row.authority === undefined ? {} : { authority: Object.freeze({ ...row.authority, board: Object.freeze({ ...row.authority.board }) }) }),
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
 * 谁也不知道对不对。混成一个值，一次索引损坏就会把还在跑的子任务全部
 * 判成已完成。
 */
type UnfinishedRunIds = ReadonlySet<string> | "unknown";

async function inspectRow(input: {
  readonly row: StoredSubagent;
  readonly openSession: (ref: ExactRef<"session">) => Promise<Session | undefined>;
  readonly unfinishedRunIds: UnfinishedRunIds;
  readonly maxSummaryChars: number;
}): Promise<{
  readonly handle: SubagentHandle;
  readonly report?: SubagentReport;
}> {
  const { row, unfinishedRunIds, maxSummaryChars } = input;
  /*
   * **读不出来那本账，就是每一笔都说不清。**
   *
   * 和下面每一条失败路径同一个方向：说不清就 `reconcile-required`。
   * 当成空集会把还在跑的那几个子任务都判成已完成——那正是「查不到」
   * 和「没有打开」混作一谈。
   */
  if (unfinishedRunIds === "unknown" || unfinishedRunIds.has(row.runId)) {
    return { handle: handleFrom(row, "reconcile-required") };
  }
  const child = await input.openSession(mintRef("session", row.sessionId, row.sessionRevision));
  if (child === undefined) {
    return { handle: handleFrom(row, "reconcile-required") };
  }
  const runRef = mintRef("run", row.runId, row.runRevision);
  let events: readonly ModelEvent[];
  try {
    events = await child.replay(runRef);
  } catch (error) {
    if (isPrologueError(error) && error.code === "RUN_NOT_REPLAYABLE") {
      return { handle: handleFrom(row, "reconcile-required") };
    }
    return { handle: handleFrom(row, "reconcile-required") };
  }
  const terminal = lastTerminal(events);
  if (terminal === undefined) {
    return { handle: handleFrom(row, "reconcile-required") };
  }
  const error = historicalReportError(events);
  const report: SubagentReport = {
    sessionRef: child.ref,
    state: terminal,
    summary: boundedSummary(events, terminal, maxSummaryChars),
    refs: [],
    terminal: true,
    ...(error === undefined ? {} : { error }),
  };
  return { handle: handleFrom(row, terminal), report };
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
  readonly openSession: (ref: ExactRef<"session">) => Promise<Session | undefined>;
  readonly maxSummaryChars: number;
  readonly sessionId: string;
}): Promise<void> {
  for (const row of input.rows) {
    if (row.sessionId !== input.sessionId || input.registry.reportOf(mintRef("subagent", row.id))) continue;
    const inspected = await inspectRow({ row, openSession: input.openSession, unfinishedRunIds: new Set(), maxSummaryChars: input.maxSummaryChars });
    if (inspected.report) input.registry.recoverTerminal(inspected.handle, inspected.report);
  }
}

export async function recoverSubagents(input: {
  readonly rows: readonly StoredSubagent[];
  readonly restore: SubagentRegistry["restore"];
  readonly openSession: (ref: ExactRef<"session">) => Promise<Session | undefined>;
  readonly unfinishedRunIds: UnfinishedRunIds;
  readonly maxSummaryChars: number;
  /** Rebuild the in-process lineage depth map for each stored child (child of a child is one deeper). */
  readonly noteDepth?: (sessionId: string, depth: number) => void;
}): Promise<void> {
  const byChildSession = new Map(input.rows.map((row) => [row.sessionId, row]));
  const depthOf = (row: StoredSubagent, seen: ReadonlySet<string>): number => {
    if (seen.has(row.sessionId)) return 1;
    const parent = byChildSession.get(row.parentSessionId);
    return parent === undefined ? 1 : depthOf(parent, new Set([...seen, row.sessionId])) + 1;
  };
  for (const row of input.rows) {
    input.noteDepth?.(row.sessionId, depthOf(row, new Set()));
    const inspected = await inspectRow({
      row,
      openSession: input.openSession,
      unfinishedRunIds: input.unfinishedRunIds,
      maxSummaryChars: input.maxSummaryChars,
    });
    input.restore({
      handle: inspected.handle,
      ...(inspected.report === undefined ? {} : { report: inspected.report }),
      live: false,
    });
  }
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
