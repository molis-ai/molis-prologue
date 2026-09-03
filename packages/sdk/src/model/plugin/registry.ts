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
  extraHeaders: () => anthropicExtraHeaders(),
  buildBody: (input) => buildAnthropicCompatibleBody(input),
  createParser: (emit) => createAnthropicCompatibleParser(emit),
};

/** OpenAI 兼容线。四个旋钮都有对应字段。 */
const openaiCompatible: ProtocolAdapter = {
  protocol: "openai-compatible",
  authScheme: "bearer",
  supports: ["temperature", "maxOutputTokens", "toolChoice", "parallelToolCalls"],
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
