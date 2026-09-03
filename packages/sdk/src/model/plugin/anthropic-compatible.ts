import { createPrologueError, type PrologueError } from "../../kernel/core/index.js";
import type { ModelParams } from "../core/adapter.js";
import type { ModelEvent, ModelMessage, ToolSpec, WireMessage } from "../core/types.js";

const TEXT_ENCODER = new TextEncoder();
const ANTHROPIC_VERSION = "2023-06-01";
const DEFAULT_MAX_TOKENS = 4096;

export function buildAnthropicCompatibleBody(input: {
  readonly model: string;
  readonly messages: readonly ModelMessage[];
  readonly tools?: readonly ToolSpec[];
  readonly transcript?: readonly WireMessage[];
  readonly params?: ModelParams;
  readonly attachments?: readonly { readonly placeholder: string; readonly mediaType: string }[];
  readonly cache?: { readonly useCache: boolean };
}): Uint8Array {
  const params = input.params ?? {};
  const transcript = input.transcript ?? textTranscript(input.messages);
  const system = transcript
    .filter((message) => message.kind === "text" && message.role === "system")
    .map((message) => message.text)
    .join("\n");
  const payload: Record<string, unknown> = {
    model: input.model,
    max_tokens: params.maxOutputTokens ?? DEFAULT_MAX_TOKENS,
    stream: true,
    messages: anthropicMessages(transcript),
  };
  if (system.length > 0) {
    // 缓存打开时给系统段挂 cache_control——这条线就是靠它标缓存断点的。
    // **不打开就不加字段**，`off` 的行为要和「没有缓存这回事」一样。
    payload.system =
      input.cache?.useCache === true
        ? [{ type: "text", text: system, cache_control: { type: "ephemeral" } }]
        : system;
  }
  if (params.temperature !== undefined) {
    payload.temperature = params.temperature;
  }
  if (input.attachments !== undefined && input.attachments.length > 0) {
    // 图片挂在最后一条用户消息上。体里放的是占位串，**Host 在派出那一刻
    // 换成真内容**——所以这份 JSON 从头到尾没有整图。
    const messages = payload.messages as { role: string; content: unknown }[];
    const last = messages.findLast((message) => message.role === "user");
    if (last === undefined) {
      throw createPrologueError(
        "MODEL_REQUEST_INVALID",
        "An attachment needs a user message to hang on; nothing was sent.",
      );
    }
    // 纯文本消息的 content 是字符串；带图时得先升成分块数组。
    const blocks =
      typeof last.content === "string"
        ? [{ type: "text", text: last.content }]
        : [...(last.content as unknown[])];
    for (const attachment of input.attachments) {
      blocks.unshift({
        type: "image",
        source: { type: "base64", media_type: attachment.mediaType, data: attachment.placeholder },
      } as never);
    }
    last.content = blocks;
  }
  if (input.tools !== undefined && input.tools.length > 0) {
    payload.tools = input.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.parameters,
    }));
    if (params.toolChoice !== undefined) {
      payload.tool_choice =
        params.toolChoice === "required" ? { type: "any" } : { type: params.toolChoice };
    }
  }
  return TEXT_ENCODER.encode(JSON.stringify(payload));
}

export function anthropicExtraHeaders(): Readonly<Record<string, string>> {
  return { "anthropic-version": ANTHROPIC_VERSION };
}

export function createAnthropicCompatibleParser(emit: (event: ModelEvent) => void): import("../core/types.js").StreamParser {
  let buffer = "";
  let closed = false;
  const tools: Array<{ id: string; name: string; json: string }> = [];

  function push(chunk: string): void {
    if (closed) {
      return;
    }
    buffer += chunk;
    const parts = buffer.split("\n");
    buffer = parts.pop() ?? "";
    for (const line of parts) {
      consumeLine(line);
    }
  }

  function consumeLine(line: string): void {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) {
      return;
    }
    const data = trimmed.slice(5).trim();
    if (data.length < 1 || data === "[DONE]") {
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(data) as unknown;
    } catch {
      return;
    }
    const text = deltaText(parsed);
    if (text !== undefined && text.length > 0) {
      emit({ type: "text-delta", text });
    }
    accumulateTool(parsed, tools);
    if (isError(parsed)) {
      fail(createPrologueError("MODEL_HTTP_ERROR", "The model provider rejected the request."));
    }
  }

  function finish(outcome: "completed" | "cancelled"): void {
    if (closed) {
      return;
    }
    if (buffer.trim().length > 0) {
      consumeLine(buffer);
      buffer = "";
    }
    if (outcome === "completed") {
      flushTools(tools, emit);
    }
    closed = true;
    emit(outcome === "cancelled" ? { type: "cancelled" } : { type: "completed" });
  }

  function fail(error: PrologueError): void {
    if (closed) {
      return;
    }
    closed = true;
    emit({ type: "failed", error });
  }

  return { push, finish, fail };
}

function textTranscript(messages: readonly ModelMessage[]): WireMessage[] {
  return messages.map((message) => ({ kind: "text", role: message.role, text: message.text }));
}

function anthropicMessages(transcript: readonly WireMessage[]): unknown[] {
  const out: unknown[] = [];
  let pendingResults: unknown[] = [];

  function flushResults(): void {
    if (pendingResults.length < 1) {
      return;
    }
    out.push({ role: "user", content: pendingResults });
    pendingResults = [];
  }

  for (const message of transcript) {
    if (message.kind === "text") {
      if (message.role === "system") {
        continue;
      }
      flushResults();
      out.push({ role: message.role, content: message.text });
      continue;
    }
    if (message.kind === "assistant-tools") {
      flushResults();
      const content: unknown[] = [];
      if (message.text.length > 0) {
        content.push({ type: "text", text: message.text });
      }
      for (const call of message.calls) {
        content.push({ type: "tool_use", id: call.id, name: call.name, input: call.input });
      }
      out.push({ role: "assistant", content });
      continue;
    }
    pendingResults.push({
      type: "tool_result",
      tool_use_id: message.callId,
      content: message.text,
    });
  }
  flushResults();
  return out;
}

function deltaText(parsed: unknown): string | undefined {
  if (typeof parsed !== "object" || parsed === null) {
    return undefined;
  }
  const type = (parsed as { type?: unknown }).type;
  const delta = (parsed as { delta?: unknown }).delta;
  if (type === "content_block_delta" && typeof delta === "object" && delta !== null) {
    const text = (delta as { text?: unknown }).text;
    if (typeof text === "string") {
      return text;
    }
  }
  return undefined;
}

function accumulateTool(
  parsed: unknown,
  tools: Array<{ id: string; name: string; json: string }>,
): void {
  if (typeof parsed !== "object" || parsed === null) {
    return;
  }
  const type = (parsed as { type?: unknown }).type;
  if (type === "content_block_start") {
    const block = (parsed as { content_block?: unknown }).content_block;
    if (typeof block === "object" && block !== null && (block as { type?: unknown }).type === "tool_use") {
      const id = (block as { id?: unknown }).id;
      const name = (block as { name?: unknown }).name;
      const input = (block as { input?: unknown }).input;
      tools.push({
        id: typeof id === "string" ? id : `tool-${tools.length + 1}`,
        name: typeof name === "string" ? name : "",
        json: input !== undefined ? JSON.stringify(input) : "",
      });
    }
    return;
  }
  if (type === "content_block_delta") {
    const delta = (parsed as { delta?: unknown }).delta;
    if (typeof delta === "object" && delta !== null && (delta as { type?: unknown }).type === "input_json_delta") {
      const partial = (delta as { partial_json?: unknown }).partial_json;
      const current = tools[tools.length - 1];
      if (typeof partial === "string" && current !== undefined) {
        if (current.json === "{}") {
          current.json = partial;
        } else {
          current.json += partial;
        }
      }
    }
  }
}

function flushTools(
  tools: Array<{ id: string; name: string; json: string }>,
  emit: (event: ModelEvent) => void,
): void {
  for (const tool of tools) {
    if (tool.name.length < 1) {
      continue;
    }
    emit({ type: "tool-call", call: { id: tool.id, name: tool.name, input: parseArgs(tool.json) } });
  }
}

function parseArgs(raw: string): Record<string, unknown> {
  if (raw.trim().length < 1) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return {};
  }
  return {};
}

function isError(parsed: unknown): boolean {
  if (typeof parsed !== "object" || parsed === null) {
    return false;
  }
  const type = (parsed as { type?: unknown }).type;
  return type === "error" || (parsed as { error?: unknown }).error !== undefined;
}
