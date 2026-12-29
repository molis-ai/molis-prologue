import type { ClockPort, ModelNetworkPort } from "../../host/core/index.js";
import {
  createPrologueError,
  fingerprintText,
  isPrologueError,
  mintRef,
  errorFromUnknown,
  stableStringify,
  type ExactRef,
  type PrologueError,
} from "../../kernel/core/index.js";
import { visibleUnderPrivacy } from "./metadata.js";
import type { BoundAttachments } from "../../resource/core/index.js";
import {
  assertDeclaredToolsSupported,
  assertParamsSupported,
  checkDeclaredToolCalls,
  checkLocalStructure,
  assertModelEndpoint,
  decidePromptCache,
  sendModelAttempts,
  paramsForTarget,
  prepareWire,
  systemZoneOf,
  type ResourceBinding,
  type SelectAdapter,
  type ToolCall,
  type UsageLedger,
  type ModelParams,
  type ModelAnswerReader,
  type ModelRetry,
  type ModelTarget,
} from "../../model/core/index.js";
import type { ModelEvent, StartRunInput } from "../../model/core/index.js";
import type { RunProgressBlock } from "./run-journal.js";

/**
 * 流式文字和工具生成进度：**先推后存**——已推未存的是正在写的那一块，加它之后攒下的流式文字（不加背压）。其余事件都是边界事件
 * ——App 可能据它行动或记账——存下才推。
 */
export function isStreamedEvent(event: ModelEvent): event is Extract<ModelEvent, { type: "text-delta" | "reasoning-delta" | "tool-generation" }> {
  return event.type === "text-delta" || event.type === "reasoning-delta" || event.type === "tool-generation";
}

/**
 * 只有流式文字待存时，攒到这么多字才写一块。边界事件、`flushProgress`、封口立刻写；终态整本写。
 * 这是写放大的界，不是业务上限：崩溃丢的是这一段加正在写的那一块，丢了以 `readRunProgress` / `replay` 为准。
 */
const STREAMED_BLOCK_CHARS = 8 * 1024;

/**
 * `tripped` 是**跑成了但不许放行**。
 *
 * 它不是 `failed`（那是没跑成），也不是 `completed`（那是产出放行了）。
 * 混成一个的话，「模型答完了但内容不合规」会被读成「调用挂了」，
 * 而重试一次挂了的调用是合理的、重试一次被拦下的产出不是。
 */
const TERMINAL_RUN_STATES = [
  "completed",
  "failed",
  "cancelled",
  "tripped",
] as const;

export type TerminalRunState = (typeof TERMINAL_RUN_STATES)[number];

export type RunState = "prepared" | "running" | TerminalRunState;

/** 到了就不再动的那几个。**只有它们让 `onTerminal` 叫一次。** */
export function isTerminalRunState(state: string): state is TerminalRunState {
  return (TERMINAL_RUN_STATES as readonly string[]).includes(state);
}

/**
 * 读盘时的 Run 状态。`D-32` 退役的熔断终态 `circuit-tripped` 旧盘上还有：一律按 `failed` 认，
 * 旧会话照常打开、续跑、导出，不被列成未结束。所有读落盘 Run 状态的地方都走这一个。
 */
export function storedRunState(state: string): string {
  return state === "circuit-tripped" ? "failed" : state;
}

/** 事件种类是否就是 Run 的终态。和 `isTerminalRunState` 同一份名单。 */
export function isTerminalEventType(type: string): type is TerminalRunState {
  return isTerminalRunState(type);
}

/** 账上的开场：人这一轮新说的话。不走 `emit`，状态机不动。 */
export function openingEvents(
  messages: StartRunInput["messages"],
  startedAtMs: number,
  injected: readonly { readonly envelope: string; readonly text: string; readonly unread?: true }[] = [],
): ModelEvent[] {
  return messages
    .filter((message) => message.role !== "assistant")
    .map((message, index) => ({
      type: "prompt" as const,
      role: message.role as "system" | "user",
      text: injected[index]?.text ?? message.text,
      atMs: startedAtMs,
      ...(injected[index] ? { source: "peer" as const, injection: mintRef("envelope", injected[index]!.envelope), ...(injected[index]!.unread && { unread: true as const }) } : {}),
    }));
}

/**
 * 开始前的预检。失败则**连记录都没有**——不合法输入不能冒充一次已执行。
 */
export function assertRunStartable(input: {
  readonly start: StartRunInput;
  readonly queuedOpening?: boolean;
  /** 带驱动器就不是单次调用：`start.tools` 只有单次调用发。 */
  readonly drive?: RunDriver;
  readonly selectAdapter: SelectAdapter;
  readonly assertBindable: (binding: ResourceBinding) => void;
}): ReturnType<SelectAdapter> {
  const adapter = input.selectAdapter(input.start.protocol);
  assertParamsSupported(adapter, input.start.params ?? {});
  if (!input.drive && input.start.params?.toolChoice === "required" && !input.start.tools?.length) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A required tool call needs a declared tool.");
  }
  if (input.start.tools !== undefined) {
    if (input.drive !== undefined) {
      throw createPrologueError(
        "RUNTIME_OPTIONS_INVALID",
        "start.tools is sent only by a single model call; an Agent run takes its tools from its own tool list.",
      );
    }
    assertDeclaredToolsSupported(input.start.tools);
  }
  for (const binding of input.start.attachments ?? []) {
    input.assertBindable(binding);
  }
  assertModelEndpoint(input.start.endpoint);
  if (typeof input.start.model !== "string" || input.start.model.length < 1) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "model is required.");
  }
  if (!Array.isArray(input.start.messages) || input.start.messages.length < 1 && !input.queuedOpening) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "messages are required.");
  }
  return adapter;
}

export function assertRunAcceptance(check?: () => void): void {
  const result: unknown = check?.();
  if (result !== null && typeof result === "object" && "then" in result && typeof result.then === "function") {
    void Promise.resolve(result).catch(() => undefined);
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "The Run acceptance check must be synchronous.");
  }
}

/**
 * 一次 Run 的执行驱动。它拿到的只有三样：往事件账里写、问有没有被取消、
 * 报告当前的出网句柄好让取消能传下去。**拿不到 Run 的内部状态。**
 */
export type RunDriver = (input: {
  readonly eventCount: () => number;
  /** Everything this Run has put into its ledger so far. */
  readonly events: () => readonly ModelEvent[];
  readonly emit: (event: ModelEvent) => void;
  /** 等待已有过程保存并发布，让边界上的干预先于下一步执行。 */
  readonly flushProgress: (through?: "current") => Promise<void>;
  readonly isCancelled: () => boolean;
  readonly setHandleId: (id: string | undefined) => void;
  /**
   * 它在驱动哪一次 Run。
   *
   * 装配根要靠它给这一轮打的检查点标上归属——**按消息回退按归属挑**。
   * 驱动器仍然拿不到 Run 的内部状态，只是知道自己是谁。
   */
  readonly runRef: ExactRef<"run">;
  /**
   * 取消请求发出时立刻通知。**不能等当前工作结束再杀前台命令。**
   *
   * 已经点过取消再订阅的，回调马上跑一次。
   */
  readonly onCancelRequest: (listener: () => void) => () => void;
  /**
   * 正常关机把这一跑停放、封了口时立刻通知。这一跑在本进程里不会再往下走：驱动器收到后放下它挂着的一切
   * （墙钟定时器、网络边界、订阅）就返回，不收场、不记事件——封了口的 Run 本来也不再记。
   *
   * 已经封过口再订阅的，回调马上跑一次。
   */
  readonly onSeal: (listener: () => void) => () => void;
}) => Promise<void>;

export interface Run {
  /** 精确引用。已终态之后可以拿它回放，Provider 调用次数为零。 */
  readonly ref: ExactRef<"run">;
  readonly state: RunState;
  subscribe(listener: (event: ModelEvent) => void): () => void;
  cancel(): Promise<void>;
}

interface RunStartInput {
  /** Cancellation can precede the published terminal receipt. Keep this check internal. */
  readonly onActivity?: (canAct: () => boolean) => void;
  readonly isStopping?: () => boolean;
  /** **只要出网那四个方法加读钟。** 见 `ModelNetworkPort` / `ClockPort`。 */
  /** Bound only on a private one-shot Session, never supplied through startRun. */
  summary?: { readonly transcript: readonly import("../../model/core/index.js").WireMessage[]; readonly listedTools: readonly string[]; readonly parentThrough: number };
  readonly onSingleDispatch?: () => void;
  readonly modelRetry?: ModelRetry | undefined;
  readonly modelAnswers?: ModelAnswerReader | undefined;
  readonly fallbackParams?: (target: ModelTarget) => ModelParams;
  readonly beforeSingleDispatch?: () => Promise<void | (() => void)>;
  host: ModelNetworkPort & ClockPort;
  start: StartRunInput;
  runRef: ExactRef<"run">;
  /**
   * 到终态时把整本事件账交给 Session 存下来，供按引用回放。
   *
   * 一起交出去的还有**停在哪一种终态**：状态机在这一侧，让上面从
   * 事件里再猜一遍的话，判据就有两份，而只有这一份是真的。
   */
  onTerminal: (
    runId: string,
    events: readonly ModelEvent[],
    state: TerminalRunState,
    unconfirmed?: PrologueError,
  ) => void | Promise<void>;
  /**
   * Session 存下一块过程（账上 `[from, from + events.length)`）。边界事件存下才发布；流式文字先发布，晚于它存下。
   */
  onProgress?: (runId: string, block: RunProgressBlock) => Promise<void>;
  /** Register terminal settlement before waiting for the preceding progress write. */
  onTerminalPending?: (settlement: Promise<void>) => void;
  /**
   * 可替换的执行驱动。不给就是「打一次模型」；装配根可以换成 Agent
   * 循环或别的驱动。**这是策略槽，不是让调用方绕过 Run 状态机的口子**——
   * 事件仍然只能经 `emit` 落账。
   */
  drive?: RunDriver;
  /**
   * 这一轮开始的时刻，**Session 读 Host 的钟读来的**。
   *
   * 从上面传进来而不是在这儿读：这里构造 `Run` 是同步的，而读钟是
   * 异步的。JS 自己的钟不能用——时刻要由 Host 说了算。
   */
  startedAtMs: number;
  /**
   * 这条会话现在开没开隐私。**每条事件现读**——人跑到一半打开，
   * 后面那些就该收着。不给就是没开。
   */
  privacy?: () => boolean;
  /** 装配好的协议名单。取不到对应 adapter 就失败，不回落。 */
  selectAdapter: SelectAdapter;
  /**
   * 把资源绑定解析成占位串和 Host 位置。**血缘核对在这里发生**——
   * Run 自己不认识资源，也拿不到字节。
   */
  bindAttachments: (bindings: readonly ResourceBinding[], nowMs: number) => BoundAttachments;
  /** 跨次预算。**上限已到就不发出**。 */
  usage: UsageLedger;
  /** 上一次发出去时的打包指纹，用来判本地缓存失效。 */
  previousFingerprint?: string;
  /** 只核血缘的那一半。创建时用——那一刻还没有 Host 的钟。 */
  assertBindable: (binding: ResourceBinding) => void;
  /**
   * 正常关机要停放这一跑时，装配根拿到的封口。封了口这一跑不再记任何事件、不再收场，取消也不再动它：
   * 封口前已进账的（含已推的流式文字）存成最后一块，落盘的前缀就停在封口那一刻。返回的 Promise 在这最后一块落定后才兑现。
   */
  onSealable?: (seal: () => Promise<void>) => void;
  /**
   * 账的开场。不给就是 `openingEvents(start.messages)`。Session 带着会话排队里的输入开跑时，
   * 开场后面接着那几条（同一个编号、标着带进来）——和落盘的开始记录是同一份。
   */
  opening?: readonly ModelEvent[];
  queuedOpening?: boolean;
}

function terminalCommitFailureEvent(): ModelEvent {
  return {
    type: "failed",
    error: createPrologueError(
      "SESSION_LEDGER_COMMIT_FAILED",
      "The terminal run ledger could not be committed.",
    ),
  };
}

/** The ledger and every observer may share a read-only event, never a mutable producer frame. */
export function eventSnapshot(event: Extract<ModelEvent, { type: "command-progress" }>): Extract<ModelEvent, { type: "command-progress" }>;
export function eventSnapshot(event: ModelEvent): ModelEvent;
export function eventSnapshot(event: ModelEvent): ModelEvent {
  if (event.type === "failed" || event.type === "compaction-failed") {
    const failure = event.error;
    const error = createPrologueError(failure.code, failure.safeMessage, failure);
    if (failure.subject) Object.defineProperty(error, "subject", {
      value: Object.freeze({ ...failure.subject }), enumerable: true,
    });
    return Object.freeze({ ...event, error: Object.freeze(error) });
  }
  // Most streaming events contain only strings and numbers. Never serialize the entire history per delta.
  if (!Object.values(event).some(value => value !== null && typeof value === "object")) return Object.freeze({ ...event });
  const result = structuredClone(event);
  const pending: object[] = [result];
  while (pending.length) {
    const item = pending.pop()!;
    if (Object.isFrozen(item)) continue;
    Object.freeze(item);
    for (const value of Object.values(item)) if (value && typeof value === "object") pending.push(value);
  }
  return result;
}

function replayPublishedUnderPrivacy(
  buffer: readonly ModelEvent[],
  getPublished: () => number,
  isPrivate: () => boolean,
  isActive: () => boolean,
  listener: (event: ModelEvent) => void,
): void {
  for (let i = 0; i < getPublished(); i += 1) {
    if (!isActive()) break;
    const event = buffer[i];
    if (event === undefined) continue;
    const outward = visibleUnderPrivacy(event, isPrivate());
    if (outward !== undefined) listener(outward);
  }
}

/**
 * Single-shot Run prompt-cache fingerprint matching the Agent loop's Two-Zone contract:
 * when Static `system` messages are present, the cached prefix is keyed on them (ignoring
 * Dynamic `system` notes and trailing user turns); otherwise hashes all messages including
 * dynamic-only `system` blocks so changing them invalidates the single-shot cache prefix.
 */
export function singleShotCacheFingerprint(start: StartRunInput): string {
  const staticSystem = start.messages
    .filter((message) => message.role === "system" && message.zone !== "dynamic")
    .map((message) => message.text);
  const basis =
    staticSystem.length > 0
      ? staticSystem
      : start.messages.map((message) => [message.role, systemZoneOf(message.role, message.zone) ?? "static", message.text]);
  // 工具表在请求前缀里：声明变了前缀就变了。没声明工具的照旧算，指纹不变。
  return fingerprintText(stableStringify([start.protocol, start.endpoint, start.model, basis,
    ...(start.tools === undefined ? [] : [start.tools])]));
}

export function startRun(input: RunStartInput): Run {
  const adapter = assertRunStartable(input);

  const listeners = new Set<(event: ModelEvent) => void>();
  /*
   * 账从**人说的那句**起头。
   *
   * 直接落进账里，不走 `emit`：`emit` 会把状态从 `prepared` 推到
   * `running`，而这时候一个字节都还没发出去；订阅者也不该在 Run
   * 真正开跑之前先收到几条事件。**账要完整，状态机不动。**
   *
   * `assistant` 的那些是调用方带过来的上一轮，已经在上一本账里了
   * ——再记一遍就成了两份。
   */
  const buffer: ModelEvent[] = (input.opening ?? openingEvents(input.start.messages, input.startedAtMs)).map(eventSnapshot);
  /**
   * 已经对外发布的前缀，**按账序**：事件在账里的下标就是它的序号，进缓冲那一刻定下，现场流和回放逐条相同。
   * 开场 prompt 一开始就能给订阅者；流式文字进账当拍就推；边界事件要等它所在那一块提交成功，
   * 终态要等整本账提交成功——提交中把 `completed` 发出去，等于告诉人「已完成且已保存」。
   * 一条边界事件还没存下时，排在它后面的流式文字也等着，不越过它。
   *
   * 游标在通知之前前移；正在通知时新进来的事件等到当前这条每个订阅者
   * 都收到，再按账序接着发。否则同步重入（pause → agent-control）会把
   * 正在发的那条再读一遍，后一个观察者还会先看到后一条。
   */
  let published = buffer.length;
  /** 允许公开到哪：已存下的前缀，再接上紧随其后的流式文字。 */
  let revealable = published;
  let revealing = false;
  let state: RunState = "prepared";
  let handleId: string | undefined;
  let cancellation: "requested" | "shutdown" | undefined;
  let terminalPublished: Promise<void> | undefined;
  let progressTail = Promise.resolve();
  let progressWriting = false;
  let requestedPrefix = buffer.length;
  let savedPrefix = buffer.length;
  /** 已推、还没交去存的流式文字有多少字。 */
  let pendingStreamChars = 0;
  // Control receipts acknowledge their own prefix. An unrelated later block may be slow or fail.
  const acknowledgements = new Set<{ through: number; resolve: () => void; reject: (error: PrologueError) => void }>();
  let progressFailure: PrologueError | undefined;
  let sealed = false;
  const sealListeners = new Set<() => void>();
  const cancelListeners = new Set<() => void>();
  const onCancelRequest = (listener: () => void): (() => void) => {
    cancelListeners.add(listener);
    if (cancellation) {
      listener();
    }
    return () => {
      cancelListeners.delete(listener);
    };
  };

  // A single replaceable output sample waits behind any unsaved boundary. It is never
  // appended to the replay buffer, collected in a journal chunk or sent to late subscribers.
  let liveOutput: Extract<ModelEvent, { type: "command-progress" }> | undefined;
  const reveal = (): void => {
    if (revealing) {
      return;
    }
    revealing = true;
    try {
      while (published < revealable || (liveOutput && published === buffer.length)) {
        const inLedger = published < revealable;
        const event = inLedger ? buffer[published++] : liveOutput;
        if (!inLedger) {
          liveOutput = undefined;
          if (cancellation || sealed) continue;
        }
        if (event === undefined) {
          continue;
        }
        const outward = visibleUnderPrivacy(event, input.privacy?.() ?? false);
        if (outward === undefined) {
          continue;
        }
        for (const listener of [...listeners]) {
          if (!listeners.has(listener)) {
            continue;
          }
          try {
            listener(outward);
          } catch {
            // 单个订阅者回调抛错不得阻断其余订阅者或中断事件推进。
          }
        }
      }
    } finally {
      revealing = false;
    }
  };

  /** 终态那一条不进过程块：它跟整本账一起写。 */
  const ledgerEnd = (): number => isTerminalRunState(state) ? buffer.length - 1 : buffer.length;
  /** 已存前缀后面紧跟的流式文字可以推了；碰到下一条没存的边界事件就停。 */
  const advanceStreamed = (): void => {
    const end = ledgerEnd();
    while (revealable < end && isStreamedEvent(buffer[revealable]!)) revealable += 1;
  };

  const queueProgress = (): void => {
    // 终态已提出：剩下的随整本账一起写，不再另起一块和它抢。
    if (isTerminalRunState(state)) return;
    requestedPrefix = ledgerEnd();
    if (input.onProgress === undefined) {
      revealable = Math.max(revealable, requestedPrefix);
      reveal();
      return;
    }
    if (progressWriting) return;
    progressWriting = true;
    progressTail = (async () => {
      // Synchronous bursts and events arriving during I/O share one block.
      await Promise.resolve();
      try {
        while (savedPrefix < requestedPrefix) {
          // 一块装下此刻账上还没存的全部（含请求之后才进来的流式文字）。
          const from = savedPrefix;
          const end = ledgerEnd();
          pendingStreamChars = 0;
          try {
            await input.onProgress!(input.runRef.id, { from, events: buffer.slice(from, end), prefix: () => buffer.slice(0, end) });
          } catch (error) {
            progressFailure = isPrologueError(error) && error.code === "STORAGE_RECONCILE_REQUIRED" ? error
              : createPrologueError("SESSION_LEDGER_COMMIT_FAILED", "Run progress could not be saved during execution. Execution was stopped; only committed history is durable.");
            for (const pending of acknowledgements) pending.reject(progressFailure);
            acknowledgements.clear();
            cancellation ??= "requested";
            for (const listener of [...cancelListeners]) listener();
            if (handleId !== undefined) void input.host.cancelModelNetwork({ id: handleId }).catch(() => undefined);
            if (!isTerminalRunState(state)) emit({ type: "failed", error: progressFailure });
            throw progressFailure;
          }
          savedPrefix = end;
          for (const pending of acknowledgements) {
            if (pending.through <= end) {
              pending.resolve();
              acknowledgements.delete(pending);
            }
          }
          revealable = Math.max(revealable, end);
          advanceStreamed();
          reveal();
        }
      } finally {
        progressWriting = false;
        if (acknowledgements.size > 0) {
          const failure = progressFailure ?? createPrologueError("RUN_NOT_RUNNING", "The run ended before the input could be saved.");
          for (const pending of acknowledgements) pending.reject(failure);
          acknowledgements.clear();
        }
      }
    })();
    void progressTail.catch(() => undefined);
  };

  const emit = (event: ModelEvent): void => {
    if (sealed || isTerminalRunState(state)) {
      return;
    }
    if (event.type === "command-progress" && event.phase === "running" && (event.bytes ?? 0) > 0) {
      if (!cancellation) {
        liveOutput = eventSnapshot(event);
        reveal();
      }
      return;
    }
    liveOutput = undefined;
    if (event.type === "tool-generation" && handleId !== undefined) event = { ...event, modelCallId: handleId };
    if (event.type === "cancelled") event = cancellation === "shutdown" ? { type: "cancelled", reason: "shutdown" } : { type: "cancelled" };
    let terminal = false;
    if (isTerminalEventType(event.type)) {
      state = event.type;
      terminal = true;
    } else if (state === "prepared") {
      state = "running";
    }
    buffer.push(eventSnapshot(event));
    if (terminal) {
      // 事件账是规范事实。回放读的是它，不是再打一次模型。
      // **账不过隐私筛**：隐私开关管的是谁看得见，不是发生过没有。
      //
      // **收场由这儿说**：状态机在这一侧，让上面从事件里再猜一遍
      // 的话，判据就有两份，而只有这一份是真的。
      terminalPublished = (async () => {
        await progressTail.catch(() => undefined);
        if (progressFailure !== undefined) {
          discardUncommittedInputs(buffer, savedPrefix);
          // A fast driver may finish while a progress write is still pending.
          // Its provisional completion cannot turn a failed save into success.
          state = "failed";
          buffer[buffer.length - 1] = eventSnapshot({ type: "failed", error: progressFailure });
          await work.catch(() => undefined);
        }
        try {
          await input.onTerminal(input.runRef.id, [...buffer], state as TerminalRunState,
            progressFailure?.code === "STORAGE_RECONCILE_REQUIRED" ? progressFailure : undefined);
        } catch (error) {
          if (!sealed && !(isPrologueError(error) && error.code === "SESSION_NOT_ACTIVE")) {
            state = "failed";
            if (progressFailure?.code !== "STORAGE_RECONCILE_REQUIRED") {
              buffer[buffer.length - 1] = eventSnapshot(terminalCommitFailureEvent());
            }
            revealable = buffer.length;
            reveal();
          }
          throw error;
        }
        revealable = buffer.length;
        reveal();
      })();
      input.onTerminalPending?.(terminalPublished);
      void terminalPublished.catch(() => undefined);
      return;
    }
    /*
     * 对外这一份**过一遍隐私筛**（在 `reveal` 里）。
     *
     * 每条现读一次开关，不是开跑时定死：人跑到一半打开隐私，后面
     * 那些就该收着——**已经发出去的不追回**，那是另一回事。
     */
    if (isStreamedEvent(event)) {
      // 当拍就推，不等盘；攒够一块才交去存，下一条边界事件会把它们一起带走。
      advanceStreamed();
      reveal();
      pendingStreamChars += event.type === "tool-generation" ? JSON.stringify(event).length : event.text.length;
      if (pendingStreamChars >= STREAMED_BLOCK_CHARS || input.onProgress === undefined) queueProgress();
      return;
    }
    queueProgress();
  };

  const work = (async () => {
    // 装配根可以塞一个驱动器进来（例如 Agent 循环）。**Session 不认识
    // 那是什么**——它只拥有 Run 的状态、事件顺序和终态。
    if (input.drive !== undefined) {
      try {
        await input.drive({
          runRef: input.runRef,
          emit,
          eventCount: () => buffer.length,
          events: () => buffer,
          flushProgress: async (through) => {
            // 攒着的流式文字也一起存下：边界上的干预要落在已存的账上。
            if (progressFailure !== undefined) throw progressFailure;
            const end = ledgerEnd();
            if (savedPrefix < end) queueProgress();
            if (through === "current" && input.onProgress !== undefined && savedPrefix < end) {
              if (!progressWriting || requestedPrefix < end) throw createPrologueError("RUN_NOT_RUNNING", "The run ended before the input could be saved.");
              return new Promise<void>((resolve, reject) => acknowledgements.add({ through: end, resolve, reject }));
            }
            // Publication callbacks may append another control event.
            while (progressWriting) await progressTail;
            if (progressFailure !== undefined) throw progressFailure;
          },
          isCancelled: () => cancellation !== undefined,
          setHandleId: (id: string | undefined) => {
            handleId = id;
          },
          onCancelRequest,
          onSeal: (listener) => {
            sealListeners.add(listener);
            if (sealed) listener();
            return () => {
              sealListeners.delete(listener);
            };
          },
        });
      } catch (error) {
        if (!isTerminalRunState(state)) {
          emit({ type: "failed", error: errorFromUnknown(error) });
        }
        return;
      }
      if (!isTerminalRunState(state)) {
        if (cancellation) {
          emit({ type: "cancelled" });
        } else {
          emit({
            type: "failed",
            error: createPrologueError(
              "AGENT_CONTROL_INVALID",
              "The agent loop returned without a terminal state.",
            ),
          });
        }
      }
      return;
    }
    try {
      const bound = input.bindAttachments(input.start.attachments ?? [], (await input.host.readClock()).wallTimeMs);
      let fingerprint = input.previousFingerprint;
      const result = await sendModelAttempts({
        start: input.start, primary: input.start, host: input.host, usage: input.usage,
        retry: input.modelRetry, answers: input.modelAnswers, now: () => input.host.readClock(), emit,
        cancelled: () => cancellation !== undefined || sealed,
        subscribe(wake) {
          sealListeners.add(wake);
          const unsubscribe = onCancelRequest(wake);
          return () => { unsubscribe(); sealListeners.delete(wake); };
        },
        setHandle(handle) {
          handleId = handle?.id;
          if (handle && !cancellation && !sealed) state = "running";
        },
        prepare(target, send) {
          const primary = target === input.start;
          const protocol = primary ? adapter : input.selectAdapter(target.protocol);
          const params = primary ? input.start.params ?? {} :
            input.fallbackParams?.(target) ?? paramsForTarget(input.start, target);
          const sending = singleShotCacheFingerprint({ ...input.start, ...target });
          const cache = decidePromptCache({
            state: { mode: input.start.promptCache ?? "off", fingerprint },
            fingerprint: sending, providerSupports: protocol.supportsPromptCache,
          });
          let structuredText = "";
          const toolCalls: ToolCall[] = [];
          const wired = prepareWire(protocol, {
            model: target.model, messages: input.start.messages, params,
            ...(input.start.tools === undefined ? {} : { tools: input.start.tools }),
            ...(input.summary && { transcript: input.summary.transcript, listedTools: input.summary.listedTools }),
            attachments: bound.wire,
            cache: { useCache: cache.useCache, ...(input.summary && { parentThrough: input.summary.parentThrough }) },
          }, event => {
            if (event.type === "text-delta" && params.structured?.schema) structuredText += event.text;
            if (event.type === "tool-call") toolCalls.push(event.call);
            if (event.type === "completed") {
              // Validate before settlement, retaining every received delta and tool call.
              try {
                if (params.structured?.schema && params.structured.mode !== "none") {
                  checkLocalStructure(structuredText, params.structured.schema);
                }
                if (input.start.tools) checkDeclaredToolCalls(toolCalls, input.start.tools, params.toolChoice === "required");
              } catch (error) {
                send({ type: "failed", error: event.stopReason === "max-tokens"
                  ? createPrologueError("MODEL_OUTPUT_TRUNCATED", "The model stopped at its output limit before the answer was complete.")
                  : errorFromUnknown(error) });
                return;
              }
            }
            send(event);
          });
          return {
            wired, attachments: bound.substitutions,
            onDispatched() {
              fingerprint = sending;
              input.onSingleDispatch?.();
            },
            beforeDispatch: async () => {
              const check = input.beforeSingleDispatch && await input.beforeSingleDispatch();
              if (check !== undefined && typeof check !== "function") {
                throw createPrologueError("RUNTIME_OPTIONS_INVALID", "The final dispatch check must be a function.");
              }
              return () => {
                if (cancellation || sealed) throw createPrologueError("CANCELLED", "The model call is no longer active.");
                const result: unknown = check?.();
                if (result && typeof result === "object" && "then" in result) {
                  void Promise.resolve(result).catch(() => undefined);
                  throw createPrologueError("RUNTIME_OPTIONS_INVALID", "The final dispatch check must be synchronous.");
                }
                input.usage.assertCanDispatch();
              };
            },
          };
        },
      });
      emit(result.terminal);
    } catch (error) {
      emit(cancellation ? { type: "cancelled" } : { type: "failed", error: errorFromUnknown(error) });
    }
  })().catch(() => undefined);

  input.onSealable?.(async () => {
    sealed = true;
    for (const listener of [...sealListeners]) listener();
    // 封口前已进账的（包括已推的流式文字）存成最后一块；封口之后的一条都不再进账。
    if (!isTerminalRunState(state) && savedPrefix < ledgerEnd()) queueProgress();
    await progressTail.catch(() => undefined);
  });

  input.onActivity?.(() => !cancellation && !sealed && !isTerminalRunState(state));
  const run: Run = {
    ref: input.runRef,
    get state() {
      return state;
    },
    subscribe(listener: (event: ModelEvent) => void): () => void {
      let joinLive = true;
      const stop = (): void => { joinLive = false; listeners.delete(listener); };
      replayPublishedUnderPrivacy(buffer, () => published, () => input.privacy?.() ?? false, () => joinLive, listener);
      if (joinLive) listeners.add(listener);
      return stop;
    },
    async cancel(): Promise<void> {
      if (sealed) {
        return;
      }
      if (isTerminalRunState(state)) {
        await terminalPublished?.catch(() => undefined);
        return;
      }
      // Shutdown can reach a child through its parent before Runtime visits the child directly.
      // Capture the first request here, never at terminal publication.
      cancellation ??= input.isStopping?.() ? "shutdown" : "requested";
      // **先通知执行者**，再等它收口。等命令自己结束再杀，就是复现过的洞。
      for (const listener of [...cancelListeners]) {
        listener();
      }
      if (handleId !== undefined) {
        await input.host.cancelModelNetwork({ id: handleId });
      }
      await work.catch(() => undefined);
      if (state === "prepared" || state === "running") {
        emit({ type: "cancelled" });
      }
      await terminalPublished?.catch(() => undefined);
    },
  };
  return Object.freeze(run);
}

/** A failed injection stays in its inbox. A rejected steer or withdrawal must not take effect at settlement. */
function discardUncommittedInputs(events: ModelEvent[], savedPrefix: number): void {
  for (let i = events.length - 1; i >= savedPrefix; i--) {
    const event = events[i];
    if (event?.type === "steer-withdrawn" ||
        (event?.type === "prompt" && (event.injection !== undefined || (event.steerId !== undefined && !event.carried)))) {
      events.splice(i, 1);
    }
  }
}
