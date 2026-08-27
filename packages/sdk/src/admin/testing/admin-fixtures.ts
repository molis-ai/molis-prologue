/**
 * ITEM-06 ACT-007 conformance fixtures: fixed oracle, seed helpers, ordered
 * scripted test double. Not a domain matrix row and not a package entrypoint.
 */

import type { ExactRef } from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import type { AdminError } from "../core/domain/errors.js";
import { createAdminError } from "../core/domain/errors.js";
import type { RuntimeHostError } from "../../kernel/runtime-error.js";
import type { StablePage } from "../../kernel/store.js";
import type {
  AdminCreateInput,
  AdminUpdateInput,
  AdminDeleteInput,
  AdminListInput,
  AdminConformanceAdapter,
  AdminConformanceCallCounts,
  AdminConformanceDescriptor,
  AdminConformanceDurableProjection,
  AdminConformanceExpectedErrorCaseId,
  AdminConformanceFactoryInput,
  AdminConformanceFaultPoint,
  AdminConformanceScenarioFixture,
  AdminConformanceScenarioId,
  AdminConformanceScriptedAdapterFactory,
  AdminConformanceExcludedHostClaims,
  TypedAdminService,
  AdminConformanceFrozenUseDriver,
} from "./admin-conformance.js";
import type {
  AdminMutationReceipt,
  AdminDeleteReceipt,
} from "../core/application/mutation-service.js";
import type { AdminSnapshot } from "../core/domain/snapshot.js";
import type {
  AdminFreezeDigest,
  FreezeExactInput,
  FrozenResourceReceipt,
  FrozenResourceUseLease,
  ReadFrozenBundleInput,
} from "../core/application/freeze-service.js";
import type {
  AttachmentInput,
  AttachmentReceipt,
  AttachmentUseLease,
  ExecutableAttachmentDescriptor,
  ExecutableAttachmentRegistry,
} from "../core/application/attachment-registry.js";
import {
  ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
  ADMIN_CONFORMANCE_SCENARIO_ORDER,
  deriveScenarioSeed,
  deepFreezeData,
  detachedDeepCopy,
  isPlainClosedObject,
} from "./admin-conformance.js";

// ---------------------------------------------------------------------------
// Closed oracle (fixed case/mutant IDs, schedules, seed vectors, result shapes)
// ---------------------------------------------------------------------------

export interface AdminConformanceOracleV1 {
  readonly schemaVersion: 1;
  readonly suiteVersion: "1";
  readonly scenarioOrder: readonly AdminConformanceScenarioId[];
  readonly factoryCallSchedule: readonly Readonly<{
    scenarioId: AdminConformanceScenarioId;
    calls: readonly AdminConformanceFactoryInput[];
  }>[];
  readonly seedVectors: readonly Readonly<{
    rootSeed: string;
    scenarioId: AdminConformanceScenarioId;
    scenarioSeed: `sha256:${string}`;
  }>[];
  readonly resultShapes: Readonly<{
    productionWithAttachment: Readonly<{
      contractIds: readonly string[];
      behaviorIds: readonly string[];
      excludedHostClaims: AdminConformanceExcludedHostClaims;
    }>;
    productionWithoutAttachment: Readonly<{
      contractIds: readonly string[];
      behaviorIds: readonly string[];
      excludedHostClaims: AdminConformanceExcludedHostClaims;
    }>;
    scripted: Readonly<{
      contractIds: readonly ["CTR-ITEM-06-007"];
      behaviorIds: readonly [];
      excludedHostClaims: AdminConformanceExcludedHostClaims;
    }>;
  }>;
  readonly caseIds: readonly string[];
  readonly mutants: readonly string[];
}

const ROOT_SEED_A = "conformance-root-seed-a";
const ROOT_SEED_B = "conformance-root-seed-b";

function scheduleRow(
  scenarioId: AdminConformanceScenarioId,
  calls: readonly Readonly<{
    ownerLane: "primary" | "foreign";
    lifecycle: "fresh" | "restart_same_namespace";
    faultPoint: AdminConformanceFaultPoint;
  }>[],
): Readonly<{
  scenarioId: AdminConformanceScenarioId;
  calls: readonly AdminConformanceFactoryInput[];
}> {
  const seed = deriveScenarioSeed(ROOT_SEED_A, scenarioId);
  return Object.freeze({
    scenarioId,
    calls: Object.freeze(calls.map((call) => Object.freeze({
      suiteVersion: "1" as const,
      scenarioId,
      scenarioSeed: seed,
      ownerLane: call.ownerLane,
      lifecycle: call.lifecycle,
      faultPoint: call.faultPoint,
    }))),
  });
}

const FACTORY_CALL_SCHEDULE = Object.freeze([
  scheduleRow("happy-crud", [
    { ownerLane: "primary", lifecycle: "fresh", faultPoint: "none" },
  ]),
  scheduleRow("validation-error-parity", [
    { ownerLane: "primary", lifecycle: "fresh", faultPoint: "none" },
  ]),
  scheduleRow("copy-freeze-immutability", [
    { ownerLane: "primary", lifecycle: "fresh", faultPoint: "none" },
  ]),
  scheduleRow("owner-isolation", [
    { ownerLane: "primary", lifecycle: "fresh", faultPoint: "none" },
    { ownerLane: "foreign", lifecycle: "fresh", faultPoint: "none" },
  ]),
  scheduleRow("idempotency-crash-replay", [
    { ownerLane: "primary", lifecycle: "fresh", faultPoint: "none" },
    { ownerLane: "primary", lifecycle: "fresh", faultPoint: "mutation-after-prepare" },
    { ownerLane: "primary", lifecycle: "restart_same_namespace", faultPoint: "mutation-after-prepare" },
    { ownerLane: "primary", lifecycle: "fresh", faultPoint: "mutation-after-resource-commit" },
    { ownerLane: "primary", lifecycle: "restart_same_namespace", faultPoint: "mutation-after-resource-commit" },
    { ownerLane: "primary", lifecycle: "fresh", faultPoint: "mutation-after-finalize" },
    { ownerLane: "primary", lifecycle: "restart_same_namespace", faultPoint: "mutation-after-finalize" },
    { ownerLane: "primary", lifecycle: "fresh", faultPoint: "freeze-after-bundle-commit" },
    { ownerLane: "primary", lifecycle: "restart_same_namespace", faultPoint: "freeze-after-bundle-commit" },
  ]),
  scheduleRow("mutation-concurrency", [
    { ownerLane: "primary", lifecycle: "fresh", faultPoint: "none" },
  ]),
  scheduleRow("tombstone-policy", [
    { ownerLane: "primary", lifecycle: "fresh", faultPoint: "none" },
  ]),
  scheduleRow("query-window-cursor", [
    { ownerLane: "primary", lifecycle: "fresh", faultPoint: "none" },
    { ownerLane: "primary", lifecycle: "restart_same_namespace", faultPoint: "none" },
  ]),
  scheduleRow("frozen-resolution", [
    { ownerLane: "primary", lifecycle: "fresh", faultPoint: "none" },
    { ownerLane: "primary", lifecycle: "fresh", faultPoint: "freeze-after-bundle-commit" },
    { ownerLane: "primary", lifecycle: "restart_same_namespace", faultPoint: "freeze-after-bundle-commit" },
  ]),
  scheduleRow("attachment-lifecycle-restart", [
    { ownerLane: "primary", lifecycle: "fresh", faultPoint: "none" },
    { ownerLane: "primary", lifecycle: "restart_same_namespace", faultPoint: "none" },
  ]),
] as const);

const SEED_VECTORS = Object.freeze([
  Object.freeze({ rootSeed: ROOT_SEED_A, scenarioId: "happy-crud" as const, scenarioSeed: "sha256:cafb384818b36184c4768b6dc6949882e9ffa4f591d4cfc5a49daafbd9b98bdc" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_A, scenarioId: "validation-error-parity" as const, scenarioSeed: "sha256:4aa4d87fbc24ecedd761ad5817e0d7f31942974861a0c79b606fbe7557d6f19d" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_A, scenarioId: "copy-freeze-immutability" as const, scenarioSeed: "sha256:1f9fbed2182f5296c6c81ce3f8e6e2a1edfa3237471c493f48f4cd55f846ed91" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_A, scenarioId: "owner-isolation" as const, scenarioSeed: "sha256:ba07b23a47445eded9b54708a2e4e4affd99ddeeda77a1efc0796e047b146328" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_A, scenarioId: "idempotency-crash-replay" as const, scenarioSeed: "sha256:4712044e8f56af0a8425b9b6a0030c94486047372e1a05ce0bd454662e83a809" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_A, scenarioId: "mutation-concurrency" as const, scenarioSeed: "sha256:5f1cf440e29a763fd79c9c69e313ca7cf490e08f97897b05a7ce6a312591e00c" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_A, scenarioId: "tombstone-policy" as const, scenarioSeed: "sha256:853f89ef51d768580b7e85f8aa516bce77bf6e23a1f8ddd9bec2f7edb2dcda3e" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_A, scenarioId: "query-window-cursor" as const, scenarioSeed: "sha256:f243b5d3317e6fced2839b99fe95f8d07c528464418948494a70e0d693d5c07e" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_A, scenarioId: "frozen-resolution" as const, scenarioSeed: "sha256:b4505b8e87b49303a951089597c0ca852ad71b4ec2377d83e757c2a59e44b737" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_A, scenarioId: "attachment-lifecycle-restart" as const, scenarioSeed: "sha256:3e7d1428a9890c2cfb61ef568c8f402c8f2a9e4de620ecefe71903718aa60551" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_B, scenarioId: "happy-crud" as const, scenarioSeed: "sha256:1e5b4a5bc287fa5a7df3a1d24851336705372abfa2883ee36ddfbfd86b55ae01" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_B, scenarioId: "validation-error-parity" as const, scenarioSeed: "sha256:6954c4e9a54d004a3e04a5820cae94ed12c3009bc801b1946a69247bd92aa72a" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_B, scenarioId: "copy-freeze-immutability" as const, scenarioSeed: "sha256:0d84000ed76db451fa5652ceef4b96c2e859998957b87ad16e6facd2b4b7514a" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_B, scenarioId: "owner-isolation" as const, scenarioSeed: "sha256:5e9d836df6cf279c55159697228d94ab576d4f658ecb736110876071525cb697" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_B, scenarioId: "idempotency-crash-replay" as const, scenarioSeed: "sha256:dec0885c9789d581e0100985903653f77bb2c81937ae816ba7c3832f487a768f" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_B, scenarioId: "mutation-concurrency" as const, scenarioSeed: "sha256:4a5232b0482dda360cce44b45839f2175c165e19dd34fe128039a512d1db0bd7" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_B, scenarioId: "tombstone-policy" as const, scenarioSeed: "sha256:113eca6be47eeb90234b1edcf1e41b77f91e3e6ce9e0df637aac97cc6099b75a" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_B, scenarioId: "query-window-cursor" as const, scenarioSeed: "sha256:7e1303b24a2e5dc6fce025ca288dd80b4cd36d75ea6dbab6c6574ec1d1f84650" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_B, scenarioId: "frozen-resolution" as const, scenarioSeed: "sha256:3a1f986d29b4e7fc2e7c2e57cece7854c6438eb180868dee66f4fcef6dcfa38c" as const }),
  Object.freeze({ rootSeed: ROOT_SEED_B, scenarioId: "attachment-lifecycle-restart" as const, scenarioSeed: "sha256:78db08402ea77364bf865756b2c40e4bb71fa44637b0fba426a5bd839c2d6306" as const }),
] as const);

const CASE_IDS = Object.freeze([
  "CASE-01", "CASE-02", "CASE-03", "CASE-04", "CASE-05", "CASE-06", "CASE-07",
  "CASE-08", "CASE-09", "CASE-10", "CASE-11", "CASE-12", "CASE-13", "CASE-14",
  "CASE-15", "CASE-16", "CASE-17", "CASE-18", "CASE-19", "CASE-20", "CASE-21",
] as const);

const MUTANTS = Object.freeze([
  "M01_PRODUCTION_SCRIPTED_DISCRIMINANT_COLLAPSED",
  "M02_HOST_EXCLUSION_MISSING_OR_REORDERED",
  "M03_CAPABILITY_DUPLICATE_OR_OUT_OF_ORDER",
  "M04_DELETE_CAPABILITY_RELATION_IGNORED",
  "M05_FACTORY_INPUT_RAW_AUTHORITY_ADDED",
  "M06_SCENARIO_ORDER_OR_SEED_FRAME_DRIFT",
  "M07_FIXTURE_CALLBACK_HASHED_OR_FROZEN",
  "M08_ERROR_DUCK_TYPED_OR_RAW_CAUSE_PASSED",
  "M09_PARTIAL_RESULT_RETURNED_AFTER_FAILURE",
  "M10_SCRIPTED_DOUBLE_MAP_OR_STATE_REDUCER",
  "M11_RUNNER_DIRECT_STORE_OR_REPOSITORY_ACCESS",
  "M12_OWNER_NOT_FOUND_LEAKS_CURRENT_REVISION",
  "M13_REPLAY_OR_RESPONSE_LOSS_REPEATS_CLOCK_PREPARE_GUARD_READ_OR_COMMIT",
  "M14_CONCURRENCY_BOTH_SUCCESS_OR_LAST_WRITE_WINS",
  "M15_QUERY_OVERSCAN_OR_CURSOR_CACHE",
  "M16_FROZEN_USE_DRIVER_BYPASSED_OR_SILENT_LATEST",
  "M17_ATTACHMENT_SECOND_REGISTRY_OR_CALLBACK_PERSISTENCE",
  "M18_EVIDENCE_ORDER_OR_REDACTION_DRIFT",
  "M19_ATTACHMENT_ABSENCE_PASSES_CTR006_BEH008",
  "M20_DATE_RANDOM_OR_FAILURE_SEED_SUBSTITUTION",
] as const);

export const ADMIN_CONFORMANCE_ORACLE_V1: AdminConformanceOracleV1 = Object.freeze({
  schemaVersion: 1 as const,
  suiteVersion: "1" as const,
  scenarioOrder: ADMIN_CONFORMANCE_SCENARIO_ORDER,
  factoryCallSchedule: FACTORY_CALL_SCHEDULE,
  seedVectors: SEED_VECTORS,
  resultShapes: Object.freeze({
    productionWithAttachment: Object.freeze({
      contractIds: Object.freeze([
        "CTR-ITEM-06-001", "CTR-ITEM-06-002", "CTR-ITEM-06-003", "CTR-ITEM-06-004",
        "CTR-ITEM-06-005", "CTR-ITEM-06-006", "CTR-ITEM-06-007",
      ]),
      behaviorIds: Object.freeze([
        "BEH-ITEM-06-001", "BEH-ITEM-06-002", "BEH-ITEM-06-003", "BEH-ITEM-06-004",
        "BEH-ITEM-06-005", "BEH-ITEM-06-006", "BEH-ITEM-06-007", "BEH-ITEM-06-008",
        "BEH-ITEM-06-009", "BEH-ITEM-06-010", "BEH-ITEM-06-011", "BEH-ITEM-06-012",
      ]),
      excludedHostClaims: ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
    }),
    productionWithoutAttachment: Object.freeze({
      contractIds: Object.freeze([
        "CTR-ITEM-06-001", "CTR-ITEM-06-002", "CTR-ITEM-06-003", "CTR-ITEM-06-004",
        "CTR-ITEM-06-005", "CTR-ITEM-06-007",
      ]),
      behaviorIds: Object.freeze([
        "BEH-ITEM-06-001", "BEH-ITEM-06-002", "BEH-ITEM-06-003", "BEH-ITEM-06-004",
        "BEH-ITEM-06-005", "BEH-ITEM-06-006", "BEH-ITEM-06-007",
        "BEH-ITEM-06-009", "BEH-ITEM-06-010", "BEH-ITEM-06-011", "BEH-ITEM-06-012",
      ]),
      excludedHostClaims: ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
    }),
    scripted: Object.freeze({
      contractIds: Object.freeze(["CTR-ITEM-06-007"] as const),
      behaviorIds: Object.freeze([] as const),
      excludedHostClaims: ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
    }),
  }),
  caseIds: CASE_IDS,
  mutants: MUTANTS,
});

deepFreezeData(ADMIN_CONFORMANCE_ORACLE_V1);

export const SYNTHETIC_KIND = "synthetic-resource" as const;

export type SyntheticDefinition = Readonly<{
  label: string;
  displayOrder: number;
  disabled: boolean;
}>;

export type SyntheticPatch = Readonly<{
  label?: string;
  displayOrder?: number;
  disabled?: boolean;
}>;

export type SyntheticFilter = Readonly<{
  mode: "all" | "none" | "primary";
}>;

export type SyntheticSummary = Readonly<{
  ref: Readonly<{
    kind: typeof SYNTHETIC_KIND;
    id: string;
    revision: number;
  }>;
  label: string;
  displayOrder: number;
}>;

export type SyntheticCallback = (value: string) => string;

const ZERO_CALL_COUNTS: AdminConformanceCallCounts = Object.freeze({
  serviceCreate: 0, serviceUpdate: 0, serviceDelete: 0,
  serviceGet: 0, serviceList: 0, serviceFreeze: 0,
  frozenReadBundle: 0, frozenResolveForUse: 0,
  storeGet: 0, storeList: 0, storeCommit: 0,
  clockNow: 0, mutationPrepare: 0,
  referenceInspect: 0, referenceCommit: 0,
  attachmentAttach: 0, attachmentResolve: 0, attachmentDetach: 0,
  callbackExecute: 0,
});

export function emptyCallCounts(): AdminConformanceCallCounts {
  return Object.freeze({ ...ZERO_CALL_COUNTS });
}

export function createSyntheticDescriptor(input?: Readonly<{
  attachment?: boolean;
  deleteCapability?: "enabled" | "disabled";
  deletePolicy?: "preserve_frozen_snapshot" | "revoke_on_next_use" | "deny_while_referenced";
}>): AdminConformanceDescriptor<typeof SYNTHETIC_KIND> {
  const withAttachment = input?.attachment === true;
  const deleteCapability = input?.deleteCapability ?? "enabled";
  const capabilities = deleteCapability === "enabled"
    ? (withAttachment
      ? (["create", "update", "delete", "get", "list", "freeze", "attachment"] as const)
      : (["create", "update", "delete", "get", "list", "freeze"] as const))
    : (withAttachment
      ? (["create", "update", "get", "list", "freeze", "attachment"] as const)
      : (["create", "update", "get", "list", "freeze"] as const));
  return deepFreezeData(Object.freeze({
    suiteVersion: "1" as const,
    evidenceScope: "typed_adapter_contract_and_behavior" as const,
    kind: SYNTHETIC_KIND,
    definitionSchemaVersion: "1",
    filterSchemaVersion: "1",
    summarySchemaVersion: "1",
    registrationVersion: 1,
    capabilities: Object.freeze([...capabilities]),
    deleteCapability,
    deletePolicy: input?.deletePolicy ?? "preserve_frozen_snapshot",
    stableSortFields: Object.freeze(["id", "revision"] as const),
    excludedHostClaims: ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
  }));
}

export function createSyntheticSessionRef(): ExactRef<"session"> {
  return Object.freeze({ kind: "session" as const, id: "session-conformance", revision: 1 });
}

export function createSyntheticOperationRef(): ExactRef<"operation"> {
  return Object.freeze({ kind: "operation" as const, id: "operation-conformance", revision: 1 });
}

export function createSyntheticCapabilityDigests(): Readonly<{
  primary: AdminFreezeDigest;
  alternate: AdminFreezeDigest;
}> {
  return Object.freeze({
    primary: sha256Digest(new TextEncoder().encode("synthetic-capability-primary")),
    alternate: sha256Digest(new TextEncoder().encode("synthetic-capability-alternate")),
  });
}

/**
 * Builds a closed synthetic fixture for runner self-test / test-local factory.
 * fixtureDigest is a stable label-hash of typed labels only (no callbacks).
 */
export function buildSyntheticFixture(
  scenarioId: AdminConformanceScenarioId,
  scenarioSeed: `sha256:${string}`,
  options?: Readonly<{
    attachment?: boolean;
    includeOperation?: boolean;
    expectedErrors?: readonly Readonly<{ caseId: string; code: AdminError["code"] }>[];
  }>,
): AdminConformanceScenarioFixture<
  typeof SYNTHETIC_KIND,
  SyntheticDefinition,
  SyntheticPatch,
  SyntheticFilter,
  SyntheticSummary,
  SyntheticCallback
> {
  const primaryId = "resource-primary";
  const secondaryId = "resource-secondary";
  const digests = createSyntheticCapabilityDigests();
  const callbackA: SyntheticCallback = (value) => `A:${value}`;
  const callbackB: SyntheticCallback = (value) => `B:${value}`;
  const attachment = options?.attachment === true
    ? Object.freeze({
      descriptor: Object.freeze({
        ref: Object.freeze({ kind: SYNTHETIC_KIND, id: primaryId, revision: 1 }),
        key: "execute",
        version: "1",
        fingerprint: sha256Digest(new TextEncoder().encode(`attach:${primaryId}`)),
      }),
      callbackA,
      callbackB,
    })
    : null;

  const definitions = Object.freeze({
    initial: Object.freeze({ label: "initial", displayOrder: 30, disabled: false }),
    updated: Object.freeze({ label: "updated", displayOrder: 20, disabled: false }),
    alternate: Object.freeze({ label: "alternate", displayOrder: 10, disabled: false }),
    disabled: Object.freeze({ label: "disabled", displayOrder: 40, disabled: true }),
  });
  const patches = Object.freeze({
    update: Object.freeze({ label: "updated", displayOrder: 20 }),
    conflicting: Object.freeze({ label: "conflict", displayOrder: 15 }),
    disable: Object.freeze({ disabled: true, label: "disabled" }),
  });
  const filters = Object.freeze({
    all: Object.freeze({ mode: "all" as const }),
    none: Object.freeze({ mode: "none" as const }),
    primary: Object.freeze({ mode: "primary" as const }),
  });
  const expectedSummaries = Object.freeze({
    initial: Object.freeze({
      ref: Object.freeze({ kind: SYNTHETIC_KIND, id: primaryId, revision: 1 }),
      label: "initial",
      displayOrder: 30,
    }),
    updated: Object.freeze({
      ref: Object.freeze({ kind: SYNTHETIC_KIND, id: primaryId, revision: 2 }),
      label: "updated",
      displayOrder: 20,
    }),
    secondary: Object.freeze({
      ref: Object.freeze({ kind: SYNTHETIC_KIND, id: secondaryId, revision: 1 }),
      label: "alternate",
      displayOrder: 10,
    }),
  });
  const frozenScope = options?.includeOperation === true
    ? Object.freeze({
      sessionRef: createSyntheticSessionRef(),
      operationRef: createSyntheticOperationRef(),
    })
    : Object.freeze({ sessionRef: createSyntheticSessionRef() });

  const defaultErrors = Object.freeze([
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
    ...(options?.attachment === true
      ? [
        Object.freeze({ caseId: "attachment-missing" as const, code: "ATTACHMENT_MISSING" as const }),
        Object.freeze({ caseId: "attachment-mismatch" as const, code: "ATTACHMENT_MISMATCH" as const }),
        Object.freeze({ caseId: "attachment-duplicate" as const, code: "ATTACHMENT_DUPLICATE" as const }),
      ]
      : []),
  ]);

  const expectedErrors = (options?.expectedErrors
    ? Object.freeze(options.expectedErrors.map((row) => Object.freeze({
      caseId: row.caseId as AdminConformanceExpectedErrorCaseId,
      code: row.code,
    })))
    : defaultErrors) as AdminConformanceScenarioFixture<
      typeof SYNTHETIC_KIND,
      SyntheticDefinition,
      SyntheticPatch,
      SyntheticFilter,
      SyntheticSummary,
      SyntheticCallback
    >["expectedErrors"];

  const labelBytes = new TextEncoder().encode(
    [
      "fixture-v1",
      scenarioId,
      scenarioSeed,
      primaryId,
      secondaryId,
      definitions.initial.label,
      definitions.updated.label,
      definitions.alternate.label,
      definitions.disabled.label,
      digests.primary,
      digests.alternate,
      options?.attachment === true ? "attach" : "none",
    ].join("\0"),
  );
  const fixtureDigest = sha256Digest(labelBytes);

  const fixture = Object.freeze({
    fixtureVersion: "1" as const,
    scenarioId,
    scenarioSeed,
    fixtureDigest,
    resourceIds: Object.freeze({ primary: primaryId, secondary: secondaryId }),
    definitions,
    patches,
    filters,
    expectedSummaries,
    idempotencyKeys: Object.freeze({
      createPrimary: "idem-create-primary",
      createSecondary: "idem-create-secondary",
      updatePrimary: "idem-update-primary",
      deletePrimary: "idem-delete-primary",
      freezePrimary: "idem-freeze-primary",
    }),
    frozenScope,
    capabilityContextDigest: digests.primary,
    alternateCapabilityContextDigest: digests.alternate,
    expectedErrors,
    attachment,
  });
  const opaque = attachment === null
    ? undefined
    : Object.freeze({
      has(value: unknown): boolean {
        return value === callbackA || value === callbackB;
      },
    });
  return deepFreezeData(fixture, opaque);
}

// ---------------------------------------------------------------------------
// Ordered scripted factory (frozen steps + monotonic index only)
// ---------------------------------------------------------------------------

export type AdminConformanceScriptOutcome<T> =
  | Readonly<{ outcome: "return"; value: T }>
  | Readonly<{ outcome: "throw"; error: AdminError | RuntimeHostError }>;

export type AdminConformanceScriptStep<
  K extends string, Definition, Patch, Filter, Summary, Callback,
> =
  | Readonly<{ method: "create"; expectedInput: AdminCreateInput<K, Definition>;
      result: AdminConformanceScriptOutcome<AdminMutationReceipt<K, Definition>> }>
  | Readonly<{ method: "update"; expectedInput: AdminUpdateInput<K, Patch>;
      result: AdminConformanceScriptOutcome<AdminMutationReceipt<K, Definition>> }>
  | Readonly<{ method: "delete"; expectedInput: AdminDeleteInput<K>;
      result: AdminConformanceScriptOutcome<AdminDeleteReceipt<K>> }>
  | Readonly<{ method: "get"; expectedInput: ExactRef<K>;
      result: AdminConformanceScriptOutcome<AdminSnapshot<K, Definition>> }>
  | Readonly<{ method: "list"; expectedInput: AdminListInput<Filter>;
      result: AdminConformanceScriptOutcome<StablePage<Summary>> }>
  | Readonly<{ method: "freeze"; expectedInput: FreezeExactInput<K>;
      result: AdminConformanceScriptOutcome<FrozenResourceReceipt<K, Definition>> }>
  | Readonly<{ method: "readBundle"; expectedInput: ReadFrozenBundleInput;
      result: AdminConformanceScriptOutcome<FrozenResourceReceipt<K, Definition>> }>
  | Readonly<{ method: "resolveForUse"; expectedInput: Readonly<{
      bundleRef: ExactRef<"frozen-resource-bundle">;
      expectedReceiptDigest: AdminFreezeDigest;
      sessionRef: ExactRef<"session">;
      operationRef?: ExactRef<"operation">;
      resourceRef: ExactRef<K>;
      capabilityContextDigest: AdminFreezeDigest;
    }>; result: AdminConformanceScriptOutcome<
      FrozenResourceUseLease<K, Definition, Callback>
    > }>
  | Readonly<{ method: "attach"; expectedInput: AttachmentInput<K, Callback>;
      result: AdminConformanceScriptOutcome<AttachmentReceipt<K>> }>
  | Readonly<{ method: "resolveAttachment"; expectedInput: Readonly<{
      descriptor: ExecutableAttachmentDescriptor<K>;
    }>; result: AdminConformanceScriptOutcome<AttachmentUseLease<K, Callback>> }>
  | Readonly<{ method: "detach"; expectedInput: Readonly<{
      descriptor: ExecutableAttachmentDescriptor<K>;
      expectedAttachmentReceiptDigest: `sha256:${string}`;
    }>; result: AdminConformanceScriptOutcome<null> }>
  | Readonly<{ method: "inspect"; expectedInput: null;
      result: AdminConformanceScriptOutcome<AdminConformanceDurableProjection<K>> }>;

export interface AdminConformanceScript<
  K extends string, Definition, Patch, Filter, Summary, Callback,
> {
  readonly descriptor: AdminConformanceDescriptor<K>;
  readonly adapters: readonly Readonly<{
    factoryInput: AdminConformanceFactoryInput;
    fixture: AdminConformanceScenarioFixture<
      K, Definition, Patch, Filter, Summary, Callback
    >;
    steps: readonly AdminConformanceScriptStep<
      K, Definition, Patch, Filter, Summary, Callback
    >[];
  }>[];
}

function hasExactOwnDataKeys(value: unknown, expected: readonly string[]): boolean {
  if (!isPlainClosedObject(value)) {
    return false;
  }
  try {
    const keys = Reflect.ownKeys(value);
    if (keys.length !== expected.length) {
      return false;
    }
    for (let index = 0; index < expected.length; index += 1) {
      const key = expected[index]!;
      if (keys[index] !== key) {
        return false;
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function isClosedScriptArray(value: unknown): value is readonly unknown[] {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
      return false;
    }
    const keys = Reflect.ownKeys(value);
    if (keys.length !== value.length + 1 || keys[value.length] !== "length") {
      return false;
    }
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (keys[index] !== String(index) || !descriptor || !("value" in descriptor) ||
        descriptor.enumerable !== true) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function isValidScriptStep(value: unknown): boolean {
  if (!hasExactOwnDataKeys(value, ["method", "expectedInput", "result"])) {
    return false;
  }
  const method = Object.getOwnPropertyDescriptor(value, "method")?.value;
  const result = Object.getOwnPropertyDescriptor(value, "result")?.value;
  const methods = [
    "create", "update", "delete", "get", "list", "freeze", "readBundle",
    "resolveForUse", "attach", "resolveAttachment", "detach", "inspect",
  ];
  if (typeof method !== "string" || !methods.includes(method) || !isPlainClosedObject(result)) {
    return false;
  }
  const outcome = Object.getOwnPropertyDescriptor(result, "outcome")?.value;
  return outcome === "return"
    ? hasExactOwnDataKeys(result, ["outcome", "value"])
    : outcome === "throw" && hasExactOwnDataKeys(result, ["outcome", "error"]);
}

function isValidScriptFactoryInput(value: unknown): boolean {
  if (!hasExactOwnDataKeys(value, [
    "suiteVersion", "scenarioId", "scenarioSeed", "ownerLane", "lifecycle", "faultPoint",
  ])) {
    return false;
  }
  const suiteVersion = Object.getOwnPropertyDescriptor(value, "suiteVersion")?.value;
  const scenarioId = Object.getOwnPropertyDescriptor(value, "scenarioId")?.value;
  const scenarioSeed = Object.getOwnPropertyDescriptor(value, "scenarioSeed")?.value;
  const ownerLane = Object.getOwnPropertyDescriptor(value, "ownerLane")?.value;
  const lifecycle = Object.getOwnPropertyDescriptor(value, "lifecycle")?.value;
  const faultPoint = Object.getOwnPropertyDescriptor(value, "faultPoint")?.value;
  return suiteVersion === "1" && typeof scenarioId === "string" &&
    typeof scenarioSeed === "string" && /^sha256:[0-9a-f]{64}$/.test(scenarioSeed) &&
    (ownerLane === "primary" || ownerLane === "foreign") &&
    (lifecycle === "fresh" || lifecycle === "restart_same_namespace") &&
    (faultPoint === "none" || faultPoint === "mutation-after-prepare" ||
      faultPoint === "mutation-after-resource-commit" ||
      faultPoint === "mutation-after-finalize" || faultPoint === "freeze-after-bundle-commit");
}

function isTerminalScriptFactoryInput(
  input: AdminConformanceFactoryInput,
  hasAttachment: boolean,
): boolean {
  return input.scenarioId === "attachment-lifecycle-restart" &&
    input.ownerLane === "primary" &&
    input.lifecycle === (hasAttachment ? "restart_same_namespace" : "fresh") &&
    input.faultPoint === "none";
}

function scriptMismatch(message: string): never {
  throw createAdminError({
    code: "CONTRACT_MISMATCH",
    causeRef: message.slice(0, 64),
  });
}

function isDataEqual(expected: unknown, actual: unknown, callbacks: readonly unknown[]): boolean {
  if (Object.is(expected, actual)) {
    return true;
  }
  if (callbacks.includes(expected) || callbacks.includes(actual)) {
    return Object.is(expected, actual);
  }
  if (expected === null || actual === null) {
    return expected === actual;
  }
  if (typeof expected !== typeof actual) {
    return false;
  }
  if (typeof expected !== "object" || typeof actual !== "object") {
    return expected === actual;
  }
  if (expected instanceof Uint8Array || actual instanceof Uint8Array) {
    if (!(expected instanceof Uint8Array) || !(actual instanceof Uint8Array)) {
      return false;
    }
    if (expected.byteLength !== actual.byteLength) {
      return false;
    }
    for (let i = 0; i < expected.byteLength; i += 1) {
      if (expected[i] !== actual[i]) {
        return false;
      }
    }
    return true;
  }
  if (Array.isArray(expected) || Array.isArray(actual)) {
    if (!Array.isArray(expected) || !Array.isArray(actual) || expected.length !== actual.length) {
      return false;
    }
    for (let i = 0; i < expected.length; i += 1) {
      if (!isDataEqual(expected[i], actual[i], callbacks)) {
        return false;
      }
    }
    return true;
  }
  if (!isPlainClosedObject(expected) || !isPlainClosedObject(actual)) {
    return false;
  }
  try {
    const expectedKeys = Reflect.ownKeys(expected);
    const actualKeys = Reflect.ownKeys(actual);
    if (expectedKeys.length !== actualKeys.length) {
      return false;
    }
    for (let index = 0; index < expectedKeys.length; index += 1) {
      const key = expectedKeys[index]!;
      if (typeof key !== "string" || actualKeys[index] !== key) {
        return false;
      }
      const expDesc = Object.getOwnPropertyDescriptor(expected, key);
      const actDesc = Object.getOwnPropertyDescriptor(actual, key);
      if (!expDesc || !actDesc || !("value" in expDesc) || !("value" in actDesc) ||
        expDesc.enumerable !== actDesc.enumerable) {
        return false;
      }
      if (!isDataEqual(expDesc.value, actDesc.value, callbacks)) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function collectCallbacks(value: unknown, into: unknown[]): void {
  if (typeof value === "function") {
    if (!into.includes(value)) {
      into.push(value);
    }
    return;
  }
  if (value === null || typeof value !== "object") {
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectCallbacks(item, into);
    }
    return;
  }
  if (!isPlainClosedObject(value)) {
    return;
  }
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") {
      continue;
    }
    const desc = Object.getOwnPropertyDescriptor(value, key);
    if (desc && "value" in desc) {
      collectCallbacks(desc.value, into);
    }
  }
}

export function createScriptedAdminConformanceFactory<
  K extends string,
  Definition,
  Patch,
  Filter,
  Summary,
  Callback = never,
>(
  script: AdminConformanceScript<
    K, Definition, Patch, Filter, Summary, Callback
  >,
): AdminConformanceScriptedAdapterFactory<
  K, Definition, Patch, Filter, Summary, Callback
> {
  if (!hasExactOwnDataKeys(script, ["descriptor", "adapters"]) ||
    !isPlainClosedObject(script.descriptor) || !isClosedScriptArray(script.adapters)) {
    throw createAdminError({ code: "CONFORMANCE_SETUP_INVALID" });
  }
  for (const row of script.adapters) {
    if (!hasExactOwnDataKeys(row, ["factoryInput", "fixture", "steps"]) ||
      !isValidScriptFactoryInput(Object.getOwnPropertyDescriptor(row, "factoryInput")?.value) ||
      !isPlainClosedObject(Object.getOwnPropertyDescriptor(row, "fixture")?.value) ||
      !isClosedScriptArray(Object.getOwnPropertyDescriptor(row, "steps")?.value) ||
      !(Object.getOwnPropertyDescriptor(row, "steps")?.value as readonly unknown[]).every(isValidScriptStep)) {
      throw createAdminError({ code: "CONFORMANCE_SETUP_INVALID" });
    }
  }

  const callbackList: unknown[] = [];
  collectCallbacks(script, callbackList);
  const callbacks = Object.freeze(callbackList);
  const opaque = Object.freeze({
    has(value: unknown): boolean {
      return callbacks.includes(value);
    },
  });

  const frozenScript = deepFreezeData(
    detachedDeepCopy(script, opaque) as AdminConformanceScript<
      K, Definition, Patch, Filter, Summary, Callback
    >,
    opaque,
  ) as AdminConformanceScript<K, Definition, Patch, Filter, Summary, Callback>;

  let nextAdapterIndex = 0;
  const adapterConsumptionChecks: Array<() => boolean> = [];

  const factory: AdminConformanceScriptedAdapterFactory<
    K, Definition, Patch, Filter, Summary, Callback
  > = Object.freeze({
    implementationKind: "scripted_test_double" as const,
    descriptor: frozenScript.descriptor,
    async create(input: AdminConformanceFactoryInput): Promise<
      AdminConformanceAdapter<
        "scripted_test_double", K, Definition, Patch, Filter, Summary, Callback
      >
    > {
      if (nextAdapterIndex >= frozenScript.adapters.length) {
        scriptMismatch("extra-factory-create");
      }
      const row = frozenScript.adapters[nextAdapterIndex]!;
      nextAdapterIndex += 1;
      if (!isDataEqual(row.factoryInput, input, callbacks)) {
        scriptMismatch("factory-input-mismatch");
      }

      let nextStep = 0;
      const steps = row.steps;

      const consume = <T>(
        method: AdminConformanceScriptStep<K, Definition, Patch, Filter, Summary, Callback>["method"],
        actualInput: unknown,
      ): T => {
        if (nextStep >= steps.length) {
          scriptMismatch(`missing-step:${method}`);
        }
        const step = steps[nextStep]!;
        if (step.method !== method) {
          scriptMismatch(`order:${method}`);
        }
        if (!isDataEqual(step.expectedInput, actualInput, callbacks)) {
          scriptMismatch(`input:${method}`);
        }
        nextStep += 1;
        if (method === "inspect" &&
          isTerminalScriptFactoryInput(input, frozenScript.descriptor.capabilities.includes("attachment"))) {
          if (nextStep !== steps.length) {
            scriptMismatch("extra-terminal-step");
          }
          if (nextAdapterIndex !== frozenScript.adapters.length) {
            scriptMismatch("extra-adapter");
          }
          if (adapterConsumptionChecks.some((isConsumed) => !isConsumed())) {
            scriptMismatch("extra-step");
          }
        }
        if (step.result.outcome === "throw") {
          throw step.result.error;
        }
        return step.result.value as T;
      };
      adapterConsumptionChecks.push(() => nextStep === steps.length);

      const service: TypedAdminService<K, Definition, Patch, Filter, Summary> = Object.freeze({
        create: async (createInput: AdminCreateInput<K, Definition>) =>
          consume<AdminMutationReceipt<K, Definition>>("create", createInput),
        update: async (updateInput: AdminUpdateInput<K, Patch>) =>
          consume<AdminMutationReceipt<K, Definition>>("update", updateInput),
        delete: async (deleteInput: AdminDeleteInput<K>) =>
          consume<AdminDeleteReceipt<K>>("delete", deleteInput),
        get: async (ref: ExactRef<K>) =>
          consume<AdminSnapshot<K, Definition>>("get", ref),
        list: async (listInput: AdminListInput<Filter>) =>
          consume<StablePage<Summary>>("list", listInput),
        freeze: async (freezeInput: FreezeExactInput<K>) =>
          consume<FrozenResourceReceipt<K, Definition>>("freeze", freezeInput),
      });

      const frozenUse: AdminConformanceFrozenUseDriver<K, Definition, Callback> = Object.freeze({
        readBundle: async (readInput: ReadFrozenBundleInput) =>
          consume<FrozenResourceReceipt<K, Definition>>("readBundle", readInput),
        resolveForUse: async (useInput: Readonly<{
          bundleRef: ExactRef<"frozen-resource-bundle">;
          expectedReceiptDigest: AdminFreezeDigest;
          sessionRef: ExactRef<"session">;
          operationRef?: ExactRef<"operation">;
          resourceRef: ExactRef<K>;
          capabilityContextDigest: AdminFreezeDigest;
        }>) =>
          consume<FrozenResourceUseLease<K, Definition, Callback>>("resolveForUse", useInput),
      });

      const hasAttachment = frozenScript.descriptor.capabilities.includes("attachment");
      let attachments: ExecutableAttachmentRegistry<K, Callback> | undefined;
      if (hasAttachment) {
        attachments = Object.freeze({
          attach: (attachInput: AttachmentInput<K, Callback>) =>
            consume<AttachmentReceipt<K>>("attach", attachInput),
          resolveUseLease: (resolveInput: Readonly<{
            descriptor: ExecutableAttachmentDescriptor<K>;
          }>) =>
            consume<AttachmentUseLease<K, Callback>>("resolveAttachment", resolveInput),
          detach: (detachInput: Readonly<{
            descriptor: ExecutableAttachmentDescriptor<K>;
            expectedAttachmentReceiptDigest: `sha256:${string}`;
          }>) => {
            consume<null>("detach", detachInput);
          },
        });
      }

      const baseAdapter = {
        implementationKind: "scripted_test_double" as const,
        descriptor: frozenScript.descriptor,
        fixture: row.fixture,
        service,
        frozenUse,
      };
      const adapter: AdminConformanceAdapter<
        "scripted_test_double", K, Definition, Patch, Filter, Summary, Callback
      > = attachments !== undefined
        ? Object.freeze({
          ...baseAdapter,
          attachments,
          inspectDurableState: async (): Promise<AdminConformanceDurableProjection<K>> =>
            consume("inspect", null),
        })
        : Object.freeze({
          ...baseAdapter,
          inspectDurableState: async (): Promise<AdminConformanceDurableProjection<K>> =>
            consume("inspect", null),
        });
      return adapter;
    },
  });

  return factory;
}

export { ROOT_SEED_A, ROOT_SEED_B, ZERO_CALL_COUNTS };
