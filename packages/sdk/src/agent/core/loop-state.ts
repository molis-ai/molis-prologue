/**
 * **这一跑的状态与作用域**：循环各阶段共用的东西。
 *
 * 跨轮会变的格子在 `LoopState`，这一轮会变的在 `TurnState`，不变的引用和围绕它们的几条小规则在 `LoopScope`。
 * 阶段（`loop-model-call.ts`、`loop-reply.ts`、`loop-tools.ts`）开头从 `scope` 解构自己用到的几样；会变的格子一律写成
 * `state.xxx` / `turnState.xxx`，读到哪一格、改到哪一格一目了然。
 */

import type { GuardrailOutcome } from "./guardrail.js";
import { createPrologueError, type ClockReading } from "../../kernel/core/index.js";
import type { ModelNetworkHandle } from "../../host/core/index.js";
import { paramsForTarget } from "../../model/core/index.js";
import type {
  ModelEvent,
  ModelMessage,
  ModelTarget,
  StopReason,
  ToolCall,
  WireMessage,
  WireRequest,
} from "../../model/core/index.js";
import { createReminderFeed, microCompactObservations, type MicroCompactionLimits } from "../../context/core/index.js";
import { forPendingReply, type ToolInvoker, type ToolObservation } from "../../tool/core/index.js";
import type { RunBudget } from "./budget.js";
import { createRepeatWatch, type RepeatWatch } from "./repeat-notice.js";
import type { AgentControlState } from "./control.js";
import {
  windowTokensUsed,
  openingToHistory,
  resolvedWindowTokens,
  runtimeNote,
  toolResultRecord,
  type AgentHistoryRecord,
} from "./compaction-history.js";
import type { AgentLoopInput, PublishCheckpoint } from "./loop-contract.js";
import { isToolCallable } from "./start-input.js";
import { createModelBoundary } from "./loop-boundary.js";
import { replyKey } from "../../session/core/index.js";
import { bringThinking, dropThinking, isSigned, leaveThinking, tellGoneSteps, type RunThinking } from "./thinking.js";
import { createCompactOnce, createRelease, type CompactOnceResult } from "./loop-compaction.js";

/**
 * 一个阶段做完之后，**这一轮接着怎么走**。
 *
 *   · `"proceed"`：这一阶段没有收尾，往下一阶段走；
 *   · `"next"`：这一轮到此为止，回到循环头开下一轮（续写和重采样不扣轮次，由阶段自己把 `state.turn` 往回拨）；
 *   · `"end"`：整次运行到此为止——终态已经写回控制面，也已经发了事件。
 */
export type TurnStep = "proceed" | "next" | "end";

/**
 * 一次 Agent 运行里**跨轮会变**的格子。
 *
 * 每一格都被不止一个阶段读写（压缩、模型边界、一次模型调用、读回复各碰其中几格），所以收在这一处：
 * 有名字、有类型、有说明。
 */
interface LoopState {
  /**
   * 上一次真的准备好、要送上线的那份前缀指纹。**跨轮往前传**——
   * 只在开始时读一次外面给的值，之后由循环自己接着记。
   */
  lastDispatch: import("./model-dialogue.js").PreviousDispatch | undefined;
  lastSent: string | undefined;
  /**
   * 重采样过几次。**有上界**——「不扣轮次」少了上界就是个不会停的循环。
   */
  resamples: number;
  /**
   * 截断续写。回答被输出上限截在半句时**接着写，直到写完**：写出来的那段留在历史里，模型看得见自己
   * 写到了哪；每次续写都必须写出新正文，否则按重采样计。续写也有上界，到了还没写完就如实失败——
   * 半截回答不能当成完成交出去。
   */
  continuations: number;
  /** 这一段回答里之前几次续写已经说出的正文。收工时和最后一段拼成完整回答再过护栏。 */
  continuedText: string;
  /** Each turn can retry an explicit provider overflow twice, each time with less: once compacted, once with old content released. */
  overflowRetriedTurn: number;
  overflowRetries: number;
  // Protected content can itself exceed the soft trigger. After an actual
  // attempt, wait for another threshold's worth of growth, not another tool.
  // This is Run-local; hard-window and provider-overflow checks remain in force.
  compactedContextTokens: number;
  /** Monotonic counter bumped whenever compaction or memory retirement rewrites history in place. */
  compactionEpoch: number;
  /** What a withdrawal tore out of the earlier conversation could not be written again. Not tried at every step: the next compaction does it. */
  mendGivenUp?: boolean;
  /**
   * 这一跑**当前**往哪儿发。开始时冻的那份是起点；人中途换了模型，
   * 从下一个边界起这里就是新目标。备选链仍是开始时那份，接在它后面。
   */
  currentTarget: ModelTarget;
  /** 正在飞的那一次模型请求的句柄；没有在飞的就是 `undefined`。 */
  liveHandle: ModelNetworkHandle | undefined;
  /** 这一次生成被人打断了。只在确有请求在飞时才置位；每次发出前清零。 */
  generationInterrupted: boolean;
  /**
   * 当前轮次。
   *
   * 续写和重采样**不扣轮次**，所以它会被往回拨一格——这就是它必须是共享状态、而不是 `for` 的私有计数器的原因。
   */
  turn: number;
  resultCount: number;
}

/**
 * **一轮**里会变的格子：这一轮模型说了什么、要调什么、有没有被打断。
 *
 * 每一轮新开一份（`openTurnState`），流解析器的回调和这一轮的各阶段共同读写。**不放进 `LoopState`** 是有意的：
 * 迟到的流帧只会碰到它所属那一轮的这份，碰不到已经开始的下一轮。
 */
export interface TurnState {
  /** 这一轮模型要调的工具，按流里出现的顺序。明文写成的调用被提升时，整个换成提升出来的那一批。 */
  pending: ToolCall[];
  /** 这一轮被人打断了。**当轮作废，循环继续。** */
  interrupted: boolean;
  /** 这一轮说出的正文。推理和未知帧不进来——它们会作为「这一轮说了什么」回到下一轮的历史里。 */
  lifted?: true;
  turnText: string;
  /** 解析器报的失败。先攥着，流结束后按原路处理。 */
  failure: Extract<ModelEvent, { type: "failed" }> | undefined;
  /** 这一轮对方报的停止原因。截断续写靠它判。 */
  lastStop: StopReason | undefined;
  /** 这一轮最后一次准备好的请求；读原生内容块时要用它。 */
  wired: WireRequest | undefined;
  /** 最后一次准备好的那份请求整份的摘要，给签名的协议用（见 `frontsOf`）。 */
  front?: string;
  /** 真正发成功的那个目标；没发成功就是 `undefined`。 */
  usedTarget: ModelTarget | undefined;
  /**
   * 真正发成功的那一次调用（Host 句柄 id），和账上它的 `usage-recorded.callId` 相同。
   * 这一轮的回复被留下时，「读到」点名的就是它。
   */
  callId: string | undefined;
  /**
   * 这一轮请求**摆给模型的工具名**：声明了形状的（`toolSpecs()`），加上只列了名字的（`listedToolNames()`）。
   * 准备请求时填上；一次都没准备过就是空的。模型点的名字不在这里面，这一轮就不跑它（见 {@link mayRunCall}）。
   */
  offered: ReadonlySet<string>;
  /**
   * 只探测第一条尚未启动的调用，后面的调用必须等它启动或按序处理完才会被探测，所以只需保留一条判定。
   * 即使并发读因预算不足没能启动，流后补位也沿用原判定。
   */
  concurrencyDecision?: { readonly call: ToolCall; readonly concurrent: boolean };
  /** 同时飞过的调用各在第几个并发段（这一轮里从 1 数）。独自跑的不在里面。见 `loop-concurrency.ts`。 */
  groups: Map<ToolCall, number>;
  /** 这一轮已经编到第几个并发段。 */
  groupCount: number;
}

/**
 * 模型这一轮点的这个名字能不能跑：**必须是这一次请求摆出来的**，而且这一跑调得动（`isToolCallable`）。
 *
 * 只看后一条不够：接管之后名单换了，而旧角色的工具名还在历史里，模型照着历史点一个这次没摆出来的名字，
 * 不能因为它恰好还在这一跑的总名单里就跑（C-11）。不过这一关的那一条只回一条失败的工具结果，同一批里
 * 合法的照跑，不作废整批。
 */
export function mayRunCall(input: AgentLoopInput, turnState: TurnState, name: string): boolean {
  if (input.recipe.handoffPending || !turnState.offered.has(name)) return false;
  return isToolCallable(input.recipe, name)
    || (input.recipe.dispatchTool?.name === name && isToolCallable(input.recipe, "dispatch-subagent"));
}

/**
 * 一次 Agent 运行的**作用域**：账本、历史，和围绕它们的几条小规则（停机、前缀、可见 token 数、工具调用）。
 *
 * 引用本身不变（`readonly`）；会变的东西都在 `state` 里。
 */
export interface LoopScope {
  readonly remind: ReturnType<typeof createReminderFeed>;
  readonly input: AgentLoopInput;
  /** 跨轮会变的格子。 */
  readonly state: LoopState;
  /** 这一跑自己的账：轮次、token、费用、墙钟、工具次数。 */
  readonly budget: RunBudget;
  /** 一条护栏绊线就发终态；回 `true` 表示绊了。 */
  readonly trip: (stage: "input" | "output", outcome: GuardrailOutcome) => boolean;
  /** 重复提醒：到阈值只提醒一次，不停 Run。 */
  readonly repeats: RepeatWatch;
  /** 窗口硬上限（已解析）。 */
  readonly windowTokens: number;
  /**
   * 发生过的事：开场那几条，加这一跑里攒出来的。
   * 压缩**整段换掉它的内容**（`length = 0` 再填），所以引用不变、内容会变。
   */
  readonly history: AgentHistoryRecord[];
  /**
   * 这一轮里**没轮到就先开跑**的那几条读调用（流里提前开跑的，和池里先开的），按调用对象记着它们的结果（防重复 `call.id` 串读）。
   * 每轮清空。见 `loop-concurrency.ts`。
   */
  readonly earlyStarts: Map<ToolCall, Promise<ToolObservation>>;
  /** 有后代动作需要对账：这一跑不能继续。 */
  readonly needsReconcile: () => boolean;
  /** 人按了停止，或这一跑已经被取消。 */
  readonly runCancelled: () => boolean;
  /** 写终态：同时写回控制面、发事件。 */
  readonly done: (event: ModelEvent & { type: "completed" | "failed" | "cancelled" }) => void;
  /** 对正在飞的那次请求按控制面的意思动手：需要对账就取消；被打断就取消，并记下「这一次被打断」。 */
  readonly abortLiveGeneration: () => void;
  /** 给没跑的工具调用补一条占位结果（事件，必要时也进历史），不留孤立调用。 */
  readonly emitUnexecuted: (
    calls: readonly ToolCall[],
    why: "cancelled" | "interrupted" | "reconcile",
    intoHistory: boolean,
  ) => void;
  /** 按停机原因收尾：需要对账写 `failed`，否则写 `cancelled`；没跑的调用补占位。 */
  readonly concludeHalt: (calls: readonly ToolCall[], intoHistory: boolean) => void;
  /** 这一段回复连同它的思考留进历史：放进上下文的补充算读到。 */
  readonly keepReply: (turnState: TurnState, record: AgentHistoryRecord) => void;
  /** 会话的思考从哪来、留到哪去。没接上就只在这一跑里有。 */
  readonly thinking: RunThinking | undefined;
  /** 发出前、压缩前：给模型看过的有一样撤了，到此为止的思考全部走。换过目标又换回来、思考已经不在的那几步，也在这里改用数据说。 */
  readonly refreshThinking: () => Promise<void>;
  /** 放不下的时候：前几跑带来的思考先走，这一跑自己的不动。 */
  readonly letEarlierThinkingGo: () => void;
  /** 对方不收：到此为止想过的全部走，和看过的东西撤了一样。 */
  readonly dropAllThinking: () => void;
  /**
   * 运行时自己对模型说一句：还没做完接着做、一个字没说、被截断了接着写、收工钩子的理由、重复提醒。
   *
   * 说在哪就留在哪，这一跑后面的请求和下一跑的历史里都在原处，后来的话排在它后面：抽掉一句，它后面的缓存和思考就都不作数了。
   * 不钉住、不交给摘要器：压缩盖过它时拿走。
   */
  readonly say: (text: string) => void;
  /** 该停就收尾并回 `true`。 */
  readonly stopIfHalted: (calls: readonly ToolCall[], intoHistory: boolean) => boolean;
  /** 这一轮的前缀：调用方与角色打好的包，每轮现取。 */
  readonly prefix: () => readonly WireMessage[];
  /** 模型现在看得见的那些字，估成多少 token。 */
  readonly visibleTokens: () => number;
  /** 下一次模型请求前的安全点；回 `false` 表示该收尾了。 */
  readonly applyModelBoundary: () => Promise<boolean>;
  /** 把旧段压成摘要，原子换上。 */
  readonly compactOnce: (observed?: boolean, refused?: boolean, mend?: boolean) => Promise<CompactOnceResult>;
  /** 不调模型，丢掉旧内容，直到放得下 `limit`（不给就是窗口）。 */
  readonly release: ReturnType<typeof createRelease>;
  /**
   * 把一条工具调用交给调用器。流里提前开跑和流后补跑走同一份。
   * `modelCallId` 是产生这条调用的那次模型调用的编号（`usage-recorded.callId`），盖到副作用的归属上。
   */
  readonly invokeCall: (call: ToolCall, now: ClockReading, modelCallId?: string) => Promise<ToolObservation>;
}

/** 开一轮：每一格取它的初值。 */
export function openTurnState(): TurnState {
  return {
    pending: [],
    interrupted: false,
    turnText: "",
    failure: undefined,
    lastStop: undefined,
    wired: undefined,
    usedTarget: undefined,
    callId: undefined,
    offered: new Set(),
    groups: new Map(),
    groupCount: 0,
  };
}

/**
 * 搭起这一跑的作用域：会变的格子、账本、历史，和围绕它们的几条小规则（停机、前缀、可见 token 数、
 * 工具调用）。模型边界和压缩各在自己的文件里，这里只接线。
 *
 * 全是同步的、没有副作用：该先问的（输入护栏、预算起点）由调用方在这之前做完。
 */
function initialLoopState(input: AgentLoopInput): LoopState {
  return {
    lastDispatch: undefined,
    lastSent: input.recipe.previousFingerprint,
    resamples: 0,
    continuations: 0,
    continuedText: "",
    overflowRetriedTurn: -1,
    overflowRetries: 0,
    compactedContextTokens: 0,
    compactionEpoch: 0,
    currentTarget: {
      protocol: input.recipe.start.protocol,
      endpoint: input.recipe.start.endpoint,
      model: input.recipe.start.model,
      ...(input.recipe.start.credentialRef === undefined ? {} : { credentialRef: input.recipe.start.credentialRef }),
    },
    liveHandle: undefined,
    generationInterrupted: false,
    turn: 0,
    resultCount: 0,
  };
}

function toPrefixWire(messages: readonly ModelMessage[]): readonly WireMessage[] {
  return messages.map((message) => ({ kind: "text" as const, role: message.role, text: message.text, ...(message.zone === undefined ? {} : { zone: message.zone }) }));
}

export function sentHistoryOf(history: readonly AgentHistoryRecord[], limits: MicroCompactionLimits | undefined): readonly AgentHistoryRecord[] {
  return limits === undefined ? history : microCompactObservations(history, limits);
}

export function createLoopScope(
  input: AgentLoopInput,
  budget: RunBudget,
  trip: LoopScope["trip"],
  publish?: PublishCheckpoint,
  thinking?: RunThinking,
): LoopScope {
  const state: LoopState = initialLoopState(input);
  /**
   * 控制面状态每次现取。直接比较 `control.state` 会被收窄成一次快照，
   * 异步之后再比同一属性会变成永假。
   */
  const readControlState = (): AgentControlState => input.guards.control.state;
  const needsReconcile = (): boolean => readControlState() === "reconcile-required";
  /**
   * 终态**同时写回控制面**。
   *
   * 只发事件不写回的话，`control.state` 永远停在 `running`——照它画
   * 界面的人就永远看到「还在跑」。写回那一侧自己判「终态不改写」：
   * 人在模型还在吐字时点了停止，这一次不能因为后面那句 `completed`
   * 就变成成功。
   */
  const done = (event: ModelEvent & { type: "completed" | "failed" | "cancelled" }): void => {
    // 在终态之前：看到终态就开的下一跑，接得上这一份。
    thinking?.keep(history, state.currentTarget);
    input.guards.control.settle(
      event.type === "cancelled"
        ? input.guards.control.state === "stopped"
          ? "stopped"
          : "cancelled"
        : event.type,
    );
    input.run.emit(event);
  };
  const repeats = createRepeatWatch(input.guards.repeatNotice);
  const windowTokens = resolvedWindowTokens(input.guards.windowTokens);
  /**
   * 这一轮的**前缀**：调用方与角色打好的包。**每轮现取。**
   * 循环不暗加人格或固定工具流程；可用工具由本次规格和执行名单决定。
   *
   * 和历史分开有两个后果，两个都是要的：接管之后这里拿到的是新角色
   * 那一份；压缩压不到它——压的是发生过的事，而配方不是发生过的事。
   */
  const prefix = (): readonly WireMessage[] => toPrefixWire(input.recipe.prompt().messages);
  /** 发生过的事：开场那几条，加这一跑里攒出来的。压缩只收这一段。 */
  const history: AgentHistoryRecord[] = openingToHistory(input.recipe.opening);
  if (thinking) bringThinking(history, thinking.earlier, state.currentTarget);
  const visibleTokens = (): number => windowTokensUsed(
    prefix(), sentHistoryOf(history, input.guards.microCompaction),
    input.recipe.toolSpecs(), input.guards.tokenCounter,
  );
  const runCancelled = (): boolean =>
    input.run.isCancelled() || input.guards.control.shouldStop();
  /**
   * 这一轮里**没轮到就先开跑**的那几条（流里提前开跑的，和流后池里先开的），按调用对象记着它们的结果。
   *
   * 只有连着的一段可并发读调用会进来，同时最多池宽那么多条（见 `loop-concurrency.ts`）。
   * 每轮清空：上一轮攥着的结果不会漏到下一轮。
   */
  const earlyStarts = new Map<ToolCall, Promise<ToolObservation>>();
  const abortLiveGeneration = (): void => {
    if (state.liveHandle === undefined) {
      return;
    }
    if (needsReconcile()) {
      void input.wire.host.cancelModelNetwork(state.liveHandle);
      return;
    }
    if (runCancelled() || !input.guards.control.shouldInterrupt()) {
      return;
    }
    state.generationInterrupted = true;
    void input.wire.host.cancelModelNetwork(state.liveHandle);
  };
  const emitUnexecuted = (
    calls: readonly ToolCall[],
    why: "cancelled" | "interrupted" | "reconcile",
    intoHistory: boolean,
  ): void => {
    const untouched =
      why === "cancelled"
        ? "TOOL_INTERRUPTED: this run was cancelled before the tool ran. Nothing ran."
        : why === "interrupted"
          ? "TOOL_INTERRUPTED: this turn was interrupted before the tool ran. Nothing ran."
          : "TOOL_INTERRUPTED: this run stopped because an earlier action needs reconciliation. Nothing ran.";
    for (const missed of calls) {
      // 提前开跑过的读：**不说「什么都没跑」**——它可能跑了，也可能还停在动手前的钩子里；这一轮作废，结果丢了；世界没变。
      const text = earlyStarts.has(missed)
        ? `TOOL_INTERRUPTED: this turn was ${why === "reconcile" ? "stopped" : why}; this read-only call was under way and any result of it was discarded. Nothing changed.`
        : untouched;
      state.resultCount++;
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
  const keepReply = (turnState: TurnState, record: AgentHistoryRecord): void => {
    // 从正文里提出来的调用不是对方的原生调用，那一份原生内容对不上。
    const native = turnState.lifted ? undefined : turnState.wired?.parser.nativeContent?.();
    const target = turnState.usedTarget;
    const written: AgentHistoryRecord = native !== undefined && target !== undefined && record.kind !== "tool-result" &&
        native.some(block => record.kind === "assistant-tools" || block.type === "thinking" || block.type === "redacted_thinking" || block.type === "reasoning_content")
      ? { ...record, native, nativeTarget: { protocol: target.protocol, endpoint: target.endpoint, model: target.model,
          ...(target.credentialRef && { credentialRef: target.credentialRef }) },
        ...(turnState.front !== undefined && native.some(isSigned) && { front: turnState.front }) } : record;
    // A step is found by its results. A reply without one is found by the call that wrote it.
    history.push(turnState.callId === undefined ? written : { ...written, reply: replyKey({ ...(thinking && { run: thinking.run }), callId: turnState.callId })!,
      ...(written.kind === "text" && { cursor: { through: { results: state.resultCount, reply: turnState.callId } } }) });
    input.guards.control.noteReplyKept(turnState.callId);
  };
  const say = (words: string): void => {
    const note = runtimeNote(words);
    history.push(note);
    input.run.emit({ type: "runtime-said", text: note.text });
  };
  /** 同一份调用参数：提前开跑和流后补跑都走它——两条路一份判据。 */
  const invokeCall = (call: ToolCall, now: ClockReading, modelCallId?: string): Promise<ToolObservation> =>
    input.work.invoker.invoke({
      request: forPendingReply({
        name: call.name,
        args: call.input,
        callId: call.id,
        ...(modelCallId === undefined ? {} : { modelCallId }),
      }),
      run: input.work.runTool,
      // 派出前再确认这一轮的模式限制没变。
      recheck: () => !input.guards.control.shouldStop() && !input.run.isCancelled(),
      recheckInput: () => !input.guards.control.shouldStop() && !input.run.isCancelled(),
      now,
      ...(input.run.signal === undefined ? {} : { signal: input.run.signal }),
      ...awaitingEventsTo((event) => input.run.emit(event)),
    });
  const applyModelBoundary = createModelBoundary({ input, state, history, repeats });
  const settleThinking = (gone: boolean): void => {
    const told = tellGoneSteps(history, state.currentTarget, paramsForTarget(input.recipe.start, state.currentTarget), thinking?.run);
    if (gone || told) state.compactionEpoch += 1;
  };
  const refreshThinking = async (): Promise<void> => settleThinking(
    thinking !== undefined && await thinking.refresh(history, (await input.run.now()).wallTimeMs, input.run.signal) && dropThinking(history));
  const compaction = { publish, input, state, history, budget, windowTokens, needsReconcile, prefix, visibleTokens, thinking, refreshThinking };
  const compactOnce = createCompactOnce(compaction);
  const release = createRelease(compaction);

  return {
    remind: createReminderFeed(input.work.reminders, input.work.reminderLimits),
    input,
    state,
    budget,
    trip,
    repeats,
    windowTokens,
    history,
    earlyStarts,
    needsReconcile,
    runCancelled,
    done,
    abortLiveGeneration,
    emitUnexecuted,
    concludeHalt,
    keepReply,
    say,
    thinking,
    refreshThinking,
    letEarlierThinkingGo: () => settleThinking(thinking !== undefined && leaveThinking(history, thinking.earlier)),
    dropAllThinking: () => settleThinking(dropThinking(history)),
    stopIfHalted,
    prefix,
    visibleTokens,
    applyModelBoundary,
    compactOnce,
    release,
    invokeCall,
  };
}

/**
 * 一次工具调用落到等人上时，怎样变成 Run 的事件。
 *
 * 落到等人上就发一条事件然后**停住**。不发的话，「有一笔在等人」这件事在界面上无从表达；不停的话，
 * 模型会收到一句「你的工具挂了」并接着干——那是把询问读成了拒绝。循环自己的调用和编排脚本 / 配方里的
 * 每一步共用这一份，所以两边的事件形状只有一个主人。
 */
export function awaitingEventsTo(
  emit: (event: ModelEvent) => void,
): Pick<Parameters<ToolInvoker["invoke"]>[0], "onAwaiting" | "onAwaitingInput" | "onAwaitingInputClosed"> {
  return {
    onAwaiting: (effect) => {
      if (effect.pending === undefined) {
        return;
      }
      emit({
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
      emit({
        type: "awaiting-input",
        pendingRef: question.pendingRef,
        kind: question.kind,
        why: question.why,
        ...(question.origin === undefined ? {} : { origin: question.origin }),
        ...(question.about === undefined ? {} : { about: question.about }),
      });
    },
    onAwaitingInputClosed: (closed) => {
      emit({
        type: `pending-${closed.state}`,
        pendingRef: closed.pendingRef,
        ...(closed.about === undefined ? {} : { about: closed.about }),
      });
    },
  };
}
