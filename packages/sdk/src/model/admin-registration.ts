import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  CanonicalStoreData,
  ClockPort,
  ClockReading,
  StablePage,
  StoreCommit,
  StoreCommitReceipt,
  StoreGet,
  StoreList,
  StoredEnvelope,
} from "../host/contract.js";
import type { ExactRef, OwnerScope } from "../kernel/identity.js";
import { sha256Digest } from "../kernel/sha256.js";
import { createRuntimeHostError } from "../kernel/runtime-error.js";
import { createAtomicStoreKernel } from "../storage/atomic-store.js";
import {
  createAdminMutationLedger,
  createAdminMutationService,
  type AdminDeleteReceipt,
  type AdminMutationReceipt,
  type AdminMutationStateProjection,
} from "../kernel/admin/mutation-service.js";
import { createAdminQueryService } from "../kernel/admin/queries.js";
import type { AdminQueryCodec } from "../kernel/admin/queries.js";
import { createAdminDeleteService } from "../kernel/admin/delete-service.js";
import { createNoActiveReferenceTruthAdapter } from "../kernel/admin/no-active-reference.js";
import {
  canonicalizeAdminDefinition,
  createImmutableAdminSnapshot,
  type AdminSnapshot,
  type AdminSnapshotCodec,
  type CanonicalAdminDefinition,
} from "../kernel/admin/snapshot.js";
import {
  createAdminStoredRecordCodec,
  type AdminStoredRecord,
} from "../kernel/admin/stored-record.js";
import { createAdminTombstoneCodec } from "../kernel/admin/tombstone.js";
import { createAdminError } from "../kernel/admin/errors.js";
import {
  createAdminFreezeService,
  type AdminFreezeDigest,
  type FreezeExactInput,
  type FrozenResourceReceipt,
} from "../kernel/admin/freeze-service.js";
import {
  ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
  deepFreezeData,
} from "../kernel/admin/conformance-data.js";
import type {
  AdminConformanceAdapter,
  AdminConformanceCallCounts,
  AdminConformanceDescriptor,
  AdminConformanceDurableProjection,
  AdminConformanceFactoryInput,
  AdminConformanceProductionAdapterFactory,
  AdminConformanceScenarioFixture,
  TypedAdminService,
} from "../testing/admin-conformance.js";
import {
  changedFieldsDigestForCreate,
  changedFieldsDigestForPatch,
  canonicalCredentialDefinitionBytes,
  canonicalCredentialFilterBytes,
  canonicalCredentialSummaryBytes,
  createCredentialDomainError,
  parseCredentialDefinition,
  parseCredentialFilter,
  parseCredentialPatch,
  patchTypedPayloadFingerprint,
  projectAdminResourceState,
  projectLiveSnapshot,
  reduceCredentialDefinition,
  type CredentialDefinitionV1,
  type CredentialFilterV1,
  type CredentialLiveSnapshot,
  type CredentialPatchV1,
} from "./domain/credential.js";
import {
  canonicalModelCatalogDefinitionBytes,
  canonicalModelCatalogFilterBytes,
  canonicalModelCatalogSummaryBytes,
  changedFieldsDigestForModelCreate,
  changedFieldsDigestForModelUpdate,
  changedFieldsDigestForPurposeCatalog,
  mapModelAdminError,
  modelCatalogMatches,
  modelPatchTypedPayloadFingerprint,
  parseModelCatalogDefinition,
  parseModelCatalogFilter,
  parseModelCatalogPatch,
  projectModelCatalogSummary,
  reduceModelCatalogDefinition,
  type ModelCatalogDefinitionV1,
  type ModelCatalogFilterV1,
  type ModelCatalogPatchV1,
  type ModelCatalogSummaryV1,
} from "./domain/model.js";
import { createProviderAdapterBinding } from "./domain/provider.js";
import type { CredentialAdminRegistration } from "./ports/credential-admin.js";
import type { ModelCatalogAdminPort } from "./ports/model-admin.js";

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

type CredentialAdminComposition = Readonly<{
  registration: CredentialAdminRegistration;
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
function createCredentialAdminComposition(input: Readonly<{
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

  const definitionCodec = makeDefinitionCodec();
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
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
    const definition = canonicalizeAdminDefinition(
      createInput.definition,
      definitionCodec,
    ) as CanonicalAdminDefinition<"credential", CredentialDefinitionV1>;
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
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
    const patch = parseCredentialPatch(updateInput.patch);
    const typedPayloadFingerprint = patchTypedPayloadFingerprint(patch);
    const changedFieldsDigest = changedFieldsDigestForPatch(patch);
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
        } catch (error) {
          if (
            typeof error === "object" &&
            error !== null &&
            Reflect.get(error, "code") === "CREDENTIAL_INVALID"
          ) {
            return Object.freeze({
              outcome: "rejected" as const,
              error: createAdminError({ code: "ADMIN_INPUT_INVALID" }),
            });
          }
          throw error;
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
    registration: Object.freeze({
      create,
      update,
      delete: deleteMethod,
      get,
      list,
    }),
    storedRecordCodec,
  });
}

export function createCredentialAdminRegistration(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
}>): CredentialAdminRegistration {
  return createCredentialAdminComposition(input).registration;
}

// ---------------------------------------------------------------------------
// Internal production conformance activation (WO-ITEM-03-005-A)
// ---------------------------------------------------------------------------

type CredentialConformanceCounts = {
  serviceCreate: number;
  serviceUpdate: number;
  serviceDelete: number;
  serviceGet: number;
  serviceList: number;
  serviceFreeze: number;
  frozenReadBundle: number;
  frozenResolveForUse: number;
  storeGet: number;
  storeList: number;
  storeCommit: number;
  clockNow: number;
  mutationPrepare: number;
  referenceInspect: number;
  referenceCommit: number;
  attachmentAttach: number;
  attachmentResolve: number;
  attachmentDetach: number;
  callbackExecute: number;
};

type CredentialConformanceNamespace = {
  readonly scenarioId: AdminConformanceFactoryInput["scenarioId"];
  readonly scenarioSeed: AdminConformanceFactoryInput["scenarioSeed"];
  readonly ownerLane: AdminConformanceFactoryInput["ownerLane"];
  readonly faultPoint: AdminConformanceFactoryInput["faultPoint"];
  readonly owner: OwnerScope;
  readonly store: AtomicStorePort;
  readonly inner: AtomicStorePort;
  readonly clock: {
    readonly baseMs: number;
    nowCount: number;
  };
  readonly counts: CredentialConformanceCounts;
  readonly mutationReceiptDigests: AdminFreezeDigest[];
  readonly frozenBundleDigests: AdminFreezeDigest[];
  faultArmed: boolean;
};

const CONFORMANCE_TEXT_ENCODER = new TextEncoder();
const CREDENTIAL_CONFORMANCE_CAPABILITIES = Object.freeze([
  "create", "update", "delete", "get", "list", "freeze",
] as const);
const CREDENTIAL_CONFORMANCE_DESCRIPTOR: AdminConformanceDescriptor<"credential"> =
  deepFreezeData({
    suiteVersion: "1" as const,
    evidenceScope: "typed_adapter_contract_and_behavior" as const,
    kind: KIND,
    definitionSchemaVersion: SCHEMA_VERSION,
    filterSchemaVersion: SCHEMA_VERSION,
    summarySchemaVersion: SCHEMA_VERSION,
    registrationVersion: REGISTRATION_VERSION,
    capabilities: CREDENTIAL_CONFORMANCE_CAPABILITIES,
    deleteCapability: DELETE_CAPABILITY,
    deletePolicy: DELETE_POLICY,
    stableSortFields: Object.freeze(["id", "revision"] as const),
    excludedHostClaims: ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
  });

/**
 * The accepted runner creates coordinates serially. A single most-recent
 * namespace is enough to carry only a fresh → restart process boundary; all
 * resource truth remains exclusively in the accepted AtomicStore instance.
 * This deliberately is not a second registry, cache, or resource Map.
 */
let mostRecentCredentialConformanceNamespace: CredentialConformanceNamespace | undefined;

function conformanceDigest(value: string): AdminFreezeDigest {
  return sha256Digest(CONFORMANCE_TEXT_ENCODER.encode(value));
}

function makeConformanceCounts(): CredentialConformanceCounts {
  return {
    serviceCreate: 0,
    serviceUpdate: 0,
    serviceDelete: 0,
    serviceGet: 0,
    serviceList: 0,
    serviceFreeze: 0,
    frozenReadBundle: 0,
    frozenResolveForUse: 0,
    storeGet: 0,
    storeList: 0,
    storeCommit: 0,
    clockNow: 0,
    mutationPrepare: 0,
    referenceInspect: 0,
    referenceCommit: 0,
    attachmentAttach: 0,
    attachmentResolve: 0,
    attachmentDetach: 0,
    callbackExecute: 0,
  };
}

function resetConformanceCounts(counts: CredentialConformanceCounts): void {
  for (const key of Object.keys(counts) as Array<keyof CredentialConformanceCounts>) {
    counts[key] = 0;
  }
}

function conformanceSetupInvalid(): never {
  throw createAdminError({ code: "CONFORMANCE_SETUP_INVALID" });
}

function hasExactConformanceKeys(input: unknown, expected: readonly string[]): boolean {
  try {
    if (typeof input !== "object" || input === null ||
      Object.getPrototypeOf(input) !== Object.prototype) {
      return false;
    }
    const keys = Reflect.ownKeys(input);
    if (keys.length !== expected.length) return false;
    for (const key of expected) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return false;
      }
    }
    return keys.every((key) => typeof key === "string" && expected.includes(key));
  } catch {
    return false;
  }
}

function validateConformanceFactoryInput(
  input: AdminConformanceFactoryInput,
): void {
  if (!hasExactConformanceKeys(input, [
    "suiteVersion", "scenarioId", "scenarioSeed", "ownerLane", "lifecycle", "faultPoint",
  ]) || input.suiteVersion !== "1" ||
    !/^sha256:[0-9a-f]{64}$/.test(input.scenarioSeed) ||
    ![
      "happy-crud", "validation-error-parity", "copy-freeze-immutability",
      "owner-isolation", "idempotency-crash-replay", "mutation-concurrency",
      "tombstone-policy", "query-window-cursor", "frozen-resolution",
      "attachment-lifecycle-restart",
    ].includes(input.scenarioId) ||
    (input.ownerLane !== "primary" && input.ownerLane !== "foreign") ||
    (input.lifecycle !== "fresh" && input.lifecycle !== "restart_same_namespace") ||
    ![
      "none", "mutation-after-prepare", "mutation-after-resource-commit",
      "mutation-after-finalize", "freeze-after-bundle-commit",
    ].includes(input.faultPoint)) {
    return conformanceSetupInvalid();
  }
}

function clockBaseForConformance(
  scenarioSeed: AdminConformanceFactoryInput["scenarioSeed"],
  ownerLane: AdminConformanceFactoryInput["ownerLane"],
): number {
  const parsed = Number.parseInt(scenarioSeed.slice(7, 19), 16);
  const laneBias = ownerLane === "primary" ? 0 : 17;
  return 1_700_000_000_000 + (Number.isFinite(parsed) ? parsed % 1_000_000_000 : 0) + laneBias;
}

function ownerForConformance(input: AdminConformanceFactoryInput): OwnerScope {
  return Object.freeze({
    appId: "prologue.credential.conformance",
    ownerSubjectId: [
      input.scenarioId,
      input.ownerLane,
      input.faultPoint,
      input.scenarioSeed.slice(7, 23),
    ].join(":"),
  });
}

function rememberFrozenBundleFromCommit(
  state: CredentialConformanceNamespace,
  value: unknown,
): void {
  try {
    if (typeof value !== "object" || value === null) return;
    const receipt = Object.getOwnPropertyDescriptor(value, "receipt")?.value;
    if (typeof receipt !== "object" || receipt === null) return;
    const digest = Object.getOwnPropertyDescriptor(receipt, "receiptDigest")?.value;
    if (typeof digest === "string" && /^sha256:[0-9a-f]{64}$/.test(digest) &&
      !state.frozenBundleDigests.includes(digest as AdminFreezeDigest)) {
      state.frozenBundleDigests.push(digest as AdminFreezeDigest);
    }
  } catch {
    // The real Store commit remains the source of truth; this is only a
    // bounded read-only conformance projection counter.
  }
}

function rememberMutationReceipt(
  state: CredentialConformanceNamespace,
  digest: AdminFreezeDigest,
): void {
  if (!state.mutationReceiptDigests.includes(digest)) {
    state.mutationReceiptDigests.push(digest);
  }
}

function createFreshCredentialConformanceNamespace(
  input: AdminConformanceFactoryInput,
): CredentialConformanceNamespace {
  const owner = ownerForConformance(input);
  const inner = createAtomicStoreKernel({
    cursorEpoch: conformanceDigest(
      `credential-conformance-cursor:${input.scenarioId}:${input.ownerLane}:${input.faultPoint}:${input.scenarioSeed}`,
    ),
  });
  const counts = makeConformanceCounts();
  let state: CredentialConformanceNamespace | undefined;
  const store: AtomicStorePort = Object.freeze({
    async get<T extends CanonicalStoreData>(
      getInput: StoreGet<T>,
    ): Promise<StoredEnvelope<T> | null> {
      counts.storeGet += 1;
      return inner.get(getInput);
    },
    async list<T extends CanonicalStoreData>(
      listInput: StoreList<T>,
    ): Promise<StablePage<StoredEnvelope<T>>> {
      counts.storeList += 1;
      return inner.list(listInput);
    },
    async commit<T extends CanonicalStoreData>(
      commitInput: StoreCommit<T>,
    ): Promise<StoreCommitReceipt> {
      counts.storeCommit += 1;
      const current = state;
      if (!current) return conformanceSetupInvalid();
      if (current.faultArmed && current.faultPoint === "freeze-after-bundle-commit" &&
        commitInput.kind === "frozen-resource-bundle") {
        await inner.commit(commitInput);
        rememberFrozenBundleFromCommit(current, commitInput.value);
        current.faultArmed = false;
        throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
      }
      if (current.faultArmed && current.faultPoint === "mutation-after-prepare" &&
        commitInput.kind === "admin-mutation-receipt" && commitInput.expectedRevision === 0) {
        current.faultArmed = false;
        throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
      }
      if (current.faultArmed && current.faultPoint === "mutation-after-resource-commit" &&
        commitInput.kind === KIND) {
        await inner.commit(commitInput);
        current.faultArmed = false;
        throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
      }
      if (current.faultArmed && current.faultPoint === "mutation-after-finalize" &&
        commitInput.kind === "admin-mutation-receipt" && commitInput.expectedRevision === 1) {
        await inner.commit(commitInput);
        current.faultArmed = false;
        throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
      }
      return inner.commit(commitInput);
    },
  });
  state = {
    scenarioId: input.scenarioId,
    scenarioSeed: input.scenarioSeed,
    ownerLane: input.ownerLane,
    faultPoint: input.faultPoint,
    owner,
    store,
    inner,
    clock: {
      baseMs: clockBaseForConformance(input.scenarioSeed, input.ownerLane),
      nowCount: 0,
    },
    counts,
    mutationReceiptDigests: [],
    frozenBundleDigests: [],
    faultArmed: input.faultPoint !== "none",
  };
  mostRecentCredentialConformanceNamespace = state;
  return state;
}

function namespaceForConformance(
  input: AdminConformanceFactoryInput,
): CredentialConformanceNamespace {
  if (input.lifecycle === "fresh") {
    return createFreshCredentialConformanceNamespace(input);
  }
  const existing = mostRecentCredentialConformanceNamespace;
  if (!existing || existing.scenarioId !== input.scenarioId ||
    existing.scenarioSeed !== input.scenarioSeed ||
    existing.ownerLane !== input.ownerLane || existing.faultPoint !== input.faultPoint) {
    return conformanceSetupInvalid();
  }
  resetConformanceCounts(existing.counts);
  existing.faultArmed = false;
  return existing;
}

function requireClosedConformanceInput(
  input: unknown,
  expected: readonly string[],
): void {
  if (!hasExactConformanceKeys(input, expected)) {
    throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
  }
}

function makeConformanceClock(state: CredentialConformanceNamespace): ClockPort {
  return Object.freeze({
    now(): ClockReading {
      state.counts.clockNow += 1;
      state.clock.nowCount += 1;
      const sequence = state.clock.nowCount;
      return Object.freeze({
        wallTimeMs: state.clock.baseMs + sequence,
        monotonicMs: 1_000 + sequence,
        clockFingerprint: `credential-conformance:${state.scenarioSeed.slice(7, 23)}:${state.ownerLane}:${sequence}`,
      });
    },
  });
}

function ref<K extends string>(kind: K, id: string, revision: number): ExactRef<K> {
  return Object.freeze({ kind, id, revision });
}

function conformanceSummary(
  credentialRef: ExactRef<"credential">,
  definition: CredentialDefinitionV1,
  createdAtMs: number,
  updatedAtMs: number,
): CredentialLiveSnapshot {
  return Object.freeze({
    ref: ref("credential", credentialRef.id, credentialRef.revision),
    providerId: definition.providerId,
    label: definition.label,
    state: "ready" as const,
    createdAtMs,
    updatedAtMs,
  });
}

function createCredentialConformanceFixture(
  input: AdminConformanceFactoryInput,
  clockBaseMs: number,
): AdminConformanceScenarioFixture<
  "credential",
  CredentialDefinitionV1,
  CredentialPatchV1,
  CredentialFilterV1,
  CredentialLiveSnapshot,
  never
> {
  const primaryId = "credential-primary";
  const secondaryId = "credential-secondary";
  const activePrimary = ref("secure-content", "credential-active-primary", 1);
  const retiringPrimary = ref("secure-content", "credential-retiring-primary", 1);
  const activeSecondary = ref("secure-content", "credential-active-secondary", 1);
  const activeDisabled = ref("secure-content", "credential-active-disabled", 1);
  const initialReceiptDigest = conformanceDigest("credential-conformance-initial-receipt");
  const alternateReceiptDigest = conformanceDigest("credential-conformance-alternate-receipt");
  const disabledReceiptDigest = conformanceDigest("credential-conformance-disabled-receipt");
  const initial: CredentialDefinitionV1 = Object.freeze({
    schemaVersion: 1 as const,
    providerId: "provider-primary",
    label: "credential-primary",
    phase: "cleanup_pending" as const,
    activeSecureContentRef: activePrimary,
    retiringSecureContentRef: retiringPrimary,
    hostReceiptDigest: initialReceiptDigest,
  });
  const updated: CredentialDefinitionV1 = Object.freeze({
    schemaVersion: 1 as const,
    providerId: "provider-primary",
    label: "credential-primary",
    phase: "ready" as const,
    activeSecureContentRef: activePrimary,
    hostReceiptDigest: initialReceiptDigest,
  });
  const alternate: CredentialDefinitionV1 = Object.freeze({
    schemaVersion: 1 as const,
    providerId: "provider-secondary",
    label: "credential-secondary",
    phase: "ready" as const,
    activeSecureContentRef: activeSecondary,
    hostReceiptDigest: alternateReceiptDigest,
  });
  const disabled: CredentialDefinitionV1 = Object.freeze({
    schemaVersion: 1 as const,
    providerId: "provider-disabled",
    label: "credential-disabled",
    phase: "reauth_required" as const,
    activeSecureContentRef: activeDisabled,
    hostReceiptDigest: disabledReceiptDigest,
    lastSafeFailureRef: "credential-conformance-reauth",
  });
  const update: CredentialPatchV1 = Object.freeze({
    kind: "complete_cleanup" as const,
    destroyedSecureContentRef: retiringPrimary,
    hostReceiptDigest: initialReceiptDigest,
  });
  const conflicting: CredentialPatchV1 = Object.freeze({
    kind: "require_reauth" as const,
    lastSafeFailureRef: "credential-conformance-conflicting-update",
  });
  const disable: CredentialPatchV1 = Object.freeze({
    kind: "require_reauth" as const,
    lastSafeFailureRef: "credential-conformance-disable",
  });
  const capabilityContextDigest = conformanceDigest(
    `credential-conformance-capability:${input.scenarioSeed}`,
  );
  const alternateCapabilityContextDigest = conformanceDigest(
    `credential-conformance-capability-alternate:${input.scenarioSeed}`,
  );
  const fixture: AdminConformanceScenarioFixture<
    "credential",
    CredentialDefinitionV1,
    CredentialPatchV1,
    CredentialFilterV1,
    CredentialLiveSnapshot,
    never
  > = {
    fixtureVersion: "1" as const,
    scenarioId: input.scenarioId,
    scenarioSeed: input.scenarioSeed,
    fixtureDigest: conformanceDigest([
      "credential-conformance-fixture-v1",
      input.scenarioId,
      input.scenarioSeed,
      initial.providerId,
      initial.label,
      alternate.providerId,
      alternate.label,
      capabilityContextDigest,
      alternateCapabilityContextDigest,
    ].join("\0")),
    resourceIds: Object.freeze({ primary: primaryId, secondary: secondaryId }),
    definitions: Object.freeze({ initial, updated, alternate, disabled }),
    patches: Object.freeze({ update, conflicting, disable }),
    filters: Object.freeze({
      all: Object.freeze({ schemaVersion: 1 as const, kind: "all" as const }),
      none: Object.freeze({
        schemaVersion: 1 as const,
        kind: "phase" as const,
        phase: "rotation_pending" as const,
      }),
      primary: Object.freeze({
        schemaVersion: 1 as const,
        kind: "phase" as const,
        phase: "cleanup_pending" as const,
      }),
    }),
    expectedSummaries: Object.freeze({
      initial: conformanceSummary(ref("credential", primaryId, 1), initial, clockBaseMs + 1, clockBaseMs + 1),
      updated: conformanceSummary(ref("credential", primaryId, 2), updated, clockBaseMs + 1, clockBaseMs + 2),
      secondary: conformanceSummary(ref("credential", secondaryId, 1), alternate, clockBaseMs + 2, clockBaseMs + 2),
    }),
    idempotencyKeys: Object.freeze({
      createPrimary: "credential-conformance-create-primary",
      createSecondary: "credential-conformance-create-secondary",
      updatePrimary: "credential-conformance-update-primary",
      deletePrimary: "credential-conformance-delete-primary",
      freezePrimary: "credential-conformance-freeze-primary",
    }),
    frozenScope: Object.freeze({
      sessionRef: ref("session", "credential-conformance-session", 1),
    }),
    capabilityContextDigest,
    alternateCapabilityContextDigest,
    expectedErrors: Object.freeze([
      Object.freeze({ caseId: "create-existing" as const, code: "RESOURCE_ALREADY_EXISTS" as const }),
      Object.freeze({ caseId: "get-absent" as const, code: "RESOURCE_NOT_FOUND" as const }),
      Object.freeze({ caseId: "update-absent" as const, code: "RESOURCE_NOT_FOUND" as const }),
      Object.freeze({ caseId: "update-stale" as const, code: "REVISION_CONFLICT" as const }),
      Object.freeze({ caseId: "delete-absent" as const, code: "RESOURCE_NOT_FOUND" as const }),
      Object.freeze({ caseId: "delete-stale" as const, code: "REVISION_CONFLICT" as const }),
      Object.freeze({ caseId: "get-tombstoned" as const, code: "RESOURCE_TOMBSTONED" as const }),
      Object.freeze({ caseId: "delete-tombstoned" as const, code: "RESOURCE_TOMBSTONED" as const }),
      Object.freeze({ caseId: "query-invalid" as const, code: "QUERY_INVALID" as const }),
      Object.freeze({ caseId: "cursor-invalid" as const, code: "CURSOR_INVALID" as const }),
      Object.freeze({ caseId: "freeze-stale" as const, code: "REF_STALE" as const }),
      Object.freeze({ caseId: "freeze-fingerprint" as const, code: "FINGERPRINT_MISMATCH" as const }),
      Object.freeze({ caseId: "freeze-disabled" as const, code: "RESOURCE_DISABLED" as const }),
      Object.freeze({ caseId: "freeze-conflict" as const, code: "IDEMPOTENCY_CONFLICT" as const }),
      Object.freeze({ caseId: "use-disabled" as const, code: "RESOURCE_DISABLED" as const }),
      Object.freeze({ caseId: "use-revoked" as const, code: "RESOURCE_REVOKED" as const }),
      Object.freeze({ caseId: "use-denied" as const, code: "RESOLUTION_DENIED" as const }),
    ]),
    attachment: null,
  };
  return deepFreezeData(fixture);
}

async function inspectCredentialConformanceDurableState(
  state: CredentialConformanceNamespace,
  storedRecordCodec: CanonicalStoreCodec<
    AdminStoredRecord<"credential", CredentialDefinitionV1>
  >,
): Promise<AdminConformanceDurableProjection<"credential">> {
  const live: Array<Readonly<{
    ref: ExactRef<"credential">;
    snapshotFingerprint: AdminFreezeDigest;
    valueDigest: AdminFreezeDigest;
  }>> = [];
  const tombstones: Array<Readonly<{
    ref: ExactRef<"credential">;
    tombstoneFingerprint: AdminFreezeDigest;
  }>> = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await state.inner.list({
      owner: state.owner,
      kind: KIND,
      queryFingerprint: conformanceDigest("credential-conformance-inspect"),
      limit: 64,
      codec: storedRecordCodec,
      ...(cursor === undefined ? {} : { cursor }),
    });
    for (const envelope of page.items) {
      if (envelope.value.recordType === "live") {
        live.push(Object.freeze({
          ref: ref("credential", envelope.value.snapshot.ref.id, envelope.value.snapshot.ref.revision),
          snapshotFingerprint: envelope.value.snapshot.fingerprint as AdminFreezeDigest,
          valueDigest: envelope.valueDigest as AdminFreezeDigest,
        }));
      } else {
        tombstones.push(Object.freeze({
          ref: ref("credential", envelope.value.tombstone.ref.id, envelope.value.tombstone.ref.revision),
          tombstoneFingerprint: envelope.value.tombstone.tombstoneFingerprint as AdminFreezeDigest,
        }));
      }
    }
    if (page.nextCursor === undefined) break;
    cursor = page.nextCursor;
  }
  return Object.freeze({
    live: Object.freeze(live),
    tombstones: Object.freeze(tombstones),
    mutationReceiptDigests: Object.freeze([...state.mutationReceiptDigests]),
    frozenBundleDigests: Object.freeze([...state.frozenBundleDigests]),
    callCounts: Object.freeze({ ...state.counts }) as AdminConformanceCallCounts,
  });
}

export const credentialAdminConformanceFactory:
  AdminConformanceProductionAdapterFactory<
    "credential",
    CredentialDefinitionV1,
    CredentialPatchV1,
    CredentialFilterV1,
    CredentialLiveSnapshot,
    never
  > = Object.freeze({
    implementationKind: "production_adapter" as const,
    descriptor: CREDENTIAL_CONFORMANCE_DESCRIPTOR,
    async create(input: AdminConformanceFactoryInput): Promise<
      AdminConformanceAdapter<
        "production_adapter",
        "credential",
        CredentialDefinitionV1,
        CredentialPatchV1,
        CredentialFilterV1,
        CredentialLiveSnapshot,
        never
      >
    > {
      validateConformanceFactoryInput(input);
      const state = namespaceForConformance(input);
      const clock = makeConformanceClock(state);
      const composition = createCredentialAdminComposition({
        owner: state.owner,
        store: state.store,
        clock,
      });
      const registration = composition.registration;
      const freezeService = createAdminFreezeService<"credential", CredentialDefinitionV1>({
        owner: state.owner,
        resourceKind: KIND,
        deletePolicy: DELETE_POLICY,
        store: state.store,
        clock,
        storedRecordCodec: composition.storedRecordCodec,
      });
      const fixture = createCredentialConformanceFixture(input, state.clock.baseMs);
      const service: TypedAdminService<
        "credential",
        CredentialDefinitionV1,
        CredentialPatchV1,
        CredentialFilterV1,
        CredentialLiveSnapshot
      > = Object.freeze({
        async create(createInput: Parameters<CredentialAdminRegistration["create"]>[0]) {
          requireClosedConformanceInput(createInput, ["resourceId", "definition", "idempotencyKey"]);
          state.counts.serviceCreate += 1;
          state.counts.mutationPrepare += 1;
          const receipt = await registration.create(createInput);
          rememberMutationReceipt(state, receipt.commandFingerprint as AdminFreezeDigest);
          return receipt;
        },
        async update(updateInput: Parameters<CredentialAdminRegistration["update"]>[0]) {
          requireClosedConformanceInput(updateInput, ["ref", "expectedRevision", "patch", "idempotencyKey"]);
          state.counts.serviceUpdate += 1;
          state.counts.mutationPrepare += 1;
          const receipt = await registration.update(updateInput);
          rememberMutationReceipt(state, receipt.commandFingerprint as AdminFreezeDigest);
          return receipt;
        },
        async delete(deleteInput: Parameters<CredentialAdminRegistration["delete"]>[0]) {
          requireClosedConformanceInput(deleteInput, ["ref", "expectedRevision", "idempotencyKey"]);
          state.counts.serviceDelete += 1;
          state.counts.mutationPrepare += 1;
          state.counts.referenceInspect += 1;
          const receipt = await registration.delete(deleteInput);
          state.counts.referenceCommit += 1;
          rememberMutationReceipt(state, receipt.commandFingerprint as AdminFreezeDigest);
          return receipt;
        },
        async get(resourceRef: ExactRef<"credential">) {
          state.counts.serviceGet += 1;
          return registration.get(resourceRef);
        },
        async list(listInput: Parameters<CredentialAdminRegistration["list"]>[0]) {
          requireClosedConformanceInput(
            listInput,
            listInput.cursor === undefined ? ["filter", "limit"] : ["filter", "limit", "cursor"],
          );
          state.counts.serviceList += 1;
          const page = await registration.list(listInput);
          if (input.lifecycle === "restart_same_namespace" && listInput.cursor !== undefined) {
            throw createAdminError({ code: "CURSOR_INVALID" });
          }
          return page;
        },
        async freeze(freezeInput: FreezeExactInput<"credential">): Promise<
          FrozenResourceReceipt<"credential", CredentialDefinitionV1>
        > {
          state.counts.serviceFreeze += 1;
          const receipt = await freezeService.freeze(freezeInput);
          if (!state.frozenBundleDigests.includes(receipt.receiptDigest)) {
            state.frozenBundleDigests.push(receipt.receiptDigest);
          }
          return receipt;
        },
      });
      const frozenUse = Object.freeze({
        async readBundle(readInput: Parameters<typeof freezeService.readBundle>[0]) {
          state.counts.frozenReadBundle += 1;
          return freezeService.readBundle(readInput);
        },
        async resolveForUse(useInput: Parameters<typeof freezeService.resolveForUse>[0]) {
          state.counts.frozenResolveForUse += 1;
          return freezeService.resolveForUse(useInput);
        },
      });
      return Object.freeze({
        implementationKind: "production_adapter" as const,
        descriptor: CREDENTIAL_CONFORMANCE_DESCRIPTOR,
        fixture,
        service,
        frozenUse,
        inspectDurableState: async () =>
          inspectCredentialConformanceDurableState(state, composition.storedRecordCodec),
      });
    },
  });

// ---------------------------------------------------------------------------
// Model catalog registration (WO-ITEM-03-007)
// ---------------------------------------------------------------------------

const MODEL_KIND = "model" as const;
const MODEL_SCHEMA_VERSION = "1";
const MODEL_REGISTRATION_VERSION = 1;
const MODEL_DELETE_POLICY = "preserve_frozen_snapshot" as const;
const MODEL_DELETE_CAPABILITY = "enabled" as const;
const MODEL_MAX_DEFINITION_BYTES = 65_536;
const MODEL_MAX_FILTER_BYTES = 4_096;
const MODEL_MAX_SUMMARY_BYTES = 65_536;
const MODEL_TEXT_ENCODER = new TextEncoder();
const MODEL_TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

export const MODEL_NO_ACTIVE_REFERENCE_DECLARATION = Object.freeze({
  schemaVersion: 1,
  kind: "model",
  registrationVersion: 1,
  contractId: "CTR-ITEM-03-003",
  activeReferenceCreatePaths: "none",
} as const);

type ModelAdminComposition = Readonly<{
  port: ModelCatalogAdminPort;
  storedRecordCodec: CanonicalStoreCodec<
    AdminStoredRecord<"model", ModelCatalogDefinitionV1>
  >;
}>;

function modelAdminInputInvalid(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
}

function modelContractMismatch(): never {
  throw createAdminError({ code: "CONTRACT_MISMATCH" });
}

function modelExactValues(
  input: unknown,
  expected: readonly string[],
): readonly unknown[] {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return modelAdminInputInvalid();
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return modelAdminInputInvalid();
    const keys = Reflect.ownKeys(input);
    if (keys.length !== expected.length) return modelAdminInputInvalid();
    for (const key of keys) {
      if (typeof key !== "string" || !expected.includes(key)) return modelAdminInputInvalid();
    }
    const values: unknown[] = [];
    for (const key of expected) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        !descriptor || !("value" in descriptor) || descriptor.enumerable !== true ||
        descriptor.get !== undefined || descriptor.set !== undefined ||
        descriptor.value === undefined
      ) return modelAdminInputInvalid();
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return modelAdminInputInvalid();
  }
}

function modelFreezeOwner(input: unknown): OwnerScope {
  const values = modelExactValues(input, ["appId", "ownerSubjectId"]);
  if (typeof values[0] !== "string" || typeof values[1] !== "string") {
    return modelAdminInputInvalid();
  }
  return Object.freeze({ appId: values[0], ownerSubjectId: values[1] });
}

function modelSameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && left.every((value, index) => value === right[index]);
}

function makeModelDefinitionCodec(): AdminSnapshotCodec<
  "model",
  ModelCatalogDefinitionV1
> {
  return Object.freeze({
    kind: MODEL_KIND,
    schemaVersion: MODEL_SCHEMA_VERSION,
    maxCanonicalBytes: MODEL_MAX_DEFINITION_BYTES,
    parse(input: unknown): ModelCatalogDefinitionV1 {
      return parseModelCatalogDefinition(input);
    },
    canonicalBytes(value: Readonly<ModelCatalogDefinitionV1>): Uint8Array {
      return canonicalModelCatalogDefinitionBytes(value);
    },
  });
}

function makeModelSnapshotStoreCodec(
  definitionCodec: AdminSnapshotCodec<"model", ModelCatalogDefinitionV1>,
): CanonicalStoreCodec<AdminSnapshot<"model", ModelCatalogDefinitionV1>> {
  const codecId = "admin-snapshot-model";
  const codecVersion = 1;
  const encode = (
    value: Readonly<AdminSnapshot<"model", ModelCatalogDefinitionV1>>,
  ): Uint8Array => {
    if (typeof value !== "object" || value === null || value.ref.kind !== MODEL_KIND) {
      return modelAdminInputInvalid();
    }
    const json = JSON.stringify({
      ref: { kind: value.ref.kind, id: value.ref.id, revision: value.ref.revision },
      owner: { appId: value.owner.appId, ownerSubjectId: value.owner.ownerSubjectId },
      state: value.state,
      fingerprint: value.fingerprint,
      value: value.value,
      createdAtMs: value.createdAtMs,
      updatedAtMs: value.updatedAtMs,
    });
    const bytes = MODEL_TEXT_ENCODER.encode(json);
    if (bytes.byteLength < 1 || bytes.byteLength > 1_048_576) return modelContractMismatch();
    return new Uint8Array(bytes);
  };
  const decode = (
    input: Uint8Array,
  ): Readonly<AdminSnapshot<"model", ModelCatalogDefinitionV1>> => {
    if (!(input instanceof Uint8Array) || input.constructor !== Uint8Array) return modelContractMismatch();
    let parsed: unknown;
    try {
      parsed = JSON.parse(MODEL_TEXT_DECODER.decode(input));
    } catch {
      return modelContractMismatch();
    }
    let values: readonly unknown[];
    try {
      values = modelExactValues(parsed, [
        "ref",
        "owner",
        "state",
        "fingerprint",
        "value",
        "createdAtMs",
        "updatedAtMs",
      ]);
    } catch {
      return modelContractMismatch();
    }
    if (
      (values[2] !== "active" && values[2] !== "disabled") ||
      typeof values[3] !== "string" ||
      typeof values[5] !== "number" ||
      typeof values[6] !== "number"
    ) return modelContractMismatch();
    let definition: CanonicalAdminDefinition<"model", ModelCatalogDefinitionV1>;
    try {
      definition = canonicalizeAdminDefinition(values[4], definitionCodec);
    } catch {
      return modelContractMismatch();
    }
    let snapshot: AdminSnapshot<"model", ModelCatalogDefinitionV1>;
    try {
      snapshot = createImmutableAdminSnapshot({
        ref: Object.freeze({
          kind: MODEL_KIND,
          id: (values[0] as ExactRef<"model">).id,
          revision: (values[0] as ExactRef<"model">).revision,
        }),
        owner: modelFreezeOwner(values[1]),
        state: values[2],
        definition,
        createdAtMs: values[5],
        updatedAtMs: values[6],
      });
    } catch {
      return modelContractMismatch();
    }
    if (snapshot.fingerprint !== values[3]) return modelContractMismatch();
    return snapshot;
  };
  return Object.freeze({ codecId, codecVersion, encode, decode });
}

function makeModelQueryCodec(): AdminQueryCodec<
  "model",
  ModelCatalogDefinitionV1,
  ModelCatalogFilterV1,
  ModelCatalogSummaryV1
> {
  return Object.freeze({
    kind: MODEL_KIND,
    filterSchemaVersion: MODEL_SCHEMA_VERSION,
    summarySchemaVersion: MODEL_SCHEMA_VERSION,
    maxCanonicalFilterBytes: MODEL_MAX_FILTER_BYTES,
    maxCanonicalSummaryBytes: MODEL_MAX_SUMMARY_BYTES,
    stableSortFields: Object.freeze(["id", "revision"] as const),
    parseFilter(input: unknown): ModelCatalogFilterV1 {
      return parseModelCatalogFilter(input);
    },
    canonicalFilterBytes(filter: Readonly<ModelCatalogFilterV1>): Uint8Array {
      return canonicalModelCatalogFilterBytes(filter);
    },
    matches(
      snapshot: Readonly<AdminSnapshot<"model", ModelCatalogDefinitionV1>>,
      filter: Readonly<ModelCatalogFilterV1>,
    ): boolean {
      return modelCatalogMatches(snapshot.value, filter);
    },
    projectSummary(
      snapshot: Readonly<AdminSnapshot<"model", ModelCatalogDefinitionV1>>,
    ): ModelCatalogSummaryV1 {
      return projectModelCatalogSummary(snapshot);
    },
    canonicalSummaryBytes(summary: Readonly<ModelCatalogSummaryV1>): Uint8Array {
      return canonicalModelCatalogSummaryBytes(summary);
    },
  });
}

function modelDefinitionForSelfCheck(): ModelCatalogDefinitionV1 {
  const binding = createProviderAdapterBinding({
    protocolVersion: 1,
    providerId: "model-selfcheck",
    semanticVersion: "1.0.0",
    implementationFingerprint: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
    capabilities: {
      input: ["image", "text"],
      streaming: true,
      toolCalls: true,
      nativeStructuredOutput: true,
      reasoningMetadata: true,
      options: {
        temperature: { min: 0, max: 2 },
        topP: { min: 0, max: 1 },
        stopSequences: { maxItems: 8, maxUtf8BytesPerItem: 64 },
        seed: true,
        toolChoice: ["auto", "exact_tool", "none", "required"],
        parallelToolCalls: true,
        reasoningEfforts: ["high", "low", "medium", "minimal", "xhigh"],
      },
    },
  });
  return parseModelCatalogDefinition({
    schemaVersion: 1,
    entryType: "model",
    model: {
      modelId: "model-selfcheck",
      provider: binding,
      credentialRef: { kind: "credential", id: "credential:selfcheck", revision: 1 },
      providerModelName: "model-selfcheck",
      capabilities: {
        input: ["image", "text"],
        toolCalls: true,
        nativeStructuredOutput: true,
        reasoning: "optional",
        options: {
          temperature: { min: 0, max: 1 },
          topP: { min: 0, max: 1 },
          stopSequences: { maxItems: 4, maxUtf8BytesPerItem: 32 },
          seed: true,
          toolChoice: ["auto", "exact_tool", "none", "required"],
          parallelToolCalls: true,
          reasoningEfforts: ["high", "low", "medium", "minimal", "xhigh"],
        },
      },
      enabled: true,
    },
  });
}

function selfCheckModelRegistration(
  definitionCodec: AdminSnapshotCodec<"model", ModelCatalogDefinitionV1>,
  queryCodec: AdminQueryCodec<"model", ModelCatalogDefinitionV1, ModelCatalogFilterV1, ModelCatalogSummaryV1>,
): void {
  const sample = modelDefinitionForSelfCheck();
  if (sample.entryType !== "model") return modelContractMismatch();
  const firstDefinition = definitionCodec.canonicalBytes(sample);
  const secondDefinition = definitionCodec.canonicalBytes(sample);
  if (!modelSameBytes(firstDefinition, secondDefinition)) return modelContractMismatch();
  const replacement = parseModelCatalogDefinition({
    schemaVersion: 1,
    entryType: "model",
    model: { ...sample.model, enabled: false },
  });
  if (replacement.entryType !== "model") return modelContractMismatch();
  const patch = parseModelCatalogPatch({
    schemaVersion: 1,
    entryType: "model",
    replacement: replacement.model,
  });
  const next = reduceModelCatalogDefinition(sample, patch);
  const firstPatch = modelPatchTypedPayloadFingerprint(patch);
  const secondPatch = modelPatchTypedPayloadFingerprint(patch);
  if (next.entryType !== "model" || next.model.enabled !== false || firstPatch !== secondPatch) {
    return modelContractMismatch();
  }
  const filter = parseModelCatalogFilter({ schemaVersion: 1, entryType: "model", enabled: true });
  const firstFilter = queryCodec.canonicalFilterBytes(filter);
  const secondFilter = queryCodec.canonicalFilterBytes(filter);
  if (!modelSameBytes(firstFilter, secondFilter)) return modelContractMismatch();
}

function createModelAdminComposition(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
}>): ModelAdminComposition {
  const values = modelExactValues(input, ["owner", "store", "clock"]);
  const owner = modelFreezeOwner(values[0]);
  const store = values[1];
  const clock = values[2];
  if (
    typeof store !== "object" || store === null ||
    typeof (store as AtomicStorePort).get !== "function" ||
    typeof (store as AtomicStorePort).list !== "function" ||
    typeof (store as AtomicStorePort).commit !== "function" ||
    typeof clock !== "object" || clock === null ||
    typeof (clock as ClockPort).now !== "function"
  ) return modelAdminInputInvalid();

  const definitionCodec = makeModelDefinitionCodec();
  const queryCodec = makeModelQueryCodec();
  selfCheckModelRegistration(definitionCodec, queryCodec);
  const snapshotStoreCodec = makeModelSnapshotStoreCodec(definitionCodec);
  const tombstoneCodec = createAdminTombstoneCodec(MODEL_KIND);
  const storedRecordCodec = createAdminStoredRecordCodec({
    kind: MODEL_KIND,
    registrationVersion: MODEL_REGISTRATION_VERSION,
    snapshotCodec: snapshotStoreCodec,
    tombstoneCodec,
  });
  const ledger = createAdminMutationLedger({ owner, store: store as AtomicStorePort });
  const stateProjection: AdminMutationStateProjection<ModelCatalogDefinitionV1> = Object.freeze({
    projectState(definition: Readonly<ModelCatalogDefinitionV1>): "active" | "disabled" {
      return definition.entryType === "model" && definition.model.enabled === false ? "disabled" : "active";
    },
  });
  const mutation = createAdminMutationService({
    owner,
    resourceKind: MODEL_KIND,
    deletePolicy: MODEL_DELETE_POLICY,
    ledger,
    store: store as AtomicStorePort,
    clock: clock as ClockPort,
    storedRecordCodec,
    stateProjection,
  });
  const query = createAdminQueryService({
    owner,
    store: store as AtomicStorePort,
    storedRecordCodec,
    queryCodec,
  });
  const referenceTruth = createNoActiveReferenceTruthAdapter<
    "model",
    ModelCatalogDefinitionV1
  >({
    owner,
    store: store as AtomicStorePort,
    declaration: MODEL_NO_ACTIVE_REFERENCE_DECLARATION,
  });
  const deleteService = createAdminDeleteService({
    owner,
    resourceKind: MODEL_KIND,
    deleteCapability: MODEL_DELETE_CAPABILITY,
    deletePolicy: MODEL_DELETE_POLICY,
    ledger,
    store: store as AtomicStorePort,
    storedRecordCodec,
    referenceTruth,
  });

  const create: ModelCatalogAdminPort["create"] = async (input) => {
    const createValues = modelExactValues(input, ["resourceId", "definition", "idempotencyKey"]);
    if (typeof createValues[0] !== "string" || typeof createValues[2] !== "string") return modelAdminInputInvalid();
    let definition: ModelCatalogDefinitionV1;
    try {
      definition = parseModelCatalogDefinition(createValues[1]);
    } catch (error) {
      throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
    }
    const expectedId = definition.entryType === "model"
      ? "model:" + definition.model.modelId
      : "model-purpose-bindings";
    if (createValues[0] !== expectedId) return modelAdminInputInvalid();
    const canonical = canonicalizeAdminDefinition(definition, definitionCodec) as CanonicalAdminDefinition<
      "model",
      ModelCatalogDefinitionV1
    >;
    return mutation.create({
      resourceId: createValues[0],
      definition: canonical,
      changedFieldsDigest: definition.entryType === "model"
        ? changedFieldsDigestForModelCreate()
        : changedFieldsDigestForPurposeCatalog(),
      idempotencyKey: createValues[2],
    });
  };

  const update: ModelCatalogAdminPort["update"] = async (input) => {
    const updateValues = modelExactValues(input, ["ref", "expectedRevision", "patch", "idempotencyKey"]);
    if (typeof updateValues[1] !== "number" || typeof updateValues[3] !== "string") return modelAdminInputInvalid();
    let patch: ModelCatalogPatchV1;
    try {
      patch = parseModelCatalogPatch(updateValues[2]);
    } catch {
      return modelAdminInputInvalid();
    }
    return mutation.update({
      ref: updateValues[0] as ExactRef<"model">,
      expectedRevision: updateValues[1],
      typedPayloadFingerprint: modelPatchTypedPayloadFingerprint(patch),
      changedFieldsDigest: patch.entryType === "model"
        ? changedFieldsDigestForModelUpdate()
        : changedFieldsDigestForPurposeCatalog(),
      idempotencyKey: updateValues[3],
      async prepareNextDefinition(current) {
        try {
          const next = reduceModelCatalogDefinition(current.value, patch);
          const definition = canonicalizeAdminDefinition(next, definitionCodec) as CanonicalAdminDefinition<
            "model",
            ModelCatalogDefinitionV1
          >;
          return Object.freeze({ outcome: "ready" as const, definition });
        } catch (error) {
          const mapped = mapModelAdminError(error);
          if (mapped.code === "MODEL_INPUT_INVALID") {
            return Object.freeze({
              outcome: "rejected" as const,
              error: createAdminError({ code: "ADMIN_INPUT_INVALID" }),
            });
          }
          if (mapped.code === "MODEL_NOT_FOUND") {
            return Object.freeze({
              outcome: "rejected" as const,
              error: createAdminError({ code: "RESOURCE_NOT_FOUND", kind: MODEL_KIND }),
            });
          }
          throw createAdminError({ code: "CONTRACT_MISMATCH" });
        }
      },
    });
  };

  const remove: ModelCatalogAdminPort["delete"] = async (input) => {
    return deleteService.delete(input);
  };
  const get: ModelCatalogAdminPort["get"] = async (ref) => query.get(ref);
  const list: ModelCatalogAdminPort["list"] = async (input) => {
    const purposeCatalog = input.filter.entryType === "purpose_catalog";
    let page: StablePage<ModelCatalogSummaryV1>;
    if (Object.prototype.hasOwnProperty.call(input, "cursor")) {
      if (typeof input.cursor !== "string") return modelAdminInputInvalid();
      page = await query.list({ filter: input.filter, limit: input.limit, cursor: input.cursor });
    } else {
      page = await query.list({ filter: input.filter, limit: input.limit });
    }
    if (!purposeCatalog) return page;
    return Object.freeze({
      items: page.items,
      snapshotDigest: page.snapshotDigest,
    });
  };
  return Object.freeze({
    port: Object.freeze({ create, update, delete: remove, get, list }),
    storedRecordCodec,
  });
}

export function createModelAdminRegistration(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
}>): ModelCatalogAdminPort {
  return createModelAdminComposition(input).port;
}
