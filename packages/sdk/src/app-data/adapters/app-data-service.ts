import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import type {
  AtomicCommitRecoveryInput,
  AtomicStorePort,
  StablePage,
  StoreCommit,
  StoreCommitReceipt,
} from "../../kernel/store.js";
import type { ClockPort } from "../../kernel/clock.js";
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
  deepFreeze,
  extraIssuePath,
  failIssue,
  inspectPlainObject,
  ownStringKeys,
  readDataValue,
  remapIssuePath,
  wrapDomain,
  type AppDataDigest,
  type AppDataRevision,
} from "../core/domain/errors.js";
import {
  APP_DATA_SCHEMA_COMPILE_LIMITS_V1,
  type AppDataCollectionApplicationSnapshotV1,
  type AppDataCollectionQueryPortV1,
} from "../core/application/collection-query.js";
import {
  applicationErrorFromDomain,
  applicationResultFromDomain,
  createAppDataApplicationError,
  errorApplication,
  okApplication,
  type AppDataApplicationError,
  type AppDataApplicationErrorCode,
  type AppDataApplicationResult,
} from "../core/application/errors.js";
import {
  APP_DATA_RECORD_KIND,
  computeAppDataRecordQueryFingerprintV1,
  createAppDataRecordEnvelopeCodecV1,
  type AppDataRecordFilterV1,
} from "../core/ports/record-store-codec.js";

export type AppDataRecordApplicationErrorCode = AppDataApplicationErrorCode;

export interface AppDataCompatibilityFencePortV1 {
  assertWritable(
    collectionRef: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<true>>;
}

export interface AppDataRecordServiceDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly collections: AppDataCollectionQueryPortV1;
  readonly fence?: AppDataCompatibilityFencePortV1;
}

export interface AppDataRecordCreateInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly recordId: string;
  readonly metadata: unknown;
  readonly idempotencyKey: string;
}

export interface AppDataRecordUpdateInputV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly metadata: unknown;
  readonly idempotencyKey: string;
}

export interface AppDataRecordDeleteInputV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly idempotencyKey: string;
}

export interface AppDataRecordListInputV1 {
  readonly filter: AppDataRecordFilterV1;
  readonly limit: number;
  readonly cursor?: string;
}

export interface AppDataRecordMutationReceiptV1 {
  readonly envelope: AppDataRecordEnvelopeV1;
  readonly commandFingerprint: AppDataDigest;
}

export type M2AppDataInlineRecoveryV1 = Readonly<{
  schemaVersion: 1;
  operation: "metadata_create" | "metadata_replace" | "delete";
  definitionFingerprint: AppDataDigest;
  expectedEnvelope: AppDataRecordEnvelopeV1;
  commandFingerprint: AppDataDigest;
  atomic: AtomicCommitRecoveryInput;
}>;

export interface AppDataRecordCommitLifecycleObserverV1 {
  observe(event: M2AppDataInlineRecoveryV1): Promise<void>;
}

export interface AppDataRecordServiceV1 {
  create(
    input: AppDataRecordCreateInputV1,
    observer?: AppDataRecordCommitLifecycleObserverV1,
  ): Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>>;
  update(
    input: AppDataRecordUpdateInputV1,
    observer?: AppDataRecordCommitLifecycleObserverV1,
  ): Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>>;
  delete(
    input: AppDataRecordDeleteInputV1,
    observer?: AppDataRecordCommitLifecycleObserverV1,
  ): Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>>;
  get(
    ref: ExactRef<"app-data-record">,
  ): Promise<AppDataApplicationResult<AppDataRecordEnvelopeV1>>;
  list(
    input: AppDataRecordListInputV1,
  ): Promise<AppDataApplicationResult<StablePage<AppDataRecordEnvelopeV1>>>;
}

const FAIL = "APP_DATA_RECORD_INVALID" as const;
const CREATE_KEYS = ["collectionRef", "recordId", "metadata", "idempotencyKey"] as const;
const UPDATE_KEYS = ["recordRef", "expectedRevision", "metadata", "idempotencyKey"] as const;
const DELETE_KEYS = ["recordRef", "expectedRevision", "idempotencyKey"] as const;
const LIST_REQUIRED = ["filter", "limit"] as const;
const LIST_OPTIONAL = ["cursor"] as const;
const FILTER_KEYS = ["schemaVersion", "collectionRef"] as const;
const HOST_MAX_PAGE_SIZE = 200;

type CreateFields = Readonly<{
  collectionRef: ExactRef<"app-data-collection">;
  recordId: string;
  metadata: unknown;
  idempotencyKey: string;
}>;

type UpdateFields = Readonly<{
  recordRef: ExactRef<"app-data-record">;
  expectedRevision: unknown;
  metadata: unknown;
  idempotencyKey: string;
}>;

type DeleteFields = Readonly<{
  recordRef: ExactRef<"app-data-record">;
  expectedRevision: unknown;
  idempotencyKey: string;
}>;

type ListFields = Readonly<{
  filter: AppDataRecordFilterV1;
  limit: unknown;
  cursor?: string;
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
  if (code === "CURSOR_INVALID") {
    return createAppDataApplicationError("APP_DATA_CURSOR_INVALID");
  }
  if (code === "IDEMPOTENCY_CONFLICT") {
    return createAppDataApplicationError("IDEMPOTENCY_CONFLICT");
  }
  throw error;
}

function notFound(): AppDataApplicationResult<never> {
  return errorApplication(createAppDataApplicationError("APP_DATA_RECORD_NOT_FOUND"));
}

function parseRecordRef(
  input: unknown,
): AppDataApplicationResult<ExactRef<"app-data-record">> {
  return applicationResultFromDomain(wrapDomain(FAIL, () => (
    parseExactRef(input, APP_DATA_RECORD_KIND, FAIL, "")
  )));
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

function isPageLimit(value: unknown, maxPageSize: number): value is number {
  return typeof value === "number"
    && Number.isInteger(value)
    && !Object.is(value, -0)
    && value >= 1
    && value <= maxPageSize;
}

function parseCreate(input: unknown): AppDataApplicationResult<CreateFields> {
  const closed = readClosedCommand(input, CREATE_KEYS, []);
  if (closed.status === "error") return errorApplication(closed.error);
  return applicationResultFromDomain(wrapDomain(FAIL, () => {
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
      idempotencyKey,
    });
  }));
}

function parseUpdate(input: unknown): AppDataApplicationResult<UpdateFields> {
  const closed = readClosedCommand(input, UPDATE_KEYS, []);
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
      metadata: readDataValue(objectValue, "metadata", FAIL, "/metadata"),
      idempotencyKey,
    });
  }));
}

function parseDelete(input: unknown): AppDataApplicationResult<DeleteFields> {
  const closed = readClosedCommand(input, DELETE_KEYS, []);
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

function parseList(input: unknown): AppDataApplicationResult<ListFields> {
  const closed = readClosedCommand(input, LIST_REQUIRED, LIST_OPTIONAL);
  if (closed.status === "error") return errorApplication(closed.error);
  const parsed = wrapDomain(FAIL, () => {
    const objectValue = closed.value;
    const keys = ownStringKeys(objectValue, FAIL);
    const filterValue = readDataValue(objectValue, "filter", FAIL, "/filter");
    const filterObject = inspectPlainObject(filterValue, FAIL, "/filter");
    const filterKeys = ownStringKeys(filterObject, FAIL);
    const extras = filterKeys.filter((key) => !FILTER_KEYS.includes(key as typeof FILTER_KEYS[number])).sort();
    if (extras[0] !== undefined) failIssue(FAIL, extraIssuePath("/filter"), "FIELD_INVALID");
    for (const requiredKey of FILTER_KEYS) {
      if (!filterKeys.includes(requiredKey)) {
        failIssue(FAIL, childIssuePath("/filter", requiredKey), "FIELD_INVALID");
      }
    }
    const schemaVersion = readDataValue(filterObject, "schemaVersion", FAIL, "/filter/schemaVersion");
    if (schemaVersion !== 1) failIssue(FAIL, "/filter/schemaVersion");
    return Object.freeze({
      filter: Object.freeze({
        schemaVersion: 1 as const,
        collectionRef: parseExactRef(
          readDataValue(filterObject, "collectionRef", FAIL, "/filter/collectionRef"),
          "app-data-collection",
          FAIL,
          "/filter/collectionRef",
        ),
      }),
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
      filter: parsed.value.filter,
      limit: parsed.value.limit,
      cursor: parsed.value.cursorRaw,
    }));
  }
  return okApplication(Object.freeze({
    filter: parsed.value.filter,
    limit: parsed.value.limit,
  }));
}

export function createAppDataRecordService(
  input: AppDataRecordServiceDepsV1,
): AppDataRecordServiceV1 {
  const owner = input.owner;
  const store = input.store;
  const clock = input.clock;
  const collections = input.collections;
  const fence = input.fence;
  const codec = createAppDataRecordEnvelopeCodecV1();

  async function requireReadyCollection(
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

  async function ensureWritable(
    collectionRef: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<true>> {
    if (fence === undefined) return okApplication(true);
    return fence.assertWritable(collectionRef);
  }

  function prepareEnvelopeCommit(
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
    return Object.freeze({
      commit: Object.freeze({ ...core, idempotencyKey, inputFingerprint }),
      recovery: deepFreeze({
        owner: { ...owner },
        kind: APP_DATA_RECORD_KIND,
        id,
        expectedRevision,
        codecId: codec.codecId,
        codecVersion: codec.codecVersion,
        valueDigest: sha256Digest(codec.encode(envelope)),
        idempotencyKey,
        inputFingerprint,
      }),
    });
  }

  function resolvedReceipt(
    value: unknown,
    prepared: ReturnType<typeof prepareEnvelopeCommit>,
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
      const commit = prepared.commit;
      const recovery = prepared.recovery;
      if (refValues.get("kind") !== commit.kind
        || refValues.get("id") !== commit.id
        || refValues.get("revision") !== commit.expectedRevision + 1
        || values.get("previousRevision") !== commit.expectedRevision
        || values.get("revision") !== commit.expectedRevision + 1
        || values.get("inputFingerprint") !== recovery.inputFingerprint
        || values.get("valueDigest") !== recovery.valueDigest) return undefined;
      return deepFreeze({
        ref: { kind: commit.kind, id: commit.id, revision: commit.expectedRevision + 1 },
        previousRevision: commit.expectedRevision,
        revision: commit.expectedRevision + 1,
        inputFingerprint: recovery.inputFingerprint,
        valueDigest: recovery.valueDigest,
      });
    } catch {
      return undefined;
    }
  }

  async function commitEnvelope(
    operation: M2AppDataInlineRecoveryV1["operation"],
    definitionFingerprint: AppDataDigest,
    envelope: AppDataRecordEnvelopeV1,
    commandFingerprint: AppDataDigest,
    id: string,
    expectedRevision: number,
    idempotencyKey: string,
    observer?: AppDataRecordCommitLifecycleObserverV1,
  ): Promise<AppDataApplicationResult<void>> {
    const prepared = prepareEnvelopeCommit(
      id,
      expectedRevision,
      envelope,
      idempotencyKey,
    );
    const event = deepFreeze({
      schemaVersion: 1 as const,
      operation,
      definitionFingerprint,
      expectedEnvelope: envelope,
      commandFingerprint,
      atomic: prepared.recovery,
    });
    await observer?.observe(event);
    try {
      const receipt = resolvedReceipt(await store.commit(prepared.commit), prepared);
      if (receipt === undefined) {
        return errorApplication(createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED"));
      }
      return okApplication(undefined);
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

  function mutationReceipt(
    envelope: AppDataRecordEnvelopeV1,
    commandFingerprint: AppDataDigest,
  ): AppDataApplicationResult<AppDataRecordMutationReceiptV1> {
    return okApplication(Object.freeze({ envelope, commandFingerprint }));
  }

  const create: AppDataRecordServiceV1["create"] = async (raw, observer) => {
    const commandInput = parseCreate(raw);
    if (commandInput.status === "error") return errorApplication(commandInput.error);
    const collection = await requireReadyCollection(commandInput.value.collectionRef);
    if (collection.status === "error") return errorApplication(collection.error);
    const liveRef = collection.value.snapshot.collectionRef;
    const writable = await ensureWritable(liveRef);
    if (writable.status === "error") return errorApplication(writable.error);
    const definition = collection.value.snapshot.definition;
    const metadata = validateMetadata(commandInput.value.metadata, definition.metadataSchema);
    if (metadata.status === "error") return errorApplication(metadata.error);
    const clockMs = clock.now().wallTimeMs;
    const stored = await loadStored(commandInput.value.recordId);
    if (stored.status === "error") return errorApplication(stored.error);
    const current = stored.value;
    const domainCommand = {
      commandSchemaVersion: 1 as const,
      kind: "create" as const,
      collectionRef: liveRef,
      owner,
      definitionFingerprint: definition.definitionFingerprint,
      recordSchemaVersion: definition.recordSchemaVersion,
      idempotencyKey: commandInput.value.idempotencyKey,
      recordId: commandInput.value.recordId,
      expectedRevision: 0 as const,
      metadata: metadata.value,
      secureBody: Object.freeze({ presence: "absent" as const }),
    };
    // Domain tombstone/quarantine must fail closed. Live present uses Store CAS/idempotency
    // so same-key replay is not hidden by create-on-present.
    if (current !== null && current.state !== "live") {
      const rejected = reduceAppDataRecordV1({
        current: { presence: "present", envelope: current },
        command: domainCommand,
        definition,
        collectionState: collection.value.snapshot.state,
        clockMs,
      });
      if (rejected.status === "error") {
        return errorApplication(applicationErrorFromDomain(rejected.error));
      }
      return failInvalid("");
    }
    const reduced = reduceAppDataRecordV1({
      current: { presence: "absent" },
      command: domainCommand,
      definition,
      collectionState: collection.value.snapshot.state,
      clockMs,
    });
    if (reduced.status === "error") {
      return errorApplication(applicationErrorFromDomain(reduced.error));
    }
    const committed = await commitEnvelope(
      "metadata_create",
      definition.definitionFingerprint,
      reduced.value.next,
      reduced.value.commandFingerprint,
      commandInput.value.recordId,
      0,
      commandInput.value.idempotencyKey,
      observer,
    );
    if (committed.status === "error") return errorApplication(committed.error);
    return mutationReceipt(reduced.value.next, reduced.value.commandFingerprint);
  };

  const update: AppDataRecordServiceV1["update"] = async (raw, observer) => {
    const commandInput = parseUpdate(raw);
    if (commandInput.status === "error") return errorApplication(commandInput.error);
    const stored = await loadStored(commandInput.value.recordRef.id);
    if (stored.status === "error") return errorApplication(stored.error);
    if (stored.value === null) return notFound();
    const visible = inspectVisible(stored.value);
    if (visible.status === "error") return errorApplication(visible.error);
    const collection = await requireReadyCollection(visible.value.collectionRef);
    if (collection.status === "error") return errorApplication(collection.error);
    const definition = collection.value.snapshot.definition;
    if (
      visible.value.state === "live"
      && visible.value.recordSchemaVersion !== definition.recordSchemaVersion
    ) {
      if (visible.value.recordSchemaVersion > definition.recordSchemaVersion) {
        return errorApplication(createAppDataApplicationError("APP_DATA_COLLECTION_INCOMPATIBLE", {
          collectionRef: collection.value.snapshot.collectionRef,
          currentSchemaVersion: visible.value.recordSchemaVersion,
          targetSchemaVersion: definition.recordSchemaVersion,
          currentState: visible.value.state,
        }));
      }
      return errorApplication(createAppDataApplicationError("APP_DATA_MIGRATION_REQUIRED", {
        collectionRef: collection.value.snapshot.collectionRef,
        currentSchemaVersion: visible.value.recordSchemaVersion,
        targetSchemaVersion: definition.recordSchemaVersion,
        currentState: visible.value.state,
      }));
    }
    const writable = await ensureWritable(collection.value.snapshot.collectionRef);
    if (writable.status === "error") return errorApplication(writable.error);
    const metadata = validateMetadata(commandInput.value.metadata, definition.metadataSchema);
    if (metadata.status === "error") return errorApplication(metadata.error);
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
        idempotencyKey: commandInput.value.idempotencyKey,
        recordRef: commandInput.value.recordRef,
        expectedRevision: commandInput.value.expectedRevision,
        metadata: metadata.value,
        secureAction: Object.freeze({ kind: "preserve" as const }),
      },
      definition,
      collectionState: collection.value.snapshot.state,
      clockMs,
    });
    if (reduced.status === "error") {
      return errorApplication(applicationErrorFromDomain(reduced.error));
    }
    const committed = await commitEnvelope(
      "metadata_replace",
      definition.definitionFingerprint,
      reduced.value.next,
      reduced.value.commandFingerprint,
      visible.value.ref.id,
      visible.value.ref.revision,
      commandInput.value.idempotencyKey,
      observer,
    );
    if (committed.status === "error") return errorApplication(committed.error);
    return mutationReceipt(reduced.value.next, reduced.value.commandFingerprint);
  };

  const remove: AppDataRecordServiceV1["delete"] = async (raw, observer) => {
    const commandInput = parseDelete(raw);
    if (commandInput.status === "error") return errorApplication(commandInput.error);
    const stored = await loadStored(commandInput.value.recordRef.id);
    if (stored.status === "error") return errorApplication(stored.error);
    if (stored.value === null) return notFound();
    const visible = inspectVisible(stored.value);
    if (visible.status === "error") return errorApplication(visible.error);
    const collection = await requireReadyCollection(visible.value.collectionRef);
    if (collection.status === "error") return errorApplication(collection.error);
    const definition = collection.value.snapshot.definition;
    if (
      visible.value.state === "live"
      && visible.value.recordSchemaVersion !== definition.recordSchemaVersion
    ) {
      if (visible.value.recordSchemaVersion > definition.recordSchemaVersion) {
        return errorApplication(createAppDataApplicationError("APP_DATA_COLLECTION_INCOMPATIBLE", {
          collectionRef: collection.value.snapshot.collectionRef,
          currentSchemaVersion: visible.value.recordSchemaVersion,
          targetSchemaVersion: definition.recordSchemaVersion,
          currentState: visible.value.state,
        }));
      }
      return errorApplication(createAppDataApplicationError("APP_DATA_MIGRATION_REQUIRED", {
        collectionRef: collection.value.snapshot.collectionRef,
        currentSchemaVersion: visible.value.recordSchemaVersion,
        targetSchemaVersion: definition.recordSchemaVersion,
        currentState: visible.value.state,
      }));
    }
    const writable = await ensureWritable(collection.value.snapshot.collectionRef);
    if (writable.status === "error") return errorApplication(writable.error);
    const clockMs = clock.now().wallTimeMs;
    const reduced = reduceAppDataRecordV1({
      current: { presence: "present", envelope: visible.value },
      command: {
        commandSchemaVersion: 1,
        kind: "delete",
        collectionRef: visible.value.collectionRef,
        owner,
        definitionFingerprint: definition.definitionFingerprint,
        recordSchemaVersion: definition.recordSchemaVersion,
        idempotencyKey: commandInput.value.idempotencyKey,
        recordRef: commandInput.value.recordRef,
        expectedRevision: commandInput.value.expectedRevision,
      },
      definition,
      collectionState: collection.value.snapshot.state,
      clockMs,
    });
    if (reduced.status === "error") {
      return errorApplication(applicationErrorFromDomain(reduced.error));
    }
    const committed = await commitEnvelope(
      "delete",
      definition.definitionFingerprint,
      reduced.value.next,
      reduced.value.commandFingerprint,
      visible.value.ref.id,
      visible.value.ref.revision,
      commandInput.value.idempotencyKey,
      observer,
    );
    if (committed.status === "error") return errorApplication(committed.error);
    return mutationReceipt(reduced.value.next, reduced.value.commandFingerprint);
  };

  const get: AppDataRecordServiceV1["get"] = async (raw) => {
    const ref = parseRecordRef(raw);
    if (ref.status === "error") return errorApplication(ref.error);
    const stored = await loadStored(ref.value.id);
    if (stored.status === "error") return errorApplication(stored.error);
    if (stored.value === null) return notFound();
    const visible = inspectVisible(stored.value);
    if (visible.status === "error") return errorApplication(visible.error);
    if (visible.value.ref.revision !== ref.value.revision) {
      return errorApplication(createAppDataApplicationError("APP_DATA_REVISION_CONFLICT", {
        recordRef: visible.value.ref,
        currentRevision: visible.value.ref.revision,
      }));
    }
    return okApplication(visible.value);
  };

  const list: AppDataRecordServiceV1["list"] = async (raw) => {
    const commandInput = parseList(raw);
    if (commandInput.status === "error") return errorApplication(commandInput.error);
    const collection = await requireReadyCollection(commandInput.value.filter.collectionRef);
    if (collection.status === "error") return errorApplication(collection.error);
    const maxPageSize = Math.min(
      HOST_MAX_PAGE_SIZE,
      collection.value.snapshot.definition.limits.maxPageSize,
    );
    if (!isPageLimit(commandInput.value.limit, maxPageSize)) {
      return failInvalid("/limit");
    }
    const queryFingerprint = computeAppDataRecordQueryFingerprintV1(commandInput.value.filter);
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
      const items: AppDataRecordEnvelopeV1[] = [];
      for (const row of rawPage.items) {
        const inspected = inspectAppDataRecordVisibilityV1(row.value);
        if (inspected.status === "error") {
          if (inspected.error.code === "APP_DATA_RECORD_QUARANTINED") continue;
          return errorApplication(applicationErrorFromDomain(inspected.error));
        }
        if (inspected.value.envelope.collectionRef.id !== commandInput.value.filter.collectionRef.id) {
          continue;
        }
        items.push(inspected.value.envelope);
      }
      if (rawPage.nextCursor !== undefined) {
        return okApplication(Object.freeze({
          items: Object.freeze(items),
          nextCursor: rawPage.nextCursor,
          snapshotDigest: rawPage.snapshotDigest,
        }));
      }
      return okApplication(Object.freeze({
        items: Object.freeze(items),
        snapshotDigest: rawPage.snapshotDigest,
      }));
    } catch (error) {
      return errorApplication(mapStoreError(error));
    }
  };

  return Object.freeze({
    create,
    update,
    delete: remove,
    get,
    list,
  });
}

export type { AppDataRecordFilterV1, AtomicStorePort, ClockPort };
