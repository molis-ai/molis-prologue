import { isTerminal } from "./taskboard-contract.js";
import {
  createPrologueError
} from "../../kernel/core/index.js";
import { ATTEMPT_KEY_CHARS, DEFAULT_BOARD_LIMITS, describeAssignee, type NodeAttempt, type TaskBoardStore } from './taskboard-contract.js';
import { checkScope, indexRun, view } from './taskboard-graph.js';
import type { BoardRepository } from './taskboard-repository.js';
export class BoardAttempts {
  constructor(private readonly repository: Pick<BoardRepository, 'newId' | 'serially' | 'guard' | 'scope' | 'runOwner' | 'save' | 'announce'>) { }
  beginAttempt: TaskBoardStore['beginAttempt'] = async (input) => {
    const { serially, guard, runOwner, save, announce } = this.repository;
    return serially(input.ref.id, async () => {
      const held = guard(input.ref, input.expectedVersion, [input.nodeId]);
      checkScope(held, input.scope);
      const node = held.nodes.get(input.nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
      }
      const { session, run, origin, requestKey, reservation } = input.attempt;
      if (requestKey.length < 1 || requestKey.length > ATTEMPT_KEY_CHARS) {
        throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", `An attempt needs a request key of 1 to ${String(ATTEMPT_KEY_CHARS)} characters; nothing changed.`);
      }
      const replay = node.attempts.find((one) => one.requestKey === requestKey);
      if (replay !== undefined) {
        // **同一个键同一个会话再来一次，回原来那次**；换了会话是冲突，不是「照新的开一次」。
        if (replay.session.id !== session.id) {
          throw createPrologueError("TASKBOARD_CONFLICT", `The request key "${requestKey}" was already used on "${node.id}" by another session; nothing changed.`);
        }
        return view(held);
      }
      if (isTerminal(node.state)) {
        throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" is already ${node.state}; it takes no further attempts.`);
      }
      if (node.assignee?.kind === "session" && node.assignee.id !== session.id) {
        throw createPrologueError("TASKBOARD_NOT_ASSIGNED", `"${node.id}" is assigned to ${describeAssignee(node.assignee)}; only its assignee runs it.`);
      }
      if (node.wait?.ends === true) {
        throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" ends with its wait (${node.wait.ref.id}); no run takes it on.`);
      }
      const other = node.attempts.find((one) => (one.state === "dispatching" || one.state === "running") && one.session.id !== session.id);
      if (other !== undefined) {
        throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" is held by session ${other.session.id}; nothing changed.`);
      }
      if (run !== undefined && runOwner.has(run.id)) {
        throw createPrologueError("TASKBOARD_CONFLICT", `Run ${run.id} is already an attempt on a board; nothing changed.`);
      }
      const limits = input.limits ?? DEFAULT_BOARD_LIMITS;
      const attempt: NodeAttempt = {
        id: this.repository.newId(),
        generation: node.generation,
        session,
        ...(run === undefined ? {} : { run }),
        ...(origin === undefined ? {} : { origin }),
        requestKey,
        ...(reservation === undefined ? {} : { reservation }),
        state: run === undefined ? "dispatching" : "running",
        startedAtMs: input.atMs,
      };
      const all = [...node.attempts, attempt];
      // 有界：保留第一次和最近的几次。被裁掉的尝试，Run 索引仍留着。
      const kept = all.length > limits.maxAttemptsPerNode ? [all[0] as NodeAttempt, ...all.slice(-(limits.maxAttemptsPerNode - 1))] : all;
      held.nodes.set(node.id, { ...node, attempts: kept });
      if (run !== undefined) indexRun(held, run, node.id, attempt);
      held.version += 1;
      await save(held);
      announce(held, { type: "attempt", nodeId: node.id, attempt: attempt.id, state: attempt.state });
      return view(held);
    });
  };
  bindAttempt: TaskBoardStore['bindAttempt'] = async (input) => {
    const { serially, guard, runOwner, save, announce } = this.repository;
    return serially(input.ref.id, async () => {
      const held = guard(input.ref, input.expectedVersion, [input.nodeId]);
      const node = held.nodes.get(input.nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
      }
      const attempt = node.attempts.find((one) => one.id === input.attemptId);
      if (attempt === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `"${node.id}" has no attempt "${input.attemptId}".`);
      }
      if (attempt.state === "running" && attempt.run?.id === input.run.id) {
        return view(held);
      }
      if (attempt.state !== "dispatching") {
        throw createPrologueError("TASKBOARD_CONFLICT", `That attempt is ${attempt.state}; a run can only be bound to a dispatching one.`);
      }
      if (runOwner.has(input.run.id)) {
        throw createPrologueError("TASKBOARD_CONFLICT", `Run ${input.run.id} is already an attempt on a board; nothing changed.`);
      }
      const bound: NodeAttempt = { ...attempt, run: input.run, state: "running" };
      held.nodes.set(node.id, { ...node, attempts: node.attempts.map((one) => (one.id === attempt.id ? bound : one)) });
      indexRun(held, input.run, node.id, bound);
      held.version += 1;
      await save(held);
      announce(held, { type: "attempt", nodeId: node.id, attempt: attempt.id, state: "running" });
      return view(held);
    });
  };
  settleAttempt: TaskBoardStore['settleAttempt'] = async (input) => {
    const { serially, guard, save, announce } = this.repository;
    return serially(input.ref.id, async () => {
      const held = guard(input.ref, input.expectedVersion, [input.nodeId]);
      const node = held.nodes.get(input.nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
      }
      const attempt = node.attempts.find((one) => one.id === input.attemptId);
      if (attempt === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `"${node.id}" has no attempt "${input.attemptId}".`);
      }
      if (attempt.state === input.state) {
        return view(held);
      }
      if (attempt.state !== "dispatching" && attempt.state !== "running") {
        throw createPrologueError("TASKBOARD_CONFLICT", `That attempt already ended as ${attempt.state}; nothing changed.`);
      }
      const settled: NodeAttempt = {
        ...attempt, state: input.state, settledAtMs: input.atMs,
        ...(input.reason === undefined ? {} : { reason: input.reason })
      };
      held.nodes.set(node.id, { ...node, attempts: node.attempts.map((one) => (one.id === attempt.id ? settled : one)) });
      held.version += 1;
      await save(held);
      announce(held, { type: "attempt", nodeId: node.id, attempt: attempt.id, state: input.state });
      return view(held);
    });
  };
  reserveAttempt: TaskBoardStore['reserveAttempt'] = async (input) => {
    const { serially, guard, save, announce } = this.repository;
    return serially(input.ref.id, async () => {
      const held = guard(input.ref, input.expectedVersion, [input.nodeId]);
      const node = held.nodes.get(input.nodeId);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
      }
      const attempt = node.attempts.find((one) => one.id === input.attemptId);
      if (attempt === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `"${node.id}" has no attempt "${input.attemptId}".`);
      }
      if (input.reservation.length < 1 || input.reservation.length > ATTEMPT_KEY_CHARS) {
        throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", `A reservation is 1 to ${String(ATTEMPT_KEY_CHARS)} characters; nothing changed.`);
      }
      if (attempt.reservation === input.reservation) {
        return view(held);
      }
      if (attempt.state !== "dispatching" || attempt.reservation !== undefined) {
        throw createPrologueError("TASKBOARD_CONFLICT", `That attempt is ${attempt.state}${attempt.reservation === undefined ? "" : " and already holds a reservation"}; nothing changed.`);
      }
      held.nodes.set(node.id, { ...node, attempts: node.attempts.map((one) => (one.id === attempt.id ? { ...attempt, reservation: input.reservation } : one)) });
      held.version += 1;
      await save(held);
      announce(held, { type: "attempt", nodeId: node.id, attempt: attempt.id, state: attempt.state });
      return view(held);
    });
  };
}
