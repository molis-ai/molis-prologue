import { createPrologueError, isPrologueError, type PrologueError } from "../../kernel/core/index.js";
import type { ModelEvent, NativeContentBlock, StreamParser } from "../core/types.js";
import { createToolGeneration } from "../core/tool-generation.js";
import { readReportedUsage } from "../core/usage.js";
import { createSseLines, streamErrorFrame } from "./wire-shared.js";

type Row = Record<string, unknown>;
function row(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}
const invalid = () => createPrologueError("MODEL_RESPONSE_INVALID", "The response stream did not contain a complete, consistent result.");
const refused = () => createPrologueError("MODEL_REFUSED", "The model declined to return this response.");
const truncated = () => createPrologueError("MODEL_OUTPUT_TRUNCATED", "The response ended before its output was complete.");

interface PendingCall {
  readonly itemId: string;
  readonly id: string;
  readonly name: string;
  args: string;
  done: boolean;
  itemDone?: boolean;
}

function decodeCall(item: Row, pending: PendingCall | undefined) {
  if (!nonempty(item.call_id) || !nonempty(item.name) || typeof item.arguments !== "string" ||
      (item.status !== undefined && item.status !== "completed")) throw invalid();
  if (pending && (pending.itemId !== item.id || pending.id !== item.call_id || pending.name !== item.name ||
      ((pending.done || pending.args) && pending.args !== item.arguments))) throw invalid();
  let input: unknown;
  try { input = JSON.parse(item.arguments); } catch { throw invalid(); }
  if (!row(input)) throw invalid();
  if (pending) pending.args = item.arguments;
  return { type: "tool_use" as const, name: item.name, id: item.call_id, input };
}

/** The final output array, not the order of interleaved deltas, owns tool order and private replay data. */
function decodeOutput(output: unknown, calls: Map<number, PendingCall>, summaries: string[]): NativeContentBlock[] {
  if (!Array.isArray(output)) throw invalid();
  const blocks: NativeContentBlock[] = [];
  const seen = new Set<string>();
  let matched = 0;
  for (const [index, item] of output.entries()) {
    if (!row(item)) throw invalid();
    if (item.type === "function_call") {
      const block = decodeCall(item, calls.get(index));
      if (seen.has(block.id)) throw invalid();
      seen.add(block.id);
      // Some endpoints send only the final output. Retain the original JSON
      // spelling for byte progress even when there was no earlier delta.
      if (!calls.has(index) && typeof item.arguments === "string") {
        calls.set(index, { itemId: nonempty(item.id) ? item.id : "", id: block.id, name: block.name,
          args: item.arguments, done: true, itemDone: true });
      }
      matched += 1;
      blocks.push(block);
    } else if (item.type === "message") {
      if (item.role !== "assistant" || !Array.isArray(item.content)) throw invalid();
      for (const part of item.content) {
        if (!row(part)) throw invalid();
        if (part.type === "refusal") throw refused();
        if (part.type !== "output_text" || typeof part.text !== "string") throw invalid();
        blocks.push({ type: "text", text: part.text });
      }
    } else if (item.type === "reasoning") {
      const summary = Array.isArray(item.summary) ? item.summary.flatMap(part =>
        row(part) && part.type === "summary_text" && typeof part.text === "string"
          ? [{ type: "summary_text" as const, text: part.text }] : []) : [];
      for (const part of summary) summaries.push(part.text);
      if (nonempty(item.encrypted_content)) blocks.push({ type: "reasoning", encrypted_content: item.encrypted_content, summary });
    } else if (item.type === "compaction") {
      if (!nonempty(item.encrypted_content)) throw invalid();
      blocks.push({ type: "compaction", encrypted_content: item.encrypted_content });
    } else {
      // Unsupported server-side actions cannot be represented as successful local operations.
      throw invalid();
    }
  }
  if (calls.size !== matched) throw invalid();
  return blocks;
}

export function createResponsesParser(emit: (event: ModelEvent) => void): StreamParser {
  let streamedText = "";
  const lines = createSseLines(consume, () => closed, fail);
  let streamedSummary = "";
  const summaries: string[] = [];
  let declined = false, closed = false;
  let reportedModel: string | undefined;
  let final: NativeContentBlock[] | undefined;
  let replay: readonly NativeContentBlock[] | undefined;
  const generation = createToolGeneration(emit);
  const calls = new Map<number, PendingCall>();

  function fail(error: PrologueError): void {
    lines.discard();
    if (closed) return;
    closed = true;
    final = undefined;
    generation.discard();
    calls.clear();
    emit({ type: "failed", error });
  }
  function handle(frame: Row, data: string): void {
    const { type, item, output_index: index } = frame;
    if (!nonempty(type) || final) throw invalid();
    if (type === "error") throw streamErrorFrame({ error: frame }, data);
    if (row(frame.response)) {
      const response = frame.response;
      if (nonempty(response.model) && response.model !== reportedModel && /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/.test(response.model)) {
        reportedModel = response.model;
        emit({ type: "model-reported", model: reportedModel });
      }
      if (type === "response.created" || type === "response.in_progress" || type === "response.queued") return;
      const receipt = readReportedUsage(response.usage, { promptIncludesCache: true });
      if (receipt) emit({ type: "usage", receipt });
      if (type === "response.failed" || response.error) throw streamErrorFrame(response, data);
      if (type === "response.incomplete") {
        const reason = row(response.incomplete_details) && response.incomplete_details.reason;
        if (reason === "content_filter") throw refused();
        throw reason === "max_output_tokens" ? truncated() : invalid();
      }
      if (type !== "response.completed" || response.status !== "completed") throw invalid();
      if (declined) throw refused();
      final = decodeOutput(response.output, calls, summaries);
      return;
    }
    if (type === "response.output_text.delta" || type === "response.reasoning_summary_text.delta") {
      if (typeof frame.delta !== "string") throw invalid();
      if (type === "response.output_text.delta") streamedText += frame.delta;
      else streamedSummary += frame.delta;
      if (frame.delta) emit({ type: type === "response.output_text.delta" ? "text-delta" : "reasoning-delta", text: frame.delta });
    } else if (type === "response.refusal.delta" || type === "response.refusal.done") {
      declined = true;
    } else if (type === "response.output_item.added" && row(item) && item.type === "function_call") {
      if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0 || calls.has(index) ||
          !nonempty(item.id) || !nonempty(item.call_id) || !nonempty(item.name)) throw invalid();
      const args = item.arguments ?? "";
      if (typeof args !== "string") throw invalid();
      const call = { itemId: item.id, id: item.call_id, name: item.name, args, done: false };
      calls.set(index, call);
      generation.update(call, args);
    } else if (type === "response.output_item.done" && row(item) && item.type === "function_call") {
      if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0 || !nonempty(item.id)) throw invalid();
      const call = calls.get(index);
      if (call?.itemDone || typeof item.arguments !== "string") throw invalid();
      const decoded = decodeCall(item, call);
      const complete: PendingCall = call ?? { itemId: item.id, id: decoded.id, name: decoded.name, args: "", done: false };
      complete.args = item.arguments;
      complete.done = complete.itemDone = true;
      calls.set(index, complete);
      generation.update(complete, complete.args, true);
    } else if (type === "response.function_call_arguments.delta" || type === "response.function_call_arguments.done") {
      const call = typeof index === "number" && calls.get(index);
      if (!call || call.done || call.itemId !== frame.item_id) throw invalid();
      if (type === "response.function_call_arguments.delta") {
        if (typeof frame.delta !== "string") throw invalid();
        call.args += frame.delta;
        generation.update(call, frame.delta);
      } else {
        if (typeof frame.arguments !== "string" || (call.args && call.args !== frame.arguments) ||
            (frame.name !== undefined && frame.name !== call.name)) throw invalid();
        call.args = frame.arguments;
        call.done = true;
        generation.update(call, call.args, true);
      }
    } else if (!/^response\.(?:output_item|content_part|reasoning_summary_part|reasoning_text|reasoning_summary_text|output_text)\./.test(type)) {
      emit({ type: "unknown", frame: "unrecognized Responses event" });
    }
  }
  function consume(line: string): void {
    if (closed || !line.startsWith("data:")) return;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") return;
    let parsed: unknown;
    try { parsed = JSON.parse(data); } catch { return fail(invalid()); }
    if (!row(parsed)) return fail(invalid());
    try { handle(parsed, data); } catch (error) {
      fail(isPrologueError(error) ? error : invalid());
    }
  }
  return {
    push: lines.push,
    finish(outcome) {
      if (closed) return;
      if (outcome === "cancelled") {
        lines.discard();
        closed = true;
        generation.discard();
        calls.clear();
        emit({ type: "cancelled" });
        return;
      }
      lines.finish();
      if (closed) return;
      if (!final) return fail(declined ? refused() : invalid());
      const text = final.map(b => b.type === "text" ? b.text : "").join("");
      if (!text.startsWith(streamedText)) return fail(invalid());
      closed = true;
      if (text.length > streamedText.length) emit({ type: "text-delta", text: text.slice(streamedText.length) });
      const summary = summaries.join("");
      if (summary.startsWith(streamedSummary) && summary.length > streamedSummary.length) {
        emit({ type: "reasoning-delta", text: summary.slice(streamedSummary.length) });
      }
      const tools = final.filter(b => b.type === "tool_use");
      if (tools.length && final.some(b => b.type === "reasoning" || b.type === "compaction")) replay = final;
      const byId = new Map(Array.from(calls.values(), call => [call.id, call]));
      for (const { id, name, input } of tools) {
        const call = { id, name, input };
        const pending = byId.get(id);
        if (pending) {
          generation.update(pending, pending.args, true);
          generation.ready(pending, call);
        }
        emit({ type: "tool-call", call });
      }
      emit({ type: "completed", stopReason: tools.length ? "tool-use" : "end" });
    },
    nativeContent: () => replay,
    fail,
  };
}
