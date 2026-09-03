import { createArtifactRegistry, type ArtifactRegistry } from "../../artifact/core/index.js";
import {
  createCharacterRegistry,
  defaultExecutor,
  type CharacterRegistry,
} from "../../character/core/index.js";
import {
  createDeliveryBox,
  type DeliveryBox,
  type DeliveryLimits,
} from "../../delivery/core/index.js";
import {
  createExtractionInbox,
  createMemoryStore,
  type ExtractionInbox,
  type MemoryStore,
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
  type IndexBuild,
  type SourceRegistry,
} from "../../source/core/index.js";
import { DEFAULT_TOOL_LIMITS } from "../../tool/core/index.js";
import { toolRegistrationsFrom } from "../../mcp/core/index.js";
import { createIgnoreRules } from "../../context/core/index.js";
import {
  assertIntentUnchanged,
  createSkillRegistry,
  discoverSkills,
  prepareSkillIntent,
  type DiscoveryIndex,
  type SkillRegistry,
} from "../../skill/core/index.js";
import {
  assertNoImplicitInheritance,
  assertReportIsBounded,
  createSubagentTracker,
  intersectPermissions,
  MAX_REPORT_SUMMARY_CHARS,
  type SubagentLimits,
  type SubagentState,
} from "../../orchestration/core/index.js";
import { createMcpRegistry, type McpRegistry } from "../../mcp/core/index.js";
import { createHookBus, type HookBus } from "../../hooks/core/index.js";
import { createUsageLedger, type UsageBudget } from "../../model/core/index.js";
import type { AuditEntry, AuditSink } from "../../observability/core/index.js";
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
import { DENY_ALL, HOST_PROTOCOL_MAJOR, isCapabilityPresent } from "../../host/core/index.js";
import {
  assertAssembled,
  assertCapability,
  buildCapabilityReport,
  createSeededRandom,
  createSystemRandom,
  resolvePreset,
  runIdempotent,
  ScopedStorage,
  type AssembledModules,
  type CapabilityReport,
  type IdempotentOutcome,
  type RandomSource,
  type RuntimePreset,
} from "../../runtime/core/index.js";
import type {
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
  type Session,
} from "../../session/core/session.js";
import type { Run } from "../../session/core/run.js";
import {
  createAdapterRegistry,
  type ModelEvent,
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
import { createModelCatalog, type ModelCatalog } from "../../model/core/index.js";
import {
  beginIntake,
  bindAttachments,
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
  isToolAllowed,
  resolveModeLimits,
  runAgentLoop,
  type AgentControl,
  type AgentMode,
  type AgentStartInput,
} from "../../agent/core/index.js";
import { createSystemToolRunner } from "./system-tools.js";
import {
  assembleAgentContext,
  packToMessages,
  type AgentContextOptions,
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
  freezeRules,
  resolvePosture,
  type EffectChain,
  type PolicyRule,
  type Posture,
  type PostureInput,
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
  readonly capabilityReport: CapabilityReport;
  /** 这次装配了哪些域。未装配的域入口不可用。 */
  readonly assembled: AssembledModules;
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
   * 长期 Goal。**节点全绿 ≠ Goal 满足**——验收说了才算。
   * 计划器只出提案，确认之前图、Run、Agent 的写入次数为零。
   */
  readonly goals: GoalRegistry;
  /** 任务图。**整张成功或整张为零**，改节点要带当前版本。 */
  readonly boards: TaskBoardStore;
  /** 同一 App 内 Session 之间寄信。**送达 ≠ 接受 ≠ 完成。** */
  readonly delivery: DeliveryBox;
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
   * 开一批本机吸入。字节从 Host 磁盘直接进 Host 暂存，
   * **域代码一个字节都拿不到**。Host 没有这个能力时明确失败。
   */
  beginIntake(rootRef: ExactRef<"authorized-root">): IntakeBatch;
  /**
   * 所有会改外界的动作共用的唯一一条门。写文件、跑命令、工具出网、
   * 改数据库、对外投递都从这里过。**模型出网不在这条链上。**
   */
  readonly effects: EffectChain;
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
  }>;
  /** 这次冻住的两轴档位：沙箱能到哪、问不问人、有没有网。 */
  readonly posture: Posture;
  /**
   * 幂等地跑一次命令。同键同内容回放上次结果，同键不同内容冲突。
   */
  idempotent<T>(
    input: { readonly command: string; readonly key: string; readonly fingerprint: string },
    run: () => Promise<T>,
  ): Promise<IdempotentOutcome<T>>;
  /** 领域和 App 问「现在几点」的唯一入口，不直取系统时钟。 */
  readClock(): Promise<ClockReading>;
  readonly credentials: {
    /** 写入或清除（空字节即清除）。回来只有引用和状态，没有明文。 */
    write(input: CredentialWriteInput): Promise<CredentialSnapshot>;
    /** 查状态，不读明文。 */
    inspect(input: {
      readonly ref: ExactRef<"credential">;
      readonly label: string;
    }): Promise<CredentialSnapshot>;
  };
  readonly sessions: {
    /** 默认落盘且加密。临时 Session 要显式声明，不承诺跨进程。 */
    create(options?: { readonly ephemeral?: boolean }): Promise<Session>;
    /** 按精确引用打开。异应用和已清除的都返回 `undefined`。 */
    open(ref: ExactRef<"session">): Promise<Session | undefined>;
    /**
     * 从一个已脱敏的包新建 Session。包坏了或版本认不出来就失败。
     * **不迁移密钥和授权根**——那两样是这台机器上的事实。
     */
    import(value: unknown): Promise<Session>;
  };
  /**
   * 已授权的项目。**每一次授权各自成立**，额外目录不并进原根；
   * 档位绑在这一份根上，根换了旧档位作废。
   */
  readonly workspace: Workspace;
  shutdown(): Promise<ShutdownReceipt>;
}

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
  /** 策略规则。默认拒绝——不给规则就什么改世界的事都做不了。 */
  readonly rules?: readonly PolicyRule[];
  /** 一批吸入的数量与体积上限。**App 可配置**，语义不变。 */
  readonly intakeLimits?: IntakeLimits;
  /**
   * 安全摘要落点。**App 可配置**——挂哪个 sink 是 App 的事。
   *
   * 不挂也行，但那些只能事后报的失败（例如事件账没落下去）就没有出口。
   * 所以不挂时我们仍然不吞：见 `onLedgerFailure`。
   */
  readonly audit?: AuditSink;
  /**
   * 跨次 token 上限。**App 可配置**；到达之后不再发出。
   * 不给就是不限。未知用量**不当成零**，见 `usage`。
   */
  readonly tokenBudget?: number;
  /** 资源容量上限。**App 可配置**，语义不变。 */
  readonly resourceLimits?: ResourceLimits;
  /** 子 Agent 的派出深度与并发上限。**App 可配置。** */
  readonly subagentLimits?: SubagentLimits;
  /** 投递的 TTL、跳数、扇出上限。**App 可配置。** */
  readonly deliveryLimits?: DeliveryLimits;
  /** 要不要装上内置的 Character 目录。**默认不装**——不强制产品人格。 */
  readonly builtInCharacters?: boolean;
  /** 可选的向量召回后端。**不装就退关键词，而且回执如实说没向量化。** */
  readonly vectorRecall?: VectorBackend;
  /** 要不要打开记忆提炼。**默认关**——默认不悄悄记。 */
  readonly memoryExtraction?: boolean;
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

export async function createRuntime(input: CreateRuntimeInput): Promise<Runtime> {
  const app = validateAppIdentity(input.app);
  if (input.host === undefined || input.host === null) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A Host is required.");
  }

  // 握手是这条链上唯一先发的命令。它之后的每一次检查失败都必须
  // 让后续 Host 命令次数为零——所以先全部核完，再交出 Runtime。
  // 预设与档位先解析：想关硬边界、或给出非法档位组合，都在**握手之前**
  // 失败，Host 命令次数为零。
  const assembled = resolvePreset(input.preset ?? "model-only", input.disable ?? []);
  const posture = resolvePosture(input.posture ?? {});
  const rules = freezeRules(input.rules ?? []);

  const receipt = await input.host.handshake({ app });
  assertProtocol(receipt.manifest);
  assertCapabilities(receipt.manifest.capabilities, input.require ?? []);
  // 放行声明必须在交出 Runtime 之前落到 Host 上，否则会出现
  // 「Runtime 已 ready 但闸还没设」的空窗。
  await input.host.allowNetwork(input.network ?? DENY_ALL);

  const identity: RuntimeIdentity = {
    app,
    ownerSubjectId: receipt.ownerSubjectId,
    runtimeInstanceId: receipt.runtimeInstanceId,
  };
  let state: RuntimeState = "ready";
  let lastClock: ClockReading = receipt.clockBaseline;
  const report = buildCapabilityReport(receipt.manifest.capabilities, input.require ?? []);
  const store = new ScopedStorage(input.host.storage, identity);
  const random =
    input.randomSeed === undefined ? createSystemRandom() : createSeededRandom(input.randomSeed);
  // 关闭时要排空，所以开出去的 Run 都记着。
  const live = new Set<Run>();
  let nextId = 0;
  const resources = createResourceStore(
    () => {
      nextId += 1;
      return `${nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
    },
    input.resourceLimits ?? DEFAULT_RESOURCE_LIMITS,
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
  const effects = createEffectChain({
    newId: () => {
      nextId += 1;
      return `${nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
    },
    rules,
    posture,
  });
  const workspace = createWorkspace({ host: input.host, defaultPosture: posture.sandbox });
  const tools = createToolCatalog();
  const systemTools = resolveSystemTools({ assembled });
  const models = createModelCatalog(() => {
    nextId += 1;
    return `${nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
  });
  // 协议名单在装配根落一次。加一个协议 = 往 BUILT_IN_ADAPTERS 里加一份
  // adapter；Session、Run、Agent 循环一行都不用改。
  /**
   * 工具调用器**只在这里建**。
   *
   * 之前公开入口和 Agent 循环各建一份，接钩子的时候两边都漏了——
   * 一个必须发生的检查，只有在唯一的构造点上才谈得上「一定接上」。
   */
  const buildInvoker = (): ToolInvoker =>
    createToolInvoker({ catalog: tools, effects, resources, allowed: systemTools, hooks });

  const selectAdapter = createAdapterRegistry(BUILT_IN_ADAPTERS);

  // 没人接的事件账失败。**至少留在这里问得出来**，不彻底消失。
  const ledgerFailures: AuditEntry[] = [];
  // 跨次预算。**一个 Runtime 一本账**——每条 Session 一本就不叫「跨次」了。
  const usage = createUsageLedger(input.tokenBudget);
  // 钩子总线。**一条总线，接在工具那道门上**——不另开一条写文件的链。
  const hooks = createHookBus();
  const skills = createSkillRegistry();
  const mcp = createMcpRegistry();
  // 派出深度与并发。**递归会把机器打满**，所以超限稳定失败。
  const subagents = createSubagentTracker(input.subagentLimits);
  /**
   * 这台 Runtime 上建过或打开过的 Session。
   *
   * 投递用它判「收件人存在且有权」。**按身份隔离的存储已经保证了
   * 打不开别人的 Session**，所以这里只需要「见过没见过」。
   */
  const knownSessions = new Set<string>();
  const domainId = (): string => {
    nextId += 1;
    return `${nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
  };
  const goals = createGoalRegistry();
  const boards = createTaskBoardStore(domainId);
  /**
   * 投递只在**同一个 App 主人**内。收件人必须是这台 Runtime 上活着的
   * Session——不存在、已关、越权都在发出前拒绝，不入队再退。
   */
  const delivery = createDeliveryBox({
    newId: domainId,
    // 这台 Runtime 上建过或打开过的 Session 才收得到信。
    // **一个从没见过的引用不该收信**——那要么是打错了，要么是别的应用的。
    canReceive: (session) => knownSessions.has(session.id),
    ...(input.deliveryLimits === undefined ? {} : { limits: input.deliveryLimits }),
  });
  const characters = createCharacterRegistry({
    // **内置目录 App 可以整份关掉**——不强制产品人格。
    includeBuiltIns: input.builtInCharacters === true,
  });
  const memory = createMemoryStore({
    newId: domainId,
    ...(input.vectorRecall === undefined ? {} : { vector: input.vectorRecall }),
  });
  const memoryInbox = createExtractionInbox({
    store: memory,
    newId: domainId,
    // **默认关。** 悄悄记是这一块点名要挡的事。
    enabled: input.memoryExtraction === true,
  });
  const artifacts = createArtifactRegistry({ newId: domainId });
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
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
            resolve(event);
          }
        });
      });
      return { runRef: run.ref, text, terminal };
    },
  });

  const sessionDeps = () => ({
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
        code: (error as { code?: string } | undefined)?.code ?? "STORAGE_WRITE_FAILED",
      };
      ledgerFailures.push(entry);
      // 审计挂了不改变业务结果，所以它自己抛也不能往上传。
      try {
        input.audit?.record(entry);
      } catch {
        // 落点坏了不是业务失败。上面那份账仍然记住了这件事。
      }
    },
    // 血缘核对在这里挂上。占位串的随机段走 Runtime 的随机源：
    // **固定串意味着消息正文里写上同一串就能把图片替到那里去**。
    bindAttachments: (bindings: readonly ResourceBinding[], nowMs: number) =>
      bindAttachments({
        store: resources,
        bindings,
        nonce: random.nextBelow(0xffffffff).toString(36),
        nowMs,
      }),
    assertBindable: (binding: ResourceBinding) => resources.assertUsableAs(binding.ref, binding.as),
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
        limits: input.intakeLimits ?? DEFAULT_INTAKE_LIMITS,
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

    async discoverSkillsIn(
      rootRef: ExactRef<"authorized-root">,
      options: { readonly dirs?: readonly string[] } = {},
    ): Promise<DiscoveryIndex> {
      assertReady(state);
      assertAssembled(assembled, "workspace", "Discovering skills");
      const reader = workspace.reader(rootRef);
      return discoverSkills({
        // **唯一的入口是「读」。** 结构上就跑不了 payload。
        read: async (dir) => {
          const listed = await reader.list({ path: dir });
          const files: { path: string; text: string }[] = [];
          for (const entry of listed.entries) {
            // 一层子目录：约定是 `<dir>/<名字>/SKILL.md`。
            if (entry.kind === "dir") {
              const inner = await reader.list({ path: entry.path });
              for (const child of inner.entries) {
                if (child.kind === "file" && /(?:^|\/)SKILL\.md$/i.test(child.path)) {
                  files.push({ path: child.path, text: (await reader.read({ path: child.path })).text });
                }
              }
            } else if (/(?:^|\/)SKILL\.md$/i.test(entry.path)) {
              files.push({ path: entry.path, text: (await reader.read({ path: entry.path })).text });
            }
          }
          return files;
        },
        ...(options.dirs === undefined ? {} : { dirs: options.dirs }),
        // 遵守忽略规则：被忽略的依赖目录里那些 SKILL.md 不出现。
        ignore: createIgnoreRules(),
      });
    },

    async ingestSourceFrom(request): Promise<IndexBuild> {
      assertReady(state);
      assertAssembled(assembled, "workspace", "Ingesting a source");
      const reader = workspace.reader(request.rootRef);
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
      assertAssembled(assembled, "typedFunction", "Registering a function contract");
      return functions;
    },

    get runFunction() {
      assertAssembled(assembled, "typedFunction", "Running a function");
      return functionEngine.run;
    },

    get replayFunction() {
      assertAssembled(assembled, "typedFunction", "Replaying a function result");
      return functionEngine.replay;
    },

    get resources() {
      return resources;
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
        workspace,
        rootRef,
        mutator: runtime.createMutator({ rootRef, mode: "build" }),
        pendings: effects.pendings,
        ignore: createIgnoreRules(),
        now: () => runtime.readClock(),
      });
    },
    createMutator({ rootRef, mode }): WorkspaceMutator {
      assertReady(state);
      assertAssembled(assembled, "workspace", "Changing files in a project");
      const root = workspace.get(rootRef);
      if (root === undefined) {
        throw createPrologueError("ROOT_NOT_FOUND", "That authorized root is not available.");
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
      });
    },
    async idempotent<T>(
      idempotentInput: { readonly command: string; readonly key: string; readonly fingerprint: string },
      run: () => Promise<T>,
    ): Promise<IdempotentOutcome<T>> {
      assertReady(state);
      assertCapability(report, "storage", "Idempotency keys");
      return runIdempotent(store, idempotentInput, run);
    },
    async readClock(): Promise<ClockReading> {
      assertReady(state);
      return assertClockAdvanced(lastClock, (lastClock = await input.host.readClock()));
    },
    credentials: {
      async write(writeInput: CredentialWriteInput): Promise<CredentialSnapshot> {
        assertReady(state);
        return input.host.writeCredential(writeInput);
      },
      async inspect(inspectInput: {
        readonly ref: ExactRef<"credential">;
        readonly label: string;
      }): Promise<CredentialSnapshot> {
        assertReady(state);
        return input.host.inspectCredential(inspectInput);
      },
    },
    sessions: {
      async create(options: { readonly ephemeral?: boolean } = {}): Promise<Session> {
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
      assertCapability(report, "workspace.read", "Reading an authorized project");
      assertAssembled(assembled, "workspace", "Reading an authorized project");
      return workspace;
    },
    async startAgentRun({ session, rootRef, start, agent, runTool, context: input_context }) {
      assertReady(state);
      assertAssembled(assembled, "agent", "Running an Agent");

      // 一、冻住这一轮的配方：模式、工具名单、出网、工作目录，全求交。
      const available = systemTools.filter((tool) => tool.available).map((tool) => tool.name);
      const frozen = freezeStart({
        start: agent,
        posture,
        assembled,
        networkCeiling: input.network ?? DENY_ALL,
        availableToolNames: [...available, ...tools.list().map((entry) => entry.name)],
      });

      // 二、模式限制 ∩ 这一份根的档位。
      const mutator = runtime.createMutator({ rootRef, mode: frozen.limits.mode });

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
      const character =
        agent.characterRef === undefined
          ? defaultExecutor({ ceilingTools })
          : characters.freeze({
              ref: agent.characterRef,
              ceilingTools,
              ceilingSandbox: posture.sandbox,
            });

      // 三、告诉模型有哪些工具：闭集里可用的 ∩ 开始输入的名单 ∩ 档案。
      const characterTools = new Set(character.tools);
      const toolSpecs = systemTools
        .filter(
          (tool) => tool.available && isToolAllowed(frozen, tool.name) && characterTools.has(tool.name),
        )
        .map((tool) => ({
          name: tool.registration.name,
          description: tool.registration.description,
          parameters: tool.registration.parameters,
        }));

      /**
       * 三点五、记忆召回。
       *
       * **只有档案说要读才读。** 默认不读——一个默认就把过去的东西塞进
       * 每次对话的 SDK，等于替 App 决定了「记得住」这件事。
       *
       * 召回来的东西**是数据**：它以 `cross-session` 来源进包，和网页
       * 一视同仁，改不了指令也改不了权限。
       */
      const recalled =
        character.memoryPolicy.recall === true
          ? memory.toContextItems(
              memory.recall({
                scope: "app",
                owner: identity.app.appId,
                keywords: start.messages.flatMap((message) => message.text.split(/\s+/).slice(0, 12)),
              }),
              2000,
            )
          : [];

      // 四、装上下文：项目指令（要信任）、嵌套规则、用户消息，按预算打包。
      const assembled解 = await assembleAgentContext({
        reader: workspace.reader(rootRef),
        workingDirectory: frozen.workingDirectory,
        messages: start.messages,
        options: input_context ?? {},
        now: () => runtime.readClock(),
        recalled,
      });

      const control = createAgentControl(frozen);
      const invoker = buildInvoker();
      const executor =
        runTool ??
        createSystemToolRunner({
          workspace,
          rootRef,
          mutator,
          pendings: effects.pendings,
          ignore: assembled解.ignore,
          now: () => runtime.readClock(),
          /**
           * 派子 Agent。**同一个 Runtime、同一条副作用链、同一本事件账**
           * ——它是调度，不是第二套执行核。
           */
          dispatchSubagent: async (request) => {
            assertNoImplicitInheritance(request);
            subagents.assertCanDispatch();
            const effective = intersectPermissions({
              parent: {
                // 父亲的有效名单 = 本 Run **真正开着**的那些：装配了、
                // 而且没被开始输入收窄掉。不是闭集全体。
                tools: systemTools
                  .filter((tool) => tool.available && isToolAllowed(frozen, tool.name))
                  .map((tool) => tool.name),
                network: { model: frozen.network.model === true, web: frozen.network.web === true },
              },
              requested: request,
              host: systemTools.filter((tool) => tool.available).map((tool) => tool.name),
              policyAllowed: systemTools.map((tool) => tool.name),
            });
            subagents.enter();
            try {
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
                },
                agent: {
                  idempotencyKey: `${frozen.idempotencyKey}/${request.idempotencyKey}`,
                  mode: frozen.limits.mode,
                  toolNames: effective.tools,
                  network: { model: effective.network.model, web: effective.network.web },
                },
              });

              let text = "";
              const state = await new Promise<SubagentState>((resolve) => {
                child运行.run.subscribe((event) => {
                  if (event.type === "text-delta") {
                    text += event.text;
                  }
                  if (event.type === "completed") {
                    resolve("completed");
                  }
                  if (event.type === "failed") {
                    resolve("failed");
                  }
                  if (event.type === "cancelled") {
                    resolve("cancelled");
                  }
                });
              });

              /**
               * **只回摘要。** 子对话原文、推理过程、大工具输出都不进父亲
               * 的消息——父亲的窗口不是子任务的日志。所以这里截断，而
               * `assertReportIsBounded` 是第二道。
               */
              return assertReportIsBounded({
                sessionRef: child.ref,
                state,
                summary:
                  text.trim().length > 0
                    ? text.trim().slice(0, MAX_REPORT_SUMMARY_CHARS)
                    : `the subagent ended as ${state} without saying anything`,
                // 已终态 Run 的事件账在 Session 那边，父亲要细节就按引用去读。
                refs: [],
                terminal: true,
              });
            } finally {
              subagents.leave();
            }
          },
          /**
           * 编排入口。**每一个都委托给已有主人**——这一层不另存一份状态。
           * 操作别人的 Session 要经策略，所以这些工具的 `effectKind` 是
           * `mutate-external`，它们走的是同一道门。
           */
          orchestration: {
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
              const parent = await openSession(sessionDeps(), mintRef("session", request.session));
              if (parent === undefined) {
                throw createPrologueError("SESSION_NOT_ACTIVE", "That session is not available.");
              }
              const { session: child } = await parent.fork({
                inheritance: request.inheritance,
                ...(request.anchor === undefined ? {} : { anchor: mintRef("run", request.anchor) }),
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
                throw createPrologueError("SESSION_NOT_ACTIVE", "That session is not available.");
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
          },
          /** 跑一个 Skill。权限岛在 `prepareSkillIntent` 里求交。 */
          invokeSkill: async (request) => {
            const [id, version] = request.skill.split("@");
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
              hostTools: systemTools.filter((tool) => tool.available).map((tool) => tool.name),
              configuredCredentials: [],
            });
            // 接受之前复验指纹。**用户改了参数再点执行，旧意图必须失效。**
            assertIntentUnchanged(intent);
            return {
              skillRef: intent.skillRef,
              mode: intent.mode,
              summary: `prepared with tools [${intent.tools.join(", ") || "none"}]`,
              refs: [],
            };
          },
        });

      const packed = { ...start, rootRef, messages: packToMessages(assembled解.pack) };
      const run = await session.startRun(packed, async (ctx) =>
        runAgentLoop({
          host: input.host,
          start: packed,
          frozen,
          control,
          invoker,
          runTool: executor,
          toolSpecs,
          adapter: selectAdapter(packed.protocol),
          usage,
          bindAttachments: (bindings: readonly ResourceBinding[], nowMs: number) =>
            bindAttachments({
              store: resources,
              bindings,
              nonce: random.nextBelow(0xffffffff).toString(36),
              nowMs,
            }),
          now: () => runtime.readClock(),
          emit: ctx.emit,
          isCancelled: ctx.isCancelled,
          setHandleId: ctx.setHandleId,
        }),
      );
      return { run, control, pack: assembled解.pack };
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
