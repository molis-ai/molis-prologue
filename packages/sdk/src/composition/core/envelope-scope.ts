/**
 * **受限通信：agents 受众的信只在任务图上相邻的步骤之间走**（[统一协作合同](../../../../../docs/slices/taskboard-collaboration.md)「受限通信」）。
 *
 * 两半：
 * - `deriveEnvelopeScope`：发送一侧，从这一跑**受信的绑定**和收件会话派生出信的位置——模型只说收件会话（回信还说回哪封），
 *   位置不是它给的；
 * - `admitEnvelopeScope`：投递前的窄口（装配根接到投递箱上）：同一张图、`from` 与 `to` 是父 / 子 / 同父的兄弟、
 *   收件人就是 `to` 那一步的负责人会话、回信的位置正好是原信的反向。不合就抛，零入队。
 *
 * 知道 Session 编号、同在一个 Home 都不构成授权；只核发送方当前的代次（在发送处，见 `surfaces.ts`），不核收件方的代次：
 * 父步骤换手之后，孩子仍能回信给父步骤，由父步骤的新持有者收到。
 */

import { createPrologueError, mintRef } from "../../kernel/core/index.js";
import type { Envelope, EnvelopeInput, EnvelopeScope } from "../../delivery/core/index.js";
import type { RunBinding, TaskBoard, TaskBoardStore, TaskNode } from "../../orchestration/core/index.js";

/** 任务图管着的几种信。`inject` 是 Runtime 自己写回的，`status` / `cancel-request` 跟着已有的请求走，不在此列。 */
const SCOPED_KINDS: readonly string[] = ["request", "notice", "reply", "handoff"];

const refused = (why: string): never => {
  throw createPrologueError("DELIVERY_SCOPE_REFUSED", `${why}; nothing was queued.`);
};

/** `to` 相对 `from` 是父、子，还是同一个父的兄弟。 */
function adjacent(nodes: readonly TaskNode[], from: TaskNode, to: TaskNode): boolean {
  if (from.id === to.id) return false;
  if (to.parent === from.id || from.parent === to.id) return true;
  return from.parent !== undefined && from.parent === to.parent && nodes.some((one) => one.id === from.parent);
}

const holderIs = (node: TaskNode, session: string): boolean => node.assignee?.kind === "session" && node.assignee.id === session;

function boardOf(boards: TaskBoardStore, id: string): TaskBoard {
  try {
    return boards.get(mintRef("task-board", id));
  } catch {
    return refused(`Board ${id} is not a task board of this Runtime`);
  }
}

/** 投递前的窄口。agents 受众的四种信必须带位置；带了位置的任何信都要合规矩。 */
export function admitEnvelopeScope(
  boards: TaskBoardStore,
  request: EnvelopeInput,
  original: (ref: Envelope["ref"]) => Envelope | undefined,
): void {
  const required = request.audience !== "people" && SCOPED_KINDS.includes(request.kind);
  const scope = request.scope;
  if (scope === undefined) {
    if (required) {
      throw createPrologueError(
        "DELIVERY_SCOPE_REQUIRED",
        `An agents envelope of kind "${request.kind}" travels between steps of a task graph and must say which; nothing was queued.`,
      );
    }
    return;
  }
  const board = boardOf(boards, scope.board);
  const from = board.nodes.find((one) => one.id === scope.from);
  const to = board.nodes.find((one) => one.id === scope.to);
  if (from === undefined || to === undefined) {
    return refused(`Board ${scope.board} has no step "${from === undefined ? scope.from : scope.to}"`);
  }
  if (!adjacent(board.nodes, from, to)) {
    return refused(`Step "${scope.to}" is not the parent, a child or a sibling of "${scope.from}"`);
  }
  if (!holderIs(to, request.to.id)) {
    return refused(`Step "${scope.to}" is not held by that session`);
  }
  if (request.inReplyTo !== undefined) {
    const asked = original(request.inReplyTo)?.scope;
    // 取消请求是请求方自己撤回：位置与原信同向；其余（回信、进展）是收件的那一步在答，位置是原信的反向。
    const fine = asked !== undefined && asked.board === scope.board &&
      (request.kind === "cancel-request"
        ? asked.from === scope.from && asked.to === scope.to
        : asked.to === scope.from && asked.from === scope.to);
    if (!fine) return refused("That is not an answer to, or a withdrawal of, a request between these two steps");
  } else if (request.kind === "reply" && request.audience !== "people") {
    return refused("A reply answers a request: it names the envelope it answers");
  }
}

/**
 * 发送一侧：这一跑（绑定在 `binding.node`）要给会话 `to` 发信，位置是什么。
 * 回信（`replyTo` 给了原信）的位置是原信的反向，并且只有原信收件的那一步能回；
 * 新信要在这一步相邻的步骤里找到唯一一步由 `to` 负责。
 */
export function deriveEnvelopeScope(
  boards: TaskBoardStore,
  binding: RunBinding,
  to: string,
  replyTo?: Envelope,
  kind?: string,
): EnvelopeScope {
  if (replyTo !== undefined) {
    const asked = replyTo.scope;
    if (kind === "cancel-request") {
      if (asked === undefined || asked.board !== binding.board || asked.from !== binding.node) {
        return refused("Only the step that made a request can withdraw it");
      }
      return { board: asked.board, from: asked.from, to: asked.to };
    }
    if (asked === undefined || asked.board !== binding.board || asked.to !== binding.node) {
      return refused("That request was not addressed to the step this run is bound to, so this run cannot answer it");
    }
    return { board: asked.board, from: asked.to, to: asked.from };
  }
  const board = boardOf(boards, binding.board);
  const from = board.nodes.find((one) => one.id === binding.node);
  if (from === undefined) return refused(`Board ${binding.board} no longer has the step "${binding.node}"`);
  const near = board.nodes.filter((one) => holderIs(one, to) && adjacent(board.nodes, from, one));
  if (near.length < 1) {
    return refused("No step of that session is next to the step this run is bound to (its parent, a child, or a sibling)");
  }
  if (near.length > 1) {
    return refused(`That session holds several steps next to yours (${near.map((one) => one.id).join(", ")}); nothing says which one this is for`);
  }
  return { board: binding.board, from: binding.node, to: (near[0] as TaskNode).id };
}
