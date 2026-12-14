import { isTerminal } from "./taskboard-contract.js";
import {
  createPrologueError
} from "../../kernel/core/index.js";
import { boundedNote, describeAssignee, inputRefs, revisedBy, type BoardAssignee, type NodeReport, type RunBoard, type TaskBoardStore, type TaskNode } from './taskboard-contract.js';
import { checkScope, handedOff, normalize, restarted, view } from './taskboard-graph.js';
import type { BoardRepository } from './taskboard-repository.js';
export class BoardOwnership {
  constructor(private readonly repository: Pick<BoardRepository, 'scope' | 'serially' | 'guard' | 'save' | 'announce' | 'limitsOf'>) { }
  reassign: TaskBoardStore['reassign'] = async ({ ref, expectedVersion, nodeId, assignee, origins, scope: at, limits, madeIn }) => {
    const { serially, guard, save, announce, limitsOf } = this.repository;
    return serially(ref.id, async () => {
      const held = guard(ref, expectedVersion, [nodeId]);
      checkScope(held, at);
      const node = held.nodes.get(nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${nodeId}".`);
      }
      if (node.state !== "not-started" && node.state !== "ready" && node.state !== "blocked" && node.state !== "cancelled") {
        /*
         * **有人在干的不换负责人。**
         *
         * 在跑、在等、待核对的，副作用已经在外面；事后写上另一个名字，等于说这活是那个人干的——那种换手走
         * `handOver`，进展里留下谁交给谁。卡住等人、被取消的没有人在干，可以换（状态不动，代次加一）。
         * 成功、失败的结论连同谁干的一起留着。
         */
        throw createPrologueError(
          "TASKBOARD_CONFLICT",
          `"${nodeId}" is ${node.state}; who did it was settled when it started.`,
        );
      }
      const merged = inputRefs(origins, `"${nodeId}"`, node.origins, limitsOf(limits).maxInputRefs);
      held.nodes.set(nodeId, { ...revisedBy(handedOff(node), madeIn), assignee, ...(merged.length === 0 ? {} : { origins: merged }) });
      held.version += 1;
      await save(held);
      announce(held, { type: "reassigned", nodeId });
      return view(held);
    });
  };
  handOver: TaskBoardStore['handOver'] = async (input) => {
    const { serially, guard, save, announce, limitsOf } = this.repository;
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
      const limits = limitsOf(input.limits);
      // 说明超长截断，不因话多拒掉这次交接。
      const report: NodeReport = {
        by: undefined, ...(input.human === undefined ? {} : { human: input.human }),
        handover: { from: input.from, to: input.to }, note: boundedNote(input.note, limits.maxReportChars), atMs: input.atMs
      };
      held.nodes.set(node.id, { ...handedOff(node), assignee: input.to, reports: [...node.reports, report].slice(-limits.maxReportsPerNode) });
      held.version += 1;
      await save(held);
      announce(held, { type: "handed-over", nodeId: node.id });
      return view(held);
    });
  };
  retry: TaskBoardStore['retry'] = async (input) => {
    const { serially, guard, save, announce, limitsOf } = this.repository;
    return serially(input.ref.id, async () => {
      const held = guard(input.ref, input.expectedVersion, [input.nodeId]);
      const node = held.nodes.get(input.nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
      }
      if (node.state !== "failed" && node.state !== "blocked" && node.state !== "cancelled") {
        // 只对没做成的节点（失败、卡住等人、被取消）；结果未知的先核对，成功的不重来，没开工和在跑的没什么可重来。
        throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" is ${node.state}; only a failed, blocked or cancelled node is retried.`);
      }
      const limits = limitsOf(input.limits);
      const report: NodeReport = { by: undefined, ...(input.human === undefined ? {} : { human: input.human }), note: boundedNote(input.note, limits.maxReportChars), atMs: input.atMs };
      held.nodes.set(node.id, { ...restarted(node), reports: [...node.reports, report].slice(-limits.maxReportsPerNode) });
      normalize(held);
      held.version += 1;
      await save(held);
      announce(held, { type: "retried", nodeId: node.id });
      return view(held);
    });
  };
  abandon: TaskBoardStore['abandon'] = async (input) => {
    const { serially, guard, save, announce, limitsOf } = this.repository;
    return serially(input.ref.id, async () => {
      if ((input.app === true) === (input.scope !== undefined)) {
        throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", "A step is put down by the App (app) or by the run holding the step right above it (scope), one of the two.");
      }
      const held = guard(input.ref, input.expectedVersion, [input.nodeId]);
      checkScope(held, input.scope);
      const node = held.nodes.get(input.nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
      }
      // Only a step right under the one held: a failed grandchild is put down by whoever holds its parent step.
      if (input.scope !== undefined && node.parent !== input.scope.node) {
        throw createPrologueError("TASKBOARD_NOT_ASSIGNED", `"${node.id}" is not right under "${input.scope.node}", the step you hold; only a step directly under yours is put down. Nothing changed.`);
      }
      if (node.state !== "failed" || node.abandoned !== undefined) {
        throw createPrologueError("TASKBOARD_CONFLICT", node.state !== "failed"
          ? `"${node.id}" is ${node.state}; only a failed step is put down. Nothing changed.`
          : `"${node.id}" is already put down. Nothing changed.`);
      }
      const limits = limitsOf(input.limits);
      const who = { ...(input.session === undefined ? {} : { session: input.session }), ...(input.app === true ? { app: true as const } : {}) };
      const note = boundedNote(input.note, limits.maxReportChars);
      const report: NodeReport = { by: undefined, ...who, note, atMs: input.atMs, ...(input.madeIn === undefined ? {} : { madeIn: input.madeIn }) };
      held.nodes.set(node.id, { ...revisedBy(node, input.madeIn), abandoned: { atMs: input.atMs, note, ...who }, reports: [...node.reports, report].slice(-limits.maxReportsPerNode) });
      held.version += 1;
      await save(held);
      announce(held, { type: "node-state", nodeId: node.id, to: node.state });
      return view(held);
    });
  };
  resume: RunBoard['resume'] = async (input) => {
    const { serially, guard, save, announce, limitsOf } = this.repository;
    return serially(input.ref.id, async () => {
      input.beforeResume?.();
      const held = guard(input.ref, undefined, [input.nodeId]);
      const node = held.nodes.get(input.nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
      }
      if (node.state === "needs-reconciliation" || node.state === "waiting") {
        throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" is ${node.state}; settle it before the subagent continues on it.`);
      }
      const mine = node.assignee?.kind === "session" && node.assignee.id === input.session.id;
      const reopen = isTerminal(node.state) || node.state === "blocked";
      const limits = limitsOf(input.limits);
      const report: NodeReport = {
        by: undefined, ...(mine ? {} : { handover: { from: node.assignee, to: input.session } }),
        note: boundedNote(input.note, limits.maxReportChars), atMs: input.atMs,
      };
      held.nodes.set(node.id, { ...(reopen ? restarted(node) : handedOff(node)), assignee: input.session, reports: [...node.reports, report].slice(-limits.maxReportsPerNode) });
      held.resumed.set(node.id, { generation: node.generation + 1, state: node.state, assignee: node.assignee, endedAtMs: node.endedAtMs, abandoned: node.abandoned });
      normalize(held);
      held.version += 1;
      await save(held);
      announce(held, { type: reopen ? "retried" : mine ? "node-reported" : "handed-over", nodeId: node.id });
      return view(held);
    });
  };
  abandonResume: RunBoard['abandonResume'] = async (input) => {
    const { serially, guard, save, announce, limitsOf } = this.repository;
    return serially(input.ref.id, async () => {
      const held = guard(input.ref, undefined, [input.nodeId]);
      const node = held.nodes.get(input.nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
      }
      const before = held.resumed.get(node.id);
      // The record goes when an attempt opens on the step (or the step is pruned); a step changed since moved on a generation.
      if (before === undefined || before.generation !== input.generation || node.generation !== input.generation) {
        throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" moved on since the continuation took it; it cannot go back. Nothing changed.`);
      }
      const { endedAtMs: _reopened, ...rest } = node;
      const report: NodeReport = { by: undefined, note: boundedNote(input.note, limitsOf(input.limits).maxReportChars), atMs: input.atMs };
      held.nodes.set(node.id, {
        ...rest,
        state: before.state,
        assignee: before.assignee,
        ...(before.endedAtMs === undefined ? {} : { endedAtMs: before.endedAtMs }),
        ...(before.abandoned === undefined ? {} : { abandoned: before.abandoned }),
        reports: [...node.reports, report].slice(-limitsOf(input.limits).maxReportsPerNode),
      });
      held.resumed.delete(node.id);
      normalize(held);
      held.version += 1;
      await save(held);
      announce(held, { type: "node-state", nodeId: node.id, to: before.state });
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
