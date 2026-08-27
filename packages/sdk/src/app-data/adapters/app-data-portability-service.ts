import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import type { AtomicStorePort, StoredEnvelope } from "../../kernel/store.js";
import { sha256Digest } from "../../kernel/sha256.js";
import { computeAtomicCommitFingerprint } from "../../kernel/atomic-commit-fingerprint.js";
import { parseExactRef } from "../core/domain/collection.js";
import type { AppDataRecordEnvelopeV1 } from "../core/domain/record.js";
import {
  childIssuePath,
  extraIssuePath,
  failIssue,
  inspectClosedArray,
  inspectPlainObject,
  ownStringKeys,
  readDataValue,
  readRevision,
  wrapDomain,
  type AppDataDigest,
  type AppDataRevision,
  type AppDataSchemaVersion,
} from "../core/domain/errors.js";
import type {
  AppDataCollectionApplicationSnapshotV1,
  AppDataCollectionQueryPortV1,
} from "../core/application/collection-query.js";
import {
  applicationErrorFromDomain,
  applicationResultFromDomain,
  createAppDataApplicationError,
  errorApplication,
  okApplication,
  type AppDataApplicationError,
  type AppDataApplicationResult,
} from "../core/application/errors.js";
import type { AppDataBatchServiceV1 } from "./app-data-batch-service.js";
import type { AppDataCompatibilityFencePortV1 } from "./app-data-service.js";
import {
  APP_DATA_RECORD_KIND,
  computeAppDataRecordQueryFingerprintV1,
  createAppDataRecordEnvelopeCodecV1,
} from "../core/ports/record-store-codec.js";

export interface AppDataExportInventoryInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly limit: number;
  readonly cursor?: string;
}

export interface AppDataExportInventoryEntryV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly state: "live" | "tombstone" | "quarantined";
  readonly recordFingerprint: AppDataDigest;
  readonly recordSchemaVersion: AppDataSchemaVersion;
}

export interface AppDataExportInventoryReceiptV1 {
  readonly schemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly definitionFingerprint: AppDataDigest;
  readonly recordSchemaVersion: AppDataSchemaVersion;
  readonly entries: readonly AppDataExportInventoryEntryV1[];
  readonly exportedCount: number;
}

export interface AppDataImportMetadataEntryV1 {
  readonly recordId: string;
  readonly metadata: unknown;
}

export interface AppDataImportMetadataInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly idempotencyKey: string;
  readonly entries: readonly AppDataImportMetadataEntryV1[];
}

export interface AppDataImportMetadataRecordReceiptV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly revision: AppDataRevision;
  readonly recordFingerprint: AppDataDigest;
}

export interface AppDataImportMetadataReceiptV1 {
  readonly schemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly importedCount: number;
  readonly records: readonly AppDataImportMetadataRecordReceiptV1[];
}

export interface AppDataPurgeHeadersRecordInputV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
}

export interface AppDataPurgeHeadersInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly idempotencyKey: string;
  readonly records: readonly AppDataPurgeHeadersRecordInputV1[];
}

export interface AppDataPurgeHeadersRecordReceiptV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly previousRevision: AppDataRevision;
}

export interface AppDataPurgeHeadersReceiptV1 {
  readonly schemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly keyDestroyed: true;
  readonly cleanup: "complete";
  readonly purgedCount: number;
  readonly records: readonly AppDataPurgeHeadersRecordReceiptV1[];
}

export interface AppDataPortabilityServiceDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly collections: AppDataCollectionQueryPortV1;
  readonly batches?: Pick<AppDataBatchServiceV1, "commit">;
  readonly fence?: AppDataCompatibilityFencePortV1;
}

export interface AppDataPortabilityServiceV1 {
  exportInventory(
    input: AppDataExportInventoryInputV1,
  ): Promise<AppDataApplicationResult<AppDataExportInventoryReceiptV1>>;
  importMetadata(
    input: AppDataImportMetadataInputV1,
  ): Promise<AppDataApplicationResult<AppDataImportMetadataReceiptV1>>;
  purgeHeaders(
    input: AppDataPurgeHeadersInputV1,
  ): Promise<AppDataApplicationResult<AppDataPurgeHeadersReceiptV1>>;
}

const FAIL = "APP_DATA_RECORD_INVALID" as const;
const EXPORT_REQUIRED = ["collectionRef", "limit"] as const;
const EXPORT_OPTIONAL = ["cursor"] as const;
const IMPORT_REQUIRED = ["collectionRef", "idempotencyKey", "entries"] as const;
const ENTRY_KEYS = ["recordId", "metadata"] as const;
const PURGE_REQUIRED = ["collectionRef", "idempotencyKey", "records"] as const;
const PURGE_RECORD_KEYS = ["recordRef", "expectedRevision"] as const;
const HOST_MAX_PAGE_SIZE = 200;
const PURGE_ITEM_IDEM_PREFIX = "prologue-app-data-purge-header-item-v1\0";
const TEXT_ENCODER = new TextEncoder();

type ExportFields = Readonly<{
  collectionRef: ExactRef<"app-data-collection">;
  limit: unknown;
  cursor?: string;
}>;

type ImportFields = Readonly<{
  collectionRef: ExactRef<"app-data-collection">;
  idempotencyKey: string;
  entries: readonly AppDataImportMetadataEntryV1[];
}>;

type PurgeFields = Readonly<{
  collectionRef: ExactRef<"app-data-collection">;
  idempotencyKey: string;
  records: readonly AppDataPurgeHeadersRecordInputV1[];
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

function failImportIncompatible(): AppDataApplicationResult<never> {
  return errorApplication(createAppDataApplicationError("APP_DATA_IMPORT_INCOMPATIBLE"));
}

function readClosedCommand(
  input: unknown,
  required: readonly string[],
  optional: readonly string[],
): AppDataApplicationResult<object> {
  const parsed = wrapDomain(FAIL, () => {
    const objectValue = inspectPlainObject(input, FAIL, "");
    const keys = ownStringKeys(objectValue, FAIL);
    const allowed = [...required, ...optional];
    const extras = keys.filter((key) => !allowed.includes(key)).sort();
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

function mapListStoreError(error: unknown): AppDataApplicationError {
  const code = errorCodeOf(error);
  if (code === "CURSOR_INVALID") {
    return createAppDataApplicationError("APP_DATA_CURSOR_INVALID");
  }
  return createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED");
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
  if (code === "NOT_FOUND") {
    return createAppDataApplicationError("APP_DATA_RECORD_NOT_FOUND");
  }
  if (code === "CURSOR_INVALID") {
    return createAppDataApplicationError("APP_DATA_CURSOR_INVALID");
  }
  if (code === "IDEMPOTENCY_CONFLICT") {
    return createAppDataApplicationError("IDEMPOTENCY_CONFLICT");
  }
  return createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED");
}

function mapPurgeCommitError(error: unknown): AppDataApplicationError {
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
  if (code === "NOT_FOUND") {
    return createAppDataApplicationError("APP_DATA_RECORD_NOT_FOUND");
  }
  if (code === "IDEMPOTENCY_CONFLICT") {
    return createAppDataApplicationError("IDEMPOTENCY_CONFLICT");
  }
  return createAppDataApplicationError("APP_DATA_PURGE_UNCERTAIN");
}

function isPageLimit(value: unknown, maxPageSize: number): value is number {
  return typeof value === "number"
    && Number.isInteger(value)
    && !Object.is(value, -0)
    && value >= 1
    && value <= maxPageSize;
}

function copyRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({
    kind: ref.kind,
    id: ref.id,
    revision: ref.revision,
  });
}

function purgeItemIdempotencyKey(commandKey: string, recordId: string): string {
  return sha256Digest(TEXT_ENCODER.encode(`${PURGE_ITEM_IDEM_PREFIX}${commandKey}\0${recordId}`));
}

function parseExport(input: unknown): AppDataApplicationResult<ExportFields> {
  const closed = readClosedCommand(input, EXPORT_REQUIRED, EXPORT_OPTIONAL);
  if (closed.status === "error") return errorApplication(closed.error);
  const parsed = wrapDomain(FAIL, () => {
    const objectValue = closed.value;
    const keys = ownStringKeys(objectValue, FAIL);
    return Object.freeze({
      collectionRef: parseExactRef(
        readDataValue(objectValue, "collectionRef", FAIL, "/collectionRef"),
        "app-data-collection",
        FAIL,
        "/collectionRef",
      ),
      limit: readDataValue(objectValue, "limit", FAIL, "/limit"),
      hasCursor: keys.includes("cursor"),
      cursorRaw: keys.includes("cursor")
        ? readDataValue(objectValue, "cursor", FAIL, "/cursor")
        : undefined,
    });
  });
  if (parsed.status === "error") return errorApplication(applicationErrorFromDomain(parsed.error));
  if (parsed.value.hasCursor) {
    if (typeof parsed.value.cursorRaw !== "string") {
      return errorApplication(createAppDataApplicationError("APP_DATA_CURSOR_INVALID"));
    }
    return okApplication(Object.freeze({
      collectionRef: parsed.value.collectionRef,
      limit: parsed.value.limit,
      cursor: parsed.value.cursorRaw,
    }));
  }
  return okApplication(Object.freeze({
    collectionRef: parsed.value.collectionRef,
    limit: parsed.value.limit,
  }));
}

function parseEntry(
  input: unknown,
  index: number,
): AppDataApplicationResult<AppDataImportMetadataEntryV1> {
  const parentPath = childIssuePath("/entries", String(index));
  const objectResult = applicationResultFromDomain(wrapDomain(FAIL, () => (
    inspectPlainObject(input, FAIL, parentPath)
  )));
  if (objectResult.status === "error") return errorApplication(objectResult.error);
  const keysResult = applicationResultFromDomain(wrapDomain(FAIL, () => (
    ownStringKeys(objectResult.value, FAIL)
  )));
  if (keysResult.status === "error") return errorApplication(keysResult.error);
  const extras = keysResult.value.filter((key) => key !== "recordId" && key !== "metadata");
  if (extras[0] !== undefined) return failImportIncompatible();
  return applicationResultFromDomain(wrapDomain(FAIL, () => {
    const objectValue = objectResult.value;
    const keys = keysResult.value;
    for (const requiredKey of ENTRY_KEYS) {
      if (!keys.includes(requiredKey)) {
        failIssue(FAIL, childIssuePath(parentPath, requiredKey), "FIELD_INVALID");
      }
    }
    const recordId = readDataValue(
      objectValue,
      "recordId",
      FAIL,
      childIssuePath(parentPath, "recordId"),
    );
    if (typeof recordId !== "string") {
      failIssue(FAIL, childIssuePath(parentPath, "recordId"), "FIELD_INVALID");
    }
    return Object.freeze({
      recordId,
      metadata: readDataValue(
        objectValue,
        "metadata",
        FAIL,
        childIssuePath(parentPath, "metadata"),
      ),
    });
  }));
}

function parseImport(input: unknown): AppDataApplicationResult<ImportFields> {
  const closed = readClosedCommand(input, IMPORT_REQUIRED, []);
  if (closed.status === "error") return errorApplication(closed.error);
  const header = wrapDomain(FAIL, () => {
    const objectValue = closed.value;
    const idempotencyKey = readDataValue(objectValue, "idempotencyKey", FAIL, "/idempotencyKey");
    if (typeof idempotencyKey !== "string") failIssue(FAIL, "/idempotencyKey");
    return Object.freeze({
      collectionRef: parseExactRef(
        readDataValue(objectValue, "collectionRef", FAIL, "/collectionRef"),
        "app-data-collection",
        FAIL,
        "/collectionRef",
      ),
      idempotencyKey,
      rawEntries: inspectClosedArray(
        readDataValue(objectValue, "entries", FAIL, "/entries"),
        FAIL,
        "/entries",
      ),
    });
  });
  if (header.status === "error") return errorApplication(applicationErrorFromDomain(header.error));
  const entries: AppDataImportMetadataEntryV1[] = [];
  for (let index = 0; index < header.value.rawEntries.length; index += 1) {
    const parsed = parseEntry(header.value.rawEntries[index], index);
    if (parsed.status === "error") return errorApplication(parsed.error);
    entries.push(parsed.value);
  }
  return okApplication(Object.freeze({
    collectionRef: header.value.collectionRef,
    idempotencyKey: header.value.idempotencyKey,
    entries: Object.freeze(entries),
  }));
}

function parsePurgeRecord(
  input: unknown,
  index: number,
): AppDataApplicationResult<AppDataPurgeHeadersRecordInputV1> {
  const parentPath = childIssuePath("/records", String(index));
  const objectResult = applicationResultFromDomain(wrapDomain(FAIL, () => (
    inspectPlainObject(input, FAIL, parentPath)
  )));
  if (objectResult.status === "error") return errorApplication(objectResult.error);
  const keysResult = applicationResultFromDomain(wrapDomain(FAIL, () => (
    ownStringKeys(objectResult.value, FAIL)
  )));
  if (keysResult.status === "error") return errorApplication(keysResult.error);
  const extras = keysResult.value.filter((key) => (
    key !== "recordRef" && key !== "expectedRevision"
  )).sort();
  if (extras[0] !== undefined) return failInvalid(extraIssuePath(parentPath));
  return applicationResultFromDomain(wrapDomain(FAIL, () => {
    const objectValue = objectResult.value;
    const keys = keysResult.value;
    for (const requiredKey of PURGE_RECORD_KEYS) {
      if (!keys.includes(requiredKey)) {
        failIssue(FAIL, childIssuePath(parentPath, requiredKey), "FIELD_INVALID");
      }
    }
    return Object.freeze({
      recordRef: parseExactRef(
        readDataValue(objectValue, "recordRef", FAIL, childIssuePath(parentPath, "recordRef")),
        APP_DATA_RECORD_KIND,
        FAIL,
        childIssuePath(parentPath, "recordRef"),
      ),
      expectedRevision: readRevision(
        readDataValue(
          objectValue,
          "expectedRevision",
          FAIL,
          childIssuePath(parentPath, "expectedRevision"),
        ),
        FAIL,
        childIssuePath(parentPath, "expectedRevision"),
      ),
    });
  }));
}

function parsePurge(input: unknown): AppDataApplicationResult<PurgeFields> {
  const closed = readClosedCommand(input, PURGE_REQUIRED, []);
  if (closed.status === "error") return errorApplication(closed.error);
  const header = wrapDomain(FAIL, () => {
    const objectValue = closed.value;
    const idempotencyKey = readDataValue(objectValue, "idempotencyKey", FAIL, "/idempotencyKey");
    if (typeof idempotencyKey !== "string") failIssue(FAIL, "/idempotencyKey");
    return Object.freeze({
      collectionRef: parseExactRef(
        readDataValue(objectValue, "collectionRef", FAIL, "/collectionRef"),
        "app-data-collection",
        FAIL,
        "/collectionRef",
      ),
      idempotencyKey,
      rawRecords: inspectClosedArray(
        readDataValue(objectValue, "records", FAIL, "/records"),
        FAIL,
        "/records",
      ),
    });
  });
  if (header.status === "error") return errorApplication(applicationErrorFromDomain(header.error));
  if (header.value.rawRecords.length < 1 || header.value.rawRecords.length > HOST_MAX_PAGE_SIZE) {
    return failInvalid("/records");
  }
  const records: AppDataPurgeHeadersRecordInputV1[] = [];
  const seenIds = new Set<string>();
  for (let index = 0; index < header.value.rawRecords.length; index += 1) {
    const parsed = parsePurgeRecord(header.value.rawRecords[index], index);
    if (parsed.status === "error") return errorApplication(parsed.error);
    if (seenIds.has(parsed.value.recordRef.id)) return failInvalid("/records");
    seenIds.add(parsed.value.recordRef.id);
    records.push(parsed.value);
  }
  return okApplication(Object.freeze({
    collectionRef: header.value.collectionRef,
    idempotencyKey: header.value.idempotencyKey,
    records: Object.freeze(records),
  }));
}

function exportEntry(envelope: AppDataRecordEnvelopeV1): AppDataExportInventoryEntryV1 {
  return Object.freeze({
    recordRef: copyRef(envelope.ref),
    state: envelope.state,
    recordFingerprint: envelope.recordFingerprint,
    recordSchemaVersion: envelope.recordSchemaVersion,
  });
}

function exportReceipt(
  collectionRef: ExactRef<"app-data-collection">,
  definitionFingerprint: AppDataDigest,
  recordSchemaVersion: AppDataSchemaVersion,
  entries: readonly AppDataExportInventoryEntryV1[],
): AppDataExportInventoryReceiptV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    collectionRef: copyRef(collectionRef),
    definitionFingerprint,
    recordSchemaVersion,
    entries: Object.freeze([...entries]),
    exportedCount: entries.length,
  });
}

export function createAppDataPortabilityService(
  input: AppDataPortabilityServiceDepsV1,
): AppDataPortabilityServiceV1 {
  const owner = input.owner;
  const store = input.store;
  const collections = input.collections;
  const batches = input.batches;
  const fence = input.fence;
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

  async function requireReadyMetadataCollectionForImport(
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
      return failImportIncompatible();
    }
    return current;
  }

  const exportInventory: AppDataPortabilityServiceV1["exportInventory"] = async (raw) => {
    const commandInput = parseExport(raw);
    if (commandInput.status === "error") return errorApplication(commandInput.error);
    const collection = await requireReadyMetadataCollection(commandInput.value.collectionRef);
    if (collection.status === "error") return errorApplication(collection.error);
    const definition = collection.value.snapshot.definition;
    const maxPageSize = Math.min(HOST_MAX_PAGE_SIZE, definition.limits.maxPageSize);
    if (!isPageLimit(commandInput.value.limit, maxPageSize)) {
      return failInvalid("/limit");
    }
    const queryFingerprint = computeAppDataRecordQueryFingerprintV1({
      schemaVersion: 1,
      collectionRef: commandInput.value.collectionRef,
    });
    try {
      const rawPage = commandInput.value.cursor !== undefined
        ? await store.list({
          owner,
          kind: APP_DATA_RECORD_KIND,
          queryFingerprint,
          limit: commandInput.value.limit,
          cursor: commandInput.value.cursor,
          codec,
        })
        : await store.list({
          owner,
          kind: APP_DATA_RECORD_KIND,
          queryFingerprint,
          limit: commandInput.value.limit,
          codec,
        });
      const entries: AppDataExportInventoryEntryV1[] = [];
      for (const row of rawPage.items) {
        const envelope = row.value;
        if (envelope.collectionRef.id !== commandInput.value.collectionRef.id) {
          continue;
        }
        entries.push(exportEntry(envelope));
      }
      return okApplication(exportReceipt(
        commandInput.value.collectionRef,
        definition.definitionFingerprint,
        definition.recordSchemaVersion,
        entries,
      ));
    } catch (error) {
      return errorApplication(mapListStoreError(error));
    }
  };

  const importMetadata: AppDataPortabilityServiceV1["importMetadata"] = async (raw) => {
    const commandInput = parseImport(raw);
    if (commandInput.status === "error") return errorApplication(commandInput.error);
    const collection = await requireReadyMetadataCollectionForImport(commandInput.value.collectionRef);
    if (collection.status === "error") return errorApplication(collection.error);
    const liveRef = collection.value.snapshot.collectionRef;
    if (fence !== undefined) {
      const writable = await fence.assertWritable(liveRef);
      if (writable.status === "error") return errorApplication(writable.error);
    }
    if (batches === undefined) {
      return errorApplication(createAppDataApplicationError("APP_DATA_BATCH_UNSUPPORTED"));
    }
    const committed = await batches.commit(Object.freeze({
      collectionRef: liveRef,
      idempotencyKey: commandInput.value.idempotencyKey,
      mutations: Object.freeze(commandInput.value.entries.map((entry) => Object.freeze({
        kind: "create" as const,
        recordId: entry.recordId,
        metadata: entry.metadata,
      }))),
    }));
    if (committed.status === "error") return errorApplication(committed.error);
    const records: AppDataImportMetadataRecordReceiptV1[] = [];
    for (const row of committed.value.records) {
      let stored;
      try {
        stored = await store.get({
          owner,
          kind: APP_DATA_RECORD_KIND,
          id: row.recordRef.id,
          codec,
        });
      } catch {
        return errorApplication(createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED"));
      }
      if (stored === null) {
        return errorApplication(createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED"));
      }
      records.push(Object.freeze({
        recordRef: Object.freeze({
          kind: "app-data-record" as const,
          id: row.recordRef.id,
          revision: row.revision,
        }),
        revision: row.revision,
        recordFingerprint: stored.value.recordFingerprint,
      }));
    }
    return okApplication(Object.freeze({
      schemaVersion: 1 as const,
      collectionRef: copyRef(commandInput.value.collectionRef),
      importedCount: records.length,
      records: Object.freeze(records),
    }));
  };

  const purgeHeaders: AppDataPortabilityServiceV1["purgeHeaders"] = async (raw) => {
    const commandInput = parsePurge(raw);
    if (commandInput.status === "error") return errorApplication(commandInput.error);
    const collection = await requireReadyMetadataCollection(commandInput.value.collectionRef);
    if (collection.status === "error") return errorApplication(collection.error);
    const liveRef = collection.value.snapshot.collectionRef;
    const maxBatch = Math.min(
      HOST_MAX_PAGE_SIZE,
      collection.value.snapshot.definition.limits.maxBatchMutations,
    );
    if (commandInput.value.records.length > maxBatch) {
      return failInvalid("/records");
    }
    if (fence !== undefined) {
      const writable = await fence.assertWritable(liveRef);
      if (writable.status === "error") return errorApplication(writable.error);
    }
    const loaded: Array<Readonly<{
      record: AppDataPurgeHeadersRecordInputV1;
      stored: StoredEnvelope<AppDataRecordEnvelopeV1> | null;
    }>> = [];
    for (const record of commandInput.value.records) {
      let stored;
      try {
        stored = await store.get({
          owner,
          kind: APP_DATA_RECORD_KIND,
          id: record.recordRef.id,
          codec,
        });
      } catch (error) {
        return errorApplication(mapStoreError(error));
      }
      loaded.push(Object.freeze({ record, stored }));
    }
    const allAbsent = loaded.every((row) => row.stored === null);
    if (!allAbsent) {
      for (const row of loaded) {
        if (row.stored === null) {
          return errorApplication(createAppDataApplicationError("APP_DATA_RECORD_NOT_FOUND"));
        }
        const envelope = row.stored.value;
        if (envelope.collectionRef.id !== commandInput.value.collectionRef.id) {
          return failInvalid("/records");
        }
        if (envelope.ref.revision !== row.record.expectedRevision) {
          return errorApplication(createAppDataApplicationError("APP_DATA_REVISION_CONFLICT", {
            recordRef: copyRef(envelope.ref),
            currentRevision: envelope.ref.revision,
          }));
        }
      }
    }
    const receipts: AppDataPurgeHeadersRecordReceiptV1[] = [];
    for (const record of commandInput.value.records) {
      const expectedRevision = record.expectedRevision;
      const core = Object.freeze({
        owner,
        kind: APP_DATA_RECORD_KIND,
        id: record.recordRef.id,
        expectedRevision,
        value: null,
        codec,
      });
      try {
        await store.commit(Object.freeze({
          ...core,
          idempotencyKey: purgeItemIdempotencyKey(
            commandInput.value.idempotencyKey,
            record.recordRef.id,
          ),
          inputFingerprint: computeAtomicCommitFingerprint(core),
        }));
      } catch (error) {
        return errorApplication(mapPurgeCommitError(error));
      }
      receipts.push(Object.freeze({
        recordRef: Object.freeze({
          kind: "app-data-record" as const,
          id: record.recordRef.id,
          revision: expectedRevision,
        }),
        previousRevision: expectedRevision,
      }));
    }
    return okApplication(Object.freeze({
      schemaVersion: 1 as const,
      collectionRef: copyRef(commandInput.value.collectionRef),
      keyDestroyed: true as const,
      cleanup: "complete" as const,
      purgedCount: receipts.length,
      records: Object.freeze(receipts),
    }));
  };

  return Object.freeze({
    exportInventory,
    importMetadata,
    purgeHeaders,
  });
}
