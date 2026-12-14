import { classifyProviderRejection } from "../../host/core/index.js";
import { createPrologueError, type PrologueError } from "../../kernel/core/index.js";
import { systemZoneOf } from "../core/adapter.js";
import type { ModelMessage, WireMessage } from "../core/types.js";

/** Transport chunk boundaries have no meaning in SSE. Search only the new
 * chunk for separators. Clear the old tail before invoking parser callbacks. */
export function createSseLines(
  consume: (line: string) => void, closed: () => boolean, fail: (error: PrologueError) => void,
) {
  let tail = "";
  function take() {
    const line = tail;
    tail = "";
    if (line && !closed()) consume(line);
  }
  return {
    push(chunk: string) {
      let start = 0;
      while (start < chunk.length && !closed()) {
        const end = chunk.indexOf("\n", start);
        try {
          tail += chunk.slice(start, end < 0 ? undefined : end);
        } catch (error) {
          if (!(error instanceof RangeError)) throw error;
          tail = "";
          return fail(createPrologueError("MODEL_RESPONSE_INVALID", "The runtime could not hold the next SSE line."));
        }
        if (end < 0) return;
        take();
        start = end + 1;
      }
    },
    finish: take,
    discard() { tail = ""; },
  };
}

/** Lift simple `ModelMessage[]` into `WireMessage[]`, keeping a system message's Two-Zone `zone` and ignoring it elsewhere. */
export function textTranscript(messages: readonly ModelMessage[]): WireMessage[] {
  return messages.map((message) => {
    const zone = systemZoneOf(message.role, message.zone);
    return {
      kind: "text",
      role: message.role,
      text: message.text,
      ...(zone === undefined ? {} : { zone }),
    };
  });
}

/**
 * Anchor `start.attachments` onto the designated user message (never onto trailing data,
 * `tool_result`, or mid-run steers) in binding order.
 */
export function attachWireImages<T extends { content: unknown }>(
  messages: T[],
  attachIndex: number | undefined,
  attachments: readonly { readonly placeholder: string; readonly mediaType: string }[] | undefined,
  buildBlock: (attachment: { readonly placeholder: string; readonly mediaType: string }) => unknown,
): void {
  if (attachments === undefined || attachments.length === 0) return;
  const target = attachIndex === undefined ? undefined : messages[attachIndex];
  if (target === undefined) {
    throw createPrologueError(
      "MODEL_REQUEST_INVALID",
      "An attachment needs a user message to hang on; nothing was sent.",
    );
  }
  const blocks =
    typeof target.content === "string"
      ? target.content.length > 0
        ? [{ type: "text", text: target.content }]
        : []
      : [...(target.content as unknown[])];
  blocks.unshift(...attachments.map(buildBlock));
  target.content = blocks;
}

/** Keywords that hold sub-schemas by name: the names are data and stay; only the schemas under them are cleaned. */
const SCHEMA_MAPS = new Set(["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"]);
/** Keywords strict providers reject outright. The catalog keeps them; only what goes on the wire loses them. */
const PROVIDER_REJECTED = new Set(["$dynamicRef", "$dynamicAnchor"]);

/**
 * A tool's parameter schema as it goes to a provider: `x-*` extensions and dynamic references dropped at every level,
 * everything else as declared. Past the stack guard the rest is passed as it is.
 */
export function providerToolSchema(schema: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const clean = (value: unknown, depth: number): unknown => {
    if (Array.isArray(value)) return depth > 64 ? value : value.map((one) => clean(one, depth + 1));
    if (typeof value !== "object" || value === null || depth > 64) return value;
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      if (key.startsWith("x-") || PROVIDER_REJECTED.has(key)) continue;
      out[key] = SCHEMA_MAPS.has(key) && typeof child === "object" && child !== null && !Array.isArray(child)
        ? Object.fromEntries(Object.entries(child).map(([name, one]) => [name, clean(one, depth + 1)]))
        : clean(child, depth + 1);
    }
    return out;
  };
  return clean(schema, 0) as Readonly<Record<string, unknown>>;
}

/**
 * 流里的错误帧（两条协议线同一套）：只交闭集 `providerReason`，帧原文不进消息。对方报的错误类型是「忙 / 限流」
 * （`overloaded_error`、`rate_limit_error` 一类）时标 `retryable: true`——这次请求可以由人再发一次（可能重复计费），
 * 自动重试仍归重试策略，不在这里发生。
 */
export function streamErrorFrame(parsed: unknown, frame: string): PrologueError {
  const providerReason = classifyProviderRejection(frame);
  const error = typeof parsed === "object" && parsed !== null ? (parsed as { error?: unknown }).error : undefined;
  const said = typeof error === "object" && error !== null
    ? [(error as { type?: unknown }).type, (error as { code?: unknown }).code].filter((one): one is string => typeof one === "string")
    : [];
  const transient = said.some((one) => /overload|rate_limit/i.test(one));
  return createPrologueError(
    "MODEL_HTTP_ERROR",
    `The model provider rejected the request${providerReason === undefined ? "" : ` (${providerReason})`}.`,
    {
      ...(providerReason === undefined ? {} : { providerReason }),
      ...(transient ? { retryable: true } : {}),
    },
  );
}

/**
 * 流式工具调用 ID 分配器：保留尚未发出的 Provider 真实 ID；缺失或与已发 ID 冲突时，
 * 使用不易与常见 Provider 碰撞的前缀并跳过已见与已发集合。
 */
export function createToolCallIdAllocator(): {
  noteSeen(id: string): void;
  resolve(rawId: string, ordinal: number): string;
} {
  const seen = new Set<string>();
  const emitted = new Set<string>();
  let seq = 0;
  return {
    noteSeen(id: string): void {
      if (id.length > 0) seen.add(id);
    },
    resolve(rawId: string, ordinal: number): string {
      if (rawId.length > 0 && !emitted.has(rawId)) {
        seen.add(rawId);
        emitted.add(rawId);
        return rawId;
      }
      let candidate = `prologue_synth_${ordinal}`;
      while (seen.has(candidate) || emitted.has(candidate)) {
        seq += 1;
        candidate = `prologue_synth_${ordinal}_${seq}`;
      }
      seen.add(candidate);
      emitted.add(candidate);
      return candidate;
    },
  };
}
