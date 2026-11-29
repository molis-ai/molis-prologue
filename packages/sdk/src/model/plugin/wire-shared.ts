import { createPrologueError } from "../../kernel/core/index.js";
import { assertValidMessageZone } from "../core/adapter.js";
import type { ModelMessage, WireMessage } from "../core/types.js";

/** Lift simple `ModelMessage[]` into `WireMessage[]`, validating and preserving Two-Zone `zone`. */
export function textTranscript(messages: readonly ModelMessage[]): WireMessage[] {
  return messages.map((message) => {
    assertValidMessageZone(message.role, message.zone);
    return {
      kind: "text",
      role: message.role,
      text: message.text,
      ...(message.zone === undefined ? {} : { zone: message.zone }),
    };
  });
}

/** Validate Two-Zone `zone` values on every text entry of a wire transcript. */
export function assertValidTranscriptZones(transcript: readonly WireMessage[]): void {
  for (const message of transcript) {
    if (message.kind === "text") assertValidMessageZone(message.role, message.zone);
  }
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
