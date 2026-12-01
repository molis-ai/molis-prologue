import { BoardAttempts } from './taskboard-attempts.js';
import { BoardContinuations } from './taskboard-continuations.js';
import { DEFAULT_BOARD_LIMITS, type BoardLimits, type BoardRowStore, type TaskBoardStore } from './taskboard-contract.js';
import { BoardEditing } from './taskboard-editing.js';
import { BoardOwnership } from './taskboard-ownership.js';
import { BoardProgress } from './taskboard-progress.js';
import { BoardQueries } from './taskboard-queries.js';
import { BoardRepository } from './taskboard-repository.js';
import { BoardWaits } from './taskboard-waits.js';
export { BOARD_KEY_CHARS, DEFAULT_BOARD_LIMITS, describeAssignee, MAX_BOARD_INPUT_REFS, MAX_BOARD_PAGE, reportsFor } from './taskboard-contract.js';
export type { AgentCollaboration, AttemptState, BoardAssignee, BoardEvent, BoardLimits, BoardOpening, BoardReporter, BoardScope, Continuation, ContinuationClaim, ContinuationState, FailurePolicy, HumanPrincipal, NodeAttempt, NodeProposal, NodeReport, NodeState, RunBinding, RunEntry, StepPointer, StoredBoard, TaskBoard, TaskBoardStore, TaskNode, WaitSettlement } from './taskboard-contract.js';

/**
 * `limits`：这张表上每一次改图默认用的上界（装配根给的是 `config.orchestration.board`）；没给的栏用 `DEFAULT_BOARD_LIMITS`。
 * 单次调用带的 `limits` 盖过它。
 */
export function createTaskBoardStore(newId: () => string, store?: BoardRowStore, limits?: Partial<BoardLimits>): TaskBoardStore {
  const repository = new BoardRepository(newId, store, { ...DEFAULT_BOARD_LIMITS, ...limits });
  const editing = new BoardEditing(repository);
  const ownership = new BoardOwnership(repository);
  const progress = new BoardProgress(repository);
  const attempts = new BoardAttempts(repository);
  const waits = new BoardWaits(repository);
  const continuations = new BoardContinuations(repository);
  const queries = new BoardQueries(repository);
  return {
    hydrate: repository.hydrate, open: repository.open,
    add: editing.add,
    rewire: editing.rewire,
    reassign: ownership.reassign,
    handOver: ownership.handOver,
    retry: ownership.retry,
    abandonResume: ownership.abandonResume,
    resume: ownership.resume,
    cancelBoard: ownership.cancelBoard,
    report: progress.report,
    transition: progress.transition,
    beginAttempt: attempts.beginAttempt,
    bindAttempt: attempts.bindAttempt,
    settleAttempt: attempts.settleAttempt,
    reserveAttempt: attempts.reserveAttempt,
    armWait: waits.armWait,
    settleWait: waits.settleWait,
    claimContinuation: continuations.claimContinuation,
    releaseContinuation: continuations.releaseContinuation,
    beginContinuation: continuations.beginContinuation,
    get: queries.get,
    assignedTo: queries.assignedTo,
    assertScope: queries.assertScope,
    refs: queries.refs,
    attemptOf: queries.attemptOf,
    page: queries.page,
    subscribe: queries.subscribe,
  };
}
