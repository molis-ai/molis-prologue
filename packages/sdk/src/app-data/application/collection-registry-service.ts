import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import type { AtomicStorePort, ClockPort, StablePage } from "../../kernel/store.js";
import { compileJsonSchemaV1, type JsonSchema } from "../../function/public/contract.js";
import { createAdminError } from "../../kernel/admin/errors.js";
import type { AdminMutationDigest } from "../../kernel/admin/commands.js";
import type { AdminSnapshot } from "../../kernel/admin/snapshot.js";
import type {
  AttachmentInput,
  ExecutableAttachmentDescriptor,
  ExecutableAttachmentRegistry,
} from "../../kernel/admin/attachment-registry.js";
import { sha256Digest } from "../../kernel/sha256.js";
import type { AdminStoredRecord } from "../../kernel/admin/stored-record.js";
import {
  APP_DATA_COLLECTION_KIND,
  canonicalizeAppDataCollectionAdminDefinition,
  computeAppDataCollectionChangedFieldsDigest,
  createAppDataCollectionAdminKernel,
  createAppDataCollectionDefinitionCodec,
  type AppDataCollectionAdminKernelV1,
  type AppDataCollectionCallbackV1,
  type AppDataCollectionFilterV1,
  type AppDataCollectionRegistryDepsV1,
  type AppDataCollectionSummaryV1,
} from "../ports/admin-registration.js";
import {
  concatBytes,
  createRegisteredAppDataCollectionSnapshotV1,
  ownersEqual,
  parseExactRef,
  projectAppDataCollectionAdminStateV1,
  reduceAppDataCollectionStateV1,
  refsEqual,
  validateCanonicalAppDataCollectionDefinitionV1,
  type AppDataCollectionStateSnapshotV1,
  type CanonicalAppDataCollectionDefinitionV1,
  type CompiledJsonSchemaV1,
} from "../domain/collection.js";
import {
  childIssuePath,
  extraIssuePath,
  inspectClosedArray,
  inspectPlainObject,
  ownStringKeys,
  readDataValue,
  remapIssuePath,
  wrapDomain,
  type AppDataClass,
  type AppDataDigest,
  type AppDataPresence,
  type AppDataQuarantinePolicy,
  type AppDataRevision,
  type AppDataSchemaVersion,
} from "../domain/errors.js";
import type { AppDataExecutableProtocolV1, AppDataMigrationStepV1 } from "../domain/collection.js";
import {
  applicationErrorFromDomain,
  applicationResultFromDomain,
  createAppDataApplicationError,
  errorApplication,
  okApplication,
  type AppDataApplicationError,
  type AppDataApplicationResult,
} from "./errors.js";

export const APP_DATA_SCHEMA_COMPILE_LIMITS_V1 = Object.freeze({
  maxSchemaBytes: 262144,
  maxSchemaDepth: 64,
  maxSchemaNodes: 4096,
  maxSchemaProperties: 4096,
  maxValueBytes: 262144,
  maxDepth: 64,
  maxNodes: 4096,
  maxObjectProperties: 4096,
  maxArrayItems: 4096,
  maxStringUtf8Bytes: 262144,
  maxIssues: 16,
});

const UPDATE_PAYLOAD_PREFIX = "prologue-app-data-collection-admin-update-payload-v1\0";
const TEXT_ENCODER = new TextEncoder();
const FAIL = "APP_DATA_COLLECTION_INVALID" as const;
const KIND = APP_DATA_COLLECTION_KIND;

const REGISTER_REQUIRED = [
  "collectionId",
  "recordSchemaVersion",
  "migrationBaseSchemaVersion",
  "dataClass",
  "metadataSchema",
  "secureBodySchema",
  "validator",
  "migrationChain",
  "limits",
  "retention",
  "quarantinePolicy",
  "idempotencyKey",
] as const;
const REGISTER_OPTIONAL = ["validatorCallback", "migratorCallbacks"] as const;
const UPDATE_REQUIRED = [
  "collectionRef",
  "expectedRevision",
  "replacement",
  "idempotencyKey",
] as const;
const REPLACEMENT_REQUIRED = [
  "recordSchemaVersion",
  "migrationBaseSchemaVersion",
  "dataClass",
  "metadataSchema",
  "secureBodySchema",
  "validator",
  "migrationChain",
  "limits",
  "retention",
  "quarantinePolicy",
] as const;
const REPLACEMENT_OPTIONAL = ["validatorCallback", "migratorCallbacks"] as const;
const LIST_REQUIRED = ["filter", "limit"] as const;
const LIST_OPTIONAL = ["cursor"] as const;
const PURGE_REQUIRED = ["collectionRef", "expectedRevision", "idempotencyKey"] as const;
const ATTACH_KEYS = ["descriptor", "callback"] as const;
const DESCRIPTOR_KEYS = ["ref", "key", "version", "fingerprint"] as const;
const DEFINITION_INPUT_KEYS = [
  "collectionId",
  "recordSchemaVersion",
  "migrationBaseSchemaVersion",
  "dataClass",
  "metadataSchema",
  "secureBodySchema",
  "validator",
  "migrationChain",
  "limits",
  "retention",
  "quarantinePolicy",
] as const;

const ADMIN_INVALID = new Set([
  "ADMIN_INPUT_INVALID",
  "RESOURCE_ALREADY_EXISTS",
  "CONTRACT_MISMATCH",
  "QUERY_INVALID",
  "CURSOR_INVALID",
]);
const ADMIN_NOT_FOUND = new Set(["RESOURCE_NOT_FOUND", "RESOURCE_TOMBSTONED"]);
const ADMIN_ATTACHMENT = new Set([
  "ATTACHMENT_MISSING",
  "ATTACHMENT_MISMATCH",
  "ATTACHMENT_DUPLICATE",
]);

export type AppDataAttachmentStatusV1 = "resolved" | "missing";

export interface AppDataCollectionRegisterInputV1 {
  readonly collectionId: string;
  readonly recordSchemaVersion: AppDataSchemaVersion;
  readonly migrationBaseSchemaVersion: AppDataSchemaVersion;
  readonly dataClass: AppDataClass;
  readonly metadataSchema: JsonSchema;
  readonly secureBodySchema: AppDataPresence<{ readonly schema: JsonSchema }>;
  readonly validator: AppDataExecutableProtocolV1;
  readonly migrationChain: readonly AppDataMigrationStepV1[];
  readonly limits: CanonicalAppDataCollectionDefinitionV1["limits"];
  readonly retention: Readonly<{ kind: "until_explicit_purge" }>;
  readonly quarantinePolicy: AppDataQuarantinePolicy;
  readonly idempotencyKey: string;
  readonly validatorCallback?: AppDataCollectionCallbackV1;
  readonly migratorCallbacks?: readonly AppDataCollectionCallbackV1[];
}

export interface AppDataCollectionUpdateInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly expectedRevision: AppDataRevision;
  readonly replacement: Omit<AppDataCollectionRegisterInputV1, "collectionId" | "idempotencyKey">;
  readonly idempotencyKey: string;
}

export interface AppDataCollectionApplicationSnapshotV1 {
  readonly snapshot: AppDataCollectionStateSnapshotV1;
  readonly adminState: "active" | "disabled";
  readonly attachment: Readonly<{
    validator: AppDataAttachmentStatusV1;
    migratorsResolved: number;
    migratorsMissing: number;
  }>;
  readonly mutationReceiptRef?: ExactRef<"admin-mutation-receipt">;
}

export interface AppDataCollectionInspectionV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly definitionFingerprint: AppDataDigest;
  readonly recordSchemaVersion: AppDataSchemaVersion;
  readonly state: "registered" | "ready";
  readonly adminState: "active" | "disabled";
  readonly attachment: AppDataCollectionApplicationSnapshotV1["attachment"];
  readonly readable: boolean;
  readonly writable: boolean;
  readonly isolatedRecordCount: 0;
}

export interface AppDataCollectionListInputV1 {
  readonly filter: AppDataCollectionFilterV1;
  readonly limit: number;
  readonly cursor?: string;
}

export interface AppDataCollectionPurgeInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly expectedRevision: AppDataRevision;
  readonly idempotencyKey: string;
}

export interface AppDataCollectionPurgeReceiptV1 {
  readonly schemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly previousRevision: AppDataRevision;
}

export interface AppDataCollectionRegistryServiceV1 {
  register(
    input: AppDataCollectionRegisterInputV1,
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>>;
  update(
    input: AppDataCollectionUpdateInputV1,
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>>;
  get(
    ref: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>>;
  getLive(
    ref: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>>;
  inspect(
    ref: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<AppDataCollectionInspectionV1>>;
  list(
    input: AppDataCollectionListInputV1,
  ): Promise<AppDataApplicationResult<StablePage<AppDataCollectionSummaryV1>>>;
  attachValidator(
    input: AttachmentInput<"app-data-collection", AppDataCollectionCallbackV1>,
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>>;
  attachMigrator(
    input: AttachmentInput<"app-data-collection", AppDataCollectionCallbackV1>,
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>>;
  purgeCollection(
    input: AppDataCollectionPurgeInputV1,
  ): Promise<AppDataApplicationResult<AppDataCollectionPurgeReceiptV1>>;
}

type LookupMode = "lookup" | "attach";

type CompiledRegisterFields = Readonly<{
  definitionInput: unknown;
  idempotencyKey: string;
  validatorCallback?: AppDataCollectionCallbackV1;
  migratorCallbacks?: readonly unknown[];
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
      return failInvalid(extraIssuePath(""), "FIELD_INVALID");
    }
    for (const requiredKey of required) {
      if (!keys.includes(requiredKey)) {
        return failInvalid(childIssuePath("", requiredKey), "FIELD_INVALID");
      }
    }
    return okApplication(objectValue);
  });
  if (parsed.status === "error") return errorApplication(applicationErrorFromDomain(parsed.error));
  return parsed.value;
}

function projectCompileIssuePath(target: string, compilerPath: string): string {
  if (compilerPath === "" || compilerPath === "/schema") return target;
  if (compilerPath.startsWith("/schema/")) {
    return remapIssuePath(target, compilerPath.slice("/schema".length));
  }
  return extraIssuePath(target);
}

function mapCompileThrow(error: unknown, target: string): AppDataApplicationResult<never> {
  if (
    typeof error === "object"
    && error !== null
    && Reflect.get(error, "code") === "CONTRACT_INVALID"
  ) {
    const issueRefs = Reflect.get(error, "issueRefs");
    if (Array.isArray(issueRefs) && issueRefs.length >= 1) {
      const first = issueRefs[0] as { code?: unknown; path?: unknown };
      const compilerPath = typeof first.path === "string" ? first.path : "";
      const issueCode = typeof first.code === "string" ? first.code : "FIELD_INVALID";
      return failInvalid(projectCompileIssuePath(target, compilerPath), issueCode);
    }
  }
  return failInvalid(extraIssuePath(target), "SHAPE_INVALID");
}

function toPlainJson(value: unknown): unknown {
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(toPlainJson);
  }
  if (typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      output[key] = toPlainJson((value as Record<string, unknown>)[key]);
    }
    return output;
  }
  return value;
}

function compileRawSchema(
  raw: unknown,
  target: string,
): AppDataApplicationResult<CompiledJsonSchemaV1> {
  try {
    const compiled = compileJsonSchemaV1({
      schemaDialect: "prologue-json-schema-2020-12@1",
      schema: raw as JsonSchema,
      limits: APP_DATA_SCHEMA_COMPILE_LIMITS_V1,
    });
    return okApplication(toPlainJson(compiled) as CompiledJsonSchemaV1);
  } catch (error) {
    return mapCompileThrow(error, target);
  }
}

function compileSecureBodySchema(
  input: unknown,
): AppDataApplicationResult<AppDataPresence<{ readonly schema: CompiledJsonSchemaV1 }>> {
  const parsed = wrapDomain(FAIL, () => {
    const objectValue = inspectPlainObject(input, FAIL, "/secureBodySchema");
    const keys = ownStringKeys(objectValue, FAIL);
    if (!keys.includes("presence")) {
      return failInvalid("/secureBodySchema/presence");
    }
    const presence = readDataValue(objectValue, "presence", FAIL, "/secureBodySchema/presence");
    if (presence === "absent") {
      if (keys.some((key) => key !== "presence")) return failInvalid(extraIssuePath("/secureBodySchema"));
      return okApplication(Object.freeze({ presence: "absent" as const }));
    }
    if (presence !== "present") return failInvalid("/secureBodySchema/presence");
    if (!keys.includes("schema")) return failInvalid("/secureBodySchema/schema");
    return okApplication(objectValue);
  });
  if (parsed.status === "error") return errorApplication(applicationErrorFromDomain(parsed.error));
  const closed = parsed.value;
  if (closed.status === "error") return closed;
  const objectValue = closed.value as object;
  const presence = Reflect.get(objectValue, "presence");
  if (presence === "absent") {
    return okApplication(Object.freeze({ presence: "absent" as const }));
  }
  const compiled = compileRawSchema(Reflect.get(objectValue, "schema"), "/secureBodySchema");
  if (compiled.status === "error") return compiled;
  return okApplication(Object.freeze({ presence: "present" as const, schema: compiled.value }));
}

function errorCodeOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Reflect.get(error, "code");
  return typeof code === "string" ? code : undefined;
}

function mapAdminError(error: unknown, mode: LookupMode): AppDataApplicationError {
  const code = errorCodeOf(error);
  if (code !== undefined && ADMIN_INVALID.has(code)) {
    return createAppDataApplicationError(FAIL);
  }
  if (code !== undefined && ADMIN_NOT_FOUND.has(code)) {
    return createAppDataApplicationError(
      mode === "attach" ? "APP_DATA_ATTACHMENT_MISSING" : "APP_DATA_COLLECTION_NOT_FOUND",
    );
  }
  if (code === "RESOURCE_IN_USE") {
    return createAppDataApplicationError("APP_DATA_COLLECTION_INCOMPATIBLE");
  }
  if (code === "REVISION_CONFLICT") {
    return createAppDataApplicationError("APP_DATA_REVISION_CONFLICT");
  }
  if (code === "IDEMPOTENCY_CONFLICT") {
    return createAppDataApplicationError("IDEMPOTENCY_CONFLICT");
  }
  if (code !== undefined && ADMIN_ATTACHMENT.has(code)) {
    return createAppDataApplicationError("APP_DATA_ATTACHMENT_MISSING");
  }
  throw error;
}

function catchAdmin<T>(error: unknown, mode: LookupMode): AppDataApplicationResult<T> {
  return errorApplication(mapAdminError(error, mode));
}

function compileDefinitionFields(
  objectValue: object,
  collectionId: unknown,
): AppDataApplicationResult<unknown> {
  const metadata = compileRawSchema(
    readDataValue(objectValue, "metadataSchema", FAIL, "/metadataSchema"),
    "/metadataSchema",
  );
  if (metadata.status === "error") return metadata;
  const secure = compileSecureBodySchema(
    readDataValue(objectValue, "secureBodySchema", FAIL, "/secureBodySchema"),
  );
  if (secure.status === "error") return secure;
  const definitionInput: Record<string, unknown> = {
    collectionId,
    recordSchemaVersion: readDataValue(objectValue, "recordSchemaVersion", FAIL, "/recordSchemaVersion"),
    migrationBaseSchemaVersion: readDataValue(
      objectValue,
      "migrationBaseSchemaVersion",
      FAIL,
      "/migrationBaseSchemaVersion",
    ),
    dataClass: readDataValue(objectValue, "dataClass", FAIL, "/dataClass"),
    metadataSchema: metadata.value,
    secureBodySchema: secure.value,
    validator: readDataValue(objectValue, "validator", FAIL, "/validator"),
    migrationChain: readDataValue(objectValue, "migrationChain", FAIL, "/migrationChain"),
    limits: readDataValue(objectValue, "limits", FAIL, "/limits"),
    retention: readDataValue(objectValue, "retention", FAIL, "/retention"),
    quarantinePolicy: readDataValue(objectValue, "quarantinePolicy", FAIL, "/quarantinePolicy"),
  };
  return okApplication(definitionInput);
}

function parseRegisterCommand(input: unknown): AppDataApplicationResult<CompiledRegisterFields> {
  const closed = readClosedCommand(input, REGISTER_REQUIRED, REGISTER_OPTIONAL);
  if (closed.status === "error") return closed;
  const parsed = wrapDomain(FAIL, () => {
    const objectValue = closed.value;
    const compiled = compileDefinitionFields(
      objectValue,
      readDataValue(objectValue, "collectionId", FAIL, "/collectionId"),
    );
    if (compiled.status === "error") return compiled;
    const keys = ownStringKeys(objectValue, FAIL);
    const fields: {
      definitionInput: unknown;
      idempotencyKey: string;
      validatorCallback?: AppDataCollectionCallbackV1;
      migratorCallbacks?: readonly unknown[];
    } = {
      definitionInput: compiled.value,
      idempotencyKey: readDataValue(objectValue, "idempotencyKey", FAIL, "/idempotencyKey") as string,
    };
    if (typeof fields.idempotencyKey !== "string") return failInvalid("/idempotencyKey");
    if (keys.includes("validatorCallback")) {
      fields.validatorCallback = readDataValue(
        objectValue,
        "validatorCallback",
        FAIL,
        "/validatorCallback",
      ) as AppDataCollectionCallbackV1;
    }
    if (keys.includes("migratorCallbacks")) {
      fields.migratorCallbacks = inspectClosedArray(
        readDataValue(objectValue, "migratorCallbacks", FAIL, "/migratorCallbacks"),
        FAIL,
        "/migratorCallbacks",
      );
    }
    return okApplication(Object.freeze(fields));
  });
  if (parsed.status === "error") return errorApplication(applicationErrorFromDomain(parsed.error));
  return parsed.value;
}

function parseUpdateCommand(input: unknown): AppDataApplicationResult<Readonly<{
  collectionRef: ExactRef<"app-data-collection">;
  expectedRevision: unknown;
  replacement: object;
  idempotencyKey: string;
  validatorCallback?: AppDataCollectionCallbackV1;
  migratorCallbacks?: readonly unknown[];
}>> {
  const closed = readClosedCommand(input, UPDATE_REQUIRED, []);
  if (closed.status === "error") return closed;
  const parsed = wrapDomain(FAIL, () => {
    const objectValue = closed.value;
    const collectionRef = parseExactRef(
      readDataValue(objectValue, "collectionRef", FAIL, "/collectionRef"),
      KIND,
      FAIL,
      "/collectionRef",
    );
    const expectedRevision = readDataValue(objectValue, "expectedRevision", FAIL, "/expectedRevision");
    const idempotencyKey = readDataValue(objectValue, "idempotencyKey", FAIL, "/idempotencyKey");
    if (typeof idempotencyKey !== "string") return failInvalid("/idempotencyKey");
    const replacementClosed = readClosedCommand(
      readDataValue(objectValue, "replacement", FAIL, "/replacement"),
      REPLACEMENT_REQUIRED,
      REPLACEMENT_OPTIONAL,
    );
    if (replacementClosed.status === "error") return replacementClosed;
    const replacement = replacementClosed.value;
    const replacementKeys = ownStringKeys(replacement, FAIL);
    const fields: {
      collectionRef: ExactRef<"app-data-collection">;
      expectedRevision: unknown;
      replacement: object;
      idempotencyKey: string;
      validatorCallback?: AppDataCollectionCallbackV1;
      migratorCallbacks?: readonly unknown[];
    } = {
      collectionRef,
      expectedRevision,
      replacement,
      idempotencyKey,
    };
    if (replacementKeys.includes("validatorCallback")) {
      fields.validatorCallback = readDataValue(
        replacement,
        "validatorCallback",
        FAIL,
        "/validatorCallback",
      ) as AppDataCollectionCallbackV1;
    }
    if (replacementKeys.includes("migratorCallbacks")) {
      fields.migratorCallbacks = inspectClosedArray(
        readDataValue(replacement, "migratorCallbacks", FAIL, "/migratorCallbacks"),
        FAIL,
        "/migratorCallbacks",
      );
    }
    return okApplication(Object.freeze(fields));
  });
  if (parsed.status === "error") return errorApplication(applicationErrorFromDomain(parsed.error));
  return parsed.value;
}

function validateDefinition(
  input: unknown,
): AppDataApplicationResult<CanonicalAppDataCollectionDefinitionV1> {
  return applicationResultFromDomain(validateCanonicalAppDataCollectionDefinitionV1(input));
}

function toDefinitionInput(definition: CanonicalAppDataCollectionDefinitionV1): unknown {
  const input: Record<string, unknown> = {};
  for (const key of DEFINITION_INPUT_KEYS) {
    input[key] = definition[key];
  }
  return input;
}

function protocolDescriptor(
  ref: ExactRef<"app-data-collection">,
  protocol: AppDataExecutableProtocolV1,
): ExecutableAttachmentDescriptor<"app-data-collection"> {
  return Object.freeze({
    ref: Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision }),
    key: protocol.key,
    version: protocol.version,
    fingerprint: protocol.fingerprint,
  });
}

function protocolMatches(
  protocol: AppDataExecutableProtocolV1,
  descriptor: ExecutableAttachmentDescriptor<"app-data-collection">,
): boolean {
  return protocol.key === descriptor.key
    && protocol.version === descriptor.version
    && protocol.fingerprint === descriptor.fingerprint;
}

function resolveAttachmentStatus(
  attachments: ExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>,
  ref: ExactRef<"app-data-collection">,
  definition: CanonicalAppDataCollectionDefinitionV1,
): AppDataCollectionApplicationSnapshotV1["attachment"] {
  const resolveOne = (protocol: AppDataExecutableProtocolV1): boolean => {
    try {
      attachments.resolveUseLease({ descriptor: protocolDescriptor(ref, protocol) });
      return true;
    } catch {
      return false;
    }
  };
  const validator = resolveOne(definition.validator) ? "resolved" as const : "missing" as const;
  let migratorsResolved = 0;
  let migratorsMissing = 0;
  for (const step of definition.migrationChain) {
    if (resolveOne(step.migrator)) migratorsResolved += 1;
    else migratorsMissing += 1;
  }
  return Object.freeze({ validator, migratorsResolved, migratorsMissing });
}

function tryAttach(
  attachments: ExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>,
  ref: ExactRef<"app-data-collection">,
  protocol: AppDataExecutableProtocolV1,
  callback: unknown,
): void {
  try {
    attachments.attach({
      descriptor: protocolDescriptor(ref, protocol),
      callback: callback as AppDataCollectionCallbackV1,
    });
  } catch {
    // Commit already succeeded; attach failure stays process-local.
  }
}

function attachOptionalCallbacks(
  attachments: ExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>,
  ref: ExactRef<"app-data-collection">,
  definition: CanonicalAppDataCollectionDefinitionV1,
  validatorCallback: unknown,
  migratorCallbacks: readonly unknown[] | undefined,
): void {
  if (validatorCallback !== undefined) {
    tryAttach(attachments, ref, definition.validator, validatorCallback);
  }
  if (migratorCallbacks === undefined) return;
  const limit = Math.min(migratorCallbacks.length, definition.migrationChain.length);
  for (let index = 0; index < limit; index += 1) {
    const step = definition.migrationChain[index];
    if (step === undefined) continue;
    tryAttach(attachments, ref, step.migrator, migratorCallbacks[index]);
  }
}

function deriveSnapshot(
  owner: OwnerScope,
  attachments: ExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>,
  adminSnapshot: AdminSnapshot<"app-data-collection", CanonicalAppDataCollectionDefinitionV1>,
  mutationReceiptRef?: ExactRef<"admin-mutation-receipt">,
): AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1> {
  const definition = adminSnapshot.value;
  const created = createRegisteredAppDataCollectionSnapshotV1({
    definition: toDefinitionInput(definition),
    owner,
    collectionRevision: adminSnapshot.ref.revision,
    clockMs: adminSnapshot.createdAtMs,
  });
  if (created.status === "error") return applicationResultFromDomain(created);
  const attachment = resolveAttachmentStatus(attachments, adminSnapshot.ref, definition);
  let snapshot = created.value;
  if (attachment.validator === "resolved" && attachment.migratorsMissing === 0) {
    const reduced = reduceAppDataCollectionStateV1({
      current: { presence: "present", snapshot },
      transition: {
        transitionSchemaVersion: 1,
        collectionRef: snapshot.collectionRef,
        owner,
        definitionFingerprint: definition.definitionFingerprint,
        intent: "compatibility_ready",
        acceptedNewerDefinition: { presence: "absent" },
        clockMs: adminSnapshot.updatedAtMs,
      },
    });
    if (reduced.status === "error") return applicationResultFromDomain(reduced);
    snapshot = reduced.value.next;
  }
  const projection = projectAppDataCollectionAdminStateV1(snapshot);
  const adminState = projection.kind === "live_state" ? projection.adminState : "disabled";
  if (mutationReceiptRef !== undefined) {
    return okApplication(Object.freeze({
      snapshot,
      adminState,
      attachment,
      mutationReceiptRef,
    }));
  }
  return okApplication(Object.freeze({
    snapshot,
    adminState,
    attachment,
  }));
}

function inspectFromSnapshot(
  value: AppDataCollectionApplicationSnapshotV1,
): AppDataApplicationResult<AppDataCollectionInspectionV1> {
  const state = value.snapshot.state;
  if (state !== "registered" && state !== "ready") {
    return errorApplication(createAppDataApplicationError(FAIL));
  }
  const ready = state === "ready";
  return okApplication(Object.freeze({
    collectionRef: value.snapshot.collectionRef,
    definitionFingerprint: value.snapshot.definition.definitionFingerprint,
    recordSchemaVersion: value.snapshot.definition.recordSchemaVersion,
    state,
    adminState: value.adminState,
    attachment: value.attachment,
    readable: ready,
    writable: ready,
    isolatedRecordCount: 0 as const,
  }));
}

function typedPayloadFingerprint(
  definition: CanonicalAppDataCollectionDefinitionV1,
): AdminMutationDigest {
  const bytes = createAppDataCollectionDefinitionCodec().canonicalBytes(definition);
  return sha256Digest(concatBytes(TEXT_ENCODER.encode(UPDATE_PAYLOAD_PREFIX), bytes));
}

function parseCollectionRef(
  input: unknown,
): AppDataApplicationResult<ExactRef<"app-data-collection">> {
  const parsed = wrapDomain(FAIL, () => parseExactRef(input, KIND, FAIL, ""));
  return applicationResultFromDomain(parsed);
}

function parseAttachInput(
  input: unknown,
): AppDataApplicationResult<AttachmentInput<"app-data-collection", AppDataCollectionCallbackV1>> {
  const closed = readClosedCommand(input, ATTACH_KEYS, []);
  if (closed.status === "error") return closed;
  const parsed = wrapDomain(FAIL, () => {
    const objectValue = closed.value;
    const descriptorObject = inspectPlainObject(
      readDataValue(objectValue, "descriptor", FAIL, "/descriptor"),
      FAIL,
      "/descriptor",
    );
    const descriptorKeys = ownStringKeys(descriptorObject, FAIL);
    const extras = descriptorKeys.filter((key) => !DESCRIPTOR_KEYS.includes(key as typeof DESCRIPTOR_KEYS[number])).sort();
    if (extras[0] !== undefined) return failInvalid(extraIssuePath("/descriptor"));
    for (const requiredKey of DESCRIPTOR_KEYS) {
      if (!descriptorKeys.includes(requiredKey)) {
        return failInvalid(childIssuePath("/descriptor", requiredKey));
      }
    }
    const ref = parseExactRef(
      readDataValue(descriptorObject, "ref", FAIL, "/descriptor/ref"),
      KIND,
      FAIL,
      "/descriptor/ref",
    );
    return okApplication(Object.freeze({
      descriptor: Object.freeze({
        ref,
        key: readDataValue(descriptorObject, "key", FAIL, "/descriptor/key") as string,
        version: readDataValue(descriptorObject, "version", FAIL, "/descriptor/version") as string,
        fingerprint: readDataValue(
          descriptorObject,
          "fingerprint",
          FAIL,
          "/descriptor/fingerprint",
        ) as AppDataDigest,
      }),
      callback: readDataValue(objectValue, "callback", FAIL, "/callback") as AppDataCollectionCallbackV1,
    }));
  });
  if (parsed.status === "error") return errorApplication(applicationErrorFromDomain(parsed.error));
  return parsed.value;
}

async function loadAdminSnapshot(
  kernel: AppDataCollectionAdminKernelV1,
  ref: ExactRef<"app-data-collection">,
  mode: LookupMode,
): Promise<AppDataApplicationResult<AdminSnapshot<"app-data-collection", CanonicalAppDataCollectionDefinitionV1>>> {
  try {
    return okApplication(await kernel.query.get(ref));
  } catch (error) {
    return catchAdmin(error, mode);
  }
}

export function createAppDataCollectionRegistryService(
  input: AppDataCollectionRegistryDepsV1,
): AppDataCollectionRegistryServiceV1 {
  const kernel = createAppDataCollectionAdminKernel(input);
  const owner = kernel.owner;
  const attachments = input.attachments;
  const store = input.store;

  const register: AppDataCollectionRegistryServiceV1["register"] = async (raw) => {
    const command = parseRegisterCommand(raw);
    if (command.status === "error") return command;
    const definition = validateDefinition(command.value.definitionInput);
    if (definition.status === "error") return definition;
    try {
      const receipt = await kernel.mutation.create({
        resourceId: definition.value.collectionId,
        definition: canonicalizeAppDataCollectionAdminDefinition(definition.value),
        changedFieldsDigest: computeAppDataCollectionChangedFieldsDigest(definition.value),
        idempotencyKey: command.value.idempotencyKey,
      });
      attachOptionalCallbacks(
        attachments,
        receipt.snapshot.ref,
        receipt.snapshot.value,
        command.value.validatorCallback,
        command.value.migratorCallbacks,
      );
      return deriveSnapshot(owner, attachments, receipt.snapshot, receipt.receiptRef);
    } catch (error) {
      return catchAdmin(error, "lookup");
    }
  };

  const update: AppDataCollectionRegistryServiceV1["update"] = async (raw) => {
    const command = parseUpdateCommand(raw);
    if (command.status === "error") return command;
    if (command.value.collectionRef.revision !== command.value.expectedRevision) {
      return errorApplication(createAppDataApplicationError("APP_DATA_REVISION_CONFLICT", {
        collectionRef: command.value.collectionRef,
        currentRevision: command.value.collectionRef.revision,
      }));
    }
    const current = await loadAdminSnapshot(kernel, command.value.collectionRef, "lookup");
    if (current.status === "error") return current;
    const compiled = wrapDomain(FAIL, () => compileDefinitionFields(
      command.value.replacement,
      current.value.value.collectionId,
    ));
    if (compiled.status === "error") return errorApplication(applicationErrorFromDomain(compiled.error));
    if (compiled.value.status === "error") return compiled.value;
    const nextDefinition = validateDefinition(compiled.value.value);
    if (nextDefinition.status === "error") return nextDefinition;
    if (nextDefinition.value.collectionId !== current.value.value.collectionId) {
      return failInvalid("/collectionId");
    }
    if (nextDefinition.value.recordSchemaVersion !== current.value.value.recordSchemaVersion) {
      const currentVersion = current.value.value.recordSchemaVersion;
      const nextVersion = nextDefinition.value.recordSchemaVersion;
      if (nextVersion !== currentVersion + 1) {
        return errorApplication(createAppDataApplicationError("APP_DATA_MIGRATION_REQUIRED", {
          collectionRef: command.value.collectionRef,
          currentSchemaVersion: currentVersion,
          targetSchemaVersion: nextVersion,
          currentState: "registered",
        }));
      }
      if (
        nextDefinition.value.migrationBaseSchemaVersion > currentVersion
        || nextDefinition.value.dataClass !== current.value.value.dataClass
      ) {
        return errorApplication(createAppDataApplicationError("APP_DATA_COLLECTION_INCOMPATIBLE", {
          collectionRef: command.value.collectionRef,
          currentSchemaVersion: currentVersion,
          targetSchemaVersion: nextVersion,
          currentState: "registered",
        }));
      }
    }
    try {
      const receipt = await kernel.mutation.update({
        ref: command.value.collectionRef,
        expectedRevision: command.value.collectionRef.revision,
        typedPayloadFingerprint: typedPayloadFingerprint(nextDefinition.value),
        changedFieldsDigest: computeAppDataCollectionChangedFieldsDigest(nextDefinition.value),
        idempotencyKey: command.value.idempotencyKey,
        async prepareNextDefinition(live) {
          if (live.value.definitionFingerprint === nextDefinition.value.definitionFingerprint) {
            return Object.freeze({
              outcome: "rejected" as const,
              error: createAdminError({ code: "ADMIN_INPUT_INVALID" }),
            });
          }
          return Object.freeze({
            outcome: "ready" as const,
            definition: canonicalizeAppDataCollectionAdminDefinition(nextDefinition.value),
          });
        },
      });
      attachOptionalCallbacks(
        attachments,
        receipt.snapshot.ref,
        receipt.snapshot.value,
        command.value.validatorCallback,
        command.value.migratorCallbacks,
      );
      return deriveSnapshot(owner, attachments, receipt.snapshot, receipt.receiptRef);
    } catch (error) {
      return catchAdmin(error, "lookup");
    }
  };

  const get: AppDataCollectionRegistryServiceV1["get"] = async (raw) => {
    const ref = parseCollectionRef(raw);
    if (ref.status === "error") return ref;
    const current = await loadAdminSnapshot(kernel, ref.value, "lookup");
    if (current.status === "error") return current;
    return deriveSnapshot(owner, attachments, current.value);
  };

  const getLive: AppDataCollectionRegistryServiceV1["getLive"] = async (raw) => {
    const ref = parseCollectionRef(raw);
    if (ref.status === "error") return ref;
    try {
      const stored = await store.get({
        owner,
        kind: KIND,
        id: ref.value.id,
        codec: kernel.storedRecordCodec,
      });
      if (stored === null) {
        return errorApplication(createAppDataApplicationError("APP_DATA_COLLECTION_NOT_FOUND"));
      }
      const record = stored.value as AdminStoredRecord<
        "app-data-collection",
        CanonicalAppDataCollectionDefinitionV1
      >;
      if (record.recordType !== "live") {
        return errorApplication(createAppDataApplicationError("APP_DATA_COLLECTION_NOT_FOUND"));
      }
      if (!ownersEqual(owner, record.snapshot.owner)) {
        return errorApplication(createAppDataApplicationError("APP_DATA_COLLECTION_NOT_FOUND"));
      }
      return deriveSnapshot(owner, attachments, record.snapshot);
    } catch (error) {
      return catchAdmin(error, "lookup");
    }
  };

  const inspect: AppDataCollectionRegistryServiceV1["inspect"] = async (raw) => {
    const snapshot = await get(raw);
    if (snapshot.status === "error") return snapshot;
    return inspectFromSnapshot(snapshot.value);
  };

  const list: AppDataCollectionRegistryServiceV1["list"] = async (raw) => {
    const closed = readClosedCommand(raw, LIST_REQUIRED, LIST_OPTIONAL);
    if (closed.status === "error") return closed;
    const parsed = wrapDomain(FAIL, () => {
      const objectValue = closed.value;
      const keys = ownStringKeys(objectValue, FAIL);
      const filter = readDataValue(objectValue, "filter", FAIL, "/filter");
      const limit = readDataValue(objectValue, "limit", FAIL, "/limit");
      if (typeof limit !== "number") return failInvalid("/limit");
      const request: {
        filter: unknown;
        limit: number;
        cursor?: string;
      } = { filter, limit };
      if (keys.includes("cursor")) {
        const cursor = readDataValue(objectValue, "cursor", FAIL, "/cursor");
        if (typeof cursor !== "string") return failInvalid("/cursor");
        request.cursor = cursor;
      }
      return okApplication(request);
    });
    if (parsed.status === "error") return errorApplication(applicationErrorFromDomain(parsed.error));
    if (parsed.value.status === "error") return parsed.value;
    try {
      const request = parsed.value.value;
      if (request.cursor !== undefined) {
        return okApplication(await kernel.query.list({
          filter: request.filter as AppDataCollectionFilterV1,
          limit: request.limit,
          cursor: request.cursor,
        }));
      }
      return okApplication(await kernel.query.list({
        filter: request.filter as AppDataCollectionFilterV1,
        limit: request.limit,
      }));
    } catch (error) {
      return catchAdmin(error, "lookup");
    }
  };

  const attachByRole = async (
    raw: unknown,
    role: "validator" | "migrator",
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>> => {
    const command = parseAttachInput(raw);
    if (command.status === "error") return command;
    const current = await loadAdminSnapshot(kernel, command.value.descriptor.ref, "attach");
    if (current.status === "error") return current;
    const liveRef = current.value.ref;
    if (!refsEqual(command.value.descriptor.ref, liveRef)) {
      return errorApplication(createAppDataApplicationError("APP_DATA_ATTACHMENT_MISSING"));
    }
    const definition = current.value.value;
    const matched = role === "validator"
      ? protocolMatches(definition.validator, command.value.descriptor)
      : definition.migrationChain.some((step) => protocolMatches(step.migrator, command.value.descriptor));
    if (!matched) {
      return errorApplication(createAppDataApplicationError("APP_DATA_ATTACHMENT_MISSING"));
    }
    try {
      attachments.attach(command.value);
    } catch (error) {
      return catchAdmin(error, "attach");
    }
    return deriveSnapshot(owner, attachments, current.value);
  };

  const purgeCollection: AppDataCollectionRegistryServiceV1["purgeCollection"] = async (raw) => {
    const closed = readClosedCommand(raw, PURGE_REQUIRED, []);
    if (closed.status === "error") return closed;
    const parsed = wrapDomain(FAIL, () => {
      const objectValue = closed.value;
      return Object.freeze({
        collectionRef: parseExactRef(
          readDataValue(objectValue, "collectionRef", FAIL, "/collectionRef"),
          KIND,
          FAIL,
          "/collectionRef",
        ),
        expectedRevision: readDataValue(
          objectValue,
          "expectedRevision",
          FAIL,
          "/expectedRevision",
        ),
        idempotencyKey: readDataValue(objectValue, "idempotencyKey", FAIL, "/idempotencyKey"),
      });
    });
    if (parsed.status === "error") return errorApplication(applicationErrorFromDomain(parsed.error));
    const expectedRevision = parsed.value.expectedRevision;
    const idempotencyKey = parsed.value.idempotencyKey;
    if (typeof expectedRevision !== "number" || !Number.isInteger(expectedRevision) || expectedRevision < 1) {
      return failInvalid("/expectedRevision");
    }
    if (typeof idempotencyKey !== "string") {
      return failInvalid("/idempotencyKey");
    }
    const current = await get(parsed.value.collectionRef);
    if (current.status === "ok") {
      if (current.value.snapshot.state !== "ready") {
        return errorApplication(createAppDataApplicationError("APP_DATA_ATTACHMENT_MISSING"));
      }
      if (current.value.snapshot.collectionRef.revision !== expectedRevision) {
        return errorApplication(createAppDataApplicationError("APP_DATA_REVISION_CONFLICT", {
          collectionRef: current.value.snapshot.collectionRef,
          currentRevision: current.value.snapshot.collectionRef.revision,
        }));
      }
    } else if (current.error.code !== "APP_DATA_COLLECTION_NOT_FOUND") {
      return current;
    }
    try {
      const receipt = await kernel.deletion.delete({
        ref: parsed.value.collectionRef,
        expectedRevision,
        idempotencyKey,
      });
      return okApplication(Object.freeze({
        schemaVersion: 1 as const,
        collectionRef: Object.freeze({
          kind: "app-data-collection" as const,
          id: receipt.previousRef.id,
          revision: receipt.previousRef.revision,
        }),
        previousRevision: receipt.previousRef.revision,
      }));
    } catch (error) {
      return catchAdmin(error, "lookup");
    }
  };

  return Object.freeze({
    register,
    update,
    get,
    getLive,
    inspect,
    list,
    attachValidator: (
      input: AttachmentInput<"app-data-collection", AppDataCollectionCallbackV1>,
    ) => attachByRole(input, "validator"),
    attachMigrator: (
      input: AttachmentInput<"app-data-collection", AppDataCollectionCallbackV1>,
    ) => attachByRole(input, "migrator"),
    purgeCollection,
  });
}

export type {
  AppDataCollectionCallbackV1,
  AppDataCollectionFilterV1,
  AppDataCollectionRegistryDepsV1,
  AppDataCollectionSummaryV1,
};
export type { AtomicStorePort, ClockPort };
