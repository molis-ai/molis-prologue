import {
  deriveOwnerNamespaceDigest,
  type ExactRef,
  type OwnerScope,
} from "../../../kernel/identity.js";
import { validateClockReading } from "../../../kernel/clock.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import {
  RESULT_RESOURCE_CHUNK_BYTES,
  RESULT_RESOURCE_MAX_BIND_REFS,
  RESULT_RESOURCE_MAX_LINEAGE_REFS,
  RESULT_RESOURCE_MAX_LIST_LIMIT,
  RESULT_RESOURCE_MAX_RANGE_BYTES,
  RESULT_RESOURCE_MAX_SOURCE_YIELD_BYTES,
  computeResultResourceBatchGuardDigest,
  computeResultResourceCommandFingerprint,
  computeResultResourceManifestDigest,
  computeResultResourceUseGuardDigest,
  projectResultResourceSnapshot,
  proposeResultResourceCreate,
  proposeResultResourceRegeneration,
  validateResultResourcePublishedManifest,
  validateResultResourceRetentionControl,
  type ResultResourceKind,
  type ResultResourcePublishedManifestV1,
  type ResultResourceRetention,
  type ResultResourceRetentionControlV1,
  type ResultResourceSnapshot,
  type ResultResourceUsePurpose,
  type Sha256Digest,
} from "../domain/result-resource.js";
import type {
  AttemptResourceFence,
  PreparedAttemptBindingPort,
  ResultResourceAttemptBindingPort,
  ResultResourceClockPort,
  ResultResourceReadStream,
  ResultResourceSessionBindingPort,
  SessionResourceBinding,
} from "../ports/result-resource-prerequisites.js";
import type { ResultResourceUseBindingPort } from "../ports/result-resource-use.js";
import { compilePreparedInputResourceWriteIntentV1 } from "../domain/prepared-input-write-intent.js";
import { compilePreparedInputResourcePersistRecordV1 } from "../domain/prepared-input-persist-record.js";
import {
  compilePromptIntentResourcePersistRecordV1,
  compilePromptIntentResourceWriteIntentV1,
} from "../domain/prompt-intent-resource.js";
import type {
  ResultResourceStageRef,
  ResultResourceStorePort,
  ResultResourceWriteInspection,
} from "../ports/result-resource-store.js";

type AcceptedClockReading = ReturnType<typeof validateClockReading>;

export interface ResultResourceCreateInput {
  readonly resourceId: string;
  readonly sessionRef: ExactRef<"session">;
  readonly kind: ResultResourceKind;
  readonly mediaType: string;
  readonly chunks: AsyncIterable<Uint8Array>;
  readonly declaredBytes: number;
  readonly maxBytes: number;
  readonly expectedContentDigest: Sha256Digest;
  readonly lineage: readonly ExactRef<"result-resource">[];
  readonly producedByOperationRef?: ExactRef<"operation">;
  readonly producedByAttemptRef?: ExactRef<"attempt">;
  readonly retention: ResultResourceRetention;
  readonly idempotencyKey: string;
  readonly signal?: AbortSignal;
}

export interface ResultResourceRegenerateInput
  extends Omit<ResultResourceCreateInput, "resourceId" | "lineage" | "producedByOperationRef" | "producedByAttemptRef"> {
  readonly sourceRef: ExactRef<"result-resource">;
  readonly expectedRevision: number;
  readonly regenerationOperationRef: ExactRef<"operation">;
  readonly regenerationAttemptRef: ExactRef<"attempt">;
  readonly additionalLineage?: readonly ExactRef<"result-resource">[];
}

export interface ResultResourceListInput {
  readonly sessionRef: ExactRef<"session">;
  readonly kinds?: readonly ResultResourceKind[];
  readonly retentionKinds?: readonly ResultResourceRetention["kind"][];
  readonly limit: number;
  readonly cursor?: string;
}

export interface ResultResourceReadInput {
  readonly ref: ExactRef<"result-resource">;
  readonly range?: Readonly<{ offset: number; length: number }>;
  readonly signal?: AbortSignal;
}

export type { ResultResourceReadStream } from "../ports/result-resource-prerequisites.js";

export interface ResultResourcePage {
  readonly items: readonly ResultResourceSnapshot[];
  readonly nextCursor?: string;
}

export interface PreparedInputWriteInput {
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly resourceId: string;
  readonly sourceHex: string;
  readonly canonicalJsonUtf8Bytes: number;
  readonly valueFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export interface PreparedInputWriteReceipt {
  readonly resourceRef: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly role: "preparation_input";
  readonly mediaType: "application/json";
  readonly canonicalJsonUtf8Bytes: number;
  readonly valueFingerprint: `sha256:${string}`;
  readonly contentDigest: Sha256Digest;
}

export interface ResultResourceApi {
  create(input: ResultResourceCreateInput): Promise<ResultResourceSnapshot>;
  regenerate(input: ResultResourceRegenerateInput): Promise<ResultResourceSnapshot>;
  get(ref: ExactRef<"result-resource">): Promise<ResultResourceSnapshot>;
  list(input: ResultResourceListInput): Promise<ResultResourcePage>;
  read(input: ResultResourceReadInput): ResultResourceReadStream;
}

export interface PreparedInputRecoverInput {
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly resourceRef: ExactRef<"result-resource">;
  readonly expectedContentDigest: Sha256Digest;
}

export type PreparedInputRecoverReceipt = Omit<PreparedInputWriteReceipt, "valueFingerprint">;

export interface PreparedInputResourceWriter {
  writePreparedInput(input: PreparedInputWriteInput): Promise<PreparedInputWriteReceipt>;
  recoverPreparedInput(input: PreparedInputRecoverInput): Promise<PreparedInputRecoverReceipt>;
  readPreparedInput(input: PreparedInputRecoverInput): Promise<Uint8Array>;
}

export interface PromptIntentWriteInput {
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly resourceId: string;
  readonly sourceHex: string;
  readonly canonicalUtf8Bytes: number;
  readonly messageIntentFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export interface PromptIntentWriteReceipt {
  readonly resourceRef: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly role: "product_function_prompt_intent";
  readonly mediaType: "application/vnd.prologue.model-input-intent-v1+json";
  readonly canonicalUtf8Bytes: number;
  readonly messageIntentFingerprint: `sha256:${string}`;
  readonly contentDigest: Sha256Digest;
}

export type PromptIntentRecoverInput = PreparedInputRecoverInput;
export type PromptIntentRecoverReceipt = Omit<PromptIntentWriteReceipt, "messageIntentFingerprint">;

export interface PromptIntentResourceWriter {
  writePromptIntent(input: PromptIntentWriteInput): Promise<PromptIntentWriteReceipt>;
  recoverPromptIntent(input: PromptIntentRecoverInput): Promise<PromptIntentRecoverReceipt>;
  readPromptIntent(input: PromptIntentRecoverInput): Promise<Uint8Array>;
}

type ResourceErrorCode =
  | "RESOURCE_INVALID" | "RESOURCE_CANCELLED" | "RESOURCE_NOT_FOUND" | "RESOURCE_EXPIRED"
  | "IDEMPOTENCY_CONFLICT" | "RESOURCE_REGENERATION_ATTEMPT_INVALID" | "RANGE_INVALID"
  | "RESOURCE_TOO_LARGE" | "RESOURCE_INTEGRITY_FAILED" | "REVISION_CONFLICT"
  | "RESOURCE_READ_CONCURRENT_NEXT" | "RESOURCE_UNAVAILABLE" | "RECONCILIATION_REQUIRED"
  | "CLOCK_UNSAFE";

type ErrorRetry = "never" | "same_input" | "new_operation" | "after_reconcile";
type ErrorRecovery = "fix_input" | "refresh_ref" | "reconcile" | "repair_storage";

class ResultResourceError extends Error {
  declare readonly code: ResourceErrorCode;
  declare readonly retry: ErrorRetry;
  declare readonly recovery: ErrorRecovery;
  declare readonly currentRevision?: number;
  declare readonly sessionRef?: ExactRef<"session">;
  declare readonly resourceRef?: ExactRef<"result-resource">;
  declare readonly attemptRef?: ExactRef<"attempt">;

  constructor(code: ResourceErrorCode, context?: Readonly<{
    currentRevision?: number;
    sessionRef?: ExactRef<"session">;
    resourceRef?: ExactRef<"result-resource">;
    attemptRef?: ExactRef<"attempt">;
  }>) {
    super(code);
    const retry: ErrorRetry = code === "REVISION_CONFLICT" ? "new_operation" : code === "RECONCILIATION_REQUIRED" ? "after_reconcile" : code === "RESOURCE_CANCELLED" || code === "RESOURCE_UNAVAILABLE" ? "same_input" : "never";
    const recovery: ErrorRecovery = code === "REVISION_CONFLICT"
      ? "refresh_ref"
      : code === "RECONCILIATION_REQUIRED"
        ? "reconcile"
        : code === "RESOURCE_UNAVAILABLE"
          ? "repair_storage"
          : "fix_input";
    const descriptors: PropertyDescriptorMap = {
      name: { configurable: false, enumerable: false, value: "SessionOperationError", writable: false },
      stack: { configurable: false, enumerable: false, value: undefined, writable: false },
      code: { configurable: false, enumerable: true, value: code, writable: false },
      retry: { configurable: false, enumerable: true, value: retry, writable: false },
      recovery: { configurable: false, enumerable: true, value: recovery, writable: false },
    };
    if (code === "REVISION_CONFLICT" && context?.currentRevision !== undefined) descriptors.currentRevision = { configurable: false, enumerable: true, value: context.currentRevision, writable: false };
    if (context?.sessionRef) descriptors.sessionRef = { configurable: false, enumerable: true, value: copyRef(context.sessionRef, "session"), writable: false };
    if (context?.resourceRef) descriptors.resourceRef = { configurable: false, enumerable: true, value: copyRef(context.resourceRef, "result-resource"), writable: false };
    if (context?.attemptRef) descriptors.attemptRef = { configurable: false, enumerable: true, value: copyRef(context.attemptRef, "attempt"), writable: false };
    Object.defineProperties(this, descriptors);
    Object.freeze(this);
  }
}

type ExactData = Readonly<{ values: ReadonlyMap<string, unknown> }>;
const ENCODER = new TextEncoder();
const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const MEDIA_TYPE = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+(?:;[a-z0-9!#$&^_.+-]+=[a-z0-9!#$&^_.+-]+)*$/;
const KINDS = Object.freeze(["text", "binary", "json", "multimodal", "evidence"] as const);
const RETENTIONS = Object.freeze(["session", "until", "pinned"] as const);
const USE_PURPOSES = Object.freeze([
  "model-input",
  "function-input",
  "tool-input",
  "artifact-read",
  "export",
] as const);

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function fault(code: ResourceErrorCode, context?: ConstructorParameters<typeof ResultResourceError>[1]): never {
  throw new ResultResourceError(code, context);
}

function acceptedStoreError(error: unknown): Readonly<{
  code: "RESOURCE_TOO_LARGE" | "REVISION_CONFLICT" | "RESOURCE_NOT_FOUND" | "IDEMPOTENCY_CONFLICT";
  currentRevision?: number;
}> | undefined {
  try {
    if (!Object.isFrozen(error)) return undefined;
    const data = readExact(error, ["code", "retry", "recovery"], ["currentRevision"]);
    if (!data) return undefined;
    const code = data.values.get("code");
    const retry = data.values.get("retry");
    const recovery = data.values.get("recovery");
    if (code === "RESOURCE_TOO_LARGE" && retry === "never" && recovery === "fix_input" && !data.values.has("currentRevision")) {
      return Object.freeze({ code });
    }
    if (code === "RESOURCE_NOT_FOUND" && retry === "never" && recovery === "fix_input" && !data.values.has("currentRevision")) {
      return Object.freeze({ code });
    }
    if (code === "IDEMPOTENCY_CONFLICT" && retry === "never" && recovery === "fix_input" && !data.values.has("currentRevision")) {
      return Object.freeze({ code });
    }
    const currentRevision = data.values.get("currentRevision");
    if (code === "REVISION_CONFLICT" && retry === "new_operation" && recovery === "refresh_ref" && integer(currentRevision, 1, 2_147_483_647)) {
      return Object.freeze({ code, currentRevision });
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function readExact(input: unknown, required: readonly string[], optional: readonly string[] = []): ExactData | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.length < required.length || keys.length > required.length + optional.length) return undefined;
    const values = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string" || (!required.includes(key) && !optional.includes(key))) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) return undefined;
      values.set(key, descriptor.value);
    }
    if (required.some((key) => !values.has(key))) return undefined;
    return Object.freeze({ values });
  } catch {
    return undefined;
  }
}

type ClosedIteratorStep = Readonly<{ done: boolean; value?: unknown }>;

function readIteratorStep(input: unknown): ClosedIteratorStep | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.length < 1 || keys.length > 2 || !keys.includes("done") || keys.some((key) => key !== "done" && key !== "value")) return undefined;
    const doneDescriptor = Object.getOwnPropertyDescriptor(input, "done");
    if (!doneDescriptor || !("value" in doneDescriptor) || doneDescriptor.enumerable !== true || typeof doneDescriptor.value !== "boolean") return undefined;
    const valueDescriptor = Object.getOwnPropertyDescriptor(input, "value");
    if (valueDescriptor && (!("value" in valueDescriptor) || valueDescriptor.enumerable !== true)) return undefined;
    if (doneDescriptor.value && valueDescriptor && "value" in valueDescriptor && valueDescriptor.value !== undefined) return undefined;
    if (!doneDescriptor.value && !valueDescriptor) return undefined;
    return Object.freeze({ done: doneDescriptor.value, ...(valueDescriptor && "value" in valueDescriptor ? { value: valueDescriptor.value } : {}) });
  } catch {
    return undefined;
  }
}

function integer(input: unknown, minimum: number, maximum: number): input is number {
  return typeof input === "number" && Number.isInteger(input) && !Object.is(input, -0) && input >= minimum && input <= maximum;
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") return fault("RESOURCE_INVALID");
  return Object.freeze({ ...decoded.value });
}

function tryCopyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  try {
    return copyRef(input, kind);
  } catch {
    return undefined;
  }
}

function copyBindRefs(input: unknown): readonly ExactRef<"result-resource">[] {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return fault("RESOURCE_INVALID");
    if (input.length < 1 || input.length > RESULT_RESOURCE_MAX_BIND_REFS) return fault("RESOURCE_INVALID");
    const keys = Reflect.ownKeys(input);
    if (keys.length !== input.length + 1 || !keys.includes("length")) return fault("RESOURCE_INVALID");
    const output: ExactRef<"result-resource">[] = [];
    const seen = new Set<string>();
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) return fault("RESOURCE_INVALID");
      const ref = copyRef(descriptor.value, "result-resource");
      const key = `${ref.id}\0${ref.revision}`;
      if (seen.has(key)) continue;
      seen.add(key);
      output.push(ref);
    }
    return Object.freeze(output);
  } catch (error) {
    if (error instanceof ResultResourceError) throw error;
    return fault("RESOURCE_INVALID");
  }
}

type ValidBindForUse = Readonly<{
  sessionRef: ExactRef<"session">;
  refs: readonly ExactRef<"result-resource">[];
  purpose: ResultResourceUsePurpose;
}>;

function copyBindForUse(input: unknown): ValidBindForUse {
  const data = readExact(input, ["sessionRef", "refs", "purpose"]);
  if (!data) return fault("RESOURCE_INVALID");
  const purpose = data.values.get("purpose");
  if (!USE_PURPOSES.includes(purpose as ResultResourceUsePurpose)) return fault("RESOURCE_INVALID");
  return Object.freeze({
    sessionRef: copyRef(data.values.get("sessionRef"), "session"),
    refs: copyBindRefs(data.values.get("refs")),
    purpose: purpose as ResultResourceUsePurpose,
  });
}

function acceptedUnavailableStoreError(error: unknown): boolean {
  try {
    if (!Object.isFrozen(error)) return false;
    const data = readExact(error, ["code", "retry", "recovery"]);
    return !!data
      && data.values.get("code") === "RESOURCE_UNAVAILABLE"
      && data.values.get("retry") === "same_input"
      && data.values.get("recovery") === "repair_storage";
  } catch {
    return false;
  }
}

function bindingFailureCode(error: unknown): unknown {
  if ((typeof error !== "object" && typeof error !== "function") || error === null) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    return descriptor && "value" in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function mapSessionBindingFailure(error: unknown, sessionRef: ExactRef<"session">): never {
  const code = bindingFailureCode(error);
  if (
    code === "RUNTIME_NOT_READY" ||
    code === "HOST_CAPABILITY_MISSING" ||
    code === "STORAGE_UNAVAILABLE" ||
    code === "RESOURCE_UNAVAILABLE"
  ) {
    return fault("RESOURCE_UNAVAILABLE", { sessionRef });
  }
  if (
    code === "STORAGE_CORRUPT" ||
    code === "HOST_RESPONSE_INVALID" ||
    code === "RECONCILIATION_REQUIRED"
  ) {
    return fault("RECONCILIATION_REQUIRED", { sessionRef });
  }
  return fault("RESOURCE_NOT_FOUND", { sessionRef });
}

function mapAttemptBindingFailure(error: unknown, attemptRef: ExactRef<"attempt">): never {
  const code = bindingFailureCode(error);
  if (
    code === "RUNTIME_NOT_READY" ||
    code === "HOST_CAPABILITY_MISSING" ||
    code === "STORAGE_UNAVAILABLE" ||
    code === "RESOURCE_UNAVAILABLE"
  ) {
    return fault("RESOURCE_UNAVAILABLE", { attemptRef });
  }
  if (
    code === "STORAGE_CORRUPT" ||
    code === "HOST_RESPONSE_INVALID" ||
    code === "RECONCILIATION_REQUIRED"
  ) {
    return fault("RECONCILIATION_REQUIRED", { attemptRef });
  }
  return fault("RESOURCE_REGENERATION_ATTEMPT_INVALID", { attemptRef });
}

function copyRefArray(input: unknown): readonly ExactRef<"result-resource">[] {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype || input.length > RESULT_RESOURCE_MAX_LINEAGE_REFS) return fault("RESOURCE_INVALID");
    const keys = Reflect.ownKeys(input);
    if (keys.length !== input.length + 1 || !keys.includes("length")) return fault("RESOURCE_INVALID");
    const output: ExactRef<"result-resource">[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) return fault("RESOURCE_INVALID");
      output.push(copyRef(descriptor.value, "result-resource"));
    }
    return Object.freeze(output);
  } catch (error) {
    if (error instanceof ResultResourceError) throw error;
    return fault("RESOURCE_INVALID");
  }
}

function copyExactArray(input: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.length !== input.length + 1 || !keys.includes("length")) return undefined;
    const output: unknown[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) return undefined;
      output.push(descriptor.value);
    }
    return Object.freeze(output);
  } catch {
    return undefined;
  }
}

function copyRetention(input: unknown): ResultResourceRetention {
  const data = readExact(input, ["kind"], ["expiresAtMs"]);
  const kind = data?.values.get("kind");
  if (!data || !RETENTIONS.includes(kind as ResultResourceRetention["kind"])) return fault("RESOURCE_INVALID");
  if (kind === "until") {
    const expiresAtMs = data.values.get("expiresAtMs");
    if (data.values.size !== 2 || !integer(expiresAtMs, 0, Number.MAX_SAFE_INTEGER)) return fault("RESOURCE_INVALID");
    return Object.freeze({ kind, expiresAtMs });
  }
  if (data.values.size !== 1 || (kind !== "session" && kind !== "pinned")) return fault("RESOURCE_INVALID");
  return Object.freeze({ kind });
}

function copyDigest(input: unknown): Sha256Digest {
  if (typeof input !== "string" || !DIGEST.test(input)) return fault("RESOURCE_INVALID");
  return input as Sha256Digest;
}

function copySafeText(input: unknown): string {
  if (typeof input !== "string" || ENCODER.encode(input).byteLength < 1 || ENCODER.encode(input).byteLength > 256 || !ID.test(input)) return fault("RESOURCE_INVALID");
  return input;
}

function copyKinds(input: unknown): readonly ResultResourceKind[] | undefined {
  if (input === undefined) return undefined;
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype || input.length === 0 || input.length > KINDS.length) return fault("RESOURCE_INVALID");
    const keys = Reflect.ownKeys(input);
    if (keys.length !== input.length + 1 || !keys.includes("length")) return fault("RESOURCE_INVALID");
    const output: ResultResourceKind[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      const value = descriptor && "value" in descriptor ? descriptor.value : undefined;
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || !KINDS.includes(value as ResultResourceKind)) return fault("RESOURCE_INVALID");
      if (!output.includes(value as ResultResourceKind)) output.push(value as ResultResourceKind);
    }
    return Object.freeze([...output].sort((left, right) => KINDS.indexOf(left) - KINDS.indexOf(right)));
  } catch (error) {
    if (error instanceof ResultResourceError) throw error;
    return fault("RESOURCE_INVALID");
  }
}

function copyRetentionKinds(input: unknown): readonly ResultResourceRetention["kind"][] | undefined {
  if (input === undefined) return undefined;
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype || input.length === 0 || input.length > RETENTIONS.length) return fault("RESOURCE_INVALID");
    const keys = Reflect.ownKeys(input);
    if (keys.length !== input.length + 1 || !keys.includes("length")) return fault("RESOURCE_INVALID");
    const output: ResultResourceRetention["kind"][] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      const value = descriptor && "value" in descriptor ? descriptor.value : undefined;
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || !RETENTIONS.includes(value as ResultResourceRetention["kind"])) return fault("RESOURCE_INVALID");
      if (!output.includes(value as ResultResourceRetention["kind"])) output.push(value as ResultResourceRetention["kind"]);
    }
    return Object.freeze([...output].sort((left, right) => RETENTIONS.indexOf(left) - RETENTIONS.indexOf(right)));
  } catch (error) {
    if (error instanceof ResultResourceError) throw error;
    return fault("RESOURCE_INVALID");
  }
}

type CapturedSignal = Readonly<{ raw: AbortSignal; readAborted: () => boolean | undefined }>;

function captureSignal(input: unknown): CapturedSignal | undefined {
  if (input === undefined) return undefined;
  if (typeof input !== "object" || input === null) return fault("RESOURCE_INVALID");
  const raw = input as AbortSignal;
  const readAborted = (): boolean | undefined => {
    try { return typeof raw.aborted === "boolean" ? raw.aborted : undefined; } catch { return undefined; }
  };
  if (readAborted() === undefined) return fault("RESOURCE_INVALID");
  return Object.freeze({ raw, readAborted });
}

type CapturedSource = Readonly<{ iterator: () => AsyncIterator<Uint8Array> }>;

function captureDataMethod(owner: object, key: PropertyKey): ((...args: readonly unknown[]) => unknown) | undefined {
  try {
    let current: object | null = owner;
    for (let depth = 0; current && depth < 16; depth += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(current, key);
      if (descriptor) return "value" in descriptor && typeof descriptor.value === "function" ? descriptor.value as (...args: readonly unknown[]) => unknown : undefined;
      current = Object.getPrototypeOf(current);
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function captureSource(input: unknown): CapturedSource {
  if (typeof input !== "object" || input === null) return fault("RESOURCE_INVALID");
  try {
    const method = captureDataMethod(input, Symbol.asyncIterator);
    if (!method) return fault("RESOURCE_INVALID");
    return Object.freeze({
      iterator: (): AsyncIterator<Uint8Array> => {
        const raw = Reflect.apply(method, input, []);
        if (typeof raw !== "object" || raw === null) return fault("RESOURCE_INVALID");
        const next = captureDataMethod(raw, "next");
        const release = captureDataMethod(raw, "return");
        if (!next) return fault("RESOURCE_INVALID");
        return Object.freeze({
          next: () => Reflect.apply(next, raw, []) as Promise<IteratorResult<Uint8Array>>,
          ...(release ? { return: () => Reflect.apply(release, raw, []) as Promise<IteratorResult<Uint8Array>> } : {}),
        });
      },
    });
  } catch (error) {
    if (error instanceof ResultResourceError) throw error;
    return fault("RESOURCE_INVALID");
  }
}

type ValidCreate = Readonly<{
  resourceId: string;
  sessionRef: ExactRef<"session">;
  kind: ResultResourceKind;
  mediaType: string;
  source: CapturedSource;
  declaredBytes: number;
  maxBytes: number;
  expectedContentDigest: Sha256Digest;
  lineage: readonly ExactRef<"result-resource">[];
  producedByOperationRef?: ExactRef<"operation">;
  producedByAttemptRef?: ExactRef<"attempt">;
  retention: ResultResourceRetention;
  idempotencyKey: string;
  signal?: CapturedSignal;
}>;

function copyCreate(input: unknown): ValidCreate {
  const data = readExact(input, ["resourceId","sessionRef","kind","mediaType","chunks","declaredBytes","maxBytes","expectedContentDigest","lineage","retention","idempotencyKey"], ["producedByOperationRef","producedByAttemptRef","signal"]);
  if (!data) return fault("RESOURCE_INVALID");
  const resourceId = copySafeText(data.values.get("resourceId"));
  const sessionRef = copyRef(data.values.get("sessionRef"), "session");
  const resourceKind = data.values.get("kind");
  const mediaType = data.values.get("mediaType");
  const declaredBytes = data.values.get("declaredBytes");
  const maxBytes = data.values.get("maxBytes");
  if (!KINDS.includes(resourceKind as ResultResourceKind) || typeof mediaType !== "string" || ENCODER.encode(mediaType).byteLength > 256 || !MEDIA_TYPE.test(mediaType) || !integer(declaredBytes, 0, Number.MAX_SAFE_INTEGER) || !integer(maxBytes, 0, Number.MAX_SAFE_INTEGER) || declaredBytes > maxBytes) return fault("RESOURCE_INVALID");
  const hasProducedByOperationRef = data.values.has("producedByOperationRef");
  const hasProducedByAttemptRef = data.values.has("producedByAttemptRef");
  if (hasProducedByOperationRef !== hasProducedByAttemptRef) return fault("RESOURCE_INVALID");
  const producedByOperationRef = hasProducedByOperationRef ? copyRef(data.values.get("producedByOperationRef"), "operation") : undefined;
  const producedByAttemptRef = hasProducedByAttemptRef ? copyRef(data.values.get("producedByAttemptRef"), "attempt") : undefined;
  const expectedContentDigest = copyDigest(data.values.get("expectedContentDigest"));
  const lineage = copyRefArray(data.values.get("lineage"));
  const retention = copyRetention(data.values.get("retention"));
  const idempotencyKey = copySafeText(data.values.get("idempotencyKey"));
  const signal = captureSignal(data.values.get("signal"));
  const source = captureSource(data.values.get("chunks"));
  return Object.freeze({ resourceId, sessionRef, kind: resourceKind as ResultResourceKind, mediaType, source, declaredBytes, maxBytes, expectedContentDigest, lineage, ...(producedByOperationRef && producedByAttemptRef ? { producedByOperationRef, producedByAttemptRef } : {}), retention, idempotencyKey, ...(signal ? { signal } : {}) });
}

type ValidRegenerate = Readonly<{
  sourceRef: ExactRef<"result-resource">;
  expectedRevision: number;
  regenerationOperationRef: ExactRef<"operation">;
  regenerationAttemptRef: ExactRef<"attempt">;
  additionalLineage: readonly ExactRef<"result-resource">[];
  sessionRef: ExactRef<"session">;
  kind: ResultResourceKind;
  mediaType: string;
  source: CapturedSource;
  declaredBytes: number;
  maxBytes: number;
  expectedContentDigest: Sha256Digest;
  retention: ResultResourceRetention;
  idempotencyKey: string;
  signal?: CapturedSignal;
}>;

function copyRegenerate(input: unknown): ValidRegenerate {
  const data = readExact(input, ["sourceRef","expectedRevision","regenerationOperationRef","regenerationAttemptRef","sessionRef","kind","mediaType","chunks","declaredBytes","maxBytes","expectedContentDigest","retention","idempotencyKey"], ["additionalLineage","signal"]);
  if (!data) return fault("RESOURCE_INVALID");
  const projected = copyCreate({
    resourceId: copyRef(data.values.get("sourceRef"), "result-resource").id,
    sessionRef: data.values.get("sessionRef"), kind: data.values.get("kind"), mediaType: data.values.get("mediaType"), chunks: data.values.get("chunks"), declaredBytes: data.values.get("declaredBytes"), maxBytes: data.values.get("maxBytes"), expectedContentDigest: data.values.get("expectedContentDigest"), lineage: [], retention: data.values.get("retention"), idempotencyKey: data.values.get("idempotencyKey"), ...(data.values.has("signal") ? { signal: data.values.get("signal") } : {}),
  });
  const expectedRevision = data.values.get("expectedRevision");
  if (!integer(expectedRevision, 1, 2_147_483_647)) return fault("RESOURCE_INVALID");
  return Object.freeze({ sourceRef: copyRef(data.values.get("sourceRef"), "result-resource"), expectedRevision, regenerationOperationRef: copyRef(data.values.get("regenerationOperationRef"), "operation"), regenerationAttemptRef: copyRef(data.values.get("regenerationAttemptRef"), "attempt"), additionalLineage: data.values.has("additionalLineage") ? copyRefArray(data.values.get("additionalLineage")) : Object.freeze([]), sessionRef: projected.sessionRef, kind: projected.kind, mediaType: projected.mediaType, source: projected.source, declaredBytes: projected.declaredBytes, maxBytes: projected.maxBytes, expectedContentDigest: projected.expectedContentDigest, retention: projected.retention, idempotencyKey: projected.idempotencyKey, ...(projected.signal ? { signal: projected.signal } : {}) });
}

type CapturedDependencies = Readonly<{
  store: ResultResourceStorePort;
  sessions: ResultResourceSessionBindingPort;
  attempts: ResultResourceAttemptBindingPort;
  preparedAttempts?: PreparedAttemptBindingPort;
  clock: ResultResourceClockPort;
  ownerScopeDigest: Sha256Digest;
}>;

type PublishAttempt = Readonly<{
  attemptRef: ExactRef<"attempt">;
  fenceDigest: Sha256Digest;
}>;

function captureMethod<T extends object, K extends keyof T>(owner: T, key: K): T[K] {
  try {
    let current: object | null = owner;
    for (let depth = 0; depth < 16 && current && current !== Object.prototype; depth += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(current, key);
      if (descriptor) {
        if (!("value" in descriptor) || typeof descriptor.value !== "function") return fault("RESOURCE_UNAVAILABLE");
        return descriptor.value as T[K];
      }
      current = Object.getPrototypeOf(current);
    }
  } catch {
    return fault("RESOURCE_UNAVAILABLE");
  }
  return fault("RESOURCE_UNAVAILABLE");
}

function captureOptionalMethod<T extends object, K extends keyof T>(owner: T, key: K): T[K] {
  try {
    let current: object | null = owner;
    for (let depth = 0; depth < 16 && current && current !== Object.prototype; depth += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(current, key);
      if (descriptor) {
        if (!("value" in descriptor) || typeof descriptor.value !== "function") return fault("RESOURCE_UNAVAILABLE");
        return descriptor.value as T[K];
      }
      current = Object.getPrototypeOf(current);
    }
  } catch {
    return fault("RESOURCE_UNAVAILABLE");
  }
  const missing = (): never => fault("RESOURCE_UNAVAILABLE");
  return missing as T[K];
}

function captureDependencies(input: Readonly<{
  store: ResultResourceStorePort;
  sessionBindings: ResultResourceSessionBindingPort;
  attemptBindings: ResultResourceAttemptBindingPort;
  clock: ResultResourceClockPort;
  ownerScope: OwnerScope;
  preparedAttemptBindings?: PreparedAttemptBindingPort;
}>): CapturedDependencies {
  const data = readExact(input, ["store","sessionBindings","attemptBindings","clock","ownerScope"], ["preparedAttemptBindings"]);
  if (!data) return fault("RESOURCE_UNAVAILABLE");
  const store = data.values.get("store") as ResultResourceStorePort;
  const sessions = data.values.get("sessionBindings") as ResultResourceSessionBindingPort;
  const attempts = data.values.get("attemptBindings") as ResultResourceAttemptBindingPort;
  const clock = data.values.get("clock") as ResultResourceClockPort;
  const ownerScope = data.values.get("ownerScope") as OwnerScope;
  if (!store || !sessions || !attempts || !clock || !ownerScope) return fault("RESOURCE_UNAVAILABLE");
  let ownerScopeDigest: Sha256Digest;
  try {
    ownerScopeDigest = deriveOwnerNamespaceDigest(ownerScope);
  } catch {
    return fault("RESOURCE_UNAVAILABLE");
  }
  const capturedStore: ResultResourceStorePort = Object.freeze({
    capabilities: captureMethod(store, "capabilities").bind(store),
    inspectWrite: captureMethod(store, "inspectWrite").bind(store),
    beginStage: captureMethod(store, "beginStage").bind(store),
    appendChunk: captureMethod(store, "appendChunk").bind(store),
    finalizeIndex: captureMethod(store, "finalizeIndex").bind(store),
    publish: captureMethod(store, "publish").bind(store),
    getPublished: captureMethod(store, "getPublished").bind(store),
    getControl: captureOptionalMethod(store, "getControl").bind(store),
    listPublished: captureMethod(store, "listPublished").bind(store),
    openVerifiedRead: captureMethod(store, "openVerifiedRead").bind(store),
  });
  const preparedHost = data.values.has("preparedAttemptBindings")
    ? data.values.get("preparedAttemptBindings") as PreparedAttemptBindingPort
    : undefined;
  const preparedAttempts = preparedHost
    ? Object.freeze({ bindPreparedAttempt: captureMethod(preparedHost, "bindPreparedAttempt").bind(preparedHost) })
    : undefined;
  return Object.freeze({
    store: capturedStore,
    sessions: Object.freeze({ bindForResource: captureMethod(sessions, "bindForResource").bind(sessions) }),
    attempts: Object.freeze({ bindDispatchedAttempt: captureMethod(attempts, "bindDispatchedAttempt").bind(attempts) }),
    ...(preparedAttempts ? { preparedAttempts } : {}),
    clock: Object.freeze({ sampleClock: captureMethod(clock, "sampleClock").bind(clock) }),
    ownerScopeDigest,
  });
}

function refsEqual<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function digestBytes(domain: string, index: number, bytes: Uint8Array): Sha256Digest {
  const prefix = ENCODER.encode(`${domain}\0`);
  const indexBytes = new Uint8Array(8);
  const view = new DataView(indexBytes.buffer);
  view.setBigUint64(0, BigInt(index), false);
  const input = new Uint8Array(prefix.byteLength + indexBytes.byteLength + bytes.byteLength);
  input.set(prefix);
  input.set(indexBytes, prefix.byteLength);
  input.set(bytes, prefix.byteLength + indexBytes.byteLength);
  return sha256Digest(input);
}

async function safeIteratorReturn(iterator: AsyncIterator<Uint8Array> | AsyncIterator<Readonly<{ bytes: Uint8Array }>>): Promise<void> {
  try { await iterator.return?.(); } catch { /* release is best effort; durable truth is unchanged */ }
}

async function bindSession(
  dependencies: CapturedDependencies,
  sessionRef: ExactRef<"session">,
  mode: "direct-create" | "attempt-output" | "regeneration" | "read" | "list",
): Promise<SessionResourceBinding> {
  try {
    const raw = await dependencies.sessions.bindForResource(Object.freeze({ sessionRef, mode }));
    const data = readExact(raw, ["sessionRef","stateAtFence","resourceFenceDigest"]);
    const returnedRef = data ? tryCopyRef(data.values.get("sessionRef"), "session") : undefined;
    const state = data?.values.get("stateAtFence");
    const resourceFenceDigest = data?.values.get("resourceFenceDigest");
    if (!data || !returnedRef || !refsEqual(returnedRef, sessionRef) || (state !== "active" && state !== "archived") || typeof resourceFenceDigest !== "string" || !DIGEST.test(resourceFenceDigest)) return fault("RECONCILIATION_REQUIRED");
    if ((mode === "direct-create" || mode === "regeneration") && state !== "active") return fault("RESOURCE_NOT_FOUND");
    return Object.freeze({ sessionRef: returnedRef, stateAtFence: state, resourceFenceDigest: resourceFenceDigest as Sha256Digest });
  } catch (error) {
    if (error instanceof ResultResourceError) throw error;
    return mapSessionBindingFailure(error, sessionRef);
  }
}

async function bindPreparedAttempt(
  dependencies: CapturedDependencies,
  attemptRef: ExactRef<"attempt">,
  sessionRef: ExactRef<"session">,
  operationRef: ExactRef<"operation">,
): Promise<PublishAttempt> {
  if (!dependencies.preparedAttempts) return fault("RESOURCE_UNAVAILABLE");
  try {
    const raw = await dependencies.preparedAttempts.bindPreparedAttempt(Object.freeze({
      attemptRef,
      sessionRef,
      operationRef,
    }));
    const data = readExact(raw, ["attemptRef", "operationRef", "sessionRef", "preparationFenceDigest"]);
    if (!data) return fault("RECONCILIATION_REQUIRED");
    const returnedAttempt = tryCopyRef(data.values.get("attemptRef"), "attempt");
    const returnedOperation = tryCopyRef(data.values.get("operationRef"), "operation");
    const returnedSession = tryCopyRef(data.values.get("sessionRef"), "session");
    const fence = data.values.get("preparationFenceDigest");
    if (
      !returnedAttempt ||
      !returnedOperation ||
      !returnedSession ||
      !refsEqual(returnedAttempt, attemptRef) ||
      !refsEqual(returnedOperation, operationRef) ||
      !refsEqual(returnedSession, sessionRef) ||
      typeof fence !== "string" ||
      !DIGEST.test(fence)
    ) {
      return fault("RECONCILIATION_REQUIRED");
    }
    return Object.freeze({
      attemptRef: returnedAttempt,
      fenceDigest: fence as Sha256Digest,
    });
  } catch (error) {
    if (error instanceof ResultResourceError) throw error;
    return fault("RESOURCE_NOT_FOUND", { attemptRef });
  }
}

function decodePreparedSourceHex(value: unknown): Uint8Array | undefined {
  if (typeof value !== "string" || !/^([0-9a-f]{2})+$/.test(value)) return undefined;
  const out = new Uint8Array(value.length / 2);
  for (let index = 0; index < out.byteLength; index += 1) {
    out[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return out;
}

async function bindAttempt(
  dependencies: CapturedDependencies,
  requestedOperationRef: ExactRef<"operation">,
  attemptRef: ExactRef<"attempt">,
  sessionRef: ExactRef<"session">,
  purpose: "resource-create" | "resource-regenerate",
  sourceRef?: ExactRef<"result-resource">,
): Promise<AttemptResourceFence> {
  try {
    const raw = await dependencies.attempts.bindDispatchedAttempt(Object.freeze({ operationRef: requestedOperationRef, attemptRef, sessionRef, purpose, ...(sourceRef ? { sourceRef } : {}) }));
    const data = readExact(raw, ["attemptRef","operationRef","sessionRef","dispatchFenceDigest","purpose"]);
    if (!data) return fault("RECONCILIATION_REQUIRED");
    const returnedAttempt = tryCopyRef(data.values.get("attemptRef"), "attempt");
    const returnedOperationRef = tryCopyRef(data.values.get("operationRef"), "operation");
    const returnedSession = tryCopyRef(data.values.get("sessionRef"), "session");
    const fence = data.values.get("dispatchFenceDigest");
    if (!returnedAttempt || !returnedOperationRef || !returnedSession || !refsEqual(returnedAttempt, attemptRef) || !refsEqual(returnedOperationRef, requestedOperationRef) || !refsEqual(returnedSession, sessionRef) || data.values.get("purpose") !== purpose || typeof fence !== "string" || !DIGEST.test(fence)) return fault("RECONCILIATION_REQUIRED");
    return Object.freeze({ attemptRef: returnedAttempt, operationRef: returnedOperationRef, sessionRef: returnedSession, dispatchFenceDigest: fence as Sha256Digest, purpose });
  } catch (error) {
    if (error instanceof ResultResourceError) throw error;
    return mapAttemptBindingFailure(error, attemptRef);
  }
}

async function getPublishedForBind(
  dependencies: CapturedDependencies,
  ref: ExactRef<"result-resource">,
  sessionRef: ExactRef<"session">,
): Promise<ResultResourcePublishedManifestV1> {
  let raw: unknown;
  try {
    raw = await dependencies.store.getPublished(ref);
  } catch (error) {
    if (error instanceof ResultResourceError) throw error;
    if (acceptedUnavailableStoreError(error)) return fault("RESOURCE_UNAVAILABLE", { sessionRef, resourceRef: ref });
    return fault("RECONCILIATION_REQUIRED", { sessionRef, resourceRef: ref });
  }
  if (raw === null || raw === undefined) return fault("RESOURCE_NOT_FOUND", { sessionRef, resourceRef: ref });
  if (typeof raw === "object") {
    const descriptor = Object.getOwnPropertyDescriptor(raw, "sessionRef");
    const publishedSession = descriptor && "value" in descriptor ? tryCopyRef(descriptor.value, "session") : undefined;
    if (publishedSession && !refsEqual(publishedSession, sessionRef)) return fault("RESOURCE_NOT_FOUND", { sessionRef, resourceRef: ref });
  }
  let manifest: ResultResourcePublishedManifestV1;
  try {
    manifest = validateResultResourcePublishedManifest(raw);
  } catch {
    return fault("RECONCILIATION_REQUIRED", { sessionRef, resourceRef: ref });
  }
  if (!refsEqual(manifest.ref, ref)) return fault("RECONCILIATION_REQUIRED", { sessionRef, resourceRef: ref });
  return manifest;
}

async function getManifest(dependencies: CapturedDependencies, ref: ExactRef<"result-resource">): Promise<ResultResourcePublishedManifestV1> {
  try {
    const raw = await dependencies.store.getPublished(ref);
    if (!raw) return fault("RESOURCE_NOT_FOUND", { resourceRef: ref });
    const manifest = validateResultResourcePublishedManifest(raw);
    if (!refsEqual(manifest.ref, ref)) return fault("RESOURCE_INTEGRITY_FAILED");
    return manifest;
  } catch (error) {
    if (error instanceof ResultResourceError) throw error;
    if (error instanceof TypeError && error.message === "RESOURCE_INVALID") return fault("RESOURCE_INTEGRITY_FAILED");
    return fault("RECONCILIATION_REQUIRED", { resourceRef: ref });
  }
}

async function projectPublishedSnapshot(
  dependencies: CapturedDependencies,
  manifest: ResultResourcePublishedManifestV1,
  clock: AcceptedClockReading,
  errorContext: ConstructorParameters<typeof ResultResourceError>[1],
): Promise<ResultResourceSnapshot> {
  const control = await getCurrentAvailableControl(dependencies, manifest, "required", errorContext);
  if (!control) return fault("RECONCILIATION_REQUIRED", errorContext);
  checkExpiry(control.retention, clock, errorContext);
  try {
    return projectResultResourceSnapshot(manifest, control.retention, control.retentionRevision);
  } catch {
    return fault("RECONCILIATION_REQUIRED", errorContext);
  }
}

type AvailableRetentionControl = Extract<ResultResourceRetentionControlV1, Readonly<{ state: "available" }>>;

async function getCurrentAvailableControl(
  dependencies: CapturedDependencies,
  manifest: ResultResourcePublishedManifestV1,
  visibility: "required" | "list",
  errorContext: ConstructorParameters<typeof ResultResourceError>[1],
): Promise<AvailableRetentionControl | null> {
  let raw: unknown;
  try {
    raw = await dependencies.store.getControl(manifest.ref);
  } catch (error) {
    if (acceptedUnavailableStoreError(error)) {
      return fault("RESOURCE_UNAVAILABLE", errorContext);
    }
    return fault("RECONCILIATION_REQUIRED", errorContext);
  }
  if (raw === null || raw === undefined) return fault("RECONCILIATION_REQUIRED", errorContext);
  let control;
  try {
    control = validateResultResourceRetentionControl(raw);
  } catch {
    return fault("RECONCILIATION_REQUIRED", errorContext);
  }
  if (!refsEqual(control.ref, manifest.ref) || !refsEqual(control.sessionRef, manifest.sessionRef) || control.manifestDigest !== manifest.manifestDigest) {
    return fault("RECONCILIATION_REQUIRED", errorContext);
  }
  if (control.state === "available") return control;
  if (visibility === "list") return null;
  if (control.state === "purged") return fault("RESOURCE_NOT_FOUND", errorContext);
  return fault("RESOURCE_UNAVAILABLE", errorContext);
}

function checkExpiry(
  retention: ResultResourceRetention,
  clock: AcceptedClockReading,
  errorContext: ConstructorParameters<typeof ResultResourceError>[1],
): void {
  if (retention.kind === "until" && retention.expiresAtMs <= clock.wallTimeMs) {
    fault("RESOURCE_EXPIRED", errorContext);
  }
}

async function inspectWrite(
  dependencies: CapturedDependencies,
  idempotencyKey: string,
  commandFingerprint: Sha256Digest,
  unavailableCode: "RESOURCE_UNAVAILABLE" | "RECONCILIATION_REQUIRED" = "RECONCILIATION_REQUIRED",
): Promise<ResultResourceWriteInspection> {
  try {
    const raw = await dependencies.store.inspectWrite(Object.freeze({ idempotencyKey, commandFingerprint }));
    const base = readExact(raw, ["kind"], ["commandFingerprint","stageRef","nextChunkIndex","durableBytes","acceptedClock","manifest","replayed"]);
    if (!base) return fault("RECONCILIATION_REQUIRED");
    const kind = base.values.get("kind");
    if (kind === "absent" && base.values.size === 1) return Object.freeze({ kind });
    const storedFingerprint = base.values.get("commandFingerprint");
    if (typeof storedFingerprint !== "string" || !DIGEST.test(storedFingerprint)) return fault("RECONCILIATION_REQUIRED");
    if (storedFingerprint !== commandFingerprint) return fault("IDEMPOTENCY_CONFLICT");
    if (kind === "published") {
      if (base.values.size !== 4 || base.values.get("replayed") !== true) return fault("RECONCILIATION_REQUIRED");
      try {
        return Object.freeze({ kind, commandFingerprint, manifest: validateResultResourcePublishedManifest(base.values.get("manifest")), replayed: true as const });
      } catch {
        return fault("RECONCILIATION_REQUIRED");
      }
    }
    const stageRef = base.values.get("stageRef");
    const nextChunkIndex = base.values.get("nextChunkIndex");
    const durableBytes = base.values.get("durableBytes");
    if (kind !== "staging" || base.values.size !== 6 || typeof stageRef !== "string" || !integer(nextChunkIndex, 0, Number.MAX_SAFE_INTEGER) || !integer(durableBytes, 0, Number.MAX_SAFE_INTEGER)) return fault("RECONCILIATION_REQUIRED");
    let acceptedClock: AcceptedClockReading;
    try { acceptedClock = validateClockReading(base.values.get("acceptedClock")); } catch { return fault("RECONCILIATION_REQUIRED"); }
    return Object.freeze({ kind, commandFingerprint, stageRef: stageRef as ResultResourceStageRef, nextChunkIndex, durableBytes, acceptedClock });
  } catch (error) {
    if (error instanceof ResultResourceError) throw error;
    return fault(unavailableCode);
  }
}

async function materializeLineage(dependencies: CapturedDependencies, refs: readonly ExactRef<"result-resource">[], sessionRef: ExactRef<"session">): Promise<readonly ResultResourcePublishedManifestV1[]> {
  const output: ResultResourcePublishedManifestV1[] = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    const key = `${ref.id}\0${ref.revision}`;
    if (seen.has(key)) continue;
    const manifest = await getManifest(dependencies, ref);
    if (!refsEqual(manifest.sessionRef, sessionRef)) return fault("RESOURCE_NOT_FOUND", { resourceRef: ref });
    seen.add(key);
    output.push(manifest);
  }
  if (output.length > RESULT_RESOURCE_MAX_LINEAGE_REFS) return fault("RESOURCE_INVALID");
  return Object.freeze(output);
}

async function observeCurrentSuccessorRevision(
  dependencies: CapturedDependencies,
  source: ResultResourcePublishedManifestV1,
): Promise<number | undefined> {
  const successor = Object.freeze({
    kind: "result-resource" as const,
    id: source.ref.id,
    revision: source.ref.revision + 1,
  });
  let raw: ResultResourcePublishedManifestV1 | null;
  try {
    raw = await dependencies.store.getPublished(successor);
  } catch {
    return fault("RECONCILIATION_REQUIRED");
  }
  if (raw === null) return undefined;
  let observed: ResultResourcePublishedManifestV1;
  try {
    observed = validateResultResourcePublishedManifest(raw);
  } catch {
    return fault("RECONCILIATION_REQUIRED");
  }
  if (!refsEqual(observed.ref, successor)) return fault("RECONCILIATION_REQUIRED");
  return observed.ref.revision;
}

async function consumeAndPublish(input: Readonly<{
  dependencies: CapturedDependencies;
  valid: ValidCreate | ValidRegenerate;
  resourceId: string;
  session: SessionResourceBinding;
  attempt?: PublishAttempt;
  lineage: readonly ResultResourcePublishedManifestV1[];
  expectedHeadRevision: number;
  targetRef: ExactRef<"result-resource">;
  commandFingerprint: Sha256Digest;
  inspection: ResultResourceWriteInspection;
}>): Promise<ResultResourceSnapshot> {
  const { dependencies, valid, session, attempt, lineage, expectedHeadRevision, targetRef, commandFingerprint } = input;
  if (input.inspection.kind === "published") {
    let replayClock: AcceptedClockReading;
    try { replayClock = validateClockReading(dependencies.clock.sampleClock()); } catch { return fault("CLOCK_UNSAFE"); }
    return projectPublishedSnapshot(dependencies, input.inspection.manifest, replayClock, {
      sessionRef: valid.sessionRef,
      resourceRef: targetRef,
    });
  }
  if (valid.signal) {
    const aborted = valid.signal.readAborted();
    if (aborted === undefined) return fault("RESOURCE_INVALID");
    if (aborted) return fault("RESOURCE_CANCELLED");
  }
  const capsRaw = await dependencies.store.capabilities().catch(() => fault("RESOURCE_UNAVAILABLE"));
  const caps = readExact(capsRaw, ["schemaVersion","maxResourceBytes","maxOpenStages"]);
  const maxResourceBytes = caps?.values.get("maxResourceBytes");
  const maxOpenStages = caps?.values.get("maxOpenStages");
  if (!caps || caps.values.get("schemaVersion") !== 1 || !integer(maxResourceBytes, 0, Number.MAX_SAFE_INTEGER) || !integer(maxOpenStages, 1, Number.MAX_SAFE_INTEGER)) return fault("RECONCILIATION_REQUIRED");
  if (valid.maxBytes > maxResourceBytes) return fault("RESOURCE_TOO_LARGE");
  let acceptedClock: AcceptedClockReading;
  let stageRef: ResultResourceStageRef;
  let nextChunkIndex = 0;
  let durableBytes = 0;
  if (input.inspection.kind === "staging") {
    acceptedClock = input.inspection.acceptedClock;
    stageRef = input.inspection.stageRef;
    nextChunkIndex = input.inspection.nextChunkIndex;
    durableBytes = input.inspection.durableBytes;
    if (valid.retention.kind === "until" && valid.retention.expiresAtMs <= acceptedClock.wallTimeMs) return fault("RESOURCE_INVALID");
  } else {
    try { acceptedClock = validateClockReading(dependencies.clock.sampleClock()); } catch { return fault("CLOCK_UNSAFE"); }
    if (valid.retention.kind === "until" && valid.retention.expiresAtMs <= acceptedClock.wallTimeMs) return fault("RESOURCE_INVALID");
    const beginRaw = await dependencies.store.beginStage(Object.freeze({ idempotencyKey: valid.idempotencyKey, commandFingerprint, resourceId: input.resourceId, sessionRef: valid.sessionRef, expectedHeadRevision, maxBytes: valid.maxBytes, clockReading: acceptedClock, sessionFenceDigest: session.resourceFenceDigest, ...(attempt ? { attemptFenceDigest: attempt.fenceDigest } : {}) })).catch(async (error: unknown) => {
      const definite = acceptedStoreError(error);
      if (definite?.code === "REVISION_CONFLICT" && definite.currentRevision !== undefined) return fault(definite.code, { currentRevision: definite.currentRevision });
      if (definite) return fault(definite.code);
      const afterLoss = await inspectWrite(dependencies, valid.idempotencyKey, commandFingerprint);
      if (afterLoss.kind === "published") return Object.freeze({ stageRef: "published" as ResultResourceStageRef, nextChunkIndex: 0 as const, acceptedClock, replayed: true, published: afterLoss.manifest });
      if (afterLoss.kind === "staging") return Object.freeze({ stageRef: afterLoss.stageRef, nextChunkIndex: 0 as const, acceptedClock: afterLoss.acceptedClock, replayed: true });
      return fault("RECONCILIATION_REQUIRED");
    });
    if ("published" in beginRaw) return projectPublishedSnapshot(
      dependencies,
      validateResultResourcePublishedManifest(beginRaw.published),
      acceptedClock,
      { sessionRef: valid.sessionRef, resourceRef: targetRef },
    );
    const begin = readExact(beginRaw, ["stageRef","nextChunkIndex","acceptedClock","replayed"]);
    if (!begin || typeof begin.values.get("stageRef") !== "string" || begin.values.get("nextChunkIndex") !== 0 || typeof begin.values.get("replayed") !== "boolean") return fault("RECONCILIATION_REQUIRED");
    let returnedClock: AcceptedClockReading;
    try { returnedClock = validateClockReading(begin.values.get("acceptedClock")); } catch { return fault("RECONCILIATION_REQUIRED"); }
    if (returnedClock.wallTimeMs !== acceptedClock.wallTimeMs || returnedClock.monotonicMs !== acceptedClock.monotonicMs || returnedClock.clockFingerprint !== acceptedClock.clockFingerprint) return fault("RECONCILIATION_REQUIRED");
    stageRef = begin.values.get("stageRef") as ResultResourceStageRef;
  }
  if (valid.signal?.readAborted() !== false && valid.signal) return fault(valid.signal.readAborted() === true ? "RESOURCE_CANCELLED" : "RESOURCE_INVALID");
  let iterator: AsyncIterator<Uint8Array>;
  try { iterator = valid.source.iterator(); } catch { return fault("RESOURCE_INVALID"); }
  let pending = new Uint8Array(0);
  let sourceBytes = 0;
  let canonicalBytes = 0;
  let appendIndex = 0;
  let durablePrefixBytes = nextChunkIndex === 0 ? 0 : -1;
  let sourceCompleted = false;

  const appendCanonicalChunk = async (chunk: Uint8Array): Promise<void> => {
    const chunkIndex = appendIndex;
    const expectedDurableBytes = canonicalBytes;
    const nextDurableBytes = canonicalBytes + chunk.byteLength;
    let receiptRaw: Awaited<ReturnType<ResultResourceStorePort["appendChunk"]>>;
    try {
      receiptRaw = await dependencies.store.appendChunk(Object.freeze({
        stageRef,
        commandFingerprint,
        chunkIndex,
        expectedDurableBytes,
        bytes: new Uint8Array(chunk),
      }));
    } catch (error) {
      const definite = acceptedStoreError(error);
      if (definite?.code === "REVISION_CONFLICT" && definite.currentRevision !== undefined) return fault(definite.code, { currentRevision: definite.currentRevision });
      if (definite) return fault(definite.code);
      return fault("RESOURCE_UNAVAILABLE");
    }
    const receipt = readExact(receiptRaw, ["chunkIndex","chunkDigest","durableBytes","replayed"]);
    const expectedChunkDigest = digestBytes("prologue.resource.chunk.v1", chunkIndex, chunk);
    if (
      !receipt ||
      receipt.values.get("chunkIndex") !== chunkIndex ||
      receipt.values.get("durableBytes") !== nextDurableBytes ||
      receipt.values.get("chunkDigest") !== expectedChunkDigest ||
      typeof receipt.values.get("replayed") !== "boolean"
    ) return fault("RESOURCE_INTEGRITY_FAILED");
    if (chunkIndex < nextChunkIndex && receipt.values.get("replayed") !== true) return fault("RESOURCE_INTEGRITY_FAILED");
    canonicalBytes = nextDurableBytes;
    appendIndex += 1;
    if (appendIndex === nextChunkIndex) durablePrefixBytes = canonicalBytes;
  };

  try {
    for (;;) {
      if (valid.signal) {
        const aborted = valid.signal.readAborted();
        if (aborted === undefined) return fault("RESOURCE_INVALID");
        if (aborted) return fault("RESOURCE_CANCELLED");
      }
      let rawStep: unknown;
      try {
        rawStep = await iterator.next();
      } catch {
        return fault("RESOURCE_INVALID");
      }
      const step = readIteratorStep(rawStep);
      if (!step) return fault("RESOURCE_INVALID");
      if (step.done) { sourceCompleted = true; break; }
      if (!(step.value instanceof Uint8Array) || step.value.byteLength === 0) return fault("RESOURCE_INVALID");
      if (step.value.byteLength > RESULT_RESOURCE_MAX_SOURCE_YIELD_BYTES) return fault("RESOURCE_TOO_LARGE");
      const copy = new Uint8Array(step.value);
      if (sourceBytes + copy.byteLength > valid.declaredBytes || sourceBytes + copy.byteLength > valid.maxBytes || sourceBytes + copy.byteLength > maxResourceBytes) return fault("RESOURCE_TOO_LARGE");
      sourceBytes += copy.byteLength;
      const combined = new Uint8Array(pending.byteLength + copy.byteLength);
      combined.set(pending);
      combined.set(copy, pending.byteLength);
      let offset = 0;
      while (combined.byteLength - offset >= RESULT_RESOURCE_CHUNK_BYTES) {
        await appendCanonicalChunk(combined.slice(offset, offset + RESULT_RESOURCE_CHUNK_BYTES));
        offset += RESULT_RESOURCE_CHUNK_BYTES;
      }
      pending = combined.slice(offset);
    }
    if (pending.byteLength > 0) await appendCanonicalChunk(pending);
    if (sourceBytes !== valid.declaredBytes || canonicalBytes !== sourceBytes) {
      await safeIteratorReturn(iterator);
      sourceCompleted = true;
      return fault("RESOURCE_INVALID");
    }
    if (nextChunkIndex > appendIndex || durablePrefixBytes !== durableBytes) return fault("RESOURCE_INTEGRITY_FAILED");
    const finalRaw = await dependencies.store.finalizeIndex(Object.freeze({ stageRef, commandFingerprint, chunkCount: appendIndex, byteLength: canonicalBytes }));
    const final = readExact(finalRaw, ["chunkIndexRootDigest","contentDigest","indexPageCount","replayed"]);
    const indexRoot = final?.values.get("chunkIndexRootDigest");
    if (!final || typeof indexRoot !== "string" || !DIGEST.test(indexRoot) || final.values.get("contentDigest") !== valid.expectedContentDigest || !integer(final.values.get("indexPageCount"), 0, Number.MAX_SAFE_INTEGER) || typeof final.values.get("replayed") !== "boolean") return fault("RESOURCE_INTEGRITY_FAILED");
    const manifestWithoutDigest = Object.freeze({ schemaVersion: 1 as const, ref: targetRef, sessionRef: valid.sessionRef, kind: valid.kind, mediaType: valid.mediaType, byteLength: canonicalBytes, contentDigest: valid.expectedContentDigest, chunkSize: RESULT_RESOURCE_CHUNK_BYTES, chunkCount: appendIndex, chunkIndexRootDigest: indexRoot as Sha256Digest, lineage: Object.freeze(lineage.map((item) => item.ref)), ...(attempt ? { producedByAttemptRef: attempt.attemptRef } : {}), retention: valid.retention, createdAtMs: acceptedClock.wallTimeMs, updatedAtMs: acceptedClock.wallTimeMs, sessionFenceDigest: session.resourceFenceDigest, ...(attempt ? { attemptFenceDigest: attempt.fenceDigest } : {}) });
    const manifestDigest = computeResultResourceManifestDigest(manifestWithoutDigest);
    const publishRaw = await dependencies.store.publish(Object.freeze({ stageRef, idempotencyKey: valid.idempotencyKey, commandFingerprint, expectedHeadRevision, expectedByteLength: canonicalBytes, expectedContentDigest: valid.expectedContentDigest, manifest: manifestWithoutDigest })).catch(async (error: unknown) => {
      const definite = acceptedStoreError(error);
      if (definite?.code === "REVISION_CONFLICT" && definite.currentRevision !== undefined) return fault(definite.code, { currentRevision: definite.currentRevision });
      if (definite) return fault(definite.code);
      const afterLoss = await inspectWrite(dependencies, valid.idempotencyKey, commandFingerprint, "RECONCILIATION_REQUIRED");
      if (afterLoss.kind === "published") return Object.freeze({ manifest: afterLoss.manifest, replayed: true });
      if (afterLoss.kind === "staging") {
        const aborted = valid.signal?.readAborted();
        if (aborted === undefined && valid.signal) return fault("RECONCILIATION_REQUIRED");
        return fault(aborted ? "RESOURCE_CANCELLED" : "RESOURCE_UNAVAILABLE");
      }
      return fault("RECONCILIATION_REQUIRED");
    });
    const published = readExact(publishRaw, ["manifest","replayed"]);
    if (!published || typeof published.values.get("replayed") !== "boolean") return fault("RESOURCE_INTEGRITY_FAILED");
    const manifest = validateResultResourcePublishedManifest(published.values.get("manifest"));
    if (!refsEqual(manifest.ref, targetRef) || manifest.manifestDigest !== manifestDigest) return fault("RESOURCE_INTEGRITY_FAILED");
    return projectPublishedSnapshot(dependencies, manifest, acceptedClock, {
      sessionRef: valid.sessionRef,
      resourceRef: targetRef,
    });
  } catch (error) {
    if (error instanceof ResultResourceError) throw error;
    if (error instanceof TypeError && error.message === "RESOURCE_INVALID") return fault("RESOURCE_INTEGRITY_FAILED");
    return fault("RESOURCE_UNAVAILABLE");
  } finally {
    if (!sourceCompleted) await safeIteratorReturn(iterator);
  }
}

function manifestForProposal(
  manifest: ResultResourcePublishedManifestV1,
): ResultResourcePublishedManifestV1 {
  return manifest;
}

class ResourceReadIterator implements ResultResourceReadStream {
  readonly #dependencies: CapturedDependencies;
  readonly #ref: ExactRef<"result-resource">;
  readonly #range?: Readonly<{ offset: number; length: number }>;
  readonly #signal?: CapturedSignal;
  #underlying?: AsyncIterableIterator<Readonly<{ chunkIndex: number; absoluteOffset: number; bytes: Uint8Array; chunkDigest: Sha256Digest; chunkIndexRootDigest: Sha256Digest }>>;
  #manifest?: ResultResourcePublishedManifestV1;
  #pending = false;
  #closed = false;
  #expectedOffset = 0;
  #delivered = 0;

  constructor(dependencies: CapturedDependencies, ref: ExactRef<"result-resource">, range?: Readonly<{ offset: number; length: number }>, signal?: CapturedSignal) {
    this.#dependencies = dependencies;
    this.#ref = ref;
    if (range) this.#range = range;
    if (signal) this.#signal = signal;
  }

  [Symbol.asyncIterator](): ResultResourceReadStream { return this; }

  async #open(): Promise<void> {
    const clock = (() => { try { return validateClockReading(this.#dependencies.clock.sampleClock()); } catch { return fault("CLOCK_UNSAFE"); } })();
    const manifest = await getManifest(this.#dependencies, this.#ref);
    await bindSession(this.#dependencies, manifest.sessionRef, "read");
    const errorContext = Object.freeze({ resourceRef: this.#ref });
    const control = await getCurrentAvailableControl(this.#dependencies, manifest, "required", errorContext);
    if (!control) return fault("RECONCILIATION_REQUIRED", errorContext);
    checkExpiry(control.retention, clock, errorContext);
    const offset = this.#range?.offset ?? 0;
    const length = this.#range?.length ?? manifest.byteLength;
    if (this.#range && (offset > manifest.byteLength || length > RESULT_RESOURCE_MAX_RANGE_BYTES || offset + length > manifest.byteLength || !Number.isSafeInteger(offset + length))) return fault("RANGE_INVALID", { resourceRef: this.#ref });
    try {
      this.#underlying = this.#dependencies.store.openVerifiedRead(Object.freeze({ manifest, offset, length, ...(this.#signal ? { signal: this.#signal.raw } : {}) }));
    } catch {
      return fault("RESOURCE_UNAVAILABLE");
    }
    this.#manifest = manifest;
    this.#expectedOffset = offset;
    if (length === 0) this.#closed = true;
  }

  async next(): Promise<IteratorResult<Uint8Array, undefined>> {
    if (this.#closed) return Object.freeze({ done: true as const, value: undefined });
    if (this.#pending) return Promise.reject(new ResultResourceError("RESOURCE_READ_CONCURRENT_NEXT"));
    this.#pending = true;
    try {
      if (this.#signal) {
        const aborted = this.#signal.readAborted();
        if (aborted === undefined) return fault("RESOURCE_INVALID");
        if (aborted) { this.#closed = true; return fault("RESOURCE_CANCELLED"); }
      }
      if (!this.#underlying) await this.#open();
      if (this.#signal) {
        const aborted = this.#signal.readAborted();
        if (aborted === undefined) return fault("RESOURCE_INVALID");
        if (aborted) {
          if (this.#underlying) await safeIteratorReturn(this.#underlying);
          this.#closed = true;
          return fault("RESOURCE_CANCELLED");
        }
      }
      if (this.#closed) return Object.freeze({ done: true as const, value: undefined });
      const underlying = this.#underlying;
      const manifest = this.#manifest;
      if (!underlying || !manifest) return fault("RECONCILIATION_REQUIRED");
      const step = readIteratorStep(await underlying.next());
      if (!step) return fault("RESOURCE_INTEGRITY_FAILED");
      if (step.done) {
        const expectedLength = this.#range?.length ?? manifest.byteLength;
        if (this.#delivered !== expectedLength) return fault("RESOURCE_INTEGRITY_FAILED");
        this.#closed = true;
        return Object.freeze({ done: true as const, value: undefined });
      }
      const receipt = readExact(step.value, ["chunkIndex","absoluteOffset","bytes","chunkDigest","chunkIndexRootDigest"]);
      const bytes = receipt?.values.get("bytes");
      const chunkIndex = receipt?.values.get("chunkIndex");
      const absoluteOffset = receipt?.values.get("absoluteOffset");
      const chunkDigest = receipt?.values.get("chunkDigest");
      if (!receipt || !(bytes instanceof Uint8Array) || bytes.byteLength < 1 || bytes.byteLength > RESULT_RESOURCE_CHUNK_BYTES || !integer(chunkIndex, 0, Number.MAX_SAFE_INTEGER) || absoluteOffset !== this.#expectedOffset || receipt.values.get("chunkIndexRootDigest") !== manifest.chunkIndexRootDigest || chunkDigest !== digestBytes("prologue.resource.chunk.v1", chunkIndex, bytes)) return fault("RESOURCE_INTEGRITY_FAILED");
      const copy = new Uint8Array(bytes);
      this.#expectedOffset += copy.byteLength;
      this.#delivered += copy.byteLength;
      const expectedLength = this.#range?.length ?? manifest.byteLength;
      if (this.#delivered > expectedLength) return fault("RESOURCE_INTEGRITY_FAILED");
      return Object.freeze({ done: false as const, value: copy });
    } catch (error) {
      if (this.#underlying && !this.#closed) await safeIteratorReturn(this.#underlying);
      this.#closed = true;
      if (error instanceof ResultResourceError) throw error;
      return fault("RESOURCE_INTEGRITY_FAILED");
    } finally {
      this.#pending = false;
    }
  }

  async return(): Promise<IteratorResult<Uint8Array, undefined>> {
    if (!this.#closed && this.#underlying) await safeIteratorReturn(this.#underlying);
    this.#closed = true;
    return Object.freeze({ done: true as const, value: undefined });
  }
}

export function createResultResourceApplicationService(input: Readonly<{
  store: ResultResourceStorePort;
  sessionBindings: ResultResourceSessionBindingPort;
  attemptBindings: ResultResourceAttemptBindingPort;
  clock: ResultResourceClockPort;
  ownerScope: OwnerScope;
}>): ResultResourceApi & ResultResourceUseBindingPort {
  const dependencies = captureDependencies(input);

  const create = async (raw: ResultResourceCreateInput): Promise<ResultResourceSnapshot> => {
    const valid = copyCreate(raw);
    if (valid.signal?.readAborted() === true) return fault("RESOURCE_CANCELLED");
    const mode = valid.producedByAttemptRef ? "attempt-output" : "direct-create";
    const session = await bindSession(dependencies, valid.sessionRef, mode);
    const attempt = valid.producedByOperationRef && valid.producedByAttemptRef
      ? await bindAttempt(dependencies, valid.producedByOperationRef, valid.producedByAttemptRef, valid.sessionRef, "resource-create")
      : undefined;
    const lineage = await materializeLineage(dependencies, valid.lineage, valid.sessionRef);
    const commandFingerprint = computeResultResourceCommandFingerprint(Object.freeze({ ownerScopeDigest: dependencies.ownerScopeDigest, commandKind: "create", resourceId: valid.resourceId, sessionRef: valid.sessionRef, kind: valid.kind, mediaType: valid.mediaType, declaredBytes: valid.declaredBytes, maxBytes: valid.maxBytes, expectedContentDigest: valid.expectedContentDigest, lineage: lineage.map((item) => item.ref), ...(attempt ? { producedByAttemptRef: attempt.attemptRef, attemptFenceDigest: attempt.dispatchFenceDigest } : {}), retention: valid.retention, idempotencyKey: valid.idempotencyKey, sessionFenceDigest: session.resourceFenceDigest }));
    const inspection = await inspectWrite(dependencies, valid.idempotencyKey, commandFingerprint);
    if (inspection.kind === "published") {
      let replayClock: AcceptedClockReading;
      try { replayClock = validateClockReading(dependencies.clock.sampleClock()); } catch { return fault("CLOCK_UNSAFE"); }
      return projectPublishedSnapshot(dependencies, inspection.manifest, replayClock, {
        sessionRef: valid.sessionRef,
        resourceRef: Object.freeze({ kind: "result-resource", id: valid.resourceId, revision: 1 }),
      });
    }
    const clockForProposal = inspection.kind === "staging" ? inspection.acceptedClock : Object.freeze({ wallTimeMs: 0, monotonicMs: 0, clockFingerprint: "pending" });
    proposeResultResourceCreate(Object.freeze({ resourceId: valid.resourceId, sessionRef: valid.sessionRef, kind: valid.kind, mediaType: valid.mediaType, declaredBytes: valid.declaredBytes, contentDigest: valid.expectedContentDigest, lineage, ...(attempt ? { producedByAttemptRef: attempt.attemptRef, attemptFenceDigest: attempt.dispatchFenceDigest } : {}), retention: valid.retention, createdAtMs: clockForProposal.wallTimeMs, sessionFenceDigest: session.resourceFenceDigest }));
    return consumeAndPublish({ dependencies, valid, resourceId: valid.resourceId, session, ...(attempt ? { attempt: Object.freeze({ attemptRef: attempt.attemptRef, fenceDigest: attempt.dispatchFenceDigest }) } : {}), lineage, expectedHeadRevision: 0, targetRef: Object.freeze({ kind: "result-resource", id: valid.resourceId, revision: 1 }), commandFingerprint, inspection });
  };

  const regenerate = async (raw: ResultResourceRegenerateInput): Promise<ResultResourceSnapshot> => {
    const valid = copyRegenerate(raw);
    if (valid.signal?.readAborted() === true) return fault("RESOURCE_CANCELLED");
    const distinctAdditionalRefs: ExactRef<"result-resource">[] = [];
    const seenLineageRefs = new Set([`${valid.sourceRef.id}\0${valid.sourceRef.revision}`]);
    for (const ref of valid.additionalLineage) {
      const key = `${ref.id}\0${ref.revision}`;
      if (seenLineageRefs.has(key)) continue;
      seenLineageRefs.add(key);
      if (seenLineageRefs.size > RESULT_RESOURCE_MAX_LINEAGE_REFS) return fault("RESOURCE_INVALID");
      distinctAdditionalRefs.push(ref);
    }
    const session = await bindSession(dependencies, valid.sessionRef, "regeneration");
    const attempt = await bindAttempt(dependencies, valid.regenerationOperationRef, valid.regenerationAttemptRef, valid.sessionRef, "resource-regenerate", valid.sourceRef);
    const source = await getManifest(dependencies, valid.sourceRef);
    if (!refsEqual(source.sessionRef, valid.sessionRef)) return fault("RESOURCE_NOT_FOUND", { resourceRef: valid.sourceRef });
    if (valid.expectedRevision !== source.ref.revision) return fault("REVISION_CONFLICT", { currentRevision: source.ref.revision });
    if (source.ref.revision === 2_147_483_647) return fault("RESOURCE_INVALID");
    if (
      source.producedByAttemptRef &&
      source.attemptFenceDigest &&
      refsEqual(source.producedByAttemptRef, attempt.attemptRef) &&
      source.attemptFenceDigest === attempt.dispatchFenceDigest
    ) {
      return fault("RESOURCE_REGENERATION_ATTEMPT_INVALID", { attemptRef: attempt.attemptRef });
    }
    const additional = await materializeLineage(dependencies, Object.freeze(distinctAdditionalRefs), valid.sessionRef);
    const lineage = Object.freeze([source, ...additional.filter((item) => !refsEqual(item.ref, source.ref))]);
    if (lineage.length > RESULT_RESOURCE_MAX_LINEAGE_REFS) return fault("RESOURCE_INVALID");
    const targetRef = Object.freeze({
      kind: "result-resource" as const,
      id: source.ref.id,
      revision: source.ref.revision + 1,
    });
    const commandFingerprint = computeResultResourceCommandFingerprint(Object.freeze({ ownerScopeDigest: dependencies.ownerScopeDigest, commandKind: "regenerate", sourceRef: source.ref, sessionRef: valid.sessionRef, kind: valid.kind, mediaType: valid.mediaType, declaredBytes: valid.declaredBytes, maxBytes: valid.maxBytes, expectedContentDigest: valid.expectedContentDigest, lineage: lineage.map((item) => item.ref), regenerationAttemptRef: attempt.attemptRef, attemptFenceDigest: attempt.dispatchFenceDigest, retention: valid.retention, idempotencyKey: valid.idempotencyKey, sessionFenceDigest: session.resourceFenceDigest }));
    const inspection = await inspectWrite(dependencies, valid.idempotencyKey, commandFingerprint);
    if (inspection.kind === "published") {
      let replayClock: AcceptedClockReading;
      try { replayClock = validateClockReading(dependencies.clock.sampleClock()); } catch { return fault("CLOCK_UNSAFE"); }
      return projectPublishedSnapshot(dependencies, inspection.manifest, replayClock, {
        sessionRef: valid.sessionRef,
        resourceRef: targetRef,
      });
    }
    const currentSuccessorRevision = await observeCurrentSuccessorRevision(dependencies, source);
    if (currentSuccessorRevision !== undefined) return fault("REVISION_CONFLICT", { currentRevision: currentSuccessorRevision });
    const proposalClock = inspection.kind === "staging" ? inspection.acceptedClock.wallTimeMs : 0;
    proposeResultResourceRegeneration(Object.freeze({ source: manifestForProposal(source), expectedRevision: valid.expectedRevision, regenerationAttemptRef: attempt.attemptRef, attemptFenceDigest: attempt.dispatchFenceDigest, additionalLineage: additional, createdAtMs: proposalClock }));
    return consumeAndPublish({ dependencies, valid, resourceId: source.ref.id, session, attempt: Object.freeze({ attemptRef: attempt.attemptRef, fenceDigest: attempt.dispatchFenceDigest }), lineage, expectedHeadRevision: source.ref.revision, targetRef, commandFingerprint, inspection });
  };

  const get = async (raw: ExactRef<"result-resource">): Promise<ResultResourceSnapshot> => {
    const ref = copyRef(raw, "result-resource");
    let clock: AcceptedClockReading;
    try { clock = validateClockReading(dependencies.clock.sampleClock()); } catch { return fault("CLOCK_UNSAFE"); }
    const manifest = await getManifest(dependencies, ref);
    await bindSession(dependencies, manifest.sessionRef, "read");
    return projectPublishedSnapshot(dependencies, manifest, clock, { resourceRef: ref });
  };

  const list = async (raw: ResultResourceListInput): Promise<ResultResourcePage> => {
    const data = readExact(raw, ["sessionRef","limit"], ["kinds","retentionKinds","cursor"]);
    if (!data) return fault("RESOURCE_INVALID");
    const sessionRef = copyRef(data.values.get("sessionRef"), "session");
    const limit = data.values.get("limit");
    if (!integer(limit, 1, RESULT_RESOURCE_MAX_LIST_LIMIT)) return fault("RESOURCE_INVALID");
    const kinds = copyKinds(data.values.get("kinds"));
    const retentionKinds = copyRetentionKinds(data.values.get("retentionKinds"));
    const cursor = data.values.get("cursor");
    if (cursor !== undefined && (typeof cursor !== "string" || ENCODER.encode(cursor).byteLength < 1 || ENCODER.encode(cursor).byteLength > 256)) return fault("RESOURCE_INVALID");
    const session = await bindSession(dependencies, sessionRef, "list");
    void session;
    let clock: AcceptedClockReading;
    try { clock = validateClockReading(dependencies.clock.sampleClock()); } catch { return fault("CLOCK_UNSAFE"); }
    let rawPage: Awaited<ReturnType<ResultResourceStorePort["listPublished"]>>;
    try { rawPage = await dependencies.store.listPublished(Object.freeze({ sessionRef, ...(kinds ? { kinds } : {}), ...(retentionKinds ? { retentionKinds } : {}), limit, ...(typeof cursor === "string" ? { cursor } : {}), snapshotWallTimeMs: clock.wallTimeMs })); } catch { return fault("RECONCILIATION_REQUIRED"); }
    const page = readExact(rawPage, ["manifests"], ["nextCursor"]);
    const rawManifests = page ? copyExactArray(page.values.get("manifests")) : undefined;
    if (!page || !rawManifests) return fault("RECONCILIATION_REQUIRED");
    let manifests: readonly ResultResourcePublishedManifestV1[];
    try { manifests = Object.freeze(rawManifests.map((item) => validateResultResourcePublishedManifest(item))); } catch { return fault("RECONCILIATION_REQUIRED"); }
    const seenRefs = new Set<string>();
    if (manifests.length > limit || manifests.some((item) => {
      const key = `${item.ref.id}\0${item.ref.revision}`;
      if (seenRefs.has(key)) return true;
      seenRefs.add(key);
      return !refsEqual(item.sessionRef, sessionRef);
    })) return fault("RECONCILIATION_REQUIRED");
    const sorted = [...manifests].sort((left, right) => left.createdAtMs - right.createdAtMs || compareCodeUnits(left.ref.id, right.ref.id) || left.ref.revision - right.ref.revision);
    if (sorted.some((item, index) => item !== manifests[index])) return fault("RECONCILIATION_REQUIRED");
    const nextCursor = page.values.get("nextCursor");
    if (nextCursor !== undefined && (typeof nextCursor !== "string" || ENCODER.encode(nextCursor).byteLength > 256)) return fault("RECONCILIATION_REQUIRED");
    const items: ResultResourceSnapshot[] = [];
    for (const manifest of sorted) {
      const control = await getCurrentAvailableControl(dependencies, manifest, "list", { sessionRef });
      if (!control) continue;
      if (retentionKinds && !retentionKinds.includes(control.retention.kind)) continue;
      if (control.retention.kind === "until" && control.retention.expiresAtMs <= clock.wallTimeMs) continue;
      try {
        items.push(projectResultResourceSnapshot(manifest, control.retention, control.retentionRevision));
      } catch {
        return fault("RECONCILIATION_REQUIRED", { sessionRef });
      }
    }
    return Object.freeze({ items: Object.freeze(items), ...(typeof nextCursor === "string" ? { nextCursor } : {}) });
  };

  const read = (raw: ResultResourceReadInput): ResultResourceReadStream => {
    const data = readExact(raw, ["ref"], ["range","signal"]);
    if (!data) return fault("RESOURCE_INVALID");
    const ref = copyRef(data.values.get("ref"), "result-resource");
    let range: Readonly<{ offset: number; length: number }> | undefined;
    if (data.values.has("range")) {
      const rangeData = readExact(data.values.get("range"), ["offset","length"]);
      const offset = rangeData?.values.get("offset");
      const length = rangeData?.values.get("length");
      if (!rangeData || !integer(offset, 0, Number.MAX_SAFE_INTEGER) || !integer(length, 1, RESULT_RESOURCE_MAX_RANGE_BYTES) || !Number.isSafeInteger(offset + length)) return fault("RANGE_INVALID", { resourceRef: ref });
      range = Object.freeze({ offset, length });
    }
    const signal = captureSignal(data.values.get("signal"));
    return new ResourceReadIterator(dependencies, ref, range, signal);
  };

  const bindForUse: ResultResourceUseBindingPort["bindForUse"] = async (raw) => {
    const valid = copyBindForUse(raw);
    await bindSession(dependencies, valid.sessionRef, "read");
    let clock: AcceptedClockReading;
    try { clock = validateClockReading(dependencies.clock.sampleClock()); } catch { return fault("CLOCK_UNSAFE"); }
    const bindings = [];
    const useGuardDigests: Sha256Digest[] = [];
    for (const ref of valid.refs) {
      const manifest = await getPublishedForBind(dependencies, ref, valid.sessionRef);
      const errorContext = Object.freeze({ sessionRef: valid.sessionRef, resourceRef: ref });
      const control = await getCurrentAvailableControl(dependencies, manifest, "required", errorContext);
      if (!control) return fault("RECONCILIATION_REQUIRED", { sessionRef: valid.sessionRef, resourceRef: ref });
      checkExpiry(control.retention, clock, errorContext);
      let useGuardDigest: Sha256Digest;
      try {
        useGuardDigest = computeResultResourceUseGuardDigest(Object.freeze({
          manifestDigest: manifest.manifestDigest,
          ownerScopeDigest: dependencies.ownerScopeDigest,
          ref: manifest.ref,
          retention: control.retention,
          sessionRef: valid.sessionRef,
        }));
      } catch {
        return fault("RECONCILIATION_REQUIRED", { sessionRef: valid.sessionRef, resourceRef: ref });
      }
      bindings.push(Object.freeze({
        ref: manifest.ref,
        sessionRef: valid.sessionRef,
        kind: manifest.kind,
        mediaType: manifest.mediaType,
        byteLength: manifest.byteLength,
        contentDigest: manifest.contentDigest,
        manifestDigest: manifest.manifestDigest,
        useGuardDigest,
      }));
      useGuardDigests.push(useGuardDigest);
    }
    let batchGuardDigest: Sha256Digest;
    try {
      batchGuardDigest = computeResultResourceBatchGuardDigest(Object.freeze({
        ownerScopeDigest: dependencies.ownerScopeDigest,
        purpose: valid.purpose,
        sessionRef: valid.sessionRef,
        useGuardDigests: Object.freeze(useGuardDigests),
      }));
    } catch {
      return fault("RECONCILIATION_REQUIRED", { sessionRef: valid.sessionRef });
    }
    return Object.freeze({ bindings: Object.freeze(bindings), batchGuardDigest });
  };

  return Object.freeze({ create, regenerate, get, list, read, bindForUse });
}

export function createPreparedInputResourceWriter(input: Readonly<{
  store: ResultResourceStorePort;
  sessionBindings: ResultResourceSessionBindingPort;
  preparedAttemptBindings: PreparedAttemptBindingPort;
  clock: ResultResourceClockPort;
  ownerScope: OwnerScope;
}>): PreparedInputResourceWriter {
  const dependencies = captureDependencies(Object.freeze({
    store: input.store,
    sessionBindings: input.sessionBindings,
    attemptBindings: Object.freeze({
      bindDispatchedAttempt: async () => fault("RESOURCE_UNAVAILABLE"),
    }),
    preparedAttemptBindings: input.preparedAttemptBindings,
    clock: input.clock,
    ownerScope: input.ownerScope,
  }));

  const writePreparedInput = async (raw: PreparedInputWriteInput): Promise<PreparedInputWriteReceipt> => {
    const data = readExact(
      raw,
      ["sessionRef", "operationRef", "attemptRef", "resourceId", "sourceHex", "canonicalJsonUtf8Bytes", "valueFingerprint", "idempotencyKey"],
    );
    if (!data) return fault("RESOURCE_INVALID");
    const intent = compilePreparedInputResourceWriteIntentV1(Object.freeze({
      resourceId: data.values.get("resourceId"),
      canonicalJsonUtf8Bytes: data.values.get("canonicalJsonUtf8Bytes"),
      valueFingerprint: data.values.get("valueFingerprint"),
      idempotencyKey: data.values.get("idempotencyKey"),
    }));
    const persist = compilePreparedInputResourcePersistRecordV1(Object.freeze({
      resourceId: data.values.get("resourceId"),
      canonicalJsonUtf8Bytes: data.values.get("canonicalJsonUtf8Bytes"),
      valueFingerprint: data.values.get("valueFingerprint"),
      sourceHex: data.values.get("sourceHex"),
      attemptRef: data.values.get("attemptRef"),
    }));
    if (intent.status !== "ok" || persist.status !== "ok") return fault("RESOURCE_INVALID");
    const sessionRef = copyRef(data.values.get("sessionRef"), "session");
    const operationRef = copyRef(data.values.get("operationRef"), "operation");
    const attemptRef = copyRef(data.values.get("attemptRef"), "attempt");
    if (
      intent.value.resourceId !== persist.value.resourceId ||
      intent.value.canonicalJsonUtf8Bytes !== persist.value.byteLength ||
      intent.value.valueFingerprint !== persist.value.valueFingerprint ||
      persist.value.producedByAttemptRef.id !== attemptRef.id ||
      persist.value.producedByAttemptRef.revision !== attemptRef.revision
    ) {
      return fault("RESOURCE_INVALID");
    }
    const source = decodePreparedSourceHex(data.values.get("sourceHex"));
    if (!source || source.byteLength !== persist.value.byteLength || persist.value.contentDigest !== sha256Digest(source)) {
      return fault("RESOURCE_INVALID");
    }
    const session = await bindSession(dependencies, sessionRef, "direct-create");
    const prepared = await bindPreparedAttempt(dependencies, attemptRef, sessionRef, operationRef);
    const chunks = Object.freeze({
      [Symbol.asyncIterator]: async function* () {
        yield source;
      },
    });
    const valid = copyCreate(Object.freeze({
      resourceId: persist.value.resourceId,
      sessionRef,
      kind: persist.value.kind,
      mediaType: persist.value.mediaType,
      chunks,
      declaredBytes: persist.value.byteLength,
      maxBytes: persist.value.byteLength,
      expectedContentDigest: persist.value.contentDigest,
      lineage: persist.value.lineage,
      producedByOperationRef: operationRef,
      producedByAttemptRef: attemptRef,
      retention: persist.value.retention,
      idempotencyKey: intent.value.idempotencyKey,
    }));
    const commandFingerprint = computeResultResourceCommandFingerprint(Object.freeze({
      ownerScopeDigest: dependencies.ownerScopeDigest,
      commandKind: "create",
      resourceId: valid.resourceId,
      sessionRef: valid.sessionRef,
      kind: valid.kind,
      mediaType: valid.mediaType,
      declaredBytes: valid.declaredBytes,
      maxBytes: valid.maxBytes,
      expectedContentDigest: valid.expectedContentDigest,
      lineage: Object.freeze([]),
      producedByAttemptRef: prepared.attemptRef,
      attemptFenceDigest: prepared.fenceDigest,
      retention: valid.retention,
      idempotencyKey: valid.idempotencyKey,
      sessionFenceDigest: session.resourceFenceDigest,
    }));
    const inspection = await inspectWrite(dependencies, valid.idempotencyKey, commandFingerprint);
    if (inspection.kind === "published") {
      let replayClock: AcceptedClockReading;
      try { replayClock = validateClockReading(dependencies.clock.sampleClock()); } catch { return fault("CLOCK_UNSAFE"); }
      const snapshot = await projectPublishedSnapshot(dependencies, inspection.manifest, replayClock, {
        sessionRef,
        resourceRef: Object.freeze({ kind: "result-resource", id: valid.resourceId, revision: 1 }),
      });
      return Object.freeze({
        resourceRef: snapshot.ref,
        sessionRef,
        operationRef,
        attemptRef: prepared.attemptRef,
        role: "preparation_input" as const,
        mediaType: "application/json" as const,
        canonicalJsonUtf8Bytes: persist.value.byteLength,
        valueFingerprint: persist.value.valueFingerprint,
        contentDigest: persist.value.contentDigest,
      });
    }
    const snapshot = await consumeAndPublish({
      dependencies,
      valid,
      resourceId: valid.resourceId,
      session,
      attempt: prepared,
      lineage: Object.freeze([]),
      expectedHeadRevision: 0,
      targetRef: Object.freeze({ kind: "result-resource", id: valid.resourceId, revision: 1 }),
      commandFingerprint,
      inspection,
    });
    return Object.freeze({
      resourceRef: snapshot.ref,
      sessionRef,
      operationRef,
      attemptRef: prepared.attemptRef,
      role: "preparation_input" as const,
      mediaType: "application/json" as const,
      canonicalJsonUtf8Bytes: persist.value.byteLength,
      valueFingerprint: persist.value.valueFingerprint,
      contentDigest: persist.value.contentDigest,
    });
  };

  const loadPreparedInput = async (raw: PreparedInputRecoverInput): Promise<Readonly<{
    sessionRef: ExactRef<"session">;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    manifest: ResultResourcePublishedManifestV1;
  }>> => {
    const data = readExact(
      raw,
      ["sessionRef", "operationRef", "attemptRef", "resourceRef", "expectedContentDigest"],
    );
    if (!data) return fault("RESOURCE_INVALID");
    const sessionRef = copyRef(data.values.get("sessionRef"), "session");
    const operationRef = copyRef(data.values.get("operationRef"), "operation");
    const attemptRef = copyRef(data.values.get("attemptRef"), "attempt");
    const resourceRef = copyRef(data.values.get("resourceRef"), "result-resource");
    const expectedContentDigest = copyDigest(data.values.get("expectedContentDigest"));
    let published: ResultResourcePublishedManifestV1 | null;
    try {
      published = await dependencies.store.getPublished(resourceRef);
    } catch (error) {
      if (error instanceof ResultResourceError) throw error;
      return fault("RESOURCE_NOT_FOUND", { resourceRef });
    }
    if (!published) return fault("RESOURCE_NOT_FOUND", { resourceRef });
    let manifest: ResultResourcePublishedManifestV1;
    try {
      manifest = validateResultResourcePublishedManifest(published);
    } catch {
      return fault("RESOURCE_NOT_FOUND", { resourceRef });
    }
    if (
      !refsEqual(manifest.ref, resourceRef) ||
      !refsEqual(manifest.sessionRef, sessionRef) ||
      !manifest.producedByAttemptRef ||
      !refsEqual(manifest.producedByAttemptRef, attemptRef) ||
      manifest.kind !== "json" ||
      manifest.mediaType !== "application/json"
    ) {
      return fault("RESOURCE_NOT_FOUND", { resourceRef });
    }
    if (manifest.contentDigest !== expectedContentDigest) {
      return fault("IDEMPOTENCY_CONFLICT");
    }
    return Object.freeze({ sessionRef, operationRef, attemptRef, manifest });
  };

  const recoverPreparedInput = async (raw: PreparedInputRecoverInput): Promise<PreparedInputRecoverReceipt> => {
    const loaded = await loadPreparedInput(raw);
    return Object.freeze({
      resourceRef: loaded.manifest.ref,
      sessionRef: loaded.sessionRef,
      operationRef: loaded.operationRef,
      attemptRef: loaded.attemptRef,
      role: "preparation_input" as const,
      mediaType: "application/json" as const,
      canonicalJsonUtf8Bytes: loaded.manifest.byteLength,
      contentDigest: loaded.manifest.contentDigest,
    });
  };

  const readPreparedInput = async (raw: PreparedInputRecoverInput): Promise<Uint8Array> => {
    const loaded = await loadPreparedInput(raw);
    const manifest = loaded.manifest;
    if (manifest.byteLength < 1) return fault("RESOURCE_INTEGRITY_FAILED", { resourceRef: manifest.ref });
    let iterator: AsyncIterableIterator<Readonly<{
      chunkIndex: number;
      absoluteOffset: number;
      bytes: Uint8Array;
      chunkDigest: Sha256Digest;
      chunkIndexRootDigest: Sha256Digest;
    }>>;
    try {
      iterator = dependencies.store.openVerifiedRead(Object.freeze({
        manifest,
        offset: 0,
        length: manifest.byteLength,
      }));
    } catch {
      return fault("RESOURCE_UNAVAILABLE", { resourceRef: manifest.ref });
    }
    const parts: Uint8Array[] = [];
    let expectedOffset = 0;
    let delivered = 0;
    try {
      for (;;) {
        const step = readIteratorStep(await iterator.next());
        if (!step) return fault("RESOURCE_INTEGRITY_FAILED", { resourceRef: manifest.ref });
        if (step.done) break;
        const receipt = readExact(step.value, ["chunkIndex", "absoluteOffset", "bytes", "chunkDigest", "chunkIndexRootDigest"]);
        const bytes = receipt?.values.get("bytes");
        const chunkIndex = receipt?.values.get("chunkIndex");
        const absoluteOffset = receipt?.values.get("absoluteOffset");
        const chunkDigest = receipt?.values.get("chunkDigest");
        if (
          !receipt ||
          !(bytes instanceof Uint8Array) ||
          bytes.byteLength < 1 ||
          bytes.byteLength > RESULT_RESOURCE_CHUNK_BYTES ||
          !integer(chunkIndex, 0, Number.MAX_SAFE_INTEGER) ||
          absoluteOffset !== expectedOffset ||
          receipt.values.get("chunkIndexRootDigest") !== manifest.chunkIndexRootDigest ||
          chunkDigest !== digestBytes("prologue.resource.chunk.v1", chunkIndex, bytes)
        ) {
          return fault("RESOURCE_INTEGRITY_FAILED", { resourceRef: manifest.ref });
        }
        const copy = new Uint8Array(bytes);
        parts.push(copy);
        expectedOffset += copy.byteLength;
        delivered += copy.byteLength;
        if (delivered > manifest.byteLength) {
          return fault("RESOURCE_INTEGRITY_FAILED", { resourceRef: manifest.ref });
        }
      }
    } catch (error) {
      await safeIteratorReturn(iterator);
      if (error instanceof ResultResourceError) throw error;
      return fault("RESOURCE_INTEGRITY_FAILED", { resourceRef: manifest.ref });
    }
    await safeIteratorReturn(iterator);
    if (delivered !== manifest.byteLength) {
      return fault("RESOURCE_INTEGRITY_FAILED", { resourceRef: manifest.ref });
    }
    const output = new Uint8Array(delivered);
    let offset = 0;
    for (const part of parts) {
      output.set(part, offset);
      offset += part.byteLength;
    }
    if (sha256Digest(output) !== manifest.contentDigest) {
      return fault("RESOURCE_INTEGRITY_FAILED", { resourceRef: manifest.ref });
    }
    return output;
  };

  return Object.freeze({ writePreparedInput, recoverPreparedInput, readPreparedInput });
}

export function createPromptIntentResourceWriter(input: Readonly<{
  store: ResultResourceStorePort;
  sessionBindings: ResultResourceSessionBindingPort;
  preparedAttemptBindings: PreparedAttemptBindingPort;
  clock: ResultResourceClockPort;
  ownerScope: OwnerScope;
}>): PromptIntentResourceWriter {
  const dependencies = captureDependencies(Object.freeze({
    store: input.store,
    sessionBindings: input.sessionBindings,
    attemptBindings: Object.freeze({
      bindDispatchedAttempt: async () => fault("RESOURCE_UNAVAILABLE"),
    }),
    preparedAttemptBindings: input.preparedAttemptBindings,
    clock: input.clock,
    ownerScope: input.ownerScope,
  }));

  const writePromptIntent = async (raw: PromptIntentWriteInput): Promise<PromptIntentWriteReceipt> => {
    const data = readExact(
      raw,
      ["sessionRef", "operationRef", "attemptRef", "resourceId", "sourceHex", "canonicalUtf8Bytes", "messageIntentFingerprint", "idempotencyKey"],
    );
    if (!data) return fault("RESOURCE_INVALID");
    const intent = compilePromptIntentResourceWriteIntentV1(Object.freeze({
      resourceId: data.values.get("resourceId"),
      canonicalUtf8Bytes: data.values.get("canonicalUtf8Bytes"),
      messageIntentFingerprint: data.values.get("messageIntentFingerprint"),
      idempotencyKey: data.values.get("idempotencyKey"),
    }));
    const persist = compilePromptIntentResourcePersistRecordV1(Object.freeze({
      resourceId: data.values.get("resourceId"),
      canonicalUtf8Bytes: data.values.get("canonicalUtf8Bytes"),
      messageIntentFingerprint: data.values.get("messageIntentFingerprint"),
      sourceHex: data.values.get("sourceHex"),
      attemptRef: data.values.get("attemptRef"),
    }));
    if (intent.status !== "ok" || persist.status !== "ok") return fault("RESOURCE_INVALID");
    const sessionRef = copyRef(data.values.get("sessionRef"), "session");
    const operationRef = copyRef(data.values.get("operationRef"), "operation");
    const attemptRef = copyRef(data.values.get("attemptRef"), "attempt");
    if (
      intent.value.resourceId !== persist.value.resourceId ||
      intent.value.canonicalUtf8Bytes !== persist.value.byteLength ||
      intent.value.messageIntentFingerprint !== persist.value.messageIntentFingerprint ||
      persist.value.producedByAttemptRef.id !== attemptRef.id ||
      persist.value.producedByAttemptRef.revision !== attemptRef.revision
    ) {
      return fault("RESOURCE_INVALID");
    }
    const source = decodePreparedSourceHex(data.values.get("sourceHex"));
    if (!source || source.byteLength !== persist.value.byteLength || persist.value.contentDigest !== sha256Digest(source)) {
      return fault("RESOURCE_INVALID");
    }
    const session = await bindSession(dependencies, sessionRef, "direct-create");
    const prepared = await bindPreparedAttempt(dependencies, attemptRef, sessionRef, operationRef);
    const chunks = Object.freeze({
      [Symbol.asyncIterator]: async function* () {
        yield source;
      },
    });
    const valid = copyCreate(Object.freeze({
      resourceId: persist.value.resourceId,
      sessionRef,
      kind: persist.value.kind,
      mediaType: persist.value.mediaType,
      chunks,
      declaredBytes: persist.value.byteLength,
      maxBytes: persist.value.byteLength,
      expectedContentDigest: persist.value.contentDigest,
      lineage: persist.value.lineage,
      producedByOperationRef: operationRef,
      producedByAttemptRef: attemptRef,
      retention: persist.value.retention,
      idempotencyKey: intent.value.idempotencyKey,
    }));
    const commandFingerprint = computeResultResourceCommandFingerprint(Object.freeze({
      ownerScopeDigest: dependencies.ownerScopeDigest,
      commandKind: "create",
      resourceId: valid.resourceId,
      sessionRef: valid.sessionRef,
      kind: valid.kind,
      mediaType: valid.mediaType,
      declaredBytes: valid.declaredBytes,
      maxBytes: valid.maxBytes,
      expectedContentDigest: valid.expectedContentDigest,
      lineage: Object.freeze([]),
      producedByAttemptRef: prepared.attemptRef,
      attemptFenceDigest: prepared.fenceDigest,
      retention: valid.retention,
      idempotencyKey: valid.idempotencyKey,
      sessionFenceDigest: session.resourceFenceDigest,
    }));
    const inspection = await inspectWrite(dependencies, valid.idempotencyKey, commandFingerprint);
    if (inspection.kind === "published") {
      let replayClock: AcceptedClockReading;
      try { replayClock = validateClockReading(dependencies.clock.sampleClock()); } catch { return fault("CLOCK_UNSAFE"); }
      const snapshot = await projectPublishedSnapshot(dependencies, inspection.manifest, replayClock, {
        sessionRef,
        resourceRef: Object.freeze({ kind: "result-resource", id: valid.resourceId, revision: 1 }),
      });
      return Object.freeze({
        resourceRef: snapshot.ref,
        sessionRef,
        operationRef,
        attemptRef: prepared.attemptRef,
        role: "product_function_prompt_intent" as const,
        mediaType: "application/vnd.prologue.model-input-intent-v1+json" as const,
        canonicalUtf8Bytes: persist.value.byteLength,
        messageIntentFingerprint: persist.value.messageIntentFingerprint,
        contentDigest: persist.value.contentDigest,
      });
    }
    const snapshot = await consumeAndPublish({
      dependencies,
      valid,
      resourceId: valid.resourceId,
      session,
      attempt: prepared,
      lineage: Object.freeze([]),
      expectedHeadRevision: 0,
      targetRef: Object.freeze({ kind: "result-resource", id: valid.resourceId, revision: 1 }),
      commandFingerprint,
      inspection,
    });
    return Object.freeze({
      resourceRef: snapshot.ref,
      sessionRef,
      operationRef,
      attemptRef: prepared.attemptRef,
      role: "product_function_prompt_intent" as const,
      mediaType: "application/vnd.prologue.model-input-intent-v1+json" as const,
      canonicalUtf8Bytes: persist.value.byteLength,
      messageIntentFingerprint: persist.value.messageIntentFingerprint,
      contentDigest: persist.value.contentDigest,
    });
  };

  const loadPromptIntent = async (raw: PromptIntentRecoverInput): Promise<Readonly<{
    sessionRef: ExactRef<"session">;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    manifest: ResultResourcePublishedManifestV1;
  }>> => {
    const data = readExact(
      raw,
      ["sessionRef", "operationRef", "attemptRef", "resourceRef", "expectedContentDigest"],
    );
    if (!data) return fault("RESOURCE_INVALID");
    const sessionRef = copyRef(data.values.get("sessionRef"), "session");
    const operationRef = copyRef(data.values.get("operationRef"), "operation");
    const attemptRef = copyRef(data.values.get("attemptRef"), "attempt");
    const resourceRef = copyRef(data.values.get("resourceRef"), "result-resource");
    const expectedContentDigest = copyDigest(data.values.get("expectedContentDigest"));
    let published: ResultResourcePublishedManifestV1 | null;
    try {
      published = await dependencies.store.getPublished(resourceRef);
    } catch (error) {
      if (error instanceof ResultResourceError) throw error;
      return fault("RESOURCE_NOT_FOUND", { resourceRef });
    }
    if (!published) return fault("RESOURCE_NOT_FOUND", { resourceRef });
    let manifest: ResultResourcePublishedManifestV1;
    try {
      manifest = validateResultResourcePublishedManifest(published);
    } catch {
      return fault("RESOURCE_NOT_FOUND", { resourceRef });
    }
    if (
      !refsEqual(manifest.ref, resourceRef) ||
      !refsEqual(manifest.sessionRef, sessionRef) ||
      !manifest.producedByAttemptRef ||
      !refsEqual(manifest.producedByAttemptRef, attemptRef) ||
      manifest.kind !== "json" ||
      manifest.mediaType !== "application/vnd.prologue.model-input-intent-v1+json"
    ) {
      return fault("RESOURCE_NOT_FOUND", { resourceRef });
    }
    if (manifest.contentDigest !== expectedContentDigest) {
      return fault("IDEMPOTENCY_CONFLICT");
    }
    return Object.freeze({ sessionRef, operationRef, attemptRef, manifest });
  };

  const recoverPromptIntent = async (raw: PromptIntentRecoverInput): Promise<PromptIntentRecoverReceipt> => {
    const loaded = await loadPromptIntent(raw);
    return Object.freeze({
      resourceRef: loaded.manifest.ref,
      sessionRef: loaded.sessionRef,
      operationRef: loaded.operationRef,
      attemptRef: loaded.attemptRef,
      role: "product_function_prompt_intent" as const,
      mediaType: "application/vnd.prologue.model-input-intent-v1+json" as const,
      canonicalUtf8Bytes: loaded.manifest.byteLength,
      contentDigest: loaded.manifest.contentDigest,
    });
  };

  const readPromptIntent = async (raw: PromptIntentRecoverInput): Promise<Uint8Array> => {
    const loaded = await loadPromptIntent(raw);
    const manifest = loaded.manifest;
    if (manifest.byteLength < 1) return fault("RESOURCE_INTEGRITY_FAILED", { resourceRef: manifest.ref });
    let iterator: AsyncIterableIterator<Readonly<{
      chunkIndex: number;
      absoluteOffset: number;
      bytes: Uint8Array;
      chunkDigest: Sha256Digest;
      chunkIndexRootDigest: Sha256Digest;
    }>>;
    try {
      iterator = dependencies.store.openVerifiedRead(Object.freeze({
        manifest,
        offset: 0,
        length: manifest.byteLength,
      }));
    } catch {
      return fault("RESOURCE_UNAVAILABLE", { resourceRef: manifest.ref });
    }
    const parts: Uint8Array[] = [];
    let expectedOffset = 0;
    let delivered = 0;
    try {
      for (;;) {
        const step = readIteratorStep(await iterator.next());
        if (!step) return fault("RESOURCE_INTEGRITY_FAILED", { resourceRef: manifest.ref });
        if (step.done) break;
        const receipt = readExact(step.value, ["chunkIndex", "absoluteOffset", "bytes", "chunkDigest", "chunkIndexRootDigest"]);
        const bytes = receipt?.values.get("bytes");
        const chunkIndex = receipt?.values.get("chunkIndex");
        const absoluteOffset = receipt?.values.get("absoluteOffset");
        const chunkDigest = receipt?.values.get("chunkDigest");
        if (
          !receipt ||
          !(bytes instanceof Uint8Array) ||
          bytes.byteLength < 1 ||
          bytes.byteLength > RESULT_RESOURCE_CHUNK_BYTES ||
          !integer(chunkIndex, 0, Number.MAX_SAFE_INTEGER) ||
          absoluteOffset !== expectedOffset ||
          receipt.values.get("chunkIndexRootDigest") !== manifest.chunkIndexRootDigest ||
          chunkDigest !== digestBytes("prologue.resource.chunk.v1", chunkIndex, bytes)
        ) {
          return fault("RESOURCE_INTEGRITY_FAILED", { resourceRef: manifest.ref });
        }
        const copy = new Uint8Array(bytes);
        parts.push(copy);
        expectedOffset += copy.byteLength;
        delivered += copy.byteLength;
        if (delivered > manifest.byteLength) {
          return fault("RESOURCE_INTEGRITY_FAILED", { resourceRef: manifest.ref });
        }
      }
    } catch (error) {
      await safeIteratorReturn(iterator);
      if (error instanceof ResultResourceError) throw error;
      return fault("RESOURCE_INTEGRITY_FAILED", { resourceRef: manifest.ref });
    }
    await safeIteratorReturn(iterator);
    if (delivered !== manifest.byteLength) {
      return fault("RESOURCE_INTEGRITY_FAILED", { resourceRef: manifest.ref });
    }
    const output = new Uint8Array(delivered);
    let offset = 0;
    for (const part of parts) {
      output.set(part, offset);
      offset += part.byteLength;
    }
    if (sha256Digest(output) !== manifest.contentDigest) {
      return fault("RESOURCE_INTEGRITY_FAILED", { resourceRef: manifest.ref });
    }
    return output;
  };

  return Object.freeze({ writePromptIntent, recoverPromptIntent, readPromptIntent });
}
