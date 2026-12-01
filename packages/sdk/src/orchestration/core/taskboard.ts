import { BoardAttempts } from './taskboard-attempts.js';
import { BoardContinuations } from './taskboard-continuations.js';
import { DEFAULT_BOARD_LIMITS, type BoardLimits, type BoardRowStore, type RunBoard, type TaskBoardStore } from './taskboard-contract.js';
import { BoardEditing } from './taskboard-editing.js';
import { BoardOwnership } from './taskboard-ownership.js';
import { BoardProgress } from './taskboard-progress.js';
import { BoardQueries } from './taskboard-queries.js';
import { BoardRepository } from './taskboard-repository.js';
import { BoardWaits } from './taskboard-waits.js';
export { BOARD_KEY_CHARS, DEFAULT_BOARD_LIMITS, describeAssignee, MAX_BOARD_INPUT_REFS, MAX_BOARD_PAGE, reportsFor } from './taskboard-contract.js';
export type { AgentCollaboration, AttemptState, BoardAssignee, BoardEvent, BoardLimits, BoardOpening, BoardReporter, BoardScope, Continuation, ContinuationClaim, ContinuationState, FailurePolicy, HumanPrincipal, NodeAttempt, NodeProposal, NodeReport, NodeState, RunBinding, RunBoard, RunEntry, StepPointer, StoredBoard, TaskBoard, TaskBoardStore, TaskNode, WaitSettlement } from './taskboard-contract.js';

/**
 * 一张板存储，主流程那一面（`RunBoard`）。装配根建它、拿着它；给 App 的是 `appBoards(它)`。
 *
 * `limits`：这张表上每一次改图默认用的上界（装配根给的是 `config.orchestration.board`）；没给的栏用 `DEFAULT_BOARD_LIMITS`。
 * 单次调用带的 `limits` 盖过它。
 */
export function createRunBoard(newId: () => string, store?: BoardRowStore, limits?: Partial<BoardLimits>): RunBoard {
  const repository = new BoardRepository(newId, store, { ...DEFAULT_BOARD_LIMITS, ...limits });
  const editing = new BoardEditing(repository);
  const ownership = new BoardOwnership(repository);
  const progress = new BoardProgress(repository);
  const attempts = new BoardAttempts(repository);
  const waits = new BoardWaits(repository);
  const continuations = new BoardContinuations(repository);
  const queries = new BoardQueries(repository);
  return {
    ...appFace(repository, editing, ownership, progress, queries),
    hydrate: repository.hydrate,
    beginAttempt: attempts.beginAttempt,
    bindAttempt: attempts.bindAttempt,
    settleAttempt: attempts.settleAttempt,
    reserveAttempt: attempts.reserveAttempt,
    armWait: waits.armWait,
    settleWait: waits.settleWait,
    claimContinuation: continuations.claimContinuation,
    releaseContinuation: continuations.releaseContinuation,
    beginContinuation: continuations.beginContinuation,
    resume: ownership.resume,
    abandonResume: ownership.abandonResume,
    assertScope: queries.assertScope,
  };
}

function appFace(repository: BoardRepository, editing: BoardEditing, ownership: BoardOwnership, progress: BoardProgress, queries: BoardQueries): TaskBoardStore {
  return {
    open: repository.open,
    add: editing.add,
    rewire: editing.rewire,
    reassign: ownership.reassign,
    handOver: ownership.handOver,
    retry: ownership.retry,
    abandon: ownership.abandon,
    cancelBoard: ownership.cancelBoard,
    report: progress.report,
    transition: progress.transition,
    get: queries.get,
    assignedTo: queries.assignedTo,
    refs: queries.refs,
    attemptOf: queries.attemptOf,
    page: queries.page,
    subscribe: queries.subscribe,
  };
}

/**
 * 从主流程那一面收窄出 App 那一面：新的对象，只有 `TaskBoardStore` 的 15 个方法——主流程那 13 个在运行时就不在上面，
 * 不只是类型上看不见。
 */
export function appBoards(run: RunBoard): TaskBoardStore {
  return {
    open: run.open, add: run.add, rewire: run.rewire, reassign: run.reassign, handOver: run.handOver, retry: run.retry, abandon: run.abandon,
    cancelBoard: run.cancelBoard, report: run.report, transition: run.transition,
    get: run.get, assignedTo: run.assignedTo, refs: run.refs, attemptOf: run.attemptOf, page: run.page, subscribe: run.subscribe,
  };
}
