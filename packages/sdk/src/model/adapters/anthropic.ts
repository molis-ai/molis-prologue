import type { CompiledJsonSchemaV1 } from "../../kernel/contract-schema.js";
import type { ExactRef } from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import {
  createProviderProtocolError,
  providerAdapterDescriptorDigest,
  providerAdapterRef,
  type ProviderAdapterDescriptor,
  type ProviderDigest,
  type ProviderProtocolError,
} from "../domain/provider.js";
import type {
  CanonicalModelEvent,
  CanonicalModelRequest,
  CanonicalModelResult,
  ProviderCancellationReason,
  ProviderFailure,
  ProviderMessage,
  ProviderToolDefinition,
  ProviderWireFrame,
  ProviderWireRequest,
} from "../domain/canonical-model.js";
import type {
  PreparedProviderCall,
  ProviderAdapter,
  ProviderTransition,
} from "../ports/provider-adapter.js";

export interface AnthropicToolBlockAccumulator {
  readonly index: number;
  readonly callId: string;
  readonly name: string;
  readonly argumentsText: string;
}

export interface AnthropicMessagesStreamState {
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly callId: string;
  readonly phase:
    | "awaiting_response"
    | "streaming"
    | "ended"
    | "failed"
    | "cancelled";
  readonly nextWireSequence: number;
  readonly bufferedBytes: number;
  readonly terminalEventEmitted: boolean;
  readonly stateDigest: ProviderDigest;
  readonly pendingSseBytes: Uint8Array;
  readonly newlineStyle?: "lf" | "crlf";
  readonly providerModelName: string;
  readonly messageId?: string;
  readonly messageStartSeen: boolean;
  readonly nextContentIndex: number;
  readonly activeBlock?: Readonly<
    | { readonly index: number; readonly kind: "text" }
    | ({ readonly kind: "tool_use" } & AnthropicToolBlockAccumulator)
  >;
  readonly finishReason?: "stop" | "length" | "tool_calls" | "content_filter";
  readonly usage?: Readonly<{ readonly inputTokens: number; readonly outputTokens: number }>;
  readonly messageStopSeen: boolean;
  readonly ignoredEventCount: number;
  readonly ignoredEventDigest: ProviderDigest;
  readonly outputDigest: ProviderDigest;
}

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

const IMPLEMENTATION_FINGERPRINT =
  "sha256:a0715258a70486f71853d0c22fbb3ebb2dc430babe6d50bd5a42edf5c95fffa2" as ProviderDigest;

export const ANTHROPIC_MESSAGES_V1_DESCRIPTOR: Readonly<ProviderAdapterDescriptor> = Object.freeze({
  protocolVersion: 1 as const,
  providerId: "anthropic",
  semanticVersion: "1.0.0",
  implementationFingerprint: IMPLEMENTATION_FINGERPRINT,
  capabilities: Object.freeze({
    input: Object.freeze(["text"] as const),
    streaming: true as const,
    toolCalls: true,
    nativeStructuredOutput: true,
    reasoningMetadata: false,
    options: Object.freeze({
      temperature: Object.freeze({ min: 0, max: 1 }),
      topP: Object.freeze({ min: 0, max: 1 }),
      stopSequences: Object.freeze({ maxItems: 4, maxUtf8BytesPerItem: 1024 }),
      seed: false,
      toolChoice: Object.freeze(["auto", "exact_tool", "none", "required"] as const),
      parallelToolCalls: true,
      reasoningEfforts: Object.freeze(["high", "low", "medium", "xhigh"] as const),
    }),
  }),
});

const PROTOCOL_CONFIG = Object.freeze({
  schemaVersion: 1 as const,
  routeKey: "anthropic.messages.v1",
  publicHeaders: Object.freeze([
    Object.freeze({ name: "content-type", value: "application/json" }),
  ]),
  maxBodyBytes: 1_048_576,
  stateDigestDomain: "prologue-anthropic-messages-state-v1\0",
  resultDigestDomain: "prologue-anthropic-messages-result-v1\0",
  acceptedContentTypes: Object.freeze([
    "text/event-stream",
    "text/event-stream; charset=utf-8",
  ] as const),
  newlineStyles: Object.freeze(["crlf", "lf"] as const),
  namedSseLineOrder: Object.freeze(["event", "data"] as const),
  maxIgnoredEventCount: 128,
  maxUnknownEventRecordBytes: 65_536,
  maxJsonDepth: 16,
  maxJsonNodes: 4096,
  maxContentBlocks: 128,
  maxToolArgumentBytes: 262_144,
  retryAfterMaxSeconds: 86_400,
});

const PROTOCOL_CONFIG_PROJECTION = JSON.stringify({
  schemaVersion: PROTOCOL_CONFIG.schemaVersion,
  routeKey: PROTOCOL_CONFIG.routeKey,
  publicHeaders: PROTOCOL_CONFIG.publicHeaders.map((header) => ({
    name: header.name,
    value: header.value,
  })),
  maxBodyBytes: PROTOCOL_CONFIG.maxBodyBytes,
  stateDigestDomain: PROTOCOL_CONFIG.stateDigestDomain,
  resultDigestDomain: PROTOCOL_CONFIG.resultDigestDomain,
  acceptedContentTypes: [...PROTOCOL_CONFIG.acceptedContentTypes],
  newlineStyles: [...PROTOCOL_CONFIG.newlineStyles],
  namedSseLineOrder: [...PROTOCOL_CONFIG.namedSseLineOrder],
  maxIgnoredEventCount: PROTOCOL_CONFIG.maxIgnoredEventCount,
  maxUnknownEventRecordBytes: PROTOCOL_CONFIG.maxUnknownEventRecordBytes,
  maxJsonDepth: PROTOCOL_CONFIG.maxJsonDepth,
  maxJsonNodes: PROTOCOL_CONFIG.maxJsonNodes,
  maxContentBlocks: PROTOCOL_CONFIG.maxContentBlocks,
  maxToolArgumentBytes: PROTOCOL_CONFIG.maxToolArgumentBytes,
  retryAfterMaxSeconds: PROTOCOL_CONFIG.retryAfterMaxSeconds,
});

Object.freeze(PROTOCOL_CONFIG);
deepFreeze(PROTOCOL_CONFIG as unknown as object);

const EXPECTED_ADAPTER_REF = providerAdapterRef(ANTHROPIC_MESSAGES_V1_DESCRIPTOR);
const EXPECTED_DESCRIPTOR_DIGEST = providerAdapterDescriptorDigest(ANTHROPIC_MESSAGES_V1_DESCRIPTOR);

const EMPTY_OUTPUT_DIGEST = sha256Digest(TEXT_ENCODER.encode("prologue-anthropic-output-v1\0"));
const EMPTY_IGNORED_DIGEST = sha256Digest(TEXT_ENCODER.encode("prologue-anthropic-ignored-event-v1\0"));
const EMPTY_BYTES_DIGEST = sha256Digest(new Uint8Array(0));

const KNOWN_SSE_EVENTS = new Set([
  "message_start",
  "content_block_start",
  "content_block_delta",
  "content_block_stop",
  "ping",
  "message_delta",
  "message_stop",
  "error",
]);

const UNKNOWN_EVENT_NAME = /^[a-z][a-z0-9_]{0,63}$/;
const SAFE_ID = /^[\x21-\x7e]+$/;
const TOOL_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;

const FAILURE_BRAND = Symbol.for("prologue.anthropic.messages.failure.v1");

type ClosedJson =
  | null
  | boolean
  | number
  | string
  | ClosedJson[]
  | { [key: string]: ClosedJson };

type FinishReason = "stop" | "length" | "tool_calls" | "content_filter";

type ActiveBlock =
  | { readonly index: number; readonly kind: "text" }
  | {
      readonly kind: "tool_use";
      readonly index: number;
      readonly callId: string;
      readonly name: string;
      readonly argumentsText: string;
    };

type InternalState = AnthropicMessagesStreamState & Readonly<{
  readonly terminalFailure?: ProviderFailure;
  readonly terminalReason?: ProviderCancellationReason;
  readonly rawStopReason?: string | null;
  readonly stopSequenceValue?: string | null;
  readonly associatedSchemaFingerprints: readonly ProviderDigest[];
  readonly seenToolCallIds: readonly string[];
}>;

type BrandedFailure = ProviderFailure & { readonly [FAILURE_BRAND]: true };

function deepFreeze<T extends object>(value: T): T {
  const seen = new WeakSet<object>();
  const walk = (node: object): void => {
    if (seen.has(node)) return;
    seen.add(node);
    Object.freeze(node);
    for (const key of Reflect.ownKeys(node)) {
      const child = Reflect.get(node, key);
      if (typeof child === "object" && child !== null) walk(child);
    }
  };
  walk(value);
  return value;
}

function copyBytes(input: Uint8Array): Uint8Array {
  return new Uint8Array(input);
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);
    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      if (index + 1 >= value.length) return true;
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) return true;
      index += 1;
      continue;
    }
    if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) return true;
  }
  return false;
}

function isSafeAscii(value: string, min: number, max: number): boolean {
  return !hasUnpairedSurrogate(value)
    && utf8Length(value) >= min
    && utf8Length(value) <= max
    && SAFE_ID.test(value);
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === "number"
    && Number.isFinite(value)
    && !Object.is(value, -0)
    && Number.isInteger(value)
    && Number.isSafeInteger(value);
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return isSafeInteger(value) && value >= 0;
}

function invalid(): never {
  throw createProviderProtocolError("PROVIDER_INVALID");
}

function capabilityInvalid(): never {
  throw createProviderProtocolError("PROVIDER_CAPABILITY_INVALID");
}

function compareCodeUnits(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function canonicalJson(value: ClosedJson): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value) || Object.is(value, -0)) invalid();
    return JSON.stringify(value);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) {
    let out = "[";
    for (let index = 0; index < value.length; index += 1) {
      if (index > 0) out += ",";
      out += canonicalJson(value[index]!);
    }
    return out + "]";
  }
  const keys = Object.keys(value).sort(compareCodeUnits);
  let out = "{";
  for (let index = 0; index < keys.length; index += 1) {
    if (index > 0) out += ",";
    const key = keys[index]!;
    out += JSON.stringify(key) + ":" + canonicalJson(value[key]!);
  }
  return out + "}";
}

function wireBodyDigest(body: Uint8Array): ProviderDigest {
  const prefix = TEXT_ENCODER.encode("prologue-provider-wire-body-v1\0");
  const joined = new Uint8Array(prefix.byteLength + body.byteLength);
  joined.set(prefix, 0);
  joined.set(body, prefix.byteLength);
  return sha256Digest(joined);
}

function domainDigest(domain: string, payload: string | Uint8Array): ProviderDigest {
  const domainBytes = TEXT_ENCODER.encode(domain);
  const payloadBytes = typeof payload === "string" ? TEXT_ENCODER.encode(payload) : payload;
  const joined = new Uint8Array(domainBytes.byteLength + payloadBytes.byteLength);
  joined.set(domainBytes, 0);
  joined.set(payloadBytes, domainBytes.byteLength);
  return sha256Digest(joined);
}

function appendOutputDigest(
  previous: ProviderDigest,
  kind: string,
  payload: string,
): ProviderDigest {
  return sha256Digest(
    TEXT_ENCODER.encode("prologue-anthropic-output-v1\0" + previous + "\0" + kind + "\0" + payload),
  );
}

function appendIgnoredDigest(
  previous: ProviderDigest,
  name: string,
  recordDigest: ProviderDigest,
): ProviderDigest {
  return sha256Digest(
    TEXT_ENCODER.encode(
      "prologue-anthropic-ignored-event-v1\0" + previous + "\0" + name + "\0" + recordDigest,
    ),
  );
}

function brandFailure(failure: ProviderFailure): BrandedFailure {
  const branded = Object.freeze({
    ...failure,
    [FAILURE_BRAND]: true as const,
  }) as BrandedFailure;
  return branded;
}

function isBrandedFailure(error: unknown): error is BrandedFailure {
  return typeof error === "object"
    && error !== null
    && (error as { readonly [FAILURE_BRAND]?: unknown })[FAILURE_BRAND] === true;
}

function failure(
  code: ProviderFailure["code"],
  retryEligible: boolean,
  dispatchKnown: boolean,
  extras?: Readonly<{ status?: number; retryAfterMs?: number; causeRef?: string }>,
): ProviderFailure {
  const result: {
    code: ProviderFailure["code"];
    retryEligible: boolean;
    dispatchKnown: boolean;
    status?: number;
    retryAfterMs?: number;
    causeRef?: string;
  } = { code, retryEligible, dispatchKnown };
  if (extras?.status !== undefined) result.status = extras.status;
  if (extras?.retryAfterMs !== undefined) result.retryAfterMs = extras.retryAfterMs;
  if (extras?.causeRef !== undefined) result.causeRef = extras.causeRef;
  return Object.freeze(result);
}

function protocolFailure(dispatchKnown: boolean): ProviderFailure {
  return failure("PROTOCOL", false, dispatchKnown);
}

type JsonToken =
  | { readonly kind: "null" }
  | { readonly kind: "boolean"; readonly value: boolean }
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "string"; readonly value: string }
  | { readonly kind: "begin_object" }
  | { readonly kind: "end_object" }
  | { readonly kind: "begin_array" }
  | { readonly kind: "end_array" }
  | { readonly kind: "colon" }
  | { readonly kind: "comma" };

function isJsonWhitespace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

function tokenizeStrictJson(text: string): JsonToken[] | undefined {
  const tokens: JsonToken[] = [];
  let index = 0;
  const length = text.length;
  const peek = (): number => text.charCodeAt(index);
  const advance = (): number => {
    const code = text.charCodeAt(index);
    index += 1;
    return code;
  };
  while (index < length) {
    const code = peek();
    if (isJsonWhitespace(code)) {
      index += 1;
      continue;
    }
    if (code === 0x7b) {
      tokens.push({ kind: "begin_object" });
      index += 1;
      continue;
    }
    if (code === 0x7d) {
      tokens.push({ kind: "end_object" });
      index += 1;
      continue;
    }
    if (code === 0x5b) {
      tokens.push({ kind: "begin_array" });
      index += 1;
      continue;
    }
    if (code === 0x5d) {
      tokens.push({ kind: "end_array" });
      index += 1;
      continue;
    }
    if (code === 0x3a) {
      tokens.push({ kind: "colon" });
      index += 1;
      continue;
    }
    if (code === 0x2c) {
      tokens.push({ kind: "comma" });
      index += 1;
      continue;
    }
    if (code === 0x22) {
      index += 1;
      let value = "";
      while (index < length) {
        const current = advance();
        if (current === 0x22) {
          // Validate the decoded value, not merely the source text. A lone
          // surrogate can be encoded as a legal-looking `\\uXXXX` escape.
          if (hasUnpairedSurrogate(value)) return undefined;
          tokens.push({ kind: "string", value });
          break;
        }
        if (current === 0x5c) {
          if (index >= length) return undefined;
          const escaped = advance();
          if (escaped === 0x22 || escaped === 0x5c || escaped === 0x2f) {
            value += String.fromCharCode(escaped);
            continue;
          }
          if (escaped === 0x62) {
            value += "\b";
            continue;
          }
          if (escaped === 0x66) {
            value += "\f";
            continue;
          }
          if (escaped === 0x6e) {
            value += "\n";
            continue;
          }
          if (escaped === 0x72) {
            value += "\r";
            continue;
          }
          if (escaped === 0x74) {
            value += "\t";
            continue;
          }
          if (escaped === 0x75) {
            if (index + 4 > length) return undefined;
            let codePoint = 0;
            for (let offset = 0; offset < 4; offset += 1) {
              const hex = advance();
              codePoint <<= 4;
              if (hex >= 0x30 && hex <= 0x39) codePoint |= hex - 0x30;
              else if (hex >= 0x61 && hex <= 0x66) codePoint |= hex - 0x61 + 10;
              else if (hex >= 0x41 && hex <= 0x46) codePoint |= hex - 0x41 + 10;
              else return undefined;
            }
            value += String.fromCharCode(codePoint);
            continue;
          }
          return undefined;
        }
        if (current < 0x20) return undefined;
        value += String.fromCharCode(current);
      }
      if (tokens.length === 0 || tokens[tokens.length - 1]!.kind !== "string") return undefined;
      continue;
    }
    if (code === 0x74) {
      if (text.slice(index, index + 4) !== "true") return undefined;
      tokens.push({ kind: "boolean", value: true });
      index += 4;
      continue;
    }
    if (code === 0x66) {
      if (text.slice(index, index + 5) !== "false") return undefined;
      tokens.push({ kind: "boolean", value: false });
      index += 5;
      continue;
    }
    if (code === 0x6e) {
      if (text.slice(index, index + 4) !== "null") return undefined;
      tokens.push({ kind: "null" });
      index += 4;
      continue;
    }
    if (code === 0x2d || (code >= 0x30 && code <= 0x39)) {
      const start = index;
      if (code === 0x2d) {
        index += 1;
        if (index >= length || text.charCodeAt(index) < 0x30 || text.charCodeAt(index) > 0x39) {
          return undefined;
        }
      }
      if (text.charCodeAt(index) === 0x30) {
        index += 1;
      } else {
        while (index < length && text.charCodeAt(index) >= 0x30 && text.charCodeAt(index) <= 0x39) {
          index += 1;
        }
      }
      if (index < length && text.charCodeAt(index) === 0x2e) {
        index += 1;
        if (index >= length || text.charCodeAt(index) < 0x30 || text.charCodeAt(index) > 0x39) {
          return undefined;
        }
        while (index < length && text.charCodeAt(index) >= 0x30 && text.charCodeAt(index) <= 0x39) {
          index += 1;
        }
      }
      if (index < length && (text.charCodeAt(index) === 0x65 || text.charCodeAt(index) === 0x45)) {
        index += 1;
        if (index < length && (text.charCodeAt(index) === 0x2b || text.charCodeAt(index) === 0x2d)) {
          index += 1;
        }
        if (index >= length || text.charCodeAt(index) < 0x30 || text.charCodeAt(index) > 0x39) {
          return undefined;
        }
        while (index < length && text.charCodeAt(index) >= 0x30 && text.charCodeAt(index) <= 0x39) {
          index += 1;
        }
      }
      const literal = text.slice(start, index);
      const value = Number(literal);
      if (!Number.isFinite(value) || Object.is(value, -0)) return undefined;
      if (Number.isInteger(value) && !Number.isSafeInteger(value)) return undefined;
      tokens.push({ kind: "number", value });
      continue;
    }
    return undefined;
  }
  return tokens;
}

function defineClosedJsonProperty(
  target: { [key: string]: ClosedJson },
  key: string,
  value: ClosedJson,
): void {
  // Assignment to `__proto__` invokes Object.prototype's legacy setter.
  // Defining a data property keeps every decoded JSON key as data while
  // preserving Object.prototype for the closed-object guards below.
  Object.defineProperty(target, key, {
    configurable: true,
    enumerable: true,
    value,
    writable: true,
  });
}

function parseStrictJsonValue(
  tokens: readonly JsonToken[],
  cursor: { index: number },
  depth: number,
  nodes: { count: number },
): ClosedJson | undefined {
  if (depth > PROTOCOL_CONFIG.maxJsonDepth) return undefined;
  if (nodes.count > PROTOCOL_CONFIG.maxJsonNodes) return undefined;
  const token = tokens[cursor.index];
  if (token === undefined) return undefined;
  if (token.kind === "null") {
    cursor.index += 1;
    nodes.count += 1;
    return null;
  }
  if (token.kind === "boolean") {
    cursor.index += 1;
    nodes.count += 1;
    return token.value;
  }
  if (token.kind === "number") {
    cursor.index += 1;
    nodes.count += 1;
    return token.value;
  }
  if (token.kind === "string") {
    cursor.index += 1;
    nodes.count += 1;
    return token.value;
  }
  if (token.kind === "begin_array") {
    cursor.index += 1;
    nodes.count += 1;
    const values: ClosedJson[] = [];
    if (tokens[cursor.index]?.kind === "end_array") {
      cursor.index += 1;
      return values;
    }
    while (true) {
      const value = parseStrictJsonValue(tokens, cursor, depth + 1, nodes);
      if (value === undefined || nodes.count > PROTOCOL_CONFIG.maxJsonNodes) return undefined;
      values.push(value);
      const separator = tokens[cursor.index];
      if (separator?.kind === "comma") {
        cursor.index += 1;
        continue;
      }
      if (separator?.kind === "end_array") {
        cursor.index += 1;
        return values;
      }
      return undefined;
    }
  }
  if (token.kind === "begin_object") {
    cursor.index += 1;
    nodes.count += 1;
    const result: { [key: string]: ClosedJson } = {};
    const seen = new Set<string>();
    if (tokens[cursor.index]?.kind === "end_object") {
      cursor.index += 1;
      return result;
    }
    while (true) {
      const keyToken = tokens[cursor.index];
      if (keyToken?.kind !== "string") return undefined;
      if (seen.has(keyToken.value)) return undefined;
      seen.add(keyToken.value);
      cursor.index += 1;
      if (tokens[cursor.index]?.kind !== "colon") return undefined;
      cursor.index += 1;
      const value = parseStrictJsonValue(tokens, cursor, depth + 1, nodes);
      if (value === undefined || nodes.count > PROTOCOL_CONFIG.maxJsonNodes) return undefined;
      defineClosedJsonProperty(result, keyToken.value, value);
      const separator = tokens[cursor.index];
      if (separator?.kind === "comma") {
        cursor.index += 1;
        continue;
      }
      if (separator?.kind === "end_object") {
        cursor.index += 1;
        return result;
      }
      return undefined;
    }
  }
  return undefined;
}

function parseStrictJsonObject(text: string): { [key: string]: ClosedJson } | undefined {
  if (utf8Length(text) > PROTOCOL_CONFIG.maxToolArgumentBytes) return undefined;
  if (hasUnpairedSurrogate(text)) return undefined;
  const tokens = tokenizeStrictJson(text);
  if (!tokens) return undefined;
  const cursor = { index: 0 };
  const nodes = { count: 0 };
  const value = parseStrictJsonValue(tokens, cursor, 1, nodes);
  if (value === undefined || cursor.index !== tokens.length) return undefined;
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  return value;
}

function parseStrictJsonValueRoot(text: string): ClosedJson | undefined {
  if (utf8Length(text) > PROTOCOL_CONFIG.maxUnknownEventRecordBytes) return undefined;
  if (hasUnpairedSurrogate(text)) return undefined;
  const tokens = tokenizeStrictJson(text);
  if (!tokens) return undefined;
  const cursor = { index: 0 };
  const nodes = { count: 0 };
  const value = parseStrictJsonValue(tokens, cursor, 1, nodes);
  if (value === undefined || cursor.index !== tokens.length) return undefined;
  return value;
}

function ownKeysExact(input: unknown, expected: readonly string[]): Map<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.length !== expected.length) return undefined;
    const map = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string") return undefined;
      if (!expected.includes(key)) return undefined;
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
      map.set(key, descriptor.value);
    }
    for (const key of expected) {
      if (!map.has(key)) return undefined;
    }
    return map;
  } catch {
    return undefined;
  }
}

function ownKeysClosed(input: unknown, allowed: readonly string[]): Map<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const map = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string") return undefined;
      if (!allowed.includes(key)) return undefined;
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
      map.set(key, descriptor.value);
    }
    return map;
  } catch {
    return undefined;
  }
}

function mapSchema(schema: CompiledJsonSchemaV1["schema"]): ClosedJson {
  return cloneClosed(schema as ClosedJson);
}

function cloneClosed(value: ClosedJson): ClosedJson {
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => cloneClosed(entry));
  }
  const result: { [key: string]: ClosedJson } = {};
  for (const key of Object.keys(value)) {
    defineClosedJsonProperty(result, key, cloneClosed(value[key]!));
  }
  return result;
}

function mapToolDefinitions(tools: readonly ProviderToolDefinition[]): ClosedJson[] {
  const result: ClosedJson[] = [];
  for (const tool of tools) {
    result.push({
      description: tool.description,
      input_schema: mapSchema(tool.inputSchema.schema),
      name: tool.name,
      strict: true,
    });
  }
  return result;
}

function mapToolChoice(
  request: CanonicalModelRequest,
): ClosedJson | undefined {
  const choice = request.options.toolChoice;
  const parallel = request.options.parallelToolCalls;
  if (choice === undefined) {
    if (parallel !== undefined) {
      if (request.toolDefinitions.length === 0) return capabilityInvalid();
      return {
        disable_parallel_tool_use: !parallel,
        type: "auto",
      };
    }
    return undefined;
  }
  if (choice.kind === "none") {
    if (parallel !== undefined) return capabilityInvalid();
    return { type: "none" };
  }
  if (request.toolDefinitions.length === 0) return capabilityInvalid();
  if (choice.kind === "auto") {
    if (parallel !== undefined) {
      return { disable_parallel_tool_use: !parallel, type: "auto" };
    }
    return { type: "auto" };
  }
  if (choice.kind === "required") {
    if (parallel !== undefined) {
      return { disable_parallel_tool_use: !parallel, type: "any" };
    }
    return { type: "any" };
  }
  if (choice.kind !== "exact_tool") return capabilityInvalid();
  const exactRef = choice.toolRef;
  const matches = request.toolDefinitions.filter(
    (tool) =>
      tool.toolRef.kind === exactRef.kind
      && tool.toolRef.id === exactRef.id
      && tool.toolRef.revision === exactRef.revision,
  );
  if (matches.length !== 1) return capabilityInvalid();
  const name = matches[0]!.name;
  if (parallel !== undefined) {
    return { disable_parallel_tool_use: !parallel, name, type: "tool" };
  }
  return { name, type: "tool" };
}

function mapMessages(messages: readonly ProviderMessage[]): {
  system?: ClosedJson[];
  messages: ClosedJson[];
} {
  let index = 0;
  const system: ClosedJson[] = [];
  while (index < messages.length && messages[index]!.role === "system") {
    const message = messages[index]!;
    for (const part of message.parts) {
      if (part.kind !== "text") return invalid();
      system.push({ text: part.text, type: "text" });
    }
    index += 1;
  }
  if (index >= messages.length) return invalid();
  const mapped: ClosedJson[] = [];
  let expecting: "user" | "assistant" = "user";
  while (index < messages.length) {
    const message = messages[index]!;
    if (message.role === "system") return invalid();
    if (message.role === "tool") {
      if (expecting !== "user") return invalid();
      const content: ClosedJson[] = [];
      while (index < messages.length && messages[index]!.role === "tool") {
        const toolMessage = messages[index]!;
        for (const part of toolMessage.parts) {
          if (part.kind !== "tool_result") return invalid();
          if (part.resourceRef !== undefined || part.text === undefined) return invalid();
          content.push({
            content: part.text,
            is_error: false,
            tool_use_id: part.toolCallId,
            type: "tool_result",
          });
        }
        index += 1;
      }
      if (content.length === 0) return invalid();
      mapped.push({ content, role: "user" });
      expecting = "assistant";
      continue;
    }
    if (message.role !== expecting) return invalid();
    if (message.role === "user") {
      const content: ClosedJson[] = [];
      for (const part of message.parts) {
        if (part.kind !== "text") return invalid();
        content.push({ text: part.text, type: "text" });
      }
      if (content.length === 0) return invalid();
      mapped.push({ content, role: "user" });
      expecting = "assistant";
      index += 1;
      continue;
    }
    const content: ClosedJson[] = [];
    for (const part of message.parts) {
      if (part.kind === "text") {
        content.push({ text: part.text, type: "text" });
        continue;
      }
      if (part.kind === "tool_call") {
        const parsed = parseStrictJsonObject(part.argumentsText);
        if (parsed === undefined) return invalid();
        content.push({
          id: part.toolCallId,
          input: parsed,
          name: part.name,
          type: "tool_use",
        });
        continue;
      }
      return invalid();
    }
    if (content.length === 0) return invalid();
    mapped.push({ content, role: "assistant" });
    expecting = "user";
    index += 1;
  }
  if (mapped.length === 0) return invalid();
  const first = mapped[0] as { role: string };
  const last = mapped[mapped.length - 1] as { role: string };
  if (first.role !== "user" || last.role !== "user") return invalid();
  if (system.length > 0) return { system, messages: mapped };
  return { messages: mapped };
}

function collectSchemaFingerprints(request: CanonicalModelRequest): ProviderDigest[] {
  const fingerprints: ProviderDigest[] = [];
  for (const tool of request.toolDefinitions) {
    fingerprints.push(tool.inputSchema.schemaFingerprint);
  }
  if (request.structuredOutput.kind !== "none") {
    fingerprints.push(request.structuredOutput.compiledSchema.schemaFingerprint);
  }
  return fingerprints;
}

function buildRequestBody(request: CanonicalModelRequest): Uint8Array {
  if (
    request.adapterRef.kind !== EXPECTED_ADAPTER_REF.kind
    || request.adapterRef.id !== EXPECTED_ADAPTER_REF.id
    || request.adapterRef.revision !== EXPECTED_ADAPTER_REF.revision
    || request.adapterDescriptorDigest !== EXPECTED_DESCRIPTOR_DIGEST
  ) {
    return invalid();
  }
  const maxOutputTokens = request.options.maxOutputTokens;
  if (
    maxOutputTokens === undefined
    || !isSafeInteger(maxOutputTokens)
    || maxOutputTokens < 1
    || maxOutputTokens > 2_147_483_647
  ) {
    return capabilityInvalid();
  }
  if (request.options.seed !== undefined) return capabilityInvalid();
  if (request.options.temperature !== undefined && request.options.topP !== undefined) {
    return capabilityInvalid();
  }
  if (request.options.temperature !== undefined) {
    const temperature = request.options.temperature;
    if (typeof temperature !== "number" || temperature < 0 || temperature > 1) {
      return capabilityInvalid();
    }
  }
  if (request.options.topP !== undefined) {
    const topP = request.options.topP;
    if (typeof topP !== "number" || topP < 0 || topP > 1) return capabilityInvalid();
  }
  if (request.options.stopSequences !== undefined) {
    if (request.options.stopSequences.length > 4) return capabilityInvalid();
    for (const stop of request.options.stopSequences) {
      const length = utf8Length(stop);
      if (length < 1 || length > 1024 || hasUnpairedSurrogate(stop)) return capabilityInvalid();
    }
  }
  if (request.options.reasoningEffort !== undefined) {
    const effort = request.options.reasoningEffort;
    if (effort !== "high" && effort !== "low" && effort !== "medium" && effort !== "xhigh") {
      return capabilityInvalid();
    }
  }
  const mapped = mapMessages(request.messages);
  const body: { [key: string]: ClosedJson } = {
    max_tokens: maxOutputTokens,
    messages: mapped.messages,
    model: request.providerModelName,
    stream: true,
  };
  if (mapped.system !== undefined) body.system = mapped.system;
  if (request.options.temperature !== undefined) body.temperature = request.options.temperature;
  if (request.options.topP !== undefined) body.top_p = request.options.topP;
  if (request.options.stopSequences !== undefined) {
    body.stop_sequences = [...request.options.stopSequences];
  }
  if (request.toolDefinitions.length > 0) {
    body.tools = mapToolDefinitions(request.toolDefinitions);
  }
  const toolChoice = mapToolChoice(request);
  if (toolChoice !== undefined) body.tool_choice = toolChoice;
  const outputConfig: { [key: string]: ClosedJson } = {};
  if (request.options.reasoningEffort !== undefined) {
    outputConfig.effort = request.options.reasoningEffort;
  }
  if (request.structuredOutput.kind !== "none") {
    if (!ANTHROPIC_MESSAGES_V1_DESCRIPTOR.capabilities.nativeStructuredOutput) {
      return capabilityInvalid();
    }
    outputConfig.format = {
      schema: mapSchema(request.structuredOutput.compiledSchema.schema),
      type: "json_schema",
    };
  }
  if (Object.keys(outputConfig).length > 0) body.output_config = outputConfig;
  const encoded = TEXT_ENCODER.encode(canonicalJson(body));
  if (encoded.byteLength < 1 || encoded.byteLength > PROTOCOL_CONFIG.maxBodyBytes) {
    return capabilityInvalid();
  }
  return encoded;
}

function freezeActiveBlock(block: ActiveBlock | undefined): ActiveBlock | undefined {
  if (block === undefined) return undefined;
  if (block.kind === "text") return Object.freeze({ index: block.index, kind: "text" });
  return Object.freeze({
    kind: "tool_use",
    index: block.index,
    callId: block.callId,
    name: block.name,
    argumentsText: block.argumentsText,
  });
}

function stateProjection(state: InternalState): string {
  return JSON.stringify({
    protocolConfig: PROTOCOL_CONFIG_PROJECTION,
    adapterRef: {
      kind: state.adapterRef.kind,
      id: state.adapterRef.id,
      revision: state.adapterRef.revision,
    },
    callId: state.callId,
    phase: state.phase,
    nextWireSequence: state.nextWireSequence,
    bufferedBytes: state.bufferedBytes,
    terminalEventEmitted: state.terminalEventEmitted,
    providerModelName: state.providerModelName,
    messageId: state.messageId ?? null,
    messageStartSeen: state.messageStartSeen,
    nextContentIndex: state.nextContentIndex,
    activeBlock: state.activeBlock === undefined
      ? null
      : state.activeBlock.kind === "text"
      ? { index: state.activeBlock.index, kind: "text" }
      : {
        kind: "tool_use",
        index: state.activeBlock.index,
        callId: state.activeBlock.callId,
        name: state.activeBlock.name,
        argumentsTextDigest: sha256Digest(TEXT_ENCODER.encode(state.activeBlock.argumentsText)),
      },
    finishReason: state.finishReason ?? null,
    rawStopReason: state.rawStopReason === undefined ? null : state.rawStopReason,
    stopSequenceValue: state.stopSequenceValue === undefined ? null : state.stopSequenceValue,
    usage: state.usage === undefined
      ? null
      : { inputTokens: state.usage.inputTokens, outputTokens: state.usage.outputTokens },
    messageStopSeen: state.messageStopSeen,
    ignoredEventCount: state.ignoredEventCount,
    ignoredEventDigest: state.ignoredEventDigest,
    pendingSseBytesDigest: state.pendingSseBytes.byteLength === 0
      ? EMPTY_BYTES_DIGEST
      : sha256Digest(state.pendingSseBytes),
    newlineStyle: state.newlineStyle ?? null,
    outputDigest: state.outputDigest,
    terminalFailure: state.terminalFailure === undefined
      ? null
      : {
        code: state.terminalFailure.code,
        retryEligible: state.terminalFailure.retryEligible,
        dispatchKnown: state.terminalFailure.dispatchKnown,
        status: state.terminalFailure.status ?? null,
        retryAfterMs: state.terminalFailure.retryAfterMs ?? null,
        causeRef: state.terminalFailure.causeRef ?? null,
      },
    terminalReason: state.terminalReason ?? null,
    associatedSchemaFingerprints: state.associatedSchemaFingerprints,
    seenToolCallIds: state.seenToolCallIds,
  });
}

function computeStateDigest(state: Omit<InternalState, "stateDigest">): ProviderDigest {
  return domainDigest(PROTOCOL_CONFIG.stateDigestDomain, stateProjection(state as InternalState));
}

type StateDraft = {
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly callId: string;
  readonly phase: InternalState["phase"];
  readonly nextWireSequence: number;
  readonly bufferedBytes: number;
  readonly terminalEventEmitted: boolean;
  readonly pendingSseBytes: Uint8Array;
  readonly providerModelName: string;
  readonly messageStartSeen: boolean;
  readonly nextContentIndex: number;
  readonly messageStopSeen: boolean;
  readonly ignoredEventCount: number;
  readonly ignoredEventDigest: ProviderDigest;
  readonly outputDigest: ProviderDigest;
  readonly associatedSchemaFingerprints: readonly ProviderDigest[];
  readonly seenToolCallIds: readonly string[];
  readonly newlineStyle?: "lf" | "crlf";
  readonly messageId?: string;
  readonly activeBlock?: ActiveBlock;
  readonly finishReason?: FinishReason;
  readonly usage?: Readonly<{ readonly inputTokens: number; readonly outputTokens: number }>;
  readonly terminalFailure?: ProviderFailure;
  readonly terminalReason?: ProviderCancellationReason;
  readonly rawStopReason?: string | null;
  readonly stopSequenceValue?: string | null;
};

function createState(input: StateDraft): InternalState {
  const pendingSseBytes = copyBytes(input.pendingSseBytes);
  const activeBlock = freezeActiveBlock(input.activeBlock);
  const usage = input.usage === undefined
    ? undefined
    : Object.freeze({ inputTokens: input.usage.inputTokens, outputTokens: input.usage.outputTokens });
  const terminalFailure = input.terminalFailure === undefined
    ? undefined
    : Object.freeze({ ...input.terminalFailure });
  const associatedSchemaFingerprints = Object.freeze([...input.associatedSchemaFingerprints]);
  const seenToolCallIds = Object.freeze([...input.seenToolCallIds]);
  const base: Omit<InternalState, "stateDigest"> = {
    adapterRef: Object.freeze({
      kind: input.adapterRef.kind,
      id: input.adapterRef.id,
      revision: input.adapterRef.revision,
    }),
    callId: input.callId,
    phase: input.phase,
    nextWireSequence: input.nextWireSequence,
    bufferedBytes: input.bufferedBytes,
    terminalEventEmitted: input.terminalEventEmitted,
    pendingSseBytes,
    providerModelName: input.providerModelName,
    messageStartSeen: input.messageStartSeen,
    nextContentIndex: input.nextContentIndex,
    messageStopSeen: input.messageStopSeen,
    ignoredEventCount: input.ignoredEventCount,
    ignoredEventDigest: input.ignoredEventDigest,
    outputDigest: input.outputDigest,
    associatedSchemaFingerprints,
    seenToolCallIds,
  };
  if (input.newlineStyle !== undefined) {
    (base as { newlineStyle?: "lf" | "crlf" }).newlineStyle = input.newlineStyle;
  }
  if (input.messageId !== undefined) {
    (base as { messageId?: string }).messageId = input.messageId;
  }
  if (activeBlock !== undefined) {
    (base as { activeBlock?: ActiveBlock }).activeBlock = activeBlock;
  }
  if (input.finishReason !== undefined) {
    (base as { finishReason?: FinishReason }).finishReason = input.finishReason;
  }
  if (usage !== undefined) {
    (base as { usage?: InternalState["usage"] }).usage = usage;
  }
  if (terminalFailure !== undefined) {
    (base as { terminalFailure?: ProviderFailure }).terminalFailure = terminalFailure;
  }
  if (input.terminalReason !== undefined) {
    (base as { terminalReason?: ProviderCancellationReason }).terminalReason = input.terminalReason;
  }
  if (input.rawStopReason !== undefined) {
    (base as { rawStopReason?: string | null }).rawStopReason = input.rawStopReason;
  }
  if (input.stopSequenceValue !== undefined) {
    (base as { stopSequenceValue?: string | null }).stopSequenceValue = input.stopSequenceValue;
  }
  const stateDigest = computeStateDigest(base);
  const state = Object.freeze({ ...base, stateDigest }) as InternalState;
  return state;
}

function draftFrom(state: InternalState): StateDraft {
  const draft: StateDraft = {
    adapterRef: state.adapterRef,
    callId: state.callId,
    phase: state.phase,
    nextWireSequence: state.nextWireSequence,
    bufferedBytes: state.bufferedBytes,
    terminalEventEmitted: state.terminalEventEmitted,
    pendingSseBytes: state.pendingSseBytes,
    providerModelName: state.providerModelName,
    messageStartSeen: state.messageStartSeen,
    nextContentIndex: state.nextContentIndex,
    messageStopSeen: state.messageStopSeen,
    ignoredEventCount: state.ignoredEventCount,
    ignoredEventDigest: state.ignoredEventDigest,
    outputDigest: state.outputDigest,
    associatedSchemaFingerprints: state.associatedSchemaFingerprints,
    seenToolCallIds: state.seenToolCallIds,
  };
  if (state.newlineStyle !== undefined) {
    (draft as { newlineStyle?: "lf" | "crlf" }).newlineStyle = state.newlineStyle;
  }
  if (state.messageId !== undefined) {
    (draft as { messageId?: string }).messageId = state.messageId;
  }
  if (state.activeBlock !== undefined) {
    (draft as { activeBlock?: ActiveBlock }).activeBlock = state.activeBlock;
  }
  if (state.finishReason !== undefined) {
    (draft as { finishReason?: FinishReason }).finishReason = state.finishReason;
  }
  if (state.usage !== undefined) {
    (draft as { usage?: InternalState["usage"] }).usage = state.usage;
  }
  if (state.terminalFailure !== undefined) {
    (draft as { terminalFailure?: ProviderFailure }).terminalFailure = state.terminalFailure;
  }
  if (state.terminalReason !== undefined) {
    (draft as { terminalReason?: ProviderCancellationReason }).terminalReason = state.terminalReason;
  }
  if (state.rawStopReason !== undefined) {
    (draft as { rawStopReason?: string | null }).rawStopReason = state.rawStopReason;
  }
  if (state.stopSequenceValue !== undefined) {
    (draft as { stopSequenceValue?: string | null }).stopSequenceValue = state.stopSequenceValue;
  }
  return draft;
}

function stateIsUntampered(state: AnthropicMessagesStreamState): state is InternalState {
  const candidate = state as InternalState;
  if (!(candidate.pendingSseBytes instanceof Uint8Array)) return false;
  if (!Array.isArray(candidate.associatedSchemaFingerprints) || !Array.isArray(candidate.seenToolCallIds)) {
    return false;
  }
  try {
    const pendingCopy = copyBytes(candidate.pendingSseBytes);
    const recomputed = computeStateDigest({
      adapterRef: candidate.adapterRef,
      callId: candidate.callId,
      phase: candidate.phase,
      nextWireSequence: candidate.nextWireSequence,
      bufferedBytes: candidate.bufferedBytes,
      terminalEventEmitted: candidate.terminalEventEmitted,
      pendingSseBytes: pendingCopy,
      providerModelName: candidate.providerModelName,
      messageStartSeen: candidate.messageStartSeen,
      nextContentIndex: candidate.nextContentIndex,
      messageStopSeen: candidate.messageStopSeen,
      ignoredEventCount: candidate.ignoredEventCount,
      ignoredEventDigest: candidate.ignoredEventDigest,
      outputDigest: candidate.outputDigest,
      associatedSchemaFingerprints: candidate.associatedSchemaFingerprints,
      seenToolCallIds: candidate.seenToolCallIds,
      ...(candidate.newlineStyle === undefined ? {} : { newlineStyle: candidate.newlineStyle }),
      ...(candidate.messageId === undefined ? {} : { messageId: candidate.messageId }),
      ...(candidate.activeBlock === undefined ? {} : { activeBlock: candidate.activeBlock }),
      ...(candidate.finishReason === undefined ? {} : { finishReason: candidate.finishReason }),
      ...(candidate.usage === undefined ? {} : { usage: candidate.usage }),
      ...(candidate.terminalFailure === undefined ? {} : { terminalFailure: candidate.terminalFailure }),
      ...(candidate.terminalReason === undefined ? {} : { terminalReason: candidate.terminalReason }),
      ...(candidate.rawStopReason === undefined ? {} : { rawStopReason: candidate.rawStopReason }),
      ...(candidate.stopSequenceValue === undefined ? {} : { stopSequenceValue: candidate.stopSequenceValue }),
    });
    return recomputed === candidate.stateDigest;
  } catch {
    return false;
  }
}

function emptyEvents(): readonly CanonicalModelEvent[] {
  return Object.freeze([]);
}

function transition(
  state: InternalState,
  events: readonly CanonicalModelEvent[],
): ProviderTransition<AnthropicMessagesStreamState> {
  return Object.freeze({
    state,
    events: Object.freeze([...events]),
  });
}

function failTransition(
  state: InternalState,
  failureValue: ProviderFailure,
  priorEvents: readonly CanonicalModelEvent[] = emptyEvents(),
): ProviderTransition<AnthropicMessagesStreamState> {
  if (state.terminalEventEmitted || state.phase === "failed" || state.phase === "ended" || state.phase === "cancelled") {
    return transition(state, emptyEvents());
  }
  const draft = draftFrom(state);
  const next = createState({
    ...draft,
    phase: "failed",
    terminalEventEmitted: true,
    terminalFailure: failureValue,
  });
  // clear open block on failure without writing explicit undefined under exactOptionalPropertyTypes
  const cleared = createState({
    adapterRef: next.adapterRef,
    callId: next.callId,
    phase: next.phase,
    nextWireSequence: next.nextWireSequence,
    bufferedBytes: next.bufferedBytes,
    terminalEventEmitted: next.terminalEventEmitted,
    pendingSseBytes: next.pendingSseBytes,
    providerModelName: next.providerModelName,
    messageStartSeen: next.messageStartSeen,
    nextContentIndex: next.nextContentIndex,
    messageStopSeen: next.messageStopSeen,
    ignoredEventCount: next.ignoredEventCount,
    ignoredEventDigest: next.ignoredEventDigest,
    outputDigest: next.outputDigest,
    associatedSchemaFingerprints: next.associatedSchemaFingerprints,
    seenToolCallIds: next.seenToolCallIds,
    ...(next.newlineStyle === undefined ? {} : { newlineStyle: next.newlineStyle }),
    ...(next.messageId === undefined ? {} : { messageId: next.messageId }),
    ...(next.finishReason === undefined ? {} : { finishReason: next.finishReason }),
    ...(next.usage === undefined ? {} : { usage: next.usage }),
    ...(next.terminalFailure === undefined ? {} : { terminalFailure: next.terminalFailure }),
    ...(next.terminalReason === undefined ? {} : { terminalReason: next.terminalReason }),
    ...(next.rawStopReason === undefined ? {} : { rawStopReason: next.rawStopReason }),
    ...(next.stopSequenceValue === undefined ? {} : { stopSequenceValue: next.stopSequenceValue }),
  });
  return transition(cleared, [
    ...priorEvents,
    Object.freeze({ kind: "failed", failure: failureValue }),
  ]);
}

function resultFingerprintFor(state: InternalState, terminal: string): ProviderDigest {
  const usage = state.usage === undefined
    ? "null"
    : JSON.stringify({
      inputTokens: state.usage.inputTokens,
      outputTokens: state.usage.outputTokens,
    });
  return domainDigest(
    PROTOCOL_CONFIG.resultDigestDomain,
    state.outputDigest + terminal + usage + state.ignoredEventDigest,
  );
}

function mapHttpFailure(
  status: number,
  headers: readonly Readonly<{ name: string; value: string }>[],
): ProviderFailure {
  let retryAfterMs: number | undefined;
  let retryAfterSeen = false;
  for (const header of headers) {
    if (header.name !== "retry-after") continue;
    if (retryAfterSeen) {
      retryAfterMs = undefined;
      break;
    }
    retryAfterSeen = true;
    if (/^(0|[1-9][0-9]*)$/.test(header.value)) {
      const seconds = Number(header.value);
      if (isSafeInteger(seconds) && seconds >= 0 && seconds <= PROTOCOL_CONFIG.retryAfterMaxSeconds) {
        retryAfterMs = seconds * 1000;
      }
    }
  }
  if (status === 401 || status === 403) {
    return failure("AUTH", false, true, { status });
  }
  if (status === 408) {
    return failure("TIMEOUT", true, true, {
      status,
      ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    });
  }
  if (status === 429) {
    return failure("RATE_LIMIT", true, true, {
      status,
      ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    });
  }
  if (status >= 400 && status < 500) {
    return failure("INVALID_REQUEST", false, true, { status });
  }
  if (status === 529 || (status >= 500 && status <= 599)) {
    return failure("UNAVAILABLE", true, true, {
      status,
      ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    });
  }
  return failure("PROTOCOL", false, true, { status });
}

function mapSseErrorType(type: string): ProviderFailure {
  if (type === "authentication_error") return failure("AUTH", false, true);
  if (type === "rate_limit_error") return failure("RATE_LIMIT", true, true);
  if (type === "overloaded_error" || type === "api_error") return failure("UNAVAILABLE", true, true);
  if (type === "timeout_error") return failure("TIMEOUT", true, true);
  if (
    type === "invalid_request_error"
    || type === "not_found_error"
    || type === "request_too_large"
  ) {
    return failure("INVALID_REQUEST", false, true);
  }
  return failure("UNKNOWN", false, true);
}

function mapFinishReason(raw: string): FinishReason | "refusal" | undefined {
  if (raw === "end_turn" || raw === "stop_sequence") return "stop";
  if (raw === "max_tokens" || raw === "model_context_window_exceeded") return "length";
  if (raw === "tool_use") return "tool_calls";
  if (raw === "refusal") return "refusal";
  return undefined;
}

type SseRecord = Readonly<{
  name: string;
  dataText: string;
  recordBytes: Uint8Array;
}>;

function extractSseRecords(
  pending: Uint8Array,
  newlineStyle: "lf" | "crlf" | undefined,
): {
  records: SseRecord[];
  rest: Uint8Array;
  newlineStyle: "lf" | "crlf" | undefined;
  error?: true;
} {
  const records: SseRecord[] = [];
  let offset = 0;
  let style = newlineStyle;
  while (offset < pending.byteLength) {
    let recordEnd = -1;
    let delimiterLength = 0;
    if (style === "lf" || style === undefined) {
      for (let index = offset; index + 1 < pending.byteLength; index += 1) {
        if (pending[index] === 0x0a && pending[index + 1] === 0x0a) {
          // reject CRLF-shaped double-newline mistaken as LF when CR precedes
          if (index > offset && pending[index - 1] === 0x0d) {
            return { records, rest: pending, newlineStyle: style, error: true };
          }
          recordEnd = index;
          delimiterLength = 2;
          if (style === undefined) style = "lf";
          break;
        }
      }
    }
    if (recordEnd === -1 && (style === "crlf" || style === undefined)) {
      for (let index = offset; index + 3 < pending.byteLength; index += 1) {
        if (
          pending[index] === 0x0d
          && pending[index + 1] === 0x0a
          && pending[index + 2] === 0x0d
          && pending[index + 3] === 0x0a
        ) {
          recordEnd = index;
          delimiterLength = 4;
          if (style === undefined) style = "crlf";
          break;
        }
      }
    }
    if (recordEnd === -1) break;
    const recordBytes = pending.subarray(offset, recordEnd + delimiterLength);
    const content = pending.subarray(offset, recordEnd);
    let text: string;
    try {
      text = TEXT_DECODER.decode(content);
    } catch {
      return { records, rest: pending, newlineStyle: style, error: true };
    }
    const lineSeparator = style === "crlf" ? "\r\n" : "\n";
    const lines = text.split(lineSeparator);
    if (lines.length !== 2) {
      return { records, rest: pending, newlineStyle: style, error: true };
    }
    const eventLine = lines[0]!;
    const dataLine = lines[1]!;
    if (!eventLine.startsWith("event: ") || !dataLine.startsWith("data: ")) {
      return { records, rest: pending, newlineStyle: style, error: true };
    }
    if (eventLine.includes("\r") || dataLine.includes("\r")) {
      // bare CR or mixed residual
      if (style === "lf" || eventLine.includes("\r") || dataLine.includes("\r")) {
        return { records, rest: pending, newlineStyle: style, error: true };
      }
    }
    const name = eventLine.slice("event: ".length);
    const dataText = dataLine.slice("data: ".length);
    if (name.length === 0 || dataText.length === 0) {
      return { records, rest: pending, newlineStyle: style, error: true };
    }
    records.push({
      name,
      dataText,
      recordBytes: copyBytes(recordBytes),
    });
    offset = recordEnd + delimiterLength;
  }
  // reject bare CR without LF anywhere in pending remainder when style is lf or undecided with CR-only
  if (style === "lf" || style === undefined) {
    for (let index = offset; index < pending.byteLength; index += 1) {
      if (pending[index] === 0x0d) {
        // allow if CRLF start of potential crlf record before style commits
        if (style === undefined && pending[index + 1] === 0x0a) continue;
        if (style === "lf") {
          return { records, rest: pending, newlineStyle: style, error: true };
        }
      }
    }
  }
  return {
    records,
    rest: copyBytes(pending.subarray(offset)),
    newlineStyle: style,
  };
}

function parseDataObject(dataText: string): { [key: string]: ClosedJson } | undefined {
  const value = parseStrictJsonValueRoot(dataText);
  if (value === undefined || value === null || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  return value;
}

function processSseRecord(
  state: InternalState,
  record: SseRecord,
): ProviderTransition<AnthropicMessagesStreamState> {
  if (state.phase !== "streaming" || state.messageStopSeen) {
    return failTransition(state, protocolFailure(true));
  }
  const dataObject = parseDataObject(record.dataText);
  if (dataObject === undefined) {
    return failTransition(state, protocolFailure(true));
  }
  const typeValue = dataObject.type;
  if (typeof typeValue !== "string" || typeValue !== record.name) {
    return failTransition(state, protocolFailure(true));
  }
  if (!KNOWN_SSE_EVENTS.has(record.name)) {
    if (!UNKNOWN_EVENT_NAME.test(record.name)) {
      return failTransition(state, protocolFailure(true));
    }
    if (record.recordBytes.byteLength > PROTOCOL_CONFIG.maxUnknownEventRecordBytes) {
      return failTransition(state, protocolFailure(true));
    }
    if (state.ignoredEventCount >= PROTOCOL_CONFIG.maxIgnoredEventCount) {
      return failTransition(state, protocolFailure(true));
    }
    const next = createState({
      ...state,
      ignoredEventCount: state.ignoredEventCount + 1,
      ignoredEventDigest: appendIgnoredDigest(
        state.ignoredEventDigest,
        record.name,
        sha256Digest(record.recordBytes),
      ),
    });
    return transition(next, emptyEvents());
  }

  if (record.name === "ping") {
    const keys = ownKeysExact(dataObject, ["type"]);
    if (!keys) return failTransition(state, protocolFailure(true));
    return transition(state, emptyEvents());
  }

  if (record.name === "error") {
    const keys = ownKeysExact(dataObject, ["error", "type"]);
    if (!keys) return failTransition(state, protocolFailure(true));
    const errorValue = keys.get("error");
    const errorKeys = ownKeysClosed(errorValue, ["message", "type"]);
    if (!errorKeys || !errorKeys.has("type")) {
      return failTransition(state, protocolFailure(true));
    }
    const errorType = errorKeys.get("type");
    if (typeof errorType !== "string" || !isSafeAscii(errorType, 1, 128)) {
      return failTransition(state, protocolFailure(true));
    }
    if (errorKeys.has("message")) {
      const message = errorKeys.get("message");
      if (typeof message !== "string" || utf8Length(message) > 65_536 || hasUnpairedSurrogate(message)) {
        return failTransition(state, protocolFailure(true));
      }
      // never surface message
    }
    return failTransition(state, mapSseErrorType(errorType));
  }

  if (record.name === "message_start") {
    if (state.messageStartSeen) return failTransition(state, protocolFailure(true));
    const keys = ownKeysExact(dataObject, ["message", "type"]);
    if (!keys) return failTransition(state, protocolFailure(true));
    const message = keys.get("message");
    const messageKeys = ownKeysExact(message, [
      "content",
      "id",
      "model",
      "role",
      "stop_reason",
      "stop_sequence",
      "type",
      "usage",
    ]);
    if (!messageKeys) return failTransition(state, protocolFailure(true));
    const content = messageKeys.get("content");
    const id = messageKeys.get("id");
    const model = messageKeys.get("model");
    const role = messageKeys.get("role");
    const stopReason = messageKeys.get("stop_reason");
    const stopSequence = messageKeys.get("stop_sequence");
    const messageType = messageKeys.get("type");
    if (
      !Array.isArray(content)
      || content.length !== 0
      || typeof id !== "string"
      || !isSafeAscii(id, 1, 128)
      || model !== state.providerModelName
      || role !== "assistant"
      || stopReason !== null
      || stopSequence !== null
      || messageType !== "message"
    ) {
      return failTransition(state, protocolFailure(true));
    }
    const usageKeys = ownKeysClosed(messageKeys.get("usage"), [
      "cache_creation_input_tokens",
      "cache_read_input_tokens",
      "input_tokens",
      "output_tokens",
    ]);
    if (!usageKeys || !usageKeys.has("input_tokens") || !usageKeys.has("output_tokens")) {
      return failTransition(state, protocolFailure(true));
    }
    const inputTokens = usageKeys.get("input_tokens");
    const outputTokens = usageKeys.get("output_tokens");
    if (!isNonNegativeSafeInteger(inputTokens) || !isNonNegativeSafeInteger(outputTokens)) {
      return failTransition(state, protocolFailure(true));
    }
    for (const cacheKey of ["cache_creation_input_tokens", "cache_read_input_tokens"] as const) {
      if (usageKeys.has(cacheKey)) {
        const cacheValue = usageKeys.get(cacheKey);
        if (!isNonNegativeSafeInteger(cacheValue)) {
          return failTransition(state, protocolFailure(true));
        }
      }
    }
    const next = createState({
      ...state,
      messageStartSeen: true,
      messageId: id,
      usage: { inputTokens, outputTokens },
      rawStopReason: null,
      stopSequenceValue: null,
    });
    return transition(next, emptyEvents());
  }

  if (!state.messageStartSeen) {
    return failTransition(state, protocolFailure(true));
  }

  if (record.name === "content_block_start") {
    if (state.activeBlock !== undefined) return failTransition(state, protocolFailure(true));
    const keys = ownKeysExact(dataObject, ["content_block", "index", "type"]);
    if (!keys) return failTransition(state, protocolFailure(true));
    const index = keys.get("index");
    if (!isNonNegativeSafeInteger(index) || index !== state.nextContentIndex || index >= PROTOCOL_CONFIG.maxContentBlocks) {
      return failTransition(state, protocolFailure(true));
    }
    const contentBlock = keys.get("content_block");
    const blockMap = ownKeysClosed(contentBlock, ["id", "input", "name", "text", "type"]);
    if (!blockMap || !blockMap.has("type")) return failTransition(state, protocolFailure(true));
    const blockType = blockMap.get("type");
    if (blockType === "text") {
      const textKeys = ownKeysExact(contentBlock, ["text", "type"]);
      if (!textKeys || textKeys.get("text") !== "") {
        return failTransition(state, protocolFailure(true));
      }
      const next = createState({
        ...state,
        nextContentIndex: state.nextContentIndex + 1,
        activeBlock: { index, kind: "text" },
      });
      return transition(next, emptyEvents());
    }
    if (blockType === "tool_use") {
      const toolKeys = ownKeysExact(contentBlock, ["id", "input", "name", "type"]);
      if (!toolKeys) return failTransition(state, protocolFailure(true));
      const id = toolKeys.get("id");
      const name = toolKeys.get("name");
      const input = toolKeys.get("input");
      if (
        typeof id !== "string"
        || !isSafeAscii(id, 1, 128)
        || typeof name !== "string"
        || !TOOL_NAME.test(name)
        || hasUnpairedSurrogate(name)
        || state.seenToolCallIds.includes(id)
      ) {
        return failTransition(state, protocolFailure(true));
      }
      const inputKeys = ownKeysExact(input, []);
      if (!inputKeys) return failTransition(state, protocolFailure(true));
      const next = createState({
        ...state,
        nextContentIndex: state.nextContentIndex + 1,
        activeBlock: {
          kind: "tool_use",
          index,
          callId: id,
          name,
          argumentsText: "",
        },
        seenToolCallIds: [...state.seenToolCallIds, id],
      });
      return transition(next, [
        Object.freeze({ kind: "tool_call_delta", callId: id, name }),
      ]);
    }
    return failTransition(state, protocolFailure(true));
  }

  if (record.name === "content_block_delta") {
    if (state.activeBlock === undefined) return failTransition(state, protocolFailure(true));
    const keys = ownKeysExact(dataObject, ["delta", "index", "type"]);
    if (!keys) return failTransition(state, protocolFailure(true));
    const index = keys.get("index");
    if (!isNonNegativeSafeInteger(index) || index !== state.activeBlock.index) {
      return failTransition(state, protocolFailure(true));
    }
    const delta = keys.get("delta");
    if (state.activeBlock.kind === "text") {
      const deltaKeys = ownKeysExact(delta, ["text", "type"]);
      if (!deltaKeys || deltaKeys.get("type") !== "text_delta") {
        return failTransition(state, protocolFailure(true));
      }
      const text = deltaKeys.get("text");
      if (typeof text !== "string" || hasUnpairedSurrogate(text) || utf8Length(text) > 262_144) {
        return failTransition(state, protocolFailure(true));
      }
      const next = createState({
        ...state,
        outputDigest: appendOutputDigest(state.outputDigest, "text_delta", text),
      });
      return transition(next, [Object.freeze({ kind: "text_delta", text })]);
    }
    const deltaKeys = ownKeysExact(delta, ["partial_json", "type"]);
    if (!deltaKeys || deltaKeys.get("type") !== "input_json_delta") {
      return failTransition(state, protocolFailure(true));
    }
    const partial = deltaKeys.get("partial_json");
    if (typeof partial !== "string" || hasUnpairedSurrogate(partial)) {
      return failTransition(state, protocolFailure(true));
    }
    const nextArguments = state.activeBlock.argumentsText + partial;
    if (utf8Length(nextArguments) > PROTOCOL_CONFIG.maxToolArgumentBytes) {
      return failTransition(state, protocolFailure(true));
    }
    const next = createState({
      ...state,
      activeBlock: {
        kind: "tool_use",
        index: state.activeBlock.index,
        callId: state.activeBlock.callId,
        name: state.activeBlock.name,
        argumentsText: nextArguments,
      },
      outputDigest: appendOutputDigest(state.outputDigest, "tool_args", partial),
    });
    return transition(next, [
      Object.freeze({
        kind: "tool_call_delta",
        callId: state.activeBlock.callId,
        argumentsText: partial,
      }),
    ]);
  }

  if (record.name === "content_block_stop") {
    if (state.activeBlock === undefined) return failTransition(state, protocolFailure(true));
    const keys = ownKeysExact(dataObject, ["index", "type"]);
    if (!keys) return failTransition(state, protocolFailure(true));
    const index = keys.get("index");
    if (!isNonNegativeSafeInteger(index) || index !== state.activeBlock.index) {
      return failTransition(state, protocolFailure(true));
    }
    if (state.activeBlock.kind === "tool_use") {
      const parsed = parseStrictJsonObject(state.activeBlock.argumentsText);
      if (parsed === undefined) {
        return failTransition(state, protocolFailure(true));
      }
    }
    const draft = draftFrom(state);
    const next = createState({
      adapterRef: draft.adapterRef,
      callId: draft.callId,
      phase: draft.phase,
      nextWireSequence: draft.nextWireSequence,
      bufferedBytes: draft.bufferedBytes,
      terminalEventEmitted: draft.terminalEventEmitted,
      pendingSseBytes: draft.pendingSseBytes,
      providerModelName: draft.providerModelName,
      messageStartSeen: draft.messageStartSeen,
      nextContentIndex: draft.nextContentIndex,
      messageStopSeen: draft.messageStopSeen,
      ignoredEventCount: draft.ignoredEventCount,
      ignoredEventDigest: draft.ignoredEventDigest,
      outputDigest: draft.outputDigest,
      associatedSchemaFingerprints: draft.associatedSchemaFingerprints,
      seenToolCallIds: draft.seenToolCallIds,
      ...(draft.newlineStyle === undefined ? {} : { newlineStyle: draft.newlineStyle }),
      ...(draft.messageId === undefined ? {} : { messageId: draft.messageId }),
      ...(draft.finishReason === undefined ? {} : { finishReason: draft.finishReason }),
      ...(draft.usage === undefined ? {} : { usage: draft.usage }),
      ...(draft.terminalFailure === undefined ? {} : { terminalFailure: draft.terminalFailure }),
      ...(draft.terminalReason === undefined ? {} : { terminalReason: draft.terminalReason }),
      ...(draft.rawStopReason === undefined ? {} : { rawStopReason: draft.rawStopReason }),
      ...(draft.stopSequenceValue === undefined ? {} : { stopSequenceValue: draft.stopSequenceValue }),
    });
    return transition(next, emptyEvents());
  }

  if (record.name === "message_delta") {
    const keys = ownKeysExact(dataObject, ["delta", "type", "usage"]);
    if (!keys) return failTransition(state, protocolFailure(true));
    if (state.activeBlock !== undefined) return failTransition(state, protocolFailure(true));
    const deltaKeys = ownKeysExact(keys.get("delta"), ["stop_reason", "stop_sequence"]);
    const usageKeys = ownKeysExact(keys.get("usage"), ["output_tokens"]);
    if (!deltaKeys || !usageKeys) return failTransition(state, protocolFailure(true));
    const outputTokens = usageKeys.get("output_tokens");
    if (!isNonNegativeSafeInteger(outputTokens)) {
      return failTransition(state, protocolFailure(true));
    }
    const currentOutput = state.usage?.outputTokens ?? 0;
    if (outputTokens < currentOutput) {
      return failTransition(state, protocolFailure(true));
    }
    const stopReason = deltaKeys.get("stop_reason");
    const stopSequence = deltaKeys.get("stop_sequence");
    if (stopReason !== null && typeof stopReason !== "string") {
      return failTransition(state, protocolFailure(true));
    }
    let nextFinish: FinishReason | undefined = state.finishReason;
    let nextRaw: string | null | undefined = state.rawStopReason;
    let nextStopSequence: string | null | undefined = state.stopSequenceValue;
    if (state.rawStopReason !== undefined && state.rawStopReason !== null) {
      if (stopReason !== state.rawStopReason) {
        return failTransition(state, protocolFailure(true));
      }
      if (stopSequence !== state.stopSequenceValue) {
        return failTransition(state, protocolFailure(true));
      }
    } else if (stopReason !== null) {
      const mapped = mapFinishReason(stopReason);
      if (mapped === undefined) {
        return failTransition(state, protocolFailure(true));
      }
      if (stopReason === "stop_sequence") {
        if (typeof stopSequence !== "string") {
          return failTransition(state, protocolFailure(true));
        }
        const length = utf8Length(stopSequence);
        if (length < 1 || length > 1024 || hasUnpairedSurrogate(stopSequence)) {
          return failTransition(state, protocolFailure(true));
        }
        nextStopSequence = stopSequence;
      } else if (stopSequence !== null) {
        return failTransition(state, protocolFailure(true));
      } else {
        nextStopSequence = null;
      }
      nextRaw = stopReason;
      if (mapped === "refusal") {
        nextFinish = "content_filter";
      } else {
        nextFinish = mapped;
      }
    } else if (stopSequence !== null) {
      return failTransition(state, protocolFailure(true));
    }
    const nextUsage = {
      inputTokens: state.usage?.inputTokens ?? 0,
      outputTokens,
    };
    const deltaDraft = draftFrom(state);
    const deltaStateInput: StateDraft = {
      ...deltaDraft,
      usage: nextUsage,
      ...(nextFinish === undefined ? {} : { finishReason: nextFinish }),
      ...(nextRaw === undefined ? {} : { rawStopReason: nextRaw }),
      ...(nextStopSequence === undefined ? {} : { stopSequenceValue: nextStopSequence }),
    };
    if (nextFinish === "content_filter" && nextRaw === "refusal") {
      const usageEvent = Object.freeze({
        kind: "usage" as const,
        inputTokens: nextUsage.inputTokens,
        outputTokens: nextUsage.outputTokens,
        provenance: "reported" as const,
      });
      return failTransition(
        createState(deltaStateInput),
        failure("CONTENT_FILTER", false, true),
        [usageEvent],
      );
    }
    const next = createState(deltaStateInput);
    return transition(next, emptyEvents());
  }

  if (record.name === "message_stop") {
    const keys = ownKeysExact(dataObject, ["type"]);
    if (!keys) return failTransition(state, protocolFailure(true));
    if (
      !state.messageStartSeen
      || state.activeBlock !== undefined
      || state.finishReason === undefined
      || state.finishReason === "content_filter"
      || state.messageStopSeen
      || state.usage === undefined
    ) {
      return failTransition(state, protocolFailure(true));
    }
    const next = createState({
      ...state,
      messageStopSeen: true,
    });
    return transition(next, [
      Object.freeze({
        kind: "usage",
        inputTokens: state.usage.inputTokens,
        outputTokens: state.usage.outputTokens,
        provenance: "reported",
      }),
    ]);
  }

  return failTransition(state, protocolFailure(true));
}

function utf8PrefixIsValidOrIncomplete(bytes: Uint8Array): boolean {
  let index = 0;
  while (index < bytes.byteLength) {
    const lead = bytes[index]!;
    if (lead <= 0x7f) {
      index += 1;
      continue;
    }
    let need = 0;
    if (lead >= 0xc2 && lead <= 0xdf) need = 1;
    else if (lead >= 0xe0 && lead <= 0xef) need = 2;
    else if (lead >= 0xf0 && lead <= 0xf4) need = 3;
    else return false;
    if (index + need >= bytes.byteLength) {
      // incomplete trailing sequence is ok while buffering
      for (let offset = 1; offset < bytes.byteLength - index; offset += 1) {
        const cont = bytes[index + offset]!;
        if (cont < 0x80 || cont > 0xbf) return false;
      }
      return true;
    }
    for (let offset = 1; offset <= need; offset += 1) {
      const cont = bytes[index + offset]!;
      if (cont < 0x80 || cont > 0xbf) return false;
    }
    // reject overlong / surrogate / out-of-range using TextDecoder on the complete char
    try {
      TEXT_DECODER.decode(bytes.subarray(index, index + need + 1));
    } catch {
      return false;
    }
    index += need + 1;
  }
  return true;
}

function consumeBody(
  state: InternalState,
  bytes: Uint8Array,
): ProviderTransition<AnthropicMessagesStreamState> {
  if (state.phase !== "streaming") {
    return failTransition(state, protocolFailure(true));
  }
  if (state.messageStopSeen) {
    return failTransition(state, protocolFailure(true));
  }
  const merged = new Uint8Array(state.pendingSseBytes.byteLength + bytes.byteLength);
  merged.set(state.pendingSseBytes, 0);
  merged.set(bytes, state.pendingSseBytes.byteLength);
  const bufferedBytes = state.bufferedBytes + bytes.byteLength;
  if (bufferedBytes > 1_048_576) {
    return failTransition(state, protocolFailure(true));
  }
  if (!utf8PrefixIsValidOrIncomplete(merged)) {
    return failTransition(state, protocolFailure(true));
  }
  const extracted = extractSseRecords(merged, state.newlineStyle);
  if (extracted.error) {
    return failTransition(state, protocolFailure(true));
  }
  let current = createState({
    ...state,
    pendingSseBytes: extracted.rest,
    bufferedBytes,
    nextWireSequence: state.nextWireSequence + 1,
    ...(extracted.newlineStyle === undefined ? {} : { newlineStyle: extracted.newlineStyle }),
  });
  const events: CanonicalModelEvent[] = [];
  for (const record of extracted.records) {
    const result = processSseRecord(current, record);
    events.push(...result.events);
    current = result.state as InternalState;
    if (current.terminalEventEmitted || current.phase === "failed") {
      return transition(current, events);
    }
  }
  return transition(current, events);
}

export function createAnthropicMessagesAdapter(): ProviderAdapter<AnthropicMessagesStreamState> {
  return Object.freeze({
    descriptor: ANTHROPIC_MESSAGES_V1_DESCRIPTOR,
    prepare(input: CanonicalModelRequest): PreparedProviderCall<AnthropicMessagesStreamState> {
      const body = buildRequestBody(input);
      const bodyDigest = wireBodyDigest(body);
      const request: ProviderWireRequest = Object.freeze({
        routeKey: PROTOCOL_CONFIG.routeKey,
        method: "POST",
        publicHeaders: PROTOCOL_CONFIG.publicHeaders,
        body,
        bodyDigest,
      });
      const state = createState({
        adapterRef: input.adapterRef,
        callId: input.callId,
        phase: "awaiting_response",
        nextWireSequence: 0,
        bufferedBytes: 0,
        terminalEventEmitted: false,
        pendingSseBytes: new Uint8Array(0),
        providerModelName: input.providerModelName,
        messageStartSeen: false,
        nextContentIndex: 0,
        messageStopSeen: false,
        ignoredEventCount: 0,
        ignoredEventDigest: EMPTY_IGNORED_DIGEST,
        outputDigest: EMPTY_OUTPUT_DIGEST,
        associatedSchemaFingerprints: collectSchemaFingerprints(input),
        seenToolCallIds: [],
      });
      return Object.freeze({ request, state });
    },
    consume(
      frame: ProviderWireFrame,
      state: AnthropicMessagesStreamState,
    ): ProviderTransition<AnthropicMessagesStreamState> {
      if (!stateIsUntampered(state)) {
        const internal = state as InternalState;
        if (internal.terminalEventEmitted) return transition(internal, emptyEvents());
        return failTransition(
          createState({
            adapterRef: state.adapterRef,
            callId: state.callId,
            phase: state.phase === "ended" || state.phase === "failed" || state.phase === "cancelled"
              ? state.phase
              : "streaming",
            nextWireSequence: state.nextWireSequence,
            bufferedBytes: state.bufferedBytes,
            terminalEventEmitted: false,
            pendingSseBytes: state.pendingSseBytes instanceof Uint8Array
              ? copyBytes(state.pendingSseBytes)
              : new Uint8Array(0),
            providerModelName: state.providerModelName,
            messageStartSeen: state.messageStartSeen,
            nextContentIndex: state.nextContentIndex,
            messageStopSeen: state.messageStopSeen,
            ignoredEventCount: state.ignoredEventCount,
            ignoredEventDigest: state.ignoredEventDigest,
            outputDigest: state.outputDigest,
            associatedSchemaFingerprints: (state as InternalState).associatedSchemaFingerprints
              ?? Object.freeze([]),
            seenToolCallIds: (state as InternalState).seenToolCallIds ?? Object.freeze([]),
          }),
          protocolFailure(true),
        );
      }
      const current = state as InternalState;
      if (current.phase === "ended" || current.phase === "failed" || current.phase === "cancelled") {
        return transition(current, emptyEvents());
      }
      if (frame.sequence !== current.nextWireSequence) {
        return failTransition(current, protocolFailure(true));
      }
      if (current.phase === "awaiting_response") {
        if (frame.kind !== "response_start") {
          return failTransition(current, protocolFailure(true));
        }
        if (frame.status !== 200) {
          return failTransition(current, mapHttpFailure(frame.status, frame.publicHeaders));
        }
        if (frame.publicHeaders.length !== 1) {
          return failTransition(current, protocolFailure(true));
        }
        const contentType = frame.publicHeaders[0]!;
        if (
          contentType.name !== "content-type"
          || (
            contentType.value !== "text/event-stream"
            && contentType.value !== "text/event-stream; charset=utf-8"
          )
        ) {
          return failTransition(current, protocolFailure(true));
        }
        const next = createState({
          ...current,
          phase: "streaming",
          nextWireSequence: current.nextWireSequence + 1,
        });
        return transition(next, [Object.freeze({ kind: "started" })]);
      }
      if (frame.kind === "body") {
        const bytes = copyBytes(frame.bytes);
        return consumeBody(current, bytes);
      }
      if (frame.kind === "response_end") {
        if (!current.messageStopSeen || current.finishReason === undefined || current.finishReason === "content_filter") {
          return failTransition(current, protocolFailure(true));
        }
        if (current.pendingSseBytes.byteLength !== 0) {
          return failTransition(current, protocolFailure(true));
        }
        if (current.activeBlock !== undefined) {
          return failTransition(current, protocolFailure(true));
        }
        const finishReason = current.finishReason;
        if (finishReason !== "stop" && finishReason !== "length" && finishReason !== "tool_calls") {
          return failTransition(current, protocolFailure(true));
        }
        const next = createState({
          ...current,
          phase: "ended",
          nextWireSequence: current.nextWireSequence + 1,
          terminalEventEmitted: true,
        });
        return transition(next, [
          Object.freeze({ kind: "finished", finishReason }),
        ]);
      }
      return failTransition(current, protocolFailure(true));
    },
    cancel(
      reason: ProviderCancellationReason,
      state: AnthropicMessagesStreamState,
    ): ProviderTransition<AnthropicMessagesStreamState> {
      if (!stateIsUntampered(state)) {
        return failTransition(
          createState({
            adapterRef: state.adapterRef,
            callId: state.callId,
            phase: "streaming",
            nextWireSequence: state.nextWireSequence,
            bufferedBytes: state.bufferedBytes,
            terminalEventEmitted: false,
            pendingSseBytes: new Uint8Array(0),
            providerModelName: state.providerModelName,
            messageStartSeen: state.messageStartSeen,
            nextContentIndex: state.nextContentIndex,
            messageStopSeen: state.messageStopSeen,
            ignoredEventCount: state.ignoredEventCount,
            ignoredEventDigest: state.ignoredEventDigest,
            outputDigest: state.outputDigest,
            associatedSchemaFingerprints: Object.freeze([]),
            seenToolCallIds: Object.freeze([]),
          }),
          protocolFailure(false),
        );
      }
      const current = state as InternalState;
      if (current.terminalEventEmitted || current.phase === "ended" || current.phase === "failed" || current.phase === "cancelled") {
        return transition(current, emptyEvents());
      }
      if (
        reason !== "caller"
        && reason !== "connect_timeout"
        && reason !== "idle_timeout"
        && reason !== "total_timeout"
      ) {
        return failTransition(current, protocolFailure(false));
      }
      const next = createState({
        ...current,
        phase: "cancelled",
        terminalEventEmitted: true,
        terminalReason: reason,
      });
      return transition(next, [Object.freeze({ kind: "cancelled", reason })]);
    },
    finalize(state: AnthropicMessagesStreamState): CanonicalModelResult {
      if (!stateIsUntampered(state)) {
        const failureValue = protocolFailure(true);
        return Object.freeze({
          terminal: "failed",
          failure: failureValue,
          resultFingerprint: domainDigest(
            PROTOCOL_CONFIG.resultDigestDomain,
            "tamperedfailednull" + EMPTY_IGNORED_DIGEST,
          ),
        });
      }
      const current = state as InternalState;
      if (current.phase === "ended" && current.finishReason !== undefined) {
        const finishReason = current.finishReason;
        if (finishReason !== "stop" && finishReason !== "length" && finishReason !== "tool_calls") {
          const failureValue = protocolFailure(true);
          return Object.freeze({
            terminal: "failed",
            failure: failureValue,
            resultFingerprint: resultFingerprintFor(current, "failed"),
          });
        }
        const result: {
          terminal: "finished";
          finishReason: "stop" | "length" | "tool_calls";
          usage?: {
            inputTokens: number | null;
            outputTokens: number | null;
            provenance: "reported";
          };
          resultFingerprint: ProviderDigest;
        } = {
          terminal: "finished",
          finishReason,
          resultFingerprint: resultFingerprintFor(current, "finished"),
        };
        if (current.usage !== undefined) {
          result.usage = Object.freeze({
            inputTokens: current.usage.inputTokens,
            outputTokens: current.usage.outputTokens,
            provenance: "reported" as const,
          });
        }
        return Object.freeze(result);
      }
      if (current.phase === "cancelled") {
        return Object.freeze({
          terminal: "cancelled",
          reason: current.terminalReason ?? "caller",
          resultFingerprint: resultFingerprintFor(current, "cancelled"),
        });
      }
      const failureValue = current.terminalFailure ?? protocolFailure(current.phase === "failed");
      return Object.freeze({
        terminal: "failed",
        failure: failureValue,
        resultFingerprint: resultFingerprintFor(current, "failed"),
      });
    },
    classify(error: unknown): ProviderFailure {
      if (isBrandedFailure(error)) {
        const result: {
          code: ProviderFailure["code"];
          retryEligible: boolean;
          dispatchKnown: boolean;
          status?: number;
          retryAfterMs?: number;
          causeRef?: string;
        } = {
          code: error.code,
          retryEligible: error.retryEligible,
          dispatchKnown: error.dispatchKnown,
        };
        if (error.status !== undefined) result.status = error.status;
        if (error.retryAfterMs !== undefined) result.retryAfterMs = error.retryAfterMs;
        if (error.causeRef !== undefined) result.causeRef = error.causeRef;
        return Object.freeze(result);
      }
      if (
        typeof error === "object"
        && error !== null
        && (error as ProviderProtocolError).name === "ProviderProtocolError"
      ) {
        return failure("INVALID_REQUEST", false, false);
      }
      return failure("UNKNOWN", false, false);
    },
  });
}
