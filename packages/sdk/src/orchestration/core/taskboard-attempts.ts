import { isTerminal } from "./taskboard-contract.js";
import {
  createPrologueError
} from "../../kernel/core/index.js";
import { boundedNote, describeAssignee, type Held, type NodeAttempt, type NodeReport, type RunBoard, type TaskNode } from './taskboard-contract.js';
import { changedAt, checkScope, handedOff, indexRun, insertSteps, moveTo, view } from './taskboard-graph.js';
import type { BoardRepository } from './taskboard-repository.js';
export class BoardAttempts {
  constructor(private readonly repository: Pick<BoardRepository, 'newId' | 'serially' | 'guard' | 'scope' | 'runOwner' | 'boards' | 'save' | 'announce' | 'limitsOf'>,
    private readonly unsettled?: (last: { readonly session: string; readonly run: string }, next: string) => boolean) { }
  /**
   * A run holds one step at a time: refused while its last attempt is still live (dispatching or running) or waits to be
   * reconciled (its outcome is unknown). A run whose attempt has settled may take up the next one (`board-open`);
   * `attemptOf` then answers with the latest.
   */
  private assertFree(held: Held, run: string): void {
    const owner = this.repository.runOwner.get(run);
    const where = owner === undefined ? undefined : owner === held.ref.id ? held : this.repository.boards.get(owner);
    const entry = where?.runs.get(run);
    const attempt = entry === undefined ? undefined : where?.nodes.get(entry.node)?.attempts.find((one) => one.id === entry.attempt);
    if (attempt !== undefined && (attempt.state === "dispatching" || attempt.state === "running" || attempt.state === "needs-reconciliation")) {
      throw createPrologueError("TASKBOARD_CONFLICT", `Run ${run} still holds "${entry?.node ?? ""}"; a run holds one step at a time. Nothing changed.`);
    }
  }
  beginAttempt: RunBoard['beginAttempt'] = async (input) => {
    const { serially, guard, save, announce, limitsOf } = this.repository;
    return serially(input.ref.id, async () => {
      const add = input.add;
      const held = guard(input.ref, input.expectedVersion, add === undefined ? [input.nodeId] : [...(add.parent === undefined ? [] : [add.parent]), ...add.dependsOn]);
      checkScope(held, input.scope);
      const limits = limitsOf(input.limits);
      let inserted = false;
      if (add !== undefined) {
        // 加这一步和开尝试是同一次写入：开不了，这一步也不落。
        if (add.id !== input.nodeId) {
          throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", `The step added is "${add.id}", the attempt is on "${input.nodeId}"; they are one step. Nothing changed.`);
        }
        const there = held.nodes.get(add.id);
        if (there === undefined) {
          insertSteps(held, [add], limits);
          inserted = true;
        } else if (!there.attempts.some((one) => one.requestKey === input.attempt.requestKey)) {
          // 同一个键再来一次回原来那次（下面）；不是这个键开的，这个 id 就是被占了。
          throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", `This board already has a step called "${add.id}"; nothing changed.`);
        }
      }
      const found = held.nodes.get(input.nodeId);
      if (found === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
      }
      let node: TaskNode = found;
      const { session, run, origin, requestKey, reservation } = input.attempt;
      if (typeof requestKey !== "string" || !requestKey || (reservation !== undefined && (typeof reservation !== "string" || !reservation))) {
        throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", "Attempt keys and reservation references must be nonempty strings.");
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
      if (node.state === "not-started") {
        // **依赖没满足就不开工**：在开尝试这一步就拒，不等到绑定那一刻（那时已经派出去了）。
        const unmet = node.dependsOn.filter((dep) => held.nodes.get(dep)?.state !== "succeeded");
        throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" still depends on ${unmet.join(", ")}; it cannot start. Nothing changed.`);
      }
      const take = input.take;
      if (take !== undefined) {
        // 交给开尝试的会话和开尝试是同一次写入：中间不会停在「步骤交出去了、没有尝试」。
        const from = take.from;
        const same = node.assignee === undefined || from === undefined ? node.assignee === from : node.assignee.kind === from.kind && node.assignee.id === from.id;
        if (!same) {
          throw createPrologueError("TASKBOARD_NOT_ASSIGNED", `"${node.id}" now belongs to ${describeAssignee(node.assignee)}, not the one handing it over; nothing changed.`);
        }
        const entry: NodeReport = { by: undefined, handover: { from, to: session }, note: boundedNote(take.note, limits.maxReportChars), atMs: input.atMs };
        node = { ...handedOff(node), assignee: session, reports: [...node.reports, entry].slice(-limits.maxReportsPerNode) };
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
      if (run !== undefined) this.assertFree(held, run.id);
      /*
       * **说不清做没做成的，别的会话树接不过去**（底线 #3）。上一个跑它的那条会话停着写，这一条不停：开了就能把可能已经
       * 发生的写再做一遍。只在这里问，步骤是怎么到这条会话手里的（写给角色、交接、改派）都一样；收了口马上开得了。
       */
      const last = node.attempts.findLast((one) => one.run !== undefined);
      if (last?.run !== undefined && this.unsettled?.({ session: last.session.id, run: last.run.id }, session.id) === true) {
        throw createPrologueError("EFFECT_PAUSED_FOR_RECONCILE",
          `Another session worked on "${node.id}" last, and a write it left has an unknown outcome: starting it here could do that write again. It can be started once the App reconciles that write. Nothing changed.`);
      }
      /*
       * **一步认领**：没定负责人的节点在同一次写入里交给开尝试的会话——换代、进展里留一条从「没有人」交给它的记录。
       * 不另开一次交接：两次写之间别人插进来，就会有一个尝试开在没有人负责的节点上。
       */
      const claimed = input.claim === true && node.assignee === undefined;
      if (claimed) {
        const entry: NodeReport = { by: undefined, session, handover: { from: undefined, to: session }, note: "", atMs: input.atMs };
        node = { ...handedOff(node), assignee: session, reports: [...node.reports, entry].slice(-limits.maxReportsPerNode) };
      }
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
      const keep = limits.maxAttemptsPerNode;
      const kept = all.length <= keep ? all : keep === 1 ? [attempt] : [all[0]!, ...all.slice(1 - keep)];
      held.nodes.set(node.id, { ...node, attempts: kept });
      // A continuation that reopened this step has now started: there is nothing left to put back.
      held.resumed.delete(node.id);
      if (run !== undefined) indexRun(held, run, node.id, attempt);
      held.version += 1;
      await save(held);
      if (inserted) announce(held, { type: "node-added", nodeId: node.id });
      if (claimed || take !== undefined) announce(held, { type: "handed-over", nodeId: node.id });
      announce(held, { type: "attempt", nodeId: node.id, attempt: attempt.id, state: attempt.state });
      return view(held);
    });
  };
  bindAttempt: RunBoard['bindAttempt'] = async (input) => {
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
      // 节点在开尝试之后换了代（交接、改派、取消、重试），这一跑不再是它的执行者：不带它开跑。
      if (input.start === true && node.generation !== attempt.generation) {
        throw createPrologueError(
          "TASKBOARD_STALE_GENERATION",
          `That attempt was opened on generation ${String(attempt.generation)}; "${node.id}" is on ${String(node.generation)} now. Nothing changed.`,
        );
      }
      const starts = input.start === true && node.state !== "running";
      const again = attempt.state === "running" && attempt.run?.id === input.run.id;
      if (again && !starts) {
        return view(held);
      }
      if (!again) {
        if (attempt.state !== "dispatching") {
          throw createPrologueError("TASKBOARD_CONFLICT", `That attempt is ${attempt.state}; a run can only be bound to a dispatching one.`);
        }
        this.assertFree(held, input.run.id);
        const bound: NodeAttempt = { ...attempt, run: input.run, state: "running" };
        held.nodes.set(node.id, { ...node, attempts: node.attempts.map((one) => (one.id === attempt.id ? bound : one)) });
        indexRun(held, input.run, node.id, bound);
      }
      // 绑上与把节点带到 `running` 是同一次写入：带不过去整次不落，尝试仍是 `dispatching`。
      if (starts) moveTo(held, node.id, "running");
      held.version += 1;
      await save(held);
      if (!again) announce(held, { type: "attempt", nodeId: node.id, attempt: attempt.id, state: "running" });
      if (starts) announce(held, { type: "node-state", nodeId: node.id, to: "running" });
      return view(held);
    });
  };
  recordReceipt: RunBoard['recordReceipt'] = async ({ ref, scope, session, run, attemptId, receipt }) => {
    const { serially, guard, save, announce } = this.repository;
    return serially(ref.id, async () => {
      const held = guard(ref, undefined, [scope.node]);
      const node = held.nodes.get(scope.node);
      if (!node || node.generation !== scope.generation || node.state !== "running") return;
      const attempt = node.attempts.find(one => one.id === attemptId);
      if (!attempt || attempt.state !== "running" || attempt.generation !== scope.generation ||
          attempt.session.id !== session || attempt.run?.id !== run) return;
      const receipts = attempt.receipts ?? [];
      if (receipts.some(one => one.effectRef.id === receipt.effectRef.id)) return;
      const recorded = { ...attempt, receipts: [...receipts, receipt] };
      const since = changedAt(held, node.id, run);
      held.nodes.set(node.id, { ...node, attempts: node.attempts.map(one => one === attempt ? recorded : one) });
      held.version += 1;
      held.runs.set(run, { run, node: node.id, attempt: attempt.id, generation: attempt.generation, receipted: { since, at: held.version } });
      await save(held);
      announce(held, { type: "attempt", nodeId: node.id, attempt: attempt.id, state: attempt.state });
    });
  };

  settleAttempt: RunBoard['settleAttempt'] = async (input) => {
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
  reserveAttempt: RunBoard['reserveAttempt'] = async (input) => {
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
      if (typeof input.reservation !== "string" || !input.reservation) {
        throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", "A reservation must be a nonempty string.");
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
