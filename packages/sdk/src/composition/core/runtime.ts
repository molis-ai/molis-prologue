import type { MemoryPurgePreviewInput, MemoryPurgePreviewPage } from "../../memory/core/index.js";
import type { AgentMemoryControl } from "../../agent/core/index.js";
import type { AgentRunGrants } from "../../agent/core/index.js";
import type { TypeSafeAdapter, TypeSafeSurface } from "../../model/core/index.js";
import type { ImageSurface, ModelAnswerReader } from "../../model/core/index.js";
import type { WebSearchSurface } from "../../source/core/index.js";
import type { SpeechSurface } from "../../model/core/index.js";
import type { ScreenshotPolicy, UiControl } from "../../ui-control/core/index.js";
import type { ArtifactRegistry } from "../../artifact/core/index.js";
import type { CharacterRegistry } from "../../character/core/index.js";
import type { NotifySink, AppDelivery } from "../../delivery/core/index.js";
import type { ModelRequestObserver } from "../../agent/core/index.js";
import type {
  BeforeCompaction,
  CandidateBox,
  MemoryCallerContext,
  MemoryAuthority,
  MemorySourcePort,
  MemoryRecaller,
  MemoryExtractor,
  MemoryStore,
  VectorBackend,
  MemoryPromotionPolicy,
} from "../../memory/core/index.js";
import type {
  AppBackground,
  AppWaits,
  SubagentHandle,
  SubagentListener,
  SubagentTarget,
  SubagentUserMessage,
  SubagentInputReceipt,
  LocalQueue,
  QueuedTask,
  QueueWorkResult,
  TaskBoardStore,
  AgentCollaboration,
  CollaborationHost,
  ConditionCheckers,
  BoardAccess,
  SessionsReach,
} from "../../orchestration/core/index.js";
import type {
  Extraction,
  ExtractLimits,
  Extractor,
  SourceCitation,
  IngestProgress,
  IngestReceipt,
  IndexBuild,
  SourceRegistry,
  WebSearchAdapter,
} from "../../source/core/index.js";
import type { ContextCompactor, ContextPack, TokenCounter } from "../../context/core/index.js";
import type { DiscoveryIndex, SkillRegistry } from "../../skill/core/index.js";
import type {
  McpRegistry,
  ElicitRequest,
  ElicitReply,
  McpSnapshot,
  McpPromptContent,
  ReadResource,
  ResourceReadLimits,
} from "../../mcp/core/index.js";
import type { StdioServerSpec } from "../../mcp/plugin/stdio.js";
import type { HttpServerSpec } from "../../mcp/plugin/http.js";
import type { HookBus } from "../../hooks/core/index.js";
import type { ScenarioPack } from "../../scenario-pack/core/index.js";
import type { PackResolver, PackRoster } from "../../scenario-pack/core/index.js";
import type {
  UsageBudget,
  UsageEntry,
  ModelCatalog,
  StartRunInput,
  ProtocolAdapter,
  ImageAdapter,
  SpeechAdapter,
  TranscriptAdapter,
} from "../../model/core/index.js";
import type {
  OpenWorkReport,
  EvidenceLedger,
  AuditEntry,
  AuditExporter,
  AuditSink,
} from "../../observability/core/index.js";
import type {
  RuntimeIdentity,
  RandomSource,
  PrologueErrorCode,
  ExactRef,
  ClockReading,
  AppIdentity,
} from "../../kernel/core/index.js";
import {
  type AssembledModules,
  type AssemblyReceipt,
  type RuntimeDefaults,
  type SlotDescriptor,
  type SlotName,
  type CapabilityReport,
  type IdempotentOutcome,
  type IdempotentInspection,
  type RuntimePreset,
  type StorageGuard,
} from "../../runtime/core/index.js";
import type { ModuleConfig } from "./config.js";
import type {
  HostCapabilityTable,
  CredentialWriteInput,
  CredentialSnapshot,
  CredentialReplaceInput,
  CredentialDestruction,
  PrologueHost,
  HostCapability,
  NetworkAllowance,
} from "../../host/core/index.js";
import type {
  InjectionReceipt,
  Session,
  SessionOpeningReader,
  Run,
  SessionPage,
  PurgePreview,
  SessionPurgeReceipt,
  SessionSearchQuery,
  SessionSearchReport,
  RewindTarget,
  RewindPlan,
  RewindReceipt,
  SessionRecoveryReport,
} from "../../session/core/index.js";
import type { CollectionRegistry, MigrateReceipt, Migrator } from "../../app-data/core/index.js";
import type { FunctionRegistry, FunctionEngine } from "../../function/core/index.js";
import type {
  AppResources,
  IntakeBatch,
  CollectReceipt,
  DocumentParser,
} from "../../resource/core/index.js";
import type { Workspace, WorkspaceMutator } from "../../workspace/core/index.js";
import {
  type FrozenStart,
  type TodoList,
  type AgentLoop,
  type Guardrail,
  type AgentControl,
  type KnownModeName,
  type AgentStartInput,
  type ResolveBatchChecks,
  type ResolveCheck,
} from "../../agent/core/index.js";
import type { SubagentRunOptions } from "../../agent/core/index.js";
import type { SessionControlSurface } from "../../agent/core/index.js";
import type { AgentContextOptions, AssembleAgentContext } from "../../agent/core/index.js";
import type { DynamicTool, ToolCatalog, SystemToolAvailability, ToolInvoker, ToolRunner } from "../../tool/core/index.js";
import type {
  Pending,
  PendingAnswer,
  PendingAnswerOptions,
  AppEffects,
  ApprovalPolicy,
  ApprovalStance,
  PolicyRule,
  Posture,
  PostureInput,
  SandboxPosture,
  PolicySnapshot,
  PermissionIdentity,
} from "../../effect-policy/core/index.js";
import type { RuntimePermissions } from "./runtime-permissions.js";

export type RuntimeState = "starting" | "ready" | "failed" | "stopped";

export type { SessionHandoff, UnknownForHandoff } from "../../session/core/index.js";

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
  /**
   * 这次装配了哪些域。未装配的域入口不可用。
   *
   * @internal 诊断用的四个布尔；要知道「这一槽由谁实现」读 `assembly`。
   */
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
  /**
   * Runtime 的运行默认。**不是某个 Character 的人格。**
   *
   * @internal 只读回显；要改默认走 `createRuntime({ defaults })`。
   */
  readonly defaults: RuntimeDefaults;
  /**
   * 可复现随机源。领域不直取系统随机——抖动要能在同一颗种子下复现。
   *
   * @internal 给领域内部和测试取随机用，不是稳定的 App 合同。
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
    /**
     * 用哪把钥匙探。**探测不凭空造凭证**——那是另一条不受管的出网。不给就不带钥匙探（`authScheme: "none"`）：
     * 只有 App 放行的回环或在 Host 配置里点了名的主机收，别的在准备时就拒。
     */
    readonly credentialRef?: ExactRef<"credential">;
    /** 取消这次探测：还没派出就不派，派出了就撤掉那一笔；抛 `CANCELLED`，不当成「连不上」。 */
    readonly signal?: AbortSignal;
    /** 这一次最多等多久（毫秒）。不给（或不是正数）跟真调用同一张表 `config.model.timeoutMs`（默认 180 秒）。 */
    readonly timeoutMs?: number;
  }): Promise<{
    readonly ref: ExactRef<"model">;
    readonly reachable: boolean;
    readonly why: string | undefined;
    readonly code?: PrologueErrorCode;
    readonly httpStatus?: number;
  }>;
  /**
   * 大结果引用。事件和错误里只放引用，不放整段正文；
   * 未发布的暂存块读不成正式资源。
   */
  readonly resources: AppResources;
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
      | ({
          readonly kind: "stdio";
          /**
           * 对方反过来向**人**要一份表单时，找谁答。
           *
           * **不接就是不支持**：那时对方会收到一句明确的拒绝，而不是
           * 一直等着。接的话，这里只负责把话递出去、把答案送回去——
           * 「答案怎么来的」归 App：它拿 `elicitToPending` 把这一笔开进
           * `effects.pendings`（**同一个等人账本，不是第二套审批**）、
           * 让人答，再用 `elicitReplyFrom` 把当初冻住的那个选项取回来。
           *
           * 为什么不是 SDK 自己开账本、自己等人答：答一份表单是人在
           * App 界面上做的决定，SDK 收结果。要 SDK 等的话，它得内建
           * 一套「等某笔账本条目到终态」和一个超时档位，而 App 照样要
           * 订阅事件才知道有人在问——信息量一样，机制多一套。
           *
           * 模型碰不到这里：它这一轮的工具名单里没有任何能碰等人账本
           * 的东西，所以「模型不能替人答」不靠这个回调自觉。
           */
          readonly onElicit?: (request: ElicitRequest, call: { readonly signal: AbortSignal }) => Promise<ElicitReply>;
        } & StdioServerSpec)
      | ({ readonly kind: "http" } & HttpServerSpec);
    /** 连接 / 握手过程中取消。迟到的握手不得把连接改回 connected。 */
    readonly signal?: AbortSignal;
  }): Promise<McpSnapshot>;
  /** Re-read declared capabilities on the same live session. Does not reconnect or adopt tools into a Run. */
  refreshMcp(input: {
    readonly ref: ExactRef<"mcp-connection">;
    readonly signal?: AbortSignal;
  }): Promise<McpSnapshot>;
  /**
   * 断开并等到本次 Runtime 拥有的传输收回。
   *
   * `mcp.disconnect` / `setEnabled(false)` / `remove` 立刻封新外发并
   * 请求清理；这个入口把清理等完，好让 App 在关闭已确认后更新交互。
   */
  disconnectMcp(ref: ExactRef<"mcp-connection">): Promise<void>;
  /** 任务图。**整张成功或整张为零**，改节点要带当前版本。 */
  readonly boards: TaskBoardStore;
  /** 同一 App 内 Session 之间寄信。**送达 ≠ 接受 ≠ 完成。** */
  readonly delivery: AppDelivery;
  /** Background commands of every session: running, ended, cut off by a restart. */
  readonly background: AppBackground;
  /**
   * Sessions parked until something happens. The App listens for firings and starts the next run with them; it
   * resumes or cancels a wait when the session goes on.
   */
  readonly waits: AppWaits;
  /**
   * 收下一封已送达的注入信，由目标 Session 持久接受，在当前 Run 的下个模型边界或后续显式 Run 消费；不自动起跑。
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
  /**
   * 派出去过的那几个子 Agent。**一台 Runtime 一本**——同一个幂等键在
   * 哪次 Run 里派出都只出一个，所以列出来的是全部，按 `parent` 分得出
   * 是哪次 Run 派的。
   *
   * App 的可信用户输入走 send，绑定精确父子与当前 Run，使用原输入账及回执。
   * 模型侧 steer-subagent 仍是 peer；普通发送不启动 Run，也不答题或批准。
   */
  readonly subagents: {
    list(): readonly SubagentHandle[];
    get(ref: ExactRef<"subagent">): SubagentHandle | undefined;
    /** Subscribe to subagent lifecycle transitions (started, continued, settled, reconcile-required). */
    subscribe(listener: SubagentListener): () => void;
    send(input: SubagentTarget & SubagentUserMessage): Promise<SubagentInputReceipt>;
    /**
     * 掐掉一个。
     *
     * 和取消父亲同级：App 本来就能取消一次 Run，掐掉其中一个孩子不比
     * 那个更危险。**已经结束的再掐一次不是错误**，取消也不把已经发生
     * 的外部动作假装撤销。返回时它已走到终态、回报已记下，`get` 读到的
     * 是终态。
     */
    cancel(ref: ExactRef<"subagent">): Promise<void>;
    /**
     * 重启读回时子任务登记表里单独读不出的那几行（113-7 R4-10）：`id` 是读得出的子任务编号，`record` 是盘上编号。还有的时候
     * 每一笔结果未知的写算进每一棵会话树、没有已知父边的会话按孩子的沙箱天花板跑。
     */
    unreadable?(): readonly { readonly id?: string; readonly record: string }[];
    /**
     * 清掉读不出的那一行（按盘上编号；不在就什么都不做）。那个孩子从此和它的父树断开，所以还有可能属于它的结果未知的写
     * （没有派出谱系、也不是模型建的会话里的）时拒（`EFFECT_RECONCILE_REQUIRED`），先对账。
     */
    clearUnreadable?(record: string): Promise<void>;
    /**
     * 继续一个已经结束的子代理：**同一子任务的新尝试**。
     *
     * 权限沿用原来收窄的那一份：请求的工具名单必须是它的子集，比它宽
     * 当场拒（`SUBAGENT_ESCALATION`），不静默收窄。它仍在跑、或那一条
     * 登记没有留下原来的名单，也拒。旧结果留在各自那一跑里，不覆盖。
     */
    continue(input: {
      readonly child: ExactRef<"subagent">;
      /** Trusted UI continuation: reject stale parent/attempt/task authority, including after async preparation. */
      readonly expected?: Omit<SubagentTarget, "child">;
      /**
       * Trusted App only. With `expected`, renew an unavailable directory grant for this attempt.
       * The App proves both grants refer to the same permitted directory. The SDK checks the exact previous
       * root, current Host grant and original permission ceiling. Previous Run history keeps its original authority.
       */
      readonly renewedRoot?: {
        readonly previous: ExactRef<"authorized-root">;
        readonly current: ExactRef<"authorized-root">;
      };
      readonly start: StartRunInput;
      /** Supply the current App resolver again for this new attempt, including after a restart. */
      readonly resolveCheck?: ResolveCheck;
      /** Likewise. */
      readonly resolveBatchChecks?: ResolveBatchChecks;
      /**
       * Left out, the attempt keeps the window settings of its dispatch (window, the line to compact at, what stays), also
       * after a restart. A field given here replaces that one; a new `windowTokens` drops the old `compactAboveTokens`.
       * Instruction text is not recorded, and project trust is never carried on by itself: give them again when this
       * attempt is to have them. Trust the dispatch did not have (another root, or a project not trusted then) is refused.
       */
      readonly context?: AgentContextOptions;
      /** Supply the summariser again for this attempt; without one only a registered `context-compaction` slot can sum up. */
      readonly compactor?: ContextCompactor;
      /** The new attempt's ceiling; every dimension is intersected with what the dispatch recorded. */
      readonly agent: AgentStartInput;
      /**
       * A continuation uses the child's current Session on the same board step. A stale generation never
       * reclaims an assignment, even without expected. Use the board owner for reassignment.
       */
      /**
       * Opt in to reading the child's committed transcript; omitted, the attempt starts without history. */
      readonly history?: "session";
      /** Explicitly consume original queued inputs. With `expected`, a non-empty list can open a session-history attempt without a new caller message. */
      readonly queued?: "carry" | "leave" | readonly string[];
      /** Reclaim a child that never crossed the start barrier. Needs the exact target and a live App check. */
      readonly resumeReservation?: string;
      /** A trusted App with `expected` can throw synchronously at Host acceptance. A persistent Session requires Host storage with `commitGuarded` (provided by Node). */
      readonly assertBeforeAccept?: () => void;
      /** Only with `history: "session"`; forwarded to the run's opening reader. */
      readonly readOpening?: SessionOpeningReader;
    }): Promise<{ readonly run: Run; readonly control: AgentControl; /** This attempt's original frozen policy; never the parent's. */ readonly policy: PolicySnapshot }>;
  };
  /** 运行知识。**默认不悄悄记**——提炼默认关，接受要人点。 */
  readonly memory: MemoryStore;
  /**
   * Replace the App's memory configuration: the same `config.memory` layer `createRuntime` takes, checked the same way.
   * Later `bindMemory` views, `memory`, `memoryCandidates` and Runs started afterwards use it; a Run already started keeps the policy it froze.
   */
  replaceMemoryConfig(config: NonNullable<ModuleConfig["memory"]>): void;
  /** 可信 App 绑定场景与用途；所有视图共享同一写主人。 */
  bindMemory(context: MemoryCallerContext): {
    readonly memory: MemoryStore;
    readonly candidates: CandidateBox;
    /** Online, body-free deletion identities. A page is not a snapshot or permission to purge. */
    previewPurge(input: MemoryPurgePreviewInput): Promise<MemoryPurgePreviewPage>;
  };
  /** 已授权的持久候选与决定；缺晋升能力时拒绝，模型不能自行批准。 */
  readonly memoryCandidates: CandidateBox;
  /** 通用资产。未登记的类型 fail-closed。 */
  readonly artifacts: ArtifactRegistry;
  /** 资料来源。搜索只认就绪版本，引用撤掉之后出网前失败。 */
  readonly sources: SourceRegistry;
  /**
   * 抓一页公开网页，摄成一版可检索资料。**默认不订阅。**
   *
   * 出网走的是同一条 `web` 通道——网页地址闸（不吃回环开关、明文只给点了名的局域网主机）、重定向逐跳复核，
   * 那几条判据只有一份。
   */
  /**
   * 用一个小模型按这次的提示，从一份已摄入的资料里抽出答案。
   *
   * 主模型看到的是**一句话加出处**，不是八万字。抽不到就明确失败
   * ——**不回落成整页注入**：那会悄悄改变披露量，而人批准的是「抓
   * 一页、抽一句」。
   *
   * 没装抽取器就是没有这个能力：`extractor` 那一槽不给，这里当场
   * 说不支持，而不是退回去把整页交出去。
   */
  extractFromSource(input: {
    readonly citation: SourceCitation;
    readonly prompt: string;
    readonly limits?: ExtractLimits;
    readonly cancelled?: () => boolean;
  }): Promise<Extraction>;
  ingestWebPage(input: {
    readonly signal?: AbortSignal;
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
   * 一次摄入，**不订阅、不后台刷新**。`dir`（缺省根）连同子目录一并摄入，守忽略规则；长文件按
   * `config.source.maxChunkChars` 切块，同时读 `config.source.maxParallelReads` 份，块数到 `maxChunks` 标 `truncated`、同时停列停读。
   * `.git` 无条件不进。单个文件读不了就跳过、计进 `skipped`；根不可用了、取消、Runtime 关了照实抛，不建一版更少的。
   */
  ingestSourceFrom(input: {
    readonly sourceRef: ExactRef<"source">;
    readonly rootRef: ExactRef<"authorized-root">;
    readonly dir?: string;
    /** 取消：抛 `CANCELLED`，不建新的一版。 */
    readonly signal?: AbortSignal;
  }): Promise<IndexBuild>;
  readonly collections: CollectionRegistry;
  /** 把一个集合升到目标版本。可重复执行；坏行隔离；未知版本 fail closed。 */
  migrate(input: {
    readonly collectionId: string;
    readonly targetVersion: number;
    readonly migrators: readonly Migrator[];
    readonly batchSize?: number;
    readonly cursor?: string;
  }): Promise<MigrateReceipt>;
  readonly functions: FunctionRegistry;
  readonly runFunction: FunctionEngine["run"];
  readonly replayFunction: FunctionEngine["replay"];
  /**
   * 开一批本机吸入。字节从 Host 磁盘直接进 Host 暂存，
   * **域代码一个字节都拿不到**。Host 没有这个能力时明确失败。
   */
  beginIntake(rootRef: ExactRef<"authorized-root">): IntakeBatch;
  /**
   * 所有会改外界的动作共用的唯一一条门。写文件、跑命令、工具出网、
   * 改数据库、对外投递都从这里过。**模型出网不在这条链上。**
   */
  readonly effects: AppEffects;
  /**
   * 本机持久队列，支持单次和周期。是否能在关闭窗口后继续由 Host 的进程能力决定，见 `claim()`。
   *
   * 执行器在 `createRuntime` 时挂一次（`onQueuedWork`）；不挂就没有
   * 队列——**不是一个会静默不跑的队列**。
   */
  readonly queue: LocalQueue;
  /**
   * 出图。**App 不起 Agent 也要得到图。**
   *
   * 这就是把它做成 adapter 而不是只做成一个给模型点的工具的全部理由：
   * 参照物里 Codex / Grok / OpenAI Agents JS 都只做了那个工具，于是他们
   * 的 App 想要一张图，得先假装派一个 Agent 出来。
   *
   * 生成、改图、局部重绘走同一条路——差别只在给不给 `from` 和 `mask`。
   * 回执里**只有资源引用，没有字节**。
   */
  readonly images: ImageSurface;
  readonly typesafe: TypeSafeSurface;
  /**
   * 网页搜索。**App 不起 Agent 也要搜得了**——和出图同一个理由。
   *
   * 走 **`web`** 通道，不走 `model`：一台只放行了模型的 Runtime 搜不了，
   * 这是对的。往搜索服务发的那句话和往模型发的那句话是两次不同的外泄，
   * 而且去的是两家。
   */
  readonly webSearch: WebSearchSurface;
  /**
   * 说话和听写。**App 不起 Agent 也要念得出、听得懂**——和出图同一个理由。
   *
   * 两样各自登记 adapter、各自设默认：只接了听写的构建，说话那一项仍是
   * 明确不可用，而不是跟着听写一起被当成接好了。
   */
  readonly speech: SpeechSurface;
  /**
   * 浏览器与桌面控制：**看、点、打字，每一下都过同一条副作用链**。
   *
   * 这一册接进装配根是一次明写的决定（见 `reachability.test.ts`）：它
   * 是通用能力，不是某个场景自带的产品面。理由是「对谁动手」这件事
   * 归策略管——规则写得出「可以点浏览器，但别碰网银」，而规则住在
   * Runtime 上；把接线留给场景，等于每个场景各接一条链。
   *
   * **驱动仍然由 App 或插件提供**（`attach`），SDK 自己不带任何一个。
   * 一台都没挂就是没有目标可观察——那是照实的不可用，不是静默降级。
   */
  readonly surfaces: UiControl;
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
   * 把**一份已经在资源库里的东西**读成文字。
   *
   * 和上面那条的差别只在「从哪儿拿字节」：那条要一个授权根里的路径，
   * 这条要一个引用。**没有引用这条路，一张刚生成的图、一张界面截图、
   * 一份抓回来的附件就都读不了**——它们从来没在磁盘上待过。
   *
   * OCR 就落在这儿：它不是一种新能力，是一份认得 `image/*` 的
   * `DocumentParser`。那个缝本来就是「字节 + 类型 → 文字」，而它的
   * 合同里早写着「扫描件（没有文本层）是失败」——OCR 补的正是那一句。
   *
   * 认类型**按字节**，不按调用方说的。认不出就明确不可用，不猜。
   */
  parseResource(request: {
    readonly ref: ExactRef<"resource">;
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
   * `read-only` 模式下写入次数为零，命令只跑点名的只读那几条。
   */
  createMutator(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    /** 不给就是 `read-only`（别名 `plan`）。 */
    readonly mode?: KnownModeName;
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
    /**
     * 这一次的沙箱天花板。只能比根档位更严。
     *
     * 子任务用它把父 Run 的只读冻进 mutator：父只读并不授予子写权。
     */
    readonly sandbox?: SandboxPosture;
  }): WorkspaceMutator;
  /**
   * Answer this run's text question or questionnaire. A live waiter continues in place.
   * For a parked question pass its inspected version. Only explicit resume parameters
   * may start a new run, with the answer as the sole new input.
   */
  answerAndContinue(input: {
    /** An active direct parent supplies existing information. The App verifies the evidence and its authority in assertCurrent. */
    readonly fromParent?: { readonly run: ExactRef<"run">; readonly basis: string };
    readonly session: ExactRef<"session">;
    readonly run: ExactRef<"run">;
    readonly pending: ExactRef<"pending">;
    readonly answer: Extract<PendingAnswer, { kind: "text" | "questionnaire" }>;
    readonly expectedVersion?: number;
    readonly assertCurrent?: () => void;
    readonly resume?: Omit<Parameters<Runtime["startAgentRun"]>[0], "session" | "history" | "queued" | "start"> & {
      readonly start: Omit<StartRunInput, "messages">;
    };
  }): Promise<
    | { readonly status: "delivered" }
    | { readonly status: "already-answered"; readonly carriedBy?: ExactRef<"run"> }
    | { readonly status: "withdrawn" | "recovery-required"; readonly inputId: string }
    | { readonly status: "queued"; readonly inputId: string; readonly startError?: PrologueErrorCode }
    | { readonly status: "continued"; readonly inputId: string; readonly started: Awaited<ReturnType<Runtime["startAgentRun"]>> }
  >;

  /**
   * 把一次 Agent 跑起来。装配根在这里把整条链串齐：
   * 冻住配方 → 模式限制 → 工具闭集筛可用与名单 → 调用器 → 执行器 → 循环。
   *
   * `runTool` 是**插件缝**：不给就用这台 Runtime 的默认系统工具执行器，
   * App 可以整个换成自己的。换不掉的是它下游那条副作用链。
   */
  startAgentRun(input: {
    /**
     * 这一跑的授权根。**给了就有本机工作区**：文件与命令工具落在这个根上，照样过 Host 路径笼和副作用链。
     *
     * 不给就是没有工作区：只有工作区文件 / 命令那几样在这一跑不可用（不进模型名单，直调报 `TOOL_UNAVAILABLE`，
     * 零副作用）；技能、MCP、资料、资产、场景包、动态工具、`runTool`、子任务和界面能力照常可用。
     */
    readonly rootRef?: ExactRef<"authorized-root">;
    /** Once, after successful admission and before driving this Agent. Synchronous observation only. */
    readonly onAccepted?: (run: ExactRef<"run">) => void;
    readonly session: Session;
    /**
     * Trusted App grants, frozen for this exact Session/Run (and its root, when it has one); never global. Its subagents
     * inherit them within their own tools (the path grant only on the same root).
     * A path grant needs the run's own root.
     */
    readonly grants?: AgentRunGrants;
    /**
     * 这一跑在 App 权限口里是谁。只在 `createRuntime({ permissions })` 挂了口时有用；不给就用 Runtime 级那一份。
     */
    readonly identity?: PermissionIdentity;
    readonly start: StartRunInput;
    readonly agent: AgentStartInput;
    /** Select one command after a confirmed write or edit. The SDK waits for its receipt and children inherit this callback. */
    readonly resolveCheck?: ResolveCheck;
    /**
     * Select the commands to run once all the tools of one model reply have ended, for the files it wrote and the commands it ran. Their
     * results go back to the model together, before its next request. Children inherit this callback, each for its own replies.
     */
    readonly resolveBatchChecks?: ResolveBatchChecks;
    readonly runTool?: ToolRunner;
    /**
     * Ephemeral Run-scoped dynamic tools (overlaying any Session-level `tools`). Never mutates the global
     * `ToolCatalog`; frozen for this Run and executed through the same `ToolInvoker` / `EffectChain`.
     */
    readonly tools?: readonly DynamicTool[];
    /**
     * 这一次的摘要器。起跑时冻结，显式值优先于 Runtime 默认槽。
     *
     * 可以填补未装配的默认槽，**不能绕过明确 disabled 的槽**。
     */
    /** Optional, scoped to this Run. Only when non-ephemeral with a writable memory scene.
     * The returned references enter the authorized app-scheduled formation path. */
    readonly beforeCompaction?: BeforeCompaction;
    readonly compactor?: ContextCompactor;
    /** 上下文选项：项目信任、家目录说明、嵌套规则、忽略规则、窗口。 */
    readonly context?: AgentContextOptions;
    /**
     * 显式续聊：从本 Session 已提交历史带上双方文本。
     *
     * 不给就是原来的独立起跑。给了也只传本轮新用户任务——历史由 SDK
     * 来读，不再记成本轮新 prompt，也不重放历史工具。
     */
    readonly history?: "session";
    /** Exact caller originals for this continuation; only valid with history: "session". */
    readonly readOpening?: SessionOpeningReader;
    /**
     * 会话排队里的输入带不带进这一跑：`"carry"` 全带，`"leave"` 不带，或点名带哪几条（必须都还排着）。
     *
     * 不给按会话设置（`setQueuedInputCarry`）：缺省 `ask` 是不带，`auto` 是全带。带进来的那几条
     * 编号不变、开场即在上下文里，排在本轮任务之后。**SDK 不会因为排队而自己开跑。**
     */
    readonly queued?: "carry" | "leave" | readonly string[];
    /**
     * 这一跑显式分配给子任务的已授权目录，以及执行前观察回调。
     *
     * 不给就沿用旧同根用法。给了就在开始时深拷贝冻住；重复 id、
     * 重复根、未知根当场拒绝。子目录集合不隐式传给孙子。
     */
    readonly subagents?: SubagentRunOptions;
    /**
     * 这一跑绑在哪张任务板上，开跑时持哪一步（P2c，[统一协作合同](../../../../../docs/slices/taskboard-collaboration.md)）。
     *
     * App 受信装配给，不从模型参数读。只给 `board`：这一跑绑在板上、不持步骤、不开尝试，跑中途用 `board-open`
     * 接一步（同一时刻持一步，做完再接下一步）。给了 `node`：开跑前核板和节点存在、节点没结束、负责人是这个会话
     * （或交给这个会话的角色）、节点此刻是 `ready` / `running` / `waiting`；核不过这一次起不来、不消耗开始键。通过后
     * 按节点当前代次追加一次尝试，首个 Provider 请求前把 Run 绑到这次尝试上；之后这一跑所有来自执行的改图都带着
     * 这一代，节点换手（代次变了）就报 `TASKBOARD_STALE_GENERATION`、图零变化。同一个开始键只能开一次尝试。
     */
    readonly collaboration?: AgentCollaboration;
  }): Promise<{
    readonly run: Run;
    readonly control: AgentControl;
    /** Explicit, authorized references for a later model boundary; receipt never contains text. */
    readonly memory: AgentMemoryControl;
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
     * 这一次 Run 的规则与沙箱基线快照。显式 grants 仅在私有的 Run
     * 作用域生效，其实际决策记录在同一 Effect 账中，不转成全局规则。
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
  /**
   * 现在就整理一条停着的会话，当场存下。**不开 Run、不加一句话、不消耗开始键**；下一跑从整理好的地方开始。
   *
   * 给的是下一跑会用的那份开始输入（角色、根、窗口、摘要器）：对不上的话，存下的那份下一跑不认，照原来的历史开。
   * 正在跑的会话报 `SESSION_RUN_ACTIVE`，改用那一跑的 `control.compact()`。摘要没写成就抛出原因，历史和上一份都不变。
   * 人的话、每一笔做完的写入和命令各一行、结局不明的写入、这份输入挂着的 `stays` 资料都留着；没有旧内容可收时回 `skipped`。
   */
  compactSession(input: Omit<Parameters<Runtime["startAgentRun"]>[0], "start" | "history" | "queued" | "onAccepted"> & {
    readonly start: Omit<StartRunInput, "messages">;
    readonly signal?: AbortSignal;
  }): Promise<import("../../agent/core/index.js").SessionCompaction>;
  /** 这次冻住的沙箱档位：能到哪、有没有网。 */
  readonly posture: Posture;
  /** 这次冻住的审批档。 */
  readonly approval: ApprovalStance;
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
   * 幂等地跑一次命令。先 CAS 占用再执行，同键同内容回放完成结果，同键不同内容冲突。
   * 回调抛错时键自动放开（抛的是 `outcomeUnknown(...)`，或 SDK 自己的 `*_RECONCILE_REQUIRED` 时不放，留 pending）；已占用而无完成结果时
   * STORAGE_RECONCILE_REQUIRED，不自动重执行，由 `releaseIdempotent` 收口。`agent-start` 是 SDK 自己的命令账，
   * App 不能经这里写（RUNTIME_OPTIONS_INVALID）。
   */
  idempotent<T>(
    input: {
      readonly command: string;
      readonly key: string;
      readonly fingerprint: string;
    },
    run: () => Promise<T>,
  ): Promise<IdempotentOutcome<T>>;
  /** Read the original command: pending is unknown, never permission to execute again. */
  inspectIdempotent<T>(input: { readonly command: string; readonly key: string }): Promise<IdempotentInspection<T>>;
  /**
   * 放开一把幂等键，之后同一键照常执行。回调抛错时键已自动放开；这一条是
   * `pending`（进程崩在回调中途、结果没存上、回调报了需对账）和读不出的坏条目的出口。
   * 本 Runtime 里这把键还在跑就拒绝（RUNTIME_IDEMPOTENCY_CONFLICT）；别的进程里还在不在跑由 App 判断。
   * 键不在也算成功。`agent-start` 是 SDK 自己的命令账：卡在 pending 或读不出时可以放（唯一出口），
   * 已完成的不能放（RUNTIME_OPTIONS_INVALID）。
   */
  releaseIdempotent(input: { readonly command: string; readonly key: string }): Promise<void>;
  /** 领域和 App 问「现在几点」的唯一入口，不直取系统时钟。 */
  readClock(): Promise<ClockReading>;
  readonly credentials: {
    /** 当前 Host 的凭据元数据，保留原始标签。 */
    list(): Promise<readonly CredentialSnapshot[]>;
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
  /** Trusted App operation. Open the successor and grant it access before starting a Run. */
  handoffSession(input: {
    readonly from: ExactRef<"session">;
    readonly idempotencyKey: string;
    readonly boards?: readonly ExactRef<"task-board">[] | "assigned";
    /** Exactly the outstanding writes to check first. This does not authorize, settle or repeat them. */
    readonly acknowledgeUnknown?: readonly import("../../session/core/index.js").UnknownForHandoff[];
  }): Promise<import("../../session/core/index.js").SessionHandoff>;

  readonly sessions: {
    /** Resume or reread the same permanent purge decision, including after restart; no Session handle is needed. */
    purge(target: PurgePreview | ExactRef<"session">): Promise<SessionPurgeReceipt>;
    /**
     * 一批持久会话的清除预览，共用一次扫盘。删一个项目时逐条 `session.previewPurge()` 每条都要全扫一遍 Run 记录，几百条会话
     * 就是平方级读盘；这里只扫一遍。每一份和逐条拿到的一样。任何一条不在（已清除、不存在、是临时会话）整批失败。
     */
    previewPurgeMany(refs: readonly ExactRef<"session">[]): Promise<readonly PurgePreview[]>;
    /**
     * 一批会话一次清。每一条的语义同 `purge`（同一份决定、同一道屏障、中途失败后拿同一批预览再来一次接着清完），
     * 但 Run 记录只扫一遍。先把每一条都核完再落第一道屏障：一条过期，整批什么都不动。回执与预览同序；编号重复按过期拒。
     */
    purgeMany(previews: readonly PurgePreview[]): Promise<readonly SessionPurgeReceipt[]>;
    /**
     * Inspect interrupted work without replaying it. The App owns exclusive use of its runtime storage.
     *
     * It never replays anything, but it may write: when the session is not busy it first finishes its parked runs, by the
     * Host clock (questions past their expiry are ended; an answer taken but not handed over is handed over; a parked run whose
     * question expired or was cancelled has its board step closed as a crash orphan's is). See `answerInterrupted`.
     */
    inspectRecovery(session: ExactRef<"session">): Promise<SessionRecoveryReport>;
    /**
     * Cancel orphan waits and close an interruption; never executes a new task. Reopen Session before continuing. A write of the
     * run whose outcome nobody knows does not hold this back: the run ends `EFFECT_RECONCILE_REQUIRED`, the write stays unknown
     * and its session tree writes nothing until the App reconciles it (`effects.reconcile`).
     */
    recoverRun(session: ExactRef<"session">, run: ExactRef<"run">, expectedVersion: number): Promise<SessionRecoveryReport>;
    /**
     * Answer the question a run was parked on at a normal shutdown (`RunRecoveryView.canAnswer`), and hand the answer to the
     * session's next run: the run ends `RUN_INTERRUPTED` with the question marked answered, and the answer is queued as the
     * person's next input (peer data for a verified parent answer), keyed by question. The App opens the next round.
     *
     * Who may answer is decided by the facts at this moment, never read from the parked run: the session must be active, and
     * last, synchronously, in the pending ledger's critical section right before the question is settled, the step the run
     * held when it was parked must still be there at the same generation, then `assertBeforeAnswer` (the App's own final
     * check: do the waiting checks before calling, and re-check only a version or token here) must not throw. Any refusal
     * writes nothing; an `assertBeforeAnswer` that returns a Promise is refused too. A crash between settling the question
     * and handing it over is finished by the next inspect, answer or restart. Refusals: `SESSION_RECOVERY_BUSY` (another
     * recovery or a live run), `SESSION_NOT_ACTIVE`, `RUN_NOT_REPLAYABLE` (not this run's question, not parked on it, or an
     * asynchronous `assertBeforeAnswer`), `PENDING_ALREADY_SETTLED`, `PENDING_EXPIRED`, `SESSION_HISTORY_UNAVAILABLE` (stale
     * version), `EFFECT_RECONCILE_REQUIRED`, `TASKBOARD_CONFLICT`, `TASKBOARD_STALE_GENERATION`, and whatever
     * `assertBeforeAnswer` throws.
     */
    answerInterrupted(
      session: ExactRef<"session">,
      run: ExactRef<"run">,
      expectedVersion: number,
      pending: ExactRef<"pending">,
      answer: PendingAnswer,
      options?: PendingAnswerOptions,
    ): Promise<SessionRecoveryReport>;

    /**
     * 默认落盘且加密。临时 Session 要显式声明，不承诺跨进程。
     *
     * **场景包在这里装**（`pack`）。这一条会话之后的每个 Run 都会用上
     * 它：包的 `config` 作为一层进配置链（在 App 显式之下、模块默认
     * 之上），会话工具只在本次目录快照生效，`skills` 进这
     * 一次的可见名单，`rules` 只能加严。
     *
     * **缺 Host 能力在这一刻就失败**：Host 少了它要的能力就在这里抛，不等跑起来才炸。
     *
     * **只落盘包身份（`packId`）。** 声明和执行器是活对象，重启后第一次 `open(ref)` 时由 App 装配时给的
     * `packResolver` 按 `packId` 还原；没给就是重启后不带包，要再装一次。
     *
     * Dynamic tools and their per-turn branches belong only to the session that supplied them.
     */
    create(options?: {
      /** Ephemeral Session.startRun only. Reject to stop dispatch or return a final synchronous check. */
      readonly beforeSingleDispatch?: () => Promise<void | (() => void)>;
      readonly ephemeral?: boolean;
      readonly pack?: ScenarioPack;
      /** 会话工具按 Run 冻结，可由受控子任务继承，不写入 Runtime 目录。 */
      readonly tools?: readonly DynamicTool[];
    }): Promise<Session>;
    /**
     * 按精确引用打开。异应用和已清除的都返回 `undefined`。
     *
     * 第二个参数可把原来的包和新的回调交回这条会话：身份和历史不变，
     * 不新建、不迁移。没给 `pack` 时保持当前进程已装的绑定；这个进程里还没绑过、
     * 会话又记着包身份，就按 `packResolver` 还原。明确给了 `pack` 才在依赖都站住之后
     * 原子替换对下一次 Run 的绑定，并记下新的包身份。没找到人不登记包或执行器。
     */
    open(
      ref: ExactRef<"session">,
      options?: {
        readonly pack?: ScenarioPack;
        /** 空列表卸载。未给 tools 时，换包清空工具，其余保留。 */
        readonly tools?: readonly DynamicTool[];
      },
    ): Promise<Session | undefined>;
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
    /**
     * 这条会话装的那个包，**舰队落成了哪几份档案**。
     *
     * 没装包就是 `undefined`。有它才谈得上「分配角色」：`byRole` 里那
     * 几个引用正是 `dispatchSubagent({ characterRef })` 收的东西——在这
     * 之前 `roster()` 回的是一串纯数据，没有可以派的对象。
     *
     * 回的是一份副本：拿到之后改它碰不到这条会话。
     */
    rosterOf(ref: ExactRef<"session">): PackRoster | undefined;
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
     * 份按的确认。检查点已经不在就在这一步整体失败，**不悄悄退成「只回
     * 对话不回文件」**；只回对话要显式 `scope: "conversation-only"`，那时不碰工作区、不要根。
     */
    previewRewind(input:
      | { readonly session: Session; readonly to: RewindTarget; readonly scope?: "conversation-and-files"; readonly rootRef: ExactRef<"authorized-root"> }
      | { readonly session: Session; readonly to: RewindTarget; readonly scope: "conversation-only"; readonly rootRef?: ExactRef<"authorized-root"> }
    ): Promise<RewindPlan>;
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
      /** 计划里有要回的文件时必须给。 */
      readonly rootRef?: ExactRef<"authorized-root">;
      readonly plan: RewindPlan;
      /** 显式可选：预览之后文件又改过也照样回（不报 `CHECKPOINT_STALE`），会盖掉那些改动。缺省不开。 */
      readonly force?: boolean;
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
 * 与 `SLOT_NAMES`（除由 `createRuntime({ host })` 直接注入的 `host` 外）一一对应；
 * 传入不匹配该槽窄口的实现会在编译期直接报错。
 */
export interface SlotImplementations {
  /** Bounded asynchronous memory queries; the SDK owns candidate access and final checks. */
  readonly "memory-recaller": MemoryRecaller;
  /** Bounded trusted sources to unapproved drafts; persistence and approval stay with Memory. */
  readonly "memory-extractor": MemoryExtractor;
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
  /**
   * 审计投影往外送。**SDK 不带任何后端**（内置 `createLineExporter` 只做
   * 序列化）；不装就是 `unavailable`，调用次数为零。收到的是脱敏后的
   * `AuditEntry` 批；炸了只记一条 `exporter-failed`，业务结果不变。
   */
  readonly exporter: AuditExporter;
}

/**
 * 传进来的槽装配。
 *
 * 已有窄口的槽可以带 `impl`；其余槽只能声明（名字、版本、开关、要
 * 的 Host 能力），带 `impl` 会被类型挡住。
 *
 * Host 不在这里：它是 `createRuntime({ host })` 传进来的，不是一个槽。
 */
export type SlotInput = {
  readonly [K in SlotName]?: K extends keyof SlotImplementations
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
   * 沙箱档位（目录能力这一根轴）。默认只读、无网。和「问不问人」互不牵制。
   */
  readonly posture?: PostureInput;
  /**
   * 策略规则。不给也能跑：同一作用域里读和本机写默认放行，跑命令跟审批档，往外送和破坏默认问；
   * 硬拒绝表与地板始终生效。
   */
  readonly rules?: readonly PolicyRule[];
  /**
   * 唯一一套审批配置：`tier`（`ask-all` / `ask-external` / `auto`，默认 `ask-external`）加可选的
   * `allow` / `deny` 名单与 `neverPrompt`。名单展开成规则和 `rules` 一起过同一个求值器，所以组织和项目
   * 的地板照样盖得住它。
   */
  readonly approvalPolicy?: ApprovalPolicy;
  /**
   * App 的统一权限服务。挂了它，人「允许并记住」的长期授权只存 App（`recordGrant`），求值时同步问 App（`check`），
   * App 的回答在求值顺序里各自那一档生效，盖不过硬拒绝、地板与组织 / 项目的拒绝；SDK 不再自己记长期批准。
   * `identity` 是 Runtime 级身份；每一跑可用 `startAgentRun({ identity })` 覆盖；子代理 / 分叉用 `deriveIdentity`
   * 派生，不给就沿用父级。不给这一项就是原来的样子。
   */
  readonly permissions?: RuntimePermissions;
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
   * 按提示抽取用哪个模型。
   *
   * **不装就没有这个能力**——抽取失败时不回落成整页注入，所以「没装
   * 抽取器」和「抽取失败」一样都是明确的不可用，不是悄悄换一条路。
   */
  readonly extractor?: Extractor;
  /**
   * 出图的协议实现。**SDK 自带一份 OpenAI 兼容的**，同名的由这里覆盖。
   *
   * 和 `slots["model-protocol"]` 分开：那一槽收的是语言模型那种 adapter，
   * 两者的形状不一样。
   */
  readonly imageAdapters?: readonly ImageAdapter[];
  /** Native question/answer protocols. Supplied adapters override built-ins by protocol name. */
  readonly typeSafeAdapters?: readonly TypeSafeAdapter[];
  /**
   * 额外的搜索服务。**同名盖掉随册发的那份**——App 自己那版优先。
   */
  readonly webSearchAdapters?: readonly WebSearchAdapter[];
  /** 额外的语音合成协议。同名盖掉随册发的那份。 */
  readonly speechAdapters?: readonly SpeechAdapter[];
  /** 额外的听写协议。**和上面那张各自独立**——两样常常不是同一家。 */
  readonly transcriptAdapters?: readonly TranscriptAdapter[];
  /**
   * 浏览器与桌面控制。**驱动由 App 或插件提供，SDK 自己不带任何一个。**
   *
   * 不给这一项，`runtime.surfaces` 仍在——只是上面一台都没挂，于是
   * 观察和动作都明确不可用。**这和「没有这个能力」是同一句话**，不是
   * 一条会静默什么都不做的路。
   */
  readonly surfaces?: {
    /** 截图策略。**不给就是脱敏。** */
    readonly screenshots?: ScreenshotPolicy;
    /**
     * 截图脱敏器。SDK 认不出屏幕上哪一块是密码框，所以它不假装认得。
     *
     * 策略是 `redact` 而这个没装：截图**明确不可用**，不是悄悄给原图。
     *
     * **遮罩必须是不透明覆盖**（换掉颜色、透明度拉满）：超界截图在脱敏之后会被缩小，只靠透明藏住的底色缩完照样在。
     */
    readonly redactScreenshot?: (bytes: Uint8Array) => Promise<Uint8Array>;
  };
  /**
   * 一次 Run 走到终态了。**引擎发，App 只决定弹不弹。**
   *
   * 不挂就是不通知——档位再高也没人接。目的地只有这一种形态：
   * 进程内回调。任意网址和任意令牌在 `notify` 那一侧就拒了。
   */
  readonly onRunSettled?: NotifySink;
  /**
   * Each model request an Agent run's loop sends, once its outcome is known: the body as handed to the Host (attachments as
   * placeholders), its run, session, call id and target. For an App that keeps its own record of what was sent. Synchronous, never
   * awaited, a throw is dropped; not given, nothing is copied.
   */
  readonly onModelRequest?: ModelRequestObserver;
  /**
   * 后台队列到点了要跑什么。**App 在装配时挂一次，重启之后重新挂。**
   *
   * 落盘的是「跑什么」这份事实（种类加一份可序列化的载荷），不是这个
   * 函数——函数落不了盘。不挂就是这台 Runtime 没有队列：`enqueue` 明确
   * 失败，**不是排上了然后永远不跑**。
   *
   * `signal`：这一次执行的取消信号，`runtime.queue.cancel(ref)` 叫到正在跑的这一条时触发；照它停下手里的活。
   * 已经派出、结果说不准的外部写照旧抛 `EFFECT_RECONCILE_REQUIRED`，那一条进对账。只收一个参数的回调照样能挂。
   */
  readonly onQueuedWork?: (task: QueuedTask, signal: AbortSignal) => Promise<void | QueueWorkResult>;
  /** 可选的向量召回后端。**不装就退关键词，而且回执如实说没向量化。** */
  readonly vectorRecall?: VectorBackend;
  /**
   * 重启后还原会话的场景包。会话只落盘包身份（`packId`），重开（`sessions.open(ref)` 不带 `pack`）时
   * 按它问这里要回那一包和这条会话的执行器。不给、或回 `undefined`，会话照常打开，只是不带包。
   */
  readonly packResolver?: PackResolver;
  /** One counter for actual context wrappers, compaction and per-request memory limits. */
  readonly contextTokenCounter?: TokenCounter;
  /** Versioned App policy and durable undo journal; no assistant-reply automation. */
  readonly memoryPromotion?: MemoryPromotionPolicy;
  /** 当前使用方、分类和 scope grant；查询不能自行构造这些许可。 */
  readonly memoryAuthority?: MemoryAuthority;
  /** App-owned source originals and their current validity; never supplied by a model or candidate payload. */
  readonly memorySources?: MemorySourcePort;
  /**
   * App 的协作口：每次派出前问一句 App 同不同意（[派出的四步](../../../../../docs/slices/taskboard-collaboration.md)）。
   *
   * **不给就没有这一道 App 复核**，只做 Runtime 自己的核对。拒绝（含抛错、答复不合规矩）：那次尝试记 `refused`，
   * 步骤原样退回，零派出。它是第 2 层的实现注入，不是插件槽——SDK 没有内置实现可换。
   */
  readonly collaborationHost?: CollaborationHost;
  /**
   * The App reads named headers and error codes from a provider's answer (its own gateway's), and says whether a rejected
   * request may be sent again. Waiting, counting and showing the retry stay with `defaults.retry`. Applies to every model
   * call of this Runtime: agent rounds, single runs, summaries and subagents.
   */
  readonly modelAnswers?: ModelAnswerReader;
  /**
   * App 的板规则：模型这一跑能不能读、改某张板（[任务板重构](../../../../../docs/slices/taskboard-refactor.md) T4）。
   * 板工具、派子任务、交接、`board-wait` 等别的板上的一步、会话之间寄信够不够得着，都先问它；不许就
   * `TASKBOARD_ACCESS_DENIED`（寄信是 `DELIVERY_SCOPE_REFUSED`），零写入。**不给就是每一张板都可读可写。**
   * SDK 不内置任何判断（不认识项目、账号）。App 自己调 `runtime.boards`（含删板）不问它。
   */
  readonly objectiveVerifiers?: Readonly<Record<string, import("../../agent/core/index.js").ObjectiveVerifier>>;
  readonly boardAccess?: BoardAccess;
  /**
   * App 的可达判定：会话之间寄信（`request` / `notice` / `reply`，及模型发的 `inject` / `status` / `cancel-request`）
   * 够不够得着。**谁能给谁发由产品定，SDK 只负责送。** 给了它时，寄信够得着 = 同一棵会话树，或它回 `true`；不再看
   * 双方在板上有没有持有步骤。抛错或回的不是 `true` 按够不着：`DELIVERY_SCOPE_REFUSED`、零入队。只回答够不够得着，
   * 不带也不改变信的位置、主体或权限；交接（`handoff`）不受它影响，仍是同一张板上换手；模型归档 / 分叉别的会话也不受
   * 它影响。**不给时与原来完全一样**（同一棵会话树，或经板够得着）。
   */
  readonly sessionsReach?: SessionsReach;
  /**
   * App 的检查器：等待可以挂在 App 管的外部事情上（[统一协作合同](../../../../../docs/slices/taskboard-collaboration.md)「外部条件」）。
   *
   * **不给就没有外部条件。** 检查器只读、有界、每次按当前授权复核；Runtime 按有界的节奏去问，从不经过模型。它是第 2 层的
   * 实现注入，不是插件槽——检查的真值在 App 一处。
   */
  readonly conditionCheckers?: ConditionCheckers;
  /**
   * Trusted App write fence and logical write observer on Runtime storage. Receives logical `kind` names
   * (`"sessions"`, `"memories"`, etc.) without coupling to internal owner prefixes.
   * Never bypasses Runtime closed state or Host storage guarantees.
   */
  readonly storageGuard?: StorageGuard;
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

export { createRuntime } from "./assemble-runtime.js";
