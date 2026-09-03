import { createPrologueError, type PrologueError } from "../../kernel/core/index.js";
import type { ModelParams } from "../core/adapter.js";
import type { ModelEvent, ModelMessage, ToolSpec, WireMessage } from "../core/types.js";

const TEXT_ENCODER = new TextEncoder();

export function buildOpenAICompatibleBody(input: {
  readonly model: string;
  readonly messages: readonly ModelMessage[];
  readonly tools?: readonly ToolSpec[];
  readonly transcript?: readonly WireMessage[];
  readonly params?: ModelParams;
  readonly attachments?: readonly { readonly placeholder: string; readonly mediaType: string }[];
}): Uint8Array {
  const params = input.params ?? {};
  const payload: Record<string, unknown> = {
    model: input.model,
    stream: true,
    messages: openaiMessages(input.transcript ?? textTranscript(input.messages)),
  };
  if (params.temperature !== undefined) {
    payload.temperature = params.temperature;
  }
  if (input.attachments !== undefined && input.attachments.length > 0) {
    const messages = payload.messages as { role: string; content: unknown }[];
    const last = messages.findLast((message) => message.role === "user");
    if (last === undefined) {
      throw createPrologueError(
        "MODEL_REQUEST_INVALID",
        "An attachment needs a user message to hang on; nothing was sent.",
      );
    }
    // 这个协议的 content 平时是字符串；带图时必须升成分块数组。
    const blocks =
      typeof last.content === "string" ? [{ type: "text", text: last.content }] : [...(last.content as unknown[])];
    for (const attachment of input.attachments) {
      blocks.unshift({
        type: "image_url",
        image_url: { url: `data:${attachment.mediaType};base64,${attachment.placeholder}` },
      });
    }
    last.content = blocks;
  }
  if (params.maxOutputTokens !== undefined) {
    payload.max_tokens = params.maxOutputTokens;
  }
  if (input.tools !== undefined && input.tools.length > 0) {
    payload.tools = input.tools.map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }));
    if (params.toolChoice !== undefined) {
      payload.tool_choice = params.toolChoice;
    }
    if (params.parallelToolCalls !== undefined) {
      payload.parallel_tool_calls = params.parallelToolCalls;
    }
  }
  return TEXT_ENCODER.encode(JSON.stringify(payload));
}

export function createOpenAICompatibleParser(emit: (event: ModelEvent) => void): import("../core/types.js").StreamParser {
  let buffer = "";
  let closed = false;
  const toolAcc = new Map<number, { id: string; name: string; args: string }>();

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
    if (data === "[DONE]") {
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
    accumulateTools(parsed, toolAcc);
    const error = providerError(parsed);
    if (error) {
      fail(error);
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
      flushTools(toolAcc, emit);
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

function openaiMessages(transcript: readonly WireMessage[]): unknown[] {
  const out: unknown[] = [];
  for (const message of transcript) {
    if (message.kind === "text") {
      out.push({ role: message.role, content: message.text });
      continue;
    }
    if (message.kind === "assistant-tools") {
      out.push({
        role: "assistant",
        content: message.text.length > 0 ? message.text : null,
        tool_calls: message.calls.map((call) => ({
          id: call.id,
          type: "function",
          function: { name: call.name, arguments: JSON.stringify(call.input) },
        })),
      });
      continue;
    }
    out.push({ role: "tool", tool_call_id: message.callId, content: message.text });
  }
  return out;
}

function deltaText(parsed: unknown): string | undefined {
  const delta = firstDelta(parsed);
  if (delta === undefined) {
    return undefined;
  }
  const content = delta.content;
  return typeof content === "string" ? content : undefined;
}

function accumulateTools(
  parsed: unknown,
  toolAcc: Map<number, { id: string; name: string; args: string }>,
): void {
  const delta = firstDelta(parsed);
  if (delta === undefined || !Array.isArray(delta.tool_calls)) {
    return;
  }
  for (const raw of delta.tool_calls) {
    if (typeof raw !== "object" || raw === null) {
      continue;
    }
    const item = raw as { index?: unknown; id?: unknown; function?: { name?: unknown; arguments?: unknown } };
    const index = typeof item.index === "number" ? item.index : 0;
    const current = toolAcc.get(index) ?? { id: "", name: "", args: "" };
    if (typeof item.id === "string" && item.id.length > 0) {
      current.id = item.id;
    }
    if (typeof item.function?.name === "string" && item.function.name.length > 0) {
      current.name = item.function.name;
    }
    if (typeof item.function?.arguments === "string") {
      current.args += item.function.arguments;
    }
    toolAcc.set(index, current);
  }
}

function flushTools(
  toolAcc: Map<number, { id: string; name: string; args: string }>,
  emit: (event: ModelEvent) => void,
): void {
  const ordered = [...toolAcc.entries()].sort((left, right) => left[0] - right[0]);
  for (const [, acc] of ordered) {
    if (acc.name.length < 1) {
      continue;
    }
    emit({
      type: "tool-call",
      call: { id: acc.id.length > 0 ? acc.id : acc.name, name: acc.name, input: parseArgs(acc.args) },
    });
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

function firstDelta(parsed: unknown): { content?: unknown; tool_calls?: unknown } | undefined {
  if (typeof parsed !== "object" || parsed === null) {
    return undefined;
  }
  const choices = (parsed as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return undefined;
  }
  const first = choices[0];
  if (typeof first !== "object" || first === null) {
    return undefined;
  }
  const delta = (first as { delta?: unknown }).delta;
  if (typeof delta !== "object" || delta === null) {
    return undefined;
  }
  return delta as { content?: unknown; tool_calls?: unknown };
}

function providerError(parsed: unknown): PrologueError | undefined {
  if (typeof parsed !== "object" || parsed === null) {
    return undefined;
  }
  const error = (parsed as { error?: unknown }).error;
  if (error === undefined || error === null) {
    return undefined;
  }
  return createPrologueError("MODEL_HTTP_ERROR", "The model provider rejected the request.");
}
