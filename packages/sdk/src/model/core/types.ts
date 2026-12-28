import type { ModelAttemptFailure, ModelDispatchAttempt } from "../../host/core/index.js";
import type { ExactRef } from "../../kernel/core/index.js";

/**
 * 一条协议线的名字。
 *
 * 内置三条，但**这不是闭集**：第二家 App 一定会要另一种 Provider，
 * 而 §3.7 举的第一个可插例子就是模型协议 Adapter。名字闭死的话，
 * 自带 adapter 的 App 连把协议名传进来都做不到。
 *
 * `(string & {})` 是为了保住内置名字的自动补全，同时放开别的名字。
 * **放开名字不等于放开能力**：一个没有 adapter 的协议在发出前失败，
 * 目录那边也报 `unknown` 而不是 `ready`。
 */
export type ModelProtocol = "openai-compatible" | "anthropic-compatible" | "openai-responses" | (string & {});

/** 钥匙怎么放进请求。**和 Host 合同同一个类型**：`none` 是这一次没有钥匙（回环或 App 点名的局域网主机上的本机模型）。 */
export type { ModelAuthScheme } from "../../host/core/index.js";

export type StreamParser = {
  push(chunk: string): void;
  finish(outcome: "completed" | "cancelled"): void;
  fail(error: import("../../kernel/core/index.js").PrologueError): void;
  /**
   * 已结束、可原样续接的原生响应块。可选、只读。
   *
   * 仅当这条解析器确实支持该语义、并且这一轮收齐了闭合的类型化块时
   * 才返回。不完整、中断、坏 JSON、未知块或失败时是 `undefined`——
   * **没有就是没有**，不返回半截去假装可重放。
   *
   * 这不是一条公开事件：signature 和思考块不进 `text-delta`、
   * `unknown`、会话账或日志。
   */
  nativeContent?(): readonly NativeContentBlock[] | undefined;
};

/**
 * Cache-stability zone for `role: "system"` instructions.
 *
 * - `"static"` (default): cached system prefix shared across turns and sibling runs.
 * - `"dynamic"`: volatile per-turn or per-subagent system instructions that retain
 *   `trust: "instruction"` (preserving security boundary S-13) while sitting outside
 *   the static cache breakpoint so they never invalidate the static KV-cache.
 */
export type SystemZone = "static" | "dynamic";

export interface ModelMessage {
  readonly role: "system" | "user" | "assistant";
  readonly text: string;
  /** Optional cache zone for `role: "system"` messages. Defaults to `"static"`. */
  readonly zone?: SystemZone;
}

/** Offsets refer to the reply that was lifted, never to user input or a rendered prompt. */
export interface LiftedRanges {
  readonly sourceChars: number;
  readonly ranges: readonly { readonly start: number; readonly end: number }[];
}

export function withoutLiftedCalls(text: string, lifted: LiftedRanges, laterChars = 0): string {
  // A steer can split one assistant reply into several unrelated ledger entries.
  const base = text.length + laterChars - lifted.sourceChars;
  if (!Number.isSafeInteger(base) || !Array.isArray(lifted.ranges)) return text;
  const chunks: string[] = [];
  let cursor = 0;
  for (const span of lifted.ranges) {
    if (!Number.isSafeInteger(span?.start) || !Number.isSafeInteger(span?.end) ||
      span.start < 0 || span.end <= span.start || span.end > lifted.sourceChars) return text;
    const end = Math.min(text.length, base + span.end);
    if (end <= cursor || base + span.start >= text.length) continue;
    chunks.push(text.slice(cursor, Math.max(cursor, base + span.start)));
    cursor = end;
  }
  return chunks.join("") + text.slice(cursor);
}

export interface ToolCall {
  readonly id: string;
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
}

export interface ToolSpec {
  readonly deferLoading?: true;
  readonly name: string;
  readonly description: string;
  readonly parameters: Readonly<Record<string, unknown>>;
}

/**
 * 协议续接用的原生内容块。闭集，不是任意帧或无约束 metadata。
 *
 * 只活在内存和发给同一目标的请求体里：不进事件账、不进导出、不给 App。同一条会话的下一跑可以接着带
 * （见 `session/core/kept-thinking.ts`），换了目标或重启之后就没有了，续聊走便携 Session 事实。
 */
export type NativeContentBlock =
  | Readonly<{ type: "thinking"; thinking: string; signature: string }>
  | Readonly<{ type: "reasoning_content"; content: string }>
  | Readonly<{ type: "reasoning"; encrypted_content: string; summary: readonly { readonly type: "summary_text"; readonly text: string }[] }>
  | Readonly<{ type: "compaction"; encrypted_content: string }>
  | Readonly<{ type: "redacted_thinking"; data: string }>
  | Readonly<{ type: "text"; text: string }>
  | Readonly<{
      type: "tool_use";
      id: string;
      name: string;
      input: Readonly<Record<string, unknown>>;
    }>;

export type WireMessage =
  | Readonly<{
      kind: "text";
      role: "system" | "user" | "assistant";
      text: string;
      /** Cache-stability zone for `role: "system"` instructions. Defaults to `"static"`. */
      zone?: SystemZone;
      /** Explicit anchor for `start.attachments`; keeps attachments pinned to the original user task across tool turns and steers. */
      attachHere?: true;
      /** An assistant's answer as it came, with the reasoning before it. Same rules as on a reply with calls. */
      native?: readonly NativeContentBlock[];
    }>
  | Readonly<{
      kind: "assistant-tools";
      text: string;
      calls: readonly ToolCall[];
      /**
       * 对同一目标可原样回放的原生块。没有就是便携正文/工具事实。
       * 块顺序、签名和工具参数必须是解析器收齐的那一份，不能改写。
       */
      native?: readonly NativeContentBlock[];
    }>
  | Readonly<{
      kind: "tool-result";
      toolReferences?: readonly string[];
      callId: string;
      name: string;
      text: string;
      /**
       * 工具结果的图片（工作区图片或窗口截图）。占位串只出现在协议的图片字段里，
       * 由 Host 在派出时换成字节。没有就是这一步不带图。类型按图的头几个字节认（PNG / JPEG / WebP），
       * 原样带到协议的图片字段（Anthropic `media_type`、OpenAI `data:` URL）。
       */
      image?: { readonly placeholder: string; readonly mediaType: "image/png" | "image/jpeg" | "image/webp" };
    }>;

/**
 * 这一轮为什么停下来。
 *
 * `refusal` 和 `content-filter` **是失败，不是成功**——对方拒绝回答时
 * 把它当完成，等于让调用方以为拿到了答案。
 */
export type StopReason =
  | "end"
  | "max-tokens"
  | "tool-use"
  | "refusal"
  | "content-filter"
  | "unknown";

/**
 * 待办清单里一条的状态与形状。
 *
 * 放在这里，是因为它是 `todo-changed` 事件的载荷，而事件词汇表归 `model`——
 * 之前这里反过来 import `agent` 的类型，等于内核层依赖引擎层，还把一大圈
 * 模块拉成了环。清单本身（语义、权威、转换规则）仍归 `agent/core/todo.ts`，
 * 那里再把这两个类型转出来，名字不变。
 */
export type TodoState = "pending" | "in-progress" | "done" | "abandoned";

export interface TodoItem {
  readonly id: string;
  readonly text: string;
  readonly state: TodoState;
  /**
   * 有任务图时可以引用图上的节点。
   *
   * **引用是给人看的，不是同步关系**——清单仍然不是任务图的投影。
   */
  readonly nodeRef?: string;
}

/** 一条补充要求是谁说的。缺省是人。 */
export type SteerSource = "person" | "app" | "peer";

/** App-attested person text behind an app input; a source declaration, never an authorization. */
export interface InputOriginal {
  readonly text: string;
  readonly source: "person";
}

/**
 * 指向一条输入的引用，与 Session 的 `InputRef` 同形。写成结构类型而不 import session：session 已经依赖 model，
 * 反过来引用会成环。
 */
export type InputPointer = Readonly<{ session: string; input: string }>;

/** Final facts of one dispatched handle. The parent usage-recorded event owns callId. */
export type ModelAttemptReceipt = Readonly<{
  /** One-based per logical model call, including preparations. */
  sequence: number;
  kind: ModelDispatchAttempt["kind"];
  protocol: ModelProtocol;
  model: string;
  /** The last model reported by the provider on this handle. */
  reportedModel?: string;
}> & (
  | Readonly<{ outcome: "completed" | "cancelled" }>
  | Readonly<{ outcome: "failed"; failure: ModelAttemptFailure }>
);

/** One thing told at an opening that stays in the conversation. A resource or a memory is named, never quoted. */
export type OpeningTold =
  | Readonly<{ kind: "text"; name: string; resource: string; revision: number; as: ResourceBinding["as"] }>
  | Readonly<{ kind: "memory"; memory: string; version: number; readMode: "explicit" | "task" | "resident"; receiptId: string }>
  /** What the runtime itself said: which task board and step this Run has. */
  | Readonly<{ kind: "runtime"; text: string }>;

export type ModelEvent =
  /** Old opening material omitted only from this continuation; the source Run remains unchanged. */
  /**
   * 开场时说给模型、之后留在会话里的（`mount.textResources[].stays`、`memory.stays`，和 SDK 自己说的任务板那一行），按说的先后，
   * 排在任务之后、第一步之前。**资料和记忆只记是哪一份，不记正文**：下一跑按引用重读，撤了、删了就读不到。
   */
  | Readonly<{ type: "opening-told"; items: readonly OpeningTold[] }>
  | Readonly<{ type: "history-projected"; sourceRun: ExactRef<"run">; omitted: number; reason: "unattributed-opening" }>
  /**
   * 一条不可信数据（网页、注入、资料命中…）比 App 声明的 `config.context.maxUntrustedChars` 长，进包前被截了。
   * 文字里也留了痕，模型知道；这一条是给 App 的。只带来源种类、原长和上限，不带正文和出处。
   */
  | Readonly<{ type: "context-truncated"; source: string; chars: number; limit: number }>
  | Readonly<{ type: "model-reported"; model: string; callId?: string }>
  /**
   * 人这一轮说了什么。
   *
   * **账上要有它。** 只记模型那半边的话，回放出来是一段自说自话，
   * 导出的包缺了一半，检索更是搜不到用户自己定下的那一句——而那
   * 恰恰是过几天最想找回来的东西。
   *
   * 只记这一轮**新说的**：`assistant` 角色的入参是上一轮的话，
   * 它已经在上一本账里，再记一遍就成了两份。
   */
  | Readonly<{
      type: "prompt";
      role: "system" | "user";
      text: string;
      /** 补充要求的编号；普通开场没有此字段。装配根铸的跨 Run 不重复，直接建控制面时只在本 Run 内唯一。 */
      steerId?: string;
      /**
       * 谁说的。缺省是人。`app` 是应用自己写的通知，`peer` 是同伴会话交来的话——
       * 这两样以数据入模，**不冒充人说的话**。
       */
      source?: SteerSource;
      /** Preserved original for an identified app input; not additional model content. */
      original?: InputOriginal;
      /** Accepted cross-session injection consumed by this Run's original progress commit. */
      injection?: ExactRef<"envelope">;
      /** This letter did not fit into what the Run opened with, so its model never saw it. A later Run reads it behind this one. */
      unread?: true;
      /** 这一条针对的那条旧输入（例如纠正）。只记在账上，引擎不替 App 解释。 */
      about?: string;
      /** App 交来的幂等键。同键同内容只算一次。 */
      key?: string;
      /**
       * 这一条是**开跑时从会话排队里带进来的**，不是这一跑里新说的。`from` 是没读到它、
       * 把它留进队列的那一跑；App 直接排进来的没有 `from`。编号沿用原来那一个。
       */
      carried?: { readonly from?: string };
      /** 有编号输入首次被 Host 收下的时刻；跨 Run 不变。旧 carried 无法证明时省略。 */
      acceptedAtMs?: number;
      /**
       * 这一轮**什么时候**说的，按 Host 的钟。
       *
       * 只有这一类事件带时刻，因为只有它需要——「回到那一条消息那一
       * 刻」要拿它去对工作区的检查点。**不给别的事件编时刻**：那要么
       * 得让每次 `emit` 都读一次钟（同步发不出去），要么就是拿一个
       * 缓存的旧值冒充，而一个不准的时刻比没有更坏。
       */
      atMs: number;
    }>
  | Readonly<{ type: "text-delta"; text: string }>
  /** 已加入后续模型上下文，不等于模型已遵循或任务已完成。 */
  | Readonly<{ type: "steer-applied"; steerId: string }>
  /**
   * **读到了**：模型带着这几条产出的一段回复被留进了循环历史。
   *
   * `callId` 是那一次模型调用，和同一个 Run 里那次调用的 `usage-recorded.callId` 相同。
   * 被打断、失败、重采样、目标未达成被打回的回复都不算——它们没被留下。
   * 读到不等于遵循：模型怎么处理它，看它之后的回复和执行回执。
   */
  | Readonly<{ type: "steer-read"; steerIds: readonly string[]; callId: string }>
  /** 人在放进上下文之前撤回了这一条。它不会入模。 */
  | Readonly<{ type: "steer-withdrawn"; steerId: string }>
  /**
   * 对方回的推理过程。**和正文分开**——把推理拼进 `text-delta` 等于
   * 让「模型说了什么」和「模型想了什么」再也分不开。
   *
   * **没有推理就是没有**，不造一段假的。
   */
  | Readonly<{ type: "reasoning-delta"; text: string }>
  /** Display only. Group by modelCallId + index. Only tool-call can start a tool. */
  | Readonly<{ type: "tool-generation"; phase: "started" | "receiving" | "ready" | "discarded";
      index: number; modelCallId?: string; callId?: string; name: string; bytes: number; target?: string }>
  /** An accepted Skill returned. Link to tool-result by callId; contains no method text or arguments. */
  | Readonly<{ type: "skill-invoked"; callId: string; skillRef: import("../../kernel/core/index.js").ExactRef<"skill">;
      mode: "inline" | "fork"; source: "model" | "person" | "derived"; status: "succeeded" | "failed" }>
  | Readonly<{ type: "tool-call"; call: ToolCall; lifted?: LiftedRanges }>
  /**
   * 一次工具观察。
   *
   * `text` 是**有界的**那一截；整份太大时它被卸到资源里，`resourceRef`
   * 指过去。引用**单独成一个字段**，不只是拼在文字里——事件账要能
   * 直接跳到整份，而不是让消费方去正文里刮一个 id 出来。
   */
  | Readonly<{
      type: "tool-result";
      /** Source IDs of a page or derived observation. IDs do not confer access. */
      observationIds?: readonly string[];
      /** This preview depends on this Run's Skill authorization. */
      skillBound?: true;
      /** Positive only for an idempotent read in the active registration, returned or failed, never one that authorization refused. */
      rereadable?: true;
      /** Something it dispatched has no known end: it may have happened. Never repeat it, and never count it as done. */
      unknownOutcome?: true;
      /** Missing in older events; do not infer success from text. */
      outcome?: "returned" | "failed";
      errorCode?: string;
      /** Closed-set label when `errorCode === "EFFECT_NOT_AUTHORIZED"`. */
      deniedBy?: import("../../kernel/core/index.js").DeniedBy;
      /** Structured metadata emitted by surface tools so consumers do not parse display text. */
      meta?: Readonly<{
        desktopSurfaceIds?: readonly string[];
        observationId?: string;
      }>;
      callId: string;
      name: string;
      text: string;
      resourceRef?: import("../../kernel/core/index.js").ExactRef<"resource">;
      /**
       * `text` 是截过的那一份：开头一截、一行省略说明、结尾一截，最后一行指向 `resourceRef`。没截过就没有这一项。
       */
      truncated?: boolean;
      /**
       * 同一轮里并发的读调用标同一个段号（从 1 数）。段号不代表结果可重新读取。
       * 独自跑的没有这一项。结果仍按模型给的顺序发，与谁先完成无关。
       */
      group?: number;
    }>
  /**
   * 公开合同不认识的帧。
   *
   * 留下**有界**元数据，类型是 `unknown`：既不当成功（那会把没读懂的
   * 东西算进结果），也不默默扔掉（那会让人查不出流里到底来过什么）。
   */
  | Readonly<{ type: "unknown"; frame: string }>
  /** Live foreground process observation. Only the receipt describes the outcome. */
  | Readonly<{ type: "command-progress"; callId: string; commandId: string;
      phase: "authorized" | "dispatched" | "running" | "finished"; bytes?: number; tail?: readonly string[] }>
  /** Real command receipt stored before emission; output remains in Resource. */
  | Readonly<{
      type: "command-receipt";
      callId: string;
      commandId: string;
      effectRef: import("../../kernel/core/index.js").ExactRef<"effect">;
      receiptRef: import("../../kernel/core/index.js").ExactRef<"resource">;
    }>
  /**
   * 这次调用换了目标。
   *
   * 备选链**不许静默**：换了模型，用户看到的必须是「它换了」，而不是
   * 一条看不出来源的回答。`why` 是上一个目标失败的稳定说法。
   */
  | Readonly<{ type: "fallback"; from: string; to: string; why: string; callId?: string }>
  /**
   * 这次调用先等一会儿再发同一个目标：对方限流、暂时不可用，或者还没派出就挂了。
   *
   * 等待**不许静默**：对方给的 `Retry-After` 可能是几分钟，人看到的必须是「在等、什么时候再试」，
   * 而不是一轮停在原地。`retryAtMs` 是墙钟上的重试时刻，App 按它倒数；`attempt` 是刚失败的第几次；
   * `status` 只是安全的 HTTP 状态码，`why` 是那次失败的稳定说法。等待中取消照旧立刻醒。
   */
  | Readonly<{
      type: "retry-waiting";
      model: string;
      attempt: number;
      waitMs: number;
      retryAtMs: number;
      reason: "rate-limited" | "unavailable" | "not-sent";
      why: string;
      status?: number;
    }>
  /**
   * 人在这一跑中途换了模型，从下一个模型边界起生效。
   *
   * 和 `fallback` 分开：那是引擎因为失败自己换的，这是人要的。只带协议名
   * 和模型名——凭据引用不进账。
   */
  | Readonly<{
      type: "model-switched";
      from: { readonly protocol: ModelProtocol; readonly model: string };
      to: { readonly protocol: ModelProtocol; readonly model: string };
    }>
  /**
   * 这一笔在等人。**Run 停在这里**，没有往下发模型。
   *
   * 不是终态：人答完（允许 / 调整 / 拒绝 / 稍后）之后循环接着走。
   * 引擎不替人点——「没人点按钮」不等于「批准了」。
   */
  | Readonly<{
      type: "awaiting-approval";
      effectRef: import("../../kernel/core/index.js").ExactRef<"effect">;
      pendingRef: import("../../kernel/core/index.js").ExactRef<"pending">;
      /** 给人看的安全说明。不含密钥和不必需正文。 */
      why: string;
      /**
       * 谁在要（角色档案 `id`）。
       *
       * 几个角色同时干活时，**没有它人看到的是一排一模一样的「有个东西
       * 想写文件」**——而「Reviewer 想写文件」本身就是拒绝的理由。
       *
       * 没绑档案就没有这一项。**不编一个。**
       */
      character?: string;
    }>
  /**
   * 这一笔在等输入。**Run 停在这里**，没有往下发模型。
   *
   * 不是审批：普通答案的 `authorized` 永远是 false。问卷题目经
   * Pending 公开入口读取，事件不另复制一份。
   */
  | Readonly<{
      type: "awaiting-input";
      pendingRef: import("../../kernel/core/index.js").ExactRef<"pending">;
      kind: "text" | "single-choice" | "confirmation" | "questionnaire" | "effect-approval";
      /** 给人看的安全说明。不含密钥和不必需正文。 */
      why: string;
      /**
       * 实际来源：确知的 Session、实际存在的 Run、那一刻的角色。
       * 由执行层绑定，不从工具参数声明。没点名的项就没有。
       */
      origin?: Readonly<{
        session?: string;
        run?: string;
        character?: string;
        /**
         * 是哪次工具调用里问的（模型给的 tool call id）。引擎盖的，没有就没有。
         * 和 `tool-result.callId`、`ToolCallRequest.callId` 是同一个值，叫法不同
         * （统一留给以后的命名清理，不改字段名）。
         */
        toolCall?: string;
        /**
         * 是哪一次模型调用的回复里问的：就是那次调用的 `usage-recorded.callId`。
         * 和 `steer-read.callId`、`ToolCallRequest.modelCallId` 是同一个值，叫法不同。
         */
        modelCall?: string;
        /** 问的时候这一跑绑着的那一步：绑定节点在 `running`、代次还是这一跑的才有，不是就没有。 */
        step?: Readonly<{ board: string; node: string; generation: number }>;
      }>;
      /** 这个问题是为哪条输入问的（引擎盖章：只会是这一跑读到的输入）。没有就没有。 */
      about?: InputPointer;
    }>
  /**
   * 一个这一跑问出去的问题落定了：回答了 / 过期了 / 被取消了（含这一跑被取消时它跟着被取消）。
   * 只带引用：**不带题目，不带回答**——回答归 Pending，App 经公开入口读。
   */
  | Readonly<{
      type: "pending-settled" | "pending-expired" | "pending-cancelled";
      pendingRef: import("../../kernel/core/index.js").ExactRef<"pending">;
      about?: InputPointer;
    }>
  /**
   * 被护栏拦下。**跑成了但不许放行**——这是终态，不是失败。
   *
   * `rail` 是哪一条护栏，`failed` 区分「被它拦下」和「它自己挂了」。
   */
  | Readonly<{
      type: "tripped";
      stage: "input" | "output";
      rail: string;
      why: string;
      /** `true` 表示护栏自己挂了（按绊停处理），不是它判定绊线。 */
      railFailed: boolean;
    }>
  /**
   * 一条外来内容被入站筛选报了可疑。
   *
   * **不是拦截**——工具结果在线路上本来就是 `tool-result` 帧，提不了权。
   * 这条事件是让**人**看见「刚才那个工具/那一页想干什么」，而不是指望
   * 模型自己记得小心。没报也不等于干净：规则只认形状。
   */
  | Readonly<{
      type: "inbound-flagged";
      /** 哪一类内容——工具名、来源种类。 */
      kind: string;
      /** 工具调用 ID 或启动时 context:序号，对应本次 pack.items 的下标。 */
      origin: string;
      /** 哪几条规则响了。 */
      rules: readonly string[];
    }>
  /**
   * 这一跑的待办清单变了。
   *
   * **它没有权威**：没有任何东西从它调度，它也不是「到底改了什么」的
   * 真相。发在同一条事件流上，是因为界面接两根线时说不准先后顺序。
   */
  | Readonly<{
      type: "todo-changed";
      items: readonly TodoItem[];
    }>
  /**
   * 这一跑开跑时注入了哪几条记忆、哪几条因为篇幅没放下、哪几条点了名却已不可用（删了、暂停、到期）。
   *
   * **只报引用和版本，不报正文**：正文在记忆库里，删了就再也查不到——这条事件不能变成它的第二份副本。
   */
  | Readonly<{
      type: "memory-recalled";
      /** Retrieval attempts and redacted cost; this is not proof that a Provider received memory. */
      retrieval?: Readonly<{
        receiptId: string; outcome: "ready" | "none" | "skip" | "unavailable" | "failed" | "timeout" | "cancelled"; errorCode?: string;
        /** 按文本召回时查询从哪来：App 给的任务语境（`app`），还是这一轮的开场消息（`messages`）。按引用读没有这一项。 */
        queryFrom?: "app" | "messages";
        attempts?: readonly Readonly<{ algorithm: string; outcome: "ready" | "none" | "skip" | "unavailable" | "failed" | "timeout" | "cancelled";
          fallbackFrom?: string; errorCode?: string }>[];
        /** Immutable event projection; the Memory module owns retrieval accounting. */
        cost?: Readonly<{
          recallerCalls: number; recallerUsage?: Readonly<{ inputTokens?: number; outputTokens?: number; cachedInputTokens?: number }>;
          directoryEntries: number | "unknown"; directoryEnumerations: number | "unknown";
          directoryTraversal: "full" | "bounded" | "unknown"; metadataReads: number | "unknown"; bodyReads: number | "unknown";
          recordsScanned: number | "unknown"; candidatesExposed: number; complete: boolean;
          /** Measured on this machine's clock: only the live event carries it; a saved Run (`serializeEvents`) and an exported Session (`buildExport`) leave it out. */
          elapsedMs?: number;
        }>;
      }>;
      /** `pinned`：App 点名的那几条；`recall`：Runtime 按这一轮的话自己召回的。 */
      method: "pinned" | "recall";
      /** 关键词怎么来的：App 给的，还是按中文两字切出来的。 */
      segmentation: "given" | "cjk-bigram";
      injected: readonly { readonly id: string; readonly version: number }[];
      omitted: readonly { readonly id: string; readonly version: number }[];
      unavailable: readonly string[];
    }>
  /** Final wrapper measurement bound to one prepared model request; never contains body. */
  | Readonly<{
      type: "memory-context";
      callId: string;
      status: "prepared" | "not-dispatched" | "dispatched-or-unknown" | "response-observed";
      tokens: number;
      budgetTokens: number;
      basis: "conservative-estimate" | "provider-reported";
      references: readonly { readonly receiptId: string; readonly id: string; readonly version: number }[];
      parts: readonly { readonly index: number; readonly tokens: number; readonly form: "entry" | "excerpt" | "summary" }[];
    }>
  /** 运行时自己对模型说了一句（还没做完、什么都没说、被截断、收工钩子的理由、重复提醒）。它留在说的地方，下一跑的历史里也在。 */
  | Readonly<{ type: "runtime-said"; text: string }>
  /**
   * 重复提醒：连续失败、同一工具同一参数连着失败、或同一段文本重复到了阈值（`config.agent.repeatNotice`）。
   *
   * **不是终态，这一跑照常往下走。** 模型同时看见一句中立的说明；App 可以拿它给人一个
   * 温和的提醒和一键停止。只带种类、次数和工具名，不带参数和正文。提醒过一次要再连续一整轮才再发。
   */
  | Readonly<{
      type: "repeat-noticed";
      kind: "repeated-errors" | "repeated-calls" | "repeated-text";
      /** 连续多少次。 */
      count: number;
      /** 连着失败的工具名（文本重复时没有）。 */
      tool?: string;
    }>
  /**
   * 这一轮之前压过一次：模型看见的旧段换成了一份摘要。
   *
   * **事件账不删**——压的是下一次请求的前缀，不是历史。发这条是让
   * 人看得见「它从这里开始记不清前面了」，否则一次压缩在外面完全
   * 不可见，而模型的回答会突然变得像换了个人。
   */
  /**
   * 对方报的用量。**只有对方真的报了才发**——没报就是没有，
   * 由调用方按估的算，而估的和报的在账上分得开（`source`）。
   *
   * 缓存读写记成**单独字段**，不摊进输入：摊进去的话「这次省了多少」
   * 就再也算不出来，而那正是开缓存的全部理由。
   *
   * Run 用 `callId` 标明这次调用，和最后的 `usage-recorded.callId` 相同。
   * 单独使用协议解析器时没有 Host 调用编号。
   */
  | Readonly<{ type: "usage"; callId?: string; receipt: import("./usage.js").UsageReceipt }>
  /**
   * 这一轮工具批次**真的**写过哪些文件：路径、写后字节数、盘上字节的
   * SHA-256、检查点 id——从写入回执算出来，不靠模型口头汇报。只读的
   * 一轮没有这条。
   */
  | Readonly<{
      type: "turn-changes";
      /** 第几轮（从 0 起）。 */
      turn: number;
      changes: readonly Readonly<{ path: string; byteLength: number; digest: string; checkpointId: string }>[];
    }>
  /** 原用量账已记下这次调用；位于 Run 终态之前，可直接回放，不能再次记账。 */
  | Readonly<{ type: "usage-recorded"; callId: string; attempt?: ModelAttemptReceipt; toolCallId?: string; receipt: import("./usage.js").UsageReceipt }>
  /**
   * 同一条会话换了角色。
   *
   * **事件上看得出谁交给谁、过滤了什么**——不发这一条的话，人回头
   * 查「这一段是谁跑的」只能靠猜。
   */
  | Readonly<{
      type: "handed-off";
      from: string;
      to: string;
      dropped: readonly string[];
      why?: string;
    }>
  /**
   * 这一棵会话树里出现了一笔**结果未知的写**（派出去了、回执丢了）。整棵树（那条会话、它的祖先、祖先派出的其他孩子）
   * 的改写类工具与新派出就此暂停，读照常；收口后（App 经 `runtime.effects.reconcile`，或执行器交出晚到的结果）整棵树当场恢复。
   *
   * 发到这棵树里每一条正在跑的 Run 上。`summary` 是这一笔提案自己的摘要（和待批事件同一份），不带密钥或裸路径。
   */
  | Readonly<{
      type: "effect-unknown";
      effectRef: import("../../kernel/core/index.js").ExactRef<"effect">;
      /** 这一笔是哪条会话发出的。 */
      session: import("../../kernel/core/index.js").ExactRef<"session">;
      /** 这棵会话树的根：App 在这里挂对账卡。 */
      rootSession: import("../../kernel/core/index.js").ExactRef<"session">;
      effectKind: string;
      summary: string;
    }>
  /**
   * 派出去了一个子 Agent。
   *
   * 和上面那条同一个理由：**不发的话，人回头查「这一段是谁跑的」只能
   * 靠猜**。有了它，App 不必轮询登记表也知道谁起来了。
   *
   * `character` 是它按哪份档案干活。没点名就是默认执行者，这里没有。
   */
  | Readonly<{
      type: "subagent-started";
      ref: import("../../kernel/core/index.js").ExactRef<"subagent">;
      /** 幂等键，带父亲那一段。同一键只出一个。 */
      key: string;
      character?: string;
      session: import("../../kernel/core/index.js").ExactRef<"session">;
      run: import("../../kernel/core/index.js").ExactRef<"run">;
      parentSession: import("../../kernel/core/index.js").ExactRef<"session">;
      parentRun: import("../../kernel/core/index.js").ExactRef<"run">;
      /** 安全的目录 id。不含根能力、绝对路径或内部正文。 */
      workspace?: string;
    }>
  /**
   * 一个子 Agent 走到终态了。
   *
   * **完成、失败、被取消都发**——只在成功那一支发的话，一个挂掉的
   * 孩子在外面看来等于从没结束，那张卡片会一直转。
   */
  | Readonly<{
      type: "subagent-ended";
      ref: import("../../kernel/core/index.js").ExactRef<"subagent">;
      state: "completed" | "failed" | "cancelled";
      session: import("../../kernel/core/index.js").ExactRef<"session">;
      run: import("../../kernel/core/index.js").ExactRef<"run">;
      parentSession: import("../../kernel/core/index.js").ExactRef<"session">;
      parentRun: import("../../kernel/core/index.js").ExactRef<"run">;
      /** 安全的目录 id。不含根能力、绝对路径或内部正文。 */
      workspace?: string;
    }>
  /**
   * 人对这一跑的控制面发生了真实转换。
   *
   * 只记 `running` / `pausing` / `paused`。终态仍走 `completed` /
   * `failed` / `cancelled`，不在这里再造一份。
   */
  | Readonly<{
      type: "agent-control";
      state: "running" | "pausing" | "paused" | "sleeping";
      /** `sleeping` 才有：睡到什么时候（墙钟毫秒）。 */
      untilMs?: number;
    }>
  /** 回复被截断要接着写，或收工钩子挡下要接着跑；不含原始正文。 */
  | Readonly<{ type: "model-response-repair"; reason: "output-truncated" | "stop-held" }>
  /**
   * `find-tools` handed the model these deferred tools' shapes. This run's later requests declare them, and so does a run that
   * goes on from this one's history: the record is here, so a restart or a replay declares the same tools.
   */
  | Readonly<{ type: "tools-found"; names: readonly string[] }>
  /** Explicit recovery of an interrupted Run, never a reconstructed tool transcript. */
  | Readonly<{ type: "run-recovered"; atMs: number; transcript: "durable-prefix";
      /** `answered`: answered after the interruption; the answer went to the session's queue as the person's next input. */
      questions?: readonly { ref: ExactRef<"pending">; kind: string; prompt: string; answered?: true }[];
      operations: readonly { effect_id: string; kind: string; summary: string;
        outcome: "completed" | "failed" | "not-dispatched" | "unknown" }[] }>

  /** 开始把模型看见的旧段收成摘要。正文不进事件。 */
  | Readonly<{ type: "compaction-started"; preparation?: "skipped" | "completed" | "partial" | "failed" | "cancelled" | "timeout" | "unavailable" }>
  /** Attribution of a call already charged by the same Runtime, not another bill. */
  | Readonly<{ type: "compaction-usage-recorded"; callId: string; receipt: import("./usage.js").UsageReceipt }>
  | Readonly<{ type: "compaction-skipped"; usageRecorded?: boolean }>
  | Readonly<{
      type: "compaction-failed";
      error: import("../../kernel/core/index.js").PrologueError;
    }>
  | Readonly<{ type: "compaction-cancelled" }>
  | Readonly<{ type: "objective-checked"; status: "park" | "stalled" | "continue" | "met" }>
  | Readonly<{ type: "compacted"; replaced: number; usageRecorded?: boolean;
      /** Old content was taken out with no summary in its place: the run would not have fitted its window otherwise. */
      withoutSummary?: true }>
  | Readonly<{
      type: "completed";
      stopReason?: StopReason;
      /** 这一跑是**让出**收的工：把唤醒权交给了这几个孩子的终态。 */
      yielded?: readonly import("../../kernel/core/index.js").ExactRef<"subagent">[];
    }>
  | Readonly<{ type: "failed"; error: import("../../kernel/core/index.js").PrologueError }>
  /** Only a cancellation initiated by Runtime shutdown has a reason. */
  | Readonly<{ type: "cancelled"; reason?: "shutdown" }>;

/** 未知帧留多少字节。够查，不够把整条流搬进事件账。 */
export const UNKNOWN_FRAME_LIMIT = 512;

/**
 * 一个可以发过去的模型目标。凭证不给时**只有和主目标同一个来源**（协议 + 主机 + 端口）才沿用主目标那把；来源不同就
 * 不带钥匙发（C-02：钥匙只送给它绑着的那个来源），那样只有 App 放行的回环或点了名的主机收，别的在准备时就拒。
 */
export interface ModelTarget {
  readonly protocol: ModelProtocol;
  readonly endpoint: string;
  readonly model: string;
  readonly credentialRef?: ExactRef<"credential">;
}

export interface StartRunInput {
  readonly protocol: ModelProtocol;
  readonly endpoint: string;
  readonly model: string;
  /**
   * 用哪把钥匙。**不给就是不带钥匙**（`authScheme: "none"`）：只许打 App 放行了的回环（`network.loopback`）或
   * App 在 Host 配置里点了名的主机（Node `allowedPrivateHosts`；Tauri 只认回环）——无密码的本机 Ollama /
   * LM Studio、自建的局域网模型服务。别的目标在准备时就拒，出网零次。
   */
  readonly credentialRef?: ExactRef<"credential">;
  readonly messages: readonly ModelMessage[];
  readonly rootRef?: ExactRef<"authorized-root">;
  /**
   * 备选链。**默认关**——不给就只有主目标，一次也不会往下走。
   *
   * 换目标是**新的一次调用**：新请求体、新回执、新用量条目，事件上
   * 看得见。不是把这一次改写成另一个模型的续跑。
   */
  readonly fallback?: readonly ModelTarget[];
  readonly timeoutMs?: number;
  /** How long (ms) the provider may stay silent: from the request having gone out to its first byte, and between bytes. Overrides `config.model.idleTimeoutMs` for this call. */
  readonly idleTimeoutMs?: number;
  /**
   * 拧过的旋钮。**协议不支持哪个就在发出前失败**——见
   * `assertParamsSupported`。没给就是没拧。
   */
  readonly params?: import("./adapter.js").ModelParams;
  /**
   * 单次调用交给模型的工具声明。**只声明，不执行**：模型回的调用作为 `tool-call` 事件进账（`collectRun` 收在
   * `toolCalls` 里），参数原样，不重编码成文字。配 `params.toolChoice: "required"` 和唯一一个工具，就是
   * 「按这份 schema 交答案」的强制工具路径。
   *
   * 正常完成时每个调用都按声明核一遍：名字没声明是 `TOOL_UNKNOWN`，参数对不上 `parameters` 是
   * `TOOL_ARGUMENTS_INVALID`，这一跑以 `failed` 收场，调用照样留在账上、不丢。
   *
   * 只有单次调用发它。Agent 跑（带驱动器）的工具来自它自己的工具名单，这里给了就在开跑前失败，不静默丢掉。
   */
  readonly tools?: readonly ToolSpec[];
  /**
   * 要给模型看的资源，以及**以什么身份**看。
   *
   * 身份和血缘对不上就在派出前失败：只被授权看预览时改用原件是越权，
   * 不是「用了个更好的版本」。字节由 Host 在最后边界替进请求体。
   */
  readonly attachments?: readonly ResourceBinding[];
  /**
   * 提示缓存档位。**`required` 不支持就失败**，不自动换模型或降级。
   * 不给就是 `off`。
   */
  readonly promptCache?: import("./cache.js").PromptCacheMode;
}

/** 一份资源以什么身份进这次调用。 */
export interface ResourceBinding {
  readonly ref: ExactRef<"resource">;
  readonly as: "original" | "derived";
}
