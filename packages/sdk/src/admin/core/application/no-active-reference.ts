import type {
  AtomicStorePort,
  StoreCommit,
  StoreCommitReceipt,
} from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { createRuntimeHostError, type RuntimeHostError } from "../../../kernel/runtime-error.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type { DeletePolicy } from "../domain/commands.js";
import {
  type AdminReferenceTruthAdapter,
  type GuardedTombstoneCommitResult,
  type ReferenceGuardSnapshot,
} from "../domain/delete-policy.js";
import { createAdminError } from "../domain/errors.js";
import { canonicalExactRefBytes, validateExactRef } from "../domain/exact-ref.js";
import type { AdminStoredRecord, AdminTombstone } from "../domain/stored-record.js";
import { createAdminTombstoneCodec } from "../domain/tombstone.js";

export interface NoActiveReferenceDeclaration<K extends string> {
  readonly schemaVersion: 1;
  readonly kind: K;
  readonly registrationVersion: number;
  readonly contractId: string;
  readonly activeReferenceCreatePaths: "none";
}

const DECLARATION_PREFIX = "prologue-admin-no-active-reference-declaration-v1\0";
const REFERENCE_SET_PREFIX = "prologue-admin-no-active-reference-set-v1\0";
const CONTRACT_ID_PATTERN = /^CTR-ITEM-[0-9]{2}-[0-9]{3}$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const POLICIES = Object.freeze([
  "preserve_frozen_snapshot",
  "revoke_on_next_use",
  "deny_while_referenced",
] as const);
const OPTIONS_KEYS = Object.freeze(["owner", "store", "declaration"] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const DECLARATION_KEYS = Object.freeze([
  "schemaVersion",
  "kind",
  "registrationVersion",
  "contractId",
  "activeReferenceCreatePaths",
] as const);
const INSPECT_KEYS = Object.freeze(["targetRef", "commandFingerprint"] as const);
const GUARD_KEYS = Object.freeze([
  "targetRef",
  "guardRevision",
  "referenceCount",
  "referenceSetDigest",
] as const);
const COMMIT_INPUT_KEYS = Object.freeze(["policy", "prepared", "commit"] as const);
const STORE_COMMIT_KEYS = Object.freeze([
  "owner",
  "kind",
  "id",
  "expectedRevision",
  "value",
  "codec",
  "idempotencyKey",
  "inputFingerprint",
] as const);
const STORED_RECORD_KEYS = Object.freeze(["recordType", "tombstone"] as const);
const TOMBSTONE_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "previousRef",
  "previousFingerprint",
  "policy",
  "referenceCountAtCommit",
  "commandFingerprint",
  "mutationReceiptRef",
  "tombstoneFingerprint",
] as const);
const RECEIPT_KEYS = Object.freeze([
  "ref",
  "previousRevision",
  "revision",
  "inputFingerprint",
  "valueDigest",
] as const);
const RUNTIME_REQUIRED_KEYS = Object.freeze([
  "stack",
  "message",
  "name",
  "code",
  "retry",
  "recovery",
] as const);
const RUNTIME_OPTIONAL_KEYS = Object.freeze([
  "safeRef",
  "causeRef",
  "currentRevision",
] as const);
const textEncoder = new TextEncoder();

function rejectContract(): never {
  throw createAdminError({ code: "CONTRACT_MISMATCH" });
}

function readClosedDataValues(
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
    if (ownKeys.length !== expectedKeys.length) {
      return undefined;
    }
    for (const key of ownKeys) {
      if (typeof key !== "string" || !expectedKeys.includes(key)) {
        return undefined;
      }
    }
    const values: unknown[] = [];
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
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

function readOwner(input: unknown): OwnerScope {
  const values = readClosedDataValues(input, OWNER_KEYS);
  if (!values || typeof values[0] !== "string" || typeof values[1] !== "string") {
    return rejectContract();
  }
  try {
    deriveOwnerNamespaceDigest(input as OwnerScope);
  } catch {
    return rejectContract();
  }
  return Object.freeze({ appId: values[0], ownerSubjectId: values[1] });
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function isPolicy(value: unknown): value is DeletePolicy {
  return typeof value === "string" &&
    (POLICIES as readonly string[]).includes(value);
}

function isSafeRevision(value: unknown, minimum = 0): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= 2_147_483_647;
}

function isKind(value: unknown): value is string {
  return typeof value === "string" &&
    textEncoder.encode(value).byteLength >= 1 &&
    textEncoder.encode(value).byteLength <= 64 &&
    KIND_PATTERN.test(value);
}

function frame(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(4 + bytes.byteLength);
  output[0] = (bytes.byteLength >>> 24) & 0xff;
  output[1] = (bytes.byteLength >>> 16) & 0xff;
  output[2] = (bytes.byteLength >>> 8) & 0xff;
  output[3] = bytes.byteLength & 0xff;
  output.set(bytes, 4);
  return output;
}

function concatenate(parts: readonly Uint8Array[]): Uint8Array {
  let length = 0;
  for (const part of parts) {
    length += part.byteLength;
  }
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength &&
    left.every((byte, index) => byte === right[index]);
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  let ref: ExactRef<K>;
  try {
    ref = validateExactRef(input, kind);
  } catch {
    return rejectContract();
  }
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function projectRuntimeHostError(error: unknown): RuntimeHostError | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(error) !== Error.prototype || !Object.isFrozen(error)) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(error);
    const allowed = [...RUNTIME_REQUIRED_KEYS, ...RUNTIME_OPTIONAL_KEYS] as readonly string[];
    if (ownKeys.some((key) => typeof key !== "string" || !allowed.includes(key))) {
      return undefined;
    }
    for (const key of RUNTIME_REQUIRED_KEYS) {
      if (!ownKeys.includes(key)) {
        return undefined;
      }
    }
    const data = (key: string): unknown => {
      const descriptor = Object.getOwnPropertyDescriptor(error, key);
      if (!descriptor || !("value" in descriptor)) {
        throw new Error("unsafe runtime error");
      }
      return descriptor.value;
    };
    const name = data("name");
    const stack = data("stack");
    const message = data("message");
    const code = data("code");
    const retry = data("retry");
    const recovery = data("recovery");
    if (name !== "RuntimeHostError" || stack !== undefined ||
      typeof code !== "string" || message !== code ||
      typeof retry !== "string" || typeof recovery !== "string") {
      return undefined;
    }
    const context: {
      safeRef?: string;
      causeRef?: string;
      currentRevision?: number;
    } = {};
    if (ownKeys.includes("safeRef")) {
      const safeRef = data("safeRef");
      if (typeof safeRef !== "string") return undefined;
      context.safeRef = safeRef;
    }
    if (ownKeys.includes("causeRef")) {
      const causeRef = data("causeRef");
      if (typeof causeRef !== "string") return undefined;
      context.causeRef = causeRef;
    }
    if (ownKeys.includes("currentRevision")) {
      const currentRevision = data("currentRevision");
      if (!isSafeRevision(currentRevision)) return undefined;
      context.currentRevision = currentRevision;
    }
    const rebuilt = createRuntimeHostError(code as RuntimeHostError["code"], context);
    if (rebuilt.code !== code || rebuilt.retry !== retry || rebuilt.recovery !== recovery) {
      return undefined;
    }
    return error as RuntimeHostError;
  } catch {
    return undefined;
  }
}

function copyGuard<K extends string>(
  input: unknown,
  kind: K,
  expectedDigest: (targetRef: ExactRef<K>) => `sha256:${string}`,
): ReferenceGuardSnapshot<K> {
  const values = readClosedDataValues(input, GUARD_KEYS);
  if (!values || values[1] !== 0 || values[2] !== 0 ||
    typeof values[3] !== "string" || !DIGEST_PATTERN.test(values[3])) {
    return rejectContract();
  }
  const targetRef = copyRef(values[0], kind);
  if (values[3] !== expectedDigest(targetRef)) {
    return rejectContract();
  }
  return Object.freeze({
    targetRef,
    guardRevision: 0,
    referenceCount: 0,
    referenceSetDigest: values[3] as `sha256:${string}`,
  });
}

function validateTypedTombstone<K extends string, T>(input: Readonly<{
  value: unknown;
  targetRef: ExactRef<K>;
  policy: DeletePolicy;
}>): AdminStoredRecord<K, T> {
  const recordValues = readClosedDataValues(input.value, STORED_RECORD_KEYS);
  const rawTombstone = recordValues?.[1];
  const tombstoneValues = recordValues && recordValues[0] === "tombstone"
    ? readClosedDataValues(rawTombstone, TOMBSTONE_KEYS)
    : undefined;
  if (!tombstoneValues || tombstoneValues[0] !== 1 ||
    typeof tombstoneValues[3] !== "string" || !DIGEST_PATTERN.test(tombstoneValues[3]) ||
    tombstoneValues[4] !== input.policy || tombstoneValues[5] !== 0 ||
    typeof tombstoneValues[6] !== "string" || !DIGEST_PATTERN.test(tombstoneValues[6]) ||
    typeof tombstoneValues[8] !== "string" || !DIGEST_PATTERN.test(tombstoneValues[8])) {
    return rejectContract();
  }
  const ref = copyRef(tombstoneValues[1], input.targetRef.kind);
  const previousRef = copyRef(tombstoneValues[2], input.targetRef.kind);
  const mutationReceiptRef = copyRef(tombstoneValues[7], "admin-mutation-receipt");
  if (!sameRef(previousRef, input.targetRef) || ref.id !== input.targetRef.id ||
    ref.revision !== input.targetRef.revision + 1 ||
    mutationReceiptRef.revision !== 2 || !DIGEST_PATTERN.test(mutationReceiptRef.id)) {
    return rejectContract();
  }
  try {
    createAdminTombstoneCodec(input.targetRef.kind).encode(
      rawTombstone as AdminTombstone<K>,
    );
  } catch {
    return rejectContract();
  }
  return input.value as AdminStoredRecord<K, T>;
}

function copyStoreReceipt<K extends string>(input: unknown, expected: Readonly<{
  targetRef: ExactRef<K>;
  inputFingerprint: string;
  valueDigest: `sha256:${string}`;
}>): StoreCommitReceipt {
  const values = readClosedDataValues(input, RECEIPT_KEYS);
  if (!values || !isSafeRevision(values[1]) || !isSafeRevision(values[2], 1) ||
    typeof values[3] !== "string" || values[3] !== expected.inputFingerprint ||
    values[4] !== expected.valueDigest) {
    throw createRuntimeHostError("STORAGE_CORRUPT");
  }
  let ref: ExactRef<K>;
  try {
    ref = validateExactRef(values[0], expected.targetRef.kind);
  } catch {
    throw createRuntimeHostError("STORAGE_CORRUPT");
  }
  if (ref.id !== expected.targetRef.id || values[1] !== expected.targetRef.revision ||
    values[2] !== expected.targetRef.revision + 1 || ref.revision !== values[2]) {
    throw createRuntimeHostError("STORAGE_CORRUPT");
  }
  return Object.freeze({
    ref: Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision }),
    previousRevision: values[1],
    revision: values[2],
    inputFingerprint: values[3],
    valueDigest: values[4] as `sha256:${string}`,
  });
}

export function createNoActiveReferenceTruthAdapter<K extends string, T>(
  options: Readonly<{
    owner: OwnerScope;
    store: AtomicStorePort;
    declaration: NoActiveReferenceDeclaration<K>;
  }>,
): AdminReferenceTruthAdapter<K, T> {
  const values = readClosedDataValues(options, OPTIONS_KEYS);
  const declarationValues = values ? readClosedDataValues(values[2], DECLARATION_KEYS) : undefined;
  if (!values || !declarationValues || declarationValues[0] !== 1 ||
    !isKind(declarationValues[1]) ||
    !isSafeRevision(declarationValues[2], 1) ||
    typeof declarationValues[3] !== "string" ||
    !CONTRACT_ID_PATTERN.test(declarationValues[3]) ||
    declarationValues[4] !== "none") {
    return rejectContract();
  }
  const owner = readOwner(values[0]);
  const store = values[1];
  if (typeof store !== "object" || store === null ||
    typeof (store as AtomicStorePort).get !== "function" ||
    typeof (store as AtomicStorePort).list !== "function" ||
    typeof (store as AtomicStorePort).commit !== "function") {
    return rejectContract();
  }
  const kind = declarationValues[1] as K;
  const declaration = Object.freeze({
    schemaVersion: 1 as const,
    kind,
    registrationVersion: declarationValues[2],
    contractId: declarationValues[3],
    activeReferenceCreatePaths: "none" as const,
  });
  const declarationFingerprint = sha256Digest(concatenate([
    textEncoder.encode(DECLARATION_PREFIX),
    frame(textEncoder.encode(declaration.kind)),
    frame(textEncoder.encode(String(declaration.registrationVersion))),
    frame(textEncoder.encode(declaration.contractId)),
    frame(textEncoder.encode(declaration.activeReferenceCreatePaths)),
  ]));
  const referenceSetDigest = (targetRef: ExactRef<K>): `sha256:${string}` =>
    sha256Digest(concatenate([
      textEncoder.encode(REFERENCE_SET_PREFIX),
      frame(textEncoder.encode(declarationFingerprint)),
      frame(canonicalExactRefBytes(targetRef, kind)),
    ]));

  const inspect = async (input: Readonly<{
    targetRef: ExactRef<K>;
    commandFingerprint: `sha256:${string}`;
  }>): Promise<ReferenceGuardSnapshot<K>> => {
    const inspectValues = readClosedDataValues(input, INSPECT_KEYS);
    if (!inspectValues || typeof inspectValues[1] !== "string" ||
      !DIGEST_PATTERN.test(inspectValues[1])) {
      return rejectContract();
    }
    const targetRef = copyRef(inspectValues[0], kind);
    return Object.freeze({
      targetRef,
      guardRevision: 0,
      referenceCount: 0,
      referenceSetDigest: referenceSetDigest(targetRef),
    });
  };

  const commitTombstone = async (input: Readonly<{
    policy: DeletePolicy;
    prepared: ReferenceGuardSnapshot<K>;
    commit: StoreCommit<AdminStoredRecord<K, T>>;
  }>): Promise<GuardedTombstoneCommitResult<K>> => {
    const inputValues = readClosedDataValues(input, COMMIT_INPUT_KEYS);
    if (!inputValues || !isPolicy(inputValues[0])) {
      return rejectContract();
    }
    const policy = inputValues[0];
    const prepared = copyGuard(inputValues[1], kind, referenceSetDigest);
    const commitValues = readClosedDataValues(inputValues[2], STORE_COMMIT_KEYS);
    if (!commitValues || typeof commitValues[1] !== "string" ||
      typeof commitValues[2] !== "string" || !isSafeRevision(commitValues[3], 1) ||
      typeof commitValues[5] !== "object" || commitValues[5] === null ||
      typeof (commitValues[5] as { encode?: unknown }).encode !== "function" ||
      typeof (commitValues[5] as { decode?: unknown }).decode !== "function" ||
      typeof commitValues[6] !== "string" || !DIGEST_PATTERN.test(commitValues[6]) ||
      typeof commitValues[7] !== "string" || !DIGEST_PATTERN.test(commitValues[7])) {
      return rejectContract();
    }
    const commitOwner = readOwner(commitValues[0]);
    const commitCodec = commitValues[5] as StoreCommit<AdminStoredRecord<K, T>>["codec"];
    if (!sameOwner(commitOwner, owner) || commitValues[1] !== kind ||
      commitValues[2] !== prepared.targetRef.id ||
      commitValues[3] !== prepared.targetRef.revision ||
      commitCodec.codecId !== `admin-stored-record-${kind}` ||
      commitCodec.codecVersion !== declaration.registrationVersion) {
      return rejectContract();
    }
    const value = validateTypedTombstone<K, T>({
      value: commitValues[4],
      targetRef: prepared.targetRef,
      policy,
    });
    const commit = inputValues[2] as StoreCommit<AdminStoredRecord<K, T>>;
    let encoded: Uint8Array;
    let second: Uint8Array;
    let expectedFingerprint: `sha256:${string}`;
    try {
      encoded = new Uint8Array(commit.codec.encode(value));
      second = new Uint8Array(commit.codec.encode(value));
      expectedFingerprint = computeAtomicCommitFingerprint({
        owner,
        kind,
        id: prepared.targetRef.id,
        expectedRevision: prepared.targetRef.revision,
        value,
        codec: commit.codec,
      });
    } catch {
      return rejectContract();
    }
    if (!bytesEqual(encoded, second) || expectedFingerprint !== commit.inputFingerprint) {
      return rejectContract();
    }
    const valueDigest = sha256Digest(encoded);

    let rawReceipt: StoreCommitReceipt;
    try {
      rawReceipt = await (store as AtomicStorePort).commit(commit);
    } catch (error) {
      const runtime = projectRuntimeHostError(error);
      if (!runtime) {
        throw createRuntimeHostError("STORAGE_UNAVAILABLE");
      }
      if (runtime.code === "REVISION_CONFLICT") {
        if (runtime.currentRevision === undefined ||
          runtime.currentRevision <= prepared.targetRef.revision) {
          throw createRuntimeHostError("STORAGE_CORRUPT");
        }
        return Object.freeze({
          outcome: "resource_conflict" as const,
          currentRevision: runtime.currentRevision,
        });
      }
      throw runtime;
    }
    const storeReceipt = copyStoreReceipt(rawReceipt, {
      targetRef: prepared.targetRef,
      inputFingerprint: commit.inputFingerprint,
      valueDigest,
    });
    return Object.freeze({
      outcome: "committed" as const,
      storeReceipt,
      committedGuard: Object.freeze({
        targetRef: Object.freeze({ ...prepared.targetRef }),
        guardRevision: 0,
        referenceCount: 0,
        referenceSetDigest: prepared.referenceSetDigest,
      }),
    });
  };

  return Object.freeze({ inspect, commitTombstone });
}
