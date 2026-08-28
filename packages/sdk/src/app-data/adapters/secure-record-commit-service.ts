import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import type {
  AtomicCommitRecoveryInput,
  AtomicStorePort,
  StoreCommit,
  StoreCommitReceipt,
} from "../../kernel/store.js";
import type { ClockPort } from "../../kernel/clock.js";
import type { SecureContentHostPort } from "../../host/contract.js";
import {
  computeSecureContentPublishRecoveryInputFingerprintV1,
  computeSecureContentStageRecoveryInputFingerprintV1,
  type SecureContentPublishRecoveryInputV1,
  type SecureContentStageRecoveryInputV1,
} from "../../host/recovery-inspection.js";
import { computeAtomicCommitFingerprint } from "../../kernel/atomic-commit-fingerprint.js";
import { sha256Digest } from "../../kernel/sha256.js";
import { validateJsonValueAgainstCompiledSchemaV1 } from "../../function/public/compiled-schema-validation.js";
import { parseExactRef } from "../core/domain/collection.js";
import {
  inspectAppDataRecordVisibilityV1,
  reduceAppDataRecordV1,
  type AppDataRecordEnvelopeV1,
} from "../core/domain/record.js";
import type { CanonicalJson } from "../core/domain/errors.js";
import {
  childIssuePath,
  extraIssuePath,
  failIssue,
  inspectPlainObject,
  ownStringKeys,
  readDataValue,
  remapIssuePath,
  wrapDomain,
  deepFreeze,
  type AppDataDigest,
  type AppDataRevision,
} from "../core/domain/errors.js";
import {
  APP_DATA_SCHEMA_COMPILE_LIMITS_V1,
  type AppDataCollectionApplicationSnapshotV1,
  type AppDataCollectionQueryPortV1,
} from "../core/application/collection-query.js";
import {
  createAppDataApplicationError,
  errorApplication,
  okApplication,
  applicationErrorFromDomain,
  applicationResultFromDomain,
  type AppDataApplicationError,
  type AppDataApplicationResult,
} from "../core/application/errors.js";
import {
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../core/ports/record-store-codec.js";
import type {
  AppDataCompatibilityFencePortV1,
  AppDataRecordMutationReceiptV1,
} from "./app-data-service.js";

export interface AppDataSecureRecordCommitDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly collections: AppDataCollectionQueryPortV1;
  readonly secureContent: SecureContentHostPort;
  readonly fence?: AppDataCompatibilityFencePortV1;
  readonly recoveryObserver?: AppDataSecureCommitLifecycleObserverV1;
}

export type AppDataSecureCommitRecoveryInputV1 =
  | Readonly<{
      schemaVersion: 1;
      operation: "secure_create" | "secure_replace";
      phase: "stage";
      definitionFingerprint: AppDataDigest;
      secureStage: SecureContentStageRecoveryInputV1;
    }>
  | Readonly<{
      schemaVersion: 1;
      operation: "secure_create" | "secure_replace";
      phase: "header_or_publish";
      definitionFingerprint: AppDataDigest;
      expectedEnvelope: AppDataRecordEnvelopeV1;
      commandFingerprint: AppDataDigest;
      atomic: AtomicCommitRecoveryInput;
      secureStage: SecureContentStageRecoveryInputV1;
      securePublish: SecureContentPublishRecoveryInputV1;
    }>;

export type AppDataSecureStageReceiptV1 = Awaited<
  ReturnType<SecureContentHostPort["beginStage"]>
>;

export type AppDataSecurePublishReceiptV1 = Awaited<
  ReturnType<SecureContentHostPort["publish"]>
>;

export type AppDataSecureCommitLifecycleEventV1 =
  | Readonly<{
      schemaVersion: 1;
      boundary: "before_stage";
      recovery: Extract<AppDataSecureCommitRecoveryInputV1, { phase: "stage" }>;
    }>
  | Readonly<{
      schemaVersion: 1;
      boundary: "after_stage_before_header";
      recovery: Extract<AppDataSecureCommitRecoveryInputV1, { phase: "header_or_publish" }>;
      stageReceipt: AppDataSecureStageReceiptV1;
    }>
  | Readonly<{
      schemaVersion: 1;
      boundary: "after_header_before_publish";
      recovery: Extract<AppDataSecureCommitRecoveryInputV1, { phase: "header_or_publish" }>;
      stageReceipt: AppDataSecureStageReceiptV1;
      atomicReceipt: StoreCommitReceipt;
    }>
  | Readonly<{
      schemaVersion: 1;
      boundary: "after_publish";
      recovery: Extract<AppDataSecureCommitRecoveryInputV1, { phase: "header_or_publish" }>;
      stageReceipt: AppDataSecureStageReceiptV1;
      atomicReceipt: StoreCommitReceipt;
      publishReceipt: AppDataSecurePublishReceiptV1;
    }>;

export interface AppDataSecureCommitLifecycleObserverV1 {
  observe(event: AppDataSecureCommitLifecycleEventV1): Promise<void>;
}

export interface AppDataSecureBodyPlaintextV1 {
  readonly plaintext: Uint8Array;
}

export interface AppDataSecureCreateInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly recordId: string;
  readonly metadata: unknown;
  readonly secureBody: AppDataSecureBodyPlaintextV1;
  readonly idempotencyKey: string;
}

export interface AppDataSecureReplaceInputV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly metadata: unknown;
  readonly secureBody: AppDataSecureBodyPlaintextV1;
  readonly idempotencyKey: string;
}

export interface AppDataSecurePurgeInputV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly metadata: unknown;
  readonly idempotencyKey: string;
}

export interface AppDataSecureRecordCommitServiceV1 {
  create(
    input: AppDataSecureCreateInputV1,
  ): Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>>;
  replace(
    input: AppDataSecureReplaceInputV1,
  ): Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>>;
  purge(
    input: AppDataSecurePurgeInputV1,
  ): Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>>;
}

const FAIL = "APP_DATA_RECORD_INVALID" as const;
const CREATE_KEYS = ["collectionRef", "recordId", "metadata", "secureBody", "idempotencyKey"] as const;
const REPLACE_KEYS = ["recordRef", "expectedRevision", "metadata", "secureBody", "idempotencyKey"] as const;
const PURGE_KEYS = ["recordRef", "expectedRevision", "metadata", "idempotencyKey"] as const;
const BODY_KEYS = ["plaintext"] as const;
const SECURE_UNAVAILABLE = new Set([
  "HOST_COMMAND_MISSING",
  "HOST_CAPABILITY_MISSING",
  "SECURE_CONTENT_UNAVAILABLE",
]);
const RECONCILE = new Set([
  "STORAGE_CORRUPT",
  "HOST_RESPONSE_INVALID",
  "PURGE_UNCERTAIN",
]);

function failInvalid(
  path: string,
  issueCode = "FIELD_INVALID",
): AppDataApplicationResult<never> {
  return errorApplication(createAppDataApplicationError(FAIL, {
    issueCode,
    issuePath: path,
  }));
}

function readClosedCommand(
  input: unknown,
  required: readonly string[],
): AppDataApplicationResult<object> {
  const parsed = wrapDomain(FAIL, () => {
    const objectValue = inspectPlainObject(input, FAIL, "");
    const keys = ownStringKeys(objectValue, FAIL);
    const extras = keys.filter((key) => !required.includes(key)).sort();
    if (extras[0] !== undefined) {
      failIssue(FAIL, extraIssuePath(""), "FIELD_INVALID");
    }
    for (const requiredKey of required) {
      if (!keys.includes(requiredKey)) {
        failIssue(FAIL, childIssuePath("", requiredKey), "FIELD_INVALID");
      }
    }
    return objectValue;
  });
  return applicationResultFromDomain(parsed);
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

function errorCodeOf(error: unknown): string | undefined {
  const code = safeOwnValue(error, "code");
  return typeof code === "string" ? code : undefined;
}

function mapStoreError(error: unknown): AppDataApplicationError {
  const code = errorCodeOf(error);
  if (code === "REVISION_CONFLICT") {
    const currentRevision = safeOwnValue(error, "currentRevision");
    if (typeof currentRevision === "number") {
      return createAppDataApplicationError("APP_DATA_REVISION_CONFLICT", { currentRevision });
    }
    return createAppDataApplicationError("APP_DATA_REVISION_CONFLICT");
  }
  if (code === "IDEMPOTENCY_CONFLICT") {
    return createAppDataApplicationError("IDEMPOTENCY_CONFLICT");
  }
  if (code !== undefined && RECONCILE.has(code)) {
    return createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED");
  }
  throw error;
}

function mapSecureError(error: unknown): AppDataApplicationError {
  const code = errorCodeOf(error);
  if (code !== undefined && SECURE_UNAVAILABLE.has(code)) {
    return createAppDataApplicationError("APP_DATA_SECURE_CONTENT_UNAVAILABLE");
  }
  if (code === "IDEMPOTENCY_CONFLICT") {
    return createAppDataApplicationError("IDEMPOTENCY_CONFLICT");
  }
  if (code !== undefined && RECONCILE.has(code)) {
    return createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED");
  }
  throw error;
}

function isContractMismatch(
  error: unknown,
): error is Readonly<{
  code: "CONTRACT_MISMATCH";
  issueRefs: readonly Readonly<{ code?: unknown; path?: unknown }>[];
}> {
  return safeOwnValue(error, "code") === "CONTRACT_MISMATCH"
    && Array.isArray(safeOwnValue(error, "issueRefs"));
}

function validateMetadata(
  value: unknown,
  schema: unknown,
): AppDataApplicationResult<CanonicalJson> {
  try {
    const receipt = validateJsonValueAgainstCompiledSchemaV1({
      value,
      schema,
      limits: APP_DATA_SCHEMA_COMPILE_LIMITS_V1,
    });
    if (receipt.status === "invalid") {
      const issue = receipt.receipt.issues[0];
      return failInvalid(remapIssuePath("/metadata", issue.path), issue.code);
    }
    return okApplication(receipt.value as CanonicalJson);
  } catch (error) {
    if (isContractMismatch(error)) {
      const first = error.issueRefs[0];
      const issueCode = typeof first?.code === "string" ? first.code : "FIELD_INVALID";
      const rawPath = typeof first?.path === "string" && first.path !== "" ? first.path : "";
      return errorApplication(createAppDataApplicationError("APP_DATA_COLLECTION_INVALID", {
        issueCode,
        issuePath: remapIssuePath("/metadataSchema", rawPath),
      }));
    }
    throw error;
  }
}

function readPlaintext(input: unknown): AppDataApplicationResult<Uint8Array> {
  const parsed = wrapDomain(FAIL, () => {
    const objectValue = inspectPlainObject(input, FAIL, "/secureBody");
    const keys = ownStringKeys(objectValue, FAIL);
    const extras = keys.filter((key) => !BODY_KEYS.includes(key as typeof BODY_KEYS[number])).sort();
    if (extras[0] !== undefined) failIssue(FAIL, extraIssuePath("/secureBody"), "FIELD_INVALID");
    if (!keys.includes("plaintext")) failIssue(FAIL, "/secureBody/plaintext");
    const plaintext = readDataValue(objectValue, "plaintext", FAIL, "/secureBody/plaintext");
    if (!(plaintext instanceof Uint8Array)) failIssue(FAIL, "/secureBody/plaintext");
    try {
      return new Uint8Array(plaintext);
    } catch {
      failIssue(FAIL, "/secureBody/plaintext");
    }
  });
  return applicationResultFromDomain(parsed);
}

function validateBodyBytes(
  plaintext: Uint8Array,
  maxSecureBodyBytes: number,
  schema: AppDataCollectionApplicationSnapshotV1["snapshot"]["definition"]["secureBodySchema"],
): AppDataApplicationResult<Uint8Array> {
  const max = Math.min(maxSecureBodyBytes, 65_536);
  if (plaintext.byteLength < 1 || plaintext.byteLength > max) {
    return failInvalid("/secureBody");
  }
  if (schema.presence !== "present") return okApplication(plaintext);
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(plaintext));
  } catch {
    return failInvalid("/secureBody");
  }
  try {
    const receipt = validateJsonValueAgainstCompiledSchemaV1({
      value: parsed,
      schema: schema.schema,
      limits: APP_DATA_SCHEMA_COMPILE_LIMITS_V1,
    });
    if (receipt.status === "invalid") {
      const issue = receipt.receipt.issues[0];
      return failInvalid(remapIssuePath("/secureBody", issue.path), issue.code);
    }
    return okApplication(plaintext);
  } catch (error) {
    if (isContractMismatch(error)) {
      return failInvalid("/secureBody");
    }
    throw error;
  }
}

function stageAad(collectionId: string, recordId: string): string {
  return `app-data:${collectionId}:${recordId}`;
}

function sameRef(
  left: ExactRef<string>,
  right: ExactRef<string>,
): boolean {
  return left.kind === right.kind
    && left.id === right.id
    && left.revision === right.revision;
}

function isDigest(value: unknown): value is AppDataDigest {
  return typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value);
}

function validateSecureReceipt(
  value: unknown,
  expectedRef?: ExactRef<"secure-content">,
): AppDataApplicationResult<Readonly<{
  ref: ExactRef<"secure-content">;
  digest: AppDataDigest;
}>> {
  const parsed = wrapDomain(FAIL, () => {
    const objectValue = inspectPlainObject(value, FAIL, "");
    const keys = ownStringKeys(objectValue, FAIL);
    if (keys.length !== 2 || !keys.includes("ref") || !keys.includes("digest")) {
      failIssue(FAIL, "");
    }
    const ref = parseExactRef(
      readDataValue(objectValue, "ref", FAIL, "/ref"),
      "secure-content",
      FAIL,
      "/ref",
    );
    const digest = readDataValue(objectValue, "digest", FAIL, "/digest");
    if (!isDigest(digest)) failIssue(FAIL, "/digest");
    if (expectedRef !== undefined && !sameRef(ref, expectedRef)) failIssue(FAIL, "/ref");
    return deepFreeze({ ref, digest });
  });
  if (parsed.status === "error") {
    return errorApplication(createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED"));
  }
  return okApplication(parsed.value);
}

function prepareStageRecovery(
  owner: OwnerScope,
  aad: string,
  plaintext: Uint8Array,
  idempotencyKey: string,
): SecureContentStageRecoveryInputV1 {
  const core = deepFreeze({
    schemaVersion: 1 as const,
    owner: deepFreeze({ ...owner }),
    aadDigest: sha256Digest(new TextEncoder().encode(aad)),
    contentDigest: sha256Digest(plaintext),
    idempotencyKey,
  });
  return deepFreeze({
    ...core,
    inputFingerprint: computeSecureContentStageRecoveryInputFingerprintV1(core),
  });
}

function preparePublishRecovery(
  owner: OwnerScope,
  ref: ExactRef<"secure-content">,
  idempotencyKey: string,
): SecureContentPublishRecoveryInputV1 {
  const core = deepFreeze({
    schemaVersion: 1 as const,
    owner: deepFreeze({ ...owner }),
    ref: deepFreeze({ ...ref }),
    expectedRevision: ref.revision,
    idempotencyKey,
  });
  return deepFreeze({
    ...core,
    inputFingerprint: computeSecureContentPublishRecoveryInputFingerprintV1(core),
  });
}

function prepareEnvelopeCommit(
  owner: OwnerScope,
  codec: ReturnType<typeof createAppDataRecordEnvelopeCodecV1>,
  id: string,
  expectedRevision: number,
  envelope: AppDataRecordEnvelopeV1,
  idempotencyKey: string,
): Readonly<{
  commit: StoreCommit<AppDataRecordEnvelopeV1>;
  recovery: AtomicCommitRecoveryInput;
}> {
  const core = Object.freeze({
    owner,
    kind: APP_DATA_RECORD_KIND,
    id,
    expectedRevision,
    value: envelope,
    codec,
  });
  const inputFingerprint = computeAtomicCommitFingerprint(core);
  const commit = Object.freeze({ ...core, idempotencyKey, inputFingerprint });
  const recovery = deepFreeze({
    owner: deepFreeze({ ...owner }),
    kind: APP_DATA_RECORD_KIND,
    id,
    expectedRevision,
    codecId: codec.codecId,
    codecVersion: codec.codecVersion,
    valueDigest: sha256Digest(codec.encode(envelope)),
    idempotencyKey,
    inputFingerprint,
  });
  return Object.freeze({ commit, recovery });
}

function resolvedAtomicReceipt(
  value: unknown,
  recovery: AtomicCommitRecoveryInput,
  expectedRef: ExactRef<"app-data-record">,
): StoreCommitReceipt | undefined {
  try {
    if (typeof value !== "object" || value === null || Array.isArray(value)
      || Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(value);
    const expectedKeys = ["ref", "previousRevision", "revision", "inputFingerprint", "valueDigest"] as const;
    if (keys.length !== expectedKeys.length
      || keys.some((key) => typeof key !== "string" || !expectedKeys.includes(key as typeof expectedKeys[number]))) {
      return undefined;
    }
    const values = new Map<string, unknown>();
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
      values.set(key, descriptor.value);
    }
    const ref = values.get("ref");
    if (typeof ref !== "object" || ref === null || Array.isArray(ref)
      || Object.getPrototypeOf(ref) !== Object.prototype
      || Reflect.ownKeys(ref).length !== 3) return undefined;
    const refValues = new Map<string, unknown>();
    for (const key of ["kind", "id", "revision"] as const) {
      const descriptor = Object.getOwnPropertyDescriptor(ref, key);
      if (descriptor === undefined || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
      refValues.set(key, descriptor.value);
    }
    if (refValues.get("kind") !== APP_DATA_RECORD_KIND
      || refValues.get("id") !== expectedRef.id
      || refValues.get("revision") !== expectedRef.revision
      || values.get("previousRevision") !== recovery.expectedRevision
      || values.get("revision") !== expectedRef.revision
      || values.get("inputFingerprint") !== recovery.inputFingerprint
      || values.get("valueDigest") !== recovery.valueDigest) return undefined;
    return deepFreeze({
      ref: { ...expectedRef },
      previousRevision: recovery.expectedRevision,
      revision: expectedRef.revision,
      inputFingerprint: recovery.inputFingerprint,
      valueDigest: recovery.valueDigest,
    });
  } catch {
    return undefined;
  }
}

export function createAppDataSecureRecordCommitService(
  input: AppDataSecureRecordCommitDepsV1,
): AppDataSecureRecordCommitServiceV1 {
  const owner = input.owner;
  const store = input.store;
  const clock = input.clock;
  const collections = input.collections;
  const secureContent = input.secureContent;
  const fence = input.fence;
  const recoveryObserver = input.recoveryObserver;
  const codec = createAppDataRecordEnvelopeCodecV1();

  async function requireReadySecureCollection(
    collectionRef: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>> {
    const current = await collections.getLive(collectionRef);
    if (current.status === "error") return current;
    if (current.value.snapshot.state === "registered") {
      return errorApplication(createAppDataApplicationError("APP_DATA_ATTACHMENT_MISSING"));
    }
    if (current.value.snapshot.state !== "ready") {
      return errorApplication(createAppDataApplicationError("APP_DATA_MIGRATION_REQUIRED", {
        collectionRef: current.value.snapshot.collectionRef,
        currentSchemaVersion: current.value.snapshot.definition.recordSchemaVersion,
        currentState: current.value.snapshot.state,
      }));
    }
    const dataClass = current.value.snapshot.definition.dataClass;
    if (dataClass !== "secure_content" && dataClass !== "mixed") {
      return failInvalid("/collectionRef");
    }
    return current;
  }

  async function loadStored(
    id: string,
  ): Promise<AppDataApplicationResult<AppDataRecordEnvelopeV1 | null>> {
    try {
      const stored = await store.get({
        owner,
        kind: APP_DATA_RECORD_KIND,
        id,
        codec,
      });
      if (stored === null) return okApplication(null);
      return okApplication(stored.value);
    } catch (error) {
      return errorApplication(mapStoreError(error));
    }
  }

  async function commitEnvelope(
    prepared: ReturnType<typeof prepareEnvelopeCommit>,
  ): Promise<AppDataApplicationResult<StoreCommitReceipt>> {
    try {
      const receipt = resolvedAtomicReceipt(
        await store.commit(prepared.commit),
        prepared.recovery,
        prepared.commit.value!.ref,
      );
      if (receipt === undefined) {
        return errorApplication(createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED"));
      }
      return okApplication(receipt);
    } catch (error) {
      return errorApplication(mapStoreError(error));
    }
  }

  function inspectVisible(
    envelope: AppDataRecordEnvelopeV1,
  ): AppDataApplicationResult<AppDataRecordEnvelopeV1> {
    const inspected = inspectAppDataRecordVisibilityV1(envelope);
    if (inspected.status === "error") {
      return errorApplication(applicationErrorFromDomain(inspected.error));
    }
    return okApplication(inspected.value.envelope);
  }

  async function ensureWritable(
    collectionRef: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<true>> {
    if (fence === undefined) return okApplication(true);
    return fence.assertWritable(collectionRef);
  }

  async function stageBody(
    recovery: Extract<AppDataSecureCommitRecoveryInputV1, { phase: "stage" }>,
    aad: string,
    plaintext: Uint8Array,
  ): Promise<AppDataApplicationResult<AppDataSecureStageReceiptV1>> {
    if (recoveryObserver !== undefined) {
      await recoveryObserver.observe(deepFreeze({
        schemaVersion: 1 as const,
        boundary: "before_stage" as const,
        recovery,
      }));
    }
    try {
      const raw = await secureContent.beginStage({
        owner,
        aad,
        secret: Object.freeze({ plaintext }),
        idempotencyKey: recovery.secureStage.idempotencyKey,
      });
      const staged = validateSecureReceipt(raw);
      if (staged.status === "error" || staged.value.ref.revision !== 1) {
        return errorApplication(createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED"));
      }
      return staged;
    } catch (error) {
      return errorApplication(mapSecureError(error));
    }
  }

  async function publishRef(
    recovery: SecureContentPublishRecoveryInputV1,
  ): Promise<AppDataApplicationResult<AppDataSecurePublishReceiptV1>> {
    try {
      const raw = await secureContent.publish({
        owner,
        ref: recovery.ref,
        expectedRevision: recovery.expectedRevision,
        idempotencyKey: recovery.idempotencyKey,
      });
      return validateSecureReceipt(raw, recovery.ref);
    } catch (error) {
      return errorApplication(mapSecureError(error));
    }
  }

  const create: AppDataSecureRecordCommitServiceV1["create"] = async (raw) => {
    const closed = readClosedCommand(raw, CREATE_KEYS);
    if (closed.status === "error") return errorApplication(closed.error);
    const parsed = applicationResultFromDomain(wrapDomain(FAIL, () => {
      const objectValue = closed.value;
      const recordId = readDataValue(objectValue, "recordId", FAIL, "/recordId");
      const idempotencyKey = readDataValue(objectValue, "idempotencyKey", FAIL, "/idempotencyKey");
      if (typeof recordId !== "string") failIssue(FAIL, "/recordId");
      if (typeof idempotencyKey !== "string") failIssue(FAIL, "/idempotencyKey");
      return Object.freeze({
        collectionRef: parseExactRef(
          readDataValue(objectValue, "collectionRef", FAIL, "/collectionRef"),
          "app-data-collection",
          FAIL,
          "/collectionRef",
        ),
        recordId,
        metadata: readDataValue(objectValue, "metadata", FAIL, "/metadata"),
        secureBody: readDataValue(objectValue, "secureBody", FAIL, "/secureBody"),
        idempotencyKey,
      });
    }));
    if (parsed.status === "error") return errorApplication(parsed.error);
    const collection = await requireReadySecureCollection(parsed.value.collectionRef);
    if (collection.status === "error") return errorApplication(collection.error);
    const liveRef = collection.value.snapshot.collectionRef;
    const definition = collection.value.snapshot.definition;
    const metadata = validateMetadata(parsed.value.metadata, definition.metadataSchema);
    if (metadata.status === "error") return errorApplication(metadata.error);
    const plaintext = readPlaintext(parsed.value.secureBody);
    if (plaintext.status === "error") return errorApplication(plaintext.error);
    const body = validateBodyBytes(
      plaintext.value,
      definition.limits.maxSecureBodyBytes,
      definition.secureBodySchema,
    );
    if (body.status === "error") return errorApplication(body.error);
    const writable = await ensureWritable(liveRef);
    if (writable.status === "error") return errorApplication(writable.error);
    const aad = stageAad(definition.collectionId, parsed.value.recordId);
    const secureStage = prepareStageRecovery(owner, aad, body.value, parsed.value.idempotencyKey);
    const stageRecovery = deepFreeze({
      schemaVersion: 1 as const,
      operation: "secure_create" as const,
      phase: "stage" as const,
      definitionFingerprint: definition.definitionFingerprint,
      secureStage,
    });
    const staged = await stageBody(stageRecovery, aad, body.value);
    if (staged.status === "error") return errorApplication(staged.error);
    const clockMs = clock.now().wallTimeMs;
    const reduced = reduceAppDataRecordV1({
      current: { presence: "absent" },
      command: {
        commandSchemaVersion: 1,
        kind: "create",
        collectionRef: liveRef,
        owner,
        definitionFingerprint: definition.definitionFingerprint,
        recordSchemaVersion: definition.recordSchemaVersion,
        idempotencyKey: parsed.value.idempotencyKey,
        recordId: parsed.value.recordId,
        expectedRevision: 0,
        metadata: metadata.value,
        secureBody: Object.freeze({ presence: "present" as const, ref: staged.value.ref }),
      },
      definition,
      collectionState: collection.value.snapshot.state,
      clockMs,
    });
    if (reduced.status === "error") {
      return errorApplication(applicationErrorFromDomain(reduced.error));
    }
    const prepared = prepareEnvelopeCommit(
      owner,
      codec,
      parsed.value.recordId,
      0,
      reduced.value.next,
      parsed.value.idempotencyKey,
    );
    const securePublish = preparePublishRecovery(owner, staged.value.ref, parsed.value.idempotencyKey);
    const recovery = deepFreeze({
      schemaVersion: 1 as const,
      operation: "secure_create" as const,
      phase: "header_or_publish" as const,
      definitionFingerprint: definition.definitionFingerprint,
      expectedEnvelope: reduced.value.next,
      commandFingerprint: reduced.value.commandFingerprint,
      atomic: prepared.recovery,
      secureStage,
      securePublish,
    });
    if (recoveryObserver !== undefined) {
      await recoveryObserver.observe(deepFreeze({
        schemaVersion: 1 as const,
        boundary: "after_stage_before_header" as const,
        recovery,
        stageReceipt: staged.value,
      }));
    }
    const committed = await commitEnvelope(prepared);
    if (committed.status === "error") return errorApplication(committed.error);
    if (recoveryObserver !== undefined) {
      await recoveryObserver.observe(deepFreeze({
        schemaVersion: 1 as const,
        boundary: "after_header_before_publish" as const,
        recovery,
        stageReceipt: staged.value,
        atomicReceipt: committed.value,
      }));
    }
    const published = await publishRef(securePublish);
    if (published.status === "error") return errorApplication(published.error);
    if (recoveryObserver !== undefined) {
      await recoveryObserver.observe(deepFreeze({
        schemaVersion: 1 as const,
        boundary: "after_publish" as const,
        recovery,
        stageReceipt: staged.value,
        atomicReceipt: committed.value,
        publishReceipt: published.value,
      }));
    }
    return okApplication(Object.freeze({
      envelope: reduced.value.next,
      commandFingerprint: reduced.value.commandFingerprint,
    }));
  };

  const replace: AppDataSecureRecordCommitServiceV1["replace"] = async (raw) => {
    const closed = readClosedCommand(raw, REPLACE_KEYS);
    if (closed.status === "error") return errorApplication(closed.error);
    const parsed = applicationResultFromDomain(wrapDomain(FAIL, () => {
      const objectValue = closed.value;
      const idempotencyKey = readDataValue(objectValue, "idempotencyKey", FAIL, "/idempotencyKey");
      if (typeof idempotencyKey !== "string") failIssue(FAIL, "/idempotencyKey");
      return Object.freeze({
        recordRef: parseExactRef(
          readDataValue(objectValue, "recordRef", FAIL, "/recordRef"),
          APP_DATA_RECORD_KIND,
          FAIL,
          "/recordRef",
        ),
        expectedRevision: readDataValue(objectValue, "expectedRevision", FAIL, "/expectedRevision"),
        metadata: readDataValue(objectValue, "metadata", FAIL, "/metadata"),
        secureBody: readDataValue(objectValue, "secureBody", FAIL, "/secureBody"),
        idempotencyKey,
      });
    }));
    if (parsed.status === "error") return errorApplication(parsed.error);
    const stored = await loadStored(parsed.value.recordRef.id);
    if (stored.status === "error") return errorApplication(stored.error);
    if (stored.value === null) {
      return errorApplication(createAppDataApplicationError("APP_DATA_RECORD_NOT_FOUND"));
    }
    const visible = inspectVisible(stored.value);
    if (visible.status === "error") return errorApplication(visible.error);
    const collection = await requireReadySecureCollection(visible.value.collectionRef);
    if (collection.status === "error") return errorApplication(collection.error);
    const definition = collection.value.snapshot.definition;
    const liveRef = collection.value.snapshot.collectionRef;
    if (
      visible.value.state === "live"
      && visible.value.recordSchemaVersion !== definition.recordSchemaVersion
    ) {
      if (visible.value.recordSchemaVersion > definition.recordSchemaVersion) {
        return errorApplication(createAppDataApplicationError("APP_DATA_COLLECTION_INCOMPATIBLE", {
          collectionRef: liveRef,
          currentSchemaVersion: visible.value.recordSchemaVersion,
          targetSchemaVersion: definition.recordSchemaVersion,
          currentState: visible.value.state,
        }));
      }
      return errorApplication(createAppDataApplicationError("APP_DATA_MIGRATION_REQUIRED", {
        collectionRef: liveRef,
        currentSchemaVersion: visible.value.recordSchemaVersion,
        targetSchemaVersion: definition.recordSchemaVersion,
        currentState: visible.value.state,
      }));
    }
    const metadata = validateMetadata(parsed.value.metadata, definition.metadataSchema);
    if (metadata.status === "error") return errorApplication(metadata.error);
    const plaintext = readPlaintext(parsed.value.secureBody);
    if (plaintext.status === "error") return errorApplication(plaintext.error);
    const body = validateBodyBytes(
      plaintext.value,
      definition.limits.maxSecureBodyBytes,
      definition.secureBodySchema,
    );
    if (body.status === "error") return errorApplication(body.error);
    const writable = await ensureWritable(liveRef);
    if (writable.status === "error") return errorApplication(writable.error);
    const aad = stageAad(definition.collectionId, visible.value.ref.id);
    const secureStage = prepareStageRecovery(owner, aad, body.value, parsed.value.idempotencyKey);
    const stageRecovery = deepFreeze({
      schemaVersion: 1 as const,
      operation: "secure_replace" as const,
      phase: "stage" as const,
      definitionFingerprint: definition.definitionFingerprint,
      secureStage,
    });
    const staged = await stageBody(stageRecovery, aad, body.value);
    if (staged.status === "error") return errorApplication(staged.error);
    const clockMs = clock.now().wallTimeMs;
    const reduced = reduceAppDataRecordV1({
      current: { presence: "present", envelope: visible.value },
      command: {
        commandSchemaVersion: 1,
        kind: "update",
        collectionRef: visible.value.collectionRef,
        owner,
        definitionFingerprint: definition.definitionFingerprint,
        recordSchemaVersion: definition.recordSchemaVersion,
        idempotencyKey: parsed.value.idempotencyKey,
        recordRef: parsed.value.recordRef,
        expectedRevision: parsed.value.expectedRevision,
        metadata: metadata.value,
        secureAction: Object.freeze({ kind: "replace" as const, secureBodyRef: staged.value.ref }),
      },
      definition,
      collectionState: collection.value.snapshot.state,
      clockMs,
    });
    if (reduced.status === "error") {
      return errorApplication(applicationErrorFromDomain(reduced.error));
    }
    const prepared = prepareEnvelopeCommit(
      owner,
      codec,
      visible.value.ref.id,
      visible.value.ref.revision,
      reduced.value.next,
      parsed.value.idempotencyKey,
    );
    const securePublish = preparePublishRecovery(owner, staged.value.ref, parsed.value.idempotencyKey);
    const recovery = deepFreeze({
      schemaVersion: 1 as const,
      operation: "secure_replace" as const,
      phase: "header_or_publish" as const,
      definitionFingerprint: definition.definitionFingerprint,
      expectedEnvelope: reduced.value.next,
      commandFingerprint: reduced.value.commandFingerprint,
      atomic: prepared.recovery,
      secureStage,
      securePublish,
    });
    if (recoveryObserver !== undefined) {
      await recoveryObserver.observe(deepFreeze({
        schemaVersion: 1 as const,
        boundary: "after_stage_before_header" as const,
        recovery,
        stageReceipt: staged.value,
      }));
    }
    const committed = await commitEnvelope(prepared);
    if (committed.status === "error") return errorApplication(committed.error);
    if (recoveryObserver !== undefined) {
      await recoveryObserver.observe(deepFreeze({
        schemaVersion: 1 as const,
        boundary: "after_header_before_publish" as const,
        recovery,
        stageReceipt: staged.value,
        atomicReceipt: committed.value,
      }));
    }
    const published = await publishRef(securePublish);
    if (published.status === "error") return errorApplication(published.error);
    if (recoveryObserver !== undefined) {
      await recoveryObserver.observe(deepFreeze({
        schemaVersion: 1 as const,
        boundary: "after_publish" as const,
        recovery,
        stageReceipt: staged.value,
        atomicReceipt: committed.value,
        publishReceipt: published.value,
      }));
    }
    return okApplication(Object.freeze({
      envelope: reduced.value.next,
      commandFingerprint: reduced.value.commandFingerprint,
    }));
  };

  const purge: AppDataSecureRecordCommitServiceV1["purge"] = async (raw) => {
    const closed = readClosedCommand(raw, PURGE_KEYS);
    if (closed.status === "error") return errorApplication(closed.error);
    const parsed = applicationResultFromDomain(wrapDomain(FAIL, () => {
      const objectValue = closed.value;
      const idempotencyKey = readDataValue(objectValue, "idempotencyKey", FAIL, "/idempotencyKey");
      if (typeof idempotencyKey !== "string") failIssue(FAIL, "/idempotencyKey");
      return Object.freeze({
        recordRef: parseExactRef(
          readDataValue(objectValue, "recordRef", FAIL, "/recordRef"),
          APP_DATA_RECORD_KIND,
          FAIL,
          "/recordRef",
        ),
        expectedRevision: readDataValue(objectValue, "expectedRevision", FAIL, "/expectedRevision"),
        metadata: readDataValue(objectValue, "metadata", FAIL, "/metadata"),
        idempotencyKey,
      });
    }));
    if (parsed.status === "error") return errorApplication(parsed.error);
    const stored = await loadStored(parsed.value.recordRef.id);
    if (stored.status === "error") return errorApplication(stored.error);
    if (stored.value === null) {
      return errorApplication(createAppDataApplicationError("APP_DATA_RECORD_NOT_FOUND"));
    }
    const visible = inspectVisible(stored.value);
    if (visible.status === "error") return errorApplication(visible.error);
    const collection = await requireReadySecureCollection(visible.value.collectionRef);
    if (collection.status === "error") return errorApplication(collection.error);
    const definition = collection.value.snapshot.definition;
    const liveRef = collection.value.snapshot.collectionRef;
    if (
      visible.value.state === "live"
      && visible.value.recordSchemaVersion !== definition.recordSchemaVersion
    ) {
      if (visible.value.recordSchemaVersion > definition.recordSchemaVersion) {
        return errorApplication(createAppDataApplicationError("APP_DATA_COLLECTION_INCOMPATIBLE", {
          collectionRef: liveRef,
          currentSchemaVersion: visible.value.recordSchemaVersion,
          targetSchemaVersion: definition.recordSchemaVersion,
          currentState: visible.value.state,
        }));
      }
      return errorApplication(createAppDataApplicationError("APP_DATA_MIGRATION_REQUIRED", {
        collectionRef: liveRef,
        currentSchemaVersion: visible.value.recordSchemaVersion,
        targetSchemaVersion: definition.recordSchemaVersion,
        currentState: visible.value.state,
      }));
    }
    const metadata = validateMetadata(parsed.value.metadata, definition.metadataSchema);
    if (metadata.status === "error") return errorApplication(metadata.error);
    const writable = await ensureWritable(liveRef);
    if (writable.status === "error") return errorApplication(writable.error);
    const clockMs = clock.now().wallTimeMs;
    const reduced = reduceAppDataRecordV1({
      current: { presence: "present", envelope: visible.value },
      command: {
        commandSchemaVersion: 1,
        kind: "update",
        collectionRef: visible.value.collectionRef,
        owner,
        definitionFingerprint: definition.definitionFingerprint,
        recordSchemaVersion: definition.recordSchemaVersion,
        idempotencyKey: parsed.value.idempotencyKey,
        recordRef: parsed.value.recordRef,
        expectedRevision: parsed.value.expectedRevision,
        metadata: metadata.value,
        secureAction: Object.freeze({ kind: "purge" as const }),
      },
      definition,
      collectionState: collection.value.snapshot.state,
      clockMs,
    });
    if (reduced.status === "error") {
      return errorApplication(applicationErrorFromDomain(reduced.error));
    }
    const committed = await commitEnvelope(prepareEnvelopeCommit(
      owner,
      codec,
      visible.value.ref.id,
      visible.value.ref.revision,
      reduced.value.next,
      parsed.value.idempotencyKey,
    ));
    if (committed.status === "error") return errorApplication(committed.error);
    return okApplication(Object.freeze({
      envelope: reduced.value.next,
      commandFingerprint: reduced.value.commandFingerprint,
    }));
  };

  return Object.freeze({ create, replace, purge });
}
