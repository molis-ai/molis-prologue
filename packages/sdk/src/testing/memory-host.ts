import {
  parseInspectRootInputV1,
  parseReauthorizeRootInputV1,
  parseRequestRootGrantInputV1,
  parseRevokeRootInputV1,
} from "../agent/core/ports/authorized-root-input.js";
import type { AuthorizedRootPort } from "../agent/core/ports/authorized-root-port.js";
import type {
  AppIdentity,
  ExactRef,
  OwnerScope,
} from "../kernel/identity.js";
import { deriveOwnerNamespaceDigest, validateAppIdentity } from "../kernel/identity.js";
import { validateClockReading } from "../kernel/clock.js";
import { sha256Digest } from "../kernel/sha256.js";
import {
  ATOMIC_BATCH_STORE,
  type AtomicBatchCapableStore,
  type AtomicBatchCommitInput,
  type AtomicBatchCommitResult,
  type AtomicBatchInspectInput,
  type AtomicBatchInspection,
  type AtomicBatchStorePort,
} from "../kernel/store.js";
import type {
  AtomicStorePort,
  CanonicalStoreData,
  ClockPort,
  ClockReading,
  HostCapabilityManifest,
  HostCapabilityRequest,
  HostHandshakeReceipt,
  HostHandshakeRequest,
  JournalStorePort,
  LeaseStorePort,
  PrologueHost,
  SchemaMigrationHostPort,
  SecureContentHostPort,
  StoreCommit,
  StoreCommitReceipt,
  StoredEnvelope,
  StoreGet,
  StoreList,
} from "../host/contract.js";
import { createRuntimeHostError } from "../host/errors.js";
import {
  ATOMIC_COMMIT_RECOVERY_INSPECTION,
  RECOVERY_INSPECTION,
  computeSecureContentPublishRecoveryInputFingerprintV1,
  computeSecureContentStageRecoveryInputFingerprintV1,
} from "../host/recovery-inspection.js";
import type {
  AtomicCommitRecoveryInput,
  MutationRecoveryInspectionPort,
  RecoveryCapableHost,
  RecoveryInspectableAtomicStore,
  SchemaApplyRecoveryInspection,
  SecureDestroyRecoveryInspection,
  SecureContentPublishRecoveryInputV1,
  SecureContentStageRecoveryInputV1,
} from "../host/recovery-inspection.js";
import {
  getKnownCommands,
  validateHostHandshakeReceipt,
} from "../host/manifest.js";
import {
  createSecureContentBoundary,
  snapshotSecureDestroyInput,
} from "../host/secure-content.js";
import type {
  SecureContentBackend,
  SecureContentBackendResult,
} from "../host/secure-content.js";
import {
  decodePolicyReceiptInspectInput,
  decodePolicyReceiptIssueFacts,
  decodePolicyReceiptRevokeInput,
  type PolicyReceiptPort,
} from "../policy/core/index.js";
import {
  computeAtomicCommitFingerprint,
  createAtomicStoreKernel,
} from "../storage/atomic-store.js";
import {
  restoreAtomicBatchCommitInput,
  restoreAtomicBatchInspectInput,
  snapshotAtomicBatchCommitInput,
  snapshotAtomicBatchInspectInput,
} from "../kernel/atomic-commit-fingerprint.js";
import type { AtomicStoreKernelOptions } from "../storage/atomic-store.js";
import { createJournalStoreKernel } from "../storage/journal-store.js";
import type { JournalStoreKernelOptions } from "../storage/journal-store.js";
import { createLeaseStoreKernel } from "../storage/lease-store.js";
import type {
  LeaseFenceAssertion,
  LeaseStoreKernel,
} from "../storage/lease-store.js";
import { snapshotSchemaApplyInput } from "../storage/schema-migration.js";

const MEMORY_HOST_CAPABILITY_IDS = Object.freeze([
  "clock.monotonic@1",
  "secure-content-stage@1",
  "secure-content@1",
  "storage.atomic-batch@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
] as const);

export type MemoryHostCapabilityId = (typeof MEMORY_HOST_CAPABILITY_IDS)[number];

export interface CreateMemoryHostOptions {
  readonly schemaVersion: 1;
  readonly seed: `sha256:${string}`;
  readonly ownerSubjectId: string;
  readonly platform: "macos" | "windows" | "linux";
  readonly capabilities: readonly MemoryHostCapabilityId[];
  readonly secureContentMode: "disabled" | "opaque_test_vault";
  readonly clock: ClockPort;
}

export interface MemoryHost extends PrologueHost {
  readonly kind: "memory";
  readonly securityEvidence: "none";
  readonly authorizedRoot: AuthorizedRootPort;
  readonly policyReceipt: PolicyReceiptPort;
}

type Digest = `sha256:${string}`;
type LifecycleStage = "created" | "handshaking" | "ready";

type ValidatedHandshake = Readonly<{
  verifiedHostIdentity: Readonly<{
    ownerSubjectId: string;
    runtimeInstanceId: string;
    hostInstanceId: string;
    proofRef: string;
  }>;
  manifest: HostCapabilityManifest;
  clockBaseline: ClockReading;
  negotiatedDigest: Digest;
}>;

interface MemoryHostDependencies {
  readonly validateAppIdentity: (input: unknown) => Readonly<AppIdentity>;
  readonly validateHostHandshakeReceipt: (input: unknown) => ValidatedHandshake;
  readonly createAtomicStoreKernel: (
    input: Readonly<AtomicStoreKernelOptions>,
  ) => RecoveryInspectableAtomicStore & AtomicBatchCapableStore;
  readonly createJournalStoreKernel: (input: Readonly<JournalStoreKernelOptions>) => JournalStorePort;
  readonly createLeaseStoreKernel: (input: Readonly<{ clock: ClockPort }>) => LeaseStoreKernel;
  readonly createSecureContentBoundary: (input: Readonly<{
    backend: SecureContentBackend;
    clock: ClockPort;
  }>) => SecureContentHostPort;
  readonly sha256: (input: Uint8Array) => Digest;
  readonly base64url: (input: Uint8Array) => string;
}

type CapturedDependencies = Readonly<MemoryHostDependencies>;

type ParsedOptions = Readonly<{
  seed: Digest;
  ownerSubjectId: string;
  platform: "macos" | "windows" | "linux";
  capabilities: readonly MemoryHostCapabilityId[];
  secureContentMode: "disabled" | "opaque_test_vault";
  clock: ClockPort;
  now: ClockPort["now"];
}>;

type NormalizedHandshake = Readonly<{
  clientProtocol: Readonly<{
    min: Readonly<{ major: 1; minor: 0 }>;
    max: Readonly<{ major: 1; minor: number }>;
  }>;
  app: Readonly<AppIdentity>;
  requiredCapabilities: readonly Readonly<HostCapabilityRequest>[];
  optionalCapabilities: readonly Readonly<HostCapabilityRequest>[];
}>;

type SchemaState = Readonly<{
  currentVersion: number;
  integrityDigest: Digest;
}>;

type SchemaReceipt = Awaited<ReturnType<SchemaMigrationHostPort["apply"]>>;

type SchemaReplay = Readonly<{
  fingerprint: Digest;
  receipt: SchemaReceipt;
}>;

type SecureFactRecord = {
  readonly contentKind: "key_scope" | "content";
  readonly ownerDigest: Digest;
  readonly aadFact: Digest;
  ref: ExactRef<"secure-content">;
  readonly receiptDigest: Digest;
  destroyed: boolean;
  lifecycle: "unpublished" | "active";
};

type SecureReplay = Readonly<{
  fingerprint: Digest;
  value: Readonly<{
    ref: ExactRef<"secure-content">;
    digest: Digest;
  }>;
}>;

type SecureDestroyReplay = Readonly<{
  fingerprint: Digest;
  value: Awaited<ReturnType<SecureContentHostPort["destroy"]>>;
}>;

type MemorySecureKernel = Readonly<{
  backend: SecureContentBackend;
  inspectDestroy: MutationRecoveryInspectionPort["inspectSecureDestroy"];
  inspectStageRecovery: MutationRecoveryInspectionPort["inspectSecureStage"];
  inspectPublishRecovery: MutationRecoveryInspectionPort["inspectSecurePublish"];
}>;

type MemorySchemaKernel = Readonly<{
  port: SchemaMigrationHostPort;
  inspectApply: MutationRecoveryInspectionPort["inspectSchemaApply"];
}>;

const TEXT_ENCODER = new TextEncoder();
const OPTION_KEYS = Object.freeze([
  "schemaVersion",
  "seed",
  "ownerSubjectId",
  "platform",
  "capabilities",
  "secureContentMode",
  "clock",
] as const);
const DEPENDENCY_KEYS = Object.freeze([
  "validateAppIdentity",
  "validateHostHandshakeReceipt",
  "createAtomicStoreKernel",
  "createJournalStoreKernel",
  "createLeaseStoreKernel",
  "createSecureContentBoundary",
  "sha256",
  "base64url",
] as const);
const REQUEST_KEYS = Object.freeze([
  "clientProtocol",
  "app",
  "requiredCapabilities",
  "optionalCapabilities",
] as const);
const CAPABILITY_REQUEST_KEYS = Object.freeze([
  "id",
  "minMajor",
  "minMinor",
  "required",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const SAFE_IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const SAFE_REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const CAPABILITY_ID_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:@[1-9][0-9]*)?$/;
const SCHEMA_STEP_ID = "runtime-schema.compat-epoch:0-1";
const SCHEMA_LEASE_KEY = "runtime-schema";

function rejectOptions(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
}

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function isPlainObject(input: unknown): input is object {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return false;
  try {
    return Object.getPrototypeOf(input) === Object.prototype;
  } catch {
    return false;
  }
}

function readExactDataValues(input: unknown, keys: readonly string[]): readonly unknown[] | undefined {
  if (!isPlainObject(input)) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(input);
    if (
      ownKeys.length !== keys.length
      || ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))
    ) return undefined;
    const values: unknown[] = [];
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function readDenseArray(input: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Array.prototype) return undefined;
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !lengthDescriptor
      || !("value" in lengthDescriptor)
      || lengthDescriptor.enumerable !== false
      || !Number.isSafeInteger(lengthDescriptor.value)
      || (lengthDescriptor.value as number) < 0
    ) return undefined;
    const length = lengthDescriptor.value as number;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== length + 1) return undefined;
    const values: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
      values.push(descriptor.value);
    }
    if (ownKeys.some((key) => key !== "length" && (
      typeof key !== "string"
      || !Number.isInteger(Number(key))
      || String(Number(key)) !== key
      || Number(key) < 0
      || Number(key) >= length
    ))) return undefined;
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function hasUtf8Length(input: string, minimum: number, maximum: number): boolean {
  const size = TEXT_ENCODER.encode(input).byteLength;
  return size >= minimum && size <= maximum;
}

function isSafeReference(input: unknown): input is string {
  return typeof input === "string"
    && hasUtf8Length(input, 1, 256)
    && SAFE_REFERENCE_PATTERN.test(input);
}

function isSafeIdentifier(input: unknown): input is string {
  return typeof input === "string"
    && hasUtf8Length(input, 1, 256)
    && SAFE_IDENTIFIER_PATTERN.test(input);
}

function isDigest(input: unknown): input is Digest {
  return typeof input === "string" && DIGEST_PATTERN.test(input);
}

function isVersion(input: unknown): input is number {
  return typeof input === "number"
    && Number.isInteger(input)
    && !Object.is(input, -0)
    && input >= 0
    && input <= 65_535;
}

function captureDependencies(input: unknown): CapturedDependencies {
  const values = readExactDataValues(input, DEPENDENCY_KEYS);
  if (!values || values.some((value) => typeof value !== "function")) return rejectOptions();
  try {
    const bind = Function.prototype.bind;
    const dependency = (index: number): Function => values[index] as Function;
    return Object.freeze({
      validateAppIdentity: bind.call(dependency(0), input) as MemoryHostDependencies["validateAppIdentity"],
      validateHostHandshakeReceipt: bind.call(
        dependency(1),
        input,
      ) as MemoryHostDependencies["validateHostHandshakeReceipt"],
      createAtomicStoreKernel: bind.call(
        dependency(2),
        input,
      ) as MemoryHostDependencies["createAtomicStoreKernel"],
      createJournalStoreKernel: bind.call(
        dependency(3),
        input,
      ) as MemoryHostDependencies["createJournalStoreKernel"],
      createLeaseStoreKernel: bind.call(
        dependency(4),
        input,
      ) as MemoryHostDependencies["createLeaseStoreKernel"],
      createSecureContentBoundary: bind.call(
        dependency(5),
        input,
      ) as MemoryHostDependencies["createSecureContentBoundary"],
      sha256: bind.call(dependency(6), input) as MemoryHostDependencies["sha256"],
      base64url: bind.call(dependency(7), input) as MemoryHostDependencies["base64url"],
    });
  } catch {
    return rejectOptions();
  }
}

function snapshotCapabilities(input: unknown): readonly MemoryHostCapabilityId[] {
  const values = readDenseArray(input);
  if (!values || values.length < 1 || values.length > MEMORY_HOST_CAPABILITY_IDS.length) {
    return rejectOptions();
  }
  const capabilities: MemoryHostCapabilityId[] = [];
  let previous: string | undefined;
  for (const value of values) {
    if (
      typeof value !== "string"
      || !MEMORY_HOST_CAPABILITY_IDS.includes(value as MemoryHostCapabilityId)
      || (previous !== undefined && compareCodeUnits(previous, value) >= 0)
    ) return rejectOptions();
    capabilities.push(value as MemoryHostCapabilityId);
    previous = value;
  }
  if (!capabilities.includes("clock.monotonic@1")) return rejectOptions();
  return Object.freeze(capabilities);
}

function captureClock(input: unknown): Readonly<{ clock: ClockPort; now: ClockPort["now"] }> {
  if (typeof input !== "object" || input === null) return rejectOptions();
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, "now");
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || typeof descriptor.value !== "function") {
      return rejectOptions();
    }
    const now = Function.prototype.bind.call(descriptor.value, input) as ClockPort["now"];
    return Object.freeze({ clock: input as ClockPort, now });
  } catch {
    return rejectOptions();
  }
}

function snapshotOptions(input: unknown): ParsedOptions {
  const values = readExactDataValues(input, OPTION_KEYS);
  if (!values) return rejectOptions();
  const seed = values[1];
  const ownerSubjectId = values[2];
  const platform = values[3];
  const capabilities = snapshotCapabilities(values[4]);
  const secureContentMode = values[5];
  if (
    values[0] !== 1
    || !isDigest(seed)
    || !isSafeReference(ownerSubjectId)
    || (platform !== "macos" && platform !== "windows" && platform !== "linux")
    || (secureContentMode !== "disabled" && secureContentMode !== "opaque_test_vault")
    || capabilities.includes("secure-content@1") !== (secureContentMode === "opaque_test_vault")
    || (capabilities.includes("secure-content-stage@1") && secureContentMode !== "opaque_test_vault")
  ) return rejectOptions();
  const capturedClock = captureClock(values[6]);
  return Object.freeze({
    seed,
    ownerSubjectId,
    platform,
    capabilities,
    secureContentMode,
    clock: capturedClock.clock,
    now: capturedClock.now,
  });
}

function copyCapabilityRequest(input: unknown, required: boolean): Readonly<HostCapabilityRequest> {
  const values = readExactDataValues(input, CAPABILITY_REQUEST_KEYS);
  if (
    !values
    || typeof values[0] !== "string"
    || !hasUtf8Length(values[0], 1, 128)
    || !CAPABILITY_ID_PATTERN.test(values[0])
    || !isVersion(values[1])
    || !isVersion(values[2])
    || values[3] !== required
  ) return rejectOptions();
  return Object.freeze({
    id: values[0],
    minMajor: values[1],
    minMinor: values[2],
    required,
  });
}

function copyCapabilityRequests(input: unknown, required: boolean): readonly Readonly<HostCapabilityRequest>[] {
  const values = readDenseArray(input);
  if (!values) return rejectOptions();
  const copied = values.map((value) => copyCapabilityRequest(value, required));
  copied.sort((left, right) => compareCodeUnits(left.id, right.id));
  if (copied.some((row, index) => index > 0 && copied[index - 1]?.id === row.id)) return rejectOptions();
  return Object.freeze(copied);
}

function snapshotHandshake(input: unknown, dependencies: CapturedDependencies): NormalizedHandshake {
  const values = readExactDataValues(input, REQUEST_KEYS);
  if (!values) return rejectOptions();
  const protocolValues = readExactDataValues(values[0], ["min", "max"]);
  const minimum = protocolValues ? readExactDataValues(protocolValues[0], ["major", "minor"]) : undefined;
  const maximum = protocolValues ? readExactDataValues(protocolValues[1], ["major", "minor"]) : undefined;
  if (!minimum || !maximum || minimum[0] !== 1 || minimum[1] !== 0 || maximum[0] !== 1 || !isVersion(maximum[1])) {
    return rejectOptions();
  }
  let validatedApp: Readonly<AppIdentity>;
  try {
    validatedApp = dependencies.validateAppIdentity(values[1]);
  } catch {
    return rejectOptions();
  }
  const app = Object.freeze({
    appId: validatedApp.appId,
    appVersion: validatedApp.appVersion,
    dataCompatibilityVersion: validatedApp.dataCompatibilityVersion,
  });
  const requiredCapabilities = copyCapabilityRequests(values[2], true);
  const optionalCapabilities = copyCapabilityRequests(values[3], false);
  const requiredIds = new Set(requiredCapabilities.map((row) => row.id));
  if (optionalCapabilities.some((row) => requiredIds.has(row.id))) return rejectOptions();
  return Object.freeze({
    clientProtocol: Object.freeze({
      min: Object.freeze({ major: 1 as const, minor: 0 as const }),
      max: Object.freeze({ major: 1 as const, minor: maximum[1] }),
    }),
    app,
    requiredCapabilities,
    optionalCapabilities,
  });
}

function canonicalCapabilityRequest(input: Readonly<HostCapabilityRequest>): string {
  return `{"id":${JSON.stringify(input.id)},"minMajor":${input.minMajor},"minMinor":${input.minMinor},"required":${input.required ? "true" : "false"}}`;
}

function canonicalHandshake(input: NormalizedHandshake): string {
  return `{"clientProtocol":{"min":{"major":1,"minor":0},"max":{"major":1,"minor":${input.clientProtocol.max.minor}}},`
    + `"app":{"appId":${JSON.stringify(input.app.appId)},"appVersion":${JSON.stringify(input.app.appVersion)},"dataCompatibilityVersion":${input.app.dataCompatibilityVersion}},`
    + `"requiredCapabilities":[${input.requiredCapabilities.map(canonicalCapabilityRequest).join(",")}],`
    + `"optionalCapabilities":[${input.optionalCapabilities.map(canonicalCapabilityRequest).join(",")}]}`;
}

function digestText(dependencies: CapturedDependencies, domain: string, value: string): Digest {
  const digest = dependencies.sha256(TEXT_ENCODER.encode(domain + "\0" + value));
  if (!isDigest(digest)) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  return digest;
}

function digestBytes(dependencies: CapturedDependencies, domain: string, value: Uint8Array): Digest {
  const domainBytes = TEXT_ENCODER.encode(domain + "\0");
  const preimage = new Uint8Array(domainBytes.byteLength + value.byteLength);
  preimage.set(domainBytes);
  preimage.set(value, domainBytes.byteLength);
  const digest = dependencies.sha256(preimage);
  if (!isDigest(digest)) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  return digest;
}

function digestToBytes(input: Digest): Uint8Array {
  const output = new Uint8Array(32);
  const hex = input.slice(7);
  for (let index = 0; index < output.byteLength; index += 1) {
    output[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return output;
}

function createFakeSecureBackend(
  dependencies: CapturedDependencies,
  seed: Digest,
): MemorySecureKernel {
  const records = new Map<string, SecureFactRecord>();
  const replays = new Map<string, SecureReplay>();
  const destroyReplays = new Map<string, SecureDestroyReplay>();

  const error = (code: "KEY_NOT_FOUND" | "IDEMPOTENCY_CONFLICT"): SecureContentBackendResult<never> =>
    Object.freeze({ status: "error", code });
  const success = <T>(value: Readonly<T>): SecureContentBackendResult<T> =>
    Object.freeze({ status: "ok", value });
  const replayKey = (ownerDigest: Digest, operation: string, idempotencyKey: string): string =>
    ownerDigest + "\0" + operation + "\0" + idempotencyKey;
  const recordKey = (ownerDigest: Digest, refId: string): string => ownerDigest + "\0" + refId;

  function createRef(
    operation: "provision" | "write" | "stage",
    idempotencyKey: string,
    fingerprint: Digest,
  ): ExactRef<"secure-content"> {
    const idDigest = digestText(
      dependencies,
      "prologue-memory-secure-ref-v1",
      seed + "\0" + operation + "\0" + idempotencyKey + "\0" + fingerprint,
    );
    return Object.freeze({ kind: "secure-content" as const, id: "memory-test:" + idDigest.slice(7), revision: 1 });
  }

  function retain(
    contentKind: "key_scope" | "content",
    ownerDigest: Digest,
    aadFact: Digest,
    ref: ExactRef<"secure-content">,
    receiptDigest: Digest,
    lifecycle: "unpublished" | "active" = "active",
  ): void {
    records.set(recordKey(ownerDigest, ref.id), {
      contentKind,
      ownerDigest,
      aadFact,
      ref,
      receiptDigest,
      destroyed: false,
      lifecycle,
    });
  }

  function secureDestroyFingerprint(input: Readonly<{
    ownerDigest: Digest;
    refId: string;
    expectedRevision: number;
  }>): Digest {
    return digestText(
      dependencies,
      "prologue-memory-secure-destroy-v1",
      input.ownerDigest + "\0" + input.refId + "\0" + String(input.expectedRevision),
    );
  }

  const backend: SecureContentBackend = {
    provisionKeyScope(input) {
      const aadFact = digestText(
        dependencies,
        "prologue-memory-secure-aad-v1",
        input.ownerDigest + "\0" + input.aad,
      );
      const fingerprint = digestText(
        dependencies,
        "prologue-memory-secure-provision-v1",
        input.ownerDigest + "\0" + aadFact + "\0" + input.purpose,
      );
      const key = replayKey(input.ownerDigest, "provision", input.idempotencyKey);
      const retained = replays.get(key);
      if (retained) return Promise.resolve(retained.fingerprint === fingerprint ? success(retained.value) : error("IDEMPOTENCY_CONFLICT"));
      const ref = createRef("provision", input.idempotencyKey, fingerprint);
      const digest = digestText(dependencies, "prologue-memory-secure-receipt-v1", ref.id + "\0" + fingerprint);
      const value = Object.freeze({ ref, digest });
      retain("key_scope", input.ownerDigest, aadFact, ref, digest);
      replays.set(key, Object.freeze({ fingerprint, value }));
      return Promise.resolve(success(value));
    },
    write(input) {
      const aadFact = digestText(
        dependencies,
        "prologue-memory-secure-aad-v1",
        input.ownerDigest + "\0" + input.aad,
      );
      const contentFact = digestBytes(
        dependencies,
        "prologue-memory-secure-content-fact-v1",
        input.transportPlaintext,
      );
      const fingerprint = digestText(
        dependencies,
        "prologue-memory-secure-write-v1",
        input.ownerDigest + "\0" + aadFact + "\0" + contentFact,
      );
      const key = replayKey(input.ownerDigest, "write", input.idempotencyKey);
      const retained = replays.get(key);
      if (retained) return Promise.resolve(retained.fingerprint === fingerprint ? success(retained.value) : error("IDEMPOTENCY_CONFLICT"));
      const ref = createRef("write", input.idempotencyKey, fingerprint);
      const digest = digestText(dependencies, "prologue-memory-secure-receipt-v1", ref.id + "\0" + fingerprint);
      const value = Object.freeze({ ref, digest });
      retain("content", input.ownerDigest, aadFact, ref, digest);
      replays.set(key, Object.freeze({ fingerprint, value }));
      return Promise.resolve(success(value));
    },
    authorizeUse(input) {
      const retained = records.get(recordKey(input.ownerDigest, input.ref.id));
      if (
        !retained
        || retained.destroyed
        || retained.contentKind !== "content"
        || retained.lifecycle !== "active"
        || retained.ownerDigest !== input.ownerDigest
        || retained.ref.revision !== input.ref.revision
      ) return Promise.resolve(error("KEY_NOT_FOUND"));
      const tokenDigest = digestText(
        dependencies,
        "prologue-memory-secure-use-v1",
        seed + "\0" + retained.receiptDigest + "\0" + input.purpose + "\0" + input.requestDigest
          + "\0" + String(input.expiresAtMs),
      );
      return Promise.resolve(success(Object.freeze({
        useTokenRef: "memory-test:" + tokenDigest.slice(7),
        expiresAtMs: input.expiresAtMs,
      })));
    },
    destroy(input) {
      const fingerprint = secureDestroyFingerprint(Object.freeze({
        ownerDigest: input.ownerDigest,
        refId: input.ref.id,
        expectedRevision: input.expectedRevision,
      }));
      const key = replayKey(input.ownerDigest, "destroy", input.idempotencyKey);
      const retainedReplay = destroyReplays.get(key);
      if (retainedReplay) {
        if (retainedReplay.fingerprint !== fingerprint) return Promise.resolve(error("IDEMPOTENCY_CONFLICT"));
        return Promise.resolve(success(retainedReplay.value));
      }
      const retained = records.get(recordKey(input.ownerDigest, input.ref.id));
      if (
        !retained
        || retained.destroyed
        || retained.ownerDigest !== input.ownerDigest
        || retained.ref.revision !== input.expectedRevision
        || input.ref.revision !== input.expectedRevision
      ) return Promise.resolve(error("KEY_NOT_FOUND"));
      const value = Object.freeze({
        ref: Object.freeze({
          kind: "secure-content" as const,
          id: input.ref.id,
          revision: input.expectedRevision + 1,
        }),
        keyDestroyed: true,
        cleanup: "complete" as const,
        idempotencyKey: input.idempotencyKey,
      });
      retained.destroyed = true;
      retained.ref = value.ref;
      destroyReplays.set(key, Object.freeze({ fingerprint, value }));
      return Promise.resolve(success(value));
    },
    beginStage(input) {
      const aadFact = dependencies.sha256(TEXT_ENCODER.encode(input.aad));
      const contentFact = dependencies.sha256(input.transportPlaintext);
      const fingerprint = computeSecureContentStageRecoveryInputFingerprintV1(Object.freeze({
        schemaVersion: 1,
        owner: input.owner,
        aadDigest: aadFact,
        contentDigest: contentFact,
        idempotencyKey: input.idempotencyKey,
      }));
      const key = replayKey(input.ownerDigest, "secure-stage", input.idempotencyKey);
      const retained = replays.get(key);
      if (retained) return Promise.resolve(retained.fingerprint === fingerprint ? success(retained.value) : error("IDEMPOTENCY_CONFLICT"));
      const ref = createRef("stage", input.idempotencyKey, fingerprint);
      const digest = digestText(dependencies, "prologue-secure-stage-receipt-v1",
        input.ownerDigest + "\0secure-content\0" + ref.id + "\0" + String(ref.revision)
          + "\0" + contentFact + "\0" + input.idempotencyKey);
      const value = Object.freeze({ ref, digest });
      retain("content", input.ownerDigest, aadFact, ref, digest, "unpublished");
      replays.set(key, Object.freeze({ fingerprint, value }));
      return Promise.resolve(success(value));
    },
    inspectStage(input) {
      const retained = records.get(recordKey(input.ownerDigest, input.ref.id));
      if (
        !retained
        || retained.contentKind !== "content"
        || retained.ownerDigest !== input.ownerDigest
        || retained.ref.id !== input.ref.id
        || (!retained.destroyed && retained.ref.revision !== input.ref.revision)
      ) {
        return Promise.resolve(success(Object.freeze({
          schemaVersion: 1 as const,
          state: "unknown" as const,
          ref: Object.freeze({
            kind: "secure-content" as const,
            id: input.ref.id,
            revision: input.ref.revision,
          }),
        })));
      }
      const state = retained.destroyed
        ? "destroyed" as const
        : retained.lifecycle === "unpublished"
          ? "unpublished" as const
          : "active" as const;
      return Promise.resolve(success(Object.freeze({
        schemaVersion: 1 as const,
        state,
        ref: Object.freeze({
          kind: "secure-content" as const,
          id: retained.ref.id,
          revision: retained.ref.revision,
        }),
      })));
    },
    publish(input) {
      const fingerprint = computeSecureContentPublishRecoveryInputFingerprintV1(Object.freeze({
        schemaVersion: 1,
        owner: input.owner,
        ref: input.ref,
        expectedRevision: input.expectedRevision,
        idempotencyKey: input.idempotencyKey,
      }));
      const key = replayKey(input.ownerDigest, "secure-publish", input.idempotencyKey);
      const retainedReplay = replays.get(key);
      if (retainedReplay) {
        return Promise.resolve(retainedReplay.fingerprint === fingerprint ? success(retainedReplay.value) : error("IDEMPOTENCY_CONFLICT"));
      }
      const retained = records.get(recordKey(input.ownerDigest, input.ref.id));
      if (
        !retained
        || retained.destroyed
        || retained.contentKind !== "content"
        || retained.lifecycle !== "unpublished"
        || retained.ownerDigest !== input.ownerDigest
        || retained.ref.revision !== input.expectedRevision
        || input.ref.revision !== input.expectedRevision
      ) {
        return Promise.resolve(error("KEY_NOT_FOUND"));
      }
      retained.lifecycle = "active";
      const digest = digestText(dependencies, "prologue-secure-publish-receipt-v1",
        input.ownerDigest + "\0secure-content\0" + retained.ref.id + "\0"
          + String(retained.ref.revision) + "\0" + input.idempotencyKey);
      const value = Object.freeze({ ref: retained.ref, digest });
      replays.set(key, Object.freeze({ fingerprint, value }));
      return Promise.resolve(success(value));
    },
    listUnpublished(input) {
      const refs: ExactRef<"secure-content">[] = [];
      for (const record of records.values()) {
        if (
          record.ownerDigest === input.ownerDigest
          && record.contentKind === "content"
          && !record.destroyed
          && record.lifecycle === "unpublished"
        ) {
          refs.push(Object.freeze({
            kind: "secure-content" as const,
            id: record.ref.id,
            revision: record.ref.revision,
          }));
        }
      }
      refs.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
      return Promise.resolve(success(Object.freeze({
        schemaVersion: 1 as const,
        refs: Object.freeze(refs.slice(0, input.limit)),
      })));
    },
  };
  const inspectDestroy: MutationRecoveryInspectionPort["inspectSecureDestroy"] = (input) => {
    try {
      const snapshot = snapshotSecureDestroyInput(input);
      const fingerprint = secureDestroyFingerprint(Object.freeze({
        ownerDigest: snapshot.ownerDigest,
        refId: snapshot.ref.id,
        expectedRevision: snapshot.expectedRevision,
      }));
      const key = replayKey(snapshot.ownerDigest, "destroy", snapshot.idempotencyKey);
      const retainedReplay = destroyReplays.get(key);
      if (retainedReplay) {
        if (!isDigest(retainedReplay.fingerprint)) {
          return Promise.reject(createRuntimeHostError("PURGE_UNCERTAIN"));
        }
        if (retainedReplay.fingerprint !== fingerprint) {
          return Promise.resolve(Object.freeze({ kind: "conflict" as const }));
        }
        const receipt = retainedReplay.value;
        const record = records.get(recordKey(snapshot.ownerDigest, snapshot.ref.id));
        if (
          !record ||
          record.ownerDigest !== snapshot.ownerDigest ||
          !record.destroyed ||
          record.ref.kind !== "secure-content" ||
          record.ref.id !== snapshot.ref.id ||
          record.ref.revision !== snapshot.expectedRevision + 1 ||
          receipt.ref.kind !== "secure-content" ||
          receipt.ref.id !== snapshot.ref.id ||
          receipt.ref.revision !== snapshot.expectedRevision + 1 ||
          receipt.keyDestroyed !== true ||
          (receipt.cleanup !== "pending" && receipt.cleanup !== "complete") ||
          receipt.idempotencyKey !== snapshot.idempotencyKey
        ) {
          return Promise.reject(createRuntimeHostError("PURGE_UNCERTAIN"));
        }
        return Promise.resolve(Object.freeze({
          kind: "committed" as const,
          receipt: Object.freeze({
            ref: Object.freeze({
              kind: "secure-content" as const,
              id: receipt.ref.id,
              revision: receipt.ref.revision,
            }),
            keyDestroyed: true,
            cleanup: receipt.cleanup,
            idempotencyKey: receipt.idempotencyKey,
          }),
        }));
      }
      const record = records.get(recordKey(snapshot.ownerDigest, snapshot.ref.id));
      if (
        record &&
        record.ownerDigest === snapshot.ownerDigest &&
        !record.destroyed &&
        record.ref.kind === "secure-content" &&
        record.ref.id === snapshot.ref.id &&
        record.ref.revision === snapshot.expectedRevision
      ) {
        return Promise.resolve(Object.freeze({
          kind: "not_committed" as const,
          activeRevision: record.ref.revision,
        }));
      }
      return Promise.resolve(Object.freeze({ kind: "unknown" as const }));
    } catch (failure: unknown) {
      return Promise.reject(failure);
    }
  };
  const inspectStageRecovery: MutationRecoveryInspectionPort["inspectSecureStage"] = (input) => {
    try {
      const values = readExactDataValues(input, ["schemaVersion", "owner", "aadDigest", "contentDigest", "idempotencyKey", "inputFingerprint"]);
      if (!values || values[0] !== 1 || !isDigest(values[2]) || !isDigest(values[3])
        || !isSafeIdentifier(values[4]) || !isDigest(values[5])) return rejectOptions();
      const snapshot = Object.freeze({
        schemaVersion: 1 as const,
        owner: values[1] as OwnerScope,
        aadDigest: values[2],
        contentDigest: values[3],
        idempotencyKey: values[4],
        inputFingerprint: values[5],
      }) satisfies SecureContentStageRecoveryInputV1;
      const expected = computeSecureContentStageRecoveryInputFingerprintV1(snapshot);
      if (expected !== snapshot.inputFingerprint) return rejectOptions();
      const ownerDigest = deriveOwnerNamespaceDigest(snapshot.owner);
      const retained = replays.get(replayKey(ownerDigest, "secure-stage", snapshot.idempotencyKey));
      if (!retained) return Promise.resolve(Object.freeze({ kind: "absent" as const }));
      if (retained.fingerprint !== expected) return Promise.resolve(Object.freeze({ kind: "conflict" as const }));
      const record = records.get(recordKey(ownerDigest, retained.value.ref.id));
      if (!record || record.receiptDigest !== retained.value.digest) {
        return Promise.resolve(Object.freeze({ kind: "unknown" as const }));
      }
      const state = record.destroyed ? "destroyed" as const : record.lifecycle;
      return Promise.resolve(Object.freeze({ kind: "committed" as const, receipt: retained.value, state }));
    } catch (failure: unknown) {
      return Promise.reject(failure);
    }
  };
  const inspectPublishRecovery: MutationRecoveryInspectionPort["inspectSecurePublish"] = (input) => {
    try {
      const values = readExactDataValues(input, ["schemaVersion", "owner", "ref", "expectedRevision", "idempotencyKey", "inputFingerprint"]);
      const refValues = values
        ? readExactDataValues(values[2], ["kind", "id", "revision"])
        : undefined;
      if (!values || values[0] !== 1 || !refValues || refValues[0] !== "secure-content"
        || !isSafeReference(refValues[1]) || typeof refValues[2] !== "number"
        || !Number.isInteger(refValues[2]) || refValues[2] < 1 || refValues[2] > 2_147_483_647
        || values[3] !== refValues[2] || !isSafeIdentifier(values[4]) || !isDigest(values[5])) return rejectOptions();
      const snapshot = Object.freeze({
        schemaVersion: 1 as const,
        owner: values[1] as OwnerScope,
        ref: Object.freeze({
          kind: "secure-content" as const,
          id: refValues[1],
          revision: refValues[2],
        }),
        expectedRevision: values[3],
        idempotencyKey: values[4],
        inputFingerprint: values[5],
      }) satisfies SecureContentPublishRecoveryInputV1;
      const expected = computeSecureContentPublishRecoveryInputFingerprintV1(snapshot);
      if (expected !== snapshot.inputFingerprint) return rejectOptions();
      const ownerDigest = deriveOwnerNamespaceDigest(snapshot.owner);
      const retained = replays.get(replayKey(ownerDigest, "secure-publish", snapshot.idempotencyKey));
      const record = records.get(recordKey(ownerDigest, snapshot.ref.id));
      if (!retained) {
        if (!record || (!record.destroyed && record.lifecycle === "unpublished")) {
          return Promise.resolve(Object.freeze({ kind: "absent" as const }));
        }
        return Promise.resolve(Object.freeze({ kind: record.destroyed ? "unknown" as const : "conflict" as const }));
      }
      if (retained.fingerprint !== expected) return Promise.resolve(Object.freeze({ kind: "conflict" as const }));
      if (!record || record.destroyed || record.lifecycle !== "active"
        || retained.value.ref.id !== snapshot.ref.id
        || retained.value.ref.revision !== snapshot.expectedRevision) {
        return Promise.resolve(Object.freeze({ kind: "unknown" as const }));
      }
      return Promise.resolve(Object.freeze({ kind: "committed" as const, receipt: retained.value }));
    } catch (failure: unknown) {
      return Promise.reject(failure);
    }
  };
  Object.freeze(inspectDestroy);
  Object.freeze(inspectStageRecovery);
  Object.freeze(inspectPublishRecovery);
  return Object.freeze({ backend: Object.freeze(backend), inspectDestroy, inspectStageRecovery, inspectPublishRecovery });
}

function readErrorCode(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, "code");
    return descriptor && "value" in descriptor && typeof descriptor.value === "string"
      ? descriptor.value
      : undefined;
  } catch {
    return undefined;
  }
}

function createSchemaPort(
  dependencies: CapturedDependencies,
  leaseStore: LeaseStoreKernel,
): MemorySchemaKernel {
  const states = new Map<string, SchemaState>();
  const replays = new Map<string, SchemaReplay>();

  function snapshotOwner(input: unknown): Readonly<{ owner: OwnerScope; digest: Digest }> {
    const values = readExactDataValues(input, ["appId", "ownerSubjectId"]);
    if (
      !values
      || typeof values[0] !== "string"
      || !hasUtf8Length(values[0], 1, 128)
      || !/^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/.test(values[0])
      || !isSafeReference(values[1])
    ) return rejectOptions();
    const owner = Object.freeze({ appId: values[0], ownerSubjectId: values[1] });
    const canonical = `{"appId":${JSON.stringify(owner.appId)},"ownerSubjectId":${JSON.stringify(owner.ownerSubjectId)}}`;
    return Object.freeze({
      owner,
      digest: digestText(dependencies, "prologue-owner-namespace-v1", canonical),
    });
  }

  function assertFence(owner: OwnerScope, fence: bigint): void {
    try {
      leaseStore.assertCurrentFence(Object.freeze({ owner, key: SCHEMA_LEASE_KEY, fence }));
    } catch (failure: unknown) {
      if (readErrorCode(failure) === "LEASE_LOST") throw createRuntimeHostError("MIGRATION_LEASE_LOST");
      throw failure;
    }
  }

  function schemaFingerprint(input: Readonly<{
    ownerDigest: Digest;
    currentVersion: number;
    targetVersion: number;
    stepIds: readonly string[];
  }>): Digest {
    return digestText(
      dependencies,
      "prologue-memory-schema-apply-v1",
      input.ownerDigest + "\0" + String(input.currentVersion) + "\0" + String(input.targetVersion)
        + "\0" + input.stepIds.join("\0"),
    );
  }

  function currentSchemaState(ownerDigest: Digest): SchemaState {
    return states.get(ownerDigest) ?? Object.freeze({
      currentVersion: 0,
      integrityDigest: digestText(
        dependencies,
        "prologue-memory-schema-state-v1",
        ownerDigest + "\0" + "0",
      ),
    });
  }

  const port: SchemaMigrationHostPort = {
    inspect(input) {
      try {
        const values = readExactDataValues(input, ["owner", "namespace"]);
        const prepared = values ? snapshotOwner(values[0]) : rejectOptions();
        if (!values || values[1] !== prepared.digest) return Promise.reject(createRuntimeHostError("RUNTIME_OPTIONS_INVALID"));
        const state = states.get(prepared.digest) ?? Object.freeze({
          currentVersion: 0,
          integrityDigest: digestText(dependencies, "prologue-memory-schema-state-v1", prepared.digest + "\0" + "0"),
        });
        return Promise.resolve(Object.freeze({
          currentVersion: state.currentVersion,
          integrityDigest: state.integrityDigest,
        }));
      } catch (failure: unknown) {
        return Promise.reject(failure);
      }
    },
    apply(input) {
      try {
        const prepared = snapshotSchemaApplyInput(input, "mutation");
        if (prepared.form !== "mutation") return rejectOptions();
        const currentVersion = prepared.currentVersion;
        const targetVersion = prepared.targetVersion;
        const leaseFence = prepared.leaseFence;
        const idempotencyKey = prepared.idempotencyKey;
        const stepIds = prepared.stepIds;
        const fingerprint = schemaFingerprint(prepared);
        const replayKey = prepared.ownerDigest + "\0" + idempotencyKey;
        const retained = replays.get(replayKey);
        if (retained) {
          if (retained.fingerprint !== fingerprint) return Promise.reject(createRuntimeHostError("IDEMPOTENCY_CONFLICT"));
          assertFence(prepared.owner, leaseFence);
          return Promise.resolve(retained.receipt);
        }
        assertFence(prepared.owner, leaseFence);
        const state = currentSchemaState(prepared.ownerDigest);
        if (state.currentVersion > targetVersion) return Promise.reject(createRuntimeHostError("SCHEMA_NEWER_THAN_RUNTIME"));
        if (
          currentVersion !== state.currentVersion
          || targetVersion !== 1
          || currentVersion !== 0
          || stepIds.length !== 1
          || stepIds[0] !== SCHEMA_STEP_ID
        ) return Promise.reject(createRuntimeHostError("SCHEMA_PATH_UNAVAILABLE"));
        const stepDigest = digestText(
          dependencies,
          "prologue-memory-schema-step-v1",
          prepared.ownerDigest + "\0" + SCHEMA_STEP_ID + "\0" + "1",
        );
        const receipt: SchemaReceipt = Object.freeze({
          currentVersion: 1,
          targetVersion: 1,
          stepReceipts: Object.freeze([Object.freeze({
            stepId: SCHEMA_STEP_ID,
            state: "verified" as const,
            digest: stepDigest,
          })]),
        });
        states.set(prepared.ownerDigest, Object.freeze({
          currentVersion: 1,
          integrityDigest: digestText(dependencies, "prologue-memory-schema-state-v1", prepared.ownerDigest + "\0" + "1"),
        }));
        replays.set(replayKey, Object.freeze({ fingerprint, receipt }));
        return Promise.resolve(receipt);
      } catch (failure: unknown) {
        return Promise.reject(failure);
      }
    },
  };
  const inspectApply: MutationRecoveryInspectionPort["inspectSchemaApply"] = (input) => {
    try {
      const prepared = snapshotSchemaApplyInput(input, "inspection");
      if (prepared.form !== "inspection") return rejectOptions();
      const fingerprint = schemaFingerprint(prepared);
      const replayKey = prepared.ownerDigest + "\0" + prepared.idempotencyKey;
      const retained = replays.get(replayKey);
      if (!retained) {
        const state = currentSchemaState(prepared.ownerDigest);
        return Promise.resolve(Object.freeze({
          kind: "absent" as const,
          state: Object.freeze({
            currentVersion: state.currentVersion,
            integrityDigest: state.integrityDigest,
          }),
        }));
      }
      if (!isDigest(retained.fingerprint)) {
        return Promise.reject(createRuntimeHostError("STORAGE_CORRUPT"));
      }
      if (retained.fingerprint !== fingerprint) {
        return Promise.resolve(Object.freeze({ kind: "conflict" as const }));
      }
      const receipt = retained.receipt;
      if (
        receipt.currentVersion !== prepared.targetVersion ||
        receipt.targetVersion !== prepared.targetVersion ||
        !Array.isArray(receipt.stepReceipts) ||
        receipt.stepReceipts.length !== prepared.stepIds.length
      ) {
        return Promise.reject(createRuntimeHostError("STORAGE_CORRUPT"));
      }
      const copiedSteps: Array<Readonly<{
        stepId: string;
        state: "verified";
        digest: Digest;
      }>> = [];
      for (let index = 0; index < prepared.stepIds.length; index += 1) {
        const stepId = prepared.stepIds[index];
        const step = receipt.stepReceipts[index];
        const version = prepared.currentVersion + index + 1;
        const expectedDigest = stepId === undefined
          ? undefined
          : digestText(
            dependencies,
            "prologue-memory-schema-step-v1",
            prepared.ownerDigest + "\0" + stepId + "\0" + String(version),
          );
        if (
          stepId === undefined ||
          !step ||
          step.stepId !== stepId ||
          step.state !== "verified" ||
          !isDigest(step.digest) ||
          step.digest !== expectedDigest
        ) {
          return Promise.reject(createRuntimeHostError("STORAGE_CORRUPT"));
        }
        copiedSteps.push(Object.freeze({
          stepId,
          state: "verified" as const,
          digest: step.digest,
        }));
      }
      const state = states.get(prepared.ownerDigest);
      if (!state || state.currentVersion < prepared.targetVersion || !isDigest(state.integrityDigest)) {
        return Promise.reject(createRuntimeHostError("STORAGE_CORRUPT"));
      }
      if (
        state.currentVersion === prepared.targetVersion &&
        state.integrityDigest !== digestText(
          dependencies,
          "prologue-memory-schema-state-v1",
          prepared.ownerDigest + "\0" + String(prepared.targetVersion),
        )
      ) {
        return Promise.reject(createRuntimeHostError("STORAGE_CORRUPT"));
      }
      return Promise.resolve(Object.freeze({
        kind: "committed" as const,
        receipt: Object.freeze({
          currentVersion: receipt.currentVersion,
          targetVersion: receipt.targetVersion,
          stepReceipts: Object.freeze(copiedSteps),
        }),
      }));
    } catch (failure: unknown) {
      return Promise.reject(failure);
    }
  };
  Object.freeze(inspectApply);
  return Object.freeze({ port: Object.freeze(port), inspectApply });
}

function sourceBase64Url(input: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let output = "";
  for (let index = 0; index < input.byteLength; index += 3) {
    const first = input[index] ?? 0;
    const second = input[index + 1];
    const third = input[index + 2];
    output += alphabet[first >>> 2] ?? "";
    output += alphabet[((first & 3) << 4) | ((second ?? 0) >>> 4)] ?? "";
    if (second !== undefined) output += alphabet[((second & 15) << 2) | ((third ?? 0) >>> 6)] ?? "";
    if (third !== undefined) output += alphabet[third & 63] ?? "";
  }
  return output;
}

function captureAtomicRecoveryInspector(
  input: RecoveryInspectableAtomicStore,
): MutationRecoveryInspectionPort["inspectAtomicCommit"] {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(
      input,
      ATOMIC_COMMIT_RECOVERY_INSPECTION,
    );
    if (
      !descriptor ||
      !("value" in descriptor) ||
      typeof descriptor.value !== "function" ||
      descriptor.enumerable !== false ||
      descriptor.writable !== false ||
      descriptor.configurable !== false
    ) {
      return rejectOptions();
    }
    return descriptor.value as MutationRecoveryInspectionPort["inspectAtomicCommit"];
  } catch {
    return rejectOptions();
  }
}

function captureAtomicBatchStore(input: AtomicBatchCapableStore): AtomicBatchStorePort {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, ATOMIC_BATCH_STORE);
    if (
      !descriptor
      || !("value" in descriptor)
      || typeof descriptor.value !== "object"
      || descriptor.value === null
      || typeof (descriptor.value as AtomicBatchStorePort).commitBatch !== "function"
      || typeof (descriptor.value as AtomicBatchStorePort).inspectBatch !== "function"
      || descriptor.enumerable !== false
      || descriptor.writable !== false
      || descriptor.configurable !== false
    ) {
      return rejectOptions();
    }
    return descriptor.value as AtomicBatchStorePort;
  } catch {
    return rejectOptions();
  }
}

export function createMemoryHostFactory(
  dependencyInput: Readonly<MemoryHostDependencies>,
): (options: CreateMemoryHostOptions) => MemoryHost & RecoveryCapableHost {
  const dependencies = captureDependencies(dependencyInput);

  return function createHost(
    optionsInput: CreateMemoryHostOptions,
  ): MemoryHost & RecoveryCapableHost {
    const options = snapshotOptions(optionsInput);
    const capabilitySet = new Set<MemoryHostCapabilityId>(options.capabilities);
    const cursorEpoch = digestText(dependencies, "prologue-memory-atomic-cursor-v1", options.seed);
    const leaseKernel = dependencies.createLeaseStoreKernel(Object.freeze({ clock: options.clock }));
    const assertCurrentFence = Object.freeze((input: LeaseFenceAssertion): void => {
      leaseKernel.assertCurrentFence(input);
    });
    const atomicKernel = dependencies.createAtomicStoreKernel(Object.freeze({ cursorEpoch, assertCurrentFence }));
    const inspectAtomicKernel = captureAtomicRecoveryInspector(atomicKernel);
    const atomicBatchKernel = captureAtomicBatchStore(atomicKernel);
    const journalKernel = dependencies.createJournalStoreKernel(Object.freeze({ assertCurrentFence }));
    const secureState = createFakeSecureBackend(dependencies, options.seed);
    const secureKernel = dependencies.createSecureContentBoundary(Object.freeze({
      backend: secureState.backend,
      clock: Object.freeze({ now: options.now }),
    }));
    const schemaState = createSchemaPort(dependencies, leaseKernel);
    const schemaKernel = schemaState.port;
    let stage: LifecycleStage = "created";
    let handshakeFingerprint: string | undefined;
    let handshakeReceipt: Readonly<HostHandshakeReceipt> | undefined;
    let readyOwner: OwnerScope | undefined;

    const requireReady = (): void => {
      if (stage !== "ready") throw createRuntimeHostError("RUNTIME_NOT_READY");
    };
    const capabilityFailure = (
      id: MemoryHostCapabilityId,
      code: "STORAGE_UNAVAILABLE" | "SECURE_CONTENT_UNAVAILABLE" | "SCHEMA_PATH_UNAVAILABLE",
    ): ReturnType<typeof createRuntimeHostError> | undefined => {
      if (stage !== "ready") return createRuntimeHostError("RUNTIME_NOT_READY");
      return capabilitySet.has(id) ? undefined : createRuntimeHostError(code);
    };
    const requireCapability = (id: MemoryHostCapabilityId, code: "STORAGE_UNAVAILABLE" | "SECURE_CONTENT_UNAVAILABLE" | "SCHEMA_PATH_UNAVAILABLE"): void => {
      const failure = capabilityFailure(id, code);
      if (failure) throw failure;
    };
    const gatePromise = <T>(
      id: MemoryHostCapabilityId,
      code: "STORAGE_UNAVAILABLE" | "SECURE_CONTENT_UNAVAILABLE" | "SCHEMA_PATH_UNAVAILABLE",
      operation: () => Promise<T>,
    ): Promise<T> => {
      const failure = capabilityFailure(id, code);
      return failure ? Promise.reject(failure) : operation();
    };

    function topologyFailure(valid: boolean): ReturnType<typeof createRuntimeHostError> {
      if (!valid) return createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      return stage === "ready"
        ? createRuntimeHostError("HOST_CAPABILITY_MISSING")
        : createRuntimeHostError("RUNTIME_NOT_READY");
    }

    const authorizedRoot: AuthorizedRootPort = Object.freeze({
      requestGrant(input: Parameters<AuthorizedRootPort["requestGrant"]>[0]) {
        let parsed = false;
        try { parsed = parseRequestRootGrantInputV1(input) !== undefined; } catch { parsed = false; }
        return Promise.reject(topologyFailure(parsed));
      },
      reauthorize(input: Parameters<AuthorizedRootPort["reauthorize"]>[0]) {
        let parsed = false;
        try { parsed = parseReauthorizeRootInputV1(input) !== undefined; } catch { parsed = false; }
        return Promise.reject(topologyFailure(parsed));
      },
      inspect(input: Parameters<AuthorizedRootPort["inspect"]>[0]) {
        let parsed = false;
        try { parsed = parseInspectRootInputV1(input) !== undefined; } catch { parsed = false; }
        return Promise.reject(topologyFailure(parsed));
      },
      revoke(input: Parameters<AuthorizedRootPort["revoke"]>[0]) {
        let parsed = false;
        try { parsed = parseRevokeRootInputV1(input) !== undefined; } catch { parsed = false; }
        return Promise.reject(topologyFailure(parsed));
      },
    });

    const policyReceipt: PolicyReceiptPort = Object.freeze({
      issue(input: unknown) {
        let parsed = false;
        try { parsed = decodePolicyReceiptIssueFacts(input) !== undefined; } catch { parsed = false; }
        return Promise.reject(topologyFailure(parsed));
      },
      inspect(input: unknown) {
        let parsed = false;
        try { parsed = decodePolicyReceiptInspectInput(input) !== undefined; } catch { parsed = false; }
        return Promise.reject(topologyFailure(parsed));
      },
      revoke(input: unknown) {
        let parsed = false;
        try { parsed = decodePolicyReceiptRevokeInput(input) !== undefined; } catch { parsed = false; }
        return Promise.reject(topologyFailure(parsed));
      },
    });

    const atomicStore = {
      get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> {
        return gatePromise("storage.atomic@1", "STORAGE_UNAVAILABLE", () => atomicKernel.get(input));
      },
      list<T extends CanonicalStoreData>(input: StoreList<T>) {
        return gatePromise("storage.atomic@1", "STORAGE_UNAVAILABLE", () => atomicKernel.list(input));
      },
      commit<T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> {
        return gatePromise("storage.atomic@1", "STORAGE_UNAVAILABLE", () => atomicKernel.commit(input));
      },
    } as AtomicStorePort & Partial<AtomicBatchCapableStore>;
    const requireBatchOwner = (owner: OwnerScope): void => {
      if (stage !== "ready") throw createRuntimeHostError("RUNTIME_NOT_READY");
      if (
        readyOwner === undefined
        || owner.appId !== readyOwner.appId
        || owner.ownerSubjectId !== readyOwner.ownerSubjectId
      ) {
        throw createRuntimeHostError("RUNTIME_IDENTITY_REJECTED");
      }
      if (!capabilitySet.has("storage.atomic-batch@1")) {
        throw createRuntimeHostError("HOST_CAPABILITY_MISSING");
      }
    };
    const validateBatchClock = (): void => {
      try {
        const current = validateClockReading(options.now());
        if (
          handshakeReceipt === undefined
          || current.clockFingerprint !== handshakeReceipt.clockBaseline.clockFingerprint
        ) {
          throw createRuntimeHostError("CLOCK_UNSAFE");
        }
      } catch {
        throw createRuntimeHostError("CLOCK_UNSAFE");
      }
    };
    const atomicBatchStore: AtomicBatchStorePort = Object.freeze({
      async commitBatch<T extends CanonicalStoreData>(
        input: AtomicBatchCommitInput<T>,
      ): Promise<AtomicBatchCommitResult> {
        let snapshot;
        try {
          snapshot = snapshotAtomicBatchCommitInput(input);
        } catch {
          throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
        }
        requireBatchOwner(snapshot.owner);
        validateBatchClock();
        return atomicBatchKernel.commitBatch(restoreAtomicBatchCommitInput(snapshot));
      },
      async inspectBatch(input: AtomicBatchInspectInput): Promise<AtomicBatchInspection> {
        let snapshot;
        try {
          snapshot = snapshotAtomicBatchInspectInput(input);
        } catch {
          throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
        }
        requireBatchOwner(snapshot.owner);
        return atomicBatchKernel.inspectBatch(restoreAtomicBatchInspectInput(snapshot));
      },
    });
    Object.defineProperty(atomicStore, ATOMIC_BATCH_STORE, {
      configurable: false,
      enumerable: false,
      value: atomicBatchStore,
      writable: false,
    });
    Object.freeze(atomicStore);
    const journalStore: JournalStorePort = Object.freeze({
      append(input: Parameters<JournalStorePort["append"]>[0]) { return gatePromise("storage.journal@1", "STORAGE_UNAVAILABLE", () => journalKernel.append(input)); },
      inspectAppend(input: Parameters<JournalStorePort["inspectAppend"]>[0]) { return gatePromise("storage.journal@1", "STORAGE_UNAVAILABLE", () => journalKernel.inspectAppend(input)); },
      read(input: Parameters<JournalStorePort["read"]>[0]) { return gatePromise("storage.journal@1", "STORAGE_UNAVAILABLE", () => journalKernel.read(input)); },
    });
    const leaseStore: LeaseStoreKernel = Object.freeze({
      acquire(input: Parameters<LeaseStorePort["acquire"]>[0]) { return gatePromise("storage.lease@1", "STORAGE_UNAVAILABLE", () => leaseKernel.acquire(input)); },
      renew(input: Parameters<LeaseStorePort["renew"]>[0]) { return gatePromise("storage.lease@1", "STORAGE_UNAVAILABLE", () => leaseKernel.renew(input)); },
      release(input: Parameters<LeaseStorePort["release"]>[0]) { return gatePromise("storage.lease@1", "STORAGE_UNAVAILABLE", () => leaseKernel.release(input)); },
      assertCurrentFence(input: LeaseFenceAssertion) { requireCapability("storage.lease@1", "STORAGE_UNAVAILABLE"); leaseKernel.assertCurrentFence(input); },
    });
    const secureContent: SecureContentHostPort = Object.freeze({
      provisionKeyScope(input: Parameters<SecureContentHostPort["provisionKeyScope"]>[0]) { return gatePromise("secure-content@1", "SECURE_CONTENT_UNAVAILABLE", () => secureKernel.provisionKeyScope(input)); },
      write(input: Parameters<SecureContentHostPort["write"]>[0]) { return gatePromise("secure-content@1", "SECURE_CONTENT_UNAVAILABLE", () => secureKernel.write(input)); },
      authorizeUse(input: Parameters<SecureContentHostPort["authorizeUse"]>[0]) { return gatePromise("secure-content@1", "SECURE_CONTENT_UNAVAILABLE", () => secureKernel.authorizeUse(input)); },
      destroy(input: Parameters<SecureContentHostPort["destroy"]>[0]) { return gatePromise("secure-content@1", "SECURE_CONTENT_UNAVAILABLE", () => secureKernel.destroy(input)); },
      beginStage(input: Parameters<SecureContentHostPort["beginStage"]>[0]) { return gatePromise("secure-content-stage@1", "SECURE_CONTENT_UNAVAILABLE", () => secureKernel.beginStage(input)); },
      inspectStage(input: Parameters<SecureContentHostPort["inspectStage"]>[0]) { return gatePromise("secure-content-stage@1", "SECURE_CONTENT_UNAVAILABLE", () => secureKernel.inspectStage(input)); },
      publish(input: Parameters<SecureContentHostPort["publish"]>[0]) { return gatePromise("secure-content-stage@1", "SECURE_CONTENT_UNAVAILABLE", () => secureKernel.publish(input)); },
      listUnpublished(input: Parameters<SecureContentHostPort["listUnpublished"]>[0]) { return gatePromise("secure-content-stage@1", "SECURE_CONTENT_UNAVAILABLE", () => secureKernel.listUnpublished(input)); },
    });
    const schema: SchemaMigrationHostPort = Object.freeze({
      inspect(input: Parameters<SchemaMigrationHostPort["inspect"]>[0]) { return gatePromise("storage.schema-migration@1", "SCHEMA_PATH_UNAVAILABLE", () => schemaKernel.inspect(input)); },
      apply(input: Parameters<SchemaMigrationHostPort["apply"]>[0]) { return gatePromise("storage.schema-migration@1", "SCHEMA_PATH_UNAVAILABLE", () => schemaKernel.apply(input)); },
    });

    const inspectAtomicCommit: MutationRecoveryInspectionPort["inspectAtomicCommit"] = (input) => {
      try {
        const expected = computeAtomicCommitFingerprint(input);
        const descriptor = Object.getOwnPropertyDescriptor(input, "inputFingerprint");
        if (!descriptor || !("value" in descriptor) || descriptor.value !== expected) {
          return Promise.reject(createRuntimeHostError("RUNTIME_OPTIONS_INVALID"));
        }
      } catch {
        return Promise.reject(createRuntimeHostError("RUNTIME_OPTIONS_INVALID"));
      }
      return gatePromise(
        "storage.atomic@1",
        "STORAGE_UNAVAILABLE",
        () => inspectAtomicKernel(input),
      );
    };
    const inspectJournalAppend: MutationRecoveryInspectionPort["inspectJournalAppend"] = (input) =>
      gatePromise(
        "storage.journal@1",
        "STORAGE_UNAVAILABLE",
        () => journalKernel.inspectAppend(input),
      );
    const inspectSchemaApply: MutationRecoveryInspectionPort["inspectSchemaApply"] = (input) => {
      try {
        snapshotSchemaApplyInput(input, "inspection");
      } catch (failure: unknown) {
        return Promise.reject(failure);
      }
      return gatePromise(
        "storage.schema-migration@1",
        "SCHEMA_PATH_UNAVAILABLE",
        () => schemaState.inspectApply(input),
      );
    };
    const inspectSecureDestroy: MutationRecoveryInspectionPort["inspectSecureDestroy"] = (input) => {
      try {
        snapshotSecureDestroyInput(input);
      } catch (failure: unknown) {
        return Promise.reject(failure);
      }
      return gatePromise(
        "secure-content@1",
        "SECURE_CONTENT_UNAVAILABLE",
        () => secureState.inspectDestroy(input),
      );
    };
    const inspectSecureStage: MutationRecoveryInspectionPort["inspectSecureStage"] = (input) =>
      gatePromise(
        "secure-content-stage@1",
        "SECURE_CONTENT_UNAVAILABLE",
        () => secureState.inspectStageRecovery(input),
      );
    const inspectSecurePublish: MutationRecoveryInspectionPort["inspectSecurePublish"] = (input) =>
      gatePromise(
        "secure-content-stage@1",
        "SECURE_CONTENT_UNAVAILABLE",
        () => secureState.inspectPublishRecovery(input),
      );
    Object.freeze(inspectAtomicCommit);
    Object.freeze(inspectJournalAppend);
    Object.freeze(inspectSchemaApply);
    Object.freeze(inspectSecureDestroy);
    Object.freeze(inspectSecureStage);
    Object.freeze(inspectSecurePublish);
    const recoveryInspection: MutationRecoveryInspectionPort = Object.freeze({
      inspectAtomicCommit,
      inspectJournalAppend,
      inspectSchemaApply,
      inspectSecureDestroy,
      inspectSecureStage,
      inspectSecurePublish,
    });

    async function handshake(input: HostHandshakeRequest): Promise<Readonly<HostHandshakeReceipt>> {
      const request = snapshotHandshake(input, dependencies);
      const canonicalRequest = canonicalHandshake(request);
      if (handshakeReceipt) {
        if (handshakeFingerprint !== canonicalRequest) throw createRuntimeHostError("IDEMPOTENCY_CONFLICT");
        return handshakeReceipt;
      }
      if (stage === "handshaking") throw createRuntimeHostError("RUNTIME_NOT_READY");
      for (const required of request.requiredCapabilities) {
        if (
          required.minMajor !== 1
          || required.minMinor > 0
          || !capabilitySet.has(required.id as MemoryHostCapabilityId)
        ) throw createRuntimeHostError("HOST_CAPABILITY_MISSING");
      }
      stage = "handshaking";
      try {
        const identityDigest = digestText(
          dependencies,
          "prologue-memory-host-identity-v1",
          options.seed + "\0" + canonicalRequest,
        );
        const nonce = dependencies.base64url(digestToBytes(identityDigest));
        if (!/^[A-Za-z0-9_-]{43}$/.test(nonce)) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
        const hostInstanceId = "memory-test:host:" + identityDigest.slice(7, 39);
        const runtimeInstanceId = "memory-test:runtime:" + identityDigest.slice(39);
        const proofRef = "memory-test:proof:" + identityDigest.slice(7, 39);
        const attestationRef = "memory-test:attestation:" + identityDigest.slice(39);
        const identityProof = Object.freeze({
          clientHandshakeNonce: nonce,
          ownerSubjectId: options.ownerSubjectId,
          runtimeInstanceId,
          proofRef,
        });
        const capabilities = Object.freeze(options.capabilities.map((id) => {
          const commands = getKnownCommands(id);
          if (!commands) throw createRuntimeHostError("HOST_MANIFEST_INVALID");
          return Object.freeze({
            id,
            major: 1 as const,
            minor: 0,
            commandIds: Object.freeze([...commands]),
          });
        }));
        const manifestPreimage = Object.freeze({
          schemaVersion: 1 as const,
          protocol: Object.freeze({ major: 1 as const, minor: 0 }),
          hostInstanceId,
          platform: options.platform,
          capabilities,
          attestationRef,
        });
        const capabilityRows = capabilities.map((capability) =>
          `{"id":${JSON.stringify(capability.id)},"major":1,"minor":0,"commandIds":[${capability.commandIds.map((command) => JSON.stringify(command)).join(",")}]}`
        ).join(",");
        const manifestCanonical = `{"schemaVersion":1,"protocol":{"major":1,"minor":0},`
          + `"hostInstanceId":${JSON.stringify(hostInstanceId)},"platform":${JSON.stringify(options.platform)},`
          + `"capabilities":[${capabilityRows}],"attestationRef":${JSON.stringify(attestationRef)}}`;
        const manifestDigest = digestText(dependencies, "prologue-host-manifest-v1", manifestCanonical);
        const manifest: HostCapabilityManifest = Object.freeze({ ...manifestPreimage, manifestDigest });
        let rawReading: unknown;
        try { rawReading = options.now(); } catch { throw createRuntimeHostError("CLOCK_UNSAFE"); }
        const negotiatedCanonical = canonicalRequest.slice(0, -1)
          + `,"identityProof":{"clientHandshakeNonce":${JSON.stringify(nonce)},"ownerSubjectId":${JSON.stringify(options.ownerSubjectId)},`
          + `"runtimeInstanceId":${JSON.stringify(runtimeInstanceId)},"proofRef":${JSON.stringify(proofRef)}},`
          + `"hostInstanceId":${JSON.stringify(hostInstanceId)},"attestationRef":${JSON.stringify(attestationRef)},`
          + `"manifestDigest":${JSON.stringify(manifestDigest)}}`;
        const negotiatedDigest = digestText(dependencies, "prologue-host-negotiation-v1", negotiatedCanonical);
        const provisionalReceipt = Object.freeze({
          identityProof,
          manifest,
          clockBaseline: rawReading,
          negotiatedDigest,
        });
        const accepted = dependencies.validateHostHandshakeReceipt(Object.freeze({
          request,
          receipt: provisionalReceipt,
        }));
        const receipt: Readonly<HostHandshakeReceipt> = Object.freeze({
          identityProof,
          manifest: accepted.manifest,
          clockBaseline: accepted.clockBaseline,
          negotiatedDigest: accepted.negotiatedDigest,
        });
        handshakeFingerprint = canonicalRequest;
        handshakeReceipt = receipt;
        readyOwner = Object.freeze({
          appId: request.app.appId,
          ownerSubjectId: options.ownerSubjectId,
        });
        stage = "ready";
        return receipt;
      } catch (failure: unknown) {
        stage = "created";
        readyOwner = undefined;
        throw failure;
      }
    }

    const host: MemoryHost = {
      kind: "memory" as const,
      securityEvidence: "none" as const,
      handshake,
      authorizedRoot,
      policyReceipt,
      clock: Object.freeze({
        now() { requireReady(); return options.now(); },
      }),
      atomicStore,
      journalStore,
      leaseStore,
      secureContent,
      schema,
    };
    Object.defineProperty(host, RECOVERY_INSPECTION, {
      configurable: false,
      enumerable: false,
      value: recoveryInspection,
      writable: false,
    });
    return Object.freeze(host) as MemoryHost & RecoveryCapableHost;
  };
}

const defaultDependencies: MemoryHostDependencies = Object.freeze({
  validateAppIdentity,
  validateHostHandshakeReceipt,
  createAtomicStoreKernel,
  createJournalStoreKernel,
  createLeaseStoreKernel,
  createSecureContentBoundary,
  sha256: sha256Digest,
  base64url: sourceBase64Url,
});

const defaultCreateMemoryHost = createMemoryHostFactory(defaultDependencies);

export function createMemoryHost(options: CreateMemoryHostOptions): MemoryHost {
  return defaultCreateMemoryHost(options);
}
