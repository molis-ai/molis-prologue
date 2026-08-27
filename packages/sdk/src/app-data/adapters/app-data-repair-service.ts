import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import type { AtomicStorePort } from "../../kernel/store.js";
import type { ClockPort } from "../../kernel/clock.js";
import { computeAtomicCommitFingerprint } from "../../kernel/atomic-commit-fingerprint.js";
import { validateJsonValueAgainstCompiledSchemaV1 } from "../../function/public/compiled-schema-validation.js";
import { ownersEqual, parseExactRef } from "../core/domain/collection.js";
import { canonicalizeAppDataRecordCommandV1 } from "../core/domain/commands.js";
import {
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
import {
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../core/ports/record-store-codec.js";
import type { AppDataRecordMutationReceiptV1 } from "./app-data-service.js";

export interface AppDataRepairInputV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly metadata: unknown;
  readonly idempotencyKey: string;
}

export interface AppDataRepairServiceDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly collections: AppDataCollectionQueryPortV1;
}

export interface AppDataRepairServiceV1 {
  repair(
    input: AppDataRepairInputV1,
  ): Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>>;
}

const FAIL = "APP_DATA_RECORD_INVALID" as const;
const REPAIR_KEYS = ["recordRef", "expectedRevision", "metadata", "idempotencyKey"] as const;

type RepairFields = Readonly<{
  recordRef: ExactRef<"app-data-record">;
  expectedRevision: unknown;
  metadata: unknown;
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
  throw error;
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

function parseRepair(input: unknown): AppDataApplicationResult<RepairFields> {
  const closed = readClosedCommand(input, REPAIR_KEYS);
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

function repairCommand(
  owner: OwnerScope,
  envelope: AppDataRecordEnvelopeV1,
  definitionFingerprint: AppDataRecordEnvelopeV1["definitionFingerprint"],
  recordSchemaVersion: AppDataRecordEnvelopeV1["recordSchemaVersion"],
  fields: RepairFields,
  metadata: unknown,
): unknown {
  return {
    commandSchemaVersion: 1,
    kind: "repair",
    collectionRef: envelope.collectionRef,
    owner,
    definitionFingerprint,
    recordSchemaVersion,
    idempotencyKey: fields.idempotencyKey,
    recordRef: fields.recordRef,
    expectedRevision: fields.expectedRevision,
    metadata,
    secureBody: Object.freeze({ presence: "absent" as const }),
  };
}

export function createAppDataRepairService(
  input: AppDataRepairServiceDepsV1,
): AppDataRepairServiceV1 {
  const owner = input.owner;
  const store = input.store;
  const clock = input.clock;
  const collections = input.collections;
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

  function mutationReceipt(
    envelope: AppDataRecordEnvelopeV1,
    commandFingerprint: AppDataRecordMutationReceiptV1["commandFingerprint"],
  ): AppDataApplicationResult<AppDataRecordMutationReceiptV1> {
    return okApplication(Object.freeze({ envelope, commandFingerprint }));
  }

  async function replayCompletedRepair(
    envelope: Extract<AppDataRecordEnvelopeV1, { state: "live" }>,
    fields: RepairFields,
  ): Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>> {
    // Same-key replay of a completed repair commits the retained live envelope
    // at the previous CAS revision, matching 003 store idempotency.
    if (fields.expectedRevision !== envelope.ref.revision - 1) {
      return failInvalid("");
    }
    const canonical = canonicalizeAppDataRecordCommandV1(repairCommand(
      owner,
      envelope,
      envelope.definitionFingerprint,
      envelope.recordSchemaVersion,
      fields,
      fields.metadata,
    ));
    if (canonical.status === "error") return failInvalid("");
    const committed = await commitEnvelope(
      envelope.ref.id,
      envelope.ref.revision - 1,
      envelope,
      fields.idempotencyKey,
    );
    if (committed.status !== "ok") return failInvalid("");
    return mutationReceipt(envelope, canonical.value.commandFingerprint);
  }

  const repair: AppDataRepairServiceV1["repair"] = async (raw) => {
    const commandInput = parseRepair(raw);
    if (commandInput.status === "error") return errorApplication(commandInput.error);
    const stored = await loadStored(commandInput.value.recordRef.id);
    if (stored.status === "error") return errorApplication(stored.error);
    if (stored.value === null) return notFound();
    const envelope = stored.value;
    if (!ownersEqual(owner, envelope.owner)) return notFound();
    if (envelope.state !== "quarantined") {
      if (envelope.state === "live") {
        return replayCompletedRepair(envelope, commandInput.value);
      }
      return failInvalid("");
    }
    const collection = await requireReadyMetadataCollection(envelope.collectionRef);
    if (collection.status === "error") return errorApplication(collection.error);
    const definition = collection.value.snapshot.definition;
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
    const metadata = validateMetadata(commandInput.value.metadata, definition.metadataSchema);
    if (metadata.status === "error") return errorApplication(metadata.error);
    const clockMs = clock.now().wallTimeMs;
    const reduced = reduceAppDataRecordV1({
      current: { presence: "present", envelope },
      command: repairCommand(
        owner,
        envelope,
        definition.definitionFingerprint,
        definition.recordSchemaVersion,
        commandInput.value,
        metadata.value,
      ),
      definition,
      collectionState: collection.value.snapshot.state,
      clockMs,
    });
    if (reduced.status === "error") {
      return errorApplication(applicationErrorFromDomain(reduced.error));
    }
    const committed = await commitEnvelope(
      envelope.ref.id,
      envelope.ref.revision,
      reduced.value.next,
      commandInput.value.idempotencyKey,
    );
    if (committed.status === "error") return errorApplication(committed.error);
    return mutationReceipt(reduced.value.next, reduced.value.commandFingerprint);
  };

  return Object.freeze({
    repair,
  });
}
