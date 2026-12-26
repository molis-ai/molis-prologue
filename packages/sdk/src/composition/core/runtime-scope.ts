import type { ToolObservationScope } from "../../tool/core/index.js";
/**
 * **装配环境的类型。**
 *
 * `createRuntime` 原来是一个 4600 行的函数，几十个局部变量被闭包彼此捕获着。拆成并列文件里的
 * 具名装配相以后，那些局部变量就收在这里：一个成员固定、有类型的环境，各相通过返回值按顺序构造，入参只接已经装配的字段。
 */

import type { EffectTreePause } from "./effect-tree-pause.js";
import type { RunMemoryBinding } from "../../agent/core/index.js";
import type { CreateRuntimeInput, Runtime, RuntimeState, ShutdownReceipt } from "./runtime.js";
import type { ContinuationDriver } from "../../orchestration/core/index.js";
import type { ParkedRuns } from "../../orchestration/core/index.js";
import type { SystemToolInput, TaskBoardSurface } from "../../agent/core/index.js";
import type { createModelResponses } from "../../model/core/index.js";
import type { TypeSafeAdapter, TypeSafeSurface } from "../../model/core/index.js";
import type { createImageSurface } from "../../model/core/index.js";
import type { createWebSearchSurface } from "../../source/core/index.js";
import type { createSpeechSurface } from "../../model/core/index.js";
import type { UiControl } from "../../ui-control/core/index.js";
import type { ManagedArtifacts } from "../../artifact/core/index.js";
import type { CharacterRegistry } from "../../character/core/index.js";
import type { DeliveryBox, Notifier } from "../../delivery/core/index.js";
import type { MemoryStore, MemoryCallerContext, CandidateBox } from "../../memory/core/index.js";
import type {
  BoardAssignee,
  BoardLimits,
  RunBinding,
  StoredSubagent,
  RunBoard,
  RunQueue,
  BackgroundRegistry,
  WaitRegistry,
  SubagentRegistry,
  SubagentPosts,
} from "../../orchestration/core/index.js";
import type { SourceRegistry, SelectWebSearchAdapter } from "../../source/core/index.js";
import type { IgnoreRules, ContextCompactor } from "../../context/core/index.js";
import type { SkillRegistry } from "../../skill/core/index.js";
import type {
  McpRegistry,
  McpLiveSession,
  McpConnection,
  McpResourcePort,
  McpLifecycle,
} from "../../mcp/core/index.js";
import type { HookBus } from "../../hooks/core/index.js";
import type { SessionPackBinding, freezeSessionPackBinding } from "../../scenario-pack/core/index.js";
import type { AuditEntry, AuditExporter } from "../../observability/core/index.js";
import type { ExactRef, RuntimeIdentity, ClockReading, RandomSource } from "../../kernel/core/index.js";
import type {
  AssembledModules,
  AssemblyReceipt,
  RuntimeDefaults,
  CapabilityReport,
  ScopedStorage,
  RegistryStore,
} from "../../runtime/core/index.js";
import type { ResolvedConfig } from "./config.js";
import type { HostHandshakeReceipt } from "../../host/core/index.js";
import type {
  Run,
  createSession,
  createSessionLifecycle,
  RewindWorkspacePort,
  Session,
  LedgerSlice,
} from "../../session/core/index.js";
import type { CollectionRegistry } from "../../app-data/core/index.js";
import type { FunctionRegistry, FunctionEngine } from "../../function/core/index.js";
import type {
  SelectAdapter,
  ModelCatalog,
  ResourceBinding,
  SelectImageAdapter,
  SelectSpeechAdapter,
  SelectTranscriptAdapter,
  UsageLedger,
} from "../../model/core/index.js";
import type { ResourceStore, DocumentParser, BoundAttachments } from "../../resource/core/index.js";
import type { WorkspaceOwner, WorkspaceMutator, SecretScanner } from "../../workspace/core/index.js";
import type { Guardrail } from "../../agent/core/index.js";
import type {
  DynamicTool,
  ToolCatalog,
  SystemToolAvailability,
  ToolRegistration,
  ToolRunner,
  ToolAbort,
  ToolInvoker,
} from "../../tool/core/index.js";
import type {
  Posture,
  ApprovalStance,
  PolicyRule,
  PolicySnapshot,
  PolicySnapshotStore,
  Effect,
  EffectChain,
  createStoredPolicy,
  EffectOrigin,
  EffectScopeAuthority,
} from "../../effect-policy/core/index.js";
import type { RunPermissions } from "./runtime-permissions.js";
import type { ChildStartBarrier, SessionCreatorLinks, SessionTreeEdgeSource } from "../../orchestration/core/index.js";

/**
 * `sharedSystemToolDeps` 要的那一次 Run 的上下文。
 */
export interface SharedToolScope {
  readonly toolUsage?: (callId?: string) => import("../../model/core/index.js").UsageAttribution | undefined;
  readonly onResultMeta?: (callId: string, meta: Readonly<{ desktopSurfaceIds?: readonly string[]; observationId?: string }>) => void;
  /** Absent for a run without a root: its file and command tools then fail as unavailable. */
  readonly rootRef?: ExactRef<"authorized-root"> | undefined;
  readonly ignore: IgnoreRules;
  /**
   * 报进展时**这一跑是谁**。不给就是没有人——那时它报不了任何写着
   * 名字的节点，只报得了还没定负责人的那些。
   */
  readonly by?: () => ExactRef<"character"> | undefined;
  /** The run's own session: tasks assigned to it are this run's to report on. Not given outside a run. */
  readonly session?: () => ExactRef<"session"> | undefined;
  /** How other sessions read on the board from this run. */
  readonly name?: (assignee: BoardAssignee) => string | undefined;
  /**
   * 这一跑此刻持着哪块板的哪一步、哪一代（受信上下文，不是模型参数）。**每次现取**。没持步骤就没有：
   * 板上的改动不带位置，也不查代次。
   */
  readonly collaboration?: () => RunBinding | undefined;
  /** `board-open` for this run (`takeUpStep`). Not given outside a run. */
  readonly openStep?: TaskBoardSurface["open"];
  /** A subagent's run: the step it was given. Its board writes stay under it. Not given for a top-level run. */
  readonly reach?: { readonly board: string; readonly node: string; readonly assertCurrent?: () => void };
  /** The board this run is bound to, holding a step or not. Not given for a run bound to none. */
  readonly bound?: string;
  /** Whether a session the model names (a step's owner, say) exists in this Runtime. Not given: a named session is refused. */
  readonly sessionPresent?: (session: string) => Promise<boolean>;
  /** 板的上界。**不给就用 Runtime 那份**；这条会话装的包配得动它。 */
  readonly boardLimits?: BoardLimits;
  /** 界面动作参数的界。**不给就用 Runtime 那份**；这条会话装的包配得动它。 */
  readonly imageLimits?: ResolvedConfig["model"]["images"];
  readonly uiLimits?: ResolvedConfig["ui-control"];
  readonly surfaceLimits?: ResolvedConfig["tool"]["surface"];
  /** Omitted keeps the Runtime scope; explicit lists freeze the Agent selection. */
  readonly mcpConnections?: readonly string[] | undefined;
  readonly observation?: ResolvedConfig["tool"]["observation"];
  readonly maxImageBytes?: number;
  readonly intakeLimits: ResolvedConfig["resource"]["intake"];
}

/** 系统工具执行器**共有的**那几样依赖：公开入口和 Agent 循环各建一份的话，必接的东西就只接上了一边。 */
export type SharedToolDeps = Pick<
  SystemToolInput,
  "workspace"
  | "noteRead"
  | "rootRef"
  | "mcpResources"
  | "readMcpResource"
  | "board"
  | "mutator"
  | "pendings"
  | "questionParent"
  | "questionnaireLimits"
  | "generateImage"
  | "webSearch"
  | "speak"
  | "transcribe"
  | "surfaces"
  | "ignore"
  | "now"
  | "fetchPage"
  | "readImage"
>;

/** 权限快照这台 Runtime 的那一本：落盘那一份之外，临时会话的快照只 `hold` 在本进程（OM-C14）。 */
export interface RuntimePolicySnapshots extends PolicySnapshotStore {
  hold(snapshot: PolicySnapshot): void;
}

/**
 * 装配的**环境**：每一相读它、往里放自己造出来的东西，`createRuntime` 最后把它交给句柄。
 *
 * 它不是容器，也不是服务定位器：**成员是固定的、有类型的**，谁往里放什么写在各相的返回类型里
 * （`Pick<RuntimeScope, …>`），谁读什么写在各相开头的解构里。原来这些都是 `createRuntime` 里的局部
 * `const`，被几千行闭包捕获着；拆开之后，捕获变成了显式的读取。
 *
 * 约定：
 *  · 装配完就**不再变**——除了 `cells` 里那三样（它们本来就是 `let`）；
 *  · `input` 在第一相之前就在，`runtime`（句柄自己）在**最后**才放进来，所以只有调用时才读的闭包能用它。
 */
export interface RuntimeScope {
  readonly input: CreateRuntimeInput;
  /** 句柄自己，最后一步才放进来。只在调用时才读它的闭包可以用；装配期间读到的是 `undefined`。 */
  readonly runtime: Runtime;

  // ── assembleOpening
  readonly assembled: AssembledModules;
  readonly posture: Posture;
  readonly approval: ApprovalStance;
  readonly runtimeConfig: ResolvedConfig;
  readonly rules: readonly PolicyRule[];
  readonly patterns: import("../../kernel/core/index.js").PatternExecutor;
  readonly secretScanner: SecretScanner;
  readonly receipt: HostHandshakeReceipt;
  readonly guardrails: readonly Guardrail[];
  readonly assembly: AssemblyReceipt;
  readonly defaults: RuntimeDefaults;
  readonly identity: RuntimeIdentity;
  readonly cells: {
    state: RuntimeState;
    lastClock: ClockReading;
    nextId: number;
    stopping?: boolean;
    shutdownPromise?: Promise<ShutdownReceipt> | undefined;
  };
  readonly report: CapabilityReport;

  // ── assembleStorage
  readonly ledgerFailures: AuditEntry[];
  readonly store: ScopedStorage;
  readonly random: RandomSource;
  readonly live: Set<Run>;
  readonly observations: import("../../resource/core/index.js").ObservationAccess;
  readonly prepareCapacity: (upcoming: number) => Promise<void> | undefined;
  readonly resources: ResourceStore;
  readonly compactorImpl: ContextCompactor | undefined;
  readonly documentParsers: readonly DocumentParser[];
  readonly policySnapshots: RuntimePolicySnapshots;
  /** 效果链派出前最后一道「现在不许派」：会话树停写在 `assembleSubagents` 里接上。 */
  readonly dispatchHold: { current: ((effect: Effect) => string | undefined) | undefined };
  readonly ownerDeliveryEffects: Set<string>;
  readonly runTeardowns: Set<Promise<void>>;
  readonly effectScopes: WeakMap<object, EffectScopeAuthority>;
  readonly effects: EffectChain;
  readonly compareUnknown: ReturnType<typeof createStoredPolicy>["compareUnknown"];
  /** App 权限口的接线：每一跑的身份登记。没挂口就没有。 */
  readonly runPermissions: RunPermissions | undefined;
  readonly workspace: WorkspaceOwner;

  // ── assembleCatalogs
  readonly tools: ToolCatalog;
  readonly systemTools: readonly SystemToolAvailability[];
  readonly selectAdapter: SelectAdapter;
  readonly speaks: ReadonlySet<string>;
  readonly typeSafeAdapter: (protocol: string) => TypeSafeAdapter;
  readonly imageAdapters: SelectImageAdapter;
  readonly speechAdapters: SelectSpeechAdapter;
  readonly transcriptAdapters: SelectTranscriptAdapter;
  readonly webSearchAdapters: SelectWebSearchAdapter;
  readonly runtimeToolRunner: ToolRunner | undefined;
  readonly sessionPacks: Map<string, SessionPackBinding>;
  /** 在飞新建会话与活跃 Run 冻结的包绑定：保护其执行器与角色不被并发释放/换绑提前抹除。 */
  readonly pinnedPackBindings: Set<SessionPackBinding>;
  /** 当前所有活跃的包绑定（已登记会话 ∪ 在飞新建 / 在跑冻结 Run）。 */
  readonly activePackBindings: () => readonly SessionPackBinding[];
  readonly sessionDynamicTools: Map<string, readonly DynamicTool[]>;
  readonly models: ModelCatalog;
  readonly bindAttachmentsHere: (bindings: readonly ResourceBinding[], nowMs: number) => BoundAttachments;

  // ── assembleAudit
  readonly exporter: AuditExporter | undefined;
  readonly exportAudit: (entry: AuditEntry) => void;
  readonly flushExports: () => Promise<void>;
  readonly recordAudit: (entry: AuditEntry) => void;
  readonly usage: UsageLedger;

  // ── assembleHooksAndMcp
  readonly hooks: HookBus;
  readonly skills: SkillRegistry;
  readonly mcpLifecycle: McpLifecycle;
  readonly mcpShutdown: AbortController;
  readonly mcp: McpRegistry;
  readonly fireObserved: (event: "prompt-submit" | "compaction-before" | "compaction-after" | "subagent-start" | "subagent-end" | "session-stop", payload: unknown, origin?: EffectOrigin) => Promise<{
    blocked: boolean;
    why: string | undefined;
    rewritten: unknown;
  }>;
  readonly liveMcp: (connectionId: string) => McpLiveSession;
  readonly registeredMcp: (ref: ExactRef<"mcp-connection">) => McpConnection;
  readonly markMcpDead: (connectionId: string) => void;
  readonly mcpResourcePort: (session: McpLiveSession) => McpResourcePort;
  readonly callMcpTool: (input: {
      readonly connection: string;
      readonly tool: string;
      readonly args: Readonly<Record<string, unknown>>;
      readonly abort?: ToolAbort;
      readonly signal?: AbortSignal;
  }) => Promise<string>;

  // ── assembleSubagents
  readonly subagentConcurrent: {
    running: number;
  };
  readonly subagentLineage: Map<string, number>;
  /** A dispatched child Session → its parent Session, from the fork on (before the registry holds the child's row). */
  readonly subagentParents: Map<string, string>;
  readonly subagentStore: RegistryStore<StoredSubagent>;
  /**
   * 重启读回时子任务登记表里单独读不出的那几行（盘上编号 → 读得出的行编号）。还有的时候：会话树按「说不清挂在哪儿」
   * 收紧（每一笔未知写算进每一棵树），没有派出谱系、也不是模型建的会话按有父级沙箱天花板跑。App 经
   * `runtime.subagents.clearUnreadable` 清掉。
   */
  readonly subagentRowsUnreadable: Map<string, { id: string | undefined; at: number | "damaged" }>;
  /** 这条会话的派出谱系说不清（有读不出的子任务行，它又没有已知的父边）：开跑时按孩子挂沙箱天花板。 */
  readonly lineageUnknown: (sessionId: string) => boolean;
  readonly childStartBarrier: ChildStartBarrier;
  readonly subagentPosts: SubagentPosts;
  readonly subagentRegistry: SubagentRegistry;
  /** 模型经 `session-create` / `session-fork` 建出来的会话挂在建它的会话底下（落盘，重启读回）。 */
  readonly sessionLinks: SessionCreatorLinks;
  /**
   * 会话树的全部边：子任务派出 + 模型新建。每次现取；同一作用域、停写、`effect-unknown.rootSession` 都按它认。
   * `unplaced`（读回时坏了那一行的会话）只给停写与未知写判定收紧用。
   */
  readonly sessionTreeEdges: SessionTreeEdgeSource & {
    recordWriteHandoff(from: string, to: string | undefined): void;
    forgetWriteHandoff(id: string): void;
  };
  /** 一棵会话树里有结果未知的写时整棵树暂停改写与新派出（`effect-tree-pause.ts`）。 */
  readonly effectTreePause: EffectTreePause;

  // ── assembleSessionState
  readonly knownSessions: Set<string>;
  readonly liveRuns: Map<string, {
    readonly canAct: () => boolean;
    readonly singleDispatched?: () => boolean;
    session: string;
    startedAtMs: number;
  }>;
  readonly recoveringSessions: Set<string>;
  /** 停放在一道题上的那几跑（`run-parking.ts`）：启动时从盘上读出，回答交出或关掉后去掉。 */
  readonly parkedRuns: ParkedRuns;
  /** 本进程里落盘的每一跑的封口，终态时去掉。关机停放用。 */
  readonly runSeals: Map<string, () => Promise<void>>;
  readonly startingSessions: Map<string, number>;
  readonly domainId: () => string;
  readonly boards: RunBoard;
  /**
   * Which steps on a board a waiting wait watches through a step condition: the board leaves them when it prunes finished
   * steps. The wait registry is built after the boards, so `assembleDeliveryAndWaits` sets `of` once it has one.
   */
  readonly boardWatching: { of: (board: string) => ReadonlySet<string> };
  readonly queue: RunQueue;
  readonly modelResponses: ReturnType<typeof createModelResponses>;

  // ── assembleModelSurfaces
  readonly typesafe: TypeSafeSurface;
  readonly images: ReturnType<typeof createImageSurface>;
  readonly webSearch: ReturnType<typeof createWebSearchSurface>;
  readonly speech: ReturnType<typeof createSpeechSurface>;
  readonly surfaces: UiControl;
  readonly surfaceForTools: (limits: ResolvedConfig["ui-control"]) => UiControl;
  readonly settleDetachedSurfaces: () => Promise<void>;
  readonly surfaceGuard: (ref: ExactRef<"ui-target"> | ExactRef<"observation">) => () => void;
  readonly surfaceShowsModel: (ref: ExactRef<"ui-target">, asking: { readonly session?: string; readonly run?: string }) => boolean;

  // ── assembleDeliveryAndWaits
  readonly notifier: Notifier;
  readonly deliveryControl: ReturnType<typeof import("../../delivery/core/index.js").createAppDelivery>;
  readonly delivery: DeliveryBox;
  readonly clockMs: () => Promise<number>;
  readonly background: BackgroundRegistry;
  readonly waits: WaitRegistry;
  readonly cancelRunWaits: (session: string, run: string) => Promise<void>;
  readonly queueWaitBoardSettle: (entry: {
    readonly board: string;
    readonly node: string;
    readonly waitRef: ExactRef<"wait">;
    readonly onFailure: "block" | "continue";
    readonly session?: ExactRef<"session">;
    readonly outcome: import("../../orchestration/core/index.js").WaitSettlement;
    readonly atMs?: number;
    readonly reason?: { readonly code: string };
    readonly nowMs: number;
    readonly error?: unknown;
  }) => void;
  readonly sessionLifecycle: ReturnType<typeof createSessionLifecycle>;
  readonly keptThinking: import("../../session/core/index.js").ThinkingStore<import("../../agent/core/index.js").ShownToModel>;
  readonly purgeOrchestrationRecords: NonNullable<Parameters<typeof createSession>[0]["purgeOrchestrationRecords"]>;
  readonly lineageOf: (sessionId: string) => Set<string>;
  readonly continuations: ContinuationDriver;
  /** The local queue's lane for the wait checks; apart from the App's queue. */
  readonly checkLane: RunQueue;
  readonly detachSubscriptions: () => void;

  // ── assembleDomains
  readonly characters: CharacterRegistry;
  readonly currentMemory: () => { readonly memory: MemoryStore; readonly candidates: CandidateBox };
  readonly replaceMemoryConfig: Runtime["replaceMemoryConfig"];
  readonly bindMemory: Runtime["bindMemory"];
  readonly bindRunMemory: (context: MemoryCallerContext, config: ResolvedConfig["memory"], sessionLineage?: readonly string[]) => RunMemoryBinding;
  readonly assertMemoryVersions: (entries: readonly { readonly id: string; readonly version: number }[]) => void;
  readonly artifacts: ManagedArtifacts;
  readonly selectSources: ReturnType<typeof import("../../source/core/index.js").createSourceOwner>["selectSources"];
  readonly sourceDirectory: ReturnType<typeof import("../../source/core/index.js").createSourceOwner>["sourceDirectory"];
  readonly sources: SourceRegistry;
  readonly collections: CollectionRegistry;
  readonly functions: FunctionRegistry;
  readonly functionEngine: FunctionEngine;
  readonly configWith: (installed: ReturnType<typeof freezeSessionPackBinding>) => ResolvedConfig;
  readonly sessionDeps: () => Parameters<typeof createSession>[0];

  // ── assembleToolDeps
  readonly sharedSystemToolDeps: (at: SharedToolScope) => SharedToolDeps;
  /**
   * 每次 Run 建一个调用器。`origin`：这一笔是谁提的——一次 Run 之外没有归属（那时既没有 Run，也没有「现在谁在跑」），
   * 所以不给。`byOwner`：这一跑的工具真由内置执行器去做时，闭集里有主人的那几样才交给主人过门；不给（App 自带执行器、
   * 公开的 `createToolInvoker`）就去掉 `subjectOf`，门留在调用器这一层（见 `gatedByBroker`）。`runSystemTools`：这一跑
   * 看到的闭集（没有根时工作区那几样标不可用），不给就是 Runtime 那份。`tool`：这一跑的观察上限与池宽，不给就是 Runtime 那份。
   */
  readonly buildInvoker: (tool?: Pick<ResolvedConfig["tool"], "observation" | "maxParallel" | "maxImageBytes" | "maxTimeoutMs" | "quickTimeoutMs">, origin?: () => EffectOrigin | undefined, scopedEffects?: EffectChain, dynamicTools?: readonly ToolRegistration[], byOwner?: boolean,
    runSystemTools?: readonly SystemToolAvailability[],
    observationScope?: Omit<ToolObservationScope, "now">) => ToolInvoker;

  // ── assembleMutation
  readonly rewindMutator: (rootRef: ExactRef<"authorized-root">, sessionId: string) => RewindWorkspacePort;
  readonly ledgersOf: (session: Session) => Promise<readonly LedgerSlice[]>;
  readonly makeMutator: (params: Parameters<Runtime["createMutator"]>[0], scopedEffects?: EffectChain,
    onFileReceipt?: Parameters<typeof import("../../workspace/core/index.js").createWorkspaceMutator>[0]["onFileReceipt"]) => WorkspaceMutator;
}
