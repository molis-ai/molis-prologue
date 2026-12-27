import { BoardAttempts } from './taskboard-attempts.js';
import { BoardContinuations } from './taskboard-continuations.js';
import { transferSession } from './taskboard-session.js';
import { DEFAULT_BOARD_LIMITS, type BoardLimits, type BoardRowStore, type RunBoard, type TaskBoardStore } from './taskboard-contract.js';
import { BoardEditing } from './taskboard-editing.js';
import { BoardOwnership } from './taskboard-ownership.js';
import { BoardProgress } from './taskboard-progress.js';
import { BoardQueries } from './taskboard-queries.js';
import { BoardRepository } from './taskboard-repository.js';
import { BoardWaits } from './taskboard-waits.js';
export { BOARD_KEY_CHARS, DEFAULT_BOARD_LIMITS, describeAssignee, MAX_BOARD_INPUT_REFS, reportsFor } from './taskboard-contract.js';
export type { AgentCollaboration, AttemptState, BoardAssignee, BoardEvent, BoardLimits, BoardOpening, BoardReporter, BoardRunStamp, BoardScope, Continuation, ContinuationClaim, ContinuationState, FailurePolicy, HumanPrincipal, NodeAttempt, NodeAttemptReceipt, NodeProposal, NodeReport, NodeState, RunBinding, RunBoard, RunEntry, StepPointer, StoredBoardRow, TaskBoard, TaskBoardStore, TaskNode, WaitSettlement } from './taskboard-contract.js';

/**
 * 一张板存储，主流程那一面（`RunBoard`）。装配根建它、拿着它；给 App 的是 `appBoards(它)`。
 *
 * `limits`：这张表上每一次改图默认用的上界（装配根给的是 `config.orchestration.board`）；没给的栏用 `DEFAULT_BOARD_LIMITS`。
 * 单次调用带的 `limits` 盖过它。
 *
 * `watched`：一张板上哪几步正被还在等的等待以步骤条件盯着（装配根从等待登记答）。给了 `keepFinished` 的板裁已结束的
 * 步骤时留下它们，直到那个等待看见它们怎么结束的；没给就没有这一条。
 *
 * `unsettled`：上一次真的跑过一步的（`last`）底下还有结果未知的写、而现在来开它的会话（`next`）不在同一棵会话树里
 * （装配根从效果账和会话树答）。是的话开不了这一步，见 `beginAttempt`；没给就没有这一条。
 */
export function createRunBoard(newId: () => string, store?: BoardRowStore, limits?: Partial<BoardLimits>,
  watched?: (board: string) => ReadonlySet<string>,
  unsettled?: (last: { readonly session: string; readonly run: string }, next: string) => boolean): RunBoard {
  const repository = new BoardRepository(newId, store, { ...DEFAULT_BOARD_LIMITS, ...limits }, watched);
  const editing = new BoardEditing(repository);
  const ownership = new BoardOwnership(repository);
  const progress = new BoardProgress(repository);
  const attempts = new BoardAttempts(repository, unsettled);
  const waits = new BoardWaits(repository);
  const continuations = new BoardContinuations(repository);
  const queries = new BoardQueries(repository);
  return {
    transferSession: input => transferSession(repository, input),
    assertSessionIdle: id => repository.sessions.assertIdle(id),
    open: repository.open,
    add: editing.add,
    rewire: editing.rewire,
    reassign: ownership.reassign,
    handOver: ownership.handOver,
    retry: ownership.retry,
    abandon: ownership.abandon,
    cancelBoard: ownership.cancelBoard,
    exclusiveBoards: repository.exclusiveBoards,
    removeExclusive: repository.removeExclusive,
    remove: repository.remove,
    report: progress.report,
    transition: progress.transition,
    get: queries.get,
    assignedTo: queries.assignedTo,
    refs: queries.refs,
    attemptOf: queries.attemptOf,
    page: queries.page,
    subscribe: queries.subscribe,
    hydrate: repository.hydrate,
    beginAttempt: attempts.beginAttempt,
    bindAttempt: attempts.bindAttempt,
    recordReceipt: attempts.recordReceipt,
    settleAttempt: attempts.settleAttempt,
    reserveAttempt: attempts.reserveAttempt,
    armWait: waits.armWait,
    settleWait: waits.settleWait,
    claimContinuation: continuations.claimContinuation,
    releaseContinuation: continuations.releaseContinuation,
    beginContinuation: continuations.beginContinuation,
    resume: ownership.resume,
    abandonResume: ownership.abandonResume,
    unstartedResumes: queries.unstartedResumes,
    canDeliverWait: queries.canDeliverWait,
    assertScope: queries.assertScope,
  };
}

/**
 * App 那一面的方法，**只在这里列一次**：`appBoards` 按它收窄，少列一个 `TaskBoardStore` 的方法或多列一个别的，都过不了类型检查。
 */
const APP_FACE = [
  "open", "add", "rewire", "reassign", "handOver", "retry", "abandon", "cancelBoard", "remove", "report", "transition",
  "get", "assignedTo", "refs", "attemptOf", "page", "subscribe",
] as const satisfies readonly (keyof TaskBoardStore)[];

/**
 * 从主流程那一面收窄出 App 那一面：新的对象，只有 `TaskBoardStore` 的方法——主流程那几个在运行时就不在上面，
 * 不只是类型上看不见。
 */
export function appBoards(run: RunBoard, ready?: () => void): TaskBoardStore {
  const face: TaskBoardStore = {
    open(input) { ready?.(); return run.open(input); },
    add(input) { ready?.(); return run.add(input); },
    rewire(input) { ready?.(); return run.rewire(input); },
    reassign(input) { ready?.(); return run.reassign(input); },
    handOver(input) { ready?.(); return run.handOver(input); },
    retry(input) { ready?.(); return run.retry(input); },
    abandon(input) { ready?.(); return run.abandon(input); },
    cancelBoard(input) { ready?.(); return run.cancelBoard(input); },
    remove(input) { ready?.(); return run.remove(input); },
    report(input) { ready?.(); return run.report(input); },
    transition(input) { ready?.(); return run.transition(input); },
    get: run.get,
    assignedTo: run.assignedTo,
    refs: run.refs,
    attemptOf: run.attemptOf,
    page: run.page,
    subscribe: run.subscribe,
  };
  void APP_FACE;
  return Object.freeze(face);
}
