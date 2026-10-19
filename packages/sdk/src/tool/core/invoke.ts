import {
  createPrologueError,
  errorFromUnknown,
  isPrologueError,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";
import {
  stricter,
  tightening,
  type Effect,
  type EffectChain,
  type EffectGate,
  type EffectOrigin,
  type EffectProposal,
  isOriginStamp,
  type HostRecheck,
  type PolicyDecision,
  type PolicyOutcome,
} from "../../effect-policy/core/index.js";
import type { HookBus } from "../../hooks/core/index.js";
import type { ResourceStore } from "../../resource/core/index.js";
import type { FrozenToolCatalog, ToolRegistration } from "./catalog.js";
import type { SystemToolAvailability } from "./system.js";

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const MAX_WINDOW_PNG_BYTES = 4_000_000;

/** 一张目标窗口的 PNG。不是就停在这一步，不把别的字节送进模型。 */
function assertWindowPng(bytes: Uint8Array): void {
  if (
    bytes.byteLength < PNG_SIGNATURE.length ||
    bytes.byteLength > MAX_WINDOW_PNG_BYTES ||
    PNG_SIGNATURE.some((byte, index) => bytes[index] !== byte)
  ) {
    throw createPrologueError(
      "RESOURCE_PARSE_FAILED",
      "This step's window picture is not one PNG, so it was not sent and the turn stops here.",
    );
  }
}

/** 观察上限。装配根按 `config.tool.observation` 发下来。 */
interface ObservationLimits {
  readonly maxLines: number;
  readonly maxBytes: number;
}

/**
 * 一次工具调用的观察。
 *
 * 大正文**进资源引用**，不整段回灌事件。截断过就明说——
 * 截断后的观察仍然是**不可信数据**，不是指令。
 */
export interface ToolObservation {
  readonly toolName: string;
  /** 有界的内联文本。超限的部分在 `resourceRef` 里。 */
  readonly text: string;
  readonly truncated: boolean;
  /** 完整正文的引用。只有超限时才有。 */
  readonly resourceRef: ExactRef<"resource"> | undefined;
  /**
   * 这一步要给模型的一张窗口图。没有就是不给。
   * 下一轮模型调用把它放进这一条工具结果，不改成每一步都发图。
   */
  readonly imageRef?: ExactRef<"resource">;
  /** 提醒消费方：这段东西来自外部，是数据不是指令。 */
  readonly untrusted: true;
}

export interface ToolCallRequest {
  /**
   * Correlation only; never permission or an idempotency key.
   *
   * 它会被盖到这一笔副作用的归属上（`EffectOrigin.toolCall`），所以只能是模型回复里的 tool call id，
   * 不能从工具参数里读。
   *
   * 叫法：这是**工具调用**的编号，同一个值在 `EffectOrigin.toolCall`、`awaiting-input.origin.toolCall`、
   * `inputs-acknowledged.toolCallId`、`tool-result.callId` 上叫法各不相同；统一留给以后的命名清理，不改字段名。
   */
  readonly callId?: string;
  /**
   * 产生这次工具调用的那一次模型调用的编号：就是 `usage-recorded.callId`。**调用方（循环）填，不来自参数。**
   * 盖到归属上（`EffectOrigin.modelCall`）；脚本和配方里的步骤不是某次模型回复里的调用，没有它。
   * （事件上同一个值叫 `callId`，如 `usage-recorded.callId`、`inputs-acknowledged.callId`；这里加了 `model` 前缀，
   * 因为同一个请求上的 `callId` 已经是工具调用。）
   */
  readonly modelCallId?: string;
  readonly name: string;
  readonly version?: string;
  readonly args: Readonly<Record<string, unknown>>;
  /**
   * 幂等钥匙。**只有声明 `caller-key` 的工具认它。**
   *
   * 同一把钥匙同一输入再来一次，回的是**原回执**——不重跑，也不报
   * 「已经派出过了」。那句报错是给「同一笔被重试」用的，不是给
   * 「调用方明说这是同一次」用的。
   */
  readonly idempotencyKey?: string;
}

/** 真正干活的那一下。由工具主人提供，不是链自己碰磁盘。 */
/**
 * 一次工具调用的超时通知。登记的 deadline 到点时走这里，不能等
 * `Promise.race` 回来之后进程还在跑。
 *
 * 监听器可以返回 `Promise<void>`：那表示执行者还要确认停止并写完
 * 本次结果。期限一到立刻发出停止意图；把 `TOOL_TIMEOUT` 交给调用
 * 方则等到这些异步收尾完成。没登记异步收尾的，期限仍然有界，不会
 * 去等那个可能永不结束的工作 Promise。
 *
 * 期限一旦响过，收尾期间工作 Promise 正常返回也不能改成成功。
 *
 * Run 取消不走这一口：它经 `RunDriver.onCancelRequest` 到
 * `mutator.abortForeground`。
 */
export interface ToolAbort {
  readonly requested: () => boolean;
  subscribe(listener: () => void | Promise<void>): () => void;
}

/**
 * 一次输入等待要公开的那几样。问卷题目走 Pending 公开读取，这里不复制。
 */
export interface InputQuestion {
  readonly pendingRef: ExactRef<"pending">;
  readonly kind: import("../../effect-policy/core/index.js").PendingKind;
  readonly why: string;
  readonly origin?: EffectOrigin;
  /** 这个问题是为哪条输入问的（引擎盖章）。没有就没有。 */
  readonly about?: import("../../effect-policy/core/index.js").PendingAbout;
}

/** 一个问出去的问题落定了：回答了、过期了、或被取消了。只带引用，不带题目与回答。 */
export interface InputQuestionClosed {
  readonly pendingRef: ExactRef<"pending">;
  readonly state: "settled" | "expired" | "cancelled";
  readonly about?: import("../../effect-policy/core/index.js").PendingAbout;
}

/** 工具回的是一段字，或一段字加这一步的窗口图。 */
type ToolProduct = string | { readonly text: string; readonly image?: Uint8Array };

export interface ToolRunner {
  (input: {
    readonly callId?: string;
    readonly registration: ToolRegistration;
    readonly args: Readonly<Record<string, unknown>>;
    /**
     * 只有下面 `ownedTools` 点了名的那几样才有：**这一笔由副作用的主人
     * 送进链**，本块不另起一笔，只把外面这一层知道的事递下来。见
     * `EffectGate`。
     */
    readonly gate?: EffectGate;
    /** 这一次该停的时候通知真正动手的那一位。 */
    readonly abort?: ToolAbort;
    /**
     * 谁在要。普通提问不另造一笔 Effect，归属仍从执行层现取。
     */
    readonly origin?: EffectOrigin;
    /**
     * 把「等人」套进这一次调用的期限：停表、等人、再开表。
     * 没有全局定时器，也不轮询私有 map。
     */
    readonly waitForInput?: <T>(work: Promise<T>) => Promise<T>;
    /** Collect a committed child result only after the original dispatch receipt is closed. */
    readonly afterDispatch?: (collect: () => Promise<string>) => void;
    /** 问题打开后、开始等之前。同步处理器里立刻回答也不会丢。 */
    readonly onQuestion?: (question: InputQuestion) => void;
    /** 问题落定后、把结果交回模型之前（回答、过期、取消都算）。 */
    readonly onQuestionClosed?: (closed: InputQuestionClosed) => void;
    /** Run / 公开调用的取消。等人时结束这笔等待。 */
    readonly signal?: AbortSignal;
    /**
     * **只在 SDK 为一次写后检查问执行器时才有**（包里标了 `afterWriteCheck` 的那一样）：这一次检查是谁。由 SDK 填，不来自
     * 模型的参数；模型直接调这个工具时没有它。
     */
    readonly afterWriteCheck?: {
      /**
       * 这一次检查那条命令的 `operationKey`，和它的审查资源（`workspace-command`）上的一字不差；
       * `isAfterWriteCheckOperationKey` 认它。执行器回 `unchecked` 时没有那张审查卡。
       */
      readonly operationKey: string;
      /**
       * 触发它的那次写入的 callId；检查回执存在 `afterWriteCheckReceiptKey(writeCallId)`。脚本和配方里的写入没有
       * callId，也就没有这一栏和那张回执。
       */
      readonly writeCallId?: string;
    };
  }): Promise<ToolProduct>;
  /**
   * 这个执行器**把哪几样交给它们的主人去做**。
   *
   * 门要跟着真正动手的那一位。内置执行器把写文件交给工作区，那一笔就
   * 该由工作区送进链——它送的是路径，而路径才是硬拒绝名单和路径规则
   * 比得上的形状。
   *
   * 换了执行器就不同了：**副作用去哪儿只有它自己知道**。不点名就是门
   * 留在经纪人这一层，按工具名过——换执行器换的是「怎么执行」，不是
   * 「要不要过门」。**不点名是安全的那一侧**：宁可按工具名过一道门，
   * 不能一道都不过。
   */
  readonly ownedTools?: readonly string[];
  /**
   * 这个执行器是不是内置提问者。
   *
   * 点了名、而且登记仍是普通提问（`user-visible` 的 `ask-user`）才跳过
   * Effect：钩子和 Host 复核仍走，但不造 awaiting-approval。没点名就是
   * 普通执行器——名字碰巧相同不能免过门。
   */
  readonly asksUser?: true;
}

export interface ToolInvoker {
  /**
   * 核对名字、版本、形状和本 Run 允许集。**不对则调用次数为零。**
   * 需要过门的工具在这里准备成一笔 effect，真正等人走副作用链。
   */
  invoke(input: {
    readonly request: ToolCallRequest;
    readonly run: ToolRunner;
    readonly recheck: HostRecheck;
    /** 普通输入的作用域复核；缺失时内置提问不可用，不生成 Effect。 */
    readonly recheckInput?: () => boolean | Promise<boolean>;
    readonly now: ClockReading;
    /**
     * 这一笔落到「等人」上了。
     *
     * 给了就**停下来等**——调用方拿它去发事件、画审批界面。不给就
     * 保持老行为：`dispatch` 因为未授权抛错。
     */
    readonly onAwaiting?: (effect: Effect) => void;
    /**
     * 普通提问打开后。**不是 awaiting-approval**，也不为此造一笔 Effect。
     */
    readonly onAwaitingInput?: (question: InputQuestion) => void;
    /** 普通提问落定后（回答 / 过期 / 取消），把结果交回模型之前。 */
    readonly onAwaitingInputClosed?: (closed: InputQuestionClosed) => void;
    /** 这一次 Run 的取消信号。等人时停住原链。 */
    readonly signal?: AbortSignal;
  }): Promise<ToolObservation>;
  /** 同一轮并行调多个。超上限失败。 */
  invokeAll(input: {
    readonly requests: readonly ToolCallRequest[];
    readonly run: ToolRunner;
    readonly recheck: HostRecheck;
    readonly recheckInput?: () => boolean | Promise<boolean>;
    readonly now: ClockReading;
  }): Promise<readonly ToolObservation[]>;
  /** Run 结束之后迟到的观察不写进来。 */
  close(): void;
  /**
   * 这个名字在这一跑冻住的目录里是哪一份登记。**只读**——循环用它判
   * 「不改世界的那一档」能不能在流还没结束时就开跑。没有就是 `undefined`。
   */
  registrationOf?(name: string): ToolRegistration | undefined;
}

/**
 * 「本层没意见」。给有主人的那几样当钩子地板用。
 *
 * `reason` 必须是 `tightening` 认得的那三种放行之一——不然这句「没意见」
 * 转一圈回来会变成一句收紧。
 */
const NO_OPINION: PolicyDecision = Object.freeze({
  outcome: "allow",
  reason: "rule-allow",
  why: "The owner of this side effect decides; no rule here names this tool.",
});

/** One storage segment, short enough to sit after the parent run's key. */
const IDEMPOTENCY_KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$/;

function requiredNames(parameters: Readonly<Record<string, unknown>>): readonly string[] {
  const required = (parameters as { required?: unknown }).required;
  return Array.isArray(required) ? required.filter((name): name is string => typeof name === "string") : [];
}

function allowedNames(parameters: Readonly<Record<string, unknown>>): readonly string[] | undefined {
  const properties = (parameters as { properties?: unknown }).properties;
  if (typeof properties !== "object" || properties === null) {
    return undefined;
  }
  const closed = (parameters as { additionalProperties?: unknown }).additionalProperties === false;
  return closed ? Object.keys(properties) : undefined;
}

export function createToolInvoker(input: {
  /**
   * **冻住的那一份**，不是活的登记表。
   *
   * 拿活的会让同一轮里前一个工具用旧形状、后一个用新形状，而模型
   * 看到的 schema 只有一份。冻在开跑那一刻。
   */
  readonly catalog: FrozenToolCatalog;
  readonly effects: EffectChain;
  readonly resources: ResourceStore;
  /** 本 Run 的允许集。闭集里不可用的项在这里就不会出现。 */
  readonly allowed: readonly SystemToolAvailability[];
  /**
   * 观察回灌多少就截断。**先截断并标明**，不塞爆父消息。
   *
   * 换一个场景这个数会变：看构建日志要 500 行，问一句 50 行就够。
   * 所以它是配置，不是模块里的一个写死的数。
   */
  readonly observation: ObservationLimits;
  /**
   * 每次调用的一次性号。**`none` 档的工具靠它区分两次调用。**
   *
   * 不给的话，两个参数一样的 `none` 工具会算出同一个指纹，于是第二次
   * 撞上派出栅栏——而 `none` 的意思恰恰是「每次都是新的一笔」。
   */
  readonly newNonce: () => string;
  /**
   * 钩子总线。**不装就是次数为零，功能仍可用。**
   *
   * 钩子挂在这里而不是另开一条链：一件必须发生的检查，只有和真正的
   * 执行走同一条路，才谈得上「到点一定会响」。
   */
  readonly hooks?: HookBus;
  /**
   * 把这一步的窗口图交给 Host 暂存，回一个能绑上模型调用的引用。
   * 不给的话，带图的那一步停住，不改成每一步都发图。
   */
  readonly holdWindowPicture?: (bytes: Uint8Array) => Promise<ExactRef<"resource">>;
  /**
   * 这一笔是谁提的。**每次过门现取**，不在构造时冻住——同一条 Run 里
   * 接管之后就换人了，冻住的话之后每一笔待批都记着上一个角色的名字。
   *
   * 不给就是不记归属（没接线的调用方照常过门）。
   */
  readonly origin?: () => EffectOrigin | undefined;
  /**
   * Arguments that name something the runtime can check (such as a subagent's character) are checked here,
   * before any review: otherwise the person approves a call that can only fail afterwards.
   */
  readonly precheck?: (name: string, args: Readonly<Record<string, unknown>>) => void;
}): ToolInvoker {
  let closed = false;

  const resolve = (request: ToolCallRequest): { registration: ToolRegistration } => {
    // 闭集里的项即使不可用也**在场**：所以先按名字找，找到但不可用时
    // 报「不可用」，而不是报「不存在」。
    const system = input.allowed.find((entry) => entry.name === request.name);
    if (system !== undefined && !system.available) {
      throw createPrologueError(
        "TOOL_UNAVAILABLE",
        `The "${request.name}" tool exists but is unavailable: ${system.unavailableBecause}.`,
      );
    }
    const registration =
      input.catalog.get(request.name, request.version) ?? (system?.available ? system.registration : undefined);
    if (registration === undefined) {
      /*
       * 找不到之前，先问一句「是不是登记着但这一轮不可调」。
       *
       * 目录里的工具（场景包贡献的那几样就是）停用之后，冻住的那一份
       * 里没有它——但它**不是不存在**。直接报「没有这个名字」的话，
       * 模型会以为自己记错了，换个拼法再试一遍；而人看到的是一个凭空
       * 消失的工具。
       */
      const held = input.catalog.unavailable(request.name);
      if (held !== undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          `The "${request.name}" tool exists but is unavailable: ${held}.`,
        );
      }
      // 未知名字在目录里就是没有。
      throw createPrologueError("TOOL_UNKNOWN", `There is no tool named "${request.name}".`);
    }
    if (request.version !== undefined && registration.version !== request.version) {
      throw createPrologueError("TOOL_UNKNOWN", `No "${request.name}" tool at version ${request.version}.`);
    }
    return { registration };
  };

  const checkArgs = (registration: ToolRegistration, args: Readonly<Record<string, unknown>>): void => {
    for (const name of requiredNames(registration.parameters)) {
      if (args[name] === undefined) {
        throw createPrologueError(
          "TOOL_ARGUMENTS_INVALID",
          `The "${registration.name}" tool requires "${name}".`,
        );
      }
    }
    /*
     * **幂等键会成为存储地址的一段。** 不合法的键若放过去，要等到落盘才被拒——那时人已经批准了这次
     * 调用，得到的却是一次失败。在进审查之前就拒，模型当场改一个键重来。
     */
    const key = args.idempotencyKey;
    const properties = (registration.parameters as { properties?: Record<string, unknown> }).properties;
    if (typeof key === "string" && properties !== undefined && "idempotencyKey" in properties && !IDEMPOTENCY_KEY.test(key)) {
      throw createPrologueError(
        "TOOL_ARGUMENTS_INVALID",
        `The "${registration.name}" tool needs an idempotencyKey of 1–48 letters, digits, dots, dashes or underscores, starting with a letter or digit.`,
      );
    }
    const allowed = allowedNames(registration.parameters);
    if (allowed !== undefined) {
      const extra = Object.keys(args).filter((name) => !allowed.includes(name));
      if (extra.length > 0) {
        throw createPrologueError(
          "TOOL_ARGUMENTS_INVALID",
          `The "${registration.name}" tool does not accept: ${extra.join(", ")}.`,
        );
      }
    }
  };

  /** 超限的部分发布成资源，事件里只留引用。 */
  const observe = (registration: ToolRegistration, body: string): ToolObservation => {
    const lines = body.split("\n");
    const tooManyLines = lines.length > input.observation.maxLines;
    const bytes = new TextEncoder().encode(body);
    const tooBig = bytes.byteLength > input.observation.maxBytes;
    if (!tooManyLines && !tooBig) {
      return {
        toolName: registration.name,
        text: body,
        truncated: false,
        resourceRef: undefined,
        untrusted: true,
      };
    }

    const stage = input.resources.stage({
      mediaKind: "text",
      byteLength: bytes.byteLength,
      label: `${registration.name} observation`,
    });
    stage.write(bytes);
    const handle = stage.publish();

    const head = tooManyLines ? lines.slice(0, input.observation.maxLines).join("\n") : body;
    const clipped = new TextDecoder().decode(
      new TextEncoder().encode(head).subarray(0, input.observation.maxBytes),
    );
    return {
      toolName: registration.name,
      // 明说截断过了。不标就等于骗消费方这是全部。
      text: `${clipped}\n…(truncated; full output is in resource ${handle.ref.id})`,
      truncated: true,
      resourceRef: handle.ref,
      untrusted: true,
    };
  };

  /** 工具回的是字，或字加一张窗口图。图不是 PNG、或放不进资源，这一步就停，不改成每步都发图。 */
  const finishObservation = async (
    registration: ToolRegistration,
    produced: ToolProduct,
  ): Promise<ToolObservation> => {
    const text = typeof produced === "string" ? produced : produced.text;
    const image = typeof produced === "string" ? undefined : produced.image;
    const observed = observe(registration, text);
    if (image === undefined) return observed;
    assertWindowPng(image);
    const hold = input.holdWindowPicture;
    if (hold === undefined) {
      throw createPrologueError(
        "RESOURCE_NOT_PUBLISHED",
        "This step's window picture could not be attached, so the turn stops without sending a picture on every step.",
      );
    }
    return { ...observed, imageRef: await hold(image) };
  };

  /** 终态回执按回放键记着。**回放只回原回执，不重跑。** */
  const replayed = new Map<string, ToolObservation>();

  /**
   * 派出之后的钩子。**成功或失败都响。**
   *
   * 它的处置**不改结果**：这一下已经做完了，钩子这时候说「不许」也
   * 收不回来。所以只投递，不看它回什么。
   */
  const fireAfter = async (
    registration: ToolRegistration,
    args: Readonly<Record<string, unknown>>,
    ok: boolean,
  ): Promise<void> => {
    if (input.hooks === undefined) {
      return;
    }
    await input.hooks
      .fire(
        { event: "tool-after", toolName: registration.name, input: { ...args, ok } },
        { outcome: "allow", reason: "rule-allow" },
      )
      // 钩子自己挂了不改这一下的结果——它已经做完了。
      .catch(() => undefined);
  };

  const one = async (
    request: ToolCallRequest,
    run: ToolRunner,
    recheck: HostRecheck,
    now: ClockReading,
    onAwaiting?: (effect: Effect) => void,
    onAwaitingInput?: (question: InputQuestion) => void,
    signal?: AbortSignal,
    recheckInput?: () => boolean | Promise<boolean>,
    onAwaitingInputClosed?: (closed: InputQuestionClosed) => void,
  ): Promise<ToolObservation> => {
    if (closed) {
      // 迟到的观察不写进已经结束的 Run。
      throw createPrologueError("TOOL_OBSERVATION_LATE", "This run already finished; the observation is late.");
    }
    const { registration } = resolve(request);
    checkArgs(registration, request.args);
    input.precheck?.(registration.name, request.args);

    /*
     * 谁在要，加上**这一次**是哪次调用、哪次模型调用。
     *
     * 两个编号从请求上来，请求是循环按自己手里的事实填的，不读工具参数。没有归属底座（`input.origin` 没接线
     * 或此刻没有 Run）就整个不记：只有两个编号、没有 Run 的归属认不出是谁的。
     * 编号不合 `isOriginStamp`（空串，或长过 `ORIGIN_STAMP_CHARS`：服务商给的 id 不归我们管）就不盖那一项，调用照常往下走。
     * 链收归属用的是同一个判据，所以引擎自己盖出来的归属不会被自己拒绝，也不会让一次工具调用因此失败。
     *
     * 钩子、策略求值、提问和副作用链各自调一次 `originNow()`：**用的是同一个取法，不是同一份快照**。每次现取——
     * `step` 是现看板的，板在这几次之间变了（例如这一跑刚把自己的那一步报成 `blocked`），几处看到的 `step` 可能不同；
     * `character` 以前就是这样（接管发生在中途）。每一处记下的都是它自己那一刻的事实。
     */
    const originNow = (): EffectOrigin | undefined => {
      const base = input.origin?.();
      if (base === undefined) {
        return undefined;
      }
      const toolCall = isOriginStamp(request.callId) ? request.callId : undefined;
      const modelCall = isOriginStamp(request.modelCallId) ? request.modelCallId : undefined;
      return toolCall === undefined && modelCall === undefined
        ? base
        : {
            ...base,
            ...(toolCall === undefined ? {} : { toolCall }),
            ...(modelCall === undefined ? {} : { modelCall }),
          };
    };

    // Read effects need no mutation approval, but App data-scope hooks still
    // apply. Skipping these leaks another session's board through board-read.
    if (registration.effectKind === "safe-read") {
      const origin = originNow();
      const decision = input.effects.evaluate({ kind: "safe-read", subject: { what: "tool", name: registration.name, input: JSON.stringify(request.args) },
        summary: registration.name, inputFingerprint: registration.name,
        ...(origin === undefined ? {} : { origin }) });
      if (decision.outcome === "deny" && decision.reason !== "default-deny") {
        throw createPrologueError("EFFECT_NOT_AUTHORIZED", `Policy blocked "${registration.name}". Nothing was read.`);
      }
      let args = request.args;
      if (input.hooks !== undefined) {
        const origin = originNow();
        const hooked = await input.hooks.fire({ event: "tool-before", toolName: registration.name, input: args,
          ...(origin === undefined ? {} : { origin }) }, { outcome: "allow", reason: "rule-allow" });
        if (hooked.outcome === "later") throw createPrologueError("HOOK_DEFERRED", `A hook deferred "${registration.name}"; nothing was read.`);
        if (hooked.outcome !== "allow") {
          const note = hooked.notes.find(note => note.kind === "deny" || note.kind === "failed" || note.kind === "ask");
          throw createPrologueError("EFFECT_NOT_AUTHORIZED", `Hook blocked "${registration.name}": ${note?.why ?? "This read requires authorization unavailable on the read-only path"}. Nothing was read.`);
        }
        if (hooked.rewritten !== undefined) { args = hooked.rewritten as Readonly<Record<string, unknown>>; checkArgs(registration, args); }
      }
      return await finishObservation(registration, await run({ registration, args, ...(request.callId === undefined ? {} : { callId: request.callId }) }));
    }

    /*
     * 幂等回放**按声明的档位**分：
     *
     * - `pure`：同参数同结果，回放是白拿的。
     * - `caller-key`：调用方明说「这是同一次」，按那把钥匙回放。
     * - `none`：**每次都是新的一笔**，不回放。
     *
     * 三档混成一个的话，`none` 的工具连第二次都调不了：两次参数一样
     * 就算出同一个指纹，于是第二次撞派出栅栏——而那正是 `none` 不该
     * 有的行为。
     */
    const replayKey = replayKeyFor(registration, request);
    if (replayKey !== undefined) {
      const held = replayed.get(replayKey);
      if (held !== undefined) {
        // **回原回执**，不重跑。报「已经派出过了」是给「同一笔被重试」
        // 用的，不是给「调用方明说这是同一次」用的。
        return held;
      }
    }

    const proposalFor = (args: Readonly<Record<string, unknown>>): EffectProposal => {
      // 谁在要。**每次现取**：这一轮之前接管过的话，要的是新那个人。
      const origin = originNow();
      return {
        kind: registration.effectKind,
        // 输入一起带上，`Tool(内容模式)` 那类规则要拿它来匹配。
        subject: {
          what: "tool",
          name: registration.name,
          input: JSON.stringify(Object.fromEntries(Object.entries(args).sort())),
        },
        summary: `${registration.name} with ${Object.keys(args).sort().join(", ") || "no arguments"}`,
        ...(origin === undefined ? {} : { origin }),
        /*
         * 指纹要和回放键**说同一件事**。
         *
         * - `pure`：参数就是身份，不加东西。
         * - `caller-key`：加上那把钥匙；**没给钥匙就是每次都新**（加一次性号）。
         * - `none`：每次都新，加一次性号。
         *
         * 两层说不一样的话，`caller-key` 换了钥匙的第二次会撞上派出栅栏
         * ——回放说「这是另一笔」，栅栏说「这是同一笔」。
         *
         * **归属不进来。** 同一笔动作换个角色提仍是同一笔，而这里答的
         * 是「这是不是同一笔」。
         */
        inputFingerprint:
          `${registration.name}@${registration.version}:${JSON.stringify(Object.entries(args).sort())}` +
          discriminator,
      };
    };

    /** 指纹里那一截「这是不是同一笔」。见下面 `inputFingerprint`。 */
    const discriminator =
      registration.idempotency === "pure"
        ? ""
        : registration.idempotency === "caller-key" && request.idempotencyKey !== undefined
          ? `:key:${request.idempotencyKey}`
          : `:${input.newNonce()}`;
    /*
     * 有主人、而且这一次真的走主人：**主人自己送进链**，本块不另起
     * 一笔。两层各准备一笔的话，人批的就不是执行的那笔——一层看到的
     * 是「叫 write 的工具」，另一层看到的是「notes.md 这条路径」。
     *
     * 换了执行器的那一次不算：那时副作用去哪儿本块看不见，门就留在
     * 本块。
     */
    const ownerGated =
      registration.gate === "owner" && run.ownedTools?.includes(registration.name) === true;

    let args = request.args;
    // 钩子在**策略地板之上**加严。所以先纯求值拿到地板——不先准备一笔
    // 再取消，那会在账上留下一条从没打算做的动作。
    let restrict: PolicyOutcome | undefined = ownerGated
      ? input.effects.restriction(proposalFor(args))
      : undefined;
    if (input.hooks !== undefined) {
      const ruled = input.effects.evaluate(proposalFor(args));
      /*
       * 有主人的那几样，本块这一层的结论**只当加严用**。
       *
       * 「没有哪条规则提到这个工具名」是没意见，不是拒绝。直接把它当
       * 地板递给钩子的话，一套只按路径写的规则会把每一次写都拒掉——
       * 而真正该判这一笔的是路径那一层。
       */
      const floor: PolicyDecision = ownerGated && tightening(ruled) === undefined ? NO_OPINION : ruled;
      /*
       * 归属**和这一笔副作用用的是同一份**。
       *
       * 两处各算各的话，钩子看到的「谁在要」会和人点头时看到的那个
       * 对不上——而这两句话必须是同一句。
       */
      const hookOrigin = originNow();
      const hooked = await input.hooks.fire(
        {
          event: "tool-before",
          toolName: registration.name,
          input: args,
          ...(hookOrigin === undefined ? {} : { origin: hookOrigin }),
        },
        floor,
      );
      if (hooked.rewritten !== undefined) {
        // 改写了输入。**旧批准作废**——新内容有新指纹，所以它是新的一笔，
        // 而不是「同一笔换了参数」。
        args = hooked.rewritten as Readonly<Record<string, unknown>>;
        checkArgs(registration, args);
      }
      if (hooked.outcome === "deny") {
        /*
         * 挡住了。**执行次数为零**，而且理由留在错误里可审计。
         *
         * **说清是谁挡的。** 没装钩子时 `fire` 直接把策略地板的结论
         * 返回来——一律写成「钩子挡的」，会把人送去查一堆他从没注册过
         * 的钩子，而真正的原因在策略那边。
         */
        const note = hooked.notes.find((one) => one.kind === "deny" || one.kind === "failed");
        const blocker = note === undefined || note.id === "policy" ? "Policy" : `Hook "${note.id}"`;
        throw createPrologueError(
          "EFFECT_NOT_AUTHORIZED",
          `${blocker} blocked "${registration.name}": ` +
            (note?.why ?? floor.why ?? `the decision was "${floor.reason}"`) +
            ". Nothing was executed.",
        );
      }
      if (hooked.outcome === "later") {
        // **稍后求值不是允许。** 会话在此暂停，下次续跑再问钩子。
        throw createPrologueError(
          "HOOK_DEFERRED",
          `A hook deferred "${registration.name}"; this is neither an approval nor a denial.`,
        );
      }
      /*
       * 钩子改写过输入的话，本块那一层要**照新输入再判一次**——
       * `Tool(write, 内容模式)` 那类规则匹配的正是内容。
       *
       * 合并只往严的方向走：一层把另一层的收紧抹掉的话，两层里就有
       * 一层白说了。
       */
      restrict = ownerGated
        ? stricter(hooked.outcome, input.effects.restriction(proposalFor(args)))
        : hooked.outcome;
    }

    /*
     * **登记的超时真的掐死这一次**，但**等人的那一段不算**。
     *
     * 三十秒说的是「这一下要跑多久」，不是「人要想多久」。不停表的话，
     * 主人在里面等人批的那几样，每一次都会在人点头之前先超时。
     */
    const abort = createToolAbort();
    const deadline = toolDeadline(registration.timeoutMs, registration.name, () => abort.fire());
    const waitForInput = async <T>(work: Promise<T>): Promise<T> => {
      deadline.pause();
      try {
        return await work;
      } finally {
        deadline.resume();
      }
    };

    /** 停下来等人：发事件、停表、等它落定。 */
    const waitForApproval = async (waiting: Effect, at: ClockReading): Promise<Effect> => {
      /*
       * **引擎在这里停住。**
       *
       * 不等的话，`dispatch` 会因为「还没授权」抛错，而循环会把它当成
       * 一次工具失败喂回模型——人还没点，模型已经收到「你的工具挂了」
       * 并接着往下干。那不是「等人」，那是把询问当成了拒绝。
       */
      onAwaiting?.(waiting);
      deadline.pause();
      try {
        return await input.effects.whenSettled(waiting.ref, at, signal);
      } finally {
        deadline.resume();
      }
    };

    let body: ToolProduct = "";
    let collectResult: (() => Promise<string>) | undefined;
    const afterDispatch = (collect: () => Promise<string>): void => { collectResult = collect; };
    try {
      /*
       * 普通提问不是一笔要批准的副作用。为它准备 Effect 只会多出
       * 虚构的 awaiting-approval。问答授权永远是 false。
       *
       * 这不是「叫这个名字就免过门」：钩子改写/拒绝和 Host 复核仍走。
       * 只有内置提问者 + 仍是 user-visible 的 ask-user 才走这条；同名
       * 自定义突变登记或没点名的执行器，门留在经纪人这一层。
       */
      const builtinQuestion =
        run.asksUser === true &&
        registration.name === "ask-user" &&
        registration.effectKind === "user-visible";
      if (builtinQuestion) {
        const origin = originNow();
        const decided = input.effects.evaluate(proposalFor(args));
        if (decided.outcome === "deny") {
          throw createPrologueError(
            "POLICY_DENIED",
            `Policy blocked "${registration.name}": ${decided.why}. Nothing was executed.`,
          );
        }
        if (recheckInput === undefined) {
          throw createPrologueError("TOOL_UNAVAILABLE", "Input scope recheck is not connected.");
        }
        const stillGood = await recheckInput();
        if (!stillGood) {
          throw createPrologueError(
            "POLICY_DENIED",
            "The Host rechecked current facts before dispatch and refused; nothing was executed.",
          );
        }
        body = await deadline.race(
          run({
            registration,
            args,
            ...(request.callId === undefined ? {} : { callId: request.callId }),
            abort,
            waitForInput,
            afterDispatch,
            ...(origin === undefined ? {} : { origin }),
            ...(onAwaitingInput === undefined ? {} : { onQuestion: onAwaitingInput }),
            ...(onAwaitingInputClosed === undefined ? {} : { onQuestionClosed: onAwaitingInputClosed }),
            ...(signal === undefined ? {} : { signal }),
          }),
        );
      } else if (ownerGated) {
        /*
         * 主人准备那一笔，本块只递这几件**只有它知道**的事：谁在要、
         * 本块那一层想不想收得更紧、以及该问人时怎么停下来等
         * （停哪条循环是本块的事，链不认识循环）。
         *
         * 登记的超时是「这一下要跑多久」，不是审批期限。不塞进 gate；
         * 链用自己的默认，主人仍可显式写 `approvalTtlMs`。
         */
        const origin = originNow();
        const gate: EffectGate = {
          ...(restrict === undefined ? {} : { restrict }),
          ...(origin === undefined ? {} : { origin }),
          ...(onAwaiting === undefined ? {} : { awaitApproval: waitForApproval }),
        };
        body = await deadline.race(run({ registration, args, gate, abort, waitForInput, afterDispatch, ...(request.callId === undefined ? {} : { callId: request.callId }) }));
      } else {
        let effect = await input.effects.prepare(proposalFor(args), now, restrict);
        if (effect.state === "awaiting-approval" && onAwaiting !== undefined) {
          effect = await waitForApproval(effect, now);
        }
        await input.effects.dispatch(effect.ref, {
          recheck,
          run: async () => {
            body = await deadline.race(run({ registration, args, abort, waitForInput, afterDispatch, ...(request.callId === undefined ? {} : { callId: request.callId }) }));
          },
        });
      }
      // Dispatch has its own durable receipt now. Waiting for the already
      // running child is observation, not another side effect or dispatch lease.
      if (collectResult !== undefined) {
        deadline.clear();
        body = await collectResult();
      }
    } catch (error) {
      /*
       * 失败也是终态，也要记。
       *
       * 不记的话，同一把钥匙再来一次会真的再跑一遍——而调用方明说
       * 的是「这是同一次」，不是「再来一次」。
       */
      if (replayKey !== undefined) {
        replayed.set(replayKey, failedObservation(request, error));
      }
      // **成功或失败之后钩子必响。** 只在成功那条路上响，等于让
      // 「记一笔审计」这类钩子在出错时静默丢掉。
      await fireAfter(registration, args, false);
      throw error;
    } finally {
      deadline.clear();
    }
    const observed = await finishObservation(registration, body);
    if (replayKey !== undefined) {
      replayed.set(replayKey, observed);
    }
    await fireAfter(registration, args, true);
    return observed;
  };

  return {
    async invoke({ request, run, recheck, recheckInput, now, onAwaiting, onAwaitingInput, onAwaitingInputClosed, signal }): Promise<ToolObservation> {
      return one(request, run, recheck, now, onAwaiting, onAwaitingInput, signal, recheckInput, onAwaitingInputClosed);
    },

    registrationOf(name: string): ToolRegistration | undefined {
      // 和 `resolve` 同一条找法：目录里的先，闭集里的后；闭集里不可用的不算。
      const system = input.allowed.find((entry) => entry.name === name);
      return input.catalog.get(name) ?? (system?.available ? system.registration : undefined);
    },

    async invokeAll({ requests, run, recheck, recheckInput, now }): Promise<readonly ToolObservation[]> {
      if (requests.length > input.catalog.limits.maxParallel) {
        throw createPrologueError(
          "TOOL_PARALLEL_LIMIT",
          `A turn may request at most ${input.catalog.limits.maxParallel} tools in parallel.`,
        );
      }
      const waves = intoWaves(requests, (name) => input.catalog.get(name));
      const observed: ToolObservation[] = [];
      for (const [index, wave] of waves.entries()) {
        /*
         * **一波之内并行，波与波之间串行。**
         *
         * 同一把锁的两个调用排在不同波，所以「写同一个文件」不会两个
         * 一起飞——单一写主人是笼子，不是调度器的偏好。
         */
        const settled = await Promise.allSettled(
          wave.map((request) => one(request, run, recheck, now, undefined, undefined, undefined, recheckInput)),
        );
        for (const [k, result] of settled.entries()) {
          observed.push(
            result.status === "fulfilled"
              ? result.value
              : failedObservation(wave[k] as ToolCallRequest, result.reason),
          );
        }
        if (settled.some((result) => result.status === "rejected")) {
          /*
           * **一个失败只取消还没派出的兄弟。**
           *
           * 这一波里已经飞出去的照常收口（它们的结果在上面），后面几波
           * 一个都不发——给它们一条「没派出」的占位，好让模型不对着一
           * 个悬空的工具请求说话。
           */
          for (const later of waves.slice(index + 1).flat()) {
            observed.push(neverDispatched(later));
          }
          break;
        }
      }
      return observed;
    },

    close(): void {
      closed = true;
    },
  };
}

/**
 * 这次调用的锁键。**同一把锁的两个调用不能同波。**
 *
 * `undefined` 表示谁也不锁——纯读那一类，随便并行。
 */
function lockKeyOf(
  request: ToolCallRequest,
  registration: ToolRegistration | undefined,
): string | undefined {
  const on = registration?.lockOn;
  if (on === undefined || on.length < 1) {
    return undefined;
  }
  if (on.includes("*")) {
    // 锁整个工作区：跑命令那一类，它能动任何东西。
    return "*";
  }
  // 参数值组成锁键：写两个不同文件可以同波，写同一个必须分波。
  return `${request.name}:${JSON.stringify(on.map((key) => request.args[key] ?? null))}`;
}

/**
 * 按锁键切波。
 *
 * 贪心：按模型给的顺序走，每一个放进**第一个不撞锁的波**。这样不撞
 * 锁的尽量同波，撞锁的按原顺序排开——排开的顺序是模型请求的顺序，
 * 不是我们挑的。
 */
export function intoWaves(
  requests: readonly ToolCallRequest[],
  lookup: (name: string) => ToolRegistration | undefined,
): readonly (readonly ToolCallRequest[])[] {
  const waves: ToolCallRequest[][] = [];
  const locks: Set<string>[] = [];
  for (const request of requests) {
    const key = lockKeyOf(request, lookup(request.name));
    if (key === undefined) {
      // 不锁的一律进第一波。
      if (waves.length < 1) {
        waves.push([]);
        locks.push(new Set());
      }
      (waves[0] as ToolCallRequest[]).push(request);
      continue;
    }
    let at = waves.findIndex((_, index) => !(locks[index] as Set<string>).has(key));
    if (at < 0) {
      at = waves.length;
      waves.push([]);
      locks.push(new Set());
    }
    (waves[at] as ToolCallRequest[]).push(request);
    (locks[at] as Set<string>).add(key);
  }
  return waves;
}

/** 这一次飞出去了但挂了。**观察里说清是哪一类失败**，不含密钥。 */
function failedObservation(request: ToolCallRequest, error: unknown): ToolObservation {
  const mapped = errorFromUnknown(error);
  return Object.freeze({
    toolName: request.name,
    text: `${mapped.code}: ${mapped.safeMessage}`,
    truncated: false,
    resourceRef: undefined,
    untrusted: true,
  });
}

/**
 * 这一次**压根没派出**。
 *
 * 兄弟里有人挂了，后面几波就不发了。但不能什么都不说——续跑会对着
 * 一个悬空的工具请求说话，而模型分不出「没做」和「做了没回话」。
 */
function neverDispatched(request: ToolCallRequest): ToolObservation {
  return Object.freeze({
    toolName: request.name,
    text:
      "TOOL_NOT_DISPATCHED: a sibling tool in this turn failed, so this one was never dispatched. " +
      "Nothing ran.",
    truncated: false,
    resourceRef: undefined,
    untrusted: true,
  });
}

/**
 * 这次调用的回放键。`undefined` = **不回放**。
 *
 * `pure` 按参数：同参数同结果，回放是白拿的。
 * `caller-key` 按调用方给的钥匙：他明说了「这是同一次」。
 * `none` 不回放：每次都是新的一笔。
 */
function replayKeyFor(
  registration: ToolRegistration,
  request: ToolCallRequest,
): string | undefined {
  const stamp = `${registration.name}@${registration.version}`;
  if (registration.idempotency === "pure") {
    return `${stamp}:${JSON.stringify(Object.entries(request.args).sort())}`;
  }
  if (registration.idempotency === "caller-key") {
    // 声明了要钥匙却没给，就没有回放这回事——**不拿参数替他编一把**。
    return request.idempotencyKey === undefined ? undefined : `${stamp}:key:${request.idempotencyKey}`;
  }
  return undefined;
}

/**
 * 给一次工具执行套上它登记的表。
 *
 * **超时算这一次失败，不算它成功。** 一个跑不完的工具和一个报错的
 * 工具是同一回事；当成成功会让模型收到一段空观察还以为做完了。
 */
/**
 * 登记的超时。**可以停表**——等人的那一段不算在里面。
 *
 * 有主人的那几样在 `run` 里面等人（人批的必须是执行的那笔，所以门在
 * 主人那儿）。不停表的话，一个三十秒的工具超时会在人点头之前先炸，
 * 而那个数说的是「这一下要跑多久」。
 */
function createToolAbort(): ToolAbort & { fire(): Promise<void> } {
  let requested = false;
  const listeners = new Set<() => void | Promise<void>>();
  return {
    requested: () => requested,
    subscribe(listener) {
      listeners.add(listener);
      if (requested) {
        // 已经响过：补一次通知，但不再挡住已经交出的超时结果。
        try {
          void Promise.resolve(listener()).catch(() => undefined);
        } catch {
          // 同步抛错不改已经发出的停止意图。
        }
      }
      return () => {
        listeners.delete(listener);
      };
    },
    async fire() {
      if (requested) {
        return;
      }
      requested = true;
      const jobs = [...listeners].map((listener) => {
        try {
          return Promise.resolve(listener());
        } catch (error) {
          return Promise.reject(error);
        }
      });
      await Promise.allSettled(jobs);
    },
  };
}

function toolDeadline(
  ms: number,
  name: string,
  onFire?: () => void | Promise<void>,
): {
  race(work: Promise<ToolProduct>): Promise<ToolProduct>;
  pause(): void;
  resume(): void;
  clear(): void;
} {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let fired: ((reason: unknown) => void) | undefined;
  let deadlineFired = false;
  const timeoutError = (): ReturnType<typeof createPrologueError> =>
    createPrologueError(
      "TOOL_TIMEOUT",
      `The tool "${name}" did not finish within its registered ${ms}ms.`,
    );
  const rang = new Promise<never>((_, reject) => {
    fired = reject;
  });
  // 没人接的话，停表期间到点的那一下会变成未处理的拒绝。
  rang.catch(() => undefined);

  const arm = (): void => {
    timer = setTimeout(() => {
      // 意图立刻发出；结果要等已经登记的异步收尾。
      deadlineFired = true;
      void Promise.resolve()
        .then(() => onFire?.())
        .then(
          () => fired?.(timeoutError()),
          () => fired?.(timeoutError()),
        );
    }, ms);
    timer.unref?.();
  };
  const disarm = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };
  arm();

  return {
    race: (work) =>
      new Promise<ToolProduct>((resolve, reject) => {
        let settled = false;
        const finish = (apply: () => void): void => {
          if (settled) {
            return;
          }
          settled = true;
          disarm();
          apply();
        };
        let workError: unknown;
        void work.then(
          (value) => {
            // 期限已响：收尾期间成功返回也不能把这一次改成做成了。
            if (deadlineFired) {
              return;
            }
            finish(() => resolve(value));
          },
          (error) => {
            workError = error;
            if (deadlineFired) {
              /*
               * 期限已经表达过停止意图。未知先留下，等 `abort.fire`
               * 的异步 listener 走完，再经 `rang` 结算。这里立刻
               * finish 会让取消通知还没发出去，工具调用却已经终态。
               */
              return;
            }
            finish(() => reject(error));
          },
        );
        void rang.then(
          () => undefined,
          (error) => {
            if (isUnknownOutcome(workError)) {
              finish(() => reject(keepUnknownWithTimeout(workError, timeoutError())));
              return;
            }
            finish(() => reject(error));
          },
        );
      }),
    pause: disarm,
    // 停多久就往后推多久：重新上表，不补回停掉的那一段。
    resume: () => {
      if (timer === undefined && !deadlineFired) {
        arm();
      }
    },
    clear: disarm,
  };
}

function isUnknownOutcome(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "EFFECT_RECONCILE_REQUIRED"
  );
}

/**
 * 期限收尾期间已经产生的未知错误要留下来，并带上「是期限导致的」这句话。
 *
 * **不改码**：EffectChain 认的是 `EFFECT_RECONCILE_REQUIRED`，换成
 * `TOOL_TIMEOUT` 会把一次已派出的操作写成确定失败。
 */
function keepUnknownWithTimeout(error: unknown, timeout: ReturnType<typeof createPrologueError>) {
  const prior = isPrologueError(error)
    ? error.safeMessage
    : "The dispatched action has no final result.";
  return createPrologueError("EFFECT_RECONCILE_REQUIRED", `${prior} ${timeout.safeMessage}`);
}
