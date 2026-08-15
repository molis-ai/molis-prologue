import { sha256Digest } from "../../kernel/sha256.js";
import type {
  CanonicalModelEvent,
  CanonicalModelRequest,
  CanonicalModelResult,
  ProviderCancellationReason,
  ProviderFailure,
  ProviderWireFrame,
  ProviderWireRequest,
} from "../domain/canonical-model.js";
import {
  validateCanonicalModelRequest,
  validateProviderFailure,
  validateProviderWireFrame,
  validateProviderWireRequest,
} from "../domain/canonical-model.js";
import type {
  ProviderAdapterDescriptor,
  ProviderDigest,
} from "../domain/provider.js";
import {
  canonicalProviderAdapterDescriptorBytes,
  createProviderProtocolError,
  providerAdapterDescriptorDigest,
  providerAdapterRef,
  validateProviderAdapterDescriptor,
  validateProviderAdapterRef,
} from "../domain/provider.js";
import type {
  PreparedProviderCall,
  ProviderAdapter,
  ProviderStreamState,
  ProviderTransition,
} from "../ports/provider-adapter.js";

export interface OpenAIChatCompletionsDialectConfig {
  readonly schemaVersion: 1;
  readonly dialectId: "openai-chat-completions-v1" | "openai-compatible-chat-completions-v1";
  readonly descriptor: Readonly<ProviderAdapterDescriptor>;
  readonly routeKey: string;
  readonly messageContentMode: "typed_text_parts" | "concatenated_text";
  readonly maxOutputTokensField: "max_completion_tokens" | "max_tokens";
  readonly toolDefinitionStrict: boolean;
  readonly structuredOutputMode: "json_schema_and_json_object" | "json_object_only";
  readonly reasoningDeltaField: "reasoning_content" | null;
  readonly insufficientSystemResourceFailure: boolean;
}

export interface OpenAIChatToolAccumulator {
  readonly index: number;
  readonly callId: string;
  readonly name: string;
  readonly argumentsText: string;
}

export interface OpenAIChatStreamState extends ProviderStreamState {
  readonly configDigest: ProviderDigest;
  readonly requestBodyDigest: ProviderDigest;
  readonly structuredOutputSchemaFingerprint: ProviderDigest | null;
  readonly providerModelName: string;
  readonly responseId: string | null;
  readonly newline: "lf" | "crlf" | null;
  readonly pendingBytes: Uint8Array;
  readonly finishReason: "stop" | "length" | "tool_calls" | null;
  readonly usage: Readonly<{
    readonly inputTokens: number | null;
    readonly outputTokens: number | null;
    readonly provenance: "reported" | "unknown";
  }> | null;
  readonly usageSeen: boolean;
  readonly usageEmitted: boolean;
  readonly doneSeen: boolean;
  readonly startedSeen: boolean;
  readonly toolCalls: readonly OpenAIChatToolAccumulator[];
  readonly terminalFailure: ProviderFailure | null;
  readonly terminalReason: ProviderCancellationReason | null;
}

interface JsonObject {
  readonly [key: string]: JsonValue;
}

type JsonValue = null | boolean | number | string | readonly JsonValue[] | JsonObject;

type InternalConfig = Readonly<{
  readonly publicConfig: OpenAIChatCompletionsDialectConfig;
  readonly descriptor: Readonly<ProviderAdapterDescriptor>;
  readonly descriptorDigest: ProviderDigest;
  readonly adapterRef: ReturnType<typeof providerAdapterRef>;
  readonly configDigest: ProviderDigest;
}>;

type StateData = Omit<OpenAIChatStreamState, "stateDigest">;

type ParsedSsePayload = Readonly<{
  readonly kind: "done" | "json";
  readonly value?: Readonly<Record<string, unknown>>;
}>;

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const MAX_BODY_BYTES = 1_048_576;
const MAX_PENDING_BYTES = 262_144;
const MAX_TOOL_ARGUMENT_BYTES = 262_144;
const MAX_SSE_RECORD_BYTES = 262_144;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const SAFE_ASCII_PATTERN = /^[\x21-\x7e]+$/;
const PROVIDER_MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const TOOL_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const CONFIG_KEYS = [
  "schemaVersion",
  "dialectId",
  "descriptor",
  "routeKey",
  "messageContentMode",
  "maxOutputTokensField",
  "toolDefinitionStrict",
  "structuredOutputMode",
  "reasoningDeltaField",
  "insufficientSystemResourceFailure",
] as const;
const STATE_KEYS = [
  "adapterRef",
  "callId",
  "phase",
  "nextWireSequence",
  "bufferedBytes",
  "terminalEventEmitted",
  "configDigest",
  "requestBodyDigest",
  "structuredOutputSchemaFingerprint",
  "providerModelName",
  "responseId",
  "newline",
  "pendingBytes",
  "finishReason",
  "usage",
  "usageSeen",
  "usageEmitted",
  "doneSeen",
  "startedSeen",
  "toolCalls",
  "terminalFailure",
  "terminalReason",
  "stateDigest",
] as const;
const TOOL_ACCUMULATOR_KEYS = ["index", "callId", "name", "argumentsText"] as const;
const USAGE_KEYS = ["inputTokens", "outputTokens", "provenance"] as const;
const FAILURE_KEYS = ["code", "retryEligible", "dispatchKnown", "status", "retryAfterMs", "causeRef"] as const;

const OPENAI_DESCRIPTOR_CANONICAL_JSON = "{\"protocolVersion\":1,\"providerId\":\"openai\",\"semanticVersion\":\"1.0.0\",\"implementationFingerprint\":\"sha256:bfb5653717578fd8fdb104487afe8e7e246d9d341411bff0121d2064ca92cd39\",\"capabilities\":{\"input\":[\"text\"],\"streaming\":true,\"toolCalls\":true,\"nativeStructuredOutput\":true,\"reasoningMetadata\":false,\"options\":{\"temperature\":{\"min\":0,\"max\":2},\"topP\":{\"min\":0,\"max\":1},\"stopSequences\":{\"maxItems\":4,\"maxUtf8BytesPerItem\":1024},\"seed\":true,\"toolChoice\":[\"auto\",\"exact_tool\",\"none\",\"required\"],\"parallelToolCalls\":true,\"reasoningEfforts\":[\"high\",\"low\",\"medium\",\"minimal\",\"xhigh\"]}}}";
const COMPATIBLE_DESCRIPTOR_CANONICAL_JSON = "{\"protocolVersion\":1,\"providerId\":\"openai-compatible\",\"semanticVersion\":\"1.0.0\",\"implementationFingerprint\":\"sha256:14a45b48c0f0607d4de0fd84c5071e7c5f15fb823b7fa49b31deb7f9b845c48f\",\"capabilities\":{\"input\":[\"text\"],\"streaming\":true,\"toolCalls\":true,\"nativeStructuredOutput\":false,\"reasoningMetadata\":true,\"options\":{\"temperature\":{\"min\":0,\"max\":2},\"topP\":{\"min\":0,\"max\":1},\"stopSequences\":{\"maxItems\":4,\"maxUtf8BytesPerItem\":1024},\"seed\":false,\"toolChoice\":[\"auto\",\"exact_tool\",\"none\",\"required\"],\"parallelToolCalls\":false,\"reasoningEfforts\":[]}}}";

function invalid(): never {
  throw createProviderProtocolError("PROVIDER_INVALID");
}

function capabilityInvalid(): never {
  throw createProviderProtocolError("PROVIDER_CAPABILITY_INVALID");
}

function isClosedNumber(value: unknown): value is number {
  return typeof value === "number"
    && Number.isFinite(value)
    && !Object.is(value, -0)
    && (!Number.isInteger(value) || Number.isSafeInteger(value));
}

function isSafeInteger(value: unknown): value is number {
  return isClosedNumber(value) && Number.isInteger(value);
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);
    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) return true;
      index += 1;
    } else if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function isValidString(value: unknown, minimum: number, maximum: number, pattern?: RegExp): value is string {
  return typeof value === "string"
    && !hasUnpairedSurrogate(value)
    && TEXT_ENCODER.encode(value).byteLength >= minimum
    && TEXT_ENCODER.encode(value).byteLength <= maximum
    && (pattern === undefined || pattern.test(value));
}

function isDigest(value: unknown): value is ProviderDigest {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function readClosedObject(input: unknown): Map<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    const result = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string") return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined
        || descriptor.enumerable !== true
        || !("value" in descriptor)
        || descriptor.get !== undefined
        || descriptor.set !== undefined
        || descriptor.value === undefined
      ) {
        return undefined;
      }
      result.set(key, descriptor.value);
    }
    return result;
  } catch {
    return undefined;
  }
}

function readExactObject(
  input: unknown,
  allowed: readonly string[],
  required: readonly string[],
  reject: () => never,
): Map<string, unknown> {
  const values = readClosedObject(input);
  if (values === undefined) return reject();
  for (const key of values.keys()) if (!allowed.includes(key)) return reject();
  for (const key of required) if (!values.has(key)) return reject();
  return values;
}

function readDenseArray(input: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Array.prototype) return undefined;
    const length = input.length;
    if (!Number.isSafeInteger(length) || length < 0 || Reflect.ownKeys(input).length !== length + 1) return undefined;
    const result: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (
        descriptor === undefined
        || descriptor.enumerable !== true
        || !("value" in descriptor)
        || descriptor.get !== undefined
        || descriptor.set !== undefined
        || descriptor.value === undefined
      ) {
        return undefined;
      }
      result.push(descriptor.value);
    }
    return result;
  } catch {
    return undefined;
  }
}

function copyBytes(input: unknown, maximum: number): Uint8Array | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Uint8Array.prototype) return undefined;
    const bytes = input as Uint8Array;
    if (bytes.byteLength > maximum) return undefined;
    return new Uint8Array(bytes);
  } catch {
    return undefined;
  }
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) if (left[index] !== right[index]) return false;
  return true;
}

function prefixedDigest(prefix: string, payload: Uint8Array): ProviderDigest {
  const prefixBytes = TEXT_ENCODER.encode(prefix);
  const joined = new Uint8Array(prefixBytes.byteLength + payload.byteLength);
  joined.set(prefixBytes, 0);
  joined.set(payload, prefixBytes.byteLength);
  return sha256Digest(joined);
}

function canonicalJson(value: JsonValue, depth = 0): string {
  if (depth > 128) return capabilityInvalid();
  if (value === null || typeof value === "boolean") return value === null ? "null" : value ? "true" : "false";
  if (typeof value === "number") {
    if (!isClosedNumber(value)) return capabilityInvalid();
    return JSON.stringify(value);
  }
  if (typeof value === "string") {
    if (!isValidString(value, 0, 8_388_608)) return capabilityInvalid();
    return JSON.stringify(value);
  }
  const array = readDenseArray(value);
  if (array !== undefined) return `[${array.map((entry) => canonicalJson(entry as JsonValue, depth + 1)).join(",")}]`;
  const object = readClosedObject(value);
  if (object === undefined) return capabilityInvalid();
  const entries = [...object.entries()].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry as JsonValue, depth + 1)}`).join(",")}}`;
}

function configCanonicalJson(config: OpenAIChatCompletionsDialectConfig, descriptorCanonicalJson: string): string {
  return `{"schemaVersion":1,"dialectId":${JSON.stringify(config.dialectId)},"descriptor":${descriptorCanonicalJson},"routeKey":${JSON.stringify(config.routeKey)},"messageContentMode":${JSON.stringify(config.messageContentMode)},"maxOutputTokensField":${JSON.stringify(config.maxOutputTokensField)},"toolDefinitionStrict":${config.toolDefinitionStrict ? "true" : "false"},"structuredOutputMode":${JSON.stringify(config.structuredOutputMode)},"reasoningDeltaField":${config.reasoningDeltaField === null ? "null" : JSON.stringify(config.reasoningDeltaField)},"insufficientSystemResourceFailure":${config.insufficientSystemResourceFailure ? "true" : "false"}}`;
}

function parseConfig(input: unknown): InternalConfig {
  const values = readExactObject(input, CONFIG_KEYS, CONFIG_KEYS, invalid);
  const schemaVersion = values.get("schemaVersion");
  const dialectId = values.get("dialectId");
  const routeKey = values.get("routeKey");
  const messageContentMode = values.get("messageContentMode");
  const maxOutputTokensField = values.get("maxOutputTokensField");
  const toolDefinitionStrict = values.get("toolDefinitionStrict");
  const structuredOutputMode = values.get("structuredOutputMode");
  const reasoningDeltaField = values.get("reasoningDeltaField");
  const insufficientSystemResourceFailure = values.get("insufficientSystemResourceFailure");
  if (
    schemaVersion !== 1
    || (dialectId !== "openai-chat-completions-v1" && dialectId !== "openai-compatible-chat-completions-v1")
    || !isValidString(routeKey, 1, 128, /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/)
    || (messageContentMode !== "typed_text_parts" && messageContentMode !== "concatenated_text")
    || (maxOutputTokensField !== "max_completion_tokens" && maxOutputTokensField !== "max_tokens")
    || typeof toolDefinitionStrict !== "boolean"
    || (structuredOutputMode !== "json_schema_and_json_object" && structuredOutputMode !== "json_object_only")
    || (reasoningDeltaField !== null && reasoningDeltaField !== "reasoning_content")
    || typeof insufficientSystemResourceFailure !== "boolean"
  ) {
    return invalid();
  }
  const descriptor = validateProviderAdapterDescriptor(values.get("descriptor"));
  const descriptorCanonicalJson = TEXT_DECODER.decode(canonicalProviderAdapterDescriptorBytes(descriptor));
  const openaiTuple = dialectId === "openai-chat-completions-v1"
    && descriptorCanonicalJson === OPENAI_DESCRIPTOR_CANONICAL_JSON
    && routeKey === "openai.chat-completions.v1"
    && messageContentMode === "typed_text_parts"
    && maxOutputTokensField === "max_completion_tokens"
    && toolDefinitionStrict === true
    && structuredOutputMode === "json_schema_and_json_object"
    && reasoningDeltaField === null
    && insufficientSystemResourceFailure === false;
  const compatibleTuple = dialectId === "openai-compatible-chat-completions-v1"
    && descriptorCanonicalJson === COMPATIBLE_DESCRIPTOR_CANONICAL_JSON
    && routeKey === "openai-compatible.chat-completions.v1"
    && messageContentMode === "concatenated_text"
    && maxOutputTokensField === "max_tokens"
    && toolDefinitionStrict === false
    && structuredOutputMode === "json_object_only"
    && reasoningDeltaField === "reasoning_content"
    && insufficientSystemResourceFailure === true;
  if (!openaiTuple && !compatibleTuple) return capabilityInvalid();
  const publicConfig = Object.freeze({
    schemaVersion: 1 as const,
    dialectId,
    descriptor,
    routeKey,
    messageContentMode,
    maxOutputTokensField,
    toolDefinitionStrict,
    structuredOutputMode,
    reasoningDeltaField,
    insufficientSystemResourceFailure,
  }) as OpenAIChatCompletionsDialectConfig;
  const configDigest = prefixedDigest(
    "prologue-openai-chat-dialect-config-v1\u0000",
    TEXT_ENCODER.encode(configCanonicalJson(publicConfig, descriptorCanonicalJson)),
  );
  return Object.freeze({
    publicConfig,
    descriptor,
    descriptorDigest: providerAdapterDescriptorDigest(descriptor),
    adapterRef: providerAdapterRef(descriptor),
    configDigest,
  });
}

function sameRef(left: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>, right: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function mapTextParts(parts: CanonicalModelRequest["messages"][number]["parts"]): readonly JsonValue[] {
  const result: JsonValue[] = [];
  for (const part of parts) {
    if (part.kind !== "text") return invalid();
    result.push(Object.freeze({ type: "text", text: part.text }));
  }
  return Object.freeze(result);
}

function compiledSchemaValue(schema: CanonicalModelRequest["toolDefinitions"][number]["inputSchema"]): JsonValue {
  const computed = canonicalJson(schema.schema as JsonValue);
  if (computed !== schema.schemaCanonicalJson) return capabilityInvalid();
  return schema.schema as JsonValue;
}

function schemaName(outputContract: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>): string {
  const referenceJson = canonicalJson(Object.freeze({
    id: outputContract.id,
    kind: outputContract.kind,
    revision: outputContract.revision,
  }));
  const digest = prefixedDigest(
    "prologue-openai-json-schema-name-v1\u0000",
    TEXT_ENCODER.encode(referenceJson),
  );
  return `schema_${digest.slice("sha256:".length, "sha256:".length + 33)}`;
}

function mapMessages(request: Readonly<CanonicalModelRequest>, config: InternalConfig): readonly JsonValue[] {
  const messages: JsonValue[] = [];
  for (const message of request.messages) {
    if (message.role === "system" || message.role === "user") {
      const content = config.publicConfig.messageContentMode === "typed_text_parts"
        ? mapTextParts(message.parts)
        : message.parts.map((part) => part.kind === "text" ? part.text : invalid()).join("");
      messages.push(Object.freeze({ content, role: message.role }));
      continue;
    }
    if (message.role === "assistant") {
      const textParts: JsonValue[] = [];
      const toolCalls: JsonValue[] = [];
      for (const part of message.parts) {
        if (part.kind === "text") {
          textParts.push(Object.freeze({ type: "text", text: part.text }));
          continue;
        }
        if (part.kind === "tool_call") {
          toolCalls.push(Object.freeze({
            function: Object.freeze({ arguments: part.argumentsText, name: part.name }),
            id: part.toolCallId,
            type: "function",
          }));
          continue;
        }
        return invalid();
      }
      const content: JsonValue = textParts.length === 0
        ? null
        : config.publicConfig.messageContentMode === "typed_text_parts"
          ? Object.freeze(textParts)
          : textParts.map((part) => (part as Readonly<{ readonly text: string }>).text).join("");
      messages.push(Object.freeze({ content, role: "assistant", tool_calls: Object.freeze(toolCalls) }));
      continue;
    }
    if (message.role === "tool") {
      if (message.parts.length !== 1 || message.parts[0]?.kind !== "tool_result") return invalid();
      const result = message.parts[0];
      if (result.text === undefined || result.resourceRef !== undefined) return invalid();
      messages.push(Object.freeze({ content: result.text, role: "tool", tool_call_id: result.toolCallId }));
      continue;
    }
    return invalid();
  }
  return Object.freeze(messages);
}

function mapTools(request: Readonly<CanonicalModelRequest>, config: InternalConfig): readonly JsonValue[] {
  const tools: JsonValue[] = [];
  for (const definition of request.toolDefinitions) {
    const functionBody: Record<string, JsonValue> = {
      description: definition.description,
      name: definition.name,
      parameters: compiledSchemaValue(definition.inputSchema),
    };
    if (config.publicConfig.toolDefinitionStrict) {
      functionBody.strict = true;
    }
    tools.push(Object.freeze({
      function: Object.freeze(functionBody),
      type: "function",
    }));
  }
  return Object.freeze(tools);
}

function assertOptionsAllowed(request: Readonly<CanonicalModelRequest>, config: InternalConfig): void {
  const capabilities = config.descriptor.capabilities;
  const options = request.options;
  if (options.temperature !== undefined) {
    const range = capabilities.options.temperature;
    if (range === undefined || options.temperature < range.min || options.temperature > range.max) return capabilityInvalid();
  }
  if (options.topP !== undefined) {
    const range = capabilities.options.topP;
    if (range === undefined || options.topP < range.min || options.topP > range.max) return capabilityInvalid();
  }
  if (options.stopSequences !== undefined) {
    const limit = capabilities.options.stopSequences;
    if (limit === undefined || options.stopSequences.length > limit.maxItems) return capabilityInvalid();
    for (const item of options.stopSequences) {
      if (TEXT_ENCODER.encode(item).byteLength > limit.maxUtf8BytesPerItem) return capabilityInvalid();
    }
  }
  if (options.seed !== undefined && !capabilities.options.seed) return capabilityInvalid();
  if (options.parallelToolCalls !== undefined && !capabilities.options.parallelToolCalls) return capabilityInvalid();
  if (options.reasoningEffort !== undefined && !capabilities.options.reasoningEfforts.includes(options.reasoningEffort)) {
    return capabilityInvalid();
  }
  const toolChoice = options.toolChoice;
  if (toolChoice !== undefined) {
    if (!capabilities.options.toolChoice.includes(toolChoice.kind)) return capabilityInvalid();
    if (toolChoice.kind !== "none" && request.toolDefinitions.length === 0) return capabilityInvalid();
    if (toolChoice.kind === "exact_tool") {
      const exact = request.toolDefinitions.filter((definition) => sameRef(definition.toolRef, toolChoice.toolRef));
      if (exact.length !== 1) return capabilityInvalid();
    }
  }
  if (!capabilities.toolCalls && (request.toolDefinitions.length > 0 || options.toolChoice?.kind !== undefined && options.toolChoice.kind !== "none")) {
    return capabilityInvalid();
  }
}

function mapRequestBody(request: Readonly<CanonicalModelRequest>, config: InternalConfig): Uint8Array {
  if (!sameRef(request.adapterRef, config.adapterRef) || request.adapterDescriptorDigest !== config.descriptorDigest) {
    return capabilityInvalid();
  }
  if (!config.descriptor.capabilities.input.includes("text")) return capabilityInvalid();
  assertOptionsAllowed(request, config);
  const body: Record<string, JsonValue> = {
    messages: mapMessages(request, config),
    model: request.providerModelName,
    n: 1,
    stream: true,
    stream_options: Object.freeze({ include_usage: true }),
  };
  if (request.options.maxOutputTokens !== undefined) body[config.publicConfig.maxOutputTokensField] = request.options.maxOutputTokens;
  if (request.options.parallelToolCalls !== undefined) body.parallel_tool_calls = request.options.parallelToolCalls;
  if (request.options.reasoningEffort !== undefined) body.reasoning_effort = request.options.reasoningEffort;
  if (request.options.seed !== undefined) body.seed = request.options.seed;
  if (request.options.stopSequences !== undefined) body.stop = Object.freeze([...request.options.stopSequences]);
  if (request.options.temperature !== undefined) body.temperature = request.options.temperature;
  if (request.options.topP !== undefined) body.top_p = request.options.topP;
  if (request.toolDefinitions.length > 0) body.tools = mapTools(request, config);
  const toolChoice = request.options.toolChoice;
  if (toolChoice !== undefined) {
    if (toolChoice.kind === "exact_tool") {
      const definition = request.toolDefinitions.find((tool) => sameRef(tool.toolRef, toolChoice.toolRef));
      if (definition === undefined) return capabilityInvalid();
      body.tool_choice = Object.freeze({ function: Object.freeze({ name: definition.name }), type: "function" });
    } else {
      body.tool_choice = toolChoice.kind;
    }
  }
  if (request.structuredOutput.kind === "native_required") {
    if (!config.descriptor.capabilities.nativeStructuredOutput || config.publicConfig.structuredOutputMode !== "json_schema_and_json_object") {
      return capabilityInvalid();
    }
    body.response_format = Object.freeze({
      json_schema: Object.freeze({
        name: schemaName(request.structuredOutput.outputContract),
        schema: compiledSchemaValue(request.structuredOutput.compiledSchema),
        strict: true,
      }),
      type: "json_schema",
    });
  }
  if (request.structuredOutput.kind === "validated_json") {
    if (config.publicConfig.structuredOutputMode !== "json_schema_and_json_object" && config.publicConfig.structuredOutputMode !== "json_object_only") {
      return capabilityInvalid();
    }
    compiledSchemaValue(request.structuredOutput.compiledSchema);
    body.response_format = Object.freeze({ type: "json_object" });
  }
  const bytes = TEXT_ENCODER.encode(canonicalJson(body));
  if (bytes.byteLength < 1 || bytes.byteLength > MAX_BODY_BYTES) return capabilityInvalid();
  return new Uint8Array(bytes);
}

function wireBodyDigest(body: Uint8Array): ProviderDigest {
  return prefixedDigest("prologue-provider-wire-body-v1\u0000", body);
}

function cloneUsage(value: OpenAIChatStreamState["usage"]): OpenAIChatStreamState["usage"] {
  if (value === null) return null;
  return Object.freeze({
    inputTokens: value.inputTokens,
    outputTokens: value.outputTokens,
    provenance: value.provenance,
  });
}

function cloneFailure(value: ProviderFailure | null): ProviderFailure | null {
  if (value === null) return null;
  const result: {
    code: ProviderFailure["code"];
    retryEligible: boolean;
    dispatchKnown: boolean;
    status?: number;
    retryAfterMs?: number;
    causeRef?: string;
  } = {
    code: value.code,
    retryEligible: value.retryEligible,
    dispatchKnown: value.dispatchKnown,
  };
  if (value.status !== undefined) result.status = value.status;
  if (value.retryAfterMs !== undefined) result.retryAfterMs = value.retryAfterMs;
  if (value.causeRef !== undefined) result.causeRef = value.causeRef;
  return Object.freeze(result);
}

function cloneToolCalls(value: readonly OpenAIChatToolAccumulator[]): readonly OpenAIChatToolAccumulator[] {
  return Object.freeze(value.map((entry) => Object.freeze({
    index: entry.index,
    callId: entry.callId,
    name: entry.name,
    argumentsText: entry.argumentsText,
  })));
}

function stateDigest(data: StateData): ProviderDigest {
  const payload: JsonValue = Object.freeze({
    adapterRef: Object.freeze({ id: data.adapterRef.id, kind: data.adapterRef.kind, revision: data.adapterRef.revision }),
    bufferedBytes: data.bufferedBytes,
    callId: data.callId,
    configDigest: data.configDigest,
    doneSeen: data.doneSeen,
    finishReason: data.finishReason,
    newline: data.newline,
    nextWireSequence: data.nextWireSequence,
    pendingBytesDigest: sha256Digest(data.pendingBytes),
    phase: data.phase,
    providerModelName: data.providerModelName,
    requestBodyDigest: data.requestBodyDigest,
    structuredOutputSchemaFingerprint: data.structuredOutputSchemaFingerprint,
    responseId: data.responseId,
    startedSeen: data.startedSeen,
    terminalEventEmitted: data.terminalEventEmitted,
    terminalFailure: data.terminalFailure === null ? null : failureProjection(data.terminalFailure),
    terminalReason: data.terminalReason,
    toolCalls: data.toolCalls.map((entry) => Object.freeze({
      argumentsText: entry.argumentsText,
      callId: entry.callId,
      index: entry.index,
      name: entry.name,
    })),
    usage: data.usage === null ? null : Object.freeze({
      inputTokens: data.usage.inputTokens,
      outputTokens: data.usage.outputTokens,
      provenance: data.usage.provenance,
    }),
    usageEmitted: data.usageEmitted,
    usageSeen: data.usageSeen,
  });
  return prefixedDigest("prologue-openai-chat-stream-state-v1\u0000", TEXT_ENCODER.encode(canonicalJson(payload)));
}

function freezeState(data: StateData): OpenAIChatStreamState {
  const normalized: StateData = {
    adapterRef: Object.freeze({ kind: data.adapterRef.kind, id: data.adapterRef.id, revision: data.adapterRef.revision }),
    callId: data.callId,
    phase: data.phase,
    nextWireSequence: data.nextWireSequence,
    bufferedBytes: data.pendingBytes.byteLength,
    terminalEventEmitted: data.terminalEventEmitted,
    configDigest: data.configDigest,
    requestBodyDigest: data.requestBodyDigest,
    structuredOutputSchemaFingerprint: data.structuredOutputSchemaFingerprint,
    providerModelName: data.providerModelName,
    responseId: data.responseId,
    newline: data.newline,
    pendingBytes: new Uint8Array(data.pendingBytes),
    finishReason: data.finishReason,
    usage: cloneUsage(data.usage),
    usageSeen: data.usageSeen,
    usageEmitted: data.usageEmitted,
    doneSeen: data.doneSeen,
    startedSeen: data.startedSeen,
    toolCalls: cloneToolCalls(data.toolCalls),
    terminalFailure: cloneFailure(data.terminalFailure),
    terminalReason: data.terminalReason,
  };
  return Object.freeze({ ...normalized, stateDigest: stateDigest(normalized) });
}

function failureProjection(failure: ProviderFailure): Readonly<Record<string, JsonValue>> {
  const projection: Record<string, JsonValue> = {
    code: failure.code,
    dispatchKnown: failure.dispatchKnown,
    retryEligible: failure.retryEligible,
  };
  if (failure.status !== undefined) projection.status = failure.status;
  if (failure.retryAfterMs !== undefined) projection.retryAfterMs = failure.retryAfterMs;
  if (failure.causeRef !== undefined) projection.causeRef = failure.causeRef;
  return Object.freeze(projection);
}

function createFailure(
  code: ProviderFailure["code"],
  options: Readonly<{ readonly dispatchKnown: boolean; readonly status?: number; readonly retryAfterMs?: number }> = { dispatchKnown: true },
): ProviderFailure {
  const result: {
    code: ProviderFailure["code"];
    retryEligible: boolean;
    dispatchKnown: boolean;
    status?: number;
    retryAfterMs?: number;
  } = {
    code,
    retryEligible: code === "RATE_LIMIT" || code === "TIMEOUT" || code === "UNAVAILABLE",
    dispatchKnown: options.dispatchKnown,
  };
  if (options.status !== undefined) result.status = options.status;
  if (options.retryAfterMs !== undefined) result.retryAfterMs = options.retryAfterMs;
  return Object.freeze(result);
}

function parseUsage(value: unknown): OpenAIChatStreamState["usage"] | undefined {
  if (value === null) return null;
  const values = readClosedObject(value);
  if (values === undefined || values.size !== USAGE_KEYS.length) return undefined;
  for (const key of USAGE_KEYS) if (!values.has(key)) return undefined;
  const inputTokens = values.get("inputTokens");
  const outputTokens = values.get("outputTokens");
  const provenance = values.get("provenance");
  const token = (candidate: unknown): candidate is number | null => candidate === null || (isSafeInteger(candidate) && candidate >= 0 && candidate <= 2_147_483_647);
  if (
    !token(inputTokens)
    || !token(outputTokens)
    || (provenance !== "reported" && provenance !== "unknown")
  ) {
    return undefined;
  }
  return Object.freeze({ inputTokens, outputTokens, provenance });
}

function parseToolCalls(value: unknown): readonly OpenAIChatToolAccumulator[] | undefined {
  const entries = readDenseArray(value);
  if (entries === undefined || entries.length > 128) return undefined;
  const result: OpenAIChatToolAccumulator[] = [];
  for (const entry of entries) {
    const values = readClosedObject(entry);
    if (values === undefined || values.size !== TOOL_ACCUMULATOR_KEYS.length) return undefined;
    for (const key of TOOL_ACCUMULATOR_KEYS) if (!values.has(key)) return undefined;
    const index = values.get("index");
    const callId = values.get("callId");
    const name = values.get("name");
    const argumentsText = values.get("argumentsText");
    if (
      !isSafeInteger(index)
      || index !== result.length
      || !isValidString(callId, 1, 128, SAFE_ASCII_PATTERN)
      || !isValidString(name, 1, 64, TOOL_NAME_PATTERN)
      || !isValidString(argumentsText, 0, MAX_TOOL_ARGUMENT_BYTES)
    ) {
      return undefined;
    }
    result.push(Object.freeze({ index, callId, name, argumentsText }));
  }
  return Object.freeze(result);
}

function parseState(input: unknown, config: InternalConfig): StateData | undefined {
  try {
    const values = readClosedObject(input);
    if (values === undefined || values.size !== STATE_KEYS.length) return undefined;
    for (const key of STATE_KEYS) if (!values.has(key)) return undefined;
    const adapterRef = validateProviderAdapterRef(values.get("adapterRef"));
    if (!sameRef(adapterRef, config.adapterRef)) return undefined;
    const callId = values.get("callId");
    const phase = values.get("phase");
    const nextWireSequence = values.get("nextWireSequence");
    const bufferedBytes = values.get("bufferedBytes");
    const terminalEventEmitted = values.get("terminalEventEmitted");
    const configDigest = values.get("configDigest");
    const requestBodyDigest = values.get("requestBodyDigest");
    const structuredOutputSchemaFingerprint = values.get("structuredOutputSchemaFingerprint");
    const providerModelName = values.get("providerModelName");
    const responseId = values.get("responseId");
    const newline = values.get("newline");
    const finishReason = values.get("finishReason");
    const usageSeen = values.get("usageSeen");
    const usageEmitted = values.get("usageEmitted");
    const doneSeen = values.get("doneSeen");
    const startedSeen = values.get("startedSeen");
    const terminalReason = values.get("terminalReason");
    const stateDigestValue = values.get("stateDigest");
    const pendingBytes = copyBytes(values.get("pendingBytes"), MAX_PENDING_BYTES);
    const usage = parseUsage(values.get("usage"));
    const toolCalls = parseToolCalls(values.get("toolCalls"));
    const terminalFailureValue = values.get("terminalFailure");
    const terminalFailure = terminalFailureValue === null ? null : validateProviderFailure(terminalFailureValue);
    if (
      !isValidString(callId, 1, 128, SAFE_ASCII_PATTERN)
      || (phase !== "awaiting_response" && phase !== "streaming" && phase !== "ended" && phase !== "failed" && phase !== "cancelled")
      || !isSafeInteger(nextWireSequence)
      || nextWireSequence < 0
      || nextWireSequence > 2_147_483_647
      || !isSafeInteger(bufferedBytes)
      || bufferedBytes < 0
      || typeof terminalEventEmitted !== "boolean"
      || configDigest !== config.configDigest
      || !isDigest(requestBodyDigest)
      || (structuredOutputSchemaFingerprint !== null && !isDigest(structuredOutputSchemaFingerprint))
      || !isValidString(providerModelName, 1, 128, PROVIDER_MODEL_PATTERN)
      || (responseId !== null && !isValidString(responseId, 1, 128, SAFE_ASCII_PATTERN))
      || (newline !== null && newline !== "lf" && newline !== "crlf")
      || (finishReason !== null && finishReason !== "stop" && finishReason !== "length" && finishReason !== "tool_calls")
      || typeof usageSeen !== "boolean"
      || typeof usageEmitted !== "boolean"
      || typeof doneSeen !== "boolean"
      || typeof startedSeen !== "boolean"
      || (terminalReason !== null && terminalReason !== "caller" && terminalReason !== "connect_timeout" && terminalReason !== "idle_timeout" && terminalReason !== "total_timeout")
      || !isDigest(stateDigestValue)
      || pendingBytes === undefined
      || pendingBytes.byteLength !== bufferedBytes
      || usage === undefined
      || toolCalls === undefined
    ) {
      return undefined;
    }
    if (
      (phase === "failed" && (terminalFailure === null || !terminalEventEmitted))
      || (phase !== "failed" && terminalFailure !== null)
      || (phase === "cancelled" && (terminalReason === null || !terminalEventEmitted))
      || (phase !== "cancelled" && terminalReason !== null)
      || (phase === "ended" && (!doneSeen || finishReason === null || !terminalEventEmitted))
      || (phase === "awaiting_response" && (nextWireSequence !== 0 || startedSeen || doneSeen || terminalEventEmitted))
      || (usageSeen && usage === null)
      || (usageEmitted && !doneSeen)
      || (doneSeen && (finishReason === null || !usageEmitted))
    ) {
      return undefined;
    }
    const parsed: StateData = {
      adapterRef,
      callId,
      phase,
      nextWireSequence,
      bufferedBytes,
      terminalEventEmitted,
      configDigest,
      requestBodyDigest,
      structuredOutputSchemaFingerprint,
      providerModelName,
      responseId,
      newline,
      pendingBytes,
      finishReason,
      usage,
      usageSeen,
      usageEmitted,
      doneSeen,
      startedSeen,
      toolCalls,
      terminalFailure,
      terminalReason,
    };
    if (stateDigest(parsed) !== stateDigestValue) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

function fallbackCallId(input: unknown): string {
  const values = readClosedObject(input);
  const callId = values?.get("callId");
  return isValidString(callId, 1, 128, SAFE_ASCII_PATTERN) ? callId : "invalid-state";
}

function protocolState(config: InternalConfig, callId: string, requestBodyDigest = config.descriptorDigest): OpenAIChatStreamState {
  return freezeState({
    adapterRef: config.adapterRef,
    callId,
    phase: "failed",
    nextWireSequence: 0,
    bufferedBytes: 0,
    terminalEventEmitted: true,
    configDigest: config.configDigest,
    requestBodyDigest,
    structuredOutputSchemaFingerprint: null,
    providerModelName: "invalid-state",
    responseId: null,
    newline: null,
    pendingBytes: new Uint8Array(),
    finishReason: null,
    usage: null,
    usageSeen: false,
    usageEmitted: false,
    doneSeen: false,
    startedSeen: false,
    toolCalls: Object.freeze([]),
    terminalFailure: createFailure("PROTOCOL", { dispatchKnown: false }),
    terminalReason: null,
  });
}

function failureTransition(state: StateData, failure: ProviderFailure): ProviderTransition<OpenAIChatStreamState> {
  const next = freezeState({
    ...state,
    phase: "failed",
    terminalEventEmitted: true,
    pendingBytes: new Uint8Array(),
    usageEmitted: state.usageEmitted,
    terminalFailure: failure,
    terminalReason: null,
  });
  return Object.freeze({
    state: next,
    events: Object.freeze([Object.freeze({ kind: "failed" as const, failure })]),
  });
}

function protocolTransition(state: StateData): ProviderTransition<OpenAIChatStreamState> {
  return failureTransition(state, createFailure("PROTOCOL"));
}

function invalidStateTransition(config: InternalConfig, input: unknown): ProviderTransition<OpenAIChatStreamState> {
  const state = protocolState(config, fallbackCallId(input));
  return Object.freeze({
    state,
    events: Object.freeze([Object.freeze({ kind: "failed" as const, failure: state.terminalFailure! })]),
  });
}

function resultFingerprint(
  config: InternalConfig,
  result: JsonValue,
  structuredOutputSchemaFingerprint: ProviderDigest | null,
): ProviderDigest {
  return prefixedDigest(
    "prologue-openai-chat-result-v1\u0000",
    TEXT_ENCODER.encode(canonicalJson(Object.freeze({ configDigest: config.configDigest, result, structuredOutputSchemaFingerprint }))),
  );
}

function failedResult(
  config: InternalConfig,
  failure: ProviderFailure,
  structuredOutputSchemaFingerprint: ProviderDigest | null = null,
): CanonicalModelResult {
  const payload = Object.freeze({ terminal: "failed", failure: failureProjection(failure) });
  return Object.freeze({
    terminal: "failed",
    failure,
    resultFingerprint: resultFingerprint(config, payload, structuredOutputSchemaFingerprint),
  });
}

function cancelledResult(
  config: InternalConfig,
  reason: ProviderCancellationReason,
  structuredOutputSchemaFingerprint: ProviderDigest | null,
): CanonicalModelResult {
  const payload = Object.freeze({ terminal: "cancelled", reason });
  return Object.freeze({
    terminal: "cancelled",
    reason,
    resultFingerprint: resultFingerprint(config, payload, structuredOutputSchemaFingerprint),
  });
}

function finishedResult(
  config: InternalConfig,
  finishReason: "stop" | "length" | "tool_calls",
  usage: NonNullable<OpenAIChatStreamState["usage"]>,
  structuredOutputSchemaFingerprint: ProviderDigest | null,
): CanonicalModelResult {
  const frozenUsage = Object.freeze({
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    provenance: usage.provenance,
  });
  const payload = Object.freeze({ terminal: "finished", finishReason, usage: frozenUsage });
  return Object.freeze({
    terminal: "finished",
    finishReason,
    usage: frozenUsage,
    resultFingerprint: resultFingerprint(config, payload, structuredOutputSchemaFingerprint),
  });
}

function mapStatusFailure(status: number, headers: readonly Readonly<{ readonly name: string; readonly value: string }>[]): ProviderFailure {
  let code: ProviderFailure["code"] = "PROTOCOL";
  if (status === 401 || status === 403) code = "AUTH";
  else if (status === 408) code = "TIMEOUT";
  else if (status === 429) code = "RATE_LIMIT";
  else if (status >= 400 && status <= 499) code = "INVALID_REQUEST";
  else if (status >= 500 && status <= 599) code = "UNAVAILABLE";
  let retryAfterMs: number | undefined;
  if (code === "RATE_LIMIT") {
    const value = headers.find((header) => header.name === "retry-after")?.value;
    retryAfterMs = parseRetryAfter(value);
  }
  return createFailure(code, { dispatchKnown: true, status, ...(retryAfterMs === undefined ? {} : { retryAfterMs }) });
}

function isAcceptedEventStreamContentType(value: string | undefined): boolean {
  return value === "text/event-stream" || value === "text/event-stream; charset=utf-8";
}

function parseRetryAfter(value: string | undefined): number | undefined {
  if (value === undefined || !/^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,3})?$/.test(value)) return undefined;
  const [whole, fraction = ""] = value.split(".");
  const seconds = Number(whole);
  if (!Number.isSafeInteger(seconds) || seconds < 0 || seconds > 86_400) return undefined;
  const milliseconds = Number(fraction.padEnd(3, "0"));
  const total = seconds * 1000 + milliseconds;
  return total <= 86_400_000 ? total : undefined;
}

function hasExactKeys(values: Map<string, unknown> | undefined, allowed: readonly string[], required: readonly string[]): values is Map<string, unknown> {
  if (values === undefined) return false;
  for (const key of values.keys()) if (!allowed.includes(key)) return false;
  for (const key of required) if (!values.has(key)) return false;
  return true;
}

function validUtf8Prefix(bytes: Uint8Array): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: true });
    return true;
  } catch {
    return false;
  }
}

function inspectNewlines(bytes: Uint8Array, previous: OpenAIChatStreamState["newline"]): OpenAIChatStreamState["newline"] | undefined {
  let current = previous;
  for (let index = 0; index < bytes.byteLength; index += 1) {
    const byte = bytes[index];
    if (byte === 0x0d) {
      if (index + 1 >= bytes.byteLength) {
        if (current === "lf") return undefined;
        break;
      }
      if (bytes[index + 1] !== 0x0a) return undefined;
      if (current !== null && current !== "crlf") return undefined;
      current = "crlf";
      index += 1;
    } else if (byte === 0x0a) {
      if (current !== null && current !== "lf") return undefined;
      current = "lf";
    }
  }
  return current;
}

function findRecordDelimiter(bytes: Uint8Array, newline: NonNullable<OpenAIChatStreamState["newline"]>): number | undefined {
  if (newline === "lf") {
    for (let index = 0; index + 1 < bytes.byteLength; index += 1) {
      if (bytes[index] === 0x0a && bytes[index + 1] === 0x0a) return index;
    }
    return undefined;
  }
  for (let index = 0; index + 3 < bytes.byteLength; index += 1) {
    if (
      bytes[index] === 0x0d
      && bytes[index + 1] === 0x0a
      && bytes[index + 2] === 0x0d
      && bytes[index + 3] === 0x0a
    ) {
      return index;
    }
  }
  return undefined;
}

function hasNewline(bytes: Uint8Array): boolean {
  for (const byte of bytes) if (byte === 0x0a || byte === 0x0d) return true;
  return false;
}

function hasStrictJsonSyntaxAndUniqueObjectKeys(source: string): boolean {
  let index = 0;
  const skipWhitespace = (): void => {
    while (source[index] === " " || source[index] === "\t" || source[index] === "\n" || source[index] === "\r") index += 1;
  };
  const parseString = (): string | undefined => {
    if (source[index] !== "\"") return undefined;
    const start = index;
    index += 1;
    while (index < source.length) {
      const code = source.charCodeAt(index);
      if (code <= 0x1f) return undefined;
      if (source[index] === "\"") {
        index += 1;
        try {
          const parsed: unknown = JSON.parse(source.slice(start, index));
          return typeof parsed === "string" && !hasUnpairedSurrogate(parsed) ? parsed : undefined;
        } catch {
          return undefined;
        }
      }
      if (source[index] === "\\") {
        index += 1;
        const escape = source[index];
        if (escape === undefined || !"\"\\/bfnrtu".includes(escape)) return undefined;
        if (escape === "u") {
          for (let offset = 1; offset <= 4; offset += 1) {
            if (source[index + offset] === undefined || !/[0-9a-fA-F]/.test(source[index + offset]!)) return undefined;
          }
          index += 4;
        }
      }
      index += 1;
    }
    return undefined;
  };
  const parseValue = (depth: number): boolean => {
    if (depth > 128) return false;
    skipWhitespace();
    const current = source[index];
    if (current === "\"") return parseString() !== undefined;
    if (current === "{") {
      index += 1;
      skipWhitespace();
      const keys = new Set<string>();
      if (source[index] === "}") {
        index += 1;
        return true;
      }
      while (true) {
        skipWhitespace();
        const key = parseString();
        if (key === undefined || keys.has(key)) return false;
        keys.add(key);
        skipWhitespace();
        if (source[index] !== ":") return false;
        index += 1;
        if (!parseValue(depth + 1)) return false;
        skipWhitespace();
        if (source[index] === "}") {
          index += 1;
          return true;
        }
        if (source[index] !== ",") return false;
        index += 1;
      }
    }
    if (current === "[") {
      index += 1;
      skipWhitespace();
      if (source[index] === "]") {
        index += 1;
        return true;
      }
      while (true) {
        if (!parseValue(depth + 1)) return false;
        skipWhitespace();
        if (source[index] === "]") {
          index += 1;
          return true;
        }
        if (source[index] !== ",") return false;
        index += 1;
      }
    }
    if (source.startsWith("true", index)) {
      index += 4;
      return true;
    }
    if (source.startsWith("false", index)) {
      index += 5;
      return true;
    }
    if (source.startsWith("null", index)) {
      index += 4;
      return true;
    }
    const number = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/.exec(source.slice(index));
    if (number === null) return false;
    index += number[0].length;
    return true;
  };
  if (!parseValue(0)) return false;
  skipWhitespace();
  return index === source.length;
}

function parseSsePayload(record: Uint8Array): ParsedSsePayload | undefined {
  if (
    record.byteLength < 7
    || record[0] !== 0x64
    || record[1] !== 0x61
    || record[2] !== 0x74
    || record[3] !== 0x61
    || record[4] !== 0x3a
    || record[5] !== 0x20
    || hasNewline(record)
  ) {
    return undefined;
  }
  let payload: string;
  try {
    payload = new TextDecoder("utf-8", { fatal: true }).decode(record.slice(6));
  } catch {
    return undefined;
  }
  if (payload === "[DONE]") return Object.freeze({ kind: "done" });
  if (!hasStrictJsonSyntaxAndUniqueObjectKeys(payload)) return undefined;
  try {
    const parsed: unknown = JSON.parse(payload);
    const object = readClosedObject(parsed);
    if (object === undefined) return undefined;
    return Object.freeze({ kind: "json", value: Object.freeze(Object.fromEntries(object)) });
  } catch {
    return undefined;
  }
}

function parseRecordBatch(
  pendingBytes: Uint8Array,
  previousNewline: OpenAIChatStreamState["newline"],
): Readonly<{
  readonly newline: OpenAIChatStreamState["newline"];
  readonly pendingBytes: Uint8Array;
  readonly payloads: readonly ParsedSsePayload[];
}> | undefined {
  if (!validUtf8Prefix(pendingBytes)) return undefined;
  const newline = inspectNewlines(pendingBytes, previousNewline);
  if (newline === undefined) return undefined;
  if (newline === null) return Object.freeze({ newline, pendingBytes: new Uint8Array(pendingBytes), payloads: Object.freeze([]) });
  const payloads: ParsedSsePayload[] = [];
  let cursor = 0;
  const delimiterSize = newline === "lf" ? 2 : 4;
  while (cursor < pendingBytes.byteLength) {
    const remainder = pendingBytes.slice(cursor);
    const delimiter = findRecordDelimiter(remainder, newline);
    if (delimiter === undefined) break;
    if (delimiter > MAX_SSE_RECORD_BYTES) return undefined;
    const record = remainder.slice(0, delimiter);
    const parsed = parseSsePayload(record);
    if (parsed === undefined) return undefined;
    payloads.push(parsed);
    cursor += delimiter + delimiterSize;
  }
  const remaining = pendingBytes.slice(cursor);
  if (remaining.byteLength > MAX_SSE_RECORD_BYTES) return undefined;
  return Object.freeze({ newline, pendingBytes: remaining, payloads: Object.freeze(payloads) });
}

function parseChunkMetadata(
  value: Readonly<Record<string, unknown>>,
  state: StateData,
): Readonly<{ readonly values: Map<string, unknown>; readonly responseId: string | null }> | undefined {
  const values = readClosedObject(value);
  if (!hasExactKeys(
    values,
    ["choices", "created", "id", "model", "object", "system_fingerprint", "usage"],
    ["choices"],
  )) {
    return undefined;
  }
  let responseId = state.responseId;
  if (values.has("id")) {
    const id = values.get("id");
    if (!isValidString(id, 1, 128, SAFE_ASCII_PATTERN)) return undefined;
    if (responseId !== null && responseId !== id) return undefined;
    responseId = id;
  }
  if (values.has("created")) {
    const created = values.get("created");
    if (!isSafeInteger(created) || created < 0) return undefined;
  }
  if (values.has("model") && values.get("model") !== state.providerModelName) return undefined;
  if (values.has("object") && values.get("object") !== "chat.completion.chunk") return undefined;
  if (values.has("system_fingerprint")) {
    const fingerprint = values.get("system_fingerprint");
    if (fingerprint !== null && !isValidString(fingerprint, 1, 128, SAFE_ASCII_PATTERN)) return undefined;
  }
  return Object.freeze({ values, responseId });
}

function parseFinalUsage(value: unknown, config: InternalConfig): OpenAIChatStreamState["usage"] | undefined {
  const values = readClosedObject(value);
  if (!hasExactKeys(values, ["completion_tokens", "completion_tokens_details", "prompt_tokens", "total_tokens"], ["completion_tokens", "prompt_tokens"])) {
    return undefined;
  }
  if (values.has("completion_tokens_details")) {
    // OpenAI exact tuple forbids details; compatible may carry bounded ignored reasoning_tokens only.
    if (config.publicConfig.dialectId === "openai-chat-completions-v1") return undefined;
    const details = readClosedObject(values.get("completion_tokens_details"));
    if (!hasExactKeys(details, ["reasoning_tokens"], [])) return undefined;
    if (details.has("reasoning_tokens")) {
      const reasoningTokens = details.get("reasoning_tokens");
      if (!isSafeInteger(reasoningTokens) || reasoningTokens < 0 || reasoningTokens > 2_147_483_647) return undefined;
    }
  }
  const completionTokens = values.get("completion_tokens");
  const promptTokens = values.get("prompt_tokens");
  if (
    !isSafeInteger(completionTokens)
    || completionTokens < 0
    || completionTokens > 2_147_483_647
    || !isSafeInteger(promptTokens)
    || promptTokens < 0
    || promptTokens > 2_147_483_647
  ) {
    return undefined;
  }
  if (values.has("total_tokens")) {
    const totalTokens = values.get("total_tokens");
    if (!isSafeInteger(totalTokens) || totalTokens !== completionTokens + promptTokens) return undefined;
  }
  return Object.freeze({ inputTokens: promptTokens, outputTokens: completionTokens, provenance: "reported" as const });
}

function emptyObject(input: unknown): boolean {
  const values = readClosedObject(input);
  return values !== undefined && values.size === 0;
}

function parseToolCallDeltas(
  input: unknown,
  current: readonly OpenAIChatToolAccumulator[],
): Readonly<{ readonly toolCalls: readonly OpenAIChatToolAccumulator[]; readonly events: readonly CanonicalModelEvent[] }> | undefined {
  const entries = readDenseArray(input);
  if (entries === undefined || entries.length > 128) return undefined;
  const toolCalls = current.map((entry) => Object.freeze({ ...entry }));
  const events: CanonicalModelEvent[] = [];
  for (const entry of entries) {
    const values = readClosedObject(entry);
    if (!hasExactKeys(values, ["function", "id", "index", "type"], ["function", "index"])) return undefined;
    const index = values.get("index");
    if (!isSafeInteger(index) || index < 0 || index >= 128) return undefined;
    const functionValues = readClosedObject(values.get("function"));
    if (!hasExactKeys(functionValues, ["arguments", "name"], [])) return undefined;
    if (!functionValues.has("arguments") && !functionValues.has("name")) return undefined;
    const providedArguments = functionValues.get("arguments");
    const providedName = functionValues.get("name");
    if (providedArguments !== undefined && !isValidString(providedArguments, 0, MAX_TOOL_ARGUMENT_BYTES)) return undefined;
    if (providedName !== undefined && !isValidString(providedName, 1, 64, TOOL_NAME_PATTERN)) return undefined;
    const known = toolCalls[index];
    if (known === undefined) {
      if (index !== toolCalls.length || !values.has("id") || !values.has("type") || providedName === undefined) return undefined;
      const callId = values.get("id");
      const type = values.get("type");
      if (!isValidString(callId, 1, 128, SAFE_ASCII_PATTERN) || type !== "function") return undefined;
      const argumentsText = providedArguments ?? "";
      const next = Object.freeze({ index, callId, name: providedName, argumentsText });
      toolCalls.push(next);
      const event: { kind: "tool_call_delta"; callId: string; name?: string; argumentsText?: string } = {
        kind: "tool_call_delta",
        callId,
        name: providedName,
      };
      if (providedArguments !== undefined) event.argumentsText = providedArguments;
      events.push(Object.freeze(event));
      continue;
    }
    if (values.has("id") && values.get("id") !== known.callId) return undefined;
    if (values.has("type") && values.get("type") !== "function") return undefined;
    if (providedName !== undefined && providedName !== known.name) return undefined;
    const argumentsText = providedArguments === undefined ? known.argumentsText : known.argumentsText + providedArguments;
    if (TEXT_ENCODER.encode(argumentsText).byteLength > MAX_TOOL_ARGUMENT_BYTES) return undefined;
    toolCalls[index] = Object.freeze({ ...known, argumentsText });
    const event: { kind: "tool_call_delta"; callId: string; name?: string; argumentsText?: string } = {
      kind: "tool_call_delta",
      callId: known.callId,
    };
    if (providedName !== undefined) event.name = known.name;
    if (providedArguments !== undefined) event.argumentsText = providedArguments;
    events.push(Object.freeze(event));
  }
  return Object.freeze({ toolCalls: Object.freeze(toolCalls), events: Object.freeze(events) });
}

function processSemanticChoice(
  input: unknown,
  state: StateData,
  config: InternalConfig,
): Readonly<{ readonly state: StateData; readonly events: readonly CanonicalModelEvent[]; readonly failure: ProviderFailure | null }> {
  const choice = readClosedObject(input);
  if (!hasExactKeys(choice, ["delta", "finish_reason", "index", "logprobs"], ["delta", "finish_reason", "index"])) {
    return Object.freeze({ state, events: Object.freeze([]), failure: createFailure("PROTOCOL") });
  }
  if (choice.get("index") !== 0 || (choice.has("logprobs") && choice.get("logprobs") !== null)) {
    return Object.freeze({ state, events: Object.freeze([]), failure: createFailure("PROTOCOL") });
  }
  const finishReason = choice.get("finish_reason");
  const allowedFinish = finishReason === null
    || finishReason === "stop"
    || finishReason === "length"
    || finishReason === "tool_calls"
    || finishReason === "content_filter"
    || (finishReason === "insufficient_system_resource" && config.publicConfig.insufficientSystemResourceFailure);
  if (!allowedFinish) {
    return Object.freeze({ state, events: Object.freeze([]), failure: createFailure("PROTOCOL") });
  }
  const delta = choice.get("delta");
  if (finishReason !== null) {
    if (state.finishReason !== null || !emptyObject(delta)) {
      return Object.freeze({ state, events: Object.freeze([]), failure: createFailure("PROTOCOL") });
    }
    if (finishReason === "content_filter") {
      return Object.freeze({ state, events: Object.freeze([]), failure: createFailure("CONTENT_FILTER") });
    }
    if (finishReason === "insufficient_system_resource") {
      return Object.freeze({ state, events: Object.freeze([]), failure: createFailure("UNAVAILABLE") });
    }
    return Object.freeze({ state: { ...state, finishReason }, events: Object.freeze([]), failure: null });
  }
  if (state.finishReason !== null) return Object.freeze({ state, events: Object.freeze([]), failure: createFailure("PROTOCOL") });
  const deltaValues = readClosedObject(delta);
  const allowedDeltaKeys = config.publicConfig.reasoningDeltaField === "reasoning_content"
    ? ["content", "function_call", "refusal", "reasoning_content", "role", "tool_calls"] as const
    : ["content", "function_call", "refusal", "role", "tool_calls"] as const;
  if (!hasExactKeys(deltaValues, allowedDeltaKeys, [])) {
    return Object.freeze({ state, events: Object.freeze([]), failure: createFailure("PROTOCOL") });
  }
  if (deltaValues.has("function_call") || (deltaValues.has("role") && deltaValues.get("role") !== "assistant")) {
    return Object.freeze({ state, events: Object.freeze([]), failure: createFailure("PROTOCOL") });
  }
  const content = deltaValues.get("content");
  const refusal = deltaValues.get("refusal");
  const reasoningContent = deltaValues.get("reasoning_content");
  if (
    (content !== undefined && content !== null && !isValidString(content, 0, 262_144))
    || (refusal !== undefined && refusal !== null && !isValidString(refusal, 0, 262_144))
    || (reasoningContent !== undefined && reasoningContent !== null && !isValidString(reasoningContent, 0, 262_144))
  ) {
    return Object.freeze({ state, events: Object.freeze([]), failure: createFailure("PROTOCOL") });
  }
  if (refusal !== undefined && refusal !== null) {
    return Object.freeze({ state, events: Object.freeze([]), failure: createFailure("CONTENT_FILTER") });
  }
  const events: CanonicalModelEvent[] = [];
  if (reasoningContent !== undefined && reasoningContent !== null) {
    events.push(Object.freeze({ kind: "reasoning_metadata" as const, summary: reasoningContent }));
  }
  if (content !== undefined && content !== null) events.push(Object.freeze({ kind: "text_delta" as const, text: content }));
  let nextToolCalls = state.toolCalls;
  if (deltaValues.has("tool_calls")) {
    const parsed = parseToolCallDeltas(deltaValues.get("tool_calls"), state.toolCalls);
    if (parsed === undefined) return Object.freeze({ state, events: Object.freeze([]), failure: createFailure("PROTOCOL") });
    nextToolCalls = parsed.toolCalls;
    events.push(...parsed.events);
  }
  return Object.freeze({ state: { ...state, toolCalls: nextToolCalls }, events: Object.freeze(events), failure: null });
}

function processJsonPayload(
  value: Readonly<Record<string, unknown>>,
  state: StateData,
  config: InternalConfig,
): Readonly<{ readonly state: StateData; readonly events: readonly CanonicalModelEvent[]; readonly failure: ProviderFailure | null }> {
  const metadata = parseChunkMetadata(value, state);
  if (metadata === undefined) return Object.freeze({ state, events: Object.freeze([]), failure: createFailure("PROTOCOL") });
  const choices = readDenseArray(metadata.values.get("choices"));
  if (choices === undefined) return Object.freeze({ state, events: Object.freeze([]), failure: createFailure("PROTOCOL") });
  const withIdentity = { ...state, responseId: metadata.responseId };
  if (choices.length === 0) {
    if (!metadata.values.has("usage") || state.finishReason === null || state.usageSeen || state.doneSeen) {
      return Object.freeze({ state, events: Object.freeze([]), failure: createFailure("PROTOCOL") });
    }
    const usage = parseFinalUsage(metadata.values.get("usage"), config);
    if (usage === undefined || usage === null) return Object.freeze({ state, events: Object.freeze([]), failure: createFailure("PROTOCOL") });
    return Object.freeze({ state: { ...withIdentity, usage, usageSeen: true }, events: Object.freeze([]), failure: null });
  }
  if (choices.length !== 1 || metadata.values.has("usage")) {
    return Object.freeze({ state, events: Object.freeze([]), failure: createFailure("PROTOCOL") });
  }
  return processSemanticChoice(choices[0], withIdentity, config);
}

function isCancellationReason(value: unknown): value is ProviderCancellationReason {
  return value === "caller" || value === "connect_timeout" || value === "idle_timeout" || value === "total_timeout";
}

function cloneTransitionState(state: StateData): OpenAIChatStreamState {
  return freezeState({ ...state, pendingBytes: new Uint8Array(state.pendingBytes) });
}

function consumeFrame(
  config: InternalConfig,
  frameInput: ProviderWireFrame,
  stateInput: OpenAIChatStreamState,
): ProviderTransition<OpenAIChatStreamState> {
  const state = parseState(stateInput, config);
  if (state === undefined) return invalidStateTransition(config, stateInput);
  if (state.phase === "failed" || state.phase === "cancelled" || state.phase === "ended") {
    return Object.freeze({ state: cloneTransitionState(state), events: Object.freeze([]) });
  }
  let frame: Readonly<ProviderWireFrame>;
  try {
    frame = validateProviderWireFrame(frameInput);
  } catch {
    return protocolTransition(state);
  }
  if (frame.sequence !== state.nextWireSequence) return protocolTransition(state);
  if (state.phase === "awaiting_response") {
    if (frame.kind !== "response_start") return protocolTransition(state);
    if (frame.status !== 200) return failureTransition(state, mapStatusFailure(frame.status, frame.publicHeaders));
    const contentType = frame.publicHeaders.find((header) => header.name === "content-type")?.value;
    if (!isAcceptedEventStreamContentType(contentType)) return protocolTransition(state);
    const next = freezeState({
      ...state,
      phase: "streaming",
      nextWireSequence: state.nextWireSequence + 1,
      startedSeen: true,
      pendingBytes: new Uint8Array(),
    });
    return Object.freeze({ state: next, events: Object.freeze([Object.freeze({ kind: "started" as const })]) });
  }
  if (frame.kind === "response_end") {
    if (!state.doneSeen || state.finishReason === null || state.usage === null || state.pendingBytes.byteLength !== 0) {
      return protocolTransition(state);
    }
    const next = freezeState({
      ...state,
      phase: "ended",
      nextWireSequence: state.nextWireSequence + 1,
      terminalEventEmitted: true,
      pendingBytes: new Uint8Array(),
    });
    return Object.freeze({
      state: next,
      events: Object.freeze([Object.freeze({ kind: "finished" as const, finishReason: state.finishReason })]),
    });
  }
  if (frame.kind !== "body") return protocolTransition(state);
  if (state.doneSeen) return protocolTransition(state);
  const bytes = new Uint8Array(state.pendingBytes.byteLength + frame.bytes.byteLength);
  bytes.set(state.pendingBytes, 0);
  bytes.set(frame.bytes, state.pendingBytes.byteLength);
  if (bytes.byteLength > MAX_PENDING_BYTES) return protocolTransition(state);
  const batch = parseRecordBatch(bytes, state.newline);
  if (batch === undefined) return protocolTransition(state);
  let nextState: StateData = {
    ...state,
    nextWireSequence: state.nextWireSequence + 1,
    newline: batch.newline,
    pendingBytes: new Uint8Array(batch.pendingBytes),
  };
  const events: CanonicalModelEvent[] = [];
  for (const payload of batch.payloads) {
    if (nextState.doneSeen) return protocolTransition(nextState);
    if (payload.kind === "done") {
      if (nextState.finishReason === null || nextState.doneSeen) return protocolTransition(nextState);
      const usage = nextState.usage ?? Object.freeze({
        inputTokens: null,
        outputTokens: null,
        provenance: "unknown" as const,
      });
      nextState = {
        ...nextState,
        usage,
        doneSeen: true,
        usageEmitted: true,
      };
      events.push(Object.freeze({
        kind: "usage" as const,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        provenance: usage.provenance,
      }));
      continue;
    }
    if (payload.value === undefined) return protocolTransition(nextState);
    const processed = processJsonPayload(payload.value, nextState, config);
    if (processed.failure !== null) return failureTransition(processed.state, processed.failure);
    nextState = processed.state;
    events.push(...processed.events);
  }
  if (nextState.doneSeen && nextState.pendingBytes.byteLength !== 0) return protocolTransition(nextState);
  return Object.freeze({ state: freezeState(nextState), events: Object.freeze(events) });
}

function cancelStream(
  config: InternalConfig,
  reasonInput: ProviderCancellationReason,
  stateInput: OpenAIChatStreamState,
): ProviderTransition<OpenAIChatStreamState> {
  const state = parseState(stateInput, config);
  if (state === undefined) return invalidStateTransition(config, stateInput);
  if (state.phase === "failed" || state.phase === "cancelled" || state.phase === "ended") {
    return Object.freeze({ state: cloneTransitionState(state), events: Object.freeze([]) });
  }
  if (!isCancellationReason(reasonInput)) return protocolTransition(state);
  const next = freezeState({
    ...state,
    phase: "cancelled",
    terminalEventEmitted: true,
    pendingBytes: new Uint8Array(),
    terminalFailure: null,
    terminalReason: reasonInput,
  });
  return Object.freeze({
    state: next,
    events: Object.freeze([Object.freeze({ kind: "cancelled" as const, reason: reasonInput })]),
  });
}

function finalizeStream(config: InternalConfig, stateInput: OpenAIChatStreamState): CanonicalModelResult {
  const state = parseState(stateInput, config);
  if (state === undefined) return failedResult(config, createFailure("PROTOCOL", { dispatchKnown: false }));
  if (state.phase === "failed") return failedResult(config, state.terminalFailure!, state.structuredOutputSchemaFingerprint);
  if (state.phase === "cancelled") return cancelledResult(config, state.terminalReason!, state.structuredOutputSchemaFingerprint);
  if (state.phase === "ended" && state.finishReason !== null && state.usage !== null) {
    return finishedResult(config, state.finishReason, state.usage, state.structuredOutputSchemaFingerprint);
  }
  return failedResult(config, createFailure("PROTOCOL"), state.structuredOutputSchemaFingerprint);
}

function classifyError(error: unknown): ProviderFailure {
  if (typeof error === "object" && error !== null) {
    try {
      const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
      if (code === "PROVIDER_INVALID" || code === "PROVIDER_CAPABILITY_INVALID" || code === "ATTACHMENT_MISMATCH") {
        return createFailure("PROTOCOL", { dispatchKnown: false });
      }
    } catch {
      return createFailure("UNKNOWN", { dispatchKnown: false });
    }
  }
  return createFailure("UNKNOWN", { dispatchKnown: false });
}

export function createOpenAIChatCompletionsDialectAdapter(
  dialectConfig: OpenAIChatCompletionsDialectConfig,
): ProviderAdapter<OpenAIChatStreamState> {
  const config = parseConfig(dialectConfig);
  const prepare = (input: CanonicalModelRequest): PreparedProviderCall<OpenAIChatStreamState> => {
    const request = validateCanonicalModelRequest(input);
    const body = mapRequestBody(request, config);
    const wireRequest = validateProviderWireRequest({
      routeKey: config.publicConfig.routeKey,
      method: "POST",
      publicHeaders: [{ name: "content-type", value: "application/json" }],
      body,
      bodyDigest: wireBodyDigest(body),
    });
    const state = freezeState({
      adapterRef: config.adapterRef,
      callId: request.callId,
      phase: "awaiting_response",
      nextWireSequence: 0,
      bufferedBytes: 0,
      terminalEventEmitted: false,
      configDigest: config.configDigest,
      requestBodyDigest: wireRequest.bodyDigest,
      structuredOutputSchemaFingerprint: request.structuredOutput.kind === "none"
        ? null
        : request.structuredOutput.compiledSchema.schemaFingerprint,
      providerModelName: request.providerModelName,
      responseId: null,
      newline: null,
      pendingBytes: new Uint8Array(),
      finishReason: null,
      usage: null,
      usageSeen: false,
      usageEmitted: false,
      doneSeen: false,
      startedSeen: false,
      toolCalls: Object.freeze([]),
      terminalFailure: null,
      terminalReason: null,
    });
    return Object.freeze({ request: wireRequest, state });
  };
  return Object.freeze({
    descriptor: config.descriptor,
    prepare,
    consume: (frame: ProviderWireFrame, state: OpenAIChatStreamState) => consumeFrame(config, frame, state),
    cancel: (reason: ProviderCancellationReason, state: OpenAIChatStreamState) => cancelStream(config, reason, state),
    finalize: (state: OpenAIChatStreamState) => finalizeStream(config, state),
    classify: classifyError,
  });
}
