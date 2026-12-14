import { redactPublicText } from "../../kernel/core/index.js";
import { isModelEvent } from "./event-validation.js";
import { UNKNOWN_FRAME_LIMIT, type ModelEvent, type ToolCall } from "./types.js";

type Generation = Extract<ModelEvent, { type: "tool-generation" }>;
type Identity = { readonly name: string; readonly id: string };
interface Draft {
  readonly index: number;
  readonly tool: Identity;
  bytes: number;
  highSurrogate: string;
  next: number;
}

const utf8 = new TextEncoder();

// Only a leaf or an executable name can be previewed. Never expose command arguments,
// directory names, incomplete escapes or other JSON fields.
function targetOf(input: ToolCall["input"]): string | undefined {
  const path = input.path ?? input.file_path;
  const command = input.command;
  // Do not try to interpret shell syntax, assignments or quoted paths.
  const program = Array.isArray(command) ? command[0]
    : typeof command === "string" ? /^([\p{L}\p{N}_.+/-]+)(?: |$)/u.exec(command)?.[1] : undefined;
  const value = input.executable ?? (typeof path === "string" ? path : program);
  if (typeof value !== "string") return undefined;
  return safeLeaf(value);
}

function safeLeaf(value: string): string | undefined {
  const leaf = value.split(/[\\/]/u).at(-1);
  if (!leaf || !/^[\p{L}\p{N}_][\p{L}\p{N}_.+-]*$/u.test(leaf) || leaf.length > UNKNOWN_FRAME_LIMIT || redactPublicText(leaf) !== leaf) return undefined;
  return leaf;
}

/** Per-parser counters. Count each new fragment only once and publish at most logarithmically. */
export function createToolGeneration(emit: (event: ModelEvent) => void) {
  const active = new Map<Identity, Draft>();
  let nextIndex = 0;
  function publish(draft: Draft, phase: Generation["phase"], call?: ToolCall): void {
    const id = call?.id ?? draft.tool.id;
    const target = call && targetOf(call.input);
    emit({ type: "tool-generation", phase, index: draft.index, bytes: draft.bytes,
      name: draft.tool.name,
      ...(id && { callId: id }), ...(target && { target }) });
  }
  function update(tool: Identity, piece: string, complete = false): void {
    if (!tool.name) return;
    let draft = active.get(tool);
    const start = draft === undefined;
    if (!draft) {
      draft = { tool, index: nextIndex++, bytes: 0, highSurrogate: "", next: 1 };
      active.set(tool, draft);
    }
    // The adapter has already matched any final snapshot against the streamed JSON.
    if (complete && (draft.bytes || draft.highSurrogate)) return;
    if (piece) {
      const next = draft.highSurrogate + piece;
      const last = next.charCodeAt(next.length - 1);
      draft.highSurrogate = last >= 0xd800 && last <= 0xdbff ? next.slice(-1) : "";
      draft.bytes += utf8.encode(draft.highSurrogate ? next.slice(0, -1) : next).length;
    }
    if (start || draft.bytes >= draft.next) {
      publish(draft, start ? "started" : "receiving");
      draft.next = Math.max(1, draft.bytes * 2);
    }
  }
  function ready(tool: Identity, call: ToolCall): void {
    const draft = active.get(tool);
    if (!draft) return;
    active.delete(tool);
    publish(draft, "ready", call);
  }
  function discard(): void {
    for (const draft of active.values()) publish(draft, "discarded");
    active.clear();
  }
  return { update, ready, discard };
}

/** The public adapter boundary also covers third-party parsers. Progress never grants authority. */
export function withToolPreviews(emit: (event: ModelEvent) => void): (event: ModelEvent) => void {
  let active: Map<number, Generation> | undefined;
  let closed = false;
  const bounded = (text: string) => redactPublicText(text).slice(0, UNKNOWN_FRAME_LIMIT).toWellFormed();
  return event => {
    // Commands are observed by the Host. A protocol adapter cannot certify their dispatch or outcome.
    if (closed || event.type === "command-progress" || event.type === "command-receipt") return;
    if (event.type === "tool-generation") {
      if (!isModelEvent(event)) return;
      const { phase, index, bytes } = event;
      const prior = active?.get(index);
      if (prior && bytes < prior.bytes) return;
      const target = event.target && safeLeaf(event.target);
      const safe: Generation = { type: "tool-generation", phase, index, bytes, name: bounded(event.name),
        ...(event.callId && { callId: bounded(event.callId) }), ...(target && { target }) };
      if (phase === "started" || phase === "receiving") (active ??= new Map()).set(index, safe);
      else active?.delete(index);
      emit(safe);
      return;
    }
    if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
      closed = true;
      if (active) for (const preview of active.values()) emit({ ...preview, phase: "discarded" });
      active?.clear();
    }
    emit(event);
  };
}
