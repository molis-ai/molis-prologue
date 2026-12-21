import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { PrologueErrorCode } from "../../kernel/core/index.js";
import type { SubagentControls, SubagentHandle } from "./subagent.js";
import { subagentRow } from "./subagent-persistence.js";
import { snapshotSubagentHandle } from "./subagent-input.js";
import { boundedNote } from "./taskboard-contract.js";

export type SubagentTerminalState = "completed" | "failed" | "cancelled";

/**
 * 登记表上的状态。
 *
 * `reconcile-required` 是当前投影：该子 Session 仍有未知 Effect，或
 * 恢复后没有可靠 Run 终态。它**不是** `SubagentReport` 的终态——回报
 * 仍然只有三种已知收场。对账之后若有原终态，把手回到那三种。
 */
export type SubagentState = "running" | "reconcile-required" | SubagentTerminalState;

/**
 * Lifecycle events emitted by the subagent registry.
 *
 * Observers receive frozen snapshots of committed state transitions. Listener
 * errors are isolated and never affect dispatch, continuation, or settlement.
 */
export type SubagentEvent =
  | { readonly type: "admission"; readonly handle: SubagentHandle }
  | { readonly type: "started"; readonly handle: SubagentHandle }
  | { readonly type: "continued"; readonly handle: SubagentHandle; readonly run: ExactRef<"run"> }
  | { readonly type: "settled"; readonly handle: SubagentHandle; readonly report: SubagentReport }
  | { readonly type: "reconcile-required"; readonly handle: SubagentHandle };

export type SubagentListener = (event: SubagentEvent) => void;

export function createSubagentEventBus(): {
  readonly subscribe: (listener: SubagentListener) => () => void;
  readonly emit: (event: SubagentEvent) => void;
} {
  const listeners = new Set<SubagentListener>();
  return {
    subscribe(listener: SubagentListener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit(event: SubagentEvent): void {
      if (listeners.size === 0) return;
      const frozen = Object.freeze(event);
      for (const listener of [...listeners]) {
        try {
          listener(frozen);
        } catch {
          // Observer errors must not break registry state transitions.
        }
      }
    },
  };
}

/**
 * 父亲收回来的东西。
 *
 * **只有摘要、结构化结果、证据和引用。** 子对话原文、推理过程、大工具
 * 输出、路径和密钥不得灌进父亲的消息——父亲的窗口不是子任务的日志。
 */
export interface SubagentReport {
  readonly sessionRef: ExactRef<"session">;
  readonly state: SubagentTerminalState;
  readonly summary: string;
  readonly refs: readonly ExactRef<"resource">[];
  /**
   * 终态。
   *
   * **终态 ≠ 做对了 ≠ Goal 已满足。** 三件事分开——把它们混成一个
   * 布尔值是这一块最容易犯的错。
   */
  readonly terminal: boolean;
  /**
   * 终止时的稳定错误原因。历史事实，对账后不删改。
   * 当前还要不要对账不看这一项。
   */
  readonly error?: { readonly code: PrologueErrorCode };
  /**
   * 孩子收场那一刻，它的子树里（它自己或它派出的孩子）还有结果未知的写。只是收场那一刻的快照：真正挡住重做的是
   * 派出与执行时现查的那道门。`error` 照旧是它自己的收场原因。
   */
  readonly reconcileRequired?: true;
}

/** One result per attempt; continuing a child must not erase or suppress an earlier report. */
export function subagentReportKey(handle: Pick<SubagentHandle, "ref" | "run">): string {
  return `subagent-report:${handle.ref.id}:${handle.run.id}@${handle.run.revision}`;
}

/**
 * 一份回报说给模型听的那几行。**一处拼**：前台派出、等待、提醒、写回、
 * 叫醒说的是同一句话。
 *
 * **失败不回空。** 不管终态是什么都带 `resume: session … run …`——那是
 * 可续跑引用：父亲或 App 可以照着它转向、分叉、发信，而不是拿到一句
 * 「失败了」就没了下文。
 */
export function describeSubagentReport(
  handle: Pick<SubagentHandle, "ref" | "session" | "run" | "character" | "workspace">,
  report: SubagentReport,
): string {
  const who = handle.character === undefined ? "subagent" : `subagent ${handle.character.id}`;
  const state = report.error === undefined ? report.state : `${report.state} ${report.error.code}`;
  const where = handle.workspace === undefined ? "" : ` workspace ${handle.workspace.id}`;
  return [
    `${who} ${state}${where}: ${report.summary}`,
    `  resume: subagent ${handle.ref.id} session ${handle.session.id} run ${handle.run.id}`,
    ...(report.reconcileRequired === true
      ? ["  at settlement, reconcile-required: a write in this subagent's tree has an unknown outcome (EFFECT_RECONCILE_REQUIRED); do not redo it until it is reconciled"]
      : []),
    ...report.refs.map((ref) => `  resource ${ref.id}`),
  ].join("\n");
}


export function recoveredSubagentControls(
  report: SubagentReport | undefined,
): import("./subagent.js").SubagentControls {
  const notLive = (): never => {
    throw createPrologueError(
      "SUBAGENT_NOT_RUNNING",
      "That recovered subagent has no live control; a remote action cannot be cancelled or steered.",
    );
  };
  const settled =
    report === undefined
      ? Promise.reject(
          createPrologueError(
            "SUBAGENT_NOT_RUNNING",
            "That recovered subagent has no live control; waiting cannot invent a terminal report.",
          ),
        )
      : Promise.resolve(report);
  void settled.catch(() => undefined);
  return { settled, cancel: async () => notLive(), steer: () => notLive() };
}

export function steerRegisteredSubagent(input: {
  readonly entry: {
    readonly handle: SubagentHandle;
    readonly report: SubagentReport | undefined;
    readonly live: boolean;
    readonly controls: import("./subagent.js").SubagentControls;
  } | undefined;
  readonly owned: boolean;
  readonly refresh: () => void;
  readonly text: string;
  readonly when: "now" | "next";
  readonly maxChars: number;
}): Promise<{ readonly truncated: boolean }> {
  const held = input.entry;
  if (held === undefined || !input.owned) {
    throw createPrologueError("SUBAGENT_NOT_FOUND", "There is no subagent by that reference.");
  }
  input.refresh();
  if (held.report !== undefined || held.handle.state === "completed" || held.handle.state === "failed" || held.handle.state === "cancelled") {
    throw createPrologueError(
      "SUBAGENT_NOT_RUNNING",
      `That subagent already ended as ${held.handle.state}; it cannot be steered.`,
    );
  }
  if (!held.live) {
    throw createPrologueError(
      "SUBAGENT_NOT_RUNNING",
      "That recovered subagent has no live control; it cannot be steered.",
    );
  }
  if (held.handle.state !== "running") {
    throw createPrologueError(
      "SUBAGENT_NOT_RUNNING",
      `That subagent already ended as ${held.handle.state}; it cannot be steered.`,
    );
  }
  if (!input.text.trim()) {
    throw createPrologueError("AGENT_CONTROL_INVALID", "A steer needs something to say.");
  }
  const message = boundedNote(input.text, input.maxChars);
  const accepted = held.controls.steer(message, input.when === "now");
  return Promise.resolve(accepted).then(() => ({ truncated: message !== input.text }));
}

/** 续跑用的两条登记动作：记一次新尝试、记它收工。放进一册好让登记表本体不继续长。 */
export interface AttemptRegistration {
  readonly pending: Promise<void>;
  readonly row?: ReturnType<typeof subagentRow>;
  assertCurrent(): void;
  accept(controls: SubagentControls): void;
  decline(uncertain: boolean): void;
}

/** Historical flags belong to settled attempts. Live authorization never consults them. */
export function recordReport(entry: { handle: SubagentHandle; report: SubagentReport | undefined; uncertainAtEnd?: Set<string> }, report: SubagentReport) {
  entry.report = report;
  if (report.reconcileRequired) (entry.uncertainAtEnd ??= new Set()).add(entry.handle.run.id);
}

export function attemptRecorder<TEntry extends {
  withdrawal?: Promise<void> | "unconfirmed";
  uncertainAtEnd?: Set<string>;
  handle: import("./subagent.js").SubagentHandle;
  report: import("./subagent.js").SubagentReport | undefined;
  live: boolean;
  durable: boolean;
  abandoned: boolean;
  persistTail: Promise<void>;
  registered: boolean;
  controls: import("./subagent.js").SubagentControls;
}>(input: {
  readonly byRef: ReadonlyMap<string, TEntry>;
  readonly save: (entry: TEntry) => Promise<void>;
  readonly refresh: () => void;
  readonly depthOf: ((session: string) => number | undefined) | undefined;
  readonly ownerOf: (handle: import("./subagent.js").SubagentHandle) => string;
  readonly occupyRoot: (workspace: import("./subagent.js").SubagentHandle["workspace"], owner: string, shared?: boolean) => void;
  readonly releaseOccupied: (workspace: import("./subagent.js").SubagentHandle["workspace"], owner: string) => void;
  readonly emit?: (event: SubagentEvent) => void;
  /** 落盘失败、回滚到续跑之前：没有公开事件，只叫醒正在等的人重看一眼。 */
  readonly rolledBack?: () => void;
}) {
  // Registration spans session open, board resumption and persistent writes. One reservation per child and registry.
  const opening = new Set<string>();
  return {
    claimContinuation(ref: ExactRef<"subagent">): () => void {
      if (opening.has(ref.id)) throw createPrologueError("SUBAGENT_STILL_RUNNING", `Subagent "${ref.id}" is already being continued; wait for that attempt to start.`);
      opening.add(ref.id);
      return () => { opening.delete(ref.id); };
    },
    prepareAttempt(ref: ExactRef<"subagent">, run: ExactRef<"run">, controls: SubagentControls,
      renewedRoot?: ExactRef<"authorized-root">, roleRef?: ExactRef<"character">): AttemptRegistration {
      const entry = input.byRef.get(ref.id);
      if (entry === undefined) {
        throw createPrologueError("SUBAGENT_NOT_FOUND", `Subagent "${ref.id}" is not registered.`);
      }
      if (entry.withdrawal) throw createPrologueError("CANCELLED", "This reservation is being withdrawn.");
      const before = entry.handle;
      const prevControls = entry.controls;
      const prevReport = entry.report;
      const prevLive = entry.live;
      // Preserve `handle.workspace` as the immutable original dispatch binding; only `handle.root`
      // and live occupation move to `renewedRoot`.
      const prevOccupied =
        before.workspace === undefined
          ? undefined
          : { ...before.workspace, rootRef: before.root ?? before.workspace.rootRef };
      const nextOccupied =
        before.workspace === undefined
          ? undefined
          : { ...before.workspace, rootRef: renewedRoot ?? before.root ?? before.workspace.rootRef };
      const owner = input.ownerOf(before);
      input.occupyRoot(nextOccupied, owner, before.envelope?.sandbox === "read-only");
      const { runSession: _previousSession, queued: _reservation, ...current } = before;
      entry.handle = snapshotSubagentHandle({
        ...current,
        ...(before.queued && { unstartedRun: before.run.id }),
        run,
        ...(roleRef && { character: roleRef }),
        ...(renewedRoot === undefined ? {} : { root: renewedRoot }),
        attempts: Object.freeze([...(before.attempts ?? [before.run]), run]),
        state: "running" as const,
        // The step the new attempt holds on the board (a continuation moves it to a new generation, 113-7 G2).
        ...(controls.authority === undefined ? {} : { authority: controls.authority() }),
      });
      // The live control plane follows the new attempt: cancel/steer/wait must not keep pointing at the finished run.
      entry.controls = controls;
      entry.report = undefined;
      entry.live = true;
      entry.registered = false;
      const prepared = entry.handle;
      return {
        pending: entry.persistTail,
        ...(entry.durable && { row: subagentRow(prepared, undefined, entry.uncertainAtEnd, input.depthOf?.(before.session.id)) }),
        assertCurrent() {
          if (entry.handle !== prepared || entry.controls !== controls || entry.abandoned) {
            throw createPrologueError("SUBAGENT_NOT_RUNNING", "The prepared child attempt is no longer current.");
          }
        },
        accept(live) {
          entry.controls = live;
          entry.registered = true;
          if (prevOccupied && nextOccupied && prevOccupied.rootRef.id !== nextOccupied.rootRef.id) input.releaseOccupied(prevOccupied, owner);
          input.emit?.({ type: "continued", handle: prepared, run });
        },
        decline(uncertain) {
          if (uncertain) {
            // An atomic Run opening may exist. Keep its identity for recovery and never write an older row over it.
            entry.live = false;
            entry.registered = true;
            entry.controls = recoveredSubagentControls(undefined);
          } else {
            entry.handle = before;
            entry.controls = prevControls;
            entry.report = prevReport;
            entry.live = prevLive;
            entry.registered = true;
            if (nextOccupied && prevOccupied?.rootRef.id !== nextOccupied.rootRef.id) input.releaseOccupied(nextOccupied, owner);
          }
          input.refresh();
          input.rolledBack?.();
        },
      };
    },
    recordContinuationEnd(ref: ExactRef<"subagent">, run: ExactRef<"run">, report: SubagentReport,
      authority?: import("./subagent-input.js").SubagentAuthority): SubagentHandle | undefined {
      const entry = input.byRef.get(ref.id);
      if (!entry?.live || entry.abandoned || entry.handle.run.id !== run.id || entry.handle.run.revision !== run.revision) return;
      if (authority !== undefined) entry.handle = snapshotSubagentHandle({ ...entry.handle, authority });
      recordReport(entry, report);
      entry.live = false;
      input.refresh();
      const handle = entry.handle;
      void input.save(entry).catch(() => undefined);
      input.emit?.({ type: "settled", handle, report });
      return handle;
    },
    recordAuthority(ref: ExactRef<"subagent">, authority: import("./subagent-input.js").SubagentAuthority): void {
      const entry = input.byRef.get(ref.id);
      if (entry === undefined || entry.withdrawal) return;
      entry.handle = snapshotSubagentHandle({ ...entry.handle, authority });
      input.refresh();
      void input.save(entry).catch(() => undefined);
    },
  };
}
