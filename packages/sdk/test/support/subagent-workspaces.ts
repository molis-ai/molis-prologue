import type { ModelEvent } from "../../src/index.js";

/**
 * Shared by `subagent-workspaces.test.ts` (Memory Host) and the workspace sections of `subagent-node.live.test.ts`
 * (real Node Host): one app identity, one rule set and the same scripted Anthropic frames for both halves.
 */
export const APP = { appId: "prologue.subagent-workspaces", appVersion: "0.1.0" };

/** Parent orchestration and child reads pass; actual writes still ask. */
export const ASK_WRITE_ALLOW_ORCHESTRATION = [
  { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const, name: "dispatch-subagent" } },
  { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const, name: "await-subagents" } },
  { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const, name: "read" } },
  { source: "user" as const, effect: "ask" as const, match: { what: "tool" as const, name: "write" } },
];

export const dispatch = (args: Record<string, unknown>) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c${String(
      args.idempotencyKey,
    )}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

export const says = (text: string) => ({
  frames: [
    `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(
      text,
    )}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

export const writeCall = (path: string, text: string) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"w-${path}","name":"write","input":${JSON.stringify(
      { path, text },
    )}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

export const readCall = (path: string) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"r-${path}","name":"read","input":${JSON.stringify(
      { path },
    )}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

export function userHas(body: string, token: string): boolean {
  try {
    const parsed = JSON.parse(body) as { readonly messages?: unknown };
    if (!Array.isArray(parsed.messages)) {
      return false;
    }
    for (const message of parsed.messages) {
      if (typeof message !== "object" || message === null) {
        continue;
      }
      if ((message as { role?: unknown }).role !== "user") {
        continue;
      }
      const content = (message as { content?: unknown }).content;
      if (typeof content === "string" && content.includes(token)) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export async function terminalOf(run: {
  subscribe: (listener: (event: ModelEvent) => void) => unknown;
}): Promise<{
  readonly events: ModelEvent[];
  readonly toolResults: string[];
}> {
  const events: ModelEvent[] = [];
  const toolResults: string[] = [];
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      events.push(event);
      if (event.type === "tool-result") {
        toolResults.push(event.text);
      }
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  return { events, toolResults };
}
