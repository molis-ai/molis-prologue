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
  /**
   * 要给模型看的资源，以及**以什么身份**看。
   *
   * 身份和血缘对不上就在派出前失败：只被授权看预览时改用原件是越权，
   * 不是「用了个更好的版本」。字节由 Host 在最后边界替进请求体。
   */
  readonly attachments?: readonly ResourceBinding[];
  /**
   * 提示缓存档位。**`required` 不支持就失败**，不自动换模型或降级。
   * 不给就是 `off`。
   */
  readonly promptCache?: import("./cache.js").PromptCacheMode;
}

/** 一份资源以什么身份进这次调用。 */
export interface ResourceBinding {
  readonly ref: ExactRef<"resource">;
  readonly as: "original" | "derived";
}
