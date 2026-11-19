import { isTerminal } from "./taskboard-contract.js";
import {
  createPrologueError,
  type ExactRef
} from "../../kernel/core/index.js";
import { ALLOWED, inputRefs, LIVE_CONTINUATION, type BoardLimits, type BoardScope, type Continuation, type ContinuationState, type Held, type NodeAttempt, type NodeState, type TaskBoard, type TaskBoardStore, type TaskNode } from './taskboard-contract.js';
export const prune = (held: Held): void => {
  if (held.standing === undefined) return;
  const nodes = held.order.map((id) => held.nodes.get(id) as TaskNode);
  const active = nodes.filter((node) => !isTerminal(node.state));
  const waitedOn = new Set(active.flatMap((node) => (node.parent === undefined ? node.dependsOn : [...node.dependsOn, node.parent])));
  const finished = nodes.filter((node) => isTerminal(node.state) && !waitedOn.has(node.id));
  const drop = new Set(finished.slice(0, Math.max(0, finished.length - held.standing.keepFinished)).map((node) => node.id));
  if (drop.size < 1) return;
  held.order = held.order.filter((id) => !drop.has(id));
  for (const id of drop) held.nodes.delete(id);
  for (const [run, entry] of held.runs) {
    if (drop.has(entry.node)) held.runs.delete(run);
  }
  for (const id of held.order) {
    const node = held.nodes.get(id) as TaskNode;
    if (node.dependsOn.some((dep) => drop.has(dep))) {
      held.nodes.set(id, { ...node, dependsOn: node.dependsOn.filter((dep) => !drop.has(dep)) });
    }
  }
};
export const stamp = (held: Held): void => {
  const before = held.source?.nodes;
  for (const id of held.order) {
    const node = held.nodes.get(id) as TaskNode;
    if (before?.get(id) === node || node.changedAt === held.version) continue;
    held.nodes.set(id, { ...node, changedAt: held.version });
  }
};
export const view = (held: Held): TaskBoard => {
  const nodes = held.order.map((id) => held.nodes.get(id) as TaskNode);
  return {
    ref: held.ref,
    version: held.version,
    nodes,
    // 整张图到终态 = 每个节点都到终态。A standing board stays open.
    terminal: held.standing === undefined && nodes.every((node) => isTerminal(node.state)),
  };
};
export const staleness = (held: Held, expectedVersion: number | undefined, touched: readonly string[] | undefined): void => {
  if (expectedVersion === undefined || held.version === expectedVersion) return;
  const moved = touched === undefined || expectedVersion > held.version ? undefined
    : touched.find((id) => held.nodes.has(id) && ((held.nodes.get(id) as TaskNode).changedAt ?? held.version) > expectedVersion);
  if (touched !== undefined && expectedVersion < held.version && moved === undefined) return;
  throw createPrologueError(
    "TASKBOARD_CONFLICT",
    moved === undefined
      ? `That board is at version ${held.version}; nothing changed.`
      : `Step "${moved}" changed after version ${expectedVersion} (the board is at version ${held.version}); read it again. Nothing changed.`,
  );
};
export const draftOf = (held: Held): Held => ({ ...held, nodes: new Map(held.nodes), order: [...held.order], runs: new Map(held.runs), source: held });
export const checkScope = (held: Held, at: BoardScope | undefined): void => {
  if (at === undefined) return;
  const node = held.nodes.get(at.node);
  if (node === undefined || node.generation !== at.generation) {
    throw createPrologueError(
      "TASKBOARD_STALE_GENERATION",
      `That run no longer holds "${at.node}" (generation ${String(at.generation)}); nothing changed.`,
    );
  }
};
export const indexRun = (held: Held, run: ExactRef<"run">, nodeId: string, attempt: NodeAttempt): void => {
  held.runs.set(run.id, { run: run.id, node: nodeId, attempt: attempt.id, generation: attempt.generation });
};
export const continuationAt = (held: Held, nodeId: string, revision: number, state: ContinuationState): TaskNode => {
  const node = held.nodes.get(nodeId);
  if (node === undefined) throw createPrologueError("TASKBOARD_NOT_FOUND", `That board has no node "${nodeId}".`);
  const continuation = node.continuation;
  if (continuation === undefined || continuation.state !== state || continuation.revision !== revision) {
    throw createPrologueError("TASKBOARD_CONTINUATION_CONFLICT",
      continuation === undefined ? `"${nodeId}" has no continuation.`
        : `"${nodeId}"'s continuation is ${continuation.state} at revision ${String(continuation.revision)}, not ${state} at ${String(revision)}; nothing changed.`);
  }
  return node;
};
export const handedOff = (node: TaskNode): TaskNode => {
  const { wait: _dropped, ...rest } = node;
  const live = node.continuation !== undefined && LIVE_CONTINUATION.includes(node.continuation.state);
  if (!live) return { ...rest, generation: node.generation + 1 };
  const { claim: _claim, ...continuation } = node.continuation as Continuation;
  return {
    ...rest, generation: node.generation + 1,
    continuation: { ...continuation, revision: continuation.revision + 1, state: "cancelled", reason: { code: "STEP_GENERATION_CHANGED" } }
  };
};
export const wouldCycle = (
  nodes: readonly { readonly id: string; readonly dependsOn: readonly string[] }[],
): boolean => {
  const uniqueDeps = new Map(nodes.map((one) => [one.id, new Set(one.dependsOn)] as const));
  const indegree = new Map(nodes.map((one) => [one.id, uniqueDeps.get(one.id)?.size ?? 0] as const));
  const queue = nodes.filter((one) => (indegree.get(one.id) ?? 0) === 0).map((one) => one.id);
  let visited = 0;
  while (queue.length > 0) {
    const at = queue.shift() as string;
    visited += 1;
    for (const node of nodes) {
      if (!uniqueDeps.get(node.id)?.has(at)) continue;
      const left = (indegree.get(node.id) ?? 0) - 1;
      indegree.set(node.id, left);
      if (left === 0) queue.push(node.id);
    }
  }
  return visited !== nodes.length;
};
export const normalize = (held: Held): void => {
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
      if (isTerminal(node.state)) {
        // 已经到终态的不改写。
        continue;
      }
      held.nodes.set(id, { ...handedOff(node), state: next });
      queue.push(id);
    }
  }
};
export const moveTo = (held: Held, nodeId: string, to: NodeState, atMs?: number): void => {
  const node = held.nodes.get(nodeId) as TaskNode;
  if (to === "running") {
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
  if (!ALLOWED[node.state].includes(to)) {
    throw createPrologueError(
      "TASKBOARD_CONFLICT",
      `A ${node.state} node cannot become ${to}; nothing changed.`,
    );
  }
  const ended = isTerminal(to) && atMs !== undefined ? { endedAtMs: atMs } : {};
  // A step that ends while a wait would end it no longer holds that wait: the registry cancels it at its next look.
  const { wait: _ending, ...unwaited } = node;
  const kept = isTerminal(to) && node.wait?.ends === true ? unwaited : node;
  held.nodes.set(node.id, to === "cancelled" ? { ...handedOff(node), state: to, ...ended } : { ...kept, state: to, ...ended });
  if (to === "failed") {
    cascade(held, node.id);
  }
  normalize(held);
};
export function validateProposal(proposal: Parameters<TaskBoardStore['admit']>[0], limits: BoardLimits): void {
  // 一、体积。**超预算整张拒绝。**
  if (proposal.standing !== undefined && (!Number.isSafeInteger(proposal.standing.keepFinished) ||
    proposal.standing.keepFinished < 0 || proposal.standing.keepFinished >= limits.maxNodes)) {
    throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", `A standing board keeps 0 to ${String(limits.maxNodes - 1)} finished nodes.`);
  }
  if (proposal.nodes.length < 1 && proposal.standing === undefined) {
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
    // 三之二、输入引用：形状和上限。**不对整张拒绝。**
    inputRefs(node.origins, `Node "${node.id}"`);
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


}
