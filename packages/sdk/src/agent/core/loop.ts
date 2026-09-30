import {
  runGuardrails,
  type Guardrail,
  type GuardrailErrorPolicy,
  type GuardrailOutcome,
} from "./guardrail.js";
import {
  createPrologueError,
  errorFromUnknown,
  type ClockReading,
  type PrologueError,
  type RandomSource,
} from "../../kernel/core/index.js";
import type {
  ModelAuthScheme,
  ModelNetworkHandle,
  ModelNetworkPort,
} from "../../host/core/index.js";

import {
  canSendAgain,
  decidePromptCache,
  decideRetry,
  estimateTokens,
  mergeUsageSnapshot,
  prepareWire,
  unknownUsage,
  type ProtocolAdapter,
  type ResourceBinding,
  type RetryPolicy,
  type RetrySignal,
  type UsageLedger,
  type UsageReceipt,
  type WireRequest,
  type StopReason,
} from "../../model/core/index.js";
import type {
  ModelEvent,
  ModelProtocol,
  ModelTarget,
  StartRunInput,
  StreamParser,
  ToolCall,
  ToolSpec,
  WireMessage,
} from "../../model/core/index.js";
import { screenInbound, withReminders, type ReminderSources,
  microCompactObservations,
  type MicroCompactionLimits,
} from "../../context/core/index.js";
import type { BoundAttachments } from "../../resource/core/index.js";
import type { ToolInvoker,
  ToolObservation, ToolRunner } from "../../tool/core/index.js";
import { createCircuitBreaker, type BreakerLimits } from "./circuit-breaker.js";
import {
  createConservativeCounter,
  isContextOverflow,
  type ContextCompactor,
} from "../../context/core/index.js";
import { createRunBudget } from "./budget.js";
import { liftToolCalls } from "./repair.js";
import { isToolAllowed, type FrozenStart } from "./start-input.js";
import type { AgentControl, AgentControlState } from "./control.js";
import {
  assertWindowFits,
  assistantToolsRecord,
  candidateFromCompactionResult,
  compactTailCut,
  historyToWire,
  modelVisibleText,
  openingToHistory,
  partitionCompactible,
  resolvedWindowTokens,
  runtimePromptRecord,
  steerRecord,
  toCompactionRecord,
  toolResultRecord,
  type AgentHistoryRecord,
  type AgentOpeningMessage,
  type NativeContinuationTarget,
} from "./compaction-history.js";

/**
 * 单 Agent 的轮次循环。
 *
 * 它**只编排**：调模型、把工具请求交给 `ToolInvoker`、把观察回灌、再调模型。
 * 它不直接读文件、不持有密钥、不自己批准写入——真正动手在工具执行器和
 * 副作用链那一侧。
 *
 * 已有工具结果时**直接续跑**，不插入假的用户消息。
 */
/**
 * 一次 Agent 运行的入参。**分成五组**，因为一份循环实现要的就是
 * 这五样：往哪儿发、发什么、活谁干、谁在拦、结果往哪儿走。
 *
 * 平铺成二十个字段的时候，这一层没法当合同用——读的人分不出哪几个
 * 是「这一轮的配方」、哪几个是「内部接线」。分了组之后 `agent-loop`
 * 那一槽才谈得上有窄口。
 */
export interface AgentLoopInput {
  /** 往哪儿发：出网口、协议线、退避、抖动源。 */
  readonly wire: {
    /** **只要出网那四个方法。** 见 `ModelNetworkPort`。 */
    readonly host: ModelNetworkPort;
    /**
     * 协议线怎么挑。**传的是挑法不是挑好的那一条**——备选链可以跨
     * 协议，换目标时得能重新挑一次。
     */
    readonly selectAdapter: (protocol: ModelProtocol) => ProtocolAdapter;
    /** 退避策略。**只有模型这一层用它。** */
    readonly retry: RetryPolicy;
    /** 抖动的来源。可注入，好让「第三次等了多久」测得出来。 */
    readonly random: RandomSource;
  };
  /** 发什么：这一轮冻住的配方与前缀。 */
  readonly recipe: {
    readonly start: StartRunInput;
    /** 这一轮冻住的配方：轮次上限、工具名单、模式限制。 */
    readonly frozen: FrozenStart;
    /** 告诉模型有哪些工具可用。已经按可用性和名单筛过。 */
    /**
     * 这一轮给模型看哪些工具。
     *
     * **每一轮现取**，不是开跑时定死一份：同 Run 接管之后由新角色的
     * 冻结配置干活，而「旧角色的配置不再生效」这件事只有在这里现取
     * 才成立——定死一份的话，换完角色模型手上还是旧那套名单。
     */
    readonly toolSpecs: () => readonly ToolSpec[];
    /**
     * 这一轮的**前缀**：打好的包和它的指纹。
     *
     * **每一轮现取**，和上面那份工具名单同一个道理：同 Run 接管之后
     * 由新角色干活，而角色说明就在这份包里。定死一份的话，换完角色
     * 模型手上是新名单、自我认知还是旧的——那比两样都不生效更坏。
     *
     * **指纹要跟着包一起来。** 提示缓存按它判前缀变没变；换了包而
     * 指纹不动，对方会拿旧前缀的缓存接着用。也**不能拿历史条数当
     * 指纹**：压缩之后条数可能一样而内容已经换了一份。
     */
    readonly prompt: () => {
      readonly messages: StartRunInput["messages"];
      readonly fingerprint: string;
    };
    /**
     * 这一轮的开场：人说的那句话、召回的记忆、挂上的资料。
     *
     * **它进历史，不进前缀**——一条长会话里这些本来就该让位给摘要。
     * 前缀只放配方：谁在干活、这个项目的规矩、档位和工具名单。
     *
     * 分界不是拍脑袋定的：能当指令的那几档（`developer`、项目约定）
     * 是配方，人说的话和各类数据是内容，而这正是打包那一侧已经用来
     * 判「以什么身份进模型」的同一条线。
     */
    /**
     * 这一轮的开场：人说的那句话、召回的记忆、挂上的资料、继承历史。
     *
     * **它进历史，不进前缀**。`source` / `origin` / `preserve` 由 Runtime
     * 从 ContextPack 来源填充；直接旧 loop 调用缺省按真实 user 保护。
     */
    readonly opening: readonly AgentOpeningMessage[];
    /**
     * 上一次真的送上线的那份前缀指纹。压缩产出的 `CompactionReceipt`
     * `.previousFingerprint` 就该喂到这里——**否则「前缀变了」这件事
     * 本地永远判不出来**，`required` 档也就永远不会失败。
     */
    readonly previousFingerprint?: string;
  };
  /** 活谁干：工具那道门、执行器、附件解析。 */
  readonly work: {
    /** 工具调用器。核对、过门、观察有界都在它那边。 */
    readonly invoker: ToolInvoker;
    /** 真正干活的执行器——**插件缝**，App 可以整个换掉。 */
    readonly runTool: ToolRunner;
    readonly bindAttachments: (
      bindings: readonly ResourceBinding[],
      nowMs: number,
    ) => BoundAttachments;
    /**
     * 从这一次说的话里提炼记忆候选。
     *
     * **不给就一次都不叫**——提炼默认关，而「关着的时候调用次数为零」
     * 是这一册的第一条。给一个默认实现等于把那条规矩交给运行期的一个
     * 布尔值，而它现在是结构上的事实。
     *
     * 它只**提候选**：进不进库要人明确接受，而那条路只有一个写入口。
     */
    readonly extractMemory?: (input: { readonly text: string }) => void;
    /**
     * 这一轮该附上哪些确定性提醒。
     *
     * **不给就一条都不附**——不造一个「默认提醒源」：那样的话，
     * 一个没接提醒的 App 会莫名其妙看见一段谁也没写的话。
     */
    readonly reminders?: ReminderSources;
  };
  /** 谁在拦：人的控制、护栏。 */
  readonly guards: {
    /** 人对这次运行的控制：停止、暂停、转向。 */
    readonly control: AgentControl;
    /**
     * 挂在这次 Run 上的护栏。**没挂就没有**——不给一条「默认放行」的
     * 假护栏，调用次数为零。
     */
    readonly guardrails: readonly Guardrail[];
    /** 护栏自己挂了按哪边算。**默认保守：算绊停。** */
    readonly guardrailOnError: GuardrailErrorPolicy;
    /** 空转熔断的三个上限。不给用保守默认。 */
    readonly breakerLimits?: BreakerLimits;
    /**
     * 把旧段收成摘要的那个人。**没装就压不了**——那时超预算是一次
     * 明确的失败，不是悄悄丢掉一半历史。
     */
    readonly compactor?: ContextCompactor;
    /** 估出来的 token 数过了这个就先压一次。 */
    readonly compactAboveTokens?: number;
    /** 提前压失败时，窗口还放得下就接着跑，再攒一个 `compactAboveTokens` 后再压；不给就失败。 */
    readonly continueWhenCompactionFails?: boolean;
    /**
     * 每次请求前的窗口硬上限。真实 Runtime 从 `AgentContextOptions.windowTokens`
     * 传入已解析值；直接调用沿现役默认 120000。
     */
    readonly windowTokens?: number;
    /**
     * 每轮发出前把较旧的工具观察收成短标记（最近几轮全文）。**不调模型、
     * 不删事件账、不改这里的历史**——只改送上线的那一份。不给就不收。
     */
    readonly microCompaction?: MicroCompactionLimits;
    /**
     * 压一次之前 / 之后各叫一声。
     *
     * **只要这一个窄口**：循环不认识钩子总线，也不认识策略地板——它
     * 只问「这一次压得压不得」。判在外面做。
     *
     * 不给就是没装钩子：照压不误。
     */
    readonly fireCompaction?: (
      when: "before" | "after",
    ) => Promise<{ readonly blocked: boolean; readonly why: string | undefined }>;
    /**
     * 这条会话上登记的目标。**不给就是没登记**，循环照常收工。
     *
     * 目标还活着时，模型说「我做完了」不算数——每一轮到收工那一步问
     * 它一次，条件没按证据成立就不收，继续下一轮。
     *
     * 只是一个窄口：循环不认识证据账，也不认识 Session。判在外面做。
     */
    /**
     * 自然收工前问一次 `session-stop` 钩子。**不给就是没装钩子**，照常收工。
     *
     * 挡住（`blocked`）时，理由作为运行时提示放回历史，循环接着跑——
     * 例如这一轮只宣布了「现在去改」却一个工具都没调：收工的话，人看到的
     * 是一句承诺，什么都没发生。放不放、放几次由 App 的钩子判；循环自己
     * 另有上限，一个总说「不许停」的钩子不会让它转到轮次预算耗尽。
     */
    readonly fireStop?: (answer: { readonly text: string }) => Promise<{ readonly blocked: boolean; readonly why: string | undefined }>;
    readonly objective?: {
      check(): Promise<{
        readonly mayFinish: boolean;
        readonly missing: readonly string[];
        readonly giveUp: boolean;
      }>;
    };
    /**
     * 这一轮新记的写入回执。**取走即清**。循环在每一轮工具批次跑完时
     * 取一次，发成 `turn-changes`——不靠模型口头汇报这一轮改了什么。
     */
    readonly turnChanges?: () => readonly Readonly<{
      path: string;
      byteLength: number;
      digest: string;
      checkpointId: string;
    }>[];
  };
  /** 结果往哪儿走：发事件、问取消、记句柄、读钟、记账。 */
  readonly run: {
    readonly emit: (event: ModelEvent) => void;
    /** Runtime 装配的持久发布边界；直接临时循环可不提供。 */
    readonly flushProgress?: () => Promise<void>;
    readonly isCancelled: () => boolean;
    readonly setHandleId: (id: string | undefined) => void;
    readonly now: () => Promise<ClockReading>;
    /** 跨次预算。**每一轮都要问**，不是开始时问一次。 */
    readonly usage: UsageLedger;
    /**
     * 本 Run 的取消信号。Runtime 真实装配始终提供；旧的直接 loop
     * 调用方仍兼容。复用 `RunDriver.onCancelRequest` 的立即通知。
     */
    readonly signal?: AbortSignal;
  };
}

/**
 * 一份 Agent 循环。**这是 `agent-loop` 那一槽的窄口。**
 *
 * 换掉它换的是「一轮怎么编排」——轮次、观察屏障、停止转向。换不掉的
 * 是笼子：副作用单链、系统工具闭集、护栏不许被绕过。
 */
export type AgentLoop = (input: AgentLoopInput) => Promise<void>;

/**
 * 单 Agent 的轮次循环。
 *
 * **任何漏出来的异常都变成一次 `failed`。** 漏出去的话有两个后果，
 * 都很难查：Run 停在一个既不是成功也不是失败的状态上，订阅者等一
 * 辈子；而那个拒绝没人接，在 Node 里会把进程掀了。
 *
 * 最常见的一种是 Runtime 已经关了而这一跑还在走——那时连读一下钟
 * 都会抛。
 */
export async function runAgentLoop(input: AgentLoopInput): Promise<void> {
  try {
    await driveAgentLoop(input);
  } catch (error) {
    input.guards.control.settle("failed");
    input.run.emit({ type: "failed", error: errorFromUnknown(error) });
  }
}

async function driveAgentLoop(input: AgentLoopInput): Promise<void> {
  /**
   * 控制面状态每次现取。直接比较 `control.state` 会被收窄成一次快照，
   * 异步之后再比同一属性会变成永假。
   */
  const readControlState = (): AgentControlState => input.guards.control.state;
  const needsReconcile = (): boolean => readControlState() === "reconcile-required";
  /**
   * 上一次真的准备好、要送上线的那份前缀指纹。**跨轮往前传**——
   * 只在开始时读一次外面给的值，之后由循环自己接着记。
   */
  let lastSent: string | undefined = input.recipe.previousFingerprint;
  /** 一条护栏绊线就发终态，然后整条循环回来。 */
  const trip = (stage: "input" | "output", outcome: GuardrailOutcome): boolean => {
    if (outcome.kind === "passed") {
      return false;
    }
    // 绊停也是终态，也要写回控制面。它**不是成功**——跑成了但不许
    // 放行，写成 `completed` 等于让消费方以为产出可以用。
    input.guards.control.settle("failed");
    input.run.emit({
      type: "tripped",
      stage,
      rail: outcome.rail,
      why: outcome.why,
      // **「被它拦下」和「它自己挂了」在事件里分得开。**
      railFailed: outcome.kind === "failed",
    });
    return true;
  };

  if (input.guards.guardrails.length > 0) {
    /*
     * **输入护栏在开始前跑。**
     *
     * 绊线则整次不开始：一个字节都没发出去，也没有任何外部副作用。
     * 放到第一轮之后再跑就晚了——那时请求已经上线、钱已经花了。
     */
    const verdict = await runGuardrails({
      rails: input.guards.guardrails,
      stage: "input",
      // **整份输入都过一遍**：配方和人说的话分开是为了压缩和接管，
      // 不是给其中一半开一道免检的门。
      text: [...input.recipe.prompt().messages, ...input.recipe.opening]
        .map((one) => one.text)
        .join("\n"),
      onError: input.guards.guardrailOnError,
      isCancelled: input.run.isCancelled,
    });
    if (trip("input", verdict)) {
      return;
    }
  }

  /**
   * 这一跑自己的账：轮次、token、费用、墙钟。
   *
   * 和 Runtime 那本分开——一台跑了一整天的 Runtime 不该让这一跑的
   * 第一轮就被拦下，而这一跑跑飞了也不该等到 Runtime 的总账满了才停。
   */
  const budget = createRunBudget({
    limits: {
      maxTurns: input.recipe.frozen.maxTurns,
      ...(input.recipe.frozen.maxTokens === undefined
        ? {}
        : { maxTokens: input.recipe.frozen.maxTokens }),
      ...(input.recipe.frozen.maxCost === undefined
        ? {}
        : { maxCost: input.recipe.frozen.maxCost }),
      ...(input.recipe.frozen.maxWallClockMs === undefined
        ? {}
        : { maxWallClockMs: input.recipe.frozen.maxWallClockMs }),
      ...(input.recipe.frozen.maxToolCalls === undefined
        ? {}
        : { maxToolCalls: input.recipe.frozen.maxToolCalls }),
    },
    startedAt: await input.run.now(),
  });

  /**
   * 重采样过几次。**有上界**——「不扣轮次」少了上界就是个不会停的循环。
   */
  let toolNameRepaired = false;
  let resamples = 0;
  const MAX_RESAMPLES = 2;
  /**
   * 截断续写。回答被输出上限截在半句时**接着写，直到写完**：写出来的那段留在历史里，模型看得见自己
   * 写到了哪；每次续写都必须写出新正文，否则按重采样计。续写也有上界，到了还没写完就如实失败——
   * 半截回答不能当成完成交出去。
   */
  let continuations = 0;
  const MAX_CONTINUATIONS = 8;
  // 收工钩子一次 Run 里最多挡这么多次；之后照常收工，不再问。
  const MAX_STOP_HOLDS = 2;
  let stopHolds = 0;
  /** 这一段回答里之前几次续写已经说出的正文。收工时和最后一段拼成完整回答再过护栏。 */
  let continuedText = "";
  /**
   * 因为溢出压过几次。
   *
   * 压一次之后历史就是「一份摘要 + 最近几条」，正好是 `compactOnce`
   * 判为「没有旧段可压」的形状，所以同一个触发点上第二次必然返回
   * `false`——循环本来就停得下来。这个计数是**兜底**：
   * 哪天有人改了 `compactOnce` 让它在没缩短的情况下也返回 `true`，
   * 上面那句话就不成立了，而后果是一个不会停的循环。
   */
  let compactionsForOverflow = 0;
  const compactionUsageCalls = new Set<string>();
  const MAX_OVERFLOW_COMPACTIONS = 2;
  /**
   * 这一轮能调哪些工具。提升明文调用时按它认名字。
   *
   * 同样**每一轮现算**：接管之后名单会变，而这一份要是停在开跑那一
   * 刻，一句写成明文的旧工具调用还会被提升成真调用。
   */
  const allowedToolNames = (): readonly string[] =>
    input.recipe
      .toolSpecs()
      .map((spec) => spec.name)
      .filter((name) => isToolAllowed(input.recipe.frozen, name));

  /**
   * 终态**同时写回控制面**。
   *
   * 只发事件不写回的话，`control.state` 永远停在 `running`——照它画
   * 界面的人就永远看到「还在跑」。写回那一侧自己判「终态不改写」：
   * 人在模型还在吐字时点了停止，这一次不能因为后面那句 `completed`
   * 就变成成功。
   */
  const done = (event: ModelEvent & { type: "completed" | "failed" | "cancelled" }): void => {
    input.guards.control.settle(
      event.type === "cancelled"
        ? input.guards.control.state === "stopped"
          ? "stopped"
          : "cancelled"
        : event.type,
    );
    input.run.emit(event);
  };

  /**
   * 在模型边界等暂停结束。恢复为 true，取消/终态为 false。
   *
   * 取消走 Run 的 signal（`onCancelRequest`），不另加轮询。
   */
  const waitForResume = async (): Promise<boolean> => {
    if (input.guards.control.shouldStop() || input.run.isCancelled()) {
      return false;
    }
    if (!input.guards.control.shouldHaltAtBoundary()) {
      return true;
    }
    const signal = input.run.signal;
    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (value: boolean): void => {
        if (settled) {
          return;
        }
        settled = true;
        signal?.removeEventListener("abort", onAbort);
        resolve(value);
      };
      const onAbort = (): void => finish(false);
      if (signal !== undefined) {
        signal.addEventListener("abort", onAbort);
        if (signal.aborted) {
          finish(false);
          return;
        }
      }
      if (input.run.isCancelled() || input.guards.control.shouldStop()) {
        finish(false);
        return;
      }
      void input.guards.control.waitAtBoundary().then(finish);
    });
  };

  /**
   * 空转熔断。**和预算分工**：预算管「花了多少」，它管「有没有在
   * 原地打转」——一次打转的跑可能远没花到上限，而它已经不值得继续了。
   */
  const breaker = createCircuitBreaker(input.guards.breakerLimits);
  const windowTokens = resolvedWindowTokens(input.guards.windowTokens);
  // Protected content can itself exceed the soft trigger. After an actual
  // attempt, wait for another threshold's worth of growth, not another tool.
  // This is Run-local; hard-window and provider-overflow checks remain in force.
  let compactedContextTokens = 0;
  const visibleTokens = (): number => createConservativeCounter().count(
    modelVisibleText(prefix(), history, input.recipe.toolSpecs()),
  ).tokens;

  type CompactOnceResult =
    | { readonly status: "skipped" }
    | { readonly status: "compacted" }
    | { readonly status: "cancelled" }
    | { readonly status: "failed"; readonly error: PrologueError };

  /**
   * 把模型看见的旧段收成一份摘要或原文摘录。
   *
   * **事件账不删**：压的是下一次请求的前缀，不是历史。已经发出去的
   * 事件、已经落账的工具结果，一条都不动——那是审计。
   *
   * 只有成功、未取消、通过校验且真正缩短可见正文的候选才会原子替换。
   * 失败或取消保留原 history，不再派出模型请求。
   */
  const compactOnce = async (): Promise<CompactOnceResult> => {
    const compactor = input.guards.compactor;
    if (compactor === undefined) {
      return { status: "skipped" };
    }
    /*
     * 压之前叫一声。**挡得住**——一个知道这一轮不能丢历史的钩子
     * （比如正在做一件要通篇上下文的事）该有办法说不。
     *
     * 挡住之后**当成「这次压不成」**，不是当成压过了：后者会让循环
     * 以为前缀短了，然后接着往一个仍然超预算的窗口里塞东西。
     */
    const before = await input.guards.fireCompaction?.("before");
    if (before?.blocked === true) {
      return { status: "skipped" };
    }
    /*
     * 先按完整工具批次切，再把保护项从 older 里拿掉。保护项另留，
     * 不能因为前缀已经有保留项就空转压缩。
     */
    const cut = compactTailCut(history);
    if (cut === undefined) {
      return { status: "skipped" };
    }
    const partitioned = partitionCompactible({ history, cut });
    if (partitioned.older.length < 1) {
      return { status: "skipped" };
    }
    if (input.run.isCancelled() || input.run.signal?.aborted === true || needsReconcile()) {
      return { status: "cancelled" };
    }
    input.run.usage.assertCanDispatch();
    budget.assertCanDispatch(await input.run.now());
    const olderView = partitioned.older.map(toCompactionRecord);
    const retainedView = partitioned.retained.map(toCompactionRecord);
    input.run.emit({ type: "compaction-started" });

    let usageRecorded = false;
    let usageSaved: Promise<void> = Promise.resolve();
    const signal = input.run.signal;
    let settled: CompactOnceResult | undefined;
    let candidate: Extract<
      ReturnType<typeof candidateFromCompactionResult>,
      { kind: "next" }
    > | undefined;
    let wake: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      wake = resolve;
    });
    const settle = (next: CompactOnceResult): void => {
      if (settled !== undefined) {
        return;
      }
      settled = next;
      wake();
    };
    const onAbort = (): void => settle({ status: "cancelled" });
    const stopReconcileWatch = input.guards.control.subscribe(() => {
      if (needsReconcile()) {
        settle({ status: "cancelled" });
      }
    });
    if (signal !== undefined) {
      signal.addEventListener("abort", onAbort);
      if (signal.aborted) {
        settle({ status: "cancelled" });
      }
    }
    if (input.run.isCancelled() || needsReconcile()) {
      settle({ status: "cancelled" });
    }

    const work = Promise.resolve()
      .then(() =>
        compactor({
          older: olderView,
          reportUsage: async ({ callId, receipt }) => {
            if (settled !== undefined || input.run.isCancelled() || signal?.aborted || needsReconcile()) return;
            usageRecorded = true;
            if (compactionUsageCalls.has(callId)) return usageSaved;
            compactionUsageCalls.add(callId);
            // The child model Run already wrote Runtime usage. Attribute only to this Run.
            budget.record(receipt);
            input.run.emit({ type: "compaction-usage-recorded", callId, receipt });
            usageSaved = input.run.flushProgress?.() ?? Promise.resolve();
            await usageSaved;
          },
          ...(signal === undefined ? {} : { signal }),
          ...(partitioned.instructions.length < 1 ? {} : { instructions: partitioned.instructions }),
          ...(retainedView.length < 1 ? {} : { retained: retainedView }),
        }),
      )
      .then((raw) => {
        if (settled !== undefined) {
          return;
        }
        if (signal?.aborted === true || input.run.isCancelled() || needsReconcile()) {
          settle({ status: "cancelled" });
          return;
        }
        const built = candidateFromCompactionResult({
          history,
          prefix: prefix(),
          cut,
          older: partitioned.older,
          olderIndexes: partitioned.olderIndexes,
          tools: input.recipe.toolSpecs(),
          windowTokens,
          raw,
        });
        if (built.kind === "skip") {
          settle({ status: "skipped" });
          return;
        }
        candidate = built;
        settle({ status: "compacted" });
      })
      .catch((error: unknown) => {
        if (settled !== undefined) {
          return;
        }
        if (signal?.aborted === true || input.run.isCancelled() || needsReconcile()) {
          settle({ status: "cancelled" });
          return;
        }
        settle({ status: "failed", error: errorFromUnknown(error) });
      });

    await gate;
    signal?.removeEventListener("abort", onAbort);
    stopReconcileWatch();
    await usageSaved;
    void work;

    if (settled?.status === "cancelled") {
      input.run.emit({ type: "compaction-cancelled" });
      return { status: "cancelled" };
    }
    if (settled?.status === "skipped") {
      compactedContextTokens = visibleTokens();
      input.run.emit({ type: "compaction-skipped", usageRecorded });
      return { status: "skipped" };
    }
    if (settled?.status !== "compacted" || candidate === undefined) {
      const error =
        settled?.status === "failed"
          ? settled.error
          : createPrologueError("CONTEXT_COMPACTION_INVALID", "Compaction failed; the old prefix is still in force.");
      input.run.emit({ type: "compaction-failed", error });
      return { status: "failed", error };
    }

    if (input.run.isCancelled() || signal?.aborted === true || needsReconcile()) {
      input.run.emit({ type: "compaction-cancelled" });
      return { status: "cancelled" };
    }

    /*
     * **原子切换**：新前缀一次拼好再换上。中间失败就还用旧的，
     * 「半新半旧」在结构上不可能出现。迟到的摘要也走不到这里。
     */
    history.length = 0;
    history.push(...candidate.history);
    compactedContextTokens = visibleTokens();
    input.run.emit({ type: "compacted", replaced: candidate.replaced, usageRecorded });
    /*
     * 压完再叫一声。**这一次挡不住什么**——事已经做了；它是给要记账、
     * 要画界面的那些钩子用的。挡住只会让调用方以为没压过，而前缀已经
     * 换了，那才是真正对不上的状态。
     */
    await input.guards.fireCompaction?.("after");
    return { status: "compacted" };
  };

  /**
   * 这一轮的**前缀**：调用方与角色打好的包。**每轮现取。**
   * 循环不暗加人格或固定工具流程；可用工具由本次规格和执行名单决定。
   *
   * 和历史分开有两个后果，两个都是要的：接管之后这里拿到的是新角色
   * 那一份；压缩压不到它——压的是发生过的事，而配方不是发生过的事。
   */
  const prefix = (): readonly WireMessage[] => [
    ...input.recipe.prompt().messages.map((message) => ({
      kind: "text" as const,
      role: message.role,
      text: message.text,
    })),
  ];

  /** 发生过的事：开场那几条，加这一跑里攒出来的。压缩只收这一段。 */
  const history: AgentHistoryRecord[] = openingToHistory(input.recipe.opening);

  /**
   * 这一跑**当前**往哪儿发。开始时冻的那份是起点；人中途换了模型，
   * 从下一个边界起这里就是新目标。备选链仍是开始时那份，接在它后面。
   */
  let currentTarget: ModelTarget = {
    protocol: input.recipe.start.protocol,
    endpoint: input.recipe.start.endpoint,
    model: input.recipe.start.model,
    credentialRef: input.recipe.start.credentialRef,
  };

  /** 这一轮真正送上线的那一份：配方在前，发生过的事在后。元数据在这里剥掉。 */
  const wire = (target?: NativeContinuationTarget): readonly WireMessage[] => [
    ...prefix(),
    // 旧观察收成标记只发生在这一层：历史本身、事件账都一字不改。
    ...historyToWire(
      input.guards.microCompaction === undefined
        ? history
        : microCompactObservations(history, input.guards.microCompaction),
      target,
    ),
  ];

  /**
   * 下一次模型请求前的安全边界：暂停、取消、一次吃掉排队的转向。
   *
   * 轮次开头走这里。异步压缩结束之后也必须再走一次——摘要在飞时
   * 请求的暂停或转向，不能等下一轮开头才看见。
   */
  const applyModelBoundary = async (): Promise<boolean> => {
    await input.run.flushProgress?.();
    await input.guards.control.waitForSteers();
    if (input.guards.control.shouldStop() || input.run.isCancelled()) {
      return false;
    }
    if (input.guards.control.shouldHaltAtBoundary()) {
      const continued = await waitForResume();
      if (!continued || input.guards.control.shouldStop() || input.run.isCancelled()) {
        return false;
      }
      // 暂停期间也能提交补充；恢复时不能消费尚未保存的条目。
      await input.guards.control.waitForSteers();
    }
    // 转向在**下一个模型边界**生效：当轮已经冻住的东西一律不动。
    /*
     * 排着的转向**一次全带上**，按人说的顺序。
     *
     * 一轮只取一条的话，人连说的两句话会被拆到两轮，中间还夹着模型
     * 对第一句的反应——而那两句往往是一件事的两半。
     */
    let steered = false;
    for (let steer = input.guards.control.takeSteer(); steer !== undefined; ) {
      history.push(steerRecord(steer));
      steered = true;
      steer = input.guards.control.takeSteer();
    }
    if (steered) {
      // 人给了新指示：三个计数一起清零。**会话留着，接着跑。**
      breaker.noteNewInstruction();
    }
    /*
     * 中途换模型也在这个边界落地——转向之后、下一次请求之前。历史一条
     * 不动；上一个模型的原生思考块在 `wire(target)` 那一步因为目标对不上
     * 而自然不带，不用在这里再擦一遍。
     */
    const switched = input.guards.control.takeModelSwitch();
    if (switched !== undefined) {
      input.run.emit({
        type: "model-switched",
        from: { protocol: currentTarget.protocol, model: currentTarget.model },
        to: { protocol: switched.protocol, model: switched.model },
      });
      currentTarget = {
        protocol: switched.protocol,
        endpoint: switched.endpoint,
        model: switched.model,
        credentialRef: switched.credentialRef ?? input.recipe.start.credentialRef,
      };
    }
    await input.run.flushProgress?.();
    // 没有当前生成：打断只把纠正留给下一次请求，不能把带纠正的新响应废掉。
    input.guards.control.clearInterrupt();
    return !(input.run.isCancelled() || input.guards.control.shouldStop());
  };

  let liveHandle: ModelNetworkHandle | undefined;
  let generationInterrupted = false;
  const runCancelled = (): boolean =>
    input.run.isCancelled() || input.guards.control.shouldStop();
  const abortLiveGeneration = (): void => {
    if (liveHandle === undefined) {
      return;
    }
    if (needsReconcile()) {
      void input.wire.host.cancelModelNetwork(liveHandle);
      return;
    }
    if (runCancelled() || !input.guards.control.shouldInterrupt()) {
      return;
    }
    generationInterrupted = true;
    void input.wire.host.cancelModelNetwork(liveHandle);
  };
  /**
   * 这一轮里**在流还没结束时就开跑**的那几条，按调用 id 记着它们的结果。
   *
   * 只有不改世界的那一档、且只有这一批的前缀会进来（见 `startEarly`）。
   * 每轮清空：上一轮攥着的结果不会漏到下一轮。
   */
  const earlyStarts = new Map<string, Promise<ToolObservation>>();
  const emitUnexecuted = (
    calls: readonly ToolCall[],
    why: "cancelled" | "interrupted" | "reconcile" | "rejected",
    intoHistory: boolean,
  ): void => {
    const untouched =
      why === "cancelled"
        ? "TOOL_INTERRUPTED: this run was cancelled before the tool ran. Nothing ran."
        : why === "interrupted"
          ? "TOOL_INTERRUPTED: this turn was interrupted before the tool ran. Nothing ran."
          : why === "rejected"
            ? "TOOL_INTERRUPTED: this batch was rejected because the model also named an undeclared tool; this tool did not run. Nothing changed."
            : "TOOL_INTERRUPTED: this run stopped because an earlier action needs reconciliation. Nothing ran.";
    for (const missed of calls) {
      // 提前开跑过的读：**不说「什么都没跑」**——它跑了，只是这一轮作废，结果丢了；世界没变。
      const text = earlyStarts.has(missed.id)
        ? `TOOL_INTERRUPTED: this turn was ${why === "reconcile" ? "stopped" : why}; the read-only tool had already started and its result was discarded. Nothing changed.`
        : untouched;
      input.run.emit({ type: "tool-result", callId: missed.id, name: missed.name, text, outcome: "failed", errorCode: "TOOL_INTERRUPTED" });
      if (intoHistory) {
        history.push(toolResultRecord({ callId: missed.id, name: missed.name, text }));
      }
    }
  };
  const concludeHalt = (calls: readonly ToolCall[], intoHistory: boolean): void => {
    if (needsReconcile()) {
      emitUnexecuted(calls, "reconcile", intoHistory);
      done({
        type: "failed",
        error: createPrologueError(
          "EFFECT_RECONCILE_REQUIRED",
          "A descendant action needs reconciliation before this run can continue.",
        ),
      });
      return;
    }
    emitUnexecuted(calls, "cancelled", intoHistory);
    done({ type: "cancelled" });
  };
  const stopIfHalted = (calls: readonly ToolCall[], intoHistory: boolean): boolean => {
    if (!needsReconcile() && !runCancelled()) {
      return false;
    }
    concludeHalt(calls, intoHistory);
    return true;
  };
  const stopInterruptWatch = input.guards.control.subscribe(abortLiveGeneration);
  try {
  turns: for (let turn = 0; turn < input.recipe.frozen.maxTurns; turn += 1) {
    // 人按了停止就在模型边界收尾。暂停则等到恢复，不写成终态。
    if (!(await applyModelBoundary())) {
      concludeHalt([], false);
      return;
    }
    /*
     * 让出：上一批工具里把活派给了孩子。**在模型边界收工**，不再开新
     * 一轮——父亲一边等一边空转正是要避免的事。账上是 `completed`，
     * 事件上标着让给了谁；叫醒归装配根，孩子一到终态就起续跑。
     */
    const yielded = input.guards.control.takeYield();
    if (yielded.length > 0) {
      done({ type: "completed", yielded });
      return;
    }
    let pending: ToolCall[] = [];
    earlyStarts.clear();
    /** 这一轮被人打断了。**当轮作废，循环继续。** */
    let interrupted = false;
    let turnText = "";
    let failure: Extract<ModelEvent, { type: "failed" }> | undefined;
    /** 这一轮对方报的停止原因。截断续写靠它判。 */
    let lastStop: StopReason | undefined;
    /**
     * 对方报的用量。**报了就用报的**——估的那份是在没得选时才用的，
     * 而两者在账上分得开（`source`）。
     */
    let reportedUsage: UsageReceipt | undefined;
    /** 同一份调用参数：提前开跑和流后补跑都走它——两条路一份判据。 */
    const invokeCall = (call: ToolCall, now: ClockReading): Promise<ToolObservation> =>
      input.work.invoker.invoke({
        request: { name: call.name, args: call.input, callId: call.id },
        run: input.work.runTool,
        // 派出前再确认这一轮的模式限制没变。
        recheck: () => !input.guards.control.shouldStop() && !input.run.isCancelled(),
        recheckInput: () => !input.guards.control.shouldStop() && !input.run.isCancelled(),
        now,
        ...(input.run.signal === undefined ? {} : { signal: input.run.signal }),
        /*
         * 落到等人上就发一条事件然后**停住**。
         *
         * 不发的话，「有一笔在等人」这件事在界面上无从表达；不停的话，
         * 模型会收到一句「你的工具挂了」并接着干——那是把询问读成了拒绝。
         */
        onAwaiting: (effect) => {
          if (effect.pending === undefined) {
            return;
          }
          input.run.emit({
            type: "awaiting-approval",
            effectRef: effect.ref,
            pendingRef: effect.pending.ref,
            why: effect.pending.why,
            // 谁在要。**几个角色同时干活时，这一项才是人点头的依据。**
            ...(effect.pending.origin?.character === undefined
              ? {}
              : { character: effect.pending.origin.character }),
          });
        },
        onAwaitingInput: (question) => {
          input.run.emit({
            type: "awaiting-input",
            pendingRef: question.pendingRef,
            kind: question.kind,
            why: question.why,
            ...(question.origin === undefined ? {} : { origin: question.origin }),
          });
        },
      });
    /**
     * 流里刚拼完整的一条调用，能不能现在就开跑。
     *
     * 三条判据：**只对不改世界的那一档**（`safe-read`）；**只对这一批的
     * 前缀**——前面有一条没提前，后面的也不提前，顺序是合同的一部分，
     * 一条读可能依赖前面那条写；名单、预算、取消和原路同一份判据，核不过
     * 就不提前，留给原路照常报错。结果先攥着，流结束后按原顺序消费——
     * 外面看到的顺序一个字不变，变的只有等待时间。
     */
    const startEarly = (call: ToolCall): void => {
      if (input.work.invoker.registrationOf?.(call.name)?.effectKind !== "safe-read") return;
      if (pending.some((one) => one.id !== call.id && !earlyStarts.has(one.id))) return;
      if (!isToolAllowed(input.recipe.frozen, call.name)) return;
      if (runCancelled() || input.guards.control.shouldInterrupt()) return;
      try {
        budget.toolCallStarted();
      } catch {
        return;
      }
      const started = input.run.now().then((now) => invokeCall(call, now));
      // 失败留到流后按原路处理；这里只是不让它变成没人接的拒绝。
      started.catch(() => undefined);
      earlyStarts.set(call.id, started);
    };
    const parserEmit = (event: ModelEvent): void => {
      if (event.type === "completed") {
        lastStop = event.stopReason;
      }
      if (event.type === "usage") {
        reportedUsage = mergeUsageSnapshot(reportedUsage, event.receipt);
      }
      /*
       * 解析器自己发的终态**也要写回控制面**。
       *
       * 它是另一条出口：流坏了、对方拒答、内容被过滤，这几种都由
       * 解析器直接发 `failed`，不经过循环里那几处 `done`。漏了这一条，
       * 恰恰是最该看见「失败了」的几种情况下界面还显示「在跑」。
       */
      if (event.type === "cancelled") {
        if (needsReconcile()) {
          return;
        }
        if (runCancelled()) {
          input.guards.control.settle(
            input.guards.control.state === "stopped" ? "stopped" : "cancelled",
          );
        }
        return;
      }
      if (event.type === "failed") {
        if (needsReconcile()) {
          return;
        }
        // 先结清当前调用，再将失败同步给控制面和 Run 事件账。
        failure = event;
        return;
      }
      if (event.type === "tool-call") {
        pending.push(event.call);
        // **先入账再调用。**
        input.run.emit(event);
        startEarly(event.call);
        return;
      }
      if (event.type === "text-delta") {
        turnText += event.text;
        input.run.emit(event);
        return;
      }
      /*
       * 推理和未知帧**照原样转发出去，但不进 `turnText`**。
       *
       * 两件事各有理由：
       *   · 不转发的话，Agent 这条路上它们就消失了——单次调用看得见、
       *     循环里看不见，同一条协议在两条路上说的话就不一样了。
       *   · 不进 `turnText` 是因为 `turnText` 会作为「这一轮说了什么」
       *     回到下一轮的历史里。**推理进了历史，换一个协议续跑时就会
       *     被当成对方的原生推理送回去**——那是拿 A 模型的思考冒充 B
       *     模型的。未知帧同理：没读懂的东西不该变成模型说过的话。
       */
      if (
        event.type === "model-reported" ||
        event.type === "reasoning-delta" ||
        event.type === "unknown" ||
        // 用量也照原样转发：**不转发的话「这次花了多少」在 Agent
        // 这条路上就看不见**，而单次调用那边看得见——同一条协议在
        // 两条路上说的话就不一样了。
        event.type === "usage"
      ) {
        input.run.emit(event);
        return;
      }
    };
    // 准备阶段也在保护里。循环里抛出来没人接的话，Run 会停在半路——
    // 既没结束也没失败，和单次调用那边是同一个坑。
    let bound: BoundAttachments;
    try {
      // 附件走和单次调用**同一道门**。循环里另开一条路就等于给自己留了
      // 个绕过核对的暗门——第一轮过了不代表后面每一轮都过，中途被撤或
      // 过期要立刻生效。
      bound = input.work.bindAttachments(
        input.recipe.start.attachments ?? [],
        (await input.run.now()).wallTimeMs,
      );
      // 预算先问。**上限已到就一轮也不发。** 循环里每一轮都要问——
      // 第一轮还在预算里不代表第十轮还在。
      //
      // 两本账各问一次：Runtime 那本管「这台机器一共花了多少」，
      // 这一跑这本管「这一跑花了多少」。少问一本，另一本就形同虚设。
      /*
       * 熔断在**发出之前**判。停在这里，出网次数为零——判在发完之后
       * 等于「先烧一次再说」。
       */
      const hit = breaker.tripped();
      if (hit !== undefined) {
        // **既不是完成也不是失败。** 会话留着，人给新指示之后接着跑。
        input.guards.control.settle("stopped");
        input.run.emit({ type: "circuit-tripped", reason: hit.reason, count: hit.count, why: hit.why });
        return;
      }
      /*
       * **超预算就先压一次再发。**
       *
       * 判据是估出来的 token 数：报的那个数要等对方回话才有，而压缩
       * 要在发出之前做完。
       */
      const aboveTokens = input.guards.compactAboveTokens;
      if (
        aboveTokens !== undefined &&
        visibleTokens() >= Math.min(windowTokens, compactedContextTokens + aboveTokens)
      ) {
        const compacted = await compactOnce();
        if (compacted.status === "cancelled") {
          concludeHalt(pending, false);
          return;
        }
        if (compacted.status === "failed") {
          if (stopIfHalted(pending, false)) {
            return;
          }
          // 压是为了省窗口，不是窗口已经放不下：放得下、调用方又允许，就用原来的接着跑。
          let fits = false;
          if (input.guards.continueWhenCompactionFails === true) {
            try {
              assertWindowFits({ prefix: prefix(), history, windowTokens, tools: input.recipe.toolSpecs() });
              fits = true;
            } catch { /* 放不下：照旧失败 */ }
          }
          if (!fits) {
            done({ type: "failed", error: compacted.error });
            return;
          }
          compactedContextTokens = visibleTokens();
        }
      }
      // 压缩是异步的：摘要在飞时请求的暂停/取消/转向，在发出之前生效。
      if (!(await applyModelBoundary())) {
        concludeHalt(pending, false);
        return;
      }
      assertWindowFits({
        prefix: prefix(),
        history,
        windowTokens,
        tools: input.recipe.toolSpecs(),
      });
      input.run.usage.assertCanDispatch();
      budget.turnStarted();
      budget.assertCanDispatch(await input.run.now());
    } catch (error) {
      done({ type: "failed", error: errorFromUnknown(error) });
      return;
    }
    /*
     * 主目标排头，备选跟在后面。**没配备选就只有一个目标**，这条链
     * 一次也不会往下走——「默认关」就是这么落的。
     */
    const targets: readonly ModelTarget[] = [
      currentTarget,
      ...(input.recipe.start.fallback ?? []),
    ];
    const callTimeoutMs = input.recipe.start.timeoutMs ?? 60_000;
    let wired: WireRequest | undefined;
    let usedTarget: ModelTarget | undefined;
    targets: for (let index = 0; index < targets.length; index += 1) {
      const target = targets[index] as ModelTarget;
      /*
       * **每换一个目标就重新走一遍准备**：换协议要换 adapter，换模型
       * 要换请求体。沿用上一个目标的请求体就是拿 A 的线发给 B。
       */
      let adapter: ProtocolAdapter;
      try {
        // 备选是另一笔调用；前一个目标已记账时，仍须在派出前服从预算。
        input.run.usage.assertCanDispatch();
        budget.assertCanDispatch(await input.run.now());
        adapter = input.wire.selectAdapter(target.protocol);
        /*
         * 前缀指纹要把**目标身份**也算进去。
         *
         * 备选链让「一轮里换模型」成为可能，而对方那边的缓存前缀是
         * 一家一份的。只按内容算指纹的话，切到一个从没见过这段前缀
         * 的 Provider 时指纹完全相同，于是我们照样带上缓存字段——
         * `required` 档该失败而不失败，`best-effort` 档则是照价收费
         * 而调用方以为省了。
         */
        const sending = [
          target.protocol,
          target.endpoint,
          target.model,
          input.recipe.prompt().fingerprint,
          history.length,
        ].join("|");
        const cache = decidePromptCache({
          state: { mode: input.recipe.start.promptCache ?? "off", fingerprint: lastSent },
          fingerprint: sending,
          providerSupports: adapter.supportsPromptCache,
        });
        // 旋钮不支持或体积超限也在这一步失败——**出网次数为零**。
        wired = prepareWire(
          adapter,
          {
            model: target.model,
            messages: input.recipe.prompt().messages,
            params: input.recipe.start.params ?? {},
            tools: input.recipe.toolSpecs(),
            transcript: wire({
              protocol: target.protocol,
              endpoint: target.endpoint,
              model: target.model,
            }),
            attachments: bound.wire,
            cache: { useCache: cache.useCache },
          },
          parserEmit,
        );
        /*
         * 记在**准备成功之后**：同一个目标重发时算出同一个指纹，所以
         * 重试不会被判成「前缀变了」；换了目标或下一轮，指纹就不同了。
         */
        lastSent = sending;
      } catch (error) {
        done({ type: "failed", error: errorFromUnknown(error) });
        return;
      }
      const ready = wired;
      const callStartedMs = (await input.run.now()).monotonicMs;
      for (let attempt = 1; ; attempt += 1) {
        let handle: ModelNetworkHandle | undefined;
        /** 这一次收到过多少字节。**收到过就不许重发也不许换目标**。 */
        let frameBytes = 0;
        generationInterrupted = false;
        let outcome: "completed" | "cancelled" | undefined;
        reportedUsage = undefined;
        let recorded = false;
        const recordUsage = async (): Promise<void> => {
          if (handle === undefined || recorded) return;
          const receipt = reportedUsage ?? {
            ...unknownUsage(),
            input: estimateTokens(ready.body.byteLength),
            output: estimateTokens(frameBytes),
          };
          input.run.usage.record(receipt, (await input.run.now()).wallTimeMs);
          recorded = true;
          budget.record(receipt);
          input.run.emit({ type: "usage-recorded", callId: handle.id, receipt });
        };
        try {
          handle = await input.wire.host.prepareModelNetwork({
            channel: "model",
            endpoint: target.endpoint,
            credentialRef: target.credentialRef ?? input.recipe.start.credentialRef,
            body: ready.body,
            attachments: bound.substitutions,
            timeoutMs: callTimeoutMs,
            authScheme: ready.authScheme,
            extraHeaders: ready.extraHeaders,
          });
          liveHandle = handle;
          input.run.setHandleId(handle.id);
          abortLiveGeneration();
          if (stopIfHalted(pending, false)) {
            await input.wire.host.cancelModelNetwork(handle);
            return;
          }
          if (!generationInterrupted) {
            outcome = await input.wire.host.executeModelNetwork({
              handle,
              onFrame: (chunk) => {
                frameBytes += chunk.length;
                ready.parser.push(chunk);
                abortLiveGeneration();
              },
            });
            ready.parser.finish(outcome);
            if (outcome === "completed" || frameBytes > 0 || (await input.wire.host.inspectModelNetwork(handle)).dispatched) {
              await recordUsage();
            }
          } else {
            await input.wire.host.cancelModelNetwork(handle);
          }
          if (stopIfHalted(pending, false)) {
            return;
          }
          if (generationInterrupted) {
            interrupted = true;
            break targets;
          }
          if (outcome === "cancelled") {
            concludeHalt(pending, false);
            return;
          }
          usedTarget = target;
          break targets;
        } catch (error) {
          const signal = await readRetrySignal(input.wire.host, handle, frameBytes);
          if (frameBytes > 0 || (signal?.dispatched && (runCancelled() || generationInterrupted || needsReconcile()))) {
            await recordUsage();
          }
          if (stopIfHalted(pending, false)) {
            return;
          }
          if (generationInterrupted) {
            interrupted = true;
            break targets;
          }
          const waitMs =
            signal === undefined
              ? undefined
              : planWait({
                  attempt,
                  policy: input.wire.retry,
                  random: input.wire.random,
                  signal,
                  remainingMs: callTimeoutMs - ((await input.run.now()).monotonicMs - callStartedMs),
                });
          if (waitMs !== undefined) {
            await sleepUnlessCancelled(waitMs, runCancelled);
            if (stopIfHalted(pending, false)) {
              return;
            }
            continue;
          }
          const next = targets[index + 1];
          /*
           * 这个目标不再试了。还有备选、而且这一次**还动得**（见
           * `readRetrySignal`），就换下一个——换目标是**新的一次调用**：
           * 新请求体、新回执、新用量条目，不是这一次的续跑。
           *
           * App 拒绝派出的不换：拒的是这一跑的授权，不是这个目标，换了也一样被拒。
           */
          if (next !== undefined && signal !== undefined && canSendAgain(signal) && errorFromUnknown(error).code !== "EFFECT_NOT_AUTHORIZED") {
            if (signal.dispatched) await recordUsage();
            input.run.emit({
              type: "fallback",
              from: target.model,
              to: next.model,
              why: errorFromUnknown(error).safeMessage,
            });
            continue targets;
          }
          /*
           * **对方明确报窗口溢出：压一次，从同一个触发点续。**
           *
           * 「每种溢出只试一轮」不用另设开关：压一次之后历史就是
           * 「一份摘要 + 最近几条」，正好是 `compactOnce` 判为「没有
           * 旧段可压」的形状。所以同一个触发点上压第二次必然返回
           * `false`，循环自己就停了。
           *
           * 另设一个「这一跑压过了」的开关反而是错的：它会把后面几轮
           * 攒出新历史之后那次**该压的**压缩也一并挡掉。
           */
          if (compactionsForOverflow < MAX_OVERFLOW_COMPACTIONS && isContextOverflow(errorFromUnknown(error))) {
            compactionsForOverflow += 1;
            const compacted = await compactOnce();
            if (compacted.status === "compacted") {
              if (!(await applyModelBoundary())) {
                concludeHalt(pending, false);
                return;
              }
              // 不扣轮次：这一轮什么也没产出。
              turn -= 1;
              budget.turnResampled();
              continue turns;
            }
            if (compacted.status === "cancelled") {
              concludeHalt(pending, false);
              return;
            }
            if (compacted.status === "failed") {
              if (stopIfHalted(pending, false)) {
                return;
              }
              done({ type: "failed", error: compacted.error });
              return;
            }
          }
          if (signal?.dispatched) await recordUsage();
          ready.parser.fail(mapNetworkError(error));
          break targets;
        } finally {
          liveHandle = undefined;
          input.run.setHandleId(undefined);
        }
      }
    }
    if (failure !== undefined) {
      if (stopIfHalted(pending, false)) return;
      if (failure.error.code === "MODEL_TOOL_NOT_DECLARED") {
        /*
         * Model 整批拒绝了：改世界的一笔都没进工具链。名字合法、排在前面
         * 的那几条已经在账上，给它们补占位（提前开跑过的读说清结果丢了），
         * 不进历史——这一轮作废。
         */
        emitUnexecuted(pending, "rejected", false);
      }
      // 只纠正一次，正常扣轮次与用量。
      if (failure.error.code === "MODEL_TOOL_NOT_DECLARED" &&
          !toolNameRepaired && turn + 1 < input.recipe.frozen.maxTurns) {
        toolNameRepaired = true;
        history.push(runtimePromptRecord(
          "The previous model response requested a tool not declared for that request. Nothing in that batch changed anything: world-changing tools did not run, and any read-only tool that had started was discarded. Only the tools declared in this request are available; names seen in history or prompts are not.",
          "runtime:tool-not-declared",
        ));
        input.run.emit({ type: "model-response-repair", reason: "tool-not-declared" });
        continue;
      }
      done(failure);
      return;
    }
    if (stopIfHalted(pending, false)) {
      return;
    }
    if (interrupted) {
      // 打断：当轮说了半句的话**不进历史**，半截原生块也不回放。
      // 已发出的工具调用必须有未执行占位，这一跑接着走。
      emitUnexecuted(pending, "interrupted", false);
      input.guards.control.clearInterrupt();
      generationInterrupted = false;
      turn -= 1;
      continue;
    }
    breaker.noteText(turnText);
    if (pending.length < 1 && turnText.length > 0) {
      /*
       * **明文工具调用先提升，再当成回答。**
       *
       * 模型把调用写成一段 XML 或一段 JSON 正文是常事。直接当完成的话，
       * 一次本来能干的活变成一句谁也用不上的话，而模型下一轮多半还
       * 这么写——没有任何地方告诉过它写错了。
       */
      let liftedAt = 0;
      const lifted = liftToolCalls(turnText, allowedToolNames(), () => `lift-${turn}-${(liftedAt += 1)}`);
      if (lifted.length > 0) {
        pending = [...lifted];
      }
    }
    if (pending.length > 0) {
      // 续写走到了工具调用：前面几段已在历史里，下一段回答重新计。
      continuedText = "";
      continuations = 0;
    }
    if (pending.length < 1) {
      const truncated = lastStop === "max-tokens";
      if (truncated && turnText.trim().length > 0) {
        /*
         * 被上限截在半句，但写出了新正文：**接着写**。
         *
         * 截下来的那段先进历史，再说「从断的地方接着」——不放进去的话模型根本不知道断在哪，
         * 只能从头再写一遍，而那一遍多半又被截在同一个地方。续写不扣轮次（两边都退），
         * 界面上几段正文本来就连成一条回答。
         */
        if (continuations >= MAX_CONTINUATIONS) {
          done({
            type: "failed",
            error: createPrologueError(
              "MODEL_OUTPUT_TRUNCATED",
              `The answer was still cut off at the output limit after ${MAX_CONTINUATIONS} continuations.`,
            ),
          });
          return;
        }
        continuations += 1;
        turn -= 1;
        budget.turnResampled();
        continuedText += turnText;
        history.push({ kind: "text", role: "assistant", text: turnText, source: "assistant" });
        history.push(
          runtimePromptRecord(
            "Your last message was cut off at the output limit. Continue from exactly where it stopped; do not repeat what you already wrote.",
            "runtime:truncated",
          ),
        );
        input.run.emit({ type: "model-response-repair", reason: "output-truncated" });
        continue;
      }
      /*
       * 这一轮没往前走：一个字没说——没开口，或者还没写正文就撞上了上限（思考把上限用完了）。
       *
       * **重采样，而且不扣轮次**——这一轮什么也没产出，扣它等于让
       * 一次网络抖动吃掉用户的预算。重试本身有上界，否则「不扣轮次」
       * 就成了一个不会停的循环。
       */
      const stalled = turnText.trim().length < 1 ? (truncated ? "truncated" : "empty") : undefined;
      if (stalled !== undefined && resamples < MAX_RESAMPLES) {
        resamples += 1;
        // **两边都退。** 只退循环那个计数的话，重采样照样吃掉轮次预算，
        // 只是吃得更隐蔽。
        turn -= 1;
        budget.turnResampled();
        history.push(
          runtimePromptRecord(
            stalled === "truncated"
              ? "Your last message reached the output limit before any answer text was written. Keep your reasoning shorter and write the answer."
              : "That turn produced nothing. Either call a tool to make progress, or answer the question.",
            stalled === "truncated" ? "runtime:truncated" : "runtime:empty",
          ),
        );
        continue;
      }
      if (stalled === "truncated") {
        // 重采样用完仍然一个字没写出来：**失败，不是完成**。空回答当完成，人会以为拿到了答案。
        done({
          type: "failed",
          error: createPrologueError(
            "MODEL_OUTPUT_TRUNCATED",
            "The output limit was reached before any answer text was written.",
          ),
        });
        return;
      }
      // 护栏和记忆看的是整段回答；历史里前几段已经放过，只补最后这段。
      const answerText = continuedText + turnText;
      if (input.guards.guardrails.length > 0) {
        /*
         * **输出护栏在终态前跑。**
         *
         * 绊线则这次终态是「绊停」，不是「完成」——产出跑成了但不许
         * 放行。发完 `completed` 再核就没意义了：那段文本已经出去了。
         */
        const verdict = await runGuardrails({
          rails: input.guards.guardrails,
          stage: "output",
          text: answerText,
          onError: input.guards.guardrailOnError,
          isCancelled: input.run.isCancelled,
        });
        if (trip("output", verdict)) {
          return;
        }
      }
      /*
       * **目标还活着就不许自然收工。**
       *
       * 放在输出护栏之后、`completed` 之前：护栏管的是「这段话能不能
       * 放出去」，目标管的是「这一趟能不能结束」。护栏绊了就已经是
       * 终态，轮不到这里。
       *
       * 和熔断的分工：熔断管「出错太多要停」，这一册管「没做完不许
       * 停」。**熔断优先**——它在回合开头就返回了，根本走不到这儿，
       * 而一个原地打转的循环不该因为目标没达成就继续转。
       */
      const verdict = await input.guards.objective?.check();
      if (verdict !== undefined && verdict.giveUp) {
        /*
         * 卡死到上限：**停下来说明卡在哪，不假装完成**。
         *
         * 发 `completed` 是最坏的一种收场——人会以为目标达成了，而
         * 实际上它一轮都没往前走过。
         */
        done({
          type: "failed",
          error: createPrologueError(
            "SESSION_OBJECTIVE_STALLED",
            `This objective stopped making progress and is still missing: ${verdict.missing.join("; ")}`,
          ),
        });
        return;
      }
      if (verdict !== undefined && !verdict.mayFinish) {
        // 把还差什么塞回去，接着跑。**说的是形状不是正文**——
        // 「还缺一份 npm test 的回执」，不是替它写一段测试结果。
        history.push(
          runtimePromptRecord(
            `Not done yet. The objective still needs: ${verdict.missing.join("; ")}. Keep working; do not claim completion without a real receipt.`,
            "runtime:objective",
          ),
        );
        continue;
      }
      /*
       * **收工钩子。** 放在目标判断之后：目标管「证据够不够」，钩子管
       * App 自己的收工条件。挡住就把这段回答留在历史里（模型要看得见
       * 自己刚说了什么），再放入钩子的理由，接着跑；这一轮不扣轮次预算
       * 以外的东西，也不提记忆候选——还没收工。
       */
      if (input.guards.fireStop !== undefined && stopHolds < MAX_STOP_HOLDS) {
        const held = await input.guards.fireStop({ text: answerText });
        if (held.blocked) {
          stopHolds += 1;
          history.push({ kind: "text", role: "assistant", text: turnText, source: "assistant" });
          history.push(runtimePromptRecord(
            held.why ?? "Not done yet. If the task needs actions, call the tools now; if it is finished or blocked, say so plainly.",
            "runtime:stop-hook",
          ));
          input.run.emit({ type: "model-response-repair", reason: "stop-held" });
          continue;
        }
      }
      /*
       * **收工那一刻提一次候选。**
       *
       * 放在这里而不是每一轮：中间那些轮次多半是工具往返，从里面提
       * 出来的东西是过程不是结论。而且这一步**只提候选**——它不写库，
       * 人不点头就什么都没发生。
       */
      try {
        // 空话不成候选，那一条在提炼那一侧判——**这里不重复一遍**。
        input.work.extractMemory?.({ text: answerText });
      } catch {
        // **提炼失败不影响这一次的收场。** 它是附加物，不是主体。
      }
      // Persist/publish the response before deciding that the person has no
      // further input. Receipt writes may still be in flight at this point.
      await input.run.flushProgress?.();
      await input.guards.control.waitForSteers();
      if (stopIfHalted([], false)) return;
      if (input.guards.control.queuedSteers > 0) {
        history.push({ kind: "text", role: "assistant", text: turnText, source: "assistant" });
        continue;
      }
      // No await between the queue check and terminal control transition.
      done({ type: "completed" });
      return;
    }
    const nativeBlocks = wired?.parser.nativeContent?.();
    history.push(
      assistantToolsRecord(
        turnText,
        pending,
        nativeBlocks !== undefined && nativeBlocks.length > 0 && usedTarget !== undefined
          ? {
              blocks: nativeBlocks,
              target: {
                protocol: usedTarget.protocol,
                endpoint: usedTarget.endpoint,
                model: usedTarget.model,
              },
            }
          : undefined,
      ),
    );
    for (const [index, call] of pending.entries()) {
      await input.run.flushProgress?.();
      if (stopIfHalted(pending.slice(index), true)) {
        return;
      }
      let text: string;
      let errorCode: string | undefined;
      /** 整份被卸到哪。没卸就是 `undefined`。 */
      let offloaded: import("../../kernel/core/index.js").ExactRef<"resource"> | undefined;
      try {
        const early = earlyStarts.get(call.id);
        if (early === undefined) {
          // 开始输入给了名单就只有名单里的能调。**名单之外调用为零**——
          // 在这里就拦住，连 invoker 都不进。
          if (!isToolAllowed(input.recipe.frozen, call.name)) {
            throw createPrologueError(
              "AGENT_TOOL_NOT_ALLOWED",
              `"${call.name}" is not in this run's tool list.`,
            );
          }
          /*
           * 工具次数也走预算，**在派出去之前**。
           *
           * 轮次拦不住它：一轮里可以并排发十几个工具调用，而那十几次
           * 都是真副作用。
           */
          budget.toolCallStarted();
        }
        // 提前开跑过的取现成结果；没跑过的现在跑。名单和预算提前那一步已经核过。
        const observed = await (early ?? invokeCall(call, await input.run.now()));
        text = observed.text;
        // 整份太大时被卸到资源里。**引用单独带出去**，让事件账能直接
        // 跳过去——从正文里刮一个 id 出来不算「查得到」。
        offloaded = observed.resourceRef;
      } catch (error) {
        const mapped = errorFromUnknown(error);
        errorCode = mapped.code;
        if (mapped.code === "EFFECT_RECONCILE_REQUIRED") {
          const held = `${mapped.code}: ${mapped.safeMessage}`;
          input.run.emit({ type: "tool-result", callId: call.id, name: call.name, text: held, outcome: "failed", errorCode: mapped.code });
          history.push(toolResultRecord({ callId: call.id, name: call.name, text: held }));
          input.guards.control.markReconcileRequired();
          emitUnexecuted(pending.slice(index + 1), "reconcile", true);
          done({ type: "failed", error: mapped });
          return;
        }
        if (runCancelled() || mapped.code === "CANCELLED") {
          if (stopIfHalted(pending.slice(index + 1), true)) {
            return;
          }
        }
        text = `${mapped.code}: ${mapped.safeMessage}`;
      }
      // 工具跑成没跑成，喂给熔断。**成功一次就清零**——一次跑到一半
      // 修好了的会话不该在几轮之后莫名其妙地熔断。
      breaker.noteToolCall({
        name: call.name,
        args: JSON.stringify(call.input),
        ok: errorCode === undefined,
      });
      // 工具结果是外面来的字。它在线路上是 `tool-result` 帧，提不了权
      // ——但**人该看得见**它想干什么，所以报上去，不拦。
      const screened = screenInbound(text);
      if (screened.verdict === "hold") {
        input.run.emit({
          type: "inbound-flagged",
          kind: call.name,
          origin: call.id,
          rules: screened.reasons.map((reason) => reason.rule),
        });
      }
      /*
       * **触发点固定**：工具执行完之后、把观察交回模型之前。
       *
       * 提醒只进给模型的那一份，**不进事件账正文**——账上记的是它引用
       * 的那些真实事件，重启之后由那些事件重新算得出来。发事件用的还是
       * 工具自己那份 `text`。
       */
      input.run.emit({
        type: "tool-result",
        callId: call.id,
        name: call.name,
        text,
        outcome: errorCode === undefined ? "returned" : "failed",
        ...(errorCode === undefined ? {} : { errorCode }),
        ...(offloaded === undefined ? {} : { resourceRef: offloaded }),
      });
      const shown =
        input.work.reminders === undefined ? text : withReminders(text, input.work.reminders);
      // **下一轮的模型前缀里只留有界的那一截。** 整份在资源里，事件账
      // 指得过去；把它整份灌回去，两三次工具调用就能把窗口吃光。
      history.push(toolResultRecord({ callId: call.id, name: call.name, text: shown }));
      if (stopIfHalted(pending.slice(index + 1), true)) {
        return;
      }
    }
    /*
     * 这一轮真的改了哪些文件：从回执算出来，不靠模型口头汇报。
     * 只读的一轮什么都没记，就不发。
     */
    const changedThisTurn = input.guards.turnChanges?.();
    if (changedThisTurn !== undefined && changedThisTurn.length > 0) {
      input.run.emit({ type: "turn-changes", turn, changes: changedThisTurn });
    }
  }
  input.run.emit({
    type: "failed",
    error: createPrologueError("TOOL_FAILED", "The agent stopped after too many tool turns."),
  });
  } finally {
    stopInterruptWatch();
    liveHandle = undefined;
  }
}


function mapNetworkError(error: unknown): import("../../kernel/core/index.js").PrologueError {
  const mapped = errorFromUnknown(error);
  if (
    mapped.code === "CANCELLED" ||
    mapped.code === "MODEL_HTTP_ERROR" ||
    mapped.code === "MODEL_NETWORK_FAILED" ||
    // App 在派出前拒绝：什么都没发出去，不是网络问题。
    mapped.code === "EFFECT_NOT_AUTHORIZED"
  ) {
    return mapped;
  }
  return createPrologueError("MODEL_NETWORK_FAILED", mapped.safeMessage);
}


/** 退避中每隔这么久回头看一眼有没有被取消。 */
const CANCEL_POLL_MS = 20;

/**
 * 退避地等。**取消了就立刻醒**——对方给的 `Retry-After` 可能是五分钟，
 * 人按了停止还要再等五分钟才看到「已取消」，那和没取消没区别。
 */
async function sleepUnlessCancelled(waitMs: number, isCancelled: () => boolean): Promise<void> {
  /*
   * **不读钟，按定时器自己数。**
   *
   * 读钟会把这段等待绑在 Runtime 那口钟上，而那口钟在测试里是虚拟的、
   * 不会自己往前走——真等下去就是死循环。定时器本身就是计时器。
   */
  let left = waitMs;
  while (left > 0 && !isCancelled()) {
    const slice = Math.min(CANCEL_POLL_MS, left);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, slice).unref?.();
    });
    left -= slice;
  }
}

/**
 * 这次失败之后，还能不能再动它。**返回 `undefined` 就是不能**——
 * 不重发，也不换目标。
 *
 * 一道闸：收到过字节的不能动。已经吐出去的 delta 收不回来，再发一次
 * 会让新的正文接在残段后面，拼成一个看起来完整、其实是两段拼的回答。
 */
async function readRetrySignal(
  host: ModelNetworkPort,
  handle: ModelNetworkHandle | undefined,
  frameBytes: number,
): Promise<RetrySignal | undefined> {
  if (frameBytes > 0) {
    return undefined;
  }
  if (handle === undefined) {
    /*
     * 准备阶段就挂了——**确定一个字节都没上线**。
     *
     * 这恰恰是该换备选的形状：主目标的地址被拒了、凭证不在了，换一个
     * 目标就好了。`retryable` 是「对方说的」，这里对方一个字都没说过，
     * 所以留 `false`；能不能动全靠 `dispatched: false`。
     */
    return { dispatched: false, retryable: false, retryAfterMs: undefined };
  }
  const inspected = await host.inspectModelNetwork(handle).catch(() => undefined);
  if (inspected === undefined) {
    return undefined;
  }
  return {
    dispatched: inspected.dispatched,
    retryable: inspected.retryable,
    retryAfterMs: inspected.retryAfterMs,
  };
}

/**
 * 同一个目标要不要再发一次，等多久。返回 `undefined` 就是不发了。
 *
 * 预算不在这里问——每一轮开头已经问过一次，而失败的那次不记账，
 * 同一轮的两次尝试之间预算不会变。在这儿再问一遍是句永远为真的话。
 */
function planWait(input: {
  readonly attempt: number;
  readonly policy: RetryPolicy;
  readonly random: RandomSource;
  readonly signal: RetrySignal;
  readonly remainingMs: number;
}): number | undefined {
  const decision = decideRetry({
    attempt: input.attempt,
    policy: input.policy,
    signal: input.signal,
    random: input.random,
    remainingMs: input.remainingMs,
  });
  return decision.kind === "retry" ? decision.waitMs : undefined;
}
