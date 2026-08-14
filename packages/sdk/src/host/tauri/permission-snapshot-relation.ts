import type {
  CanonicalStoreCodec,
  CanonicalStoreData,
  ClockPort,
  ClockReading,
  ExactRef,
  OwnerScope,
  StoreCommit,
  StoreCommitReceipt,
} from "../contract.js";
import { createRuntimeHostError } from "../errors.js";
import type { RuntimeHostError } from "../errors.js";
import { validateClockReading } from "../../kernel/clock.js";
import type { TauriBridge } from "./bridge.js";
import type {
  PermissionSnapshotRelationPort,
  PermissionSnapshotRelationPublicationV1,
  PermissionSnapshotRelationRecordV1,
  PermissionSnapshotRuleSetBindingV1,
} from "../../policy/ports/permission-snapshot-relation-port.js";
import type { PermissionRuleSetDefinitionV1 } from "../../policy/domain/rule-set.js";
import type {
  GuardedTombstoneCommitResult,
  ReferenceGuardSnapshot,
} from "../../kernel/admin/delete-policy.js";
import type { DeletePolicy } from "../../kernel/admin/commands.js";
import type { AdminStoredRecord } from "../../kernel/admin/stored-record.js";
import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import { sha256Digest } from "../../kernel/sha256.js";

export type PermissionSnapshotRelationBridge = Pick<
  TauriBridge,
  | "permissionRuleSetReferenceInspect"
  | "permissionRuleSetTombstone"
  | "permissionSnapshotGet"
  | "permissionSnapshotPublish"
>;

const PUBLISH_INPUT_KEYS = Object.freeze(["snapshotCommit", "ruleSetBindings"] as const);
const GET_INPUT_KEYS = Object.freeze(["snapshotRef", "codec"] as const);
const FACTORY_KEYS = Object.freeze([
  "clock", "requireReady", "requireCommand", "getOwner", "getBridge", "quarantine",
] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const BINDING_KEYS = Object.freeze(["ruleSetRef", "contentDigest"] as const);
const COMMIT_KEYS = Object.freeze([
  "owner", "kind", "id", "expectedRevision", "value", "codec", "idempotencyKey", "inputFingerprint",
] as const);
const RECEIPT_KEYS = Object.freeze([
  "ref", "previousRevision", "revision", "inputFingerprint", "valueDigest",
] as const);
const PUBLISH_RESPONSE_KEYS = Object.freeze(["storeReceipt", "edgeCount", "edgeSetDigest"] as const);
const GET_RESPONSE_KEYS = Object.freeze([
  "snapshot", "ruleSetBindings", "edgeCount", "edgeSetDigest",
] as const);
const SNAPSHOT_KEYS = Object.freeze(["ref", "codecId", "codecVersion", "value", "valueDigest"] as const);
const GUARD_KEYS = Object.freeze([
  "targetRef", "guardRevision", "referenceCount", "referenceSetDigest",
] as const);
const INSPECT_KEYS = Object.freeze(["targetRef", "commandFingerprint"] as const);
const TOMBSTONE_INPUT_KEYS = Object.freeze(["policy", "prepared", "commit"] as const);
const POLICIES = Object.freeze([
  "preserve_frozen_snapshot", "revoke_on_next_use", "deny_while_referenced",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const MAX_BINDINGS = 1_024;
const MAX_VALUE_BYTES = 1_048_576;
const MAX_CLONE_DEPTH = 32;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const TEXT_ENCODER = new TextEncoder();
const EDGE_SET_PREFIX = "prologue-permission-snapshot-rule-set-edge-set-v1\0";
const EXACT_REF_PREFIX = "prologue-exact-ref-v1\0";

function rejectOptions(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
}

function isPlainObject(input: unknown): input is object {
  if (typeof input !== "object" || input === null) return false;
  try {
    return Object.getPrototypeOf(input) === Object.prototype;
  } catch {
    return false;
  }
}

function readExact(input: unknown, keys: readonly string[]): readonly unknown[] | undefined {
  if (!isPlainObject(input)) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== keys.length || ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))) {
      return undefined;
    }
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

function readExactArray(input: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(input);
    if (
      ownKeys.length !== input.length + 1 ||
      ownKeys.some((key) => key !== "length" && (typeof key !== "string" || !/^(?:0|[1-9][0-9]*)$/.test(key)))
    ) {
      return undefined;
    }
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !lengthDescriptor ||
      !("value" in lengthDescriptor) ||
      lengthDescriptor.value !== input.length
    ) {
      return undefined;
    }
    const values: unknown[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (
        !descriptor ||
        !("value" in descriptor) ||
        descriptor.enumerable !== true ||
        descriptor.get !== undefined ||
        descriptor.set !== undefined
      ) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function isDigest(input: unknown): input is `sha256:${string}` {
  return typeof input === "string" && DIGEST_PATTERN.test(input);
}

function isRevision(input: unknown, minimum = 1): input is number {
  return typeof input === "number" && Number.isInteger(input) && !Object.is(input, -0) &&
    input >= minimum && input <= 2_147_483_647;
}

function copyOwner(input: unknown): OwnerScope {
  const values = readExact(input, OWNER_KEYS);
  if (!values || typeof values[0] !== "string" || typeof values[1] !== "string") return rejectOptions();
  return Object.freeze({ appId: values[0], ownerSubjectId: values[1] });
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  try {
    return validateExactRef(input, kind);
  } catch {
    return rejectOptions();
  }
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function encodeBase64(bytes: Uint8Array): string {
  let output = "";
  for (let index = 0; index < bytes.byteLength; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    output += ALPHABET[first >>> 2] ?? "";
    output += ALPHABET[((first & 0x03) << 4) | ((second ?? 0) >>> 4)] ?? "";
    output += second === undefined ? "=" : ALPHABET[((second & 0x0f) << 2) | ((third ?? 0) >>> 6)] ?? "";
    output += third === undefined ? "=" : ALPHABET[third & 0x3f] ?? "";
  }
  return output;
}

function decodeBase64(input: unknown, maximumBytes: number): Uint8Array | undefined {
  if (typeof input !== "string" || input.includes("\n") || input.includes("\r")) return undefined;
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input)) return undefined;
  const output: number[] = [];
  for (let index = 0; index < input.length; index += 4) {
    const first = ALPHABET.indexOf(input[index] ?? "");
    const second = ALPHABET.indexOf(input[index + 1] ?? "");
    const thirdCharacter = input[index + 2];
    const fourthCharacter = input[index + 3];
    const third = thirdCharacter === "=" ? 0 : ALPHABET.indexOf(thirdCharacter ?? "");
    const fourth = fourthCharacter === "=" ? 0 : ALPHABET.indexOf(fourthCharacter ?? "");
    if (first < 0 || second < 0 || third < 0 || fourth < 0) return undefined;
    output.push((first << 2) | (second >>> 4));
    if (thirdCharacter !== "=") output.push(((second & 0x0f) << 4) | (third >>> 2));
    if (fourthCharacter !== "=") output.push(((third & 0x03) << 6) | fourth);
  }
  const decoded = Uint8Array.from(output);
  return decoded.byteLength <= maximumBytes && encodeBase64(decoded) === input ? decoded : undefined;
}

function deepFreeze<T>(input: T): T {
  if (typeof input !== "object" || input === null) return input;
  if (Object.isFrozen(input)) {
    for (const key of Reflect.ownKeys(input)) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (descriptor && "value" in descriptor) deepFreeze(descriptor.value);
    }
    return input;
  }
  Object.freeze(input);
  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (descriptor && "value" in descriptor) deepFreeze(descriptor.value);
  }
  return input;
}

function copyBytes(bytes: Uint8Array): Uint8Array {
  return new Uint8Array(bytes);
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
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

function frameBytes(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(4 + bytes.byteLength);
  output[0] = (bytes.byteLength >>> 24) & 0xff;
  output[1] = (bytes.byteLength >>> 16) & 0xff;
  output[2] = (bytes.byteLength >>> 8) & 0xff;
  output[3] = bytes.byteLength & 0xff;
  output.set(bytes, 4);
  return output;
}

function exactRefBytes(kind: string, id: string, revision: number): Uint8Array {
  return TEXT_ENCODER.encode(
    `${EXACT_REF_PREFIX}{"kind":${JSON.stringify(kind)},"id":${JSON.stringify(id)},"revision":${revision}}`,
  );
}

function computeEdgeSetDigest(
  snapshotId: string,
  bindings: readonly PermissionSnapshotRuleSetBindingV1[],
): `sha256:${string}` {
  const parts: Uint8Array[] = [
    TEXT_ENCODER.encode(EDGE_SET_PREFIX),
    frameBytes(exactRefBytes("permission-snapshot", snapshotId, 1)),
    Uint8Array.of(
      (bindings.length >>> 24) & 0xff,
      (bindings.length >>> 16) & 0xff,
      (bindings.length >>> 8) & 0xff,
      bindings.length & 0xff,
    ),
  ];
  for (const binding of bindings) {
    parts.push(frameBytes(exactRefBytes(
      binding.ruleSetRef.kind,
      binding.ruleSetRef.id,
      binding.ruleSetRef.revision,
    )));
    parts.push(frameBytes(TEXT_ENCODER.encode(binding.contentDigest)));
  }
  return sha256Digest(concatBytes(parts));
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function rejectResponse(): never {
  throw createRuntimeHostError("HOST_RESPONSE_INVALID");
}

function isRuntimeHostError(error: unknown): error is RuntimeHostError {
  return error instanceof Error && error.name === "RuntimeHostError";
}

function defineOwnData(target: object, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

function readBuiltinByteLengthGetter(prototype: object): ((this: unknown) => number) | undefined {
  try {
    const getter = Object.getOwnPropertyDescriptor(prototype, "byteLength")?.get;
    return typeof getter === "function" ? getter : undefined;
  } catch {
    return undefined;
  }
}

const ARRAY_BUFFER_BYTE_LENGTH = readBuiltinByteLengthGetter(ArrayBuffer.prototype);
const SHARED_ARRAY_BUFFER_BYTE_LENGTH =
  typeof SharedArrayBuffer === "undefined"
    ? undefined
    : readBuiltinByteLengthGetter(SharedArrayBuffer.prototype);

function matchesBuiltinByteLengthBrand(
  value: object,
  getter: ((this: unknown) => number) | undefined,
): boolean {
  if (typeof getter !== "function") return true;
  try {
    getter.call(value);
    return true;
  } catch (error) {
    if (error instanceof TypeError) return false;
    return true;
  }
}

function isBinaryExotic(input: object): boolean {
  try {
    if (ArrayBuffer.isView(input)) return true;
    if (matchesBuiltinByteLengthBrand(input, ARRAY_BUFFER_BYTE_LENGTH)) return true;
    return typeof SharedArrayBuffer !== "undefined" &&
      matchesBuiltinByteLengthBrand(input, SHARED_ARRAY_BUFFER_BYTE_LENGTH);
  } catch {
    return true;
  }
}

function isCanonicalPrimitive(input: unknown): boolean {
  return input === null || input === undefined ||
    typeof input === "boolean" || typeof input === "string" || typeof input === "number";
}

function sanitizeCanonicalGraph(
  value: unknown,
  activeStack: WeakSet<object>,
  depth: number,
  reject: () => never,
): unknown {
  if (depth > MAX_CLONE_DEPTH) return reject();
  if (value === null || typeof value !== "object") {
    if (isCanonicalPrimitive(value)) return value;
    return reject();
  }
  const objectValue = value;
  if (activeStack.has(objectValue)) return reject();
  let proto: object | null;
  try {
    if (isBinaryExotic(objectValue)) return reject();
    proto = Object.getPrototypeOf(objectValue);
  } catch {
    return reject();
  }
  if (proto !== Object.prototype && proto !== Array.prototype) return reject();
  activeStack.add(objectValue);
  try {
    if (proto === Array.prototype) {
      const rows = readExactArray(objectValue);
      if (!rows) return reject();
      return rows.map((row) => sanitizeCanonicalGraph(row, activeStack, depth + 1, reject));
    }
    let ownKeys: Array<string | symbol>;
    try {
      ownKeys = Reflect.ownKeys(objectValue);
    } catch {
      return reject();
    }
    const copy: Record<string, unknown> = {};
    for (const key of ownKeys) {
      if (typeof key !== "string") return reject();
      let descriptor: PropertyDescriptor | undefined;
      try {
        descriptor = Object.getOwnPropertyDescriptor(objectValue, key);
      } catch {
        return reject();
      }
      if (
        !descriptor ||
        !("value" in descriptor) ||
        descriptor.enumerable !== true ||
        descriptor.get !== undefined ||
        descriptor.set !== undefined
      ) {
        return reject();
      }
      defineOwnData(copy, key, sanitizeCanonicalGraph(descriptor.value, activeStack, depth + 1, reject));
    }
    return copy;
  } catch (error) {
    if (isRuntimeHostError(error)) throw error;
    return reject();
  } finally {
    activeStack.delete(objectValue);
  }
}

function copyPlain(input: unknown): unknown {
  return sanitizeCanonicalGraph(input, new WeakSet<object>(), 0, rejectResponse);
}

function compareRef(left: ExactRef<string>, right: ExactRef<string>): number {
  if (left.kind < right.kind) return -1;
  if (left.kind > right.kind) return 1;
  if (left.id < right.id) return -1;
  if (left.id > right.id) return 1;
  if (left.revision < right.revision) return -1;
  if (left.revision > right.revision) return 1;
  return 0;
}

function parseBindings(input: unknown): readonly PermissionSnapshotRuleSetBindingV1[] {
  const rows = readExactArray(input);
  if (!rows || rows.length > MAX_BINDINGS) return rejectOptions();
  const bindings: PermissionSnapshotRuleSetBindingV1[] = [];
  for (const row of rows) {
    const values = readExact(row, BINDING_KEYS);
    if (!values || !isDigest(values[1])) return rejectOptions();
    const ruleSetRef = copyRef(values[0], "permission-rule-set");
    bindings.push(Object.freeze({
      ruleSetRef: Object.freeze({ kind: ruleSetRef.kind, id: ruleSetRef.id, revision: ruleSetRef.revision }),
      contentDigest: values[1],
    }));
  }
  for (let index = 1; index < bindings.length; index += 1) {
    const previous = bindings[index - 1];
    const current = bindings[index];
    if (!previous || !current || compareRef(previous.ruleSetRef, current.ruleSetRef) >= 0) {
      return rejectOptions();
    }
  }
  return Object.freeze(bindings);
}

function parseStoreCommit<T extends CanonicalStoreData>(
  input: unknown,
  owner: OwnerScope,
  expectedKind: string,
): Readonly<{
  commit: StoreCommit<T>;
  encoded: Uint8Array;
  codecId: string;
  codecVersion: number;
}> {
  const values = readExact(input, COMMIT_KEYS);
  if (!values) return rejectOptions();
  const commitOwner = copyOwner(values[0]);
  if (!sameOwner(commitOwner, owner) || values[1] !== expectedKind || typeof values[2] !== "string") {
    return rejectOptions();
  }
  if (!isRevision(values[3], expectedKind === "permission-snapshot" ? 0 : 1)) return rejectOptions();
  if (expectedKind === "permission-snapshot" && values[3] !== 0) return rejectOptions();
  if (values[4] === null || values[4] === undefined) return rejectOptions();
  const codec = values[5];
  if (
    typeof codec !== "object" || codec === null ||
    typeof (codec as CanonicalStoreCodec<T>).codecId !== "string" ||
    typeof (codec as CanonicalStoreCodec<T>).codecVersion !== "number" ||
    typeof (codec as CanonicalStoreCodec<T>).encode !== "function" ||
    typeof (codec as CanonicalStoreCodec<T>).decode !== "function"
  ) {
    return rejectOptions();
  }
  if (typeof values[6] !== "string" || !isDigest(values[7])) return rejectOptions();
  const typedCodec = codec as CanonicalStoreCodec<T>;
  const sanitized = sanitizeCanonicalGraph(values[4], new WeakSet<object>(), 0, rejectOptions);
  let encoded: Uint8Array;
  try {
    encoded = copyBytes(typedCodec.encode(sanitized as Readonly<T>));
  } catch {
    return rejectOptions();
  }
  if (encoded.byteLength < 1 || encoded.byteLength > MAX_VALUE_BYTES) return rejectOptions();
  let decoded: unknown;
  try {
    decoded = typedCodec.decode(copyBytes(encoded));
  } catch {
    return rejectOptions();
  }
  const sanitizedDecoded = sanitizeCanonicalGraph(decoded, new WeakSet<object>(), 0, rejectOptions);
  let reencoded: Uint8Array;
  try {
    reencoded = copyBytes(typedCodec.encode(sanitizedDecoded as Readonly<T>));
  } catch {
    return rejectOptions();
  }
  if (!sameBytes(encoded, reencoded)) return rejectOptions();
  return Object.freeze({
    commit: input as StoreCommit<T>,
    encoded,
    codecId: typedCodec.codecId,
    codecVersion: typedCodec.codecVersion,
  });
}

function parseReceipt(
  input: unknown,
  expected: Readonly<{
    kind: string;
    id?: string;
    previousRevision?: number;
    revision?: number;
    inputFingerprint?: string;
    valueDigest?: string;
  }>,
): StoreCommitReceipt {
  const values = readExact(input, RECEIPT_KEYS);
  if (!values || !isRevision(values[1], 0) || !isRevision(values[2], 1) || !isDigest(values[3]) || !isDigest(values[4])) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  const ref = copyRef(values[0], expected.kind);
  if (expected.id !== undefined && ref.id !== expected.id) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  if (expected.previousRevision !== undefined && values[1] !== expected.previousRevision) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  if (expected.revision !== undefined && (values[2] !== expected.revision || ref.revision !== expected.revision)) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  if (expected.inputFingerprint !== undefined && values[3] !== expected.inputFingerprint) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  if (expected.valueDigest !== undefined && values[4] !== expected.valueDigest) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  return deepFreeze(Object.freeze({
    ref: Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision }),
    previousRevision: values[1] as number,
    revision: values[2] as number,
    inputFingerprint: values[3] as `sha256:${string}`,
    valueDigest: values[4] as `sha256:${string}`,
  }));
}

function parseGuard(
  input: unknown,
  expectedTarget?: ExactRef<"permission-rule-set">,
): ReferenceGuardSnapshot<"permission-rule-set"> {
  const values = readExact(input, GUARD_KEYS);
  if (!values || !isRevision(values[1], 0) || !isRevision(values[2], 0) || !isDigest(values[3])) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  const targetRef = copyRef(values[0], "permission-rule-set");
  if (expectedTarget && !sameRef(targetRef, expectedTarget)) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  return deepFreeze(Object.freeze({
    targetRef: Object.freeze({ kind: targetRef.kind, id: targetRef.id, revision: targetRef.revision }),
    guardRevision: values[1] as number,
    referenceCount: values[2] as number,
    referenceSetDigest: values[3] as `sha256:${string}`,
  }));
}

function parsePublishResponse(
  input: unknown,
  request: Readonly<{
    snapshotId: string;
    expectedRevision: number;
    inputFingerprint: string;
    encoded: Uint8Array;
    bindings: readonly PermissionSnapshotRuleSetBindingV1[];
  }>,
): PermissionSnapshotRelationPublicationV1 {
  const copied = copyPlain(input);
  const values = readExact(copied, PUBLISH_RESPONSE_KEYS);
  if (!values || !isRevision(values[1], 0) || !isDigest(values[2])) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  const valueDigest = sha256Digest(request.encoded);
  const edgeCount = values[1] as number;
  if (edgeCount !== request.bindings.length) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  const edgeSetDigest = computeEdgeSetDigest(request.snapshotId, request.bindings);
  if (values[2] !== edgeSetDigest) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  const revision = request.expectedRevision + 1;
  return deepFreeze(Object.freeze({
    storeReceipt: parseReceipt(values[0], {
      kind: "permission-snapshot",
      id: request.snapshotId,
      previousRevision: request.expectedRevision,
      revision,
      inputFingerprint: request.inputFingerprint,
      valueDigest,
    }),
    edgeCount,
    edgeSetDigest,
  }));
}

function parseGetResponse<T extends CanonicalStoreData>(
  input: unknown,
  request: Readonly<{
    snapshotRef: ExactRef<"permission-snapshot">;
    codec: CanonicalStoreCodec<T>;
  }>,
): PermissionSnapshotRelationRecordV1<T> {
  const copied = copyPlain(input);
  const values = readExact(copied, GET_RESPONSE_KEYS);
  if (!values || !isRevision(values[2], 0) || !isDigest(values[3])) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  const snapshotValues = readExact(values[0], SNAPSHOT_KEYS);
  if (!snapshotValues || typeof snapshotValues[1] !== "string" || !isRevision(snapshotValues[2], 0) || !isDigest(snapshotValues[4])) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  const ref = copyRef(snapshotValues[0], "permission-snapshot");
  if (!sameRef(ref, request.snapshotRef)) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  const encoded = decodeBase64(snapshotValues[3], MAX_VALUE_BYTES);
  if (!encoded) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  if (snapshotValues[1] !== request.codec.codecId || snapshotValues[2] !== request.codec.codecVersion) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  let decoded: unknown;
  try {
    decoded = request.codec.decode(copyBytes(encoded));
  } catch {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  const sanitized = sanitizeCanonicalGraph(decoded, new WeakSet<object>(), 0, rejectResponse);
  if (typeof sanitized === "object" && sanitized !== null && sanitized === decoded) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  let reencoded: Uint8Array;
  try {
    reencoded = copyBytes(request.codec.encode(sanitized as Readonly<T>));
  } catch {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  if (!sameBytes(reencoded, encoded)) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  const value = deepFreeze(sanitized) as Readonly<T>;
  const valueDigest = sha256Digest(encoded);
  if (snapshotValues[4] !== valueDigest) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  let ruleSetBindings: readonly PermissionSnapshotRuleSetBindingV1[];
  try {
    ruleSetBindings = parseBindings(values[1]);
  } catch {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  const edgeCount = values[2] as number;
  if (edgeCount !== ruleSetBindings.length) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  const edgeSetDigest = computeEdgeSetDigest(request.snapshotRef.id, ruleSetBindings);
  if (values[3] !== edgeSetDigest) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  return deepFreeze(Object.freeze({
    snapshot: Object.freeze({
      ref: Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision }),
      codecId: snapshotValues[1] as string,
      codecVersion: snapshotValues[2] as number,
      value,
      valueDigest,
    }),
    ruleSetBindings,
    edgeCount,
    edgeSetDigest,
  }));
}

function parseTombstoneResponse(
  input: unknown,
  expected: Readonly<{
    targetRef: ExactRef<"permission-rule-set">;
    commitId: string;
    inputFingerprint: string;
    encoded: Uint8Array;
  }>,
): GuardedTombstoneCommitResult<"permission-rule-set"> {
  const copied = copyPlain(input);
  if (!isPlainObject(copied)) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  const outcomeDescriptor = Object.getOwnPropertyDescriptor(copied, "outcome");
  const outcome = outcomeDescriptor && "value" in outcomeDescriptor ? outcomeDescriptor.value : undefined;
  if (outcome === "committed") {
    const values = readExact(copied, ["outcome", "storeReceipt", "committedGuard"]);
    if (!values) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
    return deepFreeze(Object.freeze({
      outcome: "committed" as const,
      storeReceipt: parseReceipt(values[1], {
        kind: "permission-rule-set",
        id: expected.commitId,
        inputFingerprint: expected.inputFingerprint,
        valueDigest: sha256Digest(expected.encoded),
      }),
      committedGuard: parseGuard(values[2], expected.targetRef),
    }));
  }
  if (outcome === "references_present") {
    const values = readExact(copied, ["outcome", "referenceCount"]);
    if (!values || !isRevision(values[1], 0)) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
    return deepFreeze(Object.freeze({ outcome: "references_present" as const, referenceCount: values[1] as number }));
  }
  if (outcome === "guard_changed") {
    if (!readExact(copied, ["outcome"])) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
    return Object.freeze({ outcome: "guard_changed" as const });
  }
  if (outcome === "resource_conflict") {
    const values = readExact(copied, ["outcome", "currentRevision"]);
    if (!values || !isRevision(values[1], 0)) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
    return deepFreeze(Object.freeze({ outcome: "resource_conflict" as const, currentRevision: values[1] as number }));
  }
  if (outcome === "target_tombstoned") {
    if (!readExact(copied, ["outcome"])) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
    return Object.freeze({ outcome: "target_tombstoned" as const });
  }
  throw createRuntimeHostError("HOST_RESPONSE_INVALID");
}

function copyClock(input: unknown): ClockReading {
  return validateClockReading(input);
}

export function createTauriPermissionSnapshotRelation(input: Readonly<{
  clock: ClockPort;
  requireReady(): void;
  requireCommand(command: keyof PermissionSnapshotRelationBridge): void;
  getOwner(): OwnerScope;
  getBridge(): PermissionSnapshotRelationBridge;
  quarantine(error: RuntimeHostError): never;
}>): PermissionSnapshotRelationPort {
  const values = readExact(input, FACTORY_KEYS);
  if (!values || values.some((value) => typeof value !== "function" && (value === null || typeof value !== "object"))) {
    return rejectOptions();
  }
  const clock = values[0] as ClockPort;
  const requireReady = values[1] as () => void;
  const requireCommand = values[2] as (command: keyof PermissionSnapshotRelationBridge) => void;
  const getOwner = values[3] as () => OwnerScope;
  const getBridge = values[4] as () => PermissionSnapshotRelationBridge;
  const quarantine = values[5] as (error: RuntimeHostError) => never;
  if (
    typeof clock.now !== "function" ||
    typeof requireReady !== "function" ||
    typeof requireCommand !== "function" ||
    typeof getOwner !== "function" ||
    typeof getBridge !== "function" ||
    typeof quarantine !== "function"
  ) {
    return rejectOptions();
  }

  let terminal = false;
  const seal = (error: RuntimeHostError): never => {
    terminal = true;
    return quarantine(error);
  };

  const run = async <T>(command: keyof PermissionSnapshotRelationBridge, operation: () => Promise<T>): Promise<T> => {
    if (terminal) {
      return seal(createRuntimeHostError("HOST_RESPONSE_INVALID"));
    }
    try {
      requireReady();
      requireCommand(command);
      return await operation();
    } catch (error) {
      if (error instanceof Error && error.name === "RuntimeHostError") {
        const code = (error as RuntimeHostError).code;
        if (code === "HOST_RESPONSE_INVALID" || code === "HOST_TRANSPORT_UNAVAILABLE") {
          return seal(error as RuntimeHostError);
        }
        throw error;
      }
      throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
    }
  };

  const publish = async <T extends CanonicalStoreData>(raw: Readonly<{
    snapshotCommit: StoreCommit<T>;
    ruleSetBindings: readonly PermissionSnapshotRuleSetBindingV1[];
  }>): Promise<PermissionSnapshotRelationPublicationV1> => {
    return run("permissionSnapshotPublish", async () => {
      const inputValues = readExact(raw, PUBLISH_INPUT_KEYS);
      if (!inputValues) return rejectOptions();
      const owner = copyOwner(getOwner());
      const parsed = parseStoreCommit<T>(inputValues[0], owner, "permission-snapshot");
      const bindings = parseBindings(inputValues[1]);
      const reading = copyClock(clock.now());
      const wire = Object.freeze({
        owner: Object.freeze({ appId: owner.appId, ownerSubjectId: owner.ownerSubjectId }),
        snapshotCommit: Object.freeze({
          kind: "permission-snapshot",
          id: parsed.commit.id,
          expectedRevision: parsed.commit.expectedRevision,
          value: encodeBase64(parsed.encoded),
          codecId: parsed.codecId,
          codecVersion: parsed.codecVersion,
          idempotencyKey: parsed.commit.idempotencyKey,
          inputFingerprint: parsed.commit.inputFingerprint,
        }),
        ruleSetBindings: bindings.map((binding) => Object.freeze({
          ruleSetRef: Object.freeze({
            kind: binding.ruleSetRef.kind,
            id: binding.ruleSetRef.id,
            revision: binding.ruleSetRef.revision,
          }),
          contentDigest: binding.contentDigest,
        })),
        clock: reading,
      });
      const rawResponse = await getBridge().permissionSnapshotPublish(wire);
      try {
        return parsePublishResponse(rawResponse, {
          snapshotId: parsed.commit.id,
          expectedRevision: parsed.commit.expectedRevision,
          inputFingerprint: parsed.commit.inputFingerprint,
          encoded: parsed.encoded,
          bindings,
        });
      } catch {
        return seal(createRuntimeHostError("HOST_RESPONSE_INVALID"));
      }
    });
  };

  const get = async <T extends CanonicalStoreData>(raw: Readonly<{
    snapshotRef: ExactRef<"permission-snapshot">;
    codec: CanonicalStoreCodec<T>;
  }>): Promise<PermissionSnapshotRelationRecordV1<T>> => {
    return run("permissionSnapshotGet", async () => {
      const inputValues = readExact(raw, GET_INPUT_KEYS);
      if (!inputValues) return rejectOptions();
      const owner = copyOwner(getOwner());
      const snapshotRef = copyRef(inputValues[0], "permission-snapshot");
      const codec = inputValues[1] as CanonicalStoreCodec<T>;
      if (
        typeof codec !== "object" || codec === null ||
        typeof codec.codecId !== "string" ||
        typeof codec.codecVersion !== "number" ||
        typeof codec.encode !== "function" ||
        typeof codec.decode !== "function"
      ) {
        return rejectOptions();
      }
      const rawResponse = await getBridge().permissionSnapshotGet(Object.freeze({
        owner: Object.freeze({ appId: owner.appId, ownerSubjectId: owner.ownerSubjectId }),
        snapshotRef: Object.freeze({
          kind: snapshotRef.kind,
          id: snapshotRef.id,
          revision: snapshotRef.revision,
        }),
      }));
      try {
        return parseGetResponse(rawResponse, { snapshotRef, codec });
      } catch {
        return seal(createRuntimeHostError("HOST_RESPONSE_INVALID"));
      }
    });
  };

  const inspect = async (raw: Readonly<{
    targetRef: ExactRef<"permission-rule-set">;
    commandFingerprint: `sha256:${string}`;
  }>): Promise<ReferenceGuardSnapshot<"permission-rule-set">> => {
    return run("permissionRuleSetReferenceInspect", async () => {
      const inputValues = readExact(raw, INSPECT_KEYS);
      if (!inputValues || !isDigest(inputValues[1])) return rejectOptions();
      const owner = copyOwner(getOwner());
      const targetRef = copyRef(inputValues[0], "permission-rule-set");
      const rawResponse = await getBridge().permissionRuleSetReferenceInspect(Object.freeze({
        owner: Object.freeze({ appId: owner.appId, ownerSubjectId: owner.ownerSubjectId }),
        targetRef: Object.freeze({ kind: targetRef.kind, id: targetRef.id, revision: targetRef.revision }),
        commandFingerprint: inputValues[1],
      }));
      try {
        return parseGuard(rawResponse, targetRef);
      } catch {
        return seal(createRuntimeHostError("HOST_RESPONSE_INVALID"));
      }
    });
  };

  const commitTombstone = async (raw: Readonly<{
    policy: DeletePolicy;
    prepared: ReferenceGuardSnapshot<"permission-rule-set">;
    commit: StoreCommit<AdminStoredRecord<"permission-rule-set", PermissionRuleSetDefinitionV1>>;
  }>): Promise<GuardedTombstoneCommitResult<"permission-rule-set">> => {
    return run("permissionRuleSetTombstone", async () => {
      const inputValues = readExact(raw, TOMBSTONE_INPUT_KEYS);
      if (!inputValues || typeof inputValues[0] !== "string" || !(POLICIES as readonly string[]).includes(inputValues[0])) {
        return rejectOptions();
      }
      const owner = copyOwner(getOwner());
      const preparedValues = readExact(inputValues[1], GUARD_KEYS);
      if (!preparedValues || !isRevision(preparedValues[1], 0) || !isRevision(preparedValues[2], 0) || !isDigest(preparedValues[3])) {
        return rejectOptions();
      }
      const preparedRef = copyRef(preparedValues[0], "permission-rule-set");
      const parsed = parseStoreCommit(inputValues[2], owner, "permission-rule-set");
      const reading = copyClock(clock.now());
      const rawResponse = await getBridge().permissionRuleSetTombstone(Object.freeze({
        owner: Object.freeze({ appId: owner.appId, ownerSubjectId: owner.ownerSubjectId }),
        policy: inputValues[0],
        prepared: Object.freeze({
          targetRef: Object.freeze({ kind: preparedRef.kind, id: preparedRef.id, revision: preparedRef.revision }),
          guardRevision: preparedValues[1],
          referenceCount: preparedValues[2],
          referenceSetDigest: preparedValues[3],
        }),
        commit: Object.freeze({
          kind: "permission-rule-set",
          id: parsed.commit.id,
          expectedRevision: parsed.commit.expectedRevision,
          value: encodeBase64(parsed.encoded),
          codecId: parsed.codecId,
          codecVersion: parsed.codecVersion,
          idempotencyKey: parsed.commit.idempotencyKey,
          inputFingerprint: parsed.commit.inputFingerprint,
        }),
        clock: reading,
      }));
      try {
        return parseTombstoneResponse(rawResponse, {
          targetRef: preparedRef,
          commitId: parsed.commit.id,
          inputFingerprint: parsed.commit.inputFingerprint,
          encoded: parsed.encoded,
        });
      } catch {
        return seal(createRuntimeHostError("HOST_RESPONSE_INVALID"));
      }
    });
  };

  return Object.freeze({ publish, get, inspect, commitTombstone });
}
