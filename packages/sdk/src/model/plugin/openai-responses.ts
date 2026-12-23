import { createPrologueError, stableStringify } from "../../kernel/core/index.js";
import type { ProtocolAdapter, WireAttachment } from "../core/adapter.js";
import type { NativeContentBlock } from "../core/types.js";
import { providerToolSchema, textTranscript } from "./wire-shared.js";

function image(part: WireAttachment) {
  return { type: "input_image", detail: "auto", image_url: `data:${part.mediaType};base64,${part.placeholder}` };
}

function nativeItem(block: NativeContentBlock): Readonly<Record<string, unknown>> {
  switch (block.type) {
    case "tool_use":
      return { type: "function_call", call_id: block.id, name: block.name, arguments: stableStringify(block.input) };
    case "text":
      return { role: "assistant", content: block.text };
    case "reasoning":
    case "compaction":
      return block;
    default:
      throw createPrologueError("MODEL_REQUEST_INVALID", "Incompatible protocol state for this response.");
  }
}

/** Stateless input chaining. Only the wire transcript carries opaque items, never session history. */
export function buildResponsesBody(input: Parameters<ProtocolAdapter["buildBody"]>[0]): Uint8Array {
  const { model, params, tools, attachments } = input;
  const transcript = input.transcript ?? textTranscript(input.messages);
  const staticSystem: string[] = [], dynamicSystem: string[] = [];
  const items: Readonly<Record<string, unknown>>[] = [];
  const attach = attachments?.length
    ? transcript.find(m => m.kind === "text" && m.role === "user" && m.attachHere) ??
      transcript.findLast(m => m.kind === "text" && m.role === "user")
    : undefined;
  if (attachments?.length && !attach) {
    throw createPrologueError("MODEL_REQUEST_INVALID", "An image needs a user message.");
  }
  let task = 0;
  for (const m of transcript) {
    if (m.kind === "text" && m.attachHere && params.dynamicSystem === "before-task") task = items.length;
    if (m.kind === "text") {
      if (m.role === "system") {
        (m.zone === "dynamic" ? dynamicSystem : staticSystem).push(m.text);
      } else {
        items.push({ role: m.role, content: m === attach && attachments
          ? [...attachments.map(image), ...(m.text ? [{ type: "input_text", text: m.text }] : [])]
          : m.text });
      }
    } else if (m.kind === "tool-result") {
      items.push({ type: "function_call_output", call_id: m.callId,
        output: m.image ? [{ type: "input_text", text: m.text }, image(m.image)] : m.text });
    } else if (m.native?.length) {
      for (const block of m.native) items.push(nativeItem(block));
    } else {
      if (m.text) items.push({ role: "assistant", content: m.text });
      for (const call of m.calls) items.push({ type: "function_call", call_id: call.id,
        name: call.name, arguments: stableStringify(call.input) });
    }
  }
  const payload: Record<string, unknown> = {
    model, stream: true, store: false,
    input: [...staticSystem.map(content => ({ role: "system", content })), ...items.slice(0, task),
      ...dynamicSystem.map(content => ({ role: "system", content })), ...items.slice(task)],
  };
  if (params.temperature !== undefined) payload.temperature = params.temperature;
  if (params.maxOutputTokens !== undefined) payload.max_output_tokens = params.maxOutputTokens;
  if (params.reasoningEffort || params.reasoningSummary) {
    payload.reasoning = {
      ...(params.reasoningEffort && { effort: params.reasoningEffort }),
      ...(params.reasoningSummary && { summary: params.reasoningSummary }),
    };
  }
  if (params.compactThresholdTokens !== undefined) {
    payload.context_management = [{ type: "compaction", compact_threshold: params.compactThresholdTokens }];
  }
  const structured = params.structured;
  if (structured?.mode === "native" || structured?.mode === "auto") {
    payload.text = { format: { type: "json_schema", name: structured.name ?? "answer",
      schema: structured.schema, strict: structured.strict === true } };
  }
  if (tools?.length) {
    payload.include = ["reasoning.encrypted_content"];
    payload.tools = tools.map(tool => ({
      type: "function", name: tool.name, description: tool.description,
      parameters: providerToolSchema(tool.parameters), strict: false,
    }));
    if (params.toolChoice !== undefined) payload.tool_choice = params.toolChoice;
    if (params.parallelToolCalls !== undefined) payload.parallel_tool_calls = params.parallelToolCalls;
  }
  return new TextEncoder().encode(stableStringify(payload));
}
