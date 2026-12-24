import { createPrologueError, stableStringify, type PrologueError } from "../../kernel/core/index.js";
import type { ModelParams } from "../core/adapter.js";
import { createToolGeneration } from "../core/tool-generation.js";
import { repairArguments } from "../core/repair.js";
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
  type CollectedAnthropicTool,
} from "./anthropic-content.js";
import { attachWireImages, createToolCallIdAllocator, providerToolSchema, streamErrorFrame, textTranscript, createSseLines } from "./wire-shared.js";

const TEXT_ENCODER = new TextEncoder();
const ANTHROPIC_VERSION = "2023-06-01";
/**
 * 调用方和 `config.model.maxOutputTokens` 都没给时的 `max_tokens`（Messages API 必填）。取小：输出上限小的
 * 模型或网关收到更大的数会直接 400；要长回答由 App 配 `config.model.maxOutputTokens` 或按次给。
 */
const DEFAULT_MAX_TOKENS = 4096;
/** Messages API 对 `thinking.budget_tokens` 的下限（协议事实，不是业务限额）。 */
const MIN_THINKING_BUDGET_TOKENS = 1024;
const MAX_CACHE_BREAKPOINTS = 4;
const EPHEMERAL_CACHE = Object.freeze({ type: "ephemeral" as const });

interface AnthropicWireMessage {
  role: string;
  content: unknown;
}

/**
 * 收完整（`content_block_stop` 到了）的块，参数空串就是 `{}`——零参数工具本来就这样收尾；
 * 只有非空且修不动的 JSON 才算坏。没收到结束帧的块由调用方另判截断。
 */
function isUnparseableToolJson(raw: string): boolean {
  return raw.trim().length > 0 && repairArguments(raw) === undefined;
}

function hasTruncatedAnthropicTools(
  tools: readonly CollectedAnthropicTool[],
  emittedTools: number,
): boolean {
  for (let at = emittedTools; at < tools.length; at += 1) {
    const tool = tools[at]!;
    if (tool.name.length < 1) continue;
    if (!tool.stopped || isUnparseableToolJson(tool.json)) return true;
  }
  return false;
}

function markMessageBreakpoint(message: AnthropicWireMessage): boolean {
  if (typeof message.content === "string") {
    if (message.content.length < 1) return false;
    message.content = [{ type: "text", text: message.content, cache_control: { ...EPHEMERAL_CACHE } }];
    return true;
  }
  if (!Array.isArray(message.content) || message.content.length < 1) return false;
  const blocks = [...(message.content as Record<string, unknown>[])];
  const tail = blocks.at(-1);
  if (tail === undefined) return false;
  blocks[blocks.length - 1] = { ...tail, cache_control: { ...EPHEMERAL_CACHE } };
  message.content = blocks;
  return true;
}

function applyAnthropicCacheBreakpoints(
  messages: AnthropicWireMessage[],
  prefixBreakpoints: number,
): void {
  // With a cached tools/system prefix, wait until multi-message turns (`messages.length >= 2`) before adding conversation breakpoints.
  if (prefixBreakpoints > 0 && messages.length < 2) return;
  let remaining = MAX_CACHE_BREAKPOINTS - prefixBreakpoints;
  if (remaining < 1) return;
  const eligible: number[] = [];
  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i]!;
    if (msg.role !== "user") continue;
    const nonEmpty = typeof msg.content === "string" ? msg.content.length > 0 : Array.isArray(msg.content) && msg.content.length > 0;
    if (nonEmpty) eligible.push(i);
  }
  if (eligible.length < 1) return;
  const targets = eligible.length >= 3 && remaining >= 2
    ? [eligible[eligible.length - 2]!, eligible[eligible.length - 1]!]
    : [eligible[eligible.length - 1]!];
  for (const index of targets) {
    if (remaining < 1) break;
    if (markMessageBreakpoint(messages[index]!)) remaining -= 1;
  }
}

export function buildAnthropicCompatibleBody(input: {
  readonly model: string;
  readonly messages: readonly ModelMessage[];
  readonly tools?: readonly ToolSpec[];
  readonly transcript?: readonly WireMessage[];
  readonly params?: ModelParams;
  readonly attachments?: readonly { readonly placeholder: string; readonly mediaType: string }[];
  readonly cache?: { readonly useCache: boolean; readonly parentThrough?: number };
}): Uint8Array {
  const params = input.params ?? {};
  const transcript = input.transcript ?? textTranscript(input.messages);
  const staticSystem = transcript
    .filter((message) => message.kind === "text" && message.role === "system" && message.zone !== "dynamic")
    .map((message) => message.text)
    .join("\n");
  const dynamicSystem = transcript
    .filter((message) => message.kind === "text" && message.role === "system" && message.zone === "dynamic")
    .map((message) => message.text)
    .join("\n");
  const deferred = new Set(input.tools?.filter(tool => tool.deferLoading).map(tool => tool.name));
  const { messages, attachIndex, cachedThrough } = anthropicMessages(transcript, deferred, input.cache?.parentThrough);
  const payload: Record<string, unknown> = {
    model: input.model,
    max_tokens: params.maxOutputTokens ?? DEFAULT_MAX_TOKENS,
    stream: true,
    messages,
  };
  let systemBreakpoints = 0;
  if (staticSystem.length > 0 || dynamicSystem.length > 0) {
    // 缓存打开时只给静态系统区挂 cache_control，动态系统区不挂断点以免每轮刷新整段系统缓存。
    // **不打开就不加字段**，`off` 的行为要和「没有缓存这回事」一样。
    if (input.cache?.useCache === true) {
      const blocks: Record<string, unknown>[] = [];
      if (staticSystem.length > 0) {
        blocks.push({ type: "text", text: staticSystem, cache_control: { ...EPHEMERAL_CACHE } });
        systemBreakpoints = 1;
      }
      if (dynamicSystem.length > 0) {
        blocks.push({ type: "text", text: dynamicSystem });
      }
      payload.system = blocks;
    } else {
      payload.system = [staticSystem, dynamicSystem].filter((part) => part.length > 0).join("\n");
    }
  }
  const thinkingOn = params.thinking !== undefined && params.thinking !== "disabled";
  // 开了思考对方就不认改过的 `temperature`（直接 400）：剥掉它，不让整轮挂在一个旋钮上。
  if (params.temperature !== undefined && !thinkingOn) {
    payload.temperature = params.temperature;
  }
  if (typeof params.thinking === "object") {
    /*
     * 对方要求预算 ≥ 下限、且 `max_tokens` 严格大于预算。调用方给了上限就**不越过它**：预算不够小就压到
     * 上限 - 1（不低于下限）；只有上限本身不超过下限时，才把 `max_tokens` 提到下限 + 1 这一最小合法值。
     * 没给上限：预算之上再加默认上限。
     */
    const asked = params.maxOutputTokens;
    const budget = Math.max(
      MIN_THINKING_BUDGET_TOKENS,
      asked === undefined ? params.thinking.budgetTokens : Math.min(params.thinking.budgetTokens, asked - 1),
    );
    payload.max_tokens = asked === undefined ? budget + DEFAULT_MAX_TOKENS : Math.max(asked, budget + 1);
    payload.thinking = { type: "enabled", budget_tokens: budget };
  } else if (params.thinking !== undefined) {
    payload.thinking = { type: params.thinking };
  }
  const structured = params.structured;
  const native = structured?.mode === "native" || structured?.mode === "auto";
  if (params.reasoningEffort !== undefined || native) {
    payload.output_config = {
      ...(params.reasoningEffort !== undefined && { effort: params.reasoningEffort }),
      ...(native && { format: { type: "json_schema", schema: structured.schema } }),
    };
  }
  attachWireImages(messages, attachIndex, input.attachments, (attachment) => ({
    type: "image",
    source: { type: "base64", media_type: attachment.mediaType, data: attachment.placeholder },
  }));
  const hasTools = input.tools !== undefined && input.tools.length > 0;
  // 工具表在缓存前缀最前面、整轮不变：缓存打开时尾项挂一个断点，占四个里的一个。
  const cacheAt = input.cache?.useCache === true ? input.tools?.findLastIndex(tool => !tool.deferLoading) ?? -1 : -1;
  const toolBreakpoints = cacheAt >= 0 ? 1 : 0;
  if (input.cache?.useCache === true) {
    applyAnthropicCacheBreakpoints(cachedThrough === undefined ? messages : messages.slice(0, cachedThrough), systemBreakpoints + toolBreakpoints);
  }
  if (input.tools !== undefined && hasTools) {
    const tools: Record<string, unknown>[] = input.tools.map((tool) => ({
      name: tool.name,
      ...(tool.deferLoading && { defer_loading: true }),
      description: tool.description,
      input_schema: providerToolSchema(tool.parameters),
    }));
    if (toolBreakpoints > 0) {
      tools[cacheAt] = { ...tools[cacheAt], cache_control: { ...EPHEMERAL_CACHE } };
    }
    payload.tools = tools;
    if (params.toolChoice !== undefined || params.parallelToolCalls !== undefined) {
      const type = params.toolChoice === "required" ? "any" : params.toolChoice ?? "auto";
      payload.tool_choice = {
        type,
        ...(type !== "none" && params.parallelToolCalls !== undefined && { disable_parallel_tool_use: !params.parallelToolCalls }),
      };
    }
  }
  return TEXT_ENCODER.encode(stableStringify(payload));
}

export function anthropicExtraHeaders(): Readonly<Record<string, string>> {
  return { "anthropic-version": ANTHROPIC_VERSION };
}


function anthropicTerminalEvent(lastStop: StopReason | undefined): ModelEvent {
  if (lastStop === "refusal" || lastStop === "content-filter") {
    return {
      type: "failed",
      error: createPrologueError(
        "MODEL_REFUSED",
        lastStop === "refusal"
          ? "The model declined to answer this request."
          : "The provider's content filter stopped this response.",
      ),
    };
  }
  return { type: "completed", stopReason: lastStop ?? "unknown" };
}

export function createAnthropicCompatibleParser(
  emit: (event: ModelEvent) => void,
  options?: { readonly promptIncludesCache?: boolean },
): import("../core/types.js").StreamParser {
  const lines = createSseLines(consumeLine, () => closed, fail);
  let closed = false;
  const usageOptions = { promptIncludesCache: options?.promptIncludesCache ?? false };
  /** 对方报的停止原因。没报就是 `unknown`——**不默认成 end**。 */
  let lastStop: StopReason | undefined;
  /** 最近一次发出的模型标识，仅对连续重复去重（允许 A -> B -> A 切换照常发出）。 */
  let lastReportedModel: string | undefined;
  const generation = createToolGeneration(emit);
  const collector = createAnthropicContentCollector(generation.update);
  /** 已经发出去的 tool-call，按出现顺序；`complete` 要拿整份对齐原生块。 */
  const flushed: ToolCall[] = [];
  /** `collector.tools()` 里前几块已经发过了。 */
  let messageStopped = false;
  let emittedTools = 0;
  const toolIds = createToolCallIdAllocator();

  /**
   * 把收完整的工具调用发出去。**流还没结束时也发**：`tool_use` 块到了 `content_block_stop`、参数为空
   * （零参数工具，按 `{}`）或可解析就先发；非空修不动的留到 `message_delta` / `finish` 再判是否截断。
   * 只发前缀：中间有一块没收完，后面的等它，顺序不能乱。
   */
  function emitReadyTools(all: boolean): void {
    const tools = collector.tools();
    for (const tool of tools) {
      toolIds.noteSeen(tool.id);
    }
    for (let at = emittedTools; at < tools.length; at += 1) {
      const tool = tools[at] as (typeof tools)[number];
      if (!tool.stopped) {
        if (!all) return;
        // Some gateways supply the entire input in the opening block. An empty
        // placeholder or a started stream still needs an explicit completion.
        if (!messageStopped && lastStop !== "tool-use" && (tool.receivedDelta || !tool.json || tool.json === "{}")) {
          return fail(createPrologueError("MODEL_RESPONSE_INVALID", "The stream ended inside a tool block."));
        }
      }
      const input = repairArguments(tool.json);
      if (!tool.name || !input) {
        if (all) fail(createPrologueError("MODEL_RESPONSE_INVALID", "A tool block ended without complete arguments."));
        return;
      }
      emittedTools = at + 1;
      const call = {
        id: toolIds.resolve(tool.id, flushed.length + 1),
        name: tool.name,
        input,
      };
      generation.ready(tool, call);
      flushed.push(call);
      emit({ type: "tool-call", call });
    }
  }

  function consumeLine(line: string): void {
    if (closed) {
      return;
    }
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
      if (collector.tools().some(tool => !tool.stopped)) return fail(createPrologueError("MODEL_RESPONSE_INVALID", "Invalid frame in tool stream."));
      return;
    }
    if ((parsed as { type?: unknown } | null)?.type === "message_stop") messageStopped = true;
    const reportedModel = (parsed as { message?: { model?: unknown } } | null)?.message?.model;
    if (
      typeof reportedModel === "string" &&
      reportedModel !== lastReportedModel &&
      /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/.test(reportedModel)
    ) {
      lastReportedModel = reportedModel;
      emit({ type: "model-reported", model: reportedModel });
    }
    const observed = collector.observe(parsed);
    if (observed === "invalid-tool") {
      return fail(createPrologueError("MODEL_RESPONSE_INVALID", "The tool block has no matching open call."));
    }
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
    if (text !== undefined) {
      if (text.length > 0) emit({ type: "text-delta", text });
      return;
    }
    // 推理和正文分开发。没有推理就是没有，不造一段假的。
    const thinking = deltaThinking(parsed);
    if (thinking !== undefined) {
      if (thinking.length > 0) emit({ type: "reasoning-delta", text: thinking });
      return;
    }
    /*
     * 对方报的用量。这条线上它挂在 `message_start` 的 `message.usage`
     * 和 `message_delta` 的 `usage` 上——两处形状一样，读同一份。
     */
    const usage =
      readReportedUsage((parsed as { usage?: unknown }).usage, usageOptions) ??
      readReportedUsage(((parsed as { message?: { usage?: unknown } }).message ?? {}).usage, usageOptions);
    if (usage !== undefined) {
      emit({ type: "usage", receipt: usage });
    }
    if (isError(parsed)) {
      fail(streamErrorFrame(parsed, data));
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
    if (outcome === "completed") lines.finish();
    else lines.discard();
    if (closed) return;
    if (outcome === "completed" && lastStop !== "refusal" && lastStop !== "content-filter") {
      if (lastStop === "max-tokens" && hasTruncatedAnthropicTools(collector.tools(), emittedTools)) {
        return fail(createPrologueError("MODEL_OUTPUT_TRUNCATED", "The model stopped before finishing the tool arguments."));
      }
      emitReadyTools(true);
      if (closed) return;
    } else {
      generation.discard();
    }
    collector.complete({ outcome, stopReason: lastStop, flushed });
    closed = true;
    if (outcome === "cancelled") {
      emit({ type: "cancelled" });
      return;
    }
    // 拒答和内容过滤是失败，不是完成。
    emit(anthropicTerminalEvent(lastStop));
  }

  function fail(error: PrologueError): void {
    lines.discard();
    if (closed) {
      return;
    }
    closed = true;
    generation.discard();
    collector.fail();
    emit({ type: "failed", error });
  }

  return { push: lines.push, finish, fail, nativeContent: () => collector.nativeContent() };
}

function anthropicMessages(transcript: readonly WireMessage[], deferred: ReadonlySet<string>, parentThrough?: number): {
  readonly cachedThrough: number | undefined;
  readonly messages: AnthropicWireMessage[];
  readonly attachIndex: number | undefined;
} {
  const out: AnthropicWireMessage[] = [];
  let pendingResults: unknown[] = [];
  let explicitAttach: number | undefined;
  let lastTextUser: number | undefined;

  function flushResults(): void {
    if (pendingResults.length < 1) {
      return;
    }
    out.push({ role: "user", content: pendingResults });
    pendingResults = [];
  }

  let cachedThrough: number | undefined;
  for (const [index, message] of transcript.entries()) {
    // A parent boundary can include tool results not yet grouped into their one user message.
    if (index === parentThrough) cachedThrough = out.length + (pendingResults.length > 0 ? 1 : 0);
    if (message.kind === "text") {
      if (message.role === "system") {
        continue;
      }
      flushResults();
      if (message.role === "user") {
        lastTextUser = out.length;
        if (message.attachHere === true) {
          explicitAttach = out.length;
        }
      }
      out.push({ role: message.role, content: message.native?.map(nativeBlockToAnthropic) ?? message.text });
      continue;
    }
    if (message.kind === "assistant-tools") {
      flushResults();
      if (message.native !== undefined && message.native.length > 0) {
        out.push({
          role: "assistant",
          content: message.native.map(nativeBlockToAnthropic),
        });
        continue;
      }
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
    const matches = message.toolReferences?.filter(name => deferred.has(name));
    if (matches?.length) {
      pendingResults.push({ type: "tool_result", tool_use_id: message.callId,
        content: matches.map(tool_name => ({ type: "tool_reference", tool_name })) });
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
  return { messages: out, attachIndex: explicitAttach ?? lastTextUser, cachedThrough };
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

/** 流里的错误帧和 HTTP 拒绝同一套归类：只交闭集标签，帧原文不进消息。 */
function isError(parsed: unknown): boolean {
  if (typeof parsed !== "object" || parsed === null) {
    return false;
  }
  const type = (parsed as { type?: unknown }).type;
  return type === "error" || (parsed as { error?: unknown }).error !== undefined;
}
