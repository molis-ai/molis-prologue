import {
  createPrologueError,
  errorFromUnknown,
  type ExactRef,
  type PrologueError,
} from "../../kernel/core/index.js";
import type { ModelAuthScheme, PrologueHost } from "../../host/core/index.js";
import {
  anthropicExtraHeaders,
  buildAnthropicCompatibleBody,
  buildOpenAICompatibleBody,
  createAnthropicCompatibleParser,
  createOpenAICompatibleParser,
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
}): Run {
  if (input.start.protocol !== "openai-compatible" && input.start.protocol !== "anthropic-compatible") {
    throw createPrologueError(
      "MODEL_PROTOCOL_UNSUPPORTED",
      "Protocol must be openai-compatible or anthropic-compatible.",
    );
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
    const wired = wireProtocol(input.start, emit);
    try {
      const handle = await input.host.prepareModelNetwork({
    channel: "model",
        endpoint: input.start.endpoint,
        credentialRef: input.start.credentialRef,
        body: wired.body,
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
      const outcome = await input.host.executeModelNetwork({
        handle,
        onFrame: (chunk) => {
          wired.parser.push(chunk);
        },
      });
      wired.parser.finish(outcome);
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

function wireProtocol(
  start: StartRunInput,
  emit: (event: ModelEvent) => void,
): {
  readonly body: Uint8Array;
  readonly authScheme: ModelAuthScheme;
  readonly extraHeaders: Readonly<Record<string, string>>;
  readonly parser: StreamParser;
} {
  if (start.protocol === "anthropic-compatible") {
    return {
      body: buildAnthropicCompatibleBody({ model: start.model, messages: start.messages }),
      authScheme: "x-api-key",
      extraHeaders: anthropicExtraHeaders(),
      parser: createAnthropicCompatibleParser(emit),
    };
  }
  return {
    body: buildOpenAICompatibleBody({ model: start.model, messages: start.messages }),
    authScheme: "bearer",
    extraHeaders: {},
    parser: createOpenAICompatibleParser(emit),
  };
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
