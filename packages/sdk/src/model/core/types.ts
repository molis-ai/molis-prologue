import type { ExactRef } from "../../kernel/core/index.js";

export type ModelProtocol = "openai-compatible" | "anthropic-compatible";

export type ModelAuthScheme = "bearer" | "x-api-key";

export type StreamParser = {
  push(chunk: string): void;
  finish(outcome: "completed" | "cancelled"): void;
  fail(error: import("../../kernel/core/index.js").PrologueError): void;
};

export interface ModelMessage {
  readonly role: "system" | "user" | "assistant";
  readonly text: string;
}

export interface ToolCall {
  readonly id: string;
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
}

export interface ToolSpec {
  readonly name: string;
  readonly description: string;
  readonly parameters: Readonly<Record<string, unknown>>;
}

export type WireMessage =
  | Readonly<{ kind: "text"; role: "system" | "user" | "assistant"; text: string }>
  | Readonly<{ kind: "assistant-tools"; text: string; calls: readonly ToolCall[] }>
  | Readonly<{ kind: "tool-result"; callId: string; name: string; text: string }>;

export type ModelEvent =
  | Readonly<{ type: "text-delta"; text: string }>
  | Readonly<{ type: "tool-call"; call: ToolCall }>
  | Readonly<{ type: "tool-result"; callId: string; name: string; text: string }>
  | Readonly<{ type: "completed" }>
  | Readonly<{ type: "failed"; error: import("../../kernel/core/index.js").PrologueError }>
  | Readonly<{ type: "cancelled" }>;

export interface StartRunInput {
  readonly protocol: ModelProtocol;
  readonly endpoint: string;
  readonly model: string;
  readonly credentialRef: ExactRef<"credential">;
  readonly messages: readonly ModelMessage[];
  readonly rootRef?: ExactRef<"authorized-root">;
  readonly timeoutMs?: number;
  /**
   * 拧过的旋钮。**协议不支持哪个就在发出前失败**——见
   * `assertParamsSupported`。没给就是没拧。
   */
  readonly params?: import("./adapter.js").ModelParams;
}
