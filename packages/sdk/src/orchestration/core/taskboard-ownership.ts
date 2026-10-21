import { isTerminal } from "./taskboard-contract.js";
import {
  createPrologueError
} from "../../kernel/core/index.js";
import { DEFAULT_BOARD_LIMITS, describeAssignee, inputRefs, type BoardAssignee, type NodeReport, type TaskBoardStore, type TaskNode } from './taskboard-contract.js';
import { checkScope, handedOff, normalize, view } from './taskboard-graph.js';
import type { BoardRepository } from './taskboard-repository.js';
export class BoardOwnership {
  constructor(private readonly repository: Pick<BoardRepository, 'scope' | 'serially' | 'guard' | 'save' | 'announce'>) { }
  reassign: TaskBoardStore['reassign'] = async ({ ref, expectedVersion, nodeId, assignee, origins, scope: at }) => {
    const { serially, guard, save, announce } = this.repository;
    return serially(ref.id, async () => {
      const held = guard(ref, expectedVersion, [nodeId]);
      checkScope(held, at);
      const node = held.nodes.get(nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${nodeId}".`);
      }
      if (node.state !== "not-started" && node.state !== "ready") {
        /*
         * **已经开工的不换负责人。**
         *
         * 它已经在干了，副作用也已经在外面；事后写上另一个名字，等于
         * 说这活是那个人干的。同「已经开工的不换依赖」。
         */
        throw createPrologueError(
          "TASKBOARD_CONFLICT",
          `"${nodeId}" is ${node.state}; who did it was settled when it started.`,
        );
      }
      const merged = inputRefs(origins, `"${nodeId}"`, node.origins);
      held.nodes.set(nodeId, { ...handedOff(node), assignee, ...(merged.length === 0 ? {} : { origins: merged }) });
      held.version += 1;
      await save(held);
      announce(held, { type: "reassigned", nodeId });
      return view(held);
    });
  };
  handOver: TaskBoardStore['handOver'] = async (input) => {
    const { serially, guard, save, announce } = this.repository;
    return serially(input.ref.id, async () => {
      const held = guard(input.ref, input.expectedVersion, [input.nodeId]);
      checkScope(held, input.scope);
      const node = held.nodes.get(input.nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
      }
      if (isTerminal(node.state)) {
        // A finished task keeps who finished it.
        throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" is already ${node.state}; there is nothing to hand over.`);
      }
      const same = (a: BoardAssignee | undefined, b: BoardAssignee | undefined): boolean =>
        a === undefined || b === undefined ? a === b : a.kind === b.kind && a.id === b.id;
      if (!same(node.assignee, input.from)) {
        throw createPrologueError("TASKBOARD_NOT_ASSIGNED", `"${node.id}" now belongs to ${describeAssignee(node.assignee)}, not the one handing it over.`);
      }
      const limits = input.limits ?? DEFAULT_BOARD_LIMITS;
      if (input.note.length < 1 || input.note.length > limits.maxReportChars) {
        throw createPrologueError("TASKBOARD_PROPOSAL_INVALID",
          `Handing a task over needs a note saying why, at most ${String(limits.maxReportChars)} characters.`);
      }
      const report: NodeReport = {
        by: undefined, ...(input.human === undefined ? {} : { human: input.human }),
        handover: { from: input.from, to: input.to }, note: input.note, atMs: input.atMs
      };
      held.nodes.set(node.id, { ...handedOff(node), assignee: input.to, reports: [...node.reports, report].slice(-limits.maxReportsPerNode) });
      held.version += 1;
      await save(held);
      announce(held, { type: "handed-over", nodeId: node.id });
      return view(held);
    });
  };
  retry: TaskBoardStore['retry'] = async (input) => {
    const { serially, guard, save, announce } = this.repository;
    return serially(input.ref.id, async () => {
      const held = guard(input.ref, input.expectedVersion, [input.nodeId]);
      const node = held.nodes.get(input.nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
      }
      if (node.state !== "failed") {
        // 只对明确失败的节点；结果未知的先核对，成功和取消的不重来。
        throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" is ${node.state}; only a failed node is retried.`);
      }
      const limits = input.limits ?? DEFAULT_BOARD_LIMITS;
      if (input.note.length < 1 || input.note.length > limits.maxReportChars) {
        throw createPrologueError("TASKBOARD_PROPOSAL_INVALID",
          `Retrying a task needs a note saying why, at most ${String(limits.maxReportChars)} characters.`);
      }
      const report: NodeReport = { by: undefined, ...(input.human === undefined ? {} : { human: input.human }), note: input.note, atMs: input.atMs };
      held.nodes.set(node.id, { ...handedOff(node), state: "not-started", reports: [...node.reports, report].slice(-limits.maxReportsPerNode) });
      normalize(held);
      held.version += 1;
      await save(held);
      announce(held, { type: "retried", nodeId: node.id });
      return view(held);
    });
  };
  cancelBoard: TaskBoardStore['cancelBoard'] = async ({ ref, expectedVersion }) => {
    const { serially, guard, save, announce } = this.repository;
    return serially(ref.id, async () => {
      const held = guard(ref, expectedVersion);
      for (const id of held.order) {
        const node = held.nodes.get(id) as TaskNode;
        if (isTerminal(node.state)) {
          /*
           * **已经到终态的不改写。**
           *
           * 一个跑成功过的节点被取消整图改成 `cancelled`，就等于说
           * 它没发生过——而它的副作用在外面。
           */
          continue;
        }
        held.nodes.set(id, { ...handedOff(node), state: "cancelled" });
      }
      held.version += 1;
      await save(held);
      announce(held, { type: "board-cancelled" });
      return view(held);
    });
  };
}
