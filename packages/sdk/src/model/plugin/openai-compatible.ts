import { createToolGeneration } from "../core/tool-generation.js";
import { repairArguments } from "../core/repair.js";
import { readReportedUsage } from "../core/usage.js";
import { createPrologueError, stableStringify, type PrologueError } from "../../kernel/core/index.js";
import type { ModelParams } from "../core/adapter.js";
import { UNKNOWN_FRAME_LIMIT } from "../core/types.js";
import type {
  NativeContentBlock, ToolCall,
  ModelEvent, ModelMessage, ToolSpec, WireMessage ,
  StopReason,
} from "../core/types.js";
import { attachWireImages, createToolCallIdAllocator, providerToolSchema, streamErrorFrame, textTranscript, createSseLines } from "./wire-shared.js";

const TEXT_ENCODER = new TextEncoder();

interface OpenAIWireMessage {
  role: string;
  content: unknown;
  reasoning_content?: string;
  tool_calls?: unknown;
  tool_call_id?: string;
}

export function buildOpenAICompatibleBody(input: {
  readonly model: string;
  readonly messages: readonly ModelMessage[];
  readonly tools?: readonly ToolSpec[];
  readonly transcript?: readonly WireMessage[];
  readonly params?: ModelParams;
  readonly attachments?: readonly { readonly placeholder: string; readonly mediaType: string }[];
}): Uint8Array {
  const params = input.params ?? {};
  const transcript = input.transcript ?? textTranscript(input.messages);
  const { messages, attachIndex } = openaiMessages(transcript, params.reasoningReplay === true, params.dynamicSystem === "before-task");
  const payload: Record<string, unknown> = {
    model: input.model,
    stream: true,
    messages,
  };
  if (params.includeUsage === true) {
    payload.stream_options = { include_usage: true };
  }
  const reasoningFamily = isOpenAIReasoningModel(input.model);
  // OpenAI 推理族（o1 / o3 / o4 / gpt-5*）无论是否显式设置 `reasoningEffort` 都不认 `temperature`（对方直接 400）；一律剥掉。
  if (params.temperature !== undefined && !reasoningFamily) {
    payload.temperature = params.temperature;
  }
  attachWireImages(messages, attachIndex, input.attachments, (attachment) => ({
    type: "image_url",
    image_url: { url: `data:${attachment.mediaType};base64,${attachment.placeholder}` },
  }));
  if (params.maxOutputTokens !== undefined) {
    // 推理族只认 `max_completion_tokens`（它把思考也算进去）；发 `max_tokens` 会被 400 拒。
    payload[reasoningFamily ? "max_completion_tokens" : "max_tokens"] = params.maxOutputTokens;
  }
  if (params.thinking === "disabled") {
    // 省略时自己会想的服务（DeepSeek、GLM、Kimi）认这个顶层字段。开的那两档没有共同写法，发出前已经拦下。
    payload.thinking = { type: "disabled" };
  }
  if (params.reasoningEffort !== undefined) {
    // 这条线上力度是顶层字段。档位原样交出去，对方不认的由对方拒。
    payload.reasoning_effort = params.reasoningEffort;
  }
  /*
   * 原生结构化：`response_format` 的 `json_schema` 形态。
   *
   * **只有 `native` 和 `auto` 进请求体**（这条线支持原生，`auto` 就走原生）。`local` 是
   * 「照常要文本，拿回来自己验」——把 schema 也塞进去就成了两道，而调用方只要了一道；
   * `none` 更是明说了不要结构，提示和请求体里都不该冒出一份 schema。
   */
  const structured = params.structured;
  if ((structured?.mode === "native" || structured?.mode === "auto") && structured.schema !== undefined) {
    payload.response_format = {
      type: "json_schema",
      json_schema: {
        name: structured.name ?? "answer",
        schema: structured.schema,
        // 严格模式只收受限子集；默认不开，调用方明说要才开。
        strict: structured.strict === true,
      },
    };
  }
  if (input.tools !== undefined && input.tools.length > 0) {
    payload.tools = input.tools.map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters: providerToolSchema(tool.parameters),
      },
    }));
    if (params.toolChoice !== undefined) {
      payload.tool_choice = params.toolChoice;
    }
    if (params.parallelToolCalls !== undefined) {
      payload.parallel_tool_calls = params.parallelToolCalls;
    }
  }
  return TEXT_ENCODER.encode(stableStringify(payload));
}

/**
 * OpenAI 推理模型族：`o1` / `o3` / `o4`（含 `-mini` 等后缀）与 `gpt-5*`。网关常带
 * `openai/` 这类前缀，一并认。只按这几个族名认，不按别家兼容模型去猜。
 */
function isOpenAIReasoningModel(model: string): boolean {
  return /^(?:[\w.-]+\/)*(?:o1|o3|o4|gpt-5)(?:$|[-.:])/i.test(model);
}


/**
 * 有些服务把推理**塞在正文里**，用 `<think>…</think>` 包着，而不是走
 * `reasoning_content` 那个字段（MiniMax 的 OpenAI 兼容端点就是这样）。
 *
 * 原样透传的话，「模型说了什么」和「模型想了什么」就再也分不开了——
 * 一段只想了没答的回合，看起来像是答了一大段。所以在这里拆开。
 *
 * **只认开头那一个 `<think>`**（前导空白、换行跳过——有的服务先吐一个换行再开 `<think>`）。正文中间出现的 `<think>` 按字面算：
 * 一个在讲 HTML 的回答里出现这几个字是正常的，把它吞掉才是错的。推理
 * 只会在最前面，这条窄规则够用，而且不会误伤。
 *
 * 标签**会被切在两帧之间**（`<thi` + `nk>`），所以两头都要留手：开头攒
 * 到能判为止，收尾扣住那截可能是 `</think>` 开头的尾巴。
 */
const OPEN = "<think>";
const CLOSE = "</think>";

/** 尾巴里最长的那一截「可能是 `tag` 开头」的部分。 */
function heldBackLength(text: string, tag: string): number {
  const most = Math.min(text.length, tag.length - 1);
  for (let size = most; size > 0; size -= 1) {
    if (text.endsWith(tag.slice(0, size))) {
      return size;
    }
  }
  return 0;
}

interface ContentSplitter {
  push(chunk: string): void;
  /** 流结束。攒着没判完的按正文发出去——扣着不发等于把内容吃掉。 */
  end(): void;
}

function createContentSplitter(emit: (event: ModelEvent) => void): ContentSplitter {
  let mode: "start" | "thinking" | "text" = "start";
  let carry = "";

  const say = (type: "text-delta" | "reasoning-delta", text: string): void => {
    if (text.length > 0) {
      emit({ type, text });
    }
  };

  function step(): void {
    if (mode === "start") {
      // 前导空白不算正文开头：跳过它再判。只有空白时接着等。
      const rest = carry.trimStart();
      if (rest.length < OPEN.length) {
        // 还判不出是不是 `<think>`：是它的前缀就再等一帧，不是就当正文（空白原样留在正文里）。
        if (OPEN.startsWith(rest)) {
          return;
        }
        mode = "text";
      } else if (rest.startsWith(OPEN)) {
        mode = "thinking";
        carry = rest.slice(OPEN.length);
      } else {
        mode = "text";
      }
    }
    if (mode === "text") {
      say("text-delta", carry);
      carry = "";
      return;
    }
    const at = carry.indexOf(CLOSE);
    if (at >= 0) {
      say("reasoning-delta", carry.slice(0, at));
      carry = carry.slice(at + CLOSE.length);
      mode = "text";
      step();
      return;
    }
    // 没收尾：扣住可能是 `</think>` 开头的那一截，其余照发。
    const held = heldBackLength(carry, CLOSE);
    say("reasoning-delta", carry.slice(0, carry.length - held));
    carry = carry.slice(carry.length - held);
  }

  return {
    push(chunk: string): void {
      carry += chunk;
      step();
    },
    end(): void {
      if (carry.length === 0) {
        return;
      }
      // 开头没等到 `<think>`，或者推理没收尾就断了。两种都按**看得见的
      // 那一档**发出去：正文少一截人看得见，推理少一截没人看得见。
      say(mode === "thinking" ? "reasoning-delta" : "text-delta", carry);
      carry = "";
    },
  };
}


/** 对方报的停止原因。没报就是 `unknown`——**不默认成 end**。 */
function finishReasonOf(parsed: unknown): StopReason | undefined {
  const choices = (parsed as { choices?: unknown } | null)?.choices;
  if (!Array.isArray(choices) || choices.length === 0) return undefined;
  const raw = (choices[0] as { finish_reason?: unknown }).finish_reason;
  if (typeof raw !== "string") return undefined;
  switch (raw) {
    case "stop": return "end";
    case "length": return "max-tokens";
    case "tool_calls":
    case "function_call": return "tool-use";
    case "content_filter": return "content-filter";
    case "refusal": return "refusal";
    default: return "unknown";
  }
}

export function createOpenAICompatibleParser(
  emit: (event: ModelEvent) => void,
  options?: { readonly promptIncludesCache?: boolean; readonly reasoningReplay?: boolean },
): import("../core/types.js").StreamParser {
  const lines = createSseLines(consumeLine, () => closed || sawDone, fail);
  let closed = false;
  const usageOptions = { promptIncludesCache: options?.promptIncludesCache ?? true };
  /** 对方报的停止原因。没报就是 `unknown`。 */
  let lastStop: StopReason | undefined;
  /** 最近一次发出的模型标识，仅对连续重复去重（允许流内或跨轮 A -> B -> A 切换照常发出）。 */
  let lastReportedModel: string | undefined;
  /** OpenAI 线拒答走 `delta.refusal`（随后 `finish_reason` 往往仍是 `"stop"`），记录下来不让 `"stop"` 盖掉。 */
  let sawRefusal = false;
  const toolAcc = new Map<number, { id: string; name: string; args: string }>();
  let highestIndex = -1;
  /** 已经发出去的工具下标。收尾时不再发第二遍。 */
  const emittedIndexes = new Set<number>();
  const toolIds = createToolCallIdAllocator();
  let privateReasoning: string | undefined;
  const flushed: ToolCall[] = [];
  let replay: readonly NativeContentBlock[] | undefined;
  const generation = createToolGeneration(emit);
  const content = createContentSplitter(emit);

  // A higher index can arrive before the preceding call has any arguments. Only a
  // complete nonempty prefix may start early. Empty calls need the normal end of stream.
  function* readyIndexes(below?: number) {
    if (below === undefined) {
      yield* [...toolAcc.keys()].sort((a, b) => a - b);
      return;
    }
    for (let index = emittedIndexes.size; index < below && toolAcc.has(index); index++) yield index;
  }
  function emitToolsBelow(below?: number): void {
    for (const index of readyIndexes(below)) {
      if (closed) return;
      if (emittedIndexes.has(index)) continue;
      const acc = toolAcc.get(index)!;
      if (below !== undefined && !acc.args.trim()) break;
      const input = repairArguments(acc.args);
      if (!acc.name || !input || (!acc.args.trim() && !lastStop && !sawDone)) {
        if (below !== undefined) break;
        return fail(createPrologueError("MODEL_RESPONSE_INVALID", "A tool call ended without complete arguments."));
      }
      emittedIndexes.add(index);
      const call = { id: toolIds.resolve(acc.id, index + 1), name: acc.name, input };
      if (options?.reasoningReplay) flushed.push(call);
      generation.ready(acc, call);
      emit({ type: "tool-call", call });
    }
  }
  let sawDone = false;
  let malformed = false;
  function consumeLine(line: string): void {
    if (closed || sawDone) {
      return;
    }
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) {
      return;
    }
    const data = trimmed.slice(5).trim();
    if (data === "[DONE]") {
      sawDone = true;
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(data) as unknown;
    } catch {
      if (data) malformed = true;
      return;
    }
    /*
     * **停止原因先记，而且无条件记。**
     *
     * 一帧可以同时带内容和 `finish_reason`——发完 text-delta 就 return
     * 的话，那个 `content_filter` 永远读不到，于是一次被过滤的回答会被
     * 当成完成。我第一版就是这么写的，测试立刻抓住了。
     */
    /*
     * **一帧里可能有好几样，所以每一样都无条件读一遍。**
     *
     * 这一帧同时带正文和停止原因、或者同时带正文和 `tool_calls`，都是
     * 真的会发生的（MiniMax 就把 `</think>` 那一截和第一个工具请求
     * 放在同一帧里）。读完一样就 `return` 的话，后面那几样永远读不到
     * ——被吞掉的是一次工具请求，而调用方看到的是「模型什么也没做就
     * 完成了」。停止原因当初就是这么漏的，这里是同一个坑的另一半。
     */
    const reportedModel = (parsed as { model?: unknown } | null)?.model;
    if (
      typeof reportedModel === "string" &&
      reportedModel !== lastReportedModel &&
      /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/.test(reportedModel)
    ) {
      lastReportedModel = reportedModel;
      emit({ type: "model-reported", model: reportedModel });
    }
    const reason = finishReasonOf(parsed);
    if (reason !== undefined) {
      lastStop = reason;
    }
    const refusal = deltaRefusal(parsed);
    if (refusal !== undefined) {
      sawRefusal = true;
    }
    const text = deltaText(parsed);
    if (text !== undefined && text.length > 0) {
      // 正文过一道拆分：包在 `<think>` 里的那截走推理，其余走正文。
      content.push(text);
    }
    // 推理和正文分开发。**没有推理就是没有**，不造一段假的。
    const thinking = deltaReasoning(parsed);
    const privatePart = options?.reasoningReplay !== undefined ? firstDelta(parsed)?.reasoning_content : undefined;
    if (typeof privatePart === "string") {
      if (options?.reasoningReplay) privateReasoning = (privateReasoning ?? "") + privatePart;
    } else if (thinking !== undefined && thinking.length > 0) {
      emit({ type: "reasoning-delta", text: thinking });
    }
    /*
     * 对方报的用量。**报了才发**——没报就是没有，由上层按估的算，
     * 而估的和报的在账上分得开。
     */
    const usage = readReportedUsage((parsed as { usage?: unknown }).usage, usageOptions);
    if (usage !== undefined) {
      emit({ type: "usage", receipt: usage });
    }
    const touched = accumulateTools(parsed, toolAcc, toolIds.noteSeen, emittedIndexes, generation.update);
    if (touched === "invalid" || (malformed && toolAcc.size > 0)) {
      return fail(createPrologueError("MODEL_RESPONSE_INVALID", "The tool stream contained inconsistent fragments."));
    }
    const consumedTool = touched !== undefined;
    // Only a new index is an early boundary. Repeated interleaved deltas
    // must not reparse the entire unfinished prefix of a different call.
    if (touched !== undefined && touched > highestIndex && !sawRefusal && lastStop !== "content-filter" && lastStop !== "refusal") {
      highestIndex = touched;
      emitToolsBelow(touched);
    }
    const error = providerError(parsed, data);
    if (error) {
      fail(error);
      return;
    }
    const understood =
      usage !== undefined ||
      consumedTool || typeof privatePart === "string" ||
      reason !== undefined ||
      refusal !== undefined ||
      (text !== undefined && text.length > 0) ||
      (thinking !== undefined && thinking.length > 0);
    if (understood) {
      return;
    }
    /*
     * 认不认识？认识的控制帧（只有角色、空占位字段、只有用量）无声吞掉；
     * 真没见过的留一条有界的 `unknown`——不当成功，也不默默扔掉。
     */
    if (!isKnownControlFrame(parsed)) {
      emit({ type: "unknown", frame: data.slice(0, UNKNOWN_FRAME_LIMIT) });
    }
  }

  function finish(outcome: "completed" | "cancelled"): void {
    if (closed) {
      return;
    }
    if (outcome === "cancelled") {
      lines.discard();
      closed = true;
      generation.discard();
      emit({ type: "cancelled" });
      return;
    }
    lines.finish();
    if (closed) return;
    // 攒在拆分器里没判完的那一截也要发出去——扣着不发等于把内容吃掉。
    content.end();
    if (sawRefusal || lastStop === "content-filter" || lastStop === "refusal") {
      return fail(createPrologueError("MODEL_REFUSED", "The model declined to answer this request."));
    }
    if (lastStop === "max-tokens" && hasTruncatedToolArgs(toolAcc, emittedIndexes)) {
      return fail(createPrologueError("MODEL_OUTPUT_TRUNCATED", "The model stopped before finishing the tool arguments."));
    }
    if (malformed && toolAcc.size > 0) {
      return fail(createPrologueError("MODEL_RESPONSE_INVALID", "The tool stream contained an invalid frame."));
    }
    emitToolsBelow();
    if (closed) return;
    closed = true;
    // 没想过就只有调用那几块：「没有」和「不知道」是两件事，下一跑要分得开。
    if (flushed.length === 0 || lastStop === "tool-use") {
      replay = [...(privateReasoning === undefined ? [] : [{ type: "reasoning_content" as const, content: privateReasoning }]),
        ...flushed.map(call => ({ type: "tool_use" as const, ...call }))];
    }
    emit({ type: "completed", stopReason: lastStop ?? "unknown" });
  }

  function fail(error: PrologueError): void {
    lines.discard();
    if (closed) {
      return;
    }
    closed = true;
    generation.discard();
    emit({ type: "failed", error });
  }

  return { push: lines.push, finish, fail, ...(options?.reasoningReplay && { nativeContent: () => replay }) };
}

function openaiMessages(transcript: readonly WireMessage[], replay: boolean, dynamicLater: boolean): {
  readonly messages: OpenAIWireMessage[];
  readonly attachIndex: number | undefined;
} {
  const staticSystem: OpenAIWireMessage[] = [];
  const dynamicSystem: OpenAIWireMessage[] = [];
  const body: OpenAIWireMessage[] = [];
  let explicitAttach: number | undefined;
  let lastTextUser: number | undefined;
  /*
   * 工具结果带的图**不放进 `role: "tool"` 那条**：Chat Completions 的工具消息只收文本段，带
   * `image_url` 的会被对方整次拒掉。图攒着，等这一串工具消息完了，紧跟一条用户消息送过去
   * ——工具消息必须紧挨着发起它们的那条助手消息，中间不能插别的。每张图前面一句说它是哪次调用的。
   */
  let toolImageParts: Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }> = [];
  const flushToolImages = (): void => {
    if (toolImageParts.length === 0) return;
    body.push({ role: "user", content: toolImageParts });
    toolImageParts = [];
  };
  const reasoningOf = (message: Exclude<WireMessage, { kind: "tool-result" }>) => {
    const held = replay ? message.native?.find(block => block.type === "reasoning_content") : undefined;
    return held && { reasoning_content: held.content };
  };
  for (const message of transcript) {
    if (message.kind !== "tool-result") flushToolImages();
    if (message.kind === "text") {
      if (message.role === "system") {
        (message.zone === "dynamic" ? dynamicSystem : staticSystem).push({ role: "system", content: message.text });
        continue;
      }
      if (message.role === "user") {
        lastTextUser = body.length;
        if (message.attachHere === true) {
          explicitAttach = body.length;
        }
      }
      body.push({ role: message.role, ...reasoningOf(message), content: message.text });
      continue;
    }
    if (message.kind === "assistant-tools") {
      body.push({
        role: "assistant",
        ...reasoningOf(message),
        content: message.text.length > 0 ? message.text : null,
        tool_calls: message.calls.map((call) => ({
          id: call.id,
          type: "function",
          function: { name: call.name, arguments: stableStringify(call.input) },
        })),
      });
      continue;
    }
    body.push({ role: "tool", tool_call_id: message.callId, content: message.text });
    if (message.image !== undefined) {
      toolImageParts.push(
        { type: "text", text: `Image returned by tool call ${message.callId} (${message.name}):` },
        { type: "image_url", image_url: { url: `data:${message.image.mediaType};base64,${message.image.placeholder}` } },
      );
    }
  }
  flushToolImages();
  const offset = staticSystem.length + dynamicSystem.length;
  const rawAttach = explicitAttach ?? lastTextUser;
  // 不知道这一轮的任务是哪一条，就还放在最前面。
  const at = dynamicLater && explicitAttach !== undefined ? explicitAttach : 0;
  return {
    messages: [...staticSystem, ...body.slice(0, at), ...dynamicSystem, ...body.slice(at)],
    attachIndex: rawAttach === undefined ? undefined : rawAttach + offset,
  };
}

/**
 * 推理增量。OpenAI 兼容线上常见的是 `reasoning_content` 或 `reasoning`；OpenRouter 一类网关
 * 另给一份结构化的 `reasoning_details` 数组。
 *
 * **字符串字段优先**：OpenRouter 两份同时给、内容相同，两份都读就成了双份推理。只有数组时
 * 才读它，取 `reasoning.text` 的 `text` 与 `reasoning.summary` 的 `summary`；加密那一类
 * （`reasoning.encrypted`）不是给人看的，跳过。
 */
function deltaReasoning(parsed: unknown): string | undefined {
  const choices = (parsed as { choices?: unknown } | null)?.choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return undefined;
  }
  const delta = (choices[0] as { delta?: unknown }).delta;
  if (typeof delta !== "object" || delta === null) {
    return undefined;
  }
  for (const key of ["reasoning_content", "reasoning"]) {
    const value = (delta as Record<string, unknown>)[key];
    // 空串不算「给了」：有的网关带一个空的 `reasoning`，正文在 `reasoning_details` 里。
    if (typeof value === "string" && value.length > 0) {
      return value;
    }
  }
  const details = (delta as { reasoning_details?: unknown }).reasoning_details;
  if (!Array.isArray(details)) {
    return undefined;
  }
  let text = "";
  for (const item of details) {
    if (typeof item !== "object" || item === null) continue;
    const { type, text: piece, summary } = item as { type?: unknown; text?: unknown; summary?: unknown };
    if (type === "reasoning.text" && typeof piece === "string") text += piece;
    else if (type === "reasoning.summary" && typeof summary === "string") text += summary;
  }
  return text;
}

/** 认识但没有产出的控制帧：只有角色/空占位字段的首帧、只带加密推理的帧、只带用量的收尾帧。 */
function isKnownControlFrame(parsed: unknown): boolean {
  const choices = (parsed as { choices?: unknown } | null)?.choices;
  if (!Array.isArray(choices)) {
    // 没有 choices 但有 usage：那是收尾统计帧。
    return (parsed as { usage?: unknown } | null)?.usage !== undefined;
  }
  if (choices.length === 0) {
    return true;
  }
  const delta = (choices[0] as { delta?: unknown }).delta;
  if (typeof delta !== "object" || delta === null) {
    return true;
  }
  return Object.entries(delta as Record<string, unknown>).every(([key, value]) => {
    if (key === "role" || key === "reasoning_details") return true;
    if (key === "content" || key === "refusal" || key === "reasoning_content" || key === "reasoning") {
      return value === null || value === "";
    }
    if (key === "tool_calls") {
      return value === null || (Array.isArray(value) && value.length === 0);
    }
    return false;
  });
}

function deltaRefusal(parsed: unknown): string | undefined {
  const delta = firstDelta(parsed);
  if (delta === undefined) {
    return undefined;
  }
  const refusal = delta.refusal;
  return typeof refusal === "string" && refusal.length > 0 ? refusal : undefined;
}

function deltaText(parsed: unknown): string | undefined {
  const delta = firstDelta(parsed);
  if (delta === undefined) {
    return undefined;
  }
  const content = delta.content;
  return typeof content === "string" ? content : undefined;
}

/**
 * 累积工具调用，**并说清这一帧认没认得**。
 *
 * 不能靠「表的大小变没变」来推：工具参数是分片来的，续帧只是往已有那条
 * 上追加，大小一个字没变——按大小判的话每一个续帧都会被误报成
 * `unknown`，而那些帧我们明明读懂了。`unknown` 一旦在正常流量上响，
 * 它就再也不能用来查「流里来过什么没读懂的东西」。
 */
/** 攒工具调用的增量。回这一帧碰到的**最大下标**；没有工具增量回 `undefined`。 */
function accumulateTools(
  parsed: unknown,
  toolAcc: Map<number, { id: string; name: string; args: string }>,
  noteToolId: (id: string) => void,
  emitted: ReadonlySet<number>,
  update: (tool: { id: string; name: string }, args: string) => void,
): number | "invalid" | undefined {
  const delta = firstDelta(parsed);
  if (delta?.tool_calls == null) return undefined;
  if (!Array.isArray(delta.tool_calls)) return "invalid";
  let highest = -1;
  for (const raw of delta.tool_calls) {
    if (typeof raw !== "object" || raw === null) return "invalid";
    const item = raw as { index?: unknown; id?: unknown; function?: { name?: unknown; arguments?: unknown } };
    if (item.function !== undefined && (!item.function || typeof item.function !== "object" ||
        Array.isArray(item.function) || (item.function.name !== undefined && typeof item.function.name !== "string"))) return "invalid";
    // A serial endpoint can omit a single index. Never guess between parallel calls.
    if (item.index === undefined && (delta.tool_calls.length !== 1 || toolAcc.size > 1)) return "invalid";
    const index = item.index ?? (toolAcc.keys().next().value ?? 0);
    if (item.index === null || typeof index !== "number" || !Number.isSafeInteger(index) || index < 0 || emitted.has(index)) return "invalid";
    highest = Math.max(highest, index);
    const current = toolAcc.get(index) ?? { id: "", name: "", args: "" };
    if (typeof item.id === "string" && item.id.length > 0) {
      if (current.id && item.id !== current.id) return "invalid";
      current.id = item.id;
      noteToolId(item.id);
    }
    const named = !!current.name;
    if (typeof item.function?.name === "string" && item.function.name.length > 0) {
      if (current.name && item.function.name !== current.name &&
          (current.args.length > 0 || !item.function.name.startsWith(current.name))) return "invalid";
      current.name = item.function.name;
    }
    if (item.function?.arguments !== undefined && typeof item.function.arguments !== "string") return "invalid";
    const piece = item.function?.arguments ?? "";
    current.args += piece;
    toolAcc.set(index, current);
    // A delayed name starts the preview with everything received up to this point.
    update(current, named ? piece : current.args);
  }
  return highest >= 0 ? highest : undefined;
}

function isUnparseableArgs(raw: string): boolean {
  return raw.trim().length > 0 && repairArguments(raw) === undefined;
}

/**
 * `max-tokens` 收尾时有没有被截断的工具调用：非空修不动的 JSON 算；**最后一条**（这条线没有逐条结束帧，
 * 后面再没有一条开始，它就没收完整）参数还是空串也算。前面那些空参数的已经收完整，收尾时按零参数（`{}`）发。
 */
function hasTruncatedToolArgs(
  toolAcc: Map<number, { id: string; name: string; args: string }>,
  emitted: ReadonlySet<number>,
): boolean {
  const last = Math.max(-1, ...toolAcc.keys());
  for (const [index, acc] of toolAcc.entries()) {
    if (acc.name.length < 1 || emitted.has(index)) continue;
    if (isUnparseableArgs(acc.args) || (index === last && acc.args.trim().length < 1)) {
      return true;
    }
  }
  return false;
}

function firstDelta(parsed: unknown): { content?: unknown; refusal?: unknown; tool_calls?: unknown; reasoning_content?: unknown } | undefined {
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
  return delta as { content?: unknown; refusal?: unknown; tool_calls?: unknown; reasoning_content?: unknown };
}

/** 流里的错误帧和 HTTP 拒绝同一套归类：只交闭集标签，帧原文不进消息。 */
function providerError(parsed: unknown, frame: string): PrologueError | undefined {
  if (typeof parsed !== "object" || parsed === null) {
    return undefined;
  }
  const error = (parsed as { error?: unknown }).error;
  if (error === undefined || error === null) {
    return undefined;
  }
  return streamErrorFrame(parsed, frame);
}
