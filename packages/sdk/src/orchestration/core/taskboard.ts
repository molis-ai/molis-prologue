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

/**
 * 这张表落盘要用到的那两件事。**只要这两样**——完整合同在 `runtime/`，
 * 从这里 import 回去会成环（§3.6）。装配根把真的那一份传进来。
 */
export interface BoardRowStore {
  put(input: {
    readonly scope: { readonly kind: "global" };
    readonly id: string;
    readonly version: number;
    readonly shape: number;
    readonly value: StoredBoard;
  }): Promise<unknown>;
  list(scope: { readonly kind: "global" }): Promise<readonly { readonly value: StoredBoard }[]>;
}

/**
 * 落盘的那一份。
 *
 * **引用和 Map 都不直接存**：引用是这个进程铸的，Map 序列化不出来。
 * 存 id 和一份有序的节点数组，读回来时重新铸、重新建表。
 */
export interface StoredBoard {
  readonly id: string;
  readonly version: number;
  readonly nodes: readonly TaskNode[];
}

export interface TaskBoardStore {
  /** 把落盘的那份读回来。**重启后先调它。** */
  hydrate(): Promise<void>;
  /**
   * 进图。
   *
   * **整张成功或整张为零。** 环、悬空依赖、重复边、超预算、缺失败策略，
   * 一个节点都不写，版本号不变。
   */
  admit(proposal: BoardProposal, limits?: BoardLimits): Promise<TaskBoard>;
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
  }): Promise<TaskBoard>;
  /**
   * 加一个节点。
   *
   * 单开一个入口而不是「再 admit 一次」：`admit` 是整张成功或整张为
   * 零，而这里改的是一张**已经在跑的图**——两件事的失败方式不一样。
   * **终态图拒绝一切新的改图。**
   */
  addNode(input: {
    readonly ref: ExactRef<"task-board">;
    readonly expectedVersion: number;
    readonly node: NodeProposal;
  }): Promise<TaskBoard>;
  /** 换依赖。**成环、悬空、自依赖一律拒**，而且图一个字节不动。 */
  rewire(input: {
    readonly ref: ExactRef<"task-board">;
    readonly expectedVersion: number;
    readonly nodeId: string;
    readonly dependsOn: readonly string[];
  }): Promise<TaskBoard>;
  /** 取消整张图。**已经发生的外部动作不假装撤销。** */
  cancelBoard(input: {
    readonly ref: ExactRef<"task-board">;
    readonly expectedVersion: number;
  }): Promise<TaskBoard>;
  /**
   * 按状态分页列节点。
   *
   * 一张两百个节点的图整份塞进一次回答里，读的人和模型都用不上。
   */
  page(input: {
    readonly ref: ExactRef<"task-board">;
    readonly state?: NodeState;
    readonly limit?: number;
    readonly cursor?: string;
  }): { readonly nodes: readonly TaskNode[]; readonly cursor: string | undefined };
  /**
   * 订阅图事件。
   *
   * **只发「发生了什么」，不发图正文**：源码、提示、路径、密钥不得
   * 进图正文，事件里同样不得有。回一个退订。
   */
  subscribe(listener: (event: BoardEvent) => void): () => void;
}

/** 图上发生了什么。**订阅拿到的就是这个**，有界。 */
export type BoardEvent =
  | { readonly type: "node-state"; readonly nodeId: string; readonly to: NodeState }
  | { readonly type: "node-added"; readonly nodeId: string }
  | { readonly type: "rewired"; readonly nodeId: string }
  | { readonly type: "board-cancelled" };

/** 一页最多几个。 */
export const MAX_BOARD_PAGE = 50;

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

export function createTaskBoardStore(
  newId: () => string,
  /** 落在哪。**不给就是不落盘**，和以前一样是个纯内存表。 */
  store?: BoardRowStore,
): TaskBoardStore {
  const boards = new Map<string, Held>();
  const scope = { kind: "global" } as const;
  /** 这一版代码认的行形状。 */
  const SHAPE = 1;
  /**
   * 落盘那一行的版本号。**恒等于 1。**
   *
   * 存储那一层的「版本」是**形状指纹**：一个 id 的每个版本是一条独立
   * 记录，正是为了让一次冻住的引用永远指向同一份东西。图的 `version`
   * 不是那个意思——它是 CAS 计数，每改一个节点就加一。
   *
   * 拿它当存储版本的话，一张十二个节点的图跑完会在盘上留下二十五
   * 条记录，而 `list` 是按记录 id **字典序**回来的：`v1, v10, v11 …
   * v2, v20 … v9`。读回来时同一个 id 后写覆盖前写，于是最后落定的是
   * `v9` ——一张跑完的图重启之后显示只做了三分之一，而调度器会把
   * 那八个已经跑过的节点**再派一遍**。
   */
  const ROW_VERSION = 1;

  const save = async (held: Held): Promise<void> => {
    if (store === undefined) {
      return;
    }
    await store.put({
      scope,
      id: held.ref.id,
      version: ROW_VERSION,
      shape: SHAPE,
      value: {
        id: held.ref.id,
        version: held.version,
        nodes: held.order.map((id) => held.nodes.get(id) as TaskNode),
      },
    });
  };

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

  const listeners = new Set<(event: BoardEvent) => void>();
  const announce = (event: BoardEvent): void => {
    for (const listener of listeners) {
      try {
        listener(event);
      } catch {
        // **一个坏掉的订阅者不该把改图搞失败。** 图是执行真相，
        // 而订阅只是有人想知道。
      }
    }
  };

  /**
   * 改图之前的两道门。
   *
   * **终态图拒绝一切新的改图**，而且**必须带当前版本**——不带就是
   * 后写赢，而两个工人同时改同一张图时，后写赢会静默丢掉一次改动。
   */
  const guard = (ref: ExactRef<"task-board">, expectedVersion: number): Held => {
    const held = heldOf(ref);
    if (view(held).terminal) {
      throw createPrologueError(
        "TASKBOARD_TERMINAL",
        "That board reached a terminal state; it does not take further changes.",
      );
    }
    if (held.version !== expectedVersion) {
      throw createPrologueError(
        "TASKBOARD_CONFLICT",
        `That board is at version ${held.version}; nothing changed.`,
      );
    }
    return held;
  };

  /**
   * 这张图还是无环的吗。
   *
   * 改依赖之后**整张重算**，不是只看新加的那条边：一条边能不能加，
   * 取决于当时整张图长什么样。
   */
  const wouldCycle = (
    nodes: readonly { readonly id: string; readonly dependsOn: readonly string[] }[],
  ): boolean => {
    const indegree = new Map(nodes.map((one) => [one.id, one.dependsOn.length] as const));
    const queue = nodes.filter((one) => one.dependsOn.length === 0).map((one) => one.id);
    let visited = 0;
    while (queue.length > 0) {
      const at = queue.shift() as string;
      visited += 1;
      for (const node of nodes) {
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
    return visited !== nodes.length;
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
    async hydrate(): Promise<void> {
      if (store === undefined) {
        return;
      }
      // **落盘那份是真相。** 不读回来，这张表只剩这个进程里发生过的。
      for (const row of await store.list(scope)) {
        const nodes = new Map(row.value.nodes.map((node) => [node.id, node] as const));
        boards.set(row.value.id, {
          // 引用**重新铸**：存下去的那个是上一个进程铸的。
          ref: mintRef("task-board", row.value.id),
          version: row.value.version,
          nodes,
          order: row.value.nodes.map((node) => node.id),
        });
      }
    },

    async admit(proposal, limits = DEFAULT_BOARD_LIMITS): Promise<TaskBoard> {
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
      /*
       * **先落盘，再进表。**
       *
       * 反过来的话，一次写不下去会留下「内存里有、盘上没有」——这个
       * 进程从此认为整张图进去了，直到重启才发现它从来没存在过。
       */
      await save(held);
      boards.set(held.ref.id, held);
      return view(held);
    },

    get(ref): TaskBoard {
      return view(heldOf(ref));
    },

    async addNode({ ref, expectedVersion, node }): Promise<TaskBoard> {
      const held = guard(ref, expectedVersion);
      if (held.nodes.has(node.id)) {
        throw createPrologueError(
          "TASKBOARD_PROPOSAL_INVALID",
          `This board already has a node called "${node.id}"; nothing changed.`,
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
      });
      held.order.push(node.id);
      normalize(held);
      held.version += 1;
      await save(held);
      announce({ type: "node-added", nodeId: node.id });
      return view(held);
    },

    async rewire({ ref, expectedVersion, nodeId, dependsOn }): Promise<TaskBoard> {
      const held = guard(ref, expectedVersion);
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
      held.nodes.set(nodeId, { ...node, dependsOn: [...dependsOn], state: "not-started" });
      normalize(held);
      held.version += 1;
      await save(held);
      announce({ type: "rewired", nodeId });
      return view(held);
    },

    async cancelBoard({ ref, expectedVersion }): Promise<TaskBoard> {
      const held = guard(ref, expectedVersion);
      for (const id of held.order) {
        const node = held.nodes.get(id) as TaskNode;
        if (node.state === "succeeded" || node.state === "failed" || node.state === "cancelled") {
          /*
           * **已经到终态的不改写。**
           *
           * 一个跑成功过的节点被取消整图改成 `cancelled`，就等于说
           * 它没发生过——而它的副作用在外面。
           */
          continue;
        }
        held.nodes.set(id, { ...node, state: "cancelled" });
      }
      held.version += 1;
      await save(held);
      announce({ type: "board-cancelled" });
      return view(held);
    },

    page({ ref, state, limit, cursor }): {
      readonly nodes: readonly TaskNode[];
      readonly cursor: string | undefined;
    } {
      const held = heldOf(ref);
      const all = held.order
        .map((id) => held.nodes.get(id) as TaskNode)
        .filter((one) => state === undefined || one.state === state);
      const at = cursor === undefined ? 0 : all.findIndex((one) => one.id === cursor) + 1;
      const size = Math.min(limit ?? MAX_BOARD_PAGE, MAX_BOARD_PAGE);
      const page = all.slice(at, at + size);
      return {
        nodes: Object.freeze(page),
        // **拿最后一个的 id 当游标**，不是下标：中间插进一个节点之后，
        // 下标会让下一页跳过一个或重复一个。
        cursor: at + size < all.length ? page[page.length - 1]?.id : undefined,
      };
    },

    subscribe(listener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async transition(input): Promise<TaskBoard> {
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
      // **落下去再返回**：写不下去是稳定错误，不是「改成功了但没存」。
      await save(held);
      announce({ type: "node-state", nodeId: input.nodeId, to: input.to });
      return view(held);
    },
  };
}
