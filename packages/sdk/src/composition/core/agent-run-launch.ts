/**
 * **一次 Agent 运行的事实与可变格子。**
 *
 * 只有类型。`startAgentRun` 的各段（见 `start-agent-run.ts`）靠它交接，不靠闭包捕获。
 */

import type { AgentLoopInput, AgentControl, AgentOpeningMessage, AgentStartInput, FrozenStart, TodoList } from "../../agent/core/index.js";
import type { Character, FrozenCharacter } from "../../character/core/index.js";
import type {
  ContextCompactor,
  ContextPack,
  TokenCounter,
  IgnoreRules,
} from "../../context/core/index.js";
import type { EffectChain, PolicyRule, PolicySnapshot } from "../../effect-policy/core/index.js";
import type { ExactRef } from "../../kernel/core/index.js";
import type {
  ModelEvent,
  ModelMessage,
  ModelParams,
  ModelProtocol,
  ModelTarget,
  PromptCacheMode,
  ResourceBinding,
  StartRunInput,
} from "../../model/core/index.js";
import type { CheckEvidence, EvidenceLedger } from "../../observability/core/index.js";
import type { QueuedInput, Run, Session, SessionOpeningReader, SessionOpeningOmission } from "../../session/core/index.js";
import type { SkillRegistry } from "../../skill/core/index.js";
import type {
  DeferredSplit,
  DynamicTool,
  SystemToolAvailability,
  ToolInvoker,
  ToolRegistration,
  ToolRunner,
} from "../../tool/core/index.js";
import type { WorkspaceMutator } from "../../workspace/core/index.js";
import type { AgentCollaboration } from "../../orchestration/core/index.js";
import type { AgentContextOptions } from "../../agent/core/index.js";
import type { CollaborationCell } from "../../orchestration/core/index.js";
import type { AgentRunQueued } from "../../agent/core/index.js";
import type { AgentRunGrants } from "../../agent/core/index.js";
import type { ResolvedConfig } from "./config.js";
import type { SessionPackBinding } from "../../scenario-pack/core/index.js";
import type { FrozenSubagentWorkspaces, SubagentRunOptions } from "../../agent/core/index.js";
import type { SubagentWriteback } from "../../orchestration/core/index.js";
import type { subagentDispatcher } from "./surfaces.js";
import type { Runtime } from "./runtime.js";
import type { MemoryChoice, RunMemoryBinding, RunMemoryContext } from "../../agent/core/index.js";
export type { MemoryChoice };

/** 告诉模型的工具名单：名字、说明、参数形状。 */
type ToolSpecs = readonly { name: string; description: string; parameters: Readonly<Record<string, unknown>> }[];

/**
 * 一次 Agent 运行**这一次的**事实：每一段读它、往里放自己算出来的东西，编排最后拿它收尾。
 *
 * 它不是容器，也不是服务定位器：**成员是固定的、有类型的**，谁往里放什么写在各段的返回类型里
 * （`Pick<AgentLaunch, …>`），谁读什么写在各段开头的解构里。原来这些都是 `startAgentRun` 里的局部
 * `const`，被一千多行闭包捕获着；拆开之后，捕获变成了显式的读取。
 *
 * 约定：
 *  · 放进去就**不再变**——会变的七样在 `RunCells` 里；
 *  · `startInput` 在第一段之前就在；`run`、`packed` 晚一点才有，所以通过带就绪检查的延迟读口在闭包里访问，早读明确失败。
 */
export interface AgentLaunch {
  readonly startInput: Parameters<Runtime["startAgentRun"]>[0];

  // ── 准入
  readonly rootRef: ExactRef<"authorized-root"> | undefined;
  readonly session: Session;
  readonly profile: Character | undefined;
  readonly start: StartRunInput;
  readonly agent: AgentStartInput;
  readonly runTool: ToolRunner | undefined;
  readonly beforeCompaction: AgentLaunch["startInput"]["beforeCompaction"];
  readonly runCompactor: ContextCompactor | undefined;
  readonly input_context: AgentContextOptions | undefined;
  readonly history: "session" | undefined;
  readonly readOpening: SessionOpeningReader | undefined;
  /** App 说的带不带会话排队里的输入。不给按会话设置。 */
  readonly queuedChoice: AgentRunQueued | undefined;
  readonly subagentOptions: SubagentRunOptions | undefined;
  /** 这一跑绑的任务图节点（App 给的，已冻）。没绑就是 `undefined`。 */
  readonly collaboration: AgentCollaboration | undefined;
  readonly grants: AgentRunGrants | undefined;
  readonly installed: SessionPackBinding | undefined;
  readonly sessionTools: readonly DynamicTool[];
  readonly dynamicTools: readonly DynamicTool[];
  /** 这一跑看到的系统工具闭集：没有根时工作区文件 / 命令那几样标不可用（`applyRootReadiness`），其余同 Runtime。 */
  readonly runSystemTools: readonly SystemToolAvailability[];

  // ── 冻配方
  readonly config: ResolvedConfig;
  readonly heldCompactor: ContextCompactor | undefined;
  readonly compactAboveTokens: number;
  readonly windowTokens: number;
  readonly continueWhenCompactionFails: boolean;
  /** 这一跑够得着的全部工具名（系统 + 插件 / 包 / MCP + 动态），技能目录与授权核对共用这一份。 */
  readonly available: readonly string[];
  readonly packRules: readonly PolicyRule[];
  readonly skillSnapshot: SkillRegistry;
  readonly frozenWorkspaces: FrozenSubagentWorkspaces | undefined;
  readonly resolved: FrozenStart;

  // ── 幂等提交
  readonly checkpoint: import("../../session/core/index.js").SessionCheckpoint | undefined;
  readonly omittedOpenings: readonly SessionOpeningOmission[];
  /** 从会话排队里带进这一跑的那几条（开场即在上下文里）。 */
  readonly carried: readonly QueuedInput[];
  /** 这条会话已知的键：控制面的键表从它起头。 */
  readonly knownKeys: ReadonlyMap<string, { readonly inputId: string; readonly fingerprint: string }>;
  readonly textMounted: readonly {
    readonly text: string;
    readonly origin: string;
    readonly required: true;
  }[];
  readonly frozen: FrozenStart;

  // ── 工具面
  readonly lineageDepth: number;
  readonly scoped: {
    readonly effects: EffectChain;
    readonly revoke: () => void;
  } | undefined;
  readonly runEffects: EffectChain;
  readonly mutator: WorkspaceMutator | undefined;
  readonly visibleCatalog: () => readonly ToolRegistration[];
  readonly ceilingTools: string[];
  readonly splitSpecs: (actor?: FrozenCharacter) => {
    readonly all: ToolSpecs;
    readonly split: DeferredSplit;
  };
  readonly dispatchTool: AgentLoopInput["recipe"]["dispatchTool"];
  readonly toolSpecs: (references?: () => ReadonlySet<string>) => ToolSpecs;
  /** 这一轮只列了名字的延后工具：请求不带它们的形状，模型照名字调用照收。 */
  readonly listedToolNames: () => readonly string[];

  // ── 上下文与策略快照
  readonly promptMessages: readonly ModelMessage[];
  readonly packFor: (who: FrozenCharacter) => Promise<{
    readonly pack: ContextPack;
    readonly ignore: IgnoreRules;
  }>;
  readonly assembledContext: {
    readonly pack: ContextPack;
    readonly ignore: IgnoreRules;
  };
  readonly runMemory: RunMemoryBinding | undefined;
  readonly memoryUsed: readonly MemoryChoice[];
  readonly assertMounted: (() => void) | undefined;
  readonly memoryContext: RunMemoryContext;
  readonly tokenCounter: TokenCounter;
  readonly splitPack: (one: ContextPack) => {
    readonly recipe: readonly ModelMessage[];
    readonly opening: readonly AgentOpeningMessage[];
  };
  /** 这一跑的开场：打好的包加上真正带进来的排队输入（Session 开跑时才定，见 `RunCells.carryDropped`）。 */
  readonly openingWith: (carried: readonly QueuedInput[]) => readonly AgentOpeningMessage[];
  readonly policySnapshot: PolicySnapshot;

  // ── 协作者
  readonly control: AgentControl;
  readonly takeTurnChecks: () => readonly CheckEvidence[];
  readonly evidence: EvidenceLedger;
  readonly todo: TodoList;
  /** 前几跑的开场说过、留在会话里的，和这一跑又说了哪几样。 */
  readonly told: import("../../agent/core/index.js").OpeningsTold;
  /** The rounds this Run goes on from as they were recorded, and the one it is. */
  readonly recorded: (running: Parameters<typeof import("../../session/core/index.js").recordedConversation>[0][number]) => Promise<import("../../context/core/index.js").RecordedConversation>;
  /** The App packs the opening itself (`context-pack`). */
  readonly ownPack: boolean;
  readonly openingTold: readonly import("../../model/core/index.js").OpeningTold[];
  readonly thinking: import("../../agent/core/index.js").ThinkingCarry;
  readonly mayShow: (nowMs: number) => import("../../agent/core/index.js").MayShow;
  readonly canReadObservation: (id: string, nowMs: number, use?: "history" | "projection") => boolean;
  readonly readObservation: (page: import("../../resource/core/index.js").ObservationPage, nowMs: number) => { readonly text: string };
  readonly invoker: ToolInvoker;
  readonly remindedSkills: Set<string>;
  readonly remindedSubagents: Set<string>;
  readonly writeback: SubagentWriteback;
  readonly parentIntent: {
    isCancelled: () => boolean;
    onCancel: (_listener: () => void) => (() => void);
  };
  readonly dispatchChild: () => ReturnType<typeof subagentDispatcher>;

  // ── 工具执行
  readonly runSignal: {
    current: AbortSignal | undefined;
  };
  readonly executor: ToolRunner;
  /** App 的检查：一次回复的工具都跑完之后跑。没给 `resolveBatchChecks` 就没有。 */
  readonly checkBatch?: NonNullable<Parameters<import("../../agent/core/index.js").AgentLoop>[0]["guards"]["checkBatch"]>;
  readonly packed: {
    params: ModelParams;
    messages: readonly ModelMessage[];
    rootRef?: ExactRef<"authorized-root">;
    protocol: ModelProtocol;
    endpoint: string;
    model: string;
    credentialRef?: ExactRef<"credential">;
    fallback?: readonly ModelTarget[];
    timeoutMs?: number;
    idleTimeoutMs?: number;
    attachments?: readonly ResourceBinding[];
    promptCache?: PromptCacheMode;
  };

  // ── 开跑
  readonly run: Run;
}

/**
 * 一次 Run 运行期间会变的十一格。读写都走它，不再是局部变量。
 *
 *  · `currentRunId`：驱动器一开跑就填；工具在循环里跑，所以写盘那一刻必然已填；
 *  · `character`：这一次由哪个角色干活，同 Run 接管换的就是它；
 *  · `currentPrompt`：循环每一轮现取的那份配方（接管后重打一包放到这里，内置循环另按 Static `system` 算缓存前缀）；
 *  · `requestRunCancel` / `flushRunProgress` / `emitToRun`：Run 一开跑才有的出口；
 *  · `foundTools`：`find-tools` 交出过形状的延后工具，之后的请求声明它们；
 *  · `collaboration`：开了尝试之后的绑定位置（见 `agent-run-collaboration.ts`），没绑的跑一直是 `undefined`。
 */
export interface RunCells {
  startInnerTool?: (now: import("../../kernel/core/index.js").ClockReading) => void;
  toolUsage?: (toolCallId?: string) => import("../../model/core/index.js").UsageAttribution;
  readonly assertCurrent?: () => void;
  handoffMaterials?: readonly AgentOpeningMessage[];
  historyDrop?: readonly import("../../agent/core/index.js").HistoryFilterKind[];
  appliedSteers: number;
  currentRunId: string | undefined;
  character: FrozenCharacter;
  currentPrompt: { messages: readonly ModelMessage[]; fingerprint: string };
  backgroundChildren?: Set<string>;
  preserveChildren?: ReadonlySet<string>;
  requestRunCancel: () => Promise<void>;
  flushRunProgress: ((through?: "current") => Promise<void>) | undefined;
  emitToRun: ((event: ModelEvent) => void) | undefined;
  /**
   * `find-tools` 交出过形状的延后工具：这一跑之后的请求带上它们的 schema。开跑时从接着的那段历史里的
   * `tools-found` 接上，所以重启、回放之后还是同一份。
   */
  foundTools: Set<string>;
  /** Per-run side-channel for structured tool-result metadata (e.g. surface-list/observe), cleared on read. */
  resultMeta?: Map<string, Readonly<{ desktopSurfaceIds?: readonly string[]; observationId?: string }>>;
  /** 开了尝试之后才有：这一跑绑定的位置和那次尝试。板工具从这里取，不从模型参数读。 */
  recordReceipt?: (receipt: import("../../orchestration/core/index.js").NodeAttemptReceipt) => Promise<void>;
  collaboration: CollaborationCell | undefined;
  /**
   * 点名要带、Session 开跑那一刻却没带走的排队输入（期间被撤回或被别的一跑带走）。Session 在驱动器开跑前交回；
   * 这几条不进发给模型的开场，也不算「已放进上下文 / 已读到」。
   */
  readonly carryDropped: Set<string>;
}
