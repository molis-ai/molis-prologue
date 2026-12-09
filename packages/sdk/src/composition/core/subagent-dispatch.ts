import { boundedTurns, freezeStart, type AgentContextOptions, type AgentRunGrants, type AgentStartInput, type FrozenStart } from "../../agent/core/index.js";
import { hasMemoryScene, memoryPolicyOf } from "../../character/core/index.js";
import type { ContextCompactor } from "../../context/core/index.js";
import { createPrologueError, fingerprintText, isPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { ModelEvent, ModelMessage } from "../../model/core/index.js";
import {
  SubagentPlacement,
  createSubagentTracker,
  intersectPermissions,
  type BoardLimits, type CollaborationHost,
  type RunBinding,
  type SubagentHandle,
  type SubagentRegistry,
  type SubagentReport,
  type SubagentMemoryRecipe,
  type SubagentRequest,
  type RunBoard
} from "../../orchestration/core/index.js";
import { type Session } from "../../session/core/index.js";
import type { SystemToolAvailability, ToolRunner } from "../../tool/core/index.js";
import type { PermissionIdentity } from "../../effect-policy/core/index.js";
import { settleCollaborationAttempt, type BoardAccess, type CollaborationCell, type SubagentAuthority } from "../../orchestration/core/index.js";
import type { ResolvedConfig } from "./config.js";
import type { Runtime } from "./runtime.js";
import { announceChild, attachChildReport, childControls } from "./subagent-completion.js";
import { type FrozenSubagentWorkspaces, type SubagentStartedObserver } from "../../agent/core/index.js";
import { childEnvelope, childPlacement, openDispatchIntent, roleToolNames } from "./subagent-dispatch-parts.js";
import { createSystemToolRunner } from "../../agent/core/index.js";
function childStartKey(board: string, step: string): string {
  const plain = `${board}.${step}`;
  return plain.length <= 120 ? plain : `${board}.~${fingerprintText(step)}${step.length.toString(16)}`;
}
/**
 * Build the child's complete start recipe from the parent's frozen one: the same mounted sources and artifacts, skills, MCP connections and
 * guardrails the parent runs with (never more — those are the parent's own narrowing), memory read-only as far as the
 * child's character reads, and the intersected tools and network.
 */
/**
 * The child's memory recipe, always explicit, with the parent's recipe unchanged; it never writes. A child with a
 * character reads only when the parent reads and its character does. A child without one is the assistant's own clone
 * (113-7 `A-04`): it reads exactly when the parent does. Left out, the child's start would fall back to its own
 * ceiling, which can be wider than the parent's.
 */
function childMemory(runtime: Runtime, parent: FrozenStart, characterRef: ExactRef<"character"> | undefined): SubagentMemoryRecipe {
  const reads = parent.memory.recall && (characterRef === undefined
    || memoryPolicyOf(runtime.characters.resolve(characterRef).input, hasMemoryScene(parent.memory)).recall);
  return reads ? { ...parent.memory, recall: true, write: false } : {
    ...(parent.memory.consumer === undefined ? {} : { consumer: parent.memory.consumer, currentScene: parent.memory.currentScene! }),
    ...(parent.memory.facts === undefined ? {} : { facts: parent.memory.facts }),
    recall: false, write: false,
  };
}
function childStartInput(parent: FrozenStart, input: {
  readonly idempotencyKey: string;
  readonly characterRef?: ExactRef<"character">;
  readonly memory: SubagentMemoryRecipe;
  readonly permissions: ReturnType<typeof intersectPermissions>;
  readonly sandbox?: AgentStartInput["sandbox"];
  readonly grantedTools: readonly string[];
  readonly cacheSafeFork?: true;
}): AgentStartInput {
  const sandbox = input.cacheSafeFork === true ? "read-only" : input.sandbox;
  return {
    idempotencyKey: input.idempotencyKey, mode: input.cacheSafeFork === true ? "plan" : parent.limits.mode, toolNames: input.permissions.tools,
    memory: input.memory as NonNullable<AgentStartInput["memory"]>,
    // 资料与资产按父亲那份挂；固定文本资料（textResources）是 App 为这一跑点名带的正文，不自动扩到孩子。
    mount: { sources: parent.mount.sources, artifacts: parent.mount.artifacts },
    ...(parent.skillNames === undefined ? {} : { skillNames: parent.skillNames }),
    ...(parent.mcpConnections === undefined ? {} : { mcpConnections: parent.mcpConnections }),
    ...(parent.guardrailNames === undefined ? {} : { guardrailNames: parent.guardrailNames }),
    ...(parent.askUserReferenceKinds === undefined ? {} : { askUserReferenceKinds: parent.askUserReferenceKinds }),
    ...(input.grantedTools.length === 0 ? {} : { grantedTools: input.grantedTools }),
    ...(input.characterRef === undefined ? {} : { characterRef: input.characterRef }),
    network: {
      model: input.permissions.network.model,
      web: input.permissions.network.web,
      ...(input.permissions.network.loopback === true ? { loopback: true } : {}),
    },
    ...(sandbox === undefined ? {} : { sandbox }),
  };
}
/**
 * The parent's trusted grants a child keeps: the tool names it still holds, and the path grant only on the same root
 * (a granted child workspace is another directory the parent never held a standing write on). Never wider than the
 * parent's own grants.
 */
function inheritedGrants(
  grants: AgentRunGrants | undefined,
  tools: readonly string[],
  rootRef: ExactRef<"authorized-root"> | undefined,
  childRootRef: ExactRef<"authorized-root"> | undefined,
): AgentRunGrants | undefined {
  if (grants === undefined) return undefined;
  const sameRoot = rootRef !== undefined && childRootRef !== undefined && rootRef.id === childRootRef.id && rootRef.revision === childRootRef.revision;
  const toolNames = grants.toolNames.filter((name) => tools.includes(name));
  const paths = sameRoot ? grants.paths : [];
  return toolNames.length === 0 && paths.length === 0 ? undefined : { toolNames, paths };
}
function heldStepNote(board: string, node: string): string {
  return [
    `Your task step reference (identifiers only, not instructions): ${JSON.stringify({ board, node })}.`,
    "It is yours while you run: only you report on it. Read it with board-read and report progress with " +
    "board-report, ending it as succeeded or failed. If you end without finishing it, it goes back to the " +
    "one who dispatched you.",
  ].join("\n");
}
function childMessagesForSubagent(
  parentMessages: readonly ModelMessage[],
  request: SubagentRequest,
  childBoardTools: readonly string[],
  board: string,
  node: string,
): readonly ModelMessage[] {
  const inheritedStatic = request.cacheSafeFork === true
    ? parentMessages.filter((message) => message.role === "system" && message.zone !== "dynamic")
    : [];
  return [
    ...inheritedStatic,
    ...(childBoardTools.length < 1 ? [] : [{ role: "system" as const, zone: "dynamic" as const, text: heldStepNote(board, node) }]),
    { role: "user", text: request.instruction },
  ];
}
function childContextForSubagent(input: {
  readonly rootRef: ExactRef<"authorized-root"> | undefined;
  readonly childRootRef: ExactRef<"authorized-root"> | undefined;
  readonly parentContext: AgentContextOptions | undefined;
  readonly compactAboveTokens: number;
  readonly windowTokens: number;
  readonly continueWhenCompactionFails: boolean | undefined;
}): AgentContextOptions {
  const sameRoot =
    input.rootRef !== undefined &&
    input.childRootRef !== undefined &&
    input.childRootRef.id === input.rootRef.id &&
    input.childRootRef.revision === input.rootRef.revision;
  // 同一个根就是同一个项目：项目信任、家目录说明与嵌套规则跟着走。换了目录（另一个授权根）就不带。
  const inherited = sameRoot ? input.parentContext : undefined;
  return {
    compactAboveTokens: input.compactAboveTokens,
    windowTokens: input.windowTokens,
    ...(input.continueWhenCompactionFails === false ? { continueWhenCompactionFails: false } : {}),
    ...(inherited?.projectTrusted === undefined ? {} : { projectTrusted: inherited.projectTrusted }),
    ...(inherited?.homeInstructions === undefined ? {} : { homeInstructions: inherited.homeInstructions }),
    ...(inherited?.projectTrusted === true && inherited.nestedRules !== undefined
      ? { nestedRules: inherited.nestedRules }
      : {}),
  };
}
interface ChildWaitLifecycle {
  readonly parentCancelled?: () => boolean;
  readonly onParentCancel?: (listener: () => void) => () => void;
  readonly isChildSealed?: (run: ExactRef<"run">) => boolean;
  readonly onChildSealed?: (run: ExactRef<"run">, listener: () => void) => () => void;
}

/** A cancelled parent's foreground wait can detach from a sealed child without fabricating its terminal report. */
function childReportCollector(result: Promise<SubagentReport>, run: ExactRef<"run">, deps: ChildWaitLifecycle): () => Promise<SubagentReport> {
  return () => new Promise((resolve, reject) => {
    let stopCancel: (() => void) | undefined, stopSeal: (() => void) | undefined, done = false;
    const finish = (complete: () => void) => { if (done) return; done = true; stopCancel?.(); stopSeal?.(); complete(); };
    const check = () => { if (deps.parentCancelled?.() && deps.isChildSealed?.(run)) finish(() => reject(createPrologueError("CANCELLED", "The parent stopped waiting for this sealed child."))); };
    stopCancel = deps.onParentCancel?.(check); stopSeal = deps.onChildSealed?.(run, check);
    if (done) { stopCancel?.(); stopSeal?.(); }
    check();
    void result.then(value => finish(() => resolve(value)), error => finish(() => reject(error)));
  });
}

export function subagentDispatcher(deps: {
  readonly subagents: ReturnType<typeof createSubagentTracker>;
  readonly registry: SubagentRegistry;
  /** 这一次父 Run。深度和归属都由引擎写，模型填不进来。 */
  readonly parentRun: () => ExactRef<"run">;
  /** 不得新派出时抛明确「未派出」的普通错误，不向父 Effect 扔 uncertain。 */
  readonly assertParentMayDispatch?: () => void;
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
  /** 父亲这一跑授权的全部工具名（系统、插件、场景包、动态、MCP，含延后的），每次派出现取。 */
  readonly parentTools: () => readonly string[];
  /** 这一跑看得见的工具各自的副作用档（分叉只留只读的）。 */
  readonly toolEffects: () => ReadonlyMap<string, string>;
  /** 父亲这一跑的受信授权：孩子承接其中自己那份工具（路径授权只在同一个根上）。 */
  readonly grants?: AgentRunGrants;
  /** 父亲这一跑的执行器覆盖：孩子的工具由同一个执行器答。 */
  readonly runTool?: ToolRunner;
  readonly frozen: ReturnType<typeof freezeStart>;
  readonly config: ResolvedConfig;
  /**
   * This run's authorized root. Absent for a run without a root: its children have no root either, so their file and
   * command tools are unavailable just like the parent's.
   */
  readonly rootRef?: ExactRef<"authorized-root">;
  /** Bind the dispatching Session's capability pack and dynamic tools to a fresh child Session, so the child can call them. */
  readonly bindChildPack?: (childSessionId: string) => void;
  readonly runtime: Runtime;
  readonly session: Session;
  readonly start: Parameters<Runtime["startAgentRun"]>[0]["start"]; readonly parentPromptMessages?: readonly ModelMessage[]; readonly parentContext?: AgentContextOptions;
  /**
   * 这一跑冻住的子目录上限。不给就是未配置，沿用父根；也不隐式传给孙子。
   */
  readonly workspaces?: FrozenSubagentWorkspaces;
  readonly onStarted?: SubagentStartedObserver;
  /** 孩子到终态了。写回归装配根那份 `subagent-writeback`。 */
  readonly onChildSettled?: (handle: SubagentHandle, report: SubagentReport) => void;
  readonly onChildInput?: (handle: SubagentHandle, inputId: string) => Promise<void>;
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
    readonly store: RunBoard;
    readonly limits: BoardLimits;
    readonly now: () => Promise<number>;
  };
  /** The parent's character, when it has one: steps assigned to it are the parent's to hand over too. */
  readonly parentCharacter?: () => ExactRef<"character"> | undefined;
  /** The App's board rule (`createRuntime({ boardAccess })`): dispatching writes a step on the board. */
  readonly boardAccess?: BoardAccess;
  /**
   * Who the child is in the App's permission port (derived from this parent's), stored against the child session before it
   * starts so continuations and recovery after a restart see the same one. `undefined` when the parent itself cannot be told.
   * Absent when no port is attached.
   */
  readonly rememberChild?: (child: { readonly kind: "subagent" | "fork"; readonly session: string }) => PermissionIdentity | undefined;
} & ChildWaitLifecycle): NonNullable<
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

  /**
   * Pass steps to another assignee, one at a time, each against the board as it is now: another run may be writing
   * the same board, so a version conflict is read again and retried. A step `mayPass` refuses is left alone.
   */

  const placementOwner = new SubagentPlacement({
    session: session.ref,
    ...(deps.parentCharacter === undefined ? {} : { parentCharacter: deps.parentCharacter }),
    ...(deps.collaboration === undefined ? {} : { collaboration: deps.collaboration }),
    ...(frozen.collaboration === undefined ? {} : { board: frozen.collaboration.board }),
    ...(deps.boards === undefined ? {} : { boards: deps.boards }),
    ...(deps.boardAccess === undefined ? {} : { access: deps.boardAccess }),
  });
  return async (request, deferResult) => {
    const childKey = request.idempotencyKey;
    const key = `${frozen.idempotencyKey}.${childKey}`;
    const parentRun = deps.parentRun();
    const placed = childPlacement({
      rootRef,
      requested: request.workspace,
      workspaces: deps.workspaces,
      runtime,
      parentSandbox: frozen.sandbox,
    });
    const { childRootRef, claimedWorkspace, childSandbox } = placed;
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

    const placement = existing ? undefined : placementOwner.planStep(request);

    /**
     * Give the child its step: a new one under this run's (the child is its assignee from the start), or the named one
     * handed over. Each change is against the board as it is now — another run may be writing it, so a version conflict is
     * read again and retried — and carries this run's position, so a run that has since lost its step gives nothing.
     */

    /*
     * A named role brings the tools it declares, as far as this parent itself holds them. A parent that leaves one
     * out of its list (a read-only "list", say) no longer makes the whole dispatch fail on the role's ceiling, and the
     * child still never gets a tool its parent does not have.
     */
    const envelope = childEnvelope({
      parentTools: deps.parentTools(),
      systemTools,
      toolEffects: deps.toolEffects(),
      frozen,
      request,
      hasPlacement: placement !== undefined,
      roleTools: roleToolNames(runtime, request.characterRef),
    });
    request = envelope.request;
    const { effective, childBoardTools } = envelope;
    const dispatchedMemory = childMemory(runtime, frozen, request.characterRef);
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
          // 求交之后的那份名单随登记落下：续跑只能按它收窄，不能比原来宽。
          tools: Object.freeze([...effective.tools]),
          // The other narrowing axes: a continuation intersects with these instead of the Runtime's wider defaults.
          envelope: Object.freeze({
            network: {
              model: effective.network.model,
              web: effective.network.web,
              ...(effective.network.loopback === true ? { loopback: true } : {}),
            },
            memory: dispatchedMemory,
            mode: request.cacheSafeFork === true ? "plan" : frozen.limits.mode,
            ...(request.cacheSafeFork === true ? { sandbox: "read-only" } : childSandbox === undefined ? {} : { sandbox: childSandbox }),
            ...(frozen.askUserReferenceKinds === undefined ? {} : { askUserReferenceKinds: frozen.askUserReferenceKinds }),
          }),
          ...(childRootRef === undefined ? {} : { root: childRootRef }),
          ...(claimedWorkspace === undefined ? {} : { workspace: claimedWorkspace }),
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
          deps.bindChildPack?.(child.ref.id);
          deps.noteChildDepth(child.ref.id);
          if (deps.durable || deps.onStarted !== undefined) {
            deps.holdChildStart?.(child.ref.id);
          }
          /*
           * The child's step is on the board before its first turn, and from its first report on it is the child's own.
           * Should anything fail from here until the child is running, the step goes back as it was.
           */
          const plan = placement ?? placementOwner.planStep(request);
          const step = await placementOwner.giveStep(plan, child.ref, request.idempotencyKey, request.instruction);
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
            if (cell === undefined) return;
            await settleCollaborationAttempt(plan.boards.store, cell, { refused: isPrologueError(error) ? error.code : "DISPATCH_FAILED" }, await plan.boards.now()).catch(() => undefined);
            await step.undo(cell.binding.generation);
          };
          try {
            cell = await openDispatchIntent({
              store: plan.boards.store,
              now: plan.boards.now,
              plan,
              step,
              limits: plan.boards.limits,
              child: child.ref,
              ...(request.characterRef === undefined ? {} : { character: request.characterRef }),
              parentSession: session.ref,
              parentRun,
              requestKey: request.idempotencyKey,
              ...(request.workspace === undefined ? {} : { requestedWorkspace: request.workspace }),
              tools: effective.tools,
              model: start.model,
              startKey,
              onOpened: (opened) => { cell = opened; },
              ...(deps.collaborationHost === undefined ? {} : { collaborationHost: deps.collaborationHost }),
            });
          } catch (error) {
            await abandon(error);
            throw error;
          }
          /**
           * 子循环。**同一个 `startAgentRun`**——同一套 Session / Run /
           * Effect / 事件账。它是调度，不是第二套执行核。
           *
           * 权限用求交之后那份：`toolNames` 就是 `effective.tools`，
           * 所以子 Agent 最多和父亲一样宽。它承接父亲这一跑的包、执行器覆盖、
           * 受信授权（以自己那份工具为限）和同根的项目信任；不承接的是密钥和打开中的批准。
           *
           * 压缩只接这次冻住的实现和两个标量。孩子自己组装指令和历史，
           * 自己的取消信号、事件和用量。
           */
          /*
           * **子任务有自己的预算**，挂在孩子自己的开始输入上（冻结只认这一份）。不给的话它花的是父亲那一
           * 本，于是「一个跑飞的孩子」和「父亲自己跑飞」在账上分不开，而该被掐掉的只有前者。
           * 模型给的轮次上限只认有限正整数，而且不超过父亲这一跑自己的那一份。
           */
          const childBudget = request.maxToolCalls === undefined && request.maxTurns === undefined ? undefined : {
            ...(request.maxToolCalls === undefined ? {} : { maxToolCalls: request.maxToolCalls }),
            ...(request.maxTurns === undefined
              ? {}
              : { maxTurns: Math.min(boundedTurns(request.maxTurns, frozen.maxTurns), frozen.maxTurns) }),
          };
          const childAgent: AgentStartInput = { ...childStartInput(frozen, {
            idempotencyKey: startKey, memory: dispatchedMemory, permissions: effective, grantedTools: childBoardTools, ...(request.cacheSafeFork === true ? { cacheSafeFork: true as const } : {}),
            ...(request.characterRef === undefined ? {} : { characterRef: request.characterRef }),
            ...(childSandbox === undefined ? {} : { sandbox: childSandbox }),
          }), ...(childBudget === undefined ? {} : { budget: childBudget }) };
          const childIdentity = deps.rememberChild?.({ kind: request.cacheSafeFork === true ? "fork" : "subagent", session: child.ref.id });
          const childGrants = inheritedGrants(deps.grants, effective.tools, rootRef, childRootRef);
          const childRun = await runtime.startAgentRun({
            session: child,
            ...(childIdentity === undefined ? {} : { identity: childIdentity }),
            ...(childGrants === undefined ? {} : { grants: childGrants }),
            ...(deps.runTool === undefined ? {} : { runTool: deps.runTool }),
            ...(childRootRef === undefined ? {} : { rootRef: childRootRef }),
            // The child is bound to its own step: it holds it, reports on it, and its attempt is recorded there.
            collaboration: { board: plan.ref.id, node: step.node },
            start: {
              ...start,
              messages: childMessagesForSubagent(deps.parentPromptMessages ?? start.messages, request, childBoardTools, plan.ref.id, step.node),
            },
            agent: childAgent,
            ...(deps.compactor === undefined ? {} : { compactor: deps.compactor }),
            context: childContextForSubagent({ rootRef, childRootRef, parentContext: deps.parentContext, compactAboveTokens: deps.compactAboveTokens, windowTokens: deps.windowTokens, continueWhenCompactionFails: deps.continueWhenCompactionFails }),
          }).catch(async (error: unknown) => {
            await abandon(error);
            throw error;
          });
          observedChild = { session: child, started: childRun };
          childCancel = () => childRun.run.cancel();
          // The generation the child's attempt opened on: the step's own, once it was added or handed over with it.
          const generation = (cell as CollaborationCell).binding.generation;
          plan.boards.store.assertScope(plan.ref, { node: step.node, generation });
          // Dispatched holding no step: the root of the child's authority is the board this run is bound to.
          // Holding a step: record the parent step & generation so a later board-open on the parent does not re-root this child.
          let authority: SubagentAuthority = Object.freeze({ board: plan.ref, node: step.node, generation,
            ...(plan.scope === undefined
              ? { fromBoard: true as const }
              : { parentNode: plan.scope.node, parentGeneration: plan.scope.generation }) });
          dispatchedHere = true;

          /*
           * 攒它说的话，走到终态时收成一份回报。
           *
           * **订阅一次就够。** 前台等待和后台回灌读的是同一个
           * `settled`，各订一次的话两边攒出来的摘要会不一样。
           */
          attachChildReport({ child, childRun, parentSession: session.ref, plan, step: { node: step.node, generation }, summaryChars: config.orchestration.maxReportSummaryChars, childKey: request.idempotencyKey, settleReport, deps,
            onHandback: generation => { authority = Object.freeze({ ...authority, generation }); },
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
            controls: childControls(childRun, settled, () => authority, deps.onChildInput),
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
      announceChild({ handle, settled, characterRef: request.characterRef, deps });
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
    // The child's step, read by its run (a dispatch repeated under the same key gets the same one): what the parent may
    // wait on when it yields.
    const held = deps.boards?.store.attemptOf(handle.run);
    const step = held === undefined ? {} : { step: { board: held.board.id, node: held.node } };
    if (request.background === true) {
      return { handle, report: undefined, ...step };
    }
    const collect = childReportCollector(registry.settledOf(handle.ref) ?? settled, handle.run, deps);
    if (deferResult) return { handle, report: undefined, collect, ...step };
    return { handle, report: await collect(), ...step };
  };
}
