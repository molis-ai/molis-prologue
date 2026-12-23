import { protocolCapabilitiesOf, type ProtocolAdapter, type ProtocolCapabilities } from "../core/adapter.js";
import type { ImageAdapter } from "../core/image.js";
import type { SpeechAdapter, TranscriptAdapter } from "../core/speech.js";
import { GEMINI_IMAGES } from "./gemini-images.js";
import { OPENAI_IMAGES } from "./openai-images.js";
import { OPENAI_SPEECH, OPENAI_TRANSCRIPTIONS } from "./openai-speech.js";
import {
  anthropicExtraHeaders,
  buildAnthropicCompatibleBody,
  createAnthropicCompatibleParser,
} from "./anthropic-compatible.js";
import { buildOpenAICompatibleBody, createOpenAICompatibleParser } from "./openai-compatible.js";
import { buildResponsesBody } from "./openai-responses.js";
import { createResponsesParser } from "./responses-stream.js";
import { mapBuiltInToolNames } from "./tool-names.js";

const NO_HEADERS: Readonly<Record<string, string>> = Object.freeze({});

const anthropicCompatible: ProtocolAdapter = {
  protocol: "anthropic-compatible",
  authScheme: "x-api-key",
  supports: ["temperature", "maxOutputTokens", "toolChoice", "thinking", "reasoningEffort", "parallelToolCalls", "structuredOutput"],
  // 这条线有 cache_control。
  supportsDeferredTools: true,
  supportsPromptCache: true,
  promptIncludesCache: false,
  supportsNativeContent: true,
  extraHeaders: () => anthropicExtraHeaders(),
  mapToolNames: mapBuiltInToolNames,
  buildBody: (input) => buildAnthropicCompatibleBody(input),
  createParser: (emit) => createAnthropicCompatibleParser(emit, { promptIncludesCache: false }),
};

const openaiCompatible: ProtocolAdapter = {
  protocol: "openai-compatible",
  authScheme: "bearer",
  supports: [
    "temperature",
    "maxOutputTokens",
    "toolChoice",
    "parallelToolCalls",
    "structuredOutput",
    "reasoningReplay",
    "thinkingOff",
    "reasoningEffort",
    "includeUsage",
    "dynamicSystem",
  ],
  supportsNativeContent: true,
  // OpenAI 兼容线由对方自动做前缀缓存，**没有可以由我们打开的字段**。
  // 声明 `false` 而不是 `undefined`：我们确实知道它没有这个开关，
  // 不是探不出来。
  supportsPromptCache: false,
  promptIncludesCache: true,
  extraHeaders: () => NO_HEADERS,
  mapToolNames: mapBuiltInToolNames,
  buildBody: (input) => buildOpenAICompatibleBody(input),
  createParser: (emit, params) => createOpenAICompatibleParser(emit, { promptIncludesCache: true, ...(params?.reasoningReplay !== undefined && { reasoningReplay: params.reasoningReplay }) }),
};

const responses: ProtocolAdapter = {
  protocol: "openai-responses",
  authScheme: "bearer",
  supports: ["temperature", "maxOutputTokens", "toolChoice", "parallelToolCalls", "structuredOutput",
    "reasoningEffort", "reasoningSummary", "compactThresholdTokens", "dynamicSystem"],
  supportsPromptCache: false,
  promptIncludesCache: true,
  supportsNativeContent: true,
  extraHeaders: () => NO_HEADERS,
  mapToolNames: mapBuiltInToolNames,
  buildBody: buildResponsesBody,
  createParser: createResponsesParser,
};

/**
 * 随 SDK 一起发的协议。**装配根从这里取**——加一个协议就是往这个数组里
 * 加一份 adapter，Session 和 Agent 循环一行都不用改。
 */
export const BUILT_IN_ADAPTERS: readonly ProtocolAdapter[] = Object.freeze([
  anthropicCompatible,
  openaiCompatible,
  responses,
]);

const BUILT_IN_PROTOCOL_CAPABILITIES: readonly ProtocolCapabilities[] = Object.freeze(
  BUILT_IN_ADAPTERS.map(protocolCapabilitiesOf),
);

const BUILT_IN_PROTOCOL_NAMES: ReadonlySet<string> = new Set(
  BUILT_IN_PROTOCOL_CAPABILITIES.map((one) => one.protocol),
);

/**
 * List capability summaries for all model protocols built into this SDK build.
 */
export function listBuiltInProtocols(): readonly ProtocolCapabilities[] {
  return BUILT_IN_PROTOCOL_CAPABILITIES;
}

/**
 * Return whether `protocol` is supported by the SDK's built-in protocol adapters.
 */
export function isSupportedProtocol(protocol: string): boolean {
  return BUILT_IN_PROTOCOL_NAMES.has(protocol);
}

/**
 * 随 SDK 一起发的**出图**协议。和上面那张表各自独立：两者只在「按名字
 * 选」这件事上一样，消息形状、解析和计费单位都不同。
 */
export const BUILT_IN_IMAGE_ADAPTERS: readonly ImageAdapter[] = Object.freeze([OPENAI_IMAGES, GEMINI_IMAGES]);

/**
 * 随 SDK 一起发的**说话**协议。
 *
 * 和听写那张分开，因为两样**常常不是同一家**：AssemblyAI 只听写，几家
 * TTS 只说话。合成一张表的话，只干一样的那家得给另一半写两个「调了就
 * 抛」的方法，而那种方法在类型上看起来是有的。
 */
export const BUILT_IN_SPEECH_ADAPTERS: readonly SpeechAdapter[] = Object.freeze([OPENAI_SPEECH]);

/** 随 SDK 一起发的**听写**协议。 */
export const BUILT_IN_TRANSCRIPT_ADAPTERS: readonly TranscriptAdapter[] = Object.freeze([
  OPENAI_TRANSCRIPTIONS,
]);
