import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import {
  decodeExactRefV1,
  encodeCanonicalExactRefV1,
} from "../../../kernel/core/index.js";
import {
  canonicalProviderAdapterDescriptorBytes,
  validateProviderAdapterBinding,
  validateProviderAdapterDescriptor,
  type ProviderAdapterDescriptor,
} from "./provider.js";

export interface ModelOptionCapabilities {
  readonly temperature?: Readonly<{ readonly min: number; readonly max: number }>;
  readonly topP?: Readonly<{ readonly min: number; readonly max: number }>;
  readonly stopSequences?: Readonly<{
    readonly maxItems: number;
    readonly maxUtf8BytesPerItem: number;
  }>;
  readonly seed: boolean;
  readonly toolChoice: readonly ("auto" | "none" | "required" | "exact_tool")[];
  readonly parallelToolCalls: boolean;
  readonly reasoningEfforts: readonly ("minimal" | "low" | "medium" | "high" | "xhigh")[];
}

export interface ModelCapabilities {
  readonly input: readonly ("text" | "image")[];
  readonly toolCalls: boolean;
  readonly nativeStructuredOutput: boolean;
  readonly reasoning: "none" | "optional" | "required";
  readonly maxInputTokens?: number;
  readonly maxOutputTokens?: number;
  readonly options: ModelOptionCapabilities;
}

export interface ProviderAdapterBindingV1 {
  readonly schemaVersion: 1;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly descriptor: Readonly<ProviderAdapterDescriptor>;
  readonly descriptorDigest: `sha256:${string}`;
}

export interface ModelDefinition {
  readonly modelId: string;
  readonly provider: ProviderAdapterBindingV1;
  readonly credentialRef: ExactRef<"credential">;
  readonly providerModelName: string;
  readonly capabilities: ModelCapabilities;
  readonly pricing?: Readonly<{
    readonly currency: "USD";
    readonly inputUsdMicrosPerMillion: number;
    readonly outputUsdMicrosPerMillion: number;
    readonly priceVersion: string;
  }>;
  readonly enabled: boolean;
}

export interface ModelSnapshot extends ModelDefinition {
  readonly ref: ExactRef<"model">;
  readonly fingerprint: `sha256:${string}`;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface ModelCreateInput {
  readonly definition: ModelDefinition;
  readonly idempotencyKey: string;
}

export interface ModelUpdateInput {
  readonly ref: ExactRef<"model">;
  readonly expectedRevision: number;
  readonly replacement: ModelDefinition;
  readonly idempotencyKey: string;
}

export interface ModelDeleteInput {
  readonly ref: ExactRef<"model">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface ModelListInput {
  readonly enabled?: boolean;
  readonly providerId?: string;
  readonly adapterRef?: ExactRef<"provider-adapter">;
  readonly limit: number;
  readonly cursor?: string;
}

export interface ModelMutationReceipt {
  readonly ref: ExactRef<"model">;
  readonly snapshot: ModelSnapshot;
  readonly commandFingerprint: `sha256:${string}`;
  readonly changedFieldsDigest: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}

export interface ModelDeleteReceipt {
  readonly previousRef: ExactRef<"model">;
  readonly tombstoneRef: ExactRef<"model">;
  readonly commandFingerprint: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}

export interface BindModelPurposeInput {
  readonly purpose: string;
  readonly modelRef: ExactRef<"model">;
  readonly expectedBindingRevision: number;
  readonly idempotencyKey: string;
}

export interface ClearModelPurposeBindingInput {
  readonly purpose: string;
  readonly expectedBindingRevision: number;
  readonly idempotencyKey: string;
}

export interface ModelPurposeBindingSnapshot {
  readonly purpose: string;
  readonly modelRef: ExactRef<"model">;
  readonly bindingRevision: number;
  readonly bindingFingerprint: `sha256:${string}`;
  readonly catalogFingerprint: `sha256:${string}`;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export type ModelPurposeBindingReceipt =
  | Readonly<ModelPurposeBindingSnapshot & {
      readonly state: "bound";
      readonly commandFingerprint: `sha256:${string}`;
      readonly changedFieldsDigest: `sha256:${string}`;
      readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
    }>
  | Readonly<{
      readonly purpose: string;
      readonly state: "unbound";
      readonly bindingRevision: number;
      readonly catalogFingerprint: `sha256:${string}`;
      readonly createdAtMs: number;
      readonly updatedAtMs: number;
      readonly commandFingerprint: `sha256:${string}`;
      readonly changedFieldsDigest: `sha256:${string}`;
      readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
    }>;

export interface ModelPurposeBindingEntryV1 {
  readonly purpose: string;
  readonly modelRef: ExactRef<"model">;
}

export type ModelCatalogDefinitionV1 =
  | Readonly<{
      readonly schemaVersion: 1;
      readonly entryType: "model";
      readonly model: ModelDefinition;
    }>
  | Readonly<{
      readonly schemaVersion: 1;
      readonly entryType: "purpose_catalog";
      readonly bindings: readonly ModelPurposeBindingEntryV1[];
    }>;

export type ModelCatalogPatchV1 =
  | Readonly<{
      readonly schemaVersion: 1;
      readonly entryType: "model";
      readonly replacement: ModelDefinition;
    }>
  | Readonly<{
      readonly schemaVersion: 1;
      readonly entryType: "purpose_catalog";
      readonly operation:
        | Readonly<{ readonly kind: "bind"; readonly purpose: string; readonly modelRef: ExactRef<"model"> }>
        | Readonly<{ readonly kind: "clear"; readonly purpose: string }>;
    }>;

export type ModelCatalogFilterV1 =
  | Readonly<{
      readonly schemaVersion: 1;
      readonly entryType: "model";
      readonly enabled?: boolean;
      readonly providerId?: string;
      readonly adapterRef?: ExactRef<"provider-adapter">;
    }>
  | Readonly<{
      readonly schemaVersion: 1;
      readonly entryType: "purpose_catalog";
    }>;

export type ModelCatalogSummaryV1 =
  | Readonly<{
      readonly schemaVersion: 1;
      readonly entryType: "model";
      readonly snapshot: ModelSnapshot;
    }>
  | Readonly<{
      readonly schemaVersion: 1;
      readonly entryType: "purpose_catalog";
      readonly purposeCatalog: Readonly<{
        readonly ref: ExactRef<"model">;
        readonly fingerprint: `sha256:${string}`;
        readonly bindings: readonly ModelPurposeBindingEntryV1[];
        readonly createdAtMs: number;
        readonly updatedAtMs: number;
      }>;
    }>;

export type ModelAdminErrorCode =
  | "MODEL_INPUT_INVALID"
  | "MODEL_ALREADY_EXISTS"
  | "MODEL_NOT_FOUND"
  | "MODEL_REVISION_CONFLICT"
  | "MODEL_ADMIN_UNAVAILABLE"
  | "IDEMPOTENCY_CONFLICT"
  | "CURSOR_INVALID"
  | "RECONCILIATION_REQUIRED";

export interface ModelAdminError extends Error {
  readonly name: "ModelDomainError";
  readonly code: ModelAdminErrorCode;
  readonly retry: "never" | "same_operation";
  readonly recovery: "fix_input" | "refresh_ref" | "reconcile";
}

type ModelCatalogSnapshotInput = Readonly<{
  readonly ref: ExactRef<"model">;
  readonly value: Readonly<ModelCatalogDefinitionV1>;
  readonly fingerprint: `sha256:${string}`;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}>;

type ModelCatalogMutationReceiptInput = Readonly<{
  readonly receiptRef: ExactRef<"admin-mutation-receipt">;
  readonly ref: ExactRef<"model">;
  readonly snapshot: ModelCatalogSnapshotInput;
  readonly commandFingerprint: `sha256:${string}`;
  readonly changedFieldsDigest: `sha256:${string}`;
}>;

type ModelCatalogDeleteReceiptInput = Readonly<{
  readonly previousRef: ExactRef<"model">;
  readonly tombstoneRef: ExactRef<"model">;
  readonly commandFingerprint: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}>;

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const MODEL_ID_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;
const PROVIDER_MODEL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SAFE_TOKEN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,63}$/;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const MODEL_INPUT_ORDER = Object.freeze(["image", "text"] as const);
const TOOL_CHOICE_ORDER = Object.freeze(["auto", "exact_tool", "none", "required"] as const);
const REASONING_EFFORT_ORDER = Object.freeze(["high", "low", "medium", "minimal", "xhigh"] as const);
const MAX_REVISION = 2_147_483_647;
const MAX_MUTABLE_REVISION = 2_147_483_646;
const MAX_DEFINITION_BYTES = 65_536;
const MAX_FILTER_BYTES = 4_096;
const MAX_SUMMARY_BYTES = 65_536;
const MODEL_CREATE_FIELDS = Object.freeze([
  "modelId",
  "provider",
  "credentialRef",
  "providerModelName",
  "capabilities",
  "pricing",
  "enabled",
] as const);
const MODEL_UPDATE_FIELDS = Object.freeze([
  "provider",
  "credentialRef",
  "providerModelName",
  "capabilities",
  "pricing",
  "enabled",
] as const);

type ClosedValues = Readonly<Record<string, unknown>>;

function invalid(): never {
  throw createModelAdminError("MODEL_INPUT_INVALID");
}

function notFound(): never {
  throw createModelAdminError("MODEL_NOT_FOUND");
}

function reconcile(): never {
  throw createModelAdminError("RECONCILIATION_REQUIRED");
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) return true;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function isUtf8String(value: unknown, minimum: number, maximum: number, pattern?: RegExp): value is string {
  return typeof value === "string" &&
    !hasUnpairedSurrogate(value) &&
    TEXT_ENCODER.encode(value).byteLength >= minimum &&
    TEXT_ENCODER.encode(value).byteLength <= maximum &&
    (pattern === undefined || pattern.test(value));
}

function isIdempotencyKey(value: unknown): value is string {
  return isUtf8String(value, 1, 256, IDEMPOTENCY_KEY_PATTERN);
}

function isClosedInteger(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum;
}

function isClosedNumber(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum;
}

function closedObject(
  input: unknown,
  allowed: readonly string[],
  required: readonly string[],
): ClosedValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const keys = Reflect.ownKeys(input);
    for (const key of keys) {
      if (typeof key !== "string" || !allowed.includes(key)) return invalid();
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined || descriptor.enumerable !== true ||
        !("value" in descriptor) || descriptor.get !== undefined ||
        descriptor.set !== undefined || descriptor.value === undefined
      ) return invalid();
    }
    for (const key of required) {
      if (!Object.prototype.hasOwnProperty.call(input, key)) return invalid();
    }
    const copy: Record<string, unknown> = {};
    for (const key of allowed) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (descriptor && "value" in descriptor) copy[key] = descriptor.value;
    }
    return Object.freeze(copy);
  } catch {
    return invalid();
  }
}

function denseArray(input: unknown, maximum: number): readonly unknown[] {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return invalid();
  try {
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !lengthDescriptor || !("value" in lengthDescriptor) ||
      !isClosedInteger(lengthDescriptor.value, 0, maximum) ||
      lengthDescriptor.enumerable !== false
    ) return invalid();
    const length = lengthDescriptor.value;
    const keys = Reflect.ownKeys(input);
    if (keys.length !== length + 1) return invalid();
    const output: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (
        !descriptor || !("value" in descriptor) || descriptor.enumerable !== true ||
        descriptor.get !== undefined || descriptor.set !== undefined ||
        descriptor.value === undefined
      ) return invalid();
      output.push(descriptor.value);
    }
    for (const key of keys) {
      if (key === "length") continue;
      if (typeof key !== "string" || !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= length) return invalid();
    }
    return Object.freeze(output);
  } catch {
    return invalid();
  }
}

function copyExactRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") return invalid();
  const ref = decoded.value;
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function canonicalExactRefBytes<K extends string>(input: unknown, kind: K): Uint8Array {
  const encoded = encodeCanonicalExactRefV1(input, kind);
  if (encoded.status !== "ok") return invalid();
  return encoded.bytes;
}

function copyModelRef(input: unknown): ExactRef<"model"> {
  const ref = copyExactRef(input, "model");
  if (!ref.id.startsWith("model:") || !isUtf8String(ref.id.slice("model:".length), 1, 128, MODEL_ID_PATTERN)) {
    return invalid();
  }
  return ref;
}

function copyPublicModelRef(input: unknown): ExactRef<"model"> {
  const ref = copyExactRef(input, "model");
  if (ref.id === "model-purpose-bindings") return notFound();
  if (!ref.id.startsWith("model:") || !isUtf8String(ref.id.slice("model:".length), 1, 128, MODEL_ID_PATTERN)) {
    return invalid();
  }
  return ref;
}

function copyPurposeCatalogRef(input: unknown): ExactRef<"model"> {
  const ref = copyExactRef(input, "model");
  if (ref.id !== "model-purpose-bindings") return invalid();
  return ref;
}

function copyDigest(input: unknown): `sha256:${string}` {
  if (typeof input !== "string" || !DIGEST_PATTERN.test(input)) return invalid();
  return input as `sha256:${string}`;
}

function orderedSubset<T extends string>(
  input: unknown,
  order: readonly T[],
): readonly T[] {
  const values = denseArray(input, order.length);
  const result: T[] = [];
  let previous = -1;
  for (const value of values) {
    if (typeof value !== "string") return invalid();
    const index = order.indexOf(value as T);
    if (index < 0 || index <= previous) return invalid();
    previous = index;
    result.push(order[index]!);
  }
  return Object.freeze(result);
}

function copyRange(
  input: unknown,
  minimum: number,
  maximum: number,
): Readonly<{ readonly min: number; readonly max: number }> {
  const values = closedObject(input, ["min", "max"], ["min", "max"]);
  const min = values.min;
  const max = values.max;
  if (!isClosedNumber(min, minimum, maximum) || !isClosedNumber(max, minimum, maximum) || min > max) {
    return invalid();
  }
  return Object.freeze({ min, max });
}

function copyStopSequences(input: unknown): Readonly<{
  readonly maxItems: number;
  readonly maxUtf8BytesPerItem: number;
}> {
  const values = closedObject(input, ["maxItems", "maxUtf8BytesPerItem"], ["maxItems", "maxUtf8BytesPerItem"]);
  if (
    !isClosedInteger(values.maxItems, 1, Number.MAX_SAFE_INTEGER) ||
    !isClosedInteger(values.maxUtf8BytesPerItem, 1, Number.MAX_SAFE_INTEGER)
  ) return invalid();
  return Object.freeze({
    maxItems: values.maxItems,
    maxUtf8BytesPerItem: values.maxUtf8BytesPerItem,
  });
}

function copyOptions(input: unknown): ModelOptionCapabilities {
  const values = closedObject(
    input,
    ["temperature", "topP", "stopSequences", "seed", "toolChoice", "parallelToolCalls", "reasoningEfforts"],
    ["seed", "toolChoice", "parallelToolCalls", "reasoningEfforts"],
  );
  if (typeof values.seed !== "boolean" || typeof values.parallelToolCalls !== "boolean") return invalid();
  const result: {
    temperature?: Readonly<{ readonly min: number; readonly max: number }>;
    topP?: Readonly<{ readonly min: number; readonly max: number }>;
    stopSequences?: Readonly<{ readonly maxItems: number; readonly maxUtf8BytesPerItem: number }>;
    seed: boolean;
    toolChoice: readonly ("auto" | "none" | "required" | "exact_tool")[];
    parallelToolCalls: boolean;
    reasoningEfforts: readonly ("minimal" | "low" | "medium" | "high" | "xhigh")[];
  } = {
    seed: values.seed,
    toolChoice: orderedSubset(values.toolChoice, TOOL_CHOICE_ORDER),
    parallelToolCalls: values.parallelToolCalls,
    reasoningEfforts: orderedSubset(values.reasoningEfforts, REASONING_EFFORT_ORDER),
  };
  if (Object.prototype.hasOwnProperty.call(values, "temperature")) result.temperature = copyRange(values.temperature, 0, 2);
  if (Object.prototype.hasOwnProperty.call(values, "topP")) result.topP = copyRange(values.topP, 0, 1);
  if (Object.prototype.hasOwnProperty.call(values, "stopSequences")) result.stopSequences = copyStopSequences(values.stopSequences);
  return Object.freeze(result);
}

function subset<T extends string>(candidate: readonly T[], available: readonly T[]): boolean {
  return candidate.every((value) => available.includes(value));
}

function copyCapabilities(input: unknown, descriptor: ProviderAdapterDescriptor): ModelCapabilities {
  const values = closedObject(
    input,
    ["input", "toolCalls", "nativeStructuredOutput", "reasoning", "maxInputTokens", "maxOutputTokens", "options"],
    ["input", "toolCalls", "nativeStructuredOutput", "reasoning", "options"],
  );
  if (
    typeof values.toolCalls !== "boolean" ||
    typeof values.nativeStructuredOutput !== "boolean" ||
    (values.reasoning !== "none" && values.reasoning !== "optional" && values.reasoning !== "required")
  ) return invalid();
  const inputCapabilities = orderedSubset(values.input, MODEL_INPUT_ORDER);
  const options = copyOptions(values.options);
  if (
    !subset(inputCapabilities, descriptor.capabilities.input) ||
    (values.toolCalls === true && descriptor.capabilities.toolCalls !== true) ||
    (values.nativeStructuredOutput === true && descriptor.capabilities.nativeStructuredOutput !== true) ||
    (values.reasoning !== "none" && descriptor.capabilities.reasoningMetadata !== true) ||
    !subset(options.toolChoice, descriptor.capabilities.options.toolChoice) ||
    !subset(options.reasoningEfforts, descriptor.capabilities.options.reasoningEfforts) ||
    (options.seed === true && descriptor.capabilities.options.seed !== true) ||
    (options.parallelToolCalls === true && descriptor.capabilities.options.parallelToolCalls !== true)
  ) return invalid();
  if (options.temperature !== undefined) {
    const available = descriptor.capabilities.options.temperature;
    if (!available || options.temperature.min < available.min || options.temperature.max > available.max) return invalid();
  }
  if (options.topP !== undefined) {
    const available = descriptor.capabilities.options.topP;
    if (!available || options.topP.min < available.min || options.topP.max > available.max) return invalid();
  }
  if (options.stopSequences !== undefined) {
    const available = descriptor.capabilities.options.stopSequences;
    if (
      !available ||
      options.stopSequences.maxItems > available.maxItems ||
      options.stopSequences.maxUtf8BytesPerItem > available.maxUtf8BytesPerItem
    ) return invalid();
  }
  const result: {
    input: readonly ("text" | "image")[];
    toolCalls: boolean;
    nativeStructuredOutput: boolean;
    reasoning: "none" | "optional" | "required";
    maxInputTokens?: number;
    maxOutputTokens?: number;
    options: ModelOptionCapabilities;
  } = {
    input: inputCapabilities,
    toolCalls: values.toolCalls,
    nativeStructuredOutput: values.nativeStructuredOutput,
    reasoning: values.reasoning,
    options,
  };
  if (Object.prototype.hasOwnProperty.call(values, "maxInputTokens")) {
    if (!isClosedInteger(values.maxInputTokens, 1, MAX_REVISION)) return invalid();
    result.maxInputTokens = values.maxInputTokens;
  }
  if (Object.prototype.hasOwnProperty.call(values, "maxOutputTokens")) {
    if (!isClosedInteger(values.maxOutputTokens, 1, MAX_REVISION)) return invalid();
    result.maxOutputTokens = values.maxOutputTokens;
  }
  return Object.freeze(result);
}

function copyBinding(input: unknown): ProviderAdapterBindingV1 {
  let binding;
  try {
    binding = validateProviderAdapterBinding(input);
  } catch {
    return invalid();
  }
  let descriptor: Readonly<ProviderAdapterDescriptor>;
  try {
    const json = TEXT_DECODER.decode(canonicalProviderAdapterDescriptorBytes(binding.descriptor));
    descriptor = validateProviderAdapterDescriptor(JSON.parse(json));
  } catch {
    return invalid();
  }
  return Object.freeze({
    schemaVersion: 1,
    adapterRef: Object.freeze({
      kind: binding.adapterRef.kind,
      id: binding.adapterRef.id,
      revision: binding.adapterRef.revision,
    }),
    descriptor,
    descriptorDigest: binding.descriptorDigest,
  });
}

function copyPricing(input: unknown): Readonly<{
  readonly currency: "USD";
  readonly inputUsdMicrosPerMillion: number;
  readonly outputUsdMicrosPerMillion: number;
  readonly priceVersion: string;
}> {
  const values = closedObject(
    input,
    ["currency", "inputUsdMicrosPerMillion", "outputUsdMicrosPerMillion", "priceVersion"],
    ["currency", "inputUsdMicrosPerMillion", "outputUsdMicrosPerMillion", "priceVersion"],
  );
  if (
    values.currency !== "USD" ||
    !isClosedInteger(values.inputUsdMicrosPerMillion, 0, Number.MAX_SAFE_INTEGER) ||
    !isClosedInteger(values.outputUsdMicrosPerMillion, 0, Number.MAX_SAFE_INTEGER) ||
    !isUtf8String(values.priceVersion, 1, 64, SAFE_TOKEN_PATTERN)
  ) return invalid();
  return Object.freeze({
    currency: "USD",
    inputUsdMicrosPerMillion: values.inputUsdMicrosPerMillion,
    outputUsdMicrosPerMillion: values.outputUsdMicrosPerMillion,
    priceVersion: values.priceVersion,
  });
}

export function parseModelDefinition(input: unknown): ModelDefinition {
  const values = closedObject(
    input,
    ["modelId", "provider", "credentialRef", "providerModelName", "capabilities", "pricing", "enabled"],
    ["modelId", "provider", "credentialRef", "providerModelName", "capabilities", "enabled"],
  );
  if (
    !isUtf8String(values.modelId, 1, 128, MODEL_ID_PATTERN) ||
    !isUtf8String(values.providerModelName, 1, 128, PROVIDER_MODEL_NAME_PATTERN) ||
    typeof values.enabled !== "boolean"
  ) return invalid();
  const provider = copyBinding(values.provider);
  const credentialRef = copyExactRef(values.credentialRef, "credential");
  const capabilities = copyCapabilities(values.capabilities, provider.descriptor);
  const result: {
    modelId: string;
    provider: ProviderAdapterBindingV1;
    credentialRef: ExactRef<"credential">;
    providerModelName: string;
    capabilities: ModelCapabilities;
    pricing?: Readonly<{
      readonly currency: "USD";
      readonly inputUsdMicrosPerMillion: number;
      readonly outputUsdMicrosPerMillion: number;
      readonly priceVersion: string;
    }>;
    enabled: boolean;
  } = {
    modelId: values.modelId,
    provider,
    credentialRef,
    providerModelName: values.providerModelName,
    capabilities,
    enabled: values.enabled,
  };
  if (Object.prototype.hasOwnProperty.call(values, "pricing")) result.pricing = copyPricing(values.pricing);
  return Object.freeze(result);
}

function copyBindingEntry(input: unknown): ModelPurposeBindingEntryV1 {
  const values = closedObject(input, ["purpose", "modelRef"], ["purpose", "modelRef"]);
  if (!isUtf8String(values.purpose, 1, 64, MODEL_ID_PATTERN)) return invalid();
  return Object.freeze({ purpose: values.purpose, modelRef: copyModelRef(values.modelRef) });
}

function copyBindings(input: unknown): readonly ModelPurposeBindingEntryV1[] {
  const values = denseArray(input, 128);
  const output: ModelPurposeBindingEntryV1[] = [];
  let previous: string | undefined;
  for (const value of values) {
    const entry = copyBindingEntry(value);
    if (previous !== undefined && previous >= entry.purpose) return invalid();
    previous = entry.purpose;
    output.push(entry);
  }
  return Object.freeze(output);
}

export function parseModelCatalogDefinition(input: unknown): ModelCatalogDefinitionV1 {
  const values = closedObject(input, ["schemaVersion", "entryType", "model", "bindings"], ["schemaVersion", "entryType"]);
  if (values.schemaVersion !== 1) return invalid();
  let result: ModelCatalogDefinitionV1;
  if (values.entryType === "model") {
    if (Object.prototype.hasOwnProperty.call(values, "bindings") || !Object.prototype.hasOwnProperty.call(values, "model")) return invalid();
    result = Object.freeze({ schemaVersion: 1 as const, entryType: "model" as const, model: parseModelDefinition(values.model) });
  } else if (values.entryType === "purpose_catalog") {
    if (Object.prototype.hasOwnProperty.call(values, "model") || !Object.prototype.hasOwnProperty.call(values, "bindings")) return invalid();
    result = Object.freeze({
      schemaVersion: 1 as const,
      entryType: "purpose_catalog" as const,
      bindings: copyBindings(values.bindings),
    });
  } else {
    return invalid();
  }
  if (catalogDefinitionJson(result).length < 1 || TEXT_ENCODER.encode(catalogDefinitionJson(result)).byteLength > MAX_DEFINITION_BYTES) return invalid();
  return result;
}

function copyPurposeOperation(input: unknown): Extract<ModelCatalogPatchV1, { entryType: "purpose_catalog" }>["operation"] {
  const values = closedObject(input, ["kind", "purpose", "modelRef"], ["kind", "purpose"]);
  if (!isUtf8String(values.purpose, 1, 64, MODEL_ID_PATTERN)) return invalid();
  if (values.kind === "bind") {
    if (!Object.prototype.hasOwnProperty.call(values, "modelRef")) return invalid();
    return Object.freeze({ kind: "bind" as const, purpose: values.purpose, modelRef: copyModelRef(values.modelRef) });
  }
  if (values.kind === "clear") {
    if (Object.prototype.hasOwnProperty.call(values, "modelRef")) return invalid();
    return Object.freeze({ kind: "clear" as const, purpose: values.purpose });
  }
  return invalid();
}

export function parseModelCatalogPatch(input: unknown): ModelCatalogPatchV1 {
  const values = closedObject(input, ["schemaVersion", "entryType", "replacement", "operation"], ["schemaVersion", "entryType"]);
  if (values.schemaVersion !== 1) return invalid();
  let result: ModelCatalogPatchV1;
  if (values.entryType === "model") {
    if (Object.prototype.hasOwnProperty.call(values, "operation") || !Object.prototype.hasOwnProperty.call(values, "replacement")) return invalid();
    result = Object.freeze({ schemaVersion: 1 as const, entryType: "model" as const, replacement: parseModelDefinition(values.replacement) });
  } else if (values.entryType === "purpose_catalog") {
    if (Object.prototype.hasOwnProperty.call(values, "replacement") || !Object.prototype.hasOwnProperty.call(values, "operation")) return invalid();
    result = Object.freeze({
      schemaVersion: 1 as const,
      entryType: "purpose_catalog" as const,
      operation: copyPurposeOperation(values.operation),
    });
  } else {
    return invalid();
  }
  if (TEXT_ENCODER.encode(catalogPatchJson(result)).byteLength > MAX_DEFINITION_BYTES) return invalid();
  return result;
}

export function parseModelCatalogFilter(input: unknown): ModelCatalogFilterV1 {
  const values = closedObject(
    input,
    ["schemaVersion", "entryType", "enabled", "providerId", "adapterRef"],
    ["schemaVersion", "entryType"],
  );
  if (values.schemaVersion !== 1) return invalid();
  if (values.entryType === "purpose_catalog") {
    if (
      Object.prototype.hasOwnProperty.call(values, "enabled") ||
      Object.prototype.hasOwnProperty.call(values, "providerId") ||
      Object.prototype.hasOwnProperty.call(values, "adapterRef")
    ) return invalid();
    return Object.freeze({ schemaVersion: 1 as const, entryType: "purpose_catalog" as const });
  }
  if (values.entryType !== "model") return invalid();
  const result: {
    schemaVersion: 1;
    entryType: "model";
    enabled?: boolean;
    providerId?: string;
    adapterRef?: ExactRef<"provider-adapter">;
  } = { schemaVersion: 1, entryType: "model" };
  if (Object.prototype.hasOwnProperty.call(values, "enabled")) {
    if (typeof values.enabled !== "boolean") return invalid();
    result.enabled = values.enabled;
  }
  if (Object.prototype.hasOwnProperty.call(values, "providerId")) {
    if (!isUtf8String(values.providerId, 1, 128, MODEL_ID_PATTERN)) return invalid();
    result.providerId = values.providerId;
  }
  if (Object.prototype.hasOwnProperty.call(values, "adapterRef")) result.adapterRef = copyExactRef(values.adapterRef, "provider-adapter");
  const frozen = Object.freeze(result);
  if (TEXT_ENCODER.encode(catalogFilterJson(frozen)).byteLength > MAX_FILTER_BYTES) return invalid();
  return frozen;
}

export function parseModelCreateInput(input: unknown): ModelCreateInput {
  const values = closedObject(input, ["definition", "idempotencyKey"], ["definition", "idempotencyKey"]);
  if (!isIdempotencyKey(values.idempotencyKey)) return invalid();
  return Object.freeze({ definition: parseModelDefinition(values.definition), idempotencyKey: values.idempotencyKey });
}

export function parseModelUpdateInput(input: unknown): ModelUpdateInput {
  const values = closedObject(input, ["ref", "expectedRevision", "replacement", "idempotencyKey"], ["ref", "expectedRevision", "replacement", "idempotencyKey"]);
  if (
    !isClosedInteger(values.expectedRevision, 1, MAX_MUTABLE_REVISION) ||
    !isIdempotencyKey(values.idempotencyKey)
  ) return invalid();
  const ref = copyPublicModelRef(values.ref);
  if (ref.revision !== values.expectedRevision) return invalid();
  return Object.freeze({
    ref,
    expectedRevision: values.expectedRevision,
    replacement: parseModelDefinition(values.replacement),
    idempotencyKey: values.idempotencyKey,
  });
}

export function parseModelDeleteInput(input: unknown): ModelDeleteInput {
  const values = closedObject(input, ["ref", "expectedRevision", "idempotencyKey"], ["ref", "expectedRevision", "idempotencyKey"]);
  if (
    !isClosedInteger(values.expectedRevision, 1, MAX_MUTABLE_REVISION) ||
    !isIdempotencyKey(values.idempotencyKey)
  ) return invalid();
  const ref = copyPublicModelRef(values.ref);
  if (ref.revision !== values.expectedRevision) return invalid();
  return Object.freeze({ ref, expectedRevision: values.expectedRevision, idempotencyKey: values.idempotencyKey });
}

export function parseModelListInput(input: unknown): ModelListInput {
  const values = closedObject(input, ["enabled", "providerId", "adapterRef", "limit", "cursor"], ["limit"]);
  if (!isClosedInteger(values.limit, 1, 200)) return invalid();
  const result: {
    enabled?: boolean;
    providerId?: string;
    adapterRef?: ExactRef<"provider-adapter">;
    limit: number;
    cursor?: string;
  } = { limit: values.limit };
  if (Object.prototype.hasOwnProperty.call(values, "enabled")) {
    if (typeof values.enabled !== "boolean") return invalid();
    result.enabled = values.enabled;
  }
  if (Object.prototype.hasOwnProperty.call(values, "providerId")) {
    if (!isUtf8String(values.providerId, 1, 128, MODEL_ID_PATTERN)) return invalid();
    result.providerId = values.providerId;
  }
  if (Object.prototype.hasOwnProperty.call(values, "adapterRef")) result.adapterRef = copyExactRef(values.adapterRef, "provider-adapter");
  if (Object.prototype.hasOwnProperty.call(values, "cursor")) {
    if (!isUtf8String(values.cursor, 1, 4096)) return invalid();
    result.cursor = values.cursor;
  }
  return Object.freeze(result);
}

export function parseBindModelPurposeInput(input: unknown): BindModelPurposeInput {
  const values = closedObject(
    input,
    ["purpose", "modelRef", "expectedBindingRevision", "idempotencyKey"],
    ["purpose", "modelRef", "expectedBindingRevision", "idempotencyKey"],
  );
  if (
    !isUtf8String(values.purpose, 1, 64, MODEL_ID_PATTERN) ||
    !isClosedInteger(values.expectedBindingRevision, 0, MAX_MUTABLE_REVISION) ||
    !isIdempotencyKey(values.idempotencyKey)
  ) return invalid();
  return Object.freeze({
    purpose: values.purpose,
    modelRef: copyModelRef(values.modelRef),
    expectedBindingRevision: values.expectedBindingRevision,
    idempotencyKey: values.idempotencyKey,
  });
}

export function parseClearModelPurposeBindingInput(input: unknown): ClearModelPurposeBindingInput {
  const values = closedObject(
    input,
    ["purpose", "expectedBindingRevision", "idempotencyKey"],
    ["purpose", "expectedBindingRevision", "idempotencyKey"],
  );
  if (
    !isUtf8String(values.purpose, 1, 64, MODEL_ID_PATTERN) ||
    !isClosedInteger(values.expectedBindingRevision, 1, MAX_MUTABLE_REVISION) ||
    !isIdempotencyKey(values.idempotencyKey)
  ) return invalid();
  return Object.freeze({
    purpose: values.purpose,
    expectedBindingRevision: values.expectedBindingRevision,
    idempotencyKey: values.idempotencyKey,
  });
}

export function validateModelPublicRef(input: unknown): ExactRef<"model"> {
  return copyPublicModelRef(input);
}

export function validateModelPurpose(input: unknown): string {
  if (!isUtf8String(input, 1, 64, MODEL_ID_PATTERN)) return invalid();
  return input;
}

function refJson(ref: ExactRef<string>): string {
  return JSON.stringify({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function descriptorJson(descriptor: ProviderAdapterDescriptor): string {
  return TEXT_DECODER.decode(canonicalProviderAdapterDescriptorBytes(descriptor));
}

function bindingJson(binding: ProviderAdapterBindingV1): string {
  return "{\"schemaVersion\":1,\"adapterRef\":" + refJson(binding.adapterRef) +
    ",\"descriptor\":" + descriptorJson(binding.descriptor) +
    ",\"descriptorDigest\":" + JSON.stringify(binding.descriptorDigest) + "}";
}

function optionsJson(options: ModelOptionCapabilities): string {
  return "{\"temperature\":" + (options.temperature === undefined ? "null" : JSON.stringify(options.temperature)) +
    ",\"topP\":" + (options.topP === undefined ? "null" : JSON.stringify(options.topP)) +
    ",\"stopSequences\":" + (options.stopSequences === undefined ? "null" : JSON.stringify(options.stopSequences)) +
    ",\"seed\":" + JSON.stringify(options.seed) +
    ",\"toolChoice\":" + JSON.stringify(options.toolChoice) +
    ",\"parallelToolCalls\":" + JSON.stringify(options.parallelToolCalls) +
    ",\"reasoningEfforts\":" + JSON.stringify(options.reasoningEfforts) + "}";
}

function capabilitiesJson(capabilities: ModelCapabilities): string {
  return "{\"input\":" + JSON.stringify(capabilities.input) +
    ",\"toolCalls\":" + JSON.stringify(capabilities.toolCalls) +
    ",\"nativeStructuredOutput\":" + JSON.stringify(capabilities.nativeStructuredOutput) +
    ",\"reasoning\":" + JSON.stringify(capabilities.reasoning) +
    ",\"maxInputTokens\":" + (capabilities.maxInputTokens === undefined ? "null" : String(capabilities.maxInputTokens)) +
    ",\"maxOutputTokens\":" + (capabilities.maxOutputTokens === undefined ? "null" : String(capabilities.maxOutputTokens)) +
    ",\"options\":" + optionsJson(capabilities.options) + "}";
}

function pricingJson(pricing: ModelDefinition["pricing"]): string {
  if (pricing === undefined) return "null";
  return "{\"currency\":\"USD\",\"inputUsdMicrosPerMillion\":" +
    String(pricing.inputUsdMicrosPerMillion) +
    ",\"outputUsdMicrosPerMillion\":" + String(pricing.outputUsdMicrosPerMillion) +
    ",\"priceVersion\":" + JSON.stringify(pricing.priceVersion) + "}";
}

function modelDefinitionJson(definition: ModelDefinition): string {
  return "{\"modelId\":" + JSON.stringify(definition.modelId) +
    ",\"provider\":" + bindingJson(definition.provider) +
    ",\"credentialRef\":" + refJson(definition.credentialRef) +
    ",\"providerModelName\":" + JSON.stringify(definition.providerModelName) +
    ",\"capabilities\":" + capabilitiesJson(definition.capabilities) +
    ",\"pricing\":" + pricingJson(definition.pricing) +
    ",\"enabled\":" + JSON.stringify(definition.enabled) + "}";
}

function bindingsJson(bindings: readonly ModelPurposeBindingEntryV1[]): string {
  return "[" + bindings.map((binding) =>
    "{\"purpose\":" + JSON.stringify(binding.purpose) + ",\"modelRef\":" + refJson(binding.modelRef) + "}",
  ).join(",") + "]";
}

function catalogDefinitionJson(definition: ModelCatalogDefinitionV1): string {
  return definition.entryType === "model"
    ? "{\"schemaVersion\":1,\"entryType\":\"model\",\"model\":" + modelDefinitionJson(definition.model) + "}"
    : "{\"schemaVersion\":1,\"entryType\":\"purpose_catalog\",\"bindings\":" + bindingsJson(definition.bindings) + "}";
}

function catalogPatchJson(patch: ModelCatalogPatchV1): string {
  if (patch.entryType === "model") {
    return "{\"schemaVersion\":1,\"entryType\":\"model\",\"replacement\":" + modelDefinitionJson(patch.replacement) + "}";
  }
  const operation = patch.operation.kind === "bind"
    ? "{\"kind\":\"bind\",\"purpose\":" + JSON.stringify(patch.operation.purpose) +
      ",\"modelRef\":" + refJson(patch.operation.modelRef) + "}"
    : "{\"kind\":\"clear\",\"purpose\":" + JSON.stringify(patch.operation.purpose) + "}";
  return "{\"schemaVersion\":1,\"entryType\":\"purpose_catalog\",\"operation\":" + operation + "}";
}

function catalogFilterJson(filter: ModelCatalogFilterV1): string {
  if (filter.entryType === "purpose_catalog") {
    return "{\"schemaVersion\":1,\"entryType\":\"purpose_catalog\",\"enabled\":null,\"providerId\":null,\"adapterRef\":null}";
  }
  return "{\"schemaVersion\":1,\"entryType\":\"model\",\"enabled\":" +
    (filter.enabled === undefined ? "null" : JSON.stringify(filter.enabled)) +
    ",\"providerId\":" + (filter.providerId === undefined ? "null" : JSON.stringify(filter.providerId)) +
    ",\"adapterRef\":" + (filter.adapterRef === undefined ? "null" : refJson(filter.adapterRef)) + "}";
}

function snapshotJson(snapshot: ModelSnapshot): string {
  return "{\"ref\":" + refJson(snapshot.ref) +
    ",\"fingerprint\":" + JSON.stringify(snapshot.fingerprint) +
    ",\"createdAtMs\":" + String(snapshot.createdAtMs) +
    ",\"updatedAtMs\":" + String(snapshot.updatedAtMs) +
    ",\"modelId\":" + JSON.stringify(snapshot.modelId) +
    ",\"provider\":" + bindingJson(snapshot.provider) +
    ",\"credentialRef\":" + refJson(snapshot.credentialRef) +
    ",\"providerModelName\":" + JSON.stringify(snapshot.providerModelName) +
    ",\"capabilities\":" + capabilitiesJson(snapshot.capabilities) +
    ",\"pricing\":" + pricingJson(snapshot.pricing) +
    ",\"enabled\":" + JSON.stringify(snapshot.enabled) + "}";
}

function catalogSummaryJson(summary: ModelCatalogSummaryV1): string {
  if (summary.entryType === "model") {
    return "{\"schemaVersion\":1,\"entryType\":\"model\",\"snapshot\":" + snapshotJson(summary.snapshot) + ",\"purposeCatalog\":null}";
  }
  const catalog = summary.purposeCatalog;
  return "{\"schemaVersion\":1,\"entryType\":\"purpose_catalog\",\"snapshot\":null,\"purposeCatalog\":{\"ref\":" +
    refJson(catalog.ref) + ",\"fingerprint\":" + JSON.stringify(catalog.fingerprint) +
    ",\"bindings\":" + bindingsJson(catalog.bindings) +
    ",\"createdAtMs\":" + String(catalog.createdAtMs) +
    ",\"updatedAtMs\":" + String(catalog.updatedAtMs) + "}}";
}

function bytes(value: string, maximum: number): Uint8Array {
  const output = TEXT_ENCODER.encode(value);
  if (output.byteLength < 1 || output.byteLength > maximum) return invalid();
  return new Uint8Array(output);
}

export function canonicalModelCatalogDefinitionBytes(input: unknown): Uint8Array {
  return bytes(
    "prologue-model-catalog-definition-v1\u0000" +
      catalogDefinitionJson(parseModelCatalogDefinition(input)),
    MAX_DEFINITION_BYTES,
  );
}

export function canonicalModelCatalogPatchBytes(input: unknown): Uint8Array {
  return bytes(
    "prologue-model-catalog-patch-v1\u0000" +
      catalogPatchJson(parseModelCatalogPatch(input)),
    MAX_DEFINITION_BYTES,
  );
}

export function canonicalModelCatalogFilterBytes(input: unknown): Uint8Array {
  return bytes(catalogFilterJson(parseModelCatalogFilter(input)), MAX_FILTER_BYTES);
}

export function canonicalModelCatalogSummaryBytes(input: unknown): Uint8Array {
  return bytes(catalogSummaryJson(parseModelCatalogSummary(input)), MAX_SUMMARY_BYTES);
}

export function modelCatalogDefinitionDigest(input: unknown): `sha256:${string}` {
  return sha256Digest(canonicalModelCatalogDefinitionBytes(input));
}

export function modelPatchTypedPayloadFingerprint(input: unknown): `sha256:${string}` {
  return sha256Digest(canonicalModelCatalogPatchBytes(input));
}

function changedDigest(fields: readonly string[]): `sha256:${string}` {
  return sha256Digest(TEXT_ENCODER.encode("prologue-model-changed-fields-v1\u0000" + JSON.stringify(fields)));
}

export function changedFieldsDigestForModelCreate(): `sha256:${string}` {
  return changedDigest(MODEL_CREATE_FIELDS);
}

export function changedFieldsDigestForModelUpdate(): `sha256:${string}` {
  return changedDigest(MODEL_UPDATE_FIELDS);
}

export function changedFieldsDigestForPurposeCatalog(): `sha256:${string}` {
  return changedDigest(Object.freeze(["bindings"]));
}

function refsEqual(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function definitionsEqual(left: ModelDefinition, right: ModelDefinition): boolean {
  return modelDefinitionJson(left) === modelDefinitionJson(right);
}

function binarySearchBinding(bindings: readonly ModelPurposeBindingEntryV1[], purpose: string): number {
  let lower = 0;
  let upper = bindings.length - 1;
  while (lower <= upper) {
    const middle = lower + Math.floor((upper - lower) / 2);
    const candidate = bindings[middle]!;
    if (candidate.purpose === purpose) return middle;
    if (candidate.purpose < purpose) lower = middle + 1;
    else upper = middle - 1;
  }
  return -(lower + 1);
}

export function reduceModelCatalogDefinition(
  currentInput: unknown,
  patchInput: unknown,
): ModelCatalogDefinitionV1 {
  const current = parseModelCatalogDefinition(currentInput);
  const patch = parseModelCatalogPatch(patchInput);
  if (current.entryType !== patch.entryType) return invalid();
  if (current.entryType === "model" && patch.entryType === "model") {
    if (current.model.modelId !== patch.replacement.modelId || definitionsEqual(current.model, patch.replacement)) return invalid();
    return Object.freeze({ schemaVersion: 1 as const, entryType: "model" as const, model: patch.replacement });
  }
  if (current.entryType !== "purpose_catalog" || patch.entryType !== "purpose_catalog") return invalid();
  const operation = patch.operation;
  const index = binarySearchBinding(current.bindings, operation.purpose);
  if (operation.kind === "clear") {
    if (index < 0) return notFound();
    const bindings = current.bindings.filter((_, itemIndex) => itemIndex !== index);
    return Object.freeze({ schemaVersion: 1 as const, entryType: "purpose_catalog" as const, bindings: Object.freeze(bindings) });
  }
  const bindings = current.bindings.slice();
  if (index >= 0) {
    const existing = bindings[index]!;
    if (refsEqual(existing.modelRef, operation.modelRef)) return invalid();
    bindings[index] = Object.freeze({ purpose: operation.purpose, modelRef: operation.modelRef });
  } else {
    if (bindings.length >= 128) return invalid();
    bindings.splice(-(index + 1), 0, Object.freeze({ purpose: operation.purpose, modelRef: operation.modelRef }));
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    entryType: "purpose_catalog" as const,
    bindings: Object.freeze(bindings),
  });
}

function copyModelSnapshot(input: unknown): ModelSnapshot {
  const values = closedObject(
    input,
    ["ref", "fingerprint", "createdAtMs", "updatedAtMs", "modelId", "provider", "credentialRef", "providerModelName", "capabilities", "pricing", "enabled"],
    ["ref", "fingerprint", "createdAtMs", "updatedAtMs", "modelId", "provider", "credentialRef", "providerModelName", "capabilities", "enabled"],
  );
  if (
    !isClosedInteger(values.createdAtMs, 0, Number.MAX_SAFE_INTEGER) ||
    !isClosedInteger(values.updatedAtMs, 0, Number.MAX_SAFE_INTEGER) ||
    values.createdAtMs > values.updatedAtMs
  ) return invalid();
  const definitionInput: Record<string, unknown> = {
    modelId: values.modelId,
    provider: values.provider,
    credentialRef: values.credentialRef,
    providerModelName: values.providerModelName,
    capabilities: values.capabilities,
    enabled: values.enabled,
  };
  if (Object.prototype.hasOwnProperty.call(values, "pricing")) definitionInput.pricing = values.pricing;
  const definition = parseModelDefinition(definitionInput);
  return Object.freeze({
    ref: copyModelRef(values.ref),
    fingerprint: copyDigest(values.fingerprint),
    createdAtMs: values.createdAtMs,
    updatedAtMs: values.updatedAtMs,
    ...definition,
  });
}

function copyPurposeCatalogSummary(input: unknown): Extract<ModelCatalogSummaryV1, { entryType: "purpose_catalog" }>["purposeCatalog"] {
  const values = closedObject(input, ["ref", "fingerprint", "bindings", "createdAtMs", "updatedAtMs"], ["ref", "fingerprint", "bindings", "createdAtMs", "updatedAtMs"]);
  if (
    !isClosedInteger(values.createdAtMs, 0, Number.MAX_SAFE_INTEGER) ||
    !isClosedInteger(values.updatedAtMs, 0, Number.MAX_SAFE_INTEGER) ||
    values.createdAtMs > values.updatedAtMs
  ) return invalid();
  return Object.freeze({
    ref: copyPurposeCatalogRef(values.ref),
    fingerprint: copyDigest(values.fingerprint),
    bindings: copyBindings(values.bindings),
    createdAtMs: values.createdAtMs,
    updatedAtMs: values.updatedAtMs,
  });
}

export function parseModelCatalogSummary(input: unknown): ModelCatalogSummaryV1 {
  const values = closedObject(input, ["schemaVersion", "entryType", "snapshot", "purposeCatalog"], ["schemaVersion", "entryType"]);
  if (values.schemaVersion !== 1) return invalid();
  let result: ModelCatalogSummaryV1;
  if (values.entryType === "model") {
    if (!Object.prototype.hasOwnProperty.call(values, "snapshot") || Object.prototype.hasOwnProperty.call(values, "purposeCatalog")) return invalid();
    result = Object.freeze({ schemaVersion: 1 as const, entryType: "model" as const, snapshot: copyModelSnapshot(values.snapshot) });
  } else if (values.entryType === "purpose_catalog") {
    if (!Object.prototype.hasOwnProperty.call(values, "purposeCatalog") || Object.prototype.hasOwnProperty.call(values, "snapshot")) return invalid();
    result = Object.freeze({
      schemaVersion: 1 as const,
      entryType: "purpose_catalog" as const,
      purposeCatalog: copyPurposeCatalogSummary(values.purposeCatalog),
    });
  } else {
    return invalid();
  }
  if (TEXT_ENCODER.encode(catalogSummaryJson(result)).byteLength > MAX_SUMMARY_BYTES) return invalid();
  return result;
}

export function projectModelSnapshot(
  snapshot: ModelCatalogSnapshotInput,
): ModelSnapshot {
  try {
    if (snapshot.value.entryType !== "model") return reconcile();
    const definition = parseModelDefinition(snapshot.value.model);
    const ref = copyModelRef(snapshot.ref);
    if (ref.id !== "model:" + definition.modelId) return reconcile();
    if (!isClosedInteger(snapshot.createdAtMs, 0, Number.MAX_SAFE_INTEGER) ||
      !isClosedInteger(snapshot.updatedAtMs, 0, Number.MAX_SAFE_INTEGER) ||
      snapshot.createdAtMs > snapshot.updatedAtMs) return reconcile();
    return Object.freeze({
      ref,
      fingerprint: copyDigest(snapshot.fingerprint),
      createdAtMs: snapshot.createdAtMs,
      updatedAtMs: snapshot.updatedAtMs,
      ...definition,
    });
  } catch (error) {
    return reconcile();
  }
}

export function projectModelCatalogSummary(
  snapshot: ModelCatalogSnapshotInput,
): ModelCatalogSummaryV1 {
  try {
    if (snapshot.value.entryType === "model") {
      return Object.freeze({
        schemaVersion: 1 as const,
        entryType: "model" as const,
        snapshot: projectModelSnapshot(snapshot),
      });
    }
    const ref = copyPurposeCatalogRef(snapshot.ref);
    const bindings = copyBindings(snapshot.value.bindings);
    return Object.freeze({
      schemaVersion: 1 as const,
      entryType: "purpose_catalog" as const,
      purposeCatalog: Object.freeze({
        ref,
        fingerprint: copyDigest(snapshot.fingerprint),
        bindings,
        createdAtMs: snapshot.createdAtMs,
        updatedAtMs: snapshot.updatedAtMs,
      }),
    });
  } catch (error) {
    return reconcile();
  }
}

export function modelCatalogMatches(
  definitionInput: unknown,
  filterInput: unknown,
): boolean {
  const definition = parseModelCatalogDefinition(definitionInput);
  const filter = parseModelCatalogFilter(filterInput);
  if (definition.entryType !== filter.entryType) return false;
  if (filter.entryType === "purpose_catalog") return true;
  if (definition.entryType !== "model") return false;
  const model = definition.model;
  return (filter.enabled === undefined || model.enabled === filter.enabled) &&
    (filter.providerId === undefined || model.provider.descriptor.providerId === filter.providerId) &&
    (filter.adapterRef === undefined || refsEqual(model.provider.adapterRef, filter.adapterRef));
}

export function purposeBindingSnapshot(
  catalog: Extract<ModelCatalogSummaryV1, { entryType: "purpose_catalog" }>["purposeCatalog"],
  purposeInput: unknown,
): ModelPurposeBindingSnapshot {
  if (!isUtf8String(purposeInput, 1, 64, MODEL_ID_PATTERN)) return invalid();
  const purpose = purposeInput;
  const index = binarySearchBinding(catalog.bindings, purpose);
  if (index < 0) return notFound();
  const entry = catalog.bindings[index]!;
  return Object.freeze({
    purpose,
    modelRef: Object.freeze({ ...entry.modelRef }),
    bindingRevision: catalog.ref.revision,
    bindingFingerprint: purposeBindingFingerprint(catalog.ref, purpose, entry.modelRef),
    catalogFingerprint: catalog.fingerprint,
    createdAtMs: catalog.createdAtMs,
    updatedAtMs: catalog.updatedAtMs,
  });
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
  const length = parts.reduce((total, part) => total + part.byteLength, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

export function purposeBindingFingerprint(
  catalogRefInput: unknown,
  purposeInput: unknown,
  modelRefInput: unknown,
): `sha256:${string}` {
  const catalogRef = copyPurposeCatalogRef(catalogRefInput);
  if (!isUtf8String(purposeInput, 1, 64, MODEL_ID_PATTERN)) return invalid();
  const modelRef = copyModelRef(modelRefInput);
  return sha256Digest(concat([
    TEXT_ENCODER.encode("prologue-model-purpose-binding-v1\u0000"),
    frame(canonicalExactRefBytes(catalogRef, "model")),
    frame(TEXT_ENCODER.encode(purposeInput)),
    frame(canonicalExactRefBytes(modelRef, "model")),
  ]));
}

export function projectModelMutationReceipt(
  receipt: ModelCatalogMutationReceiptInput,
): ModelMutationReceipt {
  try {
    const snapshot = projectModelSnapshot(receipt.snapshot);
    if (!refsEqual(snapshot.ref, receipt.ref)) return reconcile();
    return Object.freeze({
      ref: Object.freeze({ ...snapshot.ref }),
      snapshot,
      commandFingerprint: copyDigest(receipt.commandFingerprint),
      changedFieldsDigest: copyDigest(receipt.changedFieldsDigest),
      mutationReceiptRef: copyExactRef(receipt.receiptRef, "admin-mutation-receipt"),
    });
  } catch (error) {
    return reconcile();
  }
}

export function projectModelDeleteReceipt(
  receipt: ModelCatalogDeleteReceiptInput,
): ModelDeleteReceipt {
  try {
    return Object.freeze({
      previousRef: copyModelRef(receipt.previousRef),
      tombstoneRef: copyModelRef(receipt.tombstoneRef),
      commandFingerprint: copyDigest(receipt.commandFingerprint),
      mutationReceiptRef: copyExactRef(receipt.mutationReceiptRef, "admin-mutation-receipt"),
    });
  } catch {
    return reconcile();
  }
}

export function projectPurposeBindingReceipt(
  receipt: ModelCatalogMutationReceiptInput,
  purposeInput: unknown,
  state: "bound" | "unbound",
): ModelPurposeBindingReceipt {
  try {
    if (receipt.snapshot.value.entryType !== "purpose_catalog") return reconcile();
    const summary = projectModelCatalogSummary(receipt.snapshot);
    if (summary.entryType !== "purpose_catalog") return reconcile();
    if (!isUtf8String(purposeInput, 1, 64, MODEL_ID_PATTERN)) return invalid();
    const base = {
      purpose: purposeInput,
      bindingRevision: summary.purposeCatalog.ref.revision,
      catalogFingerprint: summary.purposeCatalog.fingerprint,
      createdAtMs: summary.purposeCatalog.createdAtMs,
      updatedAtMs: summary.purposeCatalog.updatedAtMs,
      commandFingerprint: copyDigest(receipt.commandFingerprint),
      changedFieldsDigest: copyDigest(receipt.changedFieldsDigest),
      mutationReceiptRef: copyExactRef(receipt.receiptRef, "admin-mutation-receipt"),
    };
    if (state === "unbound") {
      if (binarySearchBinding(summary.purposeCatalog.bindings, purposeInput) >= 0) return reconcile();
      return Object.freeze({ ...base, state: "unbound" as const });
    }
    const binding = purposeBindingSnapshot(summary.purposeCatalog, purposeInput);
    return Object.freeze({
      ...binding,
      state: "bound" as const,
      commandFingerprint: base.commandFingerprint,
      changedFieldsDigest: base.changedFieldsDigest,
      mutationReceiptRef: base.mutationReceiptRef,
    });
  } catch (error) {
    return reconcile();
  }
}

const MODEL_ERROR_POLICY: Readonly<Record<ModelAdminErrorCode, Readonly<{
  retry: "never" | "same_operation";
  recovery: "fix_input" | "refresh_ref" | "reconcile";
}>>> = Object.freeze({
  MODEL_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_ALREADY_EXISTS: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_NOT_FOUND: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  MODEL_REVISION_CONFLICT: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  MODEL_ADMIN_UNAVAILABLE: Object.freeze({ retry: "same_operation", recovery: "reconcile" }),
  IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  CURSOR_INVALID: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  RECONCILIATION_REQUIRED: Object.freeze({ retry: "never", recovery: "reconcile" }),
});

export function createModelAdminError(code: ModelAdminErrorCode): ModelAdminError {
  const policy = MODEL_ERROR_POLICY[code];
  const error = new Error(code) as ModelAdminError;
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

function hasFrozenDataDescriptor(input: object, key: PropertyKey, value: unknown, enumerable: boolean): boolean {
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  return descriptor !== undefined && "value" in descriptor &&
    descriptor.value === value && descriptor.enumerable === enumerable &&
    descriptor.configurable === false && descriptor.writable === false;
}

function isIgnorableJscEngineErrorKey(input: object, key: PropertyKey): boolean {
  if (key !== "line" && key !== "column" && key !== "sourceURL") return false;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return Boolean(descriptor && "value" in descriptor && descriptor.enumerable === false);
  } catch {
    return false;
  }
}

function hasExactOwnKeys(input: object, expected: readonly string[]): boolean {
  const keys = Reflect.ownKeys(input).filter((key) => !isIgnorableJscEngineErrorKey(input, key));
  return keys.length === expected.length &&
    keys.every((key) => typeof key === "string" && expected.includes(key));
}

function isAcceptedErrorObject(error: unknown): error is Error {
  if (typeof error !== "object" || error === null) return false;
  try {
    return Object.getPrototypeOf(error) === Error.prototype && Object.isFrozen(error);
  } catch {
    return false;
  }
}

function isModelError(error: unknown): error is ModelAdminError {
  if (!isAcceptedErrorObject(error)) return false;
  try {
    const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
    if (typeof code !== "string" || !Object.hasOwn(MODEL_ERROR_POLICY, code)) return false;
    const policy = MODEL_ERROR_POLICY[code as ModelAdminErrorCode];
    if (!hasExactOwnKeys(error, ["name", "message", "stack", "code", "retry", "recovery"])) return false;
    return hasFrozenDataDescriptor(error, "name", "ModelDomainError", true) &&
      hasFrozenDataDescriptor(error, "code", code, true) &&
      hasFrozenDataDescriptor(error, "retry", policy.retry, true) &&
      hasFrozenDataDescriptor(error, "recovery", policy.recovery, true) &&
      hasFrozenDataDescriptor(error, "message", code, false) &&
      hasFrozenDataDescriptor(error, "stack", undefined, false);
  } catch {
    return false;
  }
}

export function mapModelAdminError(error: unknown): ModelAdminError {
  if (isModelError(error)) return createModelAdminError(error.code);
  return createModelAdminError("RECONCILIATION_REQUIRED");
}
