import type { ProtocolAdapter } from "../core/adapter.js";
import {
  anthropicExtraHeaders,
  buildAnthropicCompatibleBody,
  createAnthropicCompatibleParser,
} from "./anthropic-compatible.js";
import { buildOpenAICompatibleBody, createOpenAICompatibleParser } from "./openai-compatible.js";

const NO_HEADERS: Readonly<Record<string, string>> = Object.freeze({});

/**
 * Anthropic 兼容线。
 *
 * `parallelToolCalls` 不在支持名单里：这个协议没有对应字段，声明支持就等于
 * 收下之后什么也不做。**宁可发出前失败**。
 */
const anthropicCompatible: ProtocolAdapter = {
  protocol: "anthropic-compatible",
  authScheme: "x-api-key",
  supports: ["temperature", "maxOutputTokens", "toolChoice"],
  // 这条线有 cache_control。
  supportsPromptCache: true,
  extraHeaders: () => anthropicExtraHeaders(),
  buildBody: (input) => buildAnthropicCompatibleBody(input),
  createParser: (emit) => createAnthropicCompatibleParser(emit),
};

/**
 * OpenAI 兼容线。
 *
 * `structuredOutput` 在这条线上有对应字段（`response_format` 的
 * `json_schema` 形态），所以声明支持；Anthropic 兼容线上没有对应字段，
 * 不声明——**声明了就等于收下之后什么也不做**，而调用方以为拿到的是
 * 保证。
 */
const openaiCompatible: ProtocolAdapter = {
  protocol: "openai-compatible",
  authScheme: "bearer",
  supports: ["temperature", "maxOutputTokens", "toolChoice", "parallelToolCalls", "structuredOutput"],
  // OpenAI 兼容线由对方自动做前缀缓存，**没有可以由我们打开的字段**。
  // 声明 `false` 而不是 `undefined`：我们确实知道它没有这个开关，
  // 不是探不出来。
  supportsPromptCache: false,
  extraHeaders: () => NO_HEADERS,
  buildBody: (input) => buildOpenAICompatibleBody(input),
  createParser: (emit) => createOpenAICompatibleParser(emit),
};

/**
 * 随 SDK 一起发的协议。**装配根从这里取**——加一个协议就是往这个数组里
 * 加一份 adapter，Session 和 Agent 循环一行都不用改。
 */
export const BUILT_IN_ADAPTERS: readonly ProtocolAdapter[] = Object.freeze([
  anthropicCompatible,
  openaiCompatible,
]);
