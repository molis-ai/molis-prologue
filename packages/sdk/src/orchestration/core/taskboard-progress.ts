import { isTerminal } from "./taskboard-contract.js";
import {
  createPrologueError
} from "../../kernel/core/index.js";
import { DEFAULT_BOARD_LIMITS, describeAssignee, inputRefs, reportsFor, type NodeReport, type NodeState, type TaskBoardStore, type TaskNode } from './taskboard-contract.js';
import { checkScope, draftOf, moveTo, staleness, view } from './taskboard-graph.js';
import type { BoardRepository } from './taskboard-repository.js';
export class BoardProgress {
  constructor(private readonly repository: Pick<BoardRepository, 'serially' | 'guard' | 'scope' | 'save' | 'announce' | 'heldOf'>) { }
  report: TaskBoardStore['report'] = async (input) => {
    const { serially, guard, save, announce } = this.repository;
    return serially(input.ref.id, async () => {
      const limits = input.limits ?? DEFAULT_BOARD_LIMITS;
      const held = guard(input.ref, input.expectedVersion, [input.nodeId]);
      checkScope(held, input.scope);
      const node = held.nodes.get(input.nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
      }
      if (isTerminal(node.state)) {
        // **终态之后不再收。** 再多一条进展，等于它的结论还能变。
        throw createPrologueError(
          "TASKBOARD_CONFLICT",
          `"${node.id}" is already ${node.state}; it takes no further progress.`,
        );
      }
      /*
       * **只报得了自己名下的。**
       *
       * 没绑档案的那一跑（`by` 是 `undefined`）报不了任何写着名字的
       * 节点：那时根本没有「我是谁」可比，而这一栏正是「这活归谁」。
       */
      if (input.override === true && input.human === undefined) {
        throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", "A report over the assignee must say which person decided.");
      }
      if (input.override !== true && !reportsFor(node.assignee, input)) {
        throw createPrologueError(
          "TASKBOARD_NOT_ASSIGNED",
          `"${node.id}" is assigned to ${describeAssignee(node.assignee)}; only its assignee reports on it.`,
        );
      }
      if (input.note.length < 1) {
        throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", "A progress note needs some text.");
      }
      if (input.note.length > limits.maxReportChars) {
        // **超了是失败，不是截断。** 图上留半句话，读的人不知道后面还有。
        throw createPrologueError(
          "TASKBOARD_PROPOSAL_INVALID",
          `That note is ${input.note.length} characters, over the limit of ${limits.maxReportChars}; ` +
          "shorten it, or put the long form behind a resource reference.",
        );
      }
      const inputs = inputRefs(input.inputs, `A report on "${node.id}"`);
      const report: NodeReport = {
        by: input.by, ...(input.session === undefined ? {} : { session: input.session }),
        ...(input.human === undefined ? {} : { human: input.human }), note: input.note, atMs: input.atMs,
        ...(inputs.length === 0 ? {} : { inputs })
      };
      // 满了丢最早的那条。**不是拒绝**——正在干活的那个不该因为
      // 「说过太多次」就再也报不上来。
      const kept = [...node.reports, report].slice(-limits.maxReportsPerNode);
      /*
       * 进展和状态是**同一次改动**：分两次的话，那条说明落下去之后
       * 版本就变了，紧跟着的状态转换会撞上自己刚造成的冲突。
       *
       * **状态先挪**，因为挪不动是明确失败（依赖没满足、终态回不去），
       * 而这一次要么两样都成、要么一样都不成。反过来的话，一次「从
       * ready 直接报成功」会被拒绝，却已经把那句说明留在了图上——版本
       * 没加、盘上没有，只有这个进程里多了一条谁也解释不了的进展。
       */
      // Reporting the state a node is already in ("still running", "still blocked") is progress, not a move:
      // the note is kept and the state is left alone. Refusing it lost the note and read like a version conflict.
      const moves = input.to !== undefined && input.to !== node.state;
      if (moves) {
        moveTo(held, node.id, input.to as NodeState, input.atMs);
      }
      held.nodes.set(node.id, { ...(held.nodes.get(node.id) as TaskNode), reports: kept });
      held.version += 1;
      await save(held);
      announce(held, { type: "node-reported", nodeId: node.id });
      if (moves) {
        announce(held, { type: "node-state", nodeId: node.id, to: input.to as NodeState });
      }
      return view(held);
    });
  };
  transition: TaskBoardStore['transition'] = async (input) => {
    const { serially, save, announce, heldOf } = this.repository;
    return serially(input.ref.id, async () => {
      const held = draftOf(heldOf(input.ref));
      // **带版本就核这一步在那之后有没有被改过**（P2k）：后写赢会静默丢掉一次转换。
      staleness(held, input.expectedVersion, [input.nodeId]);
      if (view(held).terminal) {
        // **终态图拒绝新的改图。**
        throw createPrologueError(
          "TASKBOARD_CONFLICT",
          "That board already reached a terminal state; it cannot be changed.",
        );
      }
      checkScope(held, input.scope);
      const node = held.nodes.get(input.nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `There is no node "${input.nodeId}".`);
      }
      moveTo(held, node.id, input.to, input.atMs);
      held.version += 1;
      // **落下去再返回**：写不下去是稳定错误，不是「改成功了但没存」。
      await save(held);
      announce(held, { type: "node-state", nodeId: input.nodeId, to: input.to });
      return view(held);
    });
  };
}
