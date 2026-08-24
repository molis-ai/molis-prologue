import {
  assertClockContinuity,
  validateClockReading,
} from "../../../kernel/clock.js";
import { deriveOwnerNamespaceDigest, validateAppIdentity } from "../../../kernel/identity.js";
import { sha256Digest, sha256Hex } from "../../../kernel/sha256.js";
import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import {
  createSessionCore,
  projectP0SessionSnapshot,
  transitionSessionCore,
} from "../domain/session-lifecycle.js";
import type {
  ExactRef,
  OwnerScope,
  RuntimeIdentity,
} from "../../../kernel/identity.js";
import type { SessionSnapshot } from "../domain/session-lifecycle.js";

export type { SessionSnapshot } from "../domain/session-lifecycle.js";
import type { SessionEffectsPort } from "../ports/session-effects.js";
import type {
  SessionCommandEnvelope,
  SessionCommandKind,
  SessionCommandRecord,
  SessionCommandStage,
  SessionRepository,
  SessionStoredEnvelope,
  SessionStoredRecord,
} from "../ports/session-repository.js";

export interface SessionCreateInput {
  readonly sessionId: string;
  readonly persistence: "ephemeral" | "encrypted";
  readonly idempotencyKey: string;
}

export interface SessionArchiveInput {
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
  readonly targetState: "active" | "archived";
  readonly idempotencyKey: string;
}

export interface SessionMutationReceipt {
  readonly ref: ExactRef<"session">;
  readonly state: "active" | "archived" | "purging" | "purged";
  readonly commandFingerprint: `sha256:${string}`;
  readonly changedFieldsDigest: `sha256:${string}`;
  readonly idempotencyReplay: boolean;
}

export interface SessionBeginPurgeInput {
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface SessionFinishPurgeInput {
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export type SessionRecoveryInspection =
  | Readonly<{ status: "not-found" }>
  | Readonly<{ status: "completed"; ref: ExactRef<"session">; state: "active" | "archived" | "purging" | "purged" }>
  | Readonly<{ status: "resumable"; commandKind: SessionCommandKind; nextStep: "provision-key-scope" | "commit-session" | "destroy-key-scope" }>
  | Readonly<{ status: "reconciliation-required"; commandKind: "finish-purge"; reason: "destroy-outcome-unknown" }>;

export interface SessionApplicationService {
  create(input: SessionCreateInput): Promise<SessionSnapshot>;
  get(ref: ExactRef<"session">): Promise<SessionSnapshot>;
  setArchiveState(input: SessionArchiveInput): Promise<SessionMutationReceipt>;
  beginPurge(input: SessionBeginPurgeInput): Promise<SessionMutationReceipt>;
  finishPurge(input: SessionFinishPurgeInput): Promise<SessionMutationReceipt>;
  inspectRecovery(input: Readonly<{ idempotencyKey: string }>): Promise<SessionRecoveryInspection>;
}

const TEXT_ENCODER = new TextEncoder();
const MAX_REVISION = 2_147_483_647;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const HOST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

type Digest = `sha256:${string}`;
type SessionErrorCode =
  | "SESSION_INVALID"
  | "SESSION_NOT_FOUND"
  | "REVISION_CONFLICT"
  | "INVALID_TRANSITION"
  | "IDEMPOTENCY_CONFLICT"
  | "PURGE_UNCERTAIN";

type ExactData = Readonly<{
  entries: readonly Readonly<{ key: string; value: unknown }>[];
}>;

type PreparedRuntime = Readonly<{
  runtimeIdentity: RuntimeIdentity;
  owner: OwnerScope;
  namespaceDigest: Digest;
}>;

type CapturedRepository = Readonly<{
  getSession: SessionRepository["getSession"];
  getCommand: SessionRepository["getCommand"];
  reserveCreateClaim: SessionRepository["reserveCreateClaim"];
  commitCreateClaim: SessionRepository["commitCreateClaim"];
  reserveCommand: SessionRepository["reserveCommand"];
  advanceCommand: SessionRepository["advanceCommand"];
  commitSession: SessionRepository["commitSession"];
}>;

type CapturedEffects = Readonly<{
  sampleClock: SessionEffectsPort["sampleClock"];
  provisionSessionKeyScope: SessionEffectsPort["provisionSessionKeyScope"];
  destroySessionKeyScope: SessionEffectsPort["destroySessionKeyScope"];
}>;

type ValidatedCreate = Readonly<{
  sessionId: string;
  persistence: "ephemeral" | "encrypted";
  idempotencyKey: string;
}>;

type ValidatedMutation = Readonly<{
  kind: Exclude<SessionCommandKind, "create">;
  ref: ExactRef<"session">;
  expectedRevision: number;
  targetState: "active" | "archived" | null;
  idempotencyKey: string;
}>;

type DestroyCandidate = Readonly<{
  ref: Readonly<{ kind: string; id: string; revision: number }>;
  keyDestroyed: boolean;
  cleanup: "pending" | "complete";
  idempotencyKey: string;
}>;

class SessionOperationError extends Error {
  declare readonly code: SessionErrorCode;
  declare readonly retry: "never" | "after_reconcile";
  declare readonly recovery: "fix_input" | "refresh_ref" | "reconcile";
  declare readonly currentRevision?: number;
  declare readonly sessionRef?: ExactRef<"session">;

  constructor(
    code: SessionErrorCode,
    currentRevision?: number,
    sessionRef?: ExactRef<"session">,
  ) {
    super(code);
    const policy = code === "PURGE_UNCERTAIN"
      ? Object.freeze({ retry: "after_reconcile" as const, recovery: "reconcile" as const })
      : code === "SESSION_INVALID" || code === "IDEMPOTENCY_CONFLICT"
      ? Object.freeze({ retry: "never" as const, recovery: "fix_input" as const })
      : Object.freeze({ retry: "never" as const, recovery: "refresh_ref" as const });
    const descriptors: PropertyDescriptorMap = {
      name: {
        configurable: false,
        enumerable: false,
        value: "SessionOperationError",
        writable: false,
      },
      stack: {
        configurable: false,
        enumerable: false,
        value: undefined,
        writable: false,
      },
      code: {
        configurable: false,
        enumerable: true,
        value: code,
        writable: false,
      },
      retry: {
        configurable: false,
        enumerable: true,
        value: policy.retry,
        writable: false,
      },
      recovery: {
        configurable: false,
        enumerable: true,
        value: policy.recovery,
        writable: false,
      },
    };
    if (code === "REVISION_CONFLICT" && currentRevision !== undefined) {
      descriptors.currentRevision = {
        configurable: false,
        enumerable: true,
        value: currentRevision,
        writable: false,
      };
    }
    if (code === "PURGE_UNCERTAIN" && sessionRef !== undefined) {
      descriptors.sessionRef = {
        configurable: false,
        enumerable: true,
        value: copySessionRef(sessionRef),
        writable: false,
      };
    }
    Object.defineProperties(this, descriptors);
    Object.freeze(this);
  }
}

function sessionFault(
  code: SessionErrorCode,
  currentRevision?: number,
  sessionRef?: ExactRef<"session">,
): never {
  if (
    code === "REVISION_CONFLICT" &&
    (!isStoreRevision(currentRevision) || currentRevision === undefined)
  ) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  throw new SessionOperationError(code, currentRevision, sessionRef);
}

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

function copySessionRef(input: unknown): ExactRef<"session"> | undefined {
  const snapshot = readExactData(input, ["kind", "id", "revision"]);
  if (!snapshot) {
    return undefined;
  }
  const kind = valueOf(snapshot, "kind");
  const id = valueOf(snapshot, "id");
  const revision = valueOf(snapshot, "revision");
  if (kind !== "session" || !isIdentifier(id) || !isRevision(revision)) {
    return undefined;
  }
  return Object.freeze({ kind: "session" as const, id, revision });
}

function copySecureRef(input: unknown): ExactRef<"secure-content"> | undefined {
  const snapshot = readExactData(input, ["kind", "id", "revision"]);
  if (!snapshot) {
    return undefined;
  }
  const kind = valueOf(snapshot, "kind");
  const id = valueOf(snapshot, "id");
  const revision = valueOf(snapshot, "revision");
  if (kind !== "secure-content" || !isIdentifier(id) || !isRevision(revision)) {
    return undefined;
  }
  return Object.freeze({ kind: "secure-content" as const, id, revision });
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
    const owner = Object.freeze({ appId: app.appId, ownerSubjectId });
    const expectedDigest = deriveOwnerNamespaceDigest(owner);
    if (namespaceDigest !== expectedDigest) {
      return undefined;
    }
    return Object.freeze({
      runtimeIdentity: Object.freeze({
        app: Object.freeze({
          appId: app.appId,
          appVersion: app.appVersion,
          dataCompatibilityVersion: app.dataCompatibilityVersion,
        }),
        ownerSubjectId,
        runtimeInstanceId,
        namespaceDigest,
      }),
      owner,
      namespaceDigest,
    });
  } catch {
    return undefined;
  }
}

function copyCreateInput(input: unknown): ValidatedCreate | undefined {
  const snapshot = readExactData(input, ["sessionId", "persistence", "idempotencyKey"]);
  if (!snapshot) {
    return undefined;
  }
  const sessionId = valueOf(snapshot, "sessionId");
  const persistence = valueOf(snapshot, "persistence");
  const idempotencyKey = valueOf(snapshot, "idempotencyKey");
  if (
    !isIdentifier(sessionId) ||
    (persistence !== "ephemeral" && persistence !== "encrypted") ||
    !isIdentifier(idempotencyKey)
  ) {
    return undefined;
  }
  return Object.freeze({ sessionId, persistence, idempotencyKey });
}

function copyArchiveInput(input: unknown): ValidatedMutation | undefined {
  const snapshot = readExactData(input, ["ref", "expectedRevision", "targetState", "idempotencyKey"]);
  if (!snapshot) {
    return undefined;
  }
  const ref = copySessionRef(valueOf(snapshot, "ref"));
  const expectedRevision = valueOf(snapshot, "expectedRevision");
  const targetState = valueOf(snapshot, "targetState");
  const idempotencyKey = valueOf(snapshot, "idempotencyKey");
  if (
    !ref ||
    !isRevision(expectedRevision) ||
    ref.revision !== expectedRevision ||
    (targetState !== "active" && targetState !== "archived") ||
    !isIdentifier(idempotencyKey)
  ) {
    return undefined;
  }
  return Object.freeze({
    kind: "set-archive-state",
    ref,
    expectedRevision,
    targetState,
    idempotencyKey,
  });
}

function copyPurgeInput(
  input: unknown,
  kind: "begin-purge" | "finish-purge",
): ValidatedMutation | undefined {
  const snapshot = readExactData(input, ["ref", "expectedRevision", "idempotencyKey"]);
  if (!snapshot) {
    return undefined;
  }
  const ref = copySessionRef(valueOf(snapshot, "ref"));
  const expectedRevision = valueOf(snapshot, "expectedRevision");
  const idempotencyKey = valueOf(snapshot, "idempotencyKey");
  if (
    !ref ||
    !isRevision(expectedRevision) ||
    ref.revision !== expectedRevision ||
    !isIdentifier(idempotencyKey)
  ) {
    return undefined;
  }
  return Object.freeze({ kind, ref, expectedRevision, targetState: null, idempotencyKey });
}

function copyRecoveryInput(input: unknown): Readonly<{ idempotencyKey: string }> | undefined {
  const snapshot = readExactData(input, ["idempotencyKey"]);
  const idempotencyKey = snapshot ? valueOf(snapshot, "idempotencyKey") : undefined;
  if (!snapshot || !isIdentifier(idempotencyKey)) {
    return undefined;
  }
  return Object.freeze({ idempotencyKey });
}

function captureRepository(input: unknown): CapturedRepository | undefined {
  const snapshot = readExactData(input, [
    "getSession",
    "getCommand",
    "getCreateClaim",
    "reserveCreateClaim",
    "commitCreateClaim",
    "reserveCommand",
    "advanceCommand",
    "commitSession",
  ]);
  if (!snapshot) {
    return undefined;
  }
  const getSession = valueOf(snapshot, "getSession");
  const getCommand = valueOf(snapshot, "getCommand");
  const getCreateClaim = valueOf(snapshot, "getCreateClaim");
  const reserveCreateClaim = valueOf(snapshot, "reserveCreateClaim");
  const commitCreateClaim = valueOf(snapshot, "commitCreateClaim");
  const reserveCommand = valueOf(snapshot, "reserveCommand");
  const advanceCommand = valueOf(snapshot, "advanceCommand");
  const commitSession = valueOf(snapshot, "commitSession");
  if (
    typeof getSession !== "function" ||
    typeof getCommand !== "function" ||
    typeof getCreateClaim !== "function" ||
    typeof reserveCreateClaim !== "function" ||
    typeof commitCreateClaim !== "function" ||
    typeof reserveCommand !== "function" ||
    typeof advanceCommand !== "function" ||
    typeof commitSession !== "function"
  ) {
    return undefined;
  }
  try {
    const bind = Function.prototype.bind;
    return Object.freeze({
      getSession: bind.call(getSession, input) as SessionRepository["getSession"],
      getCommand: bind.call(getCommand, input) as SessionRepository["getCommand"],
      reserveCreateClaim: bind.call(reserveCreateClaim, input) as SessionRepository["reserveCreateClaim"],
      commitCreateClaim: bind.call(commitCreateClaim, input) as SessionRepository["commitCreateClaim"],
      reserveCommand: bind.call(reserveCommand, input) as SessionRepository["reserveCommand"],
      advanceCommand: bind.call(advanceCommand, input) as SessionRepository["advanceCommand"],
      commitSession: bind.call(commitSession, input) as SessionRepository["commitSession"],
    });
  } catch {
    return undefined;
  }
}

function captureEffects(input: unknown): CapturedEffects | undefined {
  const snapshot = readExactData(input, [
    "sampleClock",
    "provisionSessionKeyScope",
    "destroySessionKeyScope",
  ]);
  if (!snapshot) {
    return undefined;
  }
  const sampleClock = valueOf(snapshot, "sampleClock");
  const provisionSessionKeyScope = valueOf(snapshot, "provisionSessionKeyScope");
  const destroySessionKeyScope = valueOf(snapshot, "destroySessionKeyScope");
  if (
    typeof sampleClock !== "function" ||
    typeof provisionSessionKeyScope !== "function" ||
    typeof destroySessionKeyScope !== "function"
  ) {
    return undefined;
  }
  try {
    const bind = Function.prototype.bind;
    return Object.freeze({
      sampleClock: bind.call(sampleClock, input) as SessionEffectsPort["sampleClock"],
      provisionSessionKeyScope: bind.call(
        provisionSessionKeyScope,
        input,
      ) as SessionEffectsPort["provisionSessionKeyScope"],
      destroySessionKeyScope: bind.call(
        destroySessionKeyScope,
        input,
      ) as SessionEffectsPort["destroySessionKeyScope"],
    });
  } catch {
    return undefined;
  }
}

function readOwnCode(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, "code");
    return descriptor && "value" in descriptor && typeof descriptor.value === "string"
      ? descriptor.value
      : undefined;
  } catch {
    return undefined;
  }
}

function isCanonicalRuntimeError(input: unknown): boolean {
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

function normalizeUnexpected(error: unknown): never {
  if (error instanceof SessionOperationError || isCanonicalRuntimeError(error)) {
    throw error;
  }
  storageFault();
}

function hostTransportFailure(error: unknown): never {
  if (isCanonicalRuntimeError(error)) {
    throw error;
  }
  throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
}

function commandFingerprint(input: Readonly<{
  kind: SessionCommandKind;
  namespaceDigest: Digest;
  persistence: "ephemeral" | "encrypted" | null;
  requestedRevision: number;
  sessionId: string;
  targetState: "active" | "archived" | null;
}>): Digest {
  const persistence = input.persistence === null ? "null" : JSON.stringify(input.persistence);
  const targetState = input.targetState === null ? "null" : JSON.stringify(input.targetState);
  const canonicalJson =
    "{\"kind\":" + JSON.stringify(input.kind) +
    ",\"ownerNamespaceDigest\":" + JSON.stringify(input.namespaceDigest) +
    ",\"persistence\":" + persistence +
    ",\"requestedRevision\":" + String(input.requestedRevision) +
    ",\"sessionId\":" + JSON.stringify(input.sessionId) +
    ",\"targetState\":" + targetState + "}";
  return sha256Digest(TEXT_ENCODER.encode("prologue-session-command-v1\0" + canonicalJson));
}

function commandId(namespaceDigest: Digest, idempotencyKey: string): string {
  return "session-command:" + sha256Hex(
    TEXT_ENCODER.encode("prologue-session-command-id-v1\0" + namespaceDigest + "\0" + idempotencyKey),
  );
}

function hostIdempotencyKey(prefix: "provision" | "destroy", command: string): string {
  return "session-host-" + prefix + ":" + sha256Hex(TEXT_ENCODER.encode(command));
}

function changedFieldsDigest(
  state: "active" | "archived" | "purging" | "purged",
  keyScopeRefCleared: boolean,
): Digest {
  const canonicalJson =
    "{\"keyScopeRefCleared\":" + (keyScopeRefCleared ? "true" : "false") +
    ",\"state\":" + JSON.stringify(state) + "}";
  return sha256Digest(TEXT_ENCODER.encode("prologue-session-changed-fields-v1\0" + canonicalJson));
}

function makePreparedCommand(input: Readonly<{
  commandId: string;
  commandFingerprint: Digest;
  kind: SessionCommandKind;
  sessionId: string;
  requestedRevision: number;
  persistence: "ephemeral" | "encrypted" | null;
  targetState: "active" | "archived" | null;
  acceptedClock: ReturnType<typeof validateClockReading>;
}>): SessionCommandRecord {
  return Object.freeze({
    schemaVersion: 1,
    commandId: input.commandId,
    commandFingerprint: input.commandFingerprint,
    kind: input.kind,
    sessionId: input.sessionId,
    requestedRevision: input.requestedRevision,
    persistence: input.persistence,
    targetState: input.targetState,
    acceptedClock: input.acceptedClock,
    stage: "prepared",
    keyScopeRef: null,
    keyScopeReceiptDigest: null,
    destroyReceipt: null,
    proposal: null,
    resultRef: null,
    resultState: null,
    resultChangedFieldsDigest: null,
  });
}

function nextCommand(
  current: SessionCommandRecord,
  stage: SessionCommandStage,
  patch: Readonly<{
    keyScopeRef?: ExactRef<"secure-content"> | null;
    keyScopeReceiptDigest?: Digest | null;
    destroyReceipt?: SessionCommandRecord["destroyReceipt"];
    proposal?: SessionStoredRecord | null;
    resultRef?: ExactRef<"session"> | null;
    resultState?: "active" | "archived" | "purging" | "purged" | null;
    resultChangedFieldsDigest?: Digest | null;
  }> = Object.freeze({}),
): SessionCommandRecord {
  return Object.freeze({
    ...current,
    ...patch,
    stage,
  }) as SessionCommandRecord;
}

function matchesCommand(
  command: SessionCommandRecord,
  expected: Readonly<{
    kind: SessionCommandKind;
    sessionId: string;
    requestedRevision: number;
    targetState: "active" | "archived" | null;
    commandFingerprint: Digest;
  }>,
): boolean {
  return command.kind === expected.kind &&
    command.sessionId === expected.sessionId &&
    command.requestedRevision === expected.requestedRevision &&
    command.targetState === expected.targetState &&
    command.commandFingerprint === expected.commandFingerprint;
}

function copyProvisionReceipt(input: unknown): Readonly<{
  ref: ExactRef<"secure-content">;
  digest: Digest;
}> | undefined {
  const snapshot = readExactData(input, ["ref", "digest"]);
  if (!snapshot) {
    return undefined;
  }
  const ref = copySecureRef(valueOf(snapshot, "ref"));
  const digest = valueOf(snapshot, "digest");
  if (!ref || ref.revision !== 1 || !isDigest(digest)) {
    return undefined;
  }
  return Object.freeze({ ref, digest });
}

function copyDestroyCandidate(input: unknown): DestroyCandidate | undefined {
  const snapshot = readExactData(input, ["ref", "keyDestroyed", "cleanup", "idempotencyKey"]);
  if (!snapshot) {
    return undefined;
  }
  const refSnapshot = readExactData(valueOf(snapshot, "ref"), ["kind", "id", "revision"]);
  const kind = refSnapshot ? valueOf(refSnapshot, "kind") : undefined;
  const id = refSnapshot ? valueOf(refSnapshot, "id") : undefined;
  const revision = refSnapshot ? valueOf(refSnapshot, "revision") : undefined;
  const keyDestroyed = valueOf(snapshot, "keyDestroyed");
  const cleanup = valueOf(snapshot, "cleanup");
  const idempotencyKey = valueOf(snapshot, "idempotencyKey");
  if (
    !refSnapshot ||
    typeof kind !== "string" ||
    !/^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/.test(kind) ||
    !isIdentifier(id) ||
    !isRevision(revision) ||
    typeof keyDestroyed !== "boolean" ||
    (cleanup !== "pending" && cleanup !== "complete") ||
    !isIdentifier(idempotencyKey)
  ) {
    return undefined;
  }
  return Object.freeze({
    ref: Object.freeze({ kind, id, revision }),
    keyDestroyed,
    cleanup,
    idempotencyKey,
  });
}

function projectSnapshot(
  runtimeIdentity: RuntimeIdentity,
  record: SessionStoredRecord,
): SessionSnapshot {
  const result = projectP0SessionSnapshot({ runtimeIdentity, record: record.core });
  if (result.status === "ok") {
    return result.value;
  }
  if (result.code === "REVISION_CONFLICT") {
    sessionFault("REVISION_CONFLICT", result.currentRevision);
  }
  sessionFault(result.code);
}

function proposalFromCreate(
  runtimeIdentity: RuntimeIdentity,
  command: SessionCommandRecord,
): SessionStoredRecord {
  const input = command.keyScopeRef === null
    ? {
      runtimeIdentity,
      sessionId: command.sessionId,
      persistence: command.persistence,
      createdAtMs: command.acceptedClock.wallTimeMs,
    }
    : {
      runtimeIdentity,
      sessionId: command.sessionId,
      persistence: command.persistence,
      createdAtMs: command.acceptedClock.wallTimeMs,
      keyScopeRef: command.keyScopeRef,
    };
  const result = createSessionCore(input);
  if (result.status === "ok") {
    return Object.freeze({
      schemaVersion: 1,
      core: result.value,
      acceptedClock: command.acceptedClock,
    });
  }
  if (result.code === "REVISION_CONFLICT") {
    sessionFault("REVISION_CONFLICT", result.currentRevision);
  }
  sessionFault(result.code);
}

function proposalFromTransition(
  runtimeIdentity: RuntimeIdentity,
  current: SessionStoredEnvelope,
  command: SessionCommandRecord,
): SessionStoredRecord {
  let stateCommand: unknown;
  if (command.kind === "set-archive-state") {
    stateCommand = Object.freeze({ kind: "set-archive-state", targetState: command.targetState });
  } else if (command.kind === "begin-purge") {
    stateCommand = Object.freeze({ kind: "begin-purge" });
  } else if (command.persistence === "ephemeral") {
    stateCommand = Object.freeze({
      kind: "finish-purge",
      keyDisposition: Object.freeze({ kind: "not-required" }),
    });
  } else {
    const receipt = command.destroyReceipt;
    if (!receipt || command.keyScopeRef === null) {
      storageFault();
    }
    const proof = Object.freeze({
      ref: Object.freeze({
        kind: "secure-content" as const,
        id: receipt.ref.id,
        revision: receipt.ref.revision,
      }),
      keyDestroyed: true as const,
    });
    stateCommand = Object.freeze({
      kind: "finish-purge",
      keyDisposition: Object.freeze({ kind: "destroyed", proof }),
    });
  }
  const result = transitionSessionCore({
    runtimeIdentity,
    record: current.record.core,
    expectedRevision: command.requestedRevision,
    command: stateCommand,
    updatedAtMs: command.acceptedClock.wallTimeMs,
  });
  if (result.status === "ok") {
    return Object.freeze({
      schemaVersion: 1,
      core: result.value,
      acceptedClock: command.acceptedClock,
    });
  }
  if (result.code === "REVISION_CONFLICT") {
    sessionFault("REVISION_CONFLICT", result.currentRevision);
  }
  if (result.code === "PURGE_UNCERTAIN") {
    sessionFault("PURGE_UNCERTAIN", undefined, current.ref);
  }
  sessionFault(result.code);
}

export function createSessionApplicationService(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  repository: SessionRepository;
  effects: SessionEffectsPort;
}>): SessionApplicationService {
  const factory = readExactData(input, ["runtimeIdentity", "repository", "effects"]);
  const preparedRuntime = factory ? copyRuntimeIdentity(valueOf(factory, "runtimeIdentity")) : undefined;
  const repository = factory ? captureRepository(valueOf(factory, "repository")) : undefined;
  const effects = factory ? captureEffects(valueOf(factory, "effects")) : undefined;
  if (!preparedRuntime || !repository || !effects) {
    optionsFault();
  }
  const runtimeIdentity = preparedRuntime.runtimeIdentity;
  const owner = preparedRuntime.owner;
  const namespaceDigest = preparedRuntime.namespaceDigest;
  let tail: Promise<void> = Promise.resolve();

  const enqueue = <T>(operation: () => Promise<T>): Promise<T> => {
    const next = tail.then(operation, operation).catch((error) => normalizeUnexpected(error));
    tail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  const sampleClock = (previous?: ReturnType<typeof validateClockReading>): ReturnType<typeof validateClockReading> => {
    let raw: unknown;
    try {
      raw = effects.sampleClock();
    } catch {
      throw createRuntimeHostError("CLOCK_UNSAFE");
    }
    const current = validateClockReading(raw);
    return previous === undefined
      ? current
      : assertClockContinuity({ previous, current });
  };

  const requireCurrent = async (command: SessionCommandRecord): Promise<SessionStoredEnvelope> => {
    const current = await repository.getSession(command.sessionId);
    if (!current) {
      sessionFault("SESSION_NOT_FOUND");
    }
    if (current.ref.revision !== command.requestedRevision) {
      sessionFault("REVISION_CONFLICT", current.ref.revision);
    }
    return current;
  };

  const requireNewTransition = (
    current: SessionStoredEnvelope,
    request: ValidatedMutation,
  ): void => {
    if (request.kind === "set-archive-state") {
      if (
        !(
          (current.record.core.state === "active" && request.targetState === "archived") ||
          (current.record.core.state === "archived" && request.targetState === "active")
        )
      ) {
        sessionFault("INVALID_TRANSITION");
      }
      return;
    }
    if (request.kind === "begin-purge") {
      if (current.record.core.state !== "active" && current.record.core.state !== "archived") {
        sessionFault("INVALID_TRANSITION");
      }
      return;
    }
    if (current.record.core.state !== "purging") {
      sessionFault("INVALID_TRANSITION");
    }
  };

  const completedReceipt = (
    command: SessionCommandRecord,
    idempotencyReplay: boolean,
  ): SessionMutationReceipt => {
    if (
      command.resultRef === null ||
      command.resultState === null ||
      command.resultChangedFieldsDigest === null ||
      command.kind === "create"
    ) {
      storageFault();
    }
    return Object.freeze({
      ref: copySessionRef(command.resultRef) as ExactRef<"session">,
      state: command.resultState,
      commandFingerprint: command.commandFingerprint,
      changedFieldsDigest: command.resultChangedFieldsDigest,
      idempotencyReplay,
    });
  };

  const advance = async (
    current: SessionCommandEnvelope,
    next: SessionCommandRecord,
  ): Promise<SessionCommandEnvelope> => repository.advanceCommand({ current, next });

  const markUnknownDestroy = async (
    command: SessionCommandEnvelope,
    ref: ExactRef<"session">,
  ): Promise<never> => {
    if (command.record.stage === "destroy-dispatched") {
      await advance(command, nextCommand(command.record, "destroy-outcome-unknown"));
    }
    sessionFault("PURGE_UNCERTAIN", undefined, ref);
  };

  const executeCreate = async (initial: SessionCommandEnvelope): Promise<SessionSnapshot> => {
    let command = initial;
    for (;;) {
      const record = command.record;
      if (record.kind !== "create") {
        storageFault();
      }
      if (record.stage === "completed") {
        if (record.proposal === null) {
          storageFault();
        }
        return projectSnapshot(runtimeIdentity, record.proposal);
      }
      if (record.stage === "prepared") {
        if (record.persistence === "encrypted") {
          command = await advance(command, nextCommand(record, "key-scope-dispatched"));
          continue;
        }
        if (record.persistence !== "ephemeral") {
          storageFault();
        }
        const proposal = proposalFromCreate(runtimeIdentity, record);
        command = await advance(
          command,
          nextCommand(record, "proposal-recorded", { proposal }),
        );
        continue;
      }
      if (record.stage === "key-scope-dispatched") {
        let rawReceipt: unknown;
        try {
          rawReceipt = await effects.provisionSessionKeyScope(Object.freeze({
            owner,
            aad: "prologue-session-key-scope-v1:" + namespaceDigest + ":" + record.sessionId,
            idempotencyKey: hostIdempotencyKey("provision", record.commandId),
          }));
        } catch (error) {
          return hostTransportFailure(error);
        }
        const receipt = copyProvisionReceipt(rawReceipt);
        if (!receipt) {
          throw createRuntimeHostError("HOST_RESPONSE_INVALID");
        }
        command = await advance(
          command,
          nextCommand(record, "key-scope-recorded", {
            keyScopeRef: receipt.ref,
            keyScopeReceiptDigest: receipt.digest,
          }),
        );
        continue;
      }
      if (record.stage === "key-scope-recorded") {
        const proposal = proposalFromCreate(runtimeIdentity, record);
        command = await advance(
          command,
          nextCommand(record, "proposal-recorded", { proposal }),
        );
        continue;
      }
      if (record.stage === "proposal-recorded") {
        if (record.proposal === null) {
          storageFault();
        }
        await repository.commitSession({
          command,
          record: record.proposal,
          expectedRevision: 0,
        });
        command = await advance(
          command,
          nextCommand(record, "session-committed", {
            resultRef: record.proposal.core.ref,
            resultState: "active",
          }),
        );
        continue;
      }
      if (record.stage === "session-committed") {
        await repository.commitCreateClaim({
          sessionId: record.sessionId,
          commandId: record.commandId,
          commandFingerprint: record.commandFingerprint,
        });
        command = await advance(command, nextCommand(record, "completed"));
        if (command.record.proposal === null) {
          storageFault();
        }
        return projectSnapshot(runtimeIdentity, command.record.proposal);
      }
      storageFault();
    }
  };

  const executeMutation = async (initial: SessionCommandEnvelope): Promise<SessionMutationReceipt> => {
    let command = initial;
    if (command.record.stage === "completed") {
      return completedReceipt(command.record, true);
    }
    for (;;) {
      const record = command.record;
      if (record.kind === "create") {
        storageFault();
      }
      if (record.stage === "prepared") {
        const current = await requireCurrent(record);
        const request = Object.freeze({
          kind: record.kind,
          ref: current.ref,
          expectedRevision: record.requestedRevision,
          targetState: record.targetState,
          idempotencyKey: "internal",
        }) as ValidatedMutation;
        requireNewTransition(current, request);
        if (record.kind === "finish-purge" && record.persistence === "encrypted") {
          const keyScopeRef = current.record.core.keyScopeRef;
          if (!keyScopeRef) {
            storageFault();
          }
          command = await advance(
            command,
            nextCommand(record, "destroy-dispatched", { keyScopeRef }),
          );
          continue;
        }
        const proposal = proposalFromTransition(runtimeIdentity, current, record);
        command = await advance(
          command,
          nextCommand(record, "proposal-recorded", { proposal }),
        );
        continue;
      }
      if (
        record.stage === "destroy-dispatched" ||
        record.stage === "destroy-outcome-unknown"
      ) {
        const current = await requireCurrent(record);
        const keyScopeRef = record.keyScopeRef;
        if (
          record.kind !== "finish-purge" ||
          record.persistence !== "encrypted" ||
          keyScopeRef === null ||
          current.record.core.keyScopeRef?.id !== keyScopeRef.id ||
          current.record.core.keyScopeRef?.revision !== keyScopeRef.revision
        ) {
          storageFault();
        }
        let rawReceipt: unknown;
        try {
          rawReceipt = await effects.destroySessionKeyScope(Object.freeze({
            owner,
            ref: keyScopeRef,
            expectedRevision: keyScopeRef.revision,
            idempotencyKey: hostIdempotencyKey("destroy", record.commandId),
          }));
        } catch {
          return markUnknownDestroy(command, current.ref);
        }
        const candidate = copyDestroyCandidate(rawReceipt);
        const expectedHostKey = hostIdempotencyKey("destroy", record.commandId);
        if (
          !candidate ||
          candidate.ref.kind !== "secure-content" ||
          candidate.ref.id !== keyScopeRef.id ||
          candidate.ref.revision !== keyScopeRef.revision + 1 ||
          candidate.keyDestroyed !== true ||
          candidate.idempotencyKey !== expectedHostKey
        ) {
          return markUnknownDestroy(command, current.ref);
        }
        const receipt = Object.freeze({
          ref: Object.freeze({
            kind: "secure-content" as const,
            id: candidate.ref.id,
            revision: candidate.ref.revision,
          }),
          keyDestroyed: true as const,
          cleanup: candidate.cleanup,
          idempotencyKey: candidate.idempotencyKey,
        });
        command = await advance(
          command,
          nextCommand(record, "destroy-recorded", { destroyReceipt: receipt }),
        );
        continue;
      }
      if (record.stage === "destroy-recorded") {
        const current = await requireCurrent(record);
        const proposal = proposalFromTransition(runtimeIdentity, current, record);
        command = await advance(
          command,
          nextCommand(record, "proposal-recorded", { proposal }),
        );
        continue;
      }
      if (record.stage === "proposal-recorded") {
        if (record.proposal === null) {
          storageFault();
        }
        try {
          await repository.commitSession({
            command,
            record: record.proposal,
            expectedRevision: record.requestedRevision,
          });
        } catch (error) {
          if (isCanonicalRuntimeError(error) && readOwnCode(error) === "REVISION_CONFLICT") {
            const currentRevision = readOwnCurrentRevision(error);
            if (currentRevision !== undefined) {
              sessionFault("REVISION_CONFLICT", currentRevision);
            }
            storageFault();
          }
          throw error;
        }
        const state = record.proposal.core.state;
        const keyScopeRefCleared = record.kind === "finish-purge" && record.persistence === "encrypted";
        command = await advance(
          command,
          nextCommand(record, "session-committed", {
            resultRef: record.proposal.core.ref,
            resultState: state,
            resultChangedFieldsDigest: changedFieldsDigest(state, keyScopeRefCleared),
          }),
        );
        continue;
      }
      if (record.stage === "session-committed") {
        command = await advance(command, nextCommand(record, "completed"));
        return completedReceipt(command.record, false);
      }
      storageFault();
    }
  };

  const startCreate = async (request: ValidatedCreate): Promise<SessionSnapshot> => {
    const derivedCommandId = commandId(namespaceDigest, request.idempotencyKey);
    const fingerprint = commandFingerprint({
      kind: "create",
      namespaceDigest,
      persistence: request.persistence,
      requestedRevision: 0,
      sessionId: request.sessionId,
      targetState: null,
    });
    const existing = await repository.getCommand(derivedCommandId);
    if (existing) {
      if (
        !matchesCommand(existing.record, {
          kind: "create",
          sessionId: request.sessionId,
          requestedRevision: 0,
          targetState: null,
          commandFingerprint: fingerprint,
        })
      ) {
        sessionFault("IDEMPOTENCY_CONFLICT");
      }
      return executeCreate(existing);
    }
    const claim = await repository.reserveCreateClaim(Object.freeze({
      schemaVersion: 1,
      sessionId: request.sessionId,
      commandId: derivedCommandId,
      commandFingerprint: fingerprint,
      status: "reserved" as const,
    }));
    if (
      claim.commandId !== derivedCommandId ||
      claim.commandFingerprint !== fingerprint
    ) {
      const current = await repository.getSession(request.sessionId);
      sessionFault("REVISION_CONFLICT", current?.ref.revision ?? 0);
    }
    const current = await repository.getSession(request.sessionId);
    if (current) {
      sessionFault("REVISION_CONFLICT", current.ref.revision);
    }
    const acceptedClock = sampleClock();
    const command = await repository.reserveCommand(makePreparedCommand({
      commandId: derivedCommandId,
      commandFingerprint: fingerprint,
      kind: "create",
      sessionId: request.sessionId,
      requestedRevision: 0,
      persistence: request.persistence,
      targetState: null,
      acceptedClock,
    }));
    if (
      !matchesCommand(command.record, {
        kind: "create",
        sessionId: request.sessionId,
        requestedRevision: 0,
        targetState: null,
        commandFingerprint: fingerprint,
      })
    ) {
      sessionFault("IDEMPOTENCY_CONFLICT");
    }
    return executeCreate(command);
  };

  const startMutation = async (request: ValidatedMutation): Promise<SessionMutationReceipt> => {
    const derivedCommandId = commandId(namespaceDigest, request.idempotencyKey);
    const fingerprint = commandFingerprint({
      kind: request.kind,
      namespaceDigest,
      persistence: null,
      requestedRevision: request.expectedRevision,
      sessionId: request.ref.id,
      targetState: request.targetState,
    });
    const existing = await repository.getCommand(derivedCommandId);
    if (existing) {
      if (
        !matchesCommand(existing.record, {
          kind: request.kind,
          sessionId: request.ref.id,
          requestedRevision: request.expectedRevision,
          targetState: request.targetState,
          commandFingerprint: fingerprint,
        })
      ) {
        sessionFault("IDEMPOTENCY_CONFLICT");
      }
      return executeMutation(existing);
    }
    const current = await repository.getSession(request.ref.id);
    if (!current) {
      sessionFault("SESSION_NOT_FOUND");
    }
    if (current.ref.revision !== request.expectedRevision) {
      sessionFault("REVISION_CONFLICT", current.ref.revision);
    }
    requireNewTransition(current, request);
    const acceptedClock = sampleClock(current.record.acceptedClock);
    const persistence = request.kind === "finish-purge"
      ? current.record.core.persistence
      : null;
    const command = await repository.reserveCommand(makePreparedCommand({
      commandId: derivedCommandId,
      commandFingerprint: fingerprint,
      kind: request.kind,
      sessionId: request.ref.id,
      requestedRevision: request.expectedRevision,
      persistence,
      targetState: request.targetState,
      acceptedClock,
    }));
    if (
      !matchesCommand(command.record, {
        kind: request.kind,
        sessionId: request.ref.id,
        requestedRevision: request.expectedRevision,
        targetState: request.targetState,
        commandFingerprint: fingerprint,
      })
    ) {
      sessionFault("IDEMPOTENCY_CONFLICT");
    }
    return executeMutation(command);
  };

  const create = (inputValue: SessionCreateInput): Promise<SessionSnapshot> => {
    const request = copyCreateInput(inputValue);
    if (!request) {
      return Promise.reject(new SessionOperationError("SESSION_INVALID"));
    }
    return enqueue(() => startCreate(request));
  };

  const get = (refValue: ExactRef<"session">): Promise<SessionSnapshot> => {
    const ref = copySessionRef(refValue);
    if (!ref) {
      return Promise.reject(new SessionOperationError("SESSION_INVALID"));
    }
    return (async () => {
      try {
        const current = await repository.getSession(ref.id);
        if (!current) {
          sessionFault("SESSION_NOT_FOUND");
        }
        if (current.record.core.state === "purged") {
          sessionFault("SESSION_NOT_FOUND");
        }
        if (current.ref.revision !== ref.revision) {
          sessionFault("REVISION_CONFLICT", current.ref.revision);
        }
        const snapshot = projectSnapshot(runtimeIdentity, current.record);
        if (
          snapshot.ref.kind !== ref.kind ||
          snapshot.ref.id !== ref.id ||
          snapshot.ref.revision !== ref.revision
        ) {
          storageFault();
        }
        return snapshot;
      } catch (error) {
        return normalizeUnexpected(error);
      }
    })();
  };

  const setArchiveState = (inputValue: SessionArchiveInput): Promise<SessionMutationReceipt> => {
    const request = copyArchiveInput(inputValue);
    if (!request) {
      return Promise.reject(new SessionOperationError("SESSION_INVALID"));
    }
    return enqueue(() => startMutation(request));
  };

  const beginPurge = (inputValue: SessionBeginPurgeInput): Promise<SessionMutationReceipt> => {
    const request = copyPurgeInput(inputValue, "begin-purge");
    if (!request) {
      return Promise.reject(new SessionOperationError("SESSION_INVALID"));
    }
    return enqueue(() => startMutation(request));
  };

  const finishPurge = (inputValue: SessionFinishPurgeInput): Promise<SessionMutationReceipt> => {
    const request = copyPurgeInput(inputValue, "finish-purge");
    if (!request) {
      return Promise.reject(new SessionOperationError("SESSION_INVALID"));
    }
    return enqueue(() => startMutation(request));
  };

  const inspectRecovery = (inputValue: Readonly<{ idempotencyKey: string }>): Promise<SessionRecoveryInspection> => {
    const request = copyRecoveryInput(inputValue);
    if (!request) {
      return Promise.reject(new SessionOperationError("SESSION_INVALID"));
    }
    return (async () => {
      try {
        const command = await repository.getCommand(commandId(namespaceDigest, request.idempotencyKey));
        if (!command) {
          return Object.freeze({ status: "not-found" as const });
        }
        const record = command.record;
        if (record.stage === "completed") {
          if (record.resultRef === null || record.resultState === null) {
            storageFault();
          }
          return Object.freeze({
            status: "completed" as const,
            ref: copySessionRef(record.resultRef) as ExactRef<"session">,
            state: record.resultState,
          });
        }
        if (record.stage === "destroy-outcome-unknown") {
          return Object.freeze({
            status: "reconciliation-required" as const,
            commandKind: "finish-purge" as const,
            reason: "destroy-outcome-unknown" as const,
          });
        }
        const nextStep = record.kind === "create" &&
            record.persistence === "encrypted" &&
            (record.stage === "prepared" || record.stage === "key-scope-dispatched")
          ? "provision-key-scope" as const
          : record.kind === "finish-purge" &&
              record.persistence === "encrypted" &&
              (record.stage === "prepared" || record.stage === "destroy-dispatched")
          ? "destroy-key-scope" as const
          : "commit-session" as const;
        return Object.freeze({
          status: "resumable" as const,
          commandKind: record.kind,
          nextStep,
        });
      } catch (error) {
        return normalizeUnexpected(error);
      }
    })();
  };

  return Object.freeze({
    create,
    get,
    setArchiveState,
    beginPurge,
    finishPurge,
    inspectRecovery,
  });
}

function readOwnCurrentRevision(input: unknown): number | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, "currentRevision");
    return descriptor && "value" in descriptor && isStoreRevision(descriptor.value)
      ? descriptor.value
      : undefined;
  } catch {
    return undefined;
  }
}
