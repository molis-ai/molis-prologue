import {
  decodeExactRefV1,
  encodeCanonicalExactRefV1,
} from "../../../kernel/core/index.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type { ModelCapabilities, ModelOptionCapabilities } from "./model.js";
import type { ProviderOptionCapabilities } from "./provider.js";
import { canonicalModelCapabilitiesJson } from "./resolution.js";

export type ModelCallOptionErrorCode =
  | "MODEL_INPUT_INVALID"
  | "MODEL_OPTION_UNSUPPORTED"
  | "MODEL_TOOL_CHOICE_UNAVAILABLE";

export type ModelCallOptionErrorRetry = "never";
export type ModelCallOptionErrorRecovery = "fix_input";

export interface ModelCallOptionError extends Error {
  readonly name: "ModelDomainError";
  readonly code: ModelCallOptionErrorCode;
  readonly retry: ModelCallOptionErrorRetry;
  readonly recovery: ModelCallOptionErrorRecovery;
}

export type ModelToolChoiceV1 =
  | Readonly<{ readonly kind: "auto" | "none" | "required" }>
  | Readonly<{ readonly kind: "exact_tool"; readonly toolRef: ExactRef<"tool"> }>;

export interface ModelCallOptionsV1 {
  readonly maxOutputTokens?: number;
  readonly temperature?: number;
  readonly topP?: number;
  readonly stopSequences?: readonly string[];
  readonly seed?: number;
  readonly toolChoice?: ModelToolChoiceV1;
  readonly parallelToolCalls?: boolean;
  readonly reasoningEffort?: "minimal" | "low" | "medium" | "high" | "xhigh";
}

export interface ModelOptionResolutionReceiptV1 {
  readonly schemaVersion: 1;
  readonly modelRef: ExactRef<"model">;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly requestedOptionsFingerprint: `sha256:${string}`;
  readonly effectiveOptionsFingerprint: `sha256:${string}`;
  readonly toolDefinitionsFingerprint: `sha256:${string}`;
  readonly capabilityFingerprint: `sha256:${string}`;
  readonly unsupportedFields: readonly [];
}

const TEXT_ENCODER = new TextEncoder();
const ROOT_REQUIRED = Object.freeze([
  "modelRef",
  "adapterRef",
  "options",
  "modelCapabilities",
  "adapterOptions",
] as const);
const ROOT_OPTIONAL = Object.freeze(["toolDefinitions", "budget"] as const);
const OPTION_KEYS = Object.freeze([
  "maxOutputTokens",
  "temperature",
  "topP",
  "stopSequences",
  "seed",
  "toolChoice",
  "parallelToolCalls",
  "reasoningEffort",
] as const);
const CAPABILITY_REQUIRED = Object.freeze([
  "input",
  "toolCalls",
  "nativeStructuredOutput",
  "reasoning",
  "options",
] as const);
const CAPABILITY_OPTIONAL = Object.freeze(["maxInputTokens", "maxOutputTokens"] as const);
const OPTION_CAP_REQUIRED = Object.freeze([
  "seed",
  "toolChoice",
  "parallelToolCalls",
  "reasoningEfforts",
] as const);
const OPTION_CAP_OPTIONAL = Object.freeze(["temperature", "topP", "stopSequences"] as const);
const BUDGET_KEYS = Object.freeze(["maxOutputTokens"] as const);
const RANGE_KEYS = Object.freeze(["min", "max"] as const);
const STOP_LIMIT_KEYS = Object.freeze(["maxItems", "maxUtf8BytesPerItem"] as const);
const TOOL_CHOICE_KINDS = Object.freeze(["auto", "none", "required", "exact_tool"] as const);
const REASONING_EFFORTS = Object.freeze(["minimal", "low", "medium", "high", "xhigh"] as const);
const INPUT_KINDS = Object.freeze(["image", "text"] as const);
const ERROR_POLICY = Object.freeze({
  MODEL_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_OPTION_UNSUPPORTED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_TOOL_CHOICE_UNAVAILABLE: Object.freeze({ retry: "never", recovery: "fix_input" }),
} as const);

type ClosedValues = ReadonlyMap<string, unknown>;

function utf8(value: string): Uint8Array {
  return TEXT_ENCODER.encode(value);
}

function frame(value: Uint8Array): Uint8Array {
  const output = new Uint8Array(value.byteLength + 4);
  output[0] = (value.byteLength >>> 24) & 0xff;
  output[1] = (value.byteLength >>> 16) & 0xff;
  output[2] = (value.byteLength >>> 8) & 0xff;
  output[3] = value.byteLength & 0xff;
  output.set(value, 4);
  return output;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function opt(value: Uint8Array | undefined): Uint8Array {
  if (value === undefined) return new Uint8Array([0x00]);
  return concat([new Uint8Array([0x01]), frame(value)]);
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedObject(
  input: unknown,
  allowed: readonly string[],
  required: readonly string[],
): ClosedValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const allow = new Set(allowed);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return invalid();
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return invalid();
      }
      values.set(key, descriptor.value);
    }
    for (const key of required) {
      if (!values.has(key)) return invalid();
    }
    return values;
  } catch {
    return invalid();
  }
}

function readClosedArray(input: unknown): readonly unknown[] {
  if (!Array.isArray(input)) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Array.prototype) return invalid();
    const items: unknown[] = [];
    const keys = Reflect.ownKeys(input);
    for (const key of keys) {
      if (key === "length") continue;
      if (typeof key !== "string") return invalid();
      const index = Number(key);
      if (!Number.isInteger(index) || String(index) !== key || index < 0 || index >= input.length) {
        return invalid();
      }
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return invalid();
      }
      items[index] = descriptor.value;
    }
    if (items.length !== input.length) return invalid();
    return items;
  } catch {
    return invalid();
  }
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function isClosedInteger(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum
  );
}

function isFiniteNumber(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum
  );
}

export function createModelCallOptionError(code: ModelCallOptionErrorCode): ModelCallOptionError {
  const policy = ERROR_POLICY[code];
  const error = new Error(code) as ModelCallOptionError;
  Object.defineProperties(error, {
    name: { configurable: false, enumerable: true, value: "ModelDomainError", writable: false },
    message: { configurable: false, enumerable: false, value: code, writable: false },
    stack: { configurable: false, enumerable: false, value: undefined, writable: false },
    code: { configurable: false, enumerable: true, value: code, writable: false },
    retry: { configurable: false, enumerable: true, value: policy.retry, writable: false },
    recovery: { configurable: false, enumerable: true, value: policy.recovery, writable: false },
  });
  return Object.freeze(error);
}

function invalid(): never {
  throw createModelCallOptionError("MODEL_INPUT_INVALID");
}

function unsupported(): never {
  throw createModelCallOptionError("MODEL_OPTION_UNSUPPORTED");
}

function toolUnavailable(): never {
  throw createModelCallOptionError("MODEL_TOOL_CHOICE_UNAVAILABLE");
}

function copyRange(input: unknown): Readonly<{ readonly min: number; readonly max: number }> {
  const values = readClosedObject(input, RANGE_KEYS, RANGE_KEYS);
  const min = values.get("min");
  const max = values.get("max");
  if (!isFiniteNumber(min, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY)) return invalid();
  if (!isFiniteNumber(max, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY)) return invalid();
  if (min > max) return invalid();
  return Object.freeze({ min, max });
}

function copyStopLimits(
  input: unknown,
): Readonly<{ readonly maxItems: number; readonly maxUtf8BytesPerItem: number }> {
  const values = readClosedObject(input, STOP_LIMIT_KEYS, STOP_LIMIT_KEYS);
  const maxItems = values.get("maxItems");
  const maxUtf8BytesPerItem = values.get("maxUtf8BytesPerItem");
  if (!isClosedInteger(maxItems, 1, 64) || !isClosedInteger(maxUtf8BytesPerItem, 1, 1024)) {
    return invalid();
  }
  return Object.freeze({ maxItems, maxUtf8BytesPerItem });
}

function copyStringUnion<T extends string>(
  input: unknown,
  allowed: readonly T[],
): readonly T[] {
  const items = readClosedArray(input);
  const copied: T[] = [];
  for (const item of items) {
    if (typeof item !== "string" || !allowed.includes(item as T)) return invalid();
    copied.push(item as T);
  }
  return Object.freeze(copied);
}

function copyOptionCapabilities(input: unknown): ModelOptionCapabilities {
  const values = readClosedObject(input, [...OPTION_CAP_REQUIRED, ...OPTION_CAP_OPTIONAL], OPTION_CAP_REQUIRED);
  const seed = values.get("seed");
  const parallelToolCalls = values.get("parallelToolCalls");
  if (typeof seed !== "boolean" || typeof parallelToolCalls !== "boolean") return invalid();
  const result: {
    temperature?: Readonly<{ readonly min: number; readonly max: number }>;
    topP?: Readonly<{ readonly min: number; readonly max: number }>;
    stopSequences?: Readonly<{ readonly maxItems: number; readonly maxUtf8BytesPerItem: number }>;
    seed: boolean;
    toolChoice: readonly ("auto" | "none" | "required" | "exact_tool")[];
    parallelToolCalls: boolean;
    reasoningEfforts: readonly ("minimal" | "low" | "medium" | "high" | "xhigh")[];
  } = {
    seed,
    toolChoice: copyStringUnion(values.get("toolChoice"), TOOL_CHOICE_KINDS),
    parallelToolCalls,
    reasoningEfforts: copyStringUnion(values.get("reasoningEfforts"), REASONING_EFFORTS),
  };
  if (values.has("temperature")) result.temperature = copyRange(values.get("temperature"));
  if (values.has("topP")) result.topP = copyRange(values.get("topP"));
  if (values.has("stopSequences")) result.stopSequences = copyStopLimits(values.get("stopSequences"));
  return Object.freeze(result);
}

function copyModelCapabilities(input: unknown): ModelCapabilities {
  const values = readClosedObject(input, [...CAPABILITY_REQUIRED, ...CAPABILITY_OPTIONAL], CAPABILITY_REQUIRED);
  const toolCalls = values.get("toolCalls");
  const nativeStructuredOutput = values.get("nativeStructuredOutput");
  const reasoning = values.get("reasoning");
  if (typeof toolCalls !== "boolean" || typeof nativeStructuredOutput !== "boolean") return invalid();
  if (reasoning !== "none" && reasoning !== "optional" && reasoning !== "required") return invalid();
  const result: {
    input: readonly ("text" | "image")[];
    toolCalls: boolean;
    nativeStructuredOutput: boolean;
    reasoning: "none" | "optional" | "required";
    maxInputTokens?: number;
    maxOutputTokens?: number;
    options: ModelOptionCapabilities;
  } = {
    input: copyStringUnion(values.get("input"), INPUT_KINDS),
    toolCalls,
    nativeStructuredOutput,
    reasoning,
    options: copyOptionCapabilities(values.get("options")),
  };
  if (values.has("maxInputTokens")) {
    if (!isClosedInteger(values.get("maxInputTokens"), 1, 2_147_483_647)) return invalid();
    result.maxInputTokens = values.get("maxInputTokens") as number;
  }
  if (values.has("maxOutputTokens")) {
    if (!isClosedInteger(values.get("maxOutputTokens"), 1, 2_147_483_647)) return invalid();
    result.maxOutputTokens = values.get("maxOutputTokens") as number;
  }
  return Object.freeze(result);
}

function copyAdapterOptions(input: unknown): ProviderOptionCapabilities {
  return copyOptionCapabilities(input);
}

function copyToolChoice(input: unknown): ModelToolChoiceV1 {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const keys = Reflect.ownKeys(input);
    const kindDescriptor = Reflect.getOwnPropertyDescriptor(input, "kind");
    if (
      kindDescriptor === undefined ||
      !isDataDescriptor(kindDescriptor) ||
      kindDescriptor.enumerable !== true
    ) {
      return invalid();
    }
    const kind = kindDescriptor.value;
    if (kind === "auto" || kind === "none" || kind === "required") {
      if (keys.length !== 1) return invalid();
      return Object.freeze({ kind });
    }
    if (kind !== "exact_tool" || keys.length !== 2) return invalid();
    const refDescriptor = Reflect.getOwnPropertyDescriptor(input, "toolRef");
    if (
      refDescriptor === undefined ||
      !isDataDescriptor(refDescriptor) ||
      refDescriptor.enumerable !== true
    ) {
      return invalid();
    }
    const decoded = decodeExactRefV1(refDescriptor.value, "tool");
    if (decoded.status !== "ok") return invalid();
    return Object.freeze({
      kind: "exact_tool" as const,
      toolRef: decoded.value,
    });
  } catch {
    return invalid();
  }
}

function copyStopSequences(input: unknown): readonly string[] {
  const items = readClosedArray(input);
  if (items.length < 1 || items.length > 64) return invalid();
  let total = 0;
  const copied: string[] = [];
  for (const item of items) {
    if (typeof item !== "string" || hasUnpairedSurrogate(item)) return invalid();
    const bytes = utf8(item);
    if (bytes.byteLength < 1 || bytes.byteLength > 1024) return invalid();
    total += bytes.byteLength;
    if (total > 16_384) return invalid();
    copied.push(item);
  }
  return Object.freeze(copied);
}

function copyCallOptions(input: unknown): ModelCallOptionsV1 {
  const values = readClosedObject(input, OPTION_KEYS, []);
  const result: {
    maxOutputTokens?: number;
    temperature?: number;
    topP?: number;
    stopSequences?: readonly string[];
    seed?: number;
    toolChoice?: ModelToolChoiceV1;
    parallelToolCalls?: boolean;
    reasoningEffort?: "minimal" | "low" | "medium" | "high" | "xhigh";
  } = {};
  if (values.has("maxOutputTokens")) {
    if (!isClosedInteger(values.get("maxOutputTokens"), 1, 2_147_483_647)) return invalid();
    result.maxOutputTokens = values.get("maxOutputTokens") as number;
  }
  if (values.has("temperature")) {
    if (!isFiniteNumber(values.get("temperature"), 0, 2)) return invalid();
    result.temperature = values.get("temperature") as number;
  }
  if (values.has("topP")) {
    if (!isFiniteNumber(values.get("topP"), 0, 1)) return invalid();
    result.topP = values.get("topP") as number;
  }
  if (values.has("stopSequences")) result.stopSequences = copyStopSequences(values.get("stopSequences"));
  if (values.has("seed")) {
    if (!isClosedInteger(values.get("seed"), -2_147_483_648, 2_147_483_647)) return invalid();
    result.seed = values.get("seed") as number;
  }
  if (values.has("toolChoice")) result.toolChoice = copyToolChoice(values.get("toolChoice"));
  if (values.has("parallelToolCalls")) {
    const value = values.get("parallelToolCalls");
    if (typeof value !== "boolean") return invalid();
    result.parallelToolCalls = value;
  }
  if (values.has("reasoningEffort")) {
    const value = values.get("reasoningEffort");
    if (typeof value !== "string" || !REASONING_EFFORTS.includes(value as (typeof REASONING_EFFORTS)[number])) {
      return invalid();
    }
    result.reasoningEffort = value as (typeof REASONING_EFFORTS)[number];
  }
  return Object.freeze(result);
}

function copyBudget(input: unknown): Readonly<{ readonly maxOutputTokens?: number }> {
  const values = readClosedObject(input, BUDGET_KEYS, []);
  if (!values.has("maxOutputTokens")) return Object.freeze({});
  if (!isClosedInteger(values.get("maxOutputTokens"), 1, 2_147_483_647)) return invalid();
  return Object.freeze({ maxOutputTokens: values.get("maxOutputTokens") as number });
}

function inRange(
  value: number,
  range: Readonly<{ readonly min: number; readonly max: number }> | undefined,
): boolean {
  return range !== undefined && value >= range.min && value <= range.max;
}

function includesToken<T extends string>(haystack: readonly T[], needle: T): boolean {
  return haystack.includes(needle);
}

function checkSupported(
  requested: ModelCallOptionsV1,
  model: ModelCapabilities,
  adapter: ProviderOptionCapabilities,
  budget: Readonly<{ readonly maxOutputTokens?: number }>,
): void {
  const modelOptions = model.options;
  if (requested.maxOutputTokens !== undefined) {
    if (model.maxOutputTokens !== undefined && requested.maxOutputTokens > model.maxOutputTokens) {
      return unsupported();
    }
    if (budget.maxOutputTokens !== undefined && requested.maxOutputTokens > budget.maxOutputTokens) {
      return unsupported();
    }
  }
  if (requested.temperature !== undefined) {
    if (!inRange(requested.temperature, modelOptions.temperature) || !inRange(requested.temperature, adapter.temperature)) {
      return unsupported();
    }
  }
  if (requested.topP !== undefined) {
    if (!inRange(requested.topP, modelOptions.topP) || !inRange(requested.topP, adapter.topP)) {
      return unsupported();
    }
  }
  if (requested.seed !== undefined && (modelOptions.seed !== true || adapter.seed !== true)) {
    return unsupported();
  }
  if (requested.stopSequences !== undefined) {
    const modelStop = modelOptions.stopSequences;
    const adapterStop = adapter.stopSequences;
    if (modelStop === undefined || adapterStop === undefined) return unsupported();
    const maxItems = Math.min(modelStop.maxItems, adapterStop.maxItems);
    const maxBytes = Math.min(modelStop.maxUtf8BytesPerItem, adapterStop.maxUtf8BytesPerItem);
    if (requested.stopSequences.length > maxItems) return unsupported();
    for (const item of requested.stopSequences) {
      if (utf8(item).byteLength > maxBytes) return unsupported();
    }
  }
  if (requested.reasoningEffort !== undefined) {
    if (
      !includesToken(modelOptions.reasoningEfforts, requested.reasoningEffort) ||
      !includesToken(adapter.reasoningEfforts, requested.reasoningEffort)
    ) {
      return unsupported();
    }
  }
  if (requested.parallelToolCalls === true) {
    if (modelOptions.parallelToolCalls !== true || adapter.parallelToolCalls !== true) {
      return unsupported();
    }
    return toolUnavailable();
  }
  if (requested.toolChoice !== undefined && requested.toolChoice.kind !== "none") {
    return toolUnavailable();
  }
}

function toolChoiceBytes(choice: ModelToolChoiceV1): Uint8Array {
  if (choice.kind !== "exact_tool") return utf8(choice.kind);
  const encoded = encodeCanonicalExactRefV1(choice.toolRef, "tool");
  if (encoded.status !== "ok") return invalid();
  return concat([
    utf8("exact_tool"),
    frame(encoded.bytes),
  ]);
}

function stopBytes(items: readonly string[]): Uint8Array {
  const parts: Uint8Array[] = [frame(utf8(String(items.length)))];
  for (const item of items) parts.push(frame(utf8(item)));
  return concat(parts);
}

function optionsFingerprint(options: ModelCallOptionsV1): `sha256:${string}` {
  return sha256Digest(concat([
    utf8("prologue-model-call-options-v1\0"),
    opt(options.maxOutputTokens === undefined ? undefined : utf8(String(options.maxOutputTokens))),
    opt(options.temperature === undefined ? undefined : utf8(JSON.stringify(options.temperature))),
    opt(options.topP === undefined ? undefined : utf8(JSON.stringify(options.topP))),
    opt(options.stopSequences === undefined ? undefined : stopBytes(options.stopSequences)),
    opt(options.seed === undefined ? undefined : utf8(String(options.seed))),
    opt(options.toolChoice === undefined ? undefined : toolChoiceBytes(options.toolChoice)),
    opt(
      options.parallelToolCalls === undefined
        ? undefined
        : utf8(options.parallelToolCalls ? "true" : "false"),
    ),
    opt(options.reasoningEffort === undefined ? undefined : utf8(options.reasoningEffort)),
  ]));
}

function emptyToolsFingerprint(): `sha256:${string}` {
  return sha256Digest(concat([
    utf8("prologue-model-call-tools-v1\0"),
    frame(utf8("0")),
  ]));
}

function capabilityFingerprint(
  modelRef: ExactRef<"model">,
  adapterRef: ExactRef<"provider-adapter">,
  capabilities: ModelCapabilities,
): `sha256:${string}` {
  const encodedModelRef = encodeCanonicalExactRefV1(modelRef, "model");
  const encodedAdapterRef = encodeCanonicalExactRefV1(adapterRef, "provider-adapter");
  if (encodedModelRef.status !== "ok" || encodedAdapterRef.status !== "ok") return invalid();
  return sha256Digest(concat([
    utf8("prologue-model-call-capability-v1\0"),
    frame(encodedModelRef.bytes),
    frame(encodedAdapterRef.bytes),
    frame(utf8(canonicalModelCapabilitiesJson(capabilities))),
  ]));
}

function copyEmptyTools(input: unknown): void {
  if (input === undefined) return;
  const items = readClosedArray(input);
  if (items.length !== 0) return invalid();
}

export function preflightModelCallOptionsV1(input: unknown): ModelOptionResolutionReceiptV1 {
  const root = readClosedObject(input, [...ROOT_REQUIRED, ...ROOT_OPTIONAL], ROOT_REQUIRED);
  const decodedModelRef = decodeExactRefV1(root.get("modelRef"), "model");
  const decodedAdapterRef = decodeExactRefV1(root.get("adapterRef"), "provider-adapter");
  if (decodedModelRef.status !== "ok" || decodedAdapterRef.status !== "ok") return invalid();
  const modelRef = decodedModelRef.value;
  const adapterRef = decodedAdapterRef.value;
  copyEmptyTools(root.has("toolDefinitions") ? root.get("toolDefinitions") : undefined);
  const options = copyCallOptions(root.get("options"));
  const modelCapabilities = copyModelCapabilities(root.get("modelCapabilities"));
  const adapterOptions = copyAdapterOptions(root.get("adapterOptions"));
  const budget = root.has("budget") ? copyBudget(root.get("budget")) : Object.freeze({});
  checkSupported(options, modelCapabilities, adapterOptions, budget);
  const effective = Object.freeze({
    ...options,
    toolChoice: Object.freeze({ kind: "none" as const }),
    parallelToolCalls: false,
  });
  return Object.freeze({
    schemaVersion: 1 as const,
    modelRef,
    adapterRef,
    requestedOptionsFingerprint: optionsFingerprint(options),
    effectiveOptionsFingerprint: optionsFingerprint(effective),
    toolDefinitionsFingerprint: emptyToolsFingerprint(),
    capabilityFingerprint: capabilityFingerprint(modelRef, adapterRef, modelCapabilities),
    unsupportedFields: Object.freeze([]) as readonly [],
  });
}
