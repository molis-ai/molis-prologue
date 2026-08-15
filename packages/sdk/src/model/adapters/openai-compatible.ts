import type { ProviderAdapterDescriptor } from "../domain/provider.js";
import type { ProviderAdapter } from "../ports/provider-adapter.js";
import {
  createOpenAIChatCompletionsDialectAdapter,
  type OpenAIChatCompletionsDialectConfig,
  type OpenAIChatStreamState,
} from "./openai-chat-completions-core.js";

export const OPENAI_COMPATIBLE_CHAT_COMPLETIONS_V1_DESCRIPTOR: Readonly<ProviderAdapterDescriptor> = Object.freeze({
  protocolVersion: 1 as const,
  providerId: "openai-compatible",
  semanticVersion: "1.0.0",
  implementationFingerprint:
    "sha256:14a45b48c0f0607d4de0fd84c5071e7c5f15fb823b7fa49b31deb7f9b845c48f",
  capabilities: Object.freeze({
    input: Object.freeze(["text"] as const),
    streaming: true as const,
    toolCalls: true,
    nativeStructuredOutput: false,
    reasoningMetadata: true,
    options: Object.freeze({
      temperature: Object.freeze({ min: 0, max: 2 }),
      topP: Object.freeze({ min: 0, max: 1 }),
      stopSequences: Object.freeze({ maxItems: 4, maxUtf8BytesPerItem: 1024 }),
      seed: false,
      toolChoice: Object.freeze(["auto", "exact_tool", "none", "required"] as const),
      parallelToolCalls: false,
      reasoningEfforts: Object.freeze([] as const),
    }),
  }),
});

const OPENAI_COMPATIBLE_CHAT_COMPLETIONS_V1_CONFIG: OpenAIChatCompletionsDialectConfig = Object.freeze({
  schemaVersion: 1 as const,
  dialectId: "openai-compatible-chat-completions-v1",
  descriptor: OPENAI_COMPATIBLE_CHAT_COMPLETIONS_V1_DESCRIPTOR,
  routeKey: "openai-compatible.chat-completions.v1",
  messageContentMode: "concatenated_text",
  maxOutputTokensField: "max_tokens",
  toolDefinitionStrict: false,
  structuredOutputMode: "json_object_only",
  reasoningDeltaField: "reasoning_content",
  insufficientSystemResourceFailure: true,
});

export function createOpenAICompatibleChatCompletionsAdapter(): ProviderAdapter<OpenAIChatStreamState> {
  return createOpenAIChatCompletionsDialectAdapter(OPENAI_COMPATIBLE_CHAT_COMPLETIONS_V1_CONFIG);
}
