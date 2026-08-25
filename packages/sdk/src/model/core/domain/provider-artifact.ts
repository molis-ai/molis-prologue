import type { ExactRef } from "../../../kernel/identity.js";
import { decodeExactRefV1, encodeCanonicalExactRefV1 } from "../../../kernel/core/index.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import {
  validateCanonicalModelEvents,
  validateCanonicalModelResult,
  type CanonicalModelEvent,
  type ProviderCancellationReason,
  type ProviderFailure,
} from "./canonical-model.js";
import type { ProviderDigest } from "./provider.js";

export type ProviderArtifactDigestV1 = `sha256:${string}`;

export interface ProviderArtifactIdentityV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly identityFingerprint: ProviderArtifactDigestV1;
}

export interface ProviderArtifactTextLaneV1 {
  readonly text: string;
  readonly utf8Bytes: number;
  readonly contentDigest: ProviderArtifactDigestV1;
}

export interface ProviderArtifactReasoningLaneV1 {
  readonly summaries: readonly string[];
  readonly utf8Bytes: number;
  readonly reasoningDigest: ProviderArtifactDigestV1;
}

export interface ProviderArtifactToolCallV1 {
  readonly callId: string;
  readonly name: string;
  readonly argumentsText: string;
  readonly argumentsUtf8Bytes: number;
}

export interface ProviderArtifactToolLaneV1 {
  readonly calls: readonly ProviderArtifactToolCallV1[];
  readonly argumentsUtf8Bytes: number;
  readonly toolDigest: ProviderArtifactDigestV1;
}

export interface ProviderArtifactUsageObservationV1 {
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly provenance: "reported" | "estimated" | "unknown";
}

export type ProviderArtifactUsageLaneV1 =
  | Readonly<{ readonly present: false; readonly observation?: never; readonly usageDigest: ProviderArtifactDigestV1 }>
  | Readonly<{ readonly present: true; readonly observation: ProviderArtifactUsageObservationV1; readonly usageDigest: ProviderArtifactDigestV1 }>;

export type ProviderArtifactTerminalEventV1 =
  | Readonly<{ readonly terminal: "finished"; readonly finishReason: "stop" | "length" | "tool_calls" }>
  | Readonly<{ readonly terminal: "failed"; readonly failure: Readonly<ProviderFailure> }>
  | Readonly<{ readonly terminal: "cancelled"; readonly reason: ProviderCancellationReason }>;

export interface ProviderArtifactStateV1 {
  readonly schemaVersion: 1;
  readonly identity: ProviderArtifactIdentityV1;
  readonly phase: "awaiting_start" | "streaming" | "finished" | "failed" | "cancelled";
  readonly started: boolean;
  readonly batchCount: number;
  readonly eventCount: number;
  readonly deltaCount: number;
  readonly text: ProviderArtifactTextLaneV1;
  readonly reasoning: ProviderArtifactReasoningLaneV1;
  readonly tools: ProviderArtifactToolLaneV1;
  readonly usage: ProviderArtifactUsageLaneV1;
  readonly terminal?: ProviderArtifactTerminalEventV1;
  readonly stateFingerprint: ProviderArtifactDigestV1;
}

export interface ProviderArtifactCommonV1 {
  readonly schemaVersion: 1;
  readonly identity: ProviderArtifactIdentityV1;
  readonly text: ProviderArtifactTextLaneV1;
  readonly reasoning: ProviderArtifactReasoningLaneV1;
  readonly tools: ProviderArtifactToolLaneV1;
  readonly usage: ProviderArtifactUsageLaneV1;
  readonly resultFingerprint: ProviderDigest;
  readonly terminalDigest: ProviderArtifactDigestV1;
  readonly artifactFingerprint: ProviderArtifactDigestV1;
  readonly resourceId: string;
  readonly idempotencyKey: string;
}

export type ProviderArtifactTerminalV1 =
  | Readonly<ProviderArtifactCommonV1 & { readonly terminal: "finished"; readonly finishReason: "stop" | "length" | "tool_calls" }>
  | Readonly<ProviderArtifactCommonV1 & { readonly terminal: "failed"; readonly failure: Readonly<ProviderFailure> }>
  | Readonly<ProviderArtifactCommonV1 & { readonly terminal: "cancelled"; readonly reason: ProviderCancellationReason }>;

export type ProviderArtifactFinishedV1 = Extract<ProviderArtifactTerminalV1, { readonly terminal: "finished" }>;

export interface ProviderArtifactDecoderV1 {
  create(input: unknown): ProviderArtifactStateV1;
  consume(batch: unknown, state: unknown): ProviderArtifactStateV1;
  finalize(result: unknown, state: unknown): ProviderArtifactTerminalV1;
}

export type ProviderArtifactErrorCode =
  | "PROVIDER_ARTIFACT_INVALID"
  | "PROVIDER_ARTIFACT_TOO_LARGE"
  | "RECONCILIATION_REQUIRED";

type ClosedValues = ReadonlyMap<string, unknown>;
type Phase = ProviderArtifactStateV1["phase"];
type MutableTool = { callId: string; name: string; argumentsText: string };

const ENCODER = new TextEncoder();
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const TOOL_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const SAFE_ASCII = /^[\x21-\x7e]+$/;
const MAX_BATCHES = 4_096;
const MAX_EVENTS = 8_192;
const MAX_DELTAS = 4_096;
const MAX_DELTA_TEXT_BYTES = 262_144;
const MAX_TEXT_BYTES = 1_048_576;
const MAX_REASONING_BYTES = 262_144;
const MAX_TOOL_CALLS = 128;
const MAX_TOOL_ARGUMENT_BYTES = 262_144;
const MAX_ALL_TOOL_ARGUMENT_BYTES = 1_048_576;
const GENERATED_ERRORS = new WeakSet<object>();
const SHA256_CONSTANTS = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
  0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
  0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
  0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
  0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
  0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
  0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
  0xc67178f2,
] as const;

function rotateRight(value: number, amount: number): number {
  return (value >>> amount) | (value << (32 - amount));
}

class IncrementalSha256 {
  readonly #hash: Uint32Array;
  readonly #buffer: Uint8Array;
  readonly #words: Uint32Array;
  #bufferLength: number;
  #byteLength: number;

  constructor(source?: IncrementalSha256) {
    this.#hash = source
      ? new Uint32Array(source.#hash)
      : new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    this.#buffer = source ? new Uint8Array(source.#buffer) : new Uint8Array(64);
    this.#words = new Uint32Array(64);
    this.#bufferLength = source ? source.#bufferLength : 0;
    this.#byteLength = source ? source.#byteLength : 0;
  }

  clone(): IncrementalSha256 {
    return new IncrementalSha256(this);
  }

  update(input: Uint8Array): this {
    this.#byteLength += input.byteLength;
    let offset = 0;
    if (this.#bufferLength > 0) {
      const count = Math.min(64 - this.#bufferLength, input.byteLength);
      this.#buffer.set(input.subarray(0, count), this.#bufferLength);
      this.#bufferLength += count;
      offset = count;
      if (this.#bufferLength === 64) {
        this.#compress(this.#buffer, 0);
        this.#bufferLength = 0;
      }
    }
    while (offset + 64 <= input.byteLength) {
      this.#compress(input, offset);
      offset += 64;
    }
    if (offset < input.byteLength) {
      this.#buffer.set(input.subarray(offset), 0);
      this.#bufferLength = input.byteLength - offset;
    }
    return this;
  }

  digest(): ProviderArtifactDigestV1 {
    const copy = this.clone();
    const bitLength = BigInt(copy.#byteLength) * 8n;
    copy.#buffer[copy.#bufferLength] = 0x80;
    copy.#bufferLength += 1;
    if (copy.#bufferLength > 56) {
      copy.#buffer.fill(0, copy.#bufferLength);
      copy.#compress(copy.#buffer, 0);
      copy.#buffer.fill(0);
      copy.#bufferLength = 0;
    } else {
      copy.#buffer.fill(0, copy.#bufferLength);
    }
    for (let index = 0; index < 8; index += 1) {
      copy.#buffer[63 - index] = Number((bitLength >> BigInt(index * 8)) & 0xffn);
    }
    copy.#compress(copy.#buffer, 0);
    let hex = "";
    for (const value of copy.#hash) hex += value.toString(16).padStart(8, "0");
    return `sha256:${hex}` as ProviderArtifactDigestV1;
  }

  #compress(input: Uint8Array, offset: number): void {
    const words = this.#words;
    for (let index = 0; index < 16; index += 1) {
      const byteOffset = offset + (index * 4);
      words[index] = (
        ((input[byteOffset] ?? 0) << 24)
        | ((input[byteOffset + 1] ?? 0) << 16)
        | ((input[byteOffset + 2] ?? 0) << 8)
        | (input[byteOffset + 3] ?? 0)
      ) >>> 0;
    }
    for (let index = 16; index < 64; index += 1) {
      const previous15 = words[index - 15] ?? 0;
      const previous2 = words[index - 2] ?? 0;
      const smallSigma0 = rotateRight(previous15, 7) ^ rotateRight(previous15, 18) ^ (previous15 >>> 3);
      const smallSigma1 = rotateRight(previous2, 17) ^ rotateRight(previous2, 19) ^ (previous2 >>> 10);
      words[index] = ((words[index - 16] ?? 0) + smallSigma0 + (words[index - 7] ?? 0) + smallSigma1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = this.#hash;
    for (let index = 0; index < 64; index += 1) {
      const bigSigma1 = rotateRight(e ?? 0, 6) ^ rotateRight(e ?? 0, 11) ^ rotateRight(e ?? 0, 25);
      const choose = ((e ?? 0) & (f ?? 0)) ^ (~(e ?? 0) & (g ?? 0));
      const temporary1 = ((h ?? 0) + bigSigma1 + choose + (SHA256_CONSTANTS[index] ?? 0) + (words[index] ?? 0)) >>> 0;
      const bigSigma0 = rotateRight(a ?? 0, 2) ^ rotateRight(a ?? 0, 13) ^ rotateRight(a ?? 0, 22);
      const majority = ((a ?? 0) & (b ?? 0)) ^ ((a ?? 0) & (c ?? 0)) ^ ((b ?? 0) & (c ?? 0));
      const temporary2 = (bigSigma0 + majority) >>> 0;
      h = g; g = f; f = e; e = ((d ?? 0) + temporary1) >>> 0; d = c; c = b; b = a; a = (temporary1 + temporary2) >>> 0;
    }
    this.#hash[0] = ((this.#hash[0] ?? 0) + (a ?? 0)) >>> 0;
    this.#hash[1] = ((this.#hash[1] ?? 0) + (b ?? 0)) >>> 0;
    this.#hash[2] = ((this.#hash[2] ?? 0) + (c ?? 0)) >>> 0;
    this.#hash[3] = ((this.#hash[3] ?? 0) + (d ?? 0)) >>> 0;
    this.#hash[4] = ((this.#hash[4] ?? 0) + (e ?? 0)) >>> 0;
    this.#hash[5] = ((this.#hash[5] ?? 0) + (f ?? 0)) >>> 0;
    this.#hash[6] = ((this.#hash[6] ?? 0) + (g ?? 0)) >>> 0;
    this.#hash[7] = ((this.#hash[7] ?? 0) + (h ?? 0)) >>> 0;
  }
}

type TrustedReasoningEntry = Readonly<{ summary: string; bytes: Uint8Array }>;
type TrustedToolEntry = Readonly<{
  callId: string;
  name: string;
  callIdBytes: Uint8Array;
  nameBytes: Uint8Array;
  argumentFragments: readonly Uint8Array[];
  argumentsHasher: IncrementalSha256;
  argumentsUtf8Bytes: number;
}>;
type TrustedStateContext = Readonly<{
  textHasher: IncrementalSha256;
  reasoningEntries: readonly TrustedReasoningEntry[];
  toolEntries: readonly TrustedToolEntry[];
  toolIndex: ReadonlyMap<string, number>;
}>;
const TRUSTED_STATES = new WeakMap<ProviderArtifactStateV1, TrustedStateContext>();
const EMPTY_BYTES = new Uint8Array(0);
const REASONING_TAG_BYTES = ENCODER.encode("prologue.provider-artifact.reasoning.v1\0");
const TOOLS_TAG_BYTES = ENCODER.encode("prologue.provider-artifact.tools.v1\0");

function artifactError(code: ProviderArtifactErrorCode): Error & Readonly<{
  code: ProviderArtifactErrorCode;
  retry: "never" | "after_reconcile";
  recovery: "fix_input" | "reconcile";
}> {
  const error = Object.create(Error.prototype) as Error & {
    code: ProviderArtifactErrorCode;
    retry: "never" | "after_reconcile";
    recovery: "fix_input" | "reconcile";
  };
  const reconciliation = code === "RECONCILIATION_REQUIRED";
  Object.defineProperties(error, {
    name: { value: "ProviderArtifactError", enumerable: false },
    message: { value: code, enumerable: false },
    stack: { value: undefined, enumerable: false },
    code: { value: code, enumerable: true },
    retry: { value: reconciliation ? "after_reconcile" : "never", enumerable: true },
    recovery: { value: reconciliation ? "reconcile" : "fix_input", enumerable: true },
  });
  GENERATED_ERRORS.add(error);
  return Object.freeze(error);
}

function invalid(): never {
  throw artifactError("PROVIDER_ARTIFACT_INVALID");
}

function tooLarge(): never {
  throw artifactError("PROVIDER_ARTIFACT_TOO_LARGE");
}

function preflightUnknownGraph(input: unknown): void {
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
    } catch (error) {
      if (isArtifactError(error)) throw error;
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

function readExact(input: unknown, required: readonly string[], optional: readonly string[] = []): ClosedValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const keys = Reflect.ownKeys(input);
    if (keys.length < required.length || keys.length > required.length + optional.length) return invalid();
    const values = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string" || (!required.includes(key) && !optional.includes(key))) return invalid();
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) return invalid();
      values.set(key, descriptor.value);
    }
    if (required.some((key) => !values.has(key))) return invalid();
    return values;
  } catch (error) {
    if (isArtifactError(error)) throw error;
    return invalid();
  }
}

function readArray(
  input: unknown,
  maximum: number,
  lengthOverflow: "invalid" | "too_large" = "invalid",
): readonly unknown[] {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return invalid();
    const keys = Reflect.ownKeys(input);
    if (keys.length !== input.length + 1 || !keys.includes("length")) return invalid();
    const values: unknown[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) return invalid();
      values.push(descriptor.value);
    }
    if (input.length > maximum) {
      if (lengthOverflow === "too_large") return tooLarge();
      return invalid();
    }
    return values;
  } catch (error) {
    if (isArtifactError(error)) throw error;
    return invalid();
  }
}

function isArtifactError(input: unknown): input is Readonly<{ code: ProviderArtifactErrorCode }> {
  return typeof input === "object" && input !== null && GENERATED_ERRORS.has(input);
}

function integer(input: unknown, minimum: number, maximum: number): input is number {
  return typeof input === "number" && Number.isSafeInteger(input) && !Object.is(input, -0) && input >= minimum && input <= maximum;
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) return true;
      index += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function stringValue(input: unknown, minimumBytes: number, maximumBytes: number, pattern?: RegExp): string {
  if (typeof input !== "string" || hasUnpairedSurrogate(input)) return invalid();
  const length = ENCODER.encode(input).byteLength;
  if (length < minimumBytes || length > maximumBytes || (pattern && !pattern.test(input))) return invalid();
  return input;
}

function digestValue(input: unknown): ProviderArtifactDigestV1 {
  if (typeof input !== "string" || !DIGEST.test(input)) return invalid();
  return input as ProviderArtifactDigestV1;
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") return invalid();
  return Object.freeze({ kind, id: decoded.value.id, revision: decoded.value.revision });
}

function utf8(input: string): Uint8Array {
  return ENCODER.encode(input);
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let length = 0;
  for (const part of parts) length += part.byteLength;
  const result = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}

function u32be(value: number): Uint8Array {
  if (!integer(value, 0, 0xffff_ffff)) return invalid();
  return Uint8Array.of((value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255);
}

function frame(value: Uint8Array): Uint8Array {
  return concat([u32be(value.byteLength), value]);
}

function tagged(tag: string, parts: readonly Uint8Array[]): ProviderArtifactDigestV1 {
  return sha256Digest(concat([utf8(tag), ...parts])) as ProviderArtifactDigestV1;
}

function identityDigest(
  sessionRef: ExactRef<"session">,
  operationRef: ExactRef<"operation">,
  attemptRef: ExactRef<"attempt">,
): ProviderArtifactDigestV1 {
  const session = encodeCanonicalExactRefV1(sessionRef, "session");
  const operation = encodeCanonicalExactRefV1(operationRef, "operation");
  const attempt = encodeCanonicalExactRefV1(attemptRef, "attempt");
  if (session.status !== "ok" || operation.status !== "ok" || attempt.status !== "ok") return invalid();
  return tagged("prologue.provider-artifact.identity.v1\0", [frame(session.bytes), frame(operation.bytes), frame(attempt.bytes)]);
}

function buildIdentity(
  sessionRef: ExactRef<"session">,
  operationRef: ExactRef<"operation">,
  attemptRef: ExactRef<"attempt">,
): ProviderArtifactIdentityV1 {
  return Object.freeze({
    schemaVersion: 1,
    sessionRef,
    operationRef,
    attemptRef,
    identityFingerprint: identityDigest(sessionRef, operationRef, attemptRef),
  });
}

function parseIdentity(input: unknown): ProviderArtifactIdentityV1 {
  const values = readExact(input, ["schemaVersion", "sessionRef", "operationRef", "attemptRef", "identityFingerprint"]);
  if (values.get("schemaVersion") !== 1) return invalid();
  const sessionRef = copyRef(values.get("sessionRef"), "session");
  const operationRef = copyRef(values.get("operationRef"), "operation");
  const attemptRef = copyRef(values.get("attemptRef"), "attempt");
  const identity = buildIdentity(sessionRef, operationRef, attemptRef);
  if (digestValue(values.get("identityFingerprint")) !== identity.identityFingerprint) return invalid();
  return identity;
}

function buildText(text: string): ProviderArtifactTextLaneV1 {
  const bytes = utf8(text);
  if (bytes.byteLength > MAX_TEXT_BYTES) return tooLarge();
  return Object.freeze({ text, utf8Bytes: bytes.byteLength, contentDigest: sha256Digest(bytes) as ProviderArtifactDigestV1 });
}

function buildIncrementalText(
  text: string,
  utf8Bytes: number,
  textHasher: IncrementalSha256,
): ProviderArtifactTextLaneV1 {
  if (utf8Bytes > MAX_TEXT_BYTES) return tooLarge();
  return Object.freeze({ text, utf8Bytes, contentDigest: textHasher.digest() });
}

function parseText(input: unknown): ProviderArtifactTextLaneV1 {
  const values = readExact(input, ["text", "utf8Bytes", "contentDigest"]);
  const rawText = values.get("text");
  if (typeof rawText !== "string" || hasUnpairedSurrogate(rawText)) return invalid();
  if (utf8(rawText).byteLength > MAX_TEXT_BYTES) return tooLarge();
  const text = rawText;
  const result = buildText(text);
  if (values.get("utf8Bytes") !== result.utf8Bytes || digestValue(values.get("contentDigest")) !== result.contentDigest) return invalid();
  return result;
}

function buildReasoning(summaries: readonly string[]): ProviderArtifactReasoningLaneV1 {
  let byteLength = 0;
  const parts: Uint8Array[] = [u32be(summaries.length)];
  const copy: string[] = [];
  for (const summary of summaries) {
    const bytes = utf8(summary);
    byteLength += bytes.byteLength;
    if (byteLength > MAX_REASONING_BYTES) return tooLarge();
    copy.push(summary);
    parts.push(frame(bytes));
  }
  return Object.freeze({
    summaries: Object.freeze(copy),
    utf8Bytes: byteLength,
    reasoningDigest: tagged("prologue.provider-artifact.reasoning.v1\0", parts),
  });
}

function buildIncrementalReasoning(
  summaries: readonly string[],
  entries: readonly TrustedReasoningEntry[],
  utf8Bytes: number,
): ProviderArtifactReasoningLaneV1 {
  if (summaries.length !== entries.length || utf8Bytes > MAX_REASONING_BYTES) return invalid();
  const hasher = new IncrementalSha256().update(REASONING_TAG_BYTES).update(u32be(entries.length));
  for (const entry of entries) hasher.update(u32be(entry.bytes.byteLength)).update(entry.bytes);
  return Object.freeze({
    summaries: Object.freeze([...summaries]),
    utf8Bytes,
    reasoningDigest: hasher.digest(),
  });
}

function parseReasoning(input: unknown): ProviderArtifactReasoningLaneV1 {
  const values = readExact(input, ["summaries", "utf8Bytes", "reasoningDigest"]);
  const raw = readArray(values.get("summaries"), MAX_EVENTS);
  const summaries = raw.map((value) => stringValue(value, 0, MAX_REASONING_BYTES));
  const result = buildReasoning(summaries);
  if (values.get("utf8Bytes") !== result.utf8Bytes || digestValue(values.get("reasoningDigest")) !== result.reasoningDigest) return invalid();
  return result;
}

function buildTools(tools: readonly MutableTool[]): ProviderArtifactToolLaneV1 {
  if (tools.length > MAX_TOOL_CALLS) return tooLarge();
  const calls: ProviderArtifactToolCallV1[] = [];
  const parts: Uint8Array[] = [u32be(tools.length)];
  const seen = new Set<string>();
  let total = 0;
  for (const tool of tools) {
    const callId = stringValue(tool.callId, 1, 128, SAFE_ASCII);
    const name = stringValue(tool.name, 1, 64, TOOL_NAME);
    if (typeof tool.argumentsText !== "string" || hasUnpairedSurrogate(tool.argumentsText)) return invalid();
    const argumentsText = tool.argumentsText;
    if (seen.has(callId)) return invalid();
    seen.add(callId);
    const argumentBytes = utf8(argumentsText);
    total += argumentBytes.byteLength;
    if (argumentBytes.byteLength > MAX_TOOL_ARGUMENT_BYTES || total > MAX_ALL_TOOL_ARGUMENT_BYTES) return tooLarge();
    calls.push(Object.freeze({ callId, name, argumentsText, argumentsUtf8Bytes: argumentBytes.byteLength }));
    parts.push(frame(utf8(callId)), frame(utf8(name)), frame(argumentBytes));
  }
  return Object.freeze({
    calls: Object.freeze(calls),
    argumentsUtf8Bytes: total,
    toolDigest: tagged("prologue.provider-artifact.tools.v1\0", parts),
  });
}

function buildIncrementalTools(
  tools: readonly MutableTool[],
  entries: readonly TrustedToolEntry[],
  argumentsUtf8Bytes: number,
): ProviderArtifactToolLaneV1 {
  if (tools.length !== entries.length || tools.length > MAX_TOOL_CALLS || argumentsUtf8Bytes > MAX_ALL_TOOL_ARGUMENT_BYTES) return invalid();
  const hasher = new IncrementalSha256().update(TOOLS_TAG_BYTES).update(u32be(entries.length));
  const calls: ProviderArtifactToolCallV1[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!;
    const tool = tools[index]!;
    if (entry.callId !== tool.callId || entry.name !== tool.name || entry.argumentsUtf8Bytes > MAX_TOOL_ARGUMENT_BYTES) return invalid();
    hasher.update(u32be(entry.callIdBytes.byteLength)).update(entry.callIdBytes);
    hasher.update(u32be(entry.nameBytes.byteLength)).update(entry.nameBytes);
    hasher.update(u32be(entry.argumentsUtf8Bytes));
    for (const fragment of entry.argumentFragments) hasher.update(fragment);
    calls.push(Object.freeze({
      callId: tool.callId,
      name: tool.name,
      argumentsText: tool.argumentsText,
      argumentsUtf8Bytes: entry.argumentsUtf8Bytes,
    }));
  }
  return Object.freeze({ calls: Object.freeze(calls), argumentsUtf8Bytes, toolDigest: hasher.digest() });
}

function parseTools(input: unknown): ProviderArtifactToolLaneV1 {
  const values = readExact(input, ["calls", "argumentsUtf8Bytes", "toolDigest"]);
  const calls = readArray(values.get("calls"), MAX_TOOL_CALLS, "too_large").map((raw): MutableTool => {
    const call = readExact(raw, ["callId", "name", "argumentsText", "argumentsUtf8Bytes"]);
    const rawArguments = call.get("argumentsText");
    if (typeof rawArguments !== "string" || hasUnpairedSurrogate(rawArguments)) return invalid();
    if (utf8(rawArguments).byteLength > MAX_TOOL_ARGUMENT_BYTES) return tooLarge();
    const argumentsText = rawArguments;
    if (call.get("argumentsUtf8Bytes") !== utf8(argumentsText).byteLength) return invalid();
    return {
      callId: stringValue(call.get("callId"), 1, 128, SAFE_ASCII),
      name: stringValue(call.get("name"), 1, 64, TOOL_NAME),
      argumentsText,
    };
  });
  const result = buildTools(calls);
  if (values.get("argumentsUtf8Bytes") !== result.argumentsUtf8Bytes || digestValue(values.get("toolDigest")) !== result.toolDigest) return invalid();
  return result;
}

function validToken(input: unknown): input is number | null {
  return input === null || integer(input, 0, 2_147_483_647);
}

function usageDigest(observation?: ProviderArtifactUsageObservationV1): ProviderArtifactDigestV1 {
  if (!observation) return tagged("prologue.provider-artifact.usage.v1\0", [Uint8Array.of(0)]);
  return tagged("prologue.provider-artifact.usage.v1\0", [
    Uint8Array.of(1),
    frame(utf8(observation.inputTokens === null ? "null" : String(observation.inputTokens))),
    frame(utf8(observation.outputTokens === null ? "null" : String(observation.outputTokens))),
    frame(utf8(observation.provenance)),
  ]);
}

function buildUsage(observation?: ProviderArtifactUsageObservationV1): ProviderArtifactUsageLaneV1 {
  if (!observation) return Object.freeze({ present: false, usageDigest: usageDigest() });
  const copy = Object.freeze({
    inputTokens: observation.inputTokens,
    outputTokens: observation.outputTokens,
    provenance: observation.provenance,
  });
  return Object.freeze({ present: true, observation: copy, usageDigest: usageDigest(copy) });
}

function parseUsageLane(input: unknown): ProviderArtifactUsageLaneV1 {
  const first = readExact(input, ["present", "usageDigest"], ["observation"]);
  const present = first.get("present");
  if (present === false) {
    if (first.has("observation") || first.size !== 2 || digestValue(first.get("usageDigest")) !== usageDigest()) return invalid();
    return buildUsage();
  }
  if (present !== true || !first.has("observation") || first.size !== 3) return invalid();
  const values = readExact(first.get("observation"), ["inputTokens", "outputTokens", "provenance"]);
  const inputTokens = values.get("inputTokens");
  const outputTokens = values.get("outputTokens");
  const provenance = values.get("provenance");
  if (!validToken(inputTokens) || !validToken(outputTokens) || (provenance !== "reported" && provenance !== "estimated" && provenance !== "unknown")) return invalid();
  const result = buildUsage(Object.freeze({ inputTokens, outputTokens, provenance }));
  if (digestValue(first.get("usageDigest")) !== result.usageDigest) return invalid();
  return result;
}

function copyFailure(input: unknown): Readonly<ProviderFailure> {
  const values = readExact(input, ["code", "retryEligible", "dispatchKnown"], ["status", "retryAfterMs", "causeRef"]);
  const code = values.get("code");
  const retryEligible = values.get("retryEligible");
  const dispatchKnown = values.get("dispatchKnown");
  if (!(["AUTH", "RATE_LIMIT", "INVALID_REQUEST", "CONTENT_FILTER", "UNAVAILABLE", "TIMEOUT", "PROTOCOL", "UNKNOWN"] as const).includes(code as ProviderFailure["code"])) return invalid();
  if (typeof retryEligible !== "boolean" || typeof dispatchKnown !== "boolean") return invalid();
  const result: { code: ProviderFailure["code"]; retryEligible: boolean; dispatchKnown: boolean; status?: number; retryAfterMs?: number; causeRef?: string } = {
    code: code as ProviderFailure["code"], retryEligible, dispatchKnown,
  };
  if (values.has("status")) {
    const status = values.get("status");
    if (!integer(status, 100, 599)) return invalid();
    result.status = status;
  }
  if (values.has("retryAfterMs")) {
    const retryAfterMs = values.get("retryAfterMs");
    if (!integer(retryAfterMs, 0, 2_147_483_647)) return invalid();
    result.retryAfterMs = retryAfterMs;
  }
  if (values.has("causeRef")) result.causeRef = stringValue(values.get("causeRef"), 1, 256, SAFE_ASCII);
  return Object.freeze(result);
}

function failureDigest(failure: Readonly<ProviderFailure>): ProviderArtifactDigestV1 {
  const optional = (present: boolean, value: string): Uint8Array => present
    ? concat([Uint8Array.of(1), frame(utf8(value))])
    : Uint8Array.of(0);
  return tagged("prologue.provider-artifact.failure.v1\0", [
    frame(utf8(failure.code)),
    Uint8Array.of(failure.retryEligible ? 1 : 0),
    Uint8Array.of(failure.dispatchKnown ? 1 : 0),
    optional(Object.prototype.hasOwnProperty.call(failure, "status"), String(failure.status)),
    optional(Object.prototype.hasOwnProperty.call(failure, "retryAfterMs"), String(failure.retryAfterMs)),
    optional(Object.prototype.hasOwnProperty.call(failure, "causeRef"), failure.causeRef ?? ""),
  ]);
}

function parseTerminalEvent(input: unknown): ProviderArtifactTerminalEventV1 {
  const first = readExact(input, ["terminal"], ["finishReason", "failure", "reason"]);
  const terminal = first.get("terminal");
  if (terminal === "finished") {
    const values = readExact(input, ["terminal", "finishReason"]);
    const finishReason = values.get("finishReason");
    if (finishReason !== "stop" && finishReason !== "length" && finishReason !== "tool_calls") return invalid();
    return Object.freeze({ terminal, finishReason });
  }
  if (terminal === "failed") return Object.freeze({ terminal, failure: copyFailure(readExact(input, ["terminal", "failure"]).get("failure")) });
  if (terminal === "cancelled") {
    const reason = readExact(input, ["terminal", "reason"]).get("reason");
    if (reason !== "caller" && reason !== "connect_timeout" && reason !== "idle_timeout" && reason !== "total_timeout") return invalid();
    return Object.freeze({ terminal, reason });
  }
  return invalid();
}

function terminalDigest(terminal?: ProviderArtifactTerminalEventV1): ProviderArtifactDigestV1 {
  if (!terminal) return tagged("prologue.provider-artifact.terminal.v1\0", [frame(utf8("none"))]);
  const value = terminal.terminal === "finished"
    ? terminal.finishReason
    : terminal.terminal === "failed"
      ? failureDigest(terminal.failure)
      : terminal.reason;
  return tagged("prologue.provider-artifact.terminal.v1\0", [frame(utf8(terminal.terminal)), frame(utf8(value))]);
}

function stateDigest(input: Omit<ProviderArtifactStateV1, "stateFingerprint">): ProviderArtifactDigestV1 {
  return tagged("prologue.provider-artifact.state.v1\0", [
    frame(utf8(input.identity.identityFingerprint)),
    frame(utf8(input.phase)),
    Uint8Array.of(input.started ? 1 : 0),
    u32be(input.batchCount),
    u32be(input.eventCount),
    u32be(input.deltaCount),
    frame(utf8(input.text.contentDigest)),
    frame(utf8(input.tools.toolDigest)),
    frame(utf8(input.reasoning.reasoningDigest)),
    frame(utf8(input.usage.usageDigest)),
    frame(utf8(terminalDigest(input.terminal))),
  ]);
}

function buildState(
  input: Omit<ProviderArtifactStateV1, "schemaVersion" | "stateFingerprint">,
  trusted?: TrustedStateContext,
): ProviderArtifactStateV1 {
  const base = Object.freeze({ schemaVersion: 1 as const, ...input });
  const state = Object.freeze({ ...base, stateFingerprint: stateDigest(base) });
  if (trusted) TRUSTED_STATES.set(state, trusted);
  return state;
}

function parseState(input: unknown): ProviderArtifactStateV1 {
  const values = readExact(input, [
    "schemaVersion", "identity", "phase", "started", "batchCount", "eventCount", "deltaCount",
    "text", "reasoning", "tools", "usage", "stateFingerprint",
  ], ["terminal"]);
  if (values.get("schemaVersion") !== 1) return invalid();
  const phase = values.get("phase");
  if (phase !== "awaiting_start" && phase !== "streaming" && phase !== "finished" && phase !== "failed" && phase !== "cancelled") return invalid();
  const started = values.get("started");
  const batchCount = values.get("batchCount");
  const eventCount = values.get("eventCount");
  const deltaCount = values.get("deltaCount");
  if (typeof started !== "boolean" || !integer(batchCount, 0, MAX_BATCHES) || !integer(eventCount, 0, MAX_EVENTS) || !integer(deltaCount, 0, MAX_DELTAS)) return invalid();
  if (eventCount > batchCount * 256 || (batchCount === 0 && eventCount !== 0)) return invalid();
  const identity = parseIdentity(values.get("identity"));
  const text = parseText(values.get("text"));
  const reasoning = parseReasoning(values.get("reasoning"));
  const tools = parseTools(values.get("tools"));
  const usage = parseUsageLane(values.get("usage"));
  const minimumTextDeltas = Math.ceil(text.utf8Bytes / MAX_DELTA_TEXT_BYTES);
  if (reasoning.summaries.length + tools.calls.length + minimumTextDeltas > MAX_DELTAS) return tooLarge();
  const terminal = values.has("terminal") ? parseTerminalEvent(values.get("terminal")) : undefined;
  if ((phase === "awaiting_start" && (started || terminal)) || (phase === "streaming" && (!started || terminal))) return invalid();
  if ((phase === "finished" || phase === "failed" || phase === "cancelled") && (!terminal || terminal.terminal !== phase)) return invalid();
  if (phase === "finished" && !started) return invalid();
  const hasEmptyLanes = text.utf8Bytes === 0
    && reasoning.summaries.length === 0
    && tools.calls.length === 0
    && !usage.present;
  if (phase === "awaiting_start" && (!hasEmptyLanes || eventCount !== 0 || deltaCount !== 0)) return invalid();
  if (!started && (phase === "failed" || phase === "cancelled") && (!hasEmptyLanes || deltaCount !== 0)) return invalid();
  const nonDelta = (started ? 1 : 0) + (usage.present ? 1 : 0) + (terminal ? 1 : 0);
  if (eventCount !== deltaCount + nonDelta) return invalid();
  const minimumDeltas = reasoning.summaries.length + tools.calls.length + minimumTextDeltas;
  if (deltaCount < minimumDeltas) return invalid();
  const base: Omit<ProviderArtifactStateV1, "schemaVersion" | "stateFingerprint"> = {
    identity, phase, started, batchCount, eventCount, deltaCount, text, reasoning, tools, usage,
    ...(terminal ? { terminal } : {}),
  };
  const result = buildState(base);
  if (digestValue(values.get("stateFingerprint")) !== result.stateFingerprint) return invalid();
  return result;
}

function captureState(input: unknown): Readonly<{
  state: ProviderArtifactStateV1;
  trusted: TrustedStateContext;
}> {
  if (typeof input === "object" && input !== null) {
    const trusted = TRUSTED_STATES.get(input as ProviderArtifactStateV1);
    if (trusted) return Object.freeze({ state: input as ProviderArtifactStateV1, trusted });
  }
  preflightUnknownGraph(input);
  const state = parseState(input);
  const textHasher = new IncrementalSha256().update(utf8(state.text.text));
  const reasoningEntries = Object.freeze(state.reasoning.summaries.map((summary) => Object.freeze({ summary, bytes: utf8(summary) })));
  const toolEntries = Object.freeze(state.tools.calls.map((call): TrustedToolEntry => {
    const argumentBytes = utf8(call.argumentsText);
    return Object.freeze({
      callId: call.callId,
      name: call.name,
      callIdBytes: utf8(call.callId),
      nameBytes: utf8(call.name),
      argumentFragments: Object.freeze(argumentBytes.byteLength === 0 ? [] : [argumentBytes]),
      argumentsHasher: new IncrementalSha256().update(argumentBytes),
      argumentsUtf8Bytes: argumentBytes.byteLength,
    });
  }));
  const toolIndex = new Map(state.tools.calls.map((call, index) => [call.callId, index] as const));
  const trusted = Object.freeze({ textHasher, reasoningEntries, toolEntries, toolIndex });
  TRUSTED_STATES.set(state, trusted);
  return Object.freeze({ state, trusted });
}

function failureEqual(left: Readonly<ProviderFailure>, right: Readonly<ProviderFailure>): boolean {
  const keys = ["code", "retryEligible", "dispatchKnown", "status", "retryAfterMs", "causeRef"] as const;
  return keys.every((key) => Object.prototype.hasOwnProperty.call(left, key) === Object.prototype.hasOwnProperty.call(right, key) && left[key] === right[key]);
}

function artifactDigest(
  identity: ProviderArtifactIdentityV1,
  resultFingerprint: ProviderDigest,
  text: ProviderArtifactTextLaneV1,
  tools: ProviderArtifactToolLaneV1,
  reasoning: ProviderArtifactReasoningLaneV1,
  usage: ProviderArtifactUsageLaneV1,
  terminal: ProviderArtifactTerminalEventV1,
): ProviderArtifactDigestV1 {
  return tagged("prologue.provider-artifact.v1\0", [
    frame(utf8(identity.identityFingerprint)),
    frame(utf8(resultFingerprint)),
    frame(utf8(text.contentDigest)),
    frame(utf8(tools.toolDigest)),
    frame(utf8(reasoning.reasoningDigest)),
    frame(utf8(usage.usageDigest)),
    frame(utf8(terminalDigest(terminal))),
  ]);
}

function buildTerminal(state: ProviderArtifactStateV1, resultFingerprint: ProviderDigest): ProviderArtifactTerminalV1 {
  const terminal = state.terminal;
  if (!terminal) return invalid();
  const terminalFingerprint = terminalDigest(terminal);
  const artifactFingerprint = artifactDigest(state.identity, resultFingerprint, state.text, state.tools, state.reasoning, state.usage, terminal);
  const common = {
    schemaVersion: 1 as const,
    identity: state.identity,
    text: state.text,
    reasoning: state.reasoning,
    tools: state.tools,
    usage: state.usage,
    resultFingerprint,
    terminalDigest: terminalFingerprint,
    artifactFingerprint,
    resourceId: `model-output:${state.identity.identityFingerprint.slice(7)}`,
    idempotencyKey: `provider-artifact:${artifactFingerprint.slice(7)}`,
  };
  if (terminal.terminal === "finished") return Object.freeze({ ...common, terminal: terminal.terminal, finishReason: terminal.finishReason });
  if (terminal.terminal === "failed") return Object.freeze({ ...common, terminal: terminal.terminal, failure: terminal.failure });
  return Object.freeze({ ...common, terminal: terminal.terminal, reason: terminal.reason });
}

function parseFinished(input: unknown): ProviderArtifactFinishedV1 {
  const values = readExact(input, [
    "schemaVersion", "identity", "text", "reasoning", "tools", "usage", "resultFingerprint", "terminalDigest",
    "artifactFingerprint", "resourceId", "idempotencyKey", "terminal", "finishReason",
  ]);
  if (values.get("schemaVersion") !== 1 || values.get("terminal") !== "finished") return invalid();
  const finishReason = values.get("finishReason");
  if (finishReason !== "stop" && finishReason !== "length" && finishReason !== "tool_calls") return invalid();
  const identity = parseIdentity(values.get("identity"));
  const text = parseText(values.get("text"));
  const reasoning = parseReasoning(values.get("reasoning"));
  const tools = parseTools(values.get("tools"));
  const usage = parseUsageLane(values.get("usage"));
  if (reasoning.summaries.length + tools.calls.length + Math.ceil(text.utf8Bytes / MAX_DELTA_TEXT_BYTES) > MAX_DELTAS) return tooLarge();
  const resultFingerprint = digestValue(values.get("resultFingerprint")) as ProviderDigest;
  const terminal = Object.freeze({ terminal: "finished" as const, finishReason });
  const expectedTerminalDigest = terminalDigest(terminal);
  const expectedArtifactDigest = artifactDigest(identity, resultFingerprint, text, tools, reasoning, usage, terminal);
  if (digestValue(values.get("terminalDigest")) !== expectedTerminalDigest) return invalid();
  if (digestValue(values.get("artifactFingerprint")) !== expectedArtifactDigest) return invalid();
  const resourceId = stringValue(values.get("resourceId"), 1, 512);
  const idempotencyKey = stringValue(values.get("idempotencyKey"), 1, 512);
  if (resourceId !== `model-output:${identity.identityFingerprint.slice(7)}` || idempotencyKey !== `provider-artifact:${expectedArtifactDigest.slice(7)}`) return invalid();
  return Object.freeze({
    schemaVersion: 1,
    identity,
    text,
    reasoning,
    tools,
    usage,
    resultFingerprint,
    terminalDigest: expectedTerminalDigest,
    artifactFingerprint: expectedArtifactDigest,
    resourceId,
    idempotencyKey,
    terminal: "finished",
    finishReason,
  });
}

export function validateProviderArtifactFinishedV1(input: unknown): ProviderArtifactFinishedV1 {
  try {
    preflightUnknownGraph(input);
    return parseFinished(input);
  } catch (error) {
    if (isArtifactError(error)) throw error;
    return invalid();
  }
}

function validatedEvents(input: unknown): readonly CanonicalModelEvent[] {
  try {
    return validateCanonicalModelEvents(input);
  } catch {
    return invalid();
  }
}

function consumeBatch(batch: unknown, rawState: unknown): ProviderArtifactStateV1 {
  const capturedState = captureState(rawState);
  const state = capturedState.state;
  const events = validatedEvents(batch);
  if (state.batchCount === MAX_BATCHES) return tooLarge();
  if (state.eventCount + events.length > MAX_EVENTS) return tooLarge();
  if (events.length === 0) {
    return buildState({
      identity: state.identity, phase: state.phase, started: state.started,
      batchCount: state.batchCount + 1, eventCount: state.eventCount, deltaCount: state.deltaCount,
      text: state.text, reasoning: state.reasoning, tools: state.tools, usage: state.usage,
      ...(state.terminal ? { terminal: state.terminal } : {}),
    }, capturedState.trusted);
  }
  if (state.phase === "finished" || state.phase === "failed" || state.phase === "cancelled") return invalid();
  if (state.phase === "awaiting_start" && events.length > 0) {
    const first = events[0];
    if (first?.kind !== "started" && !(events.length === 1 && (first?.kind === "failed" || first?.kind === "cancelled"))) return invalid();
  }
  let phase: Phase = state.phase;
  let started = state.started;
  let deltaCount = state.deltaCount;
  let textValue = state.text.text;
  let textBytes = state.text.utf8Bytes;
  let textHasher = capturedState.trusted.textHasher;
  let textChanged = false;
  let summaries: string[] | undefined;
  let reasoningEntries = capturedState.trusted.reasoningEntries;
  let reasoningBytes = state.reasoning.utf8Bytes;
  let reasoningChanged = false;
  let tools: MutableTool[] | undefined;
  let toolEntries = capturedState.trusted.toolEntries;
  let toolIndex = capturedState.trusted.toolIndex;
  let allToolBytes = state.tools.argumentsUtf8Bytes;
  let toolsChanged = false;
  let usage = state.usage;
  let terminal = state.terminal;
  for (const event of events) {
    if (terminal) return invalid();
    if (event.kind === "started") {
      if (started || phase !== "awaiting_start") return invalid();
      started = true;
      phase = "streaming";
      continue;
    }
    if (event.kind === "failed") {
      terminal = Object.freeze({ terminal: "failed", failure: copyFailure(event.failure) });
      phase = "failed";
      continue;
    }
    if (event.kind === "cancelled") {
      terminal = Object.freeze({ terminal: "cancelled", reason: event.reason });
      phase = "cancelled";
      continue;
    }
    if (!started || phase !== "streaming") return invalid();
    if (event.kind === "finished") {
      terminal = Object.freeze({ terminal: "finished", finishReason: event.finishReason });
      phase = "finished";
      continue;
    }
    if (event.kind === "usage") {
      if (usage.present) return invalid();
      usage = buildUsage(Object.freeze({ inputTokens: event.inputTokens, outputTokens: event.outputTokens, provenance: event.provenance }));
      continue;
    }
    if (deltaCount === MAX_DELTAS) return tooLarge();
    deltaCount += 1;
    if (event.kind === "text_delta") {
      const fragment = utf8(event.text);
      textBytes += fragment.byteLength;
      if (textBytes > MAX_TEXT_BYTES) return tooLarge();
      if (!textChanged) textHasher = textHasher.clone();
      textHasher.update(fragment);
      textChanged = true;
      textValue += event.text;
      continue;
    }
    if (event.kind === "reasoning_metadata") {
      const fragment = utf8(event.summary);
      reasoningBytes += fragment.byteLength;
      if (reasoningBytes > MAX_REASONING_BYTES) return tooLarge();
      if (!reasoningChanged) {
        summaries = [...state.reasoning.summaries];
        reasoningEntries = [...reasoningEntries];
      }
      if (!summaries) return invalid();
      summaries.push(event.summary);
      (reasoningEntries as TrustedReasoningEntry[]).push(Object.freeze({ summary: event.summary, bytes: fragment }));
      reasoningChanged = true;
      continue;
    }
    const existingIndex = toolIndex.get(event.callId) ?? -1;
    const existing = existingIndex < 0 ? undefined : (tools?.[existingIndex] ?? state.tools.calls[existingIndex]);
    const argumentFragment = event.argumentsText ?? "";
    const fragment = event.argumentsText === undefined ? EMPTY_BYTES : utf8(argumentFragment);
    const fragmentBytes = fragment.byteLength;
    if (!existing) {
      if ((tools?.length ?? state.tools.calls.length) === MAX_TOOL_CALLS) return tooLarge();
      if (event.name === undefined) return invalid();
      if (fragmentBytes > MAX_TOOL_ARGUMENT_BYTES || allToolBytes + fragmentBytes > MAX_ALL_TOOL_ARGUMENT_BYTES) return tooLarge();
      if (!toolsChanged) {
        tools = state.tools.calls.map((call) => ({ callId: call.callId, name: call.name, argumentsText: call.argumentsText }));
        toolEntries = [...toolEntries];
        toolIndex = new Map(toolIndex);
      }
      if (!tools || !(toolIndex instanceof Map)) return invalid();
      tools.push({ callId: event.callId, name: event.name, argumentsText: argumentFragment });
      (toolEntries as TrustedToolEntry[]).push(Object.freeze({
        callId: event.callId,
        name: event.name,
        callIdBytes: utf8(event.callId),
        nameBytes: utf8(event.name),
        argumentFragments: Object.freeze(fragmentBytes === 0 ? [] : [fragment]),
        argumentsHasher: new IncrementalSha256().update(fragment),
        argumentsUtf8Bytes: fragmentBytes,
      }));
      toolIndex.set(event.callId, tools.length - 1);
      allToolBytes += fragmentBytes;
      toolsChanged = true;
    } else {
      if (event.name !== undefined && event.name !== existing.name) return invalid();
      if (event.argumentsText !== undefined && fragmentBytes > 0) {
        if (!toolsChanged) {
          tools = state.tools.calls.map((call) => ({ callId: call.callId, name: call.name, argumentsText: call.argumentsText }));
          toolEntries = [...toolEntries];
          toolIndex = new Map(toolIndex);
        }
        if (!tools) return invalid();
        const mutableExisting = tools[existingIndex];
        const current = toolEntries[existingIndex];
        if (!current || !mutableExisting) return invalid();
        if (current.argumentsUtf8Bytes + fragmentBytes > MAX_TOOL_ARGUMENT_BYTES || allToolBytes + fragmentBytes > MAX_ALL_TOOL_ARGUMENT_BYTES) return tooLarge();
        mutableExisting.argumentsText += event.argumentsText;
        const argumentsHasher = current.argumentsHasher.clone().update(fragment);
        (toolEntries as TrustedToolEntry[])[existingIndex] = Object.freeze({
          ...current,
          argumentFragments: Object.freeze([...current.argumentFragments, fragment]),
          argumentsHasher,
          argumentsUtf8Bytes: current.argumentsUtf8Bytes + fragmentBytes,
        });
        allToolBytes += fragmentBytes;
        toolsChanged = true;
      }
    }
  }
  const text = textChanged ? buildIncrementalText(textValue, textBytes, textHasher) : state.text;
  const reasoning = reasoningChanged && summaries
    ? buildIncrementalReasoning(summaries, reasoningEntries, reasoningBytes)
    : state.reasoning;
  const toolLane = toolsChanged && tools
    ? buildIncrementalTools(tools, toolEntries, allToolBytes)
    : state.tools;
  return buildState({
    identity: state.identity,
    phase,
    started,
    batchCount: state.batchCount + 1,
    eventCount: state.eventCount + events.length,
    deltaCount,
    text,
    reasoning,
    tools: toolLane,
    usage,
    ...(terminal ? { terminal } : {}),
  }, Object.freeze({
    textHasher,
    reasoningEntries: reasoningChanged ? Object.freeze(reasoningEntries) : reasoningEntries,
    toolEntries: toolsChanged ? Object.freeze(toolEntries) : toolEntries,
    toolIndex,
  }));
}

function finalizeArtifact(rawResult: unknown, rawState: unknown): ProviderArtifactTerminalV1 {
  const state = captureState(rawState).state;
  if (!state.terminal) return invalid();
  let result: ReturnType<typeof validateCanonicalModelResult>;
  try {
    result = validateCanonicalModelResult(rawResult);
  } catch {
    return invalid();
  }
  if (result.terminal !== state.terminal.terminal) return invalid();
  if (result.terminal === "finished" && state.terminal.terminal === "finished") {
    if (result.finishReason !== state.terminal.finishReason) return invalid();
    if (Object.prototype.hasOwnProperty.call(result, "usage") !== state.usage.present) return invalid();
    if (result.usage && state.usage.present && (
      result.usage.inputTokens !== state.usage.observation.inputTokens
      || result.usage.outputTokens !== state.usage.observation.outputTokens
      || result.usage.provenance !== state.usage.observation.provenance
    )) return invalid();
  } else if (result.terminal === "failed" && state.terminal.terminal === "failed") {
    if (!failureEqual(result.failure, state.terminal.failure)) return invalid();
  } else if (result.terminal === "cancelled" && state.terminal.terminal === "cancelled") {
    if (result.reason !== state.terminal.reason) return invalid();
  } else {
    return invalid();
  }
  return buildTerminal(state, result.resultFingerprint);
}

export function createProviderArtifactDecoderV1(): ProviderArtifactDecoderV1 {
  if (arguments.length !== 0) return invalid();
  return Object.freeze({
    create(input: unknown): ProviderArtifactStateV1 {
      preflightUnknownGraph(input);
      const values = readExact(input, ["schemaVersion", "sessionRef", "operationRef", "attemptRef"]);
      if (values.get("schemaVersion") !== 1) return invalid();
      const identity = buildIdentity(
        copyRef(values.get("sessionRef"), "session"),
        copyRef(values.get("operationRef"), "operation"),
        copyRef(values.get("attemptRef"), "attempt"),
      );
      const textHasher = new IncrementalSha256();
      return buildState({
        identity,
        phase: "awaiting_start",
        started: false,
        batchCount: 0,
        eventCount: 0,
        deltaCount: 0,
        text: buildIncrementalText("", 0, textHasher),
        reasoning: buildReasoning([]),
        tools: buildTools([]),
        usage: buildUsage(),
      }, Object.freeze({
        textHasher,
        reasoningEntries: Object.freeze([]),
        toolEntries: Object.freeze([]),
        toolIndex: new Map<string, number>(),
      }));
    },
    consume(batch: unknown, state: unknown): ProviderArtifactStateV1 {
      return consumeBatch(batch, state);
    },
    finalize(result: unknown, state: unknown): ProviderArtifactTerminalV1 {
      return finalizeArtifact(result, state);
    },
  });
}
