import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type ProviderDigest = ReturnType<typeof sha256Digest>;

export interface ProviderOptionCapabilities {
  readonly temperature?: Readonly<{ readonly min: number; readonly max: number }>;
  readonly topP?: Readonly<{ readonly min: number; readonly max: number }>;
  readonly stopSequences?: Readonly<{
    readonly maxItems: number;
    readonly maxUtf8BytesPerItem: number;
  }>;
  readonly seed: boolean;
  readonly toolChoice: readonly ("auto" | "exact_tool" | "none" | "required")[];
  readonly parallelToolCalls: boolean;
  readonly reasoningEfforts: readonly ("high" | "low" | "medium" | "minimal" | "xhigh")[];
}

export interface ProviderAdapterCapabilities {
  readonly input: readonly ("image" | "text")[];
  readonly streaming: true;
  readonly toolCalls: boolean;
  readonly nativeStructuredOutput: boolean;
  readonly reasoningMetadata: boolean;
  readonly options: ProviderOptionCapabilities;
}

export interface ProviderAdapterDescriptor {
  readonly protocolVersion: 1;
  readonly providerId: string;
  readonly semanticVersion: string;
  readonly implementationFingerprint: ProviderDigest;
  readonly capabilities: ProviderAdapterCapabilities;
}

export interface ProviderAdapterBindingV1 {
  readonly schemaVersion: 1;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly descriptor: Readonly<ProviderAdapterDescriptor>;
  readonly descriptorDigest: ProviderDigest;
}

export interface ProviderAttachmentReceipt {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"provider-adapter">;
  readonly runtimeInstanceId: string;
  readonly descriptorDigest: ProviderDigest;
  readonly implementationFingerprint: ProviderDigest;
  readonly receiptDigest: ProviderDigest;
}

export type ProviderProtocolErrorCode =
  | "PROVIDER_INVALID"
  | "PROVIDER_VERSION_CONFLICT"
  | "PROVIDER_CAPABILITY_INVALID"
  | "ATTACHMENT_MISSING"
  | "ATTACHMENT_MISMATCH";

export interface ProviderProtocolError extends Error {
  readonly code: ProviderProtocolErrorCode;
  readonly retry: "never";
  readonly recovery: "fix_input" | "recompose_runtime";
}

const TEXT_ENCODER = new TextEncoder();
const FINGERPRINT_PATTERN = /^sha256:[a-f0-9]{64}$/;
const PROVIDER_ID_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;
const SEMVER_PATTERN = /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-(?:(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*))?$/;
const PROVIDER_ADAPTER_REF_PATTERN = /^provider-adapter:[a-f0-9]{64}$/;

const DESCRIPTOR_KEYS = [
  "protocolVersion",
  "providerId",
  "semanticVersion",
  "implementationFingerprint",
  "capabilities",
] as const;
const CAPABILITIES_KEYS = [
  "input",
  "streaming",
  "toolCalls",
  "nativeStructuredOutput",
  "reasoningMetadata",
  "options",
] as const;
const OPTION_KEYS = [
  "temperature",
  "topP",
  "stopSequences",
  "seed",
  "toolChoice",
  "parallelToolCalls",
  "reasoningEfforts",
] as const;
const RANGE_KEYS = ["min", "max"] as const;
const STOP_SEQUENCE_KEYS = ["maxItems", "maxUtf8BytesPerItem"] as const;
const BINDING_KEYS = ["schemaVersion", "adapterRef", "descriptor", "descriptorDigest"] as const;
const REF_KEYS = ["kind", "id", "revision"] as const;
const INPUT_CAPABILITIES = ["image", "text"] as const;
const TOOL_CHOICE_CAPABILITIES = ["auto", "exact_tool", "none", "required"] as const;
const REASONING_EFFORT_CAPABILITIES = ["high", "low", "medium", "minimal", "xhigh"] as const;

function recoveryFor(code: ProviderProtocolErrorCode): "fix_input" | "recompose_runtime" {
  return code === "PROVIDER_VERSION_CONFLICT"
      || code === "ATTACHMENT_MISSING"
      || code === "ATTACHMENT_MISMATCH"
    ? "recompose_runtime"
    : "fix_input";
}

export function createProviderProtocolError(code: ProviderProtocolErrorCode): ProviderProtocolError {
  const error = new Error(code) as ProviderProtocolError;
  Object.defineProperties(error, {
    name: {
      configurable: false,
      enumerable: false,
      value: "ProviderProtocolError",
      writable: false,
    },
    message: {
      configurable: false,
      enumerable: false,
      value: code,
      writable: false,
    },
    stack: {
      configurable: false,
      enumerable: false,
      value: undefined,
      writable: false,
    },
    code: {
      configurable: false,
      enumerable: true,
      value: code,
      writable: false,
    },
    retry: {
      configurable: false,
      enumerable: true,
      value: "never",
      writable: false,
    },
    recovery: {
      configurable: false,
      enumerable: true,
      value: recoveryFor(code),
      writable: false,
    },
  });
  return Object.freeze(error);
}

function invalid(): never {
  throw createProviderProtocolError("PROVIDER_INVALID");
}

function capabilityInvalid(): never {
  throw createProviderProtocolError("PROVIDER_CAPABILITY_INVALID");
}

function readClosedObject(input: unknown): Map<string, unknown> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Array.isArray(input)) return undefined;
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
  try {
    if (!Array.isArray(input)) return undefined;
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

function isClosedNumber(value: unknown): value is number {
  return typeof value === "number"
    && Number.isFinite(value)
    && !Object.is(value, -0)
    && (!Number.isInteger(value) || Number.isSafeInteger(value));
}

function isPositiveSafeInteger(value: unknown): value is number {
  return isClosedNumber(value) && Number.isInteger(value) && value > 0;
}

function isSafeInteger(value: unknown): value is number {
  return isClosedNumber(value) && Number.isInteger(value);
}

function isDigest(value: unknown): value is ProviderDigest {
  return typeof value === "string" && FINGERPRINT_PATTERN.test(value);
}

function freezeRef(input: Readonly<{
  kind: "provider-adapter";
  id: string;
  revision: 1;
}>): ExactRef<"provider-adapter"> {
  return Object.freeze({
    kind: input.kind,
    id: input.id,
    revision: input.revision,
  });
}

function parseOrderedSubset<T extends string>(
  input: unknown,
  allowed: readonly T[],
  reject: () => never,
): readonly T[] {
  const values = readDenseArray(input);
  if (!values) return reject();
  const result: T[] = [];
  let lastIndex = -1;
  for (const value of values) {
    if (typeof value !== "string") return reject();
    const index = allowed.indexOf(value as T);
    if (index === -1 || index <= lastIndex) return reject();
    result.push(allowed[index]!);
    lastIndex = index;
  }
  return Object.freeze(result);
}

function parseRange(input: unknown): Readonly<{ readonly min: number; readonly max: number }> {
  const values = readExactObject(input, RANGE_KEYS, RANGE_KEYS, capabilityInvalid);
  const minimum = values.get("min");
  const maximum = values.get("max");
  if (!isClosedNumber(minimum) || !isClosedNumber(maximum) || minimum > maximum) {
    return capabilityInvalid();
  }
  return Object.freeze({ min: minimum, max: maximum });
}

function parseStopSequences(input: unknown): Readonly<{
  readonly maxItems: number;
  readonly maxUtf8BytesPerItem: number;
}> {
  const values = readExactObject(input, STOP_SEQUENCE_KEYS, STOP_SEQUENCE_KEYS, capabilityInvalid);
  const maxItems = values.get("maxItems");
  const maxUtf8BytesPerItem = values.get("maxUtf8BytesPerItem");
  if (!isPositiveSafeInteger(maxItems) || !isPositiveSafeInteger(maxUtf8BytesPerItem)) {
    return capabilityInvalid();
  }
  return Object.freeze({ maxItems, maxUtf8BytesPerItem });
}

function parseOptionCapabilities(input: unknown): ProviderOptionCapabilities {
  const values = readExactObject(
    input,
    OPTION_KEYS,
    ["seed", "toolChoice", "parallelToolCalls", "reasoningEfforts"],
    capabilityInvalid,
  );
  const seed = values.get("seed");
  const parallelToolCalls = values.get("parallelToolCalls");
  if (typeof seed !== "boolean" || typeof parallelToolCalls !== "boolean") return capabilityInvalid();
  const toolChoice = parseOrderedSubset(values.get("toolChoice"), TOOL_CHOICE_CAPABILITIES, capabilityInvalid);
  const reasoningEfforts = parseOrderedSubset(
    values.get("reasoningEfforts"),
    REASONING_EFFORT_CAPABILITIES,
    capabilityInvalid,
  );
  const temperature = values.has("temperature") ? parseRange(values.get("temperature")) : undefined;
  const topP = values.has("topP") ? parseRange(values.get("topP")) : undefined;
  const stopSequences = values.has("stopSequences") ? parseStopSequences(values.get("stopSequences")) : undefined;
  const result: {
    temperature?: Readonly<{ readonly min: number; readonly max: number }>;
    topP?: Readonly<{ readonly min: number; readonly max: number }>;
    stopSequences?: Readonly<{ readonly maxItems: number; readonly maxUtf8BytesPerItem: number }>;
    seed: boolean;
    toolChoice: readonly ("auto" | "exact_tool" | "none" | "required")[];
    parallelToolCalls: boolean;
    reasoningEfforts: readonly ("high" | "low" | "medium" | "minimal" | "xhigh")[];
  } = {
    seed,
    toolChoice,
    parallelToolCalls,
    reasoningEfforts,
  };
  if (temperature !== undefined) result.temperature = temperature;
  if (topP !== undefined) result.topP = topP;
  if (stopSequences !== undefined) result.stopSequences = stopSequences;
  return Object.freeze(result);
}

function parseCapabilities(input: unknown): ProviderAdapterCapabilities {
  const values = readExactObject(input, CAPABILITIES_KEYS, CAPABILITIES_KEYS, capabilityInvalid);
  const streaming = values.get("streaming");
  const toolCalls = values.get("toolCalls");
  const nativeStructuredOutput = values.get("nativeStructuredOutput");
  const reasoningMetadata = values.get("reasoningMetadata");
  if (
    streaming !== true
    || typeof toolCalls !== "boolean"
    || typeof nativeStructuredOutput !== "boolean"
    || typeof reasoningMetadata !== "boolean"
  ) {
    return capabilityInvalid();
  }
  const inputCapabilities = parseOrderedSubset(values.get("input"), INPUT_CAPABILITIES, capabilityInvalid);
  const options = parseOptionCapabilities(values.get("options"));
  return Object.freeze({
    input: inputCapabilities,
    streaming: true,
    toolCalls,
    nativeStructuredOutput,
    reasoningMetadata,
    options,
  });
}

function descriptorProjection(descriptor: ProviderAdapterDescriptor): object {
  const options = descriptor.capabilities.options;
  return {
    protocolVersion: descriptor.protocolVersion,
    providerId: descriptor.providerId,
    semanticVersion: descriptor.semanticVersion,
    implementationFingerprint: descriptor.implementationFingerprint,
    capabilities: {
      input: descriptor.capabilities.input,
      streaming: descriptor.capabilities.streaming,
      toolCalls: descriptor.capabilities.toolCalls,
      nativeStructuredOutput: descriptor.capabilities.nativeStructuredOutput,
      reasoningMetadata: descriptor.capabilities.reasoningMetadata,
      options: {
        temperature: options.temperature === undefined
          ? null
          : { min: options.temperature.min, max: options.temperature.max },
        topP: options.topP === undefined ? null : { min: options.topP.min, max: options.topP.max },
        stopSequences: options.stopSequences === undefined
          ? null
          : {
            maxItems: options.stopSequences.maxItems,
            maxUtf8BytesPerItem: options.stopSequences.maxUtf8BytesPerItem,
          },
        seed: options.seed,
        toolChoice: options.toolChoice,
        parallelToolCalls: options.parallelToolCalls,
        reasoningEfforts: options.reasoningEfforts,
      },
    },
  };
}

function digestPrefixedBytes(prefix: string, bytes: Uint8Array): ProviderDigest {
  const prefixBytes = TEXT_ENCODER.encode(prefix);
  const joined = new Uint8Array(prefixBytes.byteLength + bytes.byteLength);
  joined.set(prefixBytes, 0);
  joined.set(bytes, prefixBytes.byteLength);
  return sha256Digest(joined);
}

export function validateProviderAdapterDescriptor(input: unknown): Readonly<ProviderAdapterDescriptor> {
  const values = readExactObject(input, DESCRIPTOR_KEYS, DESCRIPTOR_KEYS, invalid);
  const protocolVersion = values.get("protocolVersion");
  const providerId = values.get("providerId");
  const semanticVersion = values.get("semanticVersion");
  const implementationFingerprint = values.get("implementationFingerprint");
  if (protocolVersion !== 1) return invalid();
  if (!isValidString(providerId, 1, 128, PROVIDER_ID_PATTERN)) return invalid();
  if (!isValidString(semanticVersion, 1, 64, SEMVER_PATTERN)) return invalid();
  if (!isDigest(implementationFingerprint)) return invalid();
  const capabilities = parseCapabilities(values.get("capabilities"));
  return Object.freeze({
    protocolVersion: 1,
    providerId,
    semanticVersion,
    implementationFingerprint,
    capabilities,
  });
}

export function canonicalProviderAdapterDescriptorBytes(input: ProviderAdapterDescriptor): Uint8Array {
  const descriptor = validateProviderAdapterDescriptor(input);
  const canonicalJson = JSON.stringify(descriptorProjection(descriptor));
  return new Uint8Array(TEXT_ENCODER.encode(canonicalJson));
}

export function providerAdapterDescriptorDigest(input: ProviderAdapterDescriptor): ProviderDigest {
  return digestPrefixedBytes(
    "prologue-provider-adapter-descriptor-v1\u0000",
    canonicalProviderAdapterDescriptorBytes(input),
  );
}

export function providerAdapterRef(input: ProviderAdapterDescriptor): ExactRef<"provider-adapter"> {
  const descriptor = validateProviderAdapterDescriptor(input);
  const preimage = TEXT_ENCODER.encode(
    "prologue-provider-adapter-ref-v1\u0000" + descriptor.providerId + "\u0000" + descriptor.semanticVersion,
  );
  const digest = sha256Digest(preimage);
  return freezeRef({
    kind: "provider-adapter",
    id: "provider-adapter:" + digest.slice("sha256:".length),
    revision: 1,
  });
}

export function validateProviderAdapterRef(input: unknown): ExactRef<"provider-adapter"> {
  const values = readExactObject(input, REF_KEYS, REF_KEYS, invalid);
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== "provider-adapter" || !isValidString(id, 1, 128, PROVIDER_ADAPTER_REF_PATTERN) || revision !== 1) {
    return invalid();
  }
  return freezeRef({ kind, id, revision });
}

export function createProviderAdapterBinding(
  input: ProviderAdapterDescriptor,
): Readonly<ProviderAdapterBindingV1> {
  const descriptor = validateProviderAdapterDescriptor(input);
  const adapterRef = providerAdapterRef(descriptor);
  const descriptorDigest = providerAdapterDescriptorDigest(descriptor);
  return Object.freeze({
    schemaVersion: 1,
    adapterRef,
    descriptor,
    descriptorDigest,
  });
}

export function validateProviderAdapterBinding(input: unknown): Readonly<ProviderAdapterBindingV1> {
  const values = readExactObject(input, BINDING_KEYS, BINDING_KEYS, invalid);
  if (values.get("schemaVersion") !== 1) return invalid();
  const descriptor = validateProviderAdapterDescriptor(values.get("descriptor"));
  const adapterRef = validateProviderAdapterRef(values.get("adapterRef"));
  const descriptorDigest = values.get("descriptorDigest");
  if (!isDigest(descriptorDigest)) return invalid();
  const expectedRef = providerAdapterRef(descriptor);
  const expectedDigest = providerAdapterDescriptorDigest(descriptor);
  if (
    adapterRef.kind !== expectedRef.kind
    || adapterRef.id !== expectedRef.id
    || adapterRef.revision !== expectedRef.revision
    || descriptorDigest !== expectedDigest
  ) {
    return invalid();
  }
  return Object.freeze({
    schemaVersion: 1,
    adapterRef,
    descriptor,
    descriptorDigest,
  });
}

export function isProviderDigest(value: unknown): value is ProviderDigest {
  return isDigest(value);
}

export function providerDigestEquals(left: unknown, right: unknown): left is ProviderDigest {
  return isProviderDigest(left) && isProviderDigest(right) && left === right;
}

export function isProviderSafeInteger(value: unknown): value is number {
  return isSafeInteger(value);
}
