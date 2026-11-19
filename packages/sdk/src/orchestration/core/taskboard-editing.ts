import {
  createPrologueError
} from "../../kernel/core/index.js";
import { DEFAULT_BOARD_LIMITS, inputRefs, type TaskBoardStore, type TaskNode } from './taskboard-contract.js';
import { checkScope, normalize, view, wouldCycle } from './taskboard-graph.js';
import type { BoardRepository } from './taskboard-repository.js';
export class BoardEditing {
  constructor(private readonly repository: Pick<BoardRepository, 'scope' | 'serially' | 'guard' | 'save' | 'announce'>) { }
  addNode: TaskBoardStore['addNode'] = async ({ ref, expectedVersion, node, scope: at }) => {
    const { serially, guard, save, announce } = this.repository;
    return serially(ref.id, async () => {
      const held = guard(ref, expectedVersion, [...(node.parent === undefined ? [] : [node.parent]), ...node.dependsOn]);
      checkScope(held, at);
      if (held.nodes.has(node.id)) {
        throw createPrologueError(
          "TASKBOARD_PROPOSAL_INVALID",
          `This board already has a node called "${node.id}"; nothing changed.`,
        );
      }
      if (held.nodes.size >= DEFAULT_BOARD_LIMITS.maxNodes) {
        throw createPrologueError(
          "TASKBOARD_PROPOSAL_INVALID",
          `This board already has ${String(held.nodes.size)} nodes, at the limit of ${String(DEFAULT_BOARD_LIMITS.maxNodes)}; nothing changed.`,
        );
      }
      if (new Set(node.dependsOn).size !== node.dependsOn.length) {
        throw createPrologueError(
          "TASKBOARD_PROPOSAL_INVALID",
          `"${node.id}" lists a duplicate dependency; nothing changed.`,
        );
      }
      /*
       * **自依赖先判。**
       *
       * 这个节点还没进图，所以「依赖自己」在下一句看起来就是一条悬空
       * 依赖——报出来是「这张图上没有 x」，而人明明在这张图上看得见
       * 自己刚写的那个 x。
       */
      if (node.dependsOn.includes(node.id)) {
        throw createPrologueError(
          "TASKBOARD_PROPOSAL_INVALID",
          `"${node.id}" depends on itself; nothing changed.`,
        );
      }
      const origins = inputRefs(node.origins, `"${node.id}"`);
      const missing = node.dependsOn.filter((dep) => !held.nodes.has(dep));
      if (missing.length > 0) {
        // 悬空依赖：指向一个不存在的节点，那条边永远满足不了。
        throw createPrologueError(
          "TASKBOARD_PROPOSAL_INVALID",
          `"${node.id}" depends on ${missing.join(", ")}, which this board does not have; nothing changed.`,
        );
      }
      const next = [
        ...held.order.map((id) => held.nodes.get(id) as TaskNode),
        { id: node.id, dependsOn: node.dependsOn },
      ];
      if (wouldCycle(next)) {
        throw createPrologueError(
          "TASKBOARD_PROPOSAL_INVALID",
          `Adding "${node.id}" would make a cycle; nothing changed.`,
        );
      }
      held.nodes.set(node.id, {
        id: node.id,
        title: node.title,
        dependsOn: [...node.dependsOn],
        parent: node.parent,
        // **进图时冻住**，加进来的这个也一样。
        onFailure: node.onFailure,
        state: "not-started",
        assignee: node.assignee,
        reports: [],
        generation: 1,
        attempts: [],
        ...(origins.length === 0 ? {} : { origins }),
      });
      held.order.push(node.id);
      normalize(held);
      held.version += 1;
      await save(held);
      announce(held, { type: "node-added", nodeId: node.id });
      return view(held);
    });
  };
  rewire: TaskBoardStore['rewire'] = async ({ ref, expectedVersion, nodeId, dependsOn, origins, scope: at }) => {
    const { serially, guard, save, announce } = this.repository;
    return serially(ref.id, async () => {
      const held = guard(ref, expectedVersion, [nodeId, ...dependsOn]);
      checkScope(held, at);
      const node = held.nodes.get(nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${nodeId}".`);
      }
      if (node.state !== "not-started" && node.state !== "ready") {
        /*
         * **已经开工的不换依赖。**
         *
         * 它的依赖是它开工那一刻满足的；事后改一遍，等于说「它当初
         * 不该开工」——而它已经开工了。
         */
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
      if (new Set(dependsOn).size !== dependsOn.length) {
        throw createPrologueError(
          "TASKBOARD_PROPOSAL_INVALID",
          `"${nodeId}" lists a duplicate dependency; nothing changed.`,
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
      const merged = inputRefs(origins, `"${nodeId}"`, node.origins);
      held.nodes.set(nodeId, { ...node, dependsOn: [...dependsOn], state: "not-started", ...(merged.length === 0 ? {} : { origins: merged }) });
      normalize(held);
      held.version += 1;
      await save(held);
      announce(held, { type: "rewired", nodeId });
      return view(held);
    });
  };
}
