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
import { screenInbound, withReminders, type ReminderSources } from "../../context/core/index.js";
import type { BoundAttachments } from "../../resource/core/index.js";
import type { ToolInvoker, ToolRunner } from "../../tool/core/index.js";
import { createCircuitBreaker, type BreakerLimits } from "./circuit-breaker.js";
import {
  createConservativeCounter,
  isContextOverflow,
  shouldCompact,
  type ContextCompactor,
} from "../../context/core/index.js";

/**
 * 压缩之后留几条最近的原文。
 *
 * 太少的话正在做的那件事会被收进摘要，模型下一轮不知道自己刚才在干
 * 什么；太多的话压了等于没压。
 */
const KEEP_RECENT_MESSAGES = 6;
import { createRunBudget } from "./budget.js";
import { liftToolCalls } from "./repair.js";
import { isToolAllowed, type FrozenStart } from "./start-input.js";
import type { AgentControl } from "./control.js";

const SYSTEM =
  "You inspect a local project with list, search, and read. Use those tools before answering questions about files. Stay inside the project.";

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
     * 这一轮上下文包的指纹。压缩换了包它就变。
     *
     * **不能拿 transcript 的条数当指纹**：压缩之后条数可能一样，内容
     * 已经换了一份；而对方那边的缓存前缀是按内容算的。
     */
    readonly contextFingerprint: string;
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
    readonly objective?: {
      check(): Promise<{
        readonly mayFinish: boolean;
        readonly missing: readonly string[];
        readonly giveUp: boolean;
      }>;
    };
  };
  /** 结果往哪儿走：发事件、问取消、记句柄、读钟、记账。 */
  readonly run: {
    readonly emit: (event: ModelEvent) => void;
    readonly isCancelled: () => boolean;
    readonly setHandleId: (id: string | undefined) => void;
    readonly now: () => Promise<ClockReading>;
    /** 跨次预算。**每一轮都要问**，不是开始时问一次。 */
    readonly usage: UsageLedger;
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
      text: input.recipe.start.messages.map((one) => one.text).join("\n"),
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
  let resamples = 0;
  const MAX_RESAMPLES = 2;
  /**
   * 因为溢出压过几次。
   *
   * 压一次之后前缀就是「系统那条 + 摘要 + 最近几条」，正好是
   * `compactOnce` 判为「没有旧段可压」的形状，所以同一个触发点上第二
   * 次必然返回 `false`——循环本来就停得下来。这个计数是**兜底**：
   * 哪天有人改了 `compactOnce` 让它在没缩短的情况下也返回 `true`，
   * 上面那句话就不成立了，而后果是一个不会停的循环。
   */
  let compactionsForOverflow = 0;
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
   * 空转熔断。**和预算分工**：预算管「花了多少」，它管「有没有在
   * 原地打转」——一次打转的跑可能远没花到上限，而它已经不值得继续了。
   */
  const breaker = createCircuitBreaker(input.guards.breakerLimits);

  /**
   * 把模型看见的旧段收成一份摘要。
   *
   * **事件账不删**：压的是下一次请求的前缀，不是历史。已经发出去的
   * 事件、已经落账的工具结果，一条都不动——那是审计。
   *
   * 返回是否真的压过。压不了（没装摘要器、没有可压的旧段）就是压不了。
   */
  const compactOnce = async (): Promise<boolean> => {
    const compactor = input.guards.compactor;
    if (compactor === undefined) {
      return false;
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
      return false;
    }
    /*
     * **头和尾都留着。**
     *
     * 头是系统消息：它说的是这一轮的档位和工具名单，压掉它模型就会
     * 在不知道自己少了什么的情况下继续干活。尾是最近几轮：正在做的
     * 那件事全在里面。
     */
    const keepTail = KEEP_RECENT_MESSAGES;
    if (transcript.length <= keepTail + 2) {
      // 没有可压的旧段。**压不了不是压过了。**
      return false;
    }
    const older = transcript.slice(1, transcript.length - keepTail);
    const summary = await compactor({
      older: older.map((one) => ({
        role: one.kind === "text" ? one.role : one.kind,
        text: one.kind === "text" ? one.text : one.kind === "tool-result" ? one.text : one.text,
      })),
    });
    /*
     * **原子切换**：新前缀一次拼好再换上。中间失败就还用旧的，
     * 「半新半旧」在结构上不可能出现。
     */
    const next: WireMessage[] = [
      transcript[0] as WireMessage,
      { kind: "text", role: "user", text: `[earlier conversation, summarised]\n${summary}` },
      ...transcript.slice(transcript.length - keepTail),
    ];
    transcript.length = 0;
    transcript.push(...next);
    input.run.emit({ type: "compacted", replaced: older.length });
    /*
     * 压完再叫一声。**这一次挡不住什么**——事已经做了；它是给要记账、
     * 要画界面的那些钩子用的。挡住只会让调用方以为没压过，而前缀已经
     * 换了，那才是真正对不上的状态。
     */
    await input.guards.fireCompaction?.("after");
    return true;
  };

  const transcript: WireMessage[] = [
    { kind: "text", role: "system", text: SYSTEM },
    ...input.recipe.start.messages.map((message) => ({
      kind: "text" as const,
      role: message.role,
      text: message.text,
    })),
  ];

  turns: for (let turn = 0; turn < input.recipe.frozen.maxTurns; turn += 1) {
    // 人按了暂停/停止就停在模型边界，不是掐在半路。
    if (input.guards.control.shouldHaltAtBoundary()) {
      done({ type: "cancelled" });
      return;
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
      transcript.push({ kind: "text", role: "user", text: steer });
      steered = true;
      steer = input.guards.control.takeSteer();
    }
    if (steered) {
      // 人给了新指示：三个计数一起清零。**会话留着，接着跑。**
      breaker.noteNewInstruction();
    }
    if (input.run.isCancelled()) {
      done({ type: "cancelled" });
      return;
    }
    let pending: ToolCall[] = [];
    /** 这一轮被人打断了。**当轮作废，循环继续。** */
    let interrupted = false;
    let turnText = "";
    let failed = false;
    /** 这一轮对方报的停止原因。截断续写靠它判。 */
    let lastStop: StopReason | undefined;
    /**
     * 对方报的用量。**报了就用报的**——估的那份是在没得选时才用的，
     * 而两者在账上分得开（`source`）。
     */
    let reportedUsage: UsageReceipt | undefined;
    const parserEmit = (event: ModelEvent): void => {
      if (event.type === "completed") {
        lastStop = event.stopReason;
      }
      if (event.type === "usage") {
        reportedUsage = event.receipt;
      }
      /*
       * 解析器自己发的终态**也要写回控制面**。
       *
       * 它是另一条出口：流坏了、对方拒答、内容被过滤，这几种都由
       * 解析器直接发 `failed`，不经过循环里那几处 `done`。漏了这一条，
       * 恰恰是最该看见「失败了」的几种情况下界面还显示「在跑」。
       */
      if (event.type === "failed" || event.type === "cancelled") {
        input.guards.control.settle(event.type);
      }
      if (event.type === "tool-call") {
        pending.push(event.call);
        input.run.emit(event);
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
      if (event.type === "failed") {
        failed = true;
        input.run.emit(event);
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
        shouldCompact({
          text: transcript.map((one) => (one.kind === "text" ? one.text : one.text)).join("\n"),
          counter: createConservativeCounter(),
          aboveTokens,
        })
      ) {
        await compactOnce();
      }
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
      {
        protocol: input.recipe.start.protocol,
        endpoint: input.recipe.start.endpoint,
        model: input.recipe.start.model,
        credentialRef: input.recipe.start.credentialRef,
      },
      ...(input.recipe.start.fallback ?? []),
    ];
    const callTimeoutMs = input.recipe.start.timeoutMs ?? 60_000;
    let wired: WireRequest | undefined;
    targets: for (let index = 0; index < targets.length; index += 1) {
      const target = targets[index] as ModelTarget;
      /*
       * **每换一个目标就重新走一遍准备**：换协议要换 adapter，换模型
       * 要换请求体。沿用上一个目标的请求体就是拿 A 的线发给 B。
       */
      let adapter: ProtocolAdapter;
      try {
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
          input.recipe.contextFingerprint,
          transcript.length,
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
            messages: input.recipe.start.messages,
            params: input.recipe.start.params ?? {},
            tools: input.recipe.toolSpecs(),
            transcript,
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
          input.run.setHandleId(handle.id);
          if (input.run.isCancelled()) {
            await input.wire.host.cancelModelNetwork(handle);
            done({ type: "cancelled" });
            return;
          }
          const outcome = await input.wire.host.executeModelNetwork({
            handle,
            onFrame: (chunk) => {
              frameBytes += chunk.length;
              ready.parser.push(chunk);
              // 人一眼看出跑偏了就打断——**当轮的话不要了，这一跑接着走**。
              // 和取消不一样：取消是这一跑结束。
              if (input.guards.control.shouldInterrupt()) {
                interrupted = true;
                void input.wire.host.cancelModelNetwork(handle as ModelNetworkHandle);
              }
            },
          });
          ready.parser.finish(outcome);
          /*
           * 每一轮记一笔。**对方报了就用报的**，没报才按字节估。
           *
           * 缓存读写在报的那一份里是**单独字段**，不摊进输入——摊进去
           * 「这次省了多少」就再也算不出来，而那正是开缓存的全部理由。
           */
          const receipt =
            reportedUsage ?? {
              ...unknownUsage(),
              input: estimateTokens(ready.body.byteLength),
              output: estimateTokens(frameBytes),
            };
          // 带上时间：明细查询按它排，「趋势」靠它成立。
          input.run.usage.record(receipt, (await input.run.now()).wallTimeMs);
          budget.record(receipt);
          if (outcome === "cancelled") {
            done({ type: "cancelled" });
            return;
          }
          break targets;
        } catch (error) {
          if (input.run.isCancelled()) {
            done({ type: "cancelled" });
            return;
          }
          const signal = await readRetrySignal(input.wire.host, handle, frameBytes);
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
            await sleepUnlessCancelled(waitMs, input.run.isCancelled);
            if (input.run.isCancelled()) {
              // 等待中被取消了。**等完不等于要发**。
              done({ type: "cancelled" });
              return;
            }
            continue;
          }
          const next = targets[index + 1];
          /*
           * 这个目标不再试了。还有备选、而且这一次**还动得**（见
           * `readRetrySignal`），就换下一个——换目标是**新的一次调用**：
           * 新请求体、新回执、新用量条目，不是这一次的续跑。
           */
          if (next !== undefined && signal !== undefined && canSendAgain(signal)) {
            if (signal.dispatched) {
              // 发出去了就记一笔：对方按收到的东西计费，这一笔是真花掉的。
              input.run.usage.record({
                ...unknownUsage(),
                input: estimateTokens(ready.body.byteLength),
                // 一个字节都没收到——**输出是 0，不是「不知道」**。
                output: { source: "estimated", tokens: 0 },
              });
            }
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
           * 「每种溢出只试一轮」不用另设开关：压一次之后前缀就是
           * 「系统那条 + 一份摘要 + 最近几条」，正好是 `compactOnce`
           * 判为「没有旧段可压」的形状。所以同一个触发点上压第二次
           * 必然返回 `false`，循环自己就停了。
           *
           * 另设一个「这一跑压过了」的开关反而是错的：它会把后面几轮
           * 攒出新历史之后那次**该压的**压缩也一并挡掉。
           */
          if (compactionsForOverflow < MAX_OVERFLOW_COMPACTIONS && isContextOverflow(errorFromUnknown(error))) {
            compactionsForOverflow += 1;
            if (await compactOnce()) {
              // 不扣轮次：这一轮什么也没产出。
              turn -= 1;
              budget.turnResampled();
              continue turns;
            }
          }
          ready.parser.fail(mapNetworkError(error));
          break targets;
        }
      }
    }
    input.run.setHandleId(undefined);
    if (failed) {
      return;
    }
    if (input.run.isCancelled()) {
      done({ type: "cancelled" });
      return;
    }
    breaker.noteText(turnText);
    if (interrupted) {
      // 打断：当轮说了半句的话**不进历史**——半句话回灌给模型，它会
      // 当成自己真的那么说过，然后接着那半句往下编。
      input.guards.control.clearInterrupt();
      turn -= 1;
      continue;
    }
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
    if (pending.length < 1) {
      /*
       * 这一轮没往前走：一个字没说，或者被上限截在半句。
       *
       * **重采样，而且不扣轮次**——这一轮什么也没产出，扣它等于让
       * 一次网络抖动吃掉用户的预算。重试本身有上界，否则「不扣轮次」
       * 就成了一个不会停的循环。
       */
      const stalled =
        turnText.trim().length < 1 ? "empty" : lastStop === "max-tokens" ? "truncated" : undefined;
      if (stalled !== undefined && resamples < MAX_RESAMPLES) {
        resamples += 1;
        // **两边都退。** 只退循环那个计数的话，重采样照样吃掉轮次预算，
        // 只是吃得更隐蔽。
        turn -= 1;
        budget.turnResampled();
        transcript.push({
          kind: "text",
          role: "user",
          text:
            stalled === "truncated"
              ? "Your last message was cut off at the output limit. Continue from exactly where it stopped; do not repeat what you already wrote."
              : "That turn produced nothing. Either call a tool to make progress, or answer the question.",
        });
        continue;
      }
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
          text: turnText,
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
        transcript.push({
          kind: "text",
          role: "user",
          text: `Not done yet. The objective still needs: ${verdict.missing.join("; ")}. Keep working; do not claim completion without a real receipt.`,
        });
        continue;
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
        input.work.extractMemory?.({ text: turnText });
      } catch {
        // **提炼失败不影响这一次的收场。** 它是附加物，不是主体。
      }
      done({ type: "completed" });
      return;
    }
    transcript.push({ kind: "assistant-tools", text: turnText, calls: pending });
    for (const [index, call] of pending.entries()) {
      if (input.run.isCancelled()) {
        /*
         * **给剩下那些一条标明打断的占位。**
         *
         * 不给的话，续跑会对着一个悬空的工具请求说话——模型那边留着
         * 「我调了 write」而历史里没有任何回应，它分不出「没做」和
         * 「做了没回话」。
         */
        for (const missed of pending.slice(index)) {
          const text =
            "TOOL_INTERRUPTED: this run was cancelled before the tool ran. Nothing ran.";
          input.run.emit({ type: "tool-result", callId: missed.id, name: missed.name, text });
          transcript.push({ kind: "tool-result", callId: missed.id, name: missed.name, text });
        }
        done({ type: "cancelled" });
        return;
      }
      let text: string;
      /** 整份被卸到哪。没卸就是 `undefined`。 */
      let offloaded: import("../../kernel/core/index.js").ExactRef<"resource"> | undefined;
      try {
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
        const observed = await input.work.invoker.invoke({
          request: { name: call.name, args: call.input },
          run: input.work.runTool,
          // 派出前再确认这一轮的模式限制没变。
          recheck: () => !input.guards.control.shouldHaltAtBoundary(),
          now: await input.run.now(),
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
            });
          },
        });
        text = observed.text;
        // 整份太大时被卸到资源里。**引用单独带出去**，让事件账能直接
        // 跳过去——从正文里刮一个 id 出来不算「查得到」。
        offloaded = observed.resourceRef;
      } catch (error) {
        const mapped = errorFromUnknown(error);
        text = `${mapped.code}: ${mapped.safeMessage}`;
      }
      // 工具跑成没跑成，喂给熔断。**成功一次就清零**——一次跑到一半
      // 修好了的会话不该在几轮之后莫名其妙地熔断。
      breaker.noteToolCall({
        name: call.name,
        args: JSON.stringify(call.input),
        ok: !text.startsWith("TOOL_") && !/^[A-Z_]+: /.test(text),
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
        ...(offloaded === undefined ? {} : { resourceRef: offloaded }),
      });
      const shown =
        input.work.reminders === undefined ? text : withReminders(text, input.work.reminders);
      // **下一轮的模型前缀里只留有界的那一截。** 整份在资源里，事件账
      // 指得过去；把它整份灌回去，两三次工具调用就能把窗口吃光。
      transcript.push({ kind: "tool-result", callId: call.id, name: call.name, text: shown });
    }
  }
  input.run.emit({
    type: "failed",
    error: createPrologueError("TOOL_FAILED", "The agent stopped after too many tool turns."),
  });
}


function mapNetworkError(error: unknown): import("../../kernel/core/index.js").PrologueError {
  const mapped = errorFromUnknown(error);
  if (
    mapped.code === "CANCELLED" ||
    mapped.code === "MODEL_HTTP_ERROR" ||
    mapped.code === "MODEL_NETWORK_FAILED"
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
