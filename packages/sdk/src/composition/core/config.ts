import { DEFAULT_MEMORY_MAX_REVISIONS_PER_ENTRY, DEFAULT_MEMORY_MODEL_ORIGIN, DEFAULT_MEMORY_PRESET, type MemoryModelOrigin, type MemoryPolicyConfig } from "../../memory/core/index.js";
import { DEFAULT_INPUT_ORIGINAL_CHARS, DEFAULT_IMAGE_LIMITS, DEFAULT_MODEL_TIMEOUT_MS, DEFAULT_PROBE_MAX_TOKENS, type ImageLimits, type PriceEstimator } from "../../model/core/index.js";
import {
  boundedTurns,
  DEFAULT_REPLY_LIMITS, type ReplyLimits,
  DEFAULT_REPEAT_NOTICE_LIMITS,
  type RepeatNoticeLimits,
  DEFAULT_DIAGNOSTIC_COMMANDS,
  DEFAULT_TODO_LIMITS,
  type TodoLimits,
} from "../../agent/core/index.js";
import { DEFAULT_REMINDER_LIMITS, type ReminderLimits, DEFAULT_WORKING_WINDOW, DEFAULT_CONTEXT_WINDOW_TOKENS, DEFAULT_MICRO_COMPACTION, MAX_INSTRUCTION_CHARS, type UntrustedLimit, type MicroCompactionLimits } from "../../context/core/index.js";
import { DEFAULT_UI_LIMITS, type UiLimits } from "../../ui-control/core/index.js";
import { DEFAULT_DELIVERY_LIMITS, type DeliveryLimits } from "../../delivery/core/index.js";
import {
  DEFAULT_BACKGROUND_LIMITS,
  DEFAULT_QUEUE_RETRY,
  type QueueRetry,
  DEFAULT_CONTINUATION_COALESCE_MS,
  DEFAULT_BOARD_LIMITS,
  DEFAULT_SUBAGENT_LIMITS,
  DEFAULT_WAIT_LIMITS,
  type BackgroundLimits,
  type BoardLimits,
  type SubagentLimits,
  type ExternalLimits,
  type WaitLimits,
} from "../../orchestration/core/index.js";
import {
  DEFAULT_INTAKE_LIMITS,
  resolveParseLimits,
  DEFAULT_PARSE_LIMITS,
  collectionRatio,
  DEFAULT_RESOURCE_LIMITS,
  type ParseLimits,
  type IntakeLimits,
  type ResourceLimits,
} from "../../resource/core/index.js";
import { DEFAULT_SOURCE_INGEST_PARALLEL, DEFAULT_SOURCE_LIMITS, type SourceLimits } from "../../source/core/index.js";
import { DEFAULT_MAX_SKILL_BODY_CHARS, DEFAULT_SKILL_SUMMARY_CHARS } from "../../skill/core/index.js";
import { DEFAULT_BRANCH_SUMMARY_CHARS, DEFAULT_ENTRY_LIMITS, DEFAULT_INPUT_QUEUE_LIMITS, DEFAULT_OBJECTIVE_LIMITS } from "../../session/core/index.js";
import { DEFAULT_CODE_BUDGET, resolveCodeBudget, type CodeLimits, DEFAULT_DISCOVERY, type DiscoverySettings, DEFAULT_ALLOW_MODEL_TEXT_LIMIT, DEFAULT_QUICK_TOOL_TIMEOUT_MS, DEFAULT_SURFACE_TOOL_LIMITS, DEFAULT_TOOL_LIMITS, toolPoolWidth, type SurfaceToolLimits } from "../../tool/core/index.js";
import type { ModelParamDefaults, ModelProtocol, ReasoningEffort, SelectAdapter } from "../../model/core/index.js";
import { createPrologueError } from "../../kernel/core/index.js";
import { DEFAULT_COMMAND_TIMEOUT_MS, DEFAULT_WORKSPACE_READ_LIMITS, type WorkspaceReadLimits } from "../../workspace/core/index.js";
import {
  freezeReferenceKinds,
  isPendingQuestionType,
  PENDING_QUESTION_TYPES,
  QUESTIONNAIRE_LIMITS,
  resolveQuestionnaireLimits,
  type PendingQuestionType,
  type QuestionnaireLimits,
} from "../../effect-policy/core/index.js";

/**
 * 按模块分组的配置。
 *
 * **不往 `createRuntime` 顶层堆。** 顶层一长，就没人找得到某个旋钮属于
 * 哪个模块，也说不清谁盖得住谁。
 *
 * 判据只有一句：**换一个场景（写代码 / 写文章 / 客服）这个数会不会变？**
 * 会变就该在这里；不会变、而且配掉就没有笼子的，是硬边界，不进这份表
 * （例如硬敏感名单、系统工具闭集、导出脱敏）。
 */
export interface ModuleConfig {
  readonly agent?: Readonly<{
    /** 一次运行最多几轮（默认 20）。写代码要得多，问一句要得少。用完且还需下一轮以 `AGENT_BUDGET_EXCEEDED` 收尾，话里说清用了几轮。 */
    maxTurns?: number;
    /**
     * 护栏自己挂了按哪边算。**默认 `trip`（保守）**。
     *
     * 配成 `allow` 得 App 明说：一条核不动的护栏等于没核过，而
     * 「没核过就放行」是把保守档偷偷降成宽松档。
     */
    guardrailOnError?: "trip" | "allow";
    /** `debug` 认哪几条诊断命令。 */
    diagnosticCommands?: readonly string[];
    /** 一跑最多跑多久。 */
    maxWallClockMs?: number;
    /** 空回复和有效续写的独立额外尝试预算。 */
    reply?: Partial<ReplyLimits>;
    /** 重复提醒的阈值：连续多少次给一次提醒（只提醒，不停 Run）。某一类设成 `Infinity` 就不提醒那一类。 */
    repeatNotice?: Partial<RepeatNoticeLimits>;
    /** 一次自节奏休眠最长多久（毫秒）。默认 10 分钟。 */
    sleep?: Readonly<{ maxMs?: number }>;
    /** 待办清单最多几条（默认 100）、一条最多多长（默认 1000 字）。超了截断并在工具结果里说清。 */
    todo?: Partial<TodoLimits>;
  }>;
  readonly context?: Readonly<{
    /** Tool reminder display per observation. Zero disables reminders, Infinity removes a display limit. */
    reminders?: Partial<ReminderLimits>;
    /**
     * 项目指令文件叫什么。别家 harness 用别的名字，
     * 写死一份就是要求所有人改成我们的叫法。
     */
    instructionNames?: readonly string[];
    /** 默认忽略哪些目录。**这不是硬敏感名单**，那一份配不掉。 */
    ignored?: readonly string[];
    /** 一份项目说明最多带多少字。 */
    maxInstructionChars?: number;
    /**
     * 一条不可信内容（网页、工具结果、召回记忆、资料命中、别的会话来的话）最多带多少字进包。
     * 给数字按字符数，给 { windowRatio } 按本次窗口的这个比例推导单条字符上限。
     * **不给就不截**——SDK 不替 App 定这个数；窗口预算照样管整包放不放得下。
     * 超了截断、文字里留痕，并发一条 `context-truncated` 事件。固定文本资料按它切段，不截。
     * 不是至少 1 的数按没给算（记开发期诊断，带收到的原值）——写错了等于没设，下层也没给就不截，没有兜底的数；`Infinity` 是明说「不截」，盖掉下层给的数。
     */
    maxUntrustedChars?: UntrustedLimit;
    /** 估出来的对话 token 数过了这个就先压一次。 */
    compactAboveTokens?: number;
    /** Dynamic defaults. An absolute threshold in this layer overrides triggerRatio. */
    compaction?: Readonly<{ maxOriginChars?: number; maxSummaryBytes?: number; triggerRatio?: number; keepTailRatio?: number; beforeCompactionTimeoutMs?: number }>;
    /** 每轮发出前把较旧的工具观察收成短标记：最近几轮全文、多小的不收。 */
    microCompaction?: Partial<MicroCompactionLimits>;
  }>;
  readonly tool?: Readonly<{
    /**
     * 工具超时的天花板。默认不设业务时限，按可安全传递的整毫秒表示。系统工具里本来就可能跑很久的那一档（跑命令、等待、Skill / 脚本、出网、出图、语音、动界面）
     * 就用它；登记高过它的工具按它登记，记一条开发期诊断（`tool-timeout-clamped`），不拒。
     * 正数按整数毫秒计，最高为 Number.MAX_SAFE_INTEGER（含显式 Infinity），长定时分段。其余按下层值，调整时记诊断。
     */
    maxTimeoutMs?: number;
    /**
     * 系统工具里跑得快的那一档（列、读、写、改、问人、任务图、会话操作……）的超时。高过天花板时按天花板算，
     * 记一条开发期诊断（`tool-timeout-clamped`）。写坏的值同 `maxTimeoutMs`。
     */
    quickTimeoutMs?: number;
    /**
     * 一次工具观察回灌多少。看构建日志要 500 行，问一句 50 行就够。超了留开头一半、结尾一半，中间一行省略说明，
     * 全文进资源。
     */
    observation?: Readonly<{ maxLines?: number; maxBytes?: number }>;
    /** Optional per-image budget for tool results. Infinity removes this layer's additional limit. */
    maxImageBytes?: number;
    /**
     * 同一轮里可并发的读调用最多几个同时飞（默认 `DEFAULT_TOOL_LIMITS.maxParallel`，4）。别的调用一律独占、
     * 按原序。设 1 就是逐个跑。小于 1 或不是数按 1，记一条开发期诊断（`tool-timeout-clamped`）。
     */
    maxParallel?: number;
    /** 超过这个数就把闭集外的工具**只报名字**，形状等模型来取。 */
    deferToolSchemasBeyond?: number;
    /** Canonical names. A pin changes the prompt, never who can use the tool. */
    pinnedToolNames?: readonly string[];
    /** Enable native tool references only on the selected, capable primary endpoint. */
    deferLoading?: boolean;
    /** Optional additional budgets for run-script. Output uses the regular observation policy. */
    code?: Partial<Omit<CodeLimits, "maxResultChars">>;
    /** Page defaults and optional roster previews, independent of tool visibility. */
    discovery?: Partial<DiscoverySettings>;
    /**
     * 普通提问能等多久。开跑冻结。**默认不设**：一直等到人答、取消或这一跑结束。
     * 只有显式配的有限值才计时。模型参数不能改这个数。
     */
    inputWaitTtlMs?: number;
    /**
     * `ask-user` 能问哪几种题：App 的界面渲染得了哪些，就列哪些（至少含 `choice`）。
     * **不配时 `ask-user` 与原来逐字相同**：只有纯文字选项的选择题。配了，模型拿到
     * 带类型的那份参数，名单外的题型当场失败。开跑冻结；模型参数改不了它。
     */
    askUserQuestionTypes?: readonly PendingQuestionType[];
    /** Show and accept the model's optional text maxLength. The App ceiling applies independently. */
    allowModelTextLimit?: boolean;
    /**
     * 对象引用题能要哪几类对象：App 的种类名（`kind`）和给人看的名字（`title`）。配了，`ask-user` 参数里的
     * `refKinds` 只能取这几个名字，说明里写着每类是什么；名单外的种类当场失败，模型照着改了再问。
     * **不配时与原来逐字相同**：`refKinds` 是任意字符串。哪一层都没写 `askUserQuestionTypes` 时自动补上
     * `reference`（即 `["choice", "reference"]`）；有一层显式写了题型就照它的，不替它补。开跑冻结；模型参数改不了它。
     */
    askUserReferenceKinds?: readonly AskUserReferenceKind[];
    /**
     * 问卷的上界：题数、选项数、各段字数（`ask-user` 与 App 开的问卷同一份）。逐项盖缺省 `QUESTIONNAIRE_LIMITS`；
     * 各项缺省为 `Infinity`，表示不代 App 选择数量或长度上限。
     * 不是数的那一项按缺省，小于 1 夹到 1、带小数取整，记一条开发期诊断（`tool-timeout-clamped`）。
     */
    questionnaire?: Partial<QuestionnaireLimits>;
    /** 界面动作可选的输入字数及上传或下载路径长度预算。默认不另设上限。 */
    surface?: Partial<SurfaceToolLimits>;
  }>;
  readonly skill?: Readonly<{
    autoSelect?: boolean;
    /** 技能摘要（目录说明、隔离执行交回的报告摘要）留多长。默认 `DEFAULT_SKILL_SUMMARY_CHARS`（8000）；小于 1 夹到 1。 */
    maxSummaryChars?: number;
    /** 只在指定时限制模板和填参后的 UTF-16 长度，0 禁止展开。 */
    maxBodyChars?: number;
  }>;
  readonly session?: Readonly<{
    /** 分支摘要留多长。 */
    branchSummaryChars?: number;
    /** App 自有条目：一条会话最多几条。 */
    maxEntries?: number;
    /** App 自有条目：一条的数据最大多少字节。 */
    maxEntryBytes?: number;
    /** 会话排队：App 直接交来、还排着的最多几条。一跑结束时没读到而留下的不受它挡。 */
    maxQueuedInputs?: number;
    /** 会话排队：已离开队列的记录与键表一共留多少条（键的去重窗口）。 */
    maxInputRecords?: number;
    /** New app-provided person originals; already accepted records remain readable. */
    maxInputOriginalChars?: number;
    /** 会话目标预览长度（码点），原文完整保存。 */
    maxObjectiveChars?: number;
    /** 会话目标：最多几条关闭条件。 */
    maxObjectiveConditions?: number;
  }>;
  readonly orchestration?: Readonly<{
    /** 子任务报告留多长。 */
    /** Runtime timer for independent eligible waits on an idle session. Zero dispatches immediately. */
    queueRetry?: Partial<QueueRetry>;
    continuationCoalesceMs?: number;
    maxReportSummaryChars?: number;
    /** 派出深度与并发。**默认保守**——递归会把机器打满。 */
    subagent?: Partial<SubagentLimits>;
    /** 任务图的节点上界。 */
    board?: Partial<BoardLimits>;
  }>;
  readonly resource?: Readonly<{
    /** 发布：条数、体积、暂存块。 */
    publish?: Partial<ResourceLimits>;
    /** 一批吸入的数量与体积。 */
    intake?: Partial<IntakeLimits>;
    /** 文档解析吃进去的字节上限与抽出来的文本上限。 */
    parse?: Partial<ParseLimits>;
  }>;
  /** 同一 App 内两个 Session 之间传话的上界。 */
  /** Observation freshness and optional byte budget, shared by direct reads and surface tools. */
  readonly "ui-control"?: Partial<UiLimits>;
  readonly delivery?: Partial<DeliveryLimits>;
  /** Background commands: whether they outlive the run that started them, how many a session may run, and how much new output a wait hands back. */
  readonly background?: Partial<BackgroundLimits>;
  /** Steps waiting for a group of things; `external` bounds the checkers' schedules and parameters. */
  readonly waits?: Partial<Omit<WaitLimits, "external">> & { readonly external?: Partial<ExternalLimits> };
  /**
   * 资料源切块的上界（`runtime.sources.build` 不带 `limits` 时、`ingestSourceFrom` 切块时都用它），以及从授权目录摄入时
   * 同时读几份文件（`maxParallelReads`，默认 4）。块数或目录数为零时不摄入，块长和并发至少为一。Agent 每源候选量 maxMountedHits 也可设为 Infinity，取全部。
   */
  readonly source?: Partial<SourceLimits>;
  readonly character?: Readonly<{
    /** 带上内置人设。**默认不带**——内置的是样例，不是产品默认。 */
    includeBuiltIns?: boolean;
  }>;
  readonly memory?: Readonly<Partial<MemoryPolicyConfig> & {
    /** Model source label only; stored provenance and canonical associations are unchanged. */
    modelOrigin?: MemoryModelOrigin;
    /** 单条记忆最多保留多少个版本快照（含当前版）。默认 20。 */
    maxRevisionsPerEntry?: number;
  }>;
  readonly workspace?: Readonly<{
    /**
     * 写前扫密钥的**额外**模式（正则源码）。**只能加，不能减**：内置那
     * 几条形状配不掉。语法无效的模式让 `createRuntime` 失败。
     */
    secretPatterns?: readonly string[];
    /** Also persist patch and command review material for direct, approved-by-policy actions. */
    retainAllowedReviews?: boolean;
    /**
     * 补丁租约被别的窗口占着时最多等多久（毫秒）。**默认 `0`：不等，立刻报 `LEASE_HELD`。**
     * 大于零时登记排队、轮到再写；等到头报 `LEASE_WAIT_TIMEOUT`。等到之后 Host 仍核基础内容，不覆盖。
     */
    leaseWaitMs?: number;
    /**
     * 调用方不给 `timeoutMs` 时一条命令跑多久（毫秒）。默认不设业务截止。模型的 `run-command` 不看它——那一档跟这次
     * 调用的期限（`config.tool.maxTimeoutMs`）。Infinity 取最大安全整毫秒，其余非正数按下层的值。
     */
    commandTimeoutMs?: number;
    /**
     * 读与检索的上界：按名字找回多少条 / 走多少个目录、正则检索读多少份 / 回多少条、整份读交多少字节。
     * 默认不限制路径数、目录数、文件数、命中数和整读字节。命中行摘要另配。
     */
    read?: Partial<WorkspaceReadLimits>;
  }>;
  readonly model?: Readonly<{
    images?: Partial<ImageLimits>;
    maxStructuredResponseBytes?: number;
    /** Runtime 级别供价，每百万 token 的单价。不给则只采信有单位的上报费用。 */
    priceEstimator?: PriceEstimator;
    /** Runtime 业务调用最多花多少 token。不给就是不限。 */
    tokenBudget?: number;
    /**
     * 推理力度的默认档。**不给就不发这个字段。**
     *
     * 写代码要 `xhigh`，客服问答要 `low`——换个场景这一档就变，所以它
     * 是配置。每次调用显式给的盖它；目标协议不认这个旋钮时默认档不带过去
     * （显式给的仍在发出前失败）。
     */
    reasoningEffort?: ReasoningEffort;
    /** Opt-in streaming usage reporting for protocols that support it (e.g. OpenAI `stream_options.include_usage`). */
    includeUsage?: boolean;
    /** `probeModel` 那次请求的输出上限。默认 `DEFAULT_PROBE_MAX_TOKENS`；推理模型要更多就调大。 */
    probeMaxTokens?: number;
    /**
     * 每次模型调用默认的输出上限（发成 `max_tokens` / `max_completion_tokens`）。不给就各协议照旧：Anthropic 线
     * 发 4096（它必填），OpenAI 兼容线不发。按次显式给的 `params.maxOutputTokens` 盖它；不是有限正数就当没配。
     */
    maxOutputTokens?: number;
    /**
     * 每次模型调用默认等多久（毫秒，默认 180 000，即 180 秒）：「连上」与「帧间静默」两张表的缺省，
     * 不是整条流的总时长；同一个目标自动重发也只在这段时间里开始。按次显式给的 `timeoutMs` 盖它；
     * 不是有限正数就当没配（取整）。
     */
    timeoutMs?: number;
    /**
     * 可选：对方最多沉默多久（毫秒）——请求发完到第一个字节，以及之后的块与块之间。不给就沿用 `timeoutMs`。只管 Agent 各轮；
     * 单次 Run 和摘要用起跑参数 `idleTimeoutMs`。
     */
    idleTimeoutMs?: number;
  }>;
}

/** 解析之后：每一项都有值，模块不必再各自兜底。 */
/** Keep the App layer distinct from defaults so a Session pack can still supply omitted choices. */
export function snapshotModuleConfig(config: ModuleConfig): ModuleConfig {
  const { model, ...declarations } = config;
  const { priceEstimator, ...modelSettings } = model ?? {};
  try {
    const copy = structuredClone({ ...declarations, ...(model === undefined ? {} : { model: modelSettings }) });
    return priceEstimator === undefined ? copy : { ...copy, model: { ...copy.model, priceEstimator } };
  } catch {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Module configuration must contain data and supported implementation references.");
  }
}

export interface ResolvedConfig {
  readonly agent: Readonly<{
    maxTurns: number;
    guardrailOnError: "trip" | "allow";
    /** `debug` 模式认哪几条诊断命令。**只读的查看类**，不是任意 shell。 */
    diagnosticCommands: readonly string[];
    /** 一跑最多跑多久。轮次和 token 拦不住「一次调用挂住不动」。 */
    maxWallClockMs: number;
    /** 重复提醒的阈值。只提醒，不停 Run。 */
    reply: ReplyLimits;
    repeatNotice: RepeatNoticeLimits;
    /** 一次自节奏休眠最长多久。睡着也算这一跑的墙钟。 */
    sleep: Readonly<{ maxMs: number }>;
    /** 待办清单的界。 */
    todo: TodoLimits;
  }>;
  readonly context: Readonly<{
    reminders: ReminderLimits;
    instructionNames: readonly string[];
    ignored: readonly string[];
    /** 一份项目说明最多带多少字。**正文有界**是这一册的要求。 */
    maxInstructionChars: number;
    /** App 声明的单条不可信内容上限。没有就是不截。 */
    maxUntrustedChars?: UntrustedLimit;
    /**
     * 估出来的对话 token 数过了这个就先压一次。
     *
     * 用估的不用报的：报的那个数要等对方回话才有，而压缩要在发出
     * 之前做完。
     */
    compactAboveTokens: number;
    /** triggerRatio is omitted if an absolute threshold is in effect. */
    compaction: Readonly<{ maxOriginChars?: number; maxSummaryBytes?: number; triggerRatio?: number; keepTailRatio: number; beforeCompactionTimeoutMs: number }>;
    /** 每轮发出前的旧观察微压缩。见 `context/core/compaction.ts`。 */
    microCompaction: MicroCompactionLimits;
  }>;
  readonly tool: Readonly<{
    maxTimeoutMs: number;
    quickTimeoutMs: number;
    observation: Readonly<{ maxLines: number; maxBytes: number }>;
    maxImageBytes?: number;
    /**
     * 可并发的读调用最多几个同时在飞。`resolveModuleConfig` 总会填上，自己拼一份不带它的配置时按
     * `DEFAULT_TOOL_LIMITS.maxParallel` 算。
     */
    maxParallel?: number;
    /** 普通提问的存活时间。开跑冻结。`undefined` = 不设倒计时。 */
    inputWaitTtlMs: number | undefined;
    /** `ask-user` 能问的题型。`undefined` = App 没声明，用原来的参数。 */
    allowModelTextLimit: boolean;
    askUserQuestionTypes: readonly PendingQuestionType[] | undefined;
    /** 对象引用题能要的种类。`undefined` = App 没列，`refKinds` 是任意字符串。 */
    askUserReferenceKinds: readonly AskUserReferenceKind[] | undefined;
    /** 问卷的上界。`resolveModuleConfig` 总会填上；自己拼一份不带它的配置时按 `QUESTIONNAIRE_LIMITS` 算。 */
    questionnaire?: QuestionnaireLimits;
    /**
     * 这一轮工具总数超过这个数时，**闭集外的只报名字和一句话**，参数
     * 形状等模型用 `find-tools` 来取。
     *
     * `undefined` 是默认：**一个都不延后**。大多数装配的工具本来就不多，
     * 而延后是要模型多花一次调用的。接了好几台 MCP 服务的那种才需要
     * 打开它——那时每一轮几万 token 花在没人会调的 schema 上。
     */
    deferToolSchemasBeyond: number | undefined;
    pinnedToolNames: readonly string[];
    code: Omit<CodeLimits, "maxResultChars">;
    discovery: DiscoverySettings;
    deferLoading: boolean;
    /** 界面动作参数的界。 */
    surface: SurfaceToolLimits;
  }>;
  readonly skill: Readonly<{
    maxSummaryChars: number;
    /** 调用时技能正文最长多少字（默认 `DEFAULT_MAX_SKILL_BODY_CHARS`）。 */
    maxBodyChars: number;
    /**
     * 让模型自己从目录里挑 Skill。**默认关。**
     *
     * 开着等于把一批 App 登记的配方摆到模型面前让它自己选；关着时
     * 目录不进包，只有人点名（或 App 在开跑时点名）才用得上。默认
     * 开就是替 App 决定了「模型可以自己找活干」。
     */
    autoSelect: boolean;
  }>;
  readonly session: Readonly<{
    branchSummaryChars: number;
    maxEntries: number;
    maxEntryBytes: number;
    maxQueuedInputs: number;
    maxInputRecords: number;
    maxInputOriginalChars: number;
    maxObjectiveChars: number;
    maxObjectiveConditions: number;
  }>;
  readonly orchestration: Readonly<{
    queueRetry: QueueRetry;
    continuationCoalesceMs: number;
    maxReportSummaryChars: number;
    subagent: SubagentLimits;
    board: BoardLimits;
  }>;
  readonly resource: Readonly<{
    publish: ResourceLimits;
    intake: IntakeLimits;
    /** 文档解析吃进去的字节上限（超了整份失败）与抽出来的文本上限（超了截断并标明）。 */
    parse: ParseLimits;
  }>;
  readonly "ui-control": UiLimits;
  readonly delivery: DeliveryLimits;
  readonly background: BackgroundLimits;
  readonly waits: WaitLimits;
  readonly source: SourceLimits;
  readonly character: Readonly<{ includeBuiltIns: boolean }>;
  readonly memory: Readonly<Partial<MemoryPolicyConfig> & { modelOrigin: MemoryModelOrigin; maxRevisionsPerEntry: number }>;
  readonly workspace: Readonly<{
    secretPatterns: readonly string[];
    retainAllowedReviews?: boolean;
    leaseWaitMs: number;
    /** `resolveModuleConfig` 总会填上；可选只是为了自己拼这份配置的调用方不用跟着改。 */
    commandTimeoutMs?: number;
    /** 同上。 */
    read?: WorkspaceReadLimits;
  }>;
  readonly model: Readonly<{
    priceEstimator?: PriceEstimator;
    tokenBudget: number | undefined;
    reasoningEffort: ReasoningEffort | undefined;
    includeUsage: boolean | undefined;
    images: ImageLimits;
    maxStructuredResponseBytes: number;
    probeMaxTokens: number;
    maxOutputTokens: number | undefined;
    /** 解析后总有值；可选只是为了不给自己拼这份对象的调用方加必填字段。 */
    timeoutMs?: number;
    /** 可选：对方最多沉默多久（毫秒）；未配时回落 `timeoutMs`。 */
    idleTimeoutMs?: number;
  }>;
}

/**
 * 默认值在这里落**一份**。
 *
 * 这棵树住在装配根：只有装配根可以依赖所有模块，所以只有它收得下
 * 「各模块的默认」。它原先住在 `runtime`——内核层——于是 `runtime` 要反向
 * import `agent` / `orchestration` / `delivery` / `source`，再加上 `tool` /
 * `agent` / `session` 对 `runtime` 的依赖，合起来成环，那几项的数字当时
 * 就被抄进了这张表。环没了，但数字没有自动回家：`tool` 的超时上限现在
 * 只认 `DEFAULT_TOOL_LIMITS`，其余几项等有人改到它们时再回各自模块。
 * 一份默认值有两个出处，比放在哪儿更糟。
 */
export const DEFAULT_MODULE_CONFIG: ResolvedConfig = Object.freeze({
  // 护栏出错默认按绊停算。放行要 App 明说。
  agent: Object.freeze({
    maxTurns: 20,
    guardrailOnError: "trip" as const,
    diagnosticCommands: Object.freeze([...DEFAULT_DIAGNOSTIC_COMMANDS]),
    maxWallClockMs: 15 * 60 * 1000,
    reply: DEFAULT_REPLY_LIMITS,
    repeatNotice: DEFAULT_REPEAT_NOTICE_LIMITS,
    sleep: Object.freeze({ maxMs: 10 * 60 * 1000 }),
    todo: DEFAULT_TODO_LIMITS,
  }),
  context: Object.freeze({
    instructionNames: Object.freeze(["AGENTS.md", "CLAUDE.md", ".prologue/instructions.md"]),
    ignored: Object.freeze([
      "node_modules",
      "dist",
      "build",
      "target",
      ".git",
      "coverage",
      ".next",
      ".turbo",
      "__pycache__",
    ]),
    maxInstructionChars: MAX_INSTRUCTION_CHARS,
    compactAboveTokens: Math.floor(DEFAULT_CONTEXT_WINDOW_TOKENS * DEFAULT_WORKING_WINDOW.triggerRatio),
    reminders: DEFAULT_REMINDER_LIMITS,
    compaction: DEFAULT_WORKING_WINDOW,
    microCompaction: DEFAULT_MICRO_COMPACTION,
  }),
  tool: Object.freeze({
    // 归 `tool`：这个数只有一个出处。
    maxTimeoutMs: DEFAULT_TOOL_LIMITS.maxTimeoutMs,
    quickTimeoutMs: DEFAULT_QUICK_TOOL_TIMEOUT_MS,
    observation: Object.freeze({ maxLines: 200, maxBytes: 32 * 1024 }),
    // 归 `tool`：池宽只认 `DEFAULT_TOOL_LIMITS`。
    maxParallel: DEFAULT_TOOL_LIMITS.maxParallel,
    // 默认不延后。见上面那段。
    deferToolSchemasBeyond: undefined,
    pinnedToolNames: Object.freeze([]),
    code: DEFAULT_CODE_BUDGET,
    discovery: DEFAULT_DISCOVERY,
    deferLoading: false,
    inputWaitTtlMs: undefined,
    allowModelTextLimit: DEFAULT_ALLOW_MODEL_TEXT_LIMIT,
    askUserQuestionTypes: undefined,
    askUserReferenceKinds: undefined,
    // 归 `effect-policy`：问卷的缺省上界只有一个出处。
    questionnaire: QUESTIONNAIRE_LIMITS,
    surface: DEFAULT_SURFACE_TOOL_LIMITS,
  }),
  // **`autoSelect` 默认关**：开着等于替 App 决定「模型可以自己找活干」。摘要长度的缺省归 `skill`。
  skill: Object.freeze({ maxSummaryChars: DEFAULT_SKILL_SUMMARY_CHARS, maxBodyChars: DEFAULT_MAX_SKILL_BODY_CHARS, autoSelect: false }),
  session: Object.freeze({
    // 默认归 Session 模块，这里只挂引用；越界值（0、负数、NaN）由模块在用到时夹到合法范围。
    branchSummaryChars: DEFAULT_BRANCH_SUMMARY_CHARS,
    maxEntries: DEFAULT_ENTRY_LIMITS.maxEntries,
    maxEntryBytes: DEFAULT_ENTRY_LIMITS.maxEntryBytes,
    // 会话排队的默认归 Session 模块，这里只挂引用。
    maxQueuedInputs: DEFAULT_INPUT_QUEUE_LIMITS.maxQueued,
    maxInputRecords: DEFAULT_INPUT_QUEUE_LIMITS.maxRecords,
    maxInputOriginalChars: DEFAULT_INPUT_ORIGINAL_CHARS,
    maxObjectiveChars: DEFAULT_OBJECTIVE_LIMITS.maxChars,
    maxObjectiveConditions: DEFAULT_OBJECTIVE_LIMITS.maxConditions,
  }),
  orchestration: Object.freeze({
    queueRetry: DEFAULT_QUEUE_RETRY,
    continuationCoalesceMs: DEFAULT_CONTINUATION_COALESCE_MS,
    maxReportSummaryChars: 2000,
    /*
     * 各模块的默认**仍归各模块**——这里只是把它们收进同一棵树。
     *
     * 不把数字抄一遍：抄了就是两个真相，改一处忘一处。上面那几项原先
     * 是例外（当时 `tool` / `agent` / `session` 与 `runtime` 成环）；环已经
     * 没了，`tool.maxTimeoutMs` 已回到 `tool`，其余几项等有人改到它们时
     * 再回各自模块。
     */
    subagent: DEFAULT_SUBAGENT_LIMITS,
    board: DEFAULT_BOARD_LIMITS,
  }),
  resource: Object.freeze({
    publish: DEFAULT_RESOURCE_LIMITS,
    parse: DEFAULT_PARSE_LIMITS,
    intake: DEFAULT_INTAKE_LIMITS,
  }),
  "ui-control": DEFAULT_UI_LIMITS,
  delivery: DEFAULT_DELIVERY_LIMITS,
  background: DEFAULT_BACKGROUND_LIMITS,
  waits: DEFAULT_WAIT_LIMITS,
  source: DEFAULT_SOURCE_LIMITS,
  // 默认不带内置人设：内置的是样例，不是产品默认。
  character: Object.freeze({ includeBuiltIns: false }),
  memory: Object.freeze({ modelOrigin: DEFAULT_MEMORY_MODEL_ORIGIN, preset: DEFAULT_MEMORY_PRESET, maxRevisionsPerEntry: DEFAULT_MEMORY_MAX_REVISIONS_PER_ENTRY }),
  // 额外密钥模式默认一条都没有；内置名单不在这里，它不是配置。
  workspace: Object.freeze({
    secretPatterns: Object.freeze([]) as readonly string[],
    // 默认不等：排队是「多窗口同时改」那个场景的习惯，不是每个 App 的。
    leaseWaitMs: 0,
    commandTimeoutMs: DEFAULT_COMMAND_TIMEOUT_MS,
    read: DEFAULT_WORKSPACE_READ_LIMITS,
  }),
  // 不给就是不限。未知用量**不当成零**。
  model: Object.freeze({
    tokenBudget: undefined,
    reasoningEffort: undefined,
    includeUsage: undefined,
    images: DEFAULT_IMAGE_LIMITS,
    maxStructuredResponseBytes: 4 * 1024 * 1024,
    probeMaxTokens: DEFAULT_PROBE_MAX_TOKENS,
    maxOutputTokens: undefined,
    timeoutMs: DEFAULT_MODEL_TIMEOUT_MS,
  }),
});

/**
 * 按优先级求解。**后面的盖前面的**，调用方按这个顺序传：
 *
 * > 模块默认 › 场景包 config › App 显式 config
 *
 * 硬边界和组织／项目地板不在这条链上——它们根本不是配置，配不掉。
 *
 * 场景包压不过 App：App 是最终装配者。包盖得住模块默认，仅此而已。
 */
export function resolveModuleConfig(...layers: readonly (ModuleConfig | undefined)[]): ResolvedConfig {
  let resolved = DEFAULT_MODULE_CONFIG;
  let questionTypesWritten = false;
  /*
   * 种类名单按**叠完之后**的问卷上界核（R4-09）：逐层用「到这一层为止」的上界核的话，App 放宽了而包排在前面，
   * 包的名单按缺省被拒；App 收紧了，包的名单却已按缺省放了过去——包压过了 App。
   */
  let finalQuestionnaire = DEFAULT_MODULE_CONFIG.tool.questionnaire ?? QUESTIONNAIRE_LIMITS;
  for (const layer of layers) {
    finalQuestionnaire = resolveQuestionnaireLimits(layer?.tool?.questionnaire, finalQuestionnaire).limits;
  }
  for (const layer of layers) {
    if (layer === undefined) {
      continue;
    }
    if (layer.tool?.askUserQuestionTypes !== undefined) questionTypesWritten = true;
    const questionnaire = resolveQuestionnaireLimits(layer.tool?.questionnaire, resolved.tool.questionnaire ?? QUESTIONNAIRE_LIMITS).limits;
    resolved = Object.freeze({
      agent: Object.freeze({
        ...resolved.agent,
        ...strip(layer.agent),
        maxTurns: boundedTurns(layer.agent?.maxTurns, resolved.agent.maxTurns),
        maxWallClockMs: nonNegativeOr(layer.agent?.maxWallClockMs, resolved.agent.maxWallClockMs),
        reply: Object.freeze({
          maxResamples: nonNegativeOr(layer.agent?.reply?.maxResamples, resolved.agent.reply.maxResamples),
          maxContinuations: layer.agent?.reply?.maxContinuations === Infinity ? Infinity :
            nonNegativeOr(layer.agent?.reply?.maxContinuations, resolved.agent.reply.maxContinuations),
        }),
        repeatNotice: Object.freeze({ ...resolved.agent.repeatNotice, ...strip(layer.agent?.repeatNotice) }),
        sleep: Object.freeze({
          maxMs: positiveOr(layer.agent?.sleep?.maxMs, resolved.agent.sleep.maxMs),
        }),
        todo: Object.freeze({
          maxItems: atLeastOne(layer.agent?.todo?.maxItems, resolved.agent.todo.maxItems),
          maxChars: atLeastOne(layer.agent?.todo?.maxChars, resolved.agent.todo.maxChars),
        }),
      }),
      context: Object.freeze({
        ...withoutUntrustedCap(resolved.context),
        ...strip(withoutUntrustedCap(layer.context ?? {})),
        maxInstructionChars: atLeastOne(layer.context?.maxInstructionChars, resolved.context.maxInstructionChars),
        reminders: reminderLimits(resolved.context.reminders, layer.context?.reminders),
        ...workingWindow(resolved.context, layer.context),
        ...untrustedCap(layer.context?.maxUntrustedChars, resolved.context.maxUntrustedChars),
        microCompaction: microCompaction(resolved.context.microCompaction, layer.context?.microCompaction),
      }),
      tool: Object.freeze({
        ...resolved.tool,
        ...toolTimeouts(resolved.tool, layer.tool),
        maxImageBytes: explicitLimit(layer.tool?.maxImageBytes, resolved.tool.maxImageBytes) ?? Infinity,
        maxParallel: layer.tool?.maxParallel === undefined ? resolved.tool.maxParallel ?? DEFAULT_TOOL_LIMITS.maxParallel : toolPoolWidth(layer.tool.maxParallel).width,
        pinnedToolNames: Array.isArray(layer.tool?.pinnedToolNames)
          ? Object.freeze([...new Set(layer.tool.pinnedToolNames)]) : resolved.tool.pinnedToolNames,
        code: resolveCodeBudget(layer.tool?.code, resolved.tool.code),
        discovery: layer.tool?.discovery === undefined ? resolved.tool.discovery : Object.freeze({
          pageSize: explicitLimit(layer.tool.discovery?.pageSize, resolved.tool.discovery.pageSize) ?? Infinity,
          rosterSize: layer.tool.discovery?.rosterSize === Infinity ? Infinity : nonNegativeOr(layer.tool.discovery?.rosterSize, resolved.tool.discovery.rosterSize),
          summaryChars: layer.tool.discovery?.summaryChars === Infinity ? Infinity : nonNegativeOr(layer.tool.discovery?.summaryChars, resolved.tool.discovery.summaryChars),
        }),
        deferLoading: typeof layer.tool?.deferLoading === "boolean" ? layer.tool.deferLoading : resolved.tool.deferLoading,
        deferToolSchemasBeyond: optionalNonNegativeOr(layer.tool?.deferToolSchemasBeyond, resolved.tool.deferToolSchemasBeyond),
        inputWaitTtlMs: waitTtl(layer.tool?.inputWaitTtlMs, resolved.tool.inputWaitTtlMs),
        allowModelTextLimit: layer.tool?.allowModelTextLimit === undefined ? resolved.tool.allowModelTextLimit
          : booleanOption(layer.tool.allowModelTextLimit, "tool.allowModelTextLimit"),
        askUserQuestionTypes: questionTypes(layer.tool?.askUserQuestionTypes) ?? resolved.tool.askUserQuestionTypes,
        askUserReferenceKinds: referenceKinds(layer.tool?.askUserReferenceKinds, finalQuestionnaire) ?? resolved.tool.askUserReferenceKinds,
        questionnaire,
        observation: Object.freeze({
          maxLines: atLeastOne(layer.tool?.observation?.maxLines, resolved.tool.observation.maxLines),
          maxBytes: atLeastOne(layer.tool?.observation?.maxBytes, resolved.tool.observation.maxBytes),
        }),
        surface: Object.freeze({
          maxTextChars: explicitLimit(layer.tool?.surface?.maxTextChars, resolved.tool.surface.maxTextChars) ?? Number.POSITIVE_INFINITY,
          maxPathChars: explicitLimit(layer.tool?.surface?.maxPathChars, resolved.tool.surface.maxPathChars) ?? Number.POSITIVE_INFINITY,
        }),
      }),
      skill: Object.freeze({ ...resolved.skill, ...strip(layer.skill),
        maxSummaryChars: atLeastOne(layer.skill?.maxSummaryChars, resolved.skill.maxSummaryChars),
        maxBodyChars: layer.skill?.maxBodyChars === Infinity ? Infinity
          : nonNegativeOr(layer.skill?.maxBodyChars, resolved.skill.maxBodyChars) }),
      session: Object.freeze({ ...resolved.session, ...strip(layer.session),
        branchSummaryChars: atLeastOne(layer.session?.branchSummaryChars, resolved.session.branchSummaryChars),
        maxEntries: atLeastOne(layer.session?.maxEntries, resolved.session.maxEntries),
        maxEntryBytes: atLeastOne(layer.session?.maxEntryBytes, resolved.session.maxEntryBytes),
        maxQueuedInputs: nonNegativeOr(layer.session?.maxQueuedInputs, resolved.session.maxQueuedInputs),
        maxInputRecords: nonNegativeOr(layer.session?.maxInputRecords, resolved.session.maxInputRecords),
        maxInputOriginalChars: nonNegativeOr(layer.session?.maxInputOriginalChars, resolved.session.maxInputOriginalChars),
        maxObjectiveChars: atLeastOne(layer.session?.maxObjectiveChars, resolved.session.maxObjectiveChars),
        maxObjectiveConditions: atLeastOne(layer.session?.maxObjectiveConditions, resolved.session.maxObjectiveConditions) }),
      orchestration: Object.freeze({
        ...resolved.orchestration,
        ...strip(layer.orchestration),
        queueRetry: Object.freeze({
          firstDelayMs: atLeastOne(layer.orchestration?.queueRetry?.firstDelayMs, resolved.orchestration.queueRetry.firstDelayMs),
          factor: atLeastOne(layer.orchestration?.queueRetry?.factor, resolved.orchestration.queueRetry.factor),
          maxDelayMs: atLeastOne(layer.orchestration?.queueRetry?.maxDelayMs, resolved.orchestration.queueRetry.maxDelayMs),
        }),
        continuationCoalesceMs: nonNegativeOr(layer.orchestration?.continuationCoalesceMs, resolved.orchestration.continuationCoalesceMs),
        maxReportSummaryChars: atLeastOne(layer.orchestration?.maxReportSummaryChars, resolved.orchestration.maxReportSummaryChars),
        subagent: Object.freeze({
          ...resolved.orchestration.subagent,
          ...strip(layer.orchestration?.subagent),
          maxDepth: nonNegativeOr(layer.orchestration?.subagent?.maxDepth, resolved.orchestration.subagent.maxDepth),
          maxConcurrent: atLeastOne(layer.orchestration?.subagent?.maxConcurrent, resolved.orchestration.subagent.maxConcurrent),
          maxSteerChars: explicitLimit(layer.orchestration?.subagent?.maxSteerChars, resolved.orchestration.subagent.maxSteerChars) ?? Infinity,
        }),
        board: Object.freeze({
          ...resolved.orchestration.board,
          ...strip(layer.orchestration?.board),
          maxNodes: atLeastOne(layer.orchestration?.board?.maxNodes, resolved.orchestration.board.maxNodes),
          maxReportsPerNode: atLeastOne(layer.orchestration?.board?.maxReportsPerNode, resolved.orchestration.board.maxReportsPerNode),
          maxReportChars: atLeastOne(layer.orchestration?.board?.maxReportChars, resolved.orchestration.board.maxReportChars),
          maxAttemptsPerNode: atLeastOne(layer.orchestration?.board?.maxAttemptsPerNode, resolved.orchestration.board.maxAttemptsPerNode),
          ...(layer.orchestration?.board?.maxInputRefs === undefined && resolved.orchestration.board.maxInputRefs === undefined
            ? {}
            : { maxInputRefs: atLeastOne(layer.orchestration?.board?.maxInputRefs, resolved.orchestration.board.maxInputRefs ?? 1) }),
        }),
      }),
      resource: Object.freeze({
        parse: resolveParseLimits(layer.resource?.parse, resolved.resource.parse),
        publish: Object.freeze({
          maxBytes: nonNegativeOr(layer.resource?.publish?.maxBytes, resolved.resource.publish.maxBytes),
          maxOpenStages: nonNegativeOr(layer.resource?.publish?.maxOpenStages, resolved.resource.publish.maxOpenStages),
          maxTotalBytes: nonNegativeOr(layer.resource?.publish?.maxTotalBytes, resolved.resource.publish.maxTotalBytes),
          maxChunkBytes: positiveOr(layer.resource?.publish?.maxChunkBytes, resolved.resource.publish.maxChunkBytes),
          collectAtRatio: collectionRatio(layer.resource?.publish?.collectAtRatio, resolved.resource.publish.collectAtRatio),
          ...storedCap(layer.resource?.publish?.maxStoredBytes, resolved.resource.publish.maxStoredBytes),
        }),
        intake: Object.freeze({
          maxItemsPerBatch: nonNegativeOr(layer.resource?.intake?.maxItemsPerBatch, resolved.resource.intake.maxItemsPerBatch),
          maxItemBytes: nonNegativeOr(layer.resource?.intake?.maxItemBytes, resolved.resource.intake.maxItemBytes),
          maxBatchBytes: nonNegativeOr(layer.resource?.intake?.maxBatchBytes, resolved.resource.intake.maxBatchBytes),
        }),
      }),
      "ui-control": layer["ui-control"] === undefined ? resolved["ui-control"] : Object.freeze({
        observationTtlMs: positiveOr(layer["ui-control"]?.observationTtlMs, resolved["ui-control"].observationTtlMs),
        maxObservationBytes: explicitLimit(layer["ui-control"]?.maxObservationBytes, resolved["ui-control"].maxObservationBytes) ?? Number.POSITIVE_INFINITY,
      }),
      delivery: Object.freeze({ ...resolved.delivery, ...strip(layer.delivery),
        maxHops: layer.delivery?.maxHops !== undefined && Number.isSafeInteger(layer.delivery.maxHops)
          && layer.delivery.maxHops >= 0 ? layer.delivery.maxHops : resolved.delivery.maxHops,
      }),
      background: Object.freeze({ ...resolved.background, ...strip(layer.background) }),
      waits: layer.waits === undefined ? resolved.waits : Object.freeze({
        ...resolved.waits, ...strip(layer.waits),
        maxDeadlineMs: explicitLimit(layer.waits.maxDeadlineMs, resolved.waits.maxDeadlineMs) ?? Infinity,
        maxConditions: explicitLimit(layer.waits.maxConditions, resolved.waits.maxConditions) ?? Infinity,
        maxReasonChars: explicitLimit(layer.waits.maxReasonChars, resolved.waits.maxReasonChars) ?? Infinity,
        external: Object.freeze({
          ...resolved.waits.external, ...strip(layer.waits.external),
          maxParamsChars: layer.waits.external?.maxParamsChars === 0 ? 0 :
            explicitLimit(layer.waits.external?.maxParamsChars, resolved.waits.external.maxParamsChars) ?? Infinity,
          maxNoteChars: layer.waits.external?.maxNoteChars === 0 ? 0 :
            explicitLimit(layer.waits.external?.maxNoteChars, resolved.waits.external.maxNoteChars) ?? Infinity,
        }),
      }),
      source: sourceLimits(resolved.source, layer.source),
      character: Object.freeze({ ...resolved.character, ...strip(layer.character) }),
      memory: Object.freeze({ ...resolved.memory, ...strip(layer.memory),
        modelOrigin: memoryModelOrigin(layer.memory?.modelOrigin === undefined ? resolved.memory.modelOrigin : layer.memory.modelOrigin),
        maxRevisionsPerEntry: atLeastOne(layer.memory?.maxRevisionsPerEntry ?? layer.memory?.limits?.maxRevisionsPerEntry, resolved.memory.maxRevisionsPerEntry),
        ...(layer.memory?.budgets === undefined ? {} : { budgets: Object.freeze({ ...resolved.memory.budgets, ...strip(layer.memory.budgets) }) }),
        ...(layer.memory?.limits === undefined ? {} : { limits: Object.freeze({ ...resolved.memory.limits, ...strip(layer.memory.limits) }) }),
      }),
      workspace: Object.freeze({
        ...resolved.workspace,
        ...strip(layer.workspace),
        commandTimeoutMs: fitTimeout(layer.workspace?.commandTimeoutMs, resolved.workspace.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS),
        read: workspaceReadLimits(resolved.workspace.read ?? DEFAULT_WORKSPACE_READ_LIMITS, layer.workspace?.read),
      }),
      model: Object.freeze({
        ...resolved.model,
        ...strip(layer.model),
        ...(layer.model?.includeUsage === undefined ? {} : { includeUsage: booleanOption(layer.model.includeUsage, "model.includeUsage") }),
        images: Object.freeze({ ...resolved.model.images, ...strip(layer.model?.images) }),
        maxStructuredResponseBytes: positiveOr(layer.model?.maxStructuredResponseBytes, resolved.model.maxStructuredResponseBytes),
        // 不是有限正数就按下层的值（取整），不为一个写坏的探测上限拒装配。
        probeMaxTokens: typeof layer.model?.probeMaxTokens === "number" && Number.isFinite(layer.model.probeMaxTokens) &&
          layer.model.probeMaxTokens >= 1 ? Math.floor(layer.model.probeMaxTokens) : resolved.model.probeMaxTokens,
        maxOutputTokens: typeof layer.model?.maxOutputTokens === "number" && Number.isFinite(layer.model.maxOutputTokens) &&
          layer.model.maxOutputTokens >= 1 ? Math.floor(layer.model.maxOutputTokens) : resolved.model.maxOutputTokens,
        timeoutMs: typeof layer.model?.timeoutMs === "number" && Number.isFinite(layer.model.timeoutMs) && layer.model.timeoutMs >= 1
          ? Math.floor(layer.model.timeoutMs) : resolved.model.timeoutMs ?? DEFAULT_MODEL_TIMEOUT_MS,
        ...(() => {
          const raw = layer.model?.idleTimeoutMs;
          const next = typeof raw === "number" && Number.isFinite(raw) && raw >= 1
            ? Math.floor(raw)
            : resolved.model.idleTimeoutMs;
          return next === undefined ? {} : { idleTimeoutMs: next };
        })(),
      }),
    });
  }
  /*
   * 列了对象种类、却哪一层都没写题型：就是要问对象引用题，按 `["choice", "reference"]`。要求 App 两处都写、
   * 少写一处就拒装配，是把一句显然的意思变成一次启动失败。**有一层显式写了题型就照它的**——不替它补，
   * 否则场景包列一份种类就能盖过 App 明说的「只问选择题」。
   */
  if (resolved.tool.askUserReferenceKinds !== undefined && !questionTypesWritten) {
    resolved = Object.freeze({
      ...resolved,
      tool: Object.freeze({ ...resolved.tool, askUserQuestionTypes: Object.freeze(["choice" as const, "reference" as const]) }),
    });
  }
  return resolved;
}

/**
 * 去掉值为 `undefined` 的键。
 *
 * 不去的话，`{ maxTurns: undefined }` 展开之后会把下层那个真值**盖成
 * `undefined`**——一个「我没意见」的写法变成了「我要求这里没有值」。
 */
/** 题型名单必须是闭集里的、含 `choice`——问卷至少要能问选择题。写重了的去重，不拒装配。 */
function questionTypes(value: readonly PendingQuestionType[] | undefined): readonly PendingQuestionType[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value) || !value.every(isPendingQuestionType) || !value.includes("choice")) {
    throw createPrologueError(
      "RUNTIME_OPTIONS_INVALID",
      `tool.askUserQuestionTypes must list types from ${PENDING_QUESTION_TYPES.join(", ")} and include "choice".`,
    );
  }
  return Object.freeze([...new Set(value)]);
}

/** 对象引用题能要的一类对象：App 的种类名，和给人看的名字。 */
export interface AskUserReferenceKind {
  readonly kind: string;
  readonly title: string;
}

/** Runtime 那一份种类名单，核法与开跑时的同一个（`freezeReferenceKinds`），按这一层的问卷上界核。 */
function referenceKinds(value: readonly AskUserReferenceKind[] | undefined, limits: QuestionnaireLimits): readonly AskUserReferenceKind[] | undefined {
  return value === undefined ? undefined
    : freezeReferenceKinds(value, (detail) => createPrologueError("RUNTIME_OPTIONS_INVALID", `tool.askUserReferenceKinds ${detail}`), limits);
}

/** 有限值计时（负数夹到 0）；不是有限数（`Infinity`、`NaN`）是「这一层明说不设倒计时」，盖得住下层的有限值；不给就沿用下层。 */
function waitTtl(value: number | undefined, below: number | undefined): number | undefined {
  if (value === undefined) {
    return below;
  }
  return Number.isFinite(value) ? Math.max(0, value) : undefined;
}

function strip<T extends object>(layer: T | undefined): Partial<T> {
  if (layer === undefined) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(layer).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

/** 一个正数阈值：没给、不是有限正数就用下层的值；给了取整。不为一个写坏的数拒装配。 */
function positiveOr(value: number | undefined, below: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1
    ? Math.min(Number.MAX_SAFE_INTEGER, Math.floor(value))
    : below;
}

/** 一个非负整数阈值（允许 0，例如 `maxWallClockMs: 0` / `maxDepth: 0`）：不是有限非负数就按下层的值。 */
function nonNegativeOr(value: number | undefined, below: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.min(Number.MAX_SAFE_INTEGER, Math.floor(value))
    : below;
}

function optionalNonNegativeOr(value: number | undefined, below: number | undefined): number | undefined {
  if (value === undefined) return below;
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.min(Number.MAX_SAFE_INTEGER, Math.floor(value))
    : below;
}

/**
 * 汇总一层配置（App `config` 或场景包 `pack.config`）里被夹紧 / 忽略的数值项，供装配根统一记入
 * `tool-timeout-clamped` 开发期诊断——App 与场景包走同一条规则，不出现两边各写一半的漂移。
 */
export function collectConfigClampDiagnostics(
  asked: ModuleConfig | undefined,
  applied: ResolvedConfig,
  prefix = "config",
): readonly string[] {
  if (asked === undefined) return [];
  const details: string[] = [];
  if (asked.model?.priceEstimator !== undefined && typeof asked.model.priceEstimator !== "function") {
    details.push(`${prefix}.model.priceEstimator is not a function. Requests without a reported price will carry unknown cost.`);
  }
  const askedQuick = asked.tool?.quickTimeoutMs;
  if (askedQuick !== undefined && Number.isSafeInteger(askedQuick) && askedQuick > applied.tool.quickTimeoutMs) {
    details.push(`${prefix}.tool.quickTimeoutMs asked for a ${String(askedQuick)} ms timeout; it runs with the Runtime ceiling of ${String(applied.tool.quickTimeoutMs)} ms.`);
  }
  const askedPool = asked.tool?.maxParallel;
  if (askedPool !== undefined && toolPoolWidth(askedPool).clamped) {
    details.push(`${prefix}.tool.maxParallel asked for ${String(askedPool)}; read-only tool calls run one at a time (pool width 1).`);
  }
  for (const name of ["maxTimeoutMs", "quickTimeoutMs"] as const) {
    const value = asked.tool?.[name];
    const resolved = name === "maxTimeoutMs" ? applied.tool.maxTimeoutMs : applied.tool.quickTimeoutMs;
    if (value === undefined || value === resolved || (name === "quickTimeoutMs" && Number.isSafeInteger(value) && value > resolved)) continue;
    details.push(
      value === Number.POSITIVE_INFINITY
        ? `${prefix}.tool.${name} asked for no ceiling (Infinity); ${String(resolved)} ms is used, the largest whole number that can be stored.`
        : `${prefix}.tool.${name} asked for ${String(value)}; it is not a whole number of milliseconds of at least 1, so ${String(resolved)} ms is used.`,
    );
  }
  const questionnaireClamped = resolveQuestionnaireLimits(asked.tool?.questionnaire).clamped;
  if (questionnaireClamped.length > 0) {
    details.push(`${prefix}.tool.questionnaire had values that are not positive whole numbers (${questionnaireClamped.join(", ")}); they were clamped or left at the default.`);
  }
  const counts: readonly [string, unknown, number | undefined][] = [
    ["skill.maxSummaryChars", asked.skill?.maxSummaryChars, applied.skill.maxSummaryChars],
    ["skill.maxBodyChars", asked.skill?.maxBodyChars, applied.skill.maxBodyChars],
    ["session.maxInputOriginalChars", asked.session?.maxInputOriginalChars, applied.session.maxInputOriginalChars],
    ["memory.maxRevisionsPerEntry", asked.memory?.maxRevisionsPerEntry ?? asked.memory?.limits?.maxRevisionsPerEntry,
      applied.memory.maxRevisionsPerEntry],
    ["source.maxChunkChars", asked.source?.maxChunkChars, applied.source.maxChunkChars],
    ["source.maxChunks", asked.source?.maxChunks, applied.source.maxChunks],
    ["source.maxDirectories", asked.source?.maxDirectories, applied.source.maxDirectories],
    ["tool.maxImageBytes", asked.tool?.maxImageBytes, applied.tool.maxImageBytes],
    ["source.maxMountedHits", asked.source?.maxMountedHits, applied.source.maxMountedHits],
    ["source.maxParallelReads", asked.source?.maxParallelReads, applied.source.maxParallelReads],
    ["agent.maxTurns", asked.agent?.maxTurns, applied.agent.maxTurns],
    ["agent.maxWallClockMs", asked.agent?.maxWallClockMs, applied.agent.maxWallClockMs],
    ["agent.sleep.maxMs", asked.agent?.sleep?.maxMs, applied.agent.sleep.maxMs],
    ["agent.todo.maxItems", asked.agent?.todo?.maxItems, applied.agent.todo.maxItems],
    ["agent.todo.maxChars", asked.agent?.todo?.maxChars, applied.agent.todo.maxChars],
    ["context.maxInstructionChars", asked.context?.maxInstructionChars, applied.context.maxInstructionChars],
    ["context.compactAboveTokens", asked.context?.compactAboveTokens, applied.context.compactAboveTokens],
    ["tool.observation.maxLines", asked.tool?.observation?.maxLines, applied.tool.observation.maxLines],
    ["tool.observation.maxBytes", asked.tool?.observation?.maxBytes, applied.tool.observation.maxBytes],
    ["tool.code.maxCalls", asked.tool?.code?.maxCalls, applied.tool.code.maxCalls],
    ["tool.code.maxMs", asked.tool?.code?.maxMs, applied.tool.code.maxMs],
    ["tool.code.maxDepth", asked.tool?.code?.maxDepth, applied.tool.code.maxDepth],
    ["tool.discovery.pageSize", asked.tool?.discovery?.pageSize, applied.tool.discovery.pageSize],
    ["tool.discovery.rosterSize", asked.tool?.discovery?.rosterSize, applied.tool.discovery.rosterSize],
    ["tool.discovery.summaryChars", asked.tool?.discovery?.summaryChars, applied.tool.discovery.summaryChars],
    ["ui-control.observationTtlMs", asked["ui-control"]?.observationTtlMs, applied["ui-control"].observationTtlMs],
    ["ui-control.maxObservationBytes", asked["ui-control"]?.maxObservationBytes, applied["ui-control"].maxObservationBytes],
    ["tool.surface.maxTextChars", asked.tool?.surface?.maxTextChars, applied.tool.surface.maxTextChars],
    ["tool.surface.maxPathChars", asked.tool?.surface?.maxPathChars, applied.tool.surface.maxPathChars],
    ["orchestration.continuationCoalesceMs", asked.orchestration?.continuationCoalesceMs, applied.orchestration.continuationCoalesceMs],
    ["orchestration.maxReportSummaryChars", asked.orchestration?.maxReportSummaryChars, applied.orchestration.maxReportSummaryChars],
    ["orchestration.subagent.maxDepth", asked.orchestration?.subagent?.maxDepth, applied.orchestration.subagent.maxDepth],
    ["orchestration.subagent.maxConcurrent", asked.orchestration?.subagent?.maxConcurrent, applied.orchestration.subagent.maxConcurrent],
    ["orchestration.subagent.maxSteerChars", asked.orchestration?.subagent?.maxSteerChars, applied.orchestration.subagent.maxSteerChars],
    ["orchestration.board.maxNodes", asked.orchestration?.board?.maxNodes, applied.orchestration.board.maxNodes],
    ["orchestration.board.maxReportsPerNode", asked.orchestration?.board?.maxReportsPerNode, applied.orchestration.board.maxReportsPerNode],
    ["orchestration.board.maxReportChars", asked.orchestration?.board?.maxReportChars, applied.orchestration.board.maxReportChars],
    ["orchestration.board.maxAttemptsPerNode", asked.orchestration?.board?.maxAttemptsPerNode, applied.orchestration.board.maxAttemptsPerNode],
    ["orchestration.board.maxInputRefs", asked.orchestration?.board?.maxInputRefs, applied.orchestration.board.maxInputRefs],
  ];
  for (const [name, value, resolved] of counts) {
    if (typeof value !== "number" || value === resolved) continue;
    details.push(
      value === Number.POSITIVE_INFINITY
        ? `${prefix}.${name} asked for no ceiling (Infinity); the highest allowed value, ${String(resolved)}, is used.`
        : `${prefix}.${name} asked for ${String(value)}; it is not a whole number in the allowed range, so ${String(resolved)} is used.`,
    );
  }
  const askedUntrusted = asked.context?.maxUntrustedChars;
  if (typeof askedUntrusted === "number" && askedUntrusted !== Number.POSITIVE_INFINITY
    && !(Number.isFinite(askedUntrusted) && askedUntrusted >= 1)) {
    details.push(`${prefix}.context.maxUntrustedChars asked for ${String(askedUntrusted)}; it is not a number of at least 1, so it is ignored and untrusted items are not cut.`);
  }
  if (askedUntrusted !== undefined && typeof askedUntrusted !== "number" && !windowLimit(askedUntrusted)) {
    details.push(`${prefix}.context.maxUntrustedChars needs a positive character count or a windowRatio in (0, 1]. The invalid limit is ignored.`);
  }
  const askedStored = asked.resource?.publish?.maxStoredBytes;
  if (typeof askedStored === "number" && askedStored !== Number.POSITIVE_INFINITY
    && !(Number.isFinite(askedStored) && askedStored >= 1)) {
    details.push(`${prefix}.resource.publish.maxStoredBytes asked for ${String(askedStored)}; it is not a number of at least 1, so it is ignored and stored resources are not capped.`);
  }
  return details;
}

/** 单条不可信内容上限这一项：从一层里拿掉，好让下面按规则单独叠。 */
function withoutUntrustedCap<T extends { readonly maxUntrustedChars?: UntrustedLimit }>(layer: T): Omit<T, "maxUntrustedChars"> {
  const { maxUntrustedChars: _cap, ...rest } = layer;
  return rest;
}

function windowLimit(value: UntrustedLimit | undefined): value is Readonly<{ windowRatio: number }> {
  return typeof value === "object" && value !== null && typeof value.windowRatio === "number" &&
    value.windowRatio > 0 && value.windowRatio <= 1;
}

/**
 * 单条不可信内容上限怎么叠：这一层给了正数就取整用它；给 `Infinity` 是明说不截，下层的数也不要了；
 * 没给或写坏了（不是正数）按下层的。没有默认值——不声明就不截。
 */
function untrustedCap(asked: UntrustedLimit | undefined, below: UntrustedLimit | undefined): { readonly maxUntrustedChars?: UntrustedLimit } {
  if (windowLimit(asked)) return { maxUntrustedChars: Object.freeze({ windowRatio: asked.windowRatio }) };
  if (asked === Number.POSITIVE_INFINITY) return {};
  const cap = typeof asked === "number" && Number.isFinite(asked) && asked >= 1
    ? Math.min(Number.MAX_SAFE_INTEGER, Math.floor(asked))
    : below;
  return cap === undefined ? {} : { maxUntrustedChars: cap };
}

/**
 * 显式上限怎么叠：这一层给了正数就取整用它；给 `Infinity` 是明说不设，下层的数也不要了；
 * 没给或写坏了（不是至少为 1 的数）按下层的。没有默认值——不声明不主动截断。
 */
function explicitLimit(asked: number | undefined, below: number | undefined): number | undefined {
  if (asked === Number.POSITIVE_INFINITY) return undefined;
  return typeof asked === "number" && Number.isFinite(asked) && asked >= 1
    ? Math.min(Number.MAX_SAFE_INTEGER, Math.floor(asked))
    : below;
}

function storedCap(asked: number | undefined, below: number | undefined): { readonly maxStoredBytes?: number } {
  const cap = explicitLimit(asked, below);
  return cap === undefined ? {} : { maxStoredBytes: cap };
}

/** 读与检索的上界逐项叠：这一层给了有效正数就用，否则按下层的。 */
function workspaceReadLimits(below: WorkspaceReadLimits, layer: Partial<WorkspaceReadLimits> | undefined): WorkspaceReadLimits {
  const wholeReadBytes = explicitLimit(layer?.wholeReadBytes, below.wholeReadBytes);
  return Object.freeze({
    maxFindPaths: explicitLimit(layer?.maxFindPaths, below.maxFindPaths) ?? Infinity,
    maxFindDirs: explicitLimit(layer?.maxFindDirs, below.maxFindDirs) ?? Infinity,
    maxSearchFiles: explicitLimit(layer?.maxSearchFiles, below.maxSearchFiles) ?? Infinity,
    maxSearchMatches: explicitLimit(layer?.maxSearchMatches, below.maxSearchMatches) ?? Infinity,
    maxSearchExcerptChars: explicitLimit(layer?.maxSearchExcerptChars, below.maxSearchExcerptChars) ?? Infinity,
    ...(wholeReadBytes === undefined ? {} : { wholeReadBytes }),
  });
}

/** 一个「至少一」的计数上限：没给（或不是数）用下层的值；给了取整，小于一夹到一。不为一个写坏的上限拒装配。 */
function atLeastOne(value: number | undefined, below: number): number {
  if (typeof value !== "number" || Number.isNaN(value)) return below;
  return Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, Math.floor(value)));
}

/**
 * 配置中的工具或命令超时：不是数或不到 1 毫秒就按下层的值；带小数取整；超过 `Number.MAX_SAFE_INTEGER`（含 `Infinity`）
 * 夹到它。不抛——写坏的一个数不拒装配，装配根按 `input.config` 与解析结果对照记开发期诊断（`tool-timeout-clamped`）。
 * 超过单次 JS 定时器容量时，计时由内核分段完成。
 */
function fitTimeout(value: number | undefined, below: number): number {
  if (typeof value !== "number" || Number.isNaN(value) || value < 1) return below;
  return Math.min(Number.MAX_SAFE_INTEGER, Math.floor(value));
}

/** 两档工具超时：这一层给了就用这一层的；快的那一档不高过天花板（装配根照它记 `tool-timeout-clamped`）。 */
function toolTimeouts(
  below: ResolvedConfig["tool"],
  layer: NonNullable<ModuleConfig["tool"]> | undefined,
): Pick<ResolvedConfig["tool"], "maxTimeoutMs" | "quickTimeoutMs"> {
  const maxTimeoutMs = fitTimeout(layer?.maxTimeoutMs, below.maxTimeoutMs);
  const quickTimeoutMs = fitTimeout(layer?.quickTimeoutMs, below.quickTimeoutMs);
  return { maxTimeoutMs, quickTimeoutMs: Math.min(quickTimeoutMs, maxTimeoutMs) };
}

/** File reads require positive concurrency and chunk size. Content budgets may be zero. */
function sourceLimits(below: SourceLimits, layer: Partial<SourceLimits> | undefined): SourceLimits {
  if (layer === undefined) return below;
  const capacity = (value: number | undefined, fallback: number) =>
    value === 0 || value === Infinity ? value : atLeastOne(value, fallback);
  return Object.freeze({
    maxChunkChars: atLeastOne(layer.maxChunkChars, below.maxChunkChars),
    maxChunks: capacity(layer.maxChunks, below.maxChunks),
    maxDirectories: capacity(layer.maxDirectories, below.maxDirectories ?? Infinity),
    maxMountedHits: explicitLimit(layer.maxMountedHits, below.maxMountedHits) ?? Infinity,
    maxParallelReads: layer.maxParallelReads === Infinity ? Infinity : atLeastOne(layer.maxParallelReads, below.maxParallelReads ?? DEFAULT_SOURCE_INGEST_PARALLEL),
  });
}

function memoryModelOrigin(value: unknown): MemoryModelOrigin {
  if (value !== "description" && value !== "label") {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "memory.modelOrigin must be description or label.");
  }
  return value;
}


function booleanOption(value: unknown, name: string): boolean {
  if (typeof value !== "boolean") throw createPrologueError("RUNTIME_OPTIONS_INVALID", `${name} must be a boolean.`);
  return value;
}

function workingWindow(base: ResolvedConfig["context"], layer: ModuleConfig["context"]) {
  const requested = layer?.compaction;
  const fixed = positiveOr(layer?.compactAboveTokens, 0);
  const ratio = fixed > 0 ? undefined : requested?.triggerRatio ?? base.compaction.triggerRatio;
  const maxOriginChars = requested?.maxOriginChars ?? base.compaction.maxOriginChars;
  if (maxOriginChars !== undefined && maxOriginChars !== Infinity &&
      (!Number.isSafeInteger(maxOriginChars) || maxOriginChars < 0)) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "An origin allowance must be a non-negative integer or Infinity.");
  }
  const maxSummaryBytes = requested?.maxSummaryBytes ?? base.compaction.maxSummaryBytes;
  if (maxSummaryBytes !== undefined && maxSummaryBytes !== Infinity &&
      (!Number.isSafeInteger(maxSummaryBytes) || maxSummaryBytes < 1)) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A summary byte allowance must be a positive integer or Infinity.");
  }
  const keepTailRatio = requested?.keepTailRatio ?? base.compaction.keepTailRatio;
  if ((ratio !== undefined && (!(ratio > 0 && ratio <= 1) || !Number.isFinite(ratio))) ||
      !Number.isFinite(keepTailRatio) || keepTailRatio < 0 || keepTailRatio > 1) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Compaction ratios must be between 0 and 1 with a positive trigger.");
  }
  return {
    compactAboveTokens: ratio === undefined ? fixed || base.compactAboveTokens : Math.max(1, Math.floor(DEFAULT_CONTEXT_WINDOW_TOKENS * ratio)),
    compaction: Object.freeze({ ...(ratio === undefined ? {} : { triggerRatio: ratio }), keepTailRatio,
      ...(maxOriginChars === undefined || maxOriginChars === Infinity ? {} : { maxOriginChars }),
      ...(maxSummaryBytes === undefined || maxSummaryBytes === Infinity ? {} : { maxSummaryBytes }),
      beforeCompactionTimeoutMs: positiveOr(requested?.beforeCompactionTimeoutMs, base.compaction.beforeCompactionTimeoutMs) }),
  };
}

/** One layer of micro-compaction limits over another: the App's and pack's config, then what a single run asks for. */
export function microCompaction(
  base: MicroCompactionLimits,
  layer: Partial<MicroCompactionLimits> | undefined,
  invalid: "RUNTIME_OPTIONS_INVALID" | "AGENT_START_INVALID" = "RUNTIME_OPTIONS_INVALID",
): MicroCompactionLimits {
  if (layer === undefined) return base;
  const next = { ...base, ...strip(layer) };
  const stepTurns = next.stepTurns ?? 1;
  if (!Number.isSafeInteger(next.keepRecentTurns) || next.keepRecentTurns < 0 ||
      !Number.isSafeInteger(next.minBytes) || next.minBytes < 0 ||
      !Number.isSafeInteger(stepTurns) || stepTurns < 1) {
    throw createPrologueError(
      invalid,
      "context.microCompaction requires non-negative safe integers for keepRecentTurns/minBytes and a positive safe integer for stepTurns.",
    );
  }
  return Object.freeze(next);
}

/**
 * 这一协议下的模型参数**默认档**（`config.model.reasoningEffort` / `maxOutputTokens` / `includeUsage`）。
 *
 * 默认档只带给支持它的协议：换到一条不认这个旋钮的协议，默认值不带过去，不为一个默认值挂掉整次调用。
 * 调用方这一次**显式**给的旋钮不经这里，照旧走发出前的预检（不支持就失败，不静默删）。
 */
export function modelDefaultsFor(
  model: ResolvedConfig["model"],
  selectAdapter: SelectAdapter,
  protocol?: ModelProtocol,
): ModelParamDefaults {
  const supports = (knob: "includeUsage" | "reasoningEffort" | "maxOutputTokens"): boolean => {
    if (protocol === undefined) return true;
    try {
      return selectAdapter(protocol).supports.includes(knob);
    } catch {
      return false;
    }
  };
  return {
    ...(model.reasoningEffort !== undefined && supports("reasoningEffort") ? { reasoningEffort: model.reasoningEffort } : {}),
    ...(model.maxOutputTokens !== undefined && supports("maxOutputTokens") ? { maxOutputTokens: model.maxOutputTokens } : {}),
    ...(model.includeUsage !== undefined && supports("includeUsage") ? { includeUsage: model.includeUsage } : {}),
  };
}

function reminderLimits(base: ReminderLimits, layer?: Partial<ReminderLimits>): ReminderLimits {
  if (!layer) return base;
  const value = (key: keyof ReminderLimits) => layer[key] === Infinity ? Infinity : nonNegativeOr(layer[key], base[key]);
  return Object.freeze({ maxCount: value("maxCount"), maxTotalChars: value("maxTotalChars"),
    maxCharsPerReminder: value("maxCharsPerReminder") });
}
