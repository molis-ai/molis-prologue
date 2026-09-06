import type { RandomSource } from "../../kernel/core/index.js";
import {
  createArtifactRegistry,
  type ArtifactRegistry,
  type StoredArtifact,
} from "../../artifact/core/index.js";
import {
  createCharacterRegistry,
  defaultExecutor,
  type CharacterRegistry,
} from "../../character/core/index.js";
import {
  createDeliveryBox,
  createNotifier,
  type NotifySink,
  type TerminalOutcome,
  type DeliveryBox,
  type DeliveryLimits,
} from "../../delivery/core/index.js";
import {
  createExtractionInbox,
  createMemoryStore,
  type ExtractionInbox,
  type MemoryStore,
  type StoredMemory,
  type VectorBackend,
} from "../../memory/core/index.js";
import {
  createGoalRegistry,
  createTaskBoardStore,
  type GoalRegistry,
  type TaskBoardStore,
} from "../../orchestration/core/index.js";
import {
  createSourceRegistry,
  ingestWebPage,
  type IngestProgress,
  type IngestReceipt,
  type IndexBuild,
  type SourceRegistry,
} from "../../source/core/index.js";
import { DEFAULT_TOOL_LIMITS, runCodeScript } from "../../tool/core/index.js";
import {
  readMcpPrompt,
  readMcpResource,
  toolRegistrationsFrom,
  type McpPromptContent,
  type McpResourcePort,
  type ReadResource,
  type ResourceReadLimits,
} from "../../mcp/core/index.js";
import type {
  ContextCompactor,
  IgnoreRules,
} from "../../context/core/index.js";
import {
  assertIntentUnchanged,
  createSkillRegistry,
  discoverSkills,
  fillSkillBody,
  assertRecipeMayNotDispatch,
  prepareSkillIntent,
  runRecipe,
  type RecipeStep,
  type DiscoveryIndex,
  type SkillRegistry,
} from "../../skill/core/index.js";
import {
  assertNoImplicitInheritance,
  assertReportIsBounded,
  createSubagentRegistry,
  type StoredBoard,
  type StoredGoal,
  createSubagentTracker,
  intersectPermissions,
  type SubagentHandle,
  type SubagentLimits,
  type SubagentRegistry,
  type SubagentReport,
} from "../../orchestration/core/index.js";
import {
  MCP_TOOL_PREFIX,
  createMcpRegistry,
  type McpRegistry,
  type McpSnapshot,
} from "../../mcp/core/index.js";
import {
  callOverStdio,
  getPromptOn,
  listPromptsOn,
  listResourcesOn,
  readResourceOn,
  openMcpStdio,
  type McpStdioSession,
  type StdioServerSpec,
} from "../../mcp/plugin/stdio.js";
import { openMcpHttp, type HttpServerSpec, type McpHttpSession } from "../../mcp/plugin/http.js";
import { callToolRequest, readToolResult } from "../../mcp/core/index.js";
import { createHookBus, type HookBus } from "../../hooks/core/index.js";
import {
  createUsageLedger,
  type UsageEntry,
  type UsageBudget,
} from "../../model/core/index.js";
import type { AuditEntry, AuditSink } from "../../observability/core/index.js";
import {
  createEvidenceLedger,
  listOpenWork,
  type EvidenceLedger,
  type OpenWorkReport,
} from "../../observability/core/index.js";
import type { FunctionAttempt } from "../../function/core/index.js";
import {
  parseDocument,
  pickParser,
  type CollectReceipt,
  type DocumentParser,
  type ResourceLifecycle,
} from "../../resource/core/index.js";
import {
  assertClockAdvanced,
  createPrologueError,
  mintRef,
  validateAppIdentity,
  type AppIdentity,
  type ClockReading,
  type ExactRef,
  type RuntimeIdentity,
} from "../../kernel/core/index.js";
import {
  DENY_ALL,
  HOST_PROTOCOL_MAJOR,
  isCapabilityPresent,
} from "../../host/core/index.js";
import {
  assertAssembled,
  assertCapability,
  buildCapabilityReport,
  createSeededRandom,
  createSystemRandom,
  resolvePreset,
  runIdempotent,
  findIdempotent,
  ScopedStorage,
  assertSlotReady,
  resolveModuleConfig,
  assertAppMaySetSlots,
  createRegistryStore,
  resolveSlots,
  slotImpl,
  DEFAULT_RUNTIME_DEFAULTS,
  type AssembledModules,
  type AssembledOnlySlot,
  type AssemblyReceipt,
  type ModuleConfig,
  type ResolvedConfig,
  type RuntimeDefaults,
  type SlotDescriptor,
  type SlotName,
  type CapabilityReport,
  type IdempotentOutcome,
  type RuntimePreset,
} from "../../runtime/core/index.js";
import type {
  CredentialDestruction,
  CredentialReplaceInput,
  CredentialSnapshot,
  CredentialWriteInput,
  HostCapability,
  HostCapabilityTable,
  HostHandshakeReceipt,
  NetworkAllowance,
  PrologueHost,
  WorkspaceGrant,
} from "../../host/core/index.js";
import {
  createSession,
  importSession,
  openSession,
  type Injection,
  type InjectionReceipt,
  type Session,
  type TerminalRunState,
  type SessionPage,
  type SessionState,
  type SessionSummary,
} from "../../session/core/session.js";
import type { Run } from "../../session/core/run.js";
import { judgeObjective } from "../../session/core/objective.js";
import {
  applyRewind,
  planRewind,
  type LedgerSlice,
  type RewindPlan,
  type RewindReceipt,
  type RewindTarget,
  type RewindWorkspacePort,
} from "../../session/core/rewind.js";
import {
  searchSessions,
  type SessionSearchQuery,
  type SessionSearchReport,
} from "../../session/core/search.js";
import {
  createAdapterRegistry,
  type ModelEvent,
  type ModelMessage,
  type ResourceBinding,
} from "../../model/core/index.js";
import {
  createCollectionRegistry,
  migrateCollection,
  type CollectionRegistry,
  type MigrateReceipt,
  type Migrator,
} from "../../app-data/core/index.js";
import {
  createFunctionEngine,
  createFunctionRegistry,
  type FunctionEngine,
  type FunctionRegistry,
} from "../../function/core/index.js";
import { BUILT_IN_ADAPTERS } from "../../model/plugin/registry.js";
import type { StartRunInput } from "../../model/core/index.js";
import {
  PROBE_MAX_TOKENS,
  PROBE_PROMPT,
  createModelCatalog,
  type ModelCatalog,
  type ProtocolAdapter,
  type SelectAdapter,
} from "../../model/core/index.js";
import {
  beginIntake,
  bindAttachments,
  type BoundAttachments,
  createResourceStore,
  DEFAULT_INTAKE_LIMITS,
  DEFAULT_RESOURCE_LIMITS,
  type LineageEdge,
  type ResourceLimits,
  type IntakeBatch,
  type IntakeLimits,
  type ResourceStore,
} from "../../resource/core/index.js";
import {
  createWorkspace,
  createWorkspaceMutator,
  type Workspace,
  type WorkspaceMutator,
} from "../../workspace/core/index.js";
import {
  createAgentControl,
  freezeStart,
  createTodoList,
  type FrozenStart,
  type TodoList,
  isToolAllowed,
  prepareHandoff,
  resolveModeLimits,
  runAgentLoop,
  type AgentLoop,
  type Guardrail,
  type AgentControl,
  type AgentMode,
  type AgentStartInput,
} from "../../agent/core/index.js";
import {
  createSystemToolRunner,
  type SessionControlSurface,
} from "./system-tools.js";
import {
  assembleAgentContext,
  packToMessages,
  type AgentContextOptions,
  type AssembleAgentContext,
} from "./agent-context.js";
import type { ContextPack } from "../../context/core/index.js";
import {
  createToolCatalog,
  createToolInvoker,
  type ToolRunner,
  resolveSystemTools,
  type SystemToolAvailability,
  type ToolCatalog,
  type ToolInvoker,
} from "../../tool/core/index.js";
import {
  createEffectChain,
  type Pending,
  type PendingStore,
  expandPermissionMode,
  freezeRules,
  expandPosturePreset,
  resolvePosture,
  type EffectChain,
  type PermissionMode,
  type PolicyRule,
  type Posture,
  type PostureInput,
  type PosturePresetName,
  freezePolicy,
  loadPolicySnapshot,
  type PolicySnapshot,
  type PolicySnapshotStore,
} from "../../effect-policy/core/index.js";

export type RuntimeState = "starting" | "ready" | "failed" | "stopped";

export interface Runtime {
  readonly identity: RuntimeIdentity;
  readonly state: RuntimeState;
  /** Host 报的能力表原样透出。App 可以读，但不能自己宣布已隔离。 */
  readonly capabilities: HostCapabilityTable;
  /** 请求要的和实际具备的都在这里，事后对得上「当时装了什么」。 */
  /**
   * 这个 Runtime 上发生过的、只能事后报的事件账失败。
   * **空数组是好消息**；非空说明有 Run 重启后回放不出来。
   */
  readonly ledgerFailures: readonly AuditEntry[];
  /** 花费账。`unknownCalls` 非零说明「还剩多少」本身就是个估计。 */
  readonly usage: UsageBudget;
  /**
   * 用量明细，按时间。**不是计费后台**——它回答的是「刚才那几次花了
   * 多少」，不是「这个月一共花了多少」。有界，最老的先被挤掉。
   */
  usageEntries(input?: { readonly sinceMs?: number }): readonly UsageEntry[];
  readonly capabilityReport: CapabilityReport;
  /** 这次装配了哪些域。未装配的域入口不可用。 */
  readonly assembled: AssembledModules;
  /**
   * 这一次装配的**按槽回执**：每一槽是 ready / disabled / unavailable，
   * 以及它由谁实现、哪个版本。**创建时冻住**，Run 期间不变。
   *
   * 和 `assembled` 的分工：那四个布尔答的是「这个域能不能用」，
   * 这一份答的是「这一槽由谁实现」。缺实现就标 `unavailable`，
   * **调用要失败，不是静默跳过**。
   */
  readonly assembly: AssemblyReceipt;
  /** Runtime 的运行默认。**不是某个 Character 的人格。** */
  readonly defaults: RuntimeDefaults;
  /**
   * 按本应用身份隔离的本机存储。两个 App 在同一台电脑上读不到彼此的
   * 数据；越权的形状是「没有」而不是「不许」。
   */
  readonly store: ScopedStorage;
  /**
   * 可复现随机源。领域不直取系统随机——抖动要能在同一颗种子下复现。
   */
  readonly random: RandomSource;
  /**
   * 模型目录。按精确引用或用途解析出**不可改**的回执；
   * 用途有歧义就失败，不猜「同名最新」。
   */
  readonly models: ModelCatalog;
  /**
   * 连通探测：**这个精确模型现在连得上吗**。
   *
   * 用一条**固定的最小请求**——不接受自定义提示，`max_tokens` 是 1，
   * 所以它不消耗推理预算。可自定义就等于开了一条绕过 Run、不计账的
   * 出网口子。
   *
   * 探测**不改目录**：连不上时它只告诉你连不上；要不要记成 `error`、
   * 要不要换目标，是调用方的决定。
   */
  probeModel(input: {
    readonly ref: ExactRef<"model">;
    /** 用哪把钥匙探。**探测不凭空造凭证**——那是另一条不受管的出网。 */
    readonly credentialRef: ExactRef<"credential">;
  }): Promise<{
    readonly ref: ExactRef<"model">;
    readonly reachable: boolean;
    readonly why: string | undefined;
  }>;
  /**
   * 大结果引用。事件和错误里只放引用，不放整段正文；
   * 未发布的暂存块读不成正式资源。
   */
  readonly resources: ResourceStore;
  /**
   * 有限函数。**没装 `typedFunction` 时明确不可用**，外部副作用为零。
   * 它复用同一套 Session / Run——不是第二条循环。
   */
  /**
   * App 自己的类型化对象。**SDK 不认识「旅程」是什么**——
   * 它只管条件提交、稳定分页、墓碑和形状版本。
   */
  /**
   * 钩子。登记到这里的钩子在工具过门时**一定会响**。
   * 它只能加严：允许盖不过硬拒绝，出错按拒绝算。
   */
  readonly hooks: HookBus;
  /** Skill 登记表。**按精确版本取，没有「取最新」这个入口。** */
  readonly skills: SkillRegistry;
  /** MCP 连接。发现来的工具仍走同一本目录和同一道门。 */
  readonly mcp: McpRegistry;
  /**
   * 用**自带的传输**连上一个外部 MCP 服务，并把这条会话留住。
   *
   * 留住是为了让后面的 `tools/call` 走**同一条管子**——每次调用重连
   * 一遍的话，stdio 那边等于每次起一个新进程，而对方的会话状态全丢。
   *
   * 和 `mcp.connect(ref, handshake)` 的分工：那一个收 App 注入的握手
   * （进程内挂接只能那样接），这一个用 SDK 自带的 stdio / HTTP。
   */
  connectMcp(input: {
    readonly ref: ExactRef<"mcp-connection">;
    readonly transport:
      | ({ readonly kind: "stdio" } & StdioServerSpec)
      | ({ readonly kind: "http" } & HttpServerSpec);
  }): Promise<McpSnapshot>;
  /**
   * 长期 Goal。**节点全绿 ≠ Goal 满足**——验收说了才算。
   * 计划器只出提案，确认之前图、Run、Agent 的写入次数为零。
   */
  readonly goals: GoalRegistry;
  /** 任务图。**整张成功或整张为零**，改节点要带当前版本。 */
  readonly boards: TaskBoardStore;
  /** 同一 App 内 Session 之间寄信。**送达 ≠ 接受 ≠ 完成。** */
  readonly delivery: DeliveryBox;
  /**
   * 收下一封已送达的注入信，把条目写进**目标 Session 的下一轮上下文**。
   *
   * **这一步才叫「进去了」。** `session-inject` 只是把信放进投递箱；
   * 收件 Session 的下一轮里还没有它。这里做三件事：让投递箱记上「接受」、
   * 经目标 Session 的唯一写入口收下、留一个回执。
   *
   * 拒绝就是零注入——信被标成 rejected，目标 Session 一个字没多。
   */
  acceptInjection(input: {
    readonly envelope: ExactRef<"envelope">;
    readonly accepted: boolean;
  }): Promise<InjectionReceipt | undefined>;
  /** Character 档案。**完全关掉仍能干活。** */
  readonly characters: CharacterRegistry;
  /** 运行知识。**默认不悄悄记**——提炼默认关，接受要人点。 */
  readonly memory: MemoryStore;
  readonly memoryInbox: ExtractionInbox;
  /** 通用资产。未登记的类型 fail-closed。 */
  readonly artifacts: ArtifactRegistry;
  /** 资料来源。搜索只认就绪版本，引用撤掉之后出网前失败。 */
  readonly sources: SourceRegistry;
  /**
   * 抓一页公开网页，摄成一版可检索资料。**默认不订阅。**
   *
   * 出网走的是同一条 `web` 通道——地址闸、只认 https、重定向换来源
   * 要拒，那几条判据只有一份。
   */
  ingestWebPage(input: {
    readonly ref: ExactRef<"source">;
    readonly url: string;
    readonly onProgress?: (progress: IngestProgress) => void;
  }): Promise<IngestReceipt>;
  /**
   * 把一个已连接的 MCP 的工具并进 Tool 目录。
   *
   * **同一本目录。** 并进来之后它们和闭集、和 App 登记的工具走完全一样
   * 的路：核形状、过门、记回执。名字带 `mcp:<连接>/` 前缀只是看得出出处。
   *
   * 登记的版本就是**形状指纹**——对方改了形状版本就变，按精确版本取的
   * 调用方立刻看得出来。
   */
  adoptMcpTools(ref: ExactRef<"mcp-connection">): readonly string[];
  /**
   * 读一份对方暴露的资料。
   *
   * **快照里只有名字**；这一个把正文读回来。大正文走资源引用，不塞
   * 进事件账；读回来的东西**是外部不可信数据**，不能拿来提权，也不
   * 当指令执行。
   *
   * 连接不在、对方不支持、超界——都在这里明确失败，不返回半份。
   */
  readMcpResource(input: {
    readonly ref: ExactRef<"mcp-connection">;
    readonly uri: string;
    readonly limits?: ResourceReadLimits;
  }): Promise<ReadResource>;
  /**
   * 取一份对方的提示模板，参数按它自己声明的形状校验。
   *
   * **填完的内容仍然是不可信数据**：它以「读回来的一段文本」的身份
   * 交出去，不是以系统提示的身份——把它直接当系统提示注入，就是把
   * 外部数据提权。
   */
  readMcpPrompt(input: {
    readonly ref: ExactRef<"mcp-connection">;
    readonly name: string;
    readonly args?: Readonly<Record<string, unknown>>;
  }): Promise<McpPromptContent>;
  /**
   * 从一个授权根里发现 Skill。
   *
   * **只读。** 扫描、看说明、导入都不跑 payload——这个入口拿到的是
   * 工作区的读取器，它没有「跑」这个动作。
   */
  discoverSkillsIn(
    rootRef: ExactRef<"authorized-root">,
    options?: { readonly dirs?: readonly string[] },
  ): Promise<DiscoveryIndex>;
  /**
   * 把一个授权根里的文本文件吃成一份可检索的资料版本。
   *
   * **只接受 Host 签发的不透明根引用**——这个签名里没有路径这个东西。
   * 一次摄入，**不订阅、不后台刷新**。
   */
  ingestSourceFrom(input: {
    readonly sourceRef: ExactRef<"source">;
    readonly rootRef: ExactRef<"authorized-root">;
    readonly dir?: string;
  }): Promise<IndexBuild>;
  readonly collections: CollectionRegistry;
  /** 把一个集合升到目标版本。可重复执行；坏行隔离；未知版本 fail closed。 */
  migrate(input: {
    readonly collectionId: string;
    readonly targetVersion: number;
    readonly migrators: readonly Migrator[];
    readonly batchSize?: number;
  }): Promise<MigrateReceipt>;
  readonly functions: FunctionRegistry;
  readonly runFunction: FunctionEngine["run"];
  readonly replayFunction: FunctionEngine["replay"];
  /**
   * 这把幂等键走到哪一步了。**崩溃之后按它问**：准备没准备、派出
   * 没派出。查不到就是没准备过。
   */
  readonly inspectFunction: FunctionEngine["inspect"];
  /**
   * 开一批本机吸入。字节从 Host 磁盘直接进 Host 暂存，
   * **域代码一个字节都拿不到**。Host 没有这个能力时明确失败。
   */
  beginIntake(rootRef: ExactRef<"authorized-root">): IntakeBatch;
  /**
   * 所有会改外界的动作共用的唯一一条门。写文件、跑命令、工具出网、
   * 改数据库、对外投递都从这里过。**模型出网不在这条链上。**
   */
  readonly effects: EffectChain;
  /**
   * 把落盘里**打开中**的等待读回来。重启后「有一笔在等你点」还在。
   *
   * 已经结束的不读回来——那等于让人再答一次一笔结掉的等待。过期判定
   * 仍走 Host 时钟：读回来这一刻就按当前读数扫一遍。
   */
  restorePendings(): Promise<readonly Pending[]>;
  /**
   * 崩溃或重启之后**列出还开着的东西**：没结束的 Run、打开的等待、
   * 结果未知的副作用。
   *
   * **只分类，不自动接着派**：要不要接着是人的决定，而重启那一刻
   * 恰恰是最不该替人做决定的时候——上一次为什么崩，这里一无所知。
   *
   * 「查不到」和「没有打开的」分得开：查不成的那几类列在 `unavailable`
   * 里，不当成空的。
   */
  listOpenWork(): Promise<OpenWorkReport>;
  /**
   * 资源的租约账：**谁还握着这份资源**。
   *
   * 租约由**引用方**申明——GC 只判「有没有人说还要用」，它自己
   * 判断不了谁在用。重启后要重新申明。
   */
  readonly resourceLeases: ResourceLifecycle;
  /**
   * 把授权根里的一份文档解析成**有界文本**，发布成带血缘的资源引用。
   *
   * **整份二进制不进事件。** 没装对应类型的解析器就明确不可用，
   * 解析次数为零——不是返回空文本：一份「解析出来是空的」和一份
   * 「根本没解析」在调用方看来是同一句话，而该做的事完全不同。
   */
  parseDocument(request: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly path: string;
  }): Promise<{
    readonly ref: ExactRef<"resource">;
    readonly text: string;
    readonly truncated: boolean;
    readonly pages: number | undefined;
  }>;
  /**
   * 跑一次回收。**过了保留窗口、又没人握着的按密钥作废**；有人还
   * 握着的留下。
   *
   * 不自己定时跑：什么时候收是 App 的节奏（关窗口时、空闲时、
   * 磁盘紧时），SDK 替它定一个只会是错的。
   */
  collectResources(): Promise<CollectReceipt>;
  /** 工具目录。只读查询，**不含可执行实现**。 */
  readonly tools: ToolCatalog;
  /**
   * 系统工具闭集。**永远全员在场**，装配缺了就标不可用而不是消失——
   * 消失会让模型以为这台 Runtime 根本不会读文件。
   */
  readonly systemTools: readonly SystemToolAvailability[];
  /** 开一个工具调用器。核对、过门、观察有界、大正文进资源引用。 */
  createToolInvoker(): ToolInvoker;
  /**
   * 配套的系统工具执行器。
   *
   * `createToolInvoker()` 是公开的，而没有执行器它就用不了——只公开一半
   * 等于让调用方自己去拼一个，那正好是「第二套执行」的入口。
   */
  createSystemToolRunner(rootRef: ExactRef<"authorized-root">): ToolRunner;
  /**
   * 在某一份授权根上准备和应用改动。**写入和命令一律走副作用链**；
   * `plan` 模式下两者次数都为零。
   */
  createMutator(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly mode?: AgentMode;
    /**
     * 改已有文件前要求先读过当前这一版。
     *
     * **模型那条路上开着**：它可能凭上一次会话、另一个分支、或者干脆
     * 编出来的内容改文件。App 自己调这个入口时手上就有内容（不然拼不出
     * `nextText`），逼它再读一遍挡不住任何东西。
     */
    readonly requireObserved?: boolean;
    /**
     * 写盘那一刻这是哪一次 Run。**按消息回退按它挑检查点。**
     *
     * 是个取值的方法：mutator 在 Run 造出来之前就得存在，那时还没有
     * Run 可写；写盘那一刻才问，那时循环已经在跑了。
     */
    readonly runId?: () => string | undefined;
    /** 这一份属于哪个 Session。**检查点按它隔离**——重启后按 Session 列。 */
    readonly sessionId?: string;
  }): WorkspaceMutator;
  /**
   * 把一次 Agent 跑起来。装配根在这里把整条链串齐：
   * 冻住配方 → 模式限制 → 工具闭集筛可用与名单 → 调用器 → 执行器 → 循环。
   *
   * `runTool` 是**插件缝**：不给就用这台 Runtime 的默认系统工具执行器，
   * App 可以整个换成自己的。换不掉的是它下游那条副作用链。
   */
  startAgentRun(input: {
    readonly session: Session;
    readonly rootRef: ExactRef<"authorized-root">;
    readonly start: StartRunInput;
    readonly agent: AgentStartInput;
    readonly runTool?: ToolRunner;
    /** 上下文选项：项目信任、家目录说明、嵌套规则、忽略规则、窗口。 */
    readonly context?: AgentContextOptions;
  }): Promise<{
    readonly run: Run;
    readonly control: AgentControl;
    /** 这一轮真正进模型的那一包。指纹变了才让 Prompt cache 失效。 */
    readonly pack: ContextPack;
    /**
     * 这一跑的待办清单。**订阅它就能画进度**。
     *
     * 它没有权威：没有任何东西从它调度，它也不是「到底改了什么」的
     * 真相。Run 结束它跟着结束，不留到下一次，也不落进任何登记表。
     */
    readonly todo: TodoList;
    /**
     * 这一次 Run 真正生效的权限快照。
     *
     * **整个 Run 用同一份**，事后能核「当时批的是这一份」。Run 期间
     * 改规则不影响这一次。
     */
    readonly policy: PolicySnapshot;
    /**
     * 这一跑的完成证据账。
     *
     * `settle(claims)` 拿这次**声称**做到的事去核真实回执——缺回执就是
     * 未解决。它是投影，发明不出「测试已过」。
     */
    readonly evidence: EvidenceLedger;
  }>;
  /** 这次冻住的两轴档位：沙箱能到哪、问不问人、有没有网。 */
  readonly posture: Posture;
  /**
   * 按引用取回一份权限快照。**取不到就是取不到**，不返回一份空的
   * ——一份空快照看起来像「当时什么都没批」，而实际上是记录丢了。
   */
  loadPolicySnapshot(id: string): Promise<PolicySnapshot>;
  /**
   * 按幂等键找回那次解析。
   *
   * **崩溃重启之后还找得到**：落盘的是解析结果，不是 Run——Run 活在
   * 内存里复活不了，而「这个键当初解析成了什么」是该落盘也该查得到的。
   * 没提交过就是 `undefined`。
   */
  findAgentStart(key: string): Promise<FrozenStart | undefined>;
  /**
   * 幂等地跑一次命令。同键同内容回放上次结果，同键不同内容冲突。
   */
  idempotent<T>(
    input: {
      readonly command: string;
      readonly key: string;
      readonly fingerprint: string;
    },
    run: () => Promise<T>,
  ): Promise<IdempotentOutcome<T>>;
  /** 领域和 App 问「现在几点」的唯一入口，不直取系统时钟。 */
  readClock(): Promise<ClockReading>;
  readonly credentials: {
    /** 写一把**新的**。回来只有引用和状态，没有明文。空字节是错误，不是清除。 */
    write(input: CredentialWriteInput): Promise<CredentialSnapshot>;
    /**
     * 按引用替换同一把。空字节清除这一把；给了 `expectedVersion` 就做 CAS。
     * **同一把钥匙的替换串行**，飞行中的许可继续用当时那一份。
     */
    replace(input: CredentialReplaceInput): Promise<CredentialSnapshot>;
    /** 按引用销毁并要 Host 证明材料已毁。 */
    destroy(ref: ExactRef<"credential">): Promise<CredentialDestruction>;
    /** 查状态，不读明文。 */
    inspect(
      ref: ExactRef<"credential">,
      label: string,
    ): Promise<CredentialSnapshot>;
  };
  readonly sessions: {
    /** 默认落盘且加密。临时 Session 要显式声明，不承诺跨进程。 */
    create(options?: { readonly ephemeral?: boolean }): Promise<Session>;
    /** 按精确引用打开。异应用和已清除的都返回 `undefined`。 */
    open(ref: ExactRef<"session">): Promise<Session | undefined>;
    /**
     * 分页列出**本应用**的 Session。跨重启仍在。
     *
     * 给的是事实（引用、状态、Run 数）加上 App 自己写的那几样标记
     * （标签、收藏、标题）。**不给正文**——从别的会话读到的**对话
     * 内容**不该以指令身份进模型，目录更不该成为绕过那条的口子。
     * 标签和标题不在那条禁令里：它们是 App 写下的字，模型写不了
     * （见 `session/metadata`），列表要靠它们才做得出来。
     *
     * 隔离由 `ScopedStorage` 保证：换一个握手主人就看不见前一个的。
     */
    list(input?: {
      readonly limit?: number;
      readonly cursor?: string;
      /** 只要**每个标签都挂着**的那些。 */
      readonly tags?: readonly string[];
      /** 只要收藏的（`true`）或只要没收藏的（`false`）。 */
      readonly favorite?: boolean;
    }): Promise<SessionPage>;
    /**
     * 从一个已脱敏的包新建 Session。包坏了或版本认不出来就失败。
     * **不迁移密钥和授权根**——那两样是这台机器上的事实。
     */
    import(value: unknown): Promise<Session>;
    /**
     * 对已落盘的会话正文做有界全文检索，**包括被压缩拿掉、模型现在
     * 看不见的那些段**。
     *
     * 只读：不改事件账，也不把命中塞回上下文。要带回去得走
     * `context/pack`，那条路上才有出处和信任级。
     *
     * 落盘正文是加密的，所以这件事**只能在本机、由持有密钥的一方做**。
     */
    search(
      query: SessionSearchQuery,
      options?: { readonly cancelled?: () => boolean },
    ): Promise<SessionSearchReport>;
    /**
     * 排一次回退：**只看，不动任何东西**。
     *
     * 先说清将从视野里拿掉几轮、工作区将恢复哪些文件——人是照着这一
     * 份按的确认。检查点已经不在就在这一步整体失败，**不做「只回对话
     * 不回文件」**。
     */
    previewRewind(input: {
      readonly session: Session;
      readonly rootRef: ExactRef<"authorized-root">;
      readonly to: RewindTarget;
    }): Promise<RewindPlan>;
    /**
     * 真回退：工作区按检查点还原，**走同一条副作用链**（预览 → 批准
     * → 回执）。回执带回**回退之后模型该看到的那段历史**，调用方拿它
     * 去开下一轮。
     *
     * **人发起。** 模型不能自己回退——那等于让它抹掉自己刚做过的事。
     * **事件账不删**：删的是视野，账上还记下「这里回退过」。
     */
    rewind(input: {
      readonly session: Session;
      readonly rootRef: ExactRef<"authorized-root">;
      readonly plan: RewindPlan;
    }): Promise<RewindReceipt>;
  };
  /**
   * 已授权的项目。**每一次授权各自成立**，额外目录不并进原根；
   * 档位绑在这一份根上，根换了旧档位作废。
   */
  readonly workspace: Workspace;
  shutdown(): Promise<ShutdownReceipt>;
}

/**
 * 哪一槽收什么实现。**槽名决定类型**——传错槽在编译期就红。
 *
 * 只列**已经有窄口**的那几个。剩下几槽的窄口还没定形（`agent-loop`、
 * `context-pack`…），给它们传 `impl` 会是类型错误：**没定形的口不该
 * 先开着收东西**，那等于让人往一个还会变的形状里塞实现。
 */
export interface SlotImplementations {
  /** 协议线。自带的**盖掉同名内置**；新协议名直接加一条。 */
  readonly "model-protocol": readonly ProtocolAdapter[];
  /**
   * 护栏。**SDK 不内置任何一条具体规则**——内置规则会变成产品判断。
   * 没挂就没有：调用次数为零。
   */
  readonly guardrail: readonly Guardrail[];
  /**
   * 钩子往哪儿投。不给就用进程内那条总线。
   *
   * **换掉它不改「只能加严」这条**：钩子返回允许仍然盖不过硬拒绝，
   * 那是笼子不是总线的事。
   */
  readonly "hook-transport": HookBus;
  /**
   * 一轮怎么编排：轮次、观察屏障、停止转向。不给就用内置那份循环。
   *
   * 换掉它换不掉笼子：副作用单链、系统工具闭集、护栏不许被绕过。
   */
  readonly "agent-loop": AgentLoop;
  /**
   * 多个执行单元怎么协作。不给就用内置那套会话编排面。
   *
   * 换的是**怎么派活**，不是**能不能派**：派出深度与并发上限、副作用
   * 单链、系统工具闭集这几样仍是笼子，换一份编排面换不掉它们。
   */
  readonly collaboration: SessionControlSurface;
  /**
   * 这一轮装什么进上下文。不给就用内置那套打包。
   *
   * 换的是**装什么**，不是**能不能装**：来源与权限、硬敏感名单、
   * 必需引用放不下就整包失败，这几样仍归 `context` 自己管。
   */
  readonly "context-pack": AssembleAgentContext;
  /** 工具怎么执行。Runtime 级的默认，`startAgentRun` 还能按次覆盖。 */
  readonly "tool-executor": ToolRunner;
  /**
   * 文档解析器（PDF / PPTX 一类）。
   *
   * **SDK 不带任何一个**：它们都要一个不小的第三方库，而「这台构建
   * 认不认 PDF」该由装配的人决定。没装就明确不可用，解析次数为零。
   */
  readonly "document-parser": readonly DocumentParser[];
  /**
   * 把模型看见的旧段收成摘要的那个人。
   *
   * **SDK 不带一个**：写摘要要么调模型（用哪个模型、花多少钱是产品
   * 判断），要么按规则截（那样的「摘要」不如不压）。没装就是压不了。
   */
  readonly "context-compaction": ContextCompactor;
}

/**
 * 传进来的槽装配。
 *
 * 已有窄口的槽可以带 `impl`；其余槽只能声明（名字、版本、开关、要
 * 的 Host 能力），带 `impl` 会被类型挡住。
 *
 * **装配根自己填的那几槽这里根本没有位子**（`ASSEMBLED_ONLY_SLOTS`）：
 * Host 是 `createRuntime({ host })` 传进来的，给它留一个位子就是给了
 * 一个「配了没反应」的开关。运行期那道门仍然在——JS 调用方绕得过类型。
 */
export type SlotInput = {
  readonly [K in Exclude<SlotName, AssembledOnlySlot>]?: K extends keyof SlotImplementations
    ? SlotDescriptor & { readonly impl?: SlotImplementations[K] }
    : SlotDescriptor & { readonly impl?: never };
};

export interface CreateRuntimeInput {
  readonly app: AppIdentity;
  readonly host: PrologueHost;
  /**
   * App 声明自己非要有的 Host 能力。任一项不是 `present` 就创建失败，
   * 而不是先建出 Runtime、跑到一半才发现没有。
   *
   * 时钟不用写：Runtime 自己就靠它，永远是必需的。
   */
  readonly require?: readonly HostCapability[];
  /**
   * App 声明它要用哪些出网通道。**默认全关**——不写就一次也出不去。
   * 这是收紧，不是授权：Host 仍然独立挡住私网、明文和跨来源重定向。
   */
  readonly network?: NetworkAllowance;
  /**
   * 固定随机种子。**只给测试用**：同一颗种子下对外可见的抖动可复现。
   * 不给就用系统源。
   */
  readonly randomSeed?: number;
  /**
   * 装配预设。默认 `model-only`——零配置就能跑到第一个真实结果，
   * 而不是一上来把整个世界装进来。要 Agent 就明确选 `local-agent`。
   */
  readonly preset?: RuntimePreset;
  /**
   * 两轴档位。默认保守：只读 + 几乎都问 + 无网。
   * `never` 叠在非全开沙箱下是非法组合，创建失败。
   */
  readonly posture?: PostureInput;
  /**
   * 姿态预设的名字。人在界面上点的是「严格 / 自动 / 危险」。
   *
   * 它展开成**已有的**沙箱档 × 审批档 × 权限模式，然后照原路走
   * ——不另建一套计算器。`posture` 和 `permissionMode` 给了就**盖掉
   * 展开出来的那一份**：名字是起点，不是天花板。
   */
  readonly posturePreset?: PosturePresetName;
  /** 策略规则。默认拒绝——不给规则就什么改世界的事都做不了。 */
  readonly rules?: readonly PolicyRule[];
  /**
   * 权限模式。**架在姿态之上**：姿态管能不能逃出去，模式管这一批用不
   * 用再问。不给就没有模式——只有 `rules` 说了算。
   *
   * 展开成规则和 `rules` 一起过同一个求值器，所以组织和项目的地板照样
   * 盖得住它。
   */
  readonly permissionMode?: PermissionMode;
  /**
   * 按模块分组的配置。**这是 App 的显式配置**，盖得住场景包和模块默认。
   *
   * 不往顶层堆新字段：顶层一长就没人找得到某个旋钮属于哪个模块。
   * 优先级见 `resolveModuleConfig`。
   */
  readonly config?: ModuleConfig;
  /**
   * 覆盖某几槽的装配。**只认闭集里的槽名**；硬边界当槽名传进来会失败。
   * 不传就用现役那几槽的内置实现。
   */
  readonly slots?: SlotInput;
  /** 覆盖运行默认。不传就用保守默认。 */
  readonly defaults?: Partial<RuntimeDefaults>;
  /**
   * 安全摘要落点。**App 可配置**——挂哪个 sink 是 App 的事。
   *
   * 不挂也行，但那些只能事后报的失败（例如事件账没落下去）就没有出口。
   * 所以不挂时我们仍然不吞：见 `onLedgerFailure`。
   */
  readonly audit?: AuditSink;
  /**
   * 一次 Run 走到终态了。**引擎发，App 只决定弹不弹。**
   *
   * 不挂就是不通知——档位再高也没人接。目的地只有这一种形态：
   * 进程内回调。任意网址和任意令牌在 `notify` 那一侧就拒了。
   */
  readonly onRunSettled?: NotifySink;
  /** 可选的向量召回后端。**不装就退关键词，而且回执如实说没向量化。** */
  readonly vectorRecall?: VectorBackend;
  /**
   * 想关掉的可选件。**点到硬边界就创建失败**——副作用单链、等人、
   * Host 强制、单一写主人、系统工具闭集不是槽。
   */
  readonly disable?: readonly string[];
}

/**
 * 关闭回执。**不把半拆说成成功**：尚未派出的取消掉，已经派出的
 * 结果未知就报出来等对账，绝不假装没发生。
 */
export interface ShutdownReceipt {
  /** 尚未派出、已经取消的 Run 数。 */
  readonly cancelled: number;
  /** 已经派出、结果未知、需要对账的 Run 数。 */
  readonly reconcileRequired: number;
}

/** Runtime 本身离不开的能力。App 的 `require` 只能加，不能减。 */
const ALWAYS_REQUIRED: readonly HostCapability[] = ["clock"];

/** 把根上的工作目录和这一次运行给的那一段接起来。两段都在根内。 */
function joinInsideRoot(base: string, rest: string): string {
  if (base === "." || base === "") {
    return rest;
  }
  if (rest === "." || rest === "") {
    return base;
  }
  return `${base}/${rest}`;
}

export async function createRuntime(
  input: CreateRuntimeInput,
): Promise<Runtime> {
  const app = validateAppIdentity(input.app);
  if (input.host === undefined || input.host === null) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A Host is required.");
  }

  // 握手是这条链上唯一先发的命令。它之后的每一次检查失败都必须
  // 让后续 Host 命令次数为零——所以先全部核完，再交出 Runtime。
  // 预设与档位先解析：想关硬边界、或给出非法档位组合，都在**握手之前**
  // 失败，Host 命令次数为零。
  const assembled = resolvePreset(
    input.preset ?? "model-only",
    input.disable ?? [],
  );
  /*
   * 判据这一相：姿态、权限模式、按模块分组的配置、规则。
   *
   * **全在碰 Host 之前算完。** 非法组合（例如「几乎不问」叠在只读沙箱
   * 上）要在握手之前就失败——那样外部副作用是真的为零，而不是「握过
   * 手之后才发现不该建」。
   */
  const judgement = resolveJudgement(input);
  const { posture, config, rules } = judgement;
  const receipt = await input.host.handshake({ app });
  assertProtocol(receipt.manifest);
  assertCapabilities(receipt.manifest.capabilities, input.require ?? []);
  // 放行声明必须在交出 Runtime 之前落到 Host 上，否则会出现
  // 「Runtime 已 ready 但闸还没设」的空窗。
  await input.host.allowNetwork(input.network ?? DENY_ALL);
  /*
   * 沙箱档也要落到 Host 上，而且**在交出 Runtime 之前**。
   *
   * 不落的话，Host 那侧永远停在最严的默认档——JS 这边以为自己是
   * `workspace-write`，Host 那边照样拒。更要紧的是反过来：档位只活在
   * JS 里的话，「已隔离」就是 JavaScript 自己宣布的，而需求写着这一条
   * 不成立。落下去之后 Host **每一次执行前再核一遍**。
   */
  await input.host.declareSandbox({
    posture: input.posture?.sandbox ?? "read-only",
  });

  /*
   * 按槽解析并冻住。**和 Host 能力求交**——一槽要的能力不在就是
   * `unavailable`，而不是「先装上，用到再说」。
   */
  /*
   * 装配这一相：护栏、按槽的回执、运行默认。
   *
   * 它要**握手回执**才算得出来——槽和 Host 能力求交，缺一样就
   * `unavailable`。所以它排在握手之后，和上面那一相分开。
   */
  const { guardrails, assembly, defaults } = resolveAssemblyPhase(
    input,
    receipt,
  );
  const identity: RuntimeIdentity = {
    app,
    ownerSubjectId: receipt.ownerSubjectId,
    runtimeInstanceId: receipt.runtimeInstanceId,
  };
  let state: RuntimeState = "ready";
  let lastClock: ClockReading = receipt.clockBaseline;
  const report = buildCapabilityReport(
    receipt.manifest.capabilities,
    input.require ?? [],
  );
  const store = new ScopedStorage(input.host.storage, identity);
  const random =
    input.randomSeed === undefined
      ? createSystemRandom()
      : createSeededRandom(input.randomSeed);
  // 关闭时要排空，所以开出去的 Run 都记着。
  const live = new Set<Run>();
  let nextId = 0;
  const resources = createResourceStore(
    () => {
      nextId += 1;
      return `${nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
    },
    config.resource.publish,
    {
      /**
       * 血缘与保留窗口落盘。**元数据即可**——它是一张图，不是正文。
       * 租约不在里面：需求要求重启后重新申明。
       */
      async load() {
        const held = await store.get({ kind: "lineage", id: "graph" });
        if (held === undefined || held.tombstoned) {
          return undefined;
        }
        return held.metadata as unknown as {
          edges: readonly LineageEdge[];
          originals: readonly string[];
          expiries: readonly { id: string; atMs: number }[];
        };
      },
      async save(state) {
        const held = await store.get({ kind: "lineage", id: "graph" });
        await store.commit({
          kind: "lineage",
          id: "graph",
          expectedVersion: held?.version ?? 0,
          metadata: state as unknown as Record<string, unknown>,
        });
      },
    },
  );
  /** 装了哪些文档解析器。**没装就是没有**——不给一个假的。 */
  /**
   * 压缩摘要器：**这一槽 ready 时才有**。
   *
   * 读一次存起来，不在三元里调两遍——调两遍时编译器认不出第二遍已经
   * 判过，而更要紧的是「判的那一份」和「用的那一份」得是同一份。
   */
  const compactorImpl = slotImpl<ContextCompactor>(assembly, input.slots, "context-compaction");
  const documentParsers =
    slotImpl<readonly DocumentParser[]>(assembly, input.slots, "document-parser") ?? [];
  /**
   * 权限快照落盘。**跨重启还在，能按引用取回**——审计正是事后的事。
   */
  const policySnapshots: PolicySnapshotStore = {
    async save(snapshot) {
      const held = await store.get({
        kind: "policy-snapshot",
        id: snapshot.ref.id,
      });
      if (held !== undefined && !held.tombstoned) {
        // 同一份内容同一个引用，已经写过就不用再写。
        return;
      }
      await store.commit({
        kind: "policy-snapshot",
        id: snapshot.ref.id,
        expectedVersion: 0,
        metadata: snapshot as unknown as Record<string, unknown>,
      });
    },
    async load(id) {
      const held = await store.get({ kind: "policy-snapshot", id });
      return held === undefined || held.tombstoned
        ? undefined
        : (held.metadata as unknown as PolicySnapshot);
    },
  };
  const pendingStore = pendingStoreOn(store);
  const effects = createEffectChain({
    pendingStore,
    // 派出权威在 Host 那边。**JS 侧的计数器不算已派出。**
    authority: input.host,
    newId: () => {
      nextId += 1;
      return `${nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
    },
    rules,
    posture,
  });
  /*
   * 落盘失败报到事件账失败那一处去。**不吞**——吞了就等于重启之后
   * 那笔等待悄悄不见了，而链上那一笔副作用还在等一个永远不来的答案。
   */
  effects.pendings.onStoreFailure((id, error) => {
    ledgerFailures.push({
      seq: ledgerFailures.length + 1,
      kind: "pending-store-failed",
      detail: `pending ${id}: ${(error as Error | undefined)?.message ?? "unknown reason"}`,
    });
  });
  const workspace = createWorkspace({
    host: input.host,
    defaultPosture: posture.sandbox,
    defaultIgnored: config.context.ignored,
  });
  const tools = createToolCatalog();
  const systemTools = resolveSystemTools({ assembled });
  const protocols = assembleProtocols(
    slotImpl<Parameters<typeof assembleProtocols>[0]>(assembly, input.slots, "model-protocol"),
  );
  const selectAdapter = protocols.select;
  const speaks = protocols.speaks;
  /**
   * Runtime 级的工具执行器。**`startAgentRun` 还能按次覆盖它。**
   *
   * 不给就用内置那套系统工具执行器。
   */
  const runtimeToolRunner = slotImpl<ToolRunner>(assembly, input.slots, "tool-executor");

  const models = createModelCatalog(() => {
    nextId += 1;
    return `${nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
  }, speaks);
  // 协议名单在装配根落一次。加一个协议 = 往 `slots["model-protocol"].impl` 里放一份
  // adapter；Session、Run、Agent 循环一行都不用改。
  /**
   * 工具调用器**只在这里建**。
   *
   * 之前公开入口和 Agent 循环各建一份，接钩子的时候两边都漏了——
   * 一个必须发生的检查，只有在唯一的构造点上才谈得上「一定接上」。
   */
  /**
   * 抓一页公开网页。**走的是同一条出网路径**，只是通道标成 `web`
   * ——地址闸、只认 https、重定向换来源要拒，这几条判据在出网那一侧
   * 只有一份，不在这儿再写一遍。
   *
   * 出网放行没开 `web` 的话，`prepareModelNetwork` 自己就拒了。
   *
   * 提成一个函数是因为**摄资料也要它**：两处各写一遍的话，其中一处
   * 的截断上界迟早会和另一处不一样。
   */
  const fetchPageHere = async (
    url: string,
  ): Promise<{ readonly text: string; readonly truncated: boolean }> => {
    const handle = await input.host.prepareModelNetwork({
      channel: "web" as const,
      endpoint: url,
      // 公开网页没有钥匙——**不给一把**，也不加任何认证头。
      body: new Uint8Array(0),
      timeoutMs: 15_000,
      connectTimeoutMs: 5_000,
      authScheme: "none" as const,
    });
    const cap = config.tool.observation.maxBytes;
    let text = "";
    let truncated = false;
    await input.host.executeModelNetwork({
      handle,
      onFrame: (chunk) => {
        /*
         * **每一块之后就截**，不是攒完再截。
         *
         * 攒完再截的话，一个两 GB 的页面会先被整个吃进内存——输出看着
         * 是对的，进程已经没了。正文是对方给的，长度不由我们说了算。
         *
         * 峰值因此是 `cap` 加一块，而不是整页。
         */
        text += chunk;
        truncated = truncated || text.length > cap;
        text = text.slice(0, cap);
      },
    });
    return { text, truncated };
  };

  /**
   * 系统工具执行器**共有的那几样**。
   *
   * 之前公开入口和 Agent 循环各建一份，于是接网页抓取的时候只接上了
   * 一边——**一个必须接上的东西，只有在唯一的构造点上才谈得上「一定
   * 接上」**。这个函数就是那个点。
   *
   * 跑起来才有的那几样（子任务派出、编排面、技能调用）不在这里：它们
   * 要冻住的配方和当前 Session，公开入口拿不到。
   */
  const sharedSystemToolDeps = (at: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly ignore: IgnoreRules;
  }) => ({
    workspace,
    rootRef: at.rootRef,
    mutator: runtime.createMutator({
      rootRef: at.rootRef,
      mode: "build" as const,
    }),
    pendings: effects.pendings,
    ignore: at.ignore,
    now: () => runtime.readClock(),
    /*
     * 抓一页公开网页。**走的是同一条出网路径**，只是通道标成 `web`
     * ——地址闸、只认 https、重定向换来源要拒，这几条判据在出网那一侧
     * 只有一份，不在这儿再写一遍。
     *
     * 出网放行没开 `web` 的话，`prepareModelNetwork` 自己就拒了。
     */
    fetchPage: fetchPageHere,

    /**
     * 读一张图片，**字节留在 Host 里**，只把引用交出去。
     *
     * 走的是和本机吸入同一条路：`adoptHostBytes` 收下、`publishHostBytes`
     * 发布。字节一次都没进过 JavaScript 的域代码，也不在任何事件或
     * 回执里。
     */
    readImage: async (path: string) => {
      const head = await input.host.readBytes({
        rootRef: at.rootRef,
        path,
        offset: 0,
        length: 1,
      });
      if (
        head.mediaType === undefined ||
        !head.mediaType.startsWith("image/")
      ) {
        /*
         * **认不出就拒**，不猜。
         *
         * 猜错了下游会按错的类型编码，而一张认不出的图片比一张被当成
         * PNG 的 JPEG 好处理——前者能被发现，后者只会在很远的地方炸。
         */
        throw createPrologueError(
          "WORKSPACE_READ_FAILED",
          `That file is not a supported image (${head.mediaType ?? "unrecognised type"}).`,
        );
      }
      const ref = resources.adoptHostBytes(
        {
          // 字节在 Host 里，这里只记它在哪、多大、是什么。
          stageId: `image:${at.rootRef.id}:${path}`,
          byteLength: head.totalBytes,
          digest: head.digest,
          label: path,
          mediaType: head.mediaType,
        },
        async (offset: number, length: number) => {
          const part = await input.host.readBytes({
            rootRef: at.rootRef,
            path,
            offset,
            length,
          });
          return {
            bytes: part.bytes,
            done: offset + part.bytes.byteLength >= part.totalBytes,
          };
        },
        // 磁盘上的原文件不归资源账管——**回收不删用户的文件**。
        async () => undefined,
      );
      resources.publishHostBytes(ref);
      return {
        ref: ref.id,
        mediaType: head.mediaType,
        byteLength: head.totalBytes,
      };
    },
  });

  const buildInvoker = (): ToolInvoker =>
    createToolInvoker({
      /*
       * **在这里冻一份。**
       *
       * 每次建调用器都拍一份新快照，所以一次 Run 从头到尾用的是它开跑
       * 那一刻的定义；登记表后来怎么改，都改不动正在跑的这一次。
       */
      catalog: tools.freeze(),
      effects,
      resources,
      observation: config.tool.observation,
      allowed: systemTools,
      hooks,
      /*
       * `none` 档的工具靠它区分两次调用。
       *
       * 不给的话，两个参数一样的 `none` 工具会算出同一个指纹，第二次
       * 撞上派出栅栏——而 `none` 的意思恰恰是「每次都是新的一笔」。
       */
      newNonce: () => {
        nextId += 1;
        return `${nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
      },
    });

  /**
   * 挂附件时的血缘核对。
   *
   * **只有这一份。** 原来两处各写一遍同样的闭包（Session 那条路一份、
   * Agent 那条路一份）——占位串的随机段得走 Runtime 的随机源，而
   * **固定串意味着消息正文里写上同一串就能把图片替到那里去**。两份
   * 各写一遍的东西，改一处忘一处时不会有任何提示，而这一处忘了是个
   * 安全洞。
   */
  const bindAttachmentsHere = (
    bindings: readonly ResourceBinding[],
    nowMs: number,
  ): BoundAttachments =>
    bindAttachments({
      store: resources,
      bindings,
      nonce: random.nextBelow(0xffffffff).toString(36),
      nowMs,
    });

  // 没人接的事件账失败。**至少留在这里问得出来**，不彻底消失。
  const ledgerFailures: AuditEntry[] = [];
  // 跨次预算。**一个 Runtime 一本账**——每条 Session 一本就不叫「跨次」了。
  const usage = createUsageLedger(config.model.tokenBudget);
  // 钩子总线。**一条总线，接在工具那道门上**——不另开一条写文件的链。
  /**
   * 钩子总线。**App 换得掉**——进程内、子进程、HTTP 是三种投法。
   * 换掉它不改「钩子只能加严」那条，那是笼子。
   */
  const hooks = slotImpl<HookBus>(assembly, input.slots, "hook-transport") ?? createHookBus();
  const skills = createSkillRegistry();
  const mcp = createMcpRegistry();
  /**
   * 连着的那几条 MCP 会话。**留住是为了让调用走同一条管子**——每次
   * 调用重连一遍的话，stdio 那边等于每次起一个新进程，对方的会话状态
   * 全丢，而 HTTP 那边则是每次白握一次手。
   */
  const mcpSessions = new Map<string, McpStdioSession | McpHttpSession>();

  /**
   * 真的把一次 `tools/call` 发出去。
   *
   * 到这一步，名字、版本、形状和副作用链都已经过完了——这里只负责
   * 发。**连接不在就是不在**：报出来，不假装成功。
   */
  /**
   * 只观察那几个点上的触发。
   *
   * **地板取 `allow`**：这几个点没有一笔待批的副作用可以求值——它们
   * 不是「要不要放这一笔出去」，而是「这件事发生了 / 要发生了」。
   * 钩子仍然只能加严：说 `deny` 就是挡住。
   */
  const fireObserved = async (
    event: "prompt-submit" | "compaction-before" | "compaction-after" | "subagent-start" | "subagent-end",
    payload: unknown,
  ): Promise<{ blocked: boolean; why: string | undefined; rewritten: unknown }> => {
    const held = await hooks.fire(
      { event, input: payload },
      { outcome: "allow", reason: "rule-allow", source: "runtime" } as never,
    );
    return {
      blocked: held.outcome === "deny",
      why: held.notes.find((one) => one.kind === "deny")?.why,
      rewritten: held.rewritten,
    };
  };

  /**
   * 那条连接的活会话。**没连上就是没连上**——一份过期快照看起来和
   * 活的一模一样，而按它读回来的东西会被当成「现在那边就是这样」。
   */
  const liveMcp = (connectionId: string): McpStdioSession | McpHttpSession => {
    const session = mcpSessions.get(connectionId);
    if (session === undefined) {
      throw createPrologueError(
        "MCP_NOT_CONNECTED",
        `There is no live connection to "${connectionId}"; nothing was read.`,
      );
    }
    return session;
  };

  /**
   * 把一条活会话包成资料那一册要的那个口。
   *
   * stdio 和 HTTP 两种管子，**话是同一套**——所以这里只挑管子，不
   * 在两边各写一遍怎么问。
   */
  const mcpResourcePort = (session: McpStdioSession | McpHttpSession): McpResourcePort => ({
    listResources: async () => ({
      resources: await listResourcesOn(session as McpStdioSession),
      dropped: 0,
    }),
    readResource: async (_ref, uri) => readResourceOn(session as McpStdioSession, uri),
    listPrompts: async () => ({
      prompts: await listPromptsOn(session as McpStdioSession),
      dropped: 0,
    }),
    getPrompt: async (_ref, name, args) =>
      getPromptOn(session as McpStdioSession, name, args),
  });

  const callMcpTool = async (input: {
    readonly connection: string;
    readonly tool: string;
    readonly args: Readonly<Record<string, unknown>>;
  }): Promise<string> => {
    const session = mcpSessions.get(input.connection);
    if (session === undefined) {
      throw createPrologueError(
        "MCP_NOT_CONNECTED",
        `There is no live connection to "${input.connection}"; nothing was sent.`,
      );
    }
    if ("close" in session) {
      // stdio：那一侧自己有一条现成的路。
      return callOverStdio(session, input.tool, input.args);
    }
    const held = readToolResult(
      await session.request((id) => callToolRequest(id, input.tool, input.args)),
    );
    if (held.isError) {
      // **跑成了但结果是失败**，和传输失败不是一回事。
      throw createPrologueError("MCP_CALL_FAILED", `That MCP tool reported a failure: ${held.text}`);
    }
    return held.dropped > 0
      ? `${held.text}\n(${held.dropped} non-text block(s) were not read)`
      : held.text;
  };
  // 派出深度与并发。**递归会把机器打满**，所以超限稳定失败。
  const subagents = createSubagentTracker(config.orchestration.subagent);
  /**
   * 已经派出去的那几个子运行。**一台 Runtime 一本**——同一个幂等键
   * 在哪一次 Run 里派出都只出一个。
   */
  const subagentRegistry = createSubagentRegistry({
    newId: () => {
      nextId += 1;
      return `sub-${nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
    },
    now: async () => (await input.host.readClock()).monotonicMs,
    // 等待要睡一小会儿再看一眼。**只有这一处用定时器**，
    // 时刻本身仍然走 Host 的钟。
    sleep: (ms: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, ms)),
  });
  /**
   * 这台 Runtime 上建过或打开过的 Session。
   *
   * 投递用它判「收件人存在且有权」。**按身份隔离的存储已经保证了
   * 打不开别人的 Session**，所以这里只需要「见过没见过」。
   */
  const knownSessions = new Set<string>();
  /**
   * 这一次进程里开着、还没走到终态的 Run。
   *
   * **只认得这一次进程里开过的那些**：Run 活在内存里，上一次那些
   * 从这里看不见。跨重启那一半在会话的事件账上——谁在那之后没写
   * 终态就是没结束。这里不猜，只报自己知道的。
   */
  const liveRuns = new Map<
    string,
    { session: string | undefined; startedAtMs: number }
  >();
  const domainId = (): string => {
    nextId += 1;
    return `${nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
  };
  /**
   * Goal 落盘。
   *
   * **跨进程还在**是这一册的完成门：一张只活在内存里的 Goal 表，重启
   * 之后人昨天定下的目标就没了。装配根在这里把真的那份存储接上去，
   * `orchestration` 那一侧只认一个窄口（不然两个模块会成环）。
   */
  const goals = createGoalRegistry(
    createRegistryStore<StoredGoal>({ store, kind: "goals" }),
  );
  /** 任务图落盘。**跨进程还在**是这一册的完成门，理由同 Goal。 */
  const boards = createTaskBoardStore(
    domainId,
    createRegistryStore<StoredBoard>({ store, kind: "taskboards" }),
  );
  /**
   * 投递只在**同一个 App 主人**内。收件人必须是这台 Runtime 上活着的
   * Session——不存在、已关、越权都在发出前拒绝，不入队再退。
   */
  /**
   * 终态通知。**引擎发**，App 只决定弹不弹。
   *
   * 档位走配置（默认关）；落点是 App 传进来的那个进程内回调——
   * 任意网址在 `notify` 那一侧就拒了，这里没有第二条路。
   */
  const notifier = createNotifier({
    level: config.delivery.notify,
    ...(input.onRunSettled === undefined ? {} : { sink: input.onRunSettled }),
    onFailure: (error: unknown) => {
      /*
       * **通知发不出去不改 Run 的终态。**
       *
       * 记进审计，和落账失败同一条路——那件事同样是「附加物没做成」，
       * 而不是「这一跑没做成」。
       */
      try {
        input.audit?.record({
          kind: "notify-failed",
          seq: 0,
          detail: (error as { message?: string } | undefined)?.message ?? "notify failed",
          code: (error as { code?: string } | undefined)?.code ?? "NOTIFY_SINK_UNTYPED",
        });
      } catch {
        // 落点坏了不是业务失败。
      }
    },
  });

  const delivery = createDeliveryBox({
    newId: domainId,
    // 这台 Runtime 上建过或打开过的 Session 才收得到信。
    // **一个从没见过的引用不该收信**——那要么是打错了，要么是别的应用的。
    canReceive: (session) => knownSessions.has(session.id),
    limits: config.delivery,
  });
  const characters = createCharacterRegistry({
    // **内置目录 App 可以整份关掉**——不强制产品人格。
    includeBuiltIns: config.character.includeBuiltIns,
  });
  const memory = createMemoryStore({
    newId: domainId,
    ...(input.vectorRecall === undefined ? {} : { vector: input.vectorRecall }),
    /*
     * 记忆落盘。**存法和 Goal / 任务图同一份合同**——作用域进 key、
     * 墓碑不算删、真删按密钥作废，那几样在 `registry-store` 里只有一份。
     */
    store: createRegistryStore<StoredMemory>({ store, kind: "memories" }),
  });
  const memoryInbox = createExtractionInbox({
    store: memory,
    newId: domainId,
    // **默认关。** 悄悄记是这一块点名要挡的事。
    enabled: config.memory.extraction,
  });
  const artifacts = createArtifactRegistry({
    newId: domainId,
    // 资产登记表落盘。**存法和上面几张表同一份合同。**
    store: createRegistryStore<StoredArtifact>({ store, kind: "artifacts" }),
  });
  const sources = createSourceRegistry();
  const collections = createCollectionRegistry({ store, mintRef });
  const functions = createFunctionRegistry();
  /**
   * 函数引擎的模型往返**接在同一套 Session / Run 上**。
   *
   * 它开一个临时 Session 打一次模型，然后把整段文本交回去校验。
   * 另写一条循环就等于让取消、终态、回放、对账各有两份实现——
   * 迟早对不上。
   */
  const functionEngine = createFunctionEngine({
    registry: functions,
    /**
     * 尝试账落盘。**崩溃之后要问得出「准备没准备、派出没派出」**——
     * 只记「成功了没有」的话，崩在派出和回执之间的那一次看起来像
     * 从没发生过，而它可能已经花了钱。
     */
    attempts: {
      async load() {
        const page = await store.list({ kind: "function-attempt" });
        return page.records
          .filter((one) => !one.tombstoned)
          .map((one) => one.metadata as unknown as FunctionAttempt);
      },
      async save(attempt) {
        const held = await store.get({
          kind: "function-attempt",
          id: attempt.idempotencyKey,
        });
        await store.commit({
          kind: "function-attempt",
          id: attempt.idempotencyKey,
          expectedVersion: held?.version ?? 0,
          metadata: attempt as unknown as Record<string, unknown>,
        });
      },
    },
    now: async () => (await runtime.readClock()).wallTimeMs,
    call: async (call) => {
      const session = await createSession(sessionDeps(), { ephemeral: true });
      const run = await session.startRun({
        protocol: call.protocol,
        endpoint: call.endpoint,
        model: call.model,
        credentialRef: call.credentialRef,
        messages: [{ role: "user", text: call.text }],
        ...(call.params === undefined ? {} : { params: call.params }),
        ...(call.timeoutMs === undefined ? {} : { timeoutMs: call.timeoutMs }),
      });
      let text = "";
      const terminal = await new Promise<ModelEvent>((resolve) => {
        run.subscribe((event) => {
          if (event.type === "text-delta") {
            text += event.text;
          }
          if (
            event.type === "completed" ||
            event.type === "failed" ||
            event.type === "cancelled"
          ) {
            resolve(event);
          }
        });
      });
      return { runRef: run.ref, text, terminal };
    },
  });

  const sessionDeps = () => ({
    branchSummaryChars: config.session.branchSummaryChars,
    /*
     * 生成分支摘要和压缩共用一个摘要器：两件事要的是同一样东西
     * ——「把一长段对话收成一小段」。分两个槽只会让装配的人挂两遍
     * 同一份实现，然后有一天只更新其中一份。
     */
    ...(compactorImpl === undefined ? {} : { summariseBranch: compactorImpl }),
    host: input.host,
    assembled,
    store,
    selectAdapter,
    usage,
    /**
     * 事件账落不下去时报出来。**不吞**——吞了就等于「重启后回放不了，
     * 而没人知道为什么」。
     *
     * App 挂了 sink 就走 sink；没挂就落到 `unhandledLedgerFailures`，
     * 让它至少在这个 Runtime 上问得出来，而不是彻底消失。
     */
    onLedgerFailure: (runRef: ExactRef<"run">, error: unknown) => {
      const entry: AuditEntry = {
        kind: "ledger-write-failed",
        seq: 0,
        detail: `run ${runRef.id}`,
        code:
          (error as { code?: string } | undefined)?.code ??
          "STORAGE_WRITE_FAILED",
      };
      ledgerFailures.push(entry);
      // 审计挂了不改变业务结果，所以它自己抛也不能往上传。
      try {
        input.audit?.record(entry);
      } catch {
        // 落点坏了不是业务失败。上面那份账仍然记住了这件事。
      }
    },
    /**
     * 终态告诉 App。**引擎发**，App 只决定弹不弹。
     *
     * 从事件账最后那一条读收场：Run 自己的状态机不外露，而账上那一条
     * 正是它写的——两处各判一次的话，判据会有两份。
     */
    onRunSettled: (settled: {
      readonly sessionRef: ExactRef<"session">;
      readonly runRef: ExactRef<"run">;
      readonly state: TerminalRunState;
      readonly events: readonly ModelEvent[];
    }) => {
      /*
       * 收场**由 Run 的状态机说**，不是从事件里再猜一遍。
       *
       * 猜的话判据就有两份，而只有那一份看得见状态转换。这张表因此
       * 这张表因此是**全的**：用 `switch` 而不是查表，是因为查表在
       * `noUncheckedIndexedAccess` 下要么多一个 `| undefined`、要么
       * 靠一次断言把它盖掉——两样都让「少一种 tsc 会说话」变成假的。
       *
       * **`tripped` 是护栏绊停，不是熔断。** 熔断发的是
       * `circuit-tripped`，而那一条**刻意不是终态**——循环那边写着
       * 「既不是完成也不是失败，会话留着，人给新指示之后接着跑」。
       * 所以这一版里熔断不触发通知；分册说它算终态，那一处对不上，
       * 记在分册里了。
       */
      const outcome = ((state: TerminalRunState): TerminalOutcome => {
        switch (state) {
          case "completed":
            return "completed";
          case "failed":
            return "failed";
          case "cancelled":
            return "cancelled";
          case "tripped":
            return "guardrail";
        }
      })(settled.state);
      const last = settled.events[settled.events.length - 1];
      void notifier.settled({
        runRef: settled.runRef,
        sessionRef: settled.sessionRef,
        outcome,
        // **只带错误码，不带错误正文**——正文不该经通知这条路搬出去。
        ...(last?.type === "failed" ? { reason: last.error.code } : {}),
      });
    },
    bindAttachments: bindAttachmentsHere,
    assertBindable: (binding: ResourceBinding) =>
      resources.assertUsableAs(binding.ref, binding.as),
    track: (run: Run) => live.add(run),
    // id 走 Runtime 的随机源加一个进程内计数器：种子下可复现，
    // 同一个 Runtime 内不会撞。**不编码时间**——领域不直取系统时钟。
    newId: () => {
      nextId += 1;
      return `${nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
    },
  });
  // 把已发布的血缘和保留窗口读回来。**不读就等于每次重启血缘都是空的**
  // ——一份预览会因为「找不到父母」被判成断链，明明它的原件还在。
  await resources.hydrate();
  // 尝试账也读回来：崩溃之后「派出没派出」要问得出来。
  await functionEngine.hydrate();
  // **重启后先把 Goal 读回来**，否则这张表只剩这个进程里发生过的。
  await goals.hydrate();
  await artifacts.hydrate();
  await boards.hydrate();

  /**
   * 回退用的那份写入口。
   *
   * **档位按 `build`**，不是按模型当前那个模式。模式是拴模型的绳子——
   * 「这一轮只准看不准改」说的是模型；而回退是**人**按下去的，人不该
   * 因为上一轮 Agent 跑在 plan 里就回不了自己的文件。
   *
   * 这不是放宽：`resolveModeLimits` 求的是模式 ∩ Runtime 姿态 ∩ 装配，
   * 所以一份 `read-only` 的根照样拒，规则那一关也照样过。松掉的只有
   * 「模型这一轮能干什么」这一项，而这一笔本来就不是模型干的。
   */
  const rewindMutator = (
    rootRef: ExactRef<"authorized-root">,
    sessionId: string,
  ): RewindWorkspacePort =>
    runtime.createMutator({ rootRef, mode: "build", sessionId });

  /** 一条会话所有已终态的账，**按发生顺序**。回退按它排。 */
  const ledgersOf = async (
    session: Session,
  ): Promise<readonly LedgerSlice[]> => {
    const out: LedgerSlice[] = [];
    for (const run of await session.terminalRuns()) {
      out.push({ run, events: await session.replay(run) });
    }
    return out;
  };

  const runtime: Runtime = {
    get identity() {
      return identity;
    },
    get state() {
      return state;
    },
    get capabilities() {
      return receipt.manifest.capabilities;
    },
    get usage() {
      return usage.budget;
    },

    get ledgerFailures() {
      return [...ledgerFailures];
    },

    get capabilityReport() {
      return report;
    },
    assembly,
    defaults,
    get assembled() {
      return assembled;
    },
    get store() {
      // 落盘要 Host 真有存储。没有就在这里失败，外部副作用为零，
      // 而不是给一个假装能落盘的视图。
      assertReady(state);
      assertCapability(report, "storage", "Local persistence");
      return store;
    },
    get random() {
      return random;
    },
    get models() {
      return models;
    },
    beginIntake(rootRef: ExactRef<"authorized-root">): IntakeBatch {
      assertAssembled(assembled, "workspace", "Taking in local files");
      return beginIntake({
        intake: input.host.intake,
        store: resources,
        rootRef,
        newId: () => {
          nextId += 1;
          return `stage-${nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
        },
        limits: config.resource.intake,
        resourceLimits: DEFAULT_RESOURCE_LIMITS,
      });
    },

    get hooks() {
      return hooks;
    },

    get skills() {
      assertAssembled(assembled, "agent", "Registering a skill");
      return skills;
    },

    get mcp() {
      return mcp;
    },

    get goals() {
      return goals;
    },

    get boards() {
      return boards;
    },

    get delivery() {
      return delivery;
    },

    get characters() {
      return characters;
    },

    get memory() {
      return memory;
    },

    get memoryInbox() {
      return memoryInbox;
    },

    get artifacts() {
      return artifacts;
    },

    get sources() {
      return sources;
    },

    async ingestWebPage({ ref, url, onProgress }) {
      return ingestWebPage({
        registry: sources,
        ref,
        url,
        // **同一条出网路径**：这里不另开一个抓页面的口子。
        fetch: fetchPageHere,
        ...(onProgress === undefined ? {} : { onProgress }),
      });
    },

    async discoverSkillsIn(
      rootRef: ExactRef<"authorized-root">,
      options: { readonly dirs?: readonly string[] } = {},
    ): Promise<DiscoveryIndex> {
      assertReady(state);
      assertAssembled(assembled, "workspace", "Discovering skills");
      const reader = workspace.reader(rootRef, workspace.ignoreFor(rootRef));
      return discoverSkills({
        maxSummaryChars: config.skill.maxSummaryChars,
        // **唯一的入口是「读」。** 结构上就跑不了 payload。
        read: async (dir) => {
          const listed = await reader.list({ path: dir });
          const files: { path: string; text: string }[] = [];
          for (const entry of listed.entries) {
            // 一层子目录：约定是 `<dir>/<名字>/SKILL.md`。
            if (entry.kind === "dir") {
              const inner = await reader.list({ path: entry.path });
              for (const child of inner.entries) {
                if (
                  child.kind === "file" &&
                  /(?:^|\/)SKILL\.md$/i.test(child.path)
                ) {
                  files.push({
                    path: child.path,
                    text: (await reader.read({ path: child.path })).text,
                  });
                }
              }
            } else if (/(?:^|\/)SKILL\.md$/i.test(entry.path)) {
              files.push({
                path: entry.path,
                text: (await reader.read({ path: entry.path })).text,
              });
            }
          }
          return files;
        },
        ...(options.dirs === undefined ? {} : { dirs: options.dirs }),
        // 遵守忽略规则：被忽略的依赖目录里那些 SKILL.md 不出现。
        // **和这一份根上其他所有读用同一份快照**——发现和搜索看见
        // 不同的世界，就说不清模型到底能看见哪些文件了。
        ignore: workspace.ignoreFor(rootRef),
      });
    },

    async ingestSourceFrom(request): Promise<IndexBuild> {
      assertReady(state);
      assertAssembled(assembled, "workspace", "Ingesting a source");
      const reader = workspace.reader(
        request.rootRef,
        workspace.ignoreFor(request.rootRef),
      );
      const dir = request.dir ?? ".";
      const listed = await reader.list({ path: dir });
      const chunks = [];
      for (const entry of listed.entries) {
        if (entry.kind !== "file") {
          continue;
        }
        const path = entry.path;
        try {
          const file = await reader.read({ path });
          // 出处就是根内的相对路径。**不带绝对路径**——那是 Host 的内部事实。
          chunks.push({ id: path, text: file.text, origin: path });
        } catch {
          // 读不了的（二进制、太大、符号链接逃逸）跳过。
          // 它们进不了索引，但**不该让整次摄入失败**。
        }
      }
      return sources.build({ ref: request.sourceRef, chunks });
    },

    async readMcpResource({ ref, uri, limits }) {
      assertReady(state);
      const session = liveMcp(ref.id);
      return readMcpResource({
        connection: mcp.list().find((one) => one.ref.id === ref.id) as never,
        capabilities: session.capabilities,
        port: mcpResourcePort(session),
        uri,
        /*
         * 大正文进资源库，**不进事件账**。
         *
         * 标成不可信来源：这一段是外部服务给的，而资源那一册按来源
         * 决定它接下来能不能被当成指令读。
         */
        sink: ({ label, mimeType, text }) => {
          const bytes = new TextEncoder().encode(text);
          const stage = resources.stage({
            mediaKind: "text",
            byteLength: bytes.byteLength,
            label: `mcp:${ref.id} ${label}${mimeType === undefined ? "" : ` (${mimeType})`}`,
          });
          stage.write(bytes);
          return stage.publish().ref;
        },
        ...(limits === undefined ? {} : { limits }),
      });
    },

    async readMcpPrompt({ ref, name, args }) {
      assertReady(state);
      const session = liveMcp(ref.id);
      const listed = await mcpResourcePort(session).listPrompts(ref);
      const spec = listed.prompts.find((one) => one.name === name);
      if (spec === undefined) {
        /*
         * **对方没有这一份就说没有。**
         *
         * 编一份空形状出来的话，参数校验会全过——而那正是「参数按
         * 它自己声明的形状校验」要挡的事。
         */
        throw createPrologueError(
          "MCP_PROMPT_ARGUMENTS_INVALID",
          `That server has no prompt called "${name}".`,
        );
      }
      return readMcpPrompt({
        connection: mcp.list().find((one) => one.ref.id === ref.id) as never,
        capabilities: session.capabilities,
        port: mcpResourcePort(session),
        spec,
        args: args ?? {},
      });
    },

    adoptMcpTools(ref: ExactRef<"mcp-connection">): readonly string[] {
      assertReady(state);
      // 快照取不到就在这里失败——**断开的连接并不进目录**，
      // 那会让一批调不通的工具出现在模型眼前。
      const snapshot = mcp.snapshotOf(ref);
      const adopted: string[] = [];
      for (const registration of toolRegistrationsFrom(snapshot, {
        timeoutMs: DEFAULT_TOOL_LIMITS.maxTimeoutMs,
      })) {
        // 已经在的就更新——对方改了形状，版本跟着变。
        if (tools.get(registration.name) !== undefined) {
          tools.update(registration);
        } else {
          tools.register(registration);
        }
        adopted.push(registration.name);
      }
      return adopted;
    },

    get collections() {
      return collections;
    },

    async migrate(request): Promise<MigrateReceipt> {
      return migrateCollection({ store, ...request });
    },

    get functions() {
      assertAssembled(
        assembled,
        "typedFunction",
        "Registering a function contract",
      );
      return functions;
    },

    get runFunction() {
      assertAssembled(assembled, "typedFunction", "Running a function");
      return functionEngine.run;
    },

    get replayFunction() {
      assertAssembled(
        assembled,
        "typedFunction",
        "Replaying a function result",
      );
      return functionEngine.replay;
    },

    get inspectFunction() {
      assertAssembled(
        assembled,
        "typedFunction",
        "Inspecting a function attempt",
      );
      return functionEngine.inspect;
    },

    usageEntries(request): readonly UsageEntry[] {
      return usage.entries(request);
    },

    get resources() {
      return resources;
    },

    get resourceLeases() {
      /*
       * **就是资源库自己那一本账**，不另开一本。
       *
       * 两本的话，一边说「还有人握着」另一边照样作废——而作废是按
       * 密钥来的，不可逆。
       *
       * 租约由**引用方**申明，而且不落盘：一个重启后还生效的租约会
       * 替一个已经不存在的持有者把东西留住。
       */
      return resources.life;
    },

    async parseDocument(request): Promise<{
      readonly ref: ExactRef<"resource">;
      readonly text: string;
      readonly truncated: boolean;
      readonly pages: number | undefined;
    }> {
      assertReady(state);
      assertAssembled(assembled, "workspace", "Parsing a document");
      /*
       * **能力检查在读字节之前。**
       *
       * 读完再说不认识，白读了一份可能几十兆的文件——而「解析次数
       * 为零」的承诺里，那一次读也该是零。
       */
      const bytes = await input.host.readBytes({
        rootRef: request.rootRef,
        path: request.path,
        offset: 0,
        length: 1,
      });
      if (bytes.mediaType === undefined) {
        // **认不出类型就不猜。** 猜错了解析器会把一份别的东西当成
        // PDF 读，而读出来的「文本」看起来像文本。
        throw createPrologueError(
          "RESOURCE_PARSER_UNAVAILABLE",
          `This build cannot tell what kind of file "${request.path}" is; nothing was parsed.`,
        );
      }
      const parser = pickParser(documentParsers, bytes.mediaType);

      const whole = await input.host.readBytes({
        rootRef: request.rootRef,
        path: request.path,
        offset: 0,
        length: bytes.totalBytes,
      });
      const parsed = await parseDocument({
        parser,
        bytes: whole.bytes,
        mediaType: bytes.mediaType,
        limits: config.resource.parse,
      });

      /*
       * 结果**发布成派生资源**，挂上血缘：它是从哪一份原件来的，
       * 事后查得到。原件先收进来——不然这条派生边没有父亲可挂。
       */
      const originalRef = resources.adoptHostBytes(
        {
          // 原件的字节**留在 Host 里**：一份四十页的 PDF 不该为了挂
          // 一条血缘边被整个搬进 JavaScript。
          stageId: `document:${request.rootRef.id}:${request.path}`,
          byteLength: whole.totalBytes,
          digest: whole.digest,
          label: request.path,
          mediaType: bytes.mediaType,
        },
        async (offset: number, length: number) => {
          const chunk = await input.host.readBytes({
            rootRef: request.rootRef,
            path: request.path,
            offset,
            length,
          });
          return {
            bytes: chunk.bytes,
            done: offset + chunk.bytes.byteLength >= chunk.totalBytes,
          };
        },
        // 磁盘上的原文件不归资源账管——**回收不删用户的文件**。
        async () => undefined,
      );
      resources.publishHostBytes(originalRef);

      const text = new TextEncoder().encode(parsed.text);
      // 抽出来的文本是**产出**不是预览：预览那一档是「同一份东西的
      // 另一种看法」，而这一份是从原件里取出来的新东西。
      const stage = resources.stageDerived(
        {
          mediaKind: "text",
          byteLength: text.byteLength,
          label: `${request.path} (text)`,
        },
        { parent: originalRef, kind: "output" },
      );
      stage.write(text);
      const handle = stage.publish();
      return {
        ref: handle.ref,
        text: parsed.text,
        truncated: parsed.truncated,
        pages: parsed.pages,
      };
    },

    async collectResources(): Promise<CollectReceipt> {
      assertReady(state);
      /*
       * **过了保留窗口、又没人握着的，按密钥作废。**
       *
       * 作废的是密钥不是字节：字节可能已经被 Host 摊到别处（页缓存、
       * 备份），删一遍删不干净；密钥没了，剩下的那些字节谁也拼不回来。
       *
       * 有人还握着的**留下**——租约的意思就是「我还要用」。
       */
      const now = await runtime.readClock();
      return resources.life.collect({
        nowMs: now.wallTimeMs,
        purge: (ref: ExactRef<"resource">) => resources.revoke(ref),
      });
    },
    async listOpenWork(): Promise<OpenWorkReport> {
      assertReady(state);
      return listOpenWork({
        async runs() {
          /*
           * 没走到终态的 Run。
           *
           * **这台 Runtime 只认得这一次进程里开过的那些**——Run 活在
           * 内存里，重启之后上一次那些从这里看不见。真正的跨重启那
           * 一半在会话的事件账上（`observability/event-log`），谁在那
           * 之后没写终态就是没结束。这里不猜，只报自己知道的。
           */
          return [...liveRuns.entries()].map(([id, held]) => ({
            kind: "run" as const,
            id,
            origin: {
              session: held.session,
              fingerprint: undefined,
              startedAtMs: held.startedAtMs,
            },
            why: `run ${id} has not reached a terminal state`,
          }));
        },
        async pendings() {
          const held = await runtime.restorePendings();
          return held.map((one) => ({
            kind: "pending" as const,
            id: one.ref.id,
            origin: {
              session: undefined,
              fingerprint: one.effectRef?.id,
              // 等待没记「什么时候开的」，记的是「什么时候过期」。
              // **不倒推一个开始时刻**——那个数会看起来像真的。
              startedAtMs: undefined,
            },
            why: one.why,
          }));
        },
        async effects() {
          /*
           * 已经派出、结果未知的那些。
           *
           * **状态由副作用链自己记**，而它是在 Host 报了「结果未知」
           * 之后才标成这一档的——JS 这一侧只知道「我发出去了」，
           * 知不知道对方收没收到只有 Host 说得清。
           */
          return effects.openEffects().map((one) => ({
            kind: "effect" as const,
            id: one.ref.id,
            origin: {
              session: undefined,
              fingerprint: one.proposal.inputFingerprint,
              startedAtMs: undefined,
            },
            why: `${one.proposal.summary} was dispatched but its outcome is unknown`,
          }));
        },
      });
    },

    async restorePendings() {
      assertReady(state);
      return effects.pendings.restore(await runtime.readClock());
    },

    get effects() {
      assertReady(state);
      return effects;
    },
    get posture() {
      return posture;
    },
    get tools() {
      return tools;
    },
    get systemTools() {
      return systemTools;
    },
    createToolInvoker(): ToolInvoker {
      assertReady(state);
      return buildInvoker();
    },
    createSystemToolRunner(rootRef: ExactRef<"authorized-root">): ToolRunner {
      assertReady(state);
      assertAssembled(assembled, "workspace", "Running a system tool");
      /**
       * 这一份执行器**不带派子 Agent 和调用 Skill**。
       *
       * 不是漏了：那两件事的权限岛必须 ⊆ **父亲这一次冻住的名单**，
       * 而在一次 Run 之外根本没有「父亲」可以求交。给一个默认宽的父亲
       * 就是扩权；给一个空的父亲则永远失败。所以它们在这里明确不可用，
       * 理由写清楚——真正能派的是 `startAgentRun` 里那一份。
       */
      return createSystemToolRunner({
        ...sharedSystemToolDeps({
          rootRef,
          ignore: workspace.ignoreFor(rootRef),
        }),
        // MCP 带进来的工具在这条路上也要发得出去。
        callMcpTool,
      });
    },
    createMutator({
      rootRef,
      mode,
      requireObserved,
      sessionId,
      runId,
    }): WorkspaceMutator {
      assertReady(state);
      assertAssembled(assembled, "workspace", "Changing files in a project");
      const root = workspace.get(rootRef);
      if (root === undefined) {
        throw createPrologueError(
          "ROOT_NOT_FOUND",
          "That authorized root is not available.",
        );
      }
      // 档位来自模式 ∩ Runtime 姿态 ∩ 装配——三者求交，只会更窄。
      const limits = resolveModeLimits({
        mode: mode ?? "plan",
        posture: { ...posture, sandbox: root.posture },
        assembled,
      });
      return createWorkspaceMutator({
        host: input.host,
        root,
        effects,
        limits,
        canWrite: (path) => workspace.canWrite(rootRef, path),
        newId: () => {
          nextId += 1;
          return `${nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
        },
        /*
         * **只在模型那条路上要「先读后写」。**
         *
         * 这条规矩挡的是「凭记忆改文件」——而记忆是模型才有的问题：
         * 它可能记的是上一次会话、另一个分支、或者干脆是它编的。App
         * 自己调这个入口时手上就有内容（不然它拼不出 `nextText`），
         * 逼它再读一遍是白加一道，挡不住任何东西。
         */
        ...(requireObserved === true
          ? { observed: workspace.observedOn(rootRef) }
          : {}),
        ...(sessionId === undefined ? {} : { sessionId }),
        ...(runId === undefined ? {} : { runId }),
      });
    },
    async connectMcp({ ref, transport }): Promise<McpSnapshot> {
      assertReady(state);
      /*
       * 握手在 `mcp.connect` 里做，连接状态和快照也在那儿冻——**这一层
       * 不另记一份**。这里只负责把「哪条管子」接上去，并留住会话。
       */
      const snapshot = await mcp.connect(ref, async (connection) => {
        if (transport.kind === "stdio") {
          const session = await openMcpStdio({
            port: {
              openInteractive: (request) =>
                input.host.openInteractive({ ...request, rootRef: transport.rootRef }),
              writeInteractive: (held) => input.host.writeInteractive(held),
              readInteractive: (held) =>
                input.host.readInteractive(
                  held.cursor === undefined
                    ? { sessionId: held.sessionId }
                    : { sessionId: held.sessionId, cursor: held.cursor },
                ),
              closeInteractive: (sessionId) => input.host.closeInteractive(sessionId),
            },
            spec: transport,
            clientName: identity.app.appId,
            sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
            now: async () => (await input.host.readClock()).monotonicMs,
          });
          mcpSessions.set(ref.id, session);
          return {
            protocolMajor: connection.protocolMajor,
            tools: session.tools,
            // 资源和提示这一册**明确不支持**，不拉一份我们接不住的清单。
            resources: [],
            prompts: [],
          };
        }
        const session = await openMcpHttp({
          port: {
            prepareModelNetwork: (request) => input.host.prepareModelNetwork(request as never),
            executeModelNetwork: (request) => input.host.executeModelNetwork(request as never),
          },
          spec: transport,
          clientName: identity.app.appId,
        });
        mcpSessions.set(ref.id, session);
        return {
          protocolMajor: connection.protocolMajor,
          tools: session.tools,
          resources: [],
          prompts: [],
        };
      });
      return snapshot;
    },

    async loadPolicySnapshot(id: string): Promise<PolicySnapshot> {
      return loadPolicySnapshot(policySnapshots, id);
    },

    async findAgentStart(key: string): Promise<FrozenStart | undefined> {
      return findIdempotent<FrozenStart>(store, {
        command: "agent-start",
        key,
      });
    },
    async idempotent<T>(
      idempotentInput: {
        readonly command: string;
        readonly key: string;
        readonly fingerprint: string;
      },
      run: () => Promise<T>,
    ): Promise<IdempotentOutcome<T>> {
      assertReady(state);
      assertCapability(report, "storage", "Idempotency keys");
      return runIdempotent(store, idempotentInput, run);
    },
    async readClock(): Promise<ClockReading> {
      assertReady(state);
      return assertClockAdvanced(
        lastClock,
        (lastClock = await input.host.readClock()),
      );
    },
    credentials: {
      async write(
        writeInput: CredentialWriteInput,
      ): Promise<CredentialSnapshot> {
        assertReady(state);
        return input.host.writeCredential(writeInput);
      },
      async replace(
        replaceInput: CredentialReplaceInput,
      ): Promise<CredentialSnapshot> {
        assertReady(state);
        return input.host.replaceCredential(replaceInput);
      },
      async destroy(
        ref: ExactRef<"credential">,
      ): Promise<CredentialDestruction> {
        assertReady(state);
        return input.host.deleteCredential({ ref });
      },
      async inspect(
        ref: ExactRef<"credential">,
        label: string,
      ): Promise<CredentialSnapshot> {
        assertReady(state);
        return input.host.inspectCredential({ ref, label });
      },
    },
    async probeModel(probeInput: {
      readonly ref: ExactRef<"model">;
      readonly credentialRef: ExactRef<"credential">;
    }) {
      assertReady(state);
      assertSlotReady(assembly, "model-protocol", "Probing a model");
      const probeRef = probeInput.ref;
      const readiness = models.readinessOf(probeRef);
      if (
        readiness.readiness === "missing" ||
        readiness.readiness === "unknown"
      ) {
        /*
         * 目录里没有，或者这个构建说不了它那套协议——两种都**组不出**
         * 这条请求。不发网。
         *
         * `disabled` 和 `error` 不挡：想在重新打开前先探一下，正是
         * 这个探测存在的理由。
         */
        return { ref: probeRef, reachable: false, why: readiness.why };
      }
      const resolved = models.resolve({ ref: probeRef });
      try {
        const handle = await input.host.prepareModelNetwork({
          channel: "model",
          endpoint: resolved.endpoint,
          credentialRef: probeInput.credentialRef,
          // **固定内容**。调用方给不了提示——那会变成一条不计账的出网口子。
          body: new TextEncoder().encode(
            JSON.stringify({
              model: resolved.model,
              max_tokens: PROBE_MAX_TOKENS,
              messages: [{ role: "user", content: PROBE_PROMPT }],
            }),
          ),
          timeoutMs: 10_000,
          connectTimeoutMs: 5_000,
          authScheme:
            resolved.protocol === "anthropic-compatible"
              ? "x-api-key"
              : "bearer",
        });
        // 收到第一帧就算连得上——**探测不读内容**。
        await input.host.executeModelNetwork({ handle, onFrame: () => {} });
        return { ref: probeRef, reachable: true, why: undefined };
      } catch (error) {
        return {
          ref: probeRef,
          reachable: false,
          why:
            error instanceof Error
              ? error.message
              : "The probe could not reach that model.",
        };
      }
    },

    async acceptInjection(acceptInput: {
      readonly envelope: ExactRef<"envelope">;
      readonly accepted: boolean;
    }): Promise<InjectionReceipt | undefined> {
      assertReady(state);
      const envelope = delivery.get(acceptInput.envelope);
      if (envelope.kind !== "inject") {
        throw createPrologueError(
          "DELIVERY_RECIPIENT_INVALID",
          "That envelope is not an injection; only injections land in a session's next turn.",
        );
      }
      const now = (await runtime.readClock()).wallTimeMs;
      const answered = delivery.respond(
        acceptInput.envelope,
        acceptInput.accepted,
        now,
      );
      if (!acceptInput.accepted) {
        // **拒绝就是零注入。** 目标 Session 一个字没多。
        return undefined;
      }
      const target = await runtime.sessions.open(answered.to);
      if (target === undefined) {
        throw createPrologueError(
          "SESSION_NOT_ACTIVE",
          "That injection's target session is gone; nothing was written.",
        );
      }
      // 经目标 Session **自己的**写入口收下——不直写它的账。
      return target.acceptInjected({
        envelope: answered.ref,
        from: answered.from,
        text: answered.body,
      });
    },

    sessions: {
      async list(
        listInput: {
          readonly limit?: number;
          readonly cursor?: string;
          readonly tags?: readonly string[];
          readonly favorite?: boolean;
        } = {},
      ): Promise<SessionPage> {
        assertReady(state);
        const want = listInput.limit ?? 50;
        const filtering =
          listInput.tags !== undefined || listInput.favorite !== undefined;
        const sessions: SessionSummary[] = [];
        let cursor = listInput.cursor;
        let scanned = 0;

        /*
         * 筛的时候**接着往下翻，直到凑够一页或者翻完**。
         *
         * 只筛当前这一页的话，一页里一条都不匹配就会回一个空页外加
         * 一个游标——调用方看到空的，多半就不翻了，而后面明明还有。
         * 上界仍然在（`scanned`），一次列表不该把整块盘读一遍。
         */
        for (;;) {
          const page = await store.list(
            cursor === undefined
              ? { kind: "sessions", limit: want }
              : { kind: "sessions", limit: want, cursor },
          );
          scanned += page.records.length;
          for (const record of page.records) {
            /*
             * **墓碑的不列。**
             *
             * 判据是 `tombstoned`，不是 metadata 里的 state——清除是「先墓碑
             * 再物理清除」两步，做到一半（墓碑成功、清除失败）就会留下一条
             * 内容已作废的记录。按 state 判的话它照样被列出来，而它的正文
             * 已经读不出来了。
             */
            if (record.tombstoned) {
              continue;
            }
            const held = record.metadata as {
              state?: SessionState;
              runs?: readonly string[];
              meta?: {
                tags?: readonly string[];
                favorite?: boolean;
                title?: string;
              };
            };
            const tags = held.meta?.tags ?? [];
            const favorite = held.meta?.favorite ?? false;
            // 给了几个标签就要**每个都挂着**：筛「工作」且「紧急」的人
            // 要的是同时满足，不是随便满足一个。
            if (
              listInput.tags !== undefined &&
              !listInput.tags.every((one) => tags.includes(one))
            ) {
              continue;
            }
            if (
              listInput.favorite !== undefined &&
              favorite !== listInput.favorite
            ) {
              continue;
            }
            sessions.push({
              ref: mintRef("session", record.id),
              state: held.state ?? "active",
              runs: held.runs?.length ?? 0,
              tags: [...tags],
              favorite,
              title: held.meta?.title,
            });
          }
          cursor = page.cursor;
          if (
            cursor === undefined ||
            sessions.length >= want ||
            !filtering ||
            scanned >= 2_000
          ) {
            break;
          }
        }
        return {
          sessions: sessions.slice(0, want),
          ...(cursor === undefined ? {} : { cursor }),
        } as SessionPage;
      },
      async search(
        query: SessionSearchQuery,
        options: { readonly cancelled?: () => boolean } = {},
      ): Promise<SessionSearchReport> {
        assertReady(state);
        assertCapability(report, "storage", "Searching sessions");
        return searchSessions(
          options.cancelled === undefined
            ? { store }
            : { store, cancelled: options.cancelled },
          query,
        );
      },
      async previewRewind(rewindInput: {
        readonly session: Session;
        readonly rootRef: ExactRef<"authorized-root">;
        readonly to: RewindTarget;
      }): Promise<RewindPlan> {
        assertReady(state);
        assertAssembled(assembled, "workspace", "Rewinding a session");
        return planRewind({
          ledgers: await ledgersOf(rewindInput.session),
          sessionId: rewindInput.session.ref.id,
          target: rewindInput.to,
          workspace: rewindMutator(
            rewindInput.rootRef,
            rewindInput.session.ref.id,
          ),
        });
      },
      async rewind(rewindInput: {
        readonly session: Session;
        readonly rootRef: ExactRef<"authorized-root">;
        readonly plan: RewindPlan;
      }): Promise<RewindReceipt> {
        assertReady(state);
        assertAssembled(assembled, "workspace", "Rewinding a session");
        const receipt = await applyRewind({
          plan: rewindInput.plan,
          workspace: rewindMutator(
            rewindInput.rootRef,
            rewindInput.session.ref.id,
          ),
          now: await input.host.readClock(),
        });
        /*
         * **先动盘，再记账。**
         *
         * 反过来的话，崩在两者之间会留下「账上说回退过、文件没回去」
         * ——那正是这一册明说不许出现的那一半：模型会对着不存在的
         * 代码说话。这个顺序留下的另一半是「文件回去了、账上没记」，
         * 而回退是可重放的（同一个检查点回两次结果一样），再按一次就
         * 补上了。
         */
        await rewindInput.session.noteRewound({
          runId: receipt.target.run.id,
          seq: receipt.target.seq,
          atMs: rewindInput.plan.atMs,
          restored: receipt.restored,
        });
        return receipt;
      },
      async create(
        options: { readonly ephemeral?: boolean } = {},
      ): Promise<Session> {
        assertReady(state);
        // 落盘的 Session 要 Host 真有存储。临时的不用——它显式声明
        // 不承诺跨进程。
        if (options.ephemeral !== true) {
          assertCapability(report, "storage", "A persisted session");
        }
        const session = await createSession(sessionDeps(), options);
        knownSessions.add(session.ref.id);
        return session;
      },
      async open(ref: ExactRef<"session">): Promise<Session | undefined> {
        assertReady(state);
        assertCapability(report, "storage", "Opening a persisted session");
        const session = await openSession(sessionDeps(), ref);
        if (session !== undefined) {
          knownSessions.add(session.ref.id);
        }
        return session;
      },
      /**
       * 从一个包新建 Session。**不迁移密钥和授权根**——
       * 那两样是这台机器上的事实，不跟着包走。
       */
      import(value: unknown): Promise<Session> {
        return importSession(sessionDeps(), value);
      },
    },
    get workspace() {
      assertReady(state);
      // 读盘要 Host 真有工作区能力，也要预设装了工作区。
      assertCapability(
        report,
        "workspace.read",
        "Reading an authorized project",
      );
      assertAssembled(assembled, "workspace", "Reading an authorized project");
      return workspace;
    },
    async startAgentRun({
      session,
      rootRef,
      start,
      agent,
      runTool,
      context: input_context,
    }) {
      assertReady(state);
      assertAssembled(assembled, "agent", "Running an Agent");
      /*
       * 槽也要核。**只报状态不拦调用的话，`disabled` 就是一句谎话**
       * ——App 明确关掉了，回执照实报了，然后那段逻辑照跑。
       */
      assertSlotReady(assembly, "agent-loop", "Running an Agent");
      assertSlotReady(assembly, "context-pack", "Running an Agent");
      assertSlotReady(assembly, "model-protocol", "Running an Agent");
      assertSlotReady(assembly, "tool-executor", "Running an Agent");

      // 一、冻住这一轮的配方：模式、工具名单、出网、工作目录，全求交。
      const available = systemTools
        .filter((tool) => tool.available)
        .map((tool) => tool.name);
      /*
       * 档案那一层的默认要在冻之前拿到——**回落链是「这一次 → 档案 →
       * Runtime」，每层只能更窄**，所以冻的时候三层都得在手上。
       *
       * 这里读的是登记表里那份原始档案，工具名单还没求交（求交要用
       * 冻出来的天花板）。两步分开正是因为它们互为前提。
       */
      const profile =
        agent.characterRef === undefined
          ? undefined
          : characters.resolve(agent.characterRef);
      const resolved = freezeStart({
        start: agent,
        posture,
        assembled,
        defaultMaxTurns: config.agent.maxTurns,
        diagnosticCommands: config.agent.diagnosticCommands,
        defaultWallClockMs: config.agent.maxWallClockMs,
        networkCeiling: input.network ?? DENY_ALL,
        availableToolNames: [
          ...available,
          ...tools.list().map((entry) => entry.name),
        ],
        available: {
          skillNames: skills
            .catalog({ capabilities: available })
            .entries.map((entry) => entry.id),
          mcpConnections: mcp.list().map((one) => one.id),
          guardrailNames: guardrails.map((rail) => rail.name),
          sources: sources.list().map((entry) => entry.ref.id),
          artifacts: artifacts.list().map((entry) => entry.ref.id),
        },
        ...(profile === undefined
          ? {}
          : {
              profile: {
                ...(profile.input.posture?.sandbox === undefined
                  ? {}
                  : { sandbox: profile.input.posture.sandbox }),
                memory: {
                  recall: profile.input.memoryPolicy?.recall === true,
                  write: profile.input.memoryPolicy?.write === true,
                },
              },
            }),
      });

      /*
       * 一点五、**把这次解析提交一次**。
       *
       * 同键同内容只提交一次；同键不同内容**冲突**——一个被复用的
       * 幂等键要是能带进另一套权限，幂等就成了一个换配方的入口。
       * 提交结果是不可改回执，崩溃重启后按同一个键还找得回来。
       *
       * 提交的是**解析结果**，不是 Run：Run 活在内存里，重启之后复活
       * 不了；而「这个键当初解析成了什么」是能落盘也应该落盘的，
       * `findAgentStart` 就按这个键读它。
       *
       * 这一笔不产出值——同键同内容时账上那份和刚算出来的这份是同一
       * 份内容（指纹相等正是这个意思），所以直接用 `resolved`。要它是
       * 为了那道**门**和那份**落盘回执**。
       */
      await runIdempotent(
        store,
        {
          command: "agent-start",
          key: resolved.idempotencyKey,
          fingerprint: resolved.fingerprint,
        },
        async () => resolved,
      );
      const frozen = resolved;

      // 二、模式限制 ∩ 这一份根的档位。
      /**
       * 这一轮是哪一次 Run。
       *
       * mutator 要在 Run 之前造出来（工具执行器闭包住它），所以这里只
       * 留一个格子，驱动器一开跑就填上。工具都在循环里跑，也就是在
       * 驱动器里面——写盘那一刻这一格必然已经填好了。
       */
      let currentRunId: string | undefined;
      const mutator = runtime.createMutator({
        rootRef,
        mode: frozen.limits.mode,
        requireObserved: true,
        sessionId: session.ref.id,
        runId: () => currentRunId,
      });

      /**
       * 二点五、Character。
       *
       * **不绑也能跑**——那时用默认执行者，它就是「这一次本来有什么」。
       * 绑了就冻住那一份档案，**并且只能收紧**：档案要的比天花板宽会在
       * 这里失败，而不是「尽力给一部分」。
       */
      const ceilingTools = systemTools
        .filter((tool) => tool.available && isToolAllowed(frozen, tool.name))
        .map((tool) => tool.name);
      /**
       * 这一次由哪个角色干活。
       *
       * **可变**：同 Run 接管换的就是它。换完之后工具名单每一轮现取，
       * 所以「旧角色的配置不再生效」是真的不再生效，不是一句话。
       */
      let character =
        agent.characterRef === undefined
          ? defaultExecutor({ ceilingTools })
          : characters.freeze({
              ref: agent.characterRef,
              ceilingTools,
              ceilingSandbox: posture.sandbox,
              /*
               * **绑定一次核完，全部可用才冻进这次 Run。**
               *
               * 每一条都问那本表自己：档案上的引用是精确的，所以能不能
               * 用只有那本表说得准。缺了、停用了都算不可用——不是「先跑
               * 起来，用到那一件的时候再说」，那时前面几步的副作用已经
               * 发生了。
               */
              checks: {
                skill: (ref) => {
                  try {
                    skills.resolve(ref);
                    return true;
                  } catch {
                    return false;
                  }
                },
                mcp: (ref) => {
                  const one = mcp.list().find((each) => each.ref.id === ref.id);
                  // **停用的算不可用**：它还在表上，但这一次用不了。
                  return one !== undefined && one.enabled;
                },
                instructions: (ref) => resources.inspect(ref) !== undefined,
                // 协议认不认得，是选适配器那一步说了算。
                model: ({ protocol }) => speaks.has(protocol),
              },
            });

      // 三、告诉模型有哪些工具：闭集里可用的 ∩ 开始输入的名单 ∩ 档案。
      // **每一轮现算**：接管换掉 `character` 之后，下一轮拿到的就是新的。
      const toolSpecs = (): ReturnType<typeof visibleToolSpecs> =>
        visibleToolSpecs({ systemTools, frozen, character });

      /*
       * 三点五 / 三点六、这一轮**额外带进来的材料**：召回的记忆、
       * 挂上的资料命中和资产。
       *
       * 两样都**按数据进包**，一视同仁——一段召回的记忆和一段检索出来
       * 的文档都改不了指令，也改不了权限。
       */
      const { recalled, mounted } = gatherMaterial({
        frozen,
        memory,
        sources,
        artifacts,
        appId: identity.app.appId,
        messages: start.messages,
      });

      // 四、装上下文：项目指令（要信任）、嵌套规则、用户消息，按预算打包。
      // 打包这一段 App 换得掉。不换就用内置那套。
      const packContext =
        slotImpl<typeof assembleAgentContext>(assembly, input.slots, "context-pack") ??
        assembleAgentContext;
      /*
       * **人的这一段话送进模型之前**，先叫一声。
       *
       * 放在打包之前：钩子可以往里注入上下文（`rewrite` 回一份新的
       * 消息数组），也可以直接拒。送完再挡没有意义——那段话已经在
       * 对方那边了。
       *
       * 挡住是**这一次起不来**，不是「起来了但空跑」：后者会在账上
       * 留下一次谁也没打算做的 Run。
       */
      const submitted = await fireObserved("prompt-submit", {
        session: session.ref.id,
        messages: start.messages,
      });
      if (submitted.blocked) {
        // 和工具那条路同一个码：被挡下就是**没被授权**，不另立一个。
        throw createPrologueError(
          "EFFECT_NOT_AUTHORIZED",
          `A hook blocked this prompt before it reached the model: ${
            submitted.why ?? "no reason was given"
          }`,
        );
      }
      const promptMessages = Array.isArray(submitted.rewritten)
        ? (submitted.rewritten as typeof start.messages)
        : start.messages;

      /*
       * 本轮模型看得见哪些 Skill。
       *
       * **`autoSelect` 关着就一个都不给。** 目录不进包时，模型手上那个
       * `invoke-skill` 只有在 App 或人点名之后才用得上——它自己找不到
       * 可调的东西。开着才把「允许自动选用」的那几条摆出来：
       * `forAutoSelection` 会把没打开自动选用的挡在外面。
       *
       * 还要再过一次本轮名单：开跑时点了 `skillNames`，目录里也只能
       * 有那几条，否则模型看得见却调不动。
       */
      const visibleSkills = config.skill.autoSelect
        ? skills
            .catalog({ capabilities: available, forAutoSelection: true })
            .entries.filter(
              (entry) => frozen.skillNames === undefined || frozen.skillNames.includes(entry.id),
            )
            .map((entry) => ({
              origin: `skill:${entry.id}@${entry.version}`,
              // **只有名字和一句说明。** 正文按需才读——整包灌进来
              // 正是「渐进披露」要挡的事。
              text: `skill ${entry.id}@${entry.version} (${entry.shape}): ${entry.label}`,
            }))
        : [];

      const assembled解 = await packContext({
        reader: workspace.reader(rootRef, workspace.ignoreFor(rootRef)),
        rootIgnoreLines: workspace.get(rootRef)?.ignoreLines ?? [],
        skills: visibleSkills,
        // **读到底会落在哪**，就从哪一层往回走。
        //
        // 这里有两个「工作目录」：根上那一份（`changeWorkingDirectory`
        // 改的，读口按它解析）和这一次运行自己给的那一段。分层拼接要
        // 跟着**实际生效的那个**——只看其中一个的话，模型看到的规矩会
        // 和它实际能读到的文件对不上。
        workingDirectory: joinInsideRoot(
          workspace.get(rootRef)?.workingDirectory ?? ".",
          frozen.workingDirectory,
        ),
        // 钩子改写过的那一份。没改就是原来那一份。
        messages: promptMessages,
        options: input_context ?? {},
        config: config.context,
        now: () => runtime.readClock(),
        recalled,
        mounted,
      });

      /*
       * **这一次 Run 真正生效的权限，冻成一份可寻址的快照。**
       *
       * Run 开始时写一次，Run 期间不许改——中途改规则影响的是下一次
       * Run。一次跑到一半权限被换掉的 Run，事后没有任何办法说清它
       * 到底是按哪一份跑的。
       *
       * **写不下去就是这一次起不来**：不允许「先跑着，权限稍后补」。
       */
      const policySnapshot = freezePolicy({
        rules: input.rules ?? [],
        posture: { ...posture, sandbox: frozen.sandbox },
        takenAtMs: (await runtime.readClock()).wallTimeMs,
        mintRef: (id) => mintRef("policy-snapshot", id),
      });
      await policySnapshots.save(policySnapshot);

      const control = createAgentControl(frozen);
      /*
       * 待办清单挂在这一跑上。**变化走 Run 的事件流**——另开一条订阅
       * 通道的话，界面要接两根线，而这两根线的先后顺序谁也说不准。
       */
      /*
       * 这一跑的完成证据账。
       *
       * **只引用真实回执**：它是一份投影，发明不出「测试已过」。
       * 收口时对着它核——缺回执就是未解决，而不是按模型说的话标完成。
       */
      const evidence = createEvidenceLedger();

      /**
       * 每一轮到收工那一步问一次：这条会话上的目标准不准收。
       *
       * 判在这里而不在循环里：循环不认识证据账，也不认识 Session。
       * 它只拿到「能不能收 / 还差什么 / 要不要交给人」三个答案。
       *
       * 没登记目标就一律放行——**绝大多数会话没有目标**，这时这一整
       * 段等于不存在。
       */
      /*
       * 上一次问的时候手上有几份回执。
       *
       * **从 0 起，不是从「还没量过」起。** Run 开始时账上确实是零份，
       * 拿「没有基线」当「没进展」的话，第一次判就会把一个刚干完活的
       * 循环算成原地打转——而 `maxStalledTurns: 1` 时那一下就直接放弃了。
       */
      let lastReceipts = 0;
      const judgeAgainstObjective = async (): Promise<{
        mayFinish: boolean;
        missing: readonly string[];
        giveUp: boolean;
      }> => {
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
        // 新状态写回会话：**卡死计数跟着落盘**，重启后接着算。
        await session.noteObjective(verdict.next);
        return {
          mayFinish: verdict.mayFinish,
          missing: verdict.missing,
          giveUp: verdict.giveUp,
        };
      };
      let todoSeq = 0;
      /** 事件出口在 Run 开跑那一刻才有。清单只可能在跑起来之后被写。 */
      let emitToRun: ((event: ModelEvent) => void) | undefined;
      const todo = createTodoList({
        emit: (event) => emitToRun?.(event),
        newId: () => `todo-${(todoSeq += 1)}`,
      });
      const invoker = buildInvoker();
      /*
       * 报过的不再报。**按这一次 Run 记**——一次新的 Run 该重新看见
       * 当前有哪些 Skill，而不是继承上一次的「已经说过了」。
       */
      const remindedSkills = new Set<string>();
      /** 已经报过的检查数。**只报新的**，不把同一条跟着每次调用重复。 */
      let remindedChecks = 0;
      const remindedSubagents = new Set<string>();
      const executor =
        /*
         * 三级依次让位：**这一次给的** → **Runtime 装的** → 内置的。
         *
         * 之前只有第一和第三级，所以「换掉工具执行器」这件事只能按次
         * 说一遍——每发起一次 Run 都要记得再传一遍，忘一次就悄悄回到
         * 内置的了。
         */
        runTool ??
        runtimeToolRunner ??
        createSystemToolRunner({
          ...sharedSystemToolDeps({ rootRef, ignore: assembled解.ignore }),
          limits: frozen.limits,
          todo,
          evidence,
          mutator,
          pendings: effects.pendings,
          now: () => runtime.readClock(),
          /**
           * 派子 Agent。**同一个 Runtime、同一条副作用链、同一本事件账**
           * ——它是调度，不是第二套执行核。
           */
          /**
           * 等已经派出去的那几个、或者跟其中一个说话。
           *
           * 引用是字符串进来的（模型只会给字符串），在这里换回引用——
           * 认不出来就是**明确的失败**，不是「等了个空」。
           */
          callMcpTool,
          subagents: {
            wait: (waitInput) =>
              subagentRegistry.wait({
                ...(waitInput.refs === undefined
                  ? {}
                  : {
                      refs: waitInput.refs.map((one) =>
                        mintRef("subagent", one),
                      ),
                    }),
                mode: waitInput.mode,
                timeoutMs: waitInput.timeoutMs,
              }),
            steer: (ref, text, when) =>
              subagentRegistry.steer(mintRef("subagent", ref), text, when),
          },
          dispatchSubagent: subagentDispatcher({
            subagents,
            registry: subagentRegistry,
            fireSubagent: (when, key) => fireObserved(`subagent-${when}`, { key }),
            systemTools,
            frozen,
            config,
            rootRef,
            runtime,
            session,
            start,
          }),
          // 编排面 App 换得掉。不换就用内置那一份。
          /**
           * 编排入口。**每一个都委托给已有主人**——这一层不另存一份
           * 消息账。操作别人的 Session 要经策略，所以这些工具的
           * `effectKind` 是 `mutate-external`，它们走的是同一道门。
           */
          orchestration:
            slotImpl<Parameters<typeof createSystemToolRunner>[0]["orchestration"]>(
              assembly,
              input.slots,
              "collaboration",
            ) ??
            sessionControlSurface({
              knownSessions,
              sessionDeps,
              runtime,
              delivery,
              session,
            }),
          /*
           * 编排脚本里每一次调用**走这一轮工具调用走的同一条链**。
           *
           * 名单是 `frozen` 那份（这一次 Run 冻住的允许集），所以
           * 脚本点不到它够不着的东西；而每一次调用仍逐个过门——
           * 「已经在脚本里了」不是跳过策略求交的理由。
           */
          /*
           * 换个角色接着跑。
           *
           * **接管不扩权**：`prepareHandoff` 拿到的天花板就是这一次
           * 冻住那份，新角色同样只能在它之内收紧。绑定预检走的是
           * `character/profile` 那一套，不在这儿重写。
           *
           * 失败**只抛不改**：`character` 那个变量一个字节不动，原
           * 角色接着跑——拒绝接管不是把 Run 弄死。
           */
          handOff: async ({ character: target, drop, why }) => {
            const [id, version] = target.split("@");
            if (id === undefined || version === undefined) {
              throw createPrologueError(
                "HANDOFF_TARGET_UNAVAILABLE",
                'A handoff target must be exact, as "id@version"; there is no "latest by name".',
              );
            }
            const receipt = prepareHandoff({
              from: character.ref,
              to: mintRef("character", `${id}@${version}`),
              characters: {
                usable: (ref: ExactRef<"character">) => {
                  try {
                    return characters.resolve(ref).state === "published";
                  } catch {
                    return false;
                  }
                },
                freeze: (one: Parameters<typeof characters.freeze>[0]) =>
                  characters.freeze(one),
              },
              ceilingTools,
              ceilingSandbox: posture.sandbox,
              filter: { drop: drop as never },
              checks: {
                skill: (ref) => {
                  try {
                    skills.resolve(ref);
                    return true;
                  } catch {
                    return false;
                  }
                },
                mcp: (ref) => {
                  const one = mcp.list().find((each) => each.ref.id === ref.id);
                  return one !== undefined && one.enabled;
                },
                instructions: (ref) => resources.inspect(ref) !== undefined,
                model: ({ protocol }) => speaks.has(protocol),
              },
            });
            /*
             * **到这一句才换。** 上面任何一步抛出来，原角色都还在。
             *
             * 换完之后 `toolSpecs()` 下一轮现取，拿到的就是新角色那份
             * 名单——「旧角色的配置不再生效」在这里成立。
             */
            character = receipt.frozen;
            emitToRun?.({
              type: "handed-off",
              from: receipt.from.id,
              to: receipt.to.id,
              dropped: receipt.dropped,
              ...(why === undefined ? {} : { why }),
            });
            return { to: receipt.to.id, dropped: receipt.dropped };
          },
          runScript: async ({ script }) =>
            runCodeScript({
              script,
              allowed: systemTools
                .filter((tool) => tool.available && isToolAllowed(frozen, tool.name))
                .map((tool) => tool.name),
              run: async ({ tool, args }) => {
                const result = await invoker.invoke({
                  request: { name: tool, args },
                  run: executor,
                  recheck: () => true,
                  now: await runtime.readClock(),
                });
                return typeof result === "string" ? result : JSON.stringify(result);
              },
              // **单调读数**：墙钟往回跳一下就能让超时的脚本又「没超」。
              now: async () => (await runtime.readClock()).monotonicMs,
            }),
          invokeSkill: skillInvoker({
            skills,
            assertRootTrusted: (ref, what) => workspace.assertTrusted(ref, what),
            systemTools,
            frozen,
            config,
            /*
             * 配方的每一步走**这一轮工具调用走的同一条链**。
             *
             * `executor` 在下面几行才赋值，但这个箭头函数只在有人真的
             * 调一份配方时才跑，那时它早就有了。绕过它另接一条执行路径
             * 会好写得多，也正好是这一册不许有的那种路径：配方不是
             * 近路，它只是没有循环。
             */
            runRecipeStep: async (step) => {
              const result = await invoker.invoke({
                request: { name: step.tool, args: step.args },
                run: executor,
                recheck: () => true,
                now: await runtime.readClock(),
              });
              return typeof result === "string" ? result : JSON.stringify(result);
            },
            // `fork` 那条路复用子 Agent 那一套：同一个 `startAgentRun`、
            // 同一本事件账、同一条副作用链。
            dispatchSubagent: subagentDispatcher({
              subagents,
              registry: subagentRegistry,
              fireSubagent: (when, key) => fireObserved(`subagent-${when}`, { key }),
              systemTools,
              frozen,
              config,
              rootRef,
              runtime,
              session,
              start,
            }),
          }),
        });

      const packed = {
        ...start,
        rootRef,
        messages: packToMessages(assembled解.pack),
      };
      const run = await session.startRun(packed, async (ctx) => {
        currentRunId = ctx.runRef.id;
        emitToRun = ctx.emit;
        // 循环 App 换得掉。不换就用内置那一份。
        return (slotImpl<typeof runAgentLoop>(assembly, input.slots, "agent-loop") ??
          runAgentLoop)({
          wire: {
            host: input.host,
            selectAdapter,
            retry: defaults.retry,
            random,
          },
          recipe: {
            start: packed,
            frozen,
            toolSpecs,
            // 这一轮包的真指纹。**不是 transcript 条数**——压缩之后条数
            // 可能一样而内容已经换了一份。
            contextFingerprint: assembled解.pack.fingerprint,
          },
          work: {
            invoker,
            runTool: executor,
            bindAttachments: bindAttachmentsHere,
            /*
             * 确定性提醒的几个来源。
             *
             * **每一个都只报「这一轮新出现的」**：报全量的话，同一条
             * 诊断会跟着每一次工具调用重复出现，几轮之后模型看到的
             * 大半是它已经知道的事。
             */
            /*
             * 提炼。**关着的时候连这个字段都不给**——那样「调用次数
             * 为零」是结构上的事实，不是运行期一个布尔值管着的事。
             *
             * 打开时它只**提候选**：进不进库要人在 `memoryInbox` 上
             * 明确接受，而接受走的是同一个写入口。
             */
            ...(memoryInbox.enabled
              ? {
                  extractMemory: ({ text }: { readonly text: string }) => {
                    memoryInbox.propose({
                      text,
                      // 出处说得出「这句话从哪来」——注入的东西必须能溯源。
                      origin: `run ${frozen.idempotencyKey}`,
                      // 建议范围只是建议：接受那一刻由人决定归到谁名下。
                      suggestedScope: "session",
                    });
                  },
                }
              : {}),
            reminders: {
              /*
               * **刚跑过的检查里失败的那几条。**
               *
               * 「刚写完一个文件，检查器报了两条」正是这一条：不等模型
               * 想起来去看，跑完当下就附上。只报失败的——通过的那些是
               * 好消息，但它们不需要模型做什么。
               */
              diagnostics: () => {
                const fresh = evidence
                  .checksSoFar()
                  .map((check, at) => ({ check, at }))
                  .filter(
                    (one) =>
                      one.at >= remindedChecks &&
                      (one.check.timedOut || one.check.exitCode !== 0),
                  );
                remindedChecks = evidence.checksSoFar().length;
                return fresh.map(
                  (one) =>
                    `${one.check.executable} ${one.check.argv.join(" ")} ${
                      one.check.timedOut ? "timed out" : `exited ${one.check.exitCode ?? "?"}`
                    }.`,
                );
              },
              skills: () => {
                const seen = new Set(remindedSkills);
                const fresh = skills
                  .catalog({ capabilities: [] })
                  .entries.filter((entry) => !seen.has(`${entry.id}@${entry.version}`));
                for (const entry of fresh) {
                  remindedSkills.add(`${entry.id}@${entry.version}`);
                }
                return fresh.map(
                  (entry) => `A skill is now available: ${entry.id}@${entry.version}.`,
                );
              },
              background: () => {
                const fresh = subagentRegistry
                  .list()
                  .filter(
                    (one) =>
                      one.parent === frozen.idempotencyKey &&
                      one.state !== "running" &&
                      !remindedSubagents.has(one.ref.id),
                  );
                for (const one of fresh) {
                  remindedSubagents.add(one.ref.id);
                }
                return fresh.map((one) => `Subagent "${one.key}" is ${one.state}.`);
              },
            },
          },
          guards: {
            control,
            // 点了名单就只跑那几条。不点就是全跑。
            guardrails:
              frozen.guardrailNames === undefined
                ? guardrails
                : guardrails.filter(
                    (rail) =>
                      frozen.guardrailNames?.includes(rail.name) === true,
                  ),
            guardrailOnError: config.agent.guardrailOnError,
            breakerLimits: config.agent.breaker,
            /*
             * 压缩摘要器由装配给（`context-compaction` 槽）。**没装就
             * 压不了**——那时超预算是一次明确的失败，不是悄悄丢掉
             * 一半历史。
             */
            ...(compactorImpl === undefined ? {} : { compactor: compactorImpl }),
            compactAboveTokens: config.context.compactAboveTokens,
            objective: { check: judgeAgainstObjective },
            fireCompaction: async (when) => {
              const held = await fireObserved(`compaction-${when}`, {
                session: session.ref.id,
                run: currentRunId,
              });
              return { blocked: held.blocked, why: held.why };
            },
          },
          run: {
            emit: ctx.emit,
            isCancelled: ctx.isCancelled,
            setHandleId: ctx.setHandleId,
            now: () => runtime.readClock(),
            usage,
          },
        });
      });
      /*
       * Run 到终点，清单跟着结束。**未完成的不改写成完成**——
       * 一次被取消的跑，清单上那两条没做的就是没做。
       */
      // 开着的那些记一笔，走到终态就划掉——`listOpenWork` 按它列
      // 「还没结束的 Run」。
      liveRuns.set(run.ref.id, {
        session: session.ref.id,
        startedAtMs: (await runtime.readClock()).wallTimeMs,
      });
      run.subscribe((event) => {
        if (
          event.type === "completed" ||
          event.type === "failed" ||
          event.type === "cancelled"
        ) {
          liveRuns.delete(run.ref.id);
          todo.finish();
          /*
           * **Run 结束，还活着的后台命令一起收掉。**
           *
           * 不收的话，一次跑完的会话会留下一堆还在占端口、还在写文件
           * 的进程，而没有任何地方记着它们——下次起同一个开发服务器时
           * 只会看到「端口被占用」，查不出是谁占的。
           */
          /*
           * 收场是**放手就走**的：这一跑已经到终点了，收不干净不该
           * 变成一次没人接的拒绝把进程掀了。
           *
           * 最常见的一种就是 Runtime 已经关了——那时 Host 那边本来
           * 就把所有子进程一起收了。
           */
          void mutator.reapBackground().catch(() => undefined);
        }
      });
      /*
       * **父亲走到取消，孩子跟着停。**
       *
       * 不传的话，父亲那边显示已取消，而几个子 Agent 还在改文件、还在
       * 花钱——人按取消要的正是「全都停下」。只掐自己派的那几个，别人
       * 的孩子不牵连（按 `parent` 认）。
       *
       * 挂在事件上而不是包一层 `cancel`：取消也可能从别处来（控制面
       * 停止、上层关门），包 `cancel` 只拦得住其中一条路。
       */
      run.subscribe((event) => {
        if (event.type === "cancelled") {
          void subagentRegistry.cancelAll(frozen.idempotencyKey);
        }
      });

      return {
        run,
        control,
        pack: assembled解.pack,
        todo,
        evidence,
        policy: policySnapshot,
      };
    },

    async shutdown(): Promise<ShutdownReceipt> {
      // 血缘落盘落完再关。**关机不该把最后一条边丢掉。**
      await resources.settle();
      // 先封口再排空：封口之后任何新的派出都会 RUNTIME_NOT_READY。
      state = "stopped";
      let cancelled = 0;
      let reconcileRequired = 0;
      for (const run of live) {
        if (run.state === "prepared") {
          // 还没派出，取消掉就是干净的。
          await run.cancel();
          cancelled += 1;
        } else if (run.state === "running") {
          // 已经派出。取消请求发得出去，但**结果未知**——
          // 不能写成取消成功，也不能假装没发生。
          await run.cancel();
          reconcileRequired += 1;
        }
      }
      live.clear();
      return { cancelled, reconcileRequired };
    },
  };
  return runtime;
}

function assertProtocol(manifest: HostHandshakeReceipt["manifest"]): void {
  if (manifest.protocol.major !== HOST_PROTOCOL_MAJOR) {
    throw createPrologueError(
      "HOST_PROTOCOL_MISMATCH",
      `This build speaks Host protocol ${HOST_PROTOCOL_MAJOR}.x; the Host speaks ` +
        `${manifest.protocol.major}.${manifest.protocol.minor}.`,
    );
  }
}

/**
 * 求交，不是求并：Runtime 只能收紧，不能替 Host 宣布有什么。
 * `undetermined` 按缺处理——探不出来的隔离不能当成已有。
 */
function assertCapabilities(
  table: HostCapabilityTable,
  requested: readonly HostCapability[],
): void {
  const needed = [...new Set([...ALWAYS_REQUIRED, ...requested])];
  const missing = needed
    .filter((capability) => !isCapabilityPresent(table, capability))
    .map((capability) => `${capability} is ${table[capability]}`);
  if (missing.length > 0) {
    throw createPrologueError(
      "HOST_CAPABILITY_MISSING",
      `This Host cannot provide every required capability: ${missing.join(", ")}.`,
    );
  }
}

function assertReady(state: RuntimeState): void {
  if (state !== "ready") {
    throw createPrologueError("RUNTIME_NOT_READY", "Runtime is not ready.");
  }
}

/**
 * 装配协议线。**App 自带的盖掉同名内置。**
 *
 * 注册表本身拒重名（两份抢同一个协议名，取到哪份要看装配顺序），所以
 * 在**进它之前**就去重——覆盖这件事发生在这里，看得见，而不是靠一个
 * 不确定的遍历顺序。
 *
 * `speaks` 是「这次装配说得了哪些协议」。目录据此报就绪，**不照一份
 * 硬编码名单**：硬编码的话，App 装上第三条 adapter，目录还会说它
 * `unknown`——「能不能用」和「装了什么」就成了两个互不相干的答案。
 */
function assembleProtocols(extra: readonly ProtocolAdapter[] | undefined): {
  readonly select: SelectAdapter;
  readonly speaks: ReadonlySet<string>;
} {
  const supplied = extra ?? [];
  const overridden = new Set(supplied.map((one) => one.protocol));
  const assembled = [
    ...supplied,
    ...BUILT_IN_ADAPTERS.filter((one) => !overridden.has(one.protocol)),
  ];
  return {
    select: createAdapterRegistry(assembled),
    speaks: new Set(assembled.map((one) => one.protocol)),
  };
}

/**
 * 等待账落盘用的口。**重启后「有一笔在等你点」还在。**
 *
 * 用一个独立的存储种类，不混进 Session 的记录里：等待的生命周期跟
 * Session 不一样，一笔等待可以比开它的那个 Run 活得久。
 *
 * 同一笔等待的写要**排成一条队**。落盘是追着状态走的、不拦调用方，
 * 所以「打开」和「答完」两次写会并发跑；两次都在 `get` 那个 await 上
 * 让出去，于是都读到同一个版本号，后一次 CAS 必然被拒——落盘里就
 * 永远停在「打开中」，重启之后一笔已经答完的等待又活过来让人再答一次。
 */
function pendingStoreOn(store: ScopedStorage): PendingStore {
  const writes = new Map<string, Promise<unknown>>();
  return {
    async save(id: string, row: Readonly<Record<string, unknown>>) {
      const queued = (writes.get(id) ?? Promise.resolve()).then(async () => {
        const before = await store.get({ kind: "pendings", id });
        await store.commit({
          kind: "pendings",
          id,
          metadata: row,
          expectedVersion: before?.version ?? 0,
        });
      });
      // 队列不因为一次失败就断掉——后面那几笔还得写得下去。
      writes.set(
        id,
        queued.catch(() => undefined),
      );
      await queued;
    },
    async drop(id: string) {
      await store.purge({ kind: "pendings", id });
    },
    async loadAll() {
      const page = await store.list({ kind: "pendings" });
      return (
        page.records
          // 墓碑不算一笔等待。
          .filter((one) => !one.tombstoned)
          .map((one) => ({ id: one.id, row: one.metadata }))
      );
    },
  };
}

/** 判据这一相算出来的东西。**都是不可变的，而且不碰 Host。** */
interface Judgement {
  readonly posture: Posture;
  readonly config: ResolvedConfig;
  readonly rules: readonly PolicyRule[];
}

/**
 * 把姿态、权限模式、配置、规则一次算出来。
 *
 * 这一相**只读 `input`**——不碰存储、不碰出网、不握手。抽出来是为了让
 * 装配根里「算判据」和「接线」分得开：它们的失败方式完全不同，判据
 * 算错是**创建就该失败**，接线错是跑起来才炸。
 */
function resolveJudgement(input: CreateRuntimeInput): Judgement {
  const preset =
    input.posturePreset === undefined
      ? undefined
      : expandPosturePreset(input.posturePreset, input.posture ?? {});
  const posture = resolvePosture(preset?.posture ?? input.posture ?? {});
  /*
   * 模式排在 App 规则**前面**。
   *
   * 求值器在同一档里取第一条命中的，所以模式的 ask 会先于 App 的 ask
   * 被读到——两条都是 ask，谁先无所谓；而模式的 allow 排在前面时，
   * App 那条更宽的 allow 也不会先被取走它的 `why`。
   */
  /** 显式给的模式盖掉预设展开出来的那一份。 */
  const effectiveMode = input.permissionMode ?? preset?.permissionMode;
  // 一次解析，装配根往下发。模块不再各自留一份写死的默认。
  const config = resolveModuleConfig(input.config);
  const rules = freezeRules([
    ...(effectiveMode === undefined ? [] : expandPermissionMode(effectiveMode)),
    ...(input.rules ?? []),
  ]);

  return Object.freeze({ posture, config, rules });
}

/** 装配这一相算出来的东西。**要握手回执才算得出来。** */
interface AssemblyPhase {
  readonly guardrails: readonly Guardrail[];
  readonly assembly: AssemblyReceipt;
  readonly defaults: RuntimeDefaults;
}

/**
 * 按槽解析装配，并把护栏和运行默认一起定下来。
 *
 * 和 `resolveJudgement` 分开，是因为这一相**要 Host 的能力表**：一槽
 * 要的能力不在就是 `unavailable`，那是求交出来的结果，不是配置。
 */
function resolveAssemblyPhase(
  input: CreateRuntimeInput,
  receipt: HostHandshakeReceipt,
): AssemblyPhase {
  /*
   * 护栏要分两步走。
   *
   * 「这一槽算不算装了」得先知道，才画得出下面那张声明表；而「到底
   * 跑哪一份」得等状态解出来才算数——App 明确关掉的那一槽不该还在跑。
   */
  // App 填不了的那几槽当场拒——先建出一个回执会撒谎的 Runtime 更糟。
  assertAppMaySetSlots(input.slots);
  const declaredRails = (input.slots?.guardrail?.impl ?? []) as readonly Guardrail[];
  const assembly = resolveSlots({
    declared: {
      // 现役真的装了的那几槽。没装的照实报 unavailable——这正是这份
      // 回执的意义：**它说的是现在到底装了什么**，不是「应该装什么」。
      host: { implementation: "assembled-host", version: "1" },
      "context-compaction": {
        implementation: "built-in-compaction",
        version: "1",
      },
      /*
       * 这两槽也真的装了：子任务走 `subagents` 那套派出与深度计数，
       * 钩子总线接在工具那道门上。
       *
       * 之前漏声明，于是这份回执对两个**能用**的能力报 `unavailable`
       * ——它说的应该是「现在到底装了什么」，报反了比不报更糟。
       */
      /*
       * 护栏**只有 App 挂了才算装上**。
       *
       * SDK 不内置任何一条具体规则——内置规则会变成产品判断。没挂就
       * 照实报 `unavailable`，而不是给一条「默认放行」的假护栏。
       */
      ...(declaredRails.length > 0
        ? { guardrail: { implementation: "app-supplied", version: "1" } }
        : {}),
      /*
       * App 传的**逐字段盖**，不整份换掉。
       *
       * 整份换的话，一个只给了 `impl`、没给名字的槽会把上面算好的
       * `implementation` 抹成 `undefined`——回执就说不出这一槽装的是
       * 谁那一份，而那正是这份回执存在的理由。
       */
      ...mergeSlotDeclarations(
        {
          "model-protocol": {
            implementation:
              (input.slots?.["model-protocol"]?.impl ?? []).length < 1
                ? "built-in-adapters"
                : "app-supplied",
          },
          "tool-executor": {
            implementation:
              input.slots?.["tool-executor"]?.impl === undefined
                ? "built-in-executor"
                : "app-supplied",
          },
          "agent-loop": {
            implementation:
              input.slots?.["agent-loop"]?.impl === undefined
                ? "built-in-loop"
                : "app-supplied",
          },
          collaboration: {
            implementation:
              input.slots?.collaboration?.impl === undefined
                ? "built-in-subagents"
                : "app-supplied",
          },
          "context-pack": {
            implementation:
              input.slots?.["context-pack"]?.impl === undefined
                ? "built-in-pack"
                : "app-supplied",
          },
          "hook-transport": {
            implementation:
              input.slots?.["hook-transport"]?.impl === undefined
                ? "in-process-hooks"
                : "app-supplied",
          },
          ...(declaredRails.length > 0
            ? { guardrail: { implementation: "app-supplied" as const } }
            : {}),
        },
        input.slots,
      ),
    },
    capabilities: Object.entries(receipt.manifest.capabilities)
      .filter(([, state]) => state === "present")
      .map(([name]) => name),
  });
  /** 真正要跑的那一份。**不 ready 就是没有**——关掉的槽不该还在跑。 */
  const guardrails = (slotImpl(assembly, input.slots, "guardrail") ?? []) as readonly Guardrail[];
  const defaults: RuntimeDefaults = Object.freeze({
    ...DEFAULT_RUNTIME_DEFAULTS,
    ...(input.defaults ?? {}),
  });

  return Object.freeze({ guardrails, assembly, defaults });
}

/**
 * 这一轮额外带进来的材料：召回的记忆、挂上的资料命中和资产。
 *
 * 抽出来是因为这两段说的是同一件事——**「这一轮桌上还摆着什么」**，
 * 而它们和「怎么打包」「怎么开跑」没有关系。
 *
 * 两样都**按数据进包**：一段召回的记忆和一段检索出来的文档都改不了
 * 指令，也改不了权限。**都不标必需**——放不下就丢掉，少一段材料是
 * 少一点帮助，让整包失败是这一轮干不成活。
 */
function gatherMaterial(input: {
  readonly frozen: ReturnType<typeof freezeStart>;
  readonly memory: MemoryStore;
  readonly sources: SourceRegistry;
  readonly artifacts: ArtifactRegistry;
  readonly appId: string;
  readonly messages: readonly ModelMessage[];
}): {
  readonly recalled: readonly { readonly text: string; readonly origin: string }[];
  readonly mounted: readonly { readonly text: string; readonly origin: string }[];
} {
  /*
   * **只有档案说要读才读。** 默认不读——一个默认就把过去的东西塞进
   * 每次对话的 SDK，等于替 App 决定了「记得住」这件事。
   *
   * **冻住的那个说了算**：档案说读、这一次说不读，就不读；反过来
   * （档案不读、这一次要读）在冻的时候就已经失败了。
   */
  const recalled = input.frozen.memory.recall
    ? input.memory.toContextItems(
        input.memory.recall({
          scope: "app",
          owner: input.appId,
          keywords: input.messages.flatMap((message) => message.text.split(/\s+/).slice(0, 12)),
        }),
        2000,
      )
    : [];

  /*
   * **挂了才看得见**：没挂的资料源这一轮搜不到，也不会有命中进包。
   *
   * 资产只带**标题和类型**：正文是资源，该走引用不该整份灌进上下文。
   * 「桌上有哪几样东西」是有用的，「每一样有多长」不是。
   */
  // 拿这一轮的问题去搜挂上的资料源。
  const question = input.messages.map((message) => message.text).join(" ");
  const mounted = [
    ...input.frozen.mount.sources.flatMap((id) => {
      const found = input.sources.search({
        ref: mintRef("source", id),
        query: question,
        limit: 3,
      });
      return found.hits.map((hit) => ({
        text: hit.chunk.text,
        origin: `${id}#${hit.chunk.origin}`,
      }));
    }),
    ...input.frozen.mount.artifacts.flatMap((id) => {
      const found = input.artifacts.list().find((one) => one.ref.id === id);
      return found === undefined ? [] : [{ text: `${found.type}: ${found.title}`, origin: id }];
    }),
  ];

  return { recalled, mounted };
}

/**
 * 这一轮**告诉模型有哪些工具**。
 *
 * 三样求交，只会更少：闭集里这台 Runtime 真装了的 ∩ 开始输入点的名单
 * ∩ 这一次冻住的 Character。抽出来是因为它是纯的——给同样三样东西，
 * 永远算出同一份名单，而混在六百行的开跑流程里看不出这一点。
 */
function visibleToolSpecs(input: {
  readonly systemTools: readonly SystemToolAvailability[];
  readonly frozen: ReturnType<typeof freezeStart>;
  readonly character: { readonly tools: readonly string[] };
}): readonly { name: string; description: string; parameters: Readonly<Record<string, unknown>> }[] {
  const characterTools = new Set(input.character.tools);
  /*
   * 点了 MCP 连接名单就只认那几个连接带进来的工具。
   *
   * MCP 工具的名字带 `mcp:<连接>/` 前缀——这里就是那个前缀的用处，
   * 不必再维护一张「哪个工具来自哪个连接」的表。**不点就不收窄**，
   * 而不是「不点等于一个都不要」。
   */
  const fromAllowedConnection = (name: string): boolean => {
    if (input.frozen.mcpConnections === undefined || !name.startsWith(MCP_TOOL_PREFIX)) {
      return true;
    }
    const connection = name.slice(MCP_TOOL_PREFIX.length).split("/")[0] ?? "";
    return input.frozen.mcpConnections.includes(connection);
  };
  return input.systemTools
    .filter(
      (tool) =>
        tool.available &&
        isToolAllowed(input.frozen, tool.name) &&
        characterTools.has(tool.name) &&
        fromAllowedConnection(tool.name),
    )
    .map((tool) => ({
      name: tool.registration.name,
      description: tool.registration.description,
      parameters: tool.registration.parameters,
    }));
}

/**
 * 模型可见的会话编排面。**每一个只调用已有主人。**
 *
 * 从 `startAgentRun` 里抽出来的六十行。真正写 Session 的仍是 Session，
 * 真正写投递的仍是投递——这一层只是把它们摆成模型点得到的形状。
 *
 * 这就是 `collaboration` 那一槽的窄口所在：换掉这一份，就换掉了「多个
 * 执行单元怎么协作」，而不用碰 Session 本身。
 */
function sessionControlSurface(deps: {
  readonly knownSessions: Set<string>;
  readonly sessionDeps: () => Parameters<typeof createSession>[0];
  readonly runtime: Runtime;
  readonly delivery: ReturnType<typeof createDeliveryBox>;
  readonly session: Session;
}): SessionControlSurface {
  const { knownSessions, sessionDeps, runtime, delivery, session } = deps;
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
      const envelope = delivery.send(
        {
          to: mintRef("session", request.to),
          from: session.ref,
          kind: request.kind as never,
          body: request.body,
          idempotencyKey: request.idempotencyKey,
        },
        (await runtime.readClock()).wallTimeMs,
      );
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
      const envelope = delivery.send(
        {
          to: mintRef("session", request.session),
          from: session.ref,
          kind: "inject",
          body: request.text,
          idempotencyKey: request.idempotencyKey,
        },
        (await runtime.readClock()).wallTimeMs,
      );
      return { id: envelope.ref.id, state: envelope.state };
    },
  };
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
function subagentDispatcher(deps: {
  readonly subagents: ReturnType<typeof createSubagentTracker>;
  readonly registry: SubagentRegistry;
  /** 起停各叫一声。**不给就是没装钩子。** */
  readonly fireSubagent?: (when: "start" | "end", key: string) => Promise<unknown>;
  readonly systemTools: readonly SystemToolAvailability[];
  readonly frozen: ReturnType<typeof freezeStart>;
  readonly config: ResolvedConfig;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly runtime: Runtime;
  readonly session: Session;
  readonly start: Parameters<Runtime["startAgentRun"]>[0]["start"];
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
  return async (request) => {
    assertNoImplicitInheritance(request);
    subagents.assertCanDispatch();
    const effective = intersectPermissions({
      parent: {
        // 父亲的有效名单 = 本 Run **真正开着**的那些：装配了、
        // 而且没被开始输入收窄掉。不是闭集全体。
        tools: systemTools
          .filter((tool) => tool.available && isToolAllowed(frozen, tool.name))
          .map((tool) => tool.name),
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
    subagents.enter();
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
    // 派出去之前叫一声。**确定性触发**，不靠模型记得说。
    await deps.fireSubagent?.("start", request.idempotencyKey);
    const handle = await registry.claim(
      {
        // 带上父亲那一段：两个父亲各自用 `step-1` 当子键很正常，
        // 不带的话它们会撞成同一个子运行。
        key: `${frozen.idempotencyKey}.${request.idempotencyKey}`,
        parent: frozen.idempotencyKey,
      },
      async () => {
        // 子线从父线的**已提交历史**分出去，所以打开中的批准、
        // 密钥和授权根能力都不跟着走——分叉搬的是已终态事件账。
        const { session: child } = await session.fork({
          inheritance: request.inheritance ?? "none",
          ...(request.anchor === undefined ? {} : { anchor: request.anchor }),
        });
        /**
         * 子循环。**同一个 `startAgentRun`**——同一套 Session / Run /
         * Effect / 事件账。它是调度，不是第二套执行核。
         *
         * 权限用求交之后那份：`toolNames` 就是 `effective.tools`，
         * 所以子 Agent 只可能和父亲一样窄。
         */
        const child运行 = await runtime.startAgentRun({
          session: child,
          rootRef,
          start: {
            ...start,
            messages: [{ role: "user", text: request.instruction }],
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
            // 用 `.` 而不是 `/` 接父子：这个键要当寻址片段用，斜杠在那里
            // 不是合法字符。父子关系仍然看得出来。
            idempotencyKey: `${frozen.idempotencyKey}.${request.idempotencyKey}`,
            mode: frozen.limits.mode,
            toolNames: effective.tools,
            network: {
              model: effective.network.model,
              web: effective.network.web,
            },
          },
        });

        /*
         * 攒它说的话，走到终态时收成一份回报。
         *
         * **订阅一次就够。** 前台等待和后台回灌读的是同一个
         * `settled`，各订一次的话两边攒出来的摘要会不一样。
         */
        let text = "";
        child运行.run.subscribe((event) => {
          if (event.type === "text-delta") {
            text += event.text;
          }
          const state =
            event.type === "completed"
              ? "completed"
              : event.type === "failed"
                ? "failed"
                : event.type === "cancelled"
                  ? "cancelled"
                  : undefined;
          if (state === undefined) {
            return;
          }
          subagents.leave();
          /*
           * 走到终态就叫一声。**完成、失败、被取消都算一次**——只在
           * 成功那一支叫的话，一个挂掉的子任务在钩子看来等于从没结束。
           */
          void deps.fireSubagent?.("end", request.idempotencyKey);
          /**
           * **只回摘要。** 子对话原文、推理过程、大工具输出都不进
           * 父亲的消息——父亲的窗口不是子任务的日志。这里截断，
           * 而 `assertReportIsBounded` 是第二道。
           */
          settleReport(
            assertReportIsBounded(
              {
                sessionRef: child.ref,
                state,
                summary:
                  text.trim().length > 0
                    ? text
                        .trim()
                        .slice(0, config.orchestration.maxReportSummaryChars)
                    : `the subagent ended as ${state} without saying anything`,
                // 已终态 Run 的事件账在 Session 那边，要细节按引用去读。
                refs: [],
                terminal: true,
              },
              config.orchestration.maxReportSummaryChars,
            ),
          );
        });

        return {
          session: child.ref,
          run: child运行.run.ref,
          controls: {
            settled,
            cancel: () => child运行.run.cancel(),
            steer: (text: string, interrupt: boolean) =>
              child运行.control.steer({ text, interrupt }),
          },
        };
      },
    );

    /*
     * 前台就在这儿等它；后台立刻回把手。
     *
     * **后台那条不编结果**：那时它才刚开始跑，把一个还没发生的
     * 结果说成「已完成」，父亲会照着它往下干。
     */
    if (request.background === true) {
      return { handle, report: undefined };
    }
    return { handle, report: await settled };
  };
}

/**
 * 调一个技能。
 *
 * 抽出来是为了让「哪些技能可用」这件事有一处可读的落点：可用集是
 * **本 Run 真正开着的工具**求交出来的，不是技能自己声明的那一串。
 * 接受之前还要复验指纹——人改了参数再点执行，旧意图必须作废。
 */
function skillInvoker(deps: {
  readonly skills: SkillRegistry;
  readonly systemTools: readonly SystemToolAvailability[];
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
  const { skills, systemTools, frozen, config } = deps;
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
      parentTools: systemTools
        .filter((tool) => tool.available && isToolAllowed(frozen, tool.name))
        .map((tool) => tool.name),
      hostTools: systemTools
        .filter((tool) => tool.available)
        .map((tool) => tool.name),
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
function mergeSlotDeclarations(
  computed: Partial<Record<string, { readonly implementation: string }>>,
  supplied: SlotInput | undefined,
): Partial<Record<string, SlotDescriptor>> {
  const merged: Record<string, SlotDescriptor> = {};
  for (const [name, base] of Object.entries(computed)) {
    if (base !== undefined) {
      merged[name] = { ...base, version: "1" };
    }
  }
  for (const [name, given] of Object.entries(supplied ?? {})) {
    if (given === undefined) {
      continue;
    }
    // App 给了什么就用什么；没给的沿用算好的那一份。
    merged[name] = { ...merged[name], ...given };
  }
  return merged;
}
