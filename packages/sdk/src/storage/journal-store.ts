import { deriveOwnerNamespaceDigest } from "../kernel/identity.js";
import { sha256Digest } from "../kernel/sha256.js";
import { createRuntimeHostError } from "../kernel/runtime-error.js";
import type { RuntimeHostErrorCode } from "../kernel/runtime-error.js";
import type {
  JournalAppendIdentity,
  JournalAppendInspection,
  JournalAppendReceipt,
  JournalStorePort,
} from "../kernel/store.js";
import type { LeaseFenceValidator } from "./lease-store.js";

export interface JournalStoreKernelOptions {
  readonly assertCurrentFence?: LeaseFenceValidator;
}

const U64_MAX = 18_446_744_073_709_551_615n;
const EXHAUSTED_OFFSET = U64_MAX + 1n;
const MAX_STREAM_ROWS = 4_096;
const MAX_ENTRY_ROWS = 8_192;
const MAX_PRIVATE_BYTES = 67_108_864;
const MAX_PAGE_BYTES = 8_388_608;
const MAX_ENTRY_BYTES = 1_048_576;
const STREAM_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const SAFE_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const TEXT_ENCODER = new TextEncoder();

const PUBLIC_ERROR_CODES = [
  "RUNTIME_OPTIONS_INVALID",
  "STORAGE_CORRUPT",
  "STORAGE_UNAVAILABLE",
  "SEQUENCE_CONFLICT",
  "IDEMPOTENCY_CONFLICT",
  "LEASE_LOST",
  "CLOCK_UNSAFE",
] as const satisfies readonly RuntimeHostErrorCode[];

const VALIDATOR_ERROR_CODES = [
  "LEASE_LOST",
  "CLOCK_UNSAFE",
  "STORAGE_CORRUPT",
  "STORAGE_UNAVAILABLE",
] as const satisfies readonly RuntimeHostErrorCode[];

interface PreparedOwner {
  readonly scope: Readonly<{
    appId: string;
    ownerSubjectId: string;
  }>;
  readonly namespaceDigest: `sha256:${string}`;
}

interface PreparedAppend {
  readonly owner: PreparedOwner;
  readonly streamKey: string;
  readonly expectedPhysicalOffset: bigint;
  readonly bytes: Uint8Array;
  readonly leaseFence?: bigint;
  readonly identity?: JournalAppendIdentity;
}

interface PreparedInspection {
  readonly owner: PreparedOwner;
  readonly streamKey: string;
  readonly identity: JournalAppendIdentity;
}

interface PreparedRead {
  readonly owner: PreparedOwner;
  readonly streamKey: string;
  readonly afterPhysicalOffset?: bigint;
  readonly limit: number;
}

interface JournalEntryState {
  readonly physicalOffset: bigint;
  readonly bytes: Uint8Array;
  readonly digest: `sha256:${string}`;
}

interface JournalIdentityState {
  readonly inputFingerprint: `sha256:${string}`;
  readonly expectedPhysicalOffset: bigint;
  readonly bytesDigest: `sha256:${string}`;
  readonly receipt: JournalAppendReceipt;
}

interface JournalStreamState {
  nextPhysicalOffset: bigint;
  readonly entries: Map<bigint, JournalEntryState>;
  readonly identities: Map<string, JournalIdentityState>;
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

function isStreamKey(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 256) &&
    STREAM_KEY_PATTERN.test(value);
}

function isOffset(value: unknown): value is bigint {
  return typeof value === "bigint" && value >= 0n && value <= U64_MAX;
}

function isLimit(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 200;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function prepareIdentity(value: unknown): JournalAppendIdentity {
  const values = readClosedDataObject(value, ["idempotencyKey", "inputFingerprint"]);
  const idempotencyKey = values?.get("idempotencyKey");
  const inputFingerprint = values?.get("inputFingerprint");
  if (!isStreamKey(idempotencyKey) || !isDigest(inputFingerprint)) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  return Object.freeze({ idempotencyKey, inputFingerprint });
}

function isSafeRef(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 256) &&
    SAFE_REF_PATTERN.test(value);
}

function isExactUint8Array(value: unknown): value is Uint8Array {
  if (!(value instanceof Uint8Array)) {
    return false;
  }
  try {
    return Object.getPrototypeOf(value) === Uint8Array.prototype;
  } catch {
    return false;
  }
}

function copyBytes(value: unknown): Uint8Array | undefined {
  if (!isExactUint8Array(value)) {
    return undefined;
  }
  try {
    const copied = new Uint8Array(value);
    if (copied.byteLength < 1 || copied.byteLength > MAX_ENTRY_BYTES) {
      return undefined;
    }
    return copied;
  } catch {
    return undefined;
  }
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
  return Object.freeze({
    scope: Object.freeze({ appId, ownerSubjectId }),
    namespaceDigest,
  });
}

function prepareAppend(input: unknown): PreparedAppend {
  const values = readClosedDataObject(
    input,
    ["owner", "streamKey", "expectedPhysicalOffset", "bytes"],
    ["leaseFence", "identity"],
  );
  const owner = prepareOwner(values?.get("owner"));
  const streamKey = values?.get("streamKey");
  const expectedPhysicalOffset = values?.get("expectedPhysicalOffset");
  const bytes = copyBytes(values?.get("bytes"));
  const hasLeaseFence = values?.has("leaseFence") ?? false;
  const leaseFence = values?.get("leaseFence");
  const hasIdentity = values?.has("identity") ?? false;
  if (
    !isStreamKey(streamKey) ||
    !isOffset(expectedPhysicalOffset) ||
    !bytes ||
    (hasLeaseFence && !isOffset(leaseFence))
  ) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }

  const prepared: {
    owner: PreparedOwner;
    streamKey: string;
    expectedPhysicalOffset: bigint;
    bytes: Uint8Array;
    leaseFence?: bigint;
    identity?: JournalAppendIdentity;
  } = { owner, streamKey, expectedPhysicalOffset, bytes };
  if (hasLeaseFence) {
    prepared.leaseFence = leaseFence as bigint;
  }
  if (hasIdentity) {
    prepared.identity = prepareIdentity(values?.get("identity"));
  }
  return Object.freeze(prepared);
}

function prepareInspection(input: unknown): PreparedInspection {
  const values = readClosedDataObject(input, ["owner", "streamKey", "identity"]);
  const owner = prepareOwner(values?.get("owner"));
  const streamKey = values?.get("streamKey");
  if (!isStreamKey(streamKey)) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  return Object.freeze({ owner, streamKey, identity: prepareIdentity(values?.get("identity")) });
}

function prepareRead(input: unknown): PreparedRead {
  const values = readClosedDataObject(input, ["owner", "streamKey", "limit"], ["afterPhysicalOffset"]);
  const owner = prepareOwner(values?.get("owner"));
  const streamKey = values?.get("streamKey");
  const limit = values?.get("limit");
  const hasAfterPhysicalOffset = values?.has("afterPhysicalOffset") ?? false;
  const afterPhysicalOffset = values?.get("afterPhysicalOffset");
  if (
    !isStreamKey(streamKey) ||
    !isLimit(limit) ||
    (hasAfterPhysicalOffset && !isOffset(afterPhysicalOffset))
  ) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }

  const prepared: {
    owner: PreparedOwner;
    streamKey: string;
    afterPhysicalOffset?: bigint;
    limit: number;
  } = { owner, streamKey, limit };
  if (hasAfterPhysicalOffset) {
    prepared.afterPhysicalOffset = afterPhysicalOffset as bigint;
  }
  return Object.freeze(prepared);
}

function isPublicErrorCode(value: unknown): value is RuntimeHostErrorCode {
  return typeof value === "string" &&
    (PUBLIC_ERROR_CODES as readonly string[]).includes(value);
}

function isValidatorErrorCode(value: unknown): value is RuntimeHostErrorCode {
  return typeof value === "string" &&
    (VALIDATOR_ERROR_CODES as readonly string[]).includes(value);
}

function readRecoveredError(
  value: unknown,
  isAcceptedCode: (code: unknown) => code is RuntimeHostErrorCode,
): RecoveredError | undefined {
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
      !isAcceptedCode(codeDescriptor.value) ||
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

function recreateError(recovered: RecoveredError): ReturnType<typeof createRuntimeHostError> {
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

function normalizePublicFailure(value: unknown): ReturnType<typeof createRuntimeHostError> {
  const recovered = readRecoveredError(value, isPublicErrorCode);
  return recovered ? recreateError(recovered) : createRuntimeHostError("STORAGE_UNAVAILABLE");
}

function rethrowValidatorFailure(value: unknown): never {
  const recovered = readRecoveredError(value, isValidatorErrorCode);
  if (!recovered) {
    return hostFault("STORAGE_UNAVAILABLE");
  }
  throw recreateError(recovered);
}

function assertEntryInvariant(entry: JournalEntryState, expectedOffset: bigint): void {
  if (
    entry.physicalOffset !== expectedOffset ||
    !isExactUint8Array(entry.bytes) ||
    entry.bytes.byteLength < 1 ||
    entry.bytes.byteLength > MAX_ENTRY_BYTES ||
    !isDigest(entry.digest)
  ) {
    return hostFault("STORAGE_CORRUPT");
  }
}

function sortedOffsets(entries: Map<bigint, JournalEntryState>): bigint[] {
  return Array.from(entries.keys()).sort((left, right) => left < right ? -1 : left > right ? 1 : 0);
}

function assertStreamInvariant(stream: JournalStreamState): void {
  if (
    typeof stream.nextPhysicalOffset !== "bigint" ||
    stream.nextPhysicalOffset < 0n ||
    stream.nextPhysicalOffset > EXHAUSTED_OFFSET ||
    !(stream.entries instanceof Map) ||
    !(stream.identities instanceof Map) ||
    stream.identities.size > stream.entries.size
  ) {
    return hostFault("STORAGE_CORRUPT");
  }

  let expectedOffset = 0n;
  for (const offset of sortedOffsets(stream.entries)) {
    const entry = stream.entries.get(offset);
    if (!entry || offset !== expectedOffset) {
      return hostFault("STORAGE_CORRUPT");
    }
    assertEntryInvariant(entry, expectedOffset);
    expectedOffset = expectedOffset === U64_MAX ? EXHAUSTED_OFFSET : expectedOffset + 1n;
  }
  if (expectedOffset !== stream.nextPhysicalOffset) {
    return hostFault("STORAGE_CORRUPT");
  }
  for (const [key, identity] of stream.identities) {
    assertIdentityInvariant(stream, key, identity);
  }
}

function assertAppendStreamInvariant(stream: JournalStreamState): void {
  if (
    typeof stream.nextPhysicalOffset !== "bigint" ||
    stream.nextPhysicalOffset < 0n ||
    stream.nextPhysicalOffset > EXHAUSTED_OFFSET ||
    !(stream.entries instanceof Map) ||
    !(stream.identities instanceof Map) ||
    stream.identities.size > stream.entries.size
  ) {
    return hostFault("STORAGE_CORRUPT");
  }
  if (
    stream.nextPhysicalOffset === U64_MAX ||
    stream.nextPhysicalOffset === EXHAUSTED_OFFSET
  ) {
    return;
  }
  if (BigInt(stream.entries.size) !== stream.nextPhysicalOffset) {
    return hostFault("STORAGE_CORRUPT");
  }
  if (stream.nextPhysicalOffset === 0n) {
    return;
  }
  const previousOffset = stream.nextPhysicalOffset - 1n;
  const previousEntry = stream.entries.get(previousOffset);
  if (!previousEntry) {
    return hostFault("STORAGE_CORRUPT");
  }
  assertEntryInvariant(previousEntry, previousOffset);
}

function freshReceipt(
  streamKey: string,
  physicalOffset: bigint,
  digest: `sha256:${string}`,
  leaseFence?: bigint,
): JournalAppendReceipt {
  return Object.freeze({
    streamKey,
    physicalOffset,
    digest,
    ...(leaseFence === undefined ? {} : { leaseFence }),
  });
}

function assertIdentityInvariant(
  stream: JournalStreamState,
  key: string,
  identity: JournalIdentityState,
): JournalAppendReceipt {
  if (
    !isStreamKey(key) ||
    !isDigest(identity.inputFingerprint) ||
    !isOffset(identity.expectedPhysicalOffset) ||
    !isDigest(identity.bytesDigest) ||
    identity.receipt.physicalOffset !== identity.expectedPhysicalOffset ||
    identity.receipt.digest !== identity.bytesDigest ||
    (identity.receipt.leaseFence !== undefined && !isOffset(identity.receipt.leaseFence))
  ) {
    return hostFault("STORAGE_CORRUPT");
  }
  const entry = stream.entries.get(identity.expectedPhysicalOffset);
  if (!entry) {
    return hostFault("STORAGE_CORRUPT");
  }
  assertEntryInvariant(entry, identity.expectedPhysicalOffset);
  if (entry.digest !== identity.bytesDigest || sha256Digest(entry.bytes) !== identity.bytesDigest) {
    return hostFault("STORAGE_CORRUPT");
  }
  return freshReceipt(
    identity.receipt.streamKey,
    identity.receipt.physicalOffset,
    identity.bytesDigest,
    identity.receipt.leaseFence,
  );
}

function emptyPage(): Readonly<{
  entries: readonly Readonly<{ physicalOffset: bigint; bytes: Uint8Array; digest: string }>[];
  end: boolean;
}> {
  return Object.freeze({ entries: Object.freeze([]), end: true });
}

export function createJournalStoreKernel(
  input: Readonly<JournalStoreKernelOptions>,
): JournalStorePort {
  const optionValues = readClosedDataObject(input, [], ["assertCurrentFence"]);
  if (!optionValues) {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  const hasFenceValidator = optionValues.has("assertCurrentFence");
  const optionValidator = optionValues.get("assertCurrentFence");
  if (hasFenceValidator && typeof optionValidator !== "function") {
    return hostFault("RUNTIME_OPTIONS_INVALID");
  }
  const assertCurrentFence = hasFenceValidator ? optionValidator as LeaseFenceValidator : undefined;

  const streams = new Map<`sha256:${string}`, Map<string, JournalStreamState>>();
  let streamCount = 0;
  let entryCount = 0;
  let privateByteCount = 0;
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

  function getStream(owner: PreparedOwner, streamKey: string): JournalStreamState | undefined {
    return streams.get(owner.namespaceDigest)?.get(streamKey);
  }

  function assertCounters(): void {
    if (
      !Number.isInteger(streamCount) || streamCount < 0 || streamCount > MAX_STREAM_ROWS ||
      !Number.isInteger(entryCount) || entryCount < 0 || entryCount > MAX_ENTRY_ROWS ||
      !Number.isInteger(privateByteCount) || privateByteCount < 0 || privateByteCount > MAX_PRIVATE_BYTES
    ) {
      return hostFault("STORAGE_CORRUPT");
    }
  }

  function assertFence(command: PreparedAppend): void {
    if (command.leaseFence === undefined) {
      return;
    }
    if (!assertCurrentFence) {
      return hostFault("LEASE_LOST");
    }
    try {
      assertCurrentFence(Object.freeze({
        owner: command.owner.scope,
        key: command.streamKey,
        fence: command.leaseFence,
      }));
    } catch (error) {
      return rethrowValidatorFailure(error);
    }
  }

  function transitionAppend(command: PreparedAppend): Readonly<{
    streamKey: string;
    physicalOffset: bigint;
    digest: string;
    leaseFence?: bigint;
  }> {
    const stream = getStream(command.owner, command.streamKey);
    const commandDigest = sha256Digest(command.bytes);
    if (!isDigest(commandDigest)) {
      return hostFault("STORAGE_CORRUPT");
    }
    if (command.identity && stream) {
      const retained = stream.identities.get(command.identity.idempotencyKey);
      if (retained) {
        const receipt = assertIdentityInvariant(stream, command.identity.idempotencyKey, retained);
        if (retained.inputFingerprint !== command.identity.inputFingerprint) {
          return hostFault("IDEMPOTENCY_CONFLICT");
        }
        if (
          retained.expectedPhysicalOffset !== command.expectedPhysicalOffset ||
          retained.bytesDigest !== commandDigest ||
          receipt.streamKey !== command.streamKey
        ) {
          return hostFault("STORAGE_CORRUPT");
        }
        return receipt;
      }
    }

    assertFence(command);
    const nextOffset = stream?.nextPhysicalOffset ?? 0n;
    if (stream) {
      assertAppendStreamInvariant(stream);
    }
    if (nextOffset === EXHAUSTED_OFFSET) {
      return hostFault("SEQUENCE_CONFLICT", "journal-exhausted");
    }
    if (command.expectedPhysicalOffset !== nextOffset) {
      return hostFault("SEQUENCE_CONFLICT", `journal-next:${nextOffset.toString(10)}`);
    }

    assertCounters();
    if (stream === undefined && streamCount >= MAX_STREAM_ROWS) {
      return hostFault("STORAGE_UNAVAILABLE");
    }
    if (entryCount >= MAX_ENTRY_ROWS || privateByteCount + command.bytes.byteLength > MAX_PRIVATE_BYTES) {
      return hostFault("STORAGE_UNAVAILABLE");
    }

    const digest = commandDigest;
    const nextPhysicalOffset = nextOffset === U64_MAX ? EXHAUSTED_OFFSET : nextOffset + 1n;
    const entry: JournalEntryState = Object.freeze({
      physicalOffset: nextOffset,
      bytes: command.bytes,
      digest,
    });

    if (stream) {
      stream.entries.set(nextOffset, entry);
      stream.nextPhysicalOffset = nextPhysicalOffset;
    } else {
      const nextEntries = new Map<bigint, JournalEntryState>();
      nextEntries.set(nextOffset, entry);
      const nextStream: JournalStreamState = {
        nextPhysicalOffset,
        entries: nextEntries,
        identities: new Map<string, JournalIdentityState>(),
      };
      let ownerStreams = streams.get(command.owner.namespaceDigest);
      if (!ownerStreams) {
        ownerStreams = new Map<string, JournalStreamState>();
        streams.set(command.owner.namespaceDigest, ownerStreams);
      }
      ownerStreams.set(command.streamKey, nextStream);
      streamCount += 1;
    }
    const committedStream = getStream(command.owner, command.streamKey);
    if (!committedStream) {
      return hostFault("STORAGE_CORRUPT");
    }
    const receipt = freshReceipt(command.streamKey, nextOffset, digest, command.leaseFence);
    if (command.identity) {
      committedStream.identities.set(command.identity.idempotencyKey, Object.freeze({
        inputFingerprint: command.identity.inputFingerprint,
        expectedPhysicalOffset: nextOffset,
        bytesDigest: digest,
        receipt,
      }));
    }
    entryCount += 1;
    privateByteCount += command.bytes.byteLength;
    return receipt;
  }

  function transitionInspection(command: PreparedInspection): JournalAppendInspection {
    const stream = getStream(command.owner, command.streamKey);
    if (!stream) {
      return Object.freeze({ kind: "absent" });
    }
    assertStreamInvariant(stream);
    const retained = stream.identities.get(command.identity.idempotencyKey);
    if (!retained) {
      return Object.freeze({ kind: "absent" });
    }
    const receipt = assertIdentityInvariant(stream, command.identity.idempotencyKey, retained);
    if (receipt.streamKey !== command.streamKey) {
      return hostFault("STORAGE_CORRUPT");
    }
    if (retained.inputFingerprint !== command.identity.inputFingerprint) {
      return Object.freeze({ kind: "conflict" });
    }
    return Object.freeze({ kind: "committed", receipt });
  }

  function transitionRead(command: PreparedRead): Readonly<{
    entries: readonly Readonly<{ physicalOffset: bigint; bytes: Uint8Array; digest: string }>[];
    end: boolean;
  }> {
    if (command.afterPhysicalOffset === U64_MAX) {
      return emptyPage();
    }

    const stream = getStream(command.owner, command.streamKey);
    if (!stream) {
      return emptyPage();
    }
    assertStreamInvariant(stream);
    const startOffset = command.afterPhysicalOffset === undefined ? 0n : command.afterPhysicalOffset + 1n;
    const offsets = sortedOffsets(stream.entries);
    const entries: Readonly<{ physicalOffset: bigint; bytes: Uint8Array; digest: string }>[] = [];
    let totalBytes = 0;
    let index = 0;

    while (index < offsets.length && (offsets[index] as bigint) < startOffset) {
      index += 1;
    }
    while (index < offsets.length && entries.length < command.limit) {
      const offset = offsets[index] as bigint;
      const entry = stream.entries.get(offset);
      if (!entry) {
        return hostFault("STORAGE_CORRUPT");
      }
      assertEntryInvariant(entry, offset);
      if (sha256Digest(entry.bytes) !== entry.digest) {
        return hostFault("STORAGE_CORRUPT");
      }
      if (totalBytes + entry.bytes.byteLength > MAX_PAGE_BYTES) {
        break;
      }
      entries.push(Object.freeze({
        physicalOffset: entry.physicalOffset,
        bytes: new Uint8Array(entry.bytes),
        digest: entry.digest,
      }));
      totalBytes += entry.bytes.byteLength;
      index += 1;
    }

    return Object.freeze({
      entries: Object.freeze(entries),
      end: index >= offsets.length,
    });
  }

  const append: JournalStorePort["append"] = Object.freeze((command) => {
    let prepared: PreparedAppend;
    try {
      prepared = prepareAppend(command);
    } catch (error) {
      return Promise.reject(normalizePublicFailure(error));
    }
    try {
      return Promise.resolve(runGate(() => transitionAppend(prepared)));
    } catch (error) {
      return Promise.reject(normalizePublicFailure(error));
    }
  });

  const read: JournalStorePort["read"] = Object.freeze((command) => {
    let prepared: PreparedRead;
    try {
      prepared = prepareRead(command);
    } catch (error) {
      return Promise.reject(normalizePublicFailure(error));
    }
    try {
      return Promise.resolve(runGate(() => transitionRead(prepared)));
    } catch (error) {
      return Promise.reject(normalizePublicFailure(error));
    }
  });

  const inspectAppend: JournalStorePort["inspectAppend"] = Object.freeze((command) => {
    let prepared: PreparedInspection;
    try {
      prepared = prepareInspection(command);
    } catch (error) {
      return Promise.reject(normalizePublicFailure(error));
    }
    try {
      return Promise.resolve(runGate(() => transitionInspection(prepared)));
    } catch (error) {
      return Promise.reject(normalizePublicFailure(error));
    }
  });

  return Object.freeze({ append, inspectAppend, read });
}
