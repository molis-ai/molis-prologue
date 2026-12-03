import { isTerminal } from "./taskboard-contract.js";
import {
  type ExactRef
} from "../../kernel/core/index.js";
import { MAX_BOARD_PAGE, type RunBoard, type TaskBoardStore, type TaskNode } from './taskboard-contract.js';
import { checkScope, view } from './taskboard-graph.js';
import type { BoardRepository } from './taskboard-repository.js';
export class BoardQueries {
  constructor(private readonly repository: Pick<BoardRepository, 'heldOf' | 'boards' | 'scope' | 'runOwner' | 'listeners'>) { }
  get: TaskBoardStore['get'] = (ref) => {
    const { heldOf } = this.repository;
    return view(heldOf(ref));
  };
  assignedTo: TaskBoardStore['assignedTo'] = (session) => {
    const { boards } = this.repository;
    const out: { ref: ExactRef<"task-board">; nodes: TaskNode[] }[] = [];
    for (const held of boards.values()) {
      const nodes = view(held).nodes.filter((node) => node.assignee?.kind === "session" && node.assignee.id === session.id && !isTerminal(node.state));
      if (nodes.length > 0) out.push({ ref: held.ref, nodes });
    }
    return out;
  };
  assertScope: RunBoard['assertScope'] = (ref, scope) => {
    const { heldOf, } = this.repository;
    checkScope(heldOf(ref), scope);
  };
  unstartedResumes: RunBoard['unstartedResumes'] = () => {
    const { boards } = this.repository;
    // `prune` drops a record once its step moves to another generation, so every one left can still be put back.
    return [...boards.values()].flatMap((held) => [...held.resumed].map(([nodeId, before]) => ({ ref: held.ref, nodeId, generation: before.generation })));
  };
  refs: TaskBoardStore['refs'] = () => {
    const { boards } = this.repository;
    return [...boards.values()].map((held) => held.ref);
  };
  attemptOf: TaskBoardStore['attemptOf'] = (run) => {
    const { boards, runOwner } = this.repository;
    const owner = runOwner.get(run.id);
    const held = owner === undefined ? undefined : boards.get(owner);
    const entry = held?.runs.get(run.id);
    return held === undefined || entry === undefined ? undefined : { board: held.ref, node: entry.node, attempt: entry.attempt, generation: entry.generation };
  };
  page: TaskBoardStore['page'] = ({ ref, state, limit, cursor }) => {
    const { heldOf } = this.repository;
    const held = heldOf(ref);
    const all = held.order
      .map((id) => held.nodes.get(id) as TaskNode)
      .filter((one) => state === undefined || one.state === state);
    const at = cursor === undefined ? 0 : all.findIndex((one) => one.id === cursor) + 1;
    const rawLimit = limit ?? MAX_BOARD_PAGE;
    const size = Math.max(1, Math.min(Number.isFinite(rawLimit) ? Math.floor(rawLimit) : MAX_BOARD_PAGE, MAX_BOARD_PAGE));
    const page = all.slice(at, at + size);
    return {
      nodes: Object.freeze(page),
      // **拿最后一个的 id 当游标**，不是下标：中间插进一个节点之后，
      // 下标会让下一页跳过一个或重复一个。
      cursor: at + size < all.length ? page[page.length - 1]?.id : undefined,
    };
  };
  subscribe: TaskBoardStore['subscribe'] = (listener) => {
    const { listeners } = this.repository;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
}
