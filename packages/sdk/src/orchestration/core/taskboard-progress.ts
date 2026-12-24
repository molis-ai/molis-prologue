import { isTerminal } from "./taskboard-contract.js";
import {
  createPrologueError
} from "../../kernel/core/index.js";
import { boundedNote, describeAssignee, inputRefs, reportsFor, type NodeReport, type NodeState, type TaskBoardStore, type TaskNode } from './taskboard-contract.js';
import { checkScope, draftOf, moveTo, staleness, view } from './taskboard-graph.js';
import type { BoardRepository } from './taskboard-repository.js';
export class BoardProgress {
  constructor(private readonly repository: Pick<BoardRepository, 'serially' | 'guard' | 'scope' | 'save' | 'announce' | 'heldOf' | 'limitsOf'>) { }
  report: TaskBoardStore['report'] = async (input) => {
    const { serially, guard, save, announce, limitsOf } = this.repository;
    return serially(input.ref.id, async () => {
      const limits = limitsOf(input.limits);
      const held = guard(input.ref, input.expectedVersion, [input.nodeId], input.madeIn?.run);
      checkScope(held, input.scope);
      const node = held.nodes.get(input.nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
      }
      if (input.scope !== undefined && node.id !== input.scope.node) {
        // A run reports on the step it holds, or finishes one right under it that is back with its own session and that
        // nothing is working on now (a child left it, say): the same reach as putting a failed one down.
        const live = node.attempts.some((one) => one.state === "dispatching" || one.state === "running" || one.state === "needs-reconciliation");
        const mine = node.assignee?.kind === "session" && node.assignee.id === input.session?.id;
        if (node.parent !== input.scope.node || !mine || live) {
          throw createPrologueError("TASKBOARD_NOT_ASSIGNED", node.parent !== input.scope.node
            ? `"${node.id}" is not right under "${input.scope.node}", the step you hold; report on yours or one directly under it. Nothing changed.`
            : !mine
              ? `"${node.id}" is assigned to ${describeAssignee(node.assignee)}, not your session; only a step under yours that is back with you is reported on. Nothing changed.`
              : `"${node.id}" has an attempt under way; whoever runs it reports on it. Nothing changed.`);
        }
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
      const inputs = inputRefs(input.inputs, `A report on "${node.id}"`, [], limits.maxInputRefs);
      /*
       * **超长截断，以 `…` 收尾**：读的人看得出后面还有；不因为话多就把整条进展连同顺带的状态转换拒掉。
       * 空说明也收（只挪状态时不必凑一句话）。
       */
      const report: NodeReport = {
        by: input.by, ...(input.session === undefined ? {} : { session: input.session }),
        ...(input.human === undefined ? {} : { human: input.human }), ...(input.app === true ? { app: true as const } : {}), note: boundedNote(input.note, limits.maxReportChars), atMs: input.atMs,
        ...(inputs.length === 0 ? {} : { inputs }), ...(input.madeIn === undefined ? {} : { madeIn: input.madeIn })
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
