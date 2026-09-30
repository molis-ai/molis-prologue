import type { NativeContentBlock, StopReason, ToolCall } from "../core/types.js";

/**
 * 按 content_block start/delta/stop 收集 Anthropic 原生块。
 *
 * 公开事件仍走 text-delta / reasoning-delta / tool-call；这里只负责
 * 同一 Run 续接要的闭合序列。未知块、缺签名、坏 JSON 一律得不到
 * 可重放的完整响应。
 */
export type AnthropicContentCollector = {
  observe(parsed: unknown): "tool" | "signature" | "other";
  /** 坏 JSON、未知帧：公开事件仍可走，原生续接不能当完整。 */
  noteInvalid(): void;
  /** 按出现顺序的 tool_use 块。`stopped` 为真的那一块已经收完整——可以在流还没结束时就发出去。 */
  tools(): readonly { readonly id: string; readonly name: string; json: string; readonly stopped: boolean }[];
  complete(input: {
    readonly outcome: "completed" | "cancelled";
    readonly stopReason: StopReason | undefined;
    readonly flushed: readonly ToolCall[];
  }): void;
  fail(): void;
  nativeContent(): readonly NativeContentBlock[] | undefined;
};

type OpenBlock =
  | { kind: "thinking"; thinking: string; signature: string; stopped: boolean }
  | { kind: "redacted_thinking"; data: string; stopped: boolean }
  | { kind: "text"; text: string; stopped: boolean }
  | { kind: "tool_use"; id: string; name: string; json: string; stopped: boolean }
  | { kind: "invalid"; stopped: boolean };

export function createAnthropicContentCollector(): AnthropicContentCollector {
  const blocks = new Map<number, OpenBlock>();
  const order: number[] = [];
  const tools: Array<{ id: string; name: string; json: string; stopped: boolean }> = [];
  let broken = false;
  let closed = false;
  let sawMessageStop = false;
  let sealed: readonly NativeContentBlock[] | undefined;

  function explicitIndex(parsed: unknown): number | undefined {
    const raw = (parsed as { index?: unknown }).index;
    if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0) {
      return raw;
    }
    return undefined;
  }

  function openOf(index: number | undefined, kind: OpenBlock["kind"]): OpenBlock | undefined {
    if (index === undefined) {
      return undefined;
    }
    const held = blocks.get(index);
    if (held === undefined || held.kind !== kind || held.stopped) {
      return undefined;
    }
    return held;
  }

  function observe(parsed: unknown): "tool" | "signature" | "other" {
    if (closed) {
      return "other";
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      broken = true;
      return "other";
    }
    const type = (parsed as { type?: unknown }).type;
    if (type === "message_stop") {
      sawMessageStop = true;
      return "other";
    }
    if (type === "content_block_start") {
      if (sawMessageStop) {
        broken = true;
      }
      const started = startBlock((parsed as { content_block?: unknown }).content_block);
      const index = explicitIndex(parsed);
      if (index === undefined || blocks.has(index)) {
        broken = true;
        if (started.kind === "tool_use") {
          tools.push(started);
        }
        return started.kind === "tool_use" ? "tool" : "other";
      }
      blocks.set(index, started);
      order.push(index);
      if (started.kind === "invalid") {
        broken = true;
        return "other";
      }
      if (started.kind === "tool_use") {
        tools.push(started);
        return "tool";
      }
      return "other";
    }
    if (type === "content_block_delta") {
      const delta = (parsed as { delta?: unknown }).delta;
      if (typeof delta !== "object" || delta === null) {
        broken = true;
        return "other";
      }
      const index = explicitIndex(parsed);
      const kind = (delta as { type?: unknown }).type;
      if (kind === "thinking_delta") {
        const thinking = (delta as { thinking?: unknown }).thinking;
        const held = openOf(index, "thinking");
        if (typeof thinking === "string" && held?.kind === "thinking") {
          held.thinking += thinking;
        } else {
          broken = true;
        }
        return "other";
      }
      if (kind === "signature_delta") {
        const signature = (delta as { signature?: unknown }).signature;
        const held = openOf(index, "thinking");
        if (typeof signature === "string" && held?.kind === "thinking") {
          held.signature += signature;
        } else {
          // 缺块、错 index、已闭合：丢掉这一片，不能补到别的块上。
          broken = true;
        }
        return "signature";
      }
      if (kind === "text_delta") {
        const text = (delta as { text?: unknown }).text;
        const held = openOf(index, "text");
        if (typeof text === "string" && held?.kind === "text") {
          held.text += text;
        } else {
          broken = true;
        }
        return "other";
      }
      if (kind === "input_json_delta") {
        const partial = (delta as { partial_json?: unknown }).partial_json;
        const held = openOf(index, "tool_use");
        const tool =
          held?.kind === "tool_use" ? held : tools.length > 0 ? tools[tools.length - 1] : undefined;
        if (held === undefined || held.kind !== "tool_use") {
          broken = true;
        }
        if (typeof partial === "string" && tool !== undefined) {
          if (tool.json === "{}") {
            tool.json = partial;
          } else {
            tool.json += partial;
          }
        }
        return "tool";
      }
      if (kind !== undefined) {
        broken = true;
      }
      return "other";
    }
    if (type === "content_block_stop") {
      const index = explicitIndex(parsed);
      const held = index === undefined ? undefined : blocks.get(index);
      if (index === undefined || held === undefined || held.stopped) {
        broken = true;
        return "other";
      }
      held.stopped = true;
      return "other";
    }
    return "other";
  }

  function complete(input: {
    readonly outcome: "completed" | "cancelled";
    readonly stopReason: StopReason | undefined;
    readonly flushed: readonly ToolCall[];
  }): void {
    if (closed) {
      return;
    }
    closed = true;
    if (input.outcome !== "completed") {
      return;
    }
    if (
      input.stopReason === "max-tokens" ||
      input.stopReason === "refusal" ||
      input.stopReason === "content-filter"
    ) {
      return;
    }
    if (broken || !sawMessageStop || order.length < 1) {
      return;
    }
    const blocksOut: NativeContentBlock[] = [];
    for (const index of order) {
      const held = blocks.get(index);
      if (held === undefined || !held.stopped) {
        return;
      }
      const materialized = materialize(held);
      if (materialized === undefined) {
        return;
      }
      blocksOut.push(materialized);
    }
    if (!toolUseMatches(blocksOut, input.flushed)) {
      return;
    }
    sealed = blocksOut;
  }

  function fail(): void {
    closed = true;
    sealed = undefined;
  }

  return {
    observe,
    noteInvalid: () => {
      broken = true;
    },
    tools: () => tools,
    complete,
    fail,
    nativeContent: () => sealed,
  };
}

export function nativeBlockToAnthropic(block: NativeContentBlock): Record<string, unknown> {
  switch (block.type) {
    case "thinking":
      return { type: "thinking", thinking: block.thinking, signature: block.signature };
    case "redacted_thinking":
      return { type: "redacted_thinking", data: block.data };
    case "text":
      return { type: "text", text: block.text };
    case "tool_use":
      return { type: "tool_use", id: block.id, name: block.name, input: block.input };
  }
}

function startBlock(raw: unknown): OpenBlock {
  if (typeof raw !== "object" || raw === null) {
    return { kind: "invalid", stopped: false };
  }
  const type = (raw as { type?: unknown }).type;
  if (type === "thinking") {
    return {
      kind: "thinking",
      thinking: typeof (raw as { thinking?: unknown }).thinking === "string"
        ? ((raw as { thinking: string }).thinking)
        : "",
      signature: typeof (raw as { signature?: unknown }).signature === "string"
        ? ((raw as { signature: string }).signature)
        : "",
      stopped: false,
    };
  }
  if (type === "redacted_thinking") {
    return {
      kind: "redacted_thinking",
      data: typeof (raw as { data?: unknown }).data === "string" ? (raw as { data: string }).data : "",
      stopped: false,
    };
  }
  if (type === "text") {
    return {
      kind: "text",
      text: typeof (raw as { text?: unknown }).text === "string" ? (raw as { text: string }).text : "",
      stopped: false,
    };
  }
  if (type === "tool_use") {
    const id = (raw as { id?: unknown }).id;
    const name = (raw as { name?: unknown }).name;
    const input = (raw as { input?: unknown }).input;
    return {
      kind: "tool_use",
      id: typeof id === "string" ? id : "",
      name: typeof name === "string" ? name : "",
      json: input !== undefined ? JSON.stringify(input) : "",
      stopped: false,
    };
  }
  return { kind: "invalid", stopped: false };
}

function materialize(held: OpenBlock | undefined): NativeContentBlock | undefined {
  if (held === undefined || held.kind === "invalid") {
    return undefined;
  }
  if (held.kind === "thinking") {
    if (held.thinking.length < 1 || held.signature.length < 1) {
      return undefined;
    }
    return { type: "thinking", thinking: held.thinking, signature: held.signature };
  }
  if (held.kind === "redacted_thinking") {
    if (held.data.length < 1) {
      return undefined;
    }
    return { type: "redacted_thinking", data: held.data };
  }
  if (held.kind === "text") {
    return { type: "text", text: held.text };
  }
  const input = parseObjectJson(held.json);
  if (input === undefined || held.id.length < 1 || held.name.length < 1) {
    return undefined;
  }
  return { type: "tool_use", id: held.id, name: held.name, input };
}

function parseObjectJson(raw: string): Record<string, unknown> | undefined {
  const trimmed = raw.trim();
  if (trimmed.length < 1) {
    return {};
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function toolUseMatches(
  blocks: readonly NativeContentBlock[],
  flushed: readonly ToolCall[],
): boolean {
  const tools = blocks.filter(
    (block): block is Extract<NativeContentBlock, { type: "tool_use" }> => block.type === "tool_use",
  );
  if (tools.length !== flushed.length) {
    return false;
  }
  return tools.every((block, index) => {
    const call = flushed[index];
    return (
      call !== undefined &&
      block.id === call.id &&
      block.name === call.name &&
      jsonEqual(block.input, call.input)
    );
  });
}

function jsonEqual(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true;
  }
  if (left === null || right === null || typeof left !== typeof right) {
    return left === right;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    return left.every((item, index) => jsonEqual(item, right[index]));
  }
  if (typeof left !== "object" || typeof right !== "object") {
    return false;
  }
  const leftKeys = Object.keys(left as Record<string, unknown>).sort();
  const rightKeys = Object.keys(right as Record<string, unknown>).sort();
  if (leftKeys.length !== rightKeys.length) {
    return false;
  }
  return leftKeys.every(
    (key, index) =>
      key === rightKeys[index] &&
      jsonEqual((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]),
  );
}
