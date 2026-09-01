import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import type { AtomicStorePort, StoreCommitReceipt } from "../../kernel/store.js";
import type { ClockPort } from "../../kernel/clock.js";
import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { computeAtomicCommitFingerprint } from "../../kernel/atomic-commit-fingerprint.js";
import { validateJsonValueAgainstCompiledSchemaV1 } from "../../function/public/compiled-schema-validation.js";
import { sha256Digest } from "../../kernel/sha256.js";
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
  inspectClosedArray,
  inspectPlainObject,
  ownStringKeys,
  readDataValue,
  remapIssuePath,
  wrapDomain,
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
  type AppDataApplicationResult,
} from "../core/application/errors.js";
import type { AppDataCompatibilityFencePortV1 } from "./app-data-service.js";
import {
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../core/ports/record-store-codec.js";

export type AppDataAtomicBatchCapabilityV1 = "available" | "unavailable";

export interface AppDataAtomicHeaderItemV1 {
  readonly id: string;
  readonly expectedRevision: number;
  readonly value: AppDataRecordEnvelopeV1;
  readonly inputFingerprint: string;
  readonly idempotencyKey: string;
}

export interface AppDataAtomicHeaderBatchV1 {
  readonly owner: OwnerScope;
  readonly items: readonly AppDataAtomicHeaderItemV1[];
}

export type AppDataAtomicHeaderCommitResultV1 =
  | Readonly<{ status: "ok"; items: readonly StoreCommitReceipt[] }>
  | Readonly<{ status: "conflict"; recordId: string; currentRevision: number }>
  | Readonly<{ status: "unknown" }>;

export interface AppDataAtomicHeaderCommitPortV1 {
  readonly capability: AppDataAtomicBatchCapabilityV1;
  commitAtomic(
    input: AppDataAtomicHeaderBatchV1,
  ): Promise<AppDataAtomicHeaderCommitResultV1>;
}

export interface AppDataBatchServiceDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly collections: AppDataCollectionQueryPortV1;
  readonly atomicBatch: AppDataAtomicHeaderCommitPortV1;
  readonly fence?: AppDataCompatibilityFencePortV1;
}

export type AppDataBatchMutationV1 =
  | Readonly<{
      kind: "create";
      recordId: string;
      metadata: unknown;
    }>
  | Readonly<{
      kind: "update";
      recordRef: ExactRef<"app-data-record">;
      expectedRevision: AppDataRevision;
      metadata: unknown;
    }>
  | Readonly<{
      kind: "delete";
      recordRef: ExactRef<"app-data-record">;
      expectedRevision: AppDataRevision;
    }>;

export interface AppDataBatchCommitInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly idempotencyKey: string;
  readonly mutations: readonly AppDataBatchMutationV1[];
}

export interface AppDataAtomicBatchRecordReceiptV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly state: "live" | "tombstone";
  readonly previousRevision: number;
  readonly revision: number;
}

export interface AppDataAtomicBatchReceiptV1 {
  readonly schemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly mutationCount: number;
  readonly records: readonly AppDataAtomicBatchRecordReceiptV1[];
}

export interface AppDataBatchServiceV1 {
  commit(
    input: AppDataBatchCommitInputV1,
  ): Promise<AppDataApplicationResult<AppDataAtomicBatchReceiptV1>>;
}

const FAIL = "APP_DATA_RECORD_INVALID" as const;
const COMMIT_KEYS = ["collectionRef", "idempotencyKey", "mutations"] as const;
const CREATE_MUTATION_KEYS = ["kind", "recordId", "metadata"] as const;
const UPDATE_MUTATION_KEYS = ["kind", "recordRef", "expectedRevision", "metadata"] as const;
const DELETE_MUTATION_KEYS = ["kind", "recordRef", "expectedRevision"] as const;
const ITEM_IDEM_PREFIX = "prologue-app-data-atomic-item-v1\0";
const TEXT_ENCODER = new TextEncoder();

type CommitFields = Readonly<{
  collectionRef: ExactRef<"app-data-collection">;
  idempotencyKey: string;
  mutations: readonly unknown[];
}>;

type ParsedCreate = Readonly<{
  kind: "create";
  recordId: string;
  metadata: unknown;
}>;

type ParsedUpdate = Readonly<{
  kind: "update";
  recordRef: ExactRef<"app-data-record">;
  expectedRevision: unknown;
  metadata: unknown;
}>;

type ParsedDelete = Readonly<{
  kind: "delete";
  recordRef: ExactRef<"app-data-record">;
  expectedRevision: unknown;
}>;

type ParsedMutation = ParsedCreate | ParsedUpdate | ParsedDelete;

type PreparedHeader = Readonly<{
  item: AppDataAtomicHeaderItemV1;
  envelope: AppDataRecordEnvelopeV1;
}>;

type MemoryCrashMode = "none" | "before" | "after";

type MemoryLedgerEntry = Readonly<{
  fingerprint: string;
  receipt: StoreCommitReceipt;
}>;

type MemoryPreview =
  | Readonly<{
      status: "ok";
      rows: readonly Readonly<{
        item: AppDataAtomicHeaderItemV1;
        mode: "write" | "replay";
        receipt?: StoreCommitReceipt;
      }>[];
    }>
  | Readonly<{ status: "conflict"; recordId: string; currentRevision: number }>
  | Readonly<{ status: "idempotency" }>;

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
  parentPath: string,
): AppDataApplicationResult<object> {
  const parsed = wrapDomain(FAIL, () => {
    const objectValue = inspectPlainObject(input, FAIL, parentPath);
    const keys = ownStringKeys(objectValue, FAIL);
    const extras = keys.filter((key) => !required.includes(key)).sort();
    if (extras[0] !== undefined) {
      failIssue(FAIL, extraIssuePath(parentPath), "FIELD_INVALID");
    }
    for (const requiredKey of required) {
      if (!keys.includes(requiredKey)) {
        failIssue(FAIL, childIssuePath(parentPath, requiredKey), "FIELD_INVALID");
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

function mapBatchFault(error: unknown): AppDataApplicationError {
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
  return createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED");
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

function parseCommit(input: unknown): AppDataApplicationResult<CommitFields> {
  const closed = readClosedCommand(input, COMMIT_KEYS, "");
  if (closed.status === "error") return errorApplication(closed.error);
  return applicationResultFromDomain(wrapDomain(FAIL, () => {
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
      mutations: inspectClosedArray(
        readDataValue(objectValue, "mutations", FAIL, "/mutations"),
        FAIL,
        "/mutations",
      ),
    });
  }));
}

function parseMutation(
  input: unknown,
  index: number,
): AppDataApplicationResult<ParsedMutation> {
  const parentPath = childIssuePath("/mutations", String(index));
  const closedObject = applicationResultFromDomain(wrapDomain(FAIL, () => (
    inspectPlainObject(input, FAIL, parentPath)
  )));
  if (closedObject.status === "error") return errorApplication(closedObject.error);
  const kindResult = applicationResultFromDomain(wrapDomain(FAIL, () => {
    const keys = ownStringKeys(closedObject.value, FAIL);
    if (!keys.includes("kind")) failIssue(FAIL, childIssuePath(parentPath, "kind"));
    return readDataValue(closedObject.value, "kind", FAIL, childIssuePath(parentPath, "kind"));
  }));
  if (kindResult.status === "error") return errorApplication(kindResult.error);
  const kind = kindResult.value;
  const required = kind === "create"
    ? CREATE_MUTATION_KEYS
    : kind === "update"
      ? UPDATE_MUTATION_KEYS
      : kind === "delete"
        ? DELETE_MUTATION_KEYS
        : undefined;
  if (required === undefined) return failInvalid(childIssuePath(parentPath, "kind"));
  const closed = readClosedCommand(input, required, parentPath);
  if (closed.status === "error") return errorApplication(closed.error);
  return applicationResultFromDomain(wrapDomain(FAIL, () => {
    const objectValue = closed.value;
    if (kind === "create") {
      const recordId = readDataValue(objectValue, "recordId", FAIL, childIssuePath(parentPath, "recordId"));
      if (typeof recordId !== "string") failIssue(FAIL, childIssuePath(parentPath, "recordId"));
      return Object.freeze({
        kind: "create" as const,
        recordId,
        metadata: readDataValue(objectValue, "metadata", FAIL, childIssuePath(parentPath, "metadata")),
      });
    }
    const recordRef = parseExactRef(
      readDataValue(objectValue, "recordRef", FAIL, childIssuePath(parentPath, "recordRef")),
      APP_DATA_RECORD_KIND,
      FAIL,
      childIssuePath(parentPath, "recordRef"),
    );
    if (kind === "update") {
      return Object.freeze({
        kind: "update" as const,
        recordRef,
        expectedRevision: readDataValue(
          objectValue,
          "expectedRevision",
          FAIL,
          childIssuePath(parentPath, "expectedRevision"),
        ),
        metadata: readDataValue(objectValue, "metadata", FAIL, childIssuePath(parentPath, "metadata")),
      });
    }
    return Object.freeze({
      kind: "delete" as const,
      recordRef,
      expectedRevision: readDataValue(
        objectValue,
        "expectedRevision",
        FAIL,
        childIssuePath(parentPath, "expectedRevision"),
      ),
    });
  }));
}

function peekRecordId(mutation: unknown): string | undefined {
  if (mutation === null || typeof mutation !== "object") return undefined;
  const kind = Reflect.get(mutation, "kind");
  if (kind === "create") {
    const recordId = Reflect.get(mutation, "recordId");
    return typeof recordId === "string" ? recordId : undefined;
  }
  if (kind !== "update" && kind !== "delete") return undefined;
  const recordRef = Reflect.get(mutation, "recordRef");
  if (recordRef === null || typeof recordRef !== "object") return undefined;
  const recordId = Reflect.get(recordRef, "id");
  return typeof recordId === "string" ? recordId : undefined;
}

function mutationRecordId(mutation: ParsedMutation): string {
  return mutation.kind === "create" ? mutation.recordId : mutation.recordRef.id;
}

function copyRecordRef(ref: ExactRef<"app-data-record">): ExactRef<"app-data-record"> {
  return Object.freeze({
    kind: ref.kind,
    id: ref.id,
    revision: ref.revision,
  });
}

function copyCollectionRef(
  ref: ExactRef<"app-data-collection">,
): ExactRef<"app-data-collection"> {
  return Object.freeze({
    kind: ref.kind,
    id: ref.id,
    revision: ref.revision,
  });
}

function receiptState(
  envelope: AppDataRecordEnvelopeV1,
): "live" | "tombstone" {
  return envelope.state === "tombstone" ? "tombstone" : "live";
}

function isolateIdempotencyKey(recordId: string, batchKey: string): string {
  return sha256Digest(TEXT_ENCODER.encode(`${ITEM_IDEM_PREFIX}${recordId}\0${batchKey}`));
}

function memoryLedgerKey(
  owner: OwnerScope,
  recordId: string,
  batchKey: string,
): string {
  return `${owner.appId}\n${owner.ownerSubjectId}\n${recordId}\n${batchKey}`;
}

function isCrashMode(value: unknown): value is MemoryCrashMode {
  return value === "none" || value === "before" || value === "after";
}

export function createAppDataBatchService(
  input: AppDataBatchServiceDepsV1,
): AppDataBatchServiceV1 {
  const owner = input.owner;
  const store = input.store;
  const clock = input.clock;
  const collections = input.collections;
  const atomicBatch = input.atomicBatch;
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

  async function ensureWritable(
    collectionRef: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<true>> {
    if (fence === undefined) return okApplication(true);
    return fence.assertWritable(collectionRef);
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
      const code = errorCodeOf(error);
      if (code === "STORAGE_CORRUPT" || code === "HOST_RESPONSE_INVALID") {
        return errorApplication(createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED"));
      }
      return errorApplication(mapBatchFault(error));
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

  async function prepareMutation(
    mutation: ParsedMutation,
    collection: AppDataCollectionApplicationSnapshotV1,
    idempotencyKey: string,
    clockMs: number,
  ): Promise<AppDataApplicationResult<PreparedHeader>> {
    const definition = collection.snapshot.definition;
    const collectionRef = collection.snapshot.collectionRef;
    const collectionState = collection.snapshot.state;
    if (mutation.kind === "create") {
      const metadata = validateMetadata(mutation.metadata, definition.metadataSchema);
      if (metadata.status === "error") return errorApplication(metadata.error);
      // create always reduces from absent; same-key live replay is Memory CAS/idempotency.
      const reduced = reduceAppDataRecordV1({
        current: { presence: "absent" },
        command: {
          commandSchemaVersion: 1,
          kind: "create",
          collectionRef,
          owner,
          definitionFingerprint: definition.definitionFingerprint,
          recordSchemaVersion: definition.recordSchemaVersion,
          idempotencyKey,
          recordId: mutation.recordId,
          expectedRevision: 0,
          metadata: metadata.value,
          secureBody: Object.freeze({ presence: "absent" as const }),
        },
        definition,
        collectionState,
        clockMs,
      });
      if (reduced.status === "error") {
        return errorApplication(applicationErrorFromDomain(reduced.error));
      }
      const envelope = reduced.value.next;
      const core = Object.freeze({
        owner,
        kind: APP_DATA_RECORD_KIND,
        id: mutation.recordId,
        expectedRevision: 0,
        value: envelope,
        codec,
      });
      return okApplication(Object.freeze({
        envelope,
        item: Object.freeze({
          id: mutation.recordId,
          expectedRevision: 0,
          value: envelope,
          inputFingerprint: computeAtomicCommitFingerprint(core),
          idempotencyKey,
        }),
      }));
    }

    const stored = await loadStored(mutation.recordRef.id);
    if (stored.status === "error") return errorApplication(stored.error);
    if (stored.value === null) {
      return errorApplication(createAppDataApplicationError("APP_DATA_RECORD_NOT_FOUND"));
    }
    const visible = inspectVisible(stored.value);
    if (visible.status === "error") return errorApplication(visible.error);
    if (
      visible.value.state === "live"
      && visible.value.recordSchemaVersion !== definition.recordSchemaVersion
    ) {
      if (visible.value.recordSchemaVersion > definition.recordSchemaVersion) {
        return errorApplication(createAppDataApplicationError("APP_DATA_COLLECTION_INCOMPATIBLE", {
          collectionRef: collection.snapshot.collectionRef,
          currentSchemaVersion: visible.value.recordSchemaVersion,
          targetSchemaVersion: definition.recordSchemaVersion,
          currentState: visible.value.state,
        }));
      }
      return errorApplication(createAppDataApplicationError("APP_DATA_MIGRATION_REQUIRED", {
        collectionRef: collection.snapshot.collectionRef,
        currentSchemaVersion: visible.value.recordSchemaVersion,
        targetSchemaVersion: definition.recordSchemaVersion,
        currentState: visible.value.state,
      }));
    }
    const boundRef = visible.value.collectionRef;
    if (mutation.kind === "update") {
      const metadata = validateMetadata(mutation.metadata, definition.metadataSchema);
      if (metadata.status === "error") return errorApplication(metadata.error);
      const reduced = reduceAppDataRecordV1({
        current: { presence: "present", envelope: visible.value },
        command: {
          commandSchemaVersion: 1,
          kind: "update",
          collectionRef: boundRef,
          owner,
          definitionFingerprint: definition.definitionFingerprint,
          recordSchemaVersion: definition.recordSchemaVersion,
          idempotencyKey,
          recordRef: mutation.recordRef,
          expectedRevision: mutation.expectedRevision,
          metadata: metadata.value,
          secureAction: Object.freeze({ kind: "preserve" as const }),
        },
        definition,
        collectionState,
        clockMs,
      });
      if (reduced.status === "error") {
        return errorApplication(applicationErrorFromDomain(reduced.error));
      }
      const envelope = reduced.value.next;
      const expectedRevision = visible.value.ref.revision;
      const core = Object.freeze({
        owner,
        kind: APP_DATA_RECORD_KIND,
        id: visible.value.ref.id,
        expectedRevision,
        value: envelope,
        codec,
      });
      return okApplication(Object.freeze({
        envelope,
        item: Object.freeze({
          id: visible.value.ref.id,
          expectedRevision,
          value: envelope,
          inputFingerprint: computeAtomicCommitFingerprint(core),
          idempotencyKey,
        }),
      }));
    }

    const reduced = reduceAppDataRecordV1({
      current: { presence: "present", envelope: visible.value },
      command: {
        commandSchemaVersion: 1,
        kind: "delete",
        collectionRef: boundRef,
        owner,
        definitionFingerprint: definition.definitionFingerprint,
        recordSchemaVersion: definition.recordSchemaVersion,
        idempotencyKey,
        recordRef: mutation.recordRef,
        expectedRevision: mutation.expectedRevision,
      },
      definition,
      collectionState,
      clockMs,
    });
    if (reduced.status === "error") {
      return errorApplication(applicationErrorFromDomain(reduced.error));
    }
    const envelope = reduced.value.next;
    const expectedRevision = visible.value.ref.revision;
    const core = Object.freeze({
      owner,
      kind: APP_DATA_RECORD_KIND,
      id: visible.value.ref.id,
      expectedRevision,
      value: envelope,
      codec,
    });
    return okApplication(Object.freeze({
      envelope,
      item: Object.freeze({
        id: visible.value.ref.id,
        expectedRevision,
        value: envelope,
        inputFingerprint: computeAtomicCommitFingerprint(core),
        idempotencyKey,
      }),
    }));
  }

  const commit: AppDataBatchServiceV1["commit"] = async (raw) => {
    const commandInput = parseCommit(raw);
    if (commandInput.status === "error") return errorApplication(commandInput.error);
    const collection = await requireReadyCollection(commandInput.value.collectionRef);
    if (collection.status === "error") return errorApplication(collection.error);
    const liveRef = collection.value.snapshot.collectionRef;
    const mutations = commandInput.value.mutations;
    const maxBatchMutations = collection.value.snapshot.definition.limits.maxBatchMutations;
    if (mutations.length < 1 || mutations.length > maxBatchMutations) {
      return failInvalid("/mutations");
    }
    const seenIds = new Set<string>();
    for (const mutation of mutations) {
      const recordId = peekRecordId(mutation);
      if (recordId === undefined) continue;
      if (seenIds.has(recordId)) return failInvalid("/mutations");
      seenIds.add(recordId);
    }
    const parsedMutations: ParsedMutation[] = [];
    for (let index = 0; index < mutations.length; index += 1) {
      const parsed = parseMutation(mutations[index], index);
      if (parsed.status === "error") return errorApplication(parsed.error);
      parsedMutations.push(parsed.value);
    }
    const uniqueIds = new Set(parsedMutations.map(mutationRecordId));
    if (uniqueIds.size !== parsedMutations.length) {
      return failInvalid("/mutations");
    }
    const clockMs = clock.now().wallTimeMs;
    const prepared: PreparedHeader[] = [];
    for (const mutation of parsedMutations) {
      const next = await prepareMutation(
        mutation,
        collection.value,
        commandInput.value.idempotencyKey,
        clockMs,
      );
      if (next.status === "error") return errorApplication(next.error);
      prepared.push(next.value);
    }
    const writable = await ensureWritable(liveRef);
    if (writable.status === "error") return errorApplication(writable.error);
    if (atomicBatch.capability !== "available") {
      return errorApplication(createAppDataApplicationError("APP_DATA_BATCH_UNSUPPORTED"));
    }
    let atomicResult: AppDataAtomicHeaderCommitResultV1;
    try {
      atomicResult = await atomicBatch.commitAtomic(Object.freeze({
        owner,
        items: Object.freeze(prepared.map((row) => row.item)),
      }));
    } catch (error) {
      return errorApplication(mapBatchFault(error));
    }
    if (atomicResult.status === "unknown") {
      return errorApplication(createAppDataApplicationError("APP_DATA_RECONCILIATION_REQUIRED"));
    }
    if (atomicResult.status === "conflict") {
      return errorApplication(createAppDataApplicationError("APP_DATA_REVISION_CONFLICT", {
        currentRevision: atomicResult.currentRevision,
      }));
    }
    const records = prepared.map((row, index) => {
      const receipt = atomicResult.items[index];
      const revision = receipt?.revision ?? row.envelope.ref.revision;
      return Object.freeze({
        recordRef: copyRecordRef(row.envelope.ref),
        state: receiptState(row.envelope),
        previousRevision: receipt?.previousRevision ?? row.item.expectedRevision,
        revision,
      });
    });
    return okApplication(Object.freeze({
      schemaVersion: 1 as const,
      collectionRef: copyCollectionRef(liveRef),
      mutationCount: commandInput.value.mutations.length,
      records: Object.freeze(records),
    }));
  };

  return Object.freeze({ commit });
}

export function createMemoryAppDataAtomicHeaderCommit(input: {
  readonly store: AtomicStorePort;
  readonly capability: AppDataAtomicBatchCapabilityV1;
  readonly crash?: "none" | "before" | "after";
}): AppDataAtomicHeaderCommitPortV1 {
  const store = input.store;
  const capability = input.capability;
  const crashInput = input.crash ?? "none";
  if (capability !== "available" && capability !== "unavailable") {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  if (!isCrashMode(crashInput)) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const crash = crashInput;
  const codec = createAppDataRecordEnvelopeCodecV1();
  const ledger = new Map<string, MemoryLedgerEntry>();
  let queue: Promise<void> = Promise.resolve();

  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = queue.then(work, work);
    queue = run.then(() => undefined, () => undefined);
    return run;
  }

  async function previewItems(
    owner: OwnerScope,
    items: readonly AppDataAtomicHeaderItemV1[],
  ): Promise<MemoryPreview> {
    const rows: Array<{
      item: AppDataAtomicHeaderItemV1;
      mode: "write" | "replay";
      receipt?: StoreCommitReceipt;
    }> = [];
    for (const item of items) {
      const retained = ledger.get(memoryLedgerKey(owner, item.id, item.idempotencyKey));
      if (retained !== undefined) {
        if (retained.fingerprint !== item.inputFingerprint) {
          return Object.freeze({ status: "idempotency" as const });
        }
        rows.push({ item, mode: "replay", receipt: retained.receipt });
        continue;
      }
      const stored = await store.get({
        owner,
        kind: APP_DATA_RECORD_KIND,
        id: item.id,
        codec,
      });
      const currentRevision = stored === null ? 0 : stored.ref.revision;
      if (item.expectedRevision !== currentRevision) {
        return Object.freeze({
          status: "conflict" as const,
          recordId: item.id,
          currentRevision,
        });
      }
      rows.push({ item, mode: "write" });
    }
    return Object.freeze({ status: "ok" as const, rows: Object.freeze(rows) });
  }

  async function writeItem(
    owner: OwnerScope,
    item: AppDataAtomicHeaderItemV1,
  ): Promise<StoreCommitReceipt> {
    const core = Object.freeze({
      owner,
      kind: APP_DATA_RECORD_KIND,
      id: item.id,
      expectedRevision: item.expectedRevision,
      value: item.value,
      codec,
    });
    const receipt = await store.commit(Object.freeze({
      ...core,
      idempotencyKey: isolateIdempotencyKey(item.id, item.idempotencyKey),
      inputFingerprint: item.inputFingerprint,
    }));
    ledger.set(
      memoryLedgerKey(owner, item.id, item.idempotencyKey),
      Object.freeze({ fingerprint: item.inputFingerprint, receipt }),
    );
    return receipt;
  }

  async function commitAtomicSerialized(
    batch: AppDataAtomicHeaderBatchV1,
  ): Promise<AppDataAtomicHeaderCommitResultV1> {
    if (crash === "before") {
      return Object.freeze({ status: "unknown" });
    }
    const preview = await previewItems(batch.owner, batch.items);
    if (preview.status === "idempotency") {
      throw createRuntimeHostError("IDEMPOTENCY_CONFLICT");
    }
    if (preview.status === "conflict") {
      return Object.freeze({
        status: "conflict",
        recordId: preview.recordId,
        currentRevision: preview.currentRevision,
      });
    }
    if (crash === "after") {
      for (const row of preview.rows) {
        await writeItem(batch.owner, row.item);
      }
      return Object.freeze({ status: "unknown" });
    }
    const receipts: StoreCommitReceipt[] = [];
    for (const row of preview.rows) {
      if (row.mode === "replay" && row.receipt !== undefined) {
        receipts.push(row.receipt);
        continue;
      }
      receipts.push(await writeItem(batch.owner, row.item));
    }
    return Object.freeze({
      status: "ok",
      items: Object.freeze(receipts),
    });
  }

  return Object.freeze({
    capability,
    commitAtomic(batch: AppDataAtomicHeaderBatchV1): Promise<AppDataAtomicHeaderCommitResultV1> {
      return enqueue(() => commitAtomicSerialized(batch));
    },
  });
}
