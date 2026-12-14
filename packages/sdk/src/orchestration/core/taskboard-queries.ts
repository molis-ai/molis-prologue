import { isTerminal } from "./taskboard-contract.js";
import {
  createPrologueError, type ExactRef
} from "../../kernel/core/index.js";
import type { RunBoard, TaskBoardStore, TaskNode } from './taskboard-contract.js';
import { checkScope, view } from './taskboard-graph.js';
import type { BoardRepository } from './taskboard-repository.js';
const DEFAULT_PAGE_SIZE = 50;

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
  canDeliverWait: RunBoard["canDeliverWait"] = (source, session) => {
    const node = this.repository.boards.get(source.board)?.nodes.get(source.node);
    const current = node?.continuation;
    return node?.generation === source.generation && current?.ref.id === source.continuationId &&
      current.target.session.id === session && current.state !== "cancelled" && node.state !== "cancelled";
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
    const start = cursor === undefined ? 0 : held.order.indexOf(cursor) + 1;
    if (cursor !== undefined && !start) {
      throw createPrologueError("TASKBOARD_CONFLICT", "The page cursor is no longer on this board. Refresh the board.");
    }
    const size = limit === undefined || Number.isNaN(limit) ? DEFAULT_PAGE_SIZE : Math.max(1, Math.floor(limit));
    const nodes: TaskNode[] = [];
    for (let i = start; i < held.order.length; i++) {
      const node = held.nodes.get(held.order[i]!)!;
      if (state !== undefined && node.state !== state) continue;
      if (nodes.length === size) {
        return { version: held.version, nodes: Object.freeze(nodes), cursor: nodes.at(-1)!.id };
      }
      nodes.push(node);
    }
    return { version: held.version, nodes: Object.freeze(nodes), cursor: undefined };
  };
  subscribe: TaskBoardStore['subscribe'] = (listener) => {
    const { listeners } = this.repository;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
}
