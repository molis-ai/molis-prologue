import {
  computeAtomicCommitFingerprint,
} from "../../storage/atomic-store.js";
import { deriveOwnerNamespaceDigest, validateAppIdentity } from "../../kernel/identity.js";
import { sha256Digest, sha256Hex } from "../../kernel/sha256.js";
import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  ClockReading,
  SecureContentDestroyReceipt,
} from "../../host/contract.js";
import type {
  ExactRef,
  OwnerScope,
  RuntimeIdentity,
} from "../../kernel/identity.js";
import {
  createSessionCore,
  transitionSessionCore,
} from "../domain/session.js";
import type {
  SessionCoreRecord,
  SessionPersistence,
  SessionState,
} from "../domain/session.js";

export type SessionCommandKind =
  | "create" | "set-archive-state" | "begin-purge" | "finish-purge";

export type SessionCommandStage =
  | "prepared"
  | "key-scope-dispatched" | "key-scope-recorded"
  | "destroy-dispatched" | "destroy-outcome-unknown" | "destroy-recorded"
  | "proposal-recorded" | "session-committed" | "completed";

export interface SessionStoredRecord {
  readonly schemaVersion: 1;
  readonly core: SessionCoreRecord;
  readonly acceptedClock: ClockReading;
}

export interface SessionCommandRecord {
  readonly schemaVersion: 1;
  readonly commandId: string;
  readonly commandFingerprint: `sha256:${string}`;
  readonly kind: SessionCommandKind;
  readonly sessionId: string;
  readonly requestedRevision: number;
  readonly persistence: SessionPersistence | null;
  readonly targetState: "active" | "archived" | null;
  readonly acceptedClock: ClockReading;
  readonly stage: SessionCommandStage;
  readonly keyScopeRef: ExactRef<"secure-content"> | null;
  readonly keyScopeReceiptDigest: `sha256:${string}` | null;
  readonly destroyReceipt: SecureContentDestroyReceipt | null;
  readonly proposal: SessionStoredRecord | null;
  readonly resultRef: ExactRef<"session"> | null;
  readonly resultState: SessionState | null;
  readonly resultChangedFieldsDigest: `sha256:${string}` | null;
}

export interface SessionCreateClaim {
  readonly schemaVersion: 1;
  readonly sessionId: string;
  readonly commandId: string;
  readonly commandFingerprint: `sha256:${string}`;
  readonly status: "reserved" | "committed";
}

export interface SessionStoredEnvelope {
  readonly ref: ExactRef<"session">;
  readonly valueDigest: `sha256:${string}`;
  readonly record: SessionStoredRecord;
}

export interface SessionCommandEnvelope {
  readonly revision: number;
  readonly valueDigest: `sha256:${string}`;
  readonly record: SessionCommandRecord;
}

export interface SessionRepository {
  getSession(sessionId: string): Promise<SessionStoredEnvelope | null>;
  getCommand(commandId: string): Promise<SessionCommandEnvelope | null>;
  getCreateClaim(sessionId: string): Promise<Readonly<SessionCreateClaim> | null>;
  reserveCreateClaim(input: Readonly<SessionCreateClaim>): Promise<Readonly<SessionCreateClaim>>;
  commitCreateClaim(input: Readonly<{ sessionId: string; commandId: string; commandFingerprint: `sha256:${string}` }>): Promise<Readonly<SessionCreateClaim>>;
  reserveCommand(input: Readonly<SessionCommandRecord>): Promise<SessionCommandEnvelope>;
  advanceCommand(input: Readonly<{ current: SessionCommandEnvelope; next: SessionCommandRecord }>): Promise<SessionCommandEnvelope>;
  commitSession(input: Readonly<{ command: SessionCommandEnvelope; record: SessionStoredRecord; expectedRevision: number }>): Promise<SessionStoredEnvelope>;
}

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const MAX_REVISION = 2_147_483_647;
const MAX_CODEC_BYTES = 1_048_576;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const HOST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

type Digest = `sha256:${string}`;

type ExactData = Readonly<{
  entries: readonly Readonly<{ key: string; value: unknown }>[];
}>;

type CapturedAtomicStore = Readonly<{
  get: AtomicStorePort["get"];
  commit: AtomicStorePort["commit"];
}>;

type PreparedRuntime = Readonly<{
  runtimeIdentity: RuntimeIdentity;
  owner: OwnerScope;
  ownerDigest: Digest;
}>;

function optionsFault(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
}

function storageFault(): never {
  throw createRuntimeHostError("STORAGE_CORRUPT");
}

function readExactData(
  input: unknown,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[] = [],
): ExactData | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length < requiredKeys.length || ownKeys.length > requiredKeys.length + optionalKeys.length) {
      return undefined;
    }
    const entries: Array<Readonly<{ key: string; value: unknown }>> = [];
    const seen = new Set<string>();
    for (const ownKey of ownKeys) {
      if (
        typeof ownKey !== "string" ||
        (!requiredKeys.includes(ownKey) && !optionalKeys.includes(ownKey)) ||
        seen.has(ownKey)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, ownKey);
      if (
        !descriptor ||
        !("value" in descriptor) ||
        descriptor.enumerable !== true ||
        descriptor.value === undefined
      ) {
        return undefined;
      }
      seen.add(ownKey);
      entries.push(Object.freeze({ key: ownKey, value: descriptor.value }));
    }
    if (requiredKeys.some((key) => !seen.has(key))) {
      return undefined;
    }
    return Object.freeze({ entries: Object.freeze(entries) });
  } catch {
    return undefined;
  }
}

function valueOf(snapshot: ExactData, key: string): unknown {
  return snapshot.entries.find((entry) => entry.key === key)?.value;
}

function hasKey(snapshot: ExactData, key: string): boolean {
  return snapshot.entries.some((entry) => entry.key === key);
}

function hasUtf8Length(value: string, minimum: number, maximum: number): boolean {
  const length = TEXT_ENCODER.encode(value).byteLength;
  return length >= minimum && length <= maximum;
}

function isIdentifier(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8Length(value, 1, 256) &&
    ID_PATTERN.test(value);
}

function isHostIdentifier(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8Length(value, 1, 256) &&
    HOST_ID_PATTERN.test(value);
}

function isDigest(value: unknown): value is Digest {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= MAX_REVISION;
}

function isStoreRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= MAX_REVISION;
}

function isTime(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER;
}

function isState(value: unknown): value is SessionState {
  return value === "active" || value === "archived" || value === "purging" || value === "purged";
}

function isPersistence(value: unknown): value is SessionPersistence {
  return value === "ephemeral" || value === "encrypted";
}

function isCommandKind(value: unknown): value is SessionCommandKind {
  return value === "create" ||
    value === "set-archive-state" ||
    value === "begin-purge" ||
    value === "finish-purge";
}

function isCommandStage(value: unknown): value is SessionCommandStage {
  return value === "prepared" ||
    value === "key-scope-dispatched" ||
    value === "key-scope-recorded" ||
    value === "destroy-dispatched" ||
    value === "destroy-outcome-unknown" ||
    value === "destroy-recorded" ||
    value === "proposal-recorded" ||
    value === "session-committed" ||
    value === "completed";
}

function copyRef<K extends "session" | "secure-content">(
  input: unknown,
  expectedKind: K,
): ExactRef<K> | undefined {
  const snapshot = readExactData(input, ["kind", "id", "revision"]);
  if (!snapshot) {
    return undefined;
  }
  const kind = valueOf(snapshot, "kind");
  const id = valueOf(snapshot, "id");
  const revision = valueOf(snapshot, "revision");
  if (kind !== expectedKind || !isIdentifier(id) || !isRevision(revision)) {
    return undefined;
  }
  return Object.freeze({ kind: expectedKind, id, revision });
}

function copyOwner(input: unknown): Readonly<{ owner: OwnerScope; digest: Digest }> | undefined {
  const snapshot = readExactData(input, ["appId", "ownerSubjectId"]);
  if (!snapshot) {
    return undefined;
  }
  const appId = valueOf(snapshot, "appId");
  const ownerSubjectId = valueOf(snapshot, "ownerSubjectId");
  if (typeof appId !== "string" || !isHostIdentifier(ownerSubjectId)) {
    return undefined;
  }
  try {
    const digest = deriveOwnerNamespaceDigest({ appId, ownerSubjectId });
    if (!isDigest(digest)) {
      return undefined;
    }
    return Object.freeze({
      owner: Object.freeze({ appId, ownerSubjectId }),
      digest,
    });
  } catch {
    return undefined;
  }
}

function copyRuntimeIdentity(input: unknown): PreparedRuntime | undefined {
  const snapshot = readExactData(
    input,
    ["app", "ownerSubjectId", "runtimeInstanceId", "namespaceDigest"],
  );
  if (!snapshot) {
    return undefined;
  }
  const ownerSubjectId = valueOf(snapshot, "ownerSubjectId");
  const runtimeInstanceId = valueOf(snapshot, "runtimeInstanceId");
  const namespaceDigest = valueOf(snapshot, "namespaceDigest");
  if (
    !isHostIdentifier(ownerSubjectId) ||
    !isHostIdentifier(runtimeInstanceId) ||
    !isDigest(namespaceDigest)
  ) {
    return undefined;
  }
  try {
    const app = validateAppIdentity(valueOf(snapshot, "app"));
    const owner = Object.freeze({
      appId: app.appId,
      ownerSubjectId,
    });
    const expectedDigest = deriveOwnerNamespaceDigest(owner);
    if (namespaceDigest !== expectedDigest) {
      return undefined;
    }
    const runtimeIdentity = Object.freeze({
      app: Object.freeze({
        appId: app.appId,
        appVersion: app.appVersion,
        dataCompatibilityVersion: app.dataCompatibilityVersion,
      }),
      ownerSubjectId,
      runtimeInstanceId,
      namespaceDigest,
    });
    return Object.freeze({ runtimeIdentity, owner, ownerDigest: namespaceDigest });
  } catch {
    return undefined;
  }
}

function copyClock(input: unknown): ClockReading | undefined {
  const snapshot = readExactData(input, ["wallTimeMs", "monotonicMs", "clockFingerprint"]);
  if (!snapshot) {
    return undefined;
  }
  const wallTimeMs = valueOf(snapshot, "wallTimeMs");
  const monotonicMs = valueOf(snapshot, "monotonicMs");
  const clockFingerprint = valueOf(snapshot, "clockFingerprint");
  if (!isTime(wallTimeMs) || !isTime(monotonicMs) || !isHostIdentifier(clockFingerprint)) {
    return undefined;
  }
  return Object.freeze({ wallTimeMs, monotonicMs, clockFingerprint });
}

function copyCore(input: unknown): SessionCoreRecord | undefined {
  const snapshot = readExactData(
    input,
    [
      "schemaVersion",
      "owner",
      "ownerNamespaceDigest",
      "ref",
      "state",
      "persistence",
      "createdAtMs",
      "updatedAtMs",
    ],
    ["keyScopeRef"],
  );
  if (!snapshot || valueOf(snapshot, "schemaVersion") !== 1) {
    return undefined;
  }
  const copiedOwner = copyOwner(valueOf(snapshot, "owner"));
  const ownerNamespaceDigest = valueOf(snapshot, "ownerNamespaceDigest");
  const ref = copyRef(valueOf(snapshot, "ref"), "session");
  const state = valueOf(snapshot, "state");
  const persistence = valueOf(snapshot, "persistence");
  const createdAtMs = valueOf(snapshot, "createdAtMs");
  const updatedAtMs = valueOf(snapshot, "updatedAtMs");
  if (
    !copiedOwner ||
    !isDigest(ownerNamespaceDigest) ||
    ownerNamespaceDigest !== copiedOwner.digest ||
    !ref ||
    !isState(state) ||
    !isPersistence(persistence) ||
    !isTime(createdAtMs) ||
    !isTime(updatedAtMs) ||
    updatedAtMs < createdAtMs
  ) {
    return undefined;
  }
  const hasKeyScope = hasKey(snapshot, "keyScopeRef");
  const keyScopeRef = hasKeyScope
    ? copyRef(valueOf(snapshot, "keyScopeRef"), "secure-content")
    : undefined;
  if (
    (hasKeyScope && !keyScopeRef) ||
    (persistence === "encrypted" && state !== "purged" && !keyScopeRef) ||
    ((persistence === "ephemeral" || state === "purged") && hasKeyScope)
  ) {
    return undefined;
  }
  const base = {
    schemaVersion: 1 as const,
    owner: copiedOwner.owner,
    ownerNamespaceDigest,
    ref,
    state,
    persistence,
    createdAtMs,
    updatedAtMs,
  };
  return keyScopeRef === undefined
    ? Object.freeze(base)
    : Object.freeze({ ...base, keyScopeRef });
}

function copyStoredRecord(input: unknown): SessionStoredRecord | undefined {
  const snapshot = readExactData(input, ["schemaVersion", "core", "acceptedClock"]);
  if (!snapshot || valueOf(snapshot, "schemaVersion") !== 1) {
    return undefined;
  }
  const core = copyCore(valueOf(snapshot, "core"));
  const acceptedClock = copyClock(valueOf(snapshot, "acceptedClock"));
  if (!core || !acceptedClock) {
    return undefined;
  }
  return Object.freeze({ schemaVersion: 1, core, acceptedClock });
}

function copyDestroyReceipt(input: unknown): SecureContentDestroyReceipt | undefined {
  const snapshot = readExactData(input, ["ref", "keyDestroyed", "cleanup", "idempotencyKey"]);
  if (!snapshot) {
    return undefined;
  }
  const ref = copyRef(valueOf(snapshot, "ref"), "secure-content");
  const keyDestroyed = valueOf(snapshot, "keyDestroyed");
  const cleanup = valueOf(snapshot, "cleanup");
  const idempotencyKey = valueOf(snapshot, "idempotencyKey");
  if (
    !ref ||
    keyDestroyed !== true ||
    (cleanup !== "pending" && cleanup !== "complete") ||
    !isIdentifier(idempotencyKey)
  ) {
    return undefined;
  }
  return Object.freeze({ ref, keyDestroyed: true, cleanup, idempotencyKey });
}

function hasSurrogatePairSafety(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);
    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) {
        return false;
      }
      index += 1;
    } else if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
      return false;
    }
  }
  return true;
}

function canonicalJson(input: unknown): string {
  const active = new WeakSet<object>();

  const visit = (value: unknown): string => {
    if (value === null) {
      return "null";
    }
    if (typeof value === "boolean") {
      return value ? "true" : "false";
    }
    if (typeof value === "string") {
      if (!hasSurrogatePairSafety(value)) {
        storageFault();
      }
      return JSON.stringify(value);
    }
    if (typeof value === "number") {
      if (!Number.isSafeInteger(value) || Object.is(value, -0)) {
        storageFault();
      }
      return String(value);
    }
    if (typeof value !== "object") {
      storageFault();
    }
    if (active.has(value)) {
      storageFault();
    }
    try {
      active.add(value);
      if (Array.isArray(value)) {
        if (Object.getPrototypeOf(value) !== Array.prototype) {
          storageFault();
        }
        const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length");
        if (
          !lengthDescriptor ||
          !("value" in lengthDescriptor) ||
          !Number.isSafeInteger(lengthDescriptor.value) ||
          lengthDescriptor.value < 0
        ) {
          storageFault();
        }
        const ownKeys = Reflect.ownKeys(value);
        if (ownKeys.length !== lengthDescriptor.value + 1) {
          storageFault();
        }
        const members: string[] = [];
        for (let index = 0; index < lengthDescriptor.value; index += 1) {
          const key = String(index);
          const descriptor = Object.getOwnPropertyDescriptor(value, key);
          if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
            storageFault();
          }
          members.push(visit(descriptor.value));
        }
        active.delete(value);
        return "[" + members.join(",") + "]";
      }
      if (Object.getPrototypeOf(value) !== Object.prototype) {
        storageFault();
      }
      const ownKeys = Reflect.ownKeys(value);
      if (ownKeys.some((key) => typeof key !== "string")) {
        storageFault();
      }
      const keys = ownKeys as string[];
      const entries: Array<Readonly<{ key: string; value: unknown }>> = [];
      for (const key of keys) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (
          !descriptor ||
          !("value" in descriptor) ||
          descriptor.enumerable !== true ||
          descriptor.value === undefined ||
          !hasSurrogatePairSafety(key)
        ) {
          storageFault();
        }
        entries.push(Object.freeze({ key, value: descriptor.value }));
      }
      entries.sort((left, right) => left.key < right.key ? -1 : left.key > right.key ? 1 : 0);
      const members = entries.map((entry) => JSON.stringify(entry.key) + ":" + visit(entry.value));
      active.delete(value);
      return "{" + members.join(",") + "}";
    } catch (error) {
      active.delete(value);
      if (isCanonicalRuntimeError(error)) {
        throw error;
      }
      storageFault();
    }
  };

  return visit(input);
}

function destroyHostIdempotencyKey(commandId: string): string {
  return "session-host-destroy:" + sha256Hex(TEXT_ENCODER.encode(commandId));
}

function expectedChangedFieldsDigest(
  kind: SessionCommandKind,
  persistence: SessionPersistence | null,
  state: SessionState,
): Digest {
  const keyScopeRefCleared = kind === "finish-purge" && persistence === "encrypted";
  const canonical =
    "{\"keyScopeRefCleared\":" + (keyScopeRefCleared ? "true" : "false") +
    ",\"state\":" + JSON.stringify(state) + "}";
  return sha256Digest(TEXT_ENCODER.encode("prologue-session-changed-fields-v1\0" + canonical));
}

function exactBytes(input: unknown): Uint8Array | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (
      Object.getPrototypeOf(input) !== Uint8Array.prototype ||
      !(input instanceof Uint8Array) ||
      input.byteLength > MAX_CODEC_BYTES
    ) {
      return undefined;
    }
    return new Uint8Array(input);
  } catch {
    return undefined;
  }
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) {
    return false;
  }
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}

function codecFor<T extends object>(
  codecId: string,
  copy: (input: unknown) => T | undefined,
): CanonicalStoreCodec<T> {
  const codec: CanonicalStoreCodec<T> = {
    codecId,
    codecVersion: 1,
    encode(value: Readonly<T>): Uint8Array {
      const copied = copy(value);
      if (!copied) {
        storageFault();
      }
      const bytes = TEXT_ENCODER.encode(canonicalJson(copied));
      if (bytes.byteLength > MAX_CODEC_BYTES) {
        storageFault();
      }
      return new Uint8Array(bytes);
    },
    decode(bytes: Uint8Array): Readonly<T> {
      const source = exactBytes(bytes);
      if (!source) {
        storageFault();
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(TEXT_DECODER.decode(source));
      } catch {
        storageFault();
      }
      const copied = copy(parsed);
      if (!copied) {
        storageFault();
      }
      const reencoded = TEXT_ENCODER.encode(canonicalJson(copied));
      if (reencoded.byteLength > MAX_CODEC_BYTES || !equalBytes(source, reencoded)) {
        storageFault();
      }
      return copied;
    },
  };
  return Object.freeze(codec);
}

function copyCommand(input: unknown): SessionCommandRecord | undefined {
  const snapshot = readExactData(input, [
    "schemaVersion",
    "commandId",
    "commandFingerprint",
    "kind",
    "sessionId",
    "requestedRevision",
    "persistence",
    "targetState",
    "acceptedClock",
    "stage",
    "keyScopeRef",
    "keyScopeReceiptDigest",
    "destroyReceipt",
    "proposal",
    "resultRef",
    "resultState",
    "resultChangedFieldsDigest",
  ]);
  if (!snapshot || valueOf(snapshot, "schemaVersion") !== 1) {
    return undefined;
  }
  const commandId = valueOf(snapshot, "commandId");
  const commandFingerprint = valueOf(snapshot, "commandFingerprint");
  const kind = valueOf(snapshot, "kind");
  const sessionId = valueOf(snapshot, "sessionId");
  const requestedRevision = valueOf(snapshot, "requestedRevision");
  const persistenceValue = valueOf(snapshot, "persistence");
  const targetStateValue = valueOf(snapshot, "targetState");
  const acceptedClock = copyClock(valueOf(snapshot, "acceptedClock"));
  const stage = valueOf(snapshot, "stage");
  const keyScopeRefValue = valueOf(snapshot, "keyScopeRef");
  const keyScopeReceiptDigestValue = valueOf(snapshot, "keyScopeReceiptDigest");
  const destroyReceiptValue = valueOf(snapshot, "destroyReceipt");
  const proposalValue = valueOf(snapshot, "proposal");
  const resultRefValue = valueOf(snapshot, "resultRef");
  const resultStateValue = valueOf(snapshot, "resultState");
  const resultChangedFieldsDigestValue = valueOf(snapshot, "resultChangedFieldsDigest");

  if (
    !isIdentifier(commandId) ||
    !isDigest(commandFingerprint) ||
    !isCommandKind(kind) ||
    !isIdentifier(sessionId) ||
    !isStoreRevision(requestedRevision) ||
    !acceptedClock ||
    !isCommandStage(stage)
  ) {
    return undefined;
  }
  const persistence = persistenceValue === null
    ? null
    : isPersistence(persistenceValue)
    ? persistenceValue
    : undefined;
  const targetState = targetStateValue === null
    ? null
    : targetStateValue === "active" || targetStateValue === "archived"
    ? targetStateValue
    : undefined;
  if (persistence === undefined || targetState === undefined) {
    return undefined;
  }
  const keyScopeRef = keyScopeRefValue === null
    ? null
    : copyRef(keyScopeRefValue, "secure-content");
  const keyScopeReceiptDigest = keyScopeReceiptDigestValue === null
    ? null
    : isDigest(keyScopeReceiptDigestValue)
    ? keyScopeReceiptDigestValue
    : undefined;
  const destroyReceipt = destroyReceiptValue === null
    ? null
    : copyDestroyReceipt(destroyReceiptValue);
  const proposal = proposalValue === null ? null : copyStoredRecord(proposalValue);
  const resultRef = resultRefValue === null ? null : copyRef(resultRefValue, "session");
  const resultState = resultStateValue === null
    ? null
    : isState(resultStateValue)
    ? resultStateValue
    : undefined;
  const resultChangedFieldsDigest = resultChangedFieldsDigestValue === null
    ? null
    : isDigest(resultChangedFieldsDigestValue)
    ? resultChangedFieldsDigestValue
    : undefined;
  if (
    keyScopeRef === undefined ||
    keyScopeReceiptDigest === undefined ||
    destroyReceipt === undefined ||
    proposal === undefined ||
    resultRef === undefined ||
    resultState === undefined ||
    resultChangedFieldsDigest === undefined
  ) {
    return undefined;
  }

  if (kind === "create") {
    if (requestedRevision !== 0 || !persistence || targetState !== null) {
      return undefined;
    }
  } else if (kind === "set-archive-state") {
    if (!isRevision(requestedRevision) || persistence !== null || targetState === null) {
      return undefined;
    }
  } else if (kind === "begin-purge") {
    if (!isRevision(requestedRevision) || persistence !== null || targetState !== null) {
      return undefined;
    }
  } else if (!isRevision(requestedRevision) || !persistence || targetState !== null) {
    return undefined;
  }

  const encryptedCreate = kind === "create" && persistence === "encrypted";
  const encryptedFinish = kind === "finish-purge" && persistence === "encrypted";
  const hasRecordedKey = stage === "key-scope-recorded" ||
    stage === "proposal-recorded" ||
    stage === "session-committed" ||
    stage === "completed";
  const hasFinishKey = stage === "destroy-dispatched" ||
    stage === "destroy-outcome-unknown" ||
    stage === "destroy-recorded" ||
    stage === "proposal-recorded" ||
    stage === "session-committed" ||
    stage === "completed";
  const keyRequired = encryptedCreate ? hasRecordedKey : encryptedFinish ? hasFinishKey : false;
  if (
    (keyRequired && keyScopeRef === null) ||
    (!keyRequired && keyScopeRef !== null) ||
    (encryptedCreate && hasRecordedKey && keyScopeReceiptDigest === null) ||
    ((!encryptedCreate || !hasRecordedKey) && keyScopeReceiptDigest !== null)
  ) {
    return undefined;
  }

  const destroyRequired = encryptedFinish && (
    stage === "destroy-recorded" ||
    stage === "proposal-recorded" ||
    stage === "session-committed" ||
    stage === "completed"
  );
  if ((destroyRequired && destroyReceipt === null) || (!destroyRequired && destroyReceipt !== null)) {
    return undefined;
  }
  if (
    destroyReceipt !== null &&
    (keyScopeRef === null ||
      destroyReceipt.ref.id !== keyScopeRef.id ||
      destroyReceipt.ref.revision !== keyScopeRef.revision + 1)
  ) {
    return undefined;
  }

  const proposalRequired = stage === "proposal-recorded" ||
    stage === "session-committed" ||
    stage === "completed";
  if ((proposalRequired && proposal === null) || (!proposalRequired && proposal !== null)) {
    return undefined;
  }
  if (proposal !== null) {
    if (
      !sameCanonical(proposal.acceptedClock, acceptedClock) ||
      proposal.core.ref.id !== sessionId ||
      proposal.core.ref.revision !== requestedRevision + 1 ||
      proposal.core.updatedAtMs !== acceptedClock.wallTimeMs ||
      (kind === "create" && proposal.core.createdAtMs !== acceptedClock.wallTimeMs)
    ) {
      return undefined;
    }
    const expectedState = kind === "create"
      ? "active"
      : kind === "set-archive-state"
      ? targetState
      : kind === "begin-purge"
      ? "purging"
      : "purged";
    if (proposal.core.state !== expectedState) {
      return undefined;
    }
    if (
      (kind === "create" && proposal.core.persistence !== persistence) ||
      (kind !== "create" && kind !== "finish-purge" && proposal.core.persistence === undefined) ||
      (kind === "finish-purge" && proposal.core.persistence !== persistence)
    ) {
      return undefined;
    }
    if (
      (encryptedCreate && proposal.core.keyScopeRef?.id !== keyScopeRef?.id) ||
      (encryptedCreate && proposal.core.keyScopeRef?.revision !== keyScopeRef?.revision) ||
      (kind === "finish-purge" && proposal.core.keyScopeRef !== undefined)
    ) {
      return undefined;
    }
  }

  const resultRequired = stage === "session-committed" || stage === "completed";
  if (
    (resultRequired && (resultRef === null || resultState === null)) ||
    (!resultRequired && (resultRef !== null || resultState !== null || resultChangedFieldsDigest !== null))
  ) {
    return undefined;
  }
  if (
    resultRequired &&
    (proposal === null ||
      resultRef?.id !== proposal.core.ref.id ||
      resultRef.revision !== proposal.core.ref.revision ||
      resultState !== proposal.core.state ||
      (kind !== "create" && resultChangedFieldsDigest === null) ||
      (kind === "create" && resultChangedFieldsDigest !== null))
  ) {
    return undefined;
  }
  if (
    resultRequired &&
    kind !== "create" &&
    resultState !== null &&
    resultChangedFieldsDigest !== expectedChangedFieldsDigest(kind, persistence, resultState)
  ) {
    return undefined;
  }
  if (
    destroyReceipt !== null &&
    destroyReceipt.idempotencyKey !== destroyHostIdempotencyKey(commandId)
  ) {
    return undefined;
  }

  if (!isStageAllowed(kind, persistence, stage)) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1,
    commandId,
    commandFingerprint,
    kind,
    sessionId,
    requestedRevision,
    persistence,
    targetState,
    acceptedClock,
    stage,
    keyScopeRef,
    keyScopeReceiptDigest,
    destroyReceipt,
    proposal,
    resultRef,
    resultState,
    resultChangedFieldsDigest,
  });
}

function isStageAllowed(
  kind: SessionCommandKind,
  persistence: SessionPersistence | null,
  stage: SessionCommandStage,
): boolean {
  if (kind === "create") {
    return persistence === "encrypted"
      ? stage === "prepared" ||
        stage === "key-scope-dispatched" ||
        stage === "key-scope-recorded" ||
        stage === "proposal-recorded" ||
        stage === "session-committed" ||
        stage === "completed"
      : stage === "prepared" ||
        stage === "proposal-recorded" ||
        stage === "session-committed" ||
        stage === "completed";
  }
  if (kind === "set-archive-state" || kind === "begin-purge") {
    return stage === "prepared" ||
      stage === "proposal-recorded" ||
      stage === "session-committed" ||
      stage === "completed";
  }
  if (persistence === "encrypted") {
    return stage === "prepared" ||
      stage === "destroy-dispatched" ||
      stage === "destroy-outcome-unknown" ||
      stage === "destroy-recorded" ||
      stage === "proposal-recorded" ||
      stage === "session-committed" ||
      stage === "completed";
  }
  return stage === "prepared" ||
    stage === "proposal-recorded" ||
    stage === "session-committed" ||
    stage === "completed";
}

function isCommandEnvelopeRevisionAllowed(
  record: SessionCommandRecord,
  revision: number,
): boolean {
  if (record.stage === "prepared") {
    return revision === 1;
  }
  if (record.kind === "create" && record.persistence === "encrypted") {
    return (record.stage === "key-scope-dispatched" && revision === 2) ||
      (record.stage === "key-scope-recorded" && revision === 3) ||
      (record.stage === "proposal-recorded" && revision === 4) ||
      (record.stage === "session-committed" && revision === 5) ||
      (record.stage === "completed" && revision === 6);
  }
  if (record.kind === "finish-purge" && record.persistence === "encrypted") {
    if (record.stage === "destroy-dispatched") {
      return revision === 2;
    }
    if (record.stage === "destroy-outcome-unknown") {
      return revision === 3;
    }
    if (record.stage === "destroy-recorded") {
      return revision === 3 || revision === 4;
    }
    if (record.stage === "proposal-recorded") {
      return revision === 4 || revision === 5;
    }
    if (record.stage === "session-committed") {
      return revision === 5 || revision === 6;
    }
    return record.stage === "completed" && (revision === 6 || revision === 7);
  }
  return (record.stage === "proposal-recorded" && revision === 2) ||
    (record.stage === "session-committed" && revision === 3) ||
    (record.stage === "completed" && revision === 4);
}

function copyClaim(input: unknown): SessionCreateClaim | undefined {
  const snapshot = readExactData(input, [
    "schemaVersion",
    "sessionId",
    "commandId",
    "commandFingerprint",
    "status",
  ]);
  if (!snapshot || valueOf(snapshot, "schemaVersion") !== 1) {
    return undefined;
  }
  const sessionId = valueOf(snapshot, "sessionId");
  const commandId = valueOf(snapshot, "commandId");
  const commandFingerprint = valueOf(snapshot, "commandFingerprint");
  const status = valueOf(snapshot, "status");
  if (
    !isIdentifier(sessionId) ||
    !isIdentifier(commandId) ||
    !isDigest(commandFingerprint) ||
    (status !== "reserved" && status !== "committed")
  ) {
    return undefined;
  }
  return Object.freeze({ schemaVersion: 1, sessionId, commandId, commandFingerprint, status });
}

function sameCanonical(left: unknown, right: unknown): boolean {
  try {
    return canonicalJson(left) === canonicalJson(right);
  } catch {
    return false;
  }
}

function isCanonicalRuntimeError(input: unknown): input is Readonly<{ code: string }> {
  if (typeof input !== "object" || input === null) {
    return false;
  }
  try {
    if (Object.getPrototypeOf(input) !== Error.prototype || !Object.isFrozen(input)) {
      return false;
    }
    const codeDescriptor = Object.getOwnPropertyDescriptor(input, "code");
    if (
      !codeDescriptor ||
      !("value" in codeDescriptor) ||
      typeof codeDescriptor.value !== "string"
    ) {
      return false;
    }
    const context: { safeRef?: string; causeRef?: string; currentRevision?: number } = {};
    for (const key of ["safeRef", "causeRef", "currentRevision"] as const) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (descriptor !== undefined) {
        if (!("value" in descriptor)) {
          return false;
        }
        if (key === "currentRevision") {
          context.currentRevision = descriptor.value as number;
        } else {
          context[key] = descriptor.value as string;
        }
      }
    }
    const expected = createRuntimeHostError(
      codeDescriptor.value as Parameters<typeof createRuntimeHostError>[0],
      context,
    );
    const receivedKeys = Reflect.ownKeys(input);
    const expectedKeys = Reflect.ownKeys(expected);
    if (
      receivedKeys.length !== expectedKeys.length ||
      receivedKeys.some((key) => typeof key !== "string" || !expectedKeys.includes(key))
    ) {
      return false;
    }
    return expectedKeys.every((key) => {
      const received = Object.getOwnPropertyDescriptor(input, key);
      const canonical = Object.getOwnPropertyDescriptor(expected, key);
      return !!received &&
        !!canonical &&
        "value" in received &&
        "value" in canonical &&
        received.value === canonical.value &&
        received.configurable === canonical.configurable &&
        received.enumerable === canonical.enumerable &&
        received.writable === canonical.writable;
    });
  } catch {
    return false;
  }
}

function rethrowAtomicError(error: unknown): never {
  if (isCanonicalRuntimeError(error)) {
    throw error;
  }
  storageFault();
}

function intrinsicCommandFingerprint(
  ownerDigest: Digest,
  command: SessionCommandRecord,
): Digest {
  const persistence = command.kind === "create"
    ? JSON.stringify(command.persistence)
    : "null";
  const targetState = command.kind === "set-archive-state"
    ? JSON.stringify(command.targetState)
    : "null";
  const canonical =
    "{\"kind\":" + JSON.stringify(command.kind) +
    ",\"ownerNamespaceDigest\":" + JSON.stringify(ownerDigest) +
    ",\"persistence\":" + persistence +
    ",\"requestedRevision\":" + String(command.requestedRevision) +
    ",\"sessionId\":" + JSON.stringify(command.sessionId) +
    ",\"targetState\":" + targetState + "}";
  return sha256Digest(TEXT_ENCODER.encode("prologue-session-command-v1\0" + canonical));
}

function hasIntrinsicCommandFingerprint(
  command: SessionCommandRecord,
  ownerDigest: Digest,
): boolean {
  return command.commandFingerprint === intrinsicCommandFingerprint(ownerDigest, command);
}

function captureAtomicStore(input: unknown): CapturedAtomicStore | undefined {
  const snapshot = readExactData(input, ["get", "list", "commit"]);
  if (!snapshot) {
    return undefined;
  }
  const get = valueOf(snapshot, "get");
  const list = valueOf(snapshot, "list");
  const commit = valueOf(snapshot, "commit");
  if (typeof get !== "function" || typeof list !== "function" || typeof commit !== "function") {
    return undefined;
  }
  try {
    const bind = Function.prototype.bind;
    return Object.freeze({
      get: bind.call(get, input) as AtomicStorePort["get"],
      commit: bind.call(commit, input) as AtomicStorePort["commit"],
    });
  } catch {
    return undefined;
  }
}

function inputFingerprint<T extends object>(
  owner: OwnerScope,
  kind: string,
  id: string,
  expectedRevision: number,
  value: T,
  codec: CanonicalStoreCodec<T>,
): Digest {
  try {
    return computeAtomicCommitFingerprint({
      owner,
      kind,
      id,
      expectedRevision,
      value,
      codec,
    });
  } catch {
    storageFault();
  }
}

function validateCommitReceipt(
  input: unknown,
  expected: Readonly<{
    kind: string;
    id: string;
    expectedRevision: number;
    valueDigest: Digest;
    inputFingerprint: Digest;
  }>,
): number {
  const snapshot = readExactData(
    input,
    ["ref", "previousRevision", "revision", "inputFingerprint", "valueDigest"],
  );
  if (!snapshot) {
    storageFault();
  }
  const ref = copyRefAny(valueOf(snapshot, "ref"));
  const previousRevision = valueOf(snapshot, "previousRevision");
  const revision = valueOf(snapshot, "revision");
  const receivedFingerprint = valueOf(snapshot, "inputFingerprint");
  const valueDigest = valueOf(snapshot, "valueDigest");
  if (
    !ref ||
    ref.kind !== expected.kind ||
    ref.id !== expected.id ||
    previousRevision !== expected.expectedRevision ||
    revision !== expected.expectedRevision + 1 ||
    ref.revision !== revision ||
    receivedFingerprint !== expected.inputFingerprint ||
    valueDigest !== expected.valueDigest
  ) {
    storageFault();
  }
  return revision;
}

function copyRefAny(input: unknown): Readonly<{ kind: string; id: string; revision: number }> | undefined {
  const snapshot = readExactData(input, ["kind", "id", "revision"]);
  if (!snapshot) {
    return undefined;
  }
  const kind = valueOf(snapshot, "kind");
  const id = valueOf(snapshot, "id");
  const revision = valueOf(snapshot, "revision");
  if (
    typeof kind !== "string" ||
    !/^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/.test(kind) ||
    !isIdentifier(id) ||
    !isRevision(revision)
  ) {
    return undefined;
  }
  return Object.freeze({ kind, id, revision });
}

function digestFor<T extends object>(codec: CanonicalStoreCodec<T>, value: T): Digest {
  let bytes: Uint8Array;
  try {
    bytes = codec.encode(value);
  } catch {
    storageFault();
  }
  const copied = exactBytes(bytes);
  if (!copied) {
    storageFault();
  }
  return sha256Digest(copied);
}

function commandTransitionAllowed(
  current: SessionCommandRecord,
  next: SessionCommandRecord,
): boolean {
  if (
    current.commandId !== next.commandId ||
    current.commandFingerprint !== next.commandFingerprint ||
    current.kind !== next.kind ||
    current.sessionId !== next.sessionId ||
    current.requestedRevision !== next.requestedRevision ||
    current.persistence !== next.persistence ||
    current.targetState !== next.targetState ||
    !sameCanonical(current.acceptedClock, next.acceptedClock)
  ) {
    return false;
  }
  const unchangedExcept = (except: readonly string[]): boolean => {
    const facts: readonly Readonly<{ name: string; current: unknown; next: unknown }>[] = [
      Object.freeze({ name: "keyScopeRef", current: current.keyScopeRef, next: next.keyScopeRef }),
      Object.freeze({
        name: "keyScopeReceiptDigest",
        current: current.keyScopeReceiptDigest,
        next: next.keyScopeReceiptDigest,
      }),
      Object.freeze({ name: "destroyReceipt", current: current.destroyReceipt, next: next.destroyReceipt }),
      Object.freeze({ name: "proposal", current: current.proposal, next: next.proposal }),
      Object.freeze({ name: "resultRef", current: current.resultRef, next: next.resultRef }),
      Object.freeze({ name: "resultState", current: current.resultState, next: next.resultState }),
      Object.freeze({
        name: "resultChangedFieldsDigest",
        current: current.resultChangedFieldsDigest,
        next: next.resultChangedFieldsDigest,
      }),
    ];
    return facts.every((fact) => except.includes(fact.name) || sameCanonical(fact.current, fact.next));
  };

  const proposalWasAdded = (): boolean =>
    current.proposal === null && next.proposal !== null && unchangedExcept(["proposal"]);
  const destroyReceiptWasAdded = (): boolean =>
    current.destroyReceipt === null && next.destroyReceipt !== null && unchangedExcept(["destroyReceipt"]);
  const resultWasAdded = (): boolean => {
    if (
      current.proposal === null ||
      current.resultRef !== null ||
      current.resultState !== null ||
      current.resultChangedFieldsDigest !== null ||
      next.resultRef === null ||
      next.resultState === null ||
      next.resultRef.id !== current.proposal.core.ref.id ||
      next.resultRef.revision !== current.proposal.core.ref.revision ||
      next.resultState !== current.proposal.core.state
    ) {
      return false;
    }
    const expectedDigest = current.kind === "create"
      ? null
      : expectedChangedFieldsDigest(current.kind, current.persistence, current.proposal.core.state);
    return next.resultChangedFieldsDigest === expectedDigest &&
      unchangedExcept(["resultRef", "resultState", "resultChangedFieldsDigest"]);
  };

  const currentStage = current.stage;
  const nextStage = next.stage;
  if (currentStage === "prepared") {
    if (current.kind === "create" && current.persistence === "encrypted") {
      return nextStage === "key-scope-dispatched" && unchangedExcept([]);
    }
    if (current.kind === "finish-purge" && current.persistence === "encrypted") {
      return nextStage === "destroy-dispatched" &&
        current.keyScopeRef === null &&
        next.keyScopeRef !== null &&
        unchangedExcept(["keyScopeRef"]);
    }
    return nextStage === "proposal-recorded" && proposalWasAdded();
  }
  if (currentStage === "key-scope-dispatched") {
    return nextStage === "key-scope-recorded" &&
      current.keyScopeRef === null &&
      current.keyScopeReceiptDigest === null &&
      next.keyScopeRef !== null &&
      next.keyScopeReceiptDigest !== null &&
      unchangedExcept(["keyScopeRef", "keyScopeReceiptDigest"]);
  }
  if (currentStage === "key-scope-recorded" || currentStage === "destroy-recorded") {
    return nextStage === "proposal-recorded" && proposalWasAdded();
  }
  if (currentStage === "destroy-dispatched") {
    if (nextStage === "destroy-outcome-unknown") {
      return unchangedExcept([]);
    }
    return nextStage === "destroy-recorded" && destroyReceiptWasAdded();
  }
  if (currentStage === "destroy-outcome-unknown") {
    return nextStage === "destroy-recorded" && destroyReceiptWasAdded();
  }
  if (currentStage === "proposal-recorded") {
    return nextStage === "session-committed" && resultWasAdded();
  }
  if (currentStage === "session-committed") {
    return nextStage === "completed" && unchangedExcept([]);
  }
  return false;
}

function expectedProposalForCommand(
  runtimeIdentity: RuntimeIdentity,
  command: SessionCommandRecord,
  current: SessionStoredEnvelope | null,
): SessionStoredRecord | undefined {
  try {
    if (command.kind === "create") {
      if (current !== null || command.persistence === null) {
        return undefined;
      }
      const result = command.persistence === "encrypted"
        ? command.keyScopeRef === null
          ? undefined
          : createSessionCore({
            runtimeIdentity,
            sessionId: command.sessionId,
            persistence: "encrypted",
            createdAtMs: command.acceptedClock.wallTimeMs,
            keyScopeRef: command.keyScopeRef,
          })
        : command.keyScopeRef !== null
        ? undefined
        : createSessionCore({
          runtimeIdentity,
          sessionId: command.sessionId,
          persistence: "ephemeral",
          createdAtMs: command.acceptedClock.wallTimeMs,
        });
      if (!result || result.status !== "ok") {
        return undefined;
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        core: result.value,
        acceptedClock: command.acceptedClock,
      });
    }

    if (
      current === null ||
      current.ref.id !== command.sessionId ||
      current.ref.revision !== command.requestedRevision ||
      current.record.core.ref.id !== command.sessionId ||
      current.record.core.ref.revision !== command.requestedRevision
    ) {
      return undefined;
    }

    let stateCommand: unknown;
    if (command.kind === "set-archive-state") {
      if (command.targetState === null) {
        return undefined;
      }
      stateCommand = Object.freeze({
        kind: "set-archive-state" as const,
        targetState: command.targetState,
      });
    } else if (command.kind === "begin-purge") {
      stateCommand = Object.freeze({ kind: "begin-purge" as const });
    } else if (command.persistence === "ephemeral") {
      if (
        current.record.core.state !== "purging" ||
        current.record.core.persistence !== "ephemeral" ||
        command.keyScopeRef !== null ||
        command.destroyReceipt !== null
      ) {
        return undefined;
      }
      stateCommand = Object.freeze({
        kind: "finish-purge" as const,
        keyDisposition: Object.freeze({ kind: "not-required" as const }),
      });
    } else {
      const keyScopeRef = current.record.core.keyScopeRef;
      const destroyReceipt = command.destroyReceipt;
      if (
        command.persistence !== "encrypted" ||
        current.record.core.state !== "purging" ||
        current.record.core.persistence !== "encrypted" ||
        keyScopeRef === undefined ||
        command.keyScopeRef === null ||
        destroyReceipt === null ||
        !sameCanonical(command.keyScopeRef, keyScopeRef) ||
        destroyReceipt.ref.kind !== "secure-content" ||
        destroyReceipt.ref.id !== keyScopeRef.id ||
        destroyReceipt.ref.revision !== keyScopeRef.revision + 1 ||
        destroyReceipt.keyDestroyed !== true ||
        destroyReceipt.idempotencyKey !== destroyHostIdempotencyKey(command.commandId)
      ) {
        return undefined;
      }
      stateCommand = Object.freeze({
        kind: "finish-purge" as const,
        keyDisposition: Object.freeze({
          kind: "destroyed" as const,
          proof: Object.freeze({
            ref: Object.freeze({
              kind: "secure-content" as const,
              id: destroyReceipt.ref.id,
              revision: destroyReceipt.ref.revision,
            }),
            keyDestroyed: true as const,
          }),
        }),
      });
    }

    const result = transitionSessionCore({
      runtimeIdentity,
      record: current.record.core,
      expectedRevision: command.requestedRevision,
      command: stateCommand,
      updatedAtMs: command.acceptedClock.wallTimeMs,
    });
    if (result.status !== "ok") {
      return undefined;
    }
    return Object.freeze({
      schemaVersion: 1 as const,
      core: result.value,
      acceptedClock: command.acceptedClock,
    });
  } catch {
    return undefined;
  }
}

function copyCommandEnvelope(input: unknown, commandId: string, ownerDigest: Digest): SessionCommandEnvelope | undefined {
  const snapshot = readExactData(input, ["ref", "ownerDigest", "codecVersion", "value", "valueDigest"]);
  if (!snapshot) {
    return undefined;
  }
  const ref = copyRefAny(valueOf(snapshot, "ref"));
  const receivedOwnerDigest = valueOf(snapshot, "ownerDigest");
  const codecVersion = valueOf(snapshot, "codecVersion");
  const record = copyCommand(valueOf(snapshot, "value"));
  const valueDigest = valueOf(snapshot, "valueDigest");
  if (
    !ref ||
    ref.kind !== "session.command" ||
    ref.id !== commandId ||
    receivedOwnerDigest !== ownerDigest ||
    codecVersion !== 1 ||
    !record ||
    record.commandId !== commandId ||
    !hasIntrinsicCommandFingerprint(record, ownerDigest) ||
    !isCommandEnvelopeRevisionAllowed(record, ref.revision) ||
    (record.proposal !== null && record.proposal.core.ownerNamespaceDigest !== ownerDigest) ||
    !isDigest(valueDigest)
  ) {
    return undefined;
  }
  const canonicalDigest = sha256Digest(TEXT_ENCODER.encode(canonicalJson(record)));
  if (canonicalDigest !== valueDigest) {
    return undefined;
  }
  return Object.freeze({ revision: ref.revision, valueDigest, record });
}

function copySessionEnvelope(input: unknown, sessionId: string, ownerDigest: Digest): SessionStoredEnvelope | undefined {
  const snapshot = readExactData(input, ["ref", "ownerDigest", "codecVersion", "value", "valueDigest"]);
  if (!snapshot) {
    return undefined;
  }
  const storedRef = copyRefAny(valueOf(snapshot, "ref"));
  const receivedOwnerDigest = valueOf(snapshot, "ownerDigest");
  const codecVersion = valueOf(snapshot, "codecVersion");
  const record = copyStoredRecord(valueOf(snapshot, "value"));
  const valueDigest = valueOf(snapshot, "valueDigest");
  if (
    !storedRef ||
    storedRef.kind !== "session.core" ||
    storedRef.id !== sessionId ||
    receivedOwnerDigest !== ownerDigest ||
    codecVersion !== 1 ||
    !record ||
    record.core.ref.id !== sessionId ||
    record.core.ref.revision !== storedRef.revision ||
    record.core.ownerNamespaceDigest !== ownerDigest ||
    !isDigest(valueDigest)
  ) {
    return undefined;
  }
  const canonicalDigest = sha256Digest(TEXT_ENCODER.encode(canonicalJson(record)));
  if (canonicalDigest !== valueDigest) {
    return undefined;
  }
  return Object.freeze({
    ref: Object.freeze({
      kind: "session" as const,
      id: record.core.ref.id,
      revision: record.core.ref.revision,
    }),
    valueDigest,
    record,
  });
}

function copyClaimEnvelope(
  input: unknown,
  sessionId: string,
  ownerDigest: Digest,
): Readonly<{ revision: number; valueDigest: Digest; record: SessionCreateClaim }> | undefined {
  const snapshot = readExactData(input, ["ref", "ownerDigest", "codecVersion", "value", "valueDigest"]);
  if (!snapshot) {
    return undefined;
  }
  const ref = copyRefAny(valueOf(snapshot, "ref"));
  const receivedOwnerDigest = valueOf(snapshot, "ownerDigest");
  const codecVersion = valueOf(snapshot, "codecVersion");
  const record = copyClaim(valueOf(snapshot, "value"));
  const valueDigest = valueOf(snapshot, "valueDigest");
  if (
    !ref ||
    ref.kind !== "session.create-claim" ||
    ref.id !== sessionId ||
    receivedOwnerDigest !== ownerDigest ||
    codecVersion !== 1 ||
    !record ||
    record.sessionId !== sessionId ||
    !(
      (ref.revision === 1 && record.status === "reserved") ||
      (ref.revision === 2 && record.status === "committed")
    ) ||
    !isDigest(valueDigest)
  ) {
    return undefined;
  }
  const canonicalDigest = sha256Digest(TEXT_ENCODER.encode(canonicalJson(record)));
  if (canonicalDigest !== valueDigest) {
    return undefined;
  }
  return Object.freeze({ revision: ref.revision, valueDigest, record });
}

export function createAtomicSessionRepository(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  atomicStore: AtomicStorePort;
}>): SessionRepository {
  const factory = readExactData(input, ["runtimeIdentity", "atomicStore"]);
  const preparedRuntime = factory ? copyRuntimeIdentity(valueOf(factory, "runtimeIdentity")) : undefined;
  const atomicStore = factory ? captureAtomicStore(valueOf(factory, "atomicStore")) : undefined;
  if (!preparedRuntime || !atomicStore) {
    optionsFault();
  }
  const runtimeIdentity = preparedRuntime.runtimeIdentity;
  const owner = preparedRuntime.owner;
  const ownerDigest = preparedRuntime.ownerDigest;
  const coreCodec = codecFor<SessionStoredRecord>("prologue.session.core", copyStoredRecord);
  const commandCodec = codecFor<SessionCommandRecord>("prologue.session.command", copyCommand);
  const claimCodec = codecFor<SessionCreateClaim>("prologue.session.create-claim", copyClaim);

  const readSession = async (sessionId: string): Promise<SessionStoredEnvelope | null> => {
    if (!isIdentifier(sessionId)) {
      optionsFault();
    }
    let result: unknown;
    try {
      result = await atomicStore.get({
        owner,
        kind: "session.core",
        id: sessionId,
        codec: coreCodec,
      });
    } catch (error) {
      return rethrowAtomicError(error);
    }
    if (result === null) {
      return null;
    }
    const envelope = copySessionEnvelope(result, sessionId, ownerDigest);
    if (!envelope) {
      storageFault();
    }
    return envelope;
  };

  const readCommand = async (commandId: string): Promise<SessionCommandEnvelope | null> => {
    if (!isIdentifier(commandId)) {
      optionsFault();
    }
    let result: unknown;
    try {
      result = await atomicStore.get({
        owner,
        kind: "session.command",
        id: commandId,
        codec: commandCodec,
      });
    } catch (error) {
      return rethrowAtomicError(error);
    }
    if (result === null) {
      return null;
    }
    const envelope = copyCommandEnvelope(result, commandId, ownerDigest);
    if (!envelope) {
      storageFault();
    }
    return envelope;
  };

  const readRawClaim = async (
    sessionId: string,
  ): Promise<Readonly<{ revision: number; valueDigest: Digest; record: SessionCreateClaim }> | null> => {
    if (!isIdentifier(sessionId)) {
      optionsFault();
    }
    let result: unknown;
    try {
      result = await atomicStore.get({
        owner,
        kind: "session.create-claim",
        id: sessionId,
        codec: claimCodec,
      });
    } catch (error) {
      return rethrowAtomicError(error);
    }
    if (result === null) {
      return null;
    }
    const envelope = copyClaimEnvelope(result, sessionId, ownerDigest);
    if (!envelope) {
      storageFault();
    }
    return envelope;
  };

  const assertAdvanceCrossRowRelations = async (
    current: SessionCommandRecord,
    next: SessionCommandRecord,
  ): Promise<void> => {
    if (next.stage === "proposal-recorded") {
      const session = await readSession(current.sessionId);
      const expectedProposal = expectedProposalForCommand(runtimeIdentity, current, session);
      if (
        expectedProposal === undefined ||
        next.proposal === null ||
        !sameCanonical(next.proposal, expectedProposal)
      ) {
        storageFault();
      }
      return;
    }

    if (
      current.stage === "prepared" &&
      current.kind === "finish-purge" &&
      current.persistence === "encrypted" &&
      next.stage === "destroy-dispatched"
    ) {
      const session = await readSession(current.sessionId);
      const keyScopeRef = session?.record.core.keyScopeRef;
      if (
        !session ||
        session.ref.id !== current.sessionId ||
        session.ref.revision !== current.requestedRevision ||
        session.record.core.ref.id !== current.sessionId ||
        session.record.core.ref.revision !== current.requestedRevision ||
        session.record.core.state !== "purging" ||
        session.record.core.persistence !== "encrypted" ||
        keyScopeRef === undefined ||
        next.keyScopeRef === null ||
        !sameCanonical(next.keyScopeRef, keyScopeRef)
      ) {
        storageFault();
      }
    }
  };

  const assertSessionCommitCrossRowRelations = async (
    command: SessionCommandEnvelope,
    record: SessionStoredRecord,
    expectedRevision: number,
  ): Promise<void> => {
    const current = await readSession(record.core.ref.id);
    if (current === null || current.ref.revision === expectedRevision) {
      const expectedProposal = expectedProposalForCommand(runtimeIdentity, command.record, current);
      if (expectedProposal === undefined || !sameCanonical(record, expectedProposal)) {
        storageFault();
      }
      return;
    }
    if (current.ref.revision === record.core.ref.revision && !sameCanonical(current.record, record)) {
      storageFault();
    }
  };

  const commitValue = async <T extends object>(inputValue: Readonly<{
    kind: string;
    id: string;
    expectedRevision: number;
    value: T;
    codec: CanonicalStoreCodec<T>;
    idempotencyKey: string;
  }>): Promise<number> => {
    const valueDigest = digestFor(inputValue.codec, inputValue.value);
    const fingerprint = inputFingerprint(
      owner,
      inputValue.kind,
      inputValue.id,
      inputValue.expectedRevision,
      inputValue.value,
      inputValue.codec,
    );
    let receipt: unknown;
    try {
      receipt = await atomicStore.commit({
        owner,
        kind: inputValue.kind,
        id: inputValue.id,
        expectedRevision: inputValue.expectedRevision,
        value: inputValue.value,
        codec: inputValue.codec,
        idempotencyKey: inputValue.idempotencyKey,
        inputFingerprint: fingerprint,
      });
    } catch (error) {
      return rethrowAtomicError(error);
    }
    return validateCommitReceipt(receipt, {
      kind: inputValue.kind,
      id: inputValue.id,
      expectedRevision: inputValue.expectedRevision,
      valueDigest,
      inputFingerprint: fingerprint,
    });
  };

  const getCreateClaim = async (sessionId: string): Promise<Readonly<SessionCreateClaim> | null> => {
    const raw = await readRawClaim(sessionId);
    return raw?.record ?? null;
  };

  const reserveCreateClaim = async (
    claimInput: Readonly<SessionCreateClaim>,
  ): Promise<Readonly<SessionCreateClaim>> => {
    const claim = copyClaim(claimInput);
    if (!claim || claim.status !== "reserved") {
      optionsFault();
    }
    const existing = await readRawClaim(claim.sessionId);
    if (existing) {
      return existing.record;
    }
    try {
      await commitValue({
        kind: "session.create-claim",
        id: claim.sessionId,
        expectedRevision: 0,
        value: claim,
        codec: claimCodec,
        idempotencyKey: "session-store:" + claim.commandId + ":claim",
      });
    } catch (error) {
      if (!isCanonicalRuntimeError(error) || error.code !== "REVISION_CONFLICT") {
        throw error;
      }
      const raced = await readRawClaim(claim.sessionId);
      if (!raced) {
        throw error;
      }
      return raced.record;
    }
    return claim;
  };

  const commitCreateClaim = async (claimInput: Readonly<{
    sessionId: string;
    commandId: string;
    commandFingerprint: Digest;
  }>): Promise<Readonly<SessionCreateClaim>> => {
    const snapshot = readExactData(claimInput, ["sessionId", "commandId", "commandFingerprint"]);
    const sessionId = snapshot ? valueOf(snapshot, "sessionId") : undefined;
    const commandId = snapshot ? valueOf(snapshot, "commandId") : undefined;
    const commandFingerprint = snapshot ? valueOf(snapshot, "commandFingerprint") : undefined;
    if (!isIdentifier(sessionId) || !isIdentifier(commandId) || !isDigest(commandFingerprint)) {
      optionsFault();
    }
    const raw = await readRawClaim(sessionId);
    if (
      !raw ||
      raw.record.commandId !== commandId ||
      raw.record.commandFingerprint !== commandFingerprint
    ) {
      storageFault();
    }
    if (raw.revision === 2 && raw.record.status === "committed") {
      return raw.record;
    }
    if (raw.revision !== 1 || raw.record.status !== "reserved") {
      storageFault();
    }
    const command = await readCommand(commandId);
    const session = await readSession(sessionId);
    if (
      !command ||
      !session ||
      command.record.kind !== "create" ||
      command.record.stage !== "session-committed" ||
      command.record.sessionId !== sessionId ||
      command.record.commandFingerprint !== commandFingerprint ||
      command.record.persistence === null ||
      command.record.targetState !== null ||
      command.record.proposal === null ||
      command.record.resultRef === null ||
      command.record.resultState !== "active" ||
      command.record.resultChangedFieldsDigest !== null ||
      command.record.proposal.core.ref.id !== sessionId ||
      command.record.proposal.core.ref.revision !== 1 ||
      command.record.resultRef.id !== sessionId ||
      command.record.resultRef.revision !== 1 ||
      session.ref.revision !== 1 ||
      !sameCanonical(command.record.proposal, session.record)
    ) {
      storageFault();
    }
    const committed = Object.freeze({
      schemaVersion: 1 as const,
      sessionId,
      commandId,
      commandFingerprint,
      status: "committed" as const,
    });
    try {
      const revision = await commitValue({
        kind: "session.create-claim",
        id: sessionId,
        expectedRevision: 1,
        value: committed,
        codec: claimCodec,
        idempotencyKey: "session-store:" + commandId + ":claim:committed",
      });
      if (revision !== 2) {
        storageFault();
      }
      return committed;
    } catch (error) {
      if (!isCanonicalRuntimeError(error) || error.code !== "REVISION_CONFLICT") {
        throw error;
      }
      const raced = await readRawClaim(sessionId);
      if (
        !raced ||
        raced.revision !== 2 ||
        raced.record.status !== "committed" ||
        raced.record.commandId !== commandId ||
        raced.record.commandFingerprint !== commandFingerprint
      ) {
        storageFault();
      }
      return raced.record;
    }
  };

  const reserveCommand = async (commandInput: Readonly<SessionCommandRecord>): Promise<SessionCommandEnvelope> => {
    const command = copyCommand(commandInput);
    if (!command || command.stage !== "prepared") {
      optionsFault();
    }
    if (!hasIntrinsicCommandFingerprint(command, ownerDigest)) {
      storageFault();
    }
    const existing = await readCommand(command.commandId);
    if (existing) {
      return existing;
    }
    try {
      const revision = await commitValue({
        kind: "session.command",
        id: command.commandId,
        expectedRevision: 0,
        value: command,
        codec: commandCodec,
        idempotencyKey: "session-store:" + command.commandId + ":command:0:prepared",
      });
      return Object.freeze({
        revision,
        valueDigest: digestFor(commandCodec, command),
        record: command,
      });
    } catch (error) {
      if (!isCanonicalRuntimeError(error) || error.code !== "REVISION_CONFLICT") {
        throw error;
      }
      const raced = await readCommand(command.commandId);
      if (!raced) {
        throw error;
      }
      return raced;
    }
  };

  const advanceCommand = async (advanceInput: Readonly<{
    current: SessionCommandEnvelope;
    next: SessionCommandRecord;
  }>): Promise<SessionCommandEnvelope> => {
    const snapshot = readExactData(advanceInput, ["current", "next"]);
    if (!snapshot) {
      optionsFault();
    }
    const current = copyInternalCommandEnvelope(valueOf(snapshot, "current"), ownerDigest);
    const next = copyCommand(valueOf(snapshot, "next"));
    if (!current || !next || !hasIntrinsicCommandFingerprint(next, ownerDigest)) {
      storageFault();
    }
    if (!commandTransitionAllowed(current.record, next)) {
      storageFault();
    }
    await assertAdvanceCrossRowRelations(current.record, next);
    const actual = await readCommand(current.record.commandId);
    if (!actual) {
      storageFault();
    }
    if (sameCanonical(actual.record, next)) {
      return actual;
    }
    if (
      actual.revision !== current.revision ||
      actual.valueDigest !== current.valueDigest ||
      !sameCanonical(actual.record, current.record)
    ) {
      storageFault();
    }
    const revision = await commitValue({
      kind: "session.command",
      id: next.commandId,
      expectedRevision: current.revision,
      value: next,
      codec: commandCodec,
      idempotencyKey: "session-store:" + next.commandId + ":command:" + current.revision + ":" + next.stage,
    });
    return Object.freeze({
      revision,
      valueDigest: digestFor(commandCodec, next),
      record: next,
    });
  };

  const commitSession = async (commitInput: Readonly<{
    command: SessionCommandEnvelope;
    record: SessionStoredRecord;
    expectedRevision: number;
  }>): Promise<SessionStoredEnvelope> => {
    const snapshot = readExactData(commitInput, ["command", "record", "expectedRevision"]);
    if (!snapshot) {
      optionsFault();
    }
    const command = copyInternalCommandEnvelope(valueOf(snapshot, "command"), ownerDigest);
    const record = copyStoredRecord(valueOf(snapshot, "record"));
    const expectedRevision = valueOf(snapshot, "expectedRevision");
    if (!command || !record || !isStoreRevision(expectedRevision)) {
      optionsFault();
    }
    if (
      command.record.stage !== "proposal-recorded" ||
      command.record.requestedRevision !== expectedRevision ||
      command.record.proposal === null ||
      !sameCanonical(command.record.proposal, record) ||
      record.core.ref.id !== command.record.sessionId ||
      record.core.ref.revision !== expectedRevision + 1 ||
      record.core.ownerNamespaceDigest !== ownerDigest ||
      record.core.owner.appId !== owner.appId ||
      record.core.owner.ownerSubjectId !== owner.ownerSubjectId
    ) {
      storageFault();
    }
    const durableCommand = await readCommand(command.record.commandId);
    if (
      !durableCommand ||
      durableCommand.revision !== command.revision ||
      durableCommand.valueDigest !== command.valueDigest ||
      !sameCanonical(durableCommand.record, command.record)
    ) {
      storageFault();
    }
    await assertSessionCommitCrossRowRelations(durableCommand, record, expectedRevision);
    const revision = await commitValue({
      kind: "session.core",
      id: record.core.ref.id,
      expectedRevision,
      value: record,
      codec: coreCodec,
      idempotencyKey: "session-store:" + command.record.commandId + ":record:" + record.core.ref.revision,
    });
    if (revision !== record.core.ref.revision) {
      storageFault();
    }
    return Object.freeze({
      ref: Object.freeze({
        kind: "session" as const,
        id: record.core.ref.id,
        revision,
      }),
      valueDigest: digestFor(coreCodec, record),
      record,
    });
  };

  return Object.freeze({
    getSession: readSession,
    getCommand: readCommand,
    getCreateClaim,
    reserveCreateClaim,
    commitCreateClaim,
    reserveCommand,
    advanceCommand,
    commitSession,
  });
}

function copyInternalCommandEnvelope(
  input: unknown,
  ownerDigest: Digest,
): SessionCommandEnvelope | undefined {
  const snapshot = readExactData(input, ["revision", "valueDigest", "record"]);
  const record = snapshot ? copyCommand(valueOf(snapshot, "record")) : undefined;
  const revision = snapshot ? valueOf(snapshot, "revision") : undefined;
  const valueDigest = snapshot ? valueOf(snapshot, "valueDigest") : undefined;
  if (
    !snapshot ||
    !record ||
    !isRevision(revision) ||
    !hasIntrinsicCommandFingerprint(record, ownerDigest) ||
    !isCommandEnvelopeRevisionAllowed(record, revision) ||
    !isDigest(valueDigest)
  ) {
    return undefined;
  }
  const expectedDigest = sha256Digest(TEXT_ENCODER.encode(canonicalJson(record)));
  if (expectedDigest !== valueDigest) {
    return undefined;
  }
  return Object.freeze({ revision, valueDigest, record });
}
