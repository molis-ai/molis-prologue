import {
  deriveOwnerNamespaceDigest,
  type ExactRef,
  type OwnerScope,
  type RuntimeIdentity,
  validateAppIdentity,
} from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type SessionState = "active" | "archived" | "purging" | "purged";
export type SessionPersistence = "ephemeral" | "encrypted";

export interface SessionSnapshot {
  readonly ref: ExactRef<"session">;
  readonly state: Exclude<SessionState, "purged">;
  readonly persistence: SessionPersistence;
  readonly title?: string;
  readonly tags: readonly string[];
  readonly favorite: boolean;
  readonly metadataFingerprint: `sha256:${string}`;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly keyScopeRef?: ExactRef<"secure-content">;
}

export interface SessionCoreRecord {
  readonly schemaVersion: 1;
  readonly owner: OwnerScope;
  readonly ownerNamespaceDigest: `sha256:${string}`;
  readonly ref: ExactRef<"session">;
  readonly state: SessionState;
  readonly persistence: SessionPersistence;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly keyScopeRef?: ExactRef<"secure-content">;
}

export interface CreateSessionCoreInput {
  readonly runtimeIdentity: RuntimeIdentity;
  readonly sessionId: string;
  readonly persistence: SessionPersistence;
  readonly createdAtMs: number;
  readonly keyScopeRef?: ExactRef<"secure-content">;
}

export interface SessionKeyDestructionProof {
  readonly ref: ExactRef<"secure-content">;
  readonly keyDestroyed: true;
}

export type SessionKeyDisposition =
  | Readonly<{ readonly kind: "not-required" }>
  | Readonly<{ readonly kind: "destroyed"; readonly proof: SessionKeyDestructionProof }>
  | Readonly<{ readonly kind: "unknown" }>;

export type SessionStateCommand =
  | Readonly<{ readonly kind: "set-archive-state"; readonly targetState: "active" | "archived" }>
  | Readonly<{ readonly kind: "begin-purge" }>
  | Readonly<{ readonly kind: "finish-purge"; readonly keyDisposition: SessionKeyDisposition }>;

export interface TransitionSessionCoreInput {
  readonly runtimeIdentity: RuntimeIdentity;
  readonly record: SessionCoreRecord;
  readonly expectedRevision: number;
  readonly command: SessionStateCommand;
  readonly updatedAtMs: number;
}

export interface ProjectP0SessionSnapshotInput {
  readonly runtimeIdentity: RuntimeIdentity;
  readonly record: SessionCoreRecord;
}

export type SessionDomainErrorCode =
  | "SESSION_INVALID" | "SESSION_NOT_FOUND" | "REVISION_CONFLICT"
  | "INVALID_TRANSITION" | "PURGE_UNCERTAIN";

export type SessionDomainResult<T> =
  | Readonly<{ readonly status: "ok"; readonly value: Readonly<T> }>
  | Readonly<{ readonly status: "error"; readonly code: Exclude<SessionDomainErrorCode, "REVISION_CONFLICT"> }>
  | Readonly<{ readonly status: "error"; readonly code: "REVISION_CONFLICT"; readonly currentRevision: number }>;

type DataSnapshot = Readonly<{
  entries: readonly Readonly<{ key: string; value: unknown }>[];
}>;

type ValidatedRuntimeIdentity = Readonly<RuntimeIdentity>;

type ParsedKeyDestructionProof = Readonly<{
  ref: ExactRef<"secure-content">;
  keyDestroyed: boolean;
}>;

type ParsedKeyDisposition =
  | Readonly<{ kind: "not-required" }>
  | Readonly<{ kind: "unknown" }>
  | Readonly<{ kind: "destroyed"; proof: ParsedKeyDestructionProof }>;

type ParsedCommand =
  | Readonly<{ kind: "set-archive-state"; targetState: "active" | "archived" }>
  | Readonly<{ kind: "begin-purge" }>
  | Readonly<{ kind: "finish-purge"; keyDisposition: ParsedKeyDisposition }>;

const TEXT_ENCODER = new TextEncoder();
const MAX_REVISION = 2_147_483_647;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const HOST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const METADATA_PREIMAGE = "prologue-session-metadata-v1\0" +
  "{\"title\":null,\"tags\":[],\"favorite\":false}";

function readClosedDataObject(
  input: unknown,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[] = [],
): DataSnapshot | undefined {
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
    const seenKeys = new Set<string>();
    for (const ownKey of ownKeys) {
      if (
        typeof ownKey !== "string" ||
        (!requiredKeys.includes(ownKey) && !optionalKeys.includes(ownKey)) ||
        seenKeys.has(ownKey)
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
      seenKeys.add(ownKey);
      entries.push(Object.freeze({ key: ownKey, value: descriptor.value }));
    }
    if (requiredKeys.some((requiredKey) => !seenKeys.has(requiredKey))) {
      return undefined;
    }
    return Object.freeze({ entries: Object.freeze(entries) });
  } catch {
    return undefined;
  }
}

function snapshotHas(snapshot: DataSnapshot, key: string): boolean {
  return snapshot.entries.some((entry) => entry.key === key);
}

function snapshotValue(snapshot: DataSnapshot, key: string): unknown {
  return snapshot.entries.find((entry) => entry.key === key)?.value;
}

function hasUtf8ByteLength(value: string, minimum: number, maximum: number): boolean {
  const byteLength = TEXT_ENCODER.encode(value).byteLength;
  return byteLength >= minimum && byteLength <= maximum;
}

function isIdentifier(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 256) &&
    ID_PATTERN.test(value);
}

function isHostIdentityField(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 256) &&
    HOST_ID_PATTERN.test(value);
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= MAX_REVISION;
}

function isTime(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER;
}

function isSessionState(value: unknown): value is SessionState {
  return value === "active" || value === "archived" || value === "purging" || value === "purged";
}

function isSessionPersistence(value: unknown): value is SessionPersistence {
  return value === "ephemeral" || value === "encrypted";
}

function invalidResult<T>(): SessionDomainResult<T> {
  return Object.freeze({ status: "error" as const, code: "SESSION_INVALID" as const });
}

function errorResult<T>(
  code: "SESSION_NOT_FOUND" | "INVALID_TRANSITION" | "PURGE_UNCERTAIN",
): SessionDomainResult<T> {
  return Object.freeze({ status: "error" as const, code });
}

function conflictResult<T>(currentRevision: number): SessionDomainResult<T> {
  return Object.freeze({
    status: "error" as const,
    code: "REVISION_CONFLICT" as const,
    currentRevision,
  });
}

function okResult<T>(value: Readonly<T>): SessionDomainResult<T> {
  return Object.freeze({ status: "ok" as const, value });
}

function copyRuntimeIdentity(input: unknown): ValidatedRuntimeIdentity | undefined {
  const snapshot = readClosedDataObject(
    input,
    ["app", "ownerSubjectId", "runtimeInstanceId", "namespaceDigest"],
  );
  if (!snapshot) {
    return undefined;
  }

  const app = validateAppIdentity(snapshotValue(snapshot, "app"));
  const ownerSubjectId = snapshotValue(snapshot, "ownerSubjectId");
  const runtimeInstanceId = snapshotValue(snapshot, "runtimeInstanceId");
  const namespaceDigest = snapshotValue(snapshot, "namespaceDigest");
  if (
    !isHostIdentityField(ownerSubjectId) ||
    !isHostIdentityField(runtimeInstanceId) ||
    !isDigest(namespaceDigest)
  ) {
    return undefined;
  }
  const expectedDigest = deriveOwnerNamespaceDigest({ appId: app.appId, ownerSubjectId });
  if (namespaceDigest !== expectedDigest) {
    return undefined;
  }
  return Object.freeze({
    app: Object.freeze({
      appId: app.appId,
      appVersion: app.appVersion,
      dataCompatibilityVersion: app.dataCompatibilityVersion,
    }),
    ownerSubjectId,
    runtimeInstanceId,
    namespaceDigest,
  });
}

function copyOwner(input: unknown): Readonly<{
  owner: OwnerScope;
  ownerNamespaceDigest: `sha256:${string}`;
}> | undefined {
  const snapshot = readClosedDataObject(input, ["appId", "ownerSubjectId"]);
  if (!snapshot) {
    return undefined;
  }
  const appId = snapshotValue(snapshot, "appId");
  const ownerSubjectId = snapshotValue(snapshot, "ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") {
    return undefined;
  }
  const owner = Object.freeze({ appId, ownerSubjectId });
  const ownerNamespaceDigest = deriveOwnerNamespaceDigest(owner);
  if (!isDigest(ownerNamespaceDigest)) {
    return undefined;
  }
  return Object.freeze({ owner, ownerNamespaceDigest });
}

function copyRef<K extends "session" | "secure-content">(
  input: unknown,
  expectedKind: K,
): ExactRef<K> | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "id", "revision"]);
  if (!snapshot) {
    return undefined;
  }
  const kind = snapshotValue(snapshot, "kind");
  const id = snapshotValue(snapshot, "id");
  const revision = snapshotValue(snapshot, "revision");
  if (kind !== expectedKind || !isIdentifier(id) || !isRevision(revision)) {
    return undefined;
  }
  return Object.freeze({ kind: expectedKind, id, revision });
}

function copySessionRef(input: ExactRef<"session">): ExactRef<"session"> {
  return Object.freeze({ kind: "session" as const, id: input.id, revision: input.revision });
}

function copyKeyRef(input: ExactRef<"secure-content">): ExactRef<"secure-content"> {
  return Object.freeze({ kind: "secure-content" as const, id: input.id, revision: input.revision });
}

function freezeRecord(input: Readonly<{
  owner: OwnerScope;
  ownerNamespaceDigest: `sha256:${string}`;
  ref: ExactRef<"session">;
  state: SessionState;
  persistence: SessionPersistence;
  createdAtMs: number;
  updatedAtMs: number;
  keyScopeRef?: ExactRef<"secure-content">;
}>): SessionCoreRecord {
  const base = {
    schemaVersion: 1 as const,
    owner: Object.freeze({ appId: input.owner.appId, ownerSubjectId: input.owner.ownerSubjectId }),
    ownerNamespaceDigest: input.ownerNamespaceDigest,
    ref: copySessionRef(input.ref),
    state: input.state,
    persistence: input.persistence,
    createdAtMs: input.createdAtMs,
    updatedAtMs: input.updatedAtMs,
  };
  if (input.keyScopeRef === undefined) {
    return Object.freeze(base);
  }
  return Object.freeze({ ...base, keyScopeRef: copyKeyRef(input.keyScopeRef) });
}

function copySessionRecord(input: unknown): SessionCoreRecord | undefined {
  const snapshot = readClosedDataObject(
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
  if (!snapshot || snapshotValue(snapshot, "schemaVersion") !== 1) {
    return undefined;
  }

  const owner = copyOwner(snapshotValue(snapshot, "owner"));
  const ownerNamespaceDigest = snapshotValue(snapshot, "ownerNamespaceDigest");
  const ref = copyRef(snapshotValue(snapshot, "ref"), "session");
  const state = snapshotValue(snapshot, "state");
  const persistence = snapshotValue(snapshot, "persistence");
  const createdAtMs = snapshotValue(snapshot, "createdAtMs");
  const updatedAtMs = snapshotValue(snapshot, "updatedAtMs");
  if (
    !owner ||
    !isDigest(ownerNamespaceDigest) ||
    ownerNamespaceDigest !== owner.ownerNamespaceDigest ||
    !ref ||
    !isSessionState(state) ||
    !isSessionPersistence(persistence) ||
    !isTime(createdAtMs) ||
    !isTime(updatedAtMs) ||
    updatedAtMs < createdAtMs
  ) {
    return undefined;
  }

  const hasKey = snapshotHas(snapshot, "keyScopeRef");
  let keyScopeRef: ExactRef<"secure-content"> | undefined;
  if (hasKey) {
    keyScopeRef = copyRef(snapshotValue(snapshot, "keyScopeRef"), "secure-content");
    if (!keyScopeRef) {
      return undefined;
    }
  }
  const keyRequired = persistence === "encrypted" && state !== "purged";
  if ((keyRequired && !keyScopeRef) || (!keyRequired && hasKey)) {
    return undefined;
  }
  return freezeRecord({
    owner: owner.owner,
    ownerNamespaceDigest,
    ref,
    state,
    persistence,
    createdAtMs,
    updatedAtMs,
    ...(keyScopeRef === undefined ? {} : { keyScopeRef }),
  });
}

function copyKeyDestructionProof(input: unknown): ParsedKeyDestructionProof | undefined {
  const snapshot = readClosedDataObject(input, ["ref", "keyDestroyed"]);
  if (!snapshot) {
    return undefined;
  }
  const ref = copyRef(snapshotValue(snapshot, "ref"), "secure-content");
  const keyDestroyed = snapshotValue(snapshot, "keyDestroyed");
  if (!ref || typeof keyDestroyed !== "boolean") {
    return undefined;
  }
  return Object.freeze({ ref, keyDestroyed });
}

function copyKeyDisposition(input: unknown): ParsedKeyDisposition | undefined {
  const kindSnapshot = readClosedDataObject(input, ["kind"], ["proof"]);
  if (!kindSnapshot) {
    return undefined;
  }
  const kind = snapshotValue(kindSnapshot, "kind");
  const hasProof = snapshotHas(kindSnapshot, "proof");
  if (kind === "not-required" || kind === "unknown") {
    if (hasProof) {
      return undefined;
    }
    return Object.freeze({ kind });
  }
  if (kind !== "destroyed" || !hasProof) {
    return undefined;
  }
  const proof = copyKeyDestructionProof(snapshotValue(kindSnapshot, "proof"));
  if (!proof) {
    return undefined;
  }
  return Object.freeze({ kind: "destroyed" as const, proof });
}

function copyCommand(input: unknown): ParsedCommand | undefined {
  const snapshot = readClosedDataObject(input, ["kind"], ["targetState", "keyDisposition"]);
  if (!snapshot) {
    return undefined;
  }
  const kind = snapshotValue(snapshot, "kind");
  const hasTargetState = snapshotHas(snapshot, "targetState");
  const hasKeyDisposition = snapshotHas(snapshot, "keyDisposition");
  if (kind === "set-archive-state") {
    const targetState = snapshotValue(snapshot, "targetState");
    if (!hasTargetState || hasKeyDisposition || (targetState !== "active" && targetState !== "archived")) {
      return undefined;
    }
    return Object.freeze({ kind, targetState });
  }
  if (kind === "begin-purge") {
    if (hasTargetState || hasKeyDisposition) {
      return undefined;
    }
    return Object.freeze({ kind });
  }
  if (kind !== "finish-purge" || hasTargetState || !hasKeyDisposition) {
    return undefined;
  }
  const keyDisposition = copyKeyDisposition(snapshotValue(snapshot, "keyDisposition"));
  if (!keyDisposition) {
    return undefined;
  }
  return Object.freeze({ kind, keyDisposition });
}

function ownerMatches(runtimeIdentity: ValidatedRuntimeIdentity, record: SessionCoreRecord): boolean {
  return runtimeIdentity.app.appId === record.owner.appId &&
    runtimeIdentity.ownerSubjectId === record.owner.ownerSubjectId &&
    runtimeIdentity.namespaceDigest === record.ownerNamespaceDigest;
}

function transitionRecord(
  record: SessionCoreRecord,
  state: SessionState,
  updatedAtMs: number,
  retainKey: boolean,
): SessionCoreRecord {
  return freezeRecord({
    owner: record.owner,
    ownerNamespaceDigest: record.ownerNamespaceDigest,
    ref: Object.freeze({
      kind: "session" as const,
      id: record.ref.id,
      revision: record.ref.revision + 1,
    }),
    state,
    persistence: record.persistence,
    createdAtMs: record.createdAtMs,
    updatedAtMs,
    ...(retainKey && record.keyScopeRef !== undefined
      ? { keyScopeRef: record.keyScopeRef }
      : {}),
  });
}

function isProvenDestroyed(
  keyScopeRef: ExactRef<"secure-content">,
  proof: ParsedKeyDestructionProof,
): boolean {
  return proof.keyDestroyed === true &&
    proof.ref.kind === keyScopeRef.kind &&
    proof.ref.id === keyScopeRef.id &&
    keyScopeRef.revision < MAX_REVISION &&
    proof.ref.revision === keyScopeRef.revision + 1;
}

function projectSnapshot(record: SessionCoreRecord): SessionSnapshot {
  const state = record.state as Exclude<SessionState, "purged">;
  const tags: readonly string[] = Object.freeze([]);
  const base = {
    ref: copySessionRef(record.ref),
    state,
    persistence: record.persistence,
    tags,
    favorite: false,
    metadataFingerprint: sha256Digest(TEXT_ENCODER.encode(METADATA_PREIMAGE)),
    createdAtMs: record.createdAtMs,
    updatedAtMs: record.updatedAtMs,
  };
  if (record.keyScopeRef === undefined) {
    return Object.freeze(base);
  }
  return Object.freeze({ ...base, keyScopeRef: copyKeyRef(record.keyScopeRef) });
}

export function createSessionCore(input: unknown): SessionDomainResult<SessionCoreRecord> {
  try {
    const snapshot = readClosedDataObject(
      input,
      ["runtimeIdentity", "sessionId", "persistence", "createdAtMs"],
      ["keyScopeRef"],
    );
    if (!snapshot) {
      return invalidResult();
    }
    const runtimeIdentity = copyRuntimeIdentity(snapshotValue(snapshot, "runtimeIdentity"));
    const sessionId = snapshotValue(snapshot, "sessionId");
    const persistence = snapshotValue(snapshot, "persistence");
    const createdAtMs = snapshotValue(snapshot, "createdAtMs");
    if (
      !runtimeIdentity ||
      !isIdentifier(sessionId) ||
      !isSessionPersistence(persistence) ||
      !isTime(createdAtMs)
    ) {
      return invalidResult();
    }

    const hasKey = snapshotHas(snapshot, "keyScopeRef");
    const keyScopeRef = hasKey
      ? copyRef(snapshotValue(snapshot, "keyScopeRef"), "secure-content")
      : undefined;
    if (
      (hasKey && !keyScopeRef) ||
      (persistence === "encrypted" && !keyScopeRef) ||
      (persistence === "ephemeral" && hasKey)
    ) {
      return invalidResult();
    }

    const owner = Object.freeze({
      appId: runtimeIdentity.app.appId,
      ownerSubjectId: runtimeIdentity.ownerSubjectId,
    });
    const record = freezeRecord({
      owner,
      ownerNamespaceDigest: runtimeIdentity.namespaceDigest,
      ref: Object.freeze({ kind: "session" as const, id: sessionId, revision: 1 }),
      state: "active",
      persistence,
      createdAtMs,
      updatedAtMs: createdAtMs,
      ...(keyScopeRef === undefined ? {} : { keyScopeRef }),
    });
    return okResult(record);
  } catch {
    return invalidResult();
  }
}

export function transitionSessionCore(input: unknown): SessionDomainResult<SessionCoreRecord> {
  try {
    const snapshot = readClosedDataObject(
      input,
      ["runtimeIdentity", "record", "expectedRevision", "command", "updatedAtMs"],
    );
    if (!snapshot) {
      return invalidResult();
    }
    const runtimeIdentity = copyRuntimeIdentity(snapshotValue(snapshot, "runtimeIdentity"));
    const record = copySessionRecord(snapshotValue(snapshot, "record"));
    const expectedRevision = snapshotValue(snapshot, "expectedRevision");
    const command = copyCommand(snapshotValue(snapshot, "command"));
    const updatedAtMs = snapshotValue(snapshot, "updatedAtMs");
    if (
      !runtimeIdentity ||
      !record ||
      !isRevision(expectedRevision) ||
      !command ||
      !isTime(updatedAtMs) ||
      updatedAtMs < record.updatedAtMs ||
      record.ref.revision >= MAX_REVISION
    ) {
      return invalidResult();
    }
    if (!ownerMatches(runtimeIdentity, record)) {
      return errorResult("SESSION_NOT_FOUND");
    }
    if (expectedRevision !== record.ref.revision) {
      return conflictResult(record.ref.revision);
    }

    if (command.kind === "set-archive-state") {
      if (record.state === "active" && command.targetState === "archived") {
        return okResult(transitionRecord(record, "archived", updatedAtMs, true));
      }
      if (record.state === "archived" && command.targetState === "active") {
        return okResult(transitionRecord(record, "active", updatedAtMs, true));
      }
      return errorResult("INVALID_TRANSITION");
    }

    if (command.kind === "begin-purge") {
      if (record.state !== "active" && record.state !== "archived") {
        return errorResult("INVALID_TRANSITION");
      }
      return okResult(transitionRecord(record, "purging", updatedAtMs, true));
    }

    if (record.state !== "purging") {
      return errorResult("INVALID_TRANSITION");
    }
    if (record.persistence === "ephemeral") {
      if (command.keyDisposition.kind !== "not-required") {
        return errorResult("INVALID_TRANSITION");
      }
      return okResult(transitionRecord(record, "purged", updatedAtMs, false));
    }
    if (command.keyDisposition.kind === "not-required") {
      return errorResult("INVALID_TRANSITION");
    }
    if (
      command.keyDisposition.kind !== "destroyed" ||
      record.keyScopeRef === undefined ||
      !isProvenDestroyed(record.keyScopeRef, command.keyDisposition.proof)
    ) {
      return errorResult("PURGE_UNCERTAIN");
    }
    return okResult(transitionRecord(record, "purged", updatedAtMs, false));
  } catch {
    return invalidResult();
  }
}

export function projectP0SessionSnapshot(input: unknown): SessionDomainResult<SessionSnapshot> {
  try {
    const snapshot = readClosedDataObject(input, ["runtimeIdentity", "record"]);
    if (!snapshot) {
      return invalidResult();
    }
    const runtimeIdentity = copyRuntimeIdentity(snapshotValue(snapshot, "runtimeIdentity"));
    const record = copySessionRecord(snapshotValue(snapshot, "record"));
    if (!runtimeIdentity || !record) {
      return invalidResult();
    }
    if (!ownerMatches(runtimeIdentity, record) || record.state === "purged") {
      return errorResult("SESSION_NOT_FOUND");
    }
    return okResult(projectSnapshot(record));
  } catch {
    return invalidResult();
  }
}
