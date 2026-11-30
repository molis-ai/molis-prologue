/**
 * **信在任务图上的位置：可选的追踪标签**（[统一协作合同](../../../../../docs/slices/taskboard-collaboration.md)「通信」）。
 *
 * 同一项目里已授权的会话之间默认互通：信不必带位置，也不限于任务图上相邻的两步。带了位置就是一张标签，要说得准——
 * 板在、两步都在、收件会话正是 `to` 那一步的负责人、回信的位置正好是原信的反向。
 *
 * 两半：
 * - `deriveEnvelopeScope`：发送一侧，从这一跑**受信的绑定**和收件会话派生出信的位置——模型只说收件会话（回信还说回哪封），
 *   位置不是它给的；收件会话在这张图上一步都不持有时不带位置照发，持有几步时取最近活跃的那一步；
 * - `admitEnvelopeScope`：投递前的窄口（装配根接到投递箱上）：带了位置的信要合上面那几条，不合就抛，零入队。
 *
 * 只核发送方当前的代次（在发送处，见 `surfaces.ts`），不核收件方的代次：父步骤换手之后，孩子仍能回信给父步骤，
 * 由父步骤的新持有者收到。
 */

import { createPrologueError, mintRef } from "../../kernel/core/index.js";
import type { Envelope, EnvelopeInput, EnvelopeScope } from "../../delivery/core/index.js";
import type { RunBinding, TaskBoard, TaskBoardStore, TaskNode } from "./taskboard.js";

const refused = (why: string): never => {
  throw createPrologueError("DELIVERY_SCOPE_REFUSED", `${why}; nothing was queued.`);
};

const holderIs = (node: TaskNode, session: string): boolean => node.assignee?.kind === "session" && node.assignee.id === session;

function boardOf(boards: TaskBoardStore, id: string): TaskBoard {
  try {
    return boards.get(mintRef("task-board", id));
  } catch {
    return refused(`Board ${id} is not a task board of this Runtime`);
  }
}

/** 投递前的窄口。不带位置的信照常投；带了位置的任何信都要说得准。 */
export function admitEnvelopeScope(
  boards: TaskBoardStore,
  request: EnvelopeInput,
  original: (ref: Envelope["ref"]) => Envelope | undefined,
): void {
  const scope = request.scope;
  if (scope === undefined) return;
  const board = boardOf(boards, scope.board);
  const from = board.nodes.find((one) => one.id === scope.from);
  const to = board.nodes.find((one) => one.id === scope.to);
  if (from === undefined || to === undefined) {
    return refused(`Board ${scope.board} has no step "${from === undefined ? scope.from : scope.to}"`);
  }
  if (from.id === to.id) return refused("A step does not write to itself");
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

const ENDED: readonly string[] = ["succeeded", "failed", "cancelled"];

/**
 * 发送一侧：这一跑（绑定在 `binding.node`）要给会话 `to` 发信，位置是什么。不带位置就回 `undefined`。
 * 回信（`replyTo` 给了原信）的位置是原信的反向，并且只有原信收件的那一步能回；原信没带位置，回信也不带。
 * 新信在这张图上找 `to` 负责的步骤：没有就不带位置；有几步就取最近活跃的那一步（没结束的优先，再看最近一次改动）。
 */
export function deriveEnvelopeScope(
  boards: TaskBoardStore,
  binding: RunBinding,
  to: string,
  replyTo?: Envelope,
  kind?: string,
): EnvelopeScope | undefined {
  if (replyTo !== undefined) {
    const asked = replyTo.scope;
    if (asked === undefined) return undefined;
    if (kind === "cancel-request") {
      if (asked.board !== binding.board || asked.from !== binding.node) {
        return refused("Only the step that made a request can withdraw it");
      }
      return { board: asked.board, from: asked.from, to: asked.to };
    }
    if (asked.board !== binding.board || asked.to !== binding.node) {
      return refused("That request was not addressed to the step this run is bound to, so this run cannot answer it");
    }
    return { board: asked.board, from: asked.to, to: asked.from };
  }
  const board = boardOf(boards, binding.board);
  const from = board.nodes.find((one) => one.id === binding.node);
  if (from === undefined) return refused(`Board ${binding.board} no longer has the step "${binding.node}"`);
  const held = board.nodes.filter((one) => one.id !== from.id && holderIs(one, to));
  if (held.length < 1) return undefined;
  const rank = (one: TaskNode): [number, number] => [ENDED.includes(one.state) ? 0 : 1, one.changedAt ?? 0];
  const latest = held.reduce((best, one) => {
    const [a, b] = rank(one), [c, d] = rank(best);
    return a > c || (a === c && b >= d) ? one : best;
  });
  return { board: binding.board, from: binding.node, to: latest.id };
}
