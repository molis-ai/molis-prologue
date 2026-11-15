/**
 * **重启后把板上没收场的尝试对账**（[统一协作合同](../../../../../docs/slices/taskboard-collaboration.md)「派出的崩溃恢复」）。
 *
 * 进程没了，板上还留着 `dispatching` / `running` 的尝试：它们的 Run 不会复活。这里只关账，不替节点做决定：
 *
 * - `running`、Run 还没有终态（被重启截断）：尝试记 `needs-reconciliation`（`RUN_INTERRUPTED`），节点若在 `running`
 *   也进 `needs-reconciliation`，等人裁定（和 Session 自己把这个 Run 标成待对账是同一件事，不另编一套）。
 * - `running`、Run 其实已经有终态（终态落盘了、收场那一笔没来得及写）：尝试记 `settled`；孩子没做完的步骤交还派出方。
 * - `dispatching`、没有 Run（意图上了板，进程在绑定之前就没了；绑定早于首个 Provider 请求，所以一个请求都没发过）：
 *   尝试记 `refused`（`DISPATCH_INTERRUPTED`），孩子没做完的步骤交还派出方，不自动重派。
 * - `running`、Run 停放在一道题上（正常关机时只在等人回答），题还开着或已回答、还没交出：不动。回答交出时收成 `settled`；
 *   题过期、被取消或不带答案关掉时同上面第一条（重开时过期的，装配根先把它从停放里去掉，就落到第一条）。
 * - 查不清哪些 Run 没有终态：什么都不动，记一条 `collaboration-attempt-failed`，让人看得见。
 *
 * 交还派出方的规则和在线时一样：节点没结束、负责人是那次尝试的会话、它有父步骤且父步骤的负责人是另一个会话。
 */

import type { AuditEntry } from "../../observability/core/index.js";
import { isPrologueError } from "../../kernel/core/index.js";
import type { ExactRef } from "../../kernel/core/index.js";
import type { NodeAttempt, TaskBoardStore, TaskNode } from "../../orchestration/core/index.js";

interface AttemptRecoveryInput {
  readonly boards: TaskBoardStore;
  /** 还没有终态的 Run 编号；读不出来是 `"unknown"`。 */
  readonly unfinishedRunIds: ReadonlySet<string> | "unknown";
  /** 停放在一道题上的 Run（`run-parking.ts`）：它们的尝试不动，回答交出时收成 `settled`，不带答案关掉时同崩溃。 */
  readonly parkedRunIds?: ReadonlySet<string>;
  readonly nowMs: number;
  readonly ledgerFailures: AuditEntry[];
}

const finished = (state: TaskNode["state"]): boolean => state === "succeeded" || state === "failed" || state === "cancelled";

/** 孩子没做完的步骤交还派出方（父步骤的负责人会话）；不满足规则就不动。 */
async function handBack(boards: TaskBoardStore, ref: ExactRef<"task-board">, nodeId: string, attempt: NodeAttempt, nowMs: number): Promise<void> {
  const board = boards.get(ref);
  const node = board.nodes.find((one) => one.id === nodeId);
  if (node === undefined || finished(node.state) || node.parent === undefined) return;
  if (node.assignee?.kind !== "session" || node.assignee.id !== attempt.session.id) return;
  const holder = board.nodes.find((one) => one.id === node.parent)?.assignee;
  if (holder?.kind !== "session" || holder.id === attempt.session.id) return;
  await boards.handOver({
    ref,
    nodeId,
    from: node.assignee,
    to: holder,
    note: "the run holding this step did not survive a restart; it is back with the one that dispatched it",
    atMs: nowMs,
  });
}

/** 一块板上的所有没收场的尝试。一条失败不挡后面的：记下来，继续。 */
async function recoverBoard(input: AttemptRecoveryInput, ref: ExactRef<"task-board">): Promise<void> {
  const { boards, unfinishedRunIds, nowMs } = input;
  for (const start of boards.get(ref).nodes) {
    for (const seen of start.attempts) {
      if (seen.state !== "dispatching" && seen.state !== "running") continue;
      const settle = async (state: "settled" | "refused" | "needs-reconciliation", reason?: string, note?: string): Promise<void> => {
        await boards.settleAttempt({
          ref,
                nodeId: start.id,
          attemptId: seen.id,
          state,
          ...(reason === undefined ? {} : { reason: { code: reason, ...(note === undefined ? {} : { note }) } }),
          atMs: nowMs,
        });
      };
      try {
        if (seen.state === "dispatching") {
          // Cut off before the child's run was out: nothing ran; the one that dispatched it may dispatch again under the same key.
          await settle("refused", "DISPATCH_INTERRUPTED", "never started; dispatch again under the same key");
          await handBack(boards, ref, start.id, seen, nowMs);
        } else if (seen.run === undefined || input.parkedRunIds?.has(seen.run.id) === true) {
          continue;
        } else if (unfinishedRunIds === "unknown") {
          input.ledgerFailures.push({
            seq: input.ledgerFailures.length + 1,
            kind: "collaboration-attempt-failed",
            detail: `attempt ${seen.id} on "${start.id}": the runs that have not ended could not be read, so it was left as it was`,
            code: "RECOVERY_UNKNOWN",
          });
        } else if (unfinishedRunIds.has(seen.run.id)) {
          await settle("needs-reconciliation", "RUN_INTERRUPTED");
          const board = boards.get(ref);
          if (board.nodes.find((one) => one.id === start.id)?.state === "running") {
            await boards.transition({ ref, nodeId: start.id, to: "needs-reconciliation" });
          }
        } else {
          await settle("settled");
          await handBack(boards, ref, start.id, seen, nowMs);
        }
      } catch (error) {
        input.ledgerFailures.push({
          seq: input.ledgerFailures.length + 1,
          kind: "collaboration-attempt-failed",
          detail: `attempt ${seen.id} on "${start.id}": ${(error as Error | undefined)?.message ?? "unknown reason"}`,
          ...(isPrologueError(error) ? { code: error.code } : {}),
        });
      }
    }
  }
}

/** 重启恢复里在子任务恢复之后调：逐块板关账。已经在恢复的板上再调一次不会再动任何东西。 */
export async function recoverAttempts(input: AttemptRecoveryInput): Promise<void> {
  for (const ref of input.boards.refs()) {
    if (input.boards.get(ref).terminal) continue;
    await recoverBoard(input, ref);
  }
}
