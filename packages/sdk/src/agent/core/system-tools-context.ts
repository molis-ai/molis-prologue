import type { ObservationSource } from "../../resource/core/index.js";
/**
 * **系统工具执行器的依赖合同，和各族工具共用的几样东西。**
 *
 * `createSystemToolRunner` 原来是一个 1800 行的函数：330 行的内联入参类型、几个小闭包，
 * 加一个 47 个分支的 `switch`。拆开之后这里放前两样——入参合同（`SystemToolInput` 和两个
 * 模型可见的面）、以及每一族都要用的核对 / 读口 / 变更口——分派留在 `system-tools.ts`，
 * 函数体按族放在 `system-tools-*.ts`。
 */

import { createPrologueError, mintRef, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import type { UiControl } from "../../ui-control/core/index.js";
import { toolTimeoutReason, type CodeRun, type CodeScript, type ToolAbort, type ToolRunner } from "../../tool/core/index.js";
import type { WorkspaceOwner, WorkspaceReadLimits, WorkspaceMutator, WorkspaceReader } from "../../workspace/core/index.js";
import type { PendingLedger, PendingQuestionType, QuestionnaireLimits } from "../../effect-policy/core/index.js";
import type { SkillFound, SkillInvocationMode, SkillReadResult, SkillReceipt, SkillInvocationSource } from "../../skill/core/index.js";
import type {
  BackgroundTask,
  BackgroundWaitOutcome,
  HeldWait,
  WaitArrangement,
  WaitCondition,
  BoardAssignee,
  RunBinding,
  BoardRunStamp,
  NodeProposal,
  NodeState,
  SubagentHandle,
  SubagentReport,
  SubagentRequest,
  TaskBoard,
  TaskNode,
} from "../../orchestration/core/index.js";
import type { IgnoreRules } from "../../context/core/index.js";
import type { ModeLimits } from "./modes.js";
import type { SurfaceToolLimits } from "../../tool/core/index.js";
import type { TodoList } from "./todo.js";
import type { InputPointer } from "../../model/core/index.js";
import { parseCharacterRef } from "../../character/core/index.js";
import type { EvidenceLedger } from "../../observability/core/index.js";

/**
 * 模型可见的会话编排面。**这是 `collaboration` 那一槽的窄口。**
 *
 * 每一个方法**只调用已有主人**：真正写 Session 的仍是 Session，真正
 * 写投递的仍是投递。换掉这一份就换掉了「多个执行单元怎么协作」，
 * 而不用碰 Session 本身。
 */
export interface SessionControlSurface {
  listSessions(): Promise<readonly string[]>;
  createSession(): Promise<string>;
  forkSession(input: {
    readonly session: string;
    readonly inheritance: "none" | "all" | "anchored";
    readonly anchor?: string;
  }): Promise<string>;
  send(input: {
    readonly to: string;
    readonly kind: string;
    readonly body: string;
    readonly idempotencyKey: string;
    readonly inReplyTo?: string;
    readonly awaitReply?: boolean;
  }): Promise<{ readonly id: string; readonly state: string }>;
  waitOn(envelope: string): Promise<{ readonly state: string }>;
  archiveSession(session: string): Promise<void>;
  inject(input: {
    readonly session: string;
    readonly text: string;
    readonly idempotencyKey: string;
  }): Promise<{ readonly id: string; readonly state: string }>;
}

/**
 * 模型伸得到的那块任务图。
 *
 * 每一个方法**只调用任务图已有的入口**——真正写图的仍是图自己，CAS、
 * 整组成功或整组为零、已开工不换依赖、做完了的父步骤下不加步骤，一条都不少。这
 * 一层不另存状态，也不因为「这次是模型」放宽任何一条校验。
 *
 * 板**不属于某一次 Run**：一个角色派出去的子角色有自己的 Session 和
 * Run，它拿着同一个 id 读到的必须是同一块板，否则「共享的工作区」
 * 就不成立。所以这一面在一次 Run 之外也造得出来。
 */
export interface TaskBoardSurface {
  /** 往一块板上整组加步骤。**整组成功或整组为零。** 版本不给就按当前版本。 */
  plan(input: {
    readonly board: string;
    readonly version: number | undefined;
    readonly nodes: readonly NodeProposal[];
    /** 这一笔是哪一跑、哪次模型回复（板工具从调用归属取，不读参数）。 */
    readonly madeIn?: BoardRunStamp;
  }): Promise<TaskBoard>;
  /**
   * 读板。**不改图。**
   *
   * 点名一个节点时只回那一个，连它报上来的进展；不点名时回一页身份
   * 与状态——「读的一方自己决定要多少」，一次全给会把上下文撑满。
   */
  read(input: {
    readonly board: string;
    readonly node: string | undefined;
    readonly state: NodeState | undefined;
    readonly limit: number | undefined;
    readonly cursor: string | undefined;
  }): Promise<{
    readonly version: number;
    readonly nodes: readonly TaskNode[];
    readonly cursor: string | undefined;
  }>;
  add(input: {
    readonly board: string;
    readonly version: number;
    readonly nodes: readonly NodeProposal[];
    /** 这一笔是哪一跑、哪次模型回复（板工具从调用归属取，不读参数）。 */
    readonly madeIn?: BoardRunStamp;
  }): Promise<TaskBoard>;
  rewire(input: {
    readonly board: string;
    readonly version: number;
    readonly node: string;
    readonly dependsOn: readonly string[];
    /** 这次修订是因哪几条输入（并进节点的 `origins`）。 */
    readonly origins?: readonly InputPointer[];
    /** 这一笔是哪一跑、哪次模型回复（板工具从调用归属取，不读参数）。 */
    readonly madeIn?: BoardRunStamp;
  }): Promise<TaskBoard>;
  reassign(input: {
    readonly board: string;
    readonly version: number;
    readonly node: string;
    readonly assignee: BoardAssignee | undefined;
    readonly origins?: readonly InputPointer[];
    /** 这一笔是哪一跑、哪次模型回复（板工具从调用归属取，不读参数）。 */
    readonly madeIn?: BoardRunStamp;
  }): Promise<TaskBoard>;
  /**
   * Take up a step on the board the run is bound to and hold it (`board-open`): a ready step on it, or a new one added
   * for this run. Absent where no run can hold a step (outside a run): `TOOL_UNAVAILABLE`. Refusals: `takeUpStep`.
   */
  open?(input: { readonly node: string } | { readonly add: NodeProposal; readonly version: number | undefined }): Promise<TaskBoard>;
  /**
   * Put down a failed step directly under the step this run holds, so that step can succeed without it. Only a run that holds a
   * step on this board: not holding one is `TASKBOARD_NOT_BOUND`, another board is `TASKBOARD_NOT_ASSIGNED`; the rest of
   * the refusals are the store's (`TaskBoardStore.abandon`).
   */
  abandon(input: { readonly board: string; readonly version: number; readonly node: string; readonly note: string; readonly madeIn?: BoardRunStamp }): Promise<TaskBoard>;
  /**
   * How an assignee reads to this run: "you (this session)", "subagent …". Not given: the bare kind and id.
   */
  name?(assignee: BoardAssignee): string;
  /** 报一条进展，可以顺带改状态。**只报得了自己名下的。** */
  report(input: {
    readonly board: string;
    readonly version: number;
    readonly node: string;
    readonly note: string;
    readonly state: NodeState | undefined;
    /** 这条进展引用了哪几条输入。 */
    readonly inputs?: readonly InputPointer[];
    /** 这一笔是哪一跑、哪次模型回复（板工具从调用归属取，不读参数）。 */
    readonly madeIn?: BoardRunStamp;
  }): Promise<TaskBoard>;
  /**
   * Hand a step this session holds to another session: it takes the step on as it is (state and reports stay), and
   * the handover is recorded on the step. Only a run in a session can; only a step it holds and has not finished.
   */
  handOver?(input: { readonly board: string; readonly node: string; readonly to: string; readonly note: string }): Promise<TaskBoard>;
}

/** `createSystemToolRunner` 要的全部依赖。 */
export interface SystemToolInput {
  readonly workspace: Pick<WorkspaceOwner, "get" | "reader">;
  readonly noteRead?: (path: string, digest: string) => void;
  readonly readLimits?: WorkspaceReadLimits | undefined;
  /**
   * The run's authorized root. Absent for a run started without `rootRef`: every file and command tool then
   * fails as unavailable, and the tools that touch no workspace (asking the person, the todo list, …) still work.
   */
  readonly rootRef?: ExactRef<"authorized-root"> | undefined;
  readonly mutator?: WorkspaceMutator | undefined;
  readonly pendings: PendingLedger;
  readonly questionParent?: (run: string) => { readonly session: string; readonly generation: number } | undefined;
  /**
   * 普通提问能等多久。开跑冻结。**不给就一直等**，直到人答、取消或这一跑结束；只有 App 显式配的有限值才计时。
   * 模型参数不能改这个数。
   */
  readonly inputWaitTtlMs?: number | undefined;
  /** `ask-user` 能问的题型；不给就是原来的纯选择题。见 `config.tool.askUserQuestionTypes`。 */
  readonly allowModelTextLimit?: boolean;
  readonly askUserQuestionTypes?: readonly PendingQuestionType[];
  /** 对象引用题能要的种类；不给就是任意字符串。见 `config.tool.askUserReferenceKinds`。 */
  readonly askUserReferenceKinds?: readonly Readonly<{ kind: string; title: string }>[];
  /** 问卷的上界（`config.tool.questionnaire`）。不给就是 `QUESTIONNAIRE_LIMITS`；和开题那一边同一份。 */
  readonly questionnaireLimits?: QuestionnaireLimits;
  /** 忽略规则。**默认搜索和列举打不中被忽略的路径**——规则不生效等于没做。 */
  readonly ignore: IgnoreRules;
  readonly now: () => Promise<ClockReading>;
  /**
   * 这一轮的模式限制。
   *
   * 不给就是「模式这一层不额外限制」——`createSystemToolRunner` 在一次
   * Run 之外也造得出来，那时根本没有模式可言。
   */
  readonly limits?: ModeLimits;
  /**
   * 这一跑的待办清单。**只在一次 Run 里有**——它不跨 Run，也不进
   * 任何登记表。不给就是这一项不可用，而不是从闭集里消失。
   */
  readonly todo?: TodoList;
  /**
   * 完成证据账。**每一笔真实回执都记一条**——收口时对着它核，而不是
   * 按模型说的话标完成。
   *
   * 不给就是不记：`createSystemToolRunner` 在一次 Run 之外也造得出来，
   * 那时没有「这一次声称做了什么」可核。
   */
  readonly evidence?: EvidenceLedger;
  /**
   * Other roots this run may read, list and search by id, never write. A parent gets its children's workspaces here
   * when it was granted them; the model names one with the `workspace` argument.
   */
  readonly readRoots?: readonly { readonly id: string; readonly rootRef: ExactRef<"authorized-root"> }[];
  /** Persist actual command facts before yielding the tool result. */
  readonly onCommandProgress?: (callId: string, progress: import("../../workspace/core/index.js").WorkspaceCommandProgress) => void;
  readonly onCommandReceipt?: (callId: string, record: import("../../workspace/core/index.js").WorkspaceCommandRecord) => Promise<void>;
  /**
   * 浏览器与桌面控制。**由装配根提供**——`runtime.surfaces` 就是它。
   *
   * 不给就是这三项不可用，而不是从闭集里消失：模型仍看得见
   * `surface-observe`，调用时得到的是一句明确的「这台 Runtime 没接」。
   *
   * `stageText` 单独交进来，是因为「把要打的字落成资源」要用资源库，
   * 而这一层不该认识资源库的全部。
   */
  readonly surfaces?: {
    readonly control: UiControl;
    /** Capture the original target/epoch; composition rechecks before staging text and handing observations to the model. */
    readonly guard?: (ref: ExactRef<"ui-target"> | ExactRef<"observation">) => () => void;
    readonly stageText: (body: string) => Promise<ExactRef<"resource">>;
    /**
     * 一次文字观察的正文。由工具观察统一决定模型内联篇幅。
     *
     * 不给的话观察只回引用——而一个拿不到正文的模型只能对着引用猜那一页上有什么，
     * 这一册的「看一眼再动手」就只剩前半句。截图不走这里：字节进不了文本通道。
     */
    readonly readText?: (ref: ExactRef<"resource">, maxChars: number, assertCurrent?: () => void) => Promise<{ readonly text: string; readonly truncated: boolean }>;
    /** Whether the model of whoever asks takes pictures, and the kept screenshot to show it then. Without both it gets the reference only. */
    readonly showsModel?: (ref: ExactRef<"ui-target">, asking: { readonly session?: string; readonly run?: string }) => boolean;
    readonly readPicture?: (ref: ExactRef<"resource">) => Promise<Uint8Array>;
    /** Only the owner of the published original can offer it as a scoped tool result. */
    readonly storedText?: (text: string, ref: ExactRef<"resource">, check: () => void) => { readonly text: string };
    /** 动作参数的界（`config.tool.surface`）。不给用默认。 */
    readonly limits?: SurfaceToolLimits;
    /** Optional per-run side-channel so surface-list/observe report structured metadata without changing string return values. */
    readonly onResultMeta?: (callId: string, meta: Readonly<{ desktopSurfaceIds?: readonly string[]; observationId?: string }>) => void;
  };
  /**
   * 出图。**由装配根提供**——`runtime.images` 就是它。
   *
   * 模型这条路只说得出「画什么」；**用哪个模型、往哪发、拿哪把钥匙**
   * 是这台 Runtime 的配置，不该让模型点名——让它点，等于把选 provider
   * 和选钥匙的权力交给了提示词。
   *
   * 不给就是这一项不可用，而不是从闭集里消失。
   */
  readonly generateImage?: (input: {
    readonly prompt?: string;
    readonly n?: number;
    readonly size?: `${number}x${number}`;
    readonly aspectRatio?: `${number}:${number}`;
    readonly from?: readonly ExactRef<"resource">[];
    readonly mask?: ExactRef<"resource">;
    readonly signal?: AbortSignal;
  }, callId?: string) => Promise<{
    readonly images: readonly ExactRef<"resource">[];
    readonly revisedPrompt: string | undefined;
  }>;
  /**
   * 派一个子 Agent。**由装配根提供**——它才知道怎么开一条新 Session。
   * 不装就是这一项不可用，而不是从闭集里消失。
   */
  /**
   * 派一个子 Agent。
   *
   * 回的是把手加一份**可能还没有**的结果：丢到后台时结果是 `undefined`
   * ——那时它才刚开始跑，编一个结果出来父亲会照着它往下干。
   */
  readonly dispatchSubagent?: (
    request: SubagentRequest & {
      readonly background?: boolean;
      readonly maxToolCalls?: number;
      readonly maxTurns?: number;
    },
    deferResult?: boolean,
  ) => Promise<{
    readonly handle: SubagentHandle;
    readonly report: SubagentReport | undefined;
    readonly collect?: () => Promise<SubagentReport>;
    /** The child's step on the board, where it has one. */
    readonly step?: { readonly board: string; readonly node: string };
  }>;
  /**
   * 把一次 `tools/call` 真的经传输发出去。
   *
   * 没接就是这台 Runtime 上没有那条连接——**明确不可用**，不假装成功。
   */
  readonly callMcpTool?: (input: {
    readonly connection: string;
    readonly tool: string;
    readonly args: Readonly<Record<string, unknown>>;
    readonly abort?: ToolAbort;
  }) => Promise<string>;
  /** The session this run works in, where one does: what it holds on a task board is "its own". */
  readonly session?: () => ExactRef<"session"> | undefined;
  /**
   * The sessions of this run's lineage — itself, the sessions that dispatched it and the subagents below it. An interface
   * target attached to one of them is this run's to use too. Not given: only this session's own.
   */
  readonly lineage?: () => ReadonlySet<string>;
  /** The Run now executing, where one does: after-write checks record their evidence against it. */
  readonly run?: () => ExactRef<"run"> | undefined;
  /**
   * The session's background commands: this run's, earlier runs', and its lineage's (the sessions above it and the
   * subagents below it). Not given: a command belongs to
   * the run that started it and nothing else knows it, as before.
   */
  readonly background?: {
    /** A background command keeps running after this run ends. */
    readonly outlive: boolean;
    /** May reserve a place until registration. The returned release must be idempotent. */
    admit(): void | (() => void);
    /** Transfer the reservation to the running command synchronously when registering it. */
    started(handle: string, summary: string, release?: () => void): Promise<void>;
    /** A command this session, a session above it, or a subagent below it started. */
    find(handle: string): BackgroundTask | undefined;
    wait(input: { readonly handles: readonly string[]; readonly until: "exit" | "output"; readonly match?: RegExp; readonly cursor?: number; readonly stderrCursor?: number; readonly cursors?: Readonly<Record<string, number>>; readonly stderrCursors?: Readonly<Record<string, number>>; readonly timeoutMs: number; readonly signal?: AbortSignal }): Promise<BackgroundWaitOutcome>;
    stop(handle: string): Promise<boolean>;
  };
  /** A wait on the run's own step, its run over (docs/slices/taskboard-collaboration.md, 等待). Not given: nothing can wait. */
  readonly waits?: {
    /** Application budget for generated labels. Caller-supplied reasons are passed through intact. */
    readonly maxReasonChars?: number;
    /** Only a top-level run bound to a step yields; a subagent, or a run bound to no step, waits inside its run. */
    readonly canPark: boolean;
    /**
     * Registers the step's wait on these (any of them, until it succeeds; a failure is the step's to deal with), unless the
     * group is already decided: then that comes back and the run goes on.
     */
    park(on: readonly WaitCondition[], reason: string): Promise<{ readonly parked: HeldWait } | { readonly already: HeldWait }>;
    /** `board-wait`: the whole arrangement, the deadline as a number of milliseconds from now. */
    arm(arrangement: Required<Pick<WaitArrangement, "on" | "mode" | "until" | "onFailure" | "onEarlyContinue">> & { readonly deadlineInMs?: number }, reason: string):
      Promise<{ readonly parked: HeldWait } | { readonly already: HeldWait }>;
    /** End this run after the current tool batch (`dispatch-subagent` with `yield`, once its wait is registered). */
    yieldTo(child: ExactRef<"subagent">): void;
  };
  /** 等已经派出去的那几个，或者跟其中一个说话。 */
  readonly subagents?: {
    readReport?(ref: string, offset: number, signal?: AbortSignal): Promise<{ readonly text: string; readonly offset: number; readonly total: number; readonly nextOffset: number | null; readonly state: string }>;
    wait(input: {
      readonly refs?: readonly string[];
      readonly signal?: AbortSignal;
      readonly mode: "any" | "all";
      readonly timeoutMs: number;
    }): Promise<{
      readonly settled: readonly {
        readonly handle: SubagentHandle;
        readonly report: SubagentReport;
      }[];
      readonly pending: readonly SubagentHandle[];
      readonly timedOut: boolean;
    }>;
    /** Return after the child accepts the message. An explicit preview budget may shorten it. */
    steer(ref: string, text: string, when: "now" | "next"): void | Promise<void | { readonly truncated: boolean }>;
  };
  /** 跑一个 Skill。同上，由装配根提供。 */
  readonly invokeSkill?: (input: {
    readonly skill: string;
    readonly parameters: Readonly<Record<string, unknown>>;
    readonly mode: SkillInvocationMode;
    /** 谁点的；工具调用缺省是模型自己。 */
    readonly source?: SkillInvocationSource;
    /** 选择器给的原文理由：回执要带得出来（SKL-07）。 */
    readonly selectionReason?: string;
  } & InnerCallScope) => Promise<SkillReceipt & { readonly inlineBody?: string }>;
  readonly onSkillInvoked?: (event: Extract<import("../../model/core/index.js").ModelEvent, { type: "skill-invoked" }>) => void;
  /**
   * 只按元数据找 Skill。
   *
   * 不给就是不提供这一项（工具报不可用），不退回「拿 invoke-skill 兼任搜索」
   * ——那会把正文带进目录。
   */
  readonly findSkills?: (input: {
    readonly query?: string;
    readonly limit?: number;
  }) => Promise<readonly SkillFound[]>;
  /** 按需读一段：正文，或某一份参考/脚本。**只读，按精确版本。** */
  readonly readSkill?: (input: {
    readonly skill: string;
    readonly part?: string;
  }) => Promise<SkillReadResult>;
  /**
   * 换个角色接着跑。交给现在这个角色是空操作：回 `unchanged: true`，不换、不发事件。
   *
   * 由装配根接上：这一层不认识角色登记表，也够不着这一次的天花板
   * ——而接管**不扩权**这件事正是靠那两样判出来的。
   */
  readonly handOff?: (input: {
    readonly character: string;
    readonly signal?: AbortSignal;
    readonly drop: readonly string[];
    readonly why: string | undefined;
  }) => Promise<{ readonly to: string; readonly dropped: readonly string[]; readonly unchanged?: true }>;
  /**
   * 跑一段编排脚本。
   *
   * 由装配根接上：这一层不认识解释器，也不认识那条工具调用链——
   * 脚本里每一次调用**逐个走同一道门**，那条门只有装配根手里有。
   */
  readonly runScript?: (input: {
    readonly script: CodeScript;
  } & InnerCallScope) => Promise<CodeRun>;
  /**
   * 编排入口。**每一个都只调用已有主人**——真正写 Session 的仍是 Session，
   * 真正写投递的仍是投递。这一层不另存一份状态。
   */
  readonly orchestration?: SessionControlSurface;
  /**
   * 任务图。**每一项只调用任务图已有的入口**，不另存一份执行状态。
   *
   * 没接就是这台 Runtime 上没有任务图——那四项报明确不可用，而不是
   * 从闭集里消失。
   */
  readonly board?: TaskBoardSurface;
  /**
   * 抓一页公开网页。**只读、有界、不是通用 HTTP 后门。**
   *
   * 没接就是没有——`fetch-page` 报明确不可用，而不是静默返回空。
   */
  readonly fetchPage?: (
    url: string, timeoutMs?: number, signal?: AbortSignal,
  ) => Promise<{ readonly text: string; readonly truncated: boolean }>;
  /**
   * 读一张图片，**经资源引用**交出去。
   *
   * 返回的是引用，不是字节：磁盘路径和整份 base64 都不该出现在模型
   * 看得到的地方——路径泄露本机布局，base64 会把一张图撑满上下文。
   */
  /**
   * 网页搜索。**和 `runtime.webSearch` 走同一家 adapter**——这一项只是
   * 那个按钮，能力本身在 `source/` 那一册里。
   *
   * 没设默认配置就是这一项不可用：工具仍在闭集里，调用时照实报。
   */
  readonly webSearch?: (input: {
    readonly query: string;
    readonly signal?: AbortSignal;
    readonly limit?: number;
    readonly includeDomains?: readonly string[];
    readonly excludeDomains?: readonly string[];
    readonly freshness?: "day" | "week" | "month" | "year";
  }, callId?: string) => Promise<{
    readonly hits: readonly {
      readonly title: string;
      readonly url: string;
      readonly snippet: string | undefined;
      readonly publishedAt: string | undefined;
    }[];
    readonly answer: string | undefined;
  }>;
  /**
   * 说话和听写。**和 `runtime.speech` 走同一份 adapter。**
   *
   * 两样分开接：只接了听写的构建，`speak` 仍是明确不可用，而不是跟着
   * 听写一起被当成接好了。
   */
  readonly speak?: (input: {
    readonly text: string;
    readonly voice?: string;
    readonly format?: "mp3" | "wav" | "opus" | "aac" | "flac" | "pcm";
    readonly speed?: number;
    readonly signal?: AbortSignal;
  }, callId?: string) => Promise<{
    readonly audio: { readonly id: string };
    readonly byteLength: number;
    readonly mediaType: string | undefined;
  }>;
  readonly transcribe?: (input: {
    readonly audio: ExactRef<"resource">;
    readonly language?: string;
    readonly hint?: string;
    readonly signal?: AbortSignal;
  }, callId?: string) => Promise<{
    readonly text: string;
    readonly ref: { readonly id: string };
    readonly language: string | undefined;
    readonly durationSeconds: number | undefined;
  }>;
  readonly readObservation?: (page: import("../../resource/core/index.js").ObservationPage, nowMs: number) => { readonly text: string };
  /**
   * 取几份**这一轮被延后了的**工具规格。
   *
   * 没接就是这台 Runtime 一个都没延后——那一项照实报不可用，而不是从
   * 闭集里消失。
   */
  readonly findTools?: (query: string, limit?: number) => readonly {
    readonly name: string;
    readonly description: string;
    readonly parameters: Readonly<Record<string, unknown>>;
  }[];
  /** Advance discovery only for an accepted page, including one backed by a resource. */
  readonly onToolsFound?: (names: readonly string[]) => void;
  /**
   * MCP 那一侧的资料和提示模板。**和工具分开**：工具早就进了目录，
   * 这两样一直只有 App 入口。
   *
   * 没接就是这台 Runtime 上没有 MCP——那两项报明确不可用，而不是从
   * 闭集里消失。
   */
  readonly mcpResources?: (connection?: string) => readonly {
    readonly connection: string;
    readonly resources: readonly string[];
    readonly prompts: readonly string[];
  }[];
  readonly readMcpResource?: (input: {
    readonly connection: string;
    readonly uri: string;
    readonly resource?: string;
    readonly offset?: number;
    readonly maxBytes?: number;
  }) => Promise<{
    readonly text?: string;
    readonly ref?: string;
    readonly mimeType: string | undefined;
    readonly dropped: number;
    readonly offset?: number;
    readonly nextOffset?: number;
    readonly totalBytes?: number;
    readonly done?: boolean;
  }>;
  /**
   * 这一轮还剩多少地方。
   *
   * 没接就是这一次不是在一条 Run 里跑——那时没有「这一轮」可言。
   */
  readonly contextRemaining?: () => {
    readonly used: number;
    readonly window: number;
    readonly basis: string;
  };
  /**
   * 让这一跑睡一会儿：落到 Agent 控制面的 `sleep`。没接就是这一次不在一条 Run 里跑。
   */
  readonly sleep?: (ms: number) => Promise<{ readonly untilMs: number; readonly ms: number }>;
  /**
   * 这一跑此刻持着哪块板的哪一步、哪一代。**板工具从这一处取**，每次现取（`board-open` 之后就是新接的那一步）；
   * 没持步骤（只绑了板、没绑，或不在一条 Run 里）就是 `undefined`。是受信上下文，不是模型参数。
   */
  readonly collaboration?: () => RunBinding | undefined;
  /**
   * 这一跑绑的那张板（`startAgentRun({ collaboration })`），整跑不变。持着哪一步看 `collaboration`：绑了板不一定持着步骤。
   * 没绑（或不在一条 Run 里）就是 `undefined`。
   */
  readonly boundBoard?: string;
  /**
   * 这一跑读到了哪些输入（Agent 控制面的读到记录）和它的会话：模型给的输入编号经它换成
   * `{ session: 这一跑的会话, input }`，没读到的抛 `AGENT_INPUT_NOT_READ`。没接就是这一次不在一条 Run 里跑。
   */
  readonly inputsRead?: { readonly session: string; readonly has: (steerId: string) => boolean };
  /** Only after a confirmed write. A missing resolver has no effect on the observation. */
  readonly afterWrite?: Readonly<{
    resolveCheck: import("./after-write-check.js").ResolveCheck;
    /** Deadline for selecting the diagnostic, independent of executing the chosen command. */
    answerWithinMs: number;
    /** 这一跑的取消信号。没有就是这一次不在一条 Run 里。 */
    runSignal(): AbortSignal | undefined;
    /** 检查自带时限的上界（`config.tool.maxTimeoutMs`）。 */
    maxTimeoutMs: number;
    commandTimeoutMs?: number;
  }>;
  /**
   * 读工作区里的一张图。`attach` 是 Host 已暂存并发布的那份图（PNG / JPEG / WebP，不超过单图上限），
   * 随这一次工具结果送到模型；不给就是这台 Host 留不住图，模型只拿到引用，观察里明说。
   */
  readonly readImage?: (path: string, assertActive?: () => void) => Promise<{
    readonly ref: string;
    readonly mediaType: string;
    readonly byteLength: number;
    readonly attach?: ExactRef<"resource">;
  }>;

}

/**
 * 每一族工具共用的几样东西：读口、变更口、字符串参数的核对，以及整份依赖。
 *
 * 都是纯的小闭包，只读 `input`，不持有状态；各族自己的状态活在各族里。
 */
export interface ToolContext {
  readonly input: SystemToolInput;
  readonly ownReader: () => WorkspaceReader;
  readonly mutatorOf: () => WorkspaceMutator;
  readonly readerFor: (args: Record<string, unknown>) => WorkspaceReader;
  readonly text: (value: unknown, field: string) => string;
  readonly exactCharacter: (value: string) => ExactRef<"character">;
  readonly exactRef: <K extends string>(kind: K, value: string) => ExactRef<K>;
  /**
   * 模型给的输入编号（`forInputs`、`inputs`、`about`）换成引用。形状不对（不是字符串数组、元素为空）→ 参数无效；
   * 编号必须是这一跑读到的；不在跑里的执行器没有读到记录，带非空编号一律拒。空 / 不给就是没有。
   */
  readonly inputPointers: (value: unknown, field: string) => readonly InputPointer[];
}

/** 一次工具调用的入参，就是 `ToolRunner` 收的那一份。 */
export type ToolCall = Parameters<ToolRunner>[0];

/**
 * 外层那一次调用（`run-script` / `invoke-skill`）交给里面每一步的两样：**外层停了（超时、Run 取消）里面就停**，
 * 以及里面一步等人时把外层的期限也停住——人想多久不该算进脚本的运行时间。
 */
export interface InnerCallScope {
  /** Correlation only; never use it as a nested request's replay key. */
  readonly parentCallId?: string;
  readonly usedSource?: (name: ObservationSource) => void;
  /** A step dispatched something with no known end: the whole call says so (`unknownOutcome`). */
  readonly leftUnknown?: () => void;
  readonly signal?: AbortSignal;
  readonly waitForInput?: <T>(work: Promise<T>) => Promise<T>;
}


export function createToolContext(input: SystemToolInput): ToolContext {
  // 忽略规则跟着这一次的装配走——**读也要拦**，不只是列表过滤。
  const noRoot = () => createPrologueError("TOOL_UNAVAILABLE", "This run has no authorized workspace; file and command tools are not available here.");
  const readerOptions = { observe: false, limits: input.readLimits };
  const rootReader = input.rootRef === undefined ? undefined : input.workspace.reader(input.rootRef, input.ignore, readerOptions);
  const ownReader = (): WorkspaceReader => {
    if (rootReader === undefined) throw noRoot();
    return rootReader;
  };
  const mutatorOf = (): WorkspaceMutator => {
    if (input.mutator === undefined) throw noRoot();
    return input.mutator;
  };
  const readRoots = new Map((input.readRoots ?? []).map((one) => [one.id, input.workspace.reader(one.rootRef, input.ignore, readerOptions)]));
  /** The reader a read-only tool call names: this run's own root, or one of the roots it may read. */
  const readerFor = (args: Record<string, unknown>): WorkspaceReader => {
    if (args.workspace === undefined) return ownReader();
    const named = typeof args.workspace === "string" ? readRoots.get(args.workspace) : undefined;
    if (named === undefined) {
      throw createPrologueError(
        "TOOL_ARGUMENTS_INVALID",
        readRoots.size < 1
          ? "This run reads only its own workspace; leave out \"workspace\"."
          : `"workspace" must be one of ${[...readRoots.keys()].map((id) => `"${id}"`).join(", ")}, or left out for this run's own workspace.`,
      );
    }
    return named;
  };

  const text = (value: unknown, field: string): string => {
    if (typeof value !== "string" || value.length < 1) {
      throw createPrologueError("TOOL_ARGUMENTS_INVALID", `"${field}" is required.`);
    }
    return value;
  };

  /**
   * 点名的那个角色。**格式的主人是 character 模块**，这里只负责说
   * 「模型这次给的这串字不合格」。
   */
  const exactCharacter = (value: string): ExactRef<"character"> => {
    const ref = parseCharacterRef(value);
    if (ref === undefined) {
      throw createPrologueError(
        "TOOL_ARGUMENTS_INVALID",
        "A character must be named by its id.",
      );
    }
    return ref;
  };

  /**
   * 模型给的那个 id。**只负责说「这串字不合格」**，不负责它指的东西
   * 还在不在——那是各自主人的事。
   */
  const exactRef = <K extends string>(kind: K, value: string): ExactRef<K> => {
    try {
      return mintRef(kind, value);
    } catch {
      throw createPrologueError("TOOL_ARGUMENTS_INVALID", `"${value}" is not a well-formed ${kind} id.`);
    }
  };

  const inputPointers = (value: unknown, field: string): readonly InputPointer[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.some((one) => typeof one !== "string" || one.length < 1)) {
      throw createPrologueError("TOOL_ARGUMENTS_INVALID", `"${field}" is a list of input ids (non-empty strings).`);
    }
    if (value.length < 1) return [];
    const read = input.inputsRead;
    if (read === undefined) {
      throw createPrologueError("AGENT_INPUT_NOT_READ", `"${field}" names inputs of a run, and this tool runs outside any run; leave it out.`);
    }
    const unread = (value as readonly string[]).find((id) => !read.has(id));
    if (unread !== undefined) {
      throw createPrologueError("AGENT_INPUT_NOT_READ", `Input ${unread} is not an input of this run that you have read.`);
    }
    return Object.freeze((value as readonly string[]).map((id) => Object.freeze({ session: read.session, input: id })));
  };

  return { input, ownReader, mutatorOf, readerFor, text, exactCharacter, exactRef, inputPointers };
}

/**
 * 把工具到点的通知（`abort`）和这一次调用的取消信号（`signal`）并成一个 `AbortSignal`。
 * 用完要 `dispose()`，把两头的监听摘掉。
 */
/** 调一个编排口（脚本 / 技能），把外层这一次调用的停止和期限交给里面每一步（`InnerCallScope`），结束就撤掉。 */
export async function withInnerScope<I, O>(
  { abort, signal, waitForInput, callId }: Pick<ToolCall, "abort" | "signal" | "waitForInput" | "callId">,
  port: (request: I & InnerCallScope) => Promise<O>,
  request: I & Pick<InnerCallScope, "usedSource" | "leftUnknown">,
): Promise<O> {
  const scoped = mergeAbort(abort, signal);
  try {
    return await port({
      ...request,
      ...(callId && { parentCallId: callId }),
      ...(scoped.signal === undefined ? {} : { signal: scoped.signal }),
      ...(waitForInput === undefined ? {} : { waitForInput }),
    });
  } finally {
    scoped.dispose();
  }
}

/**
 * 工具里自带时限的那几样（`run-command` 交给 Host 的命令时限、`await-commands` / `await-subagents` 在工具里等的时限）
 * 给这次调用自己的期限留出的余量：它们先到点，交回的是一个已知的结局（命令 `timed-out` 的回执、「还在跑」），而不是让
 * 调用的期限先掐、变成一次工具超时。期限很短时最多留它的十分之一。
 */
export const CALL_DEADLINE_MARGIN_MS = 1_000;

/** 这次调用里自带的时限最多能给多久：调用自己的期限减去余量。 */
export function withinCallDeadline(call: Pick<ToolCall, "registration">): number {
  const callMs = call.registration.timeoutMs;
  return Math.max(0, callMs - Math.min(CALL_DEADLINE_MARGIN_MS, Math.floor(callMs / 10)));
}

/**
 * 这一次等待最多等多久：要的那么久，但**不超过 `withinCallDeadline`**。到了这个数就是一次普通的「还在跑」，
 * 再调一次接着等。`capped` 说的是这一次是不是被期限截短了。
 */
export function boundedWait(askedMs: number, call: Pick<ToolCall, "registration">): { readonly waitMs: number; readonly capped: boolean } {
  const ceiling = withinCallDeadline(call);
  return askedMs > ceiling ? { waitMs: ceiling, capped: true } : { waitMs: askedMs, capped: false };
}

export function mergeAbort(
  abort: ToolAbort | undefined,
  signal: AbortSignal | undefined,
): { readonly signal: AbortSignal | undefined; dispose(): void } {
  if (abort === undefined && signal === undefined) {
    return { signal: undefined, dispose() {} };
  }
  const controller = new AbortController();
  const stopAbort = abort?.subscribe(() => {
    if (!controller.signal.aborted) {
      controller.abort(toolTimeoutReason(abort) ?? signal?.reason);
    }
  });
  const onSignal = (): void => {
    if (!controller.signal.aborted) {
      controller.abort(signal?.reason);
    }
  };
  if (signal !== undefined) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener("abort", onSignal);
    }
  }
  return {
    signal: controller.signal,
    dispose() {
      stopAbort?.();
      signal?.removeEventListener("abort", onSignal);
    },
  };
}
