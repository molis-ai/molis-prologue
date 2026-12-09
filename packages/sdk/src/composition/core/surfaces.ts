/**
 * **模型点得到的那几个面。**
 *
 * 会话编排、派子 Agent、调 Skill——三样都是「模型在一次 Run 里点一下，
 * 引擎替它去找已有的主人办」。它们放在一起，是因为三件事的形状一样：
 * 拿这一次冻住的名单和配置，委托给对应模块的**唯一写入口**，不另存
 * 一份状态。
 *
 * 从装配根里搬出来的：那个文件是接线的地方，而这三样是**被接的东西**
 * ——它们不闭包捕获装配根的任何局部，全靠参数拿。
 */

import { freezeStart } from "../../agent/core/index.js";
import type { CharacterRegistry } from "../../character/core/index.js";
import { createDeliveryBox, type EnvelopeScope } from "../../delivery/core/index.js";
import { createPrologueError, fingerprintText, mintRef, stableStringify, type ExactRef } from "../../kernel/core/index.js";
import { parseSkillRef } from "../../agent/core/index.js";
import type { EvidenceLedger } from "../../observability/core/index.js";
import {
  describeAssignee,
  type BoardAssignee,
  type BoardLimits,
  type BoardScope,
  type RunBinding,
  type SessionCreatorLinks,
  type RunBoard
} from "../../orchestration/core/index.js";
import { createSession, judgeObjective, openSession, type Session } from "../../session/core/index.js";
import {
  assertIntentUnchanged,
  fillSkillBody,
  prepareSkillIntent,
  runScopedRecipe,
  type RecipeStep,
  type SkillInvocationMode,
  type SkillInvocationSource,
  type SkillManifest,
  type SkillReceipt,
  type SkillRegistry,
} from "../../skill/core/index.js";
import type { ResolvedConfig } from "./config.js";
import { assertBoardAccess, boardAllows, assertModelEnvelopeReach, deriveEnvelopeScope, modelReaches, sendReaches, type BoardAccess, type SessionsReach } from "../../orchestration/core/index.js";
import type { Runtime } from "./runtime.js";
import type { InnerCallScope, SessionControlSurface, TaskBoardSurface } from "../../agent/core/index.js";
import { createSystemToolRunner } from "../../agent/core/index.js";

export function sessionControlSurface(deps: {
  readonly knownSessions: Set<string>;
  /**
   * 这台 Runtime 的盘上有没有这条会话（没清除）。收件会话本进程里还没打开过时按它认（OM-C16）：落盘的会话不必先
   * `open()` 才收得到信；别的应用的、打错的、已清除的照旧收不到。
   */
  readonly recipientPresent: (session: string) => Promise<boolean>;
  readonly sessionDeps: () => Parameters<typeof createSession>[0];
  readonly runtime: Runtime;
  readonly delivery: ReturnType<typeof createDeliveryBox>;
  readonly session: Session;
  /**
   * 这一跑绑的位置（每次现取）和板：给了，这一跑发出的信在收件会话持有步骤时带上它在任务图上的位置（追踪标签）——从
   * 绑定和收件会话派生，不是模型给的——并先核发送方当前的代次（节点换手之后旧的跑发不出去）。
   */
  readonly collaboration?: () => RunBinding | undefined;
  readonly boards?: RunBoard;
  /** 收件会话是否和这一条同在一棵会话树里。 */
  readonly sameTree: (to: string) => boolean;
  /** The App's board rule: which sessions reach each other on task boards (`boardsReach`). Not given: any two holding steps. */
  readonly boardAccess?: BoardAccess;
  /** The App's reach rule (`createRuntime({ sessionsReach })`): given, sending reaches the tree or what it allows, boards aside. */
  readonly sessionsReach?: SessionsReach;
  /**
   * 这条会话所在的树此刻停着写（树里有结果未知的写）就回一句说给模型的话（`effect-tree-pause.ts` 的 `pausedNotice`，
   * 不给动作），否则 `undefined`。分叉按新派出算：从停着的树里分出去再做一遍，就是绕开停写。不给就是不停。
   */
  readonly paused?: (session: string) => string | undefined;
  /**
   * 模型建出来 / 分叉出来的会话挂在这一跑的会话底下（113-7 R5，方案 A）：之后同一作用域、停写、`effect-unknown` 的树根
   * 都按建它的这棵树认。先记下再把新编号告诉模型。
   */
  readonly sessionLinks: Pick<SessionCreatorLinks, "record">;
}): SessionControlSurface {
  const { knownSessions, sessionDeps, runtime, delivery, session } = deps;
  /**
   * 模型寄出一封信：先核走得到（同一棵会话树或经板够得着，回信只回原发件人——任何种类都过这一关，C-11），再认下本进程
   * 还没打开、盘上却在的收件会话，然后投递。投递没成就把这次认下的撤回，不让一次被拒的发送把别处的会话留在名单里。
   */
  const deliver = async <T>(to: string, kind: string, inReplyTo: string | undefined, send: () => T): Promise<T> => {
    const target = mintRef("session", to);
    const replyTo = inReplyTo === undefined ? undefined : delivery.get(mintRef("envelope", inReplyTo));
    assertModelEnvelopeReach(deps.boards, deps.boardAccess, session.ref, target, (_from, other) => deps.sameTree(other), replyTo, kind, deps.sessionsReach);
    const added = !knownSessions.has(to) && await deps.recipientPresent(to);
    if (added) knownSessions.add(to);
    try {
      return send();
    } catch (error) {
      if (added) knownSessions.delete(to);
      throw error;
    }
  };
  /**
   * 模型归档 / 分叉的那条会话也要够得着（C-11）：同一棵会话树或经板够得着，和寄信同一个判据；够不着就
   * `DELIVERY_SCOPE_REFUSED`，在打开那条会话之前拒，什么都不动。
   */
  const reach = (target: string, what: "archived" | "forked"): void => {
    if (modelReaches(deps.boards, deps.boardAccess, session.ref, mintRef("session", target), (_from, other) => deps.sameTree(other))) return;
    throw createPrologueError("DELIVERY_SCOPE_REFUSED", `That session is neither in this session tree nor reachable on a task board; nothing was ${what}.`);
  };
  /** 同一个同步段里：核发送方的代次，再派生位置。紧挨着 `delivery.send` 调。 */
  const placed = (to: string, kind: string, inReplyTo?: string): { readonly scope?: EnvelopeScope } => {
    const bound = deps.collaboration?.();
    if (bound === undefined || deps.boards === undefined) return {};
    deps.boards.assertScope(mintRef("task-board", bound.board), bound);
    const replyTo = inReplyTo === undefined ? undefined : delivery.get(mintRef("envelope", inReplyTo));
    const boards = deps.boards;
    const scope = deriveEnvelopeScope(boards, bound, to,
      (other) => deps.sameTree(other) || sendReaches(boards, deps.boardAccess, session.ref, mintRef("session", other), deps.sessionsReach), replyTo, kind);
    return scope === undefined ? {} : { scope };
  };
  return {
    async listSessions() {
      // 只给引用。**读回来的是数据**，不带标题正文。
      return [...knownSessions];
    },
    async createSession() {
      const created = await createSession(sessionDeps());
      await deps.sessionLinks.record(created.ref.id, session.ref.id);
      knownSessions.add(created.ref.id);
      return created.ref.id;
    },
    async forkSession(request) {
      reach(request.session, "forked");
      // 这一跑所在的树或被分叉的那条会话所在的树停着写：不分叉（同派新的孩子）。收口之后照常。
      const paused = deps.paused?.(session.ref.id) ?? deps.paused?.(request.session);
      if (paused !== undefined) throw createPrologueError("EFFECT_PAUSED_FOR_RECONCILE", paused);
      const parent = await openSession(
        sessionDeps(),
        mintRef("session", request.session),
      );
      if (parent === undefined) {
        throw createPrologueError(
          "SESSION_NOT_ACTIVE",
          "That session is not available.",
        );
      }
      const { session: child } = await parent.fork({
        inheritance: request.inheritance,
        ...(request.anchor === undefined
          ? {}
          : { anchor: mintRef("run", request.anchor) }),
      });
      await deps.sessionLinks.record(child.ref.id, session.ref.id);
      knownSessions.add(child.ref.id);
      return child.ref.id;
    },
    async send(request) {
      const nowMs = (await runtime.readClock()).wallTimeMs;
      const envelope = await deliver(request.to, request.kind, request.inReplyTo, () => delivery.send(
        {
          to: mintRef("session", request.to),
          from: session.ref,
          kind: request.kind as never,
          body: request.body,
          idempotencyKey: request.idempotencyKey,
          ...(request.inReplyTo === undefined ? {} : { inReplyTo: mintRef("envelope", request.inReplyTo) }),
          ...(request.awaitReply === true ? { awaitReply: true } : {}),
          ...placed(request.to, request.kind, request.inReplyTo),
        },
        nowMs,
      ));
      // Kept before the model is told it was sent.
      await delivery.flush();
      return { id: envelope.ref.id, state: envelope.state };
    },
    async waitOn(envelope) {
      // **游标仍在 Session。** 这里只读一眼投递的状态。只看得到自己是一端、或两端里有一条够得着（C-11）的那封。
      const held = delivery.get(mintRef("envelope", envelope));
      const sees = (end: ExactRef<"session">): boolean => modelReaches(deps.boards, deps.boardAccess, session.ref, end, (_from, other) => deps.sameTree(other));
      if (!sees(held.from) && !sees(held.to)) {
        throw createPrologueError("DELIVERY_SCOPE_REFUSED", "That envelope went between sessions neither in this session tree nor reachable on a task board; nothing was read.");
      }
      return { state: held.state };
    },
    async archiveSession(target) {
      reach(target, "archived");
      const held = await openSession(sessionDeps(), mintRef("session", target));
      if (held === undefined) {
        throw createPrologueError(
          "SESSION_NOT_ACTIVE",
          "That session is not available.",
        );
      }
      await held.archive();
    },
    async inject(request) {
      // 注入**走投递**，由收件 Session 自己的写入口接进去——
      // 不直写它的事件账本。
      const nowMs = (await runtime.readClock()).wallTimeMs;
      const envelope = await deliver(request.session, "inject", undefined, () => delivery.send(
        {
          to: mintRef("session", request.session),
          from: session.ref,
          kind: "inject",
          body: request.text,
          idempotencyKey: request.idempotencyKey,
          ...placed(request.session, "inject"),
        },
        nowMs,
      ));
      return { id: envelope.ref.id, state: envelope.state };
    },
  };
}

/**
 * **这一轮该不该收工。**
 *
 * 循环每轮问它一次：登记的目标达成了没、是不是在原地打转。它自己记着
 * 上一次量到几份回执——所以它有状态，而那点状态是它自己的事，不该摊在
 * 装配根的躯干里。
 *
 * 判断本身归 `judgeObjective`（那是纯函数，在 `session/core`）。这一层
 * 只做三件事：把盘上的回执收口一次、拿新旧份数比出「有没有往前走」、
 * 把新状态写回会话。**卡死计数跟着落盘**，重启后接着算。
 *
 * 窄口只要它真碰的那两样：会话的目标读写、证据账的收口。给整个
 * `Session` 反而说不清它到底动了什么。
 */
export function objectiveJudge(deps: {
  readonly session: Pick<Session, "objective" | "noteObjective">;
  readonly evidence: Pick<EvidenceLedger, "settle">;
}): () => Promise<{
  readonly mayFinish: boolean;
  readonly missing: readonly string[];
  readonly giveUp: boolean;
}> {
  const { session, evidence } = deps;
  /*
   * 上一次问的时候手上有几份回执。
   *
   * **从 0 起，不是从「还没量过」起。** Run 开始时账上确实是零份，
   * 拿「没有基线」当「没进展」的话，第一次判就会把一个刚干完活的
   * 循环算成原地打转——而 `maxStalledTurns: 1` 时那一下就直接放弃了。
   */
  let lastReceipts = 0;
  return async () => {
    const held = await session.objective();
    if (held === undefined) {
      // 压根没登记。**这一整段等于不存在。** 已经关掉或已经放弃的
      // 那几种由 `judgeObjective` 一处说了算，不在这儿再判一遍——
      // 两处判同一件事，改一处就会和另一处对不上。
      return { mayFinish: true, missing: [], giveUp: false };
    }
    /*
     * 收口一次看现在手上有哪些回执。
     *
     * `claims` 传空：这里问的不是「它声称做了什么」，而是「盘上
     * 到底有什么」——目标的条件只认后者。
     */
    const settled = evidence.settle([]);
    const receipts = settled.changes.length + settled.checks.length;
    // **有新回执才算往前走。** 按轮数一律加卡死计数的话，一个正在
    // 稳步干活的循环也会被判成卡死，而人看到的是一个进展良好却被
    // 掐掉的任务。
    const progressed = receipts > lastReceipts;
    lastReceipts = receipts;
    const verdict = judgeObjective({
      objective: held,
      evidence: settled,
      progressed,
    });
    // 新状态写回会话。
    await session.noteObjective(verdict.next);
    return {
      mayFinish: verdict.mayFinish,
      missing: verdict.missing,
      giveUp: verdict.giveUp,
    };
  };
}

/**
 * 模型伸得到的那块任务图。
 *
 * 每一件事都往下委托给任务图的写入口——**这一层不判一条图的规矩**：
 * 环、悬空、超预算、已开工不换依赖、CAS、终态拒绝改图，全在图那边，
 * 而且是同一份。这里只做三件事：把模型给的 id 换回引用、把负责人核
 * 成一份已登记的档案、把「这一跑是谁」填进去。
 *
 * 板不属于某一次 Run，所以这一面在一次 Run 之外也造得出来；那时
 * `by` 就是「没有人」，于是它报不了任何写着名字的节点——这正是想要
 * 的：没绑档案的一跑本来就不是任何人。
 */
export function taskBoardSurface(deps: {
  readonly boards: RunBoard;
  /** 点名的负责人得是**已登记**的档案。不认识就当场失败，不等派活时才炸。 */
  readonly characters: CharacterRegistry;
  readonly limits: BoardLimits;
  /**
   * 这一跑是谁。**每次现取**——这一条 Run 里接管过的话，之后报的进展
   * 记的是新角色。没绑档案就是没有人，不编一个。
   */
  readonly by: () => ExactRef<"character"> | undefined;
  /**
   * The session this run works in. A report made here counts for tasks assigned to that session, and the board
   * reads such tasks back as "you". Not given (outside a run): no session, as with `by`.
   */
  readonly session?: () => ExactRef<"session"> | undefined;
  /** How other sessions read to this run (a subagent it dispatched, say). Not given: their kind and id. */
  readonly name?: (assignee: BoardAssignee) => string | undefined;
  /**
   * 这一跑绑在哪块板的哪个节点、哪一代，每次现取。给了，这一跑每一次改图都带着它的位置：节点的代次变了
   * （交接、改派、取消、重试）就是 `TASKBOARD_STALE_GENERATION`，图零变化。没给（没绑的跑）不查。
   */
  readonly collaboration?: () => RunBinding | undefined;
  /** `board-open` for the run this surface serves. Not given (outside a run): the tool is unavailable. */
  readonly open?: TaskBoardSurface["open"];
  /**
   * A subagent's run: the step it was given. It adds steps only under it and changes, takes up or puts down only steps
   * below it (`TASKBOARD_NOT_ASSIGNED`, nothing written). Not given (a top-level run): the board's own rules only.
   */
  readonly reach?: { readonly board: string; readonly node: string };
  /** The board this run is bound to, holding a step or not: where `board-open` takes up a step. */
  readonly bound?: string;
  /** The App's board rule (`createRuntime({ boardAccess })`). Not given: every board may be read and changed. */
  readonly access?: BoardAccess;
  /** Whether a session named as a step's owner exists in this Runtime. Not given: no session can be named. */
  readonly sessionPresent?: (session: string) => Promise<boolean>;
  readonly now: () => Promise<number>;
}): TaskBoardSurface {
  const { boards, characters, limits, by } = deps;
  const at = (board: string): ExactRef<"task-board"> => mintRef("task-board", board);
  /**
   * The App's rule, asked before anything is read or written: `TASKBOARD_ACCESS_DENIED`, nothing changed. Outside a run
   * (no session) there is no one to ask about.
   */
  const may = (board: string, action: "read" | "write"): void => {
    const session = deps.session?.();
    if (session === undefined) return;
    const character = by();
    assertBoardAccess(deps.access, { session, ...(character === undefined ? {} : { character }) }, board, action);
  };
  /**
   * Handing work to another board: a step added there points back at the step this run holds (`from`), on its own
   * board. Only a pointer; it grants nothing. On the run's own board, or holding no step, nothing is added.
   */
  const fromHere = (board: string): { readonly from?: { readonly board: string; readonly node: string } } => {
    const bound = deps.collaboration?.();
    return bound === undefined || bound.board === board ? {} : { from: { board: bound.board, node: bound.node } };
  };
  /** A subagent's floor: `added` sit under its step (new ones may sit under each other), `changed` are below it. */
  const within = (board: string, input: { readonly added?: readonly { readonly id: string; readonly parent?: string }[]; readonly changed?: readonly string[] }): void => {
    const reach = deps.reach;
    if (reach === undefined) return;
    const refuse = (id: string): never => {
      throw createPrologueError("TASKBOARD_NOT_ASSIGNED", `"${id}" is not under "${reach.node}", the step you were given; a subagent adds and changes steps only under its own. Nothing changed.`);
    };
    if (board !== reach.board) refuse(input.added?.[0]?.id ?? input.changed?.[0] ?? board);
    const parents = new Map(boards.get(at(board)).nodes.map((node) => [node.id, node.parent]));
    for (const node of input.added ?? []) parents.set(node.id, node.parent);
    const below = (id: string): boolean => {
      for (let step = parents.get(id), hops = 0; step !== undefined && hops <= parents.size; step = parents.get(step), hops += 1) {
        if (step === reach.node) return true;
      }
      return false;
    };
    for (const id of [...(input.added ?? []).map((node) => node.id), ...(input.changed ?? [])]) if (!below(id)) refuse(id);
  };
  /**
   * When a subagent has stepped down into a child step under `reach.node` via `board-open`, verify that `reach.node`
   * still belongs to this session before allowing further writes on its subtree.
   */
  const assertReachHeld = (): void => {
    const reach = deps.reach;
    const bound = deps.collaboration?.();
    const session = deps.session?.();
    if (reach === undefined || bound === undefined || bound.node === reach.node || session === undefined) return;
    const rootStep = boards.get(at(reach.board)).nodes.find((one) => one.id === reach.node);
    if (rootStep === undefined || rootStep.assignee?.kind !== "session" || rootStep.assignee.id !== session.id) {
      throw createPrologueError("TASKBOARD_STALE_GENERATION", `That run no longer holds "${reach.node}"; nothing changed.`);
    }
  };
  /**
   * 这一次改图带的位置。改的就是绑定的那块板：位置交给存储，和写入在同一个原子步里核；改的是别的板：
   * 先在**同一个同步段里**问绑定的那块板认不认这一代，再写——
   * 所以调用方要在 `await` 都做完之后、紧挨着写入再取它。
   */
  const placed = (board: string): { readonly scope?: BoardScope } => {
    assertReachHeld();
    const bound = deps.collaboration?.();
    if (bound === undefined) return {};
    if (bound.board === board) return { scope: { node: bound.node, generation: bound.generation } };
    boards.assertScope(at(bound.board), bound);
    return {};
  };
  /**
   * 点名的负责人接得住这一步吗，在写之前、一组里每一个都核（不行整组零写入）。
   *
   * - 角色：真有那么一份档案（`resolve` 认不出来自己抛 `CHARACTER_NOT_FOUND`）。不核的话，图看起来分好了，
   *   到派活那一刻才发现没人接。
   * - 会话：这台 Runtime 里真有这条会话（`TASKBOARD_PROPOSAL_INVALID`），而且 App 的规则许它改这张板
   *   （`TASKBOARD_ACCESS_DENIED`）——负责人要报进展，规则不许它改的板上的一步它永远报不了。
   */
  const owners = async (board: string, refs: readonly (BoardAssignee | undefined)[]): Promise<void> => {
    for (const ref of refs) {
      if (ref?.kind === "character") characters.resolve(ref);
      if (ref?.kind !== "session") continue;
      if (deps.sessionPresent === undefined || !(await deps.sessionPresent(ref.id))) {
        throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", `There is no session ${ref.id} to own a step; name a session that exists. Nothing changed.`);
      }
      if (!boardAllows(deps.access, { session: ref }, board, "write")) {
        throw createPrologueError("TASKBOARD_ACCESS_DENIED", `Session ${ref.id} may not change task board ${board}, so it could not report on a step there; the app's board rule refuses it. Nothing changed.`);
      }
    }
  };
  return {
    plan: async (input) => {
      within(input.board, { added: input.nodes });
      may(input.board, "write");
      await owners(input.board, input.nodes.map((node) => node.assignee));
      const ref = at(input.board);
      const from = fromHere(input.board);
      return boards.add({
        ref,
        expectedVersion: input.version ?? boards.get(ref).version,
        nodes: input.nodes.map((node) => ({ ...node, ...from })),
        limits,
        ...(input.madeIn === undefined ? {} : { madeIn: input.madeIn }),
        ...placed(input.board),
      });
    },
    async read(input) {
      may(input.board, "read");
      const ref = at(input.board);
      const held = boards.get(ref);
      if (input.node !== undefined) {
        const one = held.nodes.find((node) => node.id === input.node);
        if (one === undefined) {
          throw createPrologueError(
            "TASKBOARD_NOT_FOUND",
            `This board has no node "${input.node}".`,
          );
        }
        return { version: held.version, nodes: [one], cursor: undefined };
      }
      // 翻页归图自己：游标是**最后一个节点的 id**，不是下标。
      const page = boards.page({
        ref,
        ...(input.state === undefined ? {} : { state: input.state }),
        ...(input.limit === undefined ? {} : { limit: input.limit }),
        ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
      });
      return {
        version: held.version,
        nodes: page.nodes,
        cursor: page.cursor,
      };
    },
    add: async (input) => {
      within(input.board, { added: input.nodes });
      may(input.board, "write");
      await owners(input.board, input.nodes.map((node) => node.assignee));
      const from = fromHere(input.board);
      return boards.add({
        ref: at(input.board),
        expectedVersion: input.version,
        nodes: input.nodes.map((node) => ({ ...node, ...from })),
        limits,
        ...(input.madeIn === undefined ? {} : { madeIn: input.madeIn }),
        ...placed(input.board),
      });
    },
    rewire: async (input) => {
      within(input.board, { changed: [input.node] });
      may(input.board, "write");
      return boards.rewire({
        ref: at(input.board),
        expectedVersion: input.version,
        nodeId: input.node,
        dependsOn: input.dependsOn,
        ...(input.origins === undefined ? {} : { origins: input.origins }),
        limits,
        ...(input.madeIn === undefined ? {} : { madeIn: input.madeIn }),
        ...placed(input.board),
      });
    },
    ...(deps.open === undefined ? {} : {
      open: (step) => {
        const reach = deps.reach;
        if (reach !== undefined) {
          assertReachHeld();
          if (!("node" in step && step.node === reach.node)) {
            within(reach.board, "node" in step ? { changed: [step.node] } : { added: [step.add] });
          }
        }
        if (deps.bound !== undefined) may(deps.bound, "write");
        return deps.open!(step);
      },
    }),
    abandon: async (input) => {
      const atMs = await deps.now();
      assertReachHeld();
      const bound = deps.collaboration?.();
      if (bound === undefined) {
        throw createPrologueError("TASKBOARD_NOT_BOUND", "Only a run holding a step can put down a failed step under it; nothing changed.");
      }
      if (bound.board !== input.board) {
        throw createPrologueError("TASKBOARD_NOT_ASSIGNED", "A run puts down only steps directly under the step it holds, on its own board; nothing changed.");
      }
      within(input.board, { changed: [input.node] });
      may(input.board, "write");
      const session = deps.session?.();
      return boards.abandon({
        ref: at(input.board),
        expectedVersion: input.version,
        nodeId: input.node,
        note: input.note,
        atMs,
        scope: { node: bound.node, generation: bound.generation },
        ...(session === undefined ? {} : { session }),
        limits,
        ...(input.madeIn === undefined ? {} : { madeIn: input.madeIn }),
      });
    },
    name: (assignee) => {
      if (assignee.kind === "session" && assignee.id === deps.session?.()?.id) return "you (this session)";
      return deps.name?.(assignee) ?? (assignee.kind === "character" ? assignee.id : describeAssignee(assignee));
    },
    handOver: async (input) => {
      within(input.board, { changed: [input.node] });
      may(input.board, "write");
      const session = deps.session?.();
      if (session === undefined) {
        throw createPrologueError("TOOL_UNAVAILABLE", "Only a run in a session can hand its steps to another session.");
      }
      await owners(input.board, [mintRef("session", input.to)]);
      const ref = at(input.board);
      const atMs = await deps.now();
      return boards.handOver({
        ref,
        nodeId: input.node,
        from: session,
        to: mintRef("session", input.to),
        note: input.note,
        atMs,
        limits,
        ...placed(input.board),
      });
    },
    reassign: async (input) => {
      within(input.board, { changed: [input.node] });
      may(input.board, "write");
      await owners(input.board, [input.assignee]);
      return boards.reassign({
        ref: at(input.board),
        expectedVersion: input.version,
        nodeId: input.node,
        assignee: input.assignee,
        ...(input.origins === undefined ? {} : { origins: input.origins }),
        limits,
        ...(input.madeIn === undefined ? {} : { madeIn: input.madeIn }),
        ...placed(input.board),
      });
    },
    report: async (input) => {
      may(input.board, "write");
      const atMs = await deps.now();
      return boards.report({
        ref: at(input.board),
        expectedVersion: input.version,
        nodeId: input.node,
        // **谁报的由这一层填**，不收模型给的名字：那样任何一跑都能
        // 冒充任何角色，而「只报得了自己名下的」就是一句空话。
        by: by(),
        ...((): { session?: ExactRef<"session"> } => {
          const session = deps.session?.();
          return session === undefined ? {} : { session };
        })(),
        note: input.note,
        atMs,
        ...(input.state === undefined ? {} : { to: input.state }),
        ...(input.inputs === undefined ? {} : { inputs: input.inputs }),
        limits,
        ...(input.madeIn === undefined ? {} : { madeIn: input.madeIn }),
        ...placed(input.board),
      });
    },
  };
}

/**
 * 调一个技能。
 *
 * 抽出来是为了让「哪些技能可用」这件事有一处可读的落点：可用集是
 * **本 Run 真正开着的工具**求交出来的，不是技能自己声明的那一串。
 * 接受之前还要复验指纹——人改了参数再点执行，旧意图必须作废。
 *
 * 装配根把同一本目录、角色限制和冻结绑定已经求交过的名字传进来；
 * 这里不另开一本，也不自己去扫场景包。工具不因为来源是贡献的就被拒。
 *
 * `skills` 是这一次 Run 启动时冻住的定义快照，不是活的登记表。
 */
export function skillInvoker(deps: {
  readonly skills: SkillRegistry;
  /**
   * 本 Run 当前真正开着、角色允许的工具名。
   *
   * **现取**：装配根从普通工具那一套谓词算出来（闭集可用 ∩ 开始名单 ∩
   * 当前角色 ∩ 本 Session 看得见的贡献工具）。接管换角色之后下一句
   * invoke 看见的是新角色，不另存一份角色名单。
   */
  readonly parentTools: () => readonly string[];
  /**
   * 这一轮实际装配且可用的工具名。含内置可用和本 Session/App 已装配的贡献工具。
   *
   * 比 `parentTools` 宽：开始名单或角色没收的，Host 上仍可能有——权限岛
   * 求交时仍只收窄，不会因此扩权。
   */
  readonly hostTools: () => readonly string[];
  /**
   * 这几个凭据名里 Host 现在说配好了的那几个。**只有名字**，值留在 Host；这一步只回答「配好了没有」，
   * 不把哪把钥匙交给技能——技能真要用时走它自己的出网 / 凭据引用那条路。
   * 不给就是这台 Runtime 认不出任何凭据，要凭据的技能照实报 `SKILL_CREDENTIAL_MISSING`。
   */
  readonly credentialsReady?: (names: readonly string[]) => Promise<readonly string[]>;
  readonly frozen: ReturnType<typeof freezeStart>;
  readonly config: ResolvedConfig;
  /** 仓库自带的 Skill 要问一句那个根信不信得过。 */
  readonly assertRootTrusted: (
    ref: ExactRef<"authorized-root">,
    what: string,
  ) => void;
  /** `fork` 那条路要它。没有 Agent 模块时隔离模式明确不可用。 */
  readonly dispatchSubagent?: Parameters<typeof createSystemToolRunner>[0]["dispatchSubagent"];
  /**
   * 跑配方里的一步。
   *
   * **每步仍走完整的门**——这个 Port 背后就是这一轮工具调用走的那条
   * 链（同一个 invoker、同一个执行器、同一次策略复核）。配方不是一条
   * 绕过门的近路，它只是**没有循环**。
   */
  readonly runRecipeStep?: (step: RecipeStep, scope: InnerCallScope) => Promise<string>;
}): NonNullable<Parameters<typeof createSystemToolRunner>[0]["invokeSkill"]> {
  const { skills, parentTools, hostTools, frozen, config } = deps;
  return async (request) => {
    const { ref: skillRef, id } = parseSkillRef(request.skill);
    if (frozen.skillNames !== undefined && !frozen.skillNames.includes(id)) {
      // 点了名单就只有名单里的。**名单之外调用为零**——
      // 静默跳过会让模型以为它调过了。
      throw createPrologueError(
        "AGENT_START_WIDENS_ACCESS",
        `This run may only invoke ${frozen.skillNames.join(", ")}; "${id}" is not on its list.`,
      );
    }
    const needs = skills.resolve(skillRef).manifest.needsCredentials ?? [];
    const intent = prepareSkillIntent({
      registry: skills,
      skillRef,
      parameters: request.parameters,
      mode: request.mode,
      parentTools: parentTools(),
      hostTools: hostTools(),
      configuredCredentials: needs.length === 0 || deps.credentialsReady === undefined ? [] : await deps.credentialsReady(needs),
    });
    // 接受之前复验指纹。**用户改了参数再点执行，旧意图必须失效。**
    assertIntentUnchanged(intent);

    /*
     * 仓库自带的那一份，**要那个根被信任过才跑**。
     *
     * 发现是只读的，所以「列得出」一直成立；跑起来是另一回事——从网上
     * 克隆的仓库里那份配方，没人点头之前执行次数为零。报的是「未信任」
     * 而不是「没找到」：后者会让人去改一个根本没问题的配置。
     */
    const manifest0 = skills.resolve(intent.skillRef).manifest;
    if (manifest0.fromRoot !== undefined) {
      deps.assertRootTrusted(manifest0.fromRoot, `The skill "${id}"`);
    }

    /*
     * **到这儿才是真执行。**
     *
     * 以前这里回一句「prepared with tools [...]」就完了——工具名字叫
     * `invoke`，而它从不 invoke：模型拿回一句听起来像做完了的话，然后
     * 照着它往下干。这和「后台派出不能编一个还没发生的结果」是同一
     * 条：**没发生的事不能报成发生了**。
     */
    const manifest = skills.resolve(intent.skillRef).manifest;

    /*
     * **有限配方走自己那条路。**
     *
     * 它不把正文交给模型——那正是「开放循环」。它按钉死的步骤跑完就
     * 完了：不动态发现工具、不再派子 Agent、不自己决定多跑一轮。
     */
    if (manifest.recipe !== undefined) {
      /*
       * 点了 `fork` 也就地跑：有限配方的定义就是不派子 Agent，它的每一步本来就在这一轮的那条链上过门。
       * 拒掉只会让模型白点一次再改成 `inline`；回执照实写 `inline`，说的是它真正怎么跑的。
       */
      if (deps.runRecipeStep === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          `Skill "${id}" is a bounded recipe, but this runtime has no way to run its steps.`,
        );
      }
      /*
       * 名单就是**这一次 Run 冻住的那份**（`intent.tools` 已经是
       * 清单 ∩ 父亲 ∩ Host 求过交的权限岛）。
       *
       * 配方的某一步点了这一轮不给的工具时，`runRecipe` 在跑第一步
       * 之前整份拒绝——不跑一半再停。
       */
      const done = await runScopedRecipe({
        recipe: manifest.recipe,
        allowed: intent.tools,
        run: (step) => deps.runRecipeStep!(step, request),
      }, request.signal);
      const lines = done.steps.map((one) =>
        one.state === "succeeded"
          ? `${one.stepId}: ${one.text}`
          : one.state === "failed"
            ? `${one.stepId}: failed — ${one.why}`
            : `${one.stepId}: cancelled`,
      );
      return {
        skillRef: intent.skillRef,
        mode: "inline",
        /*
         * **跑到哪儿就说到哪儿。**
         *
         * 停在第二步就说停在第二步——报一句「做完了」会让模型照着一个
         * 没发生的结果往下干，而前面那两步的副作用是真的。
         */
        ...receiptFields(manifest, request, done.state === "succeeded" ? "succeeded" : "failed", { toolCalls: done.steps.length }),
        summary: done.state === "succeeded"
          ? lines.join("\n")
          : `${lines.join("\n")}\n(stopped at ${done.stoppedAt ?? "?"}; earlier steps already happened and were not undone)`,
        refs: [],
      };
    }

    const filled = fillSkillBody({
      body: manifest.body ?? "",
      parameters: intent.parameters,
      maxBodyChars: config.skill.maxBodyChars,
      ...(manifest.parameters === undefined ? {} : { schema: manifest.parameters }),
    });

    if (intent.mode === "inline") {
      /*
       * 在当前会话展开：**填好的正文原样回给模型**，这一轮接着跑。
       *
       * 它以工具结果的身份进上下文，也就是 `data` 而不是 `instruction`
       * ——正文是 App 登记的配方，但它是**模型这一轮点来的**，不是人
       * 当面说的话。权限半点没变：这一轮开着哪些工具在开跑时就冻住了，
       * 正文里写什么都改不动（`intent.tools` 是求交出来的权限岛）。
       */
      return inlineSkillReceipt({ intent, manifest, request, filled });
    }

    /*
     * 隔离执行：派一个子任务，**只把摘要传回**。
     *
     * 走的是子 Agent 那一套（同一个 `startAgentRun`、同一本事件账、
     * 同一条副作用链），工具名单就是权限岛——所以隔离模式也不可能比
     * 父亲宽。父亲的消息里没有子任务全文。
     */
    if (deps.dispatchSubagent === undefined) {
      throw createPrologueError(
        "TOOL_UNAVAILABLE",
        'Running a skill in "fork" mode needs the agent module; this runtime has none.',
      );
    }
    const dispatched = await deps.dispatchSubagent({
      idempotencyKey: `skill.${id}.${fingerprintText(`${intent.fingerprint}|${filled}`)}`,
      instruction: filled,
      tools: intent.tools,
    });
    const report = dispatched.report;
    return {
      skillRef: intent.skillRef,
      mode: intent.mode,
      // 还在跑：这一份回执说的是「派出去了」，不是「做完了」。
      ...receiptFields(manifest, request, report === undefined ? "succeeded" : report.state === "completed" ? "succeeded" : "failed"),
      summary:
        report === undefined
          ? `that skill is running as ${dispatched.handle.ref.id}`
          : `${report.state}: ${report.summary}`.slice(0, config.skill.maxSummaryChars),
      refs: report?.refs ?? [],
    };
  };
}

/** 内联展开的回执：正文就是摘要，而且这一轮还没跑完，不报用量。 */
function inlineSkillReceipt(input: {
  readonly intent: { readonly skillRef: ExactRef<"skill">; readonly mode: SkillInvocationMode };
  readonly manifest: SkillManifest;
  readonly request: { readonly source?: SkillInvocationSource; readonly selectionReason?: string };
  readonly filled: string;
}): SkillReceipt {
  return {
    skillRef: input.intent.skillRef,
    ...receiptFields(input.manifest, input.request, "succeeded"),
    mode: input.intent.mode,
    summary: input.filled,
    refs: [],
  };
}

/**
 * 回执的共同几项：跑的是哪一份内容、谁点的、状态与理由。三处返回共用这一份。
 *
 * Skill 只留最新版，所以回执靠**内容指纹**说清跑的是哪一份正文/配方——
 * 审计时拿它对得上当时那份快照。
 */
function receiptFields(
  manifest: SkillManifest,
  request: { readonly source?: SkillInvocationSource; readonly selectionReason?: string },
  status: "succeeded" | "failed",
  usage?: { readonly toolCalls: number },
): Pick<SkillReceipt, "contentFingerprint" | "source" | "status" | "selectionReason" | "usage"> {
  return {
    contentFingerprint: fingerprintText(stableStringify(manifest)),
    source: request.source ?? "model",
    status,
    ...(request.selectionReason === undefined ? {} : { selectionReason: request.selectionReason }),
    ...(usage === undefined ? {} : { usage }),
  };
}

export { subagentDispatcher } from "./subagent-dispatch.js";
