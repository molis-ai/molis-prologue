import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  ClockPort,
  StablePage,
} from "../host/contract.js";
import type { ExactRef, OwnerScope } from "../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../kernel/identity.js";
import { encodeCanonicalJsonValueV1 } from "../kernel/canonical-json.js";
import { sha256Digest } from "../kernel/sha256.js";
import { createRuntimeHostError } from "../kernel/runtime-error.js";
import { createAdminError } from "../kernel/admin/errors.js";
import { validateExactRef } from "../kernel/admin/exact-ref.js";
import {
  canonicalizeAdminDefinition,
  createImmutableAdminSnapshot,
  type AdminSnapshot,
  type AdminSnapshotCodec,
  type CanonicalAdminDefinition,
} from "../kernel/admin/snapshot.js";
import type { AdminMutationDigest } from "../kernel/admin/commands.js";
import {
  createAdminMutationLedger,
  createAdminMutationService,
  type AdminMutationService,
} from "../kernel/admin/mutation-service.js";
import {
  createAdminStoredRecordCodec,
  type AdminStoredRecord,
} from "../kernel/admin/stored-record.js";
import { createAdminTombstoneCodec } from "../kernel/admin/tombstone.js";
import {
  createAdminQueryService,
  type AdminQueryCodec,
  type AdminQueryService,
} from "../kernel/admin/queries.js";
import type { ExecutableAttachmentRegistry } from "../kernel/admin/attachment-registry.js";
import type { AdminDeleteService } from "../kernel/admin/delete-service.js";
import { createAppDataCollectionAdminDeletion } from "./application/memory-collection-reference-truth.js";
import {
  APP_DATA_PROJECTION_ENCODING_LIMITS_V1,
  concatBytes,
  parseCanonicalDefinition,
  type CanonicalAppDataCollectionDefinitionV1,
} from "./domain/collection.js";
import type { AppDataClass, AppDataDigest, AppDataSchemaVersion } from "./domain/errors.js";

export const APP_DATA_COLLECTION_KIND = "app-data-collection" as const;
export type AppDataCollectionKind = typeof APP_DATA_COLLECTION_KIND;

export const APP_DATA_ADMIN_CHANGED_FIELDS_PREFIX_V1 =
  "prologue-app-data-collection-admin-changed-fields-v1\0";

export type AppDataCollectionCallbackV1 = object | ((...args: never) => unknown);

export interface AppDataCollectionFilterV1 {
  readonly schemaVersion: 1;
}

export interface AppDataCollectionSummaryV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly collectionId: string;
  readonly definitionFingerprint: AppDataDigest;
  readonly dataClass: AppDataClass;
  readonly recordSchemaVersion: AppDataSchemaVersion;
  readonly adminState: "active" | "disabled";
}

export interface AppDataCollectionRegistryDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly attachments: ExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>;
}

export interface AppDataCollectionAdminBindingV1 {
  readonly kind: "app-data-collection";
  readonly storedRecordCodec: CanonicalStoreCodec<
    AdminStoredRecord<"app-data-collection", CanonicalAppDataCollectionDefinitionV1>
  >;
  readonly query: AdminQueryService<
    "app-data-collection",
    CanonicalAppDataCollectionDefinitionV1,
    AppDataCollectionFilterV1,
    AppDataCollectionSummaryV1
  >;
}

export interface AppDataCollectionAdminKernelV1 extends AppDataCollectionAdminBindingV1 {
  readonly owner: OwnerScope;
  readonly mutation: AdminMutationService<"app-data-collection", CanonicalAppDataCollectionDefinitionV1>;
  readonly deletion: AdminDeleteService<"app-data-collection">;
  readonly definitionCodec: AdminSnapshotCodec<
    "app-data-collection",
    CanonicalAppDataCollectionDefinitionV1
  >;
}

const KIND = APP_DATA_COLLECTION_KIND;
const REGISTRATION_VERSION = 1;
const SCHEMA_VERSION = "1";
const SNAPSHOT_CODEC_ID = "admin-snapshot-app-data-collection";
const MAX_DEFINITION_BYTES = 524_288;
const MAX_FILTER_BYTES = 64;
const MAX_SUMMARY_BYTES = 1_024;
const MAX_SNAPSHOT_BYTES = 1_048_576;
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const RUNTIME_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const DEPS_KEYS = ["owner", "runtimeInstanceId", "store", "clock", "attachments"] as const;
const OWNER_KEYS = ["appId", "ownerSubjectId"] as const;
const SNAPSHOT_JSON_KEYS = [
  "ref",
  "owner",
  "state",
  "fingerprint",
  "value",
  "createdAtMs",
  "updatedAtMs",
] as const;
const FILTER_KEYS = ["schemaVersion"] as const;
const SUMMARY_KEYS = [
  "collectionRef",
  "collectionId",
  "definitionFingerprint",
  "dataClass",
  "recordSchemaVersion",
  "adminState",
] as const;

function invalid(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
}

function corrupt(): never {
  throw createRuntimeHostError("STORAGE_CORRUPT");
}

function contractMismatch(): never {
  throw createAdminError({ code: "CONTRACT_MISMATCH" });
}

function readExactValues(input: unknown, expectedKeys: readonly string[]): readonly unknown[] {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== expectedKeys.length) return invalid();
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string" || !expectedKeys.includes(ownKey)) return invalid();
    }
    const values: unknown[] = [];
    for (const expectedKey of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, expectedKey);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return invalid();
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return invalid();
  }
}

function copyOwner(input: unknown): OwnerScope {
  const values = readExactValues(input, OWNER_KEYS);
  if (typeof values[0] !== "string" || typeof values[1] !== "string") return invalid();
  const owner = Object.freeze({ appId: values[0], ownerSubjectId: values[1] });
  try {
    deriveOwnerNamespaceDigest(owner);
  } catch {
    return invalid();
  }
  return owner;
}

function hasCallableMethod(input: unknown, key: string): boolean {
  if (typeof input !== "object" || input === null) return false;
  try {
    return typeof Reflect.get(input, key) === "function";
  } catch {
    return false;
  }
}

function isRuntimeInstanceId(value: unknown): value is string {
  return typeof value === "string"
    && TEXT_ENCODER.encode(value).byteLength >= 1
    && TEXT_ENCODER.encode(value).byteLength <= 256
    && RUNTIME_ID_PATTERN.test(value);
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function isDigest(value: unknown): value is AppDataDigest {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function encodeCanonical(value: unknown, maxCanonicalBytes: number): Uint8Array {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value,
    limits: {
      ...APP_DATA_PROJECTION_ENCODING_LIMITS_V1,
      maxCanonicalBytes,
    },
  });
  if (encoded.status !== "valid") return contractMismatch();
  return new Uint8Array(encoded.bytes);
}

export function projectAppDataCollectionDefinitionV1(
  definition: CanonicalAppDataCollectionDefinitionV1,
): unknown {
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
      : {
        presence: "present",
        schemaFingerprint: definition.secureBodySchema.schema.schemaFingerprint,
      },
    validator: {
      fingerprint: definition.validator.fingerprint,
      key: definition.validator.key,
      version: definition.validator.version,
    },
  };
}

export function createAppDataCollectionDefinitionCodec(): AdminSnapshotCodec<
  "app-data-collection",
  CanonicalAppDataCollectionDefinitionV1
> {
  return Object.freeze({
    kind: KIND,
    schemaVersion: SCHEMA_VERSION,
    maxCanonicalBytes: MAX_DEFINITION_BYTES,
    parse(input: unknown): CanonicalAppDataCollectionDefinitionV1 {
      return parseCanonicalDefinition(input);
    },
    canonicalBytes(value: Readonly<CanonicalAppDataCollectionDefinitionV1>): Uint8Array {
      return encodeCanonical(projectAppDataCollectionDefinitionV1(value), MAX_DEFINITION_BYTES);
    },
  });
}

export function computeAppDataCollectionChangedFieldsDigest(
  definition: CanonicalAppDataCollectionDefinitionV1,
): AdminMutationDigest {
  const codec = createAppDataCollectionDefinitionCodec();
  return sha256Digest(concatBytes(
    TEXT_ENCODER.encode(APP_DATA_ADMIN_CHANGED_FIELDS_PREFIX_V1),
    codec.canonicalBytes(definition),
  ));
}

export function canonicalizeAppDataCollectionAdminDefinition(
  input: unknown,
): CanonicalAdminDefinition<"app-data-collection", CanonicalAppDataCollectionDefinitionV1> {
  return canonicalizeAdminDefinition(input, createAppDataCollectionDefinitionCodec());
}

function serializeCompiledSchema(schema: CanonicalAppDataCollectionDefinitionV1["metadataSchema"]): unknown {
  return {
    metrics: {
      canonicalBytes: schema.metrics.canonicalBytes,
      maxDepth: schema.metrics.maxDepth,
      maxRefHops: schema.metrics.maxRefHops,
      nodeCount: schema.metrics.nodeCount,
      propertyDeclarationCount: schema.metrics.propertyDeclarationCount,
    },
    schema: JSON.parse(schema.schemaCanonicalJson) as unknown,
    schemaCanonicalJson: schema.schemaCanonicalJson,
    schemaDialect: schema.schemaDialect,
    schemaFingerprint: schema.schemaFingerprint,
  };
}

function serializeDefinition(definition: CanonicalAppDataCollectionDefinitionV1): unknown {
  return {
    collectionId: definition.collectionId,
    dataClass: definition.dataClass,
    definitionFingerprint: definition.definitionFingerprint,
    definitionSchemaVersion: 1,
    limits: {
      maxBatchMutations: definition.limits.maxBatchMutations,
      maxMetadataBytes: definition.limits.maxMetadataBytes,
      maxPageSize: definition.limits.maxPageSize,
      maxSecureBodyBytes: definition.limits.maxSecureBodyBytes,
    },
    metadataSchema: serializeCompiledSchema(definition.metadataSchema),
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
      : {
        presence: "present",
        schema: serializeCompiledSchema(definition.secureBodySchema.schema),
      },
    validator: {
      fingerprint: definition.validator.fingerprint,
      key: definition.validator.key,
      version: definition.validator.version,
    },
  };
}

function makeSnapshotStoreCodec(
  definitionCodec: AdminSnapshotCodec<"app-data-collection", CanonicalAppDataCollectionDefinitionV1>,
): CanonicalStoreCodec<AdminSnapshot<"app-data-collection", CanonicalAppDataCollectionDefinitionV1>> {
  const encode = (
    input: Readonly<AdminSnapshot<"app-data-collection", CanonicalAppDataCollectionDefinitionV1>>,
  ): Uint8Array => {
    let definition: CanonicalAppDataCollectionDefinitionV1;
    try {
      definition = parseCanonicalDefinition(input.value);
    } catch {
      return corrupt();
    }
    if (input.ref.kind !== KIND || input.state !== "active") return corrupt();
    const bytes = TEXT_ENCODER.encode(JSON.stringify({
      createdAtMs: input.createdAtMs,
      fingerprint: input.fingerprint,
      owner: { appId: input.owner.appId, ownerSubjectId: input.owner.ownerSubjectId },
      ref: { id: input.ref.id, kind: input.ref.kind, revision: input.ref.revision },
      state: input.state,
      updatedAtMs: input.updatedAtMs,
      value: serializeDefinition(definition),
    }));
    if (bytes.byteLength < 1 || bytes.byteLength > MAX_SNAPSHOT_BYTES) return corrupt();
    return new Uint8Array(bytes);
  };

  const decode = (
    bytes: Uint8Array,
  ): Readonly<AdminSnapshot<"app-data-collection", CanonicalAppDataCollectionDefinitionV1>> => {
    if (!(bytes instanceof Uint8Array) || bytes.constructor !== Uint8Array) return corrupt();
    let parsed: unknown;
    try {
      parsed = JSON.parse(TEXT_DECODER.decode(bytes));
    } catch {
      return corrupt();
    }
    let values: readonly unknown[];
    try {
      values = readExactValues(parsed, SNAPSHOT_JSON_KEYS);
    } catch {
      return corrupt();
    }
    let ref: ExactRef<"app-data-collection">;
    let owner: OwnerScope;
    let definition: CanonicalAdminDefinition<"app-data-collection", CanonicalAppDataCollectionDefinitionV1>;
    try {
      ref = validateExactRef(values[0], KIND);
      owner = copyOwner(values[1]);
      definition = canonicalizeAdminDefinition(values[4], definitionCodec);
    } catch {
      return corrupt();
    }
    if (
      values[2] !== "active"
      || typeof values[3] !== "string"
      || !DIGEST_PATTERN.test(values[3])
      || typeof values[5] !== "number"
      || typeof values[6] !== "number"
      || !sameRef(ref, Object.freeze({ kind: KIND, id: definition.value.collectionId, revision: ref.revision }))
    ) return corrupt();
    let snapshot: AdminSnapshot<"app-data-collection", CanonicalAppDataCollectionDefinitionV1>;
    try {
      snapshot = createImmutableAdminSnapshot({
        ref,
        owner,
        state: "active",
        definition,
        createdAtMs: values[5],
        updatedAtMs: values[6],
      });
    } catch {
      return corrupt();
    }
    if (snapshot.fingerprint !== values[3]) return corrupt();
    const canonical = encode(snapshot);
    if (
      canonical.byteLength !== bytes.byteLength
      || canonical.some((value, index) => value !== bytes[index])
    ) return corrupt();
    return snapshot;
  };

  return Object.freeze({
    codecId: SNAPSHOT_CODEC_ID,
    codecVersion: 1 as const,
    encode,
    decode,
  });
}

function parseFilter(input: unknown): AppDataCollectionFilterV1 {
  const values = readExactValues(input, FILTER_KEYS);
  if (values[0] !== 1) return invalid();
  return Object.freeze({ schemaVersion: 1 as const });
}

function projectSummary(
  snapshot: Readonly<AdminSnapshot<"app-data-collection", CanonicalAppDataCollectionDefinitionV1>>,
): AppDataCollectionSummaryV1 {
  let definition: CanonicalAppDataCollectionDefinitionV1;
  try {
    definition = parseCanonicalDefinition(snapshot.value);
  } catch {
    return corrupt();
  }
  return Object.freeze({
    collectionRef: Object.freeze({
      kind: snapshot.ref.kind,
      id: snapshot.ref.id,
      revision: snapshot.ref.revision,
    }),
    collectionId: definition.collectionId,
    definitionFingerprint: definition.definitionFingerprint,
    dataClass: definition.dataClass,
    recordSchemaVersion: definition.recordSchemaVersion,
    adminState: snapshot.state,
  });
}

function makeQueryCodec(): AdminQueryCodec<
  "app-data-collection",
  CanonicalAppDataCollectionDefinitionV1,
  AppDataCollectionFilterV1,
  AppDataCollectionSummaryV1
> {
  return Object.freeze({
    kind: KIND,
    filterSchemaVersion: SCHEMA_VERSION,
    summarySchemaVersion: SCHEMA_VERSION,
    maxCanonicalFilterBytes: MAX_FILTER_BYTES,
    maxCanonicalSummaryBytes: MAX_SUMMARY_BYTES,
    stableSortFields: Object.freeze(["id", "revision"] as const),
    parseFilter,
    canonicalFilterBytes(filter: Readonly<AppDataCollectionFilterV1>): Uint8Array {
      return encodeCanonical(parseFilter(filter), MAX_FILTER_BYTES);
    },
    matches(): boolean {
      return true;
    },
    projectSummary,
    canonicalSummaryBytes(summary: Readonly<AppDataCollectionSummaryV1>): Uint8Array {
      const values = readExactValues(summary, SUMMARY_KEYS);
      const ref = validateExactRef(values[0], KIND);
      if (
        typeof values[1] !== "string"
        || !isDigest(values[2])
        || (values[3] !== "metadata" && values[3] !== "secure_content" && values[3] !== "mixed")
        || typeof values[4] !== "number"
        || (values[5] !== "active" && values[5] !== "disabled")
      ) return invalid();
      return encodeCanonical({
        adminState: values[5],
        collectionId: values[1],
        collectionRef: { id: ref.id, kind: ref.kind, revision: ref.revision },
        dataClass: values[3],
        definitionFingerprint: values[2],
        recordSchemaVersion: values[4],
      }, MAX_SUMMARY_BYTES);
    },
  });
}

function readDeps(input: unknown): AppDataCollectionRegistryDepsV1 {
  const values = readExactValues(input, DEPS_KEYS);
  const owner = copyOwner(values[0]);
  if (!isRuntimeInstanceId(values[1])) return invalid();
  const store = values[2];
  const clock = values[3];
  const attachments = values[4];
  if (
    !hasCallableMethod(store, "get")
    || !hasCallableMethod(store, "list")
    || !hasCallableMethod(store, "commit")
    || !hasCallableMethod(clock, "now")
    || !hasCallableMethod(attachments, "attach")
    || !hasCallableMethod(attachments, "resolveUseLease")
  ) return invalid();
  return Object.freeze({
    owner,
    runtimeInstanceId: values[1],
    store: store as AtomicStorePort,
    clock: clock as ClockPort,
    attachments: attachments as ExecutableAttachmentRegistry<
      "app-data-collection",
      AppDataCollectionCallbackV1
    >,
  });
}

export function createAppDataCollectionAdminKernel(
  input: AppDataCollectionRegistryDepsV1,
): AppDataCollectionAdminKernelV1 {
  const deps = readDeps(input);
  const definitionCodec = createAppDataCollectionDefinitionCodec();
  const snapshotCodec = makeSnapshotStoreCodec(definitionCodec);
  const tombstoneCodec = createAdminTombstoneCodec(KIND);
  const storedRecordCodec = createAdminStoredRecordCodec({
    kind: KIND,
    registrationVersion: REGISTRATION_VERSION,
    snapshotCodec,
    tombstoneCodec,
  });
  const ledger = createAdminMutationLedger({ owner: deps.owner, store: deps.store });
  const mutation = createAdminMutationService({
    owner: deps.owner,
    resourceKind: KIND,
    deletePolicy: "deny_while_referenced",
    ledger,
    store: deps.store,
    clock: deps.clock,
    storedRecordCodec,
    stateProjection: Object.freeze({
      projectState: (): "active" => "active",
    }),
  });
  const query = createAdminQueryService({
    owner: deps.owner,
    store: deps.store,
    storedRecordCodec,
    queryCodec: makeQueryCodec(),
  });
  const deletion = createAppDataCollectionAdminDeletion({
    owner: deps.owner,
    ledger,
    store: deps.store,
    storedRecordCodec,
  });
  return Object.freeze({
    kind: KIND,
    owner: deps.owner,
    storedRecordCodec,
    query,
    mutation,
    deletion,
    definitionCodec,
  });
}

export function createAppDataCollectionAdminBinding(
  input: AppDataCollectionRegistryDepsV1,
): AppDataCollectionAdminBindingV1 {
  const kernel = createAppDataCollectionAdminKernel(input);
  return Object.freeze({
    kind: kernel.kind,
    storedRecordCodec: kernel.storedRecordCodec,
    query: kernel.query,
  });
}

export type { AdminQueryService, StablePage };
