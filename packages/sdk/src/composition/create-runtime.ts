import type {
  AppIdentity,
} from "../kernel/identity.js";
import {
  finalizeRuntimeIdentity,
  validateAppIdentity,
} from "../kernel/identity.js";
import { sha256Digest } from "../kernel/sha256.js";
import type {
  ClockReading,
  HostCapabilityManifest,
  HostCapabilityRequest,
  LeaseSnapshot,
  LeaseStorePort,
  PrologueHost,
  SchemaMigrationHostPort,
} from "../host/contract.js";
import {
  createRuntimeHostHandshakeRequest,
  validateHostHandshakeReceipt,
} from "../host/manifest.js";
import {
  assertClockContinuity,
  validateClockReading,
} from "../kernel/clock.js";
import {
  createRuntimeHostError,
} from "../kernel/runtime-error.js";
import type {
  RuntimeHostError,
  RuntimeHostErrorCode,
} from "../kernel/runtime-error.js";
import {
  getCurrentRuntimeModuleRegistrySnapshot,
} from "./capability-presets.js";
import type {
  RuntimeCompositionPlan,
  RuntimeModuleId,
  RuntimeModuleRegistrySnapshot,
} from "./capability-presets.js";
import {
  createCurrentRuntimeCapabilityTruth,
  validateRuntimeCompositionPlan,
} from "./capability-truth.js";
import type {
  RuntimeCapabilityTruthReceipt,
} from "./capability-truth.js";
import {
  createSchemaMigrationCoordinator,
  getCurrentRuntimeMigrationCatalog,
} from "../storage/schema-migration.js";
import {
  createRuntimeLifecycleController,
} from "./core/runtime-lifecycle.js";
import {
  createRuntimeLifecycleScheduler,
} from "../kernel/lifecycle-scheduler.js";
import type {
  RuntimeLifecycleBudgetOutcome,
  RuntimeLifecycleScheduler,
} from "../kernel/lifecycle-scheduler.js";
import {
  validateOperationRef,
} from "../session/core/index.js";
import type {
  Runtime,
  RuntimeAdapter,
} from "./runtime-contract.js";

const FACTORY_KEYS = [
  "validateAppIdentity",
  "createRuntimeHostHandshakeRequest",
  "validateHostHandshakeReceipt",
  "finalizeRuntimeIdentity",
  "getCurrentRuntimeModuleRegistrySnapshot",
  "validateRuntimeCompositionPlan",
  "createCurrentRuntimeCapabilityTruth",
  "createSchemaMigrationCoordinator",
  "createRuntimeLifecycleController",
  "validateClockReading",
  "assertClockContinuity",
  "validateOperationRef",
  "getCurrentRuntimeMigrationCatalog",
  "lifecycleScheduler",
] as const;
const CREATE_INPUT_KEYS = ["app", "host", "compositionPlan", "adapters", "startup"] as const;
const STARTUP_KEYS = ["deadlineMs"] as const;
const STARTUP_SIGNAL_KEYS = ["deadlineMs", "signal"] as const;
const ADAPTER_KEYS = [
  "module",
  "adapterId",
  "version",
  "fingerprint",
  "requiredCapabilities",
  "attach",
] as const;
const IMPLEMENTED_DESCRIPTOR_KEYS = [
  "schemaVersion",
  "module",
  "availability",
  "implementationFingerprint",
  "dependencies",
  "requiredHostCapabilities",
  "optionalHostCapabilities",
] as const;
const HOST_REQUEST_KEYS = ["id", "minMajor", "minMinor", "required"] as const;
const TRUTH_KEYS = [
  "schemaVersion",
  "compositionPlanDigest",
  "moduleRegistryDigest",
  "hostManifestDigest",
  "ready",
  "effectiveModules",
  "missingRequiredHostCapabilityIds",
  "missingOptionalHostCapabilityIds",
  "receiptDigest",
] as const;
const READY_TRUTH_ROW_KEYS = ["module", "state", "implementationFingerprint"] as const;
const LEASE_KEYS = [
  "key",
  "holder",
  "fence",
  "expiresAtMs",
  "expiresAtMonotonicMs",
  "clockFingerprint",
] as const;
const RELEASE_KEYS = ["key", "holder", "fence", "released"] as const;

const SAFE_ADAPTER_ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const CANONICAL_SEMVER = /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-(?:(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const SAFE_REF = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const SAFE_CLOCK_FINGERPRINT = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const CANONICAL_DIGEST = /^sha256:[a-f0-9]{64}$/;
const MAX_SCHEMA_VERSION = 2_147_483_647;
const MAX_FENCE = 18_446_744_073_709_551_615n;
const ABORTED_GETTER = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get;
const LATE_STOP = Symbol("runtime-startup-late-stop");

const KNOWN_ERROR_CODES = Object.freeze([
  "RUNTIME_OPTIONS_INVALID", "RUNTIME_IDENTITY_REJECTED",
  "STORAGE_OPEN_FAILED", "RUNTIME_FAILED", "RUNTIME_CANCELLED",
  "RUNTIME_STARTUP_TIMEOUT", "RUNTIME_CAPABILITY_UNAVAILABLE",
  "HOST_PROTOCOL_INCOMPATIBLE", "HOST_MANIFEST_INVALID",
  "HOST_CAPABILITY_MISSING", "HOST_COMMAND_MISSING",
  "HOST_TRANSPORT_UNAVAILABLE", "HOST_RESPONSE_INVALID",
  "NOT_FOUND", "REVISION_CONFLICT", "CURSOR_INVALID",
  "STORAGE_CORRUPT", "STORAGE_UNAVAILABLE", "SEQUENCE_CONFLICT",
  "LEASE_HELD", "LEASE_LOST", "CLOCK_UNSAFE",
  "SECURE_CONTENT_UNAVAILABLE", "AAD_MISMATCH", "KEY_NOT_FOUND",
  "PURGE_UNCERTAIN", "IDEMPOTENCY_CONFLICT",
  "SHUTDOWN_TIMEOUT", "SHUTDOWN_INCOMPLETE", "RUNTIME_NOT_READY",
  "SCHEMA_NEWER_THAN_RUNTIME", "SCHEMA_PATH_UNAVAILABLE",
  "MIGRATION_LEASE_LOST", "MIGRATION_STEP_FAILED",
] as const satisfies readonly RuntimeHostErrorCode[]);

type CreateRuntimeInput = Readonly<{
  app: AppIdentity;
  host: PrologueHost;
  compositionPlan: RuntimeCompositionPlan;
  adapters: readonly RuntimeAdapter[];
  startup: Readonly<{ deadlineMs: number; signal?: AbortSignal }>;
}>;

type LifecycleCreateRuntime = (input: CreateRuntimeInput) => Promise<Runtime>;

type FactoryDependencies = Readonly<{
  validateAppIdentity: typeof validateAppIdentity;
  createRuntimeHostHandshakeRequest: typeof createRuntimeHostHandshakeRequest;
  validateHostHandshakeReceipt: typeof validateHostHandshakeReceipt;
  finalizeRuntimeIdentity: typeof finalizeRuntimeIdentity;
  getCurrentRuntimeModuleRegistrySnapshot: typeof getCurrentRuntimeModuleRegistrySnapshot;
  validateRuntimeCompositionPlan: typeof validateRuntimeCompositionPlan;
  createCurrentRuntimeCapabilityTruth: typeof createCurrentRuntimeCapabilityTruth;
  createSchemaMigrationCoordinator: typeof createSchemaMigrationCoordinator;
  createRuntimeLifecycleController: typeof createRuntimeLifecycleController;
  validateClockReading: typeof validateClockReading;
  assertClockContinuity: typeof assertClockContinuity;
  validateOperationRef: typeof validateOperationRef;
  getCurrentRuntimeMigrationCatalog: typeof getCurrentRuntimeMigrationCatalog;
  lifecycleScheduler: RuntimeLifecycleScheduler;
}>;

type CapturedHost = Readonly<{
  host: PrologueHost;
  handshake: PrologueHost["handshake"];
  leaseAcquire: LeaseStorePort["acquire"];
  leaseRelease: LeaseStorePort["release"];
  schema: SchemaMigrationHostPort;
  clockNow: PrologueHost["clock"]["now"];
}>;

type Preflight = Readonly<{
  app: Readonly<AppIdentity>;
  host: CapturedHost;
  registry: Readonly<RuntimeModuleRegistrySnapshot>;
  compositionPlan: Readonly<RuntimeCompositionPlan>;
  adapters: readonly RuntimeAdapter[];
  deadlineMs: number;
  signal?: AbortSignal;
}>;

type StartupStage =
  | "request"
  | "handshake"
  | "receipt"
  | "identity"
  | "truth"
  | "catalog"
  | "lease-acquire"
  | "migration"
  | "lease-release"
  | "adapter"
  | "ready-clock"
  | "publish";

function rejectOptions(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
}

function readExactDataValues(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const descriptors = Object.getOwnPropertyDescriptors(input);
    const ownKeys = Reflect.ownKeys(descriptors);
    if (
      ownKeys.length !== expectedKeys.length ||
      ownKeys.some((key) => typeof key !== "string" || !expectedKeys.includes(key))
    ) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of expectedKeys) {
      const descriptor = descriptors[key];
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function readDenseArrayValues(input: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) {
      return undefined;
    }
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !lengthDescriptor ||
      !("value" in lengthDescriptor) ||
      lengthDescriptor.enumerable !== false ||
      !Number.isSafeInteger(lengthDescriptor.value) ||
      lengthDescriptor.value < 0
    ) {
      return undefined;
    }
    const length = lengthDescriptor.value as number;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== length + 1) {
      return undefined;
    }
    const values: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    for (const key of ownKeys) {
      if (key === "length") {
        continue;
      }
      if (
        typeof key !== "string" ||
        !/^(?:0|[1-9][0-9]*)$/.test(key) ||
        Number(key) >= length
      ) {
        return undefined;
      }
    }
    return values;
  } catch {
    return undefined;
  }
}

function readProperty(input: unknown, key: string): unknown {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    return Reflect.get(input, key);
  } catch {
    return undefined;
  }
}

function bindMethod<T extends (...args: never[]) => unknown>(
  receiver: unknown,
  key: string,
): T {
  const method = readProperty(receiver, key);
  if (typeof method !== "function") {
    return rejectOptions();
  }
  try {
    return Function.prototype.bind.call(method, receiver) as T;
  } catch {
    return rejectOptions();
  }
}

function hasUtf8Length(value: string, minimum: number, maximum: number): boolean {
  const length = new TextEncoder().encode(value).byteLength;
  return length >= minimum && length <= maximum;
}

function isDeadlineMs(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= 300_000;
}

function isPlatformAbortSignal(value: unknown): value is AbortSignal {
  if (typeof value !== "object" || value === null || ABORTED_GETTER === undefined) {
    return false;
  }
  try {
    Reflect.apply(ABORTED_GETTER, value, []);
    return true;
  } catch {
    return false;
  }
}

function isAdapterId(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8Length(value, 1, 256) &&
    SAFE_ADAPTER_ID.test(value);
}

function isCanonicalSemVer(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8Length(value, 1, 64) &&
    CANONICAL_SEMVER.test(value);
}

function snapshotHostRequests(input: unknown): readonly HostCapabilityRequest[] | undefined {
  const rows = readDenseArrayValues(input);
  if (!rows) {
    return undefined;
  }
  const output: HostCapabilityRequest[] = [];
  for (const row of rows) {
    const values = readExactDataValues(row, HOST_REQUEST_KEYS);
    if (!values) {
      return undefined;
    }
    output.push(Object.freeze({
      id: values[0] as string,
      minMajor: values[1] as number,
      minMinor: values[2] as number,
      required: values[3] as boolean,
    }));
  }
  return Object.freeze(output);
}

function sameHostRequests(
  left: readonly HostCapabilityRequest[],
  right: readonly HostCapabilityRequest[],
): boolean {
  return left.length === right.length && left.every((row, index) => {
    const expected = right[index];
    return expected !== undefined &&
      row.id === expected.id &&
      row.minMajor === expected.minMajor &&
      row.minMinor === expected.minMinor &&
      row.required === expected.required;
  });
}

function snapshotImplementedDescriptors(
  registry: Readonly<RuntimeModuleRegistrySnapshot>,
): ReadonlyMap<RuntimeModuleId, Readonly<{
  fingerprint: string;
  requiredCapabilities: readonly HostCapabilityRequest[];
}>> {
  const descriptorRows = readDenseArrayValues(readProperty(registry, "descriptors"));
  if (!descriptorRows) {
    return rejectOptions();
  }
  const descriptors = new Map<RuntimeModuleId, Readonly<{
    fingerprint: string;
    requiredCapabilities: readonly HostCapabilityRequest[];
  }>>();
  for (const row of descriptorRows) {
    const values = readExactDataValues(row, IMPLEMENTED_DESCRIPTOR_KEYS);
    if (!values || values[0] !== 1 || values[2] !== "implemented") {
      continue;
    }
    const requiredCapabilities = snapshotHostRequests(values[5]);
    if (typeof values[1] !== "string" || typeof values[3] !== "string" || !requiredCapabilities) {
      return rejectOptions();
    }
    descriptors.set(values[1] as RuntimeModuleId, Object.freeze({
      fingerprint: values[3],
      requiredCapabilities,
    }));
  }
  return descriptors;
}

function snapshotAdapters(
  input: unknown,
  plan: Readonly<RuntimeCompositionPlan>,
  registry: Readonly<RuntimeModuleRegistrySnapshot>,
): readonly RuntimeAdapter[] {
  const rows = readDenseArrayValues(input);
  const requestedModules = readDenseArrayValues(readProperty(plan, "requestedModules"));
  if (!rows || !requestedModules || rows.length !== requestedModules.length) {
    return rejectOptions();
  }
  const descriptors = snapshotImplementedDescriptors(registry);
  const modules = new Set<string>();
  const adapterIds = new Set<string>();
  const adapters: RuntimeAdapter[] = [];
  for (let index = 0; index < rows.length; index += 1) {
    const values = readExactDataValues(rows[index], ADAPTER_KEYS);
    const expectedModule = requestedModules[index];
    if (!values || values[0] !== expectedModule || typeof expectedModule !== "string") {
      return rejectOptions();
    }
    const module = expectedModule as RuntimeModuleId;
    const descriptor = descriptors.get(module);
    const adapterId = values[1];
    const version = values[2];
    const fingerprint = values[3];
    const requiredCapabilities = snapshotHostRequests(values[4]);
    const attachValue = values[5];
    if (
      !descriptor ||
      modules.has(module) ||
      !isAdapterId(adapterId) ||
      adapterIds.has(adapterId) ||
      !isCanonicalSemVer(version) ||
      fingerprint !== descriptor.fingerprint ||
      !requiredCapabilities ||
      !sameHostRequests(requiredCapabilities, descriptor.requiredCapabilities) ||
      typeof attachValue !== "function"
    ) {
      return rejectOptions();
    }
    let attach: RuntimeAdapter["attach"];
    try {
      attach = Function.prototype.bind.call(
        attachValue as RuntimeAdapter["attach"],
        rows[index],
      ) as RuntimeAdapter["attach"];
    } catch {
      return rejectOptions();
    }
    modules.add(module);
    adapterIds.add(adapterId);
    adapters.push(Object.freeze({
      module,
      adapterId,
      version,
      fingerprint: descriptor.fingerprint,
      requiredCapabilities,
      attach,
    }));
  }
  return Object.freeze(adapters);
}

function captureHost(input: unknown): CapturedHost {
  if (typeof input !== "object" || input === null) {
    return rejectOptions();
  }
  const leaseStore = readProperty(input, "leaseStore");
  const schemaReceiver = readProperty(input, "schema");
  const clock = readProperty(input, "clock");
  const handshake = bindMethod<PrologueHost["handshake"]>(input, "handshake");
  const leaseAcquire = bindMethod<LeaseStorePort["acquire"]>(leaseStore, "acquire");
  const leaseRelease = bindMethod<LeaseStorePort["release"]>(leaseStore, "release");
  const inspect = bindMethod<SchemaMigrationHostPort["inspect"]>(schemaReceiver, "inspect");
  const apply = bindMethod<SchemaMigrationHostPort["apply"]>(schemaReceiver, "apply");
  const clockNow = bindMethod<PrologueHost["clock"]["now"]>(clock, "now");
  return Object.freeze({
    host: input as PrologueHost,
    handshake,
    leaseAcquire,
    leaseRelease,
    schema: Object.freeze({ inspect, apply }),
    clockNow,
  });
}

function snapshotStartup(input: unknown): Readonly<{ deadlineMs: number; signal?: AbortSignal }> {
  if (typeof input !== "object" || input === null) {
    return rejectOptions();
  }
  let hasSignal: boolean;
  try {
    hasSignal = Object.prototype.hasOwnProperty.call(input, "signal");
  } catch {
    return rejectOptions();
  }
  const values = readExactDataValues(input, hasSignal ? STARTUP_SIGNAL_KEYS : STARTUP_KEYS);
  if (!values || !isDeadlineMs(values[0])) {
    return rejectOptions();
  }
  if (hasSignal) {
    if (!isPlatformAbortSignal(values[1])) {
      return rejectOptions();
    }
    return Object.freeze({ deadlineMs: values[0], signal: values[1] });
  }
  return Object.freeze({ deadlineMs: values[0] });
}

function snapshotPreflight(
  input: unknown,
  dependencies: FactoryDependencies,
): Preflight {
  try {
    const values = readExactDataValues(input, CREATE_INPUT_KEYS);
    if (!values) {
      return rejectOptions();
    }
    const app = dependencies.validateAppIdentity(values[0]);
    const registry = dependencies.getCurrentRuntimeModuleRegistrySnapshot();
    const compositionPlan = dependencies.validateRuntimeCompositionPlan({
      compositionPlan: values[2] as RuntimeCompositionPlan,
      moduleRegistry: registry,
    });
    const startup = snapshotStartup(values[4]);
    const adapters = snapshotAdapters(values[3], compositionPlan, registry);
    const host = captureHost(values[1]);
    return Object.freeze({
      app,
      host,
      registry,
      compositionPlan,
      adapters,
      deadlineMs: startup.deadlineMs,
      ...(startup.signal === undefined ? {} : { signal: startup.signal }),
    });
  } catch {
    return rejectOptions();
  }
}

function cloneFrozenData<T>(input: T, seen = new Map<object, unknown>()): T {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return input;
  }
  if (typeof input === "function") {
    throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
  }
  const previous = seen.get(input);
  if (previous !== undefined) {
    return previous as T;
  }
  const arrayValues = readDenseArrayValues(input);
  if (arrayValues) {
    const output: unknown[] = [];
    seen.set(input, output);
    for (const value of arrayValues) {
      output.push(cloneFrozenData(value, seen));
    }
    return Object.freeze(output) as T;
  }
  let keys: readonly PropertyKey[];
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
    }
    keys = Reflect.ownKeys(input);
  } catch {
    throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
  }
  const output: Record<string, unknown> = {};
  seen.set(input, output);
  for (const key of keys) {
    if (typeof key !== "string") {
      throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
    }
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
    }
    Object.defineProperty(output, key, {
      configurable: false,
      enumerable: true,
      value: cloneFrozenData(descriptor.value, seen),
      writable: false,
    });
  }
  return Object.freeze(output) as T;
}

function validateCapabilityTruth(
  input: unknown,
  plan: Readonly<RuntimeCompositionPlan>,
  registry: Readonly<RuntimeModuleRegistrySnapshot>,
  manifest: Readonly<HostCapabilityManifest>,
  adapters: readonly RuntimeAdapter[],
): Readonly<RuntimeCapabilityTruthReceipt> {
  try {
    const values = readExactDataValues(input, TRUTH_KEYS);
    const effectiveRows = values ? readDenseArrayValues(values[5]) : undefined;
    const missingRequired = values ? readDenseArrayValues(values[6]) : undefined;
    const missingOptional = values ? readDenseArrayValues(values[7]) : undefined;
    if (
      !values ||
      values[0] !== 1 ||
      values[1] !== plan.planDigest ||
      values[2] !== registry.snapshotDigest ||
      values[3] !== manifest.manifestDigest ||
      values[4] !== true ||
      !effectiveRows ||
      !missingRequired ||
      missingRequired.length !== 0 ||
      !missingOptional ||
      typeof values[8] !== "string" ||
      !CANONICAL_DIGEST.test(values[8])
    ) {
      throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
    }
    const readyRows = new Map<string, string>();
    for (const row of effectiveRows) {
      const rowValues = readExactDataValues(row, READY_TRUTH_ROW_KEYS);
      if (!rowValues || rowValues[1] !== "ready") {
        continue;
      }
      if (
        typeof rowValues[0] !== "string" ||
        typeof rowValues[2] !== "string" ||
        readyRows.has(rowValues[0])
      ) {
        throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
      }
      readyRows.set(rowValues[0], rowValues[2]);
    }
    for (const adapter of adapters) {
      if (readyRows.get(adapter.module) !== adapter.fingerprint) {
        throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
      }
    }
    return cloneFrozenData(input as RuntimeCapabilityTruthReceipt);
  } catch {
    throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
  }
}

function isSafeRef(value: unknown): value is string {
  return typeof value === "string" && hasUtf8Length(value, 1, 256) && SAFE_REF.test(value);
}

function readOwnDataValue(input: unknown, key: string): unknown {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function isKnownErrorCode(value: unknown): value is RuntimeHostErrorCode {
  return typeof value === "string" && (KNOWN_ERROR_CODES as readonly string[]).includes(value);
}

function freshKnownError(error: unknown): RuntimeHostError | undefined {
  const code = readOwnDataValue(error, "code");
  if (!isKnownErrorCode(code)) {
    return undefined;
  }
  const safeRef = readOwnDataValue(error, "safeRef");
  const causeRef = readOwnDataValue(error, "causeRef");
  const currentRevision = readOwnDataValue(error, "currentRevision");
  const context: { safeRef?: string; causeRef?: string; currentRevision?: number } = {};
  if (isSafeRef(safeRef)) {
    context.safeRef = safeRef;
  }
  if (isSafeRef(causeRef)) {
    context.causeRef = causeRef;
  }
  if (
    code === "REVISION_CONFLICT" &&
    typeof currentRevision === "number" &&
    Number.isInteger(currentRevision) &&
    !Object.is(currentRevision, -0) &&
    currentRevision >= 0 &&
    currentRevision <= MAX_SCHEMA_VERSION
  ) {
    context.currentRevision = currentRevision;
  }
  return createRuntimeHostError(code, Object.keys(context).length === 0 ? undefined : context);
}

function normalizeStartupFailure(error: unknown, stage: StartupStage): RuntimeHostError {
  if (error === LATE_STOP) {
    return createRuntimeHostError("RUNTIME_FAILED");
  }
  if (stage === "handshake") {
    return freshKnownError(error) ?? createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
  }
  if (stage === "truth") {
    return createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
  }
  if (stage === "adapter") {
    return createRuntimeHostError("RUNTIME_FAILED");
  }
  const known = freshKnownError(error);
  if (known) {
    return known;
  }
  if (stage === "ready-clock") {
    return createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
  }
  if (stage === "publish") {
    return createRuntimeHostError("RUNTIME_FAILED");
  }
  if (stage === "lease-acquire" || stage === "migration" || stage === "lease-release") {
    return createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
  }
  if (stage === "request") {
    return createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  return createRuntimeHostError("RUNTIME_FAILED");
}

function isClockTime(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER;
}

function validateLeaseSnapshot(
  input: unknown,
  key: string,
  holder: string,
): Readonly<LeaseSnapshot> {
  const values = readExactDataValues(input, LEASE_KEYS);
  if (
    !values ||
    values[0] !== key ||
    values[1] !== holder ||
    typeof values[2] !== "bigint" ||
    values[2] < 0n ||
    values[2] > MAX_FENCE ||
    !isClockTime(values[3]) ||
    !isClockTime(values[4]) ||
    typeof values[5] !== "string" ||
    !hasUtf8Length(values[5], 1, 256) ||
    !SAFE_CLOCK_FINGERPRINT.test(values[5])
  ) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  return Object.freeze({
    key,
    holder,
    fence: values[2],
    expiresAtMs: values[3],
    expiresAtMonotonicMs: values[4],
    clockFingerprint: values[5],
  });
}

function validateReleaseReceipt(
  input: unknown,
  lease: Readonly<LeaseSnapshot>,
): void {
  const values = readExactDataValues(input, RELEASE_KEYS);
  if (
    !values ||
    values[0] !== lease.key ||
    values[1] !== lease.holder ||
    values[2] !== lease.fence ||
    values[3] !== true
  ) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
}

function deriveMigrationIdempotencyKey(namespace: string, targetVersion: number): string {
  const encoder = new TextEncoder();
  const domain = encoder.encode("prologue-runtime-schema-migration-v1");
  const canonicalJson = encoder.encode(
    `{"namespace":${JSON.stringify(namespace)},"targetVersion":${targetVersion}}`,
  );
  const bytes = new Uint8Array(domain.byteLength + 1 + canonicalJson.byteLength);
  bytes.set(domain, 0);
  bytes[domain.byteLength] = 0;
  bytes.set(canonicalJson, domain.byteLength + 1);
  return sha256Digest(bytes);
}

function validateDependencies(input: unknown): FactoryDependencies {
  const values = readExactDataValues(input, FACTORY_KEYS);
  if (!values || values.slice(0, 13).some((value) => typeof value !== "function")) {
    return rejectOptions();
  }
  const scheduler = values[13];
  if (typeof readProperty(scheduler, "race") !== "function") {
    return rejectOptions();
  }
  return Object.freeze({
    validateAppIdentity: values[0] as typeof validateAppIdentity,
    createRuntimeHostHandshakeRequest: values[1] as typeof createRuntimeHostHandshakeRequest,
    validateHostHandshakeReceipt: values[2] as typeof validateHostHandshakeReceipt,
    finalizeRuntimeIdentity: values[3] as typeof finalizeRuntimeIdentity,
    getCurrentRuntimeModuleRegistrySnapshot: values[4] as typeof getCurrentRuntimeModuleRegistrySnapshot,
    validateRuntimeCompositionPlan: values[5] as typeof validateRuntimeCompositionPlan,
    createCurrentRuntimeCapabilityTruth: values[6] as typeof createCurrentRuntimeCapabilityTruth,
    createSchemaMigrationCoordinator: values[7] as typeof createSchemaMigrationCoordinator,
    createRuntimeLifecycleController: values[8] as typeof createRuntimeLifecycleController,
    validateClockReading: values[9] as typeof validateClockReading,
    assertClockContinuity: values[10] as typeof assertClockContinuity,
    validateOperationRef: values[11] as typeof validateOperationRef,
    getCurrentRuntimeMigrationCatalog: values[12] as typeof getCurrentRuntimeMigrationCatalog,
    lifecycleScheduler: scheduler as RuntimeLifecycleScheduler,
  });
}

export function createRuntimeFactory(input: FactoryDependencies): LifecycleCreateRuntime {
  const dependencies = validateDependencies(input);
  const schedulerRace = bindMethod<RuntimeLifecycleScheduler["race"]>(
    dependencies.lifecycleScheduler,
    "race",
  );

  return async function createRuntimeWithDependencies(createInput: CreateRuntimeInput): Promise<Runtime> {
    const preflight = snapshotPreflight(createInput, dependencies);
    const controller = dependencies.createRuntimeLifecycleController(Object.freeze({
      host: preflight.host.host,
      expectedAdapters: preflight.adapters,
      lifecycleScheduler: dependencies.lifecycleScheduler,
      validateClockReading: dependencies.validateClockReading,
      assertClockContinuity: dependencies.assertClockContinuity,
      validateOperationRef: dependencies.validateOperationRef,
    }));
    let active = true;
    let stage: StartupStage = "request";
    let lease: Readonly<LeaseSnapshot> | undefined;
    let leaseOwner: Readonly<{ appId: string; ownerSubjectId: string }> | undefined;
    let releasePromise: Promise<void> | undefined;

    const releaseLeaseOnce = (): Promise<void> => {
      if (!lease || !leaseOwner) {
        return Promise.resolve();
      }
      if (releasePromise) {
        return releasePromise;
      }
      const selectedLease = lease;
      const selectedOwner = leaseOwner;
      releasePromise = (async () => {
        const response = await preflight.host.leaseRelease(Object.freeze({
          owner: selectedOwner,
          key: selectedLease.key,
          holder: selectedLease.holder,
          fence: selectedLease.fence,
        }));
        validateReleaseReceipt(response, selectedLease);
      })();
      return releasePromise;
    };

    const operation = async (): Promise<Runtime> => {
      try {
        stage = "request";
        const request = dependencies.createRuntimeHostHandshakeRequest(Object.freeze({
          app: preflight.app,
          requiredCapabilities: preflight.compositionPlan.requiredHostCapabilities,
          optionalCapabilities: preflight.compositionPlan.optionalHostCapabilities,
        }));

        stage = "handshake";
        const rawHandshake = await preflight.host.handshake(request);
        stage = "receipt";
        const verifiedHandshake = dependencies.validateHostHandshakeReceipt(Object.freeze({
          request,
          receipt: rawHandshake,
        }));
        if (!active) {
          throw LATE_STOP;
        }

        stage = "identity";
        const identity = dependencies.finalizeRuntimeIdentity(Object.freeze({
          app: preflight.app,
          verifiedHostIdentity: verifiedHandshake.verifiedHostIdentity,
        }));

        stage = "truth";
        const truth = validateCapabilityTruth(
          dependencies.createCurrentRuntimeCapabilityTruth(Object.freeze({
            compositionPlan: preflight.compositionPlan,
            hostManifest: verifiedHandshake.manifest,
          })),
          preflight.compositionPlan,
          preflight.registry,
          verifiedHandshake.manifest,
          preflight.adapters,
        );
        if (!active) {
          throw LATE_STOP;
        }

        const owner = Object.freeze({
          appId: preflight.app.appId,
          ownerSubjectId: identity.ownerSubjectId,
        });
        leaseOwner = owner;

        stage = "lease-acquire";
        const rawLease = await preflight.host.leaseAcquire(Object.freeze({
          owner,
          key: "runtime-schema",
          holder: identity.runtimeInstanceId,
          ttlMs: preflight.deadlineMs,
        }));
        lease = validateLeaseSnapshot(rawLease, "runtime-schema", identity.runtimeInstanceId);
        if (!active) {
          void releaseLeaseOnce().catch(() => undefined);
          throw LATE_STOP;
        }

        stage = "catalog";
        let inspectAndMigrate: ReturnType<
          typeof createSchemaMigrationCoordinator
        >["inspectAndMigrate"];
        try {
          const catalog = dependencies.getCurrentRuntimeMigrationCatalog();
          const coordinator = dependencies.createSchemaMigrationCoordinator(Object.freeze({
            host: preflight.host.schema,
            catalog,
          }));
          inspectAndMigrate = bindMethod<ReturnType<
            typeof createSchemaMigrationCoordinator
          >["inspectAndMigrate"]>(coordinator, "inspectAndMigrate");
        } catch (error: unknown) {
          void releaseLeaseOnce().catch(() => undefined);
          throw error;
        }

        stage = "migration";
        try {
          await inspectAndMigrate(Object.freeze({
            owner,
            namespace: identity.namespaceDigest,
            targetVersion: identity.app.dataCompatibilityVersion,
            leaseFence: lease.fence,
            idempotencyKey: deriveMigrationIdempotencyKey(
              identity.namespaceDigest,
              identity.app.dataCompatibilityVersion,
            ),
          }));
        } catch (error: unknown) {
          void releaseLeaseOnce().catch(() => undefined);
          throw error;
        }
        if (!active) {
          void releaseLeaseOnce().catch(() => undefined);
          throw LATE_STOP;
        }

        stage = "lease-release";
        await releaseLeaseOnce();
        if (!active) {
          throw LATE_STOP;
        }

        stage = "adapter";
        for (const adapter of preflight.adapters) {
          await controller.attachAdapter(Object.freeze({ adapter, identity }));
          if (!active) {
            throw LATE_STOP;
          }
        }

        stage = "ready-clock";
        const readyAt: ClockReading = preflight.host.clockNow();
        if (!active) {
          throw LATE_STOP;
        }
        stage = "publish";
        return controller.publishReady(Object.freeze({
          identity,
          hostCapabilities: verifiedHandshake.manifest,
          capabilityTruth: truth,
          clockBaseline: verifiedHandshake.clockBaseline,
          readyAt,
        }));
      } catch (error: unknown) {
        throw normalizeStartupFailure(error, stage);
      }
    };

    let outcome: RuntimeLifecycleBudgetOutcome<Runtime>;
    try {
      outcome = await schedulerRace(preflight.signal === undefined
        ? Object.freeze({
            phase: "startup" as const,
            deadlineMs: preflight.deadlineMs,
            operation,
          })
        : Object.freeze({
            phase: "startup" as const,
            deadlineMs: preflight.deadlineMs,
            signal: preflight.signal,
            operation,
          }));
    } catch {
      active = false;
      controller.failStartup();
      throw createRuntimeHostError("RUNTIME_FAILED");
    }

    if (outcome.status === "completed") {
      return outcome.value;
    }
    active = false;
    controller.failStartup();
    if (outcome.status === "cancelled") {
      throw createRuntimeHostError("RUNTIME_CANCELLED");
    }
    if (outcome.status === "deadline") {
      throw createRuntimeHostError("RUNTIME_STARTUP_TIMEOUT");
    }
    if (outcome.status === "failed") {
      throw normalizeStartupFailure(outcome.reason, stage);
    }
    throw createRuntimeHostError("RUNTIME_FAILED");
  } as LifecycleCreateRuntime;
}

const defaultCreateRuntime = createRuntimeFactory(Object.freeze({
  validateAppIdentity,
  createRuntimeHostHandshakeRequest,
  validateHostHandshakeReceipt,
  finalizeRuntimeIdentity,
  getCurrentRuntimeModuleRegistrySnapshot,
  validateRuntimeCompositionPlan,
  createCurrentRuntimeCapabilityTruth,
  createSchemaMigrationCoordinator,
  createRuntimeLifecycleController,
  validateClockReading,
  assertClockContinuity,
  validateOperationRef,
  getCurrentRuntimeMigrationCatalog,
  lifecycleScheduler: createRuntimeLifecycleScheduler(),
}));

export function createRuntime(input: CreateRuntimeInput): Promise<Runtime> {
  const lifecycleValues = readExactDataValues(input, CREATE_INPUT_KEYS);
  if (lifecycleValues) {
    return defaultCreateRuntime(input);
  }
  return import("./m2-runtime.js").then((mod) => mod.createRuntime(input));
}
