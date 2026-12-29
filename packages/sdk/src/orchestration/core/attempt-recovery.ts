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
 * - `running`、Run 其实已经有终态（终态落盘了、收场那一笔没来得及写）：那一跑自己不会再写，但子树里可能还开着未知写，
 *   同样过 `unknownWritesCheck`（`closeEndedAttempt`）。有：节点还在 `running` 就进 `needs-reconciliation`，尝试记
 *   `needs-reconciliation`（`RUN_INTERRUPTED`），不交还（113-7 R4-10）。没有：尝试记 `settled`，孩子没做完的步骤交还派出方，
 *   节点不动。
 * - `settled` 且同一跑已取消、帮手还持有原代次未完成的步骤：进程可能断在尝试收场与步骤交还之间。沿用终态检查，只补交还或转待核对，保留原尝试。
 * - `dispatching`、没有 Run（意图上了板，进程在绑定之前就没了；绑定早于首个 Provider 请求，所以一个请求都没发过）：
 *   尝试记 `refused`（`DISPATCH_INTERRUPTED`），孩子没做完的步骤交还派出方，不自动重派。
 * - `running`、Run 停放在一道题上（正常关机时只在等人回答），题还开着或已回答、还没交出：不动。回答交出时收成 `settled`；
 *   题过期、被取消或不带答案关掉时按此刻的子树同前两条判（`releaseParkedRun`）。
 * - 查不清哪些 Run 没有终态：什么都不动，记一条 `collaboration-attempt-failed`，让人看得见。
 * - 续跑把一步交回孩子、一次尝试都还没开，进程就没了（任务板重构 T5）：那一跑不会再起来。按 `abandonResume` 放回续跑
 *   之前的样子（`restoreUnstartedResumes`），和在线时起跑被拒同一条路。
 *
 * 交还走在线的 handBackStep。派出方的步骤取自原授权，它可以隔着几层，不能把中间步骤的负责人当成派出方。
 *
 * **中途崩溃不卡死**：先动节点（`running` → `blocked` / `needs-reconciliation`）、再交还、最后才收尝试。尝试收场之前任何
 * 一笔写不下去或进程又没了，尝试还开着，下一次恢复按同一条路再走一遍（节点已经不在 `running` 就不再转，负责人已经换了就
 * 不再交还），所以被截断的尝试不会留下「节点 `running`、却没有开着的尝试」那种没人收的步骤。节点已经在
 * `needs-reconciliation` 的，尝试跟着它收，不因两次恢复之间判断翻转收得对不上；节点已经回了 `blocked`、此刻却查出未知写的，
 * 尝试仍按此刻收成 `needs-reconciliation`、不交还（`blocked` 转不进对账，宁可两边不一致也不交还一笔可能重做的写）。
 */

import type { AuditEntry } from "../../observability/core/index.js";
import { isPrologueError, redactPublicText } from "../../kernel/core/index.js";
import type { ExactRef } from "../../kernel/core/index.js";
import type { EffectProposal, UnreadableRecord } from "../../effect-policy/core/index.js";
import { sessionTreeView, type SessionTreeEdgeSource } from "./session-tree.js";
import { cancelledChildAttempt, handBackStep } from "./subagent-placement.js";
import { stillHeld, type NodeAttempt, type RunBoard } from "./taskboard-contract.js";
import type { SubagentRegistry } from "./subagent.js";

/** 一次尝试（它的会话、它那一跑）底下有没有结果未知的写。 */
export type UnknownWritesCheck = (at: { readonly session: string; readonly run: string }) => boolean;

/**
 * 按此刻的效果账和会话树答「这次尝试底下有没有结果未知的写」：这一跑自己的，或尝试所在会话往下整棵子树（会话树的两种边：
 * 派出、模型新建）里任何一笔还开着、不是读的。说不清的一律算有：效果账整本读不出（`effectRecoveryIssue`）；读不出的那一
 * 条效果可能是未知写（`unknownOutcome`），它在这棵子树里、或说不出归属；未知写所在的会话挂在哪儿读不出来（会话树那一行
 * 坏了，`edges.unplaced`）。
 */
interface UnknownWriteLedger {
  openEffects(): readonly { readonly proposal: Pick<EffectProposal, "kind" | "origin"> }[];
  readonly effectRecoveryIssue: Error | undefined;
  unreadableRecords?(): readonly UnreadableRecord[];
}

function openWriteOrigins(effects: UnknownWriteLedger, source: SessionTreeEdgeSource) {
  if (effects.effectRecoveryIssue !== undefined) return "any";
  const unreadable = (effects.unreadableRecords?.() ?? []).filter(one => one.unknownOutcome);
  if (unreadable.some(one => one.session === undefined)) return "any";
  const writes = effects.openEffects().filter(one => one.proposal.kind !== "read").map(one => one.proposal.origin ?? {});
  const origins = [...writes, ...unreadable];
  const tree = sessionTreeView(source);
  if (origins.some(one => one.session !== undefined && tree.unplaced(one.session))) return "any";
  return { origins, tree };
}

/** Registry projections and attempt recovery use the same live ledger and placement rules. */
export function unknownWriteSessions(effects: UnknownWriteLedger, edges: SessionTreeEdgeSource): ReadonlySet<string> | "any" {
  const current = openWriteOrigins(effects, edges);
  if (current === "any") return "any";
  return new Set(current.origins.flatMap(one => one.session === undefined ? [] : [one.session]));
}

export function unknownWritesCheck(effects: UnknownWriteLedger, edges: SessionTreeEdgeSource): UnknownWritesCheck {
  return at => {
    const current = openWriteOrigins(effects, edges);
    if (current === "any") return true;
    if (!current.origins.length) return false;
    const tree = current.tree.descendants(at.session);
    return current.origins.some(one => one.run === at.run || (one.session !== undefined && tree.has(one.session)));
  };
}

interface AttemptRecoveryInput {
  readonly boards: RunBoard;
  /** 还没有终态的 Run 编号；读不出来是 `"unknown"`。 */
  readonly unfinishedRunIds: ReadonlySet<string> | "unknown";
  /** 停放在一道题上的 Run（`run-parking.ts`）：它们的尝试不动，回答交出时收成 `settled`，不带答案关掉时同崩溃。 */
  readonly parkedRunIds?: ReadonlySet<string>;
  /** 被截断的跑只有这里答「有」（这一跑或它会话的子树里有结果未知的写，或效果账读不全）才进对账。 */
  readonly unknownWrites: UnknownWritesCheck;
  /**
   * 子任务登记表：放回一步时，那个孩子记下这一步的新一代（在线时 `abandonResume` 之后同样记），下一次续跑按它核。
   * 不给（只有板、没有子任务的地方）就只放回板上那一步。
   */
  readonly subagents?: Pick<SubagentRegistry, "linkForSession" | "recordAuthority" | "reportOf">;
  readonly nowMs: number;
  readonly ledgerFailures: AuditEntry[];
  readonly noteLedgerFailure?: (entry: Omit<AuditEntry, "seq">) => void;
}

function recordFailure(input: Pick<AttemptRecoveryInput, "ledgerFailures" | "noteLedgerFailure">, entry: Omit<AuditEntry, "seq">): void {
  if (input.noteLedgerFailure !== undefined) {
    input.noteLedgerFailure(entry);
    return;
  }
  const lastSeq = input.ledgerFailures.at(-1)?.seq ?? 0;
  input.ledgerFailures.push({ ...entry, seq: lastSeq + 1 });
  if (input.ledgerFailures.length > 256) {
    input.ledgerFailures.splice(0, input.ledgerFailures.length - 256);
  }
}

/** The recorded child must match the attempt, not just a session now working on the same board. */
function childAt(subagents: AttemptRecoveryInput["subagents"], ref: ExactRef<"task-board">, nodeId: string, attempt: NodeAttempt) {
  const child = subagents?.linkForSession(attempt.session.id, attempt.run?.id);
  const authority = child?.authority;
  if (child && authority?.board.id === ref.id && authority.node === nodeId && authority.generation === attempt.generation) {
    return { child, authority };
  }
}

/** 有原派出记录时，连同原授权交给在线归还逻辑。未登记的尝试只用任务板上的派出关系。 */
async function handBack(
  boards: RunBoard,
  ref: ExactRef<"task-board">,
  nodeId: string,
  attempt: NodeAttempt,
  nowMs: number,
  subagents?: AttemptRecoveryInput["subagents"],
): Promise<void> {
  const node = boards.get(ref).nodes.find(one => one.id === nodeId);
  if (!node || !stillHeld(node, attempt)) return;
  const dispatch = childAt(subagents, ref, nodeId, attempt);
  await handBackStep({
    boards: { store: boards, now: async () => nowMs }, ref,
    step: { node: nodeId, generation: attempt.generation }, child: attempt.session,
    above: dispatch?.authority.parentNode ?? node.parent,
    parentSession: dispatch?.child.parentSession ?? (node.parent === undefined ? attempt.origin?.session : undefined),
    onHandback(generation) {
      if (dispatch) subagents?.recordAuthority(dispatch.child.ref, { ...dispatch.authority, generation });
    },
  });
}

/**
 * 一次被截断的尝试收场（重启时的孤儿和停放后不再等题的跑都走这里）。子树里有结果未知的写：节点还在 `running` 就进
 * `needs-reconciliation`，尝试记 `needs-reconciliation`（`RUN_INTERRUPTED`），等人裁定。没有：节点还在 `running` 就回
 * `blocked`，孩子没做完的步骤交还派出方，尝试记 `settled`（`RUN_INTERRUPTED`）。尝试最后收，所以中途断了下一次照样走完。
 */
export async function closeInterruptedAttempt(
  boards: RunBoard,
  ref: ExactRef<"task-board">,
  nodeId: string,
  attempt: NodeAttempt,
  nowMs: number,
  unknownWrites: UnknownWritesCheck,
  subagents?: AttemptRecoveryInput["subagents"],
): Promise<void> {
  const node = boards.get(ref).nodes.find((one) => one.id === nodeId);
  // 上一次恢复已经把节点转进对账、尝试还没收就断了：这一次跟着节点收，不因此刻的判断翻转把两边收得对不上。
  const held = node?.state === "needs-reconciliation" ||
    (attempt.run !== undefined && unknownWrites({ session: attempt.session.id, run: attempt.run.id }));
  const to = held ? "needs-reconciliation" : "blocked";
  if (node?.state === "running") {
    await boards.transition({ ref, nodeId, to });
  }
  if (!held) await handBack(boards, ref, nodeId, attempt, nowMs, subagents);
  await boards.settleAttempt({ ref, nodeId, attemptId: attempt.id, state: held ? "needs-reconciliation" : "settled", reason: { code: "RUN_INTERRUPTED" }, atMs: nowMs });
}

/**
 * Run 其实已有终态（终态落盘了、收场那一笔没来得及写）的尝试收场。那一跑自己不会再写，但它会话往下的子树（孙辈、模型
 * 建出的会话）里可能还开着结果未知的写：有就和被截断的一样——节点还在 `running` 就进 `needs-reconciliation`、尝试记
 * `needs-reconciliation`、不交还（底线 #3：交还之后重试这一步会让那笔写再做一遍）；没有就交还派出方、尝试记 `settled`，
 * 节点不动。上一次恢复已经把节点转进对账的，同样跟着节点收。
 */
async function closeEndedAttempt(
  boards: RunBoard,
  ref: ExactRef<"task-board">,
  nodeId: string,
  attempt: NodeAttempt,
  nowMs: number,
  unknownWrites: UnknownWritesCheck,
  subagents?: AttemptRecoveryInput["subagents"],
): Promise<void> {
  const node = boards.get(ref).nodes.find((one) => one.id === nodeId);
  const held = node?.state === "needs-reconciliation" ||
    (attempt.run !== undefined && unknownWrites({ session: attempt.session.id, run: attempt.run.id }));
  if (!held) await handBack(boards, ref, nodeId, attempt, nowMs, subagents);
  else if (node?.state === "running") await boards.transition({ ref, nodeId, to: "needs-reconciliation" });
  // An already durable outcome keeps its original reason and time, including on a second restart.
  if (attempt.state === "settled") return;
  await boards.settleAttempt({
    ref, nodeId, attemptId: attempt.id, state: held ? "needs-reconciliation" : "settled",
    ...(held && { reason: { code: "RUN_INTERRUPTED" } }), atMs: nowMs,
  });
}

/** 一块板上的所有没收场的尝试。一条失败不挡后面的：记下来，继续。 */
async function recoverBoard(input: AttemptRecoveryInput, ref: ExactRef<"task-board">): Promise<void> {
  const { boards, unfinishedRunIds, nowMs } = input;
  for (const start of boards.get(ref).nodes) {
    for (const seen of start.attempts) {
      // Shutdown can stop between recording cancellation and returning the step. An answer
      // queued for a parked child also settles its attempt, but leaves the step with that child.
      if (seen.state === "settled") {
        if (start.state !== "running" && start.state !== "blocked" && start.state !== "ready") continue;
        if (seen !== start.attempts.at(-1) || !stillHeld(start, seen) || !seen.run) continue;
        const dispatch = childAt(input.subagents, ref, start.id, seen);
        if (!dispatch || !input.subagents || !cancelledChildAttempt(input.subagents, dispatch.child, seen)) continue;
      } else if (seen.state !== "dispatching" && seen.state !== "running") continue;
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
          await handBack(boards, ref, start.id, seen, nowMs, input.subagents);
          await settle("refused", "DISPATCH_INTERRUPTED", "never started; dispatch again under the same key");
        } else if (seen.run === undefined || input.parkedRunIds?.has(seen.run.id) === true) {
          continue;
        } else if (unfinishedRunIds === "unknown") {
          recordFailure(input, {
            kind: "collaboration-attempt-failed",
            detail: `attempt ${seen.id} on "${start.id}": the runs that have not ended could not be read, so it was left as it was`,
            code: "RECOVERY_UNKNOWN",
          });
        } else if (unfinishedRunIds.has(seen.run.id)) {
          if (seen.state === "running") await closeInterruptedAttempt(boards, ref, start.id, seen, nowMs, input.unknownWrites, input.subagents);
        } else {
          await closeEndedAttempt(boards, ref, start.id, seen, nowMs, input.unknownWrites, input.subagents);
        }
      } catch (error) {
        recordFailure(input, {
          kind: "collaboration-attempt-failed",
          detail: `attempt ${seen.id} on "${start.id}": ${redactPublicText((error as Error | undefined)?.message ?? "unknown reason")}`,
          ...(isPrologueError(error) ? { code: error.code } : {}),
        });
      }
    }
  }
}

/**
 * 续跑把一步交回孩子之后、起跑之前进程没了：那一跑不会再起来，这一步却停在「交回了孩子、没有尝试」，会挂住它上面的父步骤。
 * 按 `abandonResume` 放回续跑之前的样子（状态、负责人、结束时刻，只多一代和一条进展）——做成了的还是做成了。登记表里那个
 * 孩子记下这一步的新一代。放不回去的记一条，不挡后面的；记录还在，下一次恢复再放。
 */
async function restoreUnstartedResumes(input: AttemptRecoveryInput): Promise<void> {
  for (const { ref, nodeId, generation } of input.boards.unstartedResumes()) {
    try {
      const holder = input.boards.get(ref).nodes.find((one) => one.id === nodeId)?.assignee;
      await input.boards.abandonResume({ ref, nodeId, generation, note: "the continuation did not start before a restart", atMs: input.nowMs });
      const child = holder?.kind !== "session" ? undefined : input.subagents?.linkForSession(holder.id);
      if (child?.authority?.board.id === ref.id && child.authority.node === nodeId) {
        input.subagents?.recordAuthority(child.ref, { ...child.authority, generation });
      }
    } catch (error) {
      recordFailure(input, {
        kind: "collaboration-attempt-failed",
        detail: `the continuation that took "${nodeId}" never started and it could not be put back: ${redactPublicText((error as Error | undefined)?.message ?? "unknown reason")}`,
        ...(isPrologueError(error) ? { code: error.code } : {}),
      });
    }
  }
}

/** 重启恢复里在子任务恢复之后调：逐块板关账，再放回没起跑的续跑。已经在恢复的板上再调一次不会再动任何东西。 */
export async function recoverAttempts(input: AttemptRecoveryInput): Promise<void> {
  for (const ref of input.boards.refs()) {
    await recoverBoard(input, ref);
  }
  await restoreUnstartedResumes(input);
}
