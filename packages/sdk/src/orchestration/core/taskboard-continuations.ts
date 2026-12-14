import { type Continuation, type NodeState, type RunBoard } from './taskboard-contract.js';
import { continuationAt, draftOf, moveTo, view } from './taskboard-graph.js';
import type { BoardRepository } from './taskboard-repository.js';
export class BoardContinuations {
  constructor(private readonly repository: Pick<BoardRepository, 'serially' | 'heldOf' | 'save' | 'announce'>) { }
  claimContinuation: RunBoard['claimContinuation'] = async (input) => {
    const { serially, heldOf, save, announce } = this.repository;
    return serially(input.ref.id, async () => {
      const held = draftOf(heldOf(input.ref));
      const node = continuationAt(held, input.nodeId, input.continuationId, input.revision, "eligible");
      const { reason: _reason, ...rest } = node.continuation as Continuation;
      const continuation: Continuation = { ...rest, revision: rest.revision + 1, state: "claimed", claim: input.claim };
      held.nodes.set(node.id, { ...node, continuation });
      held.version += 1;
      await save(held);
      announce(held, { type: "wait", nodeId: node.id, state: "claimed" });
      return view(held);
    });
  };
  releaseContinuation: RunBoard['releaseContinuation'] = async (input) => {
    const { serially, heldOf, save, announce } = this.repository;
    return serially(input.ref.id, async () => {
      const held = draftOf(heldOf(input.ref));
      const node = continuationAt(held, input.nodeId, input.continuationId, input.revision, "claimed");
      const { claim: _claim, reason: _reason, ...rest } = node.continuation as Continuation;
      const continuation: Continuation = { ...rest, revision: rest.revision + 1, state: input.to, ...(input.reason === undefined ? {} : { reason: input.reason }) };
      held.nodes.set(node.id, { ...node, continuation });
      // A step that waits for its continuation follows it to a person when it cannot go on.
      const to: NodeState | undefined = node.state !== "waiting" ? undefined : input.to === "blocked" ? "blocked" : input.to === "needs-reconciliation" ? "needs-reconciliation" : undefined;
      if (to !== undefined) moveTo(held, node.id, to);
      held.version += 1;
      await save(held);
      announce(held, { type: "wait", nodeId: node.id, state: input.to });
      if (to !== undefined) announce(held, { type: "node-state", nodeId: node.id, to });
      return view(held);
    });
  };
  beginContinuation: RunBoard['beginContinuation'] = async (input) => {
    const { serially, heldOf, save, announce } = this.repository;
    return serially(input.ref.id, async () => {
      const held = draftOf(heldOf(input.ref));
      const node = continuationAt(held, input.nodeId, input.continuationId, input.revision, "claimed");
      const { claim: _claim, ...rest } = node.continuation as Continuation;
      const continuation: Continuation = { ...rest, revision: rest.revision + 1, state: "started", run: input.run };
      held.nodes.set(node.id, { ...node, continuation });
      const shared = _claim?.mode === "start" && _claim.via !== undefined && node.state === "waiting";
      if (shared) moveTo(held, node.id, "ready");
      held.version += 1;
      await save(held);
      announce(held, { type: "wait", nodeId: node.id, state: "started" });
      if (shared) announce(held, { type: "node-state", nodeId: node.id, to: "ready" });
      return view(held);
    });
  };
}
