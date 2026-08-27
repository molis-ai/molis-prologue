import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import type { AtomicStorePort } from "../../kernel/store.js";
import type { ClockPort } from "../../kernel/clock.js";
import type { ExecutableAttachmentRegistry } from "../../admin/core/index.js";
import { computeAtomicCommitFingerprint } from "../../kernel/atomic-commit-fingerprint.js";
import { validateJsonValueAgainstCompiledSchemaV1 } from "../../function/public/compiled-schema-validation.js";
import {
  ownersEqual,
  parseExactRef,
  type AppDataExecutableProtocolV1,
} from "../core/domain/collection.js";
import {
  projectMigratedLiveRecordV1,
  type AppDataLiveRecordEnvelopeV1,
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
  type AppDataRevision,
  type AppDataSchemaVersion,
} from "../core/domain/errors.js";
import type { AppDataCollectionCallbackV1 } from "./admin-registration.js";
import {
  APP_DATA_SCHEMA_COMPILE_LIMITS_V1,
  type AppDataCollectionApplicationSnapshotV1,
  type AppDataCollectionRegistryServiceV1,
} from "./collection-registry-service.js";
import {
  applicationErrorFromDomain,
  applicationResultFromDomain,
  createAppDataApplicationError,
  errorApplication,
  okApplication,
  type AppDataApplicationError,
  type AppDataApplicationResult,
} from "../core/application/errors.js";
import {
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../core/ports/record-store-codec.js";

export interface AppDataMigrateRecordInputV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly idempotencyKey: string;
}

export interface AppDataMigrateRecordReceiptV1 {
  readonly schemaVersion: 1;
  readonly recordRef: ExactRef<"app-data-record">;
  readonly state: "live";
  readonly previousRevision: number;
  readonly revision: number;
  readonly fromSchemaVersion: AppDataSchemaVersion;
  readonly toSchemaVersion: AppDataSchemaVersion;
}

export interface AppDataMetadataMigratorInputV1 {
  readonly fromSchemaVersion: AppDataSchemaVersion;
  readonly toSchemaVersion: AppDataSchemaVersion;
  readonly metadata: unknown;
}

export interface AppDataMigrationServiceDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly collections: Pick<AppDataCollectionRegistryServiceV1, "get" | "getLive" | "inspect">;
  readonly attachments: ExecutableAttachmentRegistry<
    "app-data-collection",
    AppDataCollectionCallbackV1
  >;
}

export interface AppDataMigrationServiceV1 {
  migrateRecord(
    input: AppDataMigrateRecordInputV1,
  ): Promise<AppDataApplicationResult<AppDataMigrateRecordReceiptV1>>;
}

const FAIL = "APP_DATA_RECORD_INVALID" as const;
const MIGRATE_KEYS = ["recordRef", "expectedRevision", "idempotencyKey"] as const;
const ADMIN_ATTACHMENT = new Set([
  "ATTACHMENT_MISSING",
  "ATTACHMENT_MISMATCH",
  "ATTACHMENT_DUPLICATE",
]);

type MigrateFields = Readonly<{
  recordRef: ExactRef<"app-data-record">;
  expectedRevision: unknown;
  idempotencyKey: string;
}>;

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

function errorCodeOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Reflect.get(error, "code");
  return typeof code === "string" ? code : undefined;
}

function mapStoreError(error: unknown): AppDataApplicationError {
  const code = errorCodeOf(error);
  if (code === "REVISION_CONFLICT") {
    const currentRevision = typeof error === "object" && error !== null
      ? Reflect.get(error, "currentRevision")
      : undefined;
    if (typeof currentRevision === "number") {
      return createAppDataApplicationError("APP_DATA_REVISION_CONFLICT", { currentRevision });
    }
    return createAppDataApplicationError("APP_DATA_REVISION_CONFLICT");
  }
  if (code === "CURSOR_INVALID") {
    return createAppDataApplicationError("APP_DATA_CURSOR_INVALID");
  }
  if (code === "IDEMPOTENCY_CONFLICT") {
    return createAppDataApplicationError("IDEMPOTENCY_CONFLICT");
  }
  return createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED");
}

function notFound(): AppDataApplicationResult<never> {
  return errorApplication(createAppDataApplicationError("APP_DATA_RECORD_NOT_FOUND"));
}

function isContractMismatch(
  error: unknown,
): error is Readonly<{
  code: "CONTRACT_MISMATCH";
  issueRefs: readonly Readonly<{ code?: unknown; path?: unknown }>[];
}> {
  if (typeof error !== "object" || error === null) return false;
  if (Reflect.get(error, "code") !== "CONTRACT_MISMATCH") return false;
  return Array.isArray(Reflect.get(error, "issueRefs"));
}

function isThenable(value: unknown): boolean {
  return typeof value === "object"
    && value !== null
    && typeof Reflect.get(value, "then") === "function";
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
      return failInvalid("/<redacted>", issue.code);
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

function parseMigrate(input: unknown): AppDataApplicationResult<MigrateFields> {
  const closed = readClosedCommand(input, MIGRATE_KEYS);
  if (closed.status === "error") return errorApplication(closed.error);
  return applicationResultFromDomain(wrapDomain(FAIL, () => {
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
      idempotencyKey,
    });
  }));
}

function protocolDescriptor(
  ref: ExactRef<"app-data-collection">,
  protocol: AppDataExecutableProtocolV1,
) {
  return Object.freeze({
    ref: Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision }),
    key: protocol.key,
    version: protocol.version,
    fingerprint: protocol.fingerprint,
  });
}

function migrateReceipt(
  envelope: AppDataLiveRecordEnvelopeV1,
  fromSchemaVersion: AppDataSchemaVersion,
): AppDataMigrateRecordReceiptV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    recordRef: envelope.ref,
    state: "live" as const,
    previousRevision: envelope.ref.revision - 1,
    revision: envelope.ref.revision,
    fromSchemaVersion,
    toSchemaVersion: envelope.recordSchemaVersion,
  });
}

export function createAppDataMigrationService(
  input: AppDataMigrationServiceDepsV1,
): AppDataMigrationServiceV1 {
  const owner = input.owner;
  const store = input.store;
  const clock = input.clock;
  const collections = input.collections;
  const attachments = input.attachments;
  const codec = createAppDataRecordEnvelopeCodecV1();
  void input.runtimeInstanceId;

  async function requireReadyMetadataCollection(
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
    if (current.value.snapshot.definition.dataClass !== "metadata") {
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
    id: string,
    expectedRevision: number,
    envelope: AppDataRecordEnvelopeV1,
    idempotencyKey: string,
  ): Promise<AppDataApplicationResult<void>> {
    const core = Object.freeze({
      owner,
      kind: APP_DATA_RECORD_KIND,
      id,
      expectedRevision,
      value: envelope,
      codec,
    });
    try {
      await store.commit(Object.freeze({
        ...core,
        idempotencyKey,
        inputFingerprint: computeAtomicCommitFingerprint(core),
      }));
      return okApplication(undefined);
    } catch (error) {
      return errorApplication(mapStoreError(error));
    }
  }

  async function replayCompletedMigrate(
    envelope: AppDataLiveRecordEnvelopeV1,
    fields: MigrateFields,
    fromSchemaVersion: AppDataSchemaVersion,
  ): Promise<AppDataApplicationResult<AppDataMigrateRecordReceiptV1>> {
    if (fields.expectedRevision !== envelope.ref.revision - 1) {
      return failInvalid("");
    }
    const committed = await commitEnvelope(
      envelope.ref.id,
      envelope.ref.revision - 1,
      envelope,
      fields.idempotencyKey,
    );
    if (committed.status !== "ok") return failInvalid("");
    return okApplication(migrateReceipt(envelope, fromSchemaVersion));
  }

  function resolveMigrator(
    collectionRef: ExactRef<"app-data-collection">,
    protocol: AppDataExecutableProtocolV1,
  ): AppDataApplicationResult<(input: AppDataMetadataMigratorInputV1) => unknown> {
    try {
      const lease = attachments.resolveUseLease({
        descriptor: protocolDescriptor(collectionRef, protocol),
      });
      if (typeof lease.callback !== "function") {
        return errorApplication(createAppDataApplicationError("APP_DATA_ATTACHMENT_MISSING"));
      }
      return okApplication(lease.callback as (input: AppDataMetadataMigratorInputV1) => unknown);
    } catch (error) {
      const code = errorCodeOf(error);
      if (code !== undefined && ADMIN_ATTACHMENT.has(code)) {
        return errorApplication(createAppDataApplicationError("APP_DATA_ATTACHMENT_MISSING"));
      }
      return errorApplication(createAppDataApplicationError("APP_DATA_ATTACHMENT_MISSING"));
    }
  }

  const migrateRecord: AppDataMigrationServiceV1["migrateRecord"] = async (raw) => {
    const commandInput = parseMigrate(raw);
    if (commandInput.status === "error") return errorApplication(commandInput.error);
    const stored = await loadStored(commandInput.value.recordRef.id);
    if (stored.status === "error") return errorApplication(stored.error);
    if (stored.value === null) return notFound();
    const envelope = stored.value;
    if (!ownersEqual(owner, envelope.owner)) return notFound();
    const collection = await requireReadyMetadataCollection(envelope.collectionRef);
    if (collection.status === "error") return errorApplication(collection.error);
    const definition = collection.value.snapshot.definition;
    if (envelope.state === "quarantined") {
      return errorApplication(createAppDataApplicationError("APP_DATA_RECORD_QUARANTINED", {
        collectionRef: envelope.collectionRef,
        recordRef: envelope.ref,
        currentState: envelope.state,
      }));
    }
    if (envelope.state !== "live") {
      return failInvalid("");
    }
    if (envelope.recordSchemaVersion > definition.recordSchemaVersion) {
      return errorApplication(createAppDataApplicationError("APP_DATA_COLLECTION_INCOMPATIBLE", {
        collectionRef: collection.value.snapshot.collectionRef,
        currentSchemaVersion: envelope.recordSchemaVersion,
        targetSchemaVersion: definition.recordSchemaVersion,
        currentState: envelope.state,
      }));
    }
    if (envelope.recordSchemaVersion === definition.recordSchemaVersion) {
      return replayCompletedMigrate(
        envelope,
        commandInput.value,
        definition.recordSchemaVersion - 1 as AppDataSchemaVersion,
      );
    }
    if (envelope.recordSchemaVersion + 1 !== definition.recordSchemaVersion) {
      return errorApplication(createAppDataApplicationError("APP_DATA_MIGRATION_REQUIRED", {
        collectionRef: collection.value.snapshot.collectionRef,
        currentSchemaVersion: envelope.recordSchemaVersion,
        targetSchemaVersion: definition.recordSchemaVersion,
        currentState: envelope.state,
      }));
    }
    if (commandInput.value.expectedRevision !== envelope.ref.revision) {
      return errorApplication(createAppDataApplicationError("APP_DATA_REVISION_CONFLICT", {
        recordRef: envelope.ref,
        currentRevision: envelope.ref.revision,
      }));
    }
    const step = definition.migrationChain.find((item) =>
      item.fromSchemaVersion === envelope.recordSchemaVersion
      && item.toSchemaVersion === definition.recordSchemaVersion
    );
    if (step === undefined) {
      return errorApplication(createAppDataApplicationError("APP_DATA_COLLECTION_INCOMPATIBLE", {
        collectionRef: collection.value.snapshot.collectionRef,
        currentSchemaVersion: envelope.recordSchemaVersion,
        targetSchemaVersion: definition.recordSchemaVersion,
        currentState: envelope.state,
      }));
    }
    const migrator = resolveMigrator(collection.value.snapshot.collectionRef, step.migrator);
    if (migrator.status === "error") return errorApplication(migrator.error);
    let migratedMetadata: unknown;
    try {
      migratedMetadata = migrator.value(Object.freeze({
        fromSchemaVersion: envelope.recordSchemaVersion,
        toSchemaVersion: definition.recordSchemaVersion,
        metadata: envelope.metadata,
      }));
    } catch {
      return failInvalid("/<redacted>");
    }
    if (isThenable(migratedMetadata)) {
      return failInvalid("/<redacted>");
    }
    const metadata = validateMetadata(migratedMetadata, definition.metadataSchema);
    if (metadata.status === "error") return errorApplication(metadata.error);
    const clockMs = clock.now().wallTimeMs;
    const projected = projectMigratedLiveRecordV1({
      current: envelope,
      definition,
      metadata: metadata.value,
      clockMs,
    });
    if (projected.status === "error") {
      return errorApplication(applicationErrorFromDomain(projected.error));
    }
    const committed = await commitEnvelope(
      envelope.ref.id,
      envelope.ref.revision,
      projected.value,
      commandInput.value.idempotencyKey,
    );
    if (committed.status === "error") return errorApplication(committed.error);
    return okApplication(migrateReceipt(projected.value, envelope.recordSchemaVersion));
  };

  return Object.freeze({
    migrateRecord,
  });
}
