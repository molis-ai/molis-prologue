import { createPrologueError, type PrologueError } from "../../kernel/core/index.js";
import type { ModelParams } from "../core/adapter.js";
import { UNKNOWN_FRAME_LIMIT } from "../core/types.js";
import { readReportedUsage } from "../core/usage.js";
import type {
  ModelEvent,
  ModelMessage,
  StopReason,
  ToolCall,
  ToolSpec,
  WireMessage,
} from "../core/types.js";
import {
  createAnthropicContentCollector,
  nativeBlockToAnthropic,
} from "./anthropic-content.js";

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
  if (params.thinking !== undefined) {
    payload.thinking = { type: params.thinking };
  }
  if (params.reasoningEffort !== undefined) {
    // 2026 年的 Messages API 把力度放在 `output_config` 里，不在 `thinking` 里。
    payload.output_config = { effort: params.reasoningEffort };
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
    // 图按给定的顺序排在正文前面，一次插进去；逐张插到最前会把顺序整个倒过来。
    blocks.unshift(
      ...input.attachments.map((attachment) => ({
        type: "image",
        source: { type: "base64", media_type: attachment.mediaType, data: attachment.placeholder },
      }) as never),
    );
    last.content = blocks;
  }
  if (input.cache?.useCache === true && system.length < 1) {
    // 没有系统段（有界文字只发一条用户消息）时，断点挂在最后一条用户消息的
    // 末块上。不挂的话档位打开了、体里却一个缓存字段都没有——`required`
    // 照价收费而调用方以为命中了。附件已经先排进去，所以末块是正文。
    const messages = payload.messages as { role: string; content: unknown }[];
    const last = messages.findLast((message) => message.role === "user");
    if (last !== undefined) {
      const blocks =
        typeof last.content === "string"
          ? [{ type: "text", text: last.content }]
          : [...(last.content as Record<string, unknown>[])];
      const tail = blocks.at(-1);
      if (tail !== undefined) {
        blocks[blocks.length - 1] = { ...tail, cache_control: { type: "ephemeral" } };
        last.content = blocks;
      }
    }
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

const MAX_SSE_BUFFER_CHARS = 16 * 1024 * 1024;

function streamBufferExceededError(): PrologueError {
  return createPrologueError("MODEL_RESPONSE_INVALID", "The model stream exceeded the maximum SSE buffer size.");
}

export function createAnthropicCompatibleParser(emit: (event: ModelEvent) => void): import("../core/types.js").StreamParser {
  let buffer = "";
  let closed = false;
  /** 对方报的停止原因。没报就是 `unknown`——**不默认成 end**。 */
  let lastStop: StopReason | undefined;
  const collector = createAnthropicContentCollector();
  /** 已经发出去的 tool-call，按出现顺序；`complete` 要拿整份对齐原生块。 */
  const flushed: ToolCall[] = [];
  /** `collector.tools()` 里前几块已经发过了。 */
  let emittedTools = 0;

  /**
   * 把收完整的工具调用发出去。**流还没结束时也发**：一个 `tool_use` 块到了
   * `content_block_stop` 就是完整的，等到 `message_stop` 再发只是让循环白等。
   * `all` 为真是收尾——没收到 stop 的也按手上的发，和原来一样。
   * 只发前缀：中间有一块没收完，后面的等它，顺序不能乱。
   */
  function emitReadyTools(all: boolean): void {
    const tools = collector.tools();
    for (let at = emittedTools; at < tools.length; at += 1) {
      const tool = tools[at] as (typeof tools)[number];
      if (!all && !tool.stopped) {
        return;
      }
      emittedTools = at + 1;
      if (tool.name.length < 1) {
        continue;
      }
      const call = {
        id: tool.id.length > 0 ? tool.id : `tool-${flushed.length + 1}`,
        name: tool.name,
        input: parseArgs(tool.json),
      };
      flushed.push(call);
      emit({ type: "tool-call", call });
    }
  }

  function push(chunk: string): void {
    if (closed) return;
    buffer += chunk;
    if (buffer.length > MAX_SSE_BUFFER_CHARS) { fail(streamBufferExceededError()); return; }
    const parts = buffer.split("\n");
    buffer = parts.pop() ?? "";
    for (const line of parts) consumeLine(line);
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
      collector.noteInvalid();
      return;
    }
    const reportedModel = (parsed as { message?: { model?: unknown } } | null)?.message?.model;
    if (typeof reportedModel === "string" && /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/.test(reportedModel)) emit({ type: "model-reported", model: reportedModel });
    const observed = collector.observe(parsed);
    // 刚收完整的工具调用现在就发，不等流结束。
    emitReadyTools(false);
    // **停止原因先记，而且无条件记**——一帧可以同时带内容和停止原因。
    const reason = stopReasonOf(parsed);
    if (reason !== undefined) {
      lastStop = reason;
    }
    /*
     * 这一段**不像 OpenAI 兼容那边那样需要「一帧读几样」**。
     *
     * 那边确实会把正文和 `tool_calls` 塞进同一帧（MiniMax 就是），
     * 所以那边读完一样不能 `return`。这边不会：帧的种类写在 `type`
     * 上，`content_block_delta` 和 `content_block_start` 是两种帧，正文和
     * 推理又都靠 `delta.type` 分——一帧只可能是一样。改成无条件读一遍
     * 在这条协议上**观察不到任何差别**，那就不改：一处读不出差别的
     * 「加固」，下一个人只会当成不一致再改回来。
     *
     * signature 增量必须在「未识别」之前认下来：它不是正文，也不是
     * unknown，只进原生续接窄口。
     */
    if (observed === "signature") {
      return;
    }
    const text = deltaText(parsed);
    if (text !== undefined && text.length > 0) {
      emit({ type: "text-delta", text });
      return;
    }
    // 推理和正文分开发。没有推理就是没有，不造一段假的。
    const thinking = deltaThinking(parsed);
    if (thinking !== undefined && thinking.length > 0) {
      emit({ type: "reasoning-delta", text: thinking });
      return;
    }
    /*
     * 对方报的用量。这条线上它挂在 `message_start` 的 `message.usage`
     * 和 `message_delta` 的 `usage` 上——两处形状一样，读同一份。
     */
    const usage =
      readReportedUsage((parsed as { usage?: unknown }).usage) ??
      readReportedUsage(((parsed as { message?: { usage?: unknown } }).message ?? {}).usage);
    if (usage !== undefined) {
      emit({ type: "usage", receipt: usage });
    }
    if (isError(parsed)) {
      fail(createPrologueError("MODEL_HTTP_ERROR", "The model provider rejected the request."));
      return;
    }
    if (usage !== undefined || reason !== undefined) {
      return;
    }
    /*
     * 剩下的：**认不认识？**
     *
     * 认识的控制帧（`message_start`、`ping`、各种 `_stop`）照旧无声吞掉；
     * 真没见过的留一条有界的 `unknown`——不当成功，也不默默扔掉。
     */
    if (observed !== "tool" && !isKnownControlFrame(parsed)) {
      collector.noteInvalid();
      emit({ type: "unknown", frame: data.slice(0, UNKNOWN_FRAME_LIMIT) });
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
      emitReadyTools(true);
    }
    collector.complete({ outcome, stopReason: lastStop, flushed });
    closed = true;
    if (outcome === "cancelled") {
      emit({ type: "cancelled" });
      return;
    }
    /*
     * **拒答和内容过滤是失败，不是完成。**
     *
     * 把它们发成 `completed` 等于让调用方以为拿到了答案——而对方明说
     * 它没有回答。
     */
    if (lastStop === "refusal" || lastStop === "content-filter") {
      emit({
        type: "failed",
        error: createPrologueError(
          "MODEL_REFUSED",
          lastStop === "refusal"
            ? "The model declined to answer this request."
            : "The provider's content filter stopped this response.",
        ),
      });
      return;
    }
    emit({ type: "completed", stopReason: lastStop ?? "unknown" });
  }

  function fail(error: PrologueError): void {
    if (closed) {
      return;
    }
    closed = true;
    collector.fail();
    emit({ type: "failed", error });
  }

  return { push, finish, fail, nativeContent: () => collector.nativeContent() };
}

function textTranscript(messages: readonly ModelMessage[]): WireMessage[] {
  return messages.map((message) => ({ kind: "text", role: message.role, text: message.text }));
}

function asAnthropicBlocks(content: unknown): unknown[] {
  if (Array.isArray(content)) return content;
  if (typeof content === "string") return content.length > 0 ? [{ type: "text", text: content }] : [];
  return [];
}

function pushAnthropicMessage(out: { role: string; content: unknown }[], role: string, content: unknown): void {
  const prev = out[out.length - 1];
  if (role === "user" && prev !== undefined && prev.role === "user") {
    prev.content = [...asAnthropicBlocks(prev.content), ...asAnthropicBlocks(content)];
    return;
  }
  out.push({ role, content });
}

function anthropicMessages(transcript: readonly WireMessage[]): unknown[] {
  const out: { role: string; content: unknown }[] = [];
  let pendingResults: unknown[] = [];

  function flushResults(): void {
    if (pendingResults.length < 1) {
      return;
    }
    pushAnthropicMessage(out, "user", pendingResults);
    pendingResults = [];
  }

  for (const message of transcript) {
    if (message.kind === "text") {
      if (message.role === "system") {
        continue;
      }
      flushResults();
      pushAnthropicMessage(out, message.role, message.text);
      continue;
    }
    if (message.kind === "assistant-tools") {
      flushResults();
      if (message.native !== undefined && message.native.length > 0) {
        pushAnthropicMessage(out, "assistant", message.native.map(nativeBlockToAnthropic));
        continue;
      }
      const content: unknown[] = [];
      if (message.text.length > 0) {
        content.push({ type: "text", text: message.text });
      }
      for (const call of message.calls) {
        content.push({ type: "tool_use", id: call.id, name: call.name, input: call.input });
      }
      pushAnthropicMessage(out, "assistant", content);
      continue;
    }
    pendingResults.push({
      type: "tool_result",
      tool_use_id: message.callId,
      content:
        message.image === undefined
          ? message.text
          : [
              { type: "text", text: message.text },
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: message.image.mediaType,
                  data: message.image.placeholder,
                },
              },
            ],
    });
  }
  flushResults();
  return out;
}

/** 推理增量。Anthropic 线是 `thinking_delta`。 */
function deltaThinking(parsed: unknown): string | undefined {
  if (typeof parsed !== "object" || parsed === null) {
    return undefined;
  }
  const type = (parsed as { type?: unknown }).type;
  const delta = (parsed as { delta?: unknown }).delta;
  if (type === "content_block_delta" && typeof delta === "object" && delta !== null) {
    const kind = (delta as { type?: unknown }).type;
    const thinking = (delta as { thinking?: unknown }).thinking;
    if (kind === "thinking_delta" && typeof thinking === "string") {
      return thinking;
    }
  }
  return undefined;
}

/** 对方报的停止原因。翻成我们的闭集；认不出来就是 `unknown`。 */
function stopReasonOf(parsed: unknown): StopReason | undefined {
  if (typeof parsed !== "object" || parsed === null) {
    return undefined;
  }
  const delta = (parsed as { delta?: unknown }).delta;
  const raw =
    typeof delta === "object" && delta !== null
      ? (delta as { stop_reason?: unknown }).stop_reason
      : undefined;
  if (typeof raw !== "string") {
    return undefined;
  }
  switch (raw) {
    case "end_turn":
    case "stop_sequence":
      return "end";
    case "max_tokens":
      return "max-tokens";
    case "tool_use":
      return "tool-use";
    case "refusal":
      return "refusal";
    default:
      // 认不出来就说认不出来，**不猜成 end**——那会把一次拒答算成完成。
      return "unknown";
  }
}

/** 认识但没有产出的控制帧。这些无声吞掉，不发 `unknown`。 */
function isKnownControlFrame(parsed: unknown): boolean {
  const type = (parsed as { type?: unknown } | null)?.type;
  return (
    typeof type === "string" &&
    [
      "message_start",
      "message_delta",
      "message_stop",
      "content_block_start",
      "content_block_stop",
      "ping",
    ].includes(type)
  );
}

function deltaText(parsed: unknown): string | undefined {
  if (typeof parsed !== "object" || parsed === null) {
    return undefined;
  }
  const type = (parsed as { type?: unknown }).type;
  const delta = (parsed as { delta?: unknown }).delta;
  if (type === "content_block_delta" && typeof delta === "object" && delta !== null) {
    const kind = (delta as { type?: unknown }).type;
    if (kind === "signature_delta" || kind === "thinking_delta" || kind === "input_json_delta") {
      return undefined;
    }
    const text = (delta as { text?: unknown }).text;
    if (typeof text === "string") {
      return text;
    }
  }
  return undefined;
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
