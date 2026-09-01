import type { ClockPort } from "../../kernel/clock.js";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StablePage,
} from "../../kernel/store.js";
import {
  deriveOwnerNamespaceDigest,
  type ExactRef,
  type OwnerScope,
} from "../../kernel/identity.js";
import {
  createAdminMutationLedger,
  createAdminMutationService,
  type AdminDeleteReceipt,
  type AdminMutationReceipt,
  type AdminMutationStateProjection,
} from "../../admin/core/index.js";
import { createAdminQueryService } from "../../admin/core/index.js";
import type { AdminQueryCodec } from "../../admin/core/index.js";
import { createAdminDeleteService } from "../../admin/core/index.js";
import {
  canonicalizeAdminCreateCommand,
  canonicalizeAdminDeleteCommand,
  canonicalizeAdminUpdateCommand,
  type CanonicalAdminCreateCommand,
  type CanonicalAdminDeleteCommand,
  type CanonicalAdminUpdateCommand,
} from "../../admin/core/index.js";
import { createNoActiveReferenceTruthAdapter } from "../../admin/core/index.js";
import {
  canonicalizeAdminDefinition,
  createImmutableAdminSnapshot,
  type AdminSnapshot,
  type AdminSnapshotCodec,
  type CanonicalAdminDefinition,
} from "../../admin/core/index.js";
import {
  createAdminStoredRecordCodec,
  type AdminStoredRecord,
} from "../../admin/core/index.js";
import { createAdminTombstoneCodec } from "../../admin/core/index.js";
import {
  createAdminError,
  type AdminError,
  type AdminErrorCode,
} from "../../admin/core/index.js";
import { validateExactRef } from "../../admin/core/index.js";
import {
  changedFieldsDigestForCreate,
  changedFieldsDigestForPatch,
  canonicalCredentialDefinitionBytes,
  canonicalCredentialFilterBytes,
  canonicalCredentialSummaryBytes,
  parseCredentialDefinition,
  parseCredentialFilter,
  parseCredentialPatch,
  patchTypedPayloadFingerprint,
  projectAdminResourceState,
  reduceCredentialDefinition,
  type CredentialDefinitionV1,
  type CredentialFilterV1,
  type CredentialLiveSnapshot,
  type CredentialPatchV1,
} from "../core/domain/credential.js";
import {
  createCredentialAdminPortError,
  projectLiveSnapshot,
} from "../core/application/credential-admin.js";
import type {
  CredentialAdminDeleteReceipt,
  CredentialAdminMutationReceipt,
  CredentialAdminPortError,
  CredentialAdminRegistration,
  CredentialAdminSnapshot,
} from "../core/ports/credential-admin.js";

const KIND = "credential" as const;
const SCHEMA_VERSION = "1";
const REGISTRATION_VERSION = 1;
const DELETE_POLICY = "revoke_on_next_use" as const;
const DELETE_CAPABILITY = "enabled" as const;
const MAX_DEFINITION_BYTES = 65_536;
const MAX_FILTER_BYTES = 4_096;
const MAX_SUMMARY_BYTES = 65_536;
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

export type CredentialRawAdminRegistration = Readonly<{
  create(input: Parameters<CredentialAdminRegistration["create"]>[0]): Promise<
    AdminMutationReceipt<"credential", CredentialDefinitionV1>
  >;
  update(input: Parameters<CredentialAdminRegistration["update"]>[0]): Promise<
    AdminMutationReceipt<"credential", CredentialDefinitionV1>
  >;
  delete(input: Parameters<CredentialAdminRegistration["delete"]>[0]): Promise<
    AdminDeleteReceipt<"credential">
  >;
  get(ref: ExactRef<"credential">): Promise<AdminSnapshot<"credential", CredentialDefinitionV1>>;
  list(input: Readonly<{
    filter: Readonly<CredentialFilterV1>;
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<CredentialLiveSnapshot>>;
}>;

type CredentialAdminComposition = Readonly<{
  rawRegistration: CredentialRawAdminRegistration;
  storedRecordCodec: CanonicalStoreCodec<
    AdminStoredRecord<"credential", CredentialDefinitionV1>
  >;
}>;

function rejectInput(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
}

function freezeOwner(owner: OwnerScope): OwnerScope {
  if (typeof owner !== "object" || owner === null) return rejectInput();
  return Object.freeze({
    appId: owner.appId,
    ownerSubjectId: owner.ownerSubjectId,
  });
}

function makeDefinitionCodec(): AdminSnapshotCodec<"credential", CredentialDefinitionV1> {
  return Object.freeze({
    kind: KIND,
    schemaVersion: SCHEMA_VERSION,
    maxCanonicalBytes: MAX_DEFINITION_BYTES,
    parse(input: unknown): CredentialDefinitionV1 {
      return parseCredentialDefinition(input);
    },
    canonicalBytes(value: Readonly<CredentialDefinitionV1>): Uint8Array {
      return canonicalCredentialDefinitionBytes(value);
    },
  });
}

const DEFINITION_CODEC = makeDefinitionCodec();

function makeSnapshotStoreCodec(
  definitionCodec: AdminSnapshotCodec<"credential", CredentialDefinitionV1>,
): CanonicalStoreCodec<AdminSnapshot<"credential", CredentialDefinitionV1>> {
  const codecId = "admin-snapshot-credential";
  const codecVersion = 1;

  const encode = (
    value: Readonly<AdminSnapshot<"credential", CredentialDefinitionV1>>,
  ): Uint8Array => {
    if (typeof value !== "object" || value === null) return rejectInput();
    if (value.ref.kind !== KIND) return rejectInput();
    // Persist closed JSON graph; decode rebuilds frozen snapshot and re-validates fingerprint.
    const payload = {
      ref: { kind: value.ref.kind, id: value.ref.id, revision: value.ref.revision },
      owner: { appId: value.owner.appId, ownerSubjectId: value.owner.ownerSubjectId },
      state: value.state,
      fingerprint: value.fingerprint,
      value: value.value,
      createdAtMs: value.createdAtMs,
      updatedAtMs: value.updatedAtMs,
    };
    const json = JSON.stringify(payload);
    const bytes = TEXT_ENCODER.encode(json);
    if (bytes.byteLength > 1_048_576) {
      throw createAdminError({ code: "CONTRACT_MISMATCH" });
    }
    return new Uint8Array(bytes);
  };

  const decode = (
    bytes: Uint8Array,
  ): Readonly<AdminSnapshot<"credential", CredentialDefinitionV1>> => {
    if (!(bytes instanceof Uint8Array) || bytes.constructor !== Uint8Array) {
      throw createAdminError({ code: "CONTRACT_MISMATCH" });
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(TEXT_DECODER.decode(bytes));
    } catch {
      throw createAdminError({ code: "CONTRACT_MISMATCH" });
    }
    if (typeof parsed !== "object" || parsed === null) {
      throw createAdminError({ code: "CONTRACT_MISMATCH" });
    }
    const record = parsed as {
      ref?: ExactRef<"credential">;
      owner?: OwnerScope;
      state?: "active" | "disabled";
      fingerprint?: string;
      value?: CredentialDefinitionV1;
      createdAtMs?: number;
      updatedAtMs?: number;
    };
    if (
      !record.ref ||
      !record.owner ||
      (record.state !== "active" && record.state !== "disabled") ||
      typeof record.fingerprint !== "string" ||
      !record.value ||
      typeof record.createdAtMs !== "number" ||
      typeof record.updatedAtMs !== "number"
    ) {
      throw createAdminError({ code: "CONTRACT_MISMATCH" });
    }
    const definition = canonicalizeAdminDefinition(record.value, definitionCodec);
    const snapshot = createImmutableAdminSnapshot({
      ref: Object.freeze({
        kind: KIND,
        id: record.ref.id,
        revision: record.ref.revision,
      }),
      owner: Object.freeze({
        appId: record.owner.appId,
        ownerSubjectId: record.owner.ownerSubjectId,
      }),
      state: record.state,
      definition,
      createdAtMs: record.createdAtMs,
      updatedAtMs: record.updatedAtMs,
    });
    if (snapshot.fingerprint !== record.fingerprint) {
      throw createAdminError({ code: "CONTRACT_MISMATCH" });
    }
    return snapshot;
  };

  return Object.freeze({
    codecId,
    codecVersion,
    encode,
    decode,
  });
}

function makeQueryCodec(): AdminQueryCodec<
  "credential",
  CredentialDefinitionV1,
  CredentialFilterV1,
  CredentialLiveSnapshot
> {
  return Object.freeze({
    kind: KIND,
    filterSchemaVersion: SCHEMA_VERSION,
    summarySchemaVersion: SCHEMA_VERSION,
    maxCanonicalFilterBytes: MAX_FILTER_BYTES,
    maxCanonicalSummaryBytes: MAX_SUMMARY_BYTES,
    stableSortFields: Object.freeze(["id", "revision"] as const),
    parseFilter(input: unknown): CredentialFilterV1 {
      return parseCredentialFilter(input);
    },
    canonicalFilterBytes(filter: Readonly<CredentialFilterV1>): Uint8Array {
      return canonicalCredentialFilterBytes(filter);
    },
    matches(
      snapshot: Readonly<AdminSnapshot<"credential", CredentialDefinitionV1>>,
      filter: Readonly<CredentialFilterV1>,
    ): boolean {
      const def = parseCredentialDefinition(snapshot.value);
      if (filter.kind === "all") return true;
      if (filter.kind === "provider") return def.providerId === filter.providerId;
      return def.phase === filter.phase;
    },
    projectSummary(
      snapshot: Readonly<AdminSnapshot<"credential", CredentialDefinitionV1>>,
    ): CredentialLiveSnapshot {
      return projectLiveSnapshot(snapshot);
    },
    canonicalSummaryBytes(summary: Readonly<CredentialLiveSnapshot>): Uint8Array {
      return canonicalCredentialSummaryBytes(summary);
    },
  });
}

/**
 * Concrete production Credential Admin registration.
 * Composes accepted ITEM-06 mutation/query/delete primitives with one shared ledger,
 * one stored-record codec, registration-fixed phase→state projection, and no-active
 * target-row declaration. Does not export freeze/frozenUse/conformance factory.
 */
export function createCredentialAdminCompositionForTesting(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
}>): CredentialAdminComposition {
  if (typeof input !== "object" || input === null ||
    Object.getPrototypeOf(input) !== Object.prototype) {
    return rejectInput();
  }
  const keys = Reflect.ownKeys(input);
  if (keys.length !== 3) return rejectInput();
  for (const key of ["owner", "store", "clock"] as const) {
    if (!keys.includes(key)) return rejectInput();
  }
  const owner = freezeOwner(input.owner);
  const store = input.store;
  const clock = input.clock;
  if (
    typeof store !== "object" || store === null ||
    typeof store.get !== "function" ||
    typeof store.list !== "function" ||
    typeof store.commit !== "function" ||
    typeof clock !== "object" || clock === null ||
    typeof clock.now !== "function"
  ) {
    return rejectInput();
  }

  const definitionCodec = DEFINITION_CODEC;
  const snapshotStoreCodec = makeSnapshotStoreCodec(definitionCodec);
  const tombstoneCodec = createAdminTombstoneCodec(KIND);
  const storedRecordCodec = createAdminStoredRecordCodec({
    kind: KIND,
    registrationVersion: REGISTRATION_VERSION,
    snapshotCodec: snapshotStoreCodec,
    tombstoneCodec,
  });

  const ledger = createAdminMutationLedger({ owner, store });

  // Closed exact {projectState}: exhaustive phase projection; App cannot override.
  const stateProjection: AdminMutationStateProjection<CredentialDefinitionV1> = Object.freeze({
    projectState: (definition: Readonly<CredentialDefinitionV1>): "active" | "disabled" => {
      return projectAdminResourceState(definition);
    },
  });

  const mutation = createAdminMutationService({
    owner,
    resourceKind: KIND,
    deletePolicy: DELETE_POLICY,
    ledger,
    store,
    clock,
    storedRecordCodec,
    stateProjection,
  });

  const query = createAdminQueryService({
    owner,
    store,
    storedRecordCodec,
    queryCodec: makeQueryCodec(),
  });

  const referenceTruth = createNoActiveReferenceTruthAdapter<
    "credential",
    CredentialDefinitionV1
  >({
    owner,
    store,
    declaration: Object.freeze({
      schemaVersion: 1 as const,
      kind: KIND,
      registrationVersion: REGISTRATION_VERSION,
      contractId: "CTR-ITEM-03-002",
      activeReferenceCreatePaths: "none" as const,
    }),
  });

  const deleteService = createAdminDeleteService({
    owner,
    resourceKind: KIND,
    deleteCapability: DELETE_CAPABILITY,
    deletePolicy: DELETE_POLICY,
    ledger,
    store,
    storedRecordCodec,
    referenceTruth,
  });

  const create = async (createInput: Readonly<{
    resourceId: string;
    definition: Readonly<CredentialDefinitionV1>;
    idempotencyKey: string;
  }>): Promise<AdminMutationReceipt<"credential", CredentialDefinitionV1>> => {
    if (typeof createInput !== "object" || createInput === null) {
      throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
    }
    let definition: CanonicalAdminDefinition<"credential", CredentialDefinitionV1>;
    try {
      definition = canonicalizeAdminDefinition(createInput.definition, definitionCodec);
    } catch {
      throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
    }
    return mutation.create({
      resourceId: createInput.resourceId,
      definition,
      changedFieldsDigest: changedFieldsDigestForCreate(),
      idempotencyKey: createInput.idempotencyKey,
    });
  };

  const update = async (updateInput: Readonly<{
    ref: ExactRef<"credential">;
    expectedRevision: number;
    patch: Readonly<CredentialPatchV1>;
    idempotencyKey: string;
  }>): Promise<AdminMutationReceipt<"credential", CredentialDefinitionV1>> => {
    if (typeof updateInput !== "object" || updateInput === null) {
      throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
    }
    let patch: CredentialPatchV1;
    let typedPayloadFingerprint: `sha256:${string}`;
    let changedFieldsDigest: `sha256:${string}`;
    try {
      patch = parseCredentialPatch(updateInput.patch);
      typedPayloadFingerprint = patchTypedPayloadFingerprint(patch);
      changedFieldsDigest = changedFieldsDigestForPatch(patch);
    } catch {
      throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
    }
    return mutation.update({
      ref: updateInput.ref,
      expectedRevision: updateInput.expectedRevision,
      typedPayloadFingerprint,
      changedFieldsDigest,
      idempotencyKey: updateInput.idempotencyKey,
      async prepareNextDefinition(current) {
        try {
          const nextValue = reduceCredentialDefinition(current.value, patch);
          const definition = canonicalizeAdminDefinition(
            nextValue,
            definitionCodec,
          ) as CanonicalAdminDefinition<"credential", CredentialDefinitionV1>;
          return Object.freeze({ outcome: "ready" as const, definition });
        } catch {
          return Object.freeze({
            outcome: "rejected" as const,
            error: createAdminError({ code: "ADMIN_INPUT_INVALID" }),
          });
        }
      },
    });
  };

  const deleteMethod = async (deleteInput: Readonly<{
    ref: ExactRef<"credential">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<AdminDeleteReceipt<"credential">> => {
    return deleteService.delete(deleteInput);
  };

  const get = async (
    ref: ExactRef<"credential">,
  ): Promise<AdminSnapshot<"credential", CredentialDefinitionV1>> => {
    return query.get(ref);
  };

  const list = async (listInput: Readonly<{
    filter: Readonly<CredentialFilterV1>;
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<CredentialLiveSnapshot>> => {
    if (listInput.cursor !== undefined) {
      return query.list({
        filter: listInput.filter,
        limit: listInput.limit,
        cursor: listInput.cursor,
      });
    }
    return query.list({
      filter: listInput.filter,
      limit: listInput.limit,
    });
  };

  return Object.freeze({
    rawRegistration: Object.freeze({
      create,
      update,
      delete: deleteMethod,
      get,
      list,
    }),
    storedRecordCodec,
  });
}

const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const MAX_REVISION = 2_147_483_647;

function readClosedValues(
  input: unknown,
  expected: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const prototype = Object.getPrototypeOf(input);
    if (prototype !== Object.prototype && prototype !== null) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.length !== expected.length || !Object.isFrozen(input)) return undefined;
    const values = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string" || !expected.includes(key)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    return expected.every((key) => values.has(key)) ? values : undefined;
  } catch {
    return undefined;
  }
}

function copyExactRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const values = readClosedValues(input, ["kind", "id", "revision"]);
  const id = values?.get("id");
  if (!values || values.get("kind") !== kind || typeof id !== "string") {
    return undefined;
  }
  const revision = values.get("revision");
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 1 ||
    revision > MAX_REVISION) {
    return undefined;
  }
  return Object.freeze({ kind, id, revision });
}

function isDigest(input: unknown): input is `sha256:${string}` {
  return typeof input === "string" && DIGEST_PATTERN.test(input);
}

function isTimestamp(input: unknown): input is number {
  return typeof input === "number" && Number.isSafeInteger(input) && input >= 0;
}

function copyOwner(input: unknown): OwnerScope | undefined {
  const values = readClosedValues(input, ["appId", "ownerSubjectId"]);
  const appId = values?.get("appId");
  const ownerSubjectId = values?.get("ownerSubjectId");
  if (!values || typeof appId !== "string" || typeof ownerSubjectId !== "string") {
    return undefined;
  }
  return Object.freeze({
    appId,
    ownerSubjectId,
  });
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

type CredentialSnapshotProjectionBinding = Readonly<{
  owner: OwnerScope;
  ref?: ExactRef<"credential">;
}>;

type CredentialMutationProjectionBinding =
  | Readonly<{
    owner: OwnerScope;
    commandKind: "create";
    input: Parameters<CredentialAdminRegistration["create"]>[0];
  }>
  | Readonly<{
    owner: OwnerScope;
    commandKind: "update";
    input: Parameters<CredentialAdminRegistration["update"]>[0];
  }>;

type CredentialDeleteProjectionBinding = Readonly<{
  owner: OwnerScope;
  input: Parameters<CredentialAdminRegistration["delete"]>[0];
}>;

function canonicalMutationCommand(
  binding: CredentialMutationProjectionBinding,
): CanonicalAdminCreateCommand<"credential", CredentialDefinitionV1> |
  CanonicalAdminUpdateCommand<"credential"> {
  if ("commandKind" in binding && binding.commandKind === "create") {
    const definition = canonicalizeAdminDefinition(
      binding.input.definition,
      DEFINITION_CODEC,
    );
    return canonicalizeAdminCreateCommand({
      owner: binding.owner,
      resourceKind: KIND,
      resourceId: binding.input.resourceId,
      definition,
      changedFieldsDigest: changedFieldsDigestForCreate(),
      deletePolicy: DELETE_POLICY,
      idempotencyKey: binding.input.idempotencyKey,
    });
  }
  const patch = parseCredentialPatch(binding.input.patch);
  return canonicalizeAdminUpdateCommand({
    owner: binding.owner,
    resourceKind: KIND,
    ref: binding.input.ref,
    expectedRevision: binding.input.expectedRevision,
    typedPayloadFingerprint: patchTypedPayloadFingerprint(patch),
    changedFieldsDigest: changedFieldsDigestForPatch(patch),
    deletePolicy: DELETE_POLICY,
    idempotencyKey: binding.input.idempotencyKey,
  });
}

function canonicalDeleteCommand(
  binding: CredentialDeleteProjectionBinding,
): CanonicalAdminDeleteCommand<"credential"> {
  return canonicalizeAdminDeleteCommand({
    owner: binding.owner,
    resourceKind: KIND,
    ref: binding.input.ref,
    expectedRevision: binding.input.expectedRevision,
    deleteCapability: DELETE_CAPABILITY,
    deletePolicy: DELETE_POLICY,
    idempotencyKey: binding.input.idempotencyKey,
  });
}

export function projectCredentialAdminSnapshot(
  input: unknown,
  binding: CredentialSnapshotProjectionBinding,
): CredentialAdminSnapshot {
  const values = readClosedValues(input, [
    "ref", "owner", "state", "fingerprint", "value", "createdAtMs", "updatedAtMs",
  ]);
  const ref = values && copyExactRef(values.get("ref"), KIND);
  const owner = values && copyOwner(values.get("owner"));
  const state = values?.get("state");
  const fingerprint = values?.get("fingerprint");
  const createdAtMs = values?.get("createdAtMs");
  const updatedAtMs = values?.get("updatedAtMs");
  if (!values || !ref || !owner || !sameOwner(owner, binding.owner) ||
    (binding.ref !== undefined && !sameRef(ref, binding.ref)) ||
    (state !== "active" && state !== "disabled") ||
    !isDigest(fingerprint) || !isTimestamp(createdAtMs) || !isTimestamp(updatedAtMs)) {
    throw createCredentialAdminPortError("reconciliation_required");
  }
  let definition: CredentialDefinitionV1;
  try {
    definition = parseCredentialDefinition(values.get("value"));
    const canonical = canonicalizeAdminDefinition(definition, DEFINITION_CODEC);
    const rebuilt = createImmutableAdminSnapshot({
      ref,
      owner,
      state,
      definition: canonical,
      createdAtMs,
      updatedAtMs,
    });
    if (rebuilt.fingerprint !== fingerprint) {
      throw createCredentialAdminPortError("reconciliation_required");
    }
  } catch {
    throw createCredentialAdminPortError("reconciliation_required");
  }
  return Object.freeze({ ref, value: definition, createdAtMs, updatedAtMs });
}

export function projectCredentialAdminMutationReceipt(
  input: unknown,
  binding: CredentialMutationProjectionBinding,
): CredentialAdminMutationReceipt {
  let command: ReturnType<typeof canonicalMutationCommand>;
  try {
    command = canonicalMutationCommand(binding);
  } catch {
    throw createCredentialAdminPortError("reconciliation_required");
  }
  const values = readClosedValues(input, [
    "receiptRef", "ref", "snapshot", "commandFingerprint", "changedFieldsDigest",
  ]);
  const receiptRef = values && copyExactRef(values.get("receiptRef"), "admin-mutation-receipt");
  const ref = values && copyExactRef(values.get("ref"), KIND);
  const commandFingerprint = values?.get("commandFingerprint");
  const changedFieldsDigest = values?.get("changedFieldsDigest");
  const expectedRef = Object.freeze({
    kind: KIND,
    id: command.commandKind === "create" ? command.resourceId : command.ref.id,
    revision: command.expectedRevision + 1,
  });
  if (!values || !receiptRef || !ref || !sameRef(ref, expectedRef) ||
    receiptRef.id !== command.ledgerId || receiptRef.revision !== 2 ||
    commandFingerprint !== command.commandFingerprint ||
    changedFieldsDigest !== command.changedFieldsDigest) {
    throw createCredentialAdminPortError("reconciliation_required");
  }
  const snapshot = projectCredentialAdminSnapshot(values.get("snapshot"), {
    owner: binding.owner,
    ref,
  });
  return Object.freeze({ ref, snapshot });
}

export function projectCredentialAdminDeleteReceipt(
  input: unknown,
  binding: CredentialDeleteProjectionBinding,
): CredentialAdminDeleteReceipt {
  let command: CanonicalAdminDeleteCommand<"credential">;
  try {
    command = canonicalDeleteCommand(binding);
  } catch {
    throw createCredentialAdminPortError("reconciliation_required");
  }
  const values = readClosedValues(input, [
    "previousRef", "tombstoneRef", "policy", "referenceCountAtCommit",
    "commandFingerprint", "mutationReceiptRef",
  ]);
  const previousRef = values && copyExactRef(values.get("previousRef"), KIND);
  const tombstoneRef = values && copyExactRef(values.get("tombstoneRef"), KIND);
  const referenceCountAtCommit = values?.get("referenceCountAtCommit");
  const commandFingerprint = values?.get("commandFingerprint");
  const mutationReceiptRef = values && copyExactRef(
    values.get("mutationReceiptRef"),
    "admin-mutation-receipt",
  );
  if (!values || !previousRef || !tombstoneRef ||
    values.get("policy") !== DELETE_POLICY ||
    typeof referenceCountAtCommit !== "number" ||
    !Number.isSafeInteger(referenceCountAtCommit) || referenceCountAtCommit < 0 ||
    commandFingerprint !== command.commandFingerprint || !mutationReceiptRef ||
    !sameRef(previousRef, command.ref) ||
    tombstoneRef.id !== previousRef.id || tombstoneRef.revision !== previousRef.revision + 1 ||
    mutationReceiptRef.id !== command.ledgerId || mutationReceiptRef.revision !== 2) {
    throw createCredentialAdminPortError("reconciliation_required");
  }
  return Object.freeze({
    previousRef,
    tombstoneRef,
    policy: DELETE_POLICY,
    referenceCountAtCommit,
    commandFingerprint,
    mutationReceiptRef,
  });
}

function decodeAdminErrorCode(input: unknown): AdminErrorCode | undefined {
  switch (input) {
    case "ADMIN_INPUT_INVALID":
    case "RESOURCE_ALREADY_EXISTS":
    case "RESOURCE_NOT_FOUND":
    case "REVISION_CONFLICT":
    case "RESOURCE_TOMBSTONED":
    case "RESOURCE_IN_USE":
    case "DELETE_NOT_ALLOWED":
    case "RESOURCE_REVOKED":
    case "QUERY_INVALID":
    case "CURSOR_INVALID":
    case "REF_STALE":
    case "FINGERPRINT_MISMATCH":
    case "RESOURCE_DISABLED":
    case "RESOLUTION_DENIED":
    case "ATTACHMENT_MISSING":
    case "ATTACHMENT_MISMATCH":
    case "ATTACHMENT_DUPLICATE":
    case "IDEMPOTENCY_CONFLICT":
    case "CONFORMANCE_SETUP_INVALID":
    case "CONTRACT_MISMATCH":
    case "SECURITY_CLAIM_INVALID":
      return input;
    default:
      return undefined;
  }
}

function isIgnorableJscEngineErrorKey(input: object, key: PropertyKey): boolean {
  if (key !== "line" && key !== "column" && key !== "sourceURL") return false;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return Boolean(descriptor && "value" in descriptor && descriptor.enumerable === false);
  } catch {
    return false;
  }
}

function sameOwnKeys(left: readonly PropertyKey[], right: readonly PropertyKey[]): boolean {
  return left.length === right.length && left.every((key) => right.includes(key));
}

function copyAdminErrorRef(input: unknown): ExactRef<string> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
  } catch {
    return undefined;
  }
  const values = readClosedValues(input, ["kind", "id", "revision"]);
  const kind = values?.get("kind");
  const id = values?.get("id");
  const revision = values?.get("revision");
  if (!values || typeof kind !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(kind) ||
    TEXT_ENCODER.encode(kind).byteLength > 64 || typeof id !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/.test(id) ||
    TEXT_ENCODER.encode(id).byteLength > 256 || typeof revision !== "number" ||
    !Number.isInteger(revision) || revision < 1 || revision > MAX_REVISION) {
    return undefined;
  }
  return Object.freeze({ kind, id, revision });
}

function sameDescriptor(
  actual: PropertyDescriptor | undefined,
  expected: PropertyDescriptor | undefined,
  key: PropertyKey,
): boolean {
  if (!actual || !expected || !("value" in actual) || !("value" in expected) ||
    actual.enumerable !== expected.enumerable ||
    actual.configurable !== expected.configurable || actual.writable !== expected.writable) {
    return false;
  }
  if (key !== "ref") return actual.value === expected.value;
  const actualRef = copyAdminErrorRef(actual.value);
  const expectedRef = copyAdminErrorRef(expected.value);
  return actualRef !== undefined && expectedRef !== undefined && sameRef(actualRef, expectedRef);
}

/** Closed anti-corruption decoder; policy and optional-context legality come from ITEM-06's factory. */
function readAcceptedAdminError(error: unknown): AdminError | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  try {
    if (Object.getPrototypeOf(error) !== Error.prototype || !Object.isFrozen(error)) {
      return undefined;
    }
    const codeDescriptor = Object.getOwnPropertyDescriptor(error, "code");
    if (!codeDescriptor || !("value" in codeDescriptor)) return undefined;
    const code = decodeAdminErrorCode(codeDescriptor.value);
    if (!code) return undefined;

    const context: {
      code: AdminErrorCode;
      kind?: string;
      ref?: ExactRef<string>;
      currentRevision?: number;
      causeRef?: string;
    } = { code };
    const kindDescriptor = Object.getOwnPropertyDescriptor(error, "kind");
    if (kindDescriptor) {
      if (!("value" in kindDescriptor) || typeof kindDescriptor.value !== "string") return undefined;
      context.kind = kindDescriptor.value;
    }
    const refDescriptor = Object.getOwnPropertyDescriptor(error, "ref");
    if (refDescriptor) {
      if (!("value" in refDescriptor)) return undefined;
      const ref = copyAdminErrorRef(refDescriptor.value);
      if (!ref) return undefined;
      context.ref = ref;
    }
    const revisionDescriptor = Object.getOwnPropertyDescriptor(error, "currentRevision");
    if (revisionDescriptor) {
      if (!("value" in revisionDescriptor) || typeof revisionDescriptor.value !== "number") {
        return undefined;
      }
      context.currentRevision = revisionDescriptor.value;
    }
    const causeDescriptor = Object.getOwnPropertyDescriptor(error, "causeRef");
    if (causeDescriptor) {
      if (!("value" in causeDescriptor) || typeof causeDescriptor.value !== "string") {
        return undefined;
      }
      context.causeRef = causeDescriptor.value;
    }

    const canonical = createAdminError(context);
    const actualKeys = Reflect.ownKeys(error).filter((key) => !isIgnorableJscEngineErrorKey(error, key));
    const canonicalKeys = Reflect.ownKeys(canonical).filter((key) => !isIgnorableJscEngineErrorKey(canonical, key));
    if (!sameOwnKeys(actualKeys, canonicalKeys)) return undefined;
    for (const key of canonicalKeys) {
      if (!sameDescriptor(
        Object.getOwnPropertyDescriptor(error, key),
        Object.getOwnPropertyDescriptor(canonical, key),
        key,
      )) return undefined;
    }
    return canonical;
  } catch {
    return undefined;
  }
}

type CredentialAdminErrorBinding =
  | CredentialMutationProjectionBinding
  | Readonly<{
    owner: OwnerScope;
    operation: "delete";
    input: Parameters<CredentialAdminRegistration["delete"]>[0];
  }>
  | Readonly<{
    owner: OwnerScope;
    operation: "get";
    ref: ExactRef<"credential">;
  }>;

function hasAdminErrorContext(error: AdminError, key: "kind" | "ref" | "currentRevision" | "causeRef"): boolean {
  return Object.hasOwn(error, key);
}

function hasNoAdminErrorContext(error: AdminError): boolean {
  return !hasAdminErrorContext(error, "kind") && !hasAdminErrorContext(error, "ref") &&
    !hasAdminErrorContext(error, "currentRevision") && !hasAdminErrorContext(error, "causeRef");
}

function hasKindOnly(error: AdminError): boolean {
  return error.kind === KIND && hasAdminErrorContext(error, "kind") &&
    !hasAdminErrorContext(error, "ref") && !hasAdminErrorContext(error, "currentRevision") &&
    !hasAdminErrorContext(error, "causeRef");
}

function hasBoundRefContext(
  error: AdminError,
  ref: ExactRef<"credential">,
  requireCurrentRevision: boolean,
): boolean {
  if (error.kind !== KIND || !hasAdminErrorContext(error, "kind") ||
    !error.ref || !hasAdminErrorContext(error, "ref") || !sameRef(error.ref, ref) ||
    hasAdminErrorContext(error, "causeRef")) {
    return false;
  }
  const hasCurrentRevision = hasAdminErrorContext(error, "currentRevision");
  return requireCurrentRevision
    ? hasCurrentRevision && error.currentRevision !== ref.revision
    : !hasCurrentRevision;
}

function isErrorAllowedForBinding(
  error: AdminError,
  binding: CredentialAdminErrorBinding,
): boolean {
  try {
    deriveOwnerNamespaceDigest(binding.owner);
  } catch {
    return false;
  }

  if ("commandKind" in binding && binding.commandKind === "create") {
    if (error.code === "ADMIN_INPUT_INVALID") return hasNoAdminErrorContext(error);
    try {
      canonicalMutationCommand(binding);
    } catch {
      return false;
    }
    if (error.code === "RESOURCE_ALREADY_EXISTS" || error.code === "RESOURCE_TOMBSTONED") {
      return hasKindOnly(error);
    }
    if (error.code === "IDEMPOTENCY_CONFLICT" || error.code === "CONTRACT_MISMATCH") {
      return hasNoAdminErrorContext(error);
    }
    return false;
  }

  if ("commandKind" in binding && binding.commandKind === "update") {
    if (error.code === "ADMIN_INPUT_INVALID") return hasNoAdminErrorContext(error);
    let command: CanonicalAdminUpdateCommand<"credential">;
    try {
      const canonical = canonicalMutationCommand(binding);
      if (canonical.commandKind !== "update") return false;
      command = canonical;
    } catch {
      return false;
    }
    if (error.code === "RESOURCE_NOT_FOUND" || error.code === "RESOURCE_TOMBSTONED") {
      return hasBoundRefContext(error, command.ref, false);
    }
    if (error.code === "REVISION_CONFLICT") {
      return hasBoundRefContext(error, command.ref, true);
    }
    if (error.code === "IDEMPOTENCY_CONFLICT" || error.code === "CONTRACT_MISMATCH") {
      return hasNoAdminErrorContext(error);
    }
    return false;
  }

  if ("operation" in binding && binding.operation === "delete") {
    if (error.code === "ADMIN_INPUT_INVALID") return hasNoAdminErrorContext(error);
    let command: CanonicalAdminDeleteCommand<"credential">;
    try {
      command = canonicalDeleteCommand(binding);
    } catch {
      return false;
    }
    if (error.code === "REVISION_CONFLICT") {
      const noForeignContext = !hasAdminErrorContext(error, "kind") &&
        !hasAdminErrorContext(error, "ref") && !hasAdminErrorContext(error, "causeRef");
      return noForeignContext && (!hasAdminErrorContext(error, "currentRevision") ||
        error.currentRevision !== command.expectedRevision);
    }
    if (error.code === "RESOURCE_NOT_FOUND" || error.code === "RESOURCE_TOMBSTONED" ||
      error.code === "IDEMPOTENCY_CONFLICT" || error.code === "CONTRACT_MISMATCH") {
      return hasNoAdminErrorContext(error);
    }
    return false;
  }

  if (!("operation" in binding) || binding.operation !== "get") return false;
  if (error.code === "ADMIN_INPUT_INVALID") return hasNoAdminErrorContext(error);
  let ref: ExactRef<"credential">;
  try {
    ref = validateExactRef(binding.ref, KIND);
  } catch {
    return false;
  }
  if (error.code === "RESOURCE_NOT_FOUND") return hasKindOnly(error);
  if (error.code === "RESOURCE_TOMBSTONED") return hasBoundRefContext(error, ref, false);
  return false;
}

export function translateCredentialAdminError(
  error: unknown,
  binding: CredentialAdminErrorBinding,
): CredentialAdminPortError {
  const accepted = readAcceptedAdminError(error);
  if (!accepted || !isErrorAllowedForBinding(accepted, binding)) {
    return createCredentialAdminPortError("reconciliation_required");
  }
  switch (accepted.code) {
    case "ADMIN_INPUT_INVALID":
    case "QUERY_INVALID":
    case "RESOURCE_ALREADY_EXISTS":
    case "DELETE_NOT_ALLOWED":
      return createCredentialAdminPortError("input_invalid");
    case "RESOURCE_NOT_FOUND":
      return createCredentialAdminPortError("not_found");
    case "RESOURCE_TOMBSTONED":
      return createCredentialAdminPortError("tombstoned");
    case "REVISION_CONFLICT":
    case "REF_STALE":
    case "FINGERPRINT_MISMATCH":
      return createCredentialAdminPortError("revision_conflict");
    case "IDEMPOTENCY_CONFLICT":
      return createCredentialAdminPortError("idempotency_conflict");
    case "RESOURCE_DISABLED":
    case "RESOURCE_IN_USE":
      return createCredentialAdminPortError("unavailable");
    default:
      return createCredentialAdminPortError("reconciliation_required");
  }
}

export function createCredentialAdminRegistration(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
}>): CredentialAdminRegistration {
  const owner = input.owner;
  const composition = createCredentialAdminCompositionForTesting(input);
  const raw = composition.rawRegistration;
  return Object.freeze({
    async create(createInput): Promise<CredentialAdminMutationReceipt> {
      try {
        return projectCredentialAdminMutationReceipt(await raw.create(createInput), {
          owner,
          commandKind: "create",
          input: createInput,
        });
      } catch (error) {
        throw translateCredentialAdminError(error, {
          owner,
          commandKind: "create",
          input: createInput,
        });
      }
    },
    async update(updateInput): Promise<CredentialAdminMutationReceipt> {
      try {
        return projectCredentialAdminMutationReceipt(await raw.update(updateInput), {
          owner,
          commandKind: "update",
          input: updateInput,
        });
      } catch (error) {
        throw translateCredentialAdminError(error, {
          owner,
          commandKind: "update",
          input: updateInput,
        });
      }
    },
    async delete(deleteInput): Promise<CredentialAdminDeleteReceipt> {
      try {
        return projectCredentialAdminDeleteReceipt(await raw.delete(deleteInput), {
          owner,
          input: deleteInput,
        });
      } catch (error) {
        throw translateCredentialAdminError(error, {
          owner,
          operation: "delete",
          input: deleteInput,
        });
      }
    },
    async get(ref): Promise<CredentialAdminSnapshot> {
      try {
        return projectCredentialAdminSnapshot(await raw.get(ref), {
          owner,
          ref,
        });
      } catch (error) {
        throw translateCredentialAdminError(error, {
          owner,
          operation: "get",
          ref,
        });
      }
    },
  });
}

// ---------------------------------------------------------------------------
