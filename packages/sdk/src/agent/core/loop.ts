import { createPrologueError, errorFromUnknown, type ExactRef } from "../../kernel/core/index.js";
import type { ModelAuthScheme, PrologueHost } from "../../host/core/index.js";
import {
  anthropicExtraHeaders,
  buildAnthropicCompatibleBody,
  buildOpenAICompatibleBody,
  createAnthropicCompatibleParser,
  createOpenAICompatibleParser,
} from "../../model/core/index.js";
import type { ModelEvent, StartRunInput, StreamParser, ToolCall, WireMessage } from "../../model/core/index.js";
import { executeReadonlyTool, READONLY_TOOLS } from "../../tool/core/index.js";

const MAX_TURNS = 8;
const SYSTEM =
  "You inspect a local project with list, search, and read. Use those tools before answering questions about files. Stay inside the project.";

export async function runReadOnlyAgent(input: {
  host: PrologueHost;
  start: StartRunInput;
  rootRef: ExactRef<"authorized-root">;
  emit: (event: ModelEvent) => void;
  isCancelled: () => boolean;
  setHandleId: (id: string | undefined) => void;
}): Promise<void> {
  const transcript: WireMessage[] = [
    { kind: "text", role: "system", text: SYSTEM },
    ...input.start.messages.map((message) => ({
      kind: "text" as const,
      role: message.role,
      text: message.text,
    })),
  ];

  for (let turn = 0; turn < MAX_TURNS; turn += 1) {
    if (input.isCancelled()) {
      input.emit({ type: "cancelled" });
      return;
    }
    const pending: ToolCall[] = [];
    let turnText = "";
    let failed = false;
    const parserEmit = (event: ModelEvent): void => {
      if (event.type === "tool-call") {
        pending.push(event.call);
        input.emit(event);
        return;
      }
      if (event.type === "text-delta") {
        turnText += event.text;
        input.emit(event);
        return;
      }
      if (event.type === "failed") {
        failed = true;
        input.emit(event);
      }
    };
    const wired = wireAgentTurn(input.start, transcript, parserEmit);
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
      input.setHandleId(handle.id);
      if (input.isCancelled()) {
        await input.host.cancelModelNetwork(handle);
        input.emit({ type: "cancelled" });
        return;
      }
      const outcome = await input.host.executeModelNetwork({
        handle,
        onFrame: (chunk) => {
          wired.parser.push(chunk);
        },
      });
      wired.parser.finish(outcome);
      if (outcome === "cancelled") {
        input.emit({ type: "cancelled" });
        return;
      }
    } catch (error) {
      if (input.isCancelled()) {
        input.emit({ type: "cancelled" });
        return;
      }
      wired.parser.fail(mapNetworkError(error));
    }
    input.setHandleId(undefined);
    if (failed) {
      return;
    }
    if (input.isCancelled()) {
      input.emit({ type: "cancelled" });
      return;
    }
    if (pending.length < 1) {
      input.emit({ type: "completed" });
      return;
    }
    transcript.push({ kind: "assistant-tools", text: turnText, calls: pending });
    for (const call of pending) {
      if (input.isCancelled()) {
        input.emit({ type: "cancelled" });
        return;
      }
      let text: string;
      try {
        text = await executeReadonlyTool({
          host: input.host,
          rootRef: input.rootRef,
          name: call.name,
          args: call.input,
        });
      } catch (error) {
        const mapped = errorFromUnknown(error);
        text = `${mapped.code}: ${mapped.safeMessage}`;
      }
      input.emit({ type: "tool-result", callId: call.id, name: call.name, text });
      transcript.push({ kind: "tool-result", callId: call.id, name: call.name, text });
    }
  }
  input.emit({
    type: "failed",
    error: createPrologueError("TOOL_FAILED", "The agent stopped after too many tool turns."),
  });
}

function wireAgentTurn(
  start: StartRunInput,
  transcript: readonly WireMessage[],
  emit: (event: ModelEvent) => void,
): {
  readonly body: Uint8Array;
  readonly authScheme: ModelAuthScheme;
  readonly extraHeaders: Readonly<Record<string, string>>;
  readonly parser: StreamParser;
} {
  if (start.protocol === "anthropic-compatible") {
    return {
      body: buildAnthropicCompatibleBody({
        model: start.model,
        messages: start.messages,
        tools: READONLY_TOOLS,
        transcript,
      }),
      authScheme: "x-api-key",
      extraHeaders: anthropicExtraHeaders(),
      parser: createAnthropicCompatibleParser(emit),
    };
  }
  return {
    body: buildOpenAICompatibleBody({
      model: start.model,
      messages: start.messages,
      tools: READONLY_TOOLS,
      transcript,
    }),
    authScheme: "bearer",
    extraHeaders: {},
    parser: createOpenAICompatibleParser(emit),
  };
}

function mapNetworkError(error: unknown): import("../../kernel/core/index.js").PrologueError {
  const mapped = errorFromUnknown(error);
  if (
    mapped.code === "CANCELLED" ||
    mapped.code === "MODEL_HTTP_ERROR" ||
    mapped.code === "MODEL_NETWORK_FAILED"
  ) {
    return mapped;
  }
  return createPrologueError("MODEL_NETWORK_FAILED", mapped.safeMessage);
}
