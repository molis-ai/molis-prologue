import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { PrologueErrorCode } from "../../kernel/core/index.js";
import type { SubagentHandle } from "./subagent.js";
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
      ? ["  reconcile-required: a write in this subagent's tree has an unknown outcome (EFFECT_RECONCILE_REQUIRED); do not redo it until it is reconciled"]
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
}): void {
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
  const trimmed = input.text.trim();
  if (trimmed.length === 0) {
    throw createPrologueError("AGENT_CONTROL_INVALID", "A steer needs something to say.");
  }
  // 超长截断，不整条拒：前面那段照样送到，以 `…` 收尾看得出后面还有。
  held.controls.steer(boundedNote(trimmed, input.maxChars), input.when === "now");
}

/** 续跑用的两条登记动作：记一次新尝试、记它收工。放进一册好让登记表本体不继续长。 */
export function attemptRecorder<TEntry extends {
  handle: import("./subagent.js").SubagentHandle;
  report: import("./subagent.js").SubagentReport | undefined;
  live: boolean;
  durable: boolean;
  abandoned: boolean;
  controls: import("./subagent.js").SubagentControls;
}>(input: {
  readonly byRef: ReadonlyMap<string, TEntry>;
  readonly save: (entry: TEntry) => Promise<void>;
  readonly refresh: () => void;
  readonly ownerOf: (handle: import("./subagent.js").SubagentHandle) => string;
  readonly occupyRoot: (workspace: import("./subagent.js").SubagentHandle["workspace"], owner: string, shared?: boolean) => void;
  readonly releaseOccupied: (workspace: import("./subagent.js").SubagentHandle["workspace"], owner: string) => void;
  readonly emit?: (event: SubagentEvent) => void;
  /** 落盘失败、回滚到续跑之前：没有公开事件，只叫醒正在等的人重看一眼。 */
  readonly rolledBack?: () => void;
}) {
  return {
    async recordAttempt(ref: ExactRef<"subagent">, run: ExactRef<"run">, controls: import("./subagent.js").SubagentControls, renewedRoot?: ExactRef<"authorized-root">): Promise<void> {
      const entry = input.byRef.get(ref.id);
      if (entry === undefined) {
        throw createPrologueError("SUBAGENT_NOT_FOUND", `Subagent "${ref.id}" is not registered.`);
      }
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
      entry.handle = snapshotSubagentHandle({
        ...before,
        run,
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
      try {
        await input.save(entry);
      } catch (error) {
        entry.handle = before;
        entry.controls = prevControls;
        entry.report = prevReport;
        entry.live = prevLive;
        if (nextOccupied !== undefined && prevOccupied?.rootRef.id !== nextOccupied.rootRef.id) {
          input.releaseOccupied(nextOccupied, owner);
        }
        input.refresh();
        input.rolledBack?.();
        throw error;
      }
      if (prevOccupied !== undefined && nextOccupied !== undefined && prevOccupied.rootRef.id !== nextOccupied.rootRef.id) {
        input.releaseOccupied(prevOccupied, owner);
      }
      input.emit?.({ type: "continued", handle: entry.handle, run });
    },
    recordContinuationEnd(ref: ExactRef<"subagent">, report: import("./subagent.js").SubagentReport): void {
      const entry = input.byRef.get(ref.id);
      if (entry === undefined) return;
      entry.report = report;
      entry.live = false;
      input.refresh();
      input.emit?.({ type: "settled", handle: entry.handle, report });
      void input.save(entry).catch(() => undefined);
    },
    recordAuthority(ref: ExactRef<"subagent">, authority: import("./subagent-input.js").SubagentAuthority): void {
      const entry = input.byRef.get(ref.id);
      if (entry === undefined) return;
      entry.handle = snapshotSubagentHandle({ ...entry.handle, authority });
      input.refresh();
      void input.save(entry).catch(() => undefined);
    },
  };
}
