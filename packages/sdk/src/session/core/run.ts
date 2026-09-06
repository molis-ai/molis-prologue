import type { ClockPort, ModelNetworkPort } from "../../host/core/index.js";
import {
  createPrologueError,
  errorFromUnknown,
  type ExactRef,
  type PrologueError,
} from "../../kernel/core/index.js";
import type { ModelAuthScheme, PrologueHost } from "../../host/core/index.js";
import { visibleUnderPrivacy } from "./metadata.js";
import type { BoundAttachments } from "../../resource/core/index.js";
import {
  assertParamsSupported,
  decidePromptCache,
  estimateTokens,
  prepareWire,
  unknownUsage,
  type ResourceBinding,
  type SelectAdapter,
  type UsageLedger,
  type WireRequest,
} from "../../model/core/index.js";
import type { ModelEvent, StartRunInput, StreamParser } from "../../model/core/index.js";

/**
 * `tripped` 是**跑成了但不许放行**。
 *
 * 它不是 `failed`（那是没跑成），也不是 `completed`（那是产出放行了）。
 * 混成一个的话，「模型答完了但内容不合规」会被读成「调用挂了」，
 * 而重试一次挂了的调用是合理的、重试一次被拦下的产出不是。
 */
export type RunState =
  | "prepared"
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  /**
   * 护栏绊停。**不是熔断**——熔断发的是 `circuit-tripped`，而那一条
   * 刻意不是终态（会话留着，人给新指示之后接着跑）。
   */
  | "tripped";

/** 到了就不再动的那几个。**只有它们让 `onTerminal` 叫一次。** */
export type TerminalRunState = Extract<
  RunState,
  "completed" | "failed" | "cancelled" | "tripped"
>;

/**
 * 一次 Run 的执行驱动。它拿到的只有三样：往事件账里写、问有没有被取消、
 * 报告当前的出网句柄好让取消能传下去。**拿不到 Run 的内部状态。**
 */
export type RunDriver = (input: {
  readonly emit: (event: ModelEvent) => void;
  readonly isCancelled: () => boolean;
  readonly setHandleId: (id: string | undefined) => void;
  /**
   * 它在驱动哪一次 Run。
   *
   * 装配根要靠它给这一轮打的检查点标上归属——**按消息回退按归属挑**。
   * 驱动器仍然拿不到 Run 的内部状态，只是知道自己是谁。
   */
  readonly runRef: ExactRef<"run">;
}) => Promise<void>;

export interface Run {
  /** 精确引用。已终态之后可以拿它回放，Provider 调用次数为零。 */
  readonly ref: ExactRef<"run">;
  readonly state: RunState;
  subscribe(listener: (event: ModelEvent) => void): () => void;
  cancel(): Promise<void>;
}

export function startRun(input: {
  /** **只要出网那四个方法加读钟。** 见 `ModelNetworkPort` / `ClockPort`。 */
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
  ) => void;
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
}): Run {
  // 协议在这里就定下来：名字不认识的话，连 Run 都建不出来。
  const adapter = input.selectAdapter(input.start.protocol);
  // 旋钮支不支持在开始时就知道，不必等到派出才发现。
  // 在这里失败意味着**连 Run 都没建**——不会留下一条「失败的尝试」让人
  // 以为发生过什么。
  assertParamsSupported(adapter, input.start.params ?? {});
  // 附件的身份在开始时就知道，这里先核血缘：**连 Run 都没建**，
  // 而不是留下一条失败的尝试让人以为发生过什么。
  // 过期不在这里核——那要 Host 的钟，属于派出前那一步。
  for (const binding of input.start.attachments ?? []) {
    input.assertBindable(binding);
  }
  if (typeof input.start.endpoint !== "string" || !/^https:\/\//.test(input.start.endpoint)) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "endpoint must be an https URL.");
  }
  if (typeof input.start.model !== "string" || input.start.model.length < 1) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "model is required.");
  }
  if (!Array.isArray(input.start.messages) || input.start.messages.length < 1) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "messages are required.");
  }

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
  const buffer: ModelEvent[] = input.start.messages
    .filter((message) => message.role !== "assistant")
    .map((message) => ({
      type: "prompt" as const,
      role: message.role as "system" | "user",
      text: message.text,
      atMs: input.startedAtMs,
    }));
  let state: RunState = "prepared";
  let handleId: string | undefined;
  let cancelRequested = false;

  const emit = (event: ModelEvent): void => {
    let terminal = false;
    if (event.type === "tripped") {
      // 绊停是终态。**不是失败**——见 `RunState`。
      state = "tripped";
      terminal = true;
    } else if (event.type === "completed") {
      state = "completed";
      terminal = true;
    } else if (event.type === "failed") {
      state = "failed";
      terminal = true;
    } else if (event.type === "cancelled") {
      state = "cancelled";
      terminal = true;
    } else if (state === "prepared") {
      state = "running";
    }
    buffer.push(event);
    if (terminal) {
      // 事件账是规范事实。回放读的是它，不是再打一次模型。
      // **账不过隐私筛**：隐私开关管的是谁看得见，不是发生过没有。
      //
      // **收场由这儿说**：状态机在这一侧，让上面从事件里再猜一遍
      // 的话，判据就有两份，而只有这一份是真的。
      input.onTerminal(input.runRef.id, [...buffer], state as TerminalRunState);
    }
    /*
     * 对外这一份**过一遍隐私筛**。
     *
     * 每条现读一次开关，不是开跑时定死：人跑到一半打开隐私，后面
     * 那些就该收着——**已经发出去的不追回**，那是另一回事。
     */
    const outward = visibleUnderPrivacy(event, input.privacy?.() ?? false);
    if (outward === undefined) {
      return;
    }
    for (const listener of listeners) {
      listener(outward);
    }
  };

  const work = (async () => {
    // 装配根可以塞一个驱动器进来（例如 Agent 循环）。**Session 不认识
    // 那是什么**——它只拥有 Run 的状态、事件顺序和终态。
    if (input.drive !== undefined) {
      await input.drive({
        runRef: input.runRef,
        emit,
        isCancelled: () => cancelRequested,
        setHandleId: (id: string | undefined) => {
          handleId = id;
        },
      });
      return;
    }
    // 准备阶段。**这一段必须也在保护里**：它以前掉在下面那个 try 外面，
    // 抛出来的错没人接，Run 会永远停在 prepared——既不是成功也不是失败，
    // 订阅者等一辈子。
    let bound: BoundAttachments;
    let wired: WireRequest;
    try {
      // 附件在派出前再过一遍：过期、身份、链断了都在这里停，
      // **一个字节不出网**。时刻走 Host 的钟。
      bound = input.bindAttachments(
        input.start.attachments ?? [],
        (await input.host.readClock()).wallTimeMs,
      );
      // 预算先问。**上限已到就一个字节都不发。**
      input.usage.assertCanDispatch();
      // 缓存档位。`required` 遇到「不支持」或「前缀已变」都在这里失败——
      // 拿一个变过的前缀去要求必须命中，要么拿到对不上的缓存，要么照价
      // 收费而调用方以为省了。两种都比直接失败坏。
      const cache = decidePromptCache({
        state: { mode: input.start.promptCache ?? "off", fingerprint: input.previousFingerprint },
        fingerprint: input.start.messages.map((message) => message.text).join("\u0000"),
        providerSupports: adapter.supportsPromptCache,
      });
      // 旋钮不支持或体积超限也在这一步失败——**出网次数为零**。
      wired = prepareWire(
        adapter,
        {
          model: input.start.model,
          messages: input.start.messages,
          params: input.start.params ?? {},
          attachments: bound.wire,
          cache: { useCache: cache.useCache },
        },
        emit,
      );
    } catch (error) {
      // 还没有解析器可以承接，直接落终态。
      emit({ type: "failed", error: errorFromUnknown(error) });
      return;
    }
    try {
      const handle = await input.host.prepareModelNetwork({
    channel: "model",
        endpoint: input.start.endpoint,
        credentialRef: input.start.credentialRef,
        body: wired.body,
        // Host 在派出那一刻把占位串换成真内容。
        attachments: bound.substitutions,
        timeoutMs: input.start.timeoutMs ?? 60_000,
        authScheme: wired.authScheme,
        extraHeaders: wired.extraHeaders,
      });
      handleId = handle.id;
      if (cancelRequested) {
        await input.host.cancelModelNetwork(handle);
        wired.parser.finish("cancelled");
        return;
      }
      state = "running";
      let frameBytes = 0;
      const outcome = await input.host.executeModelNetwork({
        handle,
        onFrame: (chunk) => {
          frameBytes += chunk.length;
          wired.parser.push(chunk);
        },
      });
      wired.parser.finish(outcome);
      // 记一笔用量。**来源是 `estimated`**——我们没解析对方回的头寸，
      // 所以这不是账单上那个数，不能标成 `reported`。
      input.usage.record({
        ...unknownUsage(),
        input: estimateTokens(wired.body.byteLength),
        output: estimateTokens(frameBytes),
      });
    } catch (error) {
      if (cancelRequested) {
        wired.parser.finish("cancelled");
        return;
      }
      wired.parser.fail(mapNetworkError(error));
    }
  })();

  const run: Run = {
    ref: input.runRef,
    get state() {
      return state;
    },
    subscribe(listener: (event: ModelEvent) => void): () => void {
      listeners.add(listener);
      for (const event of buffer) {
        listener(event);
      }
      return () => {
        listeners.delete(listener);
      };
    },
    async cancel(): Promise<void> {
      if (state === "completed" || state === "failed" || state === "tripped" || state === "cancelled") {
        return;
      }
      cancelRequested = true;
      if (handleId !== undefined) {
        await input.host.cancelModelNetwork({ id: handleId });
      }
      await work.catch(() => undefined);
      if (state === "prepared" || state === "running") {
        emit({ type: "cancelled" });
      }
    },
  };
  return run;
}


function mapNetworkError(error: unknown): PrologueError {
  const mapped = errorFromUnknown(error);
  if (mapped.code === "CANCELLED") {
    return mapped;
  }
  if (mapped.code === "MODEL_HTTP_ERROR" || mapped.code === "MODEL_NETWORK_FAILED") {
    return mapped;
  }
  return createPrologueError("MODEL_NETWORK_FAILED", mapped.safeMessage);
}
