/**
 * **一跑绑在任务图节点上的那几步**（[统一协作合同](../../../../../docs/slices/taskboard-collaboration.md)「绑定」）：
 * 开跑前核、开尝试、首个 Provider 请求前把 Run 绑上去、收尾。
 *
 * 板归 `orchestration/core` 的 `TaskBoardStore`，这里只是编排：谁在什么时候调它的哪个方法。每一步里
 * 「读版本 → 调用」都在同一个同步段里（`guard` 在调用时同步核版本），所以中间插不进别的改图。
 */

import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { AgentCollaboration, RunBinding, TaskBoardStore, TaskNode } from "../../orchestration/core/index.js";

/** 板与节点编号的长度上限，和图自己的节点编号上限同一量级。 */
const COLLABORATION_ID_CHARS = 200;
/** 一个节点此刻是这几个状态之一，才接得住一次新的开跑。 */
const BINDABLE: readonly TaskNode["state"][] = ["ready", "running", "waiting"];

/**
 * 同步校验并复制 App 给的 `collaboration`。在第一次 `await` 之前调：调用方事后改对象，改不了这一跑绑在哪。
 *
 * 只收 `board` 与 `node` 两个字符串；多余的键整次拒绝——代次不是 App 能给的，它是开尝试那一刻节点自己的。
 */
export function freezeCollaboration(given: unknown): AgentCollaboration | undefined {
  if (given === undefined) return undefined;
  const bad = (why: string): never => {
    throw createPrologueError("AGENT_START_INVALID", `collaboration ${why}`);
  };
  if (typeof given !== "object" || given === null || Array.isArray(given)) return bad("is { board, node }.");
  const keys = Object.keys(given);
  if (keys.some((key) => key !== "board" && key !== "node")) {
    return bad("names only a board and a node; the generation is the node's own, not the App's to give.");
  }
  const { board, node } = given as { readonly board?: unknown; readonly node?: unknown };
  for (const [name, value] of [["board", board], ["node", node]] as const) {
    if (typeof value !== "string" || value.length < 1 || value.length > COLLABORATION_ID_CHARS) {
      return bad(`needs a ${name} of 1 to ${String(COLLABORATION_ID_CHARS)} characters.`);
    }
  }
  try {
    mintRef("task-board", board as string);
  } catch {
    return bad(`board "${String(board)}" is not a task board id.`);
  }
  return Object.freeze({ board: board as string, node: node as string });
}

/** 这一跑是谁：核「负责人是不是这个会话（或交给这个会话的角色）」用。 */
export interface CollaborationWho {
  readonly session: ExactRef<"session">;
  readonly character?: ExactRef<"character"> | undefined;
}

/**
 * 开跑前的只读核对。核不过这一次起不来、不消耗开始键、图一个字节不动。
 * 同步：板和节点都在内存里。
 */
export function checkCollaboration(boards: TaskBoardStore, collaboration: AgentCollaboration, who: CollaborationWho): void {
  const board = boards.get(mintRef("task-board", collaboration.board));
  if (board.terminal) {
    throw createPrologueError("TASKBOARD_TERMINAL", `Board ${collaboration.board} is finished; a run cannot bind to it.`);
  }
  const node = board.nodes.find((one) => one.id === collaboration.node);
  if (node === undefined) {
    throw createPrologueError("TASKBOARD_NOT_FOUND", `Board ${collaboration.board} has no node "${collaboration.node}".`);
  }
  if (!BINDABLE.includes(node.state)) {
    throw createPrologueError(
      "TASKBOARD_CONFLICT",
      `"${node.id}" is ${node.state}; a run binds only to a ${BINDABLE.join(", ")} node.`,
    );
  }
  const holder = node.assignee;
  const mine =
    holder !== undefined &&
    ((holder.kind === "session" && holder.id === who.session.id) ||
      (holder.kind === "character" && who.character !== undefined && holder.id === who.character.id));
  if (!mine) {
    throw createPrologueError(
      "TASKBOARD_NOT_ASSIGNED",
      holder === undefined
        ? `"${node.id}" has no assignee; hand it to this session before binding a run to it.`
        : `"${node.id}" is assigned to ${holder.kind} ${holder.id}; only its assignee runs it.`,
    );
  }
}

/** 开了尝试之后这一跑手里的东西：绑定位置，和那次尝试的编号。 */
export interface CollaborationCell {
  readonly binding: RunBinding;
  readonly attempt: string;
}

/**
 * 开一次尝试（`dispatching`），请求键是这个开始键：同一个开始键回的是同一次尝试。
 *
 * 回的尝试要还是 `dispatching` 且开在节点现在这一代上才用——已经 `running` / 收场的是这个键早先开过的一跑，
 * 开在旧一代的是旧权威的：一律拒绝，不「接着用」。
 */
export async function openCollaborationAttempt(
  boards: TaskBoardStore,
  collaboration: AgentCollaboration,
  who: CollaborationWho,
  idempotencyKey: string,
  nowMs: number,
  /** 谁派出的：只作来源，不作授权。 */
  origin?: { readonly session: ExactRef<"session">; readonly run: ExactRef<"run"> },
): Promise<CollaborationCell> {
  const ref = mintRef("task-board", collaboration.board);
  const requestKey = `start:${idempotencyKey}`;
  const after = await boards.beginAttempt({
    ref,
    nodeId: collaboration.node,
    attempt: { session: who.session, requestKey, ...(origin === undefined ? {} : { origin }) },
    atMs: nowMs,
  });
  const node = after.nodes.find((one) => one.id === collaboration.node);
  const attempt = node?.attempts.find((one) => one.requestKey === requestKey);
  if (node === undefined || attempt === undefined) {
    throw createPrologueError("TASKBOARD_NOT_FOUND", `"${collaboration.node}" lost the attempt it just opened.`);
  }
  if (attempt.state !== "dispatching") {
    throw createPrologueError(
      "TASKBOARD_CONFLICT",
      `The start key "${idempotencyKey}" already opened an attempt on "${node.id}" (${attempt.state}); use a new key to run again.`,
    );
  }
  if (attempt.generation !== node.generation) {
    throw createPrologueError(
      "TASKBOARD_STALE_GENERATION",
      `The start key "${idempotencyKey}" opened its attempt on generation ${String(attempt.generation)}; "${node.id}" is on ${String(node.generation)} now.`,
    );
  }
  return Object.freeze({
    binding: Object.freeze({ board: collaboration.board, node: node.id, generation: attempt.generation }),
    attempt: attempt.id,
  });
}

/**
 * 首个 Provider 请求之前：把 Run 绑到尝试上，并把节点带到 `running`（`ready` 或 `waiting` 来的）。
 *
 * 开尝试之后节点换了手（代次变了）这一跑不该开始：先问一句位置，再绑。
 */
export async function bindCollaborationRun(
  boards: TaskBoardStore,
  cell: CollaborationCell,
  run: ExactRef<"run">,
): Promise<void> {
  const { binding } = cell;
  const ref = mintRef("task-board", binding.board);
  boards.assertScope(ref, binding);
  const bound = await boards.bindAttempt({
    ref,
    nodeId: binding.node,
    attemptId: cell.attempt,
    run,
  });
  const node = bound.nodes.find((one) => one.id === binding.node);
  if (node !== undefined && node.state !== "running") {
    await boards.transition({
      ref,
        nodeId: binding.node,
      to: "running",
      scope: binding,
    });
  }
}

/**
 * 准备一笔副作用的这一刻，这一跑在板上做的是哪一步：**绑定节点和它的后代**（按 `parent` 往下）里恰好只有一个
 * 节点在 `running`，就是它；零个或多个都回 `undefined`——不猜。
 *
 * 这是一条板上的事实（「准备时它是子树里唯一在跑的一步」），不看时间先后、不看工具参数，也不替模型挑一步：
 * 绑定节点自己在跑、后代里还有别的在跑（例如它派出的子任务）时，这一笔到底算哪一步说不清，就不盖。
 * 在跑的恰好是绑定节点自己、但它的代次已经不是这一跑开尝试时的（节点换了手，这一跑不再是它的执行者）也不盖。
 *
 * 板读不到（已不在）同样回 `undefined`：归属是附带的，不能因为它让过门失败。同步，板在内存里。
 */
export function runningStepOf(
  boards: TaskBoardStore,
  binding: RunBinding,
): { readonly board: string; readonly node: string; readonly generation: number } | undefined {
  let nodes: readonly TaskNode[];
  try {
    nodes = boards.get(mintRef("task-board", binding.board)).nodes;
  } catch {
    // 板已经不在：没有可说的步骤，过门照常。
    return undefined;
  }
  const inSubtree = new Set<string>([binding.node]);
  // 节点按 `parent` 成树（无环，进图时已校验）；按层往下扩，直到没有新增。
  for (let grew = true; grew; ) {
    grew = false;
    for (const node of nodes) {
      if (!inSubtree.has(node.id) && node.parent !== undefined && inSubtree.has(node.parent)) {
        inSubtree.add(node.id);
        grew = true;
      }
    }
  }
  const running = nodes.filter((node) => inSubtree.has(node.id) && node.state === "running");
  const only = running.length === 1 ? running[0] : undefined;
  if (only === undefined || (only.id === binding.node && only.generation !== binding.generation)) {
    return undefined;
  }
  return { board: binding.board, node: only.id, generation: only.generation };
}

/** Run 的终态，原样落成尝试的收场原因。`completed` 不带原因。 */
export type CollaborationOutcome = "completed" | "failed" | "cancelled" | { readonly refused: string };

/**
 * Run 结束：收掉这次尝试。节点自己的状态不动——Run 结束不等于节点成功，节点怎么走由 `board-report` 或人说了算。
 * 尝试已经被别的路径收过场（例如重启恢复）就不再动它。
 */
export async function settleCollaborationAttempt(
  boards: TaskBoardStore,
  cell: CollaborationCell,
  outcome: CollaborationOutcome,
  nowMs: number,
): Promise<void> {
  const { binding } = cell;
  const ref = mintRef("task-board", binding.board);
  const held = boards.get(ref);
  const attempt = held.nodes.find((one) => one.id === binding.node)?.attempts.find((one) => one.id === cell.attempt);
  if (attempt === undefined || (attempt.state !== "running" && attempt.state !== "dispatching")) return;
  const refused = typeof outcome === "object";
  const code = refused ? outcome.refused : outcome === "failed" ? "RUN_FAILED" : outcome === "cancelled" ? "RUN_CANCELLED" : undefined;
  await boards.settleAttempt({
    ref,
    nodeId: binding.node,
    attemptId: cell.attempt,
    state: refused ? "refused" : "settled",
    ...(code === undefined ? {} : { reason: { code } }),
    atMs: nowMs,
  });
  // A run that ends while its step has a continuation on its way (an open wait, or one over and not yet taken up) leaves the
  // step waiting (no live attempt), not done: the wait and its continuation decide what comes next
  // (docs/slices/taskboard-collaboration.md, 等待 and 接续).
  const after = boards.get(ref).nodes.find((one) => one.id === binding.node);
  const onItsWay = after?.continuation?.state === "armed" || after?.continuation?.state === "eligible" || after?.continuation?.state === "claimed";
  if (after?.state === "running" && onItsWay && !after.attempts.some((one) => one.state === "running" || one.state === "dispatching")) {
    await boards.transition({ ref, nodeId: binding.node, to: "waiting" });
  }
}
