import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { createAdminError } from "../domain/errors.js";
import { canonicalExactRefBytes, validateExactRef } from "../domain/exact-ref.js";

export type AttachmentDigest = `sha256:${string}`;

export interface ExecutableAttachmentDescriptor<K extends string = string> {
  readonly ref: ExactRef<K>;
  readonly key: string;
  readonly version: string;
  readonly fingerprint: AttachmentDigest;
}

export interface AttachmentInput<K extends string, Callback> {
  readonly descriptor: ExecutableAttachmentDescriptor<K>;
  readonly callback: Callback;
}

export interface AttachmentReceipt<K extends string> {
  readonly descriptor: ExecutableAttachmentDescriptor<K>;
  readonly runtimeInstanceId: string;
  readonly receiptDigest: AttachmentDigest;
}

export interface AttachmentUseLease<K extends string, Callback> {
  readonly descriptor: ExecutableAttachmentDescriptor<K>;
  readonly runtimeInstanceId: string;
  readonly attachmentReceiptDigest: AttachmentDigest;
  readonly leaseDigest: AttachmentDigest;
  readonly callback: Callback;
}

export interface ExecutableAttachmentRegistry<K extends string, Callback> {
  attach(input: AttachmentInput<K, Callback>): AttachmentReceipt<K>;
  resolveUseLease(input: Readonly<{
    descriptor: ExecutableAttachmentDescriptor<K>;
  }>): AttachmentUseLease<K, Callback>;
  detach(input: Readonly<{
    descriptor: ExecutableAttachmentDescriptor<K>;
    expectedAttachmentReceiptDigest: AttachmentDigest;
  }>): void;
}

type AttachmentSlot<K extends string, Callback> = Readonly<{
  readonly descriptor: ExecutableAttachmentDescriptor<K>;
  readonly callback: Callback;
  readonly receipt: AttachmentReceipt<K>;
}>;

const RUNTIME_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const KEY_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]*$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const REF_KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REF_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const FACTORY_KEYS = Object.freeze(["runtimeInstanceId"] as const);
const ATTACH_KEYS = Object.freeze(["descriptor", "callback"] as const);
const RESOLVE_KEYS = Object.freeze(["descriptor"] as const);
const DETACH_KEYS = Object.freeze(["descriptor", "expectedAttachmentReceiptDigest"] as const);
const DESCRIPTOR_KEYS = Object.freeze(["ref", "key", "version", "fingerprint"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);

const SLOT_PREFIX = "prologue-admin-attachment-slot-v1\0";
const DESCRIPTOR_PREFIX = "prologue-admin-attachment-descriptor-v1\0";
const RECEIPT_PREFIX = "prologue-admin-attachment-receipt-v1\0";
const LEASE_PREFIX = "prologue-admin-attachment-use-lease-v1\0";

const textEncoder = new TextEncoder();

function rejectInput(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
}

function rejectMissing(): never {
  throw createAdminError({ code: "ATTACHMENT_MISSING" });
}

function rejectMismatch(): never {
  throw createAdminError({ code: "ATTACHMENT_MISMATCH" });
}

function rejectDuplicate(): never {
  throw createAdminError({ code: "ATTACHMENT_DUPLICATE" });
}

function rejectContractMismatch(): never {
  throw createAdminError({ code: "CONTRACT_MISMATCH" });
}

function hasUtf8Length(value: string, minimum: number, maximum: number): boolean {
  const length = textEncoder.encode(value).byteLength;
  return length >= minimum && length <= maximum;
}

function isRuntimeInstanceId(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8Length(value, 1, 256) &&
    RUNTIME_ID_PATTERN.test(value);
}

function isAttachmentKey(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8Length(value, 1, 128) &&
    KEY_VERSION_PATTERN.test(value);
}

function isAttachmentVersion(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8Length(value, 1, 64) &&
    KEY_VERSION_PATTERN.test(value);
}

function isAttachmentDigest(value: unknown): value is AttachmentDigest {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function hasOnlyExpectedStringKeys(
  keys: readonly PropertyKey[],
  expected: readonly string[],
): boolean {
  if (keys.length !== expected.length) {
    return false;
  }
  for (const key of keys) {
    if (typeof key !== "string" || !expected.includes(key)) {
      return false;
    }
  }
  return true;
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

    const ownKeys = Reflect.ownKeys(input);
    if (!hasOnlyExpectedStringKeys(ownKeys, expectedKeys)) {
      return undefined;
    }

    const values: unknown[] = [];
    for (const expectedKey of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, expectedKey);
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

function frame(bytes: Uint8Array): Uint8Array {
  const length = bytes.byteLength;
  const out = new Uint8Array(4 + length);
  out[0] = (length >>> 24) & 0xff;
  out[1] = (length >>> 16) & 0xff;
  out[2] = (length >>> 8) & 0xff;
  out[3] = length & 0xff;
  out.set(bytes, 4);
  return out;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) {
    total += part.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function utf8(value: string): Uint8Array {
  return textEncoder.encode(value);
}

function bytesToLowerHex(bytes: Uint8Array): string {
  let output = "";
  for (const byte of bytes) {
    output += byte.toString(16).padStart(2, "0");
  }
  return output;
}

function freezeExactRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({
    kind: ref.kind,
    id: ref.id,
    revision: ref.revision,
  });
}

function freezeDescriptor<K extends string>(
  descriptor: ExecutableAttachmentDescriptor<K>,
): ExecutableAttachmentDescriptor<K> {
  return Object.freeze({
    ref: freezeExactRef(descriptor.ref),
    key: descriptor.key,
    version: descriptor.version,
    fingerprint: descriptor.fingerprint,
  });
}

function freezeReceipt<K extends string>(
  receipt: AttachmentReceipt<K>,
): AttachmentReceipt<K> {
  return Object.freeze({
    descriptor: freezeDescriptor(receipt.descriptor),
    runtimeInstanceId: receipt.runtimeInstanceId,
    receiptDigest: receipt.receiptDigest,
  });
}

function freezeLease<K extends string, Callback>(
  lease: AttachmentUseLease<K, Callback>,
): AttachmentUseLease<K, Callback> {
  return Object.freeze({
    descriptor: freezeDescriptor(lease.descriptor),
    runtimeInstanceId: lease.runtimeInstanceId,
    attachmentReceiptDigest: lease.attachmentReceiptDigest,
    leaseDigest: lease.leaseDigest,
    callback: lease.callback,
  });
}

function isExactRefKind(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8Length(value, 1, 64) &&
    REF_KIND_PATTERN.test(value);
}

function isExactRefId(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8Length(value, 1, 256) &&
    REF_ID_PATTERN.test(value);
}

function isExactRefRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 2_147_483_647;
}

/**
 * Closed-validate raw ref before any accepted primitive call.
 * expectedKind comes only from own enumerable string data property (no getter eval).
 * Returns undefined for ordinary bad user input (caller maps to ADMIN_INPUT_INVALID).
 */
function readClosedExactRefParts(
  ref: unknown,
): Readonly<{ kind: string; id: string; revision: number }> | undefined {
  if (typeof ref !== "object" || ref === null) {
    return undefined;
  }

  try {
    if (Object.getPrototypeOf(ref) !== Object.prototype) {
      return undefined;
    }

    const ownKeys = Reflect.ownKeys(ref);
    if (!hasOnlyExpectedStringKeys(ownKeys, REF_KEYS)) {
      return undefined;
    }

    const kindDescriptor = Object.getOwnPropertyDescriptor(ref, "kind");
    const idDescriptor = Object.getOwnPropertyDescriptor(ref, "id");
    const revisionDescriptor = Object.getOwnPropertyDescriptor(ref, "revision");
    if (
      !kindDescriptor || !("value" in kindDescriptor) || kindDescriptor.enumerable !== true ||
      !idDescriptor || !("value" in idDescriptor) || idDescriptor.enumerable !== true ||
      !revisionDescriptor || !("value" in revisionDescriptor) ||
      revisionDescriptor.enumerable !== true
    ) {
      return undefined;
    }

    const kind = kindDescriptor.value;
    const id = idDescriptor.value;
    const revision = revisionDescriptor.value;
    if (!isExactRefKind(kind) || !isExactRefId(id) || !isExactRefRevision(revision)) {
      return undefined;
    }

    return Object.freeze({ kind, id, revision });
  } catch {
    return undefined;
  }
}

/**
 * After closed user-input validation, accepted validateExactRef must succeed and
 * return a closed frozen ExactRef whose values are byte/value-exact to the
 * pre-validated parts. Any throw, trap, extra key, accessor, unfrozen object,
 * or value drift is CONTRACT_MISMATCH. Never inspect thrown values with `in` /
 * `.code`. Returns this wrapper's own frozen detached copy — never re-read the
 * primitive object afterward.
 */
function safeValidateExactRef<K extends string>(
  ref: unknown,
  expectedParts: Readonly<{ kind: K; id: string; revision: number }>,
): ExactRef<K> {
  try {
    const validated: unknown = validateExactRef(ref, expectedParts.kind);
    if (typeof validated !== "object" || validated === null) {
      return rejectContractMismatch();
    }
    if (Object.getPrototypeOf(validated) !== Object.prototype) {
      return rejectContractMismatch();
    }
    if (!Object.isFrozen(validated)) {
      return rejectContractMismatch();
    }

    const ownKeys = Reflect.ownKeys(validated);
    if (!hasOnlyExpectedStringKeys(ownKeys, REF_KEYS)) {
      return rejectContractMismatch();
    }

    const kindDescriptor = Object.getOwnPropertyDescriptor(validated, "kind");
    const idDescriptor = Object.getOwnPropertyDescriptor(validated, "id");
    const revisionDescriptor = Object.getOwnPropertyDescriptor(validated, "revision");
    if (
      !kindDescriptor || !("value" in kindDescriptor) || kindDescriptor.enumerable !== true ||
      !idDescriptor || !("value" in idDescriptor) || idDescriptor.enumerable !== true ||
      !revisionDescriptor || !("value" in revisionDescriptor) ||
      revisionDescriptor.enumerable !== true
    ) {
      return rejectContractMismatch();
    }

    const kind = kindDescriptor.value;
    const id = idDescriptor.value;
    const revision = revisionDescriptor.value;
    if (
      kind !== expectedParts.kind ||
      id !== expectedParts.id ||
      revision !== expectedParts.revision
    ) {
      return rejectContractMismatch();
    }
    if (!isExactRefKind(kind) || !isExactRefId(id) || !isExactRefRevision(revision)) {
      return rejectContractMismatch();
    }

    return Object.freeze({
      kind: expectedParts.kind,
      id: expectedParts.id,
      revision: expectedParts.revision,
    });
  } catch {
    return rejectContractMismatch();
  }
}

function isTrueUint8Array(value: unknown): value is Uint8Array {
  return value instanceof Uint8Array && value.constructor === Uint8Array;
}

/**
 * Accepted canonicalExactRefBytes wrapper: unexpected throw or non-Uint8Array
 * result → CONTRACT_MISMATCH without raw cause.
 */
function safeCanonicalExactRefBytes<K extends string>(
  ref: ExactRef<K>,
  expectedKind: K,
): Uint8Array {
  try {
    const bytes = canonicalExactRefBytes(ref, expectedKind);
    if (!isTrueUint8Array(bytes) || bytes.byteLength < 1) {
      return rejectContractMismatch();
    }
    return bytes;
  } catch {
    return rejectContractMismatch();
  }
}

/**
 * Accepted sha256Digest wrapper: unexpected throw or non exact lowercase
 * sha256:<64 hex> → CONTRACT_MISMATCH without raw cause.
 */
function safeSha256Digest(input: Uint8Array): AttachmentDigest {
  try {
    const digest = sha256Digest(input);
    if (typeof digest !== "string" || !DIGEST_PATTERN.test(digest)) {
      return rejectContractMismatch();
    }
    return digest;
  } catch {
    return rejectContractMismatch();
  }
}

function validateAndCopyDescriptor<K extends string>(
  input: unknown,
): ExecutableAttachmentDescriptor<K> {
  const values = readExactDataValues(input, DESCRIPTOR_KEYS);
  if (!values) {
    return rejectInput();
  }

  const rawRef = values[0];
  const key = values[1];
  const version = values[2];
  const fingerprint = values[3];

  const parts = readClosedExactRefParts(rawRef);
  if (parts === undefined) {
    return rejectInput();
  }

  const detachedRef = safeValidateExactRef(rawRef, {
    kind: parts.kind as K,
    id: parts.id,
    revision: parts.revision,
  });

  if (!isAttachmentKey(key) || !isAttachmentVersion(version) || !isAttachmentDigest(fingerprint)) {
    return rejectInput();
  }

  return freezeDescriptor({
    ref: detachedRef,
    key,
    version,
    fingerprint,
  });
}

function buildSlotKeyBytes<K extends string>(
  descriptor: ExecutableAttachmentDescriptor<K>,
): Uint8Array {
  return concatBytes([
    utf8(SLOT_PREFIX),
    frame(safeCanonicalExactRefBytes(descriptor.ref, descriptor.ref.kind)),
    frame(utf8(descriptor.key)),
  ]);
}

function buildDescriptorBytes<K extends string>(
  descriptor: ExecutableAttachmentDescriptor<K>,
): Uint8Array {
  return concatBytes([
    utf8(DESCRIPTOR_PREFIX),
    frame(safeCanonicalExactRefBytes(descriptor.ref, descriptor.ref.kind)),
    frame(utf8(descriptor.key)),
    frame(utf8(descriptor.version)),
    frame(utf8(descriptor.fingerprint)),
  ]);
}

function buildReceiptDigest(
  runtimeInstanceId: string,
  generation: bigint,
  descriptorBytes: Uint8Array,
): AttachmentDigest {
  return safeSha256Digest(concatBytes([
    utf8(RECEIPT_PREFIX),
    frame(utf8(runtimeInstanceId)),
    frame(utf8(generation.toString(10))),
    frame(descriptorBytes),
  ]));
}

function buildLeaseDigest(
  runtimeInstanceId: string,
  attachmentReceiptDigest: AttachmentDigest,
  leaseSequence: bigint,
  descriptorBytes: Uint8Array,
): AttachmentDigest {
  return safeSha256Digest(concatBytes([
    utf8(LEASE_PREFIX),
    frame(utf8(runtimeInstanceId)),
    frame(utf8(attachmentReceiptDigest)),
    frame(utf8(leaseSequence.toString(10))),
    frame(descriptorBytes),
  ]));
}

function descriptorsExactMatch<K extends string>(
  left: ExecutableAttachmentDescriptor<K>,
  right: ExecutableAttachmentDescriptor<K>,
): boolean {
  return left.ref.kind === right.ref.kind &&
    left.ref.id === right.ref.id &&
    left.ref.revision === right.ref.revision &&
    left.key === right.key &&
    left.version === right.version &&
    left.fingerprint === right.fingerprint;
}

function versionFingerprintMatch<K extends string>(
  left: ExecutableAttachmentDescriptor<K>,
  right: ExecutableAttachmentDescriptor<K>,
): boolean {
  return left.version === right.version && left.fingerprint === right.fingerprint;
}

/**
 * Process-local executable attachment registry: durable definitions keep only
 * full descriptors; opaque callbacks remain in the current Runtime process.
 */
export function createExecutableAttachmentRegistry<K extends string, Callback>(
  options: Readonly<{ runtimeInstanceId: string }>,
): ExecutableAttachmentRegistry<K, Callback> {
  const optionValues = readExactDataValues(options, FACTORY_KEYS);
  if (!optionValues) {
    return rejectInput();
  }
  const runtimeInstanceId = optionValues[0];
  if (!isRuntimeInstanceId(runtimeInstanceId)) {
    return rejectInput();
  }

  const slots = new Map<string, AttachmentSlot<K, Callback>>();
  let nextAttachmentGeneration = 1n;
  let nextLeaseSequence = 1n;

  const attach = (input: AttachmentInput<K, Callback>): AttachmentReceipt<K> => {
    const values = readExactDataValues(input, ATTACH_KEYS);
    if (!values) {
      return rejectInput();
    }

    const descriptor = validateAndCopyDescriptor<K>(values[0]);
    const callback = values[1];
    if (
      typeof callback !== "function" &&
      (typeof callback !== "object" || Object.is(callback, null))
    ) {
      return rejectInput();
    }

    const slotKey = bytesToLowerHex(buildSlotKeyBytes(descriptor));
    const existing = slots.get(slotKey);

    if (existing === undefined) {
      const generation = nextAttachmentGeneration;
      const descriptorBytes = buildDescriptorBytes(descriptor);
      const receiptDigest = buildReceiptDigest(runtimeInstanceId, generation, descriptorBytes);
      const receipt = freezeReceipt({
        descriptor: freezeDescriptor(descriptor),
        runtimeInstanceId,
        receiptDigest,
      });
      const slot: AttachmentSlot<K, Callback> = Object.freeze({
        descriptor: freezeDescriptor(descriptor),
        callback: callback as Callback,
        receipt,
      });
      slots.set(slotKey, slot);
      nextAttachmentGeneration = generation + 1n;
      return freezeReceipt(receipt);
    }

    if (!versionFingerprintMatch(existing.descriptor, descriptor)) {
      return rejectMismatch();
    }

    if (!descriptorsExactMatch(existing.descriptor, descriptor)) {
      return rejectMismatch();
    }

    if (Object.is(callback, existing.callback)) {
      return freezeReceipt(existing.receipt);
    }

    return rejectDuplicate();
  };

  const resolveUseLease = (
    input: Readonly<{ descriptor: ExecutableAttachmentDescriptor<K> }>,
  ): AttachmentUseLease<K, Callback> => {
    const values = readExactDataValues(input, RESOLVE_KEYS);
    if (!values) {
      return rejectInput();
    }

    const descriptor = validateAndCopyDescriptor<K>(values[0]);
    const slotKey = bytesToLowerHex(buildSlotKeyBytes(descriptor));
    const existing = slots.get(slotKey);

    if (existing === undefined) {
      return rejectMissing();
    }

    if (!versionFingerprintMatch(existing.descriptor, descriptor) ||
      !descriptorsExactMatch(existing.descriptor, descriptor)) {
      return rejectMismatch();
    }

    const leaseSequence = nextLeaseSequence;
    const descriptorBytes = buildDescriptorBytes(descriptor);
    const leaseDigest = buildLeaseDigest(
      runtimeInstanceId,
      existing.receipt.receiptDigest,
      leaseSequence,
      descriptorBytes,
    );
    const lease = freezeLease({
      descriptor: freezeDescriptor(existing.descriptor),
      runtimeInstanceId,
      attachmentReceiptDigest: existing.receipt.receiptDigest,
      leaseDigest,
      callback: existing.callback,
    });
    nextLeaseSequence = leaseSequence + 1n;
    return lease;
  };

  const detach = (
    input: Readonly<{
      descriptor: ExecutableAttachmentDescriptor<K>;
      expectedAttachmentReceiptDigest: AttachmentDigest;
    }>,
  ): void => {
    const values = readExactDataValues(input, DETACH_KEYS);
    if (!values) {
      return rejectInput();
    }

    const descriptor = validateAndCopyDescriptor<K>(values[0]);
    const expectedAttachmentReceiptDigest = values[1];
    if (!isAttachmentDigest(expectedAttachmentReceiptDigest)) {
      return rejectInput();
    }

    const slotKey = bytesToLowerHex(buildSlotKeyBytes(descriptor));
    const existing = slots.get(slotKey);

    if (existing === undefined) {
      return rejectMissing();
    }

    if (
      !versionFingerprintMatch(existing.descriptor, descriptor) ||
      !descriptorsExactMatch(existing.descriptor, descriptor) ||
      existing.receipt.receiptDigest !== expectedAttachmentReceiptDigest
    ) {
      return rejectMismatch();
    }

    slots.delete(slotKey);
  };

  return Object.freeze({
    attach,
    resolveUseLease,
    detach,
  });
}
