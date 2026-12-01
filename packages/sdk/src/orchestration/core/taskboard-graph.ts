import { isTerminal } from "./taskboard-contract.js";
import {
  createPrologueError,
  type ExactRef
} from "../../kernel/core/index.js";
import { ALLOWED, inputRefs, LIVE_CONTINUATION, MAX_BOARD_INPUT_REFS, type BoardLimits, type BoardScope, type Continuation, type ContinuationState, type Held, type NodeAttempt, type NodeProposal, type NodeState, type TaskBoard, type TaskNode } from './taskboard-contract.js';
export const prune = (held: Held): void => {
  if (held.keepFinished === undefined) return;
  const nodes = held.order.map((id) => held.nodes.get(id) as TaskNode);
  const active = nodes.filter((node) => !isTerminal(node.state));
  const waitedOn = new Set(active.flatMap((node) => (node.parent === undefined ? node.dependsOn : [...node.dependsOn, node.parent])));
  const finished = nodes.filter((node) => isTerminal(node.state) && !waitedOn.has(node.id));
  const drop = new Set(finished.slice(0, Math.max(0, finished.length - held.keepFinished)).map((node) => node.id));
  if (drop.size < 1) return;
  held.order = held.order.filter((id) => !drop.has(id));
  for (const id of drop) {
    held.nodes.delete(id);
    held.resumed.delete(id);
  }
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
  return { ref: held.ref, key: held.key, version: held.version, nodes };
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
export const draftOf = (held: Held): Held => ({ ...held, nodes: new Map(held.nodes), order: [...held.order], runs: new Map(held.runs), resumed: new Map(held.resumed), source: held });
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
/**
 * 一个没做成的节点回到「还没开工」：换代（`handedOff`），上一次的结束时刻不留——它还没结束。
 */
export const restarted = (node: TaskNode): TaskNode => {
  const { endedAtMs: _ended, abandoned: _putDown, ...rest } = handedOff(node);
  return { ...rest, state: "not-started" };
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
      if (next === "cancelled") cancelUnder(held, id, {});
      queue.push(id);
    }
  }
};
/**
 * A step that is cancelled takes the unfinished steps under it along (each on a new generation, so a late write from
 * whoever held one is refused). Finished ones stay as they are.
 */
const cancelUnder = (held: Held, from: string, ended: { readonly endedAtMs?: number }): void => {
  const queue = [from];
  while (queue.length > 0) {
    const at = queue.shift() as string;
    for (const id of held.order) {
      const node = held.nodes.get(id) as TaskNode;
      if (node.parent !== at || isTerminal(node.state)) continue;
      held.nodes.set(id, { ...handedOff(node), state: "cancelled", ...ended });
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
  if (to === "succeeded") {
    // **A step is done only when the steps under it are**: all finished, none failed.
    const under = [...held.nodes.values()].filter((one) => one.parent === node.id);
    const open = under.filter((one) => !isTerminal(one.state)).map((one) => one.id);
    // A failed step that was put down (`abandon`) no longer keeps the one above it from succeeding.
    const failed = under.filter((one) => one.state === "failed" && one.abandoned === undefined).map((one) => one.id);
    if (open.length > 0 || failed.length > 0) {
      throw createPrologueError(
        "TASKBOARD_CONFLICT",
        open.length > 0
          ? `"${node.id}" still has unfinished steps under it (${open.join(", ")}); it cannot succeed yet. Nothing changed.`
          : `A step under "${node.id}" failed (${failed.join(", ")}); it cannot succeed until that step is put down (board-revise change "abandon") or retried (by the app), or report "${node.id}" failed too. Nothing changed.`,
      );
    }
  }
  const ended = isTerminal(to) && atMs !== undefined ? { endedAtMs: atMs } : {};
  // A step that ends while a wait would end it no longer holds that wait: the registry cancels it at its next look.
  const { wait: _ending, ...unwaited } = node;
  const kept = isTerminal(to) && node.wait?.ends === true ? unwaited : node;
  held.nodes.set(node.id, to === "cancelled" ? { ...handedOff(node), state: to, ...ended } : { ...kept, state: to, ...ended });
  if (to === "cancelled") {
    cancelUnder(held, node.id, ended);
  }
  if (to === "failed") {
    cascade(held, node.id);
  }
  normalize(held);
};
/**
 * Whether a group of new steps can go on this board, **all of them or none**. Nothing is written here.
 */
export function validateAddition(held: Held, nodes: readonly NodeProposal[], limits: BoardLimits): void {
  if (nodes.length < 1) {
    throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", "Adding steps needs at least one step; nothing changed.");
  }
  // 一、体积。**超预算整组拒绝。**
  if (held.nodes.size + nodes.length > limits.maxNodes) {
    throw createPrologueError(
      "TASKBOARD_PROPOSAL_INVALID",
      `This board has ${String(held.nodes.size)} steps; ${String(nodes.length)} more would pass the limit of ${String(limits.maxNodes)}. Nothing changed.`,
    );
  }
  // 二、身份唯一：组里不重，也不和板上已有的重。
  const ids = new Set<string>();
  for (const node of nodes) {
    if (ids.has(node.id) || held.nodes.has(node.id)) {
      throw createPrologueError(
        "TASKBOARD_PROPOSAL_INVALID",
        held.nodes.has(node.id) ? `This board already has a step called "${node.id}"; nothing changed.` : `Two steps share the id "${node.id}"; nothing changed.`,
      );
    }
    ids.add(node.id);
  }
  const known = (id: string): boolean => ids.has(id) || held.nodes.has(id);
  for (const node of nodes) {
    // 三、缺失败策略。
    if (node.onFailure === undefined) {
      throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", `Step "${node.id}" has no failure policy; nothing changed.`);
    }
    // 三之二、输入引用：形状和上限。
    inputRefs(node.origins, `Step "${node.id}"`, [], limits.maxInputRefs ?? MAX_BOARD_INPUT_REFS);
    if (node.from !== undefined && (typeof node.from.board !== "string" || node.from.board.length < 1
      || typeof node.from.node !== "string" || node.from.node.length < 1)) {
      throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", `Step "${node.id}" says it came from { board, node } without both ids; nothing changed.`);
    }
    // 四、自依赖与悬空依赖。重复列的同一条依赖只算一条（进图时去重），不拒。
    if (node.dependsOn.includes(node.id)) {
      throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", `"${node.id}" depends on itself; nothing changed.`);
    }
    const missing = node.dependsOn.filter((dep) => !known(dep));
    if (missing.length > 0) {
      throw createPrologueError(
        "TASKBOARD_PROPOSAL_INVALID",
        `"${node.id}" depends on ${missing.join(", ")}, which this board does not have; nothing changed.`,
      );
    }
    if (node.parent !== undefined) {
      if (!known(node.parent)) {
        throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", `"${node.id}" sits under "${node.parent}", which this board does not have; nothing changed.`);
      }
      // **A step that already succeeded takes no new steps under it**: it would be done with work still open.
      if (held.nodes.get(node.parent)?.state === "succeeded") {
        throw createPrologueError("TASKBOARD_CONFLICT", `"${node.parent}" already succeeded; no step can be added under it. Nothing changed.`);
      }
    }
  }
  // 五、父子成环（组里的步骤互相挂在对方下面）。
  const parentOf = new Map(nodes.map((node) => [node.id, node.parent] as const));
  for (const node of nodes) {
    const seen = new Set<string>([node.id]);
    for (let at = parentOf.get(node.id); at !== undefined && parentOf.has(at); at = parentOf.get(at)) {
      if (seen.has(at)) {
        throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", `"${node.id}" would sit under itself; nothing changed.`);
      }
      seen.add(at);
    }
  }
  // 六、依赖成环。有环就永远没有「可以开工」的起点。（`wouldCycle` 按去重后的依赖数。）
  if (wouldCycle([...held.order.map((id) => held.nodes.get(id) as TaskNode), ...nodes])) {
    throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", "Those steps would make a dependency cycle; nothing changed.");
  }
}
