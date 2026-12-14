import {
  createPrologueError,
  isPrologueError,
  mintRef
} from "../../kernel/core/index.js";
import { boundedNote, type Continuation, type ContinuationState, type Held, type NodeState, type TaskBoard, type RunBoard, type TaskNode, type WaitSettlement } from './taskboard-contract.js';
import { checkScope, draftOf, moveTo, view } from './taskboard-graph.js';
import type { BoardRepository } from './taskboard-repository.js';
export class BoardWaits {
  constructor(private readonly repository: Pick<BoardRepository, 'newId' | 'serially' | 'heldOf' | 'scope' | 'save' | 'announce' | 'limitsOf' | 'reload'>) { }
  private settleEnding = async (live: Held, node: TaskNode, input: { readonly wait: { readonly id: string }; readonly outcome: WaitSettlement; readonly onFailure: "block" | "continue"; readonly atMs?: number }): Promise<TaskBoard> => {
    const { save, announce } = this.repository;
    const held = draftOf(live);
    const { wait: _settled, ...rest } = node;
    held.nodes.set(node.id, rest);
    const failed = input.outcome === "failed" || input.outcome === "expired";
    const to: NodeState | undefined = node.state !== "running" ? undefined
      : input.outcome === "satisfied" ? "succeeded"
        : failed ? (input.onFailure === "block" ? "blocked" : "failed")
          : input.outcome === "needs-reconciliation" ? "needs-reconciliation"
            : undefined;
    let landed: NodeState | undefined = to;
    if (to !== undefined) {
      try {
        moveTo(held, node.id, to, input.atMs);
      } catch (error) {
        if (to === "succeeded" && isPrologueError(error) && error.code === "TASKBOARD_CONFLICT") {
          // 仍有未结束或失败子步骤时不能标记成功：释放等待引用并转入 blocked 并记录原因，交由人/App 处理，避免静默阻塞或重启崩溃。
          landed = "blocked";
          moveTo(held, node.id, landed, input.atMs);
          const limits = this.repository.limitsOf(undefined);
          const blockedNode = held.nodes.get(node.id) as TaskNode;
          const note = boundedNote(
            `wait ${input.wait.id} satisfied, but step "${node.id}" moved to blocked: ${error.safeMessage}`,
            limits.maxReportChars,
          );
          const reports = [...blockedNode.reports, { by: undefined, app: true as const, note, atMs: input.atMs ?? 0 }];
          if (reports.length > limits.maxReportsPerNode) {
            reports.splice(0, reports.length - limits.maxReportsPerNode);
          }
          held.nodes.set(node.id, { ...blockedNode, reports });
        } else {
          throw error;
        }
      }
    }
    held.version += 1;
    await save(held);
    if (landed !== undefined) announce(held, { type: "node-state", nodeId: node.id, to: landed });
    return view(held);
  };
  armWait: RunBoard['armWait'] = async (input) => {
    const { serially, heldOf, save, announce } = this.repository;
    return serially(input.ref.id, async () => {
      const held = draftOf(heldOf(input.ref));
      checkScope(held, input.scope);
      const node = held.nodes.get(input.scope.node) as TaskNode;
      if (node.state !== "running") {
        throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" is ${node.state}; only a running step arms a wait.`);
      }
      // A wait that ends its step holds the step with no continuation: either way the step already waits.
      const holding = node.wait?.ref ?? (node.continuation?.state === "armed" ? node.continuation.wait.ref : undefined);
      if (holding !== undefined) {
        throw createPrologueError("WAIT_ALREADY_ARMED", `"${node.id}" already waits (${holding.id}); cancel it before arming another.`);
      }
      if (node.continuation?.state === "claimed") {
        throw createPrologueError("TASKBOARD_CONTINUATION_CONFLICT", `"${node.id}" is going on from its last wait right now; arm the next one after that.`);
      }
      if (input.ends === true) {
        if (node.continuation?.state === "eligible") {
          throw createPrologueError("TASKBOARD_CONTINUATION_CONFLICT", `"${node.id}" is to go on from its last wait; take that up or let it go before a wait ends the step.`);
        }
        if (node.attempts.some((one) => one.state === "dispatching" || one.state === "running")) {
          throw createPrologueError("TASKBOARD_CONFLICT", `A run works on "${node.id}"; a wait that ends a step is for a step nobody runs.`);
        }
        held.nodes.set(node.id, { ...node, wait: { ref: input.wait, ends: true } });
        held.version += 1;
        await save(held);
        return view(held);
      }
      const continuation: Continuation = {
        ref: mintRef("continuation", this.repository.newId()), revision: 1, wait: { ref: input.wait }, target: { session: input.target },
        requestKey: `${held.ref.id}.${input.wait.id}`, state: "armed", auto: input.auto,
      };
      held.nodes.set(node.id, { ...node, wait: { ref: input.wait }, continuation });
      held.version += 1;
      await save(held);
      announce(held, { type: "wait", nodeId: node.id, state: "armed" });
      return view(held);
    });
  };
  settleWait: RunBoard['settleWait'] = async (input) => {
    const { serially, heldOf, save, announce } = this.repository;
    const settle = async () => {
      const live = heldOf(input.ref);
      const node = live.nodes.get(input.nodeId);
      // A late settlement (the step holds another wait now, or was handed over) changes nothing.
      if (node === undefined || node.wait?.ref.id !== input.wait.id) return view(live);
      if (node.wait.ends === true) return this.settleEnding(live, node, input);
      if (node.continuation?.state !== "armed") return view(live);
      const held = draftOf(live);
      const failed = input.outcome === "failed" || input.outcome === "expired";
      const state: ContinuationState = input.outcome === "satisfied" || input.outcome === "continued" || (failed && input.onFailure === "continue") ? "eligible"
        : failed ? "blocked"
          : input.outcome === "needs-reconciliation" ? "needs-reconciliation"
            : "cancelled";
      const reason = input.outcome === "result-first" ? { code: "RESULT_FIRST" } : input.reason;
      const continuation: Continuation = { ...node.continuation, revision: node.continuation.revision + 1, state, ...(reason === undefined ? {} : { reason }) };
      const { wait: _settled, ...rest } = node;
      held.nodes.set(node.id, { ...rest, continuation });
      // The step follows its wait only while it waits with no live attempt; one running again keeps running.
      // A result that came first (the run did not yield) leaves the step where it is.
      const to: NodeState | undefined = node.state !== "waiting" || input.outcome === "result-first" ? undefined
        : state === "blocked" ? "blocked" : state === "needs-reconciliation" ? "needs-reconciliation" : state === "cancelled" ? "ready" : undefined;
      if (to !== undefined) moveTo(held, node.id, to);
      held.version += 1;
      await save(held);
      announce(held, { type: "wait", nodeId: node.id, state });
      if (to !== undefined) announce(held, { type: "node-state", nodeId: node.id, to });
      return view(held);
    };
    return serially(input.ref.id, async () => {
      try { return await settle(); }
      catch (error) {
        if (!isPrologueError(error) || error.code !== "STORAGE_CONFLICT" ||
            !await this.repository.reload(heldOf(input.ref))) throw error;
        // Re-evaluate ownership. If the competing writer already settled or replaced this wait,
        // the original identity check returns its committed decision without another write.
        return settle();
      }
    });
  };
}
