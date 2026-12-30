import type { ObservationSource } from "../../resource/core/index.js";
import {
  awaitWhileActive,
  createPrologueError,
  errorFromUnknown,
  isPrologueError,
  redactPublicText,
  sniffMediaType,
  stableStringify,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";
import { checkDeclaredPropertyTypes, isStrictlyTighterEffect, stripUndeclaredArgs } from "./args-schema.js";
import {
  createToolAbort,
  runDirectTimed,
  toolDeadline,
} from "./invoke-timers.js";
import {
  observeDispatchedWrites,
  stricter, tightening,
  type Effect,
  type EffectChain,
  type EffectGate,
  type LateOutcome,
  type EffectOrigin,
  type EffectProposal,
  originStamp,
  type HostRecheck,
  type PolicyDecision,
  type PolicyOutcome,
  type PolicySubject,
} from "../../effect-policy/core/index.js";
import { captureHookObserver, type HookBus } from "../../hooks/core/index.js";
import type { ResourceStore } from "../../resource/core/index.js";
import { validateDynamicToolRegistrations, type FrozenToolCatalog, type ToolCatalogLimits, type ToolRegistration } from "./catalog.js";
import { QUICK_SYSTEM_TOOLS, WORKSPACE_TOOL_NAMES, type SystemToolAvailability } from "./system.js";
import { concurrencySegments, runsConcurrently, toolPoolWidth } from "./concurrency.js";
import { clipHeadTail } from "./head-tail.js";

import { checkTimeoutWrite, isUnknownWriteError, ToolTimeout, verifiedUnknownWrite } from "./step-failure.js";

/** 窗口图认得的三种类型。模型请求里的 `image.mediaType` 就是这三个之一。 */
export type WindowPictureMediaType = "image/png" | "image/jpeg" | "image/webp";

const WINDOW_PICTURE_TYPES: readonly WindowPictureMediaType[] = ["image/png", "image/jpeg", "image/webp"];

/** 字符串是不是窗口图认得的类型。Agent 投影历史时用它收窄资源上记的类型。 */
export function windowPictureMediaType(mediaType: string | undefined): WindowPictureMediaType | undefined {
  return WINDOW_PICTURE_TYPES.find((one) => one === mediaType);
}

/**
 * 这一张窗口图能不能发：按头几个字节认（PNG / JPEG / WebP），不超过单图上限。
 * 不能发时回一句说给模型和事件账看的话（原因，不带字节）；这一步照常交字，不停这一轮。
 */
function windowPicture(bytes: Uint8Array, maxImageBytes = Infinity): { readonly mediaType: WindowPictureMediaType } | { readonly dropped: string } {
  const mediaType = windowPictureMediaType(sniffMediaType(bytes.subarray(0, 16)));
  if (mediaType === undefined) {
    return { dropped: "(window picture not sent: it is not a PNG, JPEG or WebP image; this step returns text only)" };
  }
  if (bytes.byteLength > maxImageBytes) {
    return {
      dropped: `(window picture not sent: it is ${String(bytes.byteLength)} bytes, over the ${String(maxImageBytes)}-byte limit for one picture; this step returns text only)`,
    };
  }
  return { mediaType };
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
  /** Structured matches from the system discovery tool. Never authority to invoke. */
  readonly toolReferences?: readonly string[];
  /** The operation returned but the full output or accompanying picture could not be stored. */
  readonly storageError?: "RESOURCE_CAPACITY_FULL" | "RESOURCE_LIMIT_EXCEEDED" | "RESOURCE_INTAKE_DENIED";
  readonly toolName: string;
  /** 有界的内联文本。超限的部分在 `resourceRef` 里。 */
  readonly text: string;
  readonly truncated: boolean;
  /** 完整正文的引用。只有超限时才有。 */
  readonly resourceRef: ExactRef<"resource"> | undefined;
  /**
   * 这次工具结果带给模型的图片引用，字节在协议派出时由 Host 填入。
   */
  readonly imageRef?: ExactRef<"resource">;
  /** Something dispatched on the way has no known end: this result does not say it is done, and it must not be repeated. */
  readonly unknownOutcome?: true;
  /** 提醒消费方：这段东西来自外部，是数据不是指令。 */
  readonly untrusted: true;
}

export interface ToolCallRequest {
  /**
   * Correlation, and the default replay key for a non-idempotent tool (with `modelCallId`); never permission.
   *
   * 它会被盖到这一笔副作用的归属上（`EffectOrigin.toolCall`），所以只能是模型回复里的 tool call id，
   * 不能从工具参数里读。
   *
   * 叫法：这是**工具调用**的编号，同一个值在 `EffectOrigin.toolCall`、`awaiting-input.origin.toolCall`、
   * `tool-result.callId` 上叫法各不相同；统一留给以后的命名清理，不改字段名。
   */
  readonly callId?: string;
  /**
   * 产生这次工具调用的那一次模型调用的编号：就是 `usage-recorded.callId`。**调用方（循环）填，不来自参数。**
   * 盖到归属上（`EffectOrigin.modelCall`）；脚本和配方里的步骤不是某次模型回复里的调用，没有它。
   * （事件上同一个值叫 `callId`，如 `usage-recorded.callId`、`steer-read.callId`；这里加了 `model` 前缀，
   * 因为同一个请求上的 `callId` 已经是工具调用。）
   */
  readonly modelCallId?: string;
  readonly name: string;
  readonly args: Readonly<Record<string, unknown>>;
  /**
   * 幂等钥匙。**非幂等工具（`idempotent` 不为 `true`）认它**；不给就按这次工具调用的编号认。
   *
   * 相同内容不重跑，实际内容改变则报告 RUNTIME_IDEMPOTENCY_CONFLICT。
   */
  readonly idempotencyKey?: string;
}

/** 一次工具调用该停了的通知：登记的期限到了，或这一跑被取消（含撤权停跑）。 */
export interface ToolAbort {
  readonly requested: () => boolean;
  subscribe(listener: () => void | Promise<void>): () => void;
}

/** 一次输入等待要公开的那几样。问卷题目走 Pending 公开读取，这里不复制。 */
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

/**
 * 工具回的是一段字；或一段字加这一步的窗口图（字节）；或一段字加一张**已经由 Host 暂存并发布**的图
 * （`imageRef`，字节不经 JavaScript，例如 `read-image` 从工作区吸入的那张）。两种图互斥。
 * 下一轮模型调用把图放进这一条工具结果；类型须是 PNG / JPEG / WebP，否则那一轮停下并说明。
 */
// Internal provenance follows a result, including replay, without becoming tool text or durable data.
// Only built-in, authorized executions can attach separate model data. It never
// becomes an enumerable field, part of a tool receipt, or an executor option.
interface ModelMaterial {
  readonly text: string;
  /** Request the same authorized observation lazily if only the model window is full. */
  readonly publish?: (allowed: () => boolean) => Promise<ExactRef<"resource">>;
}
const contextText = new WeakMap<object, ModelMaterial>();
export function withContextText<T extends object>(result: T, text: string): T {
  contextText.set(result, { text });
  return result;
}
export function contextTextOf(result: object): ModelMaterial | undefined {
  return contextText.get(result);
}

// Only the invoker can defer delivery. Direct runners deliver the full text
// to their caller, while an Agent still needs to publish its observation.
const pendingRead = Symbol("pending read");
interface ReadReceipt { confirm?: () => void }

export function confirmOnDelivery(call: Parameters<ToolRunner>[0], confirm: () => void): void {
  call.assertOpen?.();
  if (call.abort?.requested() || call.signal?.aborted) return;
  const receipt = (call as { [pendingRead]?: ReadReceipt })[pendingRead];
  if (receipt) receipt.confirm = confirm;
  else confirm();
}

// An early read may finish while the model is still streaming. Its consumer
// accepts it only with the retained reply. Discarded observations have no effect.
const queuedReply = Symbol("pending model reply");
export function forPendingReply(request: ToolCallRequest): ToolCallRequest {
  return Object.assign(request, { [queuedReply]: true });
}

type ReadDelivery = (wallTime?: number) => void;
const readDeliveries = new WeakMap<ToolObservation, ReadDelivery>();
export function readDeliveryOf(observed: ToolObservation): ReadDelivery | undefined {
  const confirm = readDeliveries.get(observed);
  if (confirm) readDeliveries.delete(observed);
  return confirm;
}

// A stored body is supplied by the internal publisher, never inferred from display text or caller-provided IDs.
const storedBodies = new WeakMap<object, ExactRef<"resource">>();
/** A picture of something that can be taken away. `check` holds until the picture is stored, and is none of the text's afterwards. */
export function withPicture(text: string, image: Uint8Array, check: () => void) {
  const result = { text, image };
  pictureChecks.set(result, check);
  return result;
}
const pictureChecks = new WeakMap<object, () => void>();

export function withStoredText(text: string, ref: ExactRef<"resource">, check: () => void) {
  const product = withObservationSources({ text }, [{ check }]);
  storedBodies.set(product, ref);
  return product;
}

// The invoker consumes trusted step counts only from the built-in composers,
// never from text, tool arguments or a public registration.
const dependencies = Symbol("observation sources");
interface ObservationFacts {
  readonly sources: readonly ObservationSource[];
  readonly stepCount: number;
}
function observationFacts(result: object | string): ObservationFacts | undefined {
  return typeof result === "string" ? undefined : (result as { [dependencies]?: ObservationFacts })[dependencies];
}
export function withObservationSources<T extends object>(result: T, sources: readonly ObservationSource[], stepCount = 0): T {
  if (sources.length || stepCount) Object.defineProperty(result, dependencies, { value: { sources, stepCount } });
  return result;
}
export function observationSourcesOf(result: object | string): readonly ObservationSource[] {
  return observationFacts(result)?.sources ?? [];
}

type ToolProduct =
  | string
  | { readonly text: string; readonly image?: Uint8Array; readonly imageRef?: never; readonly toolReferences?: readonly string[]; readonly unknownOutcome?: true }
  | { readonly text: string; readonly image?: never; readonly imageRef: ExactRef<"resource">; readonly unknownOutcome?: true }
  /**
   * `readFrom`：这段字读自 App 的哪几份资源（和挂资料时写法一样）。其中一份被 `resources.revoke` 收回以后，往后的请求里这次调用还在，
   * 结果换成一句「已收回」，看着它写的摘要、想过的也没有；重启以后一样。没说的，SDK 不知道它从哪来，收回不了。
   */
  | { readonly text: string; readonly image?: never; readonly imageRef?: never; readonly toolReferences?: never; readonly unknownOutcome?: true; readonly readFrom: readonly { readonly ref: ExactRef<"resource">; readonly as: "original" | "derived" }[] };

/** What an App's tool says it read from, as sources of its result. Nothing else of the App's can name one. What does not name a resource names one that is gone. */
function withReadFrom(product: ToolProduct): ToolProduct {
  if (typeof product === "string" || !("readFrom" in product)) return product;
  const { readFrom, text, unknownOutcome } = product;
  const from: readonly (Partial<(typeof readFrom)[number]> | null | undefined)[] = [readFrom ?? []].flat();
  return withObservationSources({ text, ...(unknownOutcome && { unknownOutcome }) }, [...observationSourcesOf(product), ...from.map(one => ({ given: {
    ref: typeof one?.ref?.id === "string" && one.ref.id && Number.isSafeInteger(one.ref.revision) ? { ...one.ref } : { kind: "resource" as const, id: "none", revision: 0 },
    as: one?.as === "derived" ? "derived" as const : "original" as const } }))]);
}

export interface ToolRunner {
  (input: {
    readonly callId?: string;
    readonly registration: ToolRegistration;
    readonly args: Readonly<Record<string, unknown>>;
    /**
     * 只有登记带 `subjectOf` 的那几样才有：**这一笔由副作用的主人
     * 送进链**，本块不另起一笔，只把外面这一层知道的事递下来。见
     * `EffectGate`。
     */
    readonly gate?: EffectGate;
    /** Before publishing a resource for a read observation, check that its invoker is still open. */
    readonly assertOpen?: () => void;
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
    readonly afterDispatch?: (collect: () => Promise<ToolProduct>) => void;
    /**
     * A runner that stops waiting (cancelled, out of time) for something it already sent off, and will still learn how
     * that ended, hands that over here. A change left as "not known" is then settled by the Runtime itself. Only what is
     * handed over counts, and from then on the change is not known, however the runner itself ends; a runner that merely returns after its time was up may as well be saying that it stopped. Only for
     * a change the invoker prepares; the owner of a `gate` settles its own.
     */
    readonly lateOutcome?: (outcome: Promise<LateOutcome>) => void;
    /** 问题打开后、开始等之前。同步处理器里立刻回答也不会丢。 */
    readonly onQuestion?: (question: InputQuestion) => void;
    /** 问题落定后、把结果交回模型之前（回答、过期、取消都算）。 */
    readonly onQuestionClosed?: (closed: InputQuestionClosed) => void;
    /** Run / 公开调用的取消。等人时结束这笔等待；执行中触发时 `abort` 也同时响。 */
    readonly signal?: AbortSignal;
  }): Promise<ToolProduct>;
}

/**
 * Ephemeral Session- or Run-scoped tool binding. Lives only on the Session or Run that declares it — never
 * pollutes the process-global `ToolCatalog` — and runs through the exact same `ToolInvoker`,
 * `HookBus`, and `EffectChain` cage.
 */
export interface DynamicTool {
  readonly registration: ToolRegistration;
  readonly run: ToolRunner;
  /** Optional per-turn JSON Schema branches for declared properties. */
  readonly parameterBranches?: () => Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>> | undefined;
}

/** Validate and deep-freeze dynamic tool bindings without mutating the process-global catalog. */
export function freezeDynamicTools(
  tools: readonly DynamicTool[],
  limits: ToolCatalogLimits,
): readonly DynamicTool[] {
  if (tools.length === 0) return Object.freeze([]);
  for (const tool of tools) {
    if (typeof tool.run !== "function") {
      throw createPrologueError(
        "TOOL_REGISTRATION_INVALID",
        `Dynamic tool "${tool.registration?.name ?? ""}" needs a callable runner.`,
      );
    }
  }
  const validated = validateDynamicToolRegistrations(
    tools.map((tool) => tool.registration),
    limits,
  );
  return Object.freeze(
    tools.map((tool, index) =>
      Object.freeze({
        registration: validated[index]!,
        run: tool.run,
        ...(tool.parameterBranches === undefined ? {} : { parameterBranches: tool.parameterBranches }),
      }),
    ).sort((a, b) => (a.registration.name < b.registration.name ? -1 : a.registration.name > b.registration.name ? 1 : 0)),
  );
}

/** Combine frozen Session-level and Run-level dynamic tools in deterministic name order (Run overrides Session). */
export function mergeDynamicTools(
  sessionTools: readonly DynamicTool[] | undefined,
  frozenRun: readonly DynamicTool[] = [],
): readonly DynamicTool[] {
  if (sessionTools === undefined || sessionTools.length === 0) return frozenRun;
  if (frozenRun.length === 0) return sessionTools;
  const runNames = new Set(frozenRun.map((tool) => tool.registration.name));
  return Object.freeze(
    [...sessionTools.filter((tool) => !runNames.has(tool.registration.name)), ...frozenRun]
      .sort((a, b) => (a.registration.name < b.registration.name ? -1 : a.registration.name > b.registration.name ? 1 : 0)),
  );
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
    /** 不改世界的那几样（含普通提问）开跑前的复核：这一跑还在不在。不给就不复核。 */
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
  /**
   * 同一轮调多个，按 `runsConcurrently` 分段。连着的可并发读调用同时飞（最多 `maxParallel` 个），其余每一条
   * 都是屏障，独占、按原序。结果按请求的顺序交回，与谁先完成无关；一条失败只是那一条的失败观察，别的照跑。
   * 取消（`signal`）之后不再开新的；在飞的只读结果丢掉（换成一条说明），在飞的写等它自己的回执。一笔结果未知
   * （`EFFECT_RECONCILE_REQUIRED`）之后不再开新的屏障，没开的回「需要对账、什么都没跑」；读（`read`）抛这个码不算。
   */
  invokeAll(input: {
    readonly requests: readonly ToolCallRequest[];
    readonly run: ToolRunner;
    readonly recheck: HostRecheck;
    readonly recheckInput?: () => boolean | Promise<boolean>;
    readonly now: ClockReading;
    readonly signal?: AbortSignal;
    readonly onAwaiting?: (effect: Effect) => void;
    readonly onAwaitingInput?: (question: InputQuestion) => void;
    readonly onAwaitingInputClosed?: (closed: InputQuestionClosed) => void;
  }): Promise<readonly ToolObservation[]>;
  /**
   * 同时在飞的可并发调用最多几个（`config.tool.maxParallel`，默认 `DEFAULT_TOOL_LIMITS.maxParallel`）。
   * Agent 循环和 `invokeAll` 用同一个数。不给就是默认。
   */
  readonly maxParallel?: number;
  /** Closed invokers cannot start an executor or publish a late observation. */
  close(): void;
  /**
   * 这个名字在这一跑冻住的目录里是哪一份登记。**只读**——循环用它判
   * 「不改世界的那一档」能不能在流还没结束时就开跑。没有就是 `undefined`。
   */
  registrationOf?(name: string): ToolRegistration | undefined;
  /**
   * 这一跑所在的会话树此刻暂停着改写（树里有结果未知的写），而这个名字是改写类（`read` 之外）的工具：回那条
   * `EFFECT_PAUSED_FOR_RECONCILE`，否则 `undefined`。循环在记工具次数之前问它——暂停的那一下不吃次数、不进执行器。
   */
  pausedFor?(name: string): Error | undefined;
}

/**
 * 钩子之后这一层还要不要收紧。钩子只能加严：结论和地板一样就是钩子没加严，这时只递地板里
 * 真正的收紧（显式规则）——按档该问不是收紧，里层会按同一档再判，递进去的话里层人记住的批准就
 * 永远命中不了。
 */
function restrictionAfterHooks(floor: PolicyDecision, hooked: PolicyOutcome): PolicyOutcome | undefined {
  return hooked === floor.outcome ? tightening(floor) : hooked;
}

function snapshotCall(request: ToolCallRequest): ToolCallRequest {
  try { return { ...request, args: structuredClone(request.args) }; }
  catch { throw createPrologueError("TOOL_ARGUMENTS_INVALID", "The tool arguments could not be copied."); }
}

/**
 * A system tool that works in this run's workspace and does not declare `workspace` refuses a call that names one:
 * stripping it instead would quietly land a write meant for a subtask's folder in this run's own root.
 */
function refuseForeignWorkspace(registration: ToolRegistration, given: Readonly<Record<string, unknown>>): void {
  const declared = (registration.parameters as { properties?: Record<string, unknown> }).properties;
  if (!WORKSPACE_TOOL_NAMES.has(registration.name) || given.workspace === undefined) return;
  if (declared !== undefined && Object.prototype.hasOwnProperty.call(declared, "workspace")) return;
  throw createPrologueError(
    "TOOL_ARGUMENTS_INVALID",
    `The "${registration.name}" tool works only in this run's own workspace; leave out "workspace".`,
  );
}

function requiredNames(parameters: Readonly<Record<string, unknown>>): readonly string[] {
  const required = (parameters as { required?: unknown }).required;
  return Array.isArray(required) ? required.filter((name): name is string => typeof name === "string") : [];
}

export interface ToolObservationScope {
  readonly bind: (names: readonly ObservationSource[], nowMs?: number) => ((ref: ExactRef<"resource">) => void) | undefined;
  readonly available: (id: string, nowMs: number) => boolean;
  readonly now: () => Promise<number>;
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
  readonly observationScope?: ToolObservationScope;
  readonly prepareCapacity?: (upcoming: number) => Promise<void> | undefined;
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
  readonly maxTimeoutMs?: number;
  readonly quickTimeoutMs?: number;
  readonly maxImageBytes?: number;
  /**
   * 每次调用的一次性号。**没有钥匙的非幂等调用靠它区分两次调用。**
   *
   * 不给的话，两个参数一样的非幂等调用会算出同一个指纹，于是第二次
   * 撞上派出栅栏——而非幂等的意思恰恰是「每次都是新的一笔」。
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
  readonly holdWindowPicture?: (bytes: Uint8Array, mediaType: WindowPictureMediaType, assertOpen: () => void) => Promise<ExactRef<"resource">>;
  /**
   * 这一笔是谁提的。**每次过门现取**，不在构造时冻住——同一条 Run 里
   * 接管之后就换人了，冻住的话之后每一笔待批都记着上一个角色的名字。
   *
   * 不给就是不记归属（没接线的调用方照常过门）。
   */
  readonly origin?: () => EffectOrigin | undefined;
  /**
   * Arguments that name something the runtime can check (such as a subagent's character) are checked here,
   * before any review: otherwise the person approves a call that can only fail afterwards. The App's hooks speak first: a name
   * the App gave its Agent is the App's to explain.
   */
  readonly precheck?: (name: string, args: Readonly<Record<string, unknown>>) => void;
  /**
   * 这一跑所在的会话树此刻是不是暂停着这个改写类（`read` 之外）工具：暂停着就回一句说给模型的话，否则 `undefined`。
   * 名字交给装配根判（内部投递那几样不算外部写，不停）。这里只是提前停（不进执行器、不吃次数）；权威的那一道在效果链
   * 派出前（`dispatchHold`），人批完、钩子跑完、排队等完之后停住的那一笔在那里撤成 `cancelled`。不给就是不提前停。
   */
  readonly paused?: (action: { readonly name: string; readonly kind: string; readonly system: boolean }) => string | undefined;
  /** 同时在飞的可并发调用最多几个。不给用目录上限里的 `maxParallel`；小于 1 按 1。 */
  readonly maxParallel?: number;
}): ToolInvoker {
  let closed = false;
  const assertOpen = (): void => {
    if (closed) {
      // 迟到的观察不写进已经结束的 Run。
      throw createPrologueError("TOOL_OBSERVATION_LATE", "This run already finished; the observation is late.");
    }
  };

  const lookup = (name: string): { registration: ToolRegistration; isSystem: boolean } | undefined => {
    const system = input.allowed.find((entry) => entry.name === name);
    if (system !== undefined && !system.available) return undefined;
    const catalogEntry = input.catalog.get(name);
    const systemReg = system?.available ? system.registration : undefined;
    const useCatalog =
      catalogEntry !== undefined &&
      (systemReg === undefined || isStrictlyTighterEffect(catalogEntry.effectKind, systemReg.effectKind));
    const entry = useCatalog ? catalogEntry : systemReg;
    if (!entry) return undefined;
    return { registration: entry, isSystem: !useCatalog };
  };

  const resolve = (request: ToolCallRequest): { registration: ToolRegistration; isSystem: boolean } => {
    // 闭集里的项即使不可用也**在场**：所以先按名字找，找到但不可用时
    // 报「不可用」，而不是报「不存在」。
    const system = input.allowed.find((entry) => entry.name === request.name);
    if (system !== undefined && !system.available) {
      throw createPrologueError(
        "TOOL_UNAVAILABLE",
        `The "${request.name}" tool exists but is unavailable: ${system.unavailableBecause}.`,
      );
    }
    const found = lookup(request.name);
    if (found === undefined) {
      const held = input.catalog.unavailable(request.name);
      if (held !== undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          `The "${request.name}" tool exists but is unavailable: ${held}.`,
        );
      }
      throw createPrologueError("TOOL_UNKNOWN", `There is no tool named "${request.name}".`);
    }
    // Observation bindings keep the original catalog identity. Only the call carries its effective deadline.
    const { registration, isSystem } = found;
    const ceiling = isSystem && QUICK_SYSTEM_TOOLS.has(registration.name)
      ? input.quickTimeoutMs ?? input.maxTimeoutMs : input.maxTimeoutMs;
    return ceiling !== undefined && registration.timeoutMs > ceiling
      ? { registration: { ...registration, timeoutMs: ceiling }, isSystem }
      : found;
  };

  /** Strip what a closed schema does not declare, then check what it does. Returns the arguments the executor gets. */
  const checkArgs = (registration: ToolRegistration, given: Readonly<Record<string, unknown>>, isSystem: boolean): Readonly<Record<string, unknown>> => {
    if (isSystem) refuseForeignWorkspace(registration, given);
    const args = stripUndeclaredArgs(registration.parameters, given);
    for (const name of requiredNames(registration.parameters)) {
      if (args[name] === undefined) {
        throw createPrologueError(
          "TOOL_ARGUMENTS_INVALID",
          `The "${registration.name}" tool requires "${name}".`,
        );
      }
    }
    checkDeclaredPropertyTypes(registration.name, registration.parameters, args, { checkEnum: false });
    return args;
  };

  const retainOutput = async (registration: ToolRegistration, body: string, signal: AbortSignal | undefined,
    sources: readonly ObservationSource[], allowed?: () => boolean) => {
    assertOpen();
    if (signal?.aborted) return;
    const bytes = new TextEncoder().encode(body);
    const sweep = input.prepareCapacity?.(bytes.byteLength);
    if (sweep) {
      await sweep;
      assertOpen();
    }
    const nowMs = sources.some(source => typeof source !== "string" && "resource" in source)
      ? await input.observationScope?.now() : undefined;
    assertOpen();
    if (allowed && !allowed()) throw createPrologueError("SKILL_NOT_FOUND", "The source of this method was withdrawn.");
    if (signal?.aborted) {
      if (registration.effectKind === "read") throw createPrologueError("CANCELLED", "Observation cancelled before publication.");
      return;
    }
    // No await from the last live source check through publication and binding.
    const remember = input.observationScope?.bind([registration.name, ...sources], nowMs);
    const stage = input.resources.stage({
      mediaKind: "text", byteLength: bytes.byteLength, label: `${registration.name} observation`,
    });
    stage.write(bytes);
    const resourceRef = stage.publish().ref;
    remember?.(resourceRef);
    return resourceRef;
  };

  const observe = async (registration: ToolRegistration, body: string, signal: AbortSignal | undefined,
    facts?: ObservationFacts, stored?: ExactRef<"resource">): Promise<ToolObservation> => {
    assertOpen();
    const clip = clipHeadTail(body, { maxLines: input.observation.maxLines, maxUnits: input.observation.maxBytes, unit: "bytes" });
    if (clip === undefined) {
      return {
        toolName: registration.name,
        text: body,
        truncated: false,
        resourceRef: undefined,
        untrusted: true,
      };
    }

    const { stepCount = 0, sources = [] } = facts ?? {};
    let resourceRef = stored;
    let storageError: ToolObservation["storageError"];
    try {
      resourceRef ??= await retainOutput(registration, body, signal, sources);
    } catch (error) {
      if ((registration.effectKind === "read" && !stepCount) || !isPrologueError(error) ||
          (error.code !== "RESOURCE_CAPACITY_FULL" && error.code !== "RESOURCE_LIMIT_EXCEEDED")) throw error;
      storageError = error.code;
    }
    const receipt = stepCount ? `${stepCount} step${stepCount === 1 ? "" : "s"} already reported` : "operation returned";

    return {
      toolName: registration.name,
      // 明说截断过了。不标就等于骗消费方这是全部。
      text: [
        ...(storageError ? [`${storageError}: ${receipt}; full output not stored. Do not repeat this operation to retrieve output.`] : []),
        ...(clip.head === "" ? [] : [clip.head]),
        clip.omission,
        ...(clip.tail === "" ? [] : [clip.tail]),
        ...(resourceRef === undefined ? [] : [`…(truncated; full output is in resource ${resourceRef.id})`]),
      ].join("\n"),
      ...(storageError && { storageError }),
      truncated: true,
      resourceRef,
      untrusted: true,
    };
  };

  /**
   * 工具回的是字，或字加一张窗口图。图认不出（不是 PNG / JPEG / WebP）或超过单图上限：**不停这一轮**，
   * 这一步只交字，观察第一行明说图没发、为什么——模型和事件账都看得见，不悄悄降级。
   * 能发的图交给 Host 暂存；没接暂存的装配仍停在这一步，不改成每步都发图。
   */
  const publishObservation = async (
    registration: ToolRegistration,
    produced: ToolProduct,
    signal?: AbortSignal,
  ): Promise<ToolObservation> => {
    assertOpen();
    const text = typeof produced === "string" ? produced : produced.text;
    const assertCanPublish = (): void => {
      assertOpen();
      if (signal?.aborted) throw createPrologueError("CANCELLED", "This call was cancelled before its observation was published.");
    };
    // A completed write retains its inline receipt when cancelled, without publishing additional resources.
    if (signal?.aborted && registration.effectKind !== "read") return observe(registration, text, signal);
    assertCanPublish();
    if (registration.name === "find-tools" && typeof produced !== "string" && produced.imageRef === undefined && produced.toolReferences) {
      return { ...await observe(registration, text, signal), toolReferences: produced.toolReferences };
    }
    const completedWithoutImage = async (code: NonNullable<ToolObservation["storageError"]>) => {
      const observed = await observe(registration, text, signal);
      return { ...observed, storageError: code,
        text: `${code}: operation returned; image not attached. Do not repeat it to retrieve the image.\n${observed.text}` };
    };
    if (typeof produced !== "string" && produced.imageRef !== undefined) {
      const resource = input.resources.inspect(produced.imageRef);
      if (resource === undefined || input.resources.hostRefOf(produced.imageRef) === undefined) {
        throw createPrologueError("RESOURCE_NOT_PUBLISHED", "A tool image must refer to a published Host resource.");
      }
      if (input.maxImageBytes !== undefined && resource.byteLength > input.maxImageBytes) {
        if (registration.effectKind !== "read") return completedWithoutImage("RESOURCE_LIMIT_EXCEEDED");
        throw createPrologueError("RESOURCE_LIMIT_EXCEEDED", `The tool image exceeds the ${input.maxImageBytes} byte per-image limit.`);
      }
      return { ...await observe(registration, text, signal), imageRef: produced.imageRef };
    }
    const image = typeof produced === "string" ? undefined : produced.image;
    if (image === undefined) {
      const facts = observationFacts(produced);
      const sources = facts?.sources ?? [];
      const stored = typeof produced === "string" ? undefined : storedBodies.get(produced);
      if (stored) {
        const bind = input.observationScope?.bind([registration.name, ...sources]);
        if (!bind) throw createPrologueError("RESOURCE_NOT_PUBLISHED", "The observed body is no longer authorized.");
        assertCanPublish();
        bind(stored);
      }
      return observe(registration, text, signal, facts, stored);
    }
    const picture = windowPicture(image, input.maxImageBytes);
    if ("dropped" in picture) return observe(registration, `${picture.dropped}\n${text}`, signal);
    const hold = input.holdWindowPicture;
    if (hold === undefined) {
      throw createPrologueError(
        "RESOURCE_NOT_PUBLISHED",
        "This step's window picture could not be attached, so the turn stops without sending a picture on every step.",
      );
    }
    let imageRef: ExactRef<"resource">;
    try {
      const sweep = input.prepareCapacity?.(image.byteLength);
      if (sweep) {
        await sweep;
        assertCanPublish();
      }
      const assertCanShow = (): void => {
        assertCanPublish();
        if (typeof produced !== "string") pictureChecks.get(produced)?.();
      };
      imageRef = await hold(image, picture.mediaType, assertCanShow);
      assertCanShow();
    } catch (error) {
      if (registration.effectKind !== "read" && isPrologueError(error) &&
          (error.code === "RESOURCE_CAPACITY_FULL" || error.code === "RESOURCE_LIMIT_EXCEEDED" || error.code === "RESOURCE_INTAKE_DENIED")) {
        return completedWithoutImage(error.code);
      }
      if (signal?.aborted && registration.effectKind !== "read" && isPrologueError(error) && error.code === "CANCELLED") {
        return observe(registration, text, signal);
      }
      throw error;
    }
    const observed = await observe(registration, text, signal);
    return { ...observed, imageRef };
  };

  /** 终态回执按回放键记着。**回放只回原回执，不重跑。** */
  const finishObservation = async (registration: ToolRegistration, produced: ToolProduct, signal?: AbortSignal) => {
    const product = withReadFrom(produced);
    const published = await publishObservation(registration, product, signal);
    const result = typeof product !== "string" && product.unknownOutcome ? { ...published, unknownOutcome: true as const } : published;
    const attached = typeof product === "string" ? undefined : contextTextOf(product);
    const sources = observationSourcesOf(product);
    if (attached !== undefined && !closed && !signal?.aborted) {
      contextText.set(result, {
        text: attached.text,
        async publish(allowed) {
          const resourceRef = await retainOutput(registration, result.text, signal, sources, allowed);
          assertOpen();
          if (!resourceRef || signal?.aborted) throw createPrologueError("CANCELLED", "This observation was cancelled.");
          return resourceRef;
        },
      });
    }
    const original = typeof product === "string" ? undefined : storedBodies.get(product);
    return withObservationSources(result, original ? [...sources, { resource: original.id }] : sources);
  };

  const replayed = new Map<string, { fingerprint: string; result: Promise<ToolObservation> }>();

  /**
   * 派出之后的钩子。**成功或失败都响。**
   *
   * 它的处置**不改结果**：这一下已经做完了，钩子这时候说「不许」也
   * 收不回来。所以只投递，不看它回什么。
   *
   * 带上和门前那一下同一个取法的归属：总线按会话分格排队、截递归，说不出是谁的就全挤进一格。
   */
  const notify = input.hooks && captureHookObserver(input.hooks);
  const fireAfter = async (
    registration: ToolRegistration,
    args: Readonly<Record<string, unknown>>,
    origin: EffectOrigin | undefined,
    failure?: { code: string },
  ): Promise<void> => {
    if (!notify || closed) return;
    const shared = { toolName: registration.name, ...(origin && { origin }),
      ...(failure && { invocationId: input.newNonce() }) };
    await notify({ ...shared, event: "tool-after", input: { ...args, ok: !failure } });
    if (failure && !closed) {
      await notify({ ...shared, event: "tool-failed", input: { ok: false, code: failure.code } });
    }
  };

  /*
   * 谁在要，加上**这一次**是哪次调用、哪次模型调用。
   *
   * 两个编号从请求上来，请求是循环按自己手里的事实填的，不读工具参数。没有归属底座（`input.origin` 没接线
   * 或此刻没有 Run）就整个不记：只有两个编号、没有 Run 的归属认不出是谁的。
   * 编号按 `originStamp` 收：空串不盖那一项，长过 `ORIGIN_STAMP_CHARS` 的（服务商给的 id 不归我们管）截到那么长再盖，
   * 调用照常往下走。链收归属用的是同一个取法，所以引擎自己盖出来的归属不会被自己拒绝，也不会让一次工具调用因此失败。
   *
   * 钩子、策略求值、提问和副作用链各自调一次 `originNow()`：**用的是同一个取法，不是同一份快照**。每次现取——
   * `step` 是现看板的，板在这几次之间变了（例如这一跑刚把自己的那一步报成 `blocked`），几处看到的 `step` 可能不同；
   * `character` 以前就是这样（接管发生在中途）。每一处记下的都是它自己那一刻的事实。
   */
  const originOf = (request: ToolCallRequest): EffectOrigin | undefined => {
    const base = input.origin?.();
    if (base === undefined) return undefined;
    const toolCall = originStamp(request.callId);
    const modelCall = originStamp(request.modelCallId);
    return toolCall === undefined && modelCall === undefined
      ? base
      : {
          ...base,
          ...(toolCall === undefined ? {} : { toolCall }),
          ...(modelCall === undefined ? {} : { modelCall }),
        };
  };

  const permitsRead = (tool: ToolRegistration, args: Readonly<Record<string, unknown>>, origin?: EffectOrigin): boolean => {
    const allowed = (subject: PolicySubject): boolean => input.effects.evaluate({
      kind: "read", subject, summary: tool.name, inputFingerprint: tool.name,
      ...(origin === undefined ? {} : { origin }),
    }).outcome !== "deny";
    if (!allowed({ what: "tool", name: tool.name, input: JSON.stringify(args) })) return false;
    const named = tool.subjectOf?.(args);
    return named === undefined || allowed(named);
  };

  const one = async (
    given: ToolCallRequest,
    run: ToolRunner,
    recheck: HostRecheck,
    now: ClockReading,
    onAwaiting?: (effect: Effect) => void,
    onAwaitingInput?: (question: InputQuestion) => void,
    signal?: AbortSignal,
    recheckInput?: () => boolean | Promise<boolean>,
    onAwaitingInputClosed?: (closed: InputQuestionClosed) => void,
  ): Promise<ToolObservation> => {
    const assertCanStart = (): void => {
      assertOpen();
      if (signal?.aborted) throw createPrologueError("CANCELLED", "This call was cancelled before dispatch.");
    };
    assertCanStart();
    const { registration, isSystem } = resolve(given);
    const pause = registration.effectKind === "read" ? undefined
      : input.paused?.({ name: registration.name, kind: registration.effectKind, system: isSystem });
    if (pause !== undefined) throw createPrologueError("EFFECT_PAUSED_FOR_RECONCILE", pause);
    // From here on every step (policy, hooks, replay, the executor) sees the checked, stripped arguments.
    const request: ToolCallRequest = { ...given, args: checkArgs(registration, given.args, isSystem) };

    const originNow = (): EffectOrigin | undefined => originOf(request);

    /*
     * 不改世界的那几样（`read`，含普通提问和编排壳）不造 Effect：没有要批的副作用，造一笔只会多出虚构的
     * awaiting-approval。显式拒绝和 App 的数据作用域钩子仍然生效——跳过它们会让 `board-read` 读到别的会话。
     * 编排壳里真正动手的那几步各自从调用器进来，各过一次门。
     */
    if (registration.effectKind === "read") {
      const evaluateRead = (readArgs: Readonly<Record<string, unknown>>, readOrigin: EffectOrigin | undefined): void => {
        if (!permitsRead(registration, readArgs, readOrigin)) {
          throw createPrologueError("EFFECT_NOT_AUTHORIZED", `Policy blocked "${registration.name}". Nothing was run.`);
        }
      };
      const origin = originNow();
      evaluateRead(request.args, origin);
      let args = request.args;
      if (input.hooks !== undefined) {
        const hookOrigin = originNow();
        // 只读没有「问一声」那一档（没有可停的待批）：显式拒绝上面已经拦了，递给钩子的地板只能是放行。
        const hooked = await input.hooks.fire({ event: "tool-before", toolName: registration.name, input: args,
          ...(hookOrigin === undefined ? {} : { origin: hookOrigin }), ...(signal && { signal }) }, { outcome: "allow", reason: "rule-allow" });
        assertCanStart();
        if (hooked.outcome === "later") throw createPrologueError("HOOK_DEFERRED", `A hook deferred "${registration.name}"; nothing was run.`);
        if (hooked.outcome !== "allow") {
          const note = hooked.notes.find(note => note.kind === "deny" || note.kind === "failed" || note.kind === "ask");
          const why = note?.why === undefined ? "This call requires authorization unavailable on the read-only path" : redactPublicText(note.why);
          throw createPrologueError("EFFECT_NOT_AUTHORIZED", `Hook blocked "${registration.name}": ${why}. Nothing was run.`);
        }
        if (hooked.rewritten !== undefined) {
          args = checkArgs(registration, hooked.rewritten as Readonly<Record<string, unknown>>, isSystem);
          evaluateRead(args, originNow());
        }
      }
      input.precheck?.(registration.name, args);
      // 开跑前复核这一跑还在不在：取消之后不再新开一次调用。
      if (recheckInput !== undefined && !(await recheckInput())) {
        throw createPrologueError("POLICY_DENIED", "The Host rechecked current facts before running and refused; nothing was run.");
      }
      assertOpen();
      const runOrigin = originNow();
      let observed: ToolObservation;
      const receipt: ReadReceipt = {};
      try {
        const produced = await runDirectTimed({
          registration, args, assertOpen,
          ...{ [pendingRead]: receipt },
          ...(request.callId === undefined ? {} : { callId: request.callId }),
          ...(runOrigin === undefined ? {} : { origin: runOrigin }),
          ...(onAwaitingInput === undefined ? {} : { onQuestion: onAwaitingInput }),
          ...(onAwaitingInputClosed === undefined ? {} : { onQuestionClosed: onAwaitingInputClosed }),
          ...(signal === undefined ? {} : { signal }),
        }, isSystem && registration.name === "surface-observe" ? call => {
          // The surface owner asks about the concrete target. The tool runner owns the Run wait and timeout.
          const restrict = input.effects.restriction({
            kind: "read", subject: { what: "tool", name: registration.name, input: JSON.stringify(args) },
            summary: registration.name, inputFingerprint: registration.name, ...(runOrigin && { origin: runOrigin }),
          });
          const gate: EffectGate = {
            ...(restrict && { restrict }),
            ...(runOrigin && { origin: runOrigin }),
            ...(onAwaiting && { awaitApproval: async (effect: Effect, at: ClockReading) => {
              onAwaiting(effect);
              const settled = input.effects.whenSettled(effect.ref, at, signal);
              return call.waitForInput ? call.waitForInput(settled) : settled;
            } }),
          };
          return run({ ...call, gate });
        } : run);
        assertOpen();
        observed = await finishObservation(registration, produced, signal);
        assertOpen();
      } catch (error) {
        if (!signal?.aborted || signal.reason instanceof ToolTimeout) {
          await fireAfter(registration, args, runOrigin, errorFromUnknown(error));
        }
        throw error;
      }
      await fireAfter(registration, args, runOrigin);
      assertOpen();
      if (receipt.confirm && !observed.storageError) {
        const access = input.observationScope;
        const confirm = receipt.confirm;
        // Discovery delivers all references independently of the event preview.
        // Only a body read needs proof that the missing text can still be paged.
        const { resourceRef } = observed;
        const needsPage = observed.truncated && !observed.toolReferences?.length;
        const deliver: ReadDelivery = wallTime => {
          if (closed || signal?.aborted) return;
          if (needsPage) {
            if (!resourceRef) return;
            if (access) {
              const pager = lookup("read-resource")?.registration;
              if (!pager || wallTime === undefined || !access.available(resourceRef.id, wallTime) ||
                  !permitsRead(pager, { resource: resourceRef.id }, runOrigin)) return;
            } else if (!input.resources.inspect(resourceRef)) return;
          }
          confirm();
        };
        if (queuedReply in given) readDeliveries.set(observed, deliver);
        else {
          const wallTime = needsPage ? await access?.now() : undefined;
          if ((recheckInput && !(await recheckInput())) || signal?.aborted) {
            throw createPrologueError("CANCELLED", "The read ended before the observation was delivered.");
          }
          assertOpen();
          deliver(wallTime);
        }
      }
      return observed;
    }

    /*
     * 幂等回放**按声明**分（见 `replay identity`），并在 `tool-before` 钩子改写完参数后求键与查表：
     * 既不让缓存绕过钩子拒绝/改写，也保证改写后的参数与效果指纹一致。
     */
    const runId = input.origin?.()?.run;
    const runOnce = trackedRunner(run, assertCanStart);

    const proposalFor = (args: Readonly<Record<string, unknown>>): EffectProposal => {
      const serialized = stableStringify(args);
      // 谁在要。**每次现取**：这一轮之前接管过的话，要的是新那个人。
      const origin = originNow();
      return {
        kind: registration.effectKind,
        // 输入一起带上，`Tool(内容模式)` 那类规则要拿它来匹配。
        subject: {
          what: "tool",
          name: registration.name,
          input: serialized,
        },
        summary: `${registration.name} with ${Object.keys(args).sort().join(", ") || "no arguments"}`,
        ...(origin === undefined ? {} : { origin }),
        /*
         * 指纹要和回放键**说同一件事**。
         *
         * - `idempotent: true`：参数就是身份，不加东西。
         * - 其余：加上那把钥匙（调用方给的，或这次调用的编号）；**两样都没有就是每次都新**（加一次性号）。
         *
         * 两层说不一样的话，换了钥匙的第二次会撞上派出栅栏
         * ——回放说「这是另一笔」，栅栏说「这是同一笔」。
         *
         * **归属不进来。** 同一笔动作换个角色提仍是同一笔，而这里答的
         * 是「这是不是同一笔」。
         */
        inputFingerprint:
          `${registration.name}:${serialized}` +
          discriminator,
      };
    };

    /** 指纹里那一截「这是不是同一笔」。见下面 `inputFingerprint`。 */
    const callKey = idempotencyKeyOf(request, runId);
    const discriminator =
      registration.idempotent === true ? "" : callKey !== undefined ? `:key:${callKey}` : `:${input.newNonce()}`;
    /*
     * 登记带 `subjectOf`：**副作用的主人自己送进链**，本块不另起一笔。两层各准备一笔的话，人批的就不是
     * 执行的那笔——一层看到的是「叫 write 的工具」，另一层看到的是「notes.md 这条路径」。
     *
     * 谁的登记带它由装配根定：只有这一跑的工具真由内置执行器（交给工作区、界面这些主人）去做时才带；
     * 换了执行器的那一跑，副作用去哪儿本块看不见，登记里没有它，门就留在本块按工具名过。
     */
    const subjectOf = registration.subjectOf;
    const ownerGated = subjectOf !== undefined;
    /** 主人那一层要判的主体：从参数里认出来的那条路径 / 那条命令；认不出就仍按工具名。 */
    const ownerProposalFor = (args: Readonly<Record<string, unknown>>): EffectProposal => {
      const named = subjectOf?.(args);
      const proposal = proposalFor(args);
      return named === undefined ? proposal : { ...proposal, subject: named };
    };

    let args = request.args;
    // 钩子在**策略地板之上**加严。所以先纯求值拿到地板——不先准备一笔
    // 再取消，那会在账上留下一条从没打算做的动作。
    let toolRestrict: PolicyOutcome | undefined = ownerGated ? input.effects.restriction(proposalFor(args)) : undefined;
    let restrict: PolicyOutcome | undefined = toolRestrict;
    if (input.hooks !== undefined) {
      /*
       * 有主人的那几样，钩子看到的地板是**主人那一层要判的那个主体**的结论（那条路径、那条命令），
       * 硬拒绝名单和路径规则比得上的正是它；工具名那一层的收紧另外合进来。
       */
      const floor: PolicyDecision = input.effects.evaluate(ownerGated ? ownerProposalFor(args) : proposalFor(args));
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
          ...(signal && { signal }),
        },
        floor,
      );
      assertCanStart();
      if (hooked.rewritten !== undefined) {
        // 改写了输入。**旧批准作废**——新内容有新指纹，所以它是新的一笔，
        // 而不是「同一笔换了参数」。
        args = checkArgs(registration, hooked.rewritten as Readonly<Record<string, unknown>>, isSystem);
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
        const why = note?.why !== undefined ? redactPublicText(note.why) : (floor.why ?? "no reason was given");
        throw createPrologueError(
          "EFFECT_NOT_AUTHORIZED",
          `${blocker} blocked "${registration.name}": ${why}. Nothing was executed.`,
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
      toolRestrict = ownerGated ? input.effects.restriction(proposalFor(args)) : undefined;
      const hookRestrict = restrictionAfterHooks(floor, hooked.outcome);
      restrict = ownerGated ? stricter(hookRestrict, toolRestrict) : hookRestrict;
    }

    input.precheck?.(registration.name, args);
    assertCanStart();
    const replayable = registration.idempotent === true || callKey !== undefined;
    const fingerprint = replayable ? stableStringify(args) : "";
    const key = !replayable ? undefined : JSON.stringify([
      registration.name, registration.idempotent === true ? ["input", fingerprint] : ["call", callKey],
    ]);
    const prior = key === undefined ? undefined : replayed.get(key);
    if (prior) {
      if (prior.fingerprint !== fingerprint) {
        throw createPrologueError("RUNTIME_IDEMPOTENCY_CONFLICT", "This call key already identifies a different tool operation.");
      }
      try {
        return await awaitWhileActive(prior.result, signal);
      } finally {
        assertCanStart();
      }
    }

    const remember = (value: ToolObservation) => {
      if (key !== undefined && !closed) replayed.set(key, { fingerprint, result: Promise.resolve(value) });
    };
    const execute = async (): Promise<ToolObservation> => {
      assertCanStart();

      /*
       * **登记的超时真的掐死这一次**，但**等人的那一段不算**。
       *
       * 登记的 `timeoutMs` 说的是「这一下要跑多久」，不是「人要想多久」。不停表的话，
       * 主人在里面等人批的那几样，每一次都会在人点头之前先超时。
       */
      const abort = createToolAbort();
      const deadline = toolDeadline(registration.timeoutMs, registration.name, (reason) => abort.fire(reason), { startPaused: true });
      /*
       * **这一跑被取消（含撤权停跑）时同样通知真正动手的那一位**，不等期限到了才知道：App 自带的执行器靠 `abort`
       * 或传进去的 `signal` 自己停下。停不停、怎么停仍归它；迟到的结果照旧进不了已结束的 Run。
       */
      const waitForInput = async <T>(work: Promise<T>): Promise<T> => {
        const armed = deadline.pause();
        try {
          return await work;
        } finally {
          if (armed) deadline.resume();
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
        const armed = deadline.pause();
        let settled: Effect;
        try {
          settled = await input.effects.whenSettled(waiting.ref, at, signal);
        } finally {
          if (armed) deadline.resume();
        }
        // 等人的那一段里树可能停了写：批了也不派——派出那一刻效果链自己的 `dispatchHold` 撤掉它。
        return settled;
      };

      let body: ToolProduct = "";
      let collectResult: (() => Promise<ToolProduct>) | undefined;
      const afterDispatch = (collect: () => Promise<ToolProduct>): void => { collectResult = collect; };
      let preparedEffect: Effect | undefined;
      let writeTracker: ReturnType<typeof observeDispatchedWrites> | undefined;
      const hasUnknownWrite = (): boolean => {
        if (ownerGated) return writeTracker?.hasUnknownOutcome() === true;
        const latest = preparedEffect === undefined ? undefined : input.effects.get(preparedEffect.ref);
        return latest !== undefined && latest.proposal.kind !== "read" &&
          (latest.state === "dispatching" || latest.state === "reconcile-required");
      };
      const onRunAbort = (): void => {
        if (signal?.reason instanceof ToolTimeout) {
          checkTimeoutWrite(signal.reason, hasUnknownWrite);
          deadline.expire(signal.reason);
        } else {
          void abort.fire();
        }
      };
      signal?.addEventListener("abort", onRunAbort, { once: true });
      if (signal?.aborted === true) onRunAbort();
      try {
        if (ownerGated) {
          /*
           * 主人准备那一笔，本块只递这几件**只有它知道**的事：谁在要、
           * 本块那一层想不想收得更紧、以及该问人时怎么停下来等
           * （停哪条循环是本块的事，链不认识循环）。
           *
           * 登记的超时是「这一下要跑多久」，不是审批期限。不塞进 gate；
           * 不给期限的审批永不过期，主人仍可显式写有限的 `approvalTtlMs`。
           */
          const origin = originNow();
          writeTracker = observeDispatchedWrites(input.effects, (entryOrigin) => {
            if (origin === undefined) {
              return entryOrigin?.run === undefined && entryOrigin?.toolCall === undefined;
            }
            if (origin.run !== undefined && entryOrigin?.run !== origin.run) {
              return false;
            }
            if (
              origin.toolCall !== undefined &&
              entryOrigin?.toolCall !== undefined &&
              entryOrigin.toolCall !== origin.toolCall
            ) {
              return false;
            }
            return true;
          });
          const gate: EffectGate = {
            ...(restrict === undefined ? {} : { restrict }),
            ...(origin === undefined ? {} : { origin }),
            ...(onAwaiting === undefined ? {} : { awaitApproval: waitForApproval }),
          };
          deadline.resume();
          try {
            body = await deadline.race(runOnce({ registration, args, gate, abort, waitForInput, afterDispatch, ...(request.callId === undefined ? {} : { callId: request.callId }),
              ...(signal === undefined ? {} : { signal }) }));
          } finally {
            deadline.clear();
          }
          assertOpen();
        } else {
          assertCanStart();
          let effect = await input.effects.prepare(proposalFor(args), now, restrict);
          preparedEffect = effect;
          assertOpen();
          if (effect.state === "awaiting-approval" && onAwaiting !== undefined) {
            effect = await waitForApproval(effect, now);
            preparedEffect = effect;
            assertOpen();
          }
          await input.effects.dispatch(effect.ref, {
            recheck,
            timeoutMs: registration.timeoutMs,
            run: async (_effect, late) => {
              deadline.resume();
              let handed = false;
              const lateOutcome = (outcome: Promise<LateOutcome>) => { handed = true; late(outcome); };
              try {
                body = await deadline.race(runOnce({ registration, args, abort, waitForInput, afterDispatch, lateOutcome, ...(effect.proposal.origin === undefined ? {} : { origin: effect.proposal.origin }), ...(request.callId === undefined ? {} : { callId: request.callId }),
                  ...(signal === undefined ? {} : { signal }) })); // 归属只作关联（leave-plan 的等待由此认得出哪一跑）
                // Told to stop, it handed the outcome over and came back with words: the words are not the outcome.
                if (handed && abort.requested()) throw createPrologueError("EFFECT_RECONCILE_REQUIRED", `The tool "${registration.name}" stopped before it knew how its change ended.`);
              } finally {
                deadline.clear();
              }
            },
          });
          assertOpen();
        }
        // Dispatch has its own durable receipt now. Waiting for the already
        // running child is observation, not another side effect or dispatch lease.
        if (collectResult !== undefined) {
          assertOpen();
          deadline.clear();
          body = await collectResult();
          assertOpen();
        }
      } catch (error) {
        const failure = hasUnknownWrite() ? verifiedUnknownWrite(error) : error;
        /*
         * 叫到执行器之后的失败也是终态，也要记：不记的话，同一把钥匙再来一次会真的再跑一遍——而调用方
         * 明说的是「这是同一次」。派出之前的失败（被拒、复核不过、取消）以及 Run 结束后迟到抛出的 `TOOL_OBSERVATION_LATE` 不记。
         */
        const isLate = isPrologueError(error) && error.code === "TOOL_OBSERVATION_LATE";
        // A runner with its own gate can still reject input, path or authority before its first dispatch.
        const executed = !isLate && runOnce.reached() && (!ownerGated || writeTracker?.dispatched());
        if (executed) remember(failedObservation(request, failure));
        // **成功或失败之后钩子必响。** 只在成功那条路上响，等于让
        // 「记一笔审计」这类钩子在出错时静默丢掉。Run 已关闭时不再触发迟到钩子。
        if (executed && (!signal?.aborted || signal.reason instanceof ToolTimeout)) {
          await fireAfter(registration, args, originNow(), errorFromUnknown(failure));
        }
        throw failure;
      } finally {
        writeTracker?.dispose();
        deadline.clear();
        signal?.removeEventListener("abort", onRunAbort);
      }
      assertOpen();
      let observed: ToolObservation;
      try {
        observed = await finishObservation(registration, body, signal);
        assertOpen();
      } catch (error) {
        // The external action has already returned. An observation failure must not execute it a second time.
        remember(failedObservation(request, error));
        if (!signal?.aborted) await fireAfter(registration, args, originNow(), errorFromUnknown(error));
        throw error;
      }
      remember(observed);
      await fireAfter(registration, args, originNow());
      assertOpen();
      return observed;
    };
    if (key === undefined) return execute();
    // Publish the reservation before any approval callback or other reentrant work.
    const result = Promise.resolve().then(execute);
    replayed.set(key, { fingerprint, result });
    try {
      return await result;
    } finally {
      if (replayed.get(key)?.result === result) replayed.delete(key);
    }
  };

  /** 和 `resolve` 同一条找法：闭集不可用不落到目录；目录只在无闭集同名或副作用更严时覆写。 */
  const registrationOf = (name: string): ToolRegistration | undefined => lookup(name)?.registration;
  const width = toolPoolWidth(input.maxParallel ?? input.catalog.limits.maxParallel).width;

  return {
    maxParallel: width,

    async invoke({ request, run, recheck, recheckInput, now, onAwaiting, onAwaitingInput, onAwaitingInputClosed, signal }): Promise<ToolObservation> {
      return one(snapshotCall(request), run, recheck, now, onAwaiting, onAwaitingInput, signal, recheckInput, onAwaitingInputClosed);
    },

    registrationOf,

    pausedFor(name: string): Error | undefined {
      const found = lookup(name);
      if (found === undefined || found.registration.effectKind === "read") return undefined;
      const pause = input.paused?.({ name: found.registration.name, kind: found.registration.effectKind, system: found.isSystem });
      return pause === undefined ? undefined : createPrologueError("EFFECT_PAUSED_FOR_RECONCILE", pause);
    },

    async invokeAll({ requests, run, recheck, recheckInput, now, signal, onAwaiting, onAwaitingInput, onAwaitingInputClosed }): Promise<readonly ToolObservation[]> {
      const observed: ToolObservation[] = new Array<ToolObservation>(requests.length);
      // A later barrier must use the same arguments and tool kind that we admitted before the first await.
      const invalid = new Set<number>();
      const batch = requests.map((call, index) => {
        try { return snapshotCall(call); }
        catch {
          invalid.add(index);
          return { ...call, args: {} };
        }
      });
      const segments = concurrencySegments(batch, request => runsConcurrently(registrationOf(request.name), request.args));
      /**
       * 一笔结果未知（`EFFECT_RECONCILE_REQUIRED`）之后不再开新的屏障——和 Agent 循环停在对账同一个道理：真未知不自动往下做
       * （底线 #3）。可并发读照常。普通失败仍不连坐。读不进效果链的对账，读（`read`）抛这个码照普通失败处理。
       */
      let reconcile = false;
      const discardedRead = "TOOL_INTERRUPTED: this call was cancelled while it was under way; any result of this read-only tool was discarded. Nothing changed.";
      for (const { concurrent, calls: segment } of segments) {
        if (reconcile && !concurrent) {
          const { item, index } = segment[0]!;
          observed[index] = interruptedObservation(item, "TOOL_INTERRUPTED: this run stopped because an earlier action needs reconciliation. Nothing ran.");
          continue;
        }
        let next = 0;
        const aborted = (): boolean => signal?.aborted === true;
        /** 一个池位：按原序取下一条，取消之后不再开新的。 */
        const lane = async (): Promise<void> => {
          while (next < segment.length) {
            const { item, index } = segment[next]!;
            next += 1;
            if (aborted()) {
              observed[index] = interruptedObservation(item, "TOOL_INTERRUPTED: this call was cancelled before the tool ran. Nothing ran.");
              continue;
            }
            try {
              if (invalid.has(index)) throw createPrologueError("TOOL_ARGUMENTS_INVALID", "The tool arguments could not be copied.");
              const value = await one(item, run, recheck, now, onAwaiting, onAwaitingInput, signal, recheckInput, onAwaitingInputClosed);
              // 在飞的只读，取消之后回来的结果丢掉；写的回执照收（它已经发生了）。
              observed[index] = concurrent && aborted()
                ? interruptedObservation(item, discardedRead)
                : value;
            } catch (error) {
              if (isUnknownWriteError(error)) {
                reconcile = true;
              }
              observed[index] = concurrent && aborted() && isPrologueError(error) && error.code === "CANCELLED"
                ? interruptedObservation(item, discardedRead)
                : failedObservation(item, error);
            }
          }
        };
        await Promise.all(Array.from({ length: Math.min(width, segment.length) }, lane));
      }
      return observed;
    },

    close(): void {
      closed = true;
    },
  };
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

/** 这一次没有交回结果：取消前没开跑，或取消后在飞的只读结果被丢掉。 */
function interruptedObservation(request: ToolCallRequest, text: string): ToolObservation {
  return Object.freeze({
    toolName: request.name,
    text,
    truncated: false,
    resourceRef: undefined,
    untrusted: true,
  });
}

/**
 * 非幂等调用的钥匙：调用方给的 `idempotencyKey`，没给就是这一跑 + 模型调用编号 + 工具调用编号（后者跨跑、甚至同一跑里会重）。
 * 少了哪一样就没有钥匙、每次都是新的一笔；一次 Run 之外的调用器（没有归属）因此从不推钥匙。
 */
function idempotencyKeyOf(request: ToolCallRequest, run: string | undefined): string | undefined {
  if (request.idempotencyKey !== undefined) return JSON.stringify(["app", request.idempotencyKey]);
  if (!request.callId || !request.modelCallId || run === undefined) return undefined;
  return JSON.stringify(["call", run, request.modelCallId, request.callId]);
}
/** 包一层执行器，记下它到底被叫到了没有。 */
function trackedRunner(run: ToolRunner, assertCanStart: () => void): ToolRunner & { readonly reached: () => boolean } {
  let reached = false;
  return Object.assign((callInput: Parameters<ToolRunner>[0]) => {
    // Host permit creation can yield after recheck. Do not record a call that never started.
    assertCanStart();
    reached = true;
    return run(callInput);
  }, { reached: () => reached });
}
