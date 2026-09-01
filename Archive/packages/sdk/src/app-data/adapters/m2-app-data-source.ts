import type { ExecutableAttachmentRegistry } from "../../admin/core/index.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { computeAtomicCommitFingerprint } from "../../kernel/atomic-commit-fingerprint.js";
import { sha256Digest } from "../../kernel/sha256.js";
import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import {
  ATOMIC_COMMIT_RECOVERY_INSPECTION,
  type AtomicCommitRecoveryInput,
  type AtomicCommitRecoveryInspection,
  type RecoveryInspectableAtomicStore,
  type StablePage,
} from "../../kernel/store.js";
import type { ClockPort } from "../../kernel/clock.js";
import type { SecureContentHostPort } from "../../host/contract.js";
import type {
  MutationRecoveryInspectionPort,
  SecureContentPublishRecoveryInspectionV1,
  SecureContentStageRecoveryInspectionV1,
} from "../../host/recovery-inspection.js";
import type { AppDataCollectionCallbackV1 } from "./admin-registration.js";
import {
  createAppDataCollectionRegistryService,
  type AppDataCollectionRegisterInputV1,
} from "./collection-registry-service.js";
import {
  createAppDataRecordService,
  type AppDataRecordCommitLifecycleObserverV1,
  type AppDataCompatibilityFencePortV1,
  type AppDataRecordCreateInputV1,
  type AppDataRecordDeleteInputV1,
  type AppDataRecordListInputV1,
  type AppDataRecordMutationReceiptV1,
  type AppDataRecordUpdateInputV1,
  type M2AppDataInlineRecoveryV1,
} from "./app-data-service.js";
import {
  createAppDataSecureRecordCommitService,
  type AppDataSecureCommitRecoveryInputV1,
  type AppDataSecureCreateInputV1,
  type AppDataSecureReplaceInputV1,
} from "./secure-record-commit-service.js";
import {
  createAtomicM2AppDataRecoveryTrackerV1,
} from "./atomic-m2-app-data-recovery-tracker.js";
import type {
  M2AppDataOwnerCommittedProofV1,
  M2AppDataRecoveryKeyV1,
  M2AppDataRecoveryPruneInputV1,
  M2AppDataRecoveryPruneReceiptV1,
  M2AppDataRecoveryTerminalizeReceiptV1,
  M2AppDataRecoveryTrackerSnapshotV1,
} from "./m2-app-data-recovery-tracker-port.js";
import type { AppDataCollectionApplicationSnapshotV1 } from "../core/application/collection-query.js";
import {
  createAppDataApplicationError,
  errorApplication,
  okApplication,
  type AppDataApplicationError,
  type AppDataApplicationErrorCode,
  type AppDataApplicationResult,
} from "../core/application/errors.js";
import { deepFreeze, type AppDataDigest } from "../core/domain/errors.js";
import {
  validateAppDataRecordEnvelopeV1,
  type AppDataRecordEnvelopeV1,
} from "../core/domain/record.js";
import {
  APP_DATA_RECORD_CODEC_VERSION,
  APP_DATA_RECORD_ENVELOPE_CODEC_ID,
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../core/ports/record-store-codec.js";

export type M2AppDataCreateInputV1 =
  | Readonly<{ schemaVersion: 1; mode: "metadata"; command: AppDataRecordCreateInputV1 }>
  | Readonly<{ schemaVersion: 1; mode: "secure"; command: AppDataSecureCreateInputV1 }>;

export type M2AppDataReplaceInputV1 =
  | Readonly<{ schemaVersion: 1; mode: "metadata"; command: AppDataRecordUpdateInputV1 }>
  | Readonly<{ schemaVersion: 1; mode: "secure"; command: AppDataSecureReplaceInputV1 }>;

export type M2AppDataDeleteInputV1 = Readonly<{
  schemaVersion: 1;
  command: AppDataRecordDeleteInputV1;
}>;

export type M2AppDataQueryInputV1 = Readonly<{
  schemaVersion: 1;
  command: AppDataRecordListInputV1;
}>;

export type M2AppDataSecureAvailabilityV1 =
  | Readonly<{ schemaVersion: 1; state: "ready" }>
  | Readonly<{
      schemaVersion: 1;
      state: "known_not_dispatched";
      code:
        | "RUNTIME_NOT_READY"
        | "HOST_COMMAND_MISSING"
        | "HOST_CAPABILITY_MISSING"
        | "SECURE_CONTENT_UNAVAILABLE"
        | "CLOCK_UNSAFE";
    }>;

export type M2AppDataSecureRecoveryInspectionPortV1 = Readonly<
  Pick<MutationRecoveryInspectionPort, "inspectSecureStage" | "inspectSecurePublish">
>;

export interface M2AppDataSourceDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: RecoveryInspectableAtomicStore;
  readonly clock: ClockPort;
  readonly attachments: ExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>;
  readonly secureContent: SecureContentHostPort;
  readonly secureRecoveryInspection: M2AppDataSecureRecoveryInspectionPortV1;
  readonly secureAvailability: M2AppDataSecureAvailabilityV1;
  readonly fence?: AppDataCompatibilityFencePortV1;
}

export type M2AppDataRecoveryInputV1 = M2AppDataInlineRecoveryV1 | AppDataSecureCommitRecoveryInputV1;

export type M2AppDataRecoveryRequestV1 =
  | Readonly<{ schemaVersion: 1; source: "inline"; recovery: M2AppDataInlineRecoveryV1 }>
  | Readonly<{ schemaVersion: 1; source: "tracker"; key: M2AppDataRecoveryKeyV1 }>;

export type M2AppDataMutationResultV1 =
  | Readonly<{ status: "ok"; value: AppDataRecordMutationReceiptV1 }>
  | Readonly<{
      status: "error";
      error: AppDataApplicationError & {
        readonly code: Exclude<AppDataApplicationErrorCode, "APP_DATA_RECONCILIATION_REQUIRED">;
      };
      recovery: Readonly<{ presence: "absent" }>;
    }>
  | Readonly<{
      status: "error";
      error: AppDataApplicationError & { readonly code: "APP_DATA_RECONCILIATION_REQUIRED" };
      recovery: Readonly<{ presence: "present"; request: M2AppDataRecoveryRequestV1 }>;
    }>;

type TrackerLocator = Readonly<
  | { presence: "absent" }
  | { presence: "present"; ref: ExactRef<"app-data-secure-commit-recovery"> }
>;

export type M2AppDataRecoveryInspectionV1 =
  | Readonly<{ schemaVersion: 1; state: "not_committed"; tracker: TrackerLocator }>
  | Readonly<{
      schemaVersion: 1;
      state: "committed";
      receipt: AppDataRecordMutationReceiptV1;
      tracker: TrackerLocator;
    }>
  | Readonly<{
      schemaVersion: 1;
      state: "reconciliation_required";
      error: AppDataApplicationError & { readonly code: "APP_DATA_RECONCILIATION_REQUIRED" };
      tracker: TrackerLocator;
    }>;

export type M2AppDataRecoveryTerminalizeInputV1 = Readonly<{
  schemaVersion: 1;
  key: M2AppDataRecoveryKeyV1;
}>;

export interface M2AppDataSourceV1 {
  attachCollection(input: AppDataCollectionRegisterInputV1): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>>;
  create(input: M2AppDataCreateInputV1): Promise<M2AppDataMutationResultV1>;
  get(ref: ExactRef<"app-data-record">): Promise<AppDataApplicationResult<AppDataRecordEnvelopeV1>>;
  replace(input: M2AppDataReplaceInputV1): Promise<M2AppDataMutationResultV1>;
  delete(input: M2AppDataDeleteInputV1): Promise<M2AppDataMutationResultV1>;
  query(input: M2AppDataQueryInputV1): Promise<AppDataApplicationResult<StablePage<AppDataRecordEnvelopeV1>>>;
  inspectRecovery(input: M2AppDataRecoveryRequestV1): Promise<AppDataApplicationResult<M2AppDataRecoveryInspectionV1>>;
  terminalizeRecovery(input: M2AppDataRecoveryTerminalizeInputV1): Promise<AppDataApplicationResult<M2AppDataRecoveryTerminalizeReceiptV1>>;
  pruneRecovery(input: M2AppDataRecoveryPruneInputV1): Promise<AppDataApplicationResult<M2AppDataRecoveryPruneReceiptV1>>;
}

const FACTORY_REQUIRED = [
  "owner",
  "runtimeInstanceId",
  "store",
  "clock",
  "attachments",
  "secureContent",
  "secureRecoveryInspection",
  "secureAvailability",
] as const;
const FACTORY_OPTIONAL = ["fence"] as const;
const INSPECTION_METHODS = ["inspectSecureStage", "inspectSecurePublish"] as const;
const AVAILABILITY_CODES = new Set([
  "RUNTIME_NOT_READY",
  "HOST_COMMAND_MISSING",
  "HOST_CAPABILITY_MISSING",
  "SECURE_CONTENT_UNAVAILABLE",
  "CLOCK_UNSAFE",
]);
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const SECURE_CREATE_COMMAND_KEYS = [
  "collectionRef",
  "recordId",
  "metadata",
  "secureBody",
  "idempotencyKey",
] as const;
const SECURE_REPLACE_COMMAND_KEYS = [
  "recordRef",
  "expectedRevision",
  "metadata",
  "secureBody",
  "idempotencyKey",
] as const;

function invalidFactory(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
}

function invalidFactoryAt(_gate: string): never {
  return invalidFactory();
}

function ownData(value: object, key: PropertyKey): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (descriptor === undefined || !("value" in descriptor) || descriptor.enumerable !== true) invalidFactory();
  return descriptor.value;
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

function safeErrorCode(error: unknown): string | undefined {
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

function hasMethods(value: unknown, keys: readonly PropertyKey[]): value is object {
  if (typeof value !== "object" || value === null) return false;
  try {
    return keys.every((key) => typeof Reflect.get(value, key) === "function");
  } catch {
    return false;
  }
}

function exactData(value: unknown, required: readonly string[], optional: readonly string[] = []): value is Record<string, unknown> {
  if (!isPlain(value)) return false;
  try {
    const own = Reflect.ownKeys(value);
    if (own.some((key) => typeof key !== "string" || (!required.includes(key) && !optional.includes(key)))) return false;
    if (required.some((key) => !own.includes(key))) return false;
    return own.every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor !== undefined && "value" in descriptor && descriptor.enumerable === true;
    });
  } catch {
    return false;
  }
}

function isOwner(value: unknown): value is OwnerScope {
  return exactData(value, ["appId", "ownerSubjectId"])
    && typeof value.appId === "string"
    && typeof value.ownerSubjectId === "string";
}

function isRef<K extends string>(value: unknown, kind: K): value is ExactRef<K> {
  return exactData(value, ["kind", "id", "revision"])
    && value.kind === kind
    && typeof value.id === "string"
    && IDENTIFIER.test(value.id)
    && typeof value.revision === "number"
    && Number.isInteger(value.revision)
    && value.revision >= 1;
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function isDigest(value: unknown): value is AppDataDigest {
  return typeof value === "string" && DIGEST.test(value);
}

function isKey(value: unknown): value is M2AppDataRecoveryKeyV1 {
  return exactData(value, ["schemaVersion", "operation", "idempotencyKey"])
    && value.schemaVersion === 1
    && (value.operation === "secure_create" || value.operation === "secure_replace")
    && typeof value.idempotencyKey === "string"
    && IDENTIFIER.test(value.idempotencyKey);
}

function validateAvailability(value: unknown): value is M2AppDataSecureAvailabilityV1 {
  if (!isPlain(value)) return false;
  const candidate = value as Record<string, unknown>;
  if (exactData(value, ["schemaVersion", "state"])) {
    return candidate.schemaVersion === 1 && candidate.state === "ready";
  }
  return Reflect.ownKeys(candidate).length === 3
    && exactData(candidate, ["schemaVersion", "state", "code"])
    && candidate.schemaVersion === 1
    && candidate.state === "known_not_dispatched"
    && typeof candidate.code === "string"
    && AVAILABILITY_CODES.has(candidate.code);
}

function captureAtomicRecoveryInspector(
  store: RecoveryInspectableAtomicStore,
): MutationRecoveryInspectionPort["inspectAtomicCommit"] {
  const inspector = safeOwnValue(store, ATOMIC_COMMIT_RECOVERY_INSPECTION);
  if (typeof inspector !== "function") return invalidFactory();
  return inspector.bind(store) as MutationRecoveryInspectionPort["inspectAtomicCommit"];
}

function validateAndCaptureFactory(input: unknown): Readonly<{
  owner: OwnerScope;
  runtimeInstanceId: string;
  store: RecoveryInspectableAtomicStore;
  clock: ClockPort;
  attachments: ExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>;
  secureContent: SecureContentHostPort;
  inspectAtomicCommit: MutationRecoveryInspectionPort["inspectAtomicCommit"];
  secureRecoveryInspection: M2AppDataSecureRecoveryInspectionPortV1;
  secureAvailability: M2AppDataSecureAvailabilityV1;
  fence?: AppDataCompatibilityFencePortV1;
}> {
  try {
    if (!exactData(input, FACTORY_REQUIRED, FACTORY_OPTIONAL)) invalidFactoryAt("root");
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) values.set(key as string, ownData(input, key));
    const owner = values.get("owner");
    const runtimeInstanceId = values.get("runtimeInstanceId");
    const store = values.get("store");
    const clock = values.get("clock");
    const attachments = values.get("attachments");
    const secureContent = values.get("secureContent");
    const projection = values.get("secureRecoveryInspection");
    const availability = values.get("secureAvailability");
    const fence = values.get("fence");
    if (!isOwner(owner)
      || typeof runtimeInstanceId !== "string"
      || !hasMethods(store, ["get", "list", "commit", ATOMIC_COMMIT_RECOVERY_INSPECTION])
      || !hasMethods(clock, ["now"])
      || !hasMethods(attachments, ["attach", "resolveUseLease", "detach"])
      || !hasMethods(secureContent, [
        "provisionKeyScope",
        "write",
        "authorizeUse",
        "destroy",
        "beginStage",
        "inspectStage",
        "publish",
        "listUnpublished",
      ])
      || !validateAvailability(availability)
      || (values.has("fence") && !hasMethods(fence, ["assertWritable"]))) {
      invalidFactoryAt("dependencies");
    }
    if (!isPlain(projection) || !Object.isFrozen(projection)) invalidFactoryAt("projection-root");
    const names = Object.getOwnPropertyNames(projection);
    if (names.length !== 2
      || Object.getOwnPropertySymbols(projection).length !== 0
      || INSPECTION_METHODS.some((name) => !names.includes(name))) invalidFactoryAt("projection-keys");
    const methods = new Map<string, (...args: never[]) => unknown>();
    for (const name of INSPECTION_METHODS) {
      const descriptor = Object.getOwnPropertyDescriptor(projection, name);
      if (descriptor === undefined
        || !("value" in descriptor)
        || typeof descriptor.value !== "function"
        || descriptor.enumerable !== true
        || descriptor.writable !== false
        || descriptor.configurable !== false) invalidFactoryAt(`projection-${name}`);
      methods.set(name, descriptor.value.bind(projection));
    }
    const captured = Object.freeze({
      inspectSecureStage: methods.get("inspectSecureStage") as MutationRecoveryInspectionPort["inspectSecureStage"],
      inspectSecurePublish: methods.get("inspectSecurePublish") as MutationRecoveryInspectionPort["inspectSecurePublish"],
    });
    const base = {
      owner: deepFreeze({ ...owner }),
      runtimeInstanceId,
      store: store as unknown as RecoveryInspectableAtomicStore,
      clock: clock as unknown as ClockPort,
      attachments: attachments as unknown as ExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>,
      secureContent: secureContent as unknown as SecureContentHostPort,
      inspectAtomicCommit: captureAtomicRecoveryInspector(store as RecoveryInspectableAtomicStore),
      secureRecoveryInspection: captured,
      secureAvailability: deepFreeze({ ...availability }) as M2AppDataSecureAvailabilityV1,
    };
    return values.has("fence")
      ? Object.freeze({ ...base, fence: fence as AppDataCompatibilityFencePortV1 })
      : Object.freeze(base);
  } catch (error) {
    if (safeErrorCode(error) === "RUNTIME_OPTIONS_INVALID") throw error;
    return invalidFactory();
  }
}

function invalidResult<T>(): AppDataApplicationResult<T> {
  return errorApplication(createAppDataApplicationError("APP_DATA_RECORD_INVALID"));
}

function ordinaryMutation(error: AppDataApplicationError): M2AppDataMutationResultV1 {
  return deepFreeze({
    status: "error" as const,
    error: error as AppDataApplicationError & { code: Exclude<AppDataApplicationErrorCode, "APP_DATA_RECONCILIATION_REQUIRED"> },
    recovery: { presence: "absent" as const },
  });
}

function okMutation(value: AppDataRecordMutationReceiptV1): M2AppDataMutationResultV1 {
  return deepFreeze({ status: "ok" as const, value });
}

function reconciliationMutation(request: M2AppDataRecoveryRequestV1): M2AppDataMutationResultV1 {
  return deepFreeze({
    status: "error" as const,
    error: createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED") as AppDataApplicationError & {
      code: "APP_DATA_RECONCILIATION_REQUIRED";
    },
    recovery: { presence: "present" as const, request },
  });
}

function trackerRequest(key: M2AppDataRecoveryKeyV1): M2AppDataRecoveryRequestV1 {
  return deepFreeze({ schemaVersion: 1 as const, source: "tracker" as const, key });
}

function inlineRequest(recovery: M2AppDataInlineRecoveryV1): M2AppDataRecoveryRequestV1 {
  return deepFreeze({ schemaVersion: 1 as const, source: "inline" as const, recovery });
}

function trackerLocator(snapshot?: M2AppDataRecoveryTrackerSnapshotV1): TrackerLocator {
  return snapshot === undefined
    ? Object.freeze({ presence: "absent" as const })
    : deepFreeze({ presence: "present" as const, ref: snapshot.ref });
}

function reconciliationInspection(snapshot?: M2AppDataRecoveryTrackerSnapshotV1): M2AppDataRecoveryInspectionV1 {
  return deepFreeze({
    schemaVersion: 1 as const,
    state: "reconciliation_required" as const,
    error: createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED") as AppDataApplicationError & {
      code: "APP_DATA_RECONCILIATION_REQUIRED";
    },
    tracker: trackerLocator(snapshot),
  });
}

function validAtomicReceipt(
  inspection: Extract<AtomicCommitRecoveryInspection, { kind: "committed" }>,
  input: AtomicCommitRecoveryInput,
  expectedEnvelope: AppDataRecordEnvelopeV1,
): boolean {
  const receipt = inspection.receipt;
  return receipt.ref.kind === "app-data-record"
    && receipt.ref.id === expectedEnvelope.ref.id
    && receipt.ref.revision === expectedEnvelope.ref.revision
    && receipt.previousRevision === input.expectedRevision
    && receipt.revision === input.expectedRevision + 1
    && receipt.inputFingerprint === input.inputFingerprint
    && receipt.valueDigest === input.valueDigest;
}

function parseInlineRecovery(
  value: unknown,
  owner: OwnerScope,
): M2AppDataInlineRecoveryV1 | undefined {
  if (!exactData(value, [
    "schemaVersion",
    "operation",
    "definitionFingerprint",
    "expectedEnvelope",
    "commandFingerprint",
    "atomic",
  ])
    || value.schemaVersion !== 1
    || (value.operation !== "metadata_create"
      && value.operation !== "metadata_replace"
      && value.operation !== "delete")
    || !isDigest(value.definitionFingerprint)
    || !isDigest(value.commandFingerprint)) return undefined;
  const validatedEnvelope = validateAppDataRecordEnvelopeV1(value.expectedEnvelope);
  if (validatedEnvelope.status !== "ok") return undefined;
  const envelope = validatedEnvelope.value;
  const atomic = value.atomic;
  if (!exactData(atomic, [
    "owner",
    "kind",
    "id",
    "expectedRevision",
    "codecId",
    "codecVersion",
    "valueDigest",
    "idempotencyKey",
    "inputFingerprint",
  ])
    || !isOwner(atomic.owner)
    || !sameOwner(atomic.owner, owner)
    || atomic.kind !== APP_DATA_RECORD_KIND
    || atomic.id !== envelope.ref.id
    || typeof atomic.expectedRevision !== "number"
    || !Number.isInteger(atomic.expectedRevision)
    || atomic.expectedRevision < 0
    || atomic.expectedRevision + 1 !== envelope.ref.revision
    || atomic.codecId !== APP_DATA_RECORD_ENVELOPE_CODEC_ID
    || atomic.codecVersion !== APP_DATA_RECORD_CODEC_VERSION
    || !isDigest(atomic.valueDigest)
    || typeof atomic.idempotencyKey !== "string"
    || !IDENTIFIER.test(atomic.idempotencyKey)
    || !isDigest(atomic.inputFingerprint)
    || !sameOwner(envelope.owner, owner)
    || envelope.definitionFingerprint !== value.definitionFingerprint
    || (value.operation === "metadata_create" && atomic.expectedRevision !== 0)
    || (value.operation === "delete" && envelope.state !== "tombstone")
    || (value.operation !== "delete"
      && (envelope.state !== "live" || envelope.secureBody.presence !== "absent"))) return undefined;
  try {
    const codec = createAppDataRecordEnvelopeCodecV1();
    if (sha256Digest(codec.encode(envelope)) !== atomic.valueDigest
      || computeAtomicCommitFingerprint(atomic as AtomicCommitRecoveryInput) !== atomic.inputFingerprint) {
      return undefined;
    }
  } catch {
    return undefined;
  }
  return deepFreeze({
    schemaVersion: 1 as const,
    operation: value.operation,
    definitionFingerprint: value.definitionFingerprint,
    expectedEnvelope: envelope,
    commandFingerprint: value.commandFingerprint,
    atomic: {
      owner: { ...atomic.owner },
      kind: atomic.kind,
      id: atomic.id,
      expectedRevision: atomic.expectedRevision,
      codecId: atomic.codecId,
      codecVersion: atomic.codecVersion,
      valueDigest: atomic.valueDigest,
      idempotencyKey: atomic.idempotencyKey,
      inputFingerprint: atomic.inputFingerprint,
    },
  });
}

function validHeaderRelations(
  recovery: Extract<AppDataSecureCommitRecoveryInputV1, { phase: "header_or_publish" }>,
  owner: OwnerScope,
  definitionFingerprint: AppDataDigest,
  stage: SecureContentStageRecoveryInspectionV1,
  atomic: AtomicCommitRecoveryInspection,
  publish: SecureContentPublishRecoveryInspectionV1,
): stage is Extract<SecureContentStageRecoveryInspectionV1, { kind: "committed" }> {
  if (stage.kind !== "committed" || atomic.kind !== "committed" || publish.kind !== "committed") return false;
  const envelope = recovery.expectedEnvelope;
  if (envelope.state !== "live" || envelope.secureBody.presence !== "present") return false;
  return recovery.definitionFingerprint === definitionFingerprint
    && recovery.definitionFingerprint === envelope.definitionFingerprint
    && sameOwner(recovery.secureStage.owner, owner)
    && sameOwner(recovery.securePublish.owner, owner)
    && sameOwner(recovery.atomic.owner, owner)
    && recovery.secureStage.idempotencyKey === recovery.atomic.idempotencyKey
    && recovery.secureStage.idempotencyKey === recovery.securePublish.idempotencyKey
    && recovery.atomic.kind === "app-data-record"
    && recovery.atomic.id === envelope.ref.id
    && recovery.atomic.expectedRevision + 1 === envelope.ref.revision
    && recovery.securePublish.expectedRevision === recovery.securePublish.ref.revision
    && sameRef(stage.receipt.ref, recovery.securePublish.ref)
    && sameRef(publish.receipt.ref, recovery.securePublish.ref)
    && sameRef(envelope.secureBody.ref, recovery.securePublish.ref)
    && validAtomicReceipt(atomic, recovery.atomic, envelope);
}

function closedRoot(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return exactData(value, keys);
}

function secureRecoveryKey(
  operation: "secure_create" | "secure_replace",
  command: unknown,
): M2AppDataRecoveryKeyV1 | undefined {
  const keys = operation === "secure_create"
    ? SECURE_CREATE_COMMAND_KEYS
    : SECURE_REPLACE_COMMAND_KEYS;
  if (!exactData(command, keys)) return undefined;
  const idempotencyKey = command.idempotencyKey;
  if (typeof idempotencyKey !== "string" || !IDENTIFIER.test(idempotencyKey)) return undefined;
  return deepFreeze({ schemaVersion: 1 as const, operation, idempotencyKey });
}

export function createM2AppDataSourceV1(rawInput: M2AppDataSourceDepsV1): M2AppDataSourceV1 {
  const input = validateAndCaptureFactory(rawInput);
  const registryDeps = {
    owner: input.owner,
    runtimeInstanceId: input.runtimeInstanceId,
    store: input.store,
    clock: input.clock,
    attachments: input.attachments,
    ...(input.fence === undefined ? {} : { fence: input.fence }),
  };
  const collections = createAppDataCollectionRegistryService(registryDeps);
  const records = createAppDataRecordService(registryDeps.fence === undefined
    ? { owner: input.owner, runtimeInstanceId: input.runtimeInstanceId, store: input.store, clock: input.clock, collections }
    : { owner: input.owner, runtimeInstanceId: input.runtimeInstanceId, store: input.store, clock: input.clock, collections, fence: registryDeps.fence });
  const tracker = createAtomicM2AppDataRecoveryTrackerV1({ owner: input.owner, store: input.store });
  const secure = createAppDataSecureRecordCommitService(registryDeps.fence === undefined
    ? {
        owner: input.owner,
        runtimeInstanceId: input.runtimeInstanceId,
        store: input.store,
        clock: input.clock,
        collections,
        secureContent: input.secureContent,
        recoveryObserver: tracker,
      }
    : {
        owner: input.owner,
        runtimeInstanceId: input.runtimeInstanceId,
        store: input.store,
        clock: input.clock,
        collections,
        secureContent: input.secureContent,
        fence: registryDeps.fence,
        recoveryObserver: tracker,
      });

  const attachCollection: M2AppDataSourceV1["attachCollection"] = (command) => collections.register(command);
  const get: M2AppDataSourceV1["get"] = (ref) => records.get(ref);

  const secureMutation = async (
    operation: "secure_create" | "secure_replace",
    command: AppDataSecureCreateInputV1 | AppDataSecureReplaceInputV1,
  ): Promise<M2AppDataMutationResultV1> => {
    if (input.secureAvailability.state === "known_not_dispatched") {
      return ordinaryMutation(createAppDataApplicationError("APP_DATA_SECURE_CONTENT_UNAVAILABLE"));
    }
    const key = secureRecoveryKey(operation, command);
    let result: AppDataApplicationResult<AppDataRecordMutationReceiptV1>;
    try {
      result = operation === "secure_create"
        ? await secure.create(command as AppDataSecureCreateInputV1)
        : await secure.replace(command as AppDataSecureReplaceInputV1);
    } catch (error) {
      const code = safeErrorCode(error);
      if (code === "IDEMPOTENCY_CONFLICT") {
        return ordinaryMutation(createAppDataApplicationError("IDEMPOTENCY_CONFLICT"));
      }
      return key === undefined
        ? ordinaryMutation(createAppDataApplicationError("APP_DATA_RECORD_INVALID"))
        : reconciliationMutation(trackerRequest(key));
    }
    if (result.status === "ok") return okMutation(result.value);
    if (result.error.code === "APP_DATA_REVISION_CONFLICT") {
      return ordinaryMutation(result.error);
    }
    if (result.error.code === "APP_DATA_RECONCILIATION_REQUIRED"
      || result.error.code === "APP_DATA_SECURE_CONTENT_UNAVAILABLE"
      || result.error.code === "IDEMPOTENCY_CONFLICT") {
      return key === undefined
        ? ordinaryMutation(createAppDataApplicationError("APP_DATA_RECORD_INVALID"))
        : reconciliationMutation(trackerRequest(key));
    }
    return ordinaryMutation(result.error);
  };

  const metadataMutation = async (
    invoke: (
      observer: AppDataRecordCommitLifecycleObserverV1,
    ) => Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>>,
  ): Promise<M2AppDataMutationResultV1> => {
    let captured: M2AppDataInlineRecoveryV1 | undefined;
    const observer: AppDataRecordCommitLifecycleObserverV1 = Object.freeze({
      async observe(event: M2AppDataInlineRecoveryV1) {
        captured = event;
      },
    });
    try {
      const result = await invoke(observer);
      if (result.status === "ok") {
        captured = undefined;
        return okMutation(result.value);
      }
      if (result.error.code === "APP_DATA_REVISION_CONFLICT"
        || result.error.code === "IDEMPOTENCY_CONFLICT") {
        captured = undefined;
        return ordinaryMutation(result.error);
      }
      if (result.error.code === "APP_DATA_RECONCILIATION_REQUIRED" && captured !== undefined) {
        const recovery = captured;
        captured = undefined;
        return reconciliationMutation(inlineRequest(recovery));
      }
      captured = undefined;
      return ordinaryMutation(result.error);
    } catch (error) {
      const code = safeErrorCode(error);
      if (code === "REVISION_CONFLICT" || code === "APP_DATA_REVISION_CONFLICT") {
        captured = undefined;
        return ordinaryMutation(createAppDataApplicationError("APP_DATA_REVISION_CONFLICT"));
      }
      if (code === "IDEMPOTENCY_CONFLICT") {
        captured = undefined;
        return ordinaryMutation(createAppDataApplicationError("IDEMPOTENCY_CONFLICT"));
      }
      if (captured !== undefined) {
        const recovery = captured;
        captured = undefined;
        return reconciliationMutation(inlineRequest(recovery));
      }
      return ordinaryMutation(createAppDataApplicationError("APP_DATA_RECORD_INVALID"));
    }
  };

  const create: M2AppDataSourceV1["create"] = async (raw) => {
    if (!closedRoot(raw, ["schemaVersion", "mode", "command"])
      || raw.schemaVersion !== 1
      || (raw.mode !== "metadata" && raw.mode !== "secure")) {
      return ordinaryMutation(createAppDataApplicationError("APP_DATA_RECORD_INVALID"));
    }
    if (raw.mode === "secure") return secureMutation("secure_create", raw.command);
    return metadataMutation((observer) => records.create(raw.command, observer));
  };

  const replace: M2AppDataSourceV1["replace"] = async (raw) => {
    if (!closedRoot(raw, ["schemaVersion", "mode", "command"])
      || raw.schemaVersion !== 1
      || (raw.mode !== "metadata" && raw.mode !== "secure")) {
      return ordinaryMutation(createAppDataApplicationError("APP_DATA_RECORD_INVALID"));
    }
    if (raw.mode === "secure") return secureMutation("secure_replace", raw.command);
    return metadataMutation((observer) => records.update(raw.command, observer));
  };

  const remove: M2AppDataSourceV1["delete"] = async (raw) => {
    if (!closedRoot(raw, ["schemaVersion", "command"]) || raw.schemaVersion !== 1) {
      return ordinaryMutation(createAppDataApplicationError("APP_DATA_RECORD_INVALID"));
    }
    return metadataMutation((observer) => records.delete(raw.command, observer));
  };

  const query: M2AppDataSourceV1["query"] = async (raw) => {
    if (!closedRoot(raw, ["schemaVersion", "command"]) || raw.schemaVersion !== 1) return invalidResult();
    return records.list(raw.command);
  };

  const inspectInline = async (
    recovery: M2AppDataInlineRecoveryV1,
  ): Promise<AppDataApplicationResult<M2AppDataRecoveryInspectionV1>> => {
    try {
      const current = await collections.getLive(recovery.expectedEnvelope.collectionRef);
      if (current.status === "error"
        || current.value.snapshot.definition.definitionFingerprint !== recovery.definitionFingerprint) {
        return okApplication(reconciliationInspection());
      }
      const atomic = await input.inspectAtomicCommit(recovery.atomic);
      if (atomic.kind === "absent") {
        return okApplication(deepFreeze({ schemaVersion: 1 as const, state: "not_committed" as const, tracker: trackerLocator() }));
      }
      if (atomic.kind === "committed" && validAtomicReceipt(atomic, recovery.atomic, recovery.expectedEnvelope)) {
        return okApplication(deepFreeze({
          schemaVersion: 1 as const,
          state: "committed" as const,
          receipt: { envelope: recovery.expectedEnvelope, commandFingerprint: recovery.commandFingerprint },
          tracker: trackerLocator(),
        }));
      }
      return okApplication(reconciliationInspection());
    } catch {
      return okApplication(reconciliationInspection());
    }
  };

  const inspectTracker = async (
    key: M2AppDataRecoveryKeyV1,
  ): Promise<AppDataApplicationResult<M2AppDataRecoveryInspectionV1>> => {
    const loaded = await tracker.load(key);
    if (loaded.status === "error" || loaded.value.presence === "absent") {
      return okApplication(reconciliationInspection());
    }
    const snapshot = loaded.value.snapshot;
    const recovery = snapshot.record.recovery;
    try {
      const stage = await input.secureRecoveryInspection.inspectSecureStage(recovery.secureStage);
      if (recovery.phase === "stage") {
        if (stage.kind === "absent" || (stage.kind === "committed" && stage.state === "unpublished")) {
          return okApplication(deepFreeze({
            schemaVersion: 1 as const,
            state: "not_committed" as const,
            tracker: trackerLocator(snapshot),
          }));
        }
        return okApplication(reconciliationInspection(snapshot));
      }
      const atomic = await input.inspectAtomicCommit(recovery.atomic);
      if (atomic.kind === "absent" && stage.kind === "committed" && stage.state === "unpublished") {
        return okApplication(deepFreeze({
          schemaVersion: 1 as const,
          state: "not_committed" as const,
          tracker: trackerLocator(snapshot),
        }));
      }
      if (atomic.kind !== "committed") return okApplication(reconciliationInspection(snapshot));
      if (snapshot.record.state === "header_call") {
        return okApplication(reconciliationInspection(snapshot));
      }
      const published = await input.secureRecoveryInspection.inspectSecurePublish(recovery.securePublish);
      const current = await collections.getLive(recovery.expectedEnvelope.collectionRef);
      if (current.status === "error"
        || !validHeaderRelations(
          recovery,
          input.owner,
          current.value.snapshot.definition.definitionFingerprint,
          stage,
          atomic,
          published,
        )) return okApplication(reconciliationInspection(snapshot));
      return okApplication(deepFreeze({
        schemaVersion: 1 as const,
        state: "committed" as const,
        receipt: { envelope: recovery.expectedEnvelope, commandFingerprint: recovery.commandFingerprint },
        tracker: trackerLocator(snapshot),
      }));
    } catch {
      return okApplication(reconciliationInspection(snapshot));
    }
  };

  const inspectRecovery: M2AppDataSourceV1["inspectRecovery"] = async (raw) => {
    if (!isPlain(raw) || raw.schemaVersion !== 1) return invalidResult();
    if (closedRoot(raw, ["schemaVersion", "source", "key"]) && raw.source === "tracker" && isKey(raw.key)) {
      return inspectTracker(raw.key);
    }
    if (closedRoot(raw, ["schemaVersion", "source", "recovery"])
      && raw.source === "inline") {
      const recovery = parseInlineRecovery(raw.recovery, input.owner);
      if (recovery !== undefined) return inspectInline(recovery);
    }
    return invalidResult();
  };

  const terminalizeRecovery: M2AppDataSourceV1["terminalizeRecovery"] = async (raw) => {
    if (!closedRoot(raw, ["schemaVersion", "key"]) || raw.schemaVersion !== 1 || !isKey(raw.key)) {
      return invalidResult();
    }
    try {
      const loaded = await tracker.load(raw.key);
      if (loaded.status === "error" || loaded.value.presence === "absent") return errorApplication(createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED"));
      const snapshot = loaded.value.snapshot;
      if (snapshot.record.state === "published") {
        return okApplication(deepFreeze({
          schemaVersion: 1 as const,
          state: "published" as const,
          ref: snapshot.ref,
          terminalProofFingerprint: snapshot.record.terminalProofFingerprint,
        }));
      }
      if (snapshot.record.state !== "publish_call" || snapshot.record.recovery.phase !== "header_or_publish") {
        return errorApplication(createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED"));
      }
      const recovery = snapshot.record.recovery;
      const current = await collections.getLive(recovery.expectedEnvelope.collectionRef);
      if (current.status === "error") return errorApplication(createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED"));
      const stage = await input.secureRecoveryInspection.inspectSecureStage(recovery.secureStage);
      const atomic = await input.inspectAtomicCommit(recovery.atomic);
      const publish = await input.secureRecoveryInspection.inspectSecurePublish(recovery.securePublish);
      if (!validHeaderRelations(
        recovery,
        input.owner,
        current.value.snapshot.definition.definitionFingerprint,
        stage,
        atomic,
        publish,
      ) || stage.kind !== "committed" || atomic.kind !== "committed" || publish.kind !== "committed" || stage.state !== "active") {
        return errorApplication(createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED"));
      }
      const proof: M2AppDataOwnerCommittedProofV1 = deepFreeze({
        schemaVersion: 1 as const,
        key: snapshot.record.key,
        owner: input.owner,
        trackerRef: snapshot.ref,
        bindingFingerprint: snapshot.record.bindingFingerprint,
        recoveryFingerprint: snapshot.record.recoveryFingerprint,
        definitionFingerprint: recovery.definitionFingerprint,
        expectedEnvelopeRef: recovery.expectedEnvelope.ref,
        commandFingerprint: recovery.commandFingerprint,
        stageInputFingerprint: recovery.secureStage.inputFingerprint,
        stageReceiptRef: stage.receipt.ref,
        stageReceiptDigest: stage.receipt.digest as AppDataDigest,
        stageState: "active" as const,
        atomicInputFingerprint: recovery.atomic.inputFingerprint,
        atomicReceiptRef: atomic.receipt.ref as ExactRef<"app-data-record">,
        atomicPreviousRevision: atomic.receipt.previousRevision,
        atomicRevision: atomic.receipt.revision,
        atomicValueDigest: atomic.receipt.valueDigest as AppDataDigest,
        publishInputFingerprint: recovery.securePublish.inputFingerprint,
        publishReceiptRef: publish.receipt.ref,
        publishReceiptDigest: publish.receipt.digest as AppDataDigest,
      });
      return await tracker.terminalize(deepFreeze({ schemaVersion: 1 as const, key: raw.key, expectedRef: snapshot.ref, ownerProof: proof }));
    } catch {
      return errorApplication(createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED"));
    }
  };

  const pruneRecovery: M2AppDataSourceV1["pruneRecovery"] = async (raw) => {
    if (!closedRoot(raw, ["schemaVersion", "key", "expectedRef", "idempotencyKey"])
      || raw.schemaVersion !== 1
      || !isKey(raw.key)
      || !isRef(raw.expectedRef, "app-data-secure-commit-recovery")
      || typeof raw.idempotencyKey !== "string") return invalidResult();
    try {
      const loaded = await tracker.load(raw.key);
      if (loaded.status === "error") return errorApplication(loaded.error);
      if (loaded.value.presence === "present") {
        const snapshot = loaded.value.snapshot;
        if (!sameRef(snapshot.ref, raw.expectedRef)) {
          return errorApplication(createAppDataApplicationError("APP_DATA_REVISION_CONFLICT", {
            currentRevision: snapshot.ref.revision,
          }));
        }
        if (snapshot.record.state !== "published" || !isDigest(snapshot.record.terminalProofFingerprint)) {
          return errorApplication(createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED"));
        }
      }
      return await tracker.prune(deepFreeze({ ...raw, key: deepFreeze({ ...raw.key }), expectedRef: deepFreeze({ ...raw.expectedRef }) }));
    } catch {
      return errorApplication(createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED"));
    }
  };

  return Object.freeze({
    attachCollection,
    create,
    get,
    replace,
    delete: remove,
    query,
    inspectRecovery,
    terminalizeRecovery,
    pruneRecovery,
  });
}
