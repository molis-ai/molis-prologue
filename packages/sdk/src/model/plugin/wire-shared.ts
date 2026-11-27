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
