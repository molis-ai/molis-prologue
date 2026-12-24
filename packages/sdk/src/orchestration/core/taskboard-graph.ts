import { isTerminal } from "./taskboard-contract.js";
import {
  createPrologueError,
  type ExactRef
} from "../../kernel/core/index.js";
import { ALLOWED, inputRefs, LIVE_CONTINUATION, MAX_BOARD_INPUT_REFS, type BoardLimits, type BoardRunStamp, type BoardScope, type Continuation, type ContinuationState, type Held, type NodeAttempt, type NodeProposal, type NodeState, type TaskBoard, type TaskNode } from './taskboard-contract.js';
/**
 * 裁掉用不着的，返回裁掉的步骤。给了 `keepFinished` 的板只留最近几个已结束的（被等着的、底下还有没结束步骤的、
 * 还在等的等待以步骤条件盯着的 `watched` 不裁：结束它的那次写不能先把它裁掉，等待得看得见它怎么结束的）。
 * 续跑记录只活在它换到的那一代上：那一步换了代（交接、改派、取消、重试），记录没有可放回的了，一并删。
 */
export const prune = (held: Held, watched: ReadonlySet<string> = new Set()): readonly string[] => {
  for (const [id, before] of held.resumed) {
    if (held.nodes.get(id)?.generation !== before.generation) held.resumed.delete(id);
  }
  if (held.keepFinished === undefined) return [];
  const nodes = held.order.map((id) => held.nodes.get(id) as TaskNode);
  const active = nodes.filter((node) => !isTerminal(node.state));
  const activeIds = new Set(active.map((node) => node.id));
  const waitedOn = new Set(active.flatMap((node) => (node.parent === undefined ? node.dependsOn : [...node.dependsOn, node.parent])));
  // 活跃父步骤底下未弃置（`abandoned === undefined`）的失败子步骤必须保留，防止绕过 `moveTo("succeeded")` 失败子步骤守卫。
  for (const node of nodes) {
    if (node.state === "failed" && node.abandoned === undefined && node.parent !== undefined && activeIds.has(node.parent)) {
      waitedOn.add(node.id);
    }
  }
  const hasActiveAttempt = (node: TaskNode): boolean =>
    node.attempts.some((one) => one.state === "dispatching" || one.state === "running" || one.state === "needs-reconciliation");
  const finished = nodes.filter((node) => isTerminal(node.state) && !waitedOn.has(node.id) && !watched.has(node.id) && !hasActiveAttempt(node));
  const drop = new Set(finished.slice(0, Math.max(0, finished.length - held.keepFinished)).map((node) => node.id));
  if (drop.size < 1) return [];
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
    const dropDeps = node.dependsOn.some((dep) => drop.has(dep));
    const dropParent = node.parent !== undefined && drop.has(node.parent);
    if (dropDeps || dropParent) {
      held.nodes.set(id, {
        ...node,
        ...(dropParent ? { parent: undefined } : {}),
        ...(dropDeps ? { dependsOn: node.dependsOn.filter((dep) => !drop.has(dep)) } : {}),
      });
    }
  }
  return [...drop];
};
export function snapshotNode(node: TaskNode): TaskNode {
  // Share unchanged cells. Clone just the changed cell before freezing it, so
  // a caller still owns their nested proposal and cannot mutate board state.
  const copy = structuredClone(node);
  const seal = (value: unknown): void => {
    if (!value || typeof value !== "object" || Object.isFrozen(value)) return;
    Object.freeze(value);
    for (const child of Object.values(value)) seal(child);
  };
  seal(copy);
  return copy;
}

/**
 * 这次改动动了哪几格，返回它们。和草稿的来处比、按对象身份：改一格就换掉那一格的对象，所以没有哪一处要另外标脏。
 * 一格算动了：步骤本身换了、绑在它上面的 Run 增减了、它的续跑记录变了。步骤换了的记下这一版（`changedAt`）。
 * 没有来处的（新开的板）每一格都算。
 */
export const stamp = (held: Held): ReadonlySet<string> => {
  const before = held.source;
  const touched = new Set<string>();
  for (const [run, entry] of held.runs) if (before?.runs.get(run) !== entry) touched.add(entry.node);
  for (const [run, entry] of before?.runs ?? []) if (held.runs.get(run) !== entry) touched.add(entry.node);
  for (const id of held.order) {
    const node = held.nodes.get(id) as TaskNode;
    const changed = before?.nodes.get(id) !== node;
    if (changed) held.nodes.set(id, snapshotNode({ ...node, changedAt: held.version }));
    if (changed || before?.resumed.get(id) !== held.resumed.get(id)) touched.add(id);
  }
  // A step pruned in this change has no row to write, only one to delete.
  for (const id of touched) if (!held.nodes.has(id)) touched.delete(id);
  return touched;
};
export const view = (held: Held): TaskBoard => {
  const nodes = held.order.map((id) => held.nodes.get(id) as TaskNode);
  return Object.freeze({ ref: held.ref, key: held.key, version: held.version, nodes: Object.freeze(nodes) });
};
/** 这一步停在第几版。`run` 自己记的回执它早就知道，不算；别人看到的照算。 */
export const changedAt = (held: Held, id: string, run?: string): number => {
  const at = held.nodes.get(id)?.changedAt ?? held.version;
  const entry = run === undefined ? undefined : held.runs.get(run);
  return entry?.node === id && entry.receipted?.at === at ? entry.receipted.since : at;
};
export const staleness = (held: Held, expectedVersion: number | undefined, touched: readonly string[] | undefined, run?: string): void => {
  if (expectedVersion === undefined || held.version === expectedVersion) return;
  const moved = touched === undefined || expectedVersion > held.version ? undefined
    : touched.find((id) => held.nodes.has(id) && changedAt(held, id, run) > expectedVersion);
  if (touched !== undefined && expectedVersion < held.version && moved === undefined) return;
  throw createPrologueError(
    "TASKBOARD_CONFLICT",
    moved === undefined
      ? `That board is at version ${held.version}; nothing changed.`
      : `Step "${moved}" changed after version ${expectedVersion} (the board is at version ${held.version}); read it again. Nothing changed.`,
  );
};
export const draftOf = (held: Held): Held => ({
  ...held, nodes: new Map(held.nodes), order: [...held.order], runs: new Map(held.runs), resumed: new Map(held.resumed),
  stored: { ...held.stored, cells: new Map(held.stored.cells) }, source: held,
});
/**
 * 一张板删得了吗（`remove`）：板上还有在跑的就删不了，报 `TASKBOARD_CONFLICT`。在跑的是：步骤上开着的尝试（`dispatching` /
 * `running`，那一跑还在、会回来写）；结果未知、等人裁定的步骤（`needs-reconciliation`，裁定要回写这一步）；挂着的等待（落定
 * 时回来写这一步）；已被认领的接续（`claimed`，正在起跑）。待对账按步骤的状态看、不按尝试看：尝试记成
 * `needs-reconciliation` 之后就不再变，按它看，裁定过的板也永远删不掉。每一条都有出口：那一跑结束或重启收账、裁定把那一步
 * 挪出 `needs-reconciliation`、等待落定、接续起完或退回。没做完但没在跑的步骤不挡——删板就是不要它们了；只停在 `eligible`
 * 的接续也不挡，没有人在起它。只读。
 */
export const assertRemovable = (held: Held, watched: ReadonlySet<string> = new Set()): void => {
  const nodes = held.order.map((id) => held.nodes.get(id) as TaskNode);
  const named = (pick: (node: TaskNode) => boolean): string => nodes.filter(pick).map((node) => node.id).join(", ");
  const running = named((node) => node.attempts.some((one) => one.state === "dispatching" || one.state === "running"));
  const unknown = named((node) => node.state === "needs-reconciliation");
  const waiting = named((node) => node.wait !== undefined || node.continuation?.state === "claimed");
  const watchedNames = [...watched].join(", ");
  const why = running !== "" ? `a run is still working on ${running}`
    : unknown !== "" ? `the outcome on ${unknown} is not known yet; settle it first`
      : waiting !== "" ? `${waiting} still wait(s) or go(es) on from a wait`
        : watchedNames !== "" ? `another wait is still watching ${watchedNames} on it`
          : undefined;
  if (why !== undefined) throw createPrologueError("TASKBOARD_CONFLICT", `That board cannot be removed: ${why}. Nothing changed.`);
};
/** Keep the dispatcher's original authority when the Run moves to another step.
 * Only in-process writes carry this check. It runs inside the board's write lane. */
class DelegatedScope implements BoardScope {
  constructor(readonly node: string, readonly generation: number, readonly assertCurrent: () => void) {}
}
export function scopeForRun(scope: BoardScope, assertCurrent?: () => void): BoardScope {
  return assertCurrent === undefined ? scope : new DelegatedScope(scope.node, scope.generation, assertCurrent);
}
export const checkScope = (held: Held, at: BoardScope | undefined): void => {
  if (at === undefined) return;
  if (at instanceof DelegatedScope) at.assertCurrent();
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
export const continuationAt = (held: Held, nodeId: string, continuationId: string, revision: number, state: ContinuationState): TaskNode => {
  const node = held.nodes.get(nodeId);
  if (node === undefined) throw createPrologueError("TASKBOARD_NOT_FOUND", `That board has no node "${nodeId}".`);
  const continuation = node.continuation;
  if (continuation === undefined || continuation.ref.id !== continuationId || continuation.state !== state || continuation.revision !== revision) {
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
function validateAddition(held: Held, nodes: readonly NodeProposal[], limits: BoardLimits): void {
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

/**
 * Put a group of new steps on the draft, **all of them or none** (`validateAddition`), and settle which can start. The
 * one place a step comes onto a board: adding steps (`add`) and adding the step an attempt opens on (`beginAttempt`).
 */
export function insertSteps(held: Held, nodes: readonly NodeProposal[], limits: BoardLimits, addedIn?: BoardRunStamp): void {
  validateAddition(held, nodes, limits);
  for (const node of nodes) {
    const origins = inputRefs(node.origins, `"${node.id}"`, [], limits.maxInputRefs ?? MAX_BOARD_INPUT_REFS);
    held.nodes.set(node.id, {
      id: node.id,
      title: node.title,
      // 重复列的依赖只算一条。
      dependsOn: [...new Set(node.dependsOn)],
      parent: node.parent,
      // **进图时冻住。**
      onFailure: node.onFailure,
      state: "not-started",
      assignee: node.assignee,
      reports: [],
      generation: 1,
      attempts: [],
      ...(origins.length === 0 ? {} : { origins }),
      ...(node.from === undefined ? {} : { from: { board: node.from.board, node: node.from.node } }),
      ...(addedIn === undefined ? {} : { addedIn }),
    });
    held.order.push(node.id);
  }
  normalize(held);
}
