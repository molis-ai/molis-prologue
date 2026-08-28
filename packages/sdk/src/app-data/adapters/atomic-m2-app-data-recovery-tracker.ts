import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { encodeCanonicalJsonValueV1 } from "../../kernel/canonical-json.js";
import { computeAtomicCommitFingerprint } from "../../kernel/atomic-commit-fingerprint.js";
import { sha256Digest } from "../../kernel/sha256.js";
import {
  computeSecureContentPublishRecoveryInputFingerprintV1,
  computeSecureContentStageRecoveryInputFingerprintV1,
  ATOMIC_COMMIT_RECOVERY_INSPECTION,
  type MutationRecoveryInspectionPort,
} from "../../host/recovery-inspection.js";
import {
  type AtomicCommitRecoveryInput,
  type CanonicalStoreCodec,
  type RecoveryInspectableAtomicStore,
  type StoreCommit,
  type StoreCommitReceipt,
} from "../../kernel/store.js";
import {
  createAppDataApplicationError,
  errorApplication,
  okApplication,
  type AppDataApplicationError,
  type AppDataApplicationResult,
} from "../core/application/errors.js";
import { deepFreeze, type AppDataDigest } from "../core/domain/errors.js";
import { validateAppDataRecordEnvelopeV1 } from "../core/domain/record.js";
import {
  APP_DATA_RECORD_CODEC_VERSION,
  APP_DATA_RECORD_ENVELOPE_CODEC_ID,
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../core/ports/record-store-codec.js";
import type {
  AppDataSecureCommitLifecycleEventV1,
  AppDataSecureCommitRecoveryInputV1,
} from "./secure-record-commit-service.js";
import type {
  M2AppDataOwnerCommittedProofV1,
  M2AppDataRecoveryKeyV1,
  M2AppDataRecoveryPruneInputV1,
  M2AppDataRecoveryPruneReceiptV1,
  M2AppDataRecoveryTerminalizeReceiptV1,
  M2AppDataRecoveryTrackerLoadV1,
  M2AppDataRecoveryTrackerPortV1,
  M2AppDataRecoveryTrackerRecordV1,
  M2AppDataRecoveryTrackerSnapshotV1,
  M2AppDataRecoveryTrackerStateV1,
  M2AppDataRecoveryTrackerTerminalizeInputV1,
} from "./m2-app-data-recovery-tracker-port.js";

export const M2_APP_DATA_RECOVERY_KIND = "app-data-secure-commit-recovery" as const;
export const M2_APP_DATA_RECOVERY_CODEC_ID = "prologue.app-data.secure-commit-recovery.v1" as const;
export const M2_APP_DATA_RECOVERY_ENCODING_LIMITS_V1 = Object.freeze({
  maxDepth: 96,
  maxNodes: 200_000,
  maxObjectProperties: 20_000,
  maxArrayItems: 20_000,
  maxStringUtf8Bytes: 262_144,
  maxCanonicalBytes: 1_048_576,
});

const TEXT = new TextEncoder();
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const HEX_64 = /^[0-9a-f]{64}$/;
const STATE_RANK: Readonly<Record<M2AppDataRecoveryTrackerStateV1, number>> = Object.freeze({
  stage_call: 0,
  header_call: 1,
  publish_call: 2,
  published: 3,
});

type Present = Extract<M2AppDataRecoveryTrackerLoadV1, { presence: "present" }>;

function reconciliation(): AppDataApplicationError {
  return createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED");
}

function safeOwnValue(value: unknown, key: PropertyKey): unknown {
  if ((typeof value !== "object" || value === null) && typeof value !== "function") return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor !== undefined && "value" in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function codeOf(error: unknown): string | undefined {
  const code = safeOwnValue(error, "code");
  return typeof code === "string" ? code : undefined;
}

function isPlain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  try {
    return Object.getPrototypeOf(value) === Object.prototype;
  } catch {
    return false;
  }
}

function exactObject(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (!isPlain(value)) return false;
  try {
    const own = Reflect.ownKeys(value);
    if (own.length !== keys.length || own.some((key) => typeof key !== "string" || !keys.includes(key))) {
      return false;
    }
    return keys.every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor !== undefined
        && "value" in descriptor
        && descriptor.enumerable === true
        && descriptor.value !== undefined;
    });
  } catch {
    return false;
  }
}

function isDigest(value: unknown): value is AppDataDigest {
  return typeof value === "string" && DIGEST.test(value);
}

function isIdentifier(value: unknown): value is string {
  return typeof value === "string" && IDENTIFIER.test(value);
}

function isRevision(value: unknown, positive = false): value is number {
  return typeof value === "number"
    && Number.isInteger(value)
    && !Object.is(value, -0)
    && value >= (positive ? 1 : 0)
    && value <= 2_147_483_647;
}

function isOwner(value: unknown): value is OwnerScope {
  return exactObject(value, ["appId", "ownerSubjectId"])
    && typeof value.appId === "string"
    && typeof value.ownerSubjectId === "string";
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function isRef<K extends string>(value: unknown, kind: K): value is ExactRef<K> {
  return exactObject(value, ["kind", "id", "revision"])
    && value.kind === kind
    && isIdentifier(value.id)
    && isRevision(value.revision, true);
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function canonicalBytes(value: unknown): Uint8Array {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1 as const,
    value,
    limits: M2_APP_DATA_RECOVERY_ENCODING_LIMITS_V1,
  }));
  if (encoded.status === "invalid") throw reconciliation();
  return new Uint8Array(encoded.bytes);
}

function taggedDigest(tag: string, value: unknown): AppDataDigest {
  const prefix = TEXT.encode(tag);
  const body = canonicalBytes(value);
  const bytes = new Uint8Array(prefix.byteLength + body.byteLength);
  bytes.set(prefix, 0);
  bytes.set(body, prefix.byteLength);
  return sha256Digest(bytes);
}

function copyKey(key: M2AppDataRecoveryKeyV1): M2AppDataRecoveryKeyV1 {
  return deepFreeze({ ...key });
}

function keyOf(recovery: AppDataSecureCommitRecoveryInputV1): M2AppDataRecoveryKeyV1 {
  return deepFreeze({
    schemaVersion: 1 as const,
    operation: recovery.operation,
    idempotencyKey: recovery.secureStage.idempotencyKey,
  });
}

function validKey(value: unknown): value is M2AppDataRecoveryKeyV1 {
  return exactObject(value, ["schemaVersion", "operation", "idempotencyKey"])
    && value.schemaVersion === 1
    && (value.operation === "secure_create" || value.operation === "secure_replace")
    && isIdentifier(value.idempotencyKey);
}

function recordId(key: M2AppDataRecoveryKeyV1): string {
  return taggedDigest("prologue-app-data-secure-commit-recovery-id-v1\0", key)
    .slice("sha256:".length);
}

function bindingFingerprint(
  owner: OwnerScope,
  recovery: AppDataSecureCommitRecoveryInputV1,
): AppDataDigest {
  return taggedDigest("prologue-app-data-secure-commit-recovery-binding-v1\0", deepFreeze({
    key: keyOf(recovery),
    definitionFingerprint: recovery.definitionFingerprint,
    recoveryOwner: deepFreeze({ appId: owner.appId, ownerSubjectId: owner.ownerSubjectId }),
    recoveryStageInputFingerprint: recovery.secureStage.inputFingerprint,
  }));
}

function recoveryFingerprint(
  key: M2AppDataRecoveryKeyV1,
  state: M2AppDataRecoveryTrackerStateV1,
  binding: AppDataDigest,
  recovery: AppDataSecureCommitRecoveryInputV1,
  terminalProofFingerprint?: AppDataDigest,
): AppDataDigest {
  const value = terminalProofFingerprint === undefined
    ? deepFreeze({ schemaVersion: 1 as const, key, state, bindingFingerprint: binding, recovery })
    : deepFreeze({
        schemaVersion: 1 as const,
        key,
        state,
        bindingFingerprint: binding,
        recovery,
        terminalProofFingerprint,
      });
  return taggedDigest("prologue-app-data-secure-commit-recovery-record-v1\0", value);
}

export function computeM2AppDataTerminalProofFingerprintV1(
  proof: M2AppDataOwnerCommittedProofV1,
): AppDataDigest {
  return taggedDigest("prologue-app-data-secure-commit-terminal-proof-v1\0", proof);
}

function transitionIdempotencyKey(
  id: string,
  expectedRevision: number,
  targetState: M2AppDataRecoveryTrackerStateV1,
  fingerprint: AppDataDigest,
): string {
  return taggedDigest("prologue-app-data-secure-commit-recovery-transition-v1\0", deepFreeze({
    recordId: id,
    expectedRevision,
    targetState,
    recoveryFingerprint: fingerprint,
  }));
}

function validateStageRecovery(value: unknown): value is Extract<
  AppDataSecureCommitRecoveryInputV1,
  { phase: "stage" }
> {
  if (!exactObject(value, ["schemaVersion", "operation", "phase", "definitionFingerprint", "secureStage"])) {
    return false;
  }
  if (value.schemaVersion !== 1
    || (value.operation !== "secure_create" && value.operation !== "secure_replace")
    || value.phase !== "stage"
    || !isDigest(value.definitionFingerprint)) return false;
  const stage = value.secureStage;
  if (!(exactObject(stage, ["schemaVersion", "owner", "aadDigest", "contentDigest", "idempotencyKey", "inputFingerprint"])
    && stage.schemaVersion === 1
    && isOwner(stage.owner)
    && isDigest(stage.aadDigest)
    && isDigest(stage.contentDigest)
    && isIdentifier(stage.idempotencyKey)
    && isDigest(stage.inputFingerprint))) return false;
  return computeSecureContentStageRecoveryInputFingerprintV1({
    schemaVersion: 1,
    owner: stage.owner,
    aadDigest: stage.aadDigest,
    contentDigest: stage.contentDigest,
    idempotencyKey: stage.idempotencyKey,
  }) === stage.inputFingerprint;
}

function validateHeaderRecovery(value: unknown): value is Extract<
  AppDataSecureCommitRecoveryInputV1,
  { phase: "header_or_publish" }
> {
  if (!exactObject(value, [
    "schemaVersion",
    "operation",
    "phase",
    "definitionFingerprint",
    "expectedEnvelope",
    "commandFingerprint",
    "atomic",
    "secureStage",
    "securePublish",
  ])) return false;
  if (value.schemaVersion !== 1
    || (value.operation !== "secure_create" && value.operation !== "secure_replace")
    || value.phase !== "header_or_publish"
    || !isDigest(value.definitionFingerprint)
    || !isDigest(value.commandFingerprint)) return false;
  const stageRecovery = {
    schemaVersion: 1 as const,
    operation: value.operation,
    phase: "stage" as const,
    definitionFingerprint: value.definitionFingerprint,
    secureStage: value.secureStage,
  };
  if (!validateStageRecovery(stageRecovery)) return false;
  const secureStage = stageRecovery.secureStage;
  const atomic = value.atomic;
  const publish = value.securePublish;
  if (!(exactObject(atomic, [
    "owner", "kind", "id", "expectedRevision", "codecId", "codecVersion", "valueDigest", "idempotencyKey", "inputFingerprint",
  ])
    && isOwner(atomic.owner)
    && atomic.kind === APP_DATA_RECORD_KIND
    && isIdentifier(atomic.id)
    && isRevision(atomic.expectedRevision)
    && atomic.codecId === APP_DATA_RECORD_ENVELOPE_CODEC_ID
    && atomic.codecVersion === APP_DATA_RECORD_CODEC_VERSION
    && isDigest(atomic.valueDigest)
    && isIdentifier(atomic.idempotencyKey)
    && isDigest(atomic.inputFingerprint)
    && exactObject(publish, ["schemaVersion", "owner", "ref", "expectedRevision", "idempotencyKey", "inputFingerprint"])
    && publish.schemaVersion === 1
    && isOwner(publish.owner)
    && isRef(publish.ref, "secure-content")
    && publish.expectedRevision === publish.ref.revision
    && isIdentifier(publish.idempotencyKey)
    && isDigest(publish.inputFingerprint))) return false;
  const validatedEnvelope = validateAppDataRecordEnvelopeV1(value.expectedEnvelope);
  if (validatedEnvelope.status !== "ok") return false;
  const envelope = validatedEnvelope.value;
  if (envelope.state !== "live"
    || envelope.secureBody.presence !== "present"
    || envelope.definitionFingerprint !== value.definitionFingerprint
    || !sameOwner(envelope.owner, atomic.owner)
    || !sameOwner(atomic.owner, secureStage.owner)
    || !sameOwner(atomic.owner, publish.owner)
    || atomic.id !== envelope.ref.id
    || atomic.expectedRevision + 1 !== envelope.ref.revision
    || (value.operation === "secure_create" && atomic.expectedRevision !== 0)
    || atomic.idempotencyKey !== secureStage.idempotencyKey
    || atomic.idempotencyKey !== publish.idempotencyKey
    || !sameRef(envelope.secureBody.ref, publish.ref)) return false;
  const atomicRecovery: AtomicCommitRecoveryInput = deepFreeze({
    owner: { ...atomic.owner },
    kind: APP_DATA_RECORD_KIND,
    id: atomic.id,
    expectedRevision: atomic.expectedRevision,
    codecId: APP_DATA_RECORD_ENVELOPE_CODEC_ID,
    codecVersion: APP_DATA_RECORD_CODEC_VERSION,
    valueDigest: atomic.valueDigest,
    idempotencyKey: atomic.idempotencyKey,
    inputFingerprint: atomic.inputFingerprint,
  });
  const recordCodec = createAppDataRecordEnvelopeCodecV1();
  if (sha256Digest(recordCodec.encode(envelope)) !== atomic.valueDigest
    || computeAtomicCommitFingerprint(atomicRecovery) !== atomic.inputFingerprint) return false;
  const publishRecovery = deepFreeze({
    schemaVersion: 1 as const,
    owner: { ...publish.owner },
    ref: { ...publish.ref },
    expectedRevision: publish.expectedRevision,
    idempotencyKey: publish.idempotencyKey,
  });
  if (computeSecureContentPublishRecoveryInputFingerprintV1(publishRecovery) !== publish.inputFingerprint) return false;
  return true;
}

function computeRecordFingerprint(record: M2AppDataRecoveryTrackerRecordV1): AppDataDigest {
  return recoveryFingerprint(
    record.key,
    record.state,
    record.bindingFingerprint,
    record.recovery,
    record.state === "published" ? record.terminalProofFingerprint : undefined,
  );
}

function parseRecord(value: unknown): M2AppDataRecoveryTrackerRecordV1 | undefined {
  if (!isPlain(value)) return undefined;
  const state = value.state;
  const terminal = state === "published";
  const keys = terminal
    ? ["schemaVersion", "key", "state", "bindingFingerprint", "recovery", "terminalProofFingerprint", "recoveryFingerprint"]
    : ["schemaVersion", "key", "state", "bindingFingerprint", "recovery", "recoveryFingerprint"];
  if (!exactObject(value, keys)
    || value.schemaVersion !== 1
    || !validKey(value.key)
    || (state !== "stage_call" && state !== "header_call" && state !== "publish_call" && state !== "published")
    || !isDigest(value.bindingFingerprint)
    || !isDigest(value.recoveryFingerprint)
    || (terminal && !isDigest(value.terminalProofFingerprint))) return undefined;
  if (state === "stage_call" ? !validateStageRecovery(value.recovery) : !validateHeaderRecovery(value.recovery)) {
    return undefined;
  }
  const record = deepFreeze(value) as M2AppDataRecoveryTrackerRecordV1;
  if (keyOf(record.recovery).operation !== record.key.operation
    || keyOf(record.recovery).idempotencyKey !== record.key.idempotencyKey
    || computeRecordFingerprint(record) !== record.recoveryFingerprint) return undefined;
  return record;
}

function codec(): CanonicalStoreCodec<M2AppDataRecoveryTrackerRecordV1> {
  return Object.freeze({
    codecId: M2_APP_DATA_RECOVERY_CODEC_ID,
    codecVersion: 1,
    encode(value: Readonly<M2AppDataRecoveryTrackerRecordV1>): Uint8Array {
      const parsed = parseRecord(value);
      if (parsed === undefined) throw reconciliation();
      return canonicalBytes(parsed);
    },
    decode(bytes: Uint8Array): Readonly<M2AppDataRecoveryTrackerRecordV1> {
      let value: unknown;
      try {
        value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      } catch {
        throw reconciliation();
      }
      const parsed = parseRecord(value);
      if (parsed === undefined) throw reconciliation();
      return parsed;
    },
  });
}

function prepareCommit(
  owner: OwnerScope,
  storeCodec: CanonicalStoreCodec<M2AppDataRecoveryTrackerRecordV1>,
  id: string,
  expectedRevision: number,
  value: M2AppDataRecoveryTrackerRecordV1 | null,
  idempotencyKey: string,
): Readonly<{
  commit: StoreCommit<M2AppDataRecoveryTrackerRecordV1>;
  recovery: AtomicCommitRecoveryInput;
}> {
  const core = Object.freeze({ owner, kind: M2_APP_DATA_RECOVERY_KIND, id, expectedRevision, value, codec: storeCodec });
  const inputFingerprint = computeAtomicCommitFingerprint(core);
  return Object.freeze({
    commit: Object.freeze({ ...core, idempotencyKey, inputFingerprint }),
    recovery: deepFreeze({
      owner: deepFreeze({ ...owner }),
      kind: M2_APP_DATA_RECOVERY_KIND,
      id,
      expectedRevision,
      codecId: storeCodec.codecId,
      codecVersion: storeCodec.codecVersion,
      valueDigest: value === null ? null : sha256Digest(storeCodec.encode(value)),
      idempotencyKey,
      inputFingerprint,
    }),
  });
}

function validCommitReceipt(value: unknown, recovery: AtomicCommitRecoveryInput): value is StoreCommitReceipt {
  return exactObject(value, ["ref", "previousRevision", "revision", "inputFingerprint", "valueDigest"])
    && isRef(value.ref, recovery.kind)
    && value.ref.id === recovery.id
    && value.ref.revision === recovery.expectedRevision + 1
    && value.previousRevision === recovery.expectedRevision
    && value.revision === recovery.expectedRevision + 1
    && value.inputFingerprint === recovery.inputFingerprint
    && value.valueDigest === recovery.valueDigest;
}

function proofFromEvent(
  owner: OwnerScope,
  current: Present,
  event: Extract<AppDataSecureCommitLifecycleEventV1, { boundary: "after_publish" }>,
): M2AppDataOwnerCommittedProofV1 {
  const recovery = event.recovery;
  return deepFreeze({
    schemaVersion: 1 as const,
    key: current.snapshot.record.key,
    owner: deepFreeze({ ...owner }),
    trackerRef: current.snapshot.ref,
    bindingFingerprint: current.snapshot.record.bindingFingerprint,
    recoveryFingerprint: current.snapshot.record.recoveryFingerprint,
    definitionFingerprint: recovery.definitionFingerprint,
    expectedEnvelopeRef: recovery.expectedEnvelope.ref,
    commandFingerprint: recovery.commandFingerprint,
    stageInputFingerprint: recovery.secureStage.inputFingerprint,
    stageReceiptRef: event.stageReceipt.ref,
    stageReceiptDigest: event.stageReceipt.digest as AppDataDigest,
    stageState: "active" as const,
    atomicInputFingerprint: recovery.atomic.inputFingerprint,
    atomicReceiptRef: event.atomicReceipt.ref as ExactRef<"app-data-record">,
    atomicPreviousRevision: event.atomicReceipt.previousRevision,
    atomicRevision: event.atomicReceipt.revision,
    atomicValueDigest: event.atomicReceipt.valueDigest as AppDataDigest,
    publishInputFingerprint: recovery.securePublish.inputFingerprint,
    publishReceiptRef: event.publishReceipt.ref,
    publishReceiptDigest: event.publishReceipt.digest as AppDataDigest,
  });
}

function proofMatchesRecord(
  proof: M2AppDataOwnerCommittedProofV1,
  owner: OwnerScope,
  snapshot: M2AppDataRecoveryTrackerSnapshotV1,
): boolean {
  const record = snapshot.record;
  if (record.state !== "publish_call" || record.recovery.phase !== "header_or_publish") return false;
  const recovery = record.recovery;
  const secureBody = recovery.expectedEnvelope.state === "live"
    ? recovery.expectedEnvelope.secureBody
    : undefined;
  return sameOwner(proof.owner, owner)
    && proof.key.operation === record.key.operation
    && proof.key.idempotencyKey === record.key.idempotencyKey
    && sameRef(proof.trackerRef, snapshot.ref)
    && proof.bindingFingerprint === record.bindingFingerprint
    && proof.recoveryFingerprint === record.recoveryFingerprint
    && proof.definitionFingerprint === recovery.definitionFingerprint
    && sameRef(proof.expectedEnvelopeRef, recovery.expectedEnvelope.ref)
    && proof.commandFingerprint === recovery.commandFingerprint
    && proof.stageInputFingerprint === recovery.secureStage.inputFingerprint
    && proof.atomicInputFingerprint === recovery.atomic.inputFingerprint
    && proof.publishInputFingerprint === recovery.securePublish.inputFingerprint
    && proof.stageState === "active"
    && proof.atomicReceiptRef.kind === "app-data-record"
    && proof.atomicReceiptRef.id === recovery.atomic.id
    && proof.atomicPreviousRevision === recovery.atomic.expectedRevision
    && proof.atomicRevision === recovery.atomic.expectedRevision + 1
    && proof.atomicReceiptRef.revision === proof.atomicRevision
    && proof.atomicValueDigest === recovery.atomic.valueDigest
    && proof.publishReceiptRef.kind === "secure-content"
    && sameRef(proof.stageReceiptRef, recovery.securePublish.ref)
    && sameRef(proof.publishReceiptRef, recovery.securePublish.ref)
    && secureBody?.presence === "present"
    && sameRef(secureBody.ref, recovery.securePublish.ref)
    && isDigest(proof.stageReceiptDigest)
    && isDigest(proof.publishReceiptDigest);
}

export function createAtomicM2AppDataRecoveryTrackerV1(input: Readonly<{
  owner: OwnerScope;
  store: RecoveryInspectableAtomicStore;
}>): M2AppDataRecoveryTrackerPortV1 {
  const owner = deepFreeze({ ...input.owner });
  const store = input.store;
  const rawInspector = safeOwnValue(store, ATOMIC_COMMIT_RECOVERY_INSPECTION);
  if (typeof rawInspector !== "function") throw reconciliation();
  const inspectAtomicCommit = rawInspector.bind(store) as MutationRecoveryInspectionPort["inspectAtomicCommit"];
  const storeCodec = codec();
  const queues = new Map<string, Promise<void>>();

  const serialize = async <T>(key: M2AppDataRecoveryKeyV1, action: () => Promise<T>): Promise<T> => {
    const id = recordId(key);
    const previous = queues.get(id) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => { release = resolve; });
    const tail = previous.then(() => current);
    queues.set(id, tail);
    await previous;
    try {
      return await action();
    } finally {
      release();
      if (queues.get(id) === tail) queues.delete(id);
    }
  };

  const loadRaw = async (key: M2AppDataRecoveryKeyV1): Promise<AppDataApplicationResult<M2AppDataRecoveryTrackerLoadV1>> => {
    if (!validKey(key)) return errorApplication(createAppDataApplicationError("APP_DATA_RECORD_INVALID"));
    try {
      const stored = await store.get({ owner, kind: M2_APP_DATA_RECOVERY_KIND, id: recordId(key), codec: storeCodec });
      if (stored === null) return okApplication(Object.freeze({ presence: "absent" as const }));
      if (!isRef(stored.ref, M2_APP_DATA_RECOVERY_KIND)) return errorApplication(reconciliation());
      const record = parseRecord(stored.value);
      if (record === undefined
        || recordId(record.key) !== stored.ref.id
        || !sameOwner(record.recovery.secureStage.owner, owner)
        || record.bindingFingerprint !== bindingFingerprint(owner, record.recovery)) {
        return errorApplication(reconciliation());
      }
      return okApplication(deepFreeze({
        presence: "present" as const,
        snapshot: { schemaVersion: 1 as const, ref: stored.ref, record },
      }));
    } catch {
      return errorApplication(reconciliation());
    }
  };

  const adoptAfterFailure = async (
    key: M2AppDataRecoveryKeyV1,
    prepared: ReturnType<typeof prepareCommit>,
    target: M2AppDataRecoveryTrackerRecordV1,
  ): Promise<AppDataApplicationResult<Present>> => {
    try {
      const inspection = await inspectAtomicCommit.call(store, prepared.recovery);
      if (inspection.kind !== "committed" || !validCommitReceipt(inspection.receipt, prepared.recovery)) {
        return errorApplication(reconciliation());
      }
      const loaded = await loadRaw(key);
      if (loaded.status === "error" || loaded.value.presence !== "present") return errorApplication(reconciliation());
      const actual = loaded.value.snapshot.record;
      if (actual.bindingFingerprint !== target.bindingFingerprint
        || STATE_RANK[actual.state] < STATE_RANK[target.state]
        || (target.state === "published"
          && (actual.state !== "published"
            || actual.terminalProofFingerprint !== target.terminalProofFingerprint))) {
        return errorApplication(reconciliation());
      }
      return okApplication(loaded.value);
    } catch {
      return errorApplication(reconciliation());
    }
  };

  const commitRecord = async (
    key: M2AppDataRecoveryKeyV1,
    current: M2AppDataRecoveryTrackerLoadV1,
    target: M2AppDataRecoveryTrackerRecordV1,
  ): Promise<AppDataApplicationResult<Present>> => {
    const id = recordId(key);
    const expectedRevision = current.presence === "absent" ? 0 : current.snapshot.ref.revision;
    const prepared = prepareCommit(
      owner,
      storeCodec,
      id,
      expectedRevision,
      target,
      transitionIdempotencyKey(id, expectedRevision, target.state, target.recoveryFingerprint),
    );
    try {
      const receipt = await store.commit(prepared.commit);
      if (!validCommitReceipt(receipt, prepared.recovery)) return errorApplication(reconciliation());
      return okApplication(deepFreeze({
        presence: "present" as const,
        snapshot: {
          schemaVersion: 1 as const,
          ref: receipt.ref as ExactRef<"app-data-secure-commit-recovery">,
          record: target,
        },
      }));
    } catch (error) {
      if (codeOf(error) === "IDEMPOTENCY_CONFLICT") {
        return errorApplication(createAppDataApplicationError("IDEMPOTENCY_CONFLICT"));
      }
      if (codeOf(error) === "REVISION_CONFLICT") {
        const loaded = await loadRaw(key);
        if (loaded.status === "ok" && loaded.value.presence === "present") {
          const actual = loaded.value.snapshot.record;
          if (actual.bindingFingerprint === target.bindingFingerprint
            && STATE_RANK[actual.state] >= STATE_RANK[target.state]
            && (target.state !== "published"
              || (actual.state === "published"
                && actual.terminalProofFingerprint === target.terminalProofFingerprint))) {
            return okApplication(loaded.value);
          }
          if (actual.bindingFingerprint !== target.bindingFingerprint) {
            return errorApplication(createAppDataApplicationError("IDEMPOTENCY_CONFLICT"));
          }
        }
        return errorApplication(reconciliation());
      }
      return adoptAfterFailure(key, prepared, target);
    }
  };

  const observe: M2AppDataRecoveryTrackerPortV1["observe"] = async (event) => {
    const recovery = event.recovery;
    const key = keyOf(recovery);
    await serialize(key, async () => {
      const loaded = await loadRaw(key);
      if (loaded.status === "error") throw loaded.error;
      const targetState: M2AppDataRecoveryTrackerStateV1 = event.boundary === "before_stage"
        ? "stage_call"
        : event.boundary === "after_stage_before_header"
          ? "header_call"
          : event.boundary === "after_header_before_publish"
            ? "publish_call"
            : "published";
      const binding = bindingFingerprint(owner, recovery);
      if (loaded.value.presence === "present") {
        const actual = loaded.value.snapshot.record;
        if (actual.bindingFingerprint !== binding) {
          throw createAppDataApplicationError("IDEMPOTENCY_CONFLICT");
        }
        if (STATE_RANK[actual.state] > STATE_RANK[targetState]) return;
        if (actual.state === targetState && targetState !== "published") {
          const candidate = recoveryFingerprint(key, targetState, binding, recovery);
          if (actual.recoveryFingerprint === candidate) return;
          throw reconciliation();
        }
        if (actual.state === "published" && targetState === "published") {
          if (event.boundary !== "after_publish" || recovery.phase !== "header_or_publish") throw reconciliation();
          const priorRef = deepFreeze({
            ...loaded.value.snapshot.ref,
            revision: loaded.value.snapshot.ref.revision - 1,
          });
          if (!isRef(priorRef, M2_APP_DATA_RECOVERY_KIND)) throw reconciliation();
          const priorFingerprint = recoveryFingerprint(key, "publish_call", binding, recovery);
          const priorRecord = deepFreeze({
            schemaVersion: 1 as const,
            key,
            state: "publish_call" as const,
            bindingFingerprint: binding,
            recovery,
            recoveryFingerprint: priorFingerprint,
          });
          const prior: Present = deepFreeze({
            presence: "present" as const,
            snapshot: { schemaVersion: 1 as const, ref: priorRef, record: priorRecord },
          });
          const proof = proofFromEvent(owner, prior, event);
          if (computeM2AppDataTerminalProofFingerprintV1(proof) === actual.terminalProofFingerprint) return;
          throw reconciliation();
        }
        if (STATE_RANK[targetState] !== STATE_RANK[actual.state] + 1) throw reconciliation();
        if (actual.recovery.operation !== recovery.operation
          || actual.recovery.definitionFingerprint !== recovery.definitionFingerprint
          || actual.recovery.secureStage.inputFingerprint !== recovery.secureStage.inputFingerprint) {
          throw reconciliation();
        }
      } else if (targetState !== "stage_call") {
        throw reconciliation();
      }

      let terminalProofFingerprint: AppDataDigest | undefined;
      if (event.boundary === "after_publish") {
        if (loaded.value.presence !== "present") throw reconciliation();
        const proof = proofFromEvent(owner, loaded.value, event);
        if (!proofMatchesRecord(proof, owner, loaded.value.snapshot)) throw reconciliation();
        terminalProofFingerprint = computeM2AppDataTerminalProofFingerprintV1(proof);
      }
      if (targetState === "stage_call" && recovery.phase !== "stage") throw reconciliation();
      if (targetState !== "stage_call" && recovery.phase !== "header_or_publish") throw reconciliation();
      const fingerprint = recoveryFingerprint(key, targetState, binding, recovery, terminalProofFingerprint);
      const target = deepFreeze(terminalProofFingerprint === undefined
        ? { schemaVersion: 1 as const, key, state: targetState, bindingFingerprint: binding, recovery, recoveryFingerprint: fingerprint }
        : { schemaVersion: 1 as const, key, state: "published" as const, bindingFingerprint: binding, recovery, terminalProofFingerprint, recoveryFingerprint: fingerprint }) as M2AppDataRecoveryTrackerRecordV1;
      const committed = await commitRecord(key, loaded.value, target);
      if (committed.status === "error") throw committed.error;
    });
  };

  const terminalize: M2AppDataRecoveryTrackerPortV1["terminalize"] = async (raw) => {
    if (!exactObject(raw, ["schemaVersion", "key", "expectedRef", "ownerProof"])
      || raw.schemaVersion !== 1
      || !validKey(raw.key)
      || !isRef(raw.expectedRef, M2_APP_DATA_RECOVERY_KIND)) {
      return errorApplication(createAppDataApplicationError("APP_DATA_RECORD_INVALID"));
    }
    return serialize(raw.key, async () => {
      const loaded = await loadRaw(raw.key);
      if (loaded.status === "error") return loaded;
      if (loaded.value.presence !== "present") return errorApplication(reconciliation());
      const snapshot = loaded.value.snapshot;
      if (snapshot.record.state === "published") {
        const supplied = computeM2AppDataTerminalProofFingerprintV1(raw.ownerProof);
        if (snapshot.record.terminalProofFingerprint !== supplied) return errorApplication(reconciliation());
        return okApplication(deepFreeze({
          schemaVersion: 1 as const,
          state: "published" as const,
          ref: snapshot.ref,
          terminalProofFingerprint: supplied,
        }));
      }
      if (!sameRef(snapshot.ref, raw.expectedRef)
        || !proofMatchesRecord(raw.ownerProof, owner, snapshot)) return errorApplication(reconciliation());
      const proofFingerprint = computeM2AppDataTerminalProofFingerprintV1(raw.ownerProof);
      if (snapshot.record.state !== "publish_call") return errorApplication(reconciliation());
      const recovery = snapshot.record.recovery;
      const fingerprint = recoveryFingerprint(
        snapshot.record.key,
        "published",
        snapshot.record.bindingFingerprint,
        recovery,
        proofFingerprint,
      );
      const target = deepFreeze({
        schemaVersion: 1 as const,
        key: snapshot.record.key,
        state: "published" as const,
        bindingFingerprint: snapshot.record.bindingFingerprint,
        recovery,
        terminalProofFingerprint: proofFingerprint,
        recoveryFingerprint: fingerprint,
      });
      const committed = await commitRecord(raw.key, loaded.value, target);
      if (committed.status === "error") return committed;
      return okApplication(deepFreeze({
        schemaVersion: 1 as const,
        state: "published" as const,
        ref: committed.value.snapshot.ref,
        terminalProofFingerprint: proofFingerprint,
      }));
    });
  };

  const prune: M2AppDataRecoveryTrackerPortV1["prune"] = async (raw) => {
    if (!exactObject(raw, ["schemaVersion", "key", "expectedRef", "idempotencyKey"])
      || raw.schemaVersion !== 1
      || !validKey(raw.key)
      || !isRef(raw.expectedRef, M2_APP_DATA_RECOVERY_KIND)
      || !isIdentifier(raw.idempotencyKey)) {
      return errorApplication(createAppDataApplicationError("APP_DATA_RECORD_INVALID"));
    }
    return serialize(raw.key, async () => {
      const loaded = await loadRaw(raw.key);
      if (loaded.status === "error") return loaded;
      const expectedRecordId = recordId(raw.key);
      if (loaded.value.presence === "absent" && raw.expectedRef.id !== expectedRecordId) {
        return errorApplication(reconciliation());
      }
      const prepared = prepareCommit(
        owner,
        storeCodec,
        expectedRecordId,
        raw.expectedRef.revision,
        null,
        raw.idempotencyKey,
      );
      const success = (receipt: StoreCommitReceipt): AppDataApplicationResult<M2AppDataRecoveryPruneReceiptV1> => {
        if (!validCommitReceipt(receipt, prepared.recovery)) return errorApplication(reconciliation());
        return okApplication(deepFreeze({
          schemaVersion: 1 as const,
          ref: receipt.ref as ExactRef<"app-data-secure-commit-recovery">,
          pruned: true as const,
          inputFingerprint: prepared.recovery.inputFingerprint,
        }));
      };
      if (loaded.value.presence === "absent") {
        try {
          const inspected = await inspectAtomicCommit.call(store, prepared.recovery);
          return inspected.kind === "committed" ? success(inspected.receipt) : errorApplication(reconciliation());
        } catch {
          return errorApplication(reconciliation());
        }
      }
      const snapshot = loaded.value.snapshot;
      if (!sameRef(snapshot.ref, raw.expectedRef)) {
        return errorApplication(createAppDataApplicationError("APP_DATA_REVISION_CONFLICT", {
          currentRevision: snapshot.ref.revision,
        }));
      }
      if (snapshot.record.state !== "published"
        || computeRecordFingerprint(snapshot.record) !== snapshot.record.recoveryFingerprint) {
        return errorApplication(reconciliation());
      }
      try {
        return success(await store.commit(prepared.commit));
      } catch (error) {
        if (codeOf(error) === "IDEMPOTENCY_CONFLICT") {
          return errorApplication(createAppDataApplicationError("IDEMPOTENCY_CONFLICT"));
        }
        if (codeOf(error) === "REVISION_CONFLICT") {
          const currentRevision = safeOwnValue(error, "currentRevision");
          return errorApplication(createAppDataApplicationError("APP_DATA_REVISION_CONFLICT",
            typeof currentRevision === "number" ? { currentRevision } : undefined));
        }
        try {
          const inspected = await inspectAtomicCommit.call(store, prepared.recovery);
          return inspected.kind === "committed" ? success(inspected.receipt) : errorApplication(reconciliation());
        } catch {
          return errorApplication(reconciliation());
        }
      }
    });
  };

  return Object.freeze({ observe, load: loadRaw, terminalize, prune });
}
