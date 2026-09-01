import type { ExactRef } from "../../../kernel/identity.js";
import { validateClockReading } from "../../../kernel/clock.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import type { ResultResourceClockPort } from "../ports/result-resource-prerequisites.js";
import {
  acceptResultResourceCleanup,
  acceptResultResourceKeyDestruction,
  computeExplicitReasonBindingDigest,
  computeExpiredReasonBindingDigest,
  computeOrphanReasonBindingDigest,
  computeResultResourceGcCandidateKey,
  computeResultResourceOrphanPurgeFingerprint,
  computeResultResourceGcScopeDigest,
  computeResultResourcePurgeFingerprint,
  computeResultResourceSetRetentionFingerprint,
  encodeExactResourceRef,
  proposeResultResourceRetentionMutation,
  type ResultResourceKeyDestructionProof,
} from "../domain/result-resource-retention.js";
import {
  validateResultResourceRetentionControl,
  type ResultResourceRetention,
  type ResultResourceRetentionControlV1,
  type Sha256Digest,
} from "../domain/result-resource.js";
import type {
  ResultResourceDestroyedProof,
  ResultResourceDestructionInspection,
  ResultResourceGcCandidate,
  ResultResourceGcCursor,
  ResultResourceGcLeasePort,
  ResultResourceGcLeaseToken,
  ResultResourceGcReceipt,
  ResultResourceGcScope,
  ResultResourceOrphanDestroyedProof,
  ResultResourceOrphanStageRef,
  ResultResourcePurgeEffectsPort,
  ResultResourceRetentionStorePort,
  ResultResourceSessionPurgeImpact,
  ResultResourceSessionPurgePort,
  StoredResourcePurgeReceiptV1,
  StoredRetentionMutationReceiptV1,
} from "../ports/result-resource-retention.js";
import {
  brandResultResourceGcCursor,
  resultResourceGcLeaseTokenBrand,
} from "../ports/result-resource-retention.js";

export interface ResultResourceRetentionMutationReceipt {
  readonly ref: ExactRef<"result-resource">;
  readonly previousRetentionRevision: number;
  readonly retentionRevision: number;
  readonly retention: ResultResourceRetention;
  readonly applied: boolean;
  readonly updatedAtMs: number;
  readonly replayed: boolean;
}

export interface ResultResourcePurgeReceipt {
  readonly ref: ExactRef<"result-resource">;
  readonly previousRetentionRevision: number;
  readonly retentionRevision: number;
  readonly keyDestroyed: true;
  readonly cleanup: "pending" | "complete";
  readonly purgedAtMs: number;
  readonly replayed: boolean;
}

export type { ResultResourceGcReceipt, ResultResourceSessionPurgeImpact, ResultResourceSessionPurgePort };

export interface ResultResourceRetentionApplication {
  setRetention(input: Readonly<{
    ref: ExactRef<"result-resource">;
    expectedRetentionRevision: number;
    retention: ResultResourceRetention;
    idempotencyKey: string;
    signal?: AbortSignal;
  }>): Promise<ResultResourceRetentionMutationReceipt>;
  purge(input: Readonly<{
    ref: ExactRef<"result-resource">;
    expectedRetentionRevision: number;
    idempotencyKey: string;
    signal?: AbortSignal;
  }>): Promise<ResultResourcePurgeReceipt>;
  runGc(input: Readonly<{
    scope: ResultResourceGcScope;
    limit: number;
    cursor?: string;
    signal?: AbortSignal;
  }>): Promise<ResultResourceGcReceipt>;
}

type ErrorCode =
  | "RESOURCE_INVALID"
  | "RESOURCE_NOT_FOUND"
  | "RESOURCE_EXPIRED"
  | "RESOURCE_RETENTION_INVALID"
  | "RESOURCE_RETENTION_CANCELLED"
  | "RESOURCE_PURGE_CANCELLED"
  | "RESOURCE_GC_CANCELLED"
  | "RESOURCE_IN_USE"
  | "REVISION_CONFLICT"
  | "IDEMPOTENCY_CONFLICT"
  | "RESOURCE_PURGE_UNAVAILABLE"
  | "PURGE_UNCERTAIN"
  | "GC_LEASE_LOST"
  | "CURSOR_INVALID"
  | "RECONCILIATION_REQUIRED"
  | "CLOCK_UNSAFE";

type ErrorRetry = "never" | "same_input" | "new_operation" | "after_reconcile";
type ErrorRecovery = "fix_input" | "refresh_ref" | "reconcile" | "repair_storage";

class ResultResourceRetentionError extends Error {
  declare readonly code: ErrorCode;
  declare readonly retry: ErrorRetry;
  declare readonly recovery: ErrorRecovery;
  declare readonly currentRevision?: number;
  declare readonly resourceRef?: ExactRef<"result-resource">;

  constructor(code: ErrorCode, context?: Readonly<{ currentRevision?: number; resourceRef?: ExactRef<"result-resource"> }>) {
    super(code);
    const retry: ErrorRetry = code === "REVISION_CONFLICT"
      ? "new_operation"
      : code === "RECONCILIATION_REQUIRED" || code === "PURGE_UNCERTAIN"
        ? "after_reconcile"
        : code === "RESOURCE_RETENTION_CANCELLED" || code === "RESOURCE_PURGE_CANCELLED" || code === "RESOURCE_GC_CANCELLED" || code === "RESOURCE_PURGE_UNAVAILABLE" || code === "GC_LEASE_LOST" || code === "RESOURCE_IN_USE" || code === "CLOCK_UNSAFE"
          ? "same_input"
          : "never";
    const recovery: ErrorRecovery = code === "REVISION_CONFLICT"
      ? "refresh_ref"
      : code === "RECONCILIATION_REQUIRED" || code === "PURGE_UNCERTAIN"
        ? "reconcile"
        : code === "RESOURCE_PURGE_UNAVAILABLE" || code === "CLOCK_UNSAFE"
          ? "repair_storage"
          : "fix_input";
    const descriptors: PropertyDescriptorMap = {
      name: { configurable: false, enumerable: false, value: "SessionOperationError", writable: false },
      stack: { configurable: false, enumerable: false, value: undefined, writable: false },
      code: { configurable: false, enumerable: true, value: code, writable: false },
      retry: { configurable: false, enumerable: true, value: retry, writable: false },
      recovery: { configurable: false, enumerable: true, value: recovery, writable: false },
    };
    if (code === "REVISION_CONFLICT" && context?.currentRevision !== undefined) {
      descriptors.currentRevision = { configurable: false, enumerable: true, value: context.currentRevision, writable: false };
    }
    if (context?.resourceRef) {
      descriptors.resourceRef = { configurable: false, enumerable: true, value: copyRef(context.resourceRef, "result-resource"), writable: false };
    }
    Object.defineProperties(this, descriptors);
    Object.freeze(this);
  }
}

type ExactData = Readonly<{ values: ReadonlyMap<string, unknown> }>;
const ENCODER = new TextEncoder();
const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const MAX_REVISION = 2_147_483_647;
const MAX_EXPIRES_AT_MS = 8_640_000_000_000_000;
const GC_LEASE_TTL_MS = 30000;
const GC_RENEW_THRESHOLD_MS = 10000;
const GC_LIMIT_MAX = 100;
const CURSOR_MAX_BYTES = 2048;
const DUMMY_DIGEST = "sha256:0000000000000000000000000000000000000000000000000000000000000000" as Sha256Digest;

function fault(code: ErrorCode, context?: ConstructorParameters<typeof ResultResourceRetentionError>[1]): never {
  throw new ResultResourceRetentionError(code, context);
}

function integer(input: unknown, minimum: number, maximum: number): input is number {
  return typeof input === "number" && Number.isInteger(input) && !Object.is(input, -0) && input >= minimum && input <= maximum;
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

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") return fault("RESOURCE_INVALID");
  return Object.freeze({ ...decoded.value });
}

function copySafeText(input: unknown): string {
  if (typeof input !== "string" || ENCODER.encode(input).byteLength < 1 || ENCODER.encode(input).byteLength > 256 || !ID.test(input)) return fault("RESOURCE_INVALID");
  return input;
}

function copyDigest(input: unknown): Sha256Digest {
  if (typeof input !== "string" || !DIGEST.test(input)) return fault("RESOURCE_INVALID");
  return input as Sha256Digest;
}

function copyRetention(input: unknown): ResultResourceRetention {
  try {
    const dummy = Object.freeze({
      schemaVersion: 1 as const,
      ref: Object.freeze({ kind: "result-resource" as const, id: "x", revision: 1 }),
      sessionRef: Object.freeze({ kind: "session" as const, id: "x", revision: 1 }),
      manifestDigest: DUMMY_DIGEST,
      retentionRevision: 1,
      retention: input,
      updatedAtMs: 0,
      state: "available" as const,
    });
    const valid = validateResultResourceRetentionControl(dummy).retention;
    if (valid.kind === "until" && !integer(valid.expiresAtMs, 0, MAX_EXPIRES_AT_MS)) return fault("RESOURCE_INVALID");
    return valid.kind === "until" ? Object.freeze({ kind: "until", expiresAtMs: valid.expiresAtMs }) : Object.freeze({ kind: valid.kind });
  } catch {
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

function throwIfAborted(signal: CapturedSignal | undefined, code: "RESOURCE_RETENTION_CANCELLED" | "RESOURCE_PURGE_CANCELLED" | "RESOURCE_GC_CANCELLED"): void {
  if (!signal) return;
  const aborted = signal.readAborted();
  if (aborted === undefined) return fault("RESOURCE_INVALID");
  if (aborted) return fault(code);
}

function captureMethod<T extends object, K extends keyof T>(owner: T, key: K): T[K] {
  try {
    let current: object | null = owner;
    for (let depth = 0; depth < 16 && current && current !== Object.prototype; depth += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(current, key);
      if (descriptor) {
        if (!("value" in descriptor) || typeof descriptor.value !== "function") return fault("RECONCILIATION_REQUIRED");
        return descriptor.value as T[K];
      }
      current = Object.getPrototypeOf(current);
    }
  } catch {
    return fault("RECONCILIATION_REQUIRED");
  }
  return fault("RECONCILIATION_REQUIRED");
}

type CapturedStore = ResultResourceRetentionStorePort;
type CapturedEffects = ResultResourcePurgeEffectsPort;
type CapturedLease = ResultResourceGcLeasePort;

type CapturedDependencies = Readonly<{
  clock: ResultResourceClockPort;
  store: CapturedStore;
  effects: CapturedEffects;
  gcLease: CapturedLease;
}>;

function captureDependencies(input: Readonly<{
  clock: ResultResourceClockPort;
  store: ResultResourceRetentionStorePort;
  effects: ResultResourcePurgeEffectsPort;
  gcLease: ResultResourceGcLeasePort;
}>): CapturedDependencies {
  const data = readExact(input, ["clock", "store", "effects", "gcLease"]);
  if (!data) return fault("RESOURCE_INVALID");
  const clock = data.values.get("clock") as ResultResourceClockPort;
  const store = data.values.get("store") as ResultResourceRetentionStorePort;
  const effects = data.values.get("effects") as ResultResourcePurgeEffectsPort;
  const gcLease = data.values.get("gcLease") as ResultResourceGcLeasePort;
  if (!clock || !store || !effects || !gcLease) return fault("RESOURCE_INVALID");
  return Object.freeze({
    clock: Object.freeze({ sampleClock: captureMethod(clock, "sampleClock").bind(clock) }),
    store: Object.freeze({
      inspectCommand: captureMethod(store, "inspectCommand").bind(store),
      getControl: captureMethod(store, "getControl").bind(store),
      commitRetention: captureMethod(store, "commitRetention").bind(store),
      preparePublishedPurge: captureMethod(store, "preparePublishedPurge").bind(store),
      prepareOrphanPurge: captureMethod(store, "prepareOrphanPurge").bind(store),
      recordDestruction: captureMethod(store, "recordDestruction").bind(store),
      recordDestructionUnknown: captureMethod(store, "recordDestructionUnknown").bind(store),
      recordOrphanDestruction: captureMethod(store, "recordOrphanDestruction").bind(store),
      recordOrphanDestructionUnknown: captureMethod(store, "recordOrphanDestructionUnknown").bind(store),
      recordCleanup: captureMethod(store, "recordCleanup").bind(store),
      listGcCandidates: captureMethod(store, "listGcCandidates").bind(store),
    }),
    effects: Object.freeze({
      destroyContentAuthority: captureMethod(effects, "destroyContentAuthority").bind(effects),
      inspectContentDestruction: captureMethod(effects, "inspectContentDestruction").bind(effects),
      destroyOrphanAuthority: captureMethod(effects, "destroyOrphanAuthority").bind(effects),
      inspectOrphanDestruction: captureMethod(effects, "inspectOrphanDestruction").bind(effects),
      cleanupCiphertext: captureMethod(effects, "cleanupCiphertext").bind(effects),
    }),
    gcLease: Object.freeze({
      acquire: captureMethod(gcLease, "acquire").bind(gcLease),
      renew: captureMethod(gcLease, "renew").bind(gcLease),
      assertCurrent: captureMethod(gcLease, "assertCurrent").bind(gcLease),
      release: captureMethod(gcLease, "release").bind(gcLease),
    }),
  });
}

function copyRetentionValue(input: ResultResourceRetention): ResultResourceRetention {
  return input.kind === "until" ? Object.freeze({ kind: "until", expiresAtMs: input.expiresAtMs }) : Object.freeze({ kind: input.kind });
}

function copyStoredRetentionReceipt(input: StoredRetentionMutationReceiptV1): StoredRetentionMutationReceiptV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: copyRef(input.ref, "result-resource"),
    previousRetentionRevision: input.previousRetentionRevision,
    retentionRevision: input.retentionRevision,
    retention: copyRetentionValue(input.retention),
    applied: input.applied === true,
    updatedAtMs: input.updatedAtMs,
  });
}

function copyStoredPurgeReceipt(input: StoredResourcePurgeReceiptV1): StoredResourcePurgeReceiptV1 {
  if (input.keyDestroyed !== true) return fault("RECONCILIATION_REQUIRED");
  if (input.cleanup !== "pending" && input.cleanup !== "complete") return fault("RECONCILIATION_REQUIRED");
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: copyRef(input.ref, "result-resource"),
    previousRetentionRevision: input.previousRetentionRevision,
    retentionRevision: input.retentionRevision,
    keyDestroyed: true as const,
    cleanup: input.cleanup,
    purgedAtMs: input.purgedAtMs,
  });
}

function projectRetentionReceipt(receipt: StoredRetentionMutationReceiptV1, replayed: boolean): ResultResourceRetentionMutationReceipt {
  return Object.freeze({
    ref: receipt.ref,
    previousRetentionRevision: receipt.previousRetentionRevision,
    retentionRevision: receipt.retentionRevision,
    retention: copyRetentionValue(receipt.retention),
    applied: receipt.applied,
    updatedAtMs: receipt.updatedAtMs,
    replayed,
  });
}

function projectPurgeReceipt(receipt: StoredResourcePurgeReceiptV1, replayed: boolean): ResultResourcePurgeReceipt {
  return Object.freeze({
    ref: receipt.ref,
    previousRetentionRevision: receipt.previousRetentionRevision,
    retentionRevision: receipt.retentionRevision,
    keyDestroyed: true as const,
    cleanup: receipt.cleanup,
    purgedAtMs: receipt.purgedAtMs,
    replayed,
  });
}

function readErrorCode(error: unknown): string | undefined {
  try {
    if (typeof error !== "object" || error === null) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    return descriptor && "value" in descriptor && typeof descriptor.value === "string" ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function readErrorRevision(error: unknown): number | undefined {
  try {
    if (typeof error !== "object" || error === null) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(error, "currentRevision");
    return descriptor && "value" in descriptor && integer(descriptor.value, 0, MAX_REVISION) ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function mapPortError(error: unknown, fallback: ErrorCode = "RECONCILIATION_REQUIRED"): never {
  if (error instanceof ResultResourceRetentionError) throw error;
  if (error instanceof TypeError && (error.message === "RESOURCE_INVALID" || error.message === "RECONCILIATION_REQUIRED")) {
    return fault(error.message);
  }
  const code = readErrorCode(error);
  if (code === "REVISION_CONFLICT") return fault("REVISION_CONFLICT", { currentRevision: readErrorRevision(error) ?? 0 });
  if (code === "RESOURCE_IN_USE") return fault("RESOURCE_IN_USE");
  if (code === "IDEMPOTENCY_CONFLICT") return fault("IDEMPOTENCY_CONFLICT");
  if (code === "RESOURCE_NOT_FOUND") return fault("RESOURCE_NOT_FOUND");
  if (code === "RESOURCE_PURGE_UNAVAILABLE") return fault("RESOURCE_PURGE_UNAVAILABLE");
  if (code === "PURGE_UNCERTAIN") return fault("PURGE_UNCERTAIN");
  if (code === "GC_LEASE_LOST" || code === "LEASE_LOST" || code === "LEASE_HELD") return fault("GC_LEASE_LOST");
  if (code === "CURSOR_INVALID") return fault("CURSOR_INVALID");
  if (code === "CLOCK_UNSAFE" || code === "HOST_RESPONSE_INVALID") return fault("CLOCK_UNSAFE");
  if (code === "RECONCILIATION_REQUIRED") return fault("RECONCILIATION_REQUIRED");
  if (code === "RESOURCE_INVALID") return fault("RESOURCE_INVALID");
  return fault(fallback);
}

function sampleAcceptedClock(dependencies: CapturedDependencies): ReturnType<typeof validateClockReading> {
  try {
    return validateClockReading(dependencies.clock.sampleClock());
  } catch (error) {
    return mapPortError(error, "CLOCK_UNSAFE");
  }
}

function validateLeaseToken(input: unknown): ResultResourceGcLeaseToken {
  if (typeof input !== "object" || input === null) return fault("GC_LEASE_LOST");
  try {
    const token = input as ResultResourceGcLeaseToken;
    if (token[resultResourceGcLeaseTokenBrand] !== true) return fault("GC_LEASE_LOST");
    if (!DIGEST.test(token.scopeDigest) || !integer(token.expiresAtMonotonicMs, 0, Number.MAX_SAFE_INTEGER)) return fault("GC_LEASE_LOST");
    return token;
  } catch {
    return fault("GC_LEASE_LOST");
  }
}

async function inspectRetentionCommand(
  dependencies: CapturedDependencies,
  operation: "set-retention" | "purge",
  idempotencyKey: string,
  commandFingerprint: Sha256Digest,
) {
  try {
    return await dependencies.store.inspectCommand(Object.freeze({ operation, idempotencyKey, commandFingerprint }));
  } catch (error) {
    return mapPortError(error);
  }
}

async function readControl(dependencies: CapturedDependencies, ref: ExactRef<"result-resource">): Promise<ResultResourceRetentionControlV1> {
  let raw: ResultResourceRetentionControlV1 | null;
  try {
    raw = await dependencies.store.getControl(ref);
  } catch (error) {
    return mapPortError(error);
  }
  if (raw === null) return fault("RESOURCE_NOT_FOUND", { resourceRef: ref });
  let control: ResultResourceRetentionControlV1;
  try {
    control = validateResultResourceRetentionControl(raw);
  } catch {
    return fault("RECONCILIATION_REQUIRED");
  }
  if (control.ref.id !== ref.id || control.ref.revision !== ref.revision) return fault("RECONCILIATION_REQUIRED");
  if (control.state === "purged") return fault("RESOURCE_NOT_FOUND", { resourceRef: ref });
  return control;
}

async function readAnyControl(
  dependencies: CapturedDependencies,
  ref: ExactRef<"result-resource">,
): Promise<ResultResourceRetentionControlV1 | null> {
  let raw: ResultResourceRetentionControlV1 | null;
  try {
    raw = await dependencies.store.getControl(ref);
  } catch (error) {
    return mapPortError(error);
  }
  if (raw === null) return null;
  try {
    const control = validateResultResourceRetentionControl(raw);
    if (control.ref.id !== ref.id || control.ref.revision !== ref.revision) return fault("RECONCILIATION_REQUIRED");
    return control;
  } catch {
    return fault("RECONCILIATION_REQUIRED");
  }
}

function copyDestroyedProof(raw: unknown, expected: Readonly<{
  ref: ExactRef<"result-resource">;
  manifestDigest: Sha256Digest;
  purgeGuardDigest: Sha256Digest;
}>): ResultResourceDestroyedProof {
  const data = readExact(raw, ["kind", "ref", "manifestDigest", "purgeGuardDigest", "keyDestroyed", "destructionReceiptDigest", "cleanup"]);
  if (!data || data.values.get("kind") !== "destroyed" || data.values.get("keyDestroyed") !== true) return fault("RECONCILIATION_REQUIRED");
  const cleanup = data.values.get("cleanup");
  if (cleanup !== "pending" && cleanup !== "complete") return fault("RECONCILIATION_REQUIRED");
  const ref = copyRef(data.values.get("ref"), "result-resource");
  const manifestDigest = copyDigest(data.values.get("manifestDigest"));
  const purgeGuardDigest = copyDigest(data.values.get("purgeGuardDigest"));
  const destructionReceiptDigest = copyDigest(data.values.get("destructionReceiptDigest"));
  if (ref.id !== expected.ref.id || ref.revision !== expected.ref.revision || manifestDigest !== expected.manifestDigest || purgeGuardDigest !== expected.purgeGuardDigest) {
    return fault("RECONCILIATION_REQUIRED");
  }
  return Object.freeze({
    kind: "destroyed" as const,
    ref,
    manifestDigest,
    purgeGuardDigest,
    keyDestroyed: true as const,
    destructionReceiptDigest,
    cleanup,
  });
}

function copyOrphanDestroyedProof(raw: unknown, expected: Readonly<{
  stageRef: ResultResourceOrphanStageRef;
  purgeGuardDigest: Sha256Digest;
}>): ResultResourceOrphanDestroyedProof {
  const data = readExact(raw, ["kind", "stageRef", "purgeGuardDigest", "keyDestroyed", "destructionReceiptDigest", "cleanup"]);
  if (!data || data.values.get("kind") !== "destroyed" || data.values.get("keyDestroyed") !== true) return fault("RECONCILIATION_REQUIRED");
  const cleanup = data.values.get("cleanup");
  if (cleanup !== "pending" && cleanup !== "complete") return fault("RECONCILIATION_REQUIRED");
  const stageRef = data.values.get("stageRef");
  const purgeGuardDigest = copyDigest(data.values.get("purgeGuardDigest"));
  if (typeof stageRef !== "string" || stageRef !== expected.stageRef || purgeGuardDigest !== expected.purgeGuardDigest) return fault("RECONCILIATION_REQUIRED");
  return Object.freeze({
    kind: "destroyed" as const,
    stageRef: expected.stageRef,
    purgeGuardDigest,
    keyDestroyed: true as const,
    destructionReceiptDigest: copyDigest(data.values.get("destructionReceiptDigest")),
    cleanup,
  });
}

function narrowKeyProof(proof: ResultResourceDestroyedProof): ResultResourceKeyDestructionProof {
  return Object.freeze({
    ref: proof.ref,
    manifestDigest: proof.manifestDigest,
    purgeGuardDigest: proof.purgeGuardDigest,
    keyDestroyed: true as const,
    destructionReceiptDigest: proof.destructionReceiptDigest,
  });
}

async function finalizePublishedCleanup(
  dependencies: CapturedDependencies,
  input: Readonly<{
    ref: ExactRef<"result-resource">;
    purgeGuardDigest: Sha256Digest;
    destructionReceiptDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
    initialCleanup: "pending" | "complete";
    signal?: CapturedSignal;
  }>,
): Promise<"pending" | "complete"> {
  if (input.initialCleanup === "complete") return "complete";
  if (input.signal) {
    const aborted = input.signal.readAborted();
    if (aborted === undefined) return fault("RESOURCE_INVALID");
    if (aborted) return "pending";
  }
  let cleanup: "pending" | "complete" = "pending";
  let cleanupReceiptDigest: Sha256Digest | undefined;
  try {
    const raw = await dependencies.effects.cleanupCiphertext(Object.freeze({
      target: Object.freeze({ kind: "published" as const, ref: input.ref }),
      purgeGuardDigest: input.purgeGuardDigest,
      destructionReceiptDigest: input.destructionReceiptDigest,
      commandFingerprint: input.commandFingerprint,
    }));
    const data = readExact(raw, ["cleanup", "cleanupReceiptDigest"]);
    if (data && (data.values.get("cleanup") === "pending" || data.values.get("cleanup") === "complete")) {
      cleanup = data.values.get("cleanup") as "pending" | "complete";
      if (DIGEST.test(String(data.values.get("cleanupReceiptDigest")))) cleanupReceiptDigest = data.values.get("cleanupReceiptDigest") as Sha256Digest;
    }
  } catch {
    return "pending";
  }
  if (cleanup === "complete" && cleanupReceiptDigest) {
    try {
      await dependencies.store.recordCleanup(Object.freeze({
        target: Object.freeze({ kind: "published" as const, ref: input.ref }),
        commandFingerprint: input.commandFingerprint,
        cleanupReceiptDigest,
      }));
      return "complete";
    } catch {
      return "pending";
    }
  }
  return "pending";
}

async function destroyPublishedAuthority(
  dependencies: CapturedDependencies,
  input: Readonly<{
    ref: ExactRef<"result-resource">;
    control: ResultResourceRetentionControlV1;
    manifestDigest: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
    idempotencyKey: string;
    purgedAtMs: number;
    signal?: CapturedSignal;
  }>,
): Promise<ResultResourcePurgeReceipt> {
  const control = input.control.state === "purging" ? input.control : fault("RECONCILIATION_REQUIRED");
  if (control.keyDestruction === "unknown") {
    let inspection: Awaited<ReturnType<ResultResourcePurgeEffectsPort["inspectContentDestruction"]>>;
    try {
      inspection = await dependencies.effects.inspectContentDestruction(Object.freeze({
        ref: input.ref,
        manifestDigest: input.manifestDigest,
        purgeGuardDigest: input.purgeGuardDigest,
        commandFingerprint: input.commandFingerprint,
      }));
    } catch (error) {
      return mapPortError(error, "PURGE_UNCERTAIN");
    }
    const kind = typeof inspection === "object" && inspection !== null ? (inspection as { kind?: unknown }).kind : undefined;
    if (kind === "unknown") return fault("PURGE_UNCERTAIN");
    if (kind === "destroyed") {
      const proof = copyDestroyedProof(inspection, input);
      return recordPublishedDestruction(dependencies, {
        ref: input.ref,
        control,
        proof,
        commandFingerprint: input.commandFingerprint,
        purgedAtMs: input.purgedAtMs,
        ...(input.signal ? { signal: input.signal } : {}),
      });
    }
    if (kind !== "active") return fault("RECONCILIATION_REQUIRED");
  }
  throwIfAborted(input.signal, "RESOURCE_PURGE_CANCELLED");
  let rawProof: unknown;
  try {
    rawProof = await dependencies.effects.destroyContentAuthority(Object.freeze({
      ref: input.ref,
      manifestDigest: input.manifestDigest,
      purgeGuardDigest: input.purgeGuardDigest,
      commandFingerprint: input.commandFingerprint,
      idempotencyKey: input.idempotencyKey,
    }));
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "RESOURCE_PURGE_UNAVAILABLE") return fault("RESOURCE_PURGE_UNAVAILABLE");
    try {
      await dependencies.store.recordDestructionUnknown(Object.freeze({
        ref: input.ref,
        commandFingerprint: input.commandFingerprint,
        purgeGuardDigest: input.purgeGuardDigest,
      }));
    } catch (recordError) {
      return mapPortError(recordError, "PURGE_UNCERTAIN");
    }
    return fault("PURGE_UNCERTAIN");
  }
  const proof = copyDestroyedProof(rawProof, input);
  return recordPublishedDestruction(dependencies, {
    ref: input.ref,
    control,
    proof,
    commandFingerprint: input.commandFingerprint,
    purgedAtMs: input.purgedAtMs,
    ...(input.signal ? { signal: input.signal } : {}),
  });
}

async function recordPublishedDestruction(
  dependencies: CapturedDependencies,
  input: Readonly<{
    ref: ExactRef<"result-resource">;
    control: Extract<ResultResourceRetentionControlV1, { state: "purging" }>;
    proof: ResultResourceDestroyedProof;
    commandFingerprint: Sha256Digest;
    purgedAtMs: number;
    signal?: CapturedSignal;
  }>,
): Promise<ResultResourcePurgeReceipt> {
  try {
    acceptResultResourceKeyDestruction(Object.freeze({
      current: input.control,
      proof: narrowKeyProof(input.proof),
      acceptedAtMs: input.purgedAtMs,
    }));
  } catch {
    return fault("RECONCILIATION_REQUIRED");
  }
  let recorded: Readonly<{ receipt: StoredResourcePurgeReceiptV1; replayed: boolean }>;
  try {
    recorded = await dependencies.store.recordDestruction(Object.freeze({
      commandFingerprint: input.commandFingerprint,
      proof: narrowKeyProof(input.proof),
      purgedAtMs: input.purgedAtMs,
    }));
  } catch (error) {
    return mapPortError(error);
  }
  const receipt = copyStoredPurgeReceipt(recorded.receipt);
  const cleanup = await finalizePublishedCleanup(dependencies, {
    ref: input.ref,
    purgeGuardDigest: input.proof.purgeGuardDigest,
    destructionReceiptDigest: input.proof.destructionReceiptDigest,
    commandFingerprint: input.commandFingerprint,
    initialCleanup: receipt.cleanup,
    ...(input.signal ? { signal: input.signal } : {}),
  });
  return projectPurgeReceipt(Object.freeze({ ...receipt, cleanup }), recorded.replayed);
}

type ValidSetRetention = Readonly<{
  ref: ExactRef<"result-resource">;
  expectedRetentionRevision: number;
  retention: ResultResourceRetention;
  idempotencyKey: string;
  signal?: CapturedSignal;
}>;

function copySetRetention(input: unknown): ValidSetRetention {
  const data = readExact(input, ["ref", "expectedRetentionRevision", "retention", "idempotencyKey"], ["signal"]);
  if (!data) return fault("RESOURCE_INVALID");
  const expectedRetentionRevision = data.values.get("expectedRetentionRevision");
  if (!integer(expectedRetentionRevision, 1, MAX_REVISION)) return fault("RESOURCE_INVALID");
  const signal = data.values.has("signal") ? captureSignal(data.values.get("signal")) : undefined;
  return Object.freeze({
    ref: copyRef(data.values.get("ref"), "result-resource"),
    expectedRetentionRevision,
    retention: copyRetention(data.values.get("retention")),
    idempotencyKey: copySafeText(data.values.get("idempotencyKey")),
    ...(signal ? { signal } : {}),
  });
}

type ValidPurge = Readonly<{
  ref: ExactRef<"result-resource">;
  expectedRetentionRevision: number;
  idempotencyKey: string;
  signal?: CapturedSignal;
}>;

function copyPurge(input: unknown): ValidPurge {
  const data = readExact(input, ["ref", "expectedRetentionRevision", "idempotencyKey"], ["signal"]);
  if (!data) return fault("RESOURCE_INVALID");
  const expectedRetentionRevision = data.values.get("expectedRetentionRevision");
  if (!integer(expectedRetentionRevision, 1, MAX_REVISION)) return fault("RESOURCE_INVALID");
  const signal = data.values.has("signal") ? captureSignal(data.values.get("signal")) : undefined;
  return Object.freeze({
    ref: copyRef(data.values.get("ref"), "result-resource"),
    expectedRetentionRevision,
    idempotencyKey: copySafeText(data.values.get("idempotencyKey")),
    ...(signal ? { signal } : {}),
  });
}

type ValidGc = Readonly<{
  scope: ResultResourceGcScope;
  limit: number;
  cursor?: ResultResourceGcCursor;
  signal?: CapturedSignal;
}>;

function copyGcScope(input: unknown): ResultResourceGcScope {
  const owner = readExact(input, ["kind"]);
  if (owner && owner.values.get("kind") === "owner") return Object.freeze({ kind: "owner" as const });
  const session = readExact(input, ["kind", "sessionRef"]);
  if (session && session.values.get("kind") === "session") {
    return Object.freeze({ kind: "session" as const, sessionRef: copyRef(session.values.get("sessionRef"), "session") });
  }
  return fault("RESOURCE_INVALID");
}

function copyGc(input: unknown): ValidGc {
  const data = readExact(input, ["scope", "limit"], ["cursor", "signal"]);
  if (!data) return fault("RESOURCE_INVALID");
  const limit = data.values.get("limit");
  if (!integer(limit, 1, GC_LIMIT_MAX)) return fault("RESOURCE_INVALID");
  let cursor: ResultResourceGcCursor | undefined;
  if (data.values.has("cursor")) {
    const raw = data.values.get("cursor");
    if (typeof raw !== "string") return fault("CURSOR_INVALID");
    const bytes = ENCODER.encode(raw);
    if (bytes.byteLength < 1 || bytes.byteLength > CURSOR_MAX_BYTES) return fault("CURSOR_INVALID");
    cursor = brandResultResourceGcCursor(raw);
  }
  const signal = data.values.has("signal") ? captureSignal(data.values.get("signal")) : undefined;
  return Object.freeze({
    scope: copyGcScope(data.values.get("scope")),
    limit,
    ...(cursor ? { cursor } : {}),
    ...(signal ? { signal } : {}),
  });
}

async function setRetention(dependencies: CapturedDependencies, raw: unknown): Promise<ResultResourceRetentionMutationReceipt> {
  const valid = copySetRetention(raw);
  throwIfAborted(valid.signal, "RESOURCE_RETENTION_CANCELLED");
  let commandFingerprint: Sha256Digest;
  try {
    commandFingerprint = computeResultResourceSetRetentionFingerprint({
      ref: valid.ref,
      expectedRetentionRevision: valid.expectedRetentionRevision,
      retention: valid.retention,
    });
  } catch {
    return fault("RESOURCE_INVALID");
  }
  const inspection = await inspectRetentionCommand(dependencies, "set-retention", valid.idempotencyKey, commandFingerprint);
  if (inspection.kind === "conflict") return fault("IDEMPOTENCY_CONFLICT");
  if (inspection.kind === "retention-receipt") {
    if (inspection.commandFingerprint !== commandFingerprint) return fault("IDEMPOTENCY_CONFLICT");
    return projectRetentionReceipt(copyStoredRetentionReceipt(inspection.receipt), true);
  }
  if (inspection.kind !== "absent") return fault("IDEMPOTENCY_CONFLICT");
  const control = await readControl(dependencies, valid.ref);
  if (control.state !== "available") return fault("RESOURCE_NOT_FOUND", { resourceRef: valid.ref });
  if (control.retentionRevision !== valid.expectedRetentionRevision) {
    return fault("REVISION_CONFLICT", { currentRevision: control.retentionRevision, resourceRef: valid.ref });
  }
  const clock = sampleAcceptedClock(dependencies);
  if (control.retention.kind === "until" && control.retention.expiresAtMs <= clock.wallTimeMs) return fault("RESOURCE_EXPIRED", { resourceRef: valid.ref });
  if (valid.retention.kind === "until" && valid.retention.expiresAtMs <= clock.wallTimeMs) return fault("RESOURCE_RETENTION_INVALID");
  throwIfAborted(valid.signal, "RESOURCE_RETENTION_CANCELLED");
  let proposal: ReturnType<typeof proposeResultResourceRetentionMutation>;
  try {
    proposal = proposeResultResourceRetentionMutation(Object.freeze({
      current: control,
      expectedRetentionRevision: valid.expectedRetentionRevision,
      target: valid.retention,
      sampledAtMs: clock.wallTimeMs,
      commandFingerprint,
    }));
  } catch (error) {
    return mapPortError(error, "RESOURCE_INVALID");
  }
  const receipt = Object.freeze({
    schemaVersion: 1 as const,
    ref: valid.ref,
    previousRetentionRevision: control.retentionRevision,
    retentionRevision: proposal.next.retentionRevision,
    retention: copyRetentionValue(proposal.next.retention),
    applied: proposal.applied,
    updatedAtMs: proposal.next.updatedAtMs,
  });
  let committed: Readonly<{ receipt: StoredRetentionMutationReceiptV1; replayed: boolean }>;
  try {
    committed = await dependencies.store.commitRetention(Object.freeze({
      idempotencyKey: valid.idempotencyKey,
      commandFingerprint,
      expectedRetentionRevision: valid.expectedRetentionRevision,
      proposal: proposal.next,
      receipt,
    }));
  } catch (error) {
    const after = await inspectRetentionCommand(dependencies, "set-retention", valid.idempotencyKey, commandFingerprint).catch(() => Object.freeze({ kind: "absent" as const }));
    if (after.kind === "retention-receipt") return projectRetentionReceipt(copyStoredRetentionReceipt(after.receipt), true);
    return mapPortError(error);
  }
  return projectRetentionReceipt(copyStoredRetentionReceipt(committed.receipt), committed.replayed);
}

async function purge(dependencies: CapturedDependencies, raw: unknown): Promise<ResultResourcePurgeReceipt> {
  const valid = copyPurge(raw);
  throwIfAborted(valid.signal, "RESOURCE_PURGE_CANCELLED");
  const reasonBindingDigest = computeExplicitReasonBindingDigest();
  let commandFingerprint: Sha256Digest;
  try {
    commandFingerprint = computeResultResourcePurgeFingerprint({
      ref: valid.ref,
      expectedRetentionRevision: valid.expectedRetentionRevision,
      reason: "explicit",
      reasonBindingDigest,
    });
  } catch {
    return fault("RESOURCE_INVALID");
  }
  const inspection = await inspectRetentionCommand(dependencies, "purge", valid.idempotencyKey, commandFingerprint);
  if (inspection.kind === "conflict") return fault("IDEMPOTENCY_CONFLICT");
  if (inspection.kind === "purge-receipt") {
    if (inspection.commandFingerprint !== commandFingerprint) return fault("IDEMPOTENCY_CONFLICT");
    return projectPurgeReceipt(copyStoredPurgeReceipt(inspection.receipt), true);
  }
  if (inspection.kind === "retention-receipt") return fault("IDEMPOTENCY_CONFLICT");
  if (inspection.kind === "purge-prepared") {
    const prepared = validateResultResourceRetentionControl(inspection.control);
    if (prepared.state !== "purging") return fault("RECONCILIATION_REQUIRED");
    const clock = sampleAcceptedClock(dependencies);
    throwIfAborted(valid.signal, "RESOURCE_PURGE_CANCELLED");
    return destroyPublishedAuthority(dependencies, {
      ref: valid.ref,
      control: prepared,
      manifestDigest: prepared.manifestDigest,
      purgeGuardDigest: prepared.purgeGuardDigest,
      commandFingerprint,
      idempotencyKey: valid.idempotencyKey,
      purgedAtMs: clock.wallTimeMs,
      ...(valid.signal ? { signal: valid.signal } : {}),
    });
  }
  const control = await readControl(dependencies, valid.ref);
  if (control.state !== "available") return fault("RESOURCE_NOT_FOUND", { resourceRef: valid.ref });
  if (control.retentionRevision !== valid.expectedRetentionRevision) {
    return fault("REVISION_CONFLICT", { currentRevision: control.retentionRevision, resourceRef: valid.ref });
  }
  const clock = sampleAcceptedClock(dependencies);
  throwIfAborted(valid.signal, "RESOURCE_PURGE_CANCELLED");
  let prepared: Awaited<ReturnType<ResultResourceRetentionStorePort["preparePublishedPurge"]>>;
  try {
    prepared = await dependencies.store.preparePublishedPurge(Object.freeze({
      ref: valid.ref,
      expectedRetentionRevision: valid.expectedRetentionRevision,
      idempotencyKey: valid.idempotencyKey,
      commandFingerprint,
      trigger: Object.freeze({ kind: "explicit" as const }),
      preparedAtMs: clock.wallTimeMs,
    }));
  } catch (error) {
    const definite = readErrorCode(error);
    if (definite === "RESOURCE_IN_USE" || definite === "REVISION_CONFLICT" || definite === "RESOURCE_NOT_FOUND" || definite === "IDEMPOTENCY_CONFLICT") {
      return mapPortError(error);
    }
    const after = await inspectRetentionCommand(dependencies, "purge", valid.idempotencyKey, commandFingerprint).catch(() => Object.freeze({ kind: "absent" as const }));
    if (after.kind === "purge-receipt") return projectPurgeReceipt(copyStoredPurgeReceipt(after.receipt), true);
    if (after.kind === "purge-prepared") {
      const preparedControl = validateResultResourceRetentionControl(after.control);
      if (preparedControl.state !== "purging") return fault("RECONCILIATION_REQUIRED");
      return destroyPublishedAuthority(dependencies, {
        ref: valid.ref,
        control: preparedControl,
        manifestDigest: preparedControl.manifestDigest,
        purgeGuardDigest: preparedControl.purgeGuardDigest,
        commandFingerprint,
        idempotencyKey: valid.idempotencyKey,
        purgedAtMs: clock.wallTimeMs,
        ...(valid.signal ? { signal: valid.signal } : {}),
      });
    }
    return mapPortError(error);
  }
  const preparedControl = validateResultResourceRetentionControl(prepared.control);
  if (preparedControl.state !== "purging") return fault("RECONCILIATION_REQUIRED");
  throwIfAborted(valid.signal, "RESOURCE_PURGE_CANCELLED");
  return destroyPublishedAuthority(dependencies, {
    ref: valid.ref,
    control: preparedControl,
    manifestDigest: prepared.manifestDigest,
    purgeGuardDigest: prepared.purgeGuardDigest,
    commandFingerprint,
    idempotencyKey: valid.idempotencyKey,
    purgedAtMs: clock.wallTimeMs,
    ...(valid.signal ? { signal: valid.signal } : {}),
  });
}

async function ensureLease(
  dependencies: CapturedDependencies,
  token: ResultResourceGcLeaseToken,
  monotonicMs: number,
): Promise<ResultResourceGcLeaseToken> {
  const remaining = token.expiresAtMonotonicMs - monotonicMs;
  try {
    if (remaining <= GC_RENEW_THRESHOLD_MS) {
      return validateLeaseToken(await dependencies.gcLease.renew(Object.freeze({ token, ttlMs: GC_LEASE_TTL_MS })));
    }
    await dependencies.gcLease.assertCurrent(token);
    return token;
  } catch (error) {
    return mapPortError(error, "GC_LEASE_LOST");
  }
}

async function cleanupPublishedCandidate(
  dependencies: CapturedDependencies,
  input: Readonly<{
    ref: ExactRef<"result-resource">;
    purgeGuardDigest: Sha256Digest;
    destructionReceiptDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
  }>,
): Promise<"complete" | "pending"> {
  let cleanupReceiptDigest: Sha256Digest | undefined;
  let cleanup: "pending" | "complete" = "pending";
  try {
    const raw = await dependencies.effects.cleanupCiphertext(Object.freeze({
      target: Object.freeze({ kind: "published" as const, ref: input.ref }),
      purgeGuardDigest: input.purgeGuardDigest,
      destructionReceiptDigest: input.destructionReceiptDigest,
      commandFingerprint: input.commandFingerprint,
    }));
    const data = readExact(raw, ["cleanup", "cleanupReceiptDigest"]);
    if (data && (data.values.get("cleanup") === "complete" || data.values.get("cleanup") === "pending")) {
      cleanup = data.values.get("cleanup") as "pending" | "complete";
      if (DIGEST.test(String(data.values.get("cleanupReceiptDigest")))) cleanupReceiptDigest = data.values.get("cleanupReceiptDigest") as Sha256Digest;
    }
  } catch {
    return "pending";
  }
  if (cleanup === "complete" && cleanupReceiptDigest) {
    try {
      await dependencies.store.recordCleanup(Object.freeze({
        target: Object.freeze({ kind: "published" as const, ref: input.ref }),
        commandFingerprint: input.commandFingerprint,
        cleanupReceiptDigest,
      }));
      return "complete";
    } catch {
      return "pending";
    }
  }
  return "pending";
}

async function gcExpiredPublished(
  dependencies: CapturedDependencies,
  input: Readonly<{
    candidate: Extract<ResultResourceGcCandidate, { kind: "expired-published" }>;
    commandFingerprint: Sha256Digest;
    idempotencyKey: string;
    preparedAtMs: number;
    scanAtMs: number;
    token: ResultResourceGcLeaseToken;
  }>,
): Promise<"purged" | "in-use" | "changed"> {
  const reasonBindingDigest = computeExpiredReasonBindingDigest({
    retentionRevision: input.candidate.retentionRevision,
    expiresAtMs: input.candidate.expiresAtMs,
    scanAtMs: input.scanAtMs,
  });
  let prepared: Awaited<ReturnType<ResultResourceRetentionStorePort["preparePublishedPurge"]>>;
  try {
    prepared = await dependencies.store.preparePublishedPurge(Object.freeze({
      ref: input.candidate.ref,
      expectedRetentionRevision: input.candidate.retentionRevision,
      idempotencyKey: input.idempotencyKey,
      commandFingerprint: input.commandFingerprint,
      trigger: Object.freeze({
        kind: "expired-gc" as const,
        reasonBindingDigest,
        gcLease: input.token,
      }),
      preparedAtMs: input.preparedAtMs,
    }));
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "RESOURCE_IN_USE") return "in-use";
    if (code === "REVISION_CONFLICT" || code === "RESOURCE_NOT_FOUND") return "changed";
    return mapPortError(error);
  }
  const preparedControl = validateResultResourceRetentionControl(prepared.control);
  if (preparedControl.state !== "purging") return "changed";
  await destroyPublishedAuthority(dependencies, {
    ref: input.candidate.ref,
    control: preparedControl,
    manifestDigest: prepared.manifestDigest,
    purgeGuardDigest: prepared.purgeGuardDigest,
    commandFingerprint: input.commandFingerprint,
    idempotencyKey: input.idempotencyKey,
    purgedAtMs: input.preparedAtMs,
  });
  return "purged";
}

async function gcOrphan(
  dependencies: CapturedDependencies,
  input: Readonly<{
    candidate: Extract<ResultResourceGcCandidate, { kind: "releasable-orphan" }>;
    commandFingerprint: Sha256Digest;
    preparedAtMs: number;
    token: ResultResourceGcLeaseToken;
  }>,
): Promise<"purged" | "changed"> {
  let prepared: Awaited<ReturnType<ResultResourceRetentionStorePort["prepareOrphanPurge"]>>;
  try {
    prepared = await dependencies.store.prepareOrphanPurge(Object.freeze({
      stageRef: input.candidate.stageRef,
      eligibilityDigest: input.candidate.eligibilityDigest,
      commandFingerprint: input.commandFingerprint,
      preparedAtMs: input.preparedAtMs,
      gcLease: input.token,
    }));
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT" || code === "RESOURCE_NOT_FOUND") return "changed";
    return mapPortError(error);
  }
  if (prepared.replayed) {
    let inspection: Awaited<ReturnType<ResultResourcePurgeEffectsPort["inspectOrphanDestruction"]>>;
    try {
      inspection = await dependencies.effects.inspectOrphanDestruction(Object.freeze({
        stageRef: prepared.stageRef,
        authorityDigest: prepared.authorityDigest,
        purgeGuardDigest: prepared.purgeGuardDigest,
        commandFingerprint: input.commandFingerprint,
      }));
    } catch (error) {
      return mapPortError(error, "PURGE_UNCERTAIN");
    }
    const kind = typeof inspection === "object" && inspection !== null ? (inspection as { kind?: unknown }).kind : undefined;
    if (kind === "unknown") return fault("PURGE_UNCERTAIN");
    if (kind === "destroyed") {
      const proof = copyOrphanDestroyedProof(inspection, { stageRef: prepared.stageRef, purgeGuardDigest: prepared.purgeGuardDigest });
      try {
        await dependencies.store.recordOrphanDestruction(Object.freeze({
          stageRef: prepared.stageRef,
          commandFingerprint: input.commandFingerprint,
          purgeGuardDigest: prepared.purgeGuardDigest,
          destructionReceiptDigest: proof.destructionReceiptDigest,
          keyDestroyed: true as const,
          purgedAtMs: input.preparedAtMs,
        }));
      } catch (error) {
        return mapPortError(error);
      }
      return "purged";
    }
    if (kind !== "active") return fault("RECONCILIATION_REQUIRED");
  }
  let rawProof: unknown;
  try {
    rawProof = await dependencies.effects.destroyOrphanAuthority(Object.freeze({
      stageRef: prepared.stageRef,
      authorityDigest: prepared.authorityDigest,
      purgeGuardDigest: prepared.purgeGuardDigest,
      commandFingerprint: input.commandFingerprint,
    }));
  } catch {
    try {
      await dependencies.store.recordOrphanDestructionUnknown(Object.freeze({
        stageRef: prepared.stageRef,
        commandFingerprint: input.commandFingerprint,
        purgeGuardDigest: prepared.purgeGuardDigest,
      }));
    } catch (recordError) {
      return mapPortError(recordError, "PURGE_UNCERTAIN");
    }
    return fault("PURGE_UNCERTAIN");
  }
  const proof = copyOrphanDestroyedProof(rawProof, { stageRef: prepared.stageRef, purgeGuardDigest: prepared.purgeGuardDigest });
  try {
    await dependencies.store.recordOrphanDestruction(Object.freeze({
      stageRef: prepared.stageRef,
      commandFingerprint: input.commandFingerprint,
      purgeGuardDigest: prepared.purgeGuardDigest,
      destructionReceiptDigest: proof.destructionReceiptDigest,
      keyDestroyed: true as const,
      purgedAtMs: input.preparedAtMs,
    }));
  } catch (error) {
    return mapPortError(error);
  }
  if (proof.cleanup !== "complete") {
    try {
      const cleaned = await dependencies.effects.cleanupCiphertext(Object.freeze({
        target: Object.freeze({ kind: "orphan" as const, stageRef: prepared.stageRef }),
        purgeGuardDigest: prepared.purgeGuardDigest,
        destructionReceiptDigest: proof.destructionReceiptDigest,
        commandFingerprint: input.commandFingerprint,
      }));
      const data = readExact(cleaned, ["cleanup", "cleanupReceiptDigest"]);
      if (data && data.values.get("cleanup") === "complete" && DIGEST.test(String(data.values.get("cleanupReceiptDigest")))) {
        await dependencies.store.recordCleanup(Object.freeze({
          target: Object.freeze({ kind: "orphan" as const, stageRef: prepared.stageRef }),
          commandFingerprint: input.commandFingerprint,
          cleanupReceiptDigest: data.values.get("cleanupReceiptDigest") as Sha256Digest,
        }));
      }
    } catch {
      /* cleanup pending is success for orphan GC */
    }
  }
  return "purged";
}

async function processGcCandidate(
  dependencies: CapturedDependencies,
  input: Readonly<{
    candidate: ResultResourceGcCandidate;
    scopeDigest: Sha256Digest;
    scanAtMs: number;
    token: ResultResourceGcLeaseToken;
    signal?: CapturedSignal;
  }>,
): Promise<Readonly<{ purged: boolean; skippedInUse: boolean; skippedChanged: boolean; cleanupCompleted: boolean; cleanupPending: boolean; orphan: boolean }>> {
  const identity = input.candidate.kind === "releasable-orphan"
    ? input.candidate.stageRef
    : encodeExactResourceRef(input.candidate.ref);
  const idempotencyKey = computeResultResourceGcCandidateKey({
    scopeDigest: input.scopeDigest,
    candidateKind: input.candidate.kind,
    candidateIdentity: identity,
    eligibilityDigest: input.candidate.eligibilityDigest,
  });
  if (input.candidate.kind === "cleanup-pending") {
    const control = await readAnyControl(dependencies, input.candidate.ref);
    if (!control || control.state !== "purged" || control.cleanup !== "pending") {
      return Object.freeze({
        purged: false,
        skippedInUse: false,
        skippedChanged: true,
        cleanupCompleted: false,
        cleanupPending: false,
        orphan: false,
      });
    }
    let inspection: ResultResourceDestructionInspection;
    try {
      inspection = await dependencies.effects.inspectContentDestruction(Object.freeze({
        ref: input.candidate.ref,
        manifestDigest: input.candidate.manifestDigest,
        purgeGuardDigest: control.purgeGuardDigest,
        commandFingerprint: control.purgeCommandFingerprint,
      }));
    } catch (error) {
      return mapPortError(error);
    }
    if (inspection.kind !== "destroyed" || inspection.keyDestroyed !== true) {
      return Object.freeze({
        purged: false,
        skippedInUse: false,
        skippedChanged: false,
        cleanupCompleted: false,
        cleanupPending: true,
        orphan: false,
      });
    }
    const cleanup = await cleanupPublishedCandidate(dependencies, {
      ref: input.candidate.ref,
      purgeGuardDigest: control.purgeGuardDigest,
      destructionReceiptDigest: inspection.destructionReceiptDigest,
      commandFingerprint: control.purgeCommandFingerprint,
    });
    return Object.freeze({
      purged: false,
      skippedInUse: false,
      skippedChanged: false,
      cleanupCompleted: cleanup === "complete",
      cleanupPending: cleanup === "pending",
      orphan: false,
    });
  }
  if (input.candidate.kind === "expired-published") {
    const commandFingerprint = computeResultResourcePurgeFingerprint({
      ref: input.candidate.ref,
      expectedRetentionRevision: input.candidate.retentionRevision,
      reason: "expired-gc",
      reasonBindingDigest: computeExpiredReasonBindingDigest({
        retentionRevision: input.candidate.retentionRevision,
        expiresAtMs: input.candidate.expiresAtMs,
        scanAtMs: input.scanAtMs,
      }),
    });
    const outcome = await gcExpiredPublished(dependencies, {
      candidate: input.candidate,
      commandFingerprint,
      idempotencyKey,
      preparedAtMs: input.scanAtMs,
      scanAtMs: input.scanAtMs,
      token: input.token,
    });
    return Object.freeze({
      purged: outcome === "purged",
      skippedInUse: outcome === "in-use",
      skippedChanged: outcome === "changed",
      cleanupCompleted: false,
      cleanupPending: false,
      orphan: false,
    });
  }
  const reasonBindingDigest = computeOrphanReasonBindingDigest({
    stageCommandFingerprint: input.candidate.stageCommandFingerprint,
    producerFenceDigest: input.candidate.producerFenceDigest,
    eligibilityDigest: input.candidate.eligibilityDigest,
  });
  const commandFingerprint = computeResultResourceOrphanPurgeFingerprint({
    stageRef: input.candidate.stageRef,
    reasonBindingDigest,
  });
  const outcome = await gcOrphan(dependencies, {
    candidate: input.candidate,
    commandFingerprint,
    preparedAtMs: input.scanAtMs,
    token: input.token,
  });
  return Object.freeze({
    purged: false,
    skippedInUse: false,
    skippedChanged: outcome === "changed",
    cleanupCompleted: false,
    cleanupPending: false,
    orphan: outcome === "purged",
  });
}

async function runGc(dependencies: CapturedDependencies, raw: unknown): Promise<ResultResourceGcReceipt> {
  const valid = copyGc(raw);
  throwIfAborted(valid.signal, "RESOURCE_GC_CANCELLED");
  const clock = sampleAcceptedClock(dependencies);
  const scopeDigest = computeResultResourceGcScopeDigest(valid.scope);
  let token: ResultResourceGcLeaseToken;
  try {
    token = validateLeaseToken(await dependencies.gcLease.acquire(Object.freeze({ scopeDigest, ttlMs: GC_LEASE_TTL_MS })));
  } catch (error) {
    return mapPortError(error, "GC_LEASE_LOST");
  }
  const counts = {
    inspected: 0,
    purged: 0,
    skippedInUse: 0,
    skippedChanged: 0,
    cleanupCompleted: 0,
    cleanupPending: 0,
    unpublishedOrphansPurged: 0,
  };
  let nextCursor: string | undefined;
  let mutated = false;
  try {
    let page: Awaited<ReturnType<ResultResourceRetentionStorePort["listGcCandidates"]>>;
    try {
      page = await dependencies.store.listGcCandidates(Object.freeze({
        scope: valid.scope,
        scanAtMs: clock.wallTimeMs,
        limit: valid.limit,
        ...(valid.cursor ? { cursor: valid.cursor } : {}),
        gcLease: token,
      }));
    } catch (error) {
      return mapPortError(error);
    }
    nextCursor = typeof page.nextCursor === "string" ? page.nextCursor : undefined;
    const candidates = Array.isArray(page.candidates) ? page.candidates : fault("RECONCILIATION_REQUIRED");
    for (let index = 0; index < candidates.length; index += 1) {
      throwIfAborted(valid.signal, "RESOURCE_GC_CANCELLED");
      token = await ensureLease(dependencies, token, clock.monotonicMs);
      const candidate = candidates[index];
      if (!candidate || (candidate.kind !== "cleanup-pending" && candidate.kind !== "expired-published" && candidate.kind !== "releasable-orphan")) {
        counts.skippedChanged += 1;
        counts.inspected += 1;
        continue;
      }
      counts.inspected += 1;
      const outcome = await processGcCandidate(dependencies, {
        candidate,
        scopeDigest,
        scanAtMs: clock.wallTimeMs,
        token,
        ...(valid.signal ? { signal: valid.signal } : {}),
      });
      if (outcome.purged || outcome.orphan || outcome.cleanupCompleted) mutated = true;
      if (outcome.purged) counts.purged += 1;
      if (outcome.skippedInUse) counts.skippedInUse += 1;
      if (outcome.skippedChanged) counts.skippedChanged += 1;
      if (outcome.cleanupCompleted) counts.cleanupCompleted += 1;
      if (outcome.cleanupPending) counts.cleanupPending += 1;
      if (outcome.orphan) counts.unpublishedOrphansPurged += 1;
    }
  } catch (error) {
    try { await dependencies.gcLease.release(token); } catch { /* release is best effort */ }
    if (error instanceof ResultResourceRetentionError && error.code === "GC_LEASE_LOST") throw error;
    throw error;
  }
  try { await dependencies.gcLease.release(token); } catch { /* release is best effort */ }
  void mutated;
  return Object.freeze({
    inspected: counts.inspected,
    purged: counts.purged,
    skippedInUse: counts.skippedInUse,
    skippedChanged: counts.skippedChanged,
    cleanupCompleted: counts.cleanupCompleted,
    cleanupPending: counts.cleanupPending,
    unpublishedOrphansPurged: counts.unpublishedOrphansPurged,
    ...(nextCursor ? { nextCursor } : {}),
  });
}

export function createResultResourceRetentionApplication(input: Readonly<{
  clock: ResultResourceClockPort;
  store: ResultResourceRetentionStorePort;
  effects: ResultResourcePurgeEffectsPort;
  gcLease: ResultResourceGcLeasePort;
}>): ResultResourceRetentionApplication {
  const dependencies = captureDependencies(input);
  return Object.freeze({
    setRetention: (value: Parameters<ResultResourceRetentionApplication["setRetention"]>[0]) => setRetention(dependencies, value),
    purge: (value: Parameters<ResultResourceRetentionApplication["purge"]>[0]) => purge(dependencies, value),
    runGc: (value: Parameters<ResultResourceRetentionApplication["runGc"]>[0]) => runGc(dependencies, value),
  });
}
