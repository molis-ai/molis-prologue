import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";

/**
 * 一个节点没跑成时，后面怎么办。
 *
 * **进图时就冻住。** 跑到一半再改失败策略，等于让「这张图会怎么收场」
 * 变成事后决定的事。
 */
export type FailurePolicy = "fail-dependents" | "cancel-dependents" | "block-for-human";

export type NodeState =
  | "not-started"
  | "ready"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled"
  /** 按 `block-for-human` 卡住。**这不是失败，也不是成功。** */
  | "blocked";

export interface NodeProposal {
  readonly id: string;
  readonly title: string;
  /** 依赖的节点 id。**没满足不得调度。** */
  readonly dependsOn: readonly string[];
  readonly parent?: string;
  /** 缺它整张提案被拒。 */
  readonly onFailure: FailurePolicy;
}

export interface BoardProposal {
  readonly nodes: readonly NodeProposal[];
}

export interface TaskNode {
  readonly id: string;
  readonly title: string;
  readonly dependsOn: readonly string[];
  readonly parent: string | undefined;
  readonly onFailure: FailurePolicy;
  readonly state: NodeState;
}

export interface TaskBoard {
  readonly ref: ExactRef<"task-board">;
  /** 图的版本。**改节点要带它。** */
  readonly version: number;
  readonly nodes: readonly TaskNode[];
  /** 整张图到终态之后**拒绝新的改图**。 */
  readonly terminal: boolean;
}

export interface BoardLimits {
  /** 一张图最多几个节点。**超预算整张拒绝。** */
  readonly maxNodes: number;
}

export const DEFAULT_BOARD_LIMITS: BoardLimits = { maxNodes: 200 };

export interface TaskBoardStore {
  /**
   * 进图。
   *
   * **整张成功或整张为零。** 环、悬空依赖、重复边、超预算、缺失败策略，
   * 一个节点都不写，版本号不变。
   */
  admit(proposal: BoardProposal, limits?: BoardLimits): TaskBoard;
  get(ref: ExactRef<"task-board">): TaskBoard;
  /**
   * 改一个节点的状态。**必须带当前图版本**——不带就是后写赢，
   * 而两个调度者同时改同一张图时，后写赢会静默丢掉一次转换。
   */
  transition(input: {
    readonly ref: ExactRef<"task-board">;
    readonly expectedVersion: number;
    readonly nodeId: string;
    readonly to: NodeState;
  }): TaskBoard;
}

interface Held {
  readonly ref: ExactRef<"task-board">;
  version: number;
  nodes: Map<string, TaskNode>;
  order: string[];
}

/** 允许的状态转换。**终态不可改写。** */
const ALLOWED: Readonly<Record<NodeState, readonly NodeState[]>> = {
  "not-started": ["ready", "cancelled"],
  ready: ["running", "cancelled"],
  running: ["succeeded", "failed", "cancelled", "blocked"],
  blocked: ["ready", "cancelled", "failed"],
  succeeded: [],
  failed: [],
  cancelled: [],
};

export function createTaskBoardStore(newId: () => string): TaskBoardStore {
  const boards = new Map<string, Held>();

  const view = (held: Held): TaskBoard => {
    const nodes = held.order.map((id) => held.nodes.get(id) as TaskNode);
    return {
      ref: held.ref,
      version: held.version,
      nodes,
      // 整张图到终态 = 每个节点都到终态。
      terminal: nodes.every(
        (node) => node.state === "succeeded" || node.state === "failed" || node.state === "cancelled",
      ),
    };
  };

  const heldOf = (ref: ExactRef<"task-board">): Held => {
    const board = boards.get(ref.id);
    if (board === undefined) {
      throw createPrologueError("TASKBOARD_NOT_FOUND", "That task board does not exist.");
    }
    return board;
  };

  /** 没有入边、尚未开始的节点规范成「可以开工」。 */
  const normalize = (held: Held): void => {
    for (const id of held.order) {
      const node = held.nodes.get(id) as TaskNode;
      if (node.state !== "not-started") {
        continue;
      }
      const satisfied = node.dependsOn.every(
        (dep) => (held.nodes.get(dep) as TaskNode).state === "succeeded",
      );
      if (satisfied) {
        held.nodes.set(id, { ...node, state: "ready" });
      }
    }
  };

  /** 按进图时冻住的失败策略，处理后面那些节点。 */
  const cascade = (held: Held, from: string): void => {
    const policy = (held.nodes.get(from) as TaskNode).onFailure;
    if (policy === "block-for-human") {
      // 卡住等人。**不连带**——它既没成功也没失败，等人决定。
      return;
    }
    const next = policy === "fail-dependents" ? "failed" : "cancelled";
    const queue = [from];
    while (queue.length > 0) {
      const at = queue.shift() as string;
      for (const id of held.order) {
        const node = held.nodes.get(id) as TaskNode;
        if (!node.dependsOn.includes(at)) {
          continue;
        }
        if (node.state === "succeeded" || node.state === "failed" || node.state === "cancelled") {
          // 已经到终态的不改写。
          continue;
        }
        held.nodes.set(id, { ...node, state: next });
        queue.push(id);
      }
    }
  };

  return {
    admit(proposal, limits = DEFAULT_BOARD_LIMITS): TaskBoard {
      // 一、体积。**超预算整张拒绝。**
      if (proposal.nodes.length < 1) {
        throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", "A task board needs at least one node.");
      }
      if (proposal.nodes.length > limits.maxNodes) {
        throw createPrologueError(
          "TASKBOARD_PROPOSAL_INVALID",
          `That proposal has ${proposal.nodes.length} nodes, over the limit of ${limits.maxNodes}; ` +
            "no node was written.",
        );
      }

      // 二、身份唯一。
      const ids = new Set<string>();
      for (const node of proposal.nodes) {
        if (ids.has(node.id)) {
          throw createPrologueError(
            "TASKBOARD_PROPOSAL_INVALID",
            `Two nodes share the id "${node.id}"; no node was written.`,
          );
        }
        ids.add(node.id);
      }

      for (const node of proposal.nodes) {
        // 三、缺失败策略。
        if (node.onFailure === undefined) {
          throw createPrologueError(
            "TASKBOARD_PROPOSAL_INVALID",
            `Node "${node.id}" has no failure policy; no node was written.`,
          );
        }
        // 四、悬空依赖与重复边。
        const seen = new Set<string>();
        for (const dep of node.dependsOn) {
          if (!ids.has(dep)) {
            throw createPrologueError(
              "TASKBOARD_PROPOSAL_INVALID",
              `Node "${node.id}" depends on "${dep}", which is not in this proposal; no node was written.`,
            );
          }
          if (seen.has(dep)) {
            throw createPrologueError(
              "TASKBOARD_PROPOSAL_INVALID",
              `Node "${node.id}" lists "${dep}" twice; no node was written.`,
            );
          }
          seen.add(dep);
        }
        if (node.parent !== undefined && !ids.has(node.parent)) {
          throw createPrologueError(
            "TASKBOARD_PROPOSAL_INVALID",
            `Node "${node.id}" has a parent that is not in this proposal; no node was written.`,
          );
        }
      }

      // 五、环。有环就永远没有「可以开工」的起点。
      const indegree = new Map<string, number>();
      for (const node of proposal.nodes) {
        indegree.set(node.id, node.dependsOn.length);
      }
      const queue = proposal.nodes.filter((node) => node.dependsOn.length === 0).map((node) => node.id);
      let visited = 0;
      while (queue.length > 0) {
        const at = queue.shift() as string;
        visited += 1;
        for (const node of proposal.nodes) {
          if (!node.dependsOn.includes(at)) {
            continue;
          }
          const left = (indegree.get(node.id) ?? 0) - 1;
          indegree.set(node.id, left);
          if (left === 0) {
            queue.push(node.id);
          }
        }
      }
      if (visited !== proposal.nodes.length) {
        throw createPrologueError(
          "TASKBOARD_PROPOSAL_INVALID",
          "That proposal has a dependency cycle; no node was written.",
        );
      }

      // 全部校验过了才落。**到这一步之前一个节点都没写。**
      const held: Held = {
        ref: mintRef("task-board", newId()),
        version: 1,
        nodes: new Map(),
        order: [],
      };
      for (const node of proposal.nodes) {
        held.nodes.set(node.id, {
          id: node.id,
          title: node.title,
          dependsOn: [...node.dependsOn],
          parent: node.parent,
          // **进图时冻住。**
          onFailure: node.onFailure,
          state: "not-started",
        });
        held.order.push(node.id);
      }
      normalize(held);
      boards.set(held.ref.id, held);
      return view(held);
    },

    get(ref): TaskBoard {
      return view(heldOf(ref));
    },

    transition(input): TaskBoard {
      const held = heldOf(input.ref);
      if (held.version !== input.expectedVersion) {
        // **带当前版本才能改。** 后写赢会静默丢掉一次转换。
        throw createPrologueError(
          "TASKBOARD_CONFLICT",
          `That board is at version ${held.version}, not ${input.expectedVersion}; nothing changed.`,
        );
      }
      if (view(held).terminal) {
        // **终态图拒绝新的改图。**
        throw createPrologueError(
          "TASKBOARD_CONFLICT",
          "That board already reached a terminal state; it cannot be changed.",
        );
      }
      const node = held.nodes.get(input.nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `There is no node "${input.nodeId}".`);
      }
      // **依赖先看。** 顺序是有意的：一个节点开不了工，绝大多数时候
      // 真正的原因是「它还等着别人」，而不是「状态机不许这么跳」。
      // 先报状态机的话，读到错误的人得自己回去推为什么它还没 ready。
      if (input.to === "running") {
        const unmet = node.dependsOn.filter(
          (dep) => (held.nodes.get(dep) as TaskNode).state !== "succeeded",
        );
        if (unmet.length > 0) {
          throw createPrologueError(
            "TASKBOARD_CONFLICT",
            `Node "${node.id}" still depends on ${unmet.join(", ")}; it cannot start.`,
          );
        }
      }
      if (!ALLOWED[node.state].includes(input.to)) {
        throw createPrologueError(
          "TASKBOARD_CONFLICT",
          `A ${node.state} node cannot become ${input.to}; nothing changed.`,
        );
      }

      held.nodes.set(node.id, { ...node, state: input.to });
      if (input.to === "failed") {
        cascade(held, node.id);
      }
      normalize(held);
      held.version += 1;
      return view(held);
    },
  };
}
