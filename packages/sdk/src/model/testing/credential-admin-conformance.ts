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
} from "../../host/contract.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { createAtomicStoreKernel } from "../../storage/atomic-store.js";
import type { AdminStoredRecord } from "../../kernel/admin/stored-record.js";
import { createAdminError } from "../../kernel/admin/errors.js";
import {
  createAdminFreezeService,
  type AdminFreezeDigest,
  type FreezeExactInput,
  type FrozenResourceReceipt,
} from "../../kernel/admin/freeze-service.js";
import {
  ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
  deepFreezeData,
} from "../../kernel/admin/conformance-data.js";
import type {
  AdminConformanceAdapter,
  AdminConformanceCallCounts,
  AdminConformanceDescriptor,
  AdminConformanceDurableProjection,
  AdminConformanceFactoryInput,
  AdminConformanceProductionAdapterFactory,
  AdminConformanceScenarioFixture,
  TypedAdminService,
} from "../../testing/admin-conformance.js";
import type {
  CredentialDefinitionV1,
  CredentialFilterV1,
  CredentialLiveSnapshot,
  CredentialPatchV1,
} from "../core/domain/credential.js";
import {
  createCredentialAdminCompositionForTesting,
  type CredentialRawAdminRegistration,
} from "../adapters/credential-admin-registration.js";

const KIND = "credential" as const;
const SCHEMA_VERSION = "1";
const REGISTRATION_VERSION = 1;
const DELETE_POLICY = "revoke_on_next_use" as const;
const DELETE_CAPABILITY = "enabled" as const;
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
      const composition = createCredentialAdminCompositionForTesting({
        owner: state.owner,
        store: state.store,
        clock,
      });
      const registration = composition.rawRegistration;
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
        async create(createInput: Parameters<CredentialRawAdminRegistration["create"]>[0]) {
          requireClosedConformanceInput(createInput, ["resourceId", "definition", "idempotencyKey"]);
          state.counts.serviceCreate += 1;
          state.counts.mutationPrepare += 1;
          const receipt = await registration.create(createInput);
          rememberMutationReceipt(state, receipt.commandFingerprint as AdminFreezeDigest);
          return receipt;
        },
        async update(updateInput: Parameters<CredentialRawAdminRegistration["update"]>[0]) {
          requireClosedConformanceInput(updateInput, ["ref", "expectedRevision", "patch", "idempotencyKey"]);
          state.counts.serviceUpdate += 1;
          state.counts.mutationPrepare += 1;
          const receipt = await registration.update(updateInput);
          rememberMutationReceipt(state, receipt.commandFingerprint as AdminFreezeDigest);
          return receipt;
        },
        async delete(deleteInput: Parameters<CredentialRawAdminRegistration["delete"]>[0]) {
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
        async list(listInput: Parameters<CredentialRawAdminRegistration["list"]>[0]) {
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
