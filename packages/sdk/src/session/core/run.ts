import {
  createPrologueError,
  errorFromUnknown,
  type ExactRef,
  type PrologueError,
} from "../../kernel/core/index.js";
import type { ModelAuthScheme, PrologueHost } from "../../host/core/index.js";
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

export type RunState = "prepared" | "running" | "completed" | "failed" | "cancelled";

/**
 * 一次 Run 的执行驱动。它拿到的只有三样：往事件账里写、问有没有被取消、
 * 报告当前的出网句柄好让取消能传下去。**拿不到 Run 的内部状态。**
 */
export type RunDriver = (input: {
  readonly emit: (event: ModelEvent) => void;
  readonly isCancelled: () => boolean;
  readonly setHandleId: (id: string | undefined) => void;
}) => Promise<void>;

export interface Run {
  /** 精确引用。已终态之后可以拿它回放，Provider 调用次数为零。 */
  readonly ref: ExactRef<"run">;
  readonly state: RunState;
  subscribe(listener: (event: ModelEvent) => void): () => void;
  cancel(): Promise<void>;
}

export function startRun(input: {
  host: PrologueHost;
  start: StartRunInput;
  runRef: ExactRef<"run">;
  /** 到终态时把整本事件账交给 Session 存下来，供按引用回放。 */
  onTerminal: (runId: string, events: readonly ModelEvent[]) => void;
  /**
   * 可替换的执行驱动。不给就是「打一次模型」；装配根可以换成 Agent
   * 循环或别的驱动。**这是策略槽，不是让调用方绕过 Run 状态机的口子**——
   * 事件仍然只能经 `emit` 落账。
   */
  drive?: RunDriver;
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
  const buffer: ModelEvent[] = [];
  let state: RunState = "prepared";
  let handleId: string | undefined;
  let cancelRequested = false;

  const emit = (event: ModelEvent): void => {
    let terminal = false;
    if (event.type === "completed") {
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
      input.onTerminal(input.runRef.id, [...buffer]);
    }
    for (const listener of listeners) {
      listener(event);
    }
  };

  const work = (async () => {
    // 装配根可以塞一个驱动器进来（例如 Agent 循环）。**Session 不认识
    // 那是什么**——它只拥有 Run 的状态、事件顺序和终态。
    if (input.drive !== undefined) {
      await input.drive({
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
      if (state === "completed" || state === "failed" || state === "cancelled") {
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
