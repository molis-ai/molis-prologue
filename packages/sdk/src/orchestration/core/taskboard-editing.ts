import {
  createPrologueError
} from "../../kernel/core/index.js";
import { inputRefs, type TaskBoardStore, type TaskNode } from './taskboard-contract.js';
import { checkScope, normalize, restarted, validateAddition, view, wouldCycle } from './taskboard-graph.js';
import type { BoardRepository } from './taskboard-repository.js';
export class BoardEditing {
  constructor(private readonly repository: Pick<BoardRepository, 'scope' | 'serially' | 'guard' | 'save' | 'announce' | 'limitsOf'>) { }
  add: TaskBoardStore['add'] = async ({ ref, expectedVersion, nodes, scope: at, limits: given }) => {
    const { serially, guard, save, announce, limitsOf } = this.repository;
    return serially(ref.id, async () => {
      const limits = limitsOf(given);
      const touched = nodes.flatMap((node) => [...(node.parent === undefined ? [] : [node.parent]), ...node.dependsOn]);
      const held = guard(ref, expectedVersion, touched);
      checkScope(held, at);
      validateAddition(held, nodes, limits);
      for (const node of nodes) {
        const origins = inputRefs(node.origins, `"${node.id}"`, [], limits.maxInputRefs);
        held.nodes.set(node.id, {
          id: node.id,
          title: node.title,
          // 重复列的依赖只算一条。
          dependsOn: [...new Set(node.dependsOn)],
          parent: node.parent,
          // **进图时冻住。**
          onFailure: node.onFailure,
          state: "not-started",
          assignee: node.assignee,
          reports: [],
          generation: 1,
          attempts: [],
          ...(origins.length === 0 ? {} : { origins }),
          ...(node.from === undefined ? {} : { from: { board: node.from.board, node: node.from.node } }),
        });
        held.order.push(node.id);
      }
      normalize(held);
      held.version += 1;
      await save(held);
      for (const node of nodes) announce(held, { type: "node-added", nodeId: node.id });
      return view(held);
    });
  };
  rewire: TaskBoardStore['rewire'] = async ({ ref, expectedVersion, nodeId, dependsOn: given, origins, scope: at, limits }) => {
    const { serially, guard, save, announce, limitsOf } = this.repository;
    return serially(ref.id, async () => {
      // 重复列的依赖只算一条。
      const dependsOn = [...new Set(given)];
      const held = guard(ref, expectedVersion, [nodeId, ...dependsOn]);
      checkScope(held, at);
      const node = held.nodes.get(nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${nodeId}".`);
      }
      /*
       * **有人在干的不换依赖。**
       *
       * 在跑、在等、待核对的节点，依赖是它开工那一刻满足的；事后改一遍，等于说「它当初不该开工」——而它已经开工了。
       * 卡住等人（`blocked`）和被取消（`cancelled`）的没有人在干：换完依赖它回到「还没开工」重新算，代次加一，
       * 原来那一跑的迟到写被拒。成功、失败的结论不改（失败的用 `retry`）。
       */
      const restarts = node.state === "blocked" || node.state === "cancelled";
      if (node.state !== "not-started" && node.state !== "ready" && !restarts) {
        throw createPrologueError(
          "TASKBOARD_CONFLICT",
          `"${nodeId}" is ${node.state}; its dependencies were settled when it started.`,
        );
      }
      if (dependsOn.includes(nodeId)) {
        throw createPrologueError(
          "TASKBOARD_PROPOSAL_INVALID",
          `"${nodeId}" cannot depend on itself; nothing changed.`,
        );
      }
      const missing = dependsOn.filter((dep) => !held.nodes.has(dep));
      if (missing.length > 0) {
        throw createPrologueError(
          "TASKBOARD_PROPOSAL_INVALID",
          `"${nodeId}" would depend on ${missing.join(", ")}, which this board does not have; nothing changed.`,
        );
      }
      const next = held.order.map((id) => {
        const one = held.nodes.get(id) as TaskNode;
        return id === nodeId ? { id, dependsOn } : { id, dependsOn: one.dependsOn };
      });
      if (wouldCycle(next)) {
        throw createPrologueError(
          "TASKBOARD_PROPOSAL_INVALID",
          `Rewiring "${nodeId}" would make a cycle; nothing changed.`,
        );
      }
      /*
       * **回到「还没开工」再算一遍。**
       *
       * 换完依赖之后它可能又不满足了；留在 `ready` 上的话，一个依赖
       * 没满足的节点会被派出去——那正是这张图的第一条规矩。
       */
      const merged = inputRefs(origins, `"${nodeId}"`, node.origins, limitsOf(limits).maxInputRefs);
      held.nodes.set(nodeId, { ...(restarts ? restarted(node) : node), dependsOn, state: "not-started", ...(merged.length === 0 ? {} : { origins: merged }) });
      normalize(held);
      held.version += 1;
      await save(held);
      announce(held, { type: "rewired", nodeId });
      return view(held);
    });
  };
}
