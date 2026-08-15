import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import type { AtomicStorePort, ClockPort } from "../../host/contract.js";
import { computeAtomicCommitFingerprint } from "../../storage/atomic-store.js";
import { validateJsonValueAgainstCompiledSchemaV1 } from "../../function/domain/compiled-schema-validation.js";
import { parseExactRef, ownersEqual } from "../domain/collection.js";
import {
  reduceAppDataRecordV1,
  type AppDataRecordEnvelopeV1,
  type AppDataQuarantinedRecordEnvelopeV1,
} from "../domain/record.js";
import type { CanonicalAppDataCollectionDefinitionV1 } from "../domain/collection.js";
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
} from "../domain/errors.js";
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
} from "./errors.js";
import {
  APP_DATA_RECORD_KIND,
  computeAppDataRecordQueryFingerprintV1,
  createAppDataRecordEnvelopeCodecV1,
} from "./record-store-codec.js";

export type AppDataCompatibilityV1 = "ok" | "migration_required" | "incompatible";

export type AppDataScanClassV1 = "healthy" | "isolated" | "corrupt" | "older" | "newer";

export interface AppDataCompatibilityScanInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly limit: number;
  readonly cursor?: string;
}

export interface AppDataCompatibilityScanReceiptV1 {
  readonly schemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly compatibility: AppDataCompatibilityV1;
  readonly healthyCount: number;
  readonly isolatedCount: number;
  readonly corruptCount: number;
  readonly olderCount: number;
  readonly newerCount: number;
}

export interface AppDataIsolateInputV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly idempotencyKey: string;
}

export interface AppDataIsolateReceiptV1 {
  readonly schemaVersion: 1;
  readonly recordRef: ExactRef<"app-data-record">;
  readonly state: "quarantined";
  readonly previousRevision: number;
  readonly revision: number;
  readonly issues: readonly Readonly<{ code: string; path: string }>[];
}

export interface AppDataCompatibilityServiceDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly collections: Pick<AppDataCollectionRegistryServiceV1, "get" | "inspect">;
}

export interface AppDataCompatibilityServiceV1 {
  scan(
    input: AppDataCompatibilityScanInputV1,
  ): Promise<AppDataApplicationResult<AppDataCompatibilityScanReceiptV1>>;
  isolate(
    input: AppDataIsolateInputV1,
  ): Promise<AppDataApplicationResult<AppDataIsolateReceiptV1>>;
}

const FAIL = "APP_DATA_RECORD_INVALID" as const;
const SCAN_REQUIRED = ["collectionRef", "limit"] as const;
const SCAN_OPTIONAL = ["cursor"] as const;
const ISOLATE_KEYS = ["recordRef", "expectedRevision", "idempotencyKey"] as const;
const HOST_MAX_PAGE_SIZE = 200;

type ScanFields = Readonly<{
  collectionRef: ExactRef<"app-data-collection">;
  limit: unknown;
  cursor?: string;
}>;

type IsolateFields = Readonly<{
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

function copyRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({
    kind: ref.kind,
    id: ref.id,
    revision: ref.revision,
  });
}

function isPageLimit(value: unknown, maxPageSize: number): value is number {
  return typeof value === "number"
    && Number.isInteger(value)
    && !Object.is(value, -0)
    && value >= 1
    && value <= maxPageSize;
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

function validateMetadataInstance(
  value: unknown,
  schema: unknown,
): AppDataApplicationResult<true> {
  try {
    const receipt = validateJsonValueAgainstCompiledSchemaV1({
      value,
      schema,
      limits: APP_DATA_SCHEMA_COMPILE_LIMITS_V1,
    });
    if (receipt.status === "invalid") {
      return failInvalid("");
    }
    return okApplication(true);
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

function mapScanStoreError(error: unknown): AppDataApplicationError {
  const code = errorCodeOf(error);
  if (code === "CURSOR_INVALID") {
    return createAppDataApplicationError("APP_DATA_CURSOR_INVALID");
  }
  return createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED");
}

function mapIsolateStoreError(error: unknown): AppDataApplicationError {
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
  if (code === "IDEMPOTENCY_CONFLICT") {
    return createAppDataApplicationError("IDEMPOTENCY_CONFLICT");
  }
  if (code === "CURSOR_INVALID") {
    return createAppDataApplicationError("APP_DATA_CURSOR_INVALID");
  }
  if (code === "NOT_FOUND") {
    return createAppDataApplicationError("APP_DATA_RECORD_NOT_FOUND");
  }
  return createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED");
}

function notFound(): AppDataApplicationResult<never> {
  return errorApplication(createAppDataApplicationError("APP_DATA_RECORD_NOT_FOUND"));
}

function parseScan(input: unknown): AppDataApplicationResult<ScanFields> {
  const closed = readClosedCommand(input, SCAN_REQUIRED, SCAN_OPTIONAL);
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

function parseIsolate(input: unknown): AppDataApplicationResult<IsolateFields> {
  const closed = readClosedCommand(input, ISOLATE_KEYS, []);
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

function classifyLive(
  envelope: Extract<AppDataRecordEnvelopeV1, { state: "live" }>,
  definition: CanonicalAppDataCollectionDefinitionV1,
): AppDataApplicationResult<AppDataScanClassV1> {
  if (envelope.recordSchemaVersion > definition.recordSchemaVersion) {
    return okApplication("newer");
  }
  if (envelope.recordSchemaVersion < definition.recordSchemaVersion) {
    return okApplication("older");
  }
  if (envelope.definitionFingerprint !== definition.definitionFingerprint) {
    return okApplication("corrupt");
  }
  const metadata = validateMetadataInstance(envelope.metadata, definition.metadataSchema);
  if (metadata.status === "error") {
    if (metadata.error.code === "APP_DATA_COLLECTION_INVALID") {
      return errorApplication(metadata.error);
    }
    return okApplication("corrupt");
  }
  return okApplication("healthy");
}

function classifyEnvelope(
  envelope: AppDataRecordEnvelopeV1,
  definition: CanonicalAppDataCollectionDefinitionV1,
): AppDataApplicationResult<AppDataScanClassV1> {
  if (envelope.state === "quarantined") return okApplication("isolated");
  if (envelope.state === "tombstone") return okApplication("healthy");
  return classifyLive(envelope, definition);
}

function isolateIssues(
  envelope: Extract<AppDataRecordEnvelopeV1, { state: "live" }>,
  definition: CanonicalAppDataCollectionDefinitionV1,
): readonly Readonly<{ code: string; path: string }>[] {
  if (envelope.definitionFingerprint !== definition.definitionFingerprint) {
    return Object.freeze([
      Object.freeze({
        code: "DEFINITION_FINGERPRINT_MISMATCH",
        path: "/definitionFingerprint",
      }),
    ]);
  }
  return Object.freeze([
    Object.freeze({
      code: "METADATA_INVALID",
      path: "/<redacted>",
    }),
  ]);
}

function isolateReceiptFrom(
  envelope: AppDataQuarantinedRecordEnvelopeV1,
): AppDataIsolateReceiptV1 {
  const previousRevision = envelope.lastValidLive.presence === "present"
    ? envelope.lastValidLive.ref.revision
    : 0;
  return Object.freeze({
    schemaVersion: 1 as const,
    recordRef: copyRef(envelope.ref),
    state: "quarantined" as const,
    previousRevision,
    revision: envelope.ref.revision,
    issues: Object.freeze(envelope.issues.map((issue) => (
      Object.freeze({ code: issue.code, path: issue.path })
    ))),
  });
}

function scanReceipt(
  collectionRef: ExactRef<"app-data-collection">,
  counts: Readonly<{
    healthyCount: number;
    isolatedCount: number;
    corruptCount: number;
    olderCount: number;
    newerCount: number;
  }>,
): AppDataCompatibilityScanReceiptV1 {
  const compatibility: AppDataCompatibilityV1 = counts.newerCount > 0
    ? "incompatible"
    : counts.olderCount > 0
      ? "migration_required"
      : "ok";
  return Object.freeze({
    schemaVersion: 1 as const,
    collectionRef: copyRef(collectionRef),
    compatibility,
    healthyCount: counts.healthyCount,
    isolatedCount: counts.isolatedCount,
    corruptCount: counts.corruptCount,
    olderCount: counts.olderCount,
    newerCount: counts.newerCount,
  });
}

export function createAppDataCompatibilityService(
  input: AppDataCompatibilityServiceDepsV1,
): AppDataCompatibilityServiceV1 {
  const owner = input.owner;
  const store = input.store;
  const clock = input.clock;
  const collections = input.collections;
  const codec = createAppDataRecordEnvelopeCodecV1();
  void input.runtimeInstanceId;

  async function requireReadyMetadataCollection(
    collectionRef: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>> {
    const current = await collections.get(collectionRef);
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
      return errorApplication(mapIsolateStoreError(error));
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
      return errorApplication(mapIsolateStoreError(error));
    }
  }

  const scan: AppDataCompatibilityServiceV1["scan"] = async (raw) => {
    const commandInput = parseScan(raw);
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
      const counts = {
        healthyCount: 0,
        isolatedCount: 0,
        corruptCount: 0,
        olderCount: 0,
        newerCount: 0,
      };
      for (const row of rawPage.items) {
        const envelope = row.value;
        if (envelope.collectionRef.id !== commandInput.value.collectionRef.id) {
          continue;
        }
        const classified = classifyEnvelope(envelope, definition);
        if (classified.status === "error") return errorApplication(classified.error);
        if (classified.value === "healthy") counts.healthyCount += 1;
        else if (classified.value === "isolated") counts.isolatedCount += 1;
        else if (classified.value === "corrupt") counts.corruptCount += 1;
        else if (classified.value === "older") counts.olderCount += 1;
        else counts.newerCount += 1;
      }
      return okApplication(scanReceipt(commandInput.value.collectionRef, counts));
    } catch (error) {
      return errorApplication(mapScanStoreError(error));
    }
  };

  const isolate: AppDataCompatibilityServiceV1["isolate"] = async (raw) => {
    const commandInput = parseIsolate(raw);
    if (commandInput.status === "error") return errorApplication(commandInput.error);
    const stored = await loadStored(commandInput.value.recordRef.id);
    if (stored.status === "error") return errorApplication(stored.error);
    if (stored.value === null) return notFound();
    const envelope = stored.value;
    if (!ownersEqual(owner, envelope.owner)) return notFound();
    const collection = await requireReadyMetadataCollection(envelope.collectionRef);
    if (collection.status === "error") return errorApplication(collection.error);
    const definition = collection.value.snapshot.definition;
    if (definition.quarantinePolicy === "fail_collection") {
      return errorApplication(createAppDataApplicationError("APP_DATA_COLLECTION_INCOMPATIBLE", {
        collectionRef: collection.value.snapshot.collectionRef,
        currentState: collection.value.snapshot.state,
      }));
    }
    if (envelope.state === "quarantined") {
      const expectedRevision = envelope.lastValidLive.presence === "present"
        ? envelope.lastValidLive.ref.revision
        : envelope.ref.revision;
      const replayed = await commitEnvelope(
        envelope.ref.id,
        expectedRevision,
        envelope,
        commandInput.value.idempotencyKey,
      );
      if (replayed.status === "error") return errorApplication(replayed.error);
      return okApplication(isolateReceiptFrom(envelope));
    }
    if (envelope.state !== "live") {
      return failInvalid("");
    }
    if (envelope.recordSchemaVersion !== definition.recordSchemaVersion) {
      if (envelope.recordSchemaVersion > definition.recordSchemaVersion) {
        return errorApplication(createAppDataApplicationError("APP_DATA_COLLECTION_INCOMPATIBLE", {
          collectionRef: collection.value.snapshot.collectionRef,
          currentSchemaVersion: envelope.recordSchemaVersion,
          targetSchemaVersion: definition.recordSchemaVersion,
          currentState: envelope.state,
        }));
      }
      return errorApplication(createAppDataApplicationError("APP_DATA_MIGRATION_REQUIRED", {
        collectionRef: collection.value.snapshot.collectionRef,
        currentSchemaVersion: envelope.recordSchemaVersion,
        targetSchemaVersion: definition.recordSchemaVersion,
        currentState: envelope.state,
      }));
    }
    const classified = classifyLive(envelope, definition);
    if (classified.status === "error") return errorApplication(classified.error);
    if (classified.value !== "corrupt") {
      return failInvalid("");
    }
    if (commandInput.value.expectedRevision !== envelope.ref.revision) {
      return errorApplication(createAppDataApplicationError("APP_DATA_REVISION_CONFLICT", {
        recordRef: copyRef(envelope.ref),
        currentRevision: envelope.ref.revision,
      }));
    }
    const clockMs = clock.now().wallTimeMs;
    const reduced = reduceAppDataRecordV1({
      current: { presence: "present", envelope },
      command: {
        commandSchemaVersion: 1,
        kind: "quarantine",
        collectionRef: envelope.collectionRef,
        owner,
        definitionFingerprint: definition.definitionFingerprint,
        recordSchemaVersion: definition.recordSchemaVersion,
        idempotencyKey: commandInput.value.idempotencyKey,
        recordRef: commandInput.value.recordRef,
        expectedRevision: commandInput.value.expectedRevision,
        sourceValueDigest: envelope.recordFingerprint,
        issues: isolateIssues(envelope, definition),
      },
      definition,
      collectionState: collection.value.snapshot.state,
      clockMs,
    });
    if (reduced.status === "error") {
      return errorApplication(applicationErrorFromDomain(reduced.error));
    }
    if (reduced.value.next.state !== "quarantined") {
      return failInvalid("");
    }
    const committed = await commitEnvelope(
      envelope.ref.id,
      envelope.ref.revision,
      reduced.value.next,
      commandInput.value.idempotencyKey,
    );
    if (committed.status === "error") return errorApplication(committed.error);
    return okApplication(isolateReceiptFrom(reduced.value.next));
  };

  return Object.freeze({
    scan,
    isolate,
  });
}
