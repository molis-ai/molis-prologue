/**
 * **一跑绑在任务图节点上的那几步**（[统一协作合同](../../../../../docs/slices/taskboard-collaboration.md)「绑定」）：
 * 开跑前核、开尝试、首个 Provider 请求前把 Run 绑上去、收尾。
 *
 * 板归 `orchestration/core` 的 `RunBoard`，这里只是编排：谁在什么时候调它的哪个方法。每一步里
 * 「读版本 → 调用」都在同一个同步段里（`guard` 在调用时同步核版本），所以中间插不进别的改图。
 */

import { createPrologueError, isPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { AgentCollaboration, BoardAssignee, BoardLimits, BoardScope, NodeProposal, RunBinding, RunBoard, TaskNode } from "./taskboard.js";
import { scopeForRun } from "./taskboard-graph.js";
import { isTerminal } from "./taskboard-contract.js";
import type { SubagentHandle, SubagentRegistry } from "./subagent.js";
import { generatedWaitReason, type RunWaitRequest, type WaitCondition, type WaitLimits, type WaitRegistry } from "./waits.js";
import { goneOnFrom, priorQuestions } from "./wait-observations.js";
import { subagentReportKey } from "./subagent-report.js";

/**
 * 板与节点编号的长度上限，和图自己的节点编号上限同一量级。
 *
 * 比归属里编号的上限（`effect-policy/core/pending-state.ts` 的 `ORIGIN_STAMP_CHARS`，256）窄：绑定过的步骤盖到归属
 * 的 `step` 上一定收得下，引擎不会盖出归属自己要拒的值。
 */
export const COLLABORATION_ID_CHARS = 200;
/** 一个节点此刻是这几个状态之一，才接得住一次新的开跑。 */
const BINDABLE: readonly TaskNode["state"][] = ["ready", "running", "waiting"];

/**
 * 同步校验并复制 App 给的 `collaboration`。在第一次 `await` 之前调：调用方事后改对象，改不了这一跑绑在哪。
 *
 * 只取 `board` 与可选的 `node` 两个字符串；别的键不看（不拒）——代次不是 App 能给的，它是开尝试那一刻节点自己的，
 * 给了也不用。只给 `board`：这一跑绑在板上、不持步骤，跑中途用 `board-open` 接一步。
 */
export function freezeCollaboration(given: unknown): AgentCollaboration | undefined {
  if (given === undefined) return undefined;
  const bad = (why: string): never => {
    throw createPrologueError("AGENT_START_INVALID", `collaboration ${why}`);
  };
  if (typeof given !== "object" || given === null || Array.isArray(given)) return bad("is { board, node? }.");
  const { board, node } = given as { readonly board?: unknown; readonly node?: unknown };
  for (const [name, value] of [["board", board], ...(node === undefined ? [] : [["node", node]])] as const) {
    if (typeof value !== "string" || value.length < 1 || value.length > COLLABORATION_ID_CHARS) {
      return bad(`needs a ${name} of 1 to ${String(COLLABORATION_ID_CHARS)} characters.`);
    }
  }
  try {
    mintRef("task-board", board as string);
  } catch {
    return bad(`board "${String(board)}" is not a task board id.`);
  }
  return Object.freeze(node === undefined ? { board: board as string } : { board: board as string, node: node as string });
}

/** 这一跑是谁：核「负责人是不是这个会话（或交给这个会话的角色）」用。 */
interface CollaborationWho {
  readonly session: ExactRef<"session">;
  readonly character?: ExactRef<"character"> | undefined;
}

/**
 * 开跑前的只读核对。核不过这一次起不来、不消耗开始键、图一个字节不动。
 * 同步：板和节点都在内存里。只绑板（没给 `node`）的只核板在。
 *
 * 节点写着别人（别的会话、别的角色）是明确失败；**还没定负责人的放行**：开尝试那一步把它认领给这个会话（同一次写入）。
 */
export function checkCollaboration(boards: RunBoard, collaboration: AgentCollaboration, who: CollaborationWho): void {
  const board = boards.get(mintRef("task-board", collaboration.board));
  if (collaboration.node === undefined) return;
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
  assertHolder(node, who);
}

/** 负责人是这一跑（这个会话，或交给这个会话的角色）或者还没定；写着别人就是 `TASKBOARD_NOT_ASSIGNED`。 */
function assertHolder(node: TaskNode, who: CollaborationWho): void {
  const holder = node.assignee;
  if (holder === undefined) return;
  const mine =
    (holder.kind === "session" && holder.id === who.session.id) ||
    (holder.kind === "character" && who.character !== undefined && holder.id === who.character.id);
  if (!mine) {
    throw createPrologueError(
      "TASKBOARD_NOT_ASSIGNED",
      `"${node.id}" is assigned to ${holder.kind} ${holder.id}; only its assignee runs it.`,
    );
  }
}

/** 开了尝试之后这一跑手里的东西：绑定位置，和那次尝试的编号。 */
export interface CollaborationCell {
  readonly binding: RunBinding;
  readonly attempt: string;
}

/**
 * 开一次尝试（`dispatching`），请求键是这个开始键：同一个开始键回的是同一次尝试。还没定负责人的节点在同一次写入里
 * 认领给这个会话（`beginAttempt` 的 `claim`）。
 *
 * 开之前在同一个同步段里再核一遍负责人（会话或角色，同 `checkCollaboration`），并记下此刻节点的代次，交给写入核
 * （`scope`）：准入之后改派给了别人，这里就是 `TASKBOARD_NOT_ASSIGNED`；核完到写入之间改派、交接、认领了（代次变了），
 * 写入时是 `TASKBOARD_STALE_GENERATION`。两种都零写入、零绑定。
 *
 * 回的尝试要还是 `dispatching` 且开在节点现在这一代上才用——已经 `running` / 收场的是这个键早先开过的一跑，
 * 开在旧一代的是旧权威的：一律拒绝，不「接着用」。
 *
 * `placing`：这一步由放它的那一跑定（派子任务、`board-open`），和尝试**同一次写入**：`add` 是新的一步（负责人由提案定），
 * `take` 是把点名的一步从 `from` 交给这个会话。位置核的是放它的那一跑持着的那一步（`scope`，没持步骤就不核）。放不上或
 * 开不了，板一个字节不动。
 */
export async function openCollaborationAttempt(
  boards: RunBoard,
  collaboration: Required<AgentCollaboration>,
  who: CollaborationWho,
  idempotencyKey: string,
  nowMs: number,
  extra?: {
    readonly assertCurrent?: () => void;
    /** 谁派出的：只作来源，不作授权。 */
    readonly origin?: { readonly session: ExactRef<"session">; readonly run: ExactRef<"run"> };
    readonly placing?: {
      readonly scope?: BoardScope;
      readonly expectedVersion?: number;
      readonly limits?: BoardLimits;
      readonly add?: NodeProposal;
      readonly take?: { readonly from: BoardAssignee | undefined; readonly note: string };
    };
  },
): Promise<CollaborationCell> {
  const ref = mintRef("task-board", collaboration.board);
  const requestKey = `start:${idempotencyKey}`;
  const origin = extra?.origin;
  const placing = extra?.placing;
  let scope: BoardScope | undefined = placing?.scope;
  if (placing === undefined) {
    const seen = boards.get(ref).nodes.find((one) => one.id === collaboration.node);
    if (seen === undefined) {
      throw createPrologueError("TASKBOARD_NOT_FOUND", `Board ${collaboration.board} has no node "${collaboration.node}".`);
    }
    assertHolder(seen, who);
    scope = { node: seen.id, generation: seen.generation };
  }
  const after = await boards.beginAttempt({
    ref,
    nodeId: collaboration.node,
    ...(placing?.expectedVersion === undefined ? {} : { expectedVersion: placing.expectedVersion }),
    ...(scope === undefined ? {} : { scope: scopeForRun(scope, extra?.assertCurrent) }),
    attempt: { session: who.session, requestKey, ...(origin === undefined ? {} : { origin }) },
    atMs: nowMs,
    ...(placing === undefined ? { claim: true as const } : {
      ...(placing.add === undefined ? {} : { add: placing.add }),
      ...(placing.take === undefined ? {} : { take: placing.take }),
      ...(placing.limits === undefined ? {} : { limits: placing.limits }),
    }),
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
 * 首个 Provider 请求之前：把 Run 绑到尝试上，并把节点带到 `running`（`ready` 或 `waiting` 来的）——**同一次写入**
 * （`bindAttempt` 的 `start`），中间不会停在「尝试在跑、节点还没开工」。
 *
 * 开尝试之后节点换了手（代次变了）这一跑不该开始：先问一句位置，写入时再按尝试的代次核一遍。
 */
export async function bindCollaborationRun(
  boards: RunBoard,
  cell: CollaborationCell,
  run: ExactRef<"run">,
): Promise<void> {
  const { binding } = cell;
  const ref = mintRef("task-board", binding.board);
  boards.assertScope(ref, binding);
  await boards.bindAttempt({
    ref,
    nodeId: binding.node,
    attemptId: cell.attempt,
    run,
    start: true,
  });
}

/**
 * `board-open`: a run bound to a board takes up a step on it — a ready one already there, or a new one it adds — and
 * holds it: the attempt opens and the run is bound to it, the step `running`, as at the start of a run
 * (`openCollaborationAttempt` then `bindCollaborationRun`).
 *
 * One step at a time. The step it holds must have finished first (`TASKBOARD_CONFLICT`); its attempt is then settled
 * before the next one opens. A new step goes on the board in the same write as its attempt (`openCollaborationAttempt`'s
 * `placing`): one whose dependencies have not all succeeded, or whose attempt cannot open, leaves nothing behind. A new step
 * the run then cannot be bound to is cancelled, so no one is left holding a step nothing runs. Taking up an existing step
 * follows the start's rules (`checkCollaboration`).
 */
export async function takeUpStep(boards: RunBoard, input: {
  readonly board: string;
  readonly assertCurrent?: () => void;
  readonly held: CollaborationCell | undefined;
  readonly who: CollaborationWho;
  readonly run: ExactRef<"run">;
  /** Unique to this take-up: the attempt's request key. */
  readonly key: string;
  readonly step: { readonly node: string } | { readonly add: NodeProposal; readonly version: number };
  readonly limits: BoardLimits;
  readonly now: () => Promise<number>;
}): Promise<CollaborationCell> {
  const ref = mintRef("task-board", input.board);
  const nodes = boards.get(ref).nodes;
  const isUnder = (ancestor: string, start: string | undefined): boolean => {
    const seen = new Set<string>();
    for (let at = start; at !== undefined && !seen.has(at); at = nodes.find((one) => one.id === at)?.parent) {
      if (at === ancestor) return true;
      seen.add(at);
    }
    return false;
  };
  let underHeld = false;
  if (input.held !== undefined) {
    const was = nodes.find((one) => one.id === input.held?.binding.node);
    const targetId = "node" in input.step ? input.step.node : undefined;
    const target = targetId === undefined ? undefined : nodes.find((one) => one.id === targetId);
    underHeld = was !== undefined && ("add" in input.step
      ? isUnder(was.id, input.step.add.parent)
      : target !== undefined && target.id !== was.id && isUnder(was.id, target.parent));
    if (was !== undefined && was.generation === input.held.binding.generation && !isTerminal(was.state) && !underHeld) {
      throw createPrologueError("TASKBOARD_CONFLICT", `You still hold "${was.id}" (${was.state}); report it finished before taking up another step. Nothing changed.`);
    }
  }
  const added = "add" in input.step ? input.step.add.id : undefined;
  const node = added ?? (input.step as { readonly node: string }).node;
  let cell: CollaborationCell | undefined;
  try {
    if ("add" in input.step) {
      cell = await openCollaborationAttempt(boards, { board: input.board, node }, input.who, input.key, await input.now(), {
        ...(input.assertCurrent === undefined ? {} : { assertCurrent: input.assertCurrent }),
        placing: {
          add: { ...input.step.add, assignee: input.who.session },
          expectedVersion: input.step.version,
          limits: input.limits,
          ...(underHeld && input.held !== undefined ? { scope: { node: input.held.binding.node, generation: input.held.binding.generation } } : {}),
        },
      });
    } else {
      checkCollaboration(boards, { board: input.board, node }, input.who);
      if (underHeld && input.held !== undefined) {
        boards.assertScope(ref, input.held.binding);
      }
      cell = await openCollaborationAttempt(boards, { board: input.board, node }, input.who, input.key, await input.now(),
        input.assertCurrent === undefined ? undefined : { assertCurrent: input.assertCurrent });
    }
    if (input.held !== undefined) {
      await settleCollaborationAttempt(boards, input.held, "completed", await input.now());
    }
    await bindCollaborationRun(boards, cell, input.run);
    return cell;
  } catch (error) {
    // Nothing is left behind: an attempt that opened is settled as refused, and a step it opened on with it is cancelled.
    if (cell !== undefined) await settleCollaborationAttempt(boards, cell, { refused: isPrologueError(error) ? error.code : "BOARD_OPEN_FAILED" }, await input.now()).catch(() => undefined);
    if (cell !== undefined && added !== undefined) await boards.transition({ ref, nodeId: added, to: "cancelled", scope: { node: added, generation: cell.binding.generation } }).catch(() => undefined);
    throw error;
  }
}

/**
 * 准备一笔副作用的这一刻，这一跑在板上做的是哪一步：**只认它的绑定节点**——这个节点此刻在 `running`、代次还是
 * 这一跑开尝试时的那一代，就是它；否则回 `undefined`，不猜。
 *
 * 后代不看：子任务那一步由子 Run 自己绑、自己盖（`surfaces.ts` 派子任务时给子 Run 的 `collaboration`），这一跑的
 * 写经过的是这一跑自己的门，能是的只有绑定节点。后代在跑也不挡绑定节点。绑定节点不在跑（例如这一跑已经把它报成
 * `blocked` 或 `succeeded`）或代次变了（节点换了手，这一跑不再是它的执行者），这一跑此刻就不是哪一步的执行者，不盖。
 *
 * 板已经不在（`TASKBOARD_NOT_FOUND`）同样回 `undefined`：归属是附带的，不能因为它让过门失败。**只认这一个**——
 * 读板时别的错误（存储不可用、实现的缺陷）照常抛出：吞掉它们，归属就会悄悄缺一栏，没有人知道板出了问题。
 * 同步，板在内存里。
 */
export function runningStepOf(
  boards: RunBoard,
  binding: RunBinding,
): { readonly board: string; readonly node: string; readonly generation: number } | undefined {
  const ref = mintRef("task-board", binding.board);
  let nodes: readonly TaskNode[];
  try {
    nodes = boards.get(ref).nodes;
  } catch (error) {
    // 板已经不在：没有可说的步骤，过门照常。其余错误不是「板不在」，不吞。
    if (isPrologueError(error) && error.code === "TASKBOARD_NOT_FOUND") {
      return undefined;
    }
    throw error;
  }
  const node = nodes.find((one) => one.id === binding.node);
  if (node === undefined || node.state !== "running" || node.generation !== binding.generation) {
    return undefined;
  }
  return { board: binding.board, node: node.id, generation: node.generation };
}

/** Run 的终态，原样落成尝试的收场原因。`completed` 不带原因。 */
type CollaborationOutcome = "completed" | "failed" | "cancelled" | { readonly refused: string };

/**
 * Run 结束：收掉这次尝试。节点自己的状态不动——Run 结束不等于节点成功，节点怎么走由 `board-report` 或人说了算。
 * 尝试已经被别的路径收过场（例如重启恢复）就不再动它。
 */
export async function settleCollaborationAttempt(
  boards: RunBoard,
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

/**
 * A top-level run bound to a step ends with subagents it dispatched in the background still running: the step waits for
 * all of them, and goes on before that only when one fails or asks a question (`early`), so work handed out in parts comes back
 * to one round. Nothing is armed when the step already has a continuation on its way, has moved on, or nothing it dispatched
 * is still running or ended untold. Past the condition limit (`config.waits.maxConditions`) the children that already ended
 * untold go first, so none is skipped for the running ones; the ones left out are armed for by the run that wakes, and come
 * back as reports, as before.
 *
 * A run that failed, or had only its reply stopped, leaves the same behind (`interrupted`): nobody else would tell the session of it. What
 * ended is then gone on from once, whatever becomes of the run that goes on: while the model is unreachable, one failed run must not
 * start the next. A child that was called off brought nothing and is no reason to go on, and neither is a question that waits for the person
 * by then (`questionForPerson`): it is theirs to answer. One asked after this counts, as after any run.
 */
export async function armBackgroundWake(input: {
  readonly boards: RunBoard;
  readonly waits: WaitRegistry;
  readonly subagents: Pick<SubagentRegistry, "list">;
  readonly session: ExactRef<"session">;
  readonly run: ExactRef<"run">;
  readonly binding: RunBinding;
  readonly nowMs: number;
  /** The children whose end this run was already told of; one it dispatched that ended untold is waited for with the rest. */
  readonly reminded: ReadonlySet<string>;
  readonly parked?: (child: Pick<SubagentHandle, "run" | "session">) => boolean;
  readonly unread?: (previous: readonly SubagentHandle[]) => Promise<ReadonlySet<string>>;
  /** A reply-only stop cancels synchronous children. Only accepted background work may wake its parent. */
  readonly retained?: ReadonlySet<string>;
  /** The run ended without its last words. */
  readonly interrupted?: boolean;
  /** The question already left for the person as this run ended. */
  readonly questionForPerson?: (child: Pick<SubagentHandle, "session">) => string | undefined;
  readonly limits: Pick<WaitLimits, "maxConditions" | "maxReasonChars" | "autoContinue">;
}): Promise<void> {
  const { boards, binding, session } = input;
  const ref = mintRef("task-board", binding.board);
  const nodes = boards.get(ref).nodes;
  const step = nodes.find((one) => one.id === binding.node);
  if (step?.state !== "running" || step.generation !== binding.generation) return;
  if (step.continuation !== undefined && ["armed", "eligible", "claimed"].includes(step.continuation.state)) return;
  type Candidate = { child: SubagentHandle; on: WaitCondition; name: string; node: string; attempt: string; forPerson: string | undefined };
  const finished: Candidate[] = [], going: Candidate[] = [];
  // Capture the registry and the corresponding board steps together before reading
  // receipts. If a step ends during that read, arm will observe it immediately.
  for (const child of input.subagents.list()) {
    if (child.parentSession.id !== session.id || child.authority?.fromBoard) continue;
    if (input.retained && child.parentRun.id === input.run.id && !input.retained.has(child.ref.id)) continue;
    const active = child.state === "running" || !!child.queued || (child.state === "reconcile-required" && input.parked?.(child));
    if (!active && (input.reminded.has(subagentReportKey(child)) || input.interrupted && child.state === "cancelled")) continue;
    const from = child.authority?.parentNode !== undefined && child.authority.parentGeneration !== undefined
      ? { board: child.authority.board, node: child.authority.parentNode, generation: child.authority.parentGeneration }
      : boards.attemptOf(child.parentRun);
    if (from?.board.id !== binding.board || from.node !== binding.node || from.generation !== binding.generation) continue;
    // A helper can open several steps in one run. The dispatcher waits for the work it handed out,
    // including a new run on that assignment after the person answers a parked question.
    const assigned = child.authority ?? boards.attemptOf(child.run);
    if (assigned?.board.id !== binding.board) continue;
    const node = nodes.find(one => one.id === assigned.node), attempt = node?.attempts.at(-1);
    if (!node || attempt?.run?.id !== child.run.id || attempt.session.id !== (child.runSession ?? child.session).id
      || (active && node.state === "cancelled")) continue;
    (active ? going : finished).push({
      child, on: { kind: "node", board: binding.board, node: node.id, asks: {} }, node: node.id, attempt: attempt.id,
      forPerson: input.interrupted && active ? input.questionForPerson?.(child) : undefined,
      name: child.character === undefined ? child.ref.id : `${child.ref.id} (${child.character.id})`,
    });
  }
  // Under an explicit condition limit, give siblings that have not yet woken us the next available place.
  if (going.length > input.limits.maxConditions) {
    const previous = priorQuestions(input.waits.list({ board: binding.board, node: binding.node }), session.id, binding);
    const alreadyHeard = ({ node }: Candidate) => Number([...(previous.get(node)?.values() ?? [])].includes("satisfied"));
    going.sort((a, b) => alreadyHeard(a) - alreadyHeard(b));
  }
  const previous = finished.flatMap(({ child }) => child.parentRun.id === input.run.id ? [] : [child]);
  const unread = previous.length ? await input.unread?.(previous) : undefined;
  const before = input.interrupted ? goneOnFrom(input.waits.list({ board: binding.board, node: binding.node }), session.id, binding) : undefined;
  const ended = finished.filter(({ child, node, attempt }) => (child.parentRun.id === input.run.id || unread?.has(subagentReportKey(child)))
    && !before?.get(node)?.has(attempt));
  const armed = [...ended, ...going].slice(0, input.limits.maxConditions);
  if (armed.length < 1) return;
  const on = armed.map((one) => one.on);
  const names = armed.map((one) => one.name);
  const said = `the subagents dispatched in the background: ${names.join(", ")} — all of them, or sooner if one fails or asks`;
  const request: RunWaitRequest = {
    // A reply-only stop cancels that Run. The surviving children's wake belongs to the
    // current board step, so recovery must not retire it with the stopped reply.
    session, ...(input.retained === undefined && { run: input.run }), by: "agent", runEnded: true,
    questionsForPerson: armed.map(one => one.forPerson),
    reason: generatedWaitReason(said, input.limits.maxReasonChars),
    arrangement: {
      scope: { kind: "board-step", board: binding.board, node: binding.node, generation: binding.generation },
      on, mode: "all", until: "settled", early: true, onFailure: "continue", onEarlyContinue: "keep",
      autoContinue: input.limits.autoContinue,
    },
  };
  await input.waits.arm(request, input.nowMs);
}

/** Track only new activity in the active step and its subtree. With a board alone, use ownership or this run's receipts. */
export function observeObjectiveBoard(boards: Pick<RunBoard, "get" | "subscribe">, focus: () => AgentCollaboration | undefined, run: string, session: string) {
  const touched = new Set<string>();
  const dispose = boards.subscribe(event => {
    if ("nodeId" in event && event.board === focus()?.board) touched.add(event.nodeId);
  });
  function inspect() {
    const at = focus();
    const board = at && boards.get(mintRef("task-board", at.board));
    const parents = board && at?.node && touched.size ? new Map(board.nodes.map(node => [node.id, node.parent])) : undefined;
    function inSubtree(id: string) {
      for (let current: string | undefined = id; current !== undefined; current = parents?.get(current)) {
        if (current === at?.node) return true;
      }
      return false;
    }
    const changed = board?.nodes.some(node => touched.has(node.id) && (at?.node ? inSubtree(node.id) :
      (node.assignee?.kind === "session" && node.assignee.id === session) ||
      node.addedIn?.run === run || node.revisedIn?.run === run ||
      node.reports.some(report => report.madeIn?.run === run))) ?? false;
    return { board, changed };
  }
  return {
    dispose,
    changed: () => touched.size > 0 && inspect().changed,
    take() {
      const current = inspect();
      touched.clear();
      return current;
    },
  };
}
