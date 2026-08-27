import { deriveOwnerNamespaceDigest } from "../kernel/identity.js";
import { createRuntimeHostError } from "../kernel/runtime-error.js";
import type { RuntimeHostErrorCode } from "../kernel/runtime-error.js";
import type { OwnerScope } from "../kernel/identity.js";
import type { ClockPort, ClockReading } from "../kernel/clock.js";
import type {
  LeaseSnapshot,
  LeaseStorePort,
} from "../kernel/store.js";

export interface LeaseFenceAssertion {
  readonly owner: OwnerScope;
  readonly key: string;
  readonly fence: bigint;
}

export type LeaseFenceValidator = (input: LeaseFenceAssertion) => void;

export interface LeaseStoreKernel extends LeaseStorePort {
  assertCurrentFence(input: LeaseFenceAssertion): void;
}

const U64_MAX = 18_446_744_073_709_551_615n;
const MAX_CLOCK_TIME = Number.MAX_SAFE_INTEGER;
const MAX_LEASE_ROWS = 4_096;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const CLOCK_FINGERPRINT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();

const PUBLIC_ERROR_CODES = [
  "RUNTIME_OPTIONS_INVALID",
  "STORAGE_CORRUPT",
  "STORAGE_UNAVAILABLE",
  "LEASE_HELD",
  "LEASE_LOST",
  "CLOCK_UNSAFE",
] as const satisfies readonly RuntimeHostErrorCode[];

interface PreparedOwner {
  readonly appId: string;
  readonly ownerSubjectId: string;
  readonly namespaceDigest: `sha256:${string}`;
}

interface PreparedAcquire {
  readonly owner: PreparedOwner;
  readonly key: string;
  readonly holder: string;
  readonly ttlMs: number;
}

interface PreparedRenew extends PreparedAcquire {
  readonly fence: bigint;
}

interface PreparedRelease {
  readonly owner: PreparedOwner;
  readonly key: string;
  readonly holder: string;
  readonly fence: bigint;
}

interface PreparedAssertion {
  readonly owner: PreparedOwner;
  readonly key: string;
  readonly fence: bigint;
}

type StoredClockReading = Readonly<ClockReading>;
type StoredLeaseSnapshot = Readonly<LeaseSnapshot>;

interface LeaseRecordState {
  historicalMaxFence: bigint;
  current: StoredLeaseSnapshot | null;
  lastAcceptedClock: StoredClockReading | null;
}

interface RecoveredError {
  readonly code: RuntimeHostErrorCode;
  readonly safeRef?: string;
  readonly causeRef?: string;
}

function hostFault(
  code: RuntimeHostErrorCode,
  safeRef?: string,
  causeRef?: string,
): never {
  if (safeRef === undefined && causeRef === undefined) {
    throw createRuntimeHostError(code);
  }

  const context: { safeRef?: string; causeRef?: string } = {};
  if (safeRef !== undefined) {
    context.safeRef = safeRef;
  }
  if (causeRef !== undefined) {
    context.causeRef = causeRef;
  }
  throw createRuntimeHostError(code, context);
}

function isPlainObject(value: unknown): value is object {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  try {
    return Object.getPrototypeOf(value) === Object.prototype;
  } catch {
    return false;
  }
}

function readClosedDataObject(
  input: unknown,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[] = [],
): ReadonlyMap<string, unknown> | undefined {
  if (!isPlainObject(input)) {
    return undefined;
  }

  try {
    const allowedKeys = new Set([...requiredKeys, ...optionalKeys]);
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length < requiredKeys.length || ownKeys.length > allowedKeys.size) {
      return undefined;
    }

    const values = new Map<string, unknown>();
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string" || !allowedKeys.has(ownKey)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, ownKey);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.set(ownKey, descriptor.value);
    }

    for (const requiredKey of requiredKeys) {
      if (!values.has(requiredKey)) {
        return undefined;
      }
    }
    return values;
  } catch {
    return undefined;
  }
}

function hasUtf8ByteLength(value: string, minimum: number, maximum: number): boolean {
  const byteLength = TEXT_ENCODER.encode(value).byteLength;
  return byteLength >= minimum && byteLength <= maximum;
}

function isKey(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 256) &&
    KEY_PATTERN.test(value);
}

function isHolder(value: unknown): value is string {
  return isKey(value);
}

function isFence(value: unknown): value is bigint {
  return typeof value === "bigint" && value >= 0n && value <= U64_MAX;
}

function isTtl(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1_000 &&
    value <= 300_000;
}

function isClockTime(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= MAX_CLOCK_TIME;
}

function isClockFingerprint(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 256) &&
    CLOCK_FINGERPRINT_PATTERN.test(value);
}

function isSafeRef(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 256) &&
    CLOCK_FINGERPRINT_PATTERN.test(value);
}

function prepareOwner(value: unknown): PreparedOwner {
  const values = readClosedDataObject(value, ["appId", "ownerSubjectId"]);
  const appId = values?.get("appId");
  const ownerSubjectId = values?.get("ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }

  let namespaceDigest: `sha256:${string}`;
  try {
    namespaceDigest = deriveOwnerNamespaceDigest({ appId, ownerSubjectId });
  } catch {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  return Object.freeze({ appId, ownerSubjectId, namespaceDigest });
}

function copyClockReading(value: unknown): StoredClockReading | undefined {
  const values = readClosedDataObject(value, ["wallTimeMs", "monotonicMs", "clockFingerprint"]);
  const wallTimeMs = values?.get("wallTimeMs");
  const monotonicMs = values?.get("monotonicMs");
  const clockFingerprint = values?.get("clockFingerprint");
  if (!isClockTime(wallTimeMs) || !isClockTime(monotonicMs) || !isClockFingerprint(clockFingerprint)) {
    return undefined;
  }
  return Object.freeze({ wallTimeMs, monotonicMs, clockFingerprint });
}

function copySnapshot(snapshot: StoredLeaseSnapshot): LeaseSnapshot {
  return Object.freeze({
    key: snapshot.key,
    holder: snapshot.holder,
    fence: snapshot.fence,
    expiresAtMs: snapshot.expiresAtMs,
    expiresAtMonotonicMs: snapshot.expiresAtMonotonicMs,
    clockFingerprint: snapshot.clockFingerprint,
  });
}

function copyReleaseReceipt(input: Readonly<{
  key: string;
  holder: string;
  fence: bigint;
}>): Readonly<{ key: string; holder: string; fence: bigint; released: true }> {
  return Object.freeze({
    key: input.key,
    holder: input.holder,
    fence: input.fence,
    released: true as const,
  });
}

function freezeSnapshot(input: Readonly<{
  key: string;
  holder: string;
  fence: bigint;
  expiresAtMs: number;
  expiresAtMonotonicMs: number;
  clockFingerprint: string;
}>): StoredLeaseSnapshot {
  return Object.freeze({
    key: input.key,
    holder: input.holder,
    fence: input.fence,
    expiresAtMs: input.expiresAtMs,
    expiresAtMonotonicMs: input.expiresAtMonotonicMs,
    clockFingerprint: input.clockFingerprint,
  });
}

function deadlineFrom(reading: StoredClockReading, ttlMs: number): Readonly<{
  expiresAtMs: number;
  expiresAtMonotonicMs: number;
}> {
  const expiresAtMs = reading.wallTimeMs + ttlMs;
  const expiresAtMonotonicMs = reading.monotonicMs + ttlMs;
  if (
    !Number.isSafeInteger(expiresAtMs) ||
    !Number.isSafeInteger(expiresAtMonotonicMs) ||
    expiresAtMs > MAX_CLOCK_TIME ||
    expiresAtMonotonicMs > MAX_CLOCK_TIME
  ) {
    return hostFault("CLOCK_UNSAFE");
  }
  return Object.freeze({ expiresAtMs, expiresAtMonotonicMs });
}

function assertSnapshotInvariant(snapshot: StoredLeaseSnapshot, expectedKey: string): void {
  if (
    !isKey(snapshot.key) ||
    snapshot.key !== expectedKey ||
    !isHolder(snapshot.holder) ||
    !isFence(snapshot.fence) ||
    snapshot.fence === 0n ||
    !isClockTime(snapshot.expiresAtMs) ||
    !isClockTime(snapshot.expiresAtMonotonicMs) ||
    !isClockFingerprint(snapshot.clockFingerprint)
  ) {
    return hostFault("STORAGE_CORRUPT");
  }
}

function assertRecordInvariant(record: LeaseRecordState, expectedKey: string): void {
  if (!isFence(record.historicalMaxFence) || record.lastAcceptedClock === null) {
    return hostFault("STORAGE_CORRUPT");
  }

  const checkpoint = record.lastAcceptedClock;
  if (
    !isClockTime(checkpoint.wallTimeMs) ||
    !isClockTime(checkpoint.monotonicMs) ||
    !isClockFingerprint(checkpoint.clockFingerprint)
  ) {
    return hostFault("STORAGE_CORRUPT");
  }

  if (record.current === null) {
    return;
  }

  assertSnapshotInvariant(record.current, expectedKey);
  if (
    record.current.fence !== record.historicalMaxFence ||
    record.current.clockFingerprint !== checkpoint.clockFingerprint
  ) {
    return hostFault("STORAGE_CORRUPT");
  }
}

function isActive(snapshot: StoredLeaseSnapshot, reading: StoredClockReading): boolean {
  return reading.wallTimeMs < snapshot.expiresAtMs &&
    reading.monotonicMs < snapshot.expiresAtMonotonicMs &&
    reading.clockFingerprint === snapshot.clockFingerprint;
}

function safeFenceRef(snapshot: StoredLeaseSnapshot | null): string | undefined {
  return snapshot === null ? undefined : `lease-fence:${snapshot.fence.toString(10)}`;
}

function isPublicErrorCode(value: unknown): value is RuntimeHostErrorCode {
  return typeof value === "string" &&
    (PUBLIC_ERROR_CODES as readonly string[]).includes(value);
}

function readRecoveredError(value: unknown): RecoveredError | undefined {
  if ((typeof value !== "object" && typeof value !== "function") || value === null) {
    return undefined;
  }

  try {
    if (Object.getPrototypeOf(value) !== Error.prototype || !Object.isFrozen(value)) {
      return undefined;
    }
    const nameDescriptor = Object.getOwnPropertyDescriptor(value, "name");
    const retryDescriptor = Object.getOwnPropertyDescriptor(value, "retry");
    const recoveryDescriptor = Object.getOwnPropertyDescriptor(value, "recovery");
    if (
      !nameDescriptor ||
      !("value" in nameDescriptor) ||
      nameDescriptor.value !== "RuntimeHostError" ||
      nameDescriptor.enumerable !== false ||
      !retryDescriptor ||
      !("value" in retryDescriptor) ||
      typeof retryDescriptor.value !== "string" ||
      retryDescriptor.enumerable !== true ||
      !recoveryDescriptor ||
      !("value" in recoveryDescriptor) ||
      typeof recoveryDescriptor.value !== "string" ||
      recoveryDescriptor.enumerable !== true
    ) {
      return undefined;
    }
    const codeDescriptor = Object.getOwnPropertyDescriptor(value, "code");
    if (
      !codeDescriptor ||
      !("value" in codeDescriptor) ||
      codeDescriptor.enumerable !== true ||
      !isPublicErrorCode(codeDescriptor.value) ||
      Object.getOwnPropertyDescriptor(value, "currentRevision") !== undefined
    ) {
      return undefined;
    }

    const safeRefDescriptor = Object.getOwnPropertyDescriptor(value, "safeRef");
    const causeRefDescriptor = Object.getOwnPropertyDescriptor(value, "causeRef");
    if (
      (safeRefDescriptor !== undefined &&
        (!("value" in safeRefDescriptor) || safeRefDescriptor.enumerable !== true || !isSafeRef(safeRefDescriptor.value))) ||
      (causeRefDescriptor !== undefined &&
        (!("value" in causeRefDescriptor) || causeRefDescriptor.enumerable !== true || !isSafeRef(causeRefDescriptor.value)))
    ) {
      return undefined;
    }

    const recovered: { code: RuntimeHostErrorCode; safeRef?: string; causeRef?: string } = {
      code: codeDescriptor.value,
    };
    if (safeRefDescriptor !== undefined) {
      recovered.safeRef = safeRefDescriptor.value as string;
    }
    if (causeRefDescriptor !== undefined) {
      recovered.causeRef = causeRefDescriptor.value as string;
    }
    return Object.freeze(recovered);
  } catch {
    return undefined;
  }
}

function normalizePublicFailure(value: unknown): ReturnType<typeof createRuntimeHostError> {
  const recovered = readRecoveredError(value);
  if (!recovered) {
    return createRuntimeHostError("STORAGE_UNAVAILABLE");
  }
  if (recovered.safeRef === undefined && recovered.causeRef === undefined) {
    return createRuntimeHostError(recovered.code);
  }
  const context: { safeRef?: string; causeRef?: string } = {};
  if (recovered.safeRef !== undefined) {
    context.safeRef = recovered.safeRef;
  }
  if (recovered.causeRef !== undefined) {
    context.causeRef = recovered.causeRef;
  }
  return createRuntimeHostError(recovered.code, context);
}

function prepareAcquire(input: unknown): PreparedAcquire {
  const values = readClosedDataObject(input, ["owner", "key", "holder", "ttlMs"]);
  const owner = prepareOwner(values?.get("owner"));
  const key = values?.get("key");
  const holder = values?.get("holder");
  const ttlMs = values?.get("ttlMs");
  if (!isKey(key) || !isHolder(holder) || !isTtl(ttlMs)) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  return Object.freeze({ owner, key, holder, ttlMs });
}

function prepareRenew(input: unknown): PreparedRenew {
  const values = readClosedDataObject(input, ["owner", "key", "holder", "fence", "ttlMs"]);
  const owner = prepareOwner(values?.get("owner"));
  const key = values?.get("key");
  const holder = values?.get("holder");
  const fence = values?.get("fence");
  const ttlMs = values?.get("ttlMs");
  if (!isKey(key) || !isHolder(holder) || !isFence(fence) || !isTtl(ttlMs)) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  return Object.freeze({ owner, key, holder, fence, ttlMs });
}

function prepareRelease(input: unknown): PreparedRelease {
  const values = readClosedDataObject(input, ["owner", "key", "holder", "fence"]);
  const owner = prepareOwner(values?.get("owner"));
  const key = values?.get("key");
  const holder = values?.get("holder");
  const fence = values?.get("fence");
  if (!isKey(key) || !isHolder(holder) || !isFence(fence)) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  return Object.freeze({ owner, key, holder, fence });
}

function prepareAssertion(input: unknown): PreparedAssertion {
  const values = readClosedDataObject(input, ["owner", "key", "fence"]);
  const owner = prepareOwner(values?.get("owner"));
  const key = values?.get("key");
  const fence = values?.get("fence");
  if (!isKey(key) || !isFence(fence)) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  return Object.freeze({ owner, key, fence });
}

function captureClock(input: unknown): Readonly<{
  receiver: object;
  now: ClockPort["now"];
}> {
  const values = readClosedDataObject(input, ["clock"]);
  const clock = values?.get("clock");
  if (typeof clock !== "object" || clock === null) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }

  try {
    const descriptor = Object.getOwnPropertyDescriptor(clock, "now");
    if (
      !descriptor ||
      !("value" in descriptor) ||
      descriptor.enumerable !== true ||
      typeof descriptor.value !== "function"
    ) {
      return hostFault("RUNTIME_OPTIONS_INVALID");
    }
    return Object.freeze({ receiver: clock, now: descriptor.value as ClockPort["now"] });
  } catch {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
}

export function createLeaseStoreKernel(input: Readonly<{
  clock: ClockPort;
}>): LeaseStoreKernel {
  const clock = captureClock(input);
  const records = new Map<`sha256:${string}`, Map<string, LeaseRecordState>>();
  let recordCount = 0;
  let busy = false;

  function runGate<T>(operation: () => T): T {
    if (busy) {
      return hostFault("STORAGE_UNAVAILABLE");
    }
    busy = true;
    try {
      return operation();
    } finally {
      busy = false;
    }
  }

  function getRecord(owner: PreparedOwner, key: string): LeaseRecordState | undefined {
    return records.get(owner.namespaceDigest)?.get(key);
  }

  function sampleClock(record: LeaseRecordState | undefined, key: string): StoredClockReading {
    let rawReading: unknown;
    try {
      rawReading = clock.now.call(clock.receiver);
    } catch {
      return hostFault("CLOCK_UNSAFE");
    }

    const reading = copyClockReading(rawReading);
    if (!reading) {
      return hostFault("CLOCK_UNSAFE");
    }
    if (record === undefined) {
      return reading;
    }

    assertRecordInvariant(record, key);
    const checkpoint = record.lastAcceptedClock;
    if (
      checkpoint === null ||
      reading.clockFingerprint !== checkpoint.clockFingerprint ||
      reading.wallTimeMs < checkpoint.wallTimeMs ||
      reading.monotonicMs < checkpoint.monotonicMs
    ) {
      return hostFault("CLOCK_UNSAFE");
    }
    return reading;
  }

  function checkpoint(record: LeaseRecordState, reading: StoredClockReading): void {
    record.lastAcceptedClock = reading;
  }

  function publishNewRecord(
    owner: PreparedOwner,
    key: string,
    record: LeaseRecordState,
  ): void {
    let ownerRecords = records.get(owner.namespaceDigest);
    if (!ownerRecords) {
      ownerRecords = new Map<string, LeaseRecordState>();
      records.set(owner.namespaceDigest, ownerRecords);
    }
    ownerRecords.set(key, record);
    recordCount += 1;
  }

  function nextSnapshot(input: Readonly<{
    key: string;
    holder: string;
    fence: bigint;
    ttlMs: number;
    reading: StoredClockReading;
  }>): StoredLeaseSnapshot {
    const deadline = deadlineFrom(input.reading, input.ttlMs);
    return freezeSnapshot({
      key: input.key,
      holder: input.holder,
      fence: input.fence,
      expiresAtMs: deadline.expiresAtMs,
      expiresAtMonotonicMs: deadline.expiresAtMonotonicMs,
      clockFingerprint: input.reading.clockFingerprint,
    });
  }

  function transitionAcquire(command: PreparedAcquire): LeaseSnapshot {
    const record = getRecord(command.owner, command.key);
    const reading = sampleClock(record, command.key);
    const current = record?.current ?? null;

    if (current !== null && isActive(current, reading)) {
      checkpoint(record as LeaseRecordState, reading);
      if (current.holder === command.holder) {
        return copySnapshot(current);
      }
      return hostFault("LEASE_HELD", safeFenceRef(current));
    }

    const historicalMaxFence = record?.historicalMaxFence ?? 0n;
    if (!isFence(historicalMaxFence) || historicalMaxFence === U64_MAX) {
      return hostFault("STORAGE_CORRUPT");
    }
    const fence = historicalMaxFence + 1n;
    const snapshot = nextSnapshot({
      key: command.key,
      holder: command.holder,
      fence,
      ttlMs: command.ttlMs,
      reading,
    });

    if (record === undefined) {
      if (recordCount >= MAX_LEASE_ROWS) {
        return hostFault("STORAGE_UNAVAILABLE");
      }
      const nextRecord: LeaseRecordState = {
        historicalMaxFence: fence,
        current: snapshot,
        lastAcceptedClock: reading,
      };
      publishNewRecord(command.owner, command.key, nextRecord);
      return copySnapshot(snapshot);
    }

    record.historicalMaxFence = fence;
    record.current = snapshot;
    checkpoint(record, reading);
    return copySnapshot(snapshot);
  }

  function transitionRenew(command: PreparedRenew): LeaseSnapshot {
    const record = getRecord(command.owner, command.key);
    const reading = sampleClock(record, command.key);
    const current = record?.current ?? null;
    if (
      record === undefined ||
      current === null ||
      !isActive(current, reading) ||
      current.holder !== command.holder ||
      current.fence !== command.fence
    ) {
      if (record !== undefined) {
        checkpoint(record, reading);
      }
      return hostFault("LEASE_LOST", safeFenceRef(current));
    }

    const snapshot = nextSnapshot({
      key: command.key,
      holder: current.holder,
      fence: current.fence,
      ttlMs: command.ttlMs,
      reading,
    });
    record.current = snapshot;
    checkpoint(record, reading);
    return copySnapshot(snapshot);
  }

  function transitionRelease(
    command: PreparedRelease,
  ): Readonly<{ key: string; holder: string; fence: bigint; released: true }> {
    const record = getRecord(command.owner, command.key);
    const reading = sampleClock(record, command.key);
    const current = record?.current ?? null;
    if (
      record === undefined ||
      current === null ||
      !isActive(current, reading) ||
      current.holder !== command.holder ||
      current.fence !== command.fence
    ) {
      if (record !== undefined) {
        checkpoint(record, reading);
      }
      return hostFault("LEASE_LOST", safeFenceRef(current));
    }

    record.current = null;
    checkpoint(record, reading);
    return copyReleaseReceipt({
      key: command.key,
      holder: command.holder,
      fence: command.fence,
    });
  }

  function transitionAssert(command: PreparedAssertion): void {
    const record = getRecord(command.owner, command.key);
    const reading = sampleClock(record, command.key);
    const current = record?.current ?? null;
    if (
      record === undefined ||
      current === null ||
      !isActive(current, reading) ||
      current.fence !== command.fence
    ) {
      if (record !== undefined) {
        checkpoint(record, reading);
      }
      return hostFault("LEASE_LOST", safeFenceRef(current));
    }
    checkpoint(record, reading);
  }

  const acquire: LeaseStorePort["acquire"] = Object.freeze((command) => {
    let prepared: PreparedAcquire;
    try {
      prepared = prepareAcquire(command);
    } catch (error) {
      return Promise.reject(normalizePublicFailure(error));
    }
    try {
      return Promise.resolve(runGate(() => transitionAcquire(prepared)));
    } catch (error) {
      return Promise.reject(normalizePublicFailure(error));
    }
  });

  const renew: LeaseStorePort["renew"] = Object.freeze((command) => {
    let prepared: PreparedRenew;
    try {
      prepared = prepareRenew(command);
    } catch (error) {
      return Promise.reject(normalizePublicFailure(error));
    }
    try {
      return Promise.resolve(runGate(() => transitionRenew(prepared)));
    } catch (error) {
      return Promise.reject(normalizePublicFailure(error));
    }
  });

  const release: LeaseStorePort["release"] = Object.freeze((command) => {
    let prepared: PreparedRelease;
    try {
      prepared = prepareRelease(command);
    } catch (error) {
      return Promise.reject(normalizePublicFailure(error));
    }
    try {
      return Promise.resolve(runGate(() => transitionRelease(prepared)));
    } catch (error) {
      return Promise.reject(normalizePublicFailure(error));
    }
  });

  const assertCurrentFence = Object.freeze((command: LeaseFenceAssertion): void => {
    let prepared: PreparedAssertion;
    try {
      prepared = prepareAssertion(command);
    } catch (error) {
      throw normalizePublicFailure(error);
    }
    try {
      runGate(() => transitionAssert(prepared));
    } catch (error) {
      throw normalizePublicFailure(error);
    }
  });

  return Object.freeze({ acquire, renew, release, assertCurrentFence });
}
