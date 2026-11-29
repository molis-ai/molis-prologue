/**
 * **Agent 循环的合同**：入参五组（往哪儿发 / 发什么 / 活谁干 / 谁在拦 / 结果往哪儿走）和 `AgentLoop` 那条窄口。
 *
 * 只有类型。实现在 `loop.ts`（逐轮的骨架）和它的几个并列文件：状态与作用域 `loop-state.ts`、模型边界
 * `loop-boundary.ts`、压缩 `loop-compaction.ts`、一次模型调用 `loop-model-call.ts`、读回复和收尾
 * `loop-reply.ts`、跑工具 `loop-tools.ts`。
 */

import type { Guardrail, GuardrailErrorPolicy } from "./guardrail.js";
import type { ClockReading, RandomSource } from "../../kernel/core/index.js";
import type { ModelNetworkPort } from "../../host/core/index.js";
import type {
  ModelEvent,
  ModelProtocol,
  ProtocolAdapter,
  ResourceBinding,
  RetryPolicy,
  StartRunInput,
  ToolSpec,
  UsageLedger,
} from "../../model/core/index.js";
import type {
  ContextCompactor,
  MemoryMessageProjection, ContextMemoryReference,
  TokenCounter,
  MicroCompactionLimits,
  ReminderSources,
} from "../../context/core/index.js";
import type { BoundAttachments } from "../../resource/core/index.js";
import type { ToolInvoker, ToolRunner } from "../../tool/core/index.js";
import type { FrozenStart } from "./start-input.js";
import type { RepeatNoticeLimits } from "./repeat-notice.js";
import type { AgentControl } from "./control.js";
import type { AgentOpeningMessage } from "./compaction-history.js";

export interface ModelRequestObservationContext {
  readonly prefixHash: string;
  readonly toolsHash: string;
  readonly promptIncludesCache?: boolean;
}

/** The Agent binds its actual message projection to each prepared handle; Host stays unchanged. */
export interface AgentModelNetworkPort extends Omit<ModelNetworkPort, "prepareModelNetwork"> {
  prepareModelNetwork(
    request: Parameters<ModelNetworkPort["prepareModelNetwork"]>[0],
    context?: {
      readonly messages: readonly MemoryMessageProjection[];
      /** Which target this request is for: an App watching its run's requests reads the model from here, not from the body. */
      readonly target?: { readonly protocol: ModelProtocol; readonly model: string };
      /** Static prefix / tools fingerprints and protocol cache accounting flag for ModelRequestObserved. */
      readonly observation?: ModelRequestObservationContext;
    },
  ): ReturnType<ModelNetworkPort["prepareModelNetwork"]>;
}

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
    readonly host: AgentModelNetworkPort;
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
     * 组这一次请求时取的那份工具名单：和 `toolSpecs` 同一份，只在组请求（`prepareWire`）那一刻调，重试、换备选各一次。
     * 装配根借这一刻把同一次算出的东西冻成这一轮的：`acknowledge-inputs` 的说明和校验认同一份请求。不给就用 `toolSpecs`。
     */
    readonly requestTools?: () => readonly ToolSpec[];
    /**
     * 这一轮**只列了名字**的延后工具（名字在 `find-tools` 的说明里）。请求不带它们的形状，模型照名字直接调照收，
     * 参数仍按真 schema 核。同样每一轮现取。不给就是没有。
     */
    readonly listedToolNames?: () => readonly string[];
    /** Optional session/runtime default for `params.includeUsage`, applied per target only when its adapter declares `"includeUsage"` support and `start.params?.includeUsage` is omitted. */
    readonly defaultIncludeUsage?: boolean;
    /**
     * 这一轮的**前缀**：打好的包和它的指纹。
     *
     * **每一轮现取**，和上面那份工具名单同一个道理：同 Run 接管之后
     * 由新角色干活，而角色说明就在这份包里。定死一份的话，换完角色
     * 模型手上是新名单、自我认知还是旧的——那比两样都不生效更坏。
     *
     * `fingerprint` 是完整 `ContextPack` 指纹，保留给自定义 `agent-loop` 槽消费；
     * 内置循环按 Static `system`（`prefixHash`）、工具面（`toolsHash`）、压缩代次与微压缩切点判缓存前缀。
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
    /** Runtime-owned authorized data, drained once at the next model boundary. */
    readonly takeMemory?: () => readonly AgentOpeningMessage[];
    /** Accepted child updates, committed to this Run before they enter the next model request. */
    readonly receiveInjections?: () => Promise<readonly AgentOpeningMessage[]>;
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
    /** 重复提醒的三个阈值。只提醒，不停 Run。不给用模块默认。 */
    readonly repeatNotice?: RepeatNoticeLimits;
    /**
     * 把旧段收成摘要的那个人。**没装就压不了**——那时超预算是一次
     * 明确的失败，不是悄悄丢掉一半历史。
     */
    readonly compactor?: ContextCompactor;
    /** The same counter used for this Run's Context and final memory messages. */
    readonly tokenCounter?: TokenCounter;
    /** Recheck current memory access before exposing older/retained text to the compactor. */
    readonly checkMemory?: (messages: readonly MemoryMessageProjection[]) => Promise<void>;
    /** Retire only known stale projections before model preparation or compaction. */
    readonly refreshMemory?: (messages: readonly MemoryMessageProjection[], signal?: AbortSignal) => Promise<readonly ContextMemoryReference[]>;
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
    /**
     * 输入处理说明的两个窄口（[第三刀](../../../../../docs/slices/input-handling.md)）。**不给就没有**：
     * 自定义循环不调它，它的跑里就没有提醒也没有挡——如实，不是猜。
     *
     * 循环不认识工具名，也不认识处理方式；「这一轮的工具名单里有没有说明工具」由装配根在窄口外判，
     * 没有就两样都回空。
     * - `reminder()`：一批工具跑完、最后一条观察交回模型之前取一次；有就附在那条观察后面。
     * - `holdFinish()`：模型要自然收工时问一次；回一句提醒就是挡回、把它放进历史接着跑（调用方
     *   只在还剩轮次时问）。
     */
    readonly inputHandling?: {
      reminder(): string | undefined;
      holdFinish(): string | undefined;
    };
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
