/**
 * **重启后把板上没收场的尝试对账**（[统一协作合同](../../../../../docs/slices/taskboard-collaboration.md)「派出的崩溃恢复」）。
 *
 * 进程没了，板上还留着 `dispatching` / `running` 的尝试：它们的 Run 不会复活。这里只关账，不替节点定成败：
 *
 * - `running`、Run 还没有终态（被重启截断），**这次尝试底下有结果未知的写**（`unknownWritesCheck`：这一跑自己的，或尝试
 *   所在会话往下整棵子树——派出的孩子、孙辈，模型经 `session-create` / `session-fork` 建出的会话——里效果链上还开着、
 *   不是读的那几笔）：尝试记 `needs-reconciliation`（`RUN_INTERRUPTED`），节点若在 `running` 也进 `needs-reconciliation`，
 *   等人裁定（底线 #3：说不清做没做成的写不自动重做——重试这一步会让孙辈的发送再做一遍）。效果账读不全时说不清有没有，
 *   同样按这一条走。
 * - `running`、Run 还没有终态，**子树里没有结果未知的写**：尝试记 `settled`（`RUN_INTERRUPTED`），节点若在 `running` 回到
 *   `blocked`（没成功也没失败，不连带；`retry` / 改派收它），孩子没做完的步骤交还派出方（113-7 `OM-O10`：纯只读、纯流式
 *   中断不进对账）。
 * - `running`、Run 其实已经有终态（终态落盘了、收场那一笔没来得及写）：尝试记 `settled`；孩子没做完的步骤交还派出方。
 *   **这一支不动节点、也不看子树里有没有未知写**（本刀之前就是这样）：节点还在 `running` 就留在 `running`，孩子子树里
 *   要是还开着未知写，步骤照样交还。已知未做，见换包分片的 not-done。
 * - `dispatching`、没有 Run（意图上了板，进程在绑定之前就没了；绑定早于首个 Provider 请求，所以一个请求都没发过）：
 *   尝试记 `refused`（`DISPATCH_INTERRUPTED`），孩子没做完的步骤交还派出方，不自动重派。
 * - `running`、Run 停放在一道题上（正常关机时只在等人回答），题还开着或已回答、还没交出：不动。回答交出时收成 `settled`；
 *   题过期、被取消或不带答案关掉时按此刻的子树同前两条判（`releaseParkedRun`）。
 * - 查不清哪些 Run 没有终态：什么都不动，记一条 `collaboration-attempt-failed`，让人看得见。
 *
 * 交还派出方的规则和在线时一样：节点没结束、负责人是那次尝试的会话、它有父步骤且父步骤的负责人是另一个会话。
 *
 * **中途崩溃不卡死**：被截断的那两支先动节点（`running` → `blocked` / `needs-reconciliation`）、再交还、最后才收尝试；
 * 「Run 其实已有终态」与 `dispatching` 两支不动节点，先交还、再收尝试。尝试收场之前任何一笔写不下去或进程又没了，
 * 尝试还开着，下一次恢复按同一条路再走一遍（节点已经不在 `running` 就不再转，负责人已经换了就不再交还），所以被截断的
 * 尝试不会留下「节点 `running`、却没有开着的尝试」那种没人收的步骤。
 */

import type { AuditEntry } from "../../observability/core/index.js";
import { isPrologueError } from "../../kernel/core/index.js";
import type { ExactRef } from "../../kernel/core/index.js";
import type { Effect, EffectProposal } from "../../effect-policy/core/index.js";
import { sessionTreeDescendants, type SessionTreeEdge } from "./session-tree.js";
import type { NodeAttempt, TaskBoardStore, TaskNode } from "./taskboard.js";

/**
 * 结果未知的写挂在哪几跑上：效果链上还开着（`openEffects`）、不是读的那几笔的来源 Run。读说不清结果也不会改外界，
 * 不算（底线 #3 只管写）。
 */
export function runsWithUnknownWrites(open: readonly Effect[]): Set<string> {
  return new Set(open.filter((one) => one.proposal.kind !== "read").flatMap((one) => one.proposal.origin?.run ?? []));
}

/** 一次尝试（它的会话、它那一跑）底下有没有结果未知的写。 */
export type UnknownWritesCheck = (at: { readonly session: string; readonly run: string }) => boolean;

/**
 * 按此刻的效果账和会话树答「这次尝试底下有没有结果未知的写」：这一跑自己的，或尝试所在会话往下整棵子树（会话树的两种边：
 * 派出、模型新建）里任何一笔还开着、不是读的。效果账读不全（`effectRecoveryIssue`）说不清，一律算有。
 */
export function unknownWritesCheck(
  effects: {
    openEffects(): readonly { readonly proposal: Pick<EffectProposal, "kind" | "origin"> }[];
    readonly effectRecoveryIssue: Error | undefined;
  },
  edges: () => readonly SessionTreeEdge[],
): UnknownWritesCheck {
  return (at) => {
    if (effects.effectRecoveryIssue !== undefined) return true;
    const writes = effects.openEffects().filter((one) => one.proposal.kind !== "read");
    if (writes.length === 0) return false;
    const tree = sessionTreeDescendants(at.session, edges());
    return writes.some((one) => one.proposal.origin?.run === at.run || (one.proposal.origin?.session !== undefined && tree.has(one.proposal.origin.session)));
  };
}

interface AttemptRecoveryInput {
  readonly boards: TaskBoardStore;
  /** 还没有终态的 Run 编号；读不出来是 `"unknown"`。 */
  readonly unfinishedRunIds: ReadonlySet<string> | "unknown";
  /** 停放在一道题上的 Run（`run-parking.ts`）：它们的尝试不动，回答交出时收成 `settled`，不带答案关掉时同崩溃。 */
  readonly parkedRunIds?: ReadonlySet<string>;
  /** 被截断的跑只有这里答「有」（这一跑或它会话的子树里有结果未知的写，或效果账读不全）才进对账。 */
  readonly unknownWrites: UnknownWritesCheck;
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

/**
 * 一次被截断的尝试收场（重启时的孤儿和停放后不再等题的跑都走这里）。子树里有结果未知的写：节点还在 `running` 就进
 * `needs-reconciliation`，尝试记 `needs-reconciliation`（`RUN_INTERRUPTED`），等人裁定。没有：节点还在 `running` 就回
 * `blocked`，孩子没做完的步骤交还派出方，尝试记 `settled`（`RUN_INTERRUPTED`）。尝试最后收，所以中途断了下一次照样走完。
 */
export async function closeInterruptedAttempt(
  boards: TaskBoardStore,
  ref: ExactRef<"task-board">,
  nodeId: string,
  attempt: NodeAttempt,
  nowMs: number,
  unknownWrites: UnknownWritesCheck,
): Promise<void> {
  const held = attempt.run !== undefined && unknownWrites({ session: attempt.session.id, run: attempt.run.id });
  const to = held ? "needs-reconciliation" : "blocked";
  if (boards.get(ref).nodes.find((one) => one.id === nodeId)?.state === "running") {
    await boards.transition({ ref, nodeId, to });
  }
  if (!held) await handBack(boards, ref, nodeId, attempt, nowMs);
  await boards.settleAttempt({ ref, nodeId, attemptId: attempt.id, state: held ? "needs-reconciliation" : "settled", reason: { code: "RUN_INTERRUPTED" }, atMs: nowMs });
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
          await handBack(boards, ref, start.id, seen, nowMs);
          await settle("refused", "DISPATCH_INTERRUPTED", "never started; dispatch again under the same key");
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
          await closeInterruptedAttempt(boards, ref, start.id, seen, nowMs, input.unknownWrites);
        } else {
          await handBack(boards, ref, start.id, seen, nowMs);
          await settle("settled");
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
