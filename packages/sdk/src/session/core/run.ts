import {
  createPrologueError,
  errorFromUnknown,
  type PrologueError,
} from "../../kernel/core/index.js";
import type { ModelAuthScheme, PrologueHost } from "../../host/core/index.js";
import { runReadOnlyAgent } from "../../agent/core/index.js";
import {
  anthropicExtraHeaders,
  buildAnthropicCompatibleBody,
  buildOpenAICompatibleBody,
  createAnthropicCompatibleParser,
  createOpenAICompatibleParser,
} from "../../model/core/index.js";
import type { ModelEvent, StartRunInput, StreamParser } from "../../model/core/index.js";

export type RunState = "prepared" | "running" | "completed" | "failed" | "cancelled";

export interface Run {
  readonly state: RunState;
  subscribe(listener: (event: ModelEvent) => void): () => void;
  cancel(): Promise<void>;
}

export function startRun(input: { host: PrologueHost; start: StartRunInput }): Run {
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
    if (event.type === "completed") {
      state = "completed";
    } else if (event.type === "failed") {
      state = "failed";
    } else if (event.type === "cancelled") {
      state = "cancelled";
    } else if (state === "prepared") {
      state = "running";
    }
    buffer.push(event);
    for (const listener of listeners) {
      listener(event);
    }
  };

  const work = (async () => {
    if (input.start.rootRef !== undefined) {
      await runReadOnlyAgent({
        host: input.host,
        start: input.start,
        rootRef: input.start.rootRef,
        emit,
        isCancelled: () => cancelRequested,
        setHandleId: (id) => {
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
