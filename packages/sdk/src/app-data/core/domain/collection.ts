import { validateCompiledJsonSchemaOutputV1 } from "../../../kernel/compiled-schema.js";
import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import {
  deriveOwnerNamespaceDigest,
  type ExactRef,
  type OwnerScope,
} from "../../../kernel/identity.js";
import { decodeExactRefV1, encodeCanonicalExactRefV1 } from "../../../kernel/core/index.js";
import {
  type AppDataClass,
  type AppDataClockMs,
  type AppDataCollectionState,
  type AppDataDigest,
  type AppDataDomainErrorCode,
  type AppDataDomainResult,
  type AppDataPresence,
  type AppDataQuarantinePolicy,
  type AppDataRevision,
  type AppDataSchemaVersion,
  type CanonicalJson,
  childIssuePath,
  deepFreeze,
  fail,
  failIssue,
  inspectClosedArray,
  inspectPlainObject,
  ownStringKeys,
  readClock,
  readClosedObject,
  readDataValue,
  readDigest,
  readRevision,
  readSchemaVersion,
  readUtf8Pattern,
  rejectClosedKeys,
  remapEncoderPath,
  remapIssuePath,
  wrapDomain,
} from "./errors.js";

export type CompiledJsonSchemaV1 = Extract<
  ReturnType<typeof validateCompiledJsonSchemaOutputV1>,
  { status: "valid" }
>["schema"];

export interface AppDataExecutableProtocolV1 {
  readonly key: string;
  readonly version: string;
  readonly fingerprint: AppDataDigest;
}

export interface AppDataMigrationStepV1 {
  readonly fromSchemaVersion: AppDataSchemaVersion;
  readonly toSchemaVersion: AppDataSchemaVersion;
  readonly migrator: AppDataExecutableProtocolV1;
}

export interface AppDataCollectionLimitsV1 {
  readonly maxMetadataBytes: number;
  readonly maxSecureBodyBytes: number;
  readonly maxBatchMutations: number;
  readonly maxPageSize: number;
}

export interface CanonicalAppDataCollectionDefinitionV1 {
  readonly definitionSchemaVersion: 1;
  readonly collectionId: string;
  readonly recordSchemaVersion: AppDataSchemaVersion;
  readonly migrationBaseSchemaVersion: AppDataSchemaVersion;
  readonly dataClass: AppDataClass;
  readonly metadataSchema: CompiledJsonSchemaV1;
  readonly secureBodySchema: AppDataPresence<{ readonly schema: CompiledJsonSchemaV1 }>;
  readonly validator: AppDataExecutableProtocolV1;
  readonly migrationChain: readonly AppDataMigrationStepV1[];
  readonly limits: AppDataCollectionLimitsV1;
  readonly retention: Readonly<{ kind: "until_explicit_purge" }>;
  readonly quarantinePolicy: AppDataQuarantinePolicy;
  readonly definitionFingerprint: AppDataDigest;
}

export interface AppDataCollectionStateSnapshotV1 {
  readonly stateSchemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly owner: OwnerScope;
  readonly definition: CanonicalAppDataCollectionDefinitionV1;
  readonly state: AppDataCollectionState;
  readonly terminal: AppDataPresence<{
    readonly previousState: "purging" | "reconciliation_required";
    readonly purgeOutcome: "completed" | "reconciled_destroyed";
  }>;
  readonly createdAtMs: AppDataClockMs;
  readonly updatedAtMs: AppDataClockMs;
}

export type AppDataCollectionTransitionIntentV1 =
  | "compatibility_ready"
  | "migration_required"
  | "compatibility_failed"
  | "migration_started"
  | "migration_completed_clean"
  | "migration_completed_with_quarantine"
  | "migration_failed"
  | "purge_started"
  | "purge_completed"
  | "purge_uncertain"
  | "reconciled_destroyed"
  | "reconciled_not_destroyed";

export interface AppDataCollectionTransitionCommandV1 {
  readonly transitionSchemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly owner: OwnerScope;
  readonly definitionFingerprint: AppDataDigest;
  readonly intent: AppDataCollectionTransitionIntentV1;
  readonly acceptedNewerDefinition: AppDataPresence<{
    readonly definition: CanonicalAppDataCollectionDefinitionV1;
  }>;
  readonly clockMs: AppDataClockMs;
}

export type AppDataCollectionAdminProjectionV1 =
  | Readonly<{
    kind: "live_state";
    collectionRef: ExactRef<"app-data-collection">;
    ownerDigest: AppDataDigest;
    definitionFingerprint: AppDataDigest;
    adminState: "active" | "disabled";
    updatedAtMs: AppDataClockMs;
  }>
  | Readonly<{
    kind: "tombstone_intent";
    collectionRef: ExactRef<"app-data-collection">;
    ownerDigest: AppDataDigest;
    definitionFingerprint: AppDataDigest;
    previousState: "purging" | "reconciliation_required";
    purgeOutcome: "completed" | "reconciled_destroyed";
    updatedAtMs: AppDataClockMs;
  }>;

export const APP_DATA_PROJECTION_ENCODING_LIMITS_V1 = Object.freeze({
  maxDepth: 64,
  maxNodes: 100000,
  maxObjectProperties: 10000,
  maxArrayItems: 10000,
  maxStringUtf8Bytes: 262144,
  maxCanonicalBytes: 524288,
});

export const DEFINITION_FINGERPRINT_PREFIX = "prologue-app-data-collection-definition-v1\0";
export const RECORD_FINGERPRINT_PREFIX = "prologue-app-data-record-envelope-v1\0";
export const COMMAND_FINGERPRINT_PREFIX = "prologue-app-data-record-command-v1\0";
export const TRANSITION_FINGERPRINT_PREFIX = "prologue-app-data-collection-transition-v1\0";
export const REF_BINDING_PREFIX = "prologue-app-data-ref-binding-v1\0";

const TEXT_ENCODER = new TextEncoder();
const COLLECTION_ID_RE = /^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/;
const APP_ID_RE = /^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/;
const OWNER_SUBJECT_RE = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const PROTOCOL_TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9._:@-]*$/;
const EXACT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;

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
const DEFINITION_CANONICAL_KEYS = [
  ...DEFINITION_INPUT_KEYS,
  "definitionSchemaVersion",
  "definitionFingerprint",
] as const;
const LIMIT_KEYS = [
  "maxMetadataBytes",
  "maxSecureBodyBytes",
  "maxBatchMutations",
  "maxPageSize",
] as const;
const PROTOCOL_KEYS = ["key", "version", "fingerprint"] as const;
const STEP_KEYS = ["fromSchemaVersion", "toSchemaVersion", "migrator"] as const;
const SNAPSHOT_KEYS = [
  "stateSchemaVersion",
  "collectionRef",
  "owner",
  "definition",
  "state",
  "terminal",
  "createdAtMs",
  "updatedAtMs",
] as const;
const CREATE_SNAPSHOT_KEYS = ["definition", "owner", "collectionRevision", "clockMs"] as const;
const REDUCE_COLLECTION_KEYS = ["current", "transition"] as const;
const TRANSITION_KEYS = [
  "transitionSchemaVersion",
  "collectionRef",
  "owner",
  "definitionFingerprint",
  "intent",
  "acceptedNewerDefinition",
  "clockMs",
] as const;
const OWNER_KEYS = ["appId", "ownerSubjectId"] as const;
const REF_KEYS = ["kind", "id", "revision"] as const;
const COLLECTION_STATES = new Set<AppDataCollectionState>([
  "registered",
  "migration_required",
  "migrating",
  "ready",
  "ready_with_quarantine",
  "failed",
  "purging",
  "reconciliation_required",
  "purged",
]);
const TRANSITION_INTENTS = new Set<AppDataCollectionTransitionIntentV1>([
  "compatibility_ready",
  "migration_required",
  "compatibility_failed",
  "migration_started",
  "migration_completed_clean",
  "migration_completed_with_quarantine",
  "migration_failed",
  "purge_started",
  "purge_completed",
  "purge_uncertain",
  "reconciled_destroyed",
  "reconciled_not_destroyed",
]);

export function concatBytes(left: Uint8Array, right: Uint8Array): Uint8Array {
  const output = new Uint8Array(left.byteLength + right.byteLength);
  output.set(left, 0);
  output.set(right, left.byteLength);
  return output;
}

export type AppDataProjectionLimitsV1 = {
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxObjectProperties: number;
  readonly maxArrayItems: number;
  readonly maxStringUtf8Bytes: number;
  readonly maxCanonicalBytes: number;
};

export function encodeProjectionBytes(
  value: unknown,
  failCode: AppDataDomainErrorCode,
  parentPath: string,
  limits: AppDataProjectionLimitsV1 = APP_DATA_PROJECTION_ENCODING_LIMITS_V1,
): { readonly bytes: Uint8Array; readonly value: CanonicalJson } {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value,
    limits,
  });
  if (encoded.status !== "valid") {
    failIssue(failCode, remapEncoderPath(parentPath, encoded.issue.path), encoded.issue.code);
  }
  return { bytes: encoded.bytes, value: encoded.value };
}

export function projectionFingerprint(
  prefix: string,
  value: unknown,
  failCode: AppDataDomainErrorCode,
): AppDataDigest {
  const encoded = encodeProjectionBytes(value, failCode, "");
  return sha256Digest(concatBytes(TEXT_ENCODER.encode(prefix), encoded.bytes));
}

export function computeRefBinding<K extends string>(
  ref: ExactRef<K>,
  kind: K,
  failCode: AppDataDomainErrorCode,
  path: string,
): AppDataDigest {
  try {
    const encoded = encodeCanonicalExactRefV1(ref, kind);
    if (encoded.status !== "ok") failIssue(failCode, path, "SHAPE_INVALID");
    return sha256Digest(concatBytes(TEXT_ENCODER.encode(REF_BINDING_PREFIX), encoded.bytes));
  } catch (error) {
    if (error instanceof Error && error.name === "DomainFailure") throw error;
    failIssue(failCode, path, "SHAPE_INVALID");
  }
}

export function computeOwnerDigest(
  owner: OwnerScope,
  failCode: AppDataDomainErrorCode,
  path: string,
): AppDataDigest {
  try {
    return deriveOwnerNamespaceDigest(owner);
  } catch {
    failIssue(failCode, path, "SHAPE_INVALID");
  }
}

export function copyExactRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

export function copyOwner(owner: OwnerScope): OwnerScope {
  return Object.freeze({ appId: owner.appId, ownerSubjectId: owner.ownerSubjectId });
}

export function refsEqual<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

export function ownersEqual(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

export function parseExactRef<K extends string>(
  input: unknown,
  kind: K,
  failCode: AppDataDomainErrorCode,
  parentPath: string,
): ExactRef<K> {
  const objectValue = readClosedObject(input, REF_KEYS, failCode, parentPath);
  const rawKind = readDataValue(objectValue, "kind", failCode, childIssuePath(parentPath, "kind"));
  const id = readUtf8Pattern(
    readDataValue(objectValue, "id", failCode, childIssuePath(parentPath, "id")),
    1,
    256,
    EXACT_ID_RE,
    failCode,
    childIssuePath(parentPath, "id"),
  );
  const revision = readRevision(
    readDataValue(objectValue, "revision", failCode, childIssuePath(parentPath, "revision")),
    failCode,
    childIssuePath(parentPath, "revision"),
  );
  if (rawKind !== kind) failIssue(failCode, childIssuePath(parentPath, "kind"));
  const copied = Object.freeze({ kind, id, revision });
  const decoded = decodeExactRefV1(copied, kind);
  if (decoded.status !== "ok") failIssue(failCode, parentPath, "SHAPE_INVALID");
  return decoded.value;
}

export function parseOwner(
  input: unknown,
  failCode: AppDataDomainErrorCode,
  parentPath: string,
): OwnerScope {
  const objectValue = readClosedObject(input, OWNER_KEYS, failCode, parentPath);
  const appId = readUtf8Pattern(
    readDataValue(objectValue, "appId", failCode, childIssuePath(parentPath, "appId")),
    1,
    128,
    APP_ID_RE,
    failCode,
    childIssuePath(parentPath, "appId"),
  );
  const ownerSubjectId = readUtf8Pattern(
    readDataValue(objectValue, "ownerSubjectId", failCode, childIssuePath(parentPath, "ownerSubjectId")),
    1,
    256,
    OWNER_SUBJECT_RE,
    failCode,
    childIssuePath(parentPath, "ownerSubjectId"),
  );
  return copyOwner(Object.freeze({ appId, ownerSubjectId }));
}

export function parseSecureBodyBinding(
  input: unknown,
  failCode: AppDataDomainErrorCode,
  parentPath: string,
): AppDataPresence<{ readonly ref: ExactRef<"secure-content"> }> {
  const objectValue = inspectPlainObject(input, failCode, parentPath);
  const keys = ownStringKeys(objectValue, failCode);
  if (keys.includes("presence") === false) {
    failIssue(failCode, childIssuePath(parentPath, "presence"));
  }
  const presence = readDataValue(objectValue, "presence", failCode, childIssuePath(parentPath, "presence"));
  if (presence === "absent") {
    rejectClosedKeys(keys, ["presence"], failCode, parentPath);
    return Object.freeze({ presence: "absent" });
  }
  if (presence === "present") {
    rejectClosedKeys(keys, ["presence", "ref"], failCode, parentPath);
    const ref = parseExactRef(
      readDataValue(objectValue, "ref", failCode, childIssuePath(parentPath, "ref")),
      "secure-content",
      failCode,
      childIssuePath(parentPath, "ref"),
    );
    return Object.freeze({ presence: "present", ref });
  }
  failIssue(failCode, childIssuePath(parentPath, "presence"));
}

function parseExecutableProtocol(
  input: unknown,
  failCode: AppDataDomainErrorCode,
  parentPath: string,
): AppDataExecutableProtocolV1 {
  const objectValue = readClosedObject(input, PROTOCOL_KEYS, failCode, parentPath);
  const key = readUtf8Pattern(
    readDataValue(objectValue, "key", failCode, childIssuePath(parentPath, "key")),
    1,
    128,
    PROTOCOL_TOKEN_RE,
    failCode,
    childIssuePath(parentPath, "key"),
  );
  const version = readUtf8Pattern(
    readDataValue(objectValue, "version", failCode, childIssuePath(parentPath, "version")),
    1,
    64,
    PROTOCOL_TOKEN_RE,
    failCode,
    childIssuePath(parentPath, "version"),
  );
  const fingerprint = readDigest(
    readDataValue(objectValue, "fingerprint", failCode, childIssuePath(parentPath, "fingerprint")),
    failCode,
    childIssuePath(parentPath, "fingerprint"),
  );
  return Object.freeze({ key, version, fingerprint });
}

function parseLimits(
  input: unknown,
  failCode: AppDataDomainErrorCode,
  parentPath: string,
): AppDataCollectionLimitsV1 {
  const objectValue = readClosedObject(input, LIMIT_KEYS, failCode, parentPath);
  const maxMetadataBytes = readDataValue(
    objectValue,
    "maxMetadataBytes",
    failCode,
    childIssuePath(parentPath, "maxMetadataBytes"),
  );
  const maxSecureBodyBytes = readDataValue(
    objectValue,
    "maxSecureBodyBytes",
    failCode,
    childIssuePath(parentPath, "maxSecureBodyBytes"),
  );
  const maxBatchMutations = readDataValue(
    objectValue,
    "maxBatchMutations",
    failCode,
    childIssuePath(parentPath, "maxBatchMutations"),
  );
  const maxPageSize = readDataValue(
    objectValue,
    "maxPageSize",
    failCode,
    childIssuePath(parentPath, "maxPageSize"),
  );
  if (!isLimit(maxMetadataBytes, 1, 524288)) {
    failIssue(failCode, childIssuePath(parentPath, "maxMetadataBytes"));
  }
  if (!isLimit(maxSecureBodyBytes, 1, 65536)) {
    failIssue(failCode, childIssuePath(parentPath, "maxSecureBodyBytes"));
  }
  if (!isLimit(maxBatchMutations, 1, 100)) {
    failIssue(failCode, childIssuePath(parentPath, "maxBatchMutations"));
  }
  if (!isLimit(maxPageSize, 1, 200)) {
    failIssue(failCode, childIssuePath(parentPath, "maxPageSize"));
  }
  return Object.freeze({ maxMetadataBytes, maxSecureBodyBytes, maxBatchMutations, maxPageSize });
}

function isLimit(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number"
    && Number.isInteger(value)
    && !Object.is(value, -0)
    && value >= minimum
    && value <= maximum;
}

function parseCompiledSchema(
  input: unknown,
  failCode: AppDataDomainErrorCode,
  parentPath: string,
): CompiledJsonSchemaV1 {
  const result = validateCompiledJsonSchemaOutputV1(input);
  if (result.status !== "valid") {
    failIssue(failCode, remapIssuePath(parentPath, result.issue.path), result.issue.code);
  }
  return result.schema;
}

function parseSecureBodySchema(
  input: unknown,
  failCode: AppDataDomainErrorCode,
  parentPath: string,
): AppDataPresence<{ readonly schema: CompiledJsonSchemaV1 }> {
  const objectValue = inspectPlainObject(input, failCode, parentPath);
  const keys = ownStringKeys(objectValue, failCode);
  if (!keys.includes("presence")) failIssue(failCode, childIssuePath(parentPath, "presence"));
  const presence = readDataValue(objectValue, "presence", failCode, childIssuePath(parentPath, "presence"));
  if (presence === "absent") {
    rejectClosedKeys(keys, ["presence"], failCode, parentPath);
    return Object.freeze({ presence: "absent" });
  }
  if (presence === "present") {
    rejectClosedKeys(keys, ["presence", "schema"], failCode, parentPath);
    const schema = parseCompiledSchema(
      readDataValue(objectValue, "schema", failCode, childIssuePath(parentPath, "schema")),
      failCode,
      childIssuePath(parentPath, "schema"),
    );
    return Object.freeze({ presence: "present", schema });
  }
  failIssue(failCode, childIssuePath(parentPath, "presence"));
}

function parseMigrationChain(
  input: unknown,
  recordSchemaVersion: AppDataSchemaVersion,
  migrationBaseSchemaVersion: AppDataSchemaVersion,
): readonly AppDataMigrationStepV1[] {
  const failCode = "APP_DATA_COLLECTION_INVALID" as const;
  const values = inspectClosedArray(input, failCode, "/migrationChain");
  const steps: AppDataMigrationStepV1[] = [];
  for (let index = 0; index < values.length; index += 1) {
    const path = childIssuePath("/migrationChain", String(index));
    const objectValue = readClosedObject(values[index], STEP_KEYS, failCode, path);
    const fromSchemaVersion = readSchemaVersion(
      readDataValue(objectValue, "fromSchemaVersion", failCode, childIssuePath(path, "fromSchemaVersion")),
      failCode,
      childIssuePath(path, "fromSchemaVersion"),
    );
    const toSchemaVersion = readSchemaVersion(
      readDataValue(objectValue, "toSchemaVersion", failCode, childIssuePath(path, "toSchemaVersion")),
      failCode,
      childIssuePath(path, "toSchemaVersion"),
    );
    const migrator = parseExecutableProtocol(
      readDataValue(objectValue, "migrator", failCode, childIssuePath(path, "migrator")),
      failCode,
      childIssuePath(path, "migrator"),
    );
    steps.push(Object.freeze({ fromSchemaVersion, toSchemaVersion, migrator }));
  }

  const incompatible = "APP_DATA_COLLECTION_INCOMPATIBLE" as const;
  if (migrationBaseSchemaVersion > recordSchemaVersion) {
    failIssue(incompatible, "/migrationBaseSchemaVersion");
  }
  const expectedLength = recordSchemaVersion - migrationBaseSchemaVersion;
  if (expectedLength > 64 || steps.length > 64 || steps.length !== expectedLength) {
    failIssue(incompatible, "/migrationChain");
  }
  if (recordSchemaVersion === 1) {
    if (migrationBaseSchemaVersion !== 1 || steps.length !== 0) {
      failIssue(incompatible, "/migrationChain");
    }
    return Object.freeze(steps);
  }
  const first = steps[0];
  if (first === undefined) failIssue(incompatible, "/migrationChain");
  if (first.fromSchemaVersion !== migrationBaseSchemaVersion) {
    failIssue(incompatible, "/migrationChain/0/fromSchemaVersion");
  }
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index];
    if (step === undefined) failIssue(incompatible, "/migrationChain");
    if (step.toSchemaVersion !== step.fromSchemaVersion + 1) {
      failIssue(incompatible, childIssuePath(childIssuePath("/migrationChain", String(index)), "toSchemaVersion"));
    }
    if (index > 0) {
      const previous = steps[index - 1];
      if (previous === undefined || step.fromSchemaVersion !== previous.toSchemaVersion) {
        failIssue(incompatible, childIssuePath(childIssuePath("/migrationChain", String(index)), "fromSchemaVersion"));
      }
    }
  }
  const last = steps[steps.length - 1];
  if (last === undefined || last.toSchemaVersion !== recordSchemaVersion) {
    failIssue(
      incompatible,
      childIssuePath(childIssuePath("/migrationChain", String(steps.length - 1)), "toSchemaVersion"),
    );
  }
  return Object.freeze(steps);
}

function parseDataClass(value: unknown): AppDataClass {
  if (value === "metadata" || value === "secure_content" || value === "mixed") return value;
  failIssue("APP_DATA_COLLECTION_INVALID", "/dataClass");
}

function parseQuarantinePolicy(value: unknown): AppDataQuarantinePolicy {
  if (value === "allow_healthy_records" || value === "fail_collection") return value;
  failIssue("APP_DATA_COLLECTION_INVALID", "/quarantinePolicy");
}

function definitionProjection(definition: {
  readonly collectionId: string;
  readonly recordSchemaVersion: AppDataSchemaVersion;
  readonly migrationBaseSchemaVersion: AppDataSchemaVersion;
  readonly dataClass: AppDataClass;
  readonly metadataSchema: CompiledJsonSchemaV1;
  readonly secureBodySchema: AppDataPresence<{ readonly schema: CompiledJsonSchemaV1 }>;
  readonly validator: AppDataExecutableProtocolV1;
  readonly migrationChain: readonly AppDataMigrationStepV1[];
  readonly limits: AppDataCollectionLimitsV1;
  readonly quarantinePolicy: AppDataQuarantinePolicy;
}): unknown {
  return {
    collectionId: definition.collectionId,
    dataClass: definition.dataClass,
    definitionSchemaVersion: 1,
    limits: {
      maxBatchMutations: definition.limits.maxBatchMutations,
      maxMetadataBytes: definition.limits.maxMetadataBytes,
      maxPageSize: definition.limits.maxPageSize,
      maxSecureBodyBytes: definition.limits.maxSecureBodyBytes,
    },
    metadataSchemaFingerprint: definition.metadataSchema.schemaFingerprint,
    migrationBaseSchemaVersion: definition.migrationBaseSchemaVersion,
    migrationChain: definition.migrationChain.map((step) => ({
      fromSchemaVersion: step.fromSchemaVersion,
      migrator: {
        fingerprint: step.migrator.fingerprint,
        key: step.migrator.key,
        version: step.migrator.version,
      },
      toSchemaVersion: step.toSchemaVersion,
    })),
    quarantinePolicy: definition.quarantinePolicy,
    recordSchemaVersion: definition.recordSchemaVersion,
    retention: { kind: "until_explicit_purge" },
    secureBodySchema: definition.secureBodySchema.presence === "absent"
      ? { presence: "absent" }
      : { presence: "present", schemaFingerprint: definition.secureBodySchema.schema.schemaFingerprint },
    validator: {
      fingerprint: definition.validator.fingerprint,
      key: definition.validator.key,
      version: definition.validator.version,
    },
  };
}

function finishDefinition(
  fields: Omit<CanonicalAppDataCollectionDefinitionV1, "definitionSchemaVersion" | "definitionFingerprint">,
  expectedFingerprint?: AppDataDigest,
): CanonicalAppDataCollectionDefinitionV1 {
  const definitionFingerprint = projectionFingerprint(
    DEFINITION_FINGERPRINT_PREFIX,
    definitionProjection(fields),
    "APP_DATA_COLLECTION_INVALID",
  );
  if (expectedFingerprint !== undefined && expectedFingerprint !== definitionFingerprint) {
    failIssue("APP_DATA_COLLECTION_INVALID", "/definitionFingerprint");
  }
  return deepFreeze({
    definitionSchemaVersion: 1 as const,
    ...fields,
    definitionFingerprint,
  });
}

function parseDefinitionFields(
  objectValue: object,
  includeCanonicalKeys: boolean,
): CanonicalAppDataCollectionDefinitionV1 {
  const failCode = "APP_DATA_COLLECTION_INVALID" as const;
  const collectionId = readUtf8Pattern(
    readDataValue(objectValue, "collectionId", failCode, "/collectionId"),
    1,
    128,
    COLLECTION_ID_RE,
    failCode,
    "/collectionId",
  );
  const recordSchemaVersion = readSchemaVersion(
    readDataValue(objectValue, "recordSchemaVersion", failCode, "/recordSchemaVersion"),
    failCode,
    "/recordSchemaVersion",
  );
  const migrationBaseSchemaVersion = readSchemaVersion(
    readDataValue(objectValue, "migrationBaseSchemaVersion", failCode, "/migrationBaseSchemaVersion"),
    failCode,
    "/migrationBaseSchemaVersion",
  );
  const dataClass = parseDataClass(readDataValue(objectValue, "dataClass", failCode, "/dataClass"));
  const secureBodyRaw = inspectPlainObject(
    readDataValue(objectValue, "secureBodySchema", failCode, "/secureBodySchema"),
    failCode,
    "/secureBodySchema",
  );
  const secureBodyKeys = ownStringKeys(secureBodyRaw, failCode);
  if (!secureBodyKeys.includes("presence")) failIssue(failCode, "/secureBodySchema/presence");
  const securePresence = readDataValue(secureBodyRaw, "presence", failCode, "/secureBodySchema/presence");
  if (securePresence !== "absent" && securePresence !== "present") {
    failIssue(failCode, "/secureBodySchema/presence");
  }
  if (dataClass === "metadata" && securePresence !== "absent") {
    failIssue(failCode, "/secureBodySchema");
  }
  if ((dataClass === "secure_content" || dataClass === "mixed") && securePresence !== "present") {
    failIssue(failCode, "/secureBodySchema");
  }
  const metadataSchema = parseCompiledSchema(
    readDataValue(objectValue, "metadataSchema", failCode, "/metadataSchema"),
    failCode,
    "/metadataSchema",
  );
  const secureBodySchema = parseSecureBodySchema(
    readDataValue(objectValue, "secureBodySchema", failCode, "/secureBodySchema"),
    failCode,
    "/secureBodySchema",
  )
  const validator = parseExecutableProtocol(
    readDataValue(objectValue, "validator", failCode, "/validator"),
    failCode,
    "/validator",
  );
  const migrationChain = parseMigrationChain(
    readDataValue(objectValue, "migrationChain", failCode, "/migrationChain"),
    recordSchemaVersion,
    migrationBaseSchemaVersion,
  );
  const limits = parseLimits(readDataValue(objectValue, "limits", failCode, "/limits"), failCode, "/limits");
  const retentionObject = readClosedObject(
    readDataValue(objectValue, "retention", failCode, "/retention"),
    ["kind"],
    failCode,
    "/retention",
  );
  const retentionKind = readDataValue(retentionObject, "kind", failCode, "/retention/kind");
  if (retentionKind !== "until_explicit_purge") failIssue(failCode, "/retention/kind");
  const quarantinePolicy = parseQuarantinePolicy(
    readDataValue(objectValue, "quarantinePolicy", failCode, "/quarantinePolicy"),
  );
  let expectedFingerprint: AppDataDigest | undefined;
  if (includeCanonicalKeys) {
    const schemaVersion = readDataValue(objectValue, "definitionSchemaVersion", failCode, "/definitionSchemaVersion");
    if (schemaVersion !== 1) failIssue(failCode, "/definitionSchemaVersion");
    expectedFingerprint = readDigest(
      readDataValue(objectValue, "definitionFingerprint", failCode, "/definitionFingerprint"),
      failCode,
      "/definitionFingerprint",
    );
  }
  return finishDefinition(
    {
      collectionId,
      recordSchemaVersion,
      migrationBaseSchemaVersion,
      dataClass,
      metadataSchema,
      secureBodySchema,
      validator,
      migrationChain,
      limits,
      retention: Object.freeze({ kind: "until_explicit_purge" as const }),
      quarantinePolicy,
    },
    expectedFingerprint,
  );
}

export function parseDefinitionInput(input: unknown): CanonicalAppDataCollectionDefinitionV1 {
  const objectValue = readClosedObject(
    input,
    DEFINITION_INPUT_KEYS,
    "APP_DATA_COLLECTION_INVALID",
    "",
  );
  return parseDefinitionFields(objectValue, false);
}

export function parseCanonicalDefinition(
  input: unknown,
  parentPath = "",
): CanonicalAppDataCollectionDefinitionV1 {
  const objectValue = readClosedObject(
    input,
    DEFINITION_CANONICAL_KEYS,
    "APP_DATA_COLLECTION_INVALID",
    parentPath,
  );
  return parseDefinitionFields(objectValue, true);
}

function parseCollectionState(
  value: unknown,
  failCode: AppDataDomainErrorCode,
  path: string,
): AppDataCollectionState {
  if (typeof value !== "string" || !COLLECTION_STATES.has(value as AppDataCollectionState)) {
    failIssue(failCode, path);
  }
  return value as AppDataCollectionState;
}

function parseTerminal(
  input: unknown,
  state: AppDataCollectionState,
): AppDataCollectionStateSnapshotV1["terminal"] {
  const failCode = "APP_DATA_COLLECTION_INVALID" as const;
  const objectValue = inspectPlainObject(input, failCode, "/terminal");
  const keys = ownStringKeys(objectValue, failCode);
  if (!keys.includes("presence")) failIssue(failCode, "/terminal/presence");
  const presence = readDataValue(objectValue, "presence", failCode, "/terminal/presence");
  if (presence === "absent") {
    rejectClosedKeys(keys, ["presence"], failCode, "/terminal");
    if (state === "purged") failIssue(failCode, "/terminal");
    return Object.freeze({ presence: "absent" });
  }
  if (presence === "present") {
    rejectClosedKeys(keys, ["presence", "previousState", "purgeOutcome"], failCode, "/terminal");
    if (state !== "purged") failIssue(failCode, "/terminal");
    const previousState = readDataValue(objectValue, "previousState", failCode, "/terminal/previousState");
    const purgeOutcome = readDataValue(objectValue, "purgeOutcome", failCode, "/terminal/purgeOutcome");
    if (previousState !== "purging" && previousState !== "reconciliation_required") {
      failIssue(failCode, "/terminal/previousState");
    }
    if (purgeOutcome !== "completed" && purgeOutcome !== "reconciled_destroyed") {
      failIssue(failCode, "/terminal/purgeOutcome");
    }
    return Object.freeze({ presence: "present", previousState, purgeOutcome });
  }
  failIssue(failCode, "/terminal/presence");
}

export function parseCollectionSnapshot(input: unknown): AppDataCollectionStateSnapshotV1 {
  const failCode = "APP_DATA_COLLECTION_INVALID" as const;
  const objectValue = readClosedObject(input, SNAPSHOT_KEYS, failCode, "");
  const stateSchemaVersion = readDataValue(objectValue, "stateSchemaVersion", failCode, "/stateSchemaVersion");
  if (stateSchemaVersion !== 1) failIssue(failCode, "/stateSchemaVersion");
  const collectionRef = parseExactRef(
    readDataValue(objectValue, "collectionRef", failCode, "/collectionRef"),
    "app-data-collection",
    failCode,
    "/collectionRef",
  );
  const owner = parseOwner(readDataValue(objectValue, "owner", failCode, "/owner"), failCode, "/owner");
  const definition = parseCanonicalDefinition(
    readDataValue(objectValue, "definition", failCode, "/definition"),
    "/definition",
  );
  if (definition.collectionId !== collectionRef.id) failIssue(failCode, "/collectionRef/id");
  const state = parseCollectionState(readDataValue(objectValue, "state", failCode, "/state"), failCode, "/state");
  const terminal = parseTerminal(readDataValue(objectValue, "terminal", failCode, "/terminal"), state);
  const createdAtMs = readClock(
    readDataValue(objectValue, "createdAtMs", failCode, "/createdAtMs"),
    failCode,
    "/createdAtMs",
  );
  const updatedAtMs = readClock(
    readDataValue(objectValue, "updatedAtMs", failCode, "/updatedAtMs"),
    failCode,
    "/updatedAtMs",
  );
  return deepFreeze({
    stateSchemaVersion: 1 as const,
    collectionRef,
    owner,
    definition,
    state,
    terminal,
    createdAtMs,
    updatedAtMs,
  });
}

function parseTransitionIntent(value: unknown): AppDataCollectionTransitionIntentV1 {
  if (typeof value !== "string" || !TRANSITION_INTENTS.has(value as AppDataCollectionTransitionIntentV1)) {
    failIssue("APP_DATA_COLLECTION_INVALID", "/intent");
  }
  return value as AppDataCollectionTransitionIntentV1;
}

function parseAcceptedNewerDefinition(
  input: unknown,
): AppDataCollectionTransitionCommandV1["acceptedNewerDefinition"] {
  const failCode = "APP_DATA_COLLECTION_INVALID" as const;
  const objectValue = inspectPlainObject(input, failCode, "/acceptedNewerDefinition");
  const keys = ownStringKeys(objectValue, failCode);
  if (!keys.includes("presence")) failIssue(failCode, "/acceptedNewerDefinition/presence");
  const presence = readDataValue(objectValue, "presence", failCode, "/acceptedNewerDefinition/presence");
  if (presence === "absent") {
    rejectClosedKeys(keys, ["presence"], failCode, "/acceptedNewerDefinition");
    return Object.freeze({ presence: "absent" });
  }
  if (presence === "present") {
    rejectClosedKeys(keys, ["presence", "definition"], failCode, "/acceptedNewerDefinition");
    const definition = parseCanonicalDefinition(
      readDataValue(objectValue, "definition", failCode, "/acceptedNewerDefinition/definition"),
      "/acceptedNewerDefinition/definition",
    );
    return Object.freeze({ presence: "present", definition });
  }
  failIssue(failCode, "/acceptedNewerDefinition/presence");
}

export function parseTransitionCommand(input: unknown): AppDataCollectionTransitionCommandV1 {
  const failCode = "APP_DATA_COLLECTION_INVALID" as const;
  const objectValue = readClosedObject(input, TRANSITION_KEYS, failCode, "");
  const transitionSchemaVersion = readDataValue(
    objectValue,
    "transitionSchemaVersion",
    failCode,
    "/transitionSchemaVersion",
  );
  if (transitionSchemaVersion !== 1) failIssue(failCode, "/transitionSchemaVersion");
  return deepFreeze({
    transitionSchemaVersion: 1 as const,
    collectionRef: parseExactRef(
      readDataValue(objectValue, "collectionRef", failCode, "/collectionRef"),
      "app-data-collection",
      failCode,
      "/collectionRef",
    ),
    owner: parseOwner(readDataValue(objectValue, "owner", failCode, "/owner"), failCode, "/owner"),
    definitionFingerprint: readDigest(
      readDataValue(objectValue, "definitionFingerprint", failCode, "/definitionFingerprint"),
      failCode,
      "/definitionFingerprint",
    ),
    intent: parseTransitionIntent(readDataValue(objectValue, "intent", failCode, "/intent")),
    acceptedNewerDefinition: parseAcceptedNewerDefinition(
      readDataValue(objectValue, "acceptedNewerDefinition", failCode, "/acceptedNewerDefinition"),
    ),
    clockMs: readClock(readDataValue(objectValue, "clockMs", failCode, "/clockMs"), failCode, "/clockMs"),
  });
}

function transitionProjection(transition: AppDataCollectionTransitionCommandV1): unknown {
  return {
    acceptedNewerDefinition: transition.acceptedNewerDefinition.presence === "absent"
      ? { presence: "absent" }
      : {
        presence: "present",
        definitionFingerprint: transition.acceptedNewerDefinition.definition.definitionFingerprint,
      },
    clockMs: transition.clockMs,
    collectionRefBinding: computeRefBinding(
      transition.collectionRef,
      "app-data-collection",
      "APP_DATA_COLLECTION_INVALID",
      "/collectionRef",
    ),
    definitionFingerprint: transition.definitionFingerprint,
    intent: transition.intent,
    ownerDigest: computeOwnerDigest(transition.owner, "APP_DATA_COLLECTION_INVALID", "/owner"),
    transitionSchemaVersion: 1,
  };
}

function requireAbsentNewer(
  transition: AppDataCollectionTransitionCommandV1,
): void {
  if (transition.acceptedNewerDefinition.presence !== "absent") {
    fail("APP_DATA_COLLECTION_INCOMPATIBLE", { collectionRef: transition.collectionRef });
  }
}

function requirePresentNewer(
  current: AppDataCollectionStateSnapshotV1,
  transition: AppDataCollectionTransitionCommandV1,
): CanonicalAppDataCollectionDefinitionV1 {
  if (transition.acceptedNewerDefinition.presence !== "present") {
    fail("APP_DATA_COLLECTION_INCOMPATIBLE", {
      collectionRef: current.collectionRef,
      currentState: current.state,
    });
  }
  const newer = transition.acceptedNewerDefinition.definition;
  if (
    newer.collectionId !== current.definition.collectionId
    || newer.recordSchemaVersion <= current.definition.recordSchemaVersion
    || newer.migrationBaseSchemaVersion > current.definition.recordSchemaVersion
    || newer.definitionFingerprint === current.definition.definitionFingerprint
  ) {
    fail("APP_DATA_COLLECTION_INCOMPATIBLE", {
      collectionRef: current.collectionRef,
      currentState: current.state,
      currentSchemaVersion: current.definition.recordSchemaVersion,
      targetSchemaVersion: newer.recordSchemaVersion,
    });
  }
  return newer;
}

function reduceCollectionEdge(
  current: AppDataCollectionStateSnapshotV1,
  transition: AppDataCollectionTransitionCommandV1,
): AppDataCollectionStateSnapshotV1 {
  if (
    !refsEqual(current.collectionRef, transition.collectionRef)
    || !ownersEqual(current.owner, transition.owner)
    || current.definition.definitionFingerprint !== transition.definitionFingerprint
  ) {
    fail("APP_DATA_COLLECTION_INCOMPATIBLE", {
      collectionRef: current.collectionRef,
      currentState: current.state,
    });
  }
  if (transition.clockMs < current.updatedAtMs) {
    failIssue("APP_DATA_COLLECTION_INVALID", "/clockMs");
  }
  if (current.state === "purged") {
    fail("APP_DATA_COLLECTION_INCOMPATIBLE", {
      collectionRef: current.collectionRef,
      currentState: current.state,
    });
  }

  let nextState: AppDataCollectionState | undefined;
  let nextDefinition = current.definition;
  let nextTerminal: AppDataCollectionStateSnapshotV1["terminal"] = Object.freeze({ presence: "absent" });

  if (current.state === "registered" && transition.intent === "compatibility_ready") {
    requireAbsentNewer(transition);
    nextState = "ready";
  } else if (current.state === "registered" && transition.intent === "migration_required") {
    requireAbsentNewer(transition);
    nextState = "migration_required";
  } else if (current.state === "registered" && transition.intent === "compatibility_failed") {
    requireAbsentNewer(transition);
    nextState = "failed";
  } else if (
    (current.state === "ready" || current.state === "ready_with_quarantine" || current.state === "failed")
    && transition.intent === "migration_required"
  ) {
    nextDefinition = requirePresentNewer(current, transition);
    nextState = "migration_required";
  } else if (current.state === "migration_required" && transition.intent === "migration_started") {
    requireAbsentNewer(transition);
    nextState = "migrating";
  } else if (current.state === "migrating" && transition.intent === "migration_completed_clean") {
    requireAbsentNewer(transition);
    nextState = "ready";
  } else if (current.state === "migrating" && transition.intent === "migration_completed_with_quarantine") {
    requireAbsentNewer(transition);
    if (current.definition.quarantinePolicy !== "allow_healthy_records") {
      fail("APP_DATA_COLLECTION_INCOMPATIBLE", {
        collectionRef: current.collectionRef,
        currentState: current.state,
      });
    }
    nextState = "ready_with_quarantine";
  } else if (current.state === "migrating" && transition.intent === "migration_failed") {
    requireAbsentNewer(transition);
    nextState = "failed";
  } else if (
    (current.state === "ready" || current.state === "ready_with_quarantine" || current.state === "failed")
    && transition.intent === "purge_started"
  ) {
    requireAbsentNewer(transition);
    nextState = "purging";
  } else if (current.state === "purging" && transition.intent === "purge_completed") {
    requireAbsentNewer(transition);
    nextState = "purged";
    nextTerminal = Object.freeze({
      presence: "present" as const,
      previousState: "purging" as const,
      purgeOutcome: "completed" as const,
    });
  } else if (current.state === "purging" && transition.intent === "purge_uncertain") {
    requireAbsentNewer(transition);
    nextState = "reconciliation_required";
  } else if (current.state === "reconciliation_required" && transition.intent === "reconciled_destroyed") {
    requireAbsentNewer(transition);
    nextState = "purged";
    nextTerminal = Object.freeze({
      presence: "present" as const,
      previousState: "reconciliation_required" as const,
      purgeOutcome: "reconciled_destroyed" as const,
    });
  } else if (current.state === "reconciliation_required" && transition.intent === "reconciled_not_destroyed") {
    requireAbsentNewer(transition);
    nextState = "purging";
  }

  if (nextState === undefined) {
    fail("APP_DATA_COLLECTION_INCOMPATIBLE", {
      collectionRef: current.collectionRef,
      currentState: current.state,
    });
  }

  return deepFreeze({
    stateSchemaVersion: 1 as const,
    collectionRef: copyExactRef(current.collectionRef),
    owner: copyOwner(current.owner),
    definition: nextDefinition,
    state: nextState,
    terminal: nextTerminal,
    createdAtMs: current.createdAtMs,
    updatedAtMs: transition.clockMs,
  });
}

export function projectAppDataCollectionAdminStateV1(
  snapshot: AppDataCollectionStateSnapshotV1,
): AppDataCollectionAdminProjectionV1 {
  const ownerDigest = computeOwnerDigest(snapshot.owner, "APP_DATA_COLLECTION_INVALID", "/owner");
  if (snapshot.state === "purged" && snapshot.terminal.presence === "present") {
    return deepFreeze({
      kind: "tombstone_intent" as const,
      collectionRef: copyExactRef(snapshot.collectionRef),
      ownerDigest,
      definitionFingerprint: snapshot.definition.definitionFingerprint,
      previousState: snapshot.terminal.previousState,
      purgeOutcome: snapshot.terminal.purgeOutcome,
      updatedAtMs: snapshot.updatedAtMs,
    });
  }
  const adminState = snapshot.state === "ready" || snapshot.state === "ready_with_quarantine"
    ? "active" as const
    : "disabled" as const;
  return deepFreeze({
    kind: "live_state" as const,
    collectionRef: copyExactRef(snapshot.collectionRef),
    ownerDigest,
    definitionFingerprint: snapshot.definition.definitionFingerprint,
    adminState,
    updatedAtMs: snapshot.updatedAtMs,
  });
}

export function validateCanonicalAppDataCollectionDefinitionV1(
  input: unknown,
): AppDataDomainResult<CanonicalAppDataCollectionDefinitionV1> {
  return wrapDomain("APP_DATA_COLLECTION_INVALID", () => parseDefinitionInput(input));
}

export function createRegisteredAppDataCollectionSnapshotV1(
  input: unknown,
): AppDataDomainResult<AppDataCollectionStateSnapshotV1> {
  return wrapDomain("APP_DATA_COLLECTION_INVALID", () => {
    const objectValue = readClosedObject(input, CREATE_SNAPSHOT_KEYS, "APP_DATA_COLLECTION_INVALID", "");
    const definition = parseDefinitionInput(
      readDataValue(objectValue, "definition", "APP_DATA_COLLECTION_INVALID", "/definition"),
    );
    const owner = parseOwner(
      readDataValue(objectValue, "owner", "APP_DATA_COLLECTION_INVALID", "/owner"),
      "APP_DATA_COLLECTION_INVALID",
      "/owner",
    );
    const collectionRevision = readRevision(
      readDataValue(objectValue, "collectionRevision", "APP_DATA_COLLECTION_INVALID", "/collectionRevision"),
      "APP_DATA_COLLECTION_INVALID",
      "/collectionRevision",
    );
    const clockMs = readClock(
      readDataValue(objectValue, "clockMs", "APP_DATA_COLLECTION_INVALID", "/clockMs"),
      "APP_DATA_COLLECTION_INVALID",
      "/clockMs",
    );
    const collectionRef = parseExactRef(
      { kind: "app-data-collection", id: definition.collectionId, revision: collectionRevision },
      "app-data-collection",
      "APP_DATA_COLLECTION_INVALID",
      "/collectionRevision",
    );
    return deepFreeze({
      stateSchemaVersion: 1 as const,
      collectionRef,
      owner,
      definition,
      state: "registered" as const,
      terminal: Object.freeze({ presence: "absent" as const }),
      createdAtMs: clockMs,
      updatedAtMs: clockMs,
    });
  });
}

export function reduceAppDataCollectionStateV1(
  input: unknown,
): AppDataDomainResult<Readonly<{
  next: AppDataCollectionStateSnapshotV1;
  transitionFingerprint: AppDataDigest;
  adminProjection: AppDataCollectionAdminProjectionV1;
}>> {
  return wrapDomain("APP_DATA_COLLECTION_INVALID", () => {
    const objectValue = readClosedObject(input, REDUCE_COLLECTION_KEYS, "APP_DATA_COLLECTION_INVALID", "");
    const currentPresence = inspectPlainObject(
      readDataValue(objectValue, "current", "APP_DATA_COLLECTION_INVALID", "/current"),
      "APP_DATA_COLLECTION_INVALID",
      "/current",
    );
    const currentKeys = ownStringKeys(currentPresence, "APP_DATA_COLLECTION_INVALID");
    if (!currentKeys.includes("presence")) failIssue("APP_DATA_COLLECTION_INVALID", "/current/presence");
    const presence = readDataValue(currentPresence, "presence", "APP_DATA_COLLECTION_INVALID", "/current/presence");
    if (presence !== "present") failIssue("APP_DATA_COLLECTION_INVALID", "/current/presence");
    rejectClosedKeys(currentKeys, ["presence", "snapshot"], "APP_DATA_COLLECTION_INVALID", "/current");
    const current = parseCollectionSnapshot(
      readDataValue(currentPresence, "snapshot", "APP_DATA_COLLECTION_INVALID", "/current/snapshot"),
    );
    const transition = parseTransitionCommand(
      readDataValue(objectValue, "transition", "APP_DATA_COLLECTION_INVALID", "/transition"),
    );
    const next = reduceCollectionEdge(current, transition);
    return deepFreeze({
      next,
      transitionFingerprint: projectionFingerprint(
        TRANSITION_FINGERPRINT_PREFIX,
        transitionProjection(transition),
        "APP_DATA_COLLECTION_INVALID",
      ),
      adminProjection: projectAppDataCollectionAdminStateV1(next),
    });
  });
}

export function metadataEncodingLimits(maxMetadataBytes: number): AppDataProjectionLimitsV1 {
  return Object.freeze({
    ...APP_DATA_PROJECTION_ENCODING_LIMITS_V1,
    maxCanonicalBytes: Math.min(maxMetadataBytes, 524288),
  });
}

export function detachCanonicalJson(
  input: unknown,
  failCode: AppDataDomainErrorCode,
  parentPath: string,
  limits: AppDataProjectionLimitsV1 = APP_DATA_PROJECTION_ENCODING_LIMITS_V1,
): CanonicalJson {
  return encodeProjectionBytes(input, failCode, parentPath, limits).value;
}
