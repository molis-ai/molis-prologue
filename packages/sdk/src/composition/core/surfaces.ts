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

import { freezeStart, isToolAllowed } from "../../agent/core/index.js";
import { createDeliveryBox, type EnvelopeScope } from "../../delivery/core/index.js";
import { createPrologueError, fingerprintText, isPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { openCollaborationAttempt, settleCollaborationAttempt, type CollaborationCell } from "./agent-run-collaboration.js";
import {
  assertNoImplicitInheritance,
  assertReportIsBounded,
  createSubagentTracker,
  describeAssignee,
  intersectPermissions,
  type BoardAssignee,
  type BoardLimits,
  type BoardScope,
  type CollaborationHost,
  type DispatchVerdict,
  MAX_DISPATCH_REFUSAL_CODE_CHARS,
  MAX_DISPATCH_REFUSAL_NOTE_CHARS,
  MAX_DISPATCH_RESERVATION_CHARS,
  type RunBinding,
  type SubagentHandle,
  type SubagentRegistry,
  type SubagentReport,
  type TaskBoardStore,
  type TaskNode,
} from "../../orchestration/core/index.js";
import type { CharacterRegistry } from "../../character/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";
import type { EvidenceLedger } from "../../observability/core/index.js";
import type { ResolvedConfig } from "./config.js";
import { createSession, judgeObjective, openSession, type Session } from "../../session/core/index.js";
import { subagentReportStateFromEvent } from "./subagent-recovery.js";
import {
  assertIntentUnchanged,
  assertRecipeMayNotDispatch,
  fillSkillBody,
  prepareSkillIntent,
  runRecipe,
  type RecipeStep,
  type SkillRegistry,
} from "../../skill/core/index.js";
import type { ContextCompactor } from "../../context/core/index.js";
import type { SystemToolAvailability } from "../../tool/core/index.js";
import type { Runtime } from "./runtime.js";
import {
  narrowerSandbox,
  publicWorkspaceBinding,
  selectSubagentWorkspace,
  type FrozenSubagentWorkspaces,
  type SubagentStartedObserver,
} from "./subagent-workspaces.js";
import { createSystemToolRunner } from "./system-tools.js";
import { deriveEnvelopeScope } from "./envelope-scope.js";
import type { SessionControlSurface, TaskBoardSurface } from "./system-tools-context.js";

export function sessionControlSurface(deps: {
  readonly knownSessions: Set<string>;
  readonly sessionDeps: () => Parameters<typeof createSession>[0];
  readonly runtime: Runtime;
  readonly delivery: ReturnType<typeof createDeliveryBox>;
  readonly session: Session;
  /**
   * 这一跑绑的位置（每次现取）和板：给了，这一跑发出的每封信都带上它在任务图上的位置——从绑定和收件会话派生，
   * 不是模型给的——并先核发送方当前的代次（节点换手之后旧的跑发不出去）。
   */
  readonly collaboration?: () => RunBinding | undefined;
  readonly boards?: TaskBoardStore;
}): SessionControlSurface {
  const { knownSessions, sessionDeps, runtime, delivery, session } = deps;
  /** 同一个同步段里：核发送方的代次，再派生位置。紧挨着 `delivery.send` 调。 */
  const placed = (to: string, kind: string, inReplyTo?: string): { readonly scope?: EnvelopeScope } => {
    const bound = deps.collaboration?.();
    if (bound === undefined || deps.boards === undefined) return {};
    deps.boards.assertScope(mintRef("task-board", bound.board), bound);
    const replyTo = inReplyTo === undefined ? undefined : delivery.get(mintRef("envelope", inReplyTo));
    return { scope: deriveEnvelopeScope(deps.boards, bound, to, replyTo, kind) };
  };
  return {
    async listSessions() {
      // 只给引用。**读回来的是数据**，不带标题正文。
      return [...knownSessions];
    },
    async createSession() {
      const created = await createSession(sessionDeps());
      knownSessions.add(created.ref.id);
      return created.ref.id;
    },
    async forkSession(request) {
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
      knownSessions.add(child.ref.id);
      return child.ref.id;
    },
    async send(request) {
      const nowMs = (await runtime.readClock()).wallTimeMs;
      const envelope = delivery.send(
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
      );
      // Kept before the model is told it was sent.
      await delivery.flush();
      return { id: envelope.ref.id, state: envelope.state };
    },
    async waitOn(envelope) {
      // **游标仍在 Session。** 这里只读一眼投递的状态。
      return { state: delivery.get(mintRef("envelope", envelope)).state };
    },
    async archiveSession(target) {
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
      const envelope = delivery.send(
        {
          to: mintRef("session", request.session),
          from: session.ref,
          kind: "inject",
          body: request.text,
          idempotencyKey: request.idempotencyKey,
          ...placed(request.session, "inject"),
        },
        nowMs,
      );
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
  readonly boards: TaskBoardStore;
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
  readonly now: () => Promise<number>;
}): TaskBoardSurface {
  const { boards, characters, limits, by } = deps;
  const at = (board: string): ExactRef<"task-board"> => mintRef("task-board", board);
  /**
   * 这一次改图带的位置。改的就是绑定的那块板：位置交给存储，和写入在同一个原子步里核；改的是别的板
   * （例如这一跑自己新开的计划板）：先在**同一个同步段里**问绑定的那块板认不认这一代，再写——
   * 所以调用方要在 `await` 都做完之后、紧挨着写入再取它。
   */
  const placed = (board: string): { readonly scope?: BoardScope } => {
    const bound = deps.collaboration?.();
    if (bound === undefined) return {};
    if (bound.board === board) return { scope: { node: bound.node, generation: bound.generation } };
    boards.assertScope(at(bound.board), bound);
    return {};
  };
  /**
   * 这个负责人是真有那么一份档案吗。
   *
   * 不核的话，一张图可以派给一个根本不存在的角色——图看起来分好了，
   * 到派活那一刻才发现没人接，而那时前面几步已经跑完了。认不出来
   * `resolve` 自己会抛 `CHARACTER_NOT_FOUND`。
   */
  const known = (ref: BoardAssignee | undefined): void => {
    if (ref?.kind === "character") {
      characters.resolve(ref);
    }
  };
  return {
    plan: async (input) => {
      for (const node of input.nodes) {
        known(node.assignee);
      }
      // 新开一块板没有节点可带位置：问一句绑定的那块板认不认这一代，紧挨着写。
      const bound = deps.collaboration?.();
      if (bound !== undefined) boards.assertScope(at(bound.board), bound);
      return boards.admit(
        {
          nodes: input.nodes,
          ...(input.idempotencyKey === undefined ? {} : { idempotencyKey: input.idempotencyKey }),
        },
        limits,
      );
    },
    async read(input) {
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
        return { version: held.version, terminal: held.terminal, nodes: [one], cursor: undefined };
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
        terminal: held.terminal,
        nodes: page.nodes,
        cursor: page.cursor,
      };
    },
    addNode: async (input) => {
      known(input.node.assignee);
      return boards.addNode({
        ref: at(input.board),
        expectedVersion: input.version,
        node: input.node,
        ...placed(input.board),
      });
    },
    rewire: async (input) =>
      boards.rewire({
        ref: at(input.board),
        expectedVersion: input.version,
        nodeId: input.node,
        dependsOn: input.dependsOn,
        ...(input.origins === undefined ? {} : { origins: input.origins }),
        ...placed(input.board),
      }),
    name: (assignee) => {
      if (assignee.kind === "session" && assignee.id === deps.session?.()?.id) return "you (this session)";
      return deps.name?.(assignee) ?? (assignee.kind === "character" ? assignee.id : describeAssignee(assignee));
    },
    handOver: async (input) => {
      const session = deps.session?.();
      if (session === undefined) {
        throw createPrologueError("TOOL_UNAVAILABLE", "Only a run in a session can hand its steps to another session.");
      }
      const ref = at(input.board);
      const atMs = await deps.now();
      const held = boards.get(ref);
      return boards.handOver({
        ref,
        expectedVersion: held.version,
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
      known(input.assignee);
      return boards.reassign({
        ref: at(input.board),
        expectedVersion: input.version,
        nodeId: input.node,
        assignee: input.assignee,
        ...(input.origins === undefined ? {} : { origins: input.origins }),
        ...placed(input.board),
      });
    },
    report: async (input) => {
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
        ...placed(input.board),
      });
    },
  };
}

/** The board tools a subagent holding steps is always shown. */
const BOARD_TOOLS = ["board-read", "board-report"] as const;

function finishedStep(state: TaskNode["state"]): boolean {
  return state === "succeeded" || state === "failed" || state === "cancelled";
}

/**
 * The start key of a child run: the board and the child's step, which together name it. A step id is unique on its board,
 * so two parents whose texts happen to join into the same string (`root.with` + `x` and `root` + `with.x`) no longer
 * share a key. A very deep step id is shortened (a key is at most 128 characters).
 */
function childStartKey(board: string, step: string): string {
  const plain = `${board}.${step}`;
  return plain.length <= 120 ? plain : `${board}.~${fingerprintText(step)}${step.length.toString(16)}`;
}

/**
 * What the App said about a dispatch, checked for shape. Anything that is not a clean answer counts as a refusal: an
 * App that throws or answers nonsense has not admitted anything.
 */
function readVerdict(answer: unknown): DispatchVerdict {
  const refused = (code: string): DispatchVerdict => ({ admit: false, code });
  if (typeof answer !== "object" || answer === null) return refused("HOST_FAILED");
  const held = answer as { readonly admit?: unknown; readonly reservation?: unknown; readonly code?: unknown; readonly note?: unknown };
  if (held.admit === true) {
    if (held.reservation === undefined) return { admit: true };
    return typeof held.reservation === "string" && held.reservation.length >= 1 && held.reservation.length <= MAX_DISPATCH_RESERVATION_CHARS
      ? { admit: true, reservation: held.reservation }
      : refused("HOST_FAILED");
  }
  if (held.admit !== false) return refused("HOST_FAILED");
  if (typeof held.code !== "string" || held.code.length < 1 || held.code.length > MAX_DISPATCH_REFUSAL_CODE_CHARS) return refused("HOST_FAILED");
  if (held.note !== undefined && (typeof held.note !== "string" || held.note.length > MAX_DISPATCH_REFUSAL_NOTE_CHARS)) return refused("HOST_FAILED");
  return { admit: false, code: held.code, ...(held.note === undefined ? {} : { note: held.note }) };
}

/** A new step's title: the first line of the instruction, bounded. */
function stepTitle(instruction: string): string {
  const first = instruction.split("\n").find((line) => line.trim().length > 0)?.trim() ?? "subagent task";
  return first.length > 80 ? `${first.slice(0, 77)}...` : first;
}

/** What a subagent is told about the step it holds, after its instruction. */
function heldStepNote(board: string, node: string, title: string): string {
  return [
    `Your task is step ${node} on task board ${board}: ${title}.`,
    "It is yours while you run: only you report on it. Read it with board-read and report progress with " +
      "board-report, ending it as succeeded or failed. If you end without finishing it, it goes back to the " +
      "one who dispatched you.",
  ].join("\n");
}

/**
 * 派一个子任务。
 *
 * 从 `startAgentRun` 里抽出来的九十行。父亲的有效名单是**本 Run 真正
 * 开着的那些**——装配了的、而且没被开始输入收窄掉，不是闭集全体；
 * 子任务的权限跟它求交，**只能更窄**。
 *
 * 抽出来之后，「怎么派活」这件事才有一个说得出名字的落点。它和
 * `sessionControlSurface` 一起构成 `collaboration` 那一槽的两半。
 */
export function subagentDispatcher(deps: {
  readonly subagents: ReturnType<typeof createSubagentTracker>;
  readonly registry: SubagentRegistry;
  /** 这一次父 Run。深度和归属都由引擎写，模型填不进来。 */
  readonly parentRun: () => ExactRef<"run">;
  /**
   * 孩子当前仍需对账时同步标父 control。只在父 Run 尚未真正终态时调用。
   */
  readonly notifyParentUncertain?: () => void;
  /** 不得新派出时抛明确「未派出」的普通错误，不向父 Effect 扔 uncertain。 */
  readonly assertParentMayDispatch?: () => void;
  /** 这个孩子 Session 及其后代当前是否仍有未知写。 */
  readonly descendantNeedsReconcile?: (sessionId: string) => boolean;
  /** 子 Session 开跑前记下它的深度，下一层不能从键里的点号猜。 */
  readonly noteChildDepth: (sessionId: string) => void;
  /**
   * 持久孩子在关系落盘前把驱动器拦住。不给就是临时 Session，
   * 没有可恢复身份，不必等。
   */
  readonly holdChildStart?: (sessionId: string) => void;
  readonly releaseChildStart?: (sessionId: string) => void;
  readonly abortChildStart?: (sessionId: string) => void;
  /**
   * 父亲这一跑的取消意图。**不能只听终态 cancelled 事件**——派出
   * 还卡在起始提交时，父亲已经点了取消，孩子不能在放开闸之后接着跑。
   */
  readonly parentCancelled?: () => boolean;
  readonly onParentCancel?: (listener: () => void) => () => void;
  /** 持久 Session 才把登记落下。 */
  readonly durable: boolean;
  /** 起停各叫一声。**不给就是没装钩子。** */
  readonly fireSubagent?: (when: "start" | "end", key: string) => Promise<unknown>;
  /**
   * 起停各发一条事件，给外面看。
   *
   * 和上面那个钩子是两件事：钩子是**拦截点**（它能拦住这次派出），
   * 这一条是**给 App 的账**。事件出口在 Run 开跑那一刻才有，所以是
   * 一个函数而不是一个值。
   */
  readonly emitToRun?: (event: ModelEvent) => void;
  readonly systemTools: readonly SystemToolAvailability[];
  readonly frozen: ReturnType<typeof freezeStart>;
  readonly config: ResolvedConfig;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly runtime: Runtime;
  readonly session: Session;
  readonly start: Parameters<Runtime["startAgentRun"]>[0]["start"];
  /**
   * 这一跑冻住的子目录上限。不给就是未配置，沿用父根；也不隐式传给孙子。
   */
  readonly workspaces?: FrozenSubagentWorkspaces;
  readonly onStarted?: SubagentStartedObserver;
  /** 让出：父跑在下一个模型边界收工。归控制面，这里只转告。 */
  readonly requestYield?: (child: ExactRef<"subagent">) => void;
  /** 孩子到终态了。写回 / 叫醒归装配根那份 `subagent-writeback`。 */
  readonly onChildSettled?: (handle: SubagentHandle, report: SubagentReport) => void;
  /**
   * 父亲这一跑冻住的摘要实现。不给就是这次没装，孩子也不另编一个。
   */
  readonly compactor?: ContextCompactor;
  /** 父亲这一跑冻住的触发阈值。 */
  readonly compactAboveTokens: number;
  /** 父亲这一跑是否在提前压失败、窗口还放得下时接着跑。孩子照同一条。 */
  readonly continueWhenCompactionFails?: boolean;
  /** 父亲这一跑冻住的窗口。 */
  readonly windowTokens: number;
  /** The step this run is bound to, read each time. A dispatch happens under it: the child's step is its descendant. */
  readonly collaboration?: () => RunBinding | undefined;
  /** The App's say on a dispatch, asked after the intent is on the board and before anything is started. */
  readonly collaborationHost?: CollaborationHost;
  /** The task boards, when this Runtime has them: a dispatch gives the child a step on the dispatching run's board. */
  readonly boards?: {
    readonly store: TaskBoardStore;
    readonly limits: BoardLimits;
    readonly now: () => Promise<number>;
  };
  /** The parent's character, when it has one: steps assigned to it are the parent's to hand over too. */
  readonly parentCharacter?: () => ExactRef<"character"> | undefined;
}): NonNullable<
  Parameters<typeof createSystemToolRunner>[0]["dispatchSubagent"]
> {
  const {
    subagents,
    registry,
    systemTools,
    frozen,
    config,
    rootRef,
    runtime,
    session,
    start,
  } = deps;
  /** Whether a step is the parent's to hand over: its session's, its character's, or no one's yet. */
  const parentHolds = (assignee: BoardAssignee | undefined): boolean =>
    assignee === undefined ||
    (assignee.kind === "session" && assignee.id === session.ref.id) ||
    (assignee.kind === "character" && assignee.id === deps.parentCharacter?.()?.id);
  /**
   * Pass steps to another assignee, one at a time, each against the board as it is now: another run may be writing
   * the same board, so a version conflict is read again and retried. A step `mayPass` refuses is left alone.
   */
  const passSteps = async (input: {
    readonly boards: NonNullable<typeof deps.boards>;
    readonly ref: ExactRef<"task-board">;
    readonly ids: readonly string[];
    readonly to: (from: BoardAssignee | undefined) => BoardAssignee | undefined;
    readonly note: string;
    readonly mayPass: (node: TaskNode) => boolean;
    readonly passed?: (id: string, from: BoardAssignee | undefined) => void;
    /** The position the passing run carries: a run that no longer holds its step passes nothing. */
    readonly scope?: BoardScope;
  }): Promise<void> => {
    for (const id of input.ids) {
      for (let attempt = 0; ; attempt += 1) {
        const node = input.boards.store.get(input.ref).nodes.find((one) => one.id === id);
        if (node === undefined || !input.mayPass(node)) break;
        const atMs = await input.boards.now();
        const version = input.boards.store.get(input.ref).version;
        try {
          await input.boards.store.handOver({
            ref: input.ref,
            expectedVersion: version,
            nodeId: id,
            from: node.assignee,
            to: input.to(node.assignee),
            note: input.note,
            atMs,
            limits: input.boards.limits,
            ...(input.scope === undefined ? {} : { scope: input.scope }),
          });
          input.passed?.(id, node.assignee);
          break;
        } catch (error) {
          const conflict = isPrologueError(error) &&
            (error.code === "TASKBOARD_CONFLICT" || error.code === "TASKBOARD_NOT_ASSIGNED");
          if (!conflict || attempt >= 4) throw error;
        }
      }
    }
  };
  return async (request, deferResult) => {
    assertNoImplicitInheritance(request);
    const childKey = request.idempotencyKey;
    const key = `${frozen.idempotencyKey}.${childKey}`;
    const parentRun = deps.parentRun();
    const selected = selectSubagentWorkspace({
      frozen: deps.workspaces,
      requested: request.workspace,
      parentRootRef: rootRef,
    });
    const childRootRef = selected?.rootRef ?? rootRef;
    const selectedRoot = runtime.workspace.get(childRootRef);
    const claimedWorkspace = selected === undefined ? undefined : publicWorkspaceBinding(selected);
    const childSandbox =
      selected === undefined
        ? undefined
        : narrowerSandbox(
            narrowerSandbox(frozen.sandbox, selected.posture),
            selectedRoot?.posture ?? selected.posture,
          );
    /*
     * 同键重试在已经顶到深度 / 并发上限时仍应拿回同一个孩子。
     * **不得为查已存在对象占新名额。** 查找按精确父身份 + 子键，
     * 不把展示用的点号拼接串当成全局身份。
     */
    const existing = deps.registry.known({
      key: childKey,
      parentSession: session.ref,
      parentRun,
    });
    if (!existing) {
      deps.assertParentMayDispatch?.();
      subagents.assertCanDispatch();
    }
    /*
     * The step the child takes on, on the board this run is bound to. Checked in full before anything is created: a
     * named step must be ready, under this run's own step, and held by this run or no one; an unnamed one is a new
     * step under this run's own. A repeated dispatch (same key) took its step the first time.
     */
    const planStep = () => {
      const bound = deps.collaboration?.();
      if (bound === undefined) {
        throw createPrologueError("TASKBOARD_NOT_BOUND", "Dispatching a subagent needs a run bound to a task-graph node; nothing was dispatched.");
      }
      const boards = deps.boards;
      if (boards === undefined) {
        throw createPrologueError("TOOL_UNAVAILABLE", "This Runtime has no task boards; a subagent cannot be given a step.");
      }
      const ref = mintRef("task-board", bound.board);
      const held = boards.store.get(ref);
      const scope: BoardScope = { node: bound.node, generation: bound.generation };
      if (request.node === undefined) {
        const id = `${bound.node}.${childKey}`;
        if (held.nodes.some((one) => one.id === id)) {
          throw createPrologueError(
            "TASKBOARD_CONFLICT",
            `Step "${id}" already exists; name it with "node" to hand it to a new subagent, or use a new idempotencyKey.`,
          );
        }
        return { boards, ref, scope, created: id, node: undefined as TaskNode | undefined };
      }
      const node = held.nodes.find((one) => one.id === request.node);
      if (node === undefined) {
        throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no step "${request.node}".`);
      }
      const under = (id: string | undefined, hops = 0): boolean => {
        if (id === undefined || hops > held.nodes.length) return false;
        if (id === bound.node) return true;
        return under(held.nodes.find((one) => one.id === id)?.parent, hops + 1);
      };
      if (node.id === bound.node || !under(node.parent)) {
        throw createPrologueError("TASKBOARD_NOT_ASSIGNED", `"${node.id}" is not under the step this run is bound to; a subagent only takes on steps below yours.`);
      }
      if (node.state !== "ready") {
        throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" is ${node.state}; a subagent takes on a ready step.`);
      }
      if (!parentHolds(node.assignee)) {
        throw createPrologueError(
          "TASKBOARD_NOT_ASSIGNED",
          `"${node.id}" belongs to ${describeAssignee(node.assignee)}; only steps that are yours or no one's can be handed to a subagent.`,
        );
      }
      return { boards, ref, scope, created: undefined as string | undefined, node };
    };
    const placement = existing ? undefined : planStep();
    type Placement = ReturnType<typeof planStep>;
    /**
     * Give the child its step: a new one under this run's (the child is its assignee from the start), or the named one
     * handed over. Each change is against the board as it is now — another run may be writing it, so a version conflict is
     * read again and retried — and carries this run's position, so a run that has since lost its step gives nothing.
     */
    const giveStep = async (plan: Placement, childRef: ExactRef<"session">, key: string, instruction: string): Promise<{
      readonly node: string;
      readonly title: string;
      readonly undo: () => Promise<void>;
    }> => {
      if (plan.created !== undefined) {
        const id = plan.created;
        const title = stepTitle(instruction);
        for (let attempt = 0; ; attempt += 1) {
          try {
            await plan.boards.store.addNode({
              ref: plan.ref,
              expectedVersion: plan.boards.store.get(plan.ref).version,
              node: { id, title, dependsOn: [], onFailure: "block-for-human", parent: plan.scope.node, assignee: childRef },
              scope: plan.scope,
            });
            break;
          } catch (error) {
            if (!(isPrologueError(error) && error.code === "TASKBOARD_CONFLICT") || attempt >= 4) throw error;
          }
        }
        return {
          node: id,
          title,
          // Not started: the new step is cancelled, so no one is left holding a step nothing runs.
          undo: async () => {
            await plan.boards.store.transition({
              ref: plan.ref,
              expectedVersion: plan.boards.store.get(plan.ref).version,
              nodeId: id,
              to: "cancelled",
              scope: plan.scope,
            }).catch(() => undefined);
          },
        };
      }
      const named = plan.node as TaskNode;
      const from = named.assignee;
      await passSteps({
        boards: plan.boards,
        ref: plan.ref,
        ids: [named.id],
        to: () => childRef,
        note: `taken on by subagent "${key}"`,
        scope: plan.scope,
        mayPass: (node) => {
          if (node.state !== "ready" || !parentHolds(node.assignee)) {
            throw createPrologueError(
              "TASKBOARD_NOT_ASSIGNED",
              `"${node.id}" changed hands (${node.state}, ${describeAssignee(node.assignee)}) before the subagent started; nothing was dispatched.`,
            );
          }
          return true;
        },
      });
      return {
        node: named.id,
        title: named.title,
        undo: async () => {
          await passSteps({
            boards: plan.boards,
            ref: plan.ref,
            ids: [named.id],
            to: () => from,
            note: `subagent "${key}" was not dispatched`,
            mayPass: (node) => !finishedStep(node.state) && node.assignee?.kind === "session" && node.assignee.id === childRef.id,
          }).catch(() => undefined);
        },
      };
    };
    /*
     * A named role brings the tools it declares, as far as this parent itself holds them. A parent that leaves one
     * out of its list (a read-only "list", say) no longer makes the whole dispatch fail on the role's ceiling, and the
     * child still never gets a tool its parent does not have.
     */
    const parentTools = systemTools
      .filter((tool) => tool.available && isToolAllowed(frozen, tool.name))
      .map((tool) => tool.name);
    // A child holding a step reads and reports on it, as far as this run itself holds those tools (never wider).
    const childBoardTools = BOARD_TOOLS.filter((name) => (parentTools as readonly string[]).includes(name));
    if (placement !== undefined && childBoardTools.length > 0) {
      request = { ...request, tools: [...new Set([...request.tools, ...childBoardTools])] as typeof request.tools };
    }
    const roleTools = (() => {
      if (request.characterRef === undefined) return [];
      try {
        return runtime.characters.resolve(request.characterRef).input.tools ?? [];
      } catch {
        return [];
      }
    })().filter((name) => (parentTools as readonly string[]).includes(name));
    if (roleTools.some((name) => !(request.tools as readonly string[]).includes(name))) {
      request = { ...request, tools: [...new Set([...request.tools, ...roleTools])] as typeof request.tools };
    }
    const effective = intersectPermissions({
      parent: {
        // 父亲的有效名单 = 本 Run **真正开着**的那些：装配了、
        // 而且没被开始输入收窄掉。不是闭集全体。
        tools: parentTools,
        network: {
          model: frozen.network.model === true,
          web: frozen.network.web === true,
        },
      },
      requested: request,
      host: systemTools
        .filter((tool) => tool.available)
        .map((tool) => tool.name),
      policyAllowed: systemTools.map((tool) => tool.name),
    });
    if (!existing) {
      subagents.enter();
    }
    /**
     * 派完就登记。**登记表是「谁还开着」的唯一真相**——没有它，
     * 「派出去」和「等它做完」只能是同一次调用，父亲永远同时
     * 只有一个孩子在跑。
     */
    let settleReport: (report: SubagentReport) => void = () => undefined;
    const settled = new Promise<SubagentReport>((resolve) => {
      settleReport = resolve;
    });
    /*
     * **只在这一次真的派出去时才登记。** 同一个键第二次进来，
     * `claim` 直接回上一个把手，下面这段一个字节都不跑——幂等
     * 键说的正是这件事。
     */
    /*
     * 这一次是不是真的派出去了。
     *
     * **幂等键第二次进来时 `make` 一个字节都不跑**，拿回的是同一个
     * 把手——那时再发一条「起来了」，外面就会多出一个并不存在的孩子。
     * `make` 只在头一次跑，所以这个标记是准的。
     */
    let dispatchedHere = false;
    let handle!: SubagentHandle;
    let childSessionId: string | undefined;
    let childCancel: (() => Promise<void>) | undefined;
    let observedChild:
      | {
          readonly session: typeof session;
          readonly started: Awaited<ReturnType<Runtime["startAgentRun"]>>;
        }
      | undefined;
    const abortHeldStart = (): void => {
      if (childSessionId !== undefined) {
        deps.abortChildStart?.(childSessionId);
      }
    };
    const stopParentCancel = deps.onParentCancel?.(() => {
      abortHeldStart();
      void childCancel?.();
    });
    try {
      handle = await registry.claim(
      {
        // 展示键仍带父亲那一段，外面看起来还是 `父.子`。
        // 查找按精确父 Session/Run + 子键，不靠这段拼接授权。
        key,
        childKey,
        parent: frozen.idempotencyKey,
        parentSession: session.ref,
        parentRun,
        durable: deps.durable,
        ...(claimedWorkspace === undefined ? {} : { workspace: claimedWorkspace }),
        ...(deps.notifyParentUncertain === undefined
          ? {}
          : { onParentUncertain: deps.notifyParentUncertain }),
        ...(request.yield === true ? { wake: true } : {}),
      },
      async () => {
        // 派出去之前叫一声。**确定性触发**，不靠模型记得说。
        await deps.fireSubagent?.("start", request.idempotencyKey);
        // 子线从父线的**已提交历史**分出去，所以打开中的批准、
        // 密钥和授权根能力都不跟着走——分叉搬的是已终态事件账。
        const { session: child } = await session.fork({
          inheritance: request.inheritance ?? "none",
          ...(request.anchor === undefined ? {} : { anchor: request.anchor }),
        });
        childSessionId = child.ref.id;
        deps.noteChildDepth(child.ref.id);
        if (deps.durable || deps.onStarted !== undefined) {
          deps.holdChildStart?.(child.ref.id);
        }
        /*
         * The child's step is on the board before its first turn, and from its first report on it is the child's own.
         * Should anything fail from here until the child is running, the step goes back as it was.
         */
        const plan = placement ?? planStep();
        const step = await giveStep(plan, child.ref, request.idempotencyKey, request.instruction);
        /*
         * The four steps, in order, each waiting for the one before: (1) the intent is on the board — the step and an
         * attempt that is `dispatching`; (2) the App says whether it admits this dispatch; (3) the child run is started
         * under the same request key, which takes over that attempt; (4) the run is bound to it before its first
         * request (the driver does that). A refusal or a failure on the way marks the attempt `refused` and gives the
         * step back, so nothing is left half-dispatched on the board.
         */
        const startKey = childStartKey(plan.ref.id, step.node);
        let cell: CollaborationCell | undefined;
        const abandon = async (error: unknown): Promise<void> => {
          if (cell !== undefined) {
            await settleCollaborationAttempt(
              plan.boards.store,
              cell,
              { refused: isPrologueError(error) ? error.code : "DISPATCH_FAILED" },
              await plan.boards.now(),
            ).catch(() => undefined);
          }
          await step.undo();
        };
        try {
          // (1)
          cell = await openCollaborationAttempt(
            plan.boards.store,
            { board: plan.ref.id, node: step.node },
            { session: child.ref, character: request.characterRef },
            startKey,
            await plan.boards.now(),
            { session: session.ref, run: parentRun },
          );
          // (2)
          if (deps.collaborationHost !== undefined) {
            const verdict = await deps.collaborationHost
              .admitDispatch({
                board: plan.ref.id,
                node: step.node,
                parent: { board: plan.ref.id, node: plan.scope.node, session: session.ref, run: parentRun },
                child: { session: child.ref },
                key: request.idempotencyKey,
                ...(request.characterRef === undefined ? {} : { character: request.characterRef }),
                tools: effective.tools,
                ...(request.workspace === undefined ? {} : { workspace: request.workspace }),
                model: start.model,
              })
              .then(readVerdict, (): DispatchVerdict => ({ admit: false, code: "HOST_FAILED" }));
            if (!verdict.admit) {
              throw createPrologueError(
                "TASKBOARD_DISPATCH_REFUSED",
                `The host did not admit this dispatch (${verdict.code}${verdict.note === undefined ? "" : `: ${verdict.note}`}); nothing was dispatched.`,
              );
            }
            if (verdict.reservation !== undefined) {
              await plan.boards.store.reserveAttempt({
                ref: plan.ref,
                expectedVersion: plan.boards.store.get(plan.ref).version,
                nodeId: step.node,
                attemptId: cell.attempt,
                reservation: verdict.reservation,
              });
            }
          }
        } catch (error) {
          await abandon(error);
          throw error;
        }
        /**
         * 子循环。**同一个 `startAgentRun`**——同一套 Session / Run /
         * Effect / 事件账。它是调度，不是第二套执行核。
         *
         * 权限用求交之后那份：`toolNames` 就是 `effective.tools`，
         * 所以子 Agent 只可能和父亲一样窄。
         *
         * 压缩只接这次冻住的实现和两个标量。孩子自己组装指令和历史，
         * 自己的取消信号、事件和用量；不把父亲的包、信任或权限借过来。
         */
        const childRun = await runtime.startAgentRun({
          session: child,
          rootRef: childRootRef,
          // The child is bound to its own step: it holds it, reports on it, and its attempt is recorded there.
          collaboration: { board: plan.ref.id, node: step.node },
          start: {
            ...start,
            messages: [{
              role: "user",
              text: childBoardTools.length < 1
                ? request.instruction
                : `${request.instruction}\n\n${heldStepNote(plan.ref.id, step.node, step.title)}`,
            }],
            /*
             * **子任务有自己的预算。** 不给的话它花的是父亲那一
             * 本，于是「一个跑飞的孩子」和「父亲自己跑飞」在账上
             * 分不开，而该被掐掉的只有前者。
             */
            ...(request.maxToolCalls === undefined &&
            request.maxTurns === undefined
              ? {}
              : {
                  budget: {
                    ...(request.maxToolCalls === undefined
                      ? {}
                      : { maxToolCalls: request.maxToolCalls }),
                    ...(request.maxTurns === undefined
                      ? {}
                      : { maxTurns: request.maxTurns }),
                  },
                }),
          },
          agent: {
            // 板和孩子的步骤合起来点名这个孩子；用 `.` 而不是 `/`：这个键要当寻址片段用，斜杠在那里不是合法字符。
            idempotencyKey: startKey,
            mode: frozen.limits.mode,
            toolNames: effective.tools,
            ...(childBoardTools.length < 1 ? {} : { grantedTools: childBoardTools }),
            /*
             * 点名了角色就让它按那份档案干活：角色说明进**它自己**的
             * 提示，工具在下面这份求交结果之内再收一次。
             *
             * **不扩权**：`toolNames` 就是天花板，档案只能在它之内收窄
             * ——所以一份在别处配着更多工具的档案，在这里只是被收紧，
             * 而不是拿到了父亲没有的东西。
             */
            ...(request.characterRef === undefined
              ? {}
              : { characterRef: request.characterRef }),
            network: {
              model: effective.network.model,
              web: effective.network.web,
            },
            ...(childSandbox === undefined ? {} : { sandbox: childSandbox }),
          },
          ...(deps.compactor === undefined ? {} : { compactor: deps.compactor }),
          context: {
            compactAboveTokens: deps.compactAboveTokens,
            windowTokens: deps.windowTokens,
            ...(deps.continueWhenCompactionFails === true ? { continueWhenCompactionFails: true } : {}),
          },
        }).catch(async (error: unknown) => {
          await abandon(error);
          throw error;
        });
        observedChild = { session: child, started: childRun };
        childCancel = () => childRun.run.cancel();
        dispatchedHere = true;

        /*
         * 攒它说的话，走到终态时收成一份回报。
         *
         * **订阅一次就够。** 前台等待和后台回灌读的是同一个
         * `settled`，各订一次的话两边攒出来的摘要会不一样。
         */
        let text = "";
        childRun.run.subscribe((event) => {
          if (event.type === "text-delta") {
            text += event.text;
          }
          const state = subagentReportStateFromEvent(event.type);
          if (state === undefined) {
            return;
          }
          subagents.leave();
          /*
           * 走到终态就叫一声。**完成、失败、被取消都算一次**——只在
           * 成功那一支叫的话，一个挂掉的子任务在钩子看来等于从没结束。
           */
          void deps.fireSubagent?.("end", request.idempotencyKey);
          const error =
            event.type === "failed" ? { code: event.error.code } : undefined;
          /**
           * **只回摘要。** 子对话原文、推理过程、大工具输出都不进
           * 父亲的消息——父亲的窗口不是子任务的日志。这里截断，
           * 而 `assertReportIsBounded` 是第二道。
           */
          if (deps.descendantNeedsReconcile?.(child.ref.id) === true) {
            deps.notifyParentUncertain?.();
            deps.registry.notifyUncertainAncestors(session.ref.id);
          }
          const report = assertReportIsBounded(
              {
                sessionRef: child.ref,
                state,
                summary:
                  text.trim().length > 0
                    ? text
                        .trim()
                        .slice(0, config.orchestration.maxReportSummaryChars)
                    : `the subagent ended as ${event.type} without saying anything`,
                // 已终态 Run 的事件账在 Session 那边，要细节按引用去读。
                refs: [],
                terminal: true,
                ...(error === undefined ? {} : { error }),
              },
              config.orchestration.maxReportSummaryChars,
            );
          /*
           * What the child leaves unfinished comes back before the parent hears it ended, so the parent reads its step
           * back as its own. A step the child finished stays as it reported it. It goes to whoever holds the
           * parent's step now (the dispatching session, unless that step has since changed hands).
           */
          const owner = (() => {
            const holder = plan.boards.store.get(plan.ref).nodes.find((one) => one.id === plan.scope.node)?.assignee;
            return holder?.kind === "session" ? mintRef("session", holder.id) : session.ref;
          })();
          void passSteps({
            boards: plan.boards,
            ref: plan.ref,
            ids: [step.node],
            to: () => owner,
            note: `subagent "${request.idempotencyKey}" ended (${state}) without finishing this step; it is back with the one that dispatched it`,
            mayPass: (node) => !finishedStep(node.state) && node.assignee?.kind === "session" && node.assignee.id === child.ref.id,
          }).catch(() => undefined).then(() => settleReport(report));
        });

        if (deps.parentCancelled?.() === true) {
          await childRun.run.cancel();
          abortHeldStart();
        }

        return {
          session: child.ref,
          run: childRun.run.ref,
          // 走到这儿说明档案真的冻进去了——绑定不上时上面那句就抛了。
          ...(request.characterRef === undefined
            ? {}
            : { character: request.characterRef }),
          controls: {
            settled,
            cancel: () => childRun.run.cancel(),
            steer: (text: string, interrupt: boolean) =>
              childRun.control.steer({ text, interrupt }),
          },
        };
      },
    );
      const stopHeldChild = async (): Promise<void> => {
        if (childCancel !== undefined) {
          await childCancel().catch(() => undefined);
        } else {
          await registry.cancel(handle.ref).catch(() => undefined);
        }
        abortHeldStart();
      };

      /*
       * 起始提交回来之后，父亲若已经取消，先掐同一条子 Run，再动闸。
       * onStarted 必须在首个 Provider / 工具前跑完，且能被父取消打断，
       * 不能把派出卡在一个永不返回的观察回调里。
       */
      if (deps.parentCancelled?.() === true) {
        await stopHeldChild();
      } else if (dispatchedHere && deps.onStarted !== undefined && observedChild !== undefined) {
        let stopObserveCancel: (() => void) | undefined;
        try {
          await Promise.race([
            Promise.resolve(
              deps.onStarted({
                parentSession: session.ref,
                parentRun,
                childSession: observedChild.session,
                ...(claimedWorkspace === undefined ? {} : { workspace: claimedWorkspace }),
                run: observedChild.started.run,
                control: observedChild.started.control,
                pack: observedChild.started.pack,
                evidence: observedChild.started.evidence,
                policy: observedChild.started.policy,
              }),
            ),
            new Promise<never>((_, reject) => {
              if (deps.parentCancelled?.() === true) {
                reject(
                  createPrologueError(
                    "CANCELLED",
                    "The parent run was cancelled before the child started.",
                  ),
                );
                return;
              }
              stopObserveCancel = deps.onParentCancel?.(() => {
                reject(
                  createPrologueError(
                    "CANCELLED",
                    "The parent run was cancelled before the child started.",
                  ),
                );
              });
            }),
          ]);
        } catch (error) {
          await stopHeldChild();
          throw error;
        } finally {
          stopObserveCancel?.();
        }
        if (deps.parentCancelled?.() === true) {
          await stopHeldChild();
        } else if (childSessionId !== undefined) {
          deps.releaseChildStart?.(childSessionId);
        }
      } else if (childSessionId !== undefined) {
        deps.releaseChildStart?.(childSessionId);
      }
    } catch (error) {
      /*
       * 真的 claim 失败必须把这次名额还回去，否则派出一次失败之后
       * 永远不能继续。孩子已经跑起来时，名额跟它的终态走。
       */
      abortHeldStart();
      if (childCancel !== undefined) {
        await childCancel().catch(() => undefined);
      }
      if (!existing && !dispatchedHere) {
        subagents.leave();
      }
      throw error;
    } finally {
      stopParentCancel?.();
    }

    if (dispatchedHere) {
      /*
       * 起停各发一条，**外面于是不必轮询登记表**也知道谁起来了、谁
       * 结束成了什么样。
       *
       * 先登记再发事件：外面拿事件里的 ref 去查，必须已经查得到。
       * 终态那条等登记表把状态写下之后再发，不能先报结束再还能
       * 列出 running。
       */
      deps.emitToRun?.({
        type: "subagent-started",
        ref: handle.ref,
        key: handle.key,
        session: handle.session,
        run: handle.run,
        parentSession: handle.parentSession,
        parentRun: handle.parentRun,
        ...(request.characterRef === undefined
          ? {}
          : { character: request.characterRef.id }),
        ...(handle.workspace === undefined ? {} : { workspace: handle.workspace.id }),
      });
      void (registry.settledOf(handle.ref) ?? settled).then(
        (report) => {
          deps.emitToRun?.({
            type: "subagent-ended",
            ref: handle.ref,
            state: report.state,
            session: handle.session,
            run: handle.run,
            parentSession: handle.parentSession,
            parentRun: handle.parentRun,
            ...(handle.workspace === undefined ? {} : { workspace: handle.workspace.id }),
          });
          // 结果自己回到父亲手上。**读登记表上那一份把手**——让出的标记在它上面。
          deps.onChildSettled?.(registry.get(handle.ref) ?? handle, report);
        },
        () => undefined,
      );
    } else if (!existing) {
      /*
       * 这次没有真的派出去，**把并发那个位子还回去**。
       *
       * `enter()` 紧跟上限检查、在 `claim` 之前占位（中间不留空档是
       * 对的），而 `leave()` 只挂在真正跑起来的那条路上——于是重复
       * 派出会占一个不存在的孩子的位子。攒够上限之后，**所有**派出
       * 都开始失败，而登记表上明明没那么多孩子。
       */
      subagents.leave();
    }

    /*
     * 前台就在这儿等它；后台立刻回把手。
     *
     * **后台那条不编结果**：那时它才刚开始跑，把一个还没发生的
     * 结果说成「已完成」，父亲会照着它往下干。
     *
     * 等的是**登记表上那一个**，不是上面新建的那个。同一个键第二次
     * 进来时 `make` 没跑，上面那个 promise 永远不会给结果——那样这次
     * 工具调用不返回，Run 停在一个既不是完成也不是失败的地方，不超时
     * 也不报错。而模型重试一次同样的派出就会踩到。
     *
     * 头一次派出时两者是同一个对象，所以这不是绕路。
     */
    if (request.yield === true) {
      // 让出：这一批工具之后父跑收工，孩子一到终态就叫醒它。
      deps.requestYield?.(handle.ref);
      return { handle, report: undefined };
    }
    if (request.background === true) {
      return { handle, report: undefined };
    }
    const result = registry.settledOf(handle.ref) ?? settled;
    if (deferResult) return { handle, report: undefined, collect: () => result };
    return { handle, report: await result };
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
  readonly runRecipeStep?: (step: RecipeStep) => Promise<string>;
}): NonNullable<Parameters<typeof createSystemToolRunner>[0]["invokeSkill"]> {
  const { skills, parentTools, hostTools, frozen, config } = deps;
  return async (request) => {
    const [id, version] = request.skill.split("@");
    if (
      id !== undefined &&
      frozen.skillNames !== undefined &&
      !frozen.skillNames.includes(id)
    ) {
      // 点了名单就只有名单里的。**名单之外调用为零**——
      // 静默跳过会让模型以为它调过了。
      throw createPrologueError(
        "AGENT_START_WIDENS_ACCESS",
        `This run may only invoke ${frozen.skillNames.join(", ")}; "${id}" is not on its list.`,
      );
    }
    if (id === undefined || version === undefined) {
      throw createPrologueError(
        "SKILL_VERSION_REQUIRED",
        'A skill reference must be exact, as "id@version"; there is no "latest by name".',
      );
    }
    const intent = prepareSkillIntent({
      registry: skills,
      skillRef: mintRef("skill", `${id}@${version}`),
      parameters: request.parameters,
      mode: request.mode,
      parentTools: parentTools(),
      hostTools: hostTools(),
      configuredCredentials: [],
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
      if (intent.mode !== "inline") {
        // `fork` 是「派一个子 Agent 去跑」，而有限配方的定义就是不派。
        assertRecipeMayNotDispatch(intent.skillRef);
      }
      if (deps.runRecipeStep === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          `Skill "${id}" is a bounded recipe, but this runtime has no way to run its steps.`,
        );
      }
      /*
       * 名单就是**这一次 Run 冻住的那份**（`intent.tools` 已经是
       * 父亲 ∩ Host ∩ 策略求过交的权限岛）。
       *
       * 配方自己点名的那几件不另算一道门：每一步点的工具按定义都在
       * 它自己那份清单里，拿它去过滤永远是个恒等式。真正的门是这一
       * 句——**清单里有、这一轮不给的，整份拒绝。**
       */
      const done = await runRecipe({
        recipe: manifest.recipe,
        allowed: intent.tools,
        run: deps.runRecipeStep,
      });
      const lines = done.steps.map((one) =>
        one.state === "succeeded"
          ? `${one.stepId}: ${one.text}`
          : one.state === "failed"
            ? `${one.stepId}: failed — ${one.why}`
            : `${one.stepId}: cancelled`,
      );
      return {
        skillRef: intent.skillRef,
        mode: intent.mode,
        /*
         * **跑到哪儿就说到哪儿。**
         *
         * 停在第二步就说停在第二步——报一句「做完了」会让模型照着一个
         * 没发生的结果往下干，而前面那两步的副作用是真的。
         */
        summary:
          done.state === "succeeded"
            ? lines.join("\n")
            : `${lines.join("\n")}\n(stopped at ${done.stoppedAt ?? "?"}; earlier steps already happened and were not undone)`,
        refs: [],
      };
    }

    const filled = fillSkillBody({
      body: manifest.body ?? "",
      parameters: intent.parameters,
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
      return {
        skillRef: intent.skillRef,
        mode: intent.mode,
        summary: filled,
        refs: [],
      };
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
      idempotencyKey: `skill.${id}.${version}.${intent.fingerprint}`,
      instruction: filled,
      tools: intent.tools,
    });
    const report = dispatched.report;
    return {
      skillRef: intent.skillRef,
      mode: intent.mode,
      summary:
        report === undefined
          ? `that skill is running as ${dispatched.handle.ref.id}`
          : `${report.state}: ${report.summary}`.slice(0, config.skill.maxSummaryChars),
      refs: report?.refs ?? [],
    };
  };
}

/**
 * App 传的槽声明**逐字段盖**在装配根算好的那份上。
 *
 * 整份换掉的话，一个只给了 `impl`、没给名字的槽会把算好的
 * `implementation` 抹成 `undefined`——回执就说不出这一槽装的是谁那
 * 一份，而那正是这份回执存在的理由。
 */
