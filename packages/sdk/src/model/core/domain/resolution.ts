import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import {
  decodeExactRefV1,
  encodeCanonicalExactRefV1,
} from "../../../kernel/core/index.js";
import {
  parseModelCatalogDefinition,
  mapModelAdminError,
  projectModelSnapshot,
  purposeBindingFingerprint,
  validateModelPurpose,
  type ModelCapabilities,
  type ModelCatalogDefinitionV1,
  type ModelPurposeBindingSnapshot,
  type ModelSnapshot,
} from "./model.js";
import {
  providerAdapterDescriptorDigest,
  providerAdapterRef,
  validateProviderAdapterDescriptor,
  type ProviderAdapterDescriptor,
} from "./provider.js";

type ResolutionCatalogSnapshot = Readonly<{
  ref: ExactRef<"model">;
  value: Readonly<ModelCatalogDefinitionV1>;
  fingerprint: `sha256:${string}`;
  createdAtMs: number;
  updatedAtMs: number;
}>;

type ResolutionFrozenResources = Readonly<{
  resources: readonly Readonly<{ snapshot: ResolutionCatalogSnapshot }>[];
}>;

type ResolutionCredentialState =
  | Readonly<{ state: "ready"; providerId: string }>
  | Readonly<{ state: "reauth_required" | "unavailable" | "deleted" }>;

export type ModelResolutionErrorCode =
  | "MODEL_INPUT_INVALID"
  | "MODEL_RESOLUTION_DENIED"
  | "MODEL_RESOLUTION_AMBIGUOUS"
  | "MODEL_REF_STALE"
  | "MODEL_CAPABILITY_MISMATCH"
  | "IDEMPOTENCY_CONFLICT"
  | "CREDENTIAL_NOT_FOUND"
  | "REAUTH_REQUIRED"
  | "CREDENTIAL_UNAVAILABLE"
  | "ATTACHMENT_MISSING"
  | "ATTACHMENT_MISMATCH"
  | "RECONCILIATION_REQUIRED";

export type ModelResolutionErrorRecovery =
  | "fix_input"
  | "refresh_ref"
  | "reconcile"
  | "reauthenticate"
  | "recompose_runtime";

export interface ModelResolutionError extends Error {
  readonly name: "ModelDomainError";
  readonly code: ModelResolutionErrorCode;
  readonly retry: "never" | "same_operation" | "after_reauth";
  readonly recovery: ModelResolutionErrorRecovery;
}

export interface ModelCapabilityRequirementV1 {
  readonly schemaVersion: 1;
  readonly input: readonly ("text" | "image")[];
  readonly toolCalls: boolean;
  readonly nativeStructuredOutput: boolean;
  readonly reasoning: "none" | "optional" | "required";
  readonly minInputTokens?: number;
  readonly minOutputTokens?: number;
  readonly options: Readonly<{
    readonly temperature?: number;
    readonly topP?: number;
    readonly stopSequenceCount?: number;
    readonly maxStopSequenceUtf8Bytes?: number;
    readonly seed: boolean;
    readonly toolChoice?: "auto" | "none" | "required" | "exact_tool";
    readonly parallelToolCalls: boolean;
    readonly reasoningEffort?: "minimal" | "low" | "medium" | "high" | "xhigh";
  }>;
}

export type ResolveModelSelectionV1 =
  | Readonly<{ readonly kind: "exact"; readonly modelRef: ExactRef<"model"> }>
  | Readonly<{ readonly kind: "purpose"; readonly purpose: string }>;

export interface ResolveModelInputV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef?: ExactRef<"operation">;
  readonly selection: ResolveModelSelectionV1;
  readonly requiredCapabilities: ModelCapabilityRequirementV1;
  readonly idempotencyKey: string;
}

export type ResolveModelInput = ResolveModelInputV1;

export type ReplayModelResolutionByKeyInputV1 = Readonly<{
  schemaVersion: 1;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  selection: ResolveModelSelectionV1;
  requiredCapabilities: ModelCapabilityRequirementV1;
  idempotencyKey: string;
}>;

export type ReplayModelResolutionByKeyResultV1 =
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "present"; receipt: ModelResolutionReceiptV1 }>;

export type ModelResolutionSource = "exact" | "purpose_binding";

export interface ModelResolutionPurposeBindingV1 {
  readonly purpose: string;
  readonly catalogRef: ExactRef<"model">;
  readonly catalogFingerprint: `sha256:${string}`;
  readonly bindingFingerprint: `sha256:${string}`;
}

export interface ModelResolutionReceiptV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef?: ExactRef<"operation">;
  readonly source: ModelResolutionSource;
  readonly modelRef: ExactRef<"model">;
  readonly modelFingerprint: `sha256:${string}`;
  readonly providerId: string;
  readonly credentialRef: ExactRef<"credential">;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly adapterDescriptorDigest: `sha256:${string}`;
  readonly providerModelName: string;
  readonly capabilityRequirementDigest: `sha256:${string}`;
  readonly capabilityFingerprint: `sha256:${string}`;
  readonly frozenBundleRef: ExactRef<"frozen-resource-bundle">;
  readonly frozenBundleReceiptDigest: `sha256:${string}`;
  readonly purposeBinding?: ModelResolutionPurposeBindingV1;
  readonly receiptDigest: `sha256:${string}`;
}

export type ModelResolutionReceipt = ModelResolutionReceiptV1;

type ClosedProviderUseLeaseProjection = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"provider-adapter">;
  readonly runtimeInstanceId: string;
  readonly descriptorDigest: `sha256:${string}`;
  readonly implementationFingerprint: `sha256:${string}`;
  readonly attachmentReceiptDigest: `sha256:${string}`;
  readonly leaseDigest: `sha256:${string}`;
  readonly adapter: object;
}>;

export interface ModelResolvedUseV1 {
  readonly schemaVersion: 1;
  readonly receipt: ModelResolutionReceiptV1;
  readonly frozenModel: ModelSnapshot;
  readonly modelUseDigest: `sha256:${string}`;
  readonly providerLeaseDigest: `sha256:${string}`;
  readonly providerUseLease: ClosedProviderUseLeaseProjection;
}

export interface ModelResolutionService {
  resolve(input: ResolveModelInputV1): Promise<ModelResolutionReceiptV1>;
  replayByKey(input: ReplayModelResolutionByKeyInputV1): Promise<ReplayModelResolutionByKeyResultV1>;
  prepareUse(receipt: ModelResolutionReceiptV1): Promise<ModelResolvedUseV1>;
}

type ClosedValues = Readonly<Record<string, unknown>>;

const TEXT_ENCODER = new TextEncoder();
const EMPTY = new Uint8Array(0);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REQUIREMENT_INPUT_ORDER = Object.freeze(["text", "image"] as const);
const PURPOSE_CATALOG_ID = "model-purpose-bindings";
const MAX_TOKEN = 2_147_483_647;

const RESOLUTION_ERROR_POLICY: Readonly<Record<ModelResolutionErrorCode, Readonly<{
  retry: ModelResolutionError["retry"];
  recovery: ModelResolutionErrorRecovery;
}>>> = Object.freeze({
  MODEL_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_RESOLUTION_DENIED: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  MODEL_RESOLUTION_AMBIGUOUS: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  MODEL_REF_STALE: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  MODEL_CAPABILITY_MISMATCH: Object.freeze({ retry: "never", recovery: "fix_input" }),
  IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  CREDENTIAL_NOT_FOUND: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  REAUTH_REQUIRED: Object.freeze({ retry: "after_reauth", recovery: "reauthenticate" }),
  CREDENTIAL_UNAVAILABLE: Object.freeze({ retry: "same_operation", recovery: "reconcile" }),
  ATTACHMENT_MISSING: Object.freeze({ retry: "never", recovery: "recompose_runtime" }),
  ATTACHMENT_MISMATCH: Object.freeze({ retry: "never", recovery: "recompose_runtime" }),
  RECONCILIATION_REQUIRED: Object.freeze({ retry: "never", recovery: "reconcile" }),
});

const RESOLUTION_CODES = Object.freeze(Object.keys(RESOLUTION_ERROR_POLICY) as ModelResolutionErrorCode[]);

function invalid(): never {
  throw createModelResolutionError("MODEL_INPUT_INVALID");
}

function denied(): never {
  throw createModelResolutionError("MODEL_RESOLUTION_DENIED");
}

function ambiguous(): never {
  throw createModelResolutionError("MODEL_RESOLUTION_AMBIGUOUS");
}

function stale(): never {
  throw createModelResolutionError("MODEL_REF_STALE");
}

function mismatch(): never {
  throw createModelResolutionError("MODEL_CAPABILITY_MISMATCH");
}

function attachmentMismatch(): never {
  throw createModelResolutionError("ATTACHMENT_MISMATCH");
}

function reconcile(): never {
  throw createModelResolutionError("RECONCILIATION_REQUIRED");
}

export function createModelResolutionError(code: ModelResolutionErrorCode): ModelResolutionError {
  const policy = RESOLUTION_ERROR_POLICY[code];
  if (policy === undefined) return invalid();
  const error = new Error(code) as ModelResolutionError;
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

export function isModelResolutionError(error: unknown): error is ModelResolutionError {
  if (typeof error !== "object" || error === null) return false;
  try {
    if (Object.getPrototypeOf(error) !== Error.prototype || !Object.isFrozen(error)) return false;
    const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
    return typeof code === "string" && Object.hasOwn(RESOLUTION_ERROR_POLICY, code) &&
      Object.getOwnPropertyDescriptor(error, "name")?.value === "ModelDomainError";
  } catch {
    return false;
  }
}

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
  const length = parts.reduce((total, part) => total + part.byteLength, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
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

function isIdempotencyKey(value: unknown): value is string {
  return typeof value === "string" &&
    TEXT_ENCODER.encode(value).byteLength >= 1 &&
    TEXT_ENCODER.encode(value).byteLength <= 256 &&
    IDEMPOTENCY_KEY_PATTERN.test(value);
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
  return Object.freeze(output);
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") return invalid();
  return decoded.value;
}

function canonicalRefBytes<K extends string>(input: ExactRef<K>, kind: K): Uint8Array {
  const encoded = encodeCanonicalExactRefV1(input, kind);
  if (encoded.status !== "ok") return invalid();
  return encoded.bytes;
}

function copyPublicModelRef(input: unknown): ExactRef<"model"> {
  const ref = copyRef(input, "model");
  if (ref.id === PURPOSE_CATALOG_ID) return invalid();
  if (!ref.id.startsWith("model:")) return invalid();
  return ref;
}

function copyDigest(input: unknown): `sha256:${string}` {
  if (!isDigest(input)) return invalid();
  return input;
}

function refsEqual<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function copyRequirementInput(input: unknown): readonly ("text" | "image")[] {
  const values = denseArray(input, 2);
  if (values.length < 1) return invalid();
  const result: ("text" | "image")[] = [];
  let previous = -1;
  for (const value of values) {
    if (value !== "text" && value !== "image") return invalid();
    const index = REQUIREMENT_INPUT_ORDER.indexOf(value);
    if (index < 0 || index <= previous) return invalid();
    previous = index;
    result.push(value);
  }
  return Object.freeze(result);
}

export function parseModelCapabilityRequirement(input: unknown): ModelCapabilityRequirementV1 {
  const values = closedObject(
    input,
    [
      "schemaVersion", "input", "toolCalls", "nativeStructuredOutput", "reasoning",
      "minInputTokens", "minOutputTokens", "options",
    ],
    ["schemaVersion", "input", "toolCalls", "nativeStructuredOutput", "reasoning", "options"],
  );
  if (values.schemaVersion !== 1) return invalid();
  if (
    typeof values.toolCalls !== "boolean" ||
    typeof values.nativeStructuredOutput !== "boolean" ||
    (values.reasoning !== "none" && values.reasoning !== "optional" && values.reasoning !== "required")
  ) return invalid();
  const optionsValues = closedObject(
    values.options,
    [
      "temperature", "topP", "stopSequenceCount", "maxStopSequenceUtf8Bytes",
      "seed", "toolChoice", "parallelToolCalls", "reasoningEffort",
    ],
    ["seed", "parallelToolCalls"],
  );
  if (typeof optionsValues.seed !== "boolean" || typeof optionsValues.parallelToolCalls !== "boolean") {
    return invalid();
  }
  const hasStopCount = Object.prototype.hasOwnProperty.call(optionsValues, "stopSequenceCount");
  const hasStopBytes = Object.prototype.hasOwnProperty.call(optionsValues, "maxStopSequenceUtf8Bytes");
  if (hasStopCount !== hasStopBytes) return invalid();
  const options: {
    temperature?: number;
    topP?: number;
    stopSequenceCount?: number;
    maxStopSequenceUtf8Bytes?: number;
    seed: boolean;
    toolChoice?: "auto" | "none" | "required" | "exact_tool";
    parallelToolCalls: boolean;
    reasoningEffort?: "minimal" | "low" | "medium" | "high" | "xhigh";
  } = {
    seed: optionsValues.seed,
    parallelToolCalls: optionsValues.parallelToolCalls,
  };
  if (Object.prototype.hasOwnProperty.call(optionsValues, "temperature")) {
    if (!isClosedNumber(optionsValues.temperature, 0, 2)) return invalid();
    options.temperature = optionsValues.temperature;
  }
  if (Object.prototype.hasOwnProperty.call(optionsValues, "topP")) {
    if (!isClosedNumber(optionsValues.topP, 0, 1)) return invalid();
    options.topP = optionsValues.topP;
  }
  if (hasStopCount) {
    if (
      !isClosedInteger(optionsValues.stopSequenceCount, 1, Number.MAX_SAFE_INTEGER) ||
      !isClosedInteger(optionsValues.maxStopSequenceUtf8Bytes, 1, Number.MAX_SAFE_INTEGER)
    ) return invalid();
    options.stopSequenceCount = optionsValues.stopSequenceCount;
    options.maxStopSequenceUtf8Bytes = optionsValues.maxStopSequenceUtf8Bytes;
  }
  if (Object.prototype.hasOwnProperty.call(optionsValues, "toolChoice")) {
    const toolChoice = optionsValues.toolChoice;
    if (toolChoice !== "auto" && toolChoice !== "none" && toolChoice !== "required" && toolChoice !== "exact_tool") {
      return invalid();
    }
    options.toolChoice = toolChoice;
  }
  if (Object.prototype.hasOwnProperty.call(optionsValues, "reasoningEffort")) {
    const effort = optionsValues.reasoningEffort;
    if (
      effort !== "minimal" && effort !== "low" && effort !== "medium" &&
      effort !== "high" && effort !== "xhigh"
    ) return invalid();
    options.reasoningEffort = effort;
  }
  const result: {
    schemaVersion: 1;
    input: readonly ("text" | "image")[];
    toolCalls: boolean;
    nativeStructuredOutput: boolean;
    reasoning: "none" | "optional" | "required";
    minInputTokens?: number;
    minOutputTokens?: number;
    options: typeof options;
  } = {
    schemaVersion: 1,
    input: copyRequirementInput(values.input),
    toolCalls: values.toolCalls,
    nativeStructuredOutput: values.nativeStructuredOutput,
    reasoning: values.reasoning,
    options: Object.freeze(options),
  };
  if (Object.prototype.hasOwnProperty.call(values, "minInputTokens")) {
    if (!isClosedInteger(values.minInputTokens, 1, MAX_TOKEN)) return invalid();
    result.minInputTokens = values.minInputTokens;
  }
  if (Object.prototype.hasOwnProperty.call(values, "minOutputTokens")) {
    if (!isClosedInteger(values.minOutputTokens, 1, MAX_TOKEN)) return invalid();
    result.minOutputTokens = values.minOutputTokens;
  }
  return Object.freeze(result);
}

function parseSelection(input: unknown): ResolveModelSelectionV1 {
  const values = closedObject(input, ["kind", "modelRef", "purpose"], ["kind"]);
  if (values.kind === "exact") {
    if (Object.prototype.hasOwnProperty.call(values, "purpose") || !Object.prototype.hasOwnProperty.call(values, "modelRef")) {
      return invalid();
    }
    return Object.freeze({ kind: "exact" as const, modelRef: copyPublicModelRef(values.modelRef) });
  }
  if (values.kind === "purpose") {
    if (Object.prototype.hasOwnProperty.call(values, "modelRef") || !Object.prototype.hasOwnProperty.call(values, "purpose")) {
      return invalid();
    }
    return Object.freeze({ kind: "purpose" as const, purpose: validateModelPurpose(values.purpose) });
  }
  return invalid();
}

export function parseResolveModelInput(input: unknown): ResolveModelInputV1 {
  const values = closedObject(
    input,
    ["schemaVersion", "sessionRef", "operationRef", "selection", "requiredCapabilities", "idempotencyKey"],
    ["schemaVersion", "sessionRef", "selection", "requiredCapabilities", "idempotencyKey"],
  );
  if (values.schemaVersion !== 1 || !isIdempotencyKey(values.idempotencyKey)) return invalid();
  const result: {
    schemaVersion: 1;
    sessionRef: ExactRef<"session">;
    operationRef?: ExactRef<"operation">;
    selection: ResolveModelSelectionV1;
    requiredCapabilities: ModelCapabilityRequirementV1;
    idempotencyKey: string;
  } = {
    schemaVersion: 1,
    sessionRef: copyRef(values.sessionRef, "session"),
    selection: parseSelection(values.selection),
    requiredCapabilities: parseModelCapabilityRequirement(values.requiredCapabilities),
    idempotencyKey: values.idempotencyKey,
  };
  if (Object.prototype.hasOwnProperty.call(values, "operationRef")) {
    result.operationRef = copyRef(values.operationRef, "operation");
  }
  return Object.freeze(result);
}

export function parseReplayModelResolutionByKeyInput(input: unknown): ReplayModelResolutionByKeyInputV1 {
  const parsed = parseResolveModelInput(input);
  if (parsed.operationRef === undefined) return invalid();
  return Object.freeze({
    schemaVersion: 1 as const,
    sessionRef: parsed.sessionRef,
    operationRef: parsed.operationRef,
    selection: parsed.selection,
    requiredCapabilities: parsed.requiredCapabilities,
    idempotencyKey: parsed.idempotencyKey,
  });
}

export type ModelResolutionCommandKeyCommand = Readonly<{
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  selection: ResolveModelSelectionV1;
  requiredCapabilities: ModelCapabilityRequirementV1;
  idempotencyKey: string;
}>;

export function parseModelResolutionCommandKeyInput(input: unknown): ModelResolutionCommandKeyCommand {
  const values = closedObject(
    input,
    ["sessionRef", "operationRef", "selection", "requiredCapabilities", "idempotencyKey"],
    ["sessionRef", "operationRef", "selection", "requiredCapabilities", "idempotencyKey"],
  );
  if (!isIdempotencyKey(values.idempotencyKey)) return invalid();
  return Object.freeze({
    sessionRef: copyRef(values.sessionRef, "session"),
    operationRef: copyRef(values.operationRef, "operation"),
    selection: parseSelection(values.selection),
    requiredCapabilities: parseModelCapabilityRequirement(values.requiredCapabilities),
    idempotencyKey: values.idempotencyKey,
  });
}

function closedFrozenOwn(
  input: unknown,
  expected: readonly string[],
): ClosedValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return reconcile();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype || !Object.isFrozen(input)) return reconcile();
    const keys = Reflect.ownKeys(input);
    if (keys.length !== expected.length || keys.some((key) => typeof key !== "string" || !expected.includes(key))) {
      return reconcile();
    }
    const output: Record<string, unknown> = {};
    for (const key of expected) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        !descriptor || !("value" in descriptor) || descriptor.value === undefined ||
        descriptor.enumerable !== true || descriptor.configurable !== false || descriptor.writable !== false
      ) return reconcile();
      output[key] = descriptor.value;
    }
    return Object.freeze(output);
  } catch (error) {
    if (isModelResolutionError(error)) throw error;
    return reconcile();
  }
}

function denseFrozenOwnArray(input: unknown): readonly unknown[] {
  if (!Array.isArray(input)) return reconcile();
  try {
    if (Object.getPrototypeOf(input) !== Array.prototype || !Object.isFrozen(input)) return reconcile();
    const length = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !length || !("value" in length) || !Number.isSafeInteger(length.value) || length.value < 0 ||
      length.enumerable !== false || length.configurable !== false || length.writable !== false
    ) return reconcile();
    const keys = Reflect.ownKeys(input);
    if (keys.length !== length.value + 1 || !keys.includes("length")) return reconcile();
    const output: unknown[] = [];
    for (let index = 0; index < length.value; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (
        !descriptor || !("value" in descriptor) || descriptor.value === undefined ||
        descriptor.enumerable !== true || descriptor.configurable !== false || descriptor.writable !== false
      ) return reconcile();
      output.push(descriptor.value);
    }
    return Object.freeze(output);
  } catch (error) {
    if (isModelResolutionError(error)) throw error;
    return reconcile();
  }
}

function copyCatalogSnapshot(input: unknown): ResolutionCatalogSnapshot {
  const values = closedFrozenOwn(
    input,
    ["ref", "value", "fingerprint", "createdAtMs", "updatedAtMs"],
  );
  if (!isClosedInteger(values.createdAtMs, 0, Number.MAX_SAFE_INTEGER)) return reconcile();
  if (!isClosedInteger(values.updatedAtMs, 0, Number.MAX_SAFE_INTEGER)) return reconcile();
  if ((values.updatedAtMs as number) < (values.createdAtMs as number)) return reconcile();
  let value: ModelCatalogDefinitionV1;
  try {
    value = parseModelCatalogDefinition(values.value);
  } catch {
    return reconcile();
  }
  return Object.freeze({
    ref: copyRef(values.ref, "model"),
    value,
    fingerprint: copyDigest(values.fingerprint),
    createdAtMs: values.createdAtMs as number,
    updatedAtMs: values.updatedAtMs as number,
  });
}

export type ModelResolutionCommandKeyPresent = Readonly<{
  kind: "present";
  bundle: Readonly<{
    bundleRef: ExactRef<"frozen-resource-bundle">;
    resources: readonly Readonly<{ snapshot: ResolutionCatalogSnapshot }>[];
    receiptDigest: `sha256:${string}`;
  }>;
  historicalSessionRef: ExactRef<"session">;
  historicalOperationRef: ExactRef<"operation">;
  capabilityContextDigest: `sha256:${string}`;
}>;

export type ModelResolutionCommandKeyResult =
  | Readonly<{ kind: "absent" }>
  | ModelResolutionCommandKeyPresent;

export function decodeModelResolutionReadByCommandKeyResult(
  input: unknown,
): ModelResolutionCommandKeyResult {
  const kindHolder = typeof input === "object" && input !== null && !Array.isArray(input)
    ? input
    : reconcile();
  let kind: unknown;
  try {
    if (Object.getPrototypeOf(kindHolder) !== Object.prototype || !Object.isFrozen(kindHolder)) {
      return reconcile();
    }
    const kindDescriptor = Object.getOwnPropertyDescriptor(kindHolder, "kind");
    if (
      !kindDescriptor || !("value" in kindDescriptor) || kindDescriptor.enumerable !== true ||
      kindDescriptor.configurable !== false || kindDescriptor.writable !== false
    ) return reconcile();
    kind = kindDescriptor.value;
  } catch (error) {
    if (isModelResolutionError(error)) throw error;
    return reconcile();
  }
  if (kind === "absent") {
    closedFrozenOwn(kindHolder, ["kind"]);
    return Object.freeze({ kind: "absent" as const });
  }
  if (kind !== "present") return reconcile();
  const values = closedFrozenOwn(kindHolder, [
    "kind", "bundle", "historicalSessionRef", "historicalOperationRef", "capabilityContextDigest",
  ]);
  const bundleValues = closedFrozenOwn(values.bundle, ["bundleRef", "resources", "receiptDigest"]);
  const resources = denseFrozenOwnArray(bundleValues.resources).map((entry) => {
    const entryValues = closedFrozenOwn(entry, ["snapshot"]);
    return Object.freeze({ snapshot: copyCatalogSnapshot(entryValues.snapshot) });
  });
  return Object.freeze({
    kind: "present" as const,
    bundle: Object.freeze({
      bundleRef: copyRef(bundleValues.bundleRef, "frozen-resource-bundle"),
      resources: Object.freeze(resources),
      receiptDigest: copyDigest(bundleValues.receiptDigest),
    }),
    historicalSessionRef: copyRef(values.historicalSessionRef, "session"),
    historicalOperationRef: copyRef(values.historicalOperationRef, "operation"),
    capabilityContextDigest: copyDigest(values.capabilityContextDigest),
  });
}

function inspectFrozenSelection(
  bundle: ResolutionFrozenResources,
  selection: ResolveModelSelectionV1,
): "match" | "mismatch" | "malformed" {
  try {
    const modelEntries = bundle.resources.filter((entry) => {
      const value = entry.snapshot.value as { entryType?: unknown };
      return value.entryType === "model";
    });
    const purposeEntries = bundle.resources.filter((entry) => {
      const value = entry.snapshot.value as { entryType?: unknown };
      return value.entryType === "purpose_catalog";
    });
    if (selection.kind === "exact") {
      if (bundle.resources.length !== 1 || modelEntries.length !== 1 || purposeEntries.length !== 0) {
        return "mismatch";
      }
      const modelSnapshot = modelEntries[0]?.snapshot;
      if (!modelSnapshot) return "malformed";
      return refsEqual(modelSnapshot.ref, selection.modelRef) ? "match" : "mismatch";
    }
    if (bundle.resources.length !== 2 || modelEntries.length !== 1 || purposeEntries.length !== 1) {
      return "mismatch";
    }
    const modelSnapshot = modelEntries[0]?.snapshot;
    const purposeSnapshot = purposeEntries[0]?.snapshot;
    if (!modelSnapshot || !purposeSnapshot) return "malformed";
    if (purposeSnapshot.ref.id !== PURPOSE_CATALOG_ID) return "mismatch";
    let catalog;
    try {
      catalog = parseModelCatalogDefinition(purposeSnapshot.value);
    } catch {
      return "malformed";
    }
    if (catalog.entryType !== "purpose_catalog") return "malformed";
    const matches = catalog.bindings.filter((entry) => entry.purpose === selection.purpose);
    if (matches.length !== 1) return "mismatch";
    const entry = matches[0];
    if (!entry || !refsEqual(entry.modelRef, modelSnapshot.ref)) return "mismatch";
    return "match";
  } catch {
    return "malformed";
  }
}

export function assertFrozenCommandKeyRelation(
  command: ModelResolutionCommandKeyCommand,
  present: ModelResolutionCommandKeyPresent,
  mismatchCode: "IDEMPOTENCY_CONFLICT" | "RECONCILIATION_REQUIRED",
): void {
  const mismatch = (): never => {
    throw createModelResolutionError(mismatchCode);
  };
  if (!refsEqual(present.historicalSessionRef, command.sessionRef)) return mismatch();
  if (present.historicalOperationRef.id !== command.operationRef.id) return mismatch();
  const selectionResult = inspectFrozenSelection(present.bundle, command.selection);
  if (selectionResult === "malformed") return reconcile();
  if (selectionResult === "mismatch") return mismatch();
  const recomputed = computeCapabilityContextDigestFromInput(Object.freeze({
    schemaVersion: 1 as const,
    sessionRef: present.historicalSessionRef,
    operationRef: present.historicalOperationRef,
    selection: command.selection,
    requiredCapabilities: command.requiredCapabilities,
    idempotencyKey: command.idempotencyKey,
  }));
  if (recomputed !== present.capabilityContextDigest) return mismatch();
}

export function historicalResolveInputFor(
  command: ModelResolutionCommandKeyCommand,
  present: ModelResolutionCommandKeyPresent,
): ResolveModelInputV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    sessionRef: Object.freeze({
      kind: present.historicalSessionRef.kind,
      id: present.historicalSessionRef.id,
      revision: present.historicalSessionRef.revision,
    }),
    operationRef: Object.freeze({
      kind: present.historicalOperationRef.kind,
      id: present.historicalOperationRef.id,
      revision: present.historicalOperationRef.revision,
    }),
    selection: command.selection,
    requiredCapabilities: command.requiredCapabilities,
    idempotencyKey: command.idempotencyKey,
  });
}

function parsePurposeBinding(input: unknown): ModelResolutionPurposeBindingV1 {
  const values = closedObject(
    input,
    ["purpose", "catalogRef", "catalogFingerprint", "bindingFingerprint"],
    ["purpose", "catalogRef", "catalogFingerprint", "bindingFingerprint"],
  );
  const catalogRef = copyRef(values.catalogRef, "model");
  if (catalogRef.id !== PURPOSE_CATALOG_ID) return invalid();
  return Object.freeze({
    purpose: validateModelPurpose(values.purpose),
    catalogRef,
    catalogFingerprint: copyDigest(values.catalogFingerprint),
    bindingFingerprint: copyDigest(values.bindingFingerprint),
  });
}

export function parseModelResolutionReceipt(input: unknown): ModelResolutionReceiptV1 {
  const values = closedObject(
    input,
    [
      "schemaVersion", "sessionRef", "operationRef", "source", "modelRef", "modelFingerprint",
      "providerId", "credentialRef", "adapterRef", "adapterDescriptorDigest", "providerModelName",
      "capabilityRequirementDigest", "capabilityFingerprint", "frozenBundleRef",
      "frozenBundleReceiptDigest", "purposeBinding", "receiptDigest",
    ],
    [
      "schemaVersion", "sessionRef", "source", "modelRef", "modelFingerprint", "providerId",
      "credentialRef", "adapterRef", "adapterDescriptorDigest", "providerModelName",
      "capabilityRequirementDigest", "capabilityFingerprint", "frozenBundleRef",
      "frozenBundleReceiptDigest", "receiptDigest",
    ],
  );
  if (values.schemaVersion !== 1) return invalid();
  if (values.source !== "exact" && values.source !== "purpose_binding") return invalid();
  const hasPurpose = Object.prototype.hasOwnProperty.call(values, "purposeBinding");
  if (values.source === "exact" && hasPurpose) return invalid();
  if (values.source === "purpose_binding" && !hasPurpose) return invalid();
  const result: {
    schemaVersion: 1;
    sessionRef: ExactRef<"session">;
    operationRef?: ExactRef<"operation">;
    source: ModelResolutionSource;
    modelRef: ExactRef<"model">;
    modelFingerprint: `sha256:${string}`;
    providerId: string;
    credentialRef: ExactRef<"credential">;
    adapterRef: ExactRef<"provider-adapter">;
    adapterDescriptorDigest: `sha256:${string}`;
    providerModelName: string;
    capabilityRequirementDigest: `sha256:${string}`;
    capabilityFingerprint: `sha256:${string}`;
    frozenBundleRef: ExactRef<"frozen-resource-bundle">;
    frozenBundleReceiptDigest: `sha256:${string}`;
    purposeBinding?: ModelResolutionPurposeBindingV1;
    receiptDigest: `sha256:${string}`;
  } = {
    schemaVersion: 1,
    sessionRef: copyRef(values.sessionRef, "session"),
    source: values.source,
    modelRef: copyPublicModelRef(values.modelRef),
    modelFingerprint: copyDigest(values.modelFingerprint),
    providerId: typeof values.providerId === "string" ? values.providerId : invalid(),
    credentialRef: copyRef(values.credentialRef, "credential"),
    adapterRef: copyRef(values.adapterRef, "provider-adapter"),
    adapterDescriptorDigest: copyDigest(values.adapterDescriptorDigest),
    providerModelName: typeof values.providerModelName === "string" ? values.providerModelName : invalid(),
    capabilityRequirementDigest: copyDigest(values.capabilityRequirementDigest),
    capabilityFingerprint: copyDigest(values.capabilityFingerprint),
    frozenBundleRef: copyRef(values.frozenBundleRef, "frozen-resource-bundle"),
    frozenBundleReceiptDigest: copyDigest(values.frozenBundleReceiptDigest),
    receiptDigest: copyDigest(values.receiptDigest),
  };
  if (Object.prototype.hasOwnProperty.call(values, "operationRef")) {
    result.operationRef = copyRef(values.operationRef, "operation");
  }
  if (hasPurpose) {
    result.purposeBinding = parsePurposeBinding(values.purposeBinding);
    if (result.purposeBinding.purpose.length < 1) return invalid();
  }
  const expectedDigest = computeResolutionReceiptDigest(result);
  if (expectedDigest !== result.receiptDigest) return invalid();
  return Object.freeze(result);
}

export function assertExpectedSession(
  input: ResolveModelInputV1,
  expectedSessionRef: ExactRef<"session"> | undefined,
): void {
  if (expectedSessionRef === undefined) return;
  if (!refsEqual(input.sessionRef, expectedSessionRef)) return denied();
}

function jsonNullOrNumber(value: number | undefined): string {
  return value === undefined ? "null" : String(value);
}

function jsonNullOrJson(value: unknown): string {
  return value === undefined ? "null" : JSON.stringify(value);
}

export function canonicalRequirementJson(requirement: ModelCapabilityRequirementV1): string {
  return "{\"schemaVersion\":1,\"input\":" + JSON.stringify(requirement.input) +
    ",\"toolCalls\":" + JSON.stringify(requirement.toolCalls) +
    ",\"nativeStructuredOutput\":" + JSON.stringify(requirement.nativeStructuredOutput) +
    ",\"reasoning\":" + JSON.stringify(requirement.reasoning) +
    ",\"minInputTokens\":" + jsonNullOrNumber(requirement.minInputTokens) +
    ",\"minOutputTokens\":" + jsonNullOrNumber(requirement.minOutputTokens) +
    ",\"options\":{\"temperature\":" + jsonNullOrJson(requirement.options.temperature) +
    ",\"topP\":" + jsonNullOrJson(requirement.options.topP) +
    ",\"stopSequenceCount\":" + jsonNullOrNumber(requirement.options.stopSequenceCount) +
    ",\"maxStopSequenceUtf8Bytes\":" + jsonNullOrNumber(requirement.options.maxStopSequenceUtf8Bytes) +
    ",\"seed\":" + JSON.stringify(requirement.options.seed) +
    ",\"toolChoice\":" + jsonNullOrJson(requirement.options.toolChoice) +
    ",\"parallelToolCalls\":" + JSON.stringify(requirement.options.parallelToolCalls) +
    ",\"reasoningEffort\":" + jsonNullOrJson(requirement.options.reasoningEffort) + "}}";
}

function optionsJson(options: ModelCapabilities["options"]): string {
  return "{\"temperature\":" + (options.temperature === undefined ? "null" : JSON.stringify(options.temperature)) +
    ",\"topP\":" + (options.topP === undefined ? "null" : JSON.stringify(options.topP)) +
    ",\"stopSequences\":" + (options.stopSequences === undefined ? "null" : JSON.stringify(options.stopSequences)) +
    ",\"seed\":" + JSON.stringify(options.seed) +
    ",\"toolChoice\":" + JSON.stringify(options.toolChoice) +
    ",\"parallelToolCalls\":" + JSON.stringify(options.parallelToolCalls) +
    ",\"reasoningEfforts\":" + JSON.stringify(options.reasoningEfforts) + "}";
}

export function canonicalModelCapabilitiesJson(capabilities: ModelCapabilities): string {
  return "{\"input\":" + JSON.stringify(capabilities.input) +
    ",\"toolCalls\":" + JSON.stringify(capabilities.toolCalls) +
    ",\"nativeStructuredOutput\":" + JSON.stringify(capabilities.nativeStructuredOutput) +
    ",\"reasoning\":" + JSON.stringify(capabilities.reasoning) +
    ",\"maxInputTokens\":" + (capabilities.maxInputTokens === undefined ? "null" : String(capabilities.maxInputTokens)) +
    ",\"maxOutputTokens\":" + (capabilities.maxOutputTokens === undefined ? "null" : String(capabilities.maxOutputTokens)) +
    ",\"options\":" + optionsJson(capabilities.options) + "}";
}

export function computeCapabilityRequirementDigest(
  requirement: ModelCapabilityRequirementV1,
): `sha256:${string}` {
  return sha256Digest(concat([
    utf8("prologue-model-capability-requirement-v1\0"),
    frame(utf8(canonicalRequirementJson(requirement))),
  ]));
}

export function computeCapabilityFingerprint(
  capabilities: ModelCapabilities,
): `sha256:${string}` {
  return sha256Digest(concat([
    utf8("prologue-model-capability-fingerprint-v1\0"),
    frame(utf8(canonicalModelCapabilitiesJson(capabilities))),
  ]));
}

function capabilityContextDigest(input: Readonly<{
  sessionRef: ExactRef<"session">;
  operationRef?: ExactRef<"operation">;
  selectionKindForDigest: "exact" | "purpose";
  selectorBytes: Uint8Array;
  capabilityRequirementDigest: `sha256:${string}`;
}>): `sha256:${string}` {
  return sha256Digest(concat([
    utf8("prologue-model-resolution-capability-context-v1\0"),
    frame(canonicalRefBytes(input.sessionRef, "session")),
    frame(input.operationRef ? canonicalRefBytes(input.operationRef, "operation") : EMPTY),
    frame(utf8(input.selectionKindForDigest)),
    frame(input.selectorBytes),
    frame(utf8(input.capabilityRequirementDigest)),
  ]));
}

function digestFromParts(
  sessionRef: ExactRef<"session">,
  operationRef: ExactRef<"operation"> | undefined,
  selectionKindForDigest: "exact" | "purpose",
  selectorBytes: Uint8Array,
  capabilityRequirementDigest: `sha256:${string}`,
): `sha256:${string}` {
  if (operationRef === undefined) {
    return capabilityContextDigest({
      sessionRef,
      selectionKindForDigest,
      selectorBytes,
      capabilityRequirementDigest,
    });
  }
  return capabilityContextDigest({
    sessionRef,
    operationRef,
    selectionKindForDigest,
    selectorBytes,
    capabilityRequirementDigest,
  });
}

export function computeCapabilityContextDigestFromInput(
  input: ResolveModelInputV1,
): `sha256:${string}` {
  const requirementDigest = computeCapabilityRequirementDigest(input.requiredCapabilities);
  if (input.selection.kind === "exact") {
    return digestFromParts(
      input.sessionRef,
      input.operationRef,
      "exact",
      canonicalRefBytes(input.selection.modelRef, "model"),
      requirementDigest,
    );
  }
  return digestFromParts(
    input.sessionRef,
    input.operationRef,
    "purpose",
    utf8(input.selection.purpose),
    requirementDigest,
  );
}

export function computeCapabilityContextDigestFromReceipt(
  receipt: ModelResolutionReceiptV1,
): `sha256:${string}` {
  if (receipt.source === "purpose_binding") {
    const binding = receipt.purposeBinding;
    if (binding === undefined || binding.purpose.length < 1) return invalid();
    return digestFromParts(
      receipt.sessionRef,
      receipt.operationRef,
      "purpose",
      utf8(binding.purpose),
      receipt.capabilityRequirementDigest,
    );
  }
  if (receipt.purposeBinding !== undefined) return invalid();
  return digestFromParts(
    receipt.sessionRef,
    receipt.operationRef,
    "exact",
    canonicalRefBytes(receipt.modelRef, "model"),
    receipt.capabilityRequirementDigest,
  );
}

function purposeBindingBytes(binding: ModelResolutionPurposeBindingV1): Uint8Array {
  return concat([
    utf8("prologue-model-resolution-purpose-binding-v1\0"),
    frame(utf8(binding.purpose)),
    frame(canonicalRefBytes(binding.catalogRef, "model")),
    frame(utf8(binding.catalogFingerprint)),
    frame(utf8(binding.bindingFingerprint)),
  ]);
}

export function computeResolutionReceiptDigest(
  receipt: Omit<ModelResolutionReceiptV1, "receiptDigest">,
): `sha256:${string}` {
  return sha256Digest(concat([
    utf8("prologue-model-resolution-receipt-v1\0"),
    frame(canonicalRefBytes(receipt.sessionRef, "session")),
    frame(receipt.operationRef ? canonicalRefBytes(receipt.operationRef, "operation") : EMPTY),
    frame(utf8(receipt.source)),
    frame(canonicalRefBytes(receipt.modelRef, "model")),
    frame(utf8(receipt.modelFingerprint)),
    frame(utf8(receipt.providerId)),
    frame(canonicalRefBytes(receipt.credentialRef, "credential")),
    frame(canonicalRefBytes(receipt.adapterRef, "provider-adapter")),
    frame(utf8(receipt.adapterDescriptorDigest)),
    frame(utf8(receipt.providerModelName)),
    frame(utf8(receipt.capabilityRequirementDigest)),
    frame(utf8(receipt.capabilityFingerprint)),
    frame(canonicalRefBytes(receipt.frozenBundleRef, "frozen-resource-bundle")),
    frame(utf8(receipt.frozenBundleReceiptDigest)),
    frame(receipt.purposeBinding ? purposeBindingBytes(receipt.purposeBinding) : EMPTY),
  ]));
}

export function requirementSatisfiedByModel(
  required: ModelCapabilityRequirementV1,
  model: ModelCapabilities,
): boolean {
  for (const item of required.input) {
    if (!model.input.includes(item)) return false;
  }
  if (required.toolCalls && model.toolCalls !== true) return false;
  if (required.nativeStructuredOutput && model.nativeStructuredOutput !== true) return false;
  if (required.options.seed && model.options.seed !== true) return false;
  if (required.options.parallelToolCalls && model.options.parallelToolCalls !== true) return false;
  if (required.reasoning === "optional") {
    if (model.reasoning !== "optional" && model.reasoning !== "required") return false;
  } else if (required.reasoning === "required") {
    if (model.reasoning !== "required") return false;
  }
  if (required.minInputTokens !== undefined) {
    if (model.maxInputTokens === undefined || model.maxInputTokens < required.minInputTokens) return false;
  }
  if (required.minOutputTokens !== undefined) {
    if (model.maxOutputTokens === undefined || model.maxOutputTokens < required.minOutputTokens) return false;
  }
  if (required.options.temperature !== undefined) {
    const range = model.options.temperature;
    if (!range || required.options.temperature < range.min || required.options.temperature > range.max) {
      return false;
    }
  }
  if (required.options.topP !== undefined) {
    const range = model.options.topP;
    if (!range || required.options.topP < range.min || required.options.topP > range.max) {
      return false;
    }
  }
  if (required.options.stopSequenceCount !== undefined || required.options.maxStopSequenceUtf8Bytes !== undefined) {
    const stop = model.options.stopSequences;
    if (
      !stop ||
      required.options.stopSequenceCount === undefined ||
      required.options.maxStopSequenceUtf8Bytes === undefined ||
      stop.maxItems < required.options.stopSequenceCount ||
      stop.maxUtf8BytesPerItem < required.options.maxStopSequenceUtf8Bytes
    ) return false;
  }
  if (required.options.toolChoice !== undefined && !model.options.toolChoice.includes(required.options.toolChoice)) {
    return false;
  }
  if (
    required.options.reasoningEffort !== undefined &&
    !model.options.reasoningEfforts.includes(required.options.reasoningEffort)
  ) return false;
  return true;
}

export function modelCapabilitiesWithinProvider(
  model: ModelCapabilities,
  descriptor: Readonly<ProviderAdapterDescriptor>,
): boolean {
  for (const item of model.input) {
    if (!descriptor.capabilities.input.includes(item)) return false;
  }
  if (model.toolCalls && descriptor.capabilities.toolCalls !== true) return false;
  if (model.nativeStructuredOutput && descriptor.capabilities.nativeStructuredOutput !== true) return false;
  if (model.reasoning !== "none" && descriptor.capabilities.reasoningMetadata !== true) return false;
  if (model.options.seed && descriptor.capabilities.options.seed !== true) return false;
  if (model.options.parallelToolCalls && descriptor.capabilities.options.parallelToolCalls !== true) return false;
  for (const choice of model.options.toolChoice) {
    if (!descriptor.capabilities.options.toolChoice.includes(choice)) return false;
  }
  for (const effort of model.options.reasoningEfforts) {
    if (!descriptor.capabilities.options.reasoningEfforts.includes(effort)) return false;
  }
  if (model.options.temperature !== undefined) {
    const available = descriptor.capabilities.options.temperature;
    if (
      !available ||
      model.options.temperature.min < available.min ||
      model.options.temperature.max > available.max
    ) return false;
  }
  if (model.options.topP !== undefined) {
    const available = descriptor.capabilities.options.topP;
    if (!available || model.options.topP.min < available.min || model.options.topP.max > available.max) {
      return false;
    }
  }
  if (model.options.stopSequences !== undefined) {
    const available = descriptor.capabilities.options.stopSequences;
    if (
      !available ||
      model.options.stopSequences.maxItems > available.maxItems ||
      model.options.stopSequences.maxUtf8BytesPerItem > available.maxUtf8BytesPerItem
    ) return false;
  }
  return true;
}

export function assertRequirementMatch(
  required: ModelCapabilityRequirementV1,
  model: ModelCapabilities,
  descriptor: Readonly<ProviderAdapterDescriptor>,
): void {
  if (!modelCapabilitiesWithinProvider(model, descriptor)) return mismatch();
  if (!requirementSatisfiedByModel(required, model)) return mismatch();
}

type FrozenModelBinding = Readonly<{
  adapterRef: ExactRef<"provider-adapter">;
  descriptor: Readonly<ProviderAdapterDescriptor>;
  descriptorDigest: `sha256:${string}`;
  providerId: string;
  credentialRef: ExactRef<"credential">;
  providerModelName: string;
  enabled: boolean;
}>;

function readFrozenBinding(definition: unknown): FrozenModelBinding {
  if (typeof definition !== "object" || definition === null) return reconcile();
  const catalog = closedObject(definition, ["schemaVersion", "entryType", "model", "bindings"], ["schemaVersion", "entryType"]);
  if (catalog.entryType !== "model" || !Object.prototype.hasOwnProperty.call(catalog, "model")) return stale();
  const model = closedObject(
    catalog.model,
    ["modelId", "provider", "credentialRef", "providerModelName", "capabilities", "pricing", "enabled"],
    ["modelId", "provider", "credentialRef", "providerModelName", "capabilities", "enabled"],
  );
  if (typeof model.enabled !== "boolean" || typeof model.providerModelName !== "string") return reconcile();
  const provider = closedObject(
    model.provider,
    ["schemaVersion", "adapterRef", "descriptor", "descriptorDigest"],
    ["schemaVersion", "adapterRef", "descriptor", "descriptorDigest"],
  );
  let descriptor: Readonly<ProviderAdapterDescriptor>;
  try {
    descriptor = validateProviderAdapterDescriptor(provider.descriptor);
  } catch {
    return attachmentMismatch();
  }
  if (!isDigest(provider.descriptorDigest)) return attachmentMismatch();
  const adapterRef = copyRef(provider.adapterRef, "provider-adapter");
  const expectedRef = providerAdapterRef(descriptor);
  const expectedDigest = providerAdapterDescriptorDigest(descriptor);
  if (provider.descriptorDigest !== expectedDigest) return attachmentMismatch();
  if (!refsEqual(adapterRef, expectedRef)) return attachmentMismatch();
  return Object.freeze({
    adapterRef,
    descriptor,
    descriptorDigest: provider.descriptorDigest,
    providerId: descriptor.providerId,
    credentialRef: copyRef(model.credentialRef, "credential"),
    providerModelName: model.providerModelName,
    enabled: model.enabled,
  });
}

export interface FrozenResolutionFacts {
  readonly modelSnapshot: ResolutionCatalogSnapshot;
  readonly model: ModelSnapshot;
  readonly binding: FrozenModelBinding;
  readonly purposeBinding?: ModelResolutionPurposeBindingV1;
}

export function extractFrozenResolutionFacts(
  bundle: ResolutionFrozenResources,
  input: ResolveModelInputV1,
): FrozenResolutionFacts {
  const modelEntries = bundle.resources.filter((entry) => {
    const value = entry.snapshot.value as { entryType?: unknown };
    return value.entryType === "model";
  });
  const purposeEntries = bundle.resources.filter((entry) => {
    const value = entry.snapshot.value as { entryType?: unknown };
    return value.entryType === "purpose_catalog";
  });
  if (input.selection.kind === "exact") {
    if (bundle.resources.length !== 1 || modelEntries.length !== 1 || purposeEntries.length !== 0) {
      return reconcile();
    }
  } else if (bundle.resources.length !== 2 || modelEntries.length !== 1 || purposeEntries.length !== 1) {
    return stale();
  }
  const modelSnapshot = modelEntries[0]?.snapshot;
  if (!modelSnapshot) return reconcile();
  const binding = readFrozenBinding(modelSnapshot.value);
  if (!binding.enabled) return denied();
  let purposeBinding: ModelResolutionPurposeBindingV1 | undefined;
  if (input.selection.kind === "purpose") {
    const purpose = input.selection.purpose;
    const purposeSnapshot = purposeEntries[0]?.snapshot;
    if (!purposeSnapshot || purposeSnapshot.ref.id !== PURPOSE_CATALOG_ID) return stale();
    let catalog;
    try {
      catalog = parseModelCatalogDefinition(purposeSnapshot.value);
    } catch {
      return stale();
    }
    if (catalog.entryType !== "purpose_catalog") return stale();
    const matches = catalog.bindings.filter((entry) => entry.purpose === purpose);
    if (matches.length !== 1) return stale();
    const entry = matches[0];
    if (!entry || !refsEqual(entry.modelRef, modelSnapshot.ref)) return stale();
    purposeBinding = Object.freeze({
      purpose: entry.purpose,
      catalogRef: Object.freeze({
        kind: purposeSnapshot.ref.kind,
        id: purposeSnapshot.ref.id,
        revision: purposeSnapshot.ref.revision,
      }),
      catalogFingerprint: modelSnapshotFingerprint(purposeSnapshot),
      bindingFingerprint: purposeBindingFingerprint(
        purposeSnapshot.ref,
        entry.purpose,
        entry.modelRef,
      ),
    });
  }
  let model: ModelSnapshot;
  try {
    model = projectModelSnapshot(modelSnapshot);
  } catch {
    return reconcile();
  }
  if (!refsEqual(model.ref, modelSnapshot.ref) || model.fingerprint !== modelSnapshot.fingerprint) {
    return reconcile();
  }
  return purposeBinding === undefined
    ? Object.freeze({ modelSnapshot, model, binding })
    : Object.freeze({ modelSnapshot, model, binding, purposeBinding });
}

function modelSnapshotFingerprint(
  snapshot: ResolutionCatalogSnapshot,
): `sha256:${string}` {
  if (!isDigest(snapshot.fingerprint)) return reconcile();
  return snapshot.fingerprint;
}

export function inspectCredentialOrThrow(
  snapshot: ResolutionCredentialState,
  expectedProviderId: string,
): void {
  if (snapshot.state === "deleted") {
    throw createModelResolutionError("CREDENTIAL_NOT_FOUND");
  }
  if (snapshot.state === "reauth_required") {
    throw createModelResolutionError("REAUTH_REQUIRED");
  }
  if (snapshot.state === "unavailable") {
    throw createModelResolutionError("CREDENTIAL_UNAVAILABLE");
  }
  if (snapshot.state !== "ready") {
    throw createModelResolutionError("CREDENTIAL_UNAVAILABLE");
  }
  if (snapshot.providerId !== expectedProviderId) return attachmentMismatch();
}

export function projectResolutionReceipt(input: Readonly<{
  resolveInput: ResolveModelInputV1;
  facts: FrozenResolutionFacts;
  bundle: Readonly<{
    bundleRef: ExactRef<"frozen-resource-bundle">;
    receiptDigest: `sha256:${string}`;
  }>;
}>): ModelResolutionReceiptV1 {
  const source: ModelResolutionSource = input.resolveInput.selection.kind === "purpose"
    ? "purpose_binding"
    : "exact";
  const requirementDigest = computeCapabilityRequirementDigest(input.resolveInput.requiredCapabilities);
  const base: {
    schemaVersion: 1;
    sessionRef: ExactRef<"session">;
    operationRef?: ExactRef<"operation">;
    source: ModelResolutionSource;
    modelRef: ExactRef<"model">;
    modelFingerprint: `sha256:${string}`;
    providerId: string;
    credentialRef: ExactRef<"credential">;
    adapterRef: ExactRef<"provider-adapter">;
    adapterDescriptorDigest: `sha256:${string}`;
    providerModelName: string;
    capabilityRequirementDigest: `sha256:${string}`;
    capabilityFingerprint: `sha256:${string}`;
    frozenBundleRef: ExactRef<"frozen-resource-bundle">;
    frozenBundleReceiptDigest: `sha256:${string}`;
    purposeBinding?: ModelResolutionPurposeBindingV1;
  } = {
    schemaVersion: 1,
    sessionRef: Object.freeze({
      kind: input.resolveInput.sessionRef.kind,
      id: input.resolveInput.sessionRef.id,
      revision: input.resolveInput.sessionRef.revision,
    }),
    source,
    modelRef: Object.freeze({
      kind: input.facts.model.ref.kind,
      id: input.facts.model.ref.id,
      revision: input.facts.model.ref.revision,
    }),
    modelFingerprint: input.facts.modelSnapshot.fingerprint,
    providerId: input.facts.binding.providerId,
    credentialRef: Object.freeze({
      kind: input.facts.binding.credentialRef.kind,
      id: input.facts.binding.credentialRef.id,
      revision: input.facts.binding.credentialRef.revision,
    }),
    adapterRef: Object.freeze({
      kind: input.facts.binding.adapterRef.kind,
      id: input.facts.binding.adapterRef.id,
      revision: input.facts.binding.adapterRef.revision,
    }),
    adapterDescriptorDigest: input.facts.binding.descriptorDigest,
    providerModelName: input.facts.model.providerModelName,
    capabilityRequirementDigest: requirementDigest,
    capabilityFingerprint: computeCapabilityFingerprint(input.facts.model.capabilities),
    frozenBundleRef: Object.freeze({
      kind: input.bundle.bundleRef.kind,
      id: input.bundle.bundleRef.id,
      revision: input.bundle.bundleRef.revision,
    }),
    frozenBundleReceiptDigest: input.bundle.receiptDigest,
  };
  if (input.resolveInput.operationRef !== undefined) {
    base.operationRef = Object.freeze({
      kind: input.resolveInput.operationRef.kind,
      id: input.resolveInput.operationRef.id,
      revision: input.resolveInput.operationRef.revision,
    });
  }
  if (source === "purpose_binding") {
    if (input.facts.purposeBinding === undefined) return stale();
    base.purposeBinding = input.facts.purposeBinding;
  }
  const receiptDigest = computeResolutionReceiptDigest(base);
  return Object.freeze({ ...base, receiptDigest });
}

export function copyResolutionReceipt(receipt: ModelResolutionReceiptV1): ModelResolutionReceiptV1 {
  const copy: {
    schemaVersion: 1;
    sessionRef: ExactRef<"session">;
    operationRef?: ExactRef<"operation">;
    source: ModelResolutionSource;
    modelRef: ExactRef<"model">;
    modelFingerprint: `sha256:${string}`;
    providerId: string;
    credentialRef: ExactRef<"credential">;
    adapterRef: ExactRef<"provider-adapter">;
    adapterDescriptorDigest: `sha256:${string}`;
    providerModelName: string;
    capabilityRequirementDigest: `sha256:${string}`;
    capabilityFingerprint: `sha256:${string}`;
    frozenBundleRef: ExactRef<"frozen-resource-bundle">;
    frozenBundleReceiptDigest: `sha256:${string}`;
    purposeBinding?: ModelResolutionPurposeBindingV1;
    receiptDigest: `sha256:${string}`;
  } = {
    schemaVersion: 1,
    sessionRef: Object.freeze({ ...receipt.sessionRef }),
    source: receipt.source,
    modelRef: Object.freeze({ ...receipt.modelRef }),
    modelFingerprint: receipt.modelFingerprint,
    providerId: receipt.providerId,
    credentialRef: Object.freeze({ ...receipt.credentialRef }),
    adapterRef: Object.freeze({ ...receipt.adapterRef }),
    adapterDescriptorDigest: receipt.adapterDescriptorDigest,
    providerModelName: receipt.providerModelName,
    capabilityRequirementDigest: receipt.capabilityRequirementDigest,
    capabilityFingerprint: receipt.capabilityFingerprint,
    frozenBundleRef: Object.freeze({ ...receipt.frozenBundleRef }),
    frozenBundleReceiptDigest: receipt.frozenBundleReceiptDigest,
    receiptDigest: receipt.receiptDigest,
  };
  if (receipt.operationRef !== undefined) {
    copy.operationRef = Object.freeze({ ...receipt.operationRef });
  }
  if (receipt.purposeBinding !== undefined) {
    copy.purposeBinding = Object.freeze({
      purpose: receipt.purposeBinding.purpose,
      catalogRef: Object.freeze({ ...receipt.purposeBinding.catalogRef }),
      catalogFingerprint: receipt.purposeBinding.catalogFingerprint,
      bindingFingerprint: receipt.purposeBinding.bindingFingerprint,
    });
  }
  return Object.freeze(copy);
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

function readProviderCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  try {
    if (Object.getPrototypeOf(error) !== Error.prototype || !Object.isFrozen(error)) return undefined;
    const keys = Reflect.ownKeys(error).filter((key) => !isIgnorableJscEngineErrorKey(error, key));
    const expected = ["name", "message", "stack", "code", "retry", "recovery"];
    if (keys.length !== expected.length || keys.some((key) => typeof key !== "string" || !expected.includes(key))) {
      return undefined;
    }
    const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
    if (
      code !== "PROVIDER_INVALID" && code !== "PROVIDER_VERSION_CONFLICT" &&
      code !== "PROVIDER_CAPABILITY_INVALID" && code !== "ATTACHMENT_MISSING" &&
      code !== "ATTACHMENT_MISMATCH"
    ) return undefined;
    const recovery = code === "PROVIDER_VERSION_CONFLICT" || code === "ATTACHMENT_MISSING" ||
        code === "ATTACHMENT_MISMATCH"
      ? "recompose_runtime"
      : "fix_input";
    const descriptorMatches = (key: string, value: unknown, enumerable: boolean): boolean => {
      const descriptor = Object.getOwnPropertyDescriptor(error, key);
      return !!descriptor && "value" in descriptor && descriptor.value === value &&
        descriptor.enumerable === enumerable && descriptor.configurable === false && descriptor.writable === false;
    };
    return descriptorMatches("name", "ProviderProtocolError", false) &&
      descriptorMatches("message", code, false) && descriptorMatches("stack", undefined, false) &&
      descriptorMatches("code", code, true) && descriptorMatches("retry", "never", true) &&
      descriptorMatches("recovery", recovery, true)
      ? code
      : undefined;
  } catch {
    return undefined;
  }
}

export function mapPurposeLookupError(error: unknown): never {
  if (isModelResolutionError(error)) throw error;
  const code = mapModelAdminError(error).code;
  if (code === "MODEL_NOT_FOUND") return ambiguous();
  if (code === "MODEL_INPUT_INVALID") return invalid();
  return reconcile();
}

export function mapModelLookupError(error: unknown): never {
  if (isModelResolutionError(error)) throw error;
  const code = mapModelAdminError(error).code;
  if (code === "MODEL_NOT_FOUND" || code === "MODEL_REVISION_CONFLICT") return stale();
  if (code === "MODEL_INPUT_INVALID") return invalid();
  return reconcile();
}

export function mapAttachmentError(error: unknown): never {
  if (isModelResolutionError(error)) throw error;
  const code = readProviderCode(error);
  if (code === "ATTACHMENT_MISSING") {
    throw createModelResolutionError("ATTACHMENT_MISSING");
  }
  if (code === "ATTACHMENT_MISMATCH" || code === "PROVIDER_VERSION_CONFLICT") return attachmentMismatch();
  if (code === "PROVIDER_INVALID" || code === "PROVIDER_CAPABILITY_INVALID") return invalid();
  return reconcile();
}

export function mapGenericDependencyError(error: unknown): never {
  if (isModelResolutionError(error)) throw error;
  return reconcile();
}

export function finalizeResolutionError(error: unknown): never {
  if (isModelResolutionError(error)) throw error;
  return mapGenericDependencyError(error);
}

export function purposeCatalogRefFromBinding(
  binding: ModelPurposeBindingSnapshot,
): ExactRef<"model"> {
  return Object.freeze({
    kind: "model",
    id: PURPOSE_CATALOG_ID,
    revision: binding.bindingRevision,
  });
}

export function assertFactoryOwner(input: unknown): OwnerScope {
  const values = closedObject(input, ["appId", "ownerSubjectId"], ["appId", "ownerSubjectId"]);
  if (typeof values.appId !== "string" || typeof values.ownerSubjectId !== "string") return invalid();
  return Object.freeze({ appId: values.appId, ownerSubjectId: values.ownerSubjectId });
}
