import { createPrologueError } from "../../kernel/core/index.js";
import type { ModelMessage, WireMessage } from "../core/types.js";

/** Lift simple `ModelMessage[]` into `WireMessage[]`, preserving Two-Zone `zone`. */
export function textTranscript(messages: readonly ModelMessage[]): WireMessage[] {
  return messages.map((message) => ({
    kind: "text",
    role: message.role,
    text: message.text,
    ...(message.zone === undefined ? {} : { zone: message.zone }),
  }));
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
      ? [{ type: "text", text: target.content }]
      : [...(target.content as unknown[])];
  blocks.unshift(...attachments.map(buildBlock));
  target.content = blocks;
}
