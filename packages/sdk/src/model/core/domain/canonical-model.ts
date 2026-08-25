import type { CompiledJsonSchemaV1 } from "../../../kernel/contract-schema.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import {
  createProviderProtocolError,
  type ProviderDigest,
} from "./provider.js";

export type ProviderMessagePart =
  | Readonly<{ readonly kind: "text"; readonly text: string }>
  | Readonly<{
      readonly kind: "resource";
      readonly ref: ExactRef<"result-resource">;
      readonly mediaType: string;
    }>
  | Readonly<{
      readonly kind: "tool_call";
      readonly toolCallId: string;
      readonly name: string;
      readonly argumentsText: string;
    }>
  | Readonly<{
      readonly kind: "tool_result";
      readonly toolCallId: string;
      readonly text?: string;
      readonly resourceRef?: ExactRef<"result-resource">;
    }>;

export interface ProviderMessage {
  readonly role: "system" | "user" | "assistant" | "tool";
  readonly parts: readonly ProviderMessagePart[];
}

export interface ProviderToolDefinition {
  readonly toolRef: ExactRef<"tool">;
  readonly name: string;
  readonly description: string;
  readonly inputSchema: CompiledJsonSchemaV1;
}

export type ProviderToolChoice =
  | Readonly<{ readonly kind: "auto" | "none" | "required" }>
  | Readonly<{ readonly kind: "exact_tool"; readonly toolRef: ExactRef<"tool"> }>;

export interface ProviderRequestOptions {
  readonly maxOutputTokens?: number;
  readonly temperature?: number;
  readonly topP?: number;
  readonly stopSequences?: readonly string[];
  readonly seed?: number;
  readonly toolChoice?: ProviderToolChoice;
  readonly parallelToolCalls?: boolean;
  readonly reasoningEffort?: "high" | "low" | "medium" | "minimal" | "xhigh";
}

export type ProviderStructuredOutput =
  | Readonly<{ readonly kind: "none" }>
  | Readonly<{
      readonly kind: "native_required" | "validated_json";
      readonly outputContract: ExactRef<"contract">;
      readonly compiledSchema: CompiledJsonSchemaV1;
    }>;

export interface CanonicalModelRequest {
  readonly schemaVersion: 1;
  readonly callId: string;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly adapterDescriptorDigest: ProviderDigest;
  readonly providerModelName: string;
  readonly messages: readonly ProviderMessage[];
  readonly toolDefinitions: readonly ProviderToolDefinition[];
  readonly structuredOutput: ProviderStructuredOutput;
  readonly options: ProviderRequestOptions;
  readonly modelCapabilityFingerprint: ProviderDigest;
  readonly optionResolutionFingerprint: ProviderDigest;
}

export interface ProviderWireRequest {
  readonly routeKey: string;
  readonly method: "POST";
  readonly publicHeaders: readonly Readonly<{
    readonly name: string;
    readonly value: string;
  }>[];
  readonly body: Uint8Array;
  readonly bodyDigest: ProviderDigest;
}

export type ProviderWireFrame =
  | Readonly<{
      readonly sequence: number;
      readonly kind: "response_start";
      readonly status: number;
      readonly publicHeaders: readonly Readonly<{
        readonly name: string;
        readonly value: string;
      }>[];
    }>
  | Readonly<{
      readonly sequence: number;
      readonly kind: "body";
      readonly bytes: Uint8Array;
    }>
  | Readonly<{ readonly sequence: number; readonly kind: "response_end" }>;

export interface ProviderFailure {
  readonly code:
    | "AUTH"
    | "RATE_LIMIT"
    | "INVALID_REQUEST"
    | "CONTENT_FILTER"
    | "UNAVAILABLE"
    | "TIMEOUT"
    | "PROTOCOL"
    | "UNKNOWN";
  readonly retryEligible: boolean;
  readonly dispatchKnown: boolean;
  readonly status?: number;
  readonly retryAfterMs?: number;
  readonly causeRef?: string;
}

export type ProviderCancellationReason =
  | "caller"
  | "connect_timeout"
  | "idle_timeout"
  | "total_timeout";

export type CanonicalModelEvent =
  | Readonly<{ readonly kind: "started" }>
  | Readonly<{ readonly kind: "text_delta"; readonly text: string }>
  | Readonly<{ readonly kind: "reasoning_metadata"; readonly summary: string }>
  | Readonly<{
      readonly kind: "tool_call_delta";
      readonly callId: string;
      readonly name?: string;
      readonly argumentsText?: string;
    }>
  | Readonly<{
      readonly kind: "usage";
      readonly inputTokens: number | null;
      readonly outputTokens: number | null;
      readonly provenance: "reported" | "estimated" | "unknown";
    }>
  | Readonly<{
      readonly kind: "finished";
      readonly finishReason: "stop" | "length" | "tool_calls";
    }>
  | Readonly<{ readonly kind: "failed"; readonly failure: ProviderFailure }>
  | Readonly<{ readonly kind: "cancelled"; readonly reason: ProviderCancellationReason }>;

export type CanonicalModelResult =
  | Readonly<{
      readonly terminal: "finished";
      readonly finishReason: "stop" | "length" | "tool_calls";
      readonly usage?: Readonly<{
        readonly inputTokens: number | null;
        readonly outputTokens: number | null;
        readonly provenance: "reported" | "estimated" | "unknown";
      }>;
      readonly resultFingerprint: ProviderDigest;
    }>
  | Readonly<{
      readonly terminal: "failed";
      readonly failure: ProviderFailure;
      readonly resultFingerprint: ProviderDigest;
    }>
  | Readonly<{
      readonly terminal: "cancelled";
      readonly reason: ProviderCancellationReason;
      readonly resultFingerprint: ProviderDigest;
    }>;

type ClosedJson =
  | null
  | boolean
  | number
  | string
  | readonly ClosedJson[]
  | Readonly<{ readonly [key: string]: ClosedJson }>;

const TEXT_ENCODER = new TextEncoder();
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const SAFE_ASCII_PATTERN = /^[\x21-\x7e]+$/;
const HEADER_VALUE_PATTERN = /^[\x20-\x7e]*$/;
const PROVIDER_MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const TOOL_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const ROUTE_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const HEADER_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,127}$/;
const SENSITIVE_HEADER_NAMES = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
]);
const REF_KEYS = ["kind", "id", "revision"] as const;
const COMPILED_SCHEMA_KEYS = [
  "schemaDialect",
  "schema",
  "schemaCanonicalJson",
  "schemaFingerprint",
  "metrics",
] as const;
const SCHEMA_METRIC_KEYS = [
  "canonicalBytes",
  "maxDepth",
  "nodeCount",
  "propertyDeclarationCount",
  "maxRefHops",
] as const;
const REQUEST_KEYS = [
  "schemaVersion",
  "callId",
  "adapterRef",
  "adapterDescriptorDigest",
  "providerModelName",
  "messages",
  "toolDefinitions",
  "structuredOutput",
  "options",
  "modelCapabilityFingerprint",
  "optionResolutionFingerprint",
] as const;
const MESSAGE_KEYS = ["role", "parts"] as const;
const TOOL_DEFINITION_KEYS = ["toolRef", "name", "description", "inputSchema"] as const;
const WIRE_REQUEST_KEYS = ["routeKey", "method", "publicHeaders", "body", "bodyDigest"] as const;
const WIRE_START_KEYS = ["sequence", "kind", "status", "publicHeaders"] as const;
const WIRE_BODY_KEYS = ["sequence", "kind", "bytes"] as const;
const WIRE_END_KEYS = ["sequence", "kind"] as const;
const HEADER_KEYS = ["name", "value"] as const;
const FAILURE_KEYS = ["code", "retryEligible", "dispatchKnown", "status", "retryAfterMs", "causeRef"] as const;
const FAILURE_REQUIRED_KEYS = ["code", "retryEligible", "dispatchKnown"] as const;
const OPTION_KEYS = [
  "maxOutputTokens",
  "temperature",
  "topP",
  "stopSequences",
  "seed",
  "toolChoice",
  "parallelToolCalls",
  "reasoningEffort",
] as const;
const EVENT_TERMINALS = new Set(["finished", "failed", "cancelled"]);
const RESULT_KEYS = ["terminal", "finishReason", "usage", "failure", "reason", "resultFingerprint"] as const;

function invalid(): never {
  throw createProviderProtocolError("PROVIDER_INVALID");
}

function capabilityInvalid(): never {
  throw createProviderProtocolError("PROVIDER_CAPABILITY_INVALID");
}

function preflightCanonicalGraph(input: unknown): void {
  const clone = globalThis.structuredClone;
  if (typeof clone !== "function") return invalid();
  const active = new WeakSet<object>();
  const visit = (value: unknown): void => {
    if (value === null || (typeof value !== "object" && typeof value !== "function")) return;
    if (typeof value === "function" || active.has(value)) return invalid();
    active.add(value);
    try {
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== Array.prototype) return invalid();
      for (const key of Reflect.ownKeys(value)) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor || !("value" in descriptor)) return invalid();
        visit(descriptor.value);
      }
      active.delete(value);
    } catch {
      return invalid();
    }
  };
  visit(input);
  try {
    clone(input);
  } catch {
    return invalid();
  }
}

function readClosedObject(input: unknown): Map<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(input);
    const result = new Map<string, unknown>();
    for (const key of ownKeys) {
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
  allowedKeys: readonly string[],
  requiredKeys: readonly string[],
  reject: () => never,
): Map<string, unknown> {
  const values = readClosedObject(input);
  if (!values) return reject();
  for (const key of values.keys()) {
    if (!allowedKeys.includes(key)) return reject();
  }
  for (const key of requiredKeys) {
    if (!values.has(key)) return reject();
  }
  return values;
}

function readDenseArray(input: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Array.prototype) return undefined;
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      lengthDescriptor === undefined
      || !("value" in lengthDescriptor)
      || !Number.isSafeInteger(lengthDescriptor.value)
      || lengthDescriptor.value < 0
      || lengthDescriptor.enumerable !== false
    ) {
      return undefined;
    }
    const length = lengthDescriptor.value;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== length + 1) return undefined;
    const result: unknown[] = [];
    for (const key of ownKeys) {
      if (typeof key === "symbol") return undefined;
      if (key === "length") continue;
      if (!/^(0|[1-9][0-9]*)$/.test(key)) return undefined;
      const index = Number(key);
      if (!Number.isSafeInteger(index) || index >= length) return undefined;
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
      result[index] = descriptor.value;
    }
    if (result.length !== length) return undefined;
    for (let index = 0; index < result.length; index += 1) {
      if (!Object.prototype.hasOwnProperty.call(result, index) || result[index] === undefined) return undefined;
    }
    return result;
  } catch {
    return undefined;
  }
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);
    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) return true;
      index += 1;
      continue;
    }
    if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) return true;
  }
  return false;
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isValidString(value: unknown, minimum: number, maximum: number, pattern?: RegExp): value is string {
  return typeof value === "string"
    && !hasUnpairedSurrogate(value)
    && utf8Length(value) >= minimum
    && utf8Length(value) <= maximum
    && (pattern === undefined || pattern.test(value));
}

function isSafeAscii(value: unknown, minimum: number, maximum: number): value is string {
  return isValidString(value, minimum, maximum, SAFE_ASCII_PATTERN);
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

function isDigest(value: unknown): value is ProviderDigest {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function freezeRef<K extends string>(kind: K, id: string, revision: number): ExactRef<K> {
  return Object.freeze({ kind, id, revision });
}

function parseExactRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> {
  const values = readExactObject(input, REF_KEYS, REF_KEYS, invalid);
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== expectedKind || !isValidString(id, 1, 512) || !isSafeInteger(revision) || revision < 1) {
    return invalid();
  }
  return freezeRef(expectedKind, id, revision);
}

function cloneClosedJson(input: unknown, active: WeakSet<object> = new WeakSet(), depth = 0): ClosedJson {
  if (input === null || typeof input === "boolean") return input;
  if (typeof input === "string") {
    if (!isValidString(input, 0, 8_388_608)) return invalid();
    return input;
  }
  if (typeof input === "number") {
    if (!isClosedNumber(input)) return invalid();
    return input;
  }
  if (depth > 128 || typeof input !== "object") return invalid();
  if (active.has(input)) return invalid();
  active.add(input);
  try {
    const array = readDenseArray(input);
    if (array) {
      const result = array.map((value) => cloneClosedJson(value, active, depth + 1));
      return Object.freeze(result);
    }
    const object = readClosedObject(input);
    if (!object) return invalid();
    const result: { [key: string]: ClosedJson } = {};
    for (const [key, value] of object) {
      if (!isValidString(key, 0, 8_388_608)) return invalid();
      result[key] = cloneClosedJson(value, active, depth + 1);
    }
    return Object.freeze(result);
  } finally {
    active.delete(input);
  }
}

function copyExactUint8Array(input: unknown): Uint8Array | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Uint8Array.prototype) return undefined;
    const view = input as Uint8Array;
    const ownKeys = Reflect.ownKeys(view);
    if (ownKeys.length !== view.byteLength) return undefined;
    for (let index = 0; index < view.byteLength; index += 1) {
      const key = String(index);
      const descriptor = Object.getOwnPropertyDescriptor(view, key);
      if (
        descriptor === undefined
        || descriptor.enumerable !== true
        || !("value" in descriptor)
        || descriptor.get !== undefined
        || descriptor.set !== undefined
        || typeof descriptor.value !== "number"
        || descriptor.value < 0
        || descriptor.value > 255
        || !Number.isInteger(descriptor.value)
      ) {
        return undefined;
      }
    }
    for (const key of ownKeys) {
      if (typeof key !== "string" || !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= view.byteLength) {
        return undefined;
      }
    }
    return new Uint8Array(view);
  } catch {
    return undefined;
  }
}

function parseCompiledJsonSchema(input: unknown): CompiledJsonSchemaV1 {
  const values = readExactObject(input, COMPILED_SCHEMA_KEYS, COMPILED_SCHEMA_KEYS, invalid);
  const schemaDialect = values.get("schemaDialect");
  const schemaCanonicalJson = values.get("schemaCanonicalJson");
  const schemaFingerprint = values.get("schemaFingerprint");
  if (schemaDialect !== "prologue-json-schema-2020-12@1") return invalid();
  if (!isValidString(schemaCanonicalJson, 1, 262144)) return invalid();
  if (!isDigest(schemaFingerprint)) return invalid();
  const schema = cloneClosedJson(values.get("schema"));
  if (schema === null || Array.isArray(schema) || typeof schema !== "object") return invalid();
  const metricValues = readExactObject(values.get("metrics"), SCHEMA_METRIC_KEYS, SCHEMA_METRIC_KEYS, invalid);
  const canonicalBytes = metricValues.get("canonicalBytes");
  const maxDepth = metricValues.get("maxDepth");
  const nodeCount = metricValues.get("nodeCount");
  const propertyDeclarationCount = metricValues.get("propertyDeclarationCount");
  const maxRefHops = metricValues.get("maxRefHops");
  if (
    !isSafeInteger(canonicalBytes)
    || canonicalBytes < 1
    || !isSafeInteger(maxDepth)
    || maxDepth < 1
    || !isSafeInteger(nodeCount)
    || nodeCount < 1
    || !isSafeInteger(propertyDeclarationCount)
    || propertyDeclarationCount < 0
    || !isSafeInteger(maxRefHops)
    || maxRefHops < 0
  ) {
    return invalid();
  }
  return Object.freeze({
    schemaDialect,
    schema: schema as CompiledJsonSchemaV1["schema"],
    schemaCanonicalJson,
    schemaFingerprint,
    metrics: Object.freeze({
      canonicalBytes,
      maxDepth,
      nodeCount,
      propertyDeclarationCount,
      maxRefHops,
    }),
  });
}

function parseHeaders(input: unknown): readonly Readonly<{ readonly name: string; readonly value: string }>[] {
  const values = readDenseArray(input);
  if (!values || values.length > 64) return invalid();
  const result: Array<Readonly<{ readonly name: string; readonly value: string }>> = [];
  const names = new Set<string>();
  for (const value of values) {
    const header = readExactObject(value, HEADER_KEYS, HEADER_KEYS, invalid);
    const name = header.get("name");
    const headerValue = header.get("value");
    if (
      !isValidString(name, 1, 128, HEADER_NAME_PATTERN)
      || !isValidString(headerValue, 0, 4096, HEADER_VALUE_PATTERN)
      || SENSITIVE_HEADER_NAMES.has(name)
      || names.has(name)
    ) {
      return invalid();
    }
    names.add(name);
    result.push(Object.freeze({ name, value: headerValue }));
  }
  return Object.freeze(result);
}

function parseMessagePart(
  input: unknown,
  role: ProviderMessage["role"],
  unresolvedToolCalls: Set<string>,
  resolvedToolCalls: Set<string>,
): ProviderMessagePart {
  const initial = readExactObject(
    input,
    ["kind", "text", "ref", "mediaType", "toolCallId", "name", "argumentsText", "resourceRef"],
    ["kind"],
    invalid,
  );
  const kind = initial.get("kind");
  if (kind === "text") {
    const values = readExactObject(input, ["kind", "text"], ["kind", "text"], invalid);
    const text = values.get("text");
    if (!isValidString(text, 0, 262144)) return invalid();
    return Object.freeze({ kind, text });
  }
  if (kind === "resource") {
    const values = readExactObject(input, ["kind", "ref", "mediaType"], ["kind", "ref", "mediaType"], invalid);
    const ref = parseExactRef(values.get("ref"), "result-resource");
    const mediaType = values.get("mediaType");
    if (!isSafeAscii(mediaType, 1, 256)) return invalid();
    return Object.freeze({ kind, ref, mediaType });
  }
  if (kind === "tool_call") {
    const values = readExactObject(
      input,
      ["kind", "toolCallId", "name", "argumentsText"],
      ["kind", "toolCallId", "name", "argumentsText"],
      invalid,
    );
    const toolCallId = values.get("toolCallId");
    const name = values.get("name");
    const argumentsText = values.get("argumentsText");
    if (
      role !== "assistant"
      || !isSafeAscii(toolCallId, 1, 128)
      || !isValidString(name, 1, 64, TOOL_NAME_PATTERN)
      || !isValidString(argumentsText, 0, 262144)
      || unresolvedToolCalls.has(toolCallId)
      || resolvedToolCalls.has(toolCallId)
    ) {
      return invalid();
    }
    unresolvedToolCalls.add(toolCallId);
    return Object.freeze({ kind, toolCallId, name, argumentsText });
  }
  if (kind === "tool_result") {
    const values = readExactObject(
      input,
      ["kind", "toolCallId", "text", "resourceRef"],
      ["kind", "toolCallId"],
      invalid,
    );
    const toolCallId = values.get("toolCallId");
    const hasText = values.has("text");
    const hasResource = values.has("resourceRef");
    if (
      role !== "tool"
      || !isSafeAscii(toolCallId, 1, 128)
      || hasText === hasResource
      || !unresolvedToolCalls.has(toolCallId)
      || resolvedToolCalls.has(toolCallId)
    ) {
      return invalid();
    }
    unresolvedToolCalls.delete(toolCallId);
    resolvedToolCalls.add(toolCallId);
    if (hasText) {
      const text = values.get("text");
      if (!isValidString(text, 0, 262144)) return invalid();
      return Object.freeze({ kind, toolCallId, text });
    }
    const resourceRef = parseExactRef(values.get("resourceRef"), "result-resource");
    return Object.freeze({ kind, toolCallId, resourceRef });
  }
  return invalid();
}

function parseMessages(input: unknown): readonly ProviderMessage[] {
  const values = readDenseArray(input);
  if (!values || values.length < 1 || values.length > 1024) return invalid();
  const result: ProviderMessage[] = [];
  const unresolvedToolCalls = new Set<string>();
  const resolvedToolCalls = new Set<string>();
  for (const value of values) {
    const message = readExactObject(value, MESSAGE_KEYS, MESSAGE_KEYS, invalid);
    const role = message.get("role");
    if (role !== "system" && role !== "user" && role !== "assistant" && role !== "tool") return invalid();
    const parts = readDenseArray(message.get("parts"));
    if (!parts || parts.length < 1 || parts.length > 256) return invalid();
    const parsedParts = parts.map((part) => parseMessagePart(part, role, unresolvedToolCalls, resolvedToolCalls));
    result.push(Object.freeze({ role, parts: Object.freeze(parsedParts) }));
  }
  if (unresolvedToolCalls.size !== 0) return invalid();
  return Object.freeze(result);
}

function referenceKey(ref: ExactRef<string>): string {
  return ref.kind + "\u0000" + ref.id + "\u0000" + String(ref.revision);
}

function parseToolDefinitions(input: unknown): readonly ProviderToolDefinition[] {
  const values = readDenseArray(input);
  if (!values || values.length > 1024) return invalid();
  const result: ProviderToolDefinition[] = [];
  const refs = new Set<string>();
  const names = new Set<string>();
  for (const value of values) {
    const definition = readExactObject(value, TOOL_DEFINITION_KEYS, TOOL_DEFINITION_KEYS, invalid);
    const toolRef = parseExactRef(definition.get("toolRef"), "tool");
    const name = definition.get("name");
    const description = definition.get("description");
    if (
      !isValidString(name, 1, 64, TOOL_NAME_PATTERN)
      || !isValidString(description, 0, 262144)
      || refs.has(referenceKey(toolRef))
      || names.has(name)
    ) {
      return invalid();
    }
    refs.add(referenceKey(toolRef));
    names.add(name);
    const inputSchema = parseCompiledJsonSchema(definition.get("inputSchema"));
    result.push(Object.freeze({ toolRef, name, description, inputSchema }));
  }
  return Object.freeze(result);
}

function parseToolChoice(input: unknown): ProviderToolChoice {
  const first = readExactObject(input, ["kind", "toolRef"], ["kind"], invalid);
  const kind = first.get("kind");
  if (kind === "auto" || kind === "none" || kind === "required") {
    readExactObject(input, ["kind"], ["kind"], invalid);
    return Object.freeze({ kind });
  }
  if (kind === "exact_tool") {
    const values = readExactObject(input, ["kind", "toolRef"], ["kind", "toolRef"], invalid);
    return Object.freeze({ kind, toolRef: parseExactRef(values.get("toolRef"), "tool") });
  }
  return invalid();
}

function parseOptions(input: unknown): ProviderRequestOptions {
  const values = readExactObject(input, OPTION_KEYS, [], capabilityInvalid);
  const result: {
    maxOutputTokens?: number;
    temperature?: number;
    topP?: number;
    stopSequences?: readonly string[];
    seed?: number;
    toolChoice?: ProviderToolChoice;
    parallelToolCalls?: boolean;
    reasoningEffort?: "high" | "low" | "medium" | "minimal" | "xhigh";
  } = {};
  if (values.has("maxOutputTokens")) {
    const maxOutputTokens = values.get("maxOutputTokens");
    if (!isSafeInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens > 2147483647) return capabilityInvalid();
    result.maxOutputTokens = maxOutputTokens;
  }
  if (values.has("temperature")) {
    const temperature = values.get("temperature");
    if (!isClosedNumber(temperature) || temperature < 0 || temperature > 2) return capabilityInvalid();
    result.temperature = temperature;
  }
  if (values.has("topP")) {
    const topP = values.get("topP");
    if (!isClosedNumber(topP) || topP < 0 || topP > 1) return capabilityInvalid();
    result.topP = topP;
  }
  if (values.has("stopSequences")) {
    const stopSequences = readDenseArray(values.get("stopSequences"));
    if (!stopSequences || stopSequences.length > 16) return capabilityInvalid();
    const resultStops: string[] = [];
    for (const stop of stopSequences) {
      if (!isValidString(stop, 1, 4096)) return capabilityInvalid();
      resultStops.push(stop);
    }
    result.stopSequences = Object.freeze(resultStops);
  }
  if (values.has("seed")) {
    const seed = values.get("seed");
    if (!isSafeInteger(seed)) return capabilityInvalid();
    result.seed = seed;
  }
  if (values.has("toolChoice")) result.toolChoice = parseToolChoice(values.get("toolChoice"));
  if (values.has("parallelToolCalls")) {
    const parallelToolCalls = values.get("parallelToolCalls");
    if (typeof parallelToolCalls !== "boolean") return capabilityInvalid();
    result.parallelToolCalls = parallelToolCalls;
  }
  if (values.has("reasoningEffort")) {
    const reasoningEffort = values.get("reasoningEffort");
    if (
      reasoningEffort !== "high"
      && reasoningEffort !== "low"
      && reasoningEffort !== "medium"
      && reasoningEffort !== "minimal"
      && reasoningEffort !== "xhigh"
    ) {
      return capabilityInvalid();
    }
    result.reasoningEffort = reasoningEffort;
  }
  return Object.freeze(result);
}

function parseStructuredOutput(input: unknown): ProviderStructuredOutput {
  const first = readExactObject(input, ["kind", "outputContract", "compiledSchema"], ["kind"], invalid);
  const kind = first.get("kind");
  if (kind === "none") {
    readExactObject(input, ["kind"], ["kind"], invalid);
    return Object.freeze({ kind });
  }
  if (kind !== "native_required" && kind !== "validated_json") return invalid();
  const values = readExactObject(
    input,
    ["kind", "outputContract", "compiledSchema"],
    ["kind", "outputContract", "compiledSchema"],
    invalid,
  );
  return Object.freeze({
    kind,
    outputContract: parseExactRef(values.get("outputContract"), "contract"),
    compiledSchema: parseCompiledJsonSchema(values.get("compiledSchema")),
  });
}

function wireBodyDigest(body: Uint8Array): ProviderDigest {
  const prefix = TEXT_ENCODER.encode("prologue-provider-wire-body-v1\u0000");
  const input = new Uint8Array(prefix.byteLength + body.byteLength);
  input.set(prefix, 0);
  input.set(body, prefix.byteLength);
  return sha256Digest(input);
}

export function validateCanonicalModelRequest(input: unknown): Readonly<CanonicalModelRequest> {
  const values = readExactObject(input, REQUEST_KEYS, REQUEST_KEYS, invalid);
  const schemaVersion = values.get("schemaVersion");
  const callId = values.get("callId");
  const adapterDescriptorDigest = values.get("adapterDescriptorDigest");
  const providerModelName = values.get("providerModelName");
  const modelCapabilityFingerprint = values.get("modelCapabilityFingerprint");
  const optionResolutionFingerprint = values.get("optionResolutionFingerprint");
  if (schemaVersion !== 1) return invalid();
  if (!isSafeAscii(callId, 1, 128)) return invalid();
  if (!isDigest(adapterDescriptorDigest) || !isDigest(modelCapabilityFingerprint) || !isDigest(optionResolutionFingerprint)) {
    return invalid();
  }
  if (!isValidString(providerModelName, 1, 128, PROVIDER_MODEL_PATTERN)) return invalid();
  const adapterRef = parseExactRef(values.get("adapterRef"), "provider-adapter");
  const messages = parseMessages(values.get("messages"));
  const toolDefinitions = parseToolDefinitions(values.get("toolDefinitions"));
  const structuredOutput = parseStructuredOutput(values.get("structuredOutput"));
  const options = parseOptions(values.get("options"));
  return Object.freeze({
    schemaVersion: 1,
    callId,
    adapterRef,
    adapterDescriptorDigest,
    providerModelName,
    messages,
    toolDefinitions,
    structuredOutput,
    options,
    modelCapabilityFingerprint,
    optionResolutionFingerprint,
  });
}

export function validateProviderWireRequest(input: unknown): Readonly<ProviderWireRequest> {
  const values = readExactObject(input, WIRE_REQUEST_KEYS, WIRE_REQUEST_KEYS, invalid);
  const routeKey = values.get("routeKey");
  const method = values.get("method");
  const bodyDigest = values.get("bodyDigest");
  if (!isValidString(routeKey, 1, 128, ROUTE_KEY_PATTERN) || method !== "POST" || !isDigest(bodyDigest)) {
    return invalid();
  }
  const publicHeaders = parseHeaders(values.get("publicHeaders"));
  const body = copyExactUint8Array(values.get("body"));
  if (!body || body.byteLength < 1 || body.byteLength > 1048576 || wireBodyDigest(body) !== bodyDigest) return invalid();
  return Object.freeze({ routeKey, method, publicHeaders, body, bodyDigest });
}

export function validateProviderWireFrame(input: unknown): Readonly<ProviderWireFrame> {
  const first = readExactObject(input, ["sequence", "kind", "status", "publicHeaders", "bytes"], ["sequence", "kind"], invalid);
  const sequence = first.get("sequence");
  const kind = first.get("kind");
  if (!isSafeInteger(sequence) || sequence < 0 || sequence > 2147483647) return invalid();
  if (kind === "response_start") {
    const values = readExactObject(input, WIRE_START_KEYS, WIRE_START_KEYS, invalid);
    const status = values.get("status");
    if (!isSafeInteger(status) || status < 100 || status > 599) return invalid();
    return Object.freeze({
      sequence,
      kind,
      status,
      publicHeaders: parseHeaders(values.get("publicHeaders")),
    });
  }
  if (kind === "body") {
    const values = readExactObject(input, WIRE_BODY_KEYS, WIRE_BODY_KEYS, invalid);
    const bytes = copyExactUint8Array(values.get("bytes"));
    if (!bytes || bytes.byteLength < 1 || bytes.byteLength > 65536) return invalid();
    return Object.freeze({ sequence, kind, bytes });
  }
  if (kind === "response_end") {
    readExactObject(input, WIRE_END_KEYS, WIRE_END_KEYS, invalid);
    return Object.freeze({ sequence, kind });
  }
  return invalid();
}

export function validateProviderFailure(input: unknown): Readonly<ProviderFailure> {
  const values = readExactObject(input, FAILURE_KEYS, FAILURE_REQUIRED_KEYS, invalid);
  const code = values.get("code");
  const retryEligible = values.get("retryEligible");
  const dispatchKnown = values.get("dispatchKnown");
  if (
    code !== "AUTH"
    && code !== "RATE_LIMIT"
    && code !== "INVALID_REQUEST"
    && code !== "CONTENT_FILTER"
    && code !== "UNAVAILABLE"
    && code !== "TIMEOUT"
    && code !== "PROTOCOL"
    && code !== "UNKNOWN"
  ) {
    return invalid();
  }
  if (typeof retryEligible !== "boolean" || typeof dispatchKnown !== "boolean") return invalid();
  const result: {
    code: ProviderFailure["code"];
    retryEligible: boolean;
    dispatchKnown: boolean;
    status?: number;
    retryAfterMs?: number;
    causeRef?: string;
  } = { code, retryEligible, dispatchKnown };
  if (values.has("status")) {
    const status = values.get("status");
    if (!isSafeInteger(status) || status < 100 || status > 599) return invalid();
    result.status = status;
  }
  if (values.has("retryAfterMs")) {
    const retryAfterMs = values.get("retryAfterMs");
    if (!isSafeInteger(retryAfterMs) || retryAfterMs < 0 || retryAfterMs > 2147483647) return invalid();
    result.retryAfterMs = retryAfterMs;
  }
  if (values.has("causeRef")) {
    const causeRef = values.get("causeRef");
    if (!isSafeAscii(causeRef, 1, 256)) return invalid();
    result.causeRef = causeRef;
  }
  return Object.freeze(result);
}

function parseUsage(input: Map<string, unknown>): CanonicalModelEvent {
  const inputTokens = input.get("inputTokens");
  const outputTokens = input.get("outputTokens");
  const provenance = input.get("provenance");
  const isTokenValue = (value: unknown): value is number | null =>
    value === null || (isSafeInteger(value) && value >= 0 && value <= 2147483647);
  if (
    !isTokenValue(inputTokens)
    || !isTokenValue(outputTokens)
    || (provenance !== "reported" && provenance !== "estimated" && provenance !== "unknown")
  ) {
    return invalid();
  }
  return Object.freeze({ kind: "usage", inputTokens, outputTokens, provenance });
}

function parseEvent(input: unknown): CanonicalModelEvent {
  const first = readExactObject(
    input,
    [
      "kind",
      "text",
      "summary",
      "callId",
      "name",
      "argumentsText",
      "inputTokens",
      "outputTokens",
      "provenance",
      "finishReason",
      "failure",
      "reason",
    ],
    ["kind"],
    invalid,
  );
  const kind = first.get("kind");
  if (kind === "started") {
    readExactObject(input, ["kind"], ["kind"], invalid);
    return Object.freeze({ kind });
  }
  if (kind === "text_delta") {
    const values = readExactObject(input, ["kind", "text"], ["kind", "text"], invalid);
    const text = values.get("text");
    if (!isValidString(text, 0, 262144)) return invalid();
    return Object.freeze({ kind, text });
  }
  if (kind === "reasoning_metadata") {
    const values = readExactObject(input, ["kind", "summary"], ["kind", "summary"], invalid);
    const summary = values.get("summary");
    if (!isValidString(summary, 0, 262144)) return invalid();
    return Object.freeze({ kind, summary });
  }
  if (kind === "tool_call_delta") {
    const values = readExactObject(
      input,
      ["kind", "callId", "name", "argumentsText"],
      ["kind", "callId"],
      invalid,
    );
    const callId = values.get("callId");
    const hasName = values.has("name");
    const hasArguments = values.has("argumentsText");
    if (!isSafeAscii(callId, 1, 128) || (!hasName && !hasArguments)) return invalid();
    const result: {
      kind: "tool_call_delta";
      callId: string;
      name?: string;
      argumentsText?: string;
    } = { kind, callId };
    if (hasName) {
      const name = values.get("name");
      if (!isValidString(name, 1, 64, TOOL_NAME_PATTERN)) return invalid();
      result.name = name;
    }
    if (hasArguments) {
      const argumentsText = values.get("argumentsText");
      if (!isValidString(argumentsText, 0, 262144)) return invalid();
      result.argumentsText = argumentsText;
    }
    return Object.freeze(result);
  }
  if (kind === "usage") {
    const values = readExactObject(
      input,
      ["kind", "inputTokens", "outputTokens", "provenance"],
      ["kind", "inputTokens", "outputTokens", "provenance"],
      invalid,
    );
    return parseUsage(values);
  }
  if (kind === "finished") {
    const values = readExactObject(input, ["kind", "finishReason"], ["kind", "finishReason"], invalid);
    const finishReason = values.get("finishReason");
    if (finishReason !== "stop" && finishReason !== "length" && finishReason !== "tool_calls") return invalid();
    return Object.freeze({ kind, finishReason });
  }
  if (kind === "failed") {
    const values = readExactObject(input, ["kind", "failure"], ["kind", "failure"], invalid);
    return Object.freeze({ kind, failure: validateProviderFailure(values.get("failure")) });
  }
  if (kind === "cancelled") {
    const values = readExactObject(input, ["kind", "reason"], ["kind", "reason"], invalid);
    const reason = values.get("reason");
    if (
      reason !== "caller"
      && reason !== "connect_timeout"
      && reason !== "idle_timeout"
      && reason !== "total_timeout"
    ) {
      return invalid();
    }
    return Object.freeze({ kind, reason });
  }
  return invalid();
}

export function validateCanonicalModelEvents(input: unknown): readonly CanonicalModelEvent[] {
  preflightCanonicalGraph(input);
  const values = readDenseArray(input);
  if (!values || values.length > 256) return invalid();
  const result: CanonicalModelEvent[] = [];
  let terminalSeen = false;
  for (const value of values) {
    if (terminalSeen) return invalid();
    const event = parseEvent(value);
    result.push(event);
    if (EVENT_TERMINALS.has(event.kind)) terminalSeen = true;
  }
  return Object.freeze(result);
}

export function validateCanonicalModelResult(input: unknown): Readonly<CanonicalModelResult> {
  preflightCanonicalGraph(input);
  const first = readExactObject(input, RESULT_KEYS, ["terminal", "resultFingerprint"], invalid);
  const terminal = first.get("terminal");
  const resultFingerprint = first.get("resultFingerprint");
  if (!isDigest(resultFingerprint)) return invalid();
  if (terminal === "finished") {
    const values = readExactObject(
      input,
      ["terminal", "finishReason", "usage", "resultFingerprint"],
      ["terminal", "finishReason", "resultFingerprint"],
      invalid,
    );
    const finishReason = values.get("finishReason");
    if (finishReason !== "stop" && finishReason !== "length" && finishReason !== "tool_calls") return invalid();
    if (!values.has("usage")) return Object.freeze({ terminal, finishReason, resultFingerprint });
    const usageValues = readExactObject(
      values.get("usage"),
      ["inputTokens", "outputTokens", "provenance"],
      ["inputTokens", "outputTokens", "provenance"],
      invalid,
    );
    const usageEvent = parseUsage(usageValues);
    if (usageEvent.kind !== "usage") return invalid();
    return Object.freeze({
      terminal,
      finishReason,
      usage: Object.freeze({
        inputTokens: usageEvent.inputTokens,
        outputTokens: usageEvent.outputTokens,
        provenance: usageEvent.provenance,
      }),
      resultFingerprint,
    });
  }
  if (terminal === "failed") {
    const values = readExactObject(
      input,
      ["terminal", "failure", "resultFingerprint"],
      ["terminal", "failure", "resultFingerprint"],
      invalid,
    );
    return Object.freeze({
      terminal,
      failure: validateProviderFailure(values.get("failure")),
      resultFingerprint,
    });
  }
  if (terminal === "cancelled") {
    const values = readExactObject(
      input,
      ["terminal", "reason", "resultFingerprint"],
      ["terminal", "reason", "resultFingerprint"],
      invalid,
    );
    const reason = values.get("reason");
    if (
      reason !== "caller"
      && reason !== "connect_timeout"
      && reason !== "idle_timeout"
      && reason !== "total_timeout"
    ) {
      return invalid();
    }
    return Object.freeze({ terminal, reason, resultFingerprint });
  }
  return invalid();
}
