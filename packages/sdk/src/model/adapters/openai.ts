import {
  createOpenAIChatCompletionsDialectAdapter,
  type OpenAIChatCompletionsDialectConfig,
  type OpenAIChatStreamState,
} from "./openai-chat-completions-core.js";
import { validateProviderAdapterDescriptor, type ProviderAdapterDescriptor } from "../domain/provider.js";
import type { ProviderAdapter } from "../ports/provider-adapter.js";

export const OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR: Readonly<ProviderAdapterDescriptor> = validateProviderAdapterDescriptor({
  protocolVersion: 1,
  providerId: "openai",
  semanticVersion: "1.0.0",
  implementationFingerprint: "sha256:bfb5653717578fd8fdb104487afe8e7e246d9d341411bff0121d2064ca92cd39",
  capabilities: {
    input: ["text"],
    streaming: true,
    toolCalls: true,
    nativeStructuredOutput: true,
    reasoningMetadata: false,
    options: {
      temperature: { min: 0, max: 2 },
      topP: { min: 0, max: 1 },
      stopSequences: { maxItems: 4, maxUtf8BytesPerItem: 1024 },
      seed: true,
      toolChoice: ["auto", "exact_tool", "none", "required"],
      parallelToolCalls: true,
      reasoningEfforts: ["high", "low", "medium", "minimal", "xhigh"],
    },
  },
});

const OPENAI_CHAT_COMPLETIONS_V1_CONFIG: OpenAIChatCompletionsDialectConfig = Object.freeze({
  schemaVersion: 1,
  dialectId: "openai-chat-completions-v1",
  descriptor: OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR,
  routeKey: "openai.chat-completions.v1",
  messageContentMode: "typed_text_parts",
  maxOutputTokensField: "max_completion_tokens",
  toolDefinitionStrict: true,
  structuredOutputMode: "json_schema_and_json_object",
  reasoningDeltaField: null,
  insufficientSystemResourceFailure: false,
});

export function createOpenAIChatCompletionsAdapter(): ProviderAdapter<OpenAIChatStreamState> {
  return createOpenAIChatCompletionsDialectAdapter(OPENAI_CHAT_COMPLETIONS_V1_CONFIG);
}
