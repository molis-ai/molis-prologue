/**
 * **信走得到哪、在任务图上的位置**（[统一协作合同](../../../../../docs/slices/taskboard-collaboration.md)「通信」）。
 *
 * 同一作用域里的会话之间默认互通，作用域按结构说（会话没有项目字段）：同一棵会话树（同一个顶层会话和它底下派出的
 * 全部子任务——上级、下级、兄弟都算），或经板够得着（`boardsReach`：双方各在板上持有步骤，App 的板规则许双方改对方
 * 持步骤的板；不给规则就是都许）。App 给了可达判定（`SessionsReach`）时，寄信在树之外只问它、不再看板。别的会话收不到，
 * `DELIVERY_SCOPE_REFUSED`、零入队。交接（`handoff`）是同一张板上换手：
 * 收件会话要和发件会话在同一张板上持有步骤；跨板交办走 `board-plan`。
 *
 * 位置是可选的追踪标签：带了就要说得准——板在、两步都在、收件会话正是 `to` 那一步的负责人、回信的位置正好是原信的反向。
 *
 * 两半：
 * - `deriveEnvelopeScope`：发送一侧，从这一跑**受信的绑定**和收件会话派生出信的位置——模型只说收件会话（回信还说回哪封），
 *   位置不是它给的；收件会话在这张图上一步都不持有时不带位置照发，持有几步时取最近活跃的那一步；
 * - `admitEnvelopeScope`：投递前的窄口（装配根接到投递箱上）：带了位置的信要合上面那几条，不合就抛，零入队。
 *
 * 只核发送方当前的代次（在发送处，见 `surfaces.ts`），不核收件方的代次：父步骤换手之后，孩子仍能回信给父步骤，
 * 由父步骤的新持有者收到。
 */

import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { Envelope, EnvelopeInput, EnvelopeScope } from "../../delivery/core/index.js";
import type { RunBinding, TaskBoard, TaskBoardStore, TaskNode } from "./taskboard.js";
import { boardAllows, type BoardAccess } from "./board-access.js";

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

/** agents 之间要过作用域那一关的几种信。`inject` / `status` / `cancel-request` 跟着已有的往来走，由发送一侧核。 */
const SCOPED_KINDS: readonly string[] = ["request", "notice", "reply", "handoff"];

/** 一条会话在哪几张板上持有步骤。 */
const heldBoards = (boards: TaskBoardStore, session: ExactRef<"session">): readonly string[] =>
  [...new Set(boards.assignedTo(session).map((one) => one.ref.id))];

/**
 * App 的可达判定（`createRuntime({ sessionsReach })`）：发信会话够不够得着收信会话。**谁能给谁发由产品定，SDK 只负责送。**
 * 同步口，只回答够不够得着：不带也不改变信的位置、主体或权限。两端都来自 Runtime 受信的一侧（发件是这一跑的会话或
 * App 投递的发件人，收件是解析过的收件会话），模型给不了。抛错、回的不是 `true`（含 Promise）都按够不着。
 */
export type SessionsReach = (from: ExactRef<"session">, to: ExactRef<"session">) => boolean;

/**
 * 寄信在会话树之外够不够得着：App 给了判定就只问它（不再看板），不给就是经板够得着。
 */
export function sendReaches(
  boards: TaskBoardStore | undefined,
  access: BoardAccess | undefined,
  from: ExactRef<"session">,
  to: ExactRef<"session">,
  sessionsReach: SessionsReach | undefined,
): boolean {
  if (sessionsReach === undefined) return boards !== undefined && boardsReach(boards, access, from, to);
  try {
    return sessionsReach(from, to) === true;
  } catch {
    return false;
  }
}

/**
 * 两条会话经板够不够得着：`a` 许改 `b` 持步骤的某一张板，`b` 也许改 `a` 持步骤的某一张板（App 的板规则；不给规则就是
 * 都许，于是双方各在板上持有步骤即可）。哪些板同属一处只有 App 说得清，SDK 不另判。
 */
export function boardsReach(boards: TaskBoardStore, access: BoardAccess | undefined, a: ExactRef<"session">, b: ExactRef<"session">): boolean {
  const writes = (who: ExactRef<"session">, other: ExactRef<"session">): boolean =>
    heldBoards(boards, other).some((board) => boardAllows(access, { session: who }, board, "write"));
  return writes(a, b) && writes(b, a);
}

/**
 * 交接是同一张板上换手：两条会话在同一张板上持有步骤，而且 App 的规则许两边都改这张板（接手的要在那儿报进展）。
 * 信带了位置（模型那一侧）就是位置上那张板。
 */
function holdOnOneBoard(boards: TaskBoardStore, access: BoardAccess | undefined, a: ExactRef<"session">, b: ExactRef<"session">, on: string | undefined): boolean {
  const mine = new Set(heldBoards(boards, a));
  return heldBoards(boards, b).some((board) => (on === undefined || board === on) && mine.has(board)
    && boardAllows(access, { session: a }, board, "write") && boardAllows(access, { session: b }, board, "write"));
}

/**
 * 投递前的窄口（App 与模型两条路都过）。agents 受众的 request / notice / reply 只在同一作用域里走：同一棵会话树，
 * 或经板够得着（`boardsReach`）；交接只在同一张板上。带了位置的任何信都要说得准。
 */
export function admitEnvelopeScope(
  boards: TaskBoardStore,
  access: BoardAccess | undefined,
  request: EnvelopeInput,
  original: (ref: Envelope["ref"]) => Envelope | undefined,
  sameTree: (a: string, b: string) => boolean,
  sessionsReach?: SessionsReach,
): void {
  if (request.audience !== "people" && SCOPED_KINDS.includes(request.kind)) {
    if (request.kind === "handoff" ? !holdOnOneBoard(boards, access, request.from, request.to, request.scope?.board)
      : !sameTree(request.from.id, request.to.id) && !sendReaches(boards, access, request.from, request.to, sessionsReach)) {
      return refused(request.kind === "handoff"
        ? "A handoff goes to a session holding a step on the same task board, which the app's board rule lets both of you change; hand work to another board with board-plan"
        : unreachable(sessionsReach));
    }
  }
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

/**
 * 模型发出的信（**任何种类**，含 `inject`、`status`、`cancel-request`）走得到哪：收件会话和发件会话同一棵会话树，或经板
 * 够得着（`boardsReach`）；回信只回给原信的发件会话（撤回请求只撤自己发给对方的那封）。跟着一封信回话不绕过这一关。
 * App 直接投递不走这里——那是受信的调用方。
 */
export function assertModelEnvelopeReach(
  boards: TaskBoardStore | undefined,
  access: BoardAccess | undefined,
  from: ExactRef<"session">,
  to: ExactRef<"session">,
  sameTree: (a: string, b: string) => boolean,
  replyTo?: Pick<Envelope, "from" | "to" | "scope">,
  kind?: string,
  sessionsReach?: SessionsReach,
): void {
  if (replyTo !== undefined) {
    /*
     * 带位置的原信：一步换了手，那一步现在的持有者就是它的一端（父步骤换手之后孩子仍能回给父步骤，由新持有者收到；
     * 新持有者也能接着答或撤回）。方向由 `admitEnvelopeScope` 照旧核。没带位置的原信只认原来那两条会话。
     */
    const holds = (step: string | undefined): string | undefined => {
      if (boards === undefined || replyTo.scope === undefined || step === undefined) return undefined;
      try {
        const node = boards.get(mintRef("task-board", replyTo.scope.board)).nodes.find((one) => one.id === step);
        return node?.assignee?.kind === "session" ? node.assignee.id : undefined;
      } catch {
        return undefined;
      }
    };
    const is = (session: string, original: string, step: string | undefined): boolean => session === original || session === holds(step);
    const answers = kind === "cancel-request"
      ? is(from.id, replyTo.from.id, replyTo.scope?.from) && is(to.id, replyTo.to.id, replyTo.scope?.to)
      : is(from.id, replyTo.to.id, replyTo.scope?.to) && is(to.id, replyTo.from.id, replyTo.scope?.from);
    if (!answers) {
      refused(kind === "cancel-request"
        ? "Only the session that sent a request (or now holds its step) can withdraw it, and only from where it went"
        : "A reply goes back to the session that sent the envelope it answers (or the one now holding its step)");
    }
  }
  if (sameTree(from.id, to.id) || sendReaches(boards, access, from, to, sessionsReach)) return;
  refused(unreachable(sessionsReach));
}

/** 够不着时说给模型的那句话：给了判定就是 App 不让，不提板。 */
const unreachable = (sessionsReach: SessionsReach | undefined): string => sessionsReach === undefined
  ? "That session is neither in this session tree nor reachable on a task board"
  : "That session is not in this session tree, and the app does not let this session write to it";

/**
 * 模型在一跑里点名另一条会话（寄信、归档、分叉）够不够得着：同一棵会话树，或经板够得着（`boardsReach`，C-11）。
 * App 直接调的入口不走这里——那是受信的调用方。
 */
export function modelReaches(
  boards: TaskBoardStore | undefined,
  access: BoardAccess | undefined,
  from: ExactRef<"session">,
  to: ExactRef<"session">,
  sameTree: (a: string, b: string) => boolean,
): boolean {
  return sameTree(from.id, to.id) || (boards !== undefined && boardsReach(boards, access, from, to));
}

const ENDED: readonly string[] = ["succeeded", "failed", "cancelled"];

/**
 * 发送一侧：这一跑（绑定在 `binding.node`）要给会话 `to` 发信，走不走得到、位置是什么。不带位置就回 `undefined`。
 * 回信（`replyTo` 给了原信）的位置是原信的反向，并且只有原信收件的那一步能回；原信没带位置，回信也不带。
 * 新信在这张图上找 `to` 负责的步骤：有几步就取最近活跃的那一步（没结束的优先，再看最近一次改动）；一步都没有时，
 * 只有够得着的会话（`related`：同一棵会话树，或经板够得着）收得到、不带位置，交接则一律要求对方在这张图上，否则
 * `DELIVERY_SCOPE_REFUSED`。
 */
export function deriveEnvelopeScope(
  boards: TaskBoardStore,
  binding: RunBinding,
  to: string,
  related: (session: string) => boolean,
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
  if (held.length < 1) {
    if (kind === "handoff") return refused("A handoff goes to a session holding a step on the board this run is bound to");
    if (!related(to)) return refused("That session is neither in this session tree nor reachable on a task board");
    return undefined;
  }
  const rank = (one: TaskNode): [number, number] => [ENDED.includes(one.state) ? 0 : 1, one.changedAt ?? 0];
  const latest = held.reduce((best, one) => {
    const [a, b] = rank(one), [c, d] = rank(best);
    return a > c || (a === c && b >= d) ? one : best;
  });
  return { board: binding.board, from: binding.node, to: latest.id };
}
