import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createExecutableAttachmentRegistry } from "../../src/admin/core/index.js";
import type { AppDataCollectionCallbackV1 } from "../../src/app-data/adapters/admin-registration.js";
import {
  createAppDataCollectionRegistryService,
  type AppDataCollectionRegisterInputV1,
} from "../../src/app-data/adapters/collection-registry-service.js";
import { createAtomicM2AppDataRecoveryTrackerV1 } from "../../src/app-data/adapters/atomic-m2-app-data-recovery-tracker.js";
import {
  createM2AppDataSourceV1,
  type M2AppDataSourceV1,
} from "../../src/app-data/adapters/m2-app-data-source.js";
import {
  createAppDataSecureRecordCommitService,
  type AppDataSecureCommitLifecycleEventV1,
  type AppDataSecureCommitLifecycleObserverV1,
} from "../../src/app-data/adapters/secure-record-commit-service.js";
import type { M2AppDataRecoveryTrackerPortV1 } from "../../src/app-data/adapters/m2-app-data-recovery-tracker-port.js";
import type { SecureContentHostPort } from "../../src/host/contract.js";
import {
  computeSecureContentPublishRecoveryInputFingerprintV1,
  computeSecureContentStageRecoveryInputFingerprintV1,
  getMutationRecoveryInspection,
} from "../../src/host/recovery-inspection.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import {
  ATOMIC_COMMIT_RECOVERY_INSPECTION,
  type CanonicalStoreData,
  type RecoveryInspectableAtomicStore,
  type StoreCommit,
} from "../../src/kernel/store.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createMemoryHost, type MemoryHostCapabilityId } from "../../src/testing/memory-host.js";

type Boundary = AppDataSecureCommitLifecycleEventV1["boundary"];
type Scenario = Readonly<{
  operation: "secure_create" | "secure_replace" | "purge";
  observerMode: "absent" | "record" | "reject" | "response_loss" | "idempotency_conflict";
  observerFaultAt: "none" | Boundary;
  pauseAt: "none" | Boundary;
  crashAt:
    | "none"
    | "after_before_stage_ack"
    | "after_stage_checkpoint"
    | "after_header_checkpoint"
    | "after_publish_before_ack"
    | "after_publish_ack_before_response";
  faultAt: "none" | "preflight" | "tracker" | "stage" | "header" | "publish";
  faultWindow:
    | "none"
    | "known_not_dispatched"
    | "before_commit_transport"
    | "after_commit_response_loss"
    | "timeout_unknown"
    | "raw_unknown";
  restart: boolean;
  forceDifferentReceiptDigests: boolean;
  terminalize: boolean;
  prune: boolean;
  dependencyFault:
    | "none"
    | "secure_recovery_inspection_missing"
    | "secure_recovery_inspection_extra"
    | "secure_recovery_inspection_inherited"
    | "secure_recovery_inspection_accessor"
    | "secure_recovery_inspection_explicit_undefined"
    | "secure_recovery_inspection_malformed_method";
}>;

type Expected = Readonly<{
  resultCode:
    | "OK"
    | "CRASHED"
    | "RUNTIME_OPTIONS_INVALID"
    | "IDEMPOTENCY_CONFLICT"
    | "APP_DATA_SECURE_CONTENT_UNAVAILABLE"
    | "APP_DATA_RECONCILIATION_REQUIRED";
  recoveryPhase: "absent" | "stage" | "header_or_publish" | "published";
  trackerState: "absent" | "stage_call" | "header_call" | "publish_call" | "published" | "pruned";
  observerBoundaries: readonly Boundary[];
  stageCalls: number;
  headerCalls: number;
  publishCalls: number;
  terminalizeCalls: number;
  pruneCalls: number;
  restartMutationCalls: number;
  trackerLoadCalls: number;
  trackerCasCalls: number;
  secureRecoveryInspectionCalls: number;
  atomicRecoveryInspectionCalls: number;
  inspection: "not_run" | "not_committed" | "committed" | "reconciliation_required";
  digestRelation: "not_applicable" | "different";
}>;

type FixtureCase = Readonly<{ caseId: string; scenario: Scenario; expected: Expected }>;
type Fixture = Readonly<{ schemaVersion: 1; fixtureId: string; cases: readonly FixtureCase[] }>;

type Counters = {
  stage: number;
  header: number;
  publish: number;
  trackerLoad: number;
  trackerCas: number;
  secureInspection: number;
  atomicInspection: number;
};

type Environment = Readonly<{
  source?: M2AppDataSourceV1;
  tracker: M2AppDataRecoveryTrackerPortV1;
  service(observer?: AppDataSecureCommitLifecycleObserverV1): ReturnType<typeof createAppDataSecureRecordCommitService>;
  counters: Counters;
  boundaries: Boundary[];
  recordBoundary(boundary: Boundary): void;
  digestRelation(): "not_applicable" | "different";
  factoryCode?: string;
}>;

const BOUNDARIES = Object.freeze([
  "before_stage",
  "after_stage_before_header",
  "after_header_before_publish",
  "after_publish",
] as const);
const CASE_IDS = Object.freeze([
  "DEP-01-secure-recovery-inspection-missing",
  "DEP-02-secure-recovery-inspection-extra",
  "DEP-03-secure-recovery-inspection-inherited",
  "DEP-04-secure-recovery-inspection-accessor",
  "DEP-05-secure-recovery-inspection-explicit-undefined",
  "DEP-06-secure-recovery-inspection-malformed-method",
  "OBS-00-default-absent",
  "OBS-01-before-stage",
  "OBS-02-after-stage-before-header",
  "OBS-03-after-header-before-publish",
  "OBS-04-after-publish",
  "OBS-05-before-stage-callback-failure",
  "OBS-06-after-stage-callback-response-loss",
  "OBS-07-after-header-callback-failure",
  "OBS-08-after-publish-callback-response-loss",
  "OBS-09-purge-no-callback",
  "OBS-10-before-stage-idempotency-conflict",
  "CRASH-01-after-before-stage-ack",
  "CRASH-02-after-stage-checkpoint",
  "CRASH-03-after-header-checkpoint",
  "CRASH-04-after-publish-before-ack",
  "CRASH-05-after-publish-ack-before-response",
  "REC-01-stage-response-loss-restart",
  "REC-02-header-response-loss-restart",
  "REC-03-publish-response-loss-restart",
  "REC-04-different-tag-digest-adopt",
  "REC-05-publish-call-committed-terminalize-prune",
  "REC-06-terminalize-conflict",
  "REC-07-terminalize-incomplete-proof",
  "MAP-00-known-not-dispatched",
  "MAP-01-stage-before-commit-transport",
  "MAP-02-stage-after-commit-response-loss",
  "MAP-03-header-before-commit-transport",
  "MAP-04-header-after-commit-response-loss",
  "MAP-05-publish-before-commit-transport",
  "MAP-06-publish-after-commit-response-loss",
  "MAP-07-stage-timeout-unknown",
  "MAP-08-header-raw-unknown",
  "MAP-09-publish-timeout-unknown",
]);

function exactDataObject(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) return false;
    const ownKeys = Reflect.ownKeys(value);
    if (ownKeys.length !== keys.length || ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))) {
      return false;
    }
    return keys.every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor !== undefined && "value" in descriptor && descriptor.enumerable;
    });
  } catch {
    return false;
  }
}

function denseUnknownArray(value: unknown): value is unknown[] {
  if (!Array.isArray(value)) return false;
  try {
    if (Object.getPrototypeOf(value) !== Array.prototype) return false;
    const ownKeys = Reflect.ownKeys(value);
    if (ownKeys.length !== value.length + 1 || ownKeys.at(-1) !== "length") return false;
    const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length");
    if (lengthDescriptor === undefined || !("value" in lengthDescriptor) || lengthDescriptor.value !== value.length) {
      return false;
    }
    return value.every((_, index) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      return descriptor !== undefined && "value" in descriptor && descriptor.enumerable;
    });
  } catch {
    return false;
  }
}

function isBoundary(value: unknown): value is Boundary {
  return value === "before_stage"
    || value === "after_stage_before_header"
    || value === "after_header_before_publish"
    || value === "after_publish";
}

function decodeBoundaries(value: unknown): readonly Boundary[] {
  if (!denseUnknownArray(value) || value.length > BOUNDARIES.length) throw new Error("invalid fixture boundaries");
  const decoded: Boundary[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const boundary = value[index];
    if (!isBoundary(boundary) || boundary !== BOUNDARIES[index]) throw new Error("invalid fixture boundary order");
    decoded.push(boundary);
  }
  return Object.freeze(decoded);
}

function isOperation(value: unknown): value is Scenario["operation"] {
  return value === "secure_create" || value === "secure_replace" || value === "purge";
}

function isObserverMode(value: unknown): value is Scenario["observerMode"] {
  return value === "absent" || value === "record" || value === "reject"
    || value === "response_loss" || value === "idempotency_conflict";
}

function isBoundaryOrNone(value: unknown): value is Scenario["observerFaultAt"] {
  return value === "none" || isBoundary(value);
}

function isCrashAt(value: unknown): value is Scenario["crashAt"] {
  return value === "none" || value === "after_before_stage_ack" || value === "after_stage_checkpoint"
    || value === "after_header_checkpoint" || value === "after_publish_before_ack"
    || value === "after_publish_ack_before_response";
}

function isFaultAt(value: unknown): value is Scenario["faultAt"] {
  return value === "none" || value === "preflight" || value === "tracker"
    || value === "stage" || value === "header" || value === "publish";
}

function isFaultWindow(value: unknown): value is Scenario["faultWindow"] {
  return value === "none" || value === "known_not_dispatched" || value === "before_commit_transport"
    || value === "after_commit_response_loss" || value === "timeout_unknown" || value === "raw_unknown";
}

function isDependencyFault(value: unknown): value is Scenario["dependencyFault"] {
  return value === "none" || value === "secure_recovery_inspection_missing"
    || value === "secure_recovery_inspection_extra" || value === "secure_recovery_inspection_inherited"
    || value === "secure_recovery_inspection_accessor"
    || value === "secure_recovery_inspection_explicit_undefined"
    || value === "secure_recovery_inspection_malformed_method";
}

function decodeScenario(value: unknown): Scenario {
  if (!exactDataObject(value, [
    "operation", "observerMode", "observerFaultAt", "pauseAt", "crashAt", "faultAt", "faultWindow",
    "restart", "forceDifferentReceiptDigests", "terminalize", "prune", "dependencyFault",
  ])
    || !isOperation(value.operation)
    || !isObserverMode(value.observerMode)
    || !isBoundaryOrNone(value.observerFaultAt)
    || !isBoundaryOrNone(value.pauseAt)
    || !isCrashAt(value.crashAt)
    || !isFaultAt(value.faultAt)
    || !isFaultWindow(value.faultWindow)
    || typeof value.restart !== "boolean"
    || typeof value.forceDifferentReceiptDigests !== "boolean"
    || typeof value.terminalize !== "boolean"
    || typeof value.prune !== "boolean"
    || !isDependencyFault(value.dependencyFault)) throw new Error("invalid fixture scenario");
  return Object.freeze({
    operation: value.operation,
    observerMode: value.observerMode,
    observerFaultAt: value.observerFaultAt,
    pauseAt: value.pauseAt,
    crashAt: value.crashAt,
    faultAt: value.faultAt,
    faultWindow: value.faultWindow,
    restart: value.restart,
    forceDifferentReceiptDigests: value.forceDifferentReceiptDigests,
    terminalize: value.terminalize,
    prune: value.prune,
    dependencyFault: value.dependencyFault,
  });
}

function isResultCode(value: unknown): value is Expected["resultCode"] {
  return value === "OK" || value === "CRASHED" || value === "RUNTIME_OPTIONS_INVALID"
    || value === "IDEMPOTENCY_CONFLICT" || value === "APP_DATA_SECURE_CONTENT_UNAVAILABLE"
    || value === "APP_DATA_RECONCILIATION_REQUIRED";
}

function isRecoveryPhase(value: unknown): value is Expected["recoveryPhase"] {
  return value === "absent" || value === "stage" || value === "header_or_publish" || value === "published";
}

function isTrackerState(value: unknown): value is Expected["trackerState"] {
  return value === "absent" || value === "stage_call" || value === "header_call"
    || value === "publish_call" || value === "published" || value === "pruned";
}

function isInspection(value: unknown): value is Expected["inspection"] {
  return value === "not_run" || value === "not_committed"
    || value === "committed" || value === "reconciliation_required";
}

function isDigestRelation(value: unknown): value is Expected["digestRelation"] {
  return value === "not_applicable" || value === "different";
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function counterValue(value: Record<string, unknown>, key: string): number {
  const counter = value[key];
  if (!isNonNegativeSafeInteger(counter)) throw new Error("invalid fixture expected counter");
  return counter;
}

function decodeExpected(value: unknown): Expected {
  const counterKeys = [
    "stageCalls", "headerCalls", "publishCalls", "terminalizeCalls", "pruneCalls", "restartMutationCalls",
    "trackerLoadCalls", "trackerCasCalls", "secureRecoveryInspectionCalls", "atomicRecoveryInspectionCalls",
  ] as const;
  if (!exactDataObject(value, [
    "resultCode", "recoveryPhase", "trackerState", "observerBoundaries",
    ...counterKeys, "inspection", "digestRelation",
  ])
    || !isResultCode(value.resultCode)
    || !isRecoveryPhase(value.recoveryPhase)
    || !isTrackerState(value.trackerState)
    || !isInspection(value.inspection)
    || !isDigestRelation(value.digestRelation)) throw new Error("invalid fixture expected");
  const observerBoundaries = decodeBoundaries(value.observerBoundaries);
  const stageCalls = counterValue(value, "stageCalls");
  const headerCalls = counterValue(value, "headerCalls");
  const publishCalls = counterValue(value, "publishCalls");
  const terminalizeCalls = counterValue(value, "terminalizeCalls");
  const pruneCalls = counterValue(value, "pruneCalls");
  const restartMutationCalls = counterValue(value, "restartMutationCalls");
  const trackerLoadCalls = counterValue(value, "trackerLoadCalls");
  const trackerCasCalls = counterValue(value, "trackerCasCalls");
  const secureRecoveryInspectionCalls = counterValue(value, "secureRecoveryInspectionCalls");
  const atomicRecoveryInspectionCalls = counterValue(value, "atomicRecoveryInspectionCalls");
  return Object.freeze({
    resultCode: value.resultCode,
    recoveryPhase: value.recoveryPhase,
    trackerState: value.trackerState,
    observerBoundaries,
    stageCalls,
    headerCalls,
    publishCalls,
    terminalizeCalls,
    pruneCalls,
    restartMutationCalls,
    trackerLoadCalls,
    trackerCasCalls,
    secureRecoveryInspectionCalls,
    atomicRecoveryInspectionCalls,
    inspection: value.inspection,
    digestRelation: value.digestRelation,
  });
}

function decodeFixture(value: unknown): Fixture {
  if (!exactDataObject(value, ["schemaVersion", "fixtureId", "cases"])
    || value.schemaVersion !== 1
    || value.fixtureId !== "FX-ITEM-27-M2-RECOVERY-V1"
    || !denseUnknownArray(value.cases)
    || value.cases.length !== CASE_IDS.length) throw new Error("invalid recovery fixture root");
  const cases: FixtureCase[] = [];
  const seen = new Set<string>();
  for (const entry of value.cases) {
    if (!exactDataObject(entry, ["caseId", "scenario", "expected"])
      || typeof entry.caseId !== "string"
      || !CASE_IDS.includes(entry.caseId)
      || seen.has(entry.caseId)) throw new Error("invalid recovery fixture case");
    seen.add(entry.caseId);
    cases.push(Object.freeze({
      caseId: entry.caseId,
      scenario: decodeScenario(entry.scenario),
      expected: decodeExpected(entry.expected),
    }));
  }
  if (CASE_IDS.some((caseId) => !seen.has(caseId))) throw new Error("incomplete recovery fixture cases");
  return Object.freeze({ schemaVersion: 1, fixtureId: "FX-ITEM-27-M2-RECOVERY-V1", cases: Object.freeze(cases) });
}

const rawFixture: unknown = JSON.parse(readFileSync(
  "packages/sdk/test/item-27/fixtures/m2-app-data-recovery-v1.json",
  "utf8",
));
const fixture = decodeFixture(rawFixture);
const OWNER = Object.freeze({ appId: "app.recovery", ownerSubjectId: "owner:recovery" });
const RUNTIME_ID = "runtime.recovery.001";
const ZERO = "sha256:0000000000000000000000000000000000000000000000000000000000000000" as const;
const DIGEST = "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const;
const CAPABILITIES = Object.freeze([
  "clock.monotonic@1",
  "secure-content-stage@1",
  "secure-content@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
] as const satisfies readonly MemoryHostCapabilityId[]);

class SimulatedCrash extends Error {}

function registerInput(): AppDataCollectionRegisterInputV1 {
  return {
    collectionId: "vault.recovery.v1",
    recordSchemaVersion: 1,
    migrationBaseSchemaVersion: 1,
    dataClass: "secure_content",
    metadataSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"], additionalProperties: false },
    secureBodySchema: {
      presence: "present",
      schema: { type: "object", properties: { value: { type: "number" } }, required: ["value"], additionalProperties: false },
    },
    validator: {
      key: "appdata.validator.v1",
      version: "1.0.0",
      fingerprint: "sha256:08b9377c87d4a685f32be2467b259b5734fef3860cf1825b4ef0a56c3cc36adb",
    },
    migrationChain: [],
    limits: { maxMetadataBytes: 4096, maxSecureBodyBytes: 1024, maxBatchMutations: 10, maxPageSize: 50 },
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
    idempotencyKey: "idem.recovery.register",
    validatorCallback: Object.freeze({}),
  } as AppDataCollectionRegisterInputV1;
}

function safeCode(error: unknown): string | undefined {
  if ((typeof error !== "object" || error === null) && typeof error !== "function") return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    return descriptor !== undefined && "value" in descriptor && typeof descriptor.value === "string"
      ? descriptor.value
      : undefined;
  } catch {
    return undefined;
  }
}

function rawUnknown(): object {
  return new Proxy({}, { getOwnPropertyDescriptor() { throw new Error("private raw fault"); } });
}

function faultValue(window: Scenario["faultWindow"]): unknown {
  if (window === "raw_unknown") return rawUnknown();
  if (window === "timeout_unknown") return createRuntimeHostError("RUNTIME_STARTUP_TIMEOUT");
  return createRuntimeHostError(window === "after_commit_response_loss" ? "HOST_RESPONSE_INVALID" : "HOST_TRANSPORT_UNAVAILABLE");
}

function boundaryRevision(boundary: Scenario["observerFaultAt"]): number {
  if (boundary === "after_stage_before_header") return 1;
  if (boundary === "after_header_before_publish") return 2;
  if (boundary === "after_publish") return 3;
  return 0;
}

function trackerBoundary(value: unknown): Boundary | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, "state");
    if (descriptor === undefined || !("value" in descriptor)) return undefined;
    if (descriptor.value === "stage_call") return "before_stage";
    if (descriptor.value === "header_call") return "after_stage_before_header";
    if (descriptor.value === "publish_call") return "after_header_before_publish";
    if (descriptor.value === "published") return "after_publish";
  } catch {
    return undefined;
  }
  return undefined;
}

function isM2Source(value: unknown): value is M2AppDataSourceV1 {
  if (typeof value !== "object" || value === null) return false;
  try {
    return ["attachCollection", "create", "get", "replace", "delete", "query", "inspectRecovery", "terminalizeRecovery", "pruneRecovery"]
      .every((key) => {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        return descriptor !== undefined && "value" in descriptor && typeof descriptor.value === "function";
      });
  } catch {
    return false;
  }
}

async function buildEnvironment(scenario: Scenario): Promise<Environment> {
  const counters: Counters = {
    stage: 0,
    header: 0,
    publish: 0,
    trackerLoad: 0,
    trackerCas: 0,
    secureInspection: 0,
    atomicInspection: 0,
  };
  const clock = Object.freeze({
    now: () => Object.freeze({ wallTimeMs: 10_000, monotonicMs: 5_000, clockFingerprint: "recovery-clock" }),
  });
  const host = createMemoryHost(Object.freeze({
    schemaVersion: 1 as const,
    seed: DIGEST,
    ownerSubjectId: OWNER.ownerSubjectId,
    platform: "linux" as const,
    capabilities: CAPABILITIES,
    secureContentMode: "opaque_test_vault" as const,
    clock,
  }));
  await host.handshake(Object.freeze({
    clientProtocol: Object.freeze({ min: Object.freeze({ major: 1, minor: 0 }), max: Object.freeze({ major: 1, minor: 0 }) }),
    app: Object.freeze({ appId: OWNER.appId, appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    requiredCapabilities: CAPABILITIES.map((id) => Object.freeze({ id, minMajor: 1, minMinor: 0, required: true })),
    optionalCapabilities: Object.freeze([]),
  }));
  const raw = createAtomicStoreKernel({ cursorEpoch: ZERO });
  const boundaries: Boundary[] = [];
  const recordBoundary = (boundary: Boundary): void => {
    if (boundaries.at(-1) !== boundary) boundaries.push(boundary);
  };
  let trackerFaulted = false;
  let headerFaulted = false;
  const store: RecoveryInspectableAtomicStore = Object.freeze({
    async get<T extends CanonicalStoreData>(input: Parameters<typeof raw.get<T>>[0]) {
      if (input.kind === "app-data-secure-commit-recovery") counters.trackerLoad += 1;
      return raw.get(input);
    },
    list: raw.list.bind(raw),
    async commit<T extends CanonicalStoreData>(input: StoreCommit<T>) {
      if (input.kind === "app-data-secure-commit-recovery") {
        const boundary = trackerBoundary(input.value);
        if (boundary !== undefined) recordBoundary(boundary);
        counters.trackerCas += 1;
        const targetRevision = scenario.observerFaultAt === "none" ? 3 : boundaryRevision(scenario.observerFaultAt);
        if (!trackerFaulted
          && scenario.faultAt === "tracker"
          && scenario.observerMode !== "idempotency_conflict"
          && input.expectedRevision === targetRevision) {
          trackerFaulted = true;
          if (scenario.observerMode === "response_loss") {
            throw createRuntimeHostError("HOST_RESPONSE_INVALID");
          }
          throw faultValue(scenario.faultWindow);
        }
      }
      if (input.kind === "app-data-record") {
        counters.header += 1;
        if (!headerFaulted && scenario.faultAt === "header") {
          headerFaulted = true;
          if (scenario.faultWindow === "after_commit_response_loss") {
            await raw.commit(input);
            throw faultValue(scenario.faultWindow);
          }
          throw faultValue(scenario.faultWindow);
        }
      }
      return raw.commit(input);
    },
    async [ATOMIC_COMMIT_RECOVERY_INSPECTION](input: Parameters<typeof raw[typeof ATOMIC_COMMIT_RECOVERY_INSPECTION]>[0]) {
      counters.atomicInspection += 1;
      if (scenario.faultAt === "header" && scenario.faultWindow === "raw_unknown") {
        return Object.freeze({ kind: "conflict" as const });
      }
      return raw[ATOMIC_COMMIT_RECOVERY_INSPECTION](input);
    },
  });
  let stageFaulted = false;
  let publishFaulted = false;
  let stageDigest: string | undefined;
  let publishDigest: string | undefined;
  const secureContent: SecureContentHostPort = Object.freeze({
    ...host.secureContent,
    async beginStage(input: Parameters<SecureContentHostPort["beginStage"]>[0]) {
      counters.stage += 1;
      if (!stageFaulted && scenario.faultAt === "stage") {
        stageFaulted = true;
        if (scenario.faultWindow === "after_commit_response_loss") {
          const receipt = await host.secureContent.beginStage(input);
          stageDigest = receipt.digest;
          throw faultValue(scenario.faultWindow);
        }
        throw faultValue(scenario.faultWindow);
      }
      const receipt = await host.secureContent.beginStage(input);
      stageDigest = receipt.digest;
      return receipt;
    },
    async publish(input: Parameters<SecureContentHostPort["publish"]>[0]) {
      counters.publish += 1;
      const crashBeforeAck = scenario.crashAt === "after_publish_before_ack";
      if (!publishFaulted && (scenario.faultAt === "publish" || crashBeforeAck)) {
        publishFaulted = true;
        if (scenario.faultWindow === "after_commit_response_loss" || crashBeforeAck) {
          const receipt = await host.secureContent.publish(input);
          publishDigest = receipt.digest;
          if (crashBeforeAck) throw new SimulatedCrash("after publish before ack");
          throw faultValue(scenario.faultWindow);
        }
        throw faultValue(scenario.faultWindow);
      }
      const receipt = await host.secureContent.publish(input);
      publishDigest = receipt.digest;
      return receipt;
    },
  });
  const companion = getMutationRecoveryInspection(host);
  if (companion === undefined) throw new Error("missing recovery companion");
  const validProjection = Object.freeze({
    async inspectSecureStage(input: Parameters<typeof companion.inspectSecureStage>[0]) {
      counters.secureInspection += 1;
      if (scenario.faultAt === "stage" && scenario.faultWindow === "timeout_unknown") {
        return Object.freeze({ kind: "unknown" as const });
      }
      return companion.inspectSecureStage(input);
    },
    async inspectSecurePublish(input: Parameters<typeof companion.inspectSecurePublish>[0]) {
      counters.secureInspection += 1;
      if (scenario.terminalize && !scenario.prune
        && scenario.faultAt === "publish"
        && scenario.faultWindow === "after_commit_response_loss") {
        const inspected = await companion.inspectSecurePublish(input);
        if (inspected.kind === "committed") {
          return Object.freeze({
            kind: "committed" as const,
            receipt: Object.freeze({
              ref: Object.freeze({
                kind: "secure-content" as const,
                id: inspected.receipt.ref.id,
                revision: inspected.receipt.ref.revision + 1,
              }),
              digest: inspected.receipt.digest,
            }),
          });
        }
        return inspected;
      }
      return companion.inspectSecurePublish(input);
    },
  });
  let projection: unknown = validProjection;
  if (scenario.dependencyFault === "secure_recovery_inspection_extra") projection = Object.freeze({ ...validProjection, extra: true });
  if (scenario.dependencyFault === "secure_recovery_inspection_inherited") projection = Object.freeze(Object.create(validProjection) as object);
  if (scenario.dependencyFault === "secure_recovery_inspection_explicit_undefined") {
    projection = Object.freeze({ inspectSecureStage: undefined, inspectSecurePublish: validProjection.inspectSecurePublish });
  }
  if (scenario.dependencyFault === "secure_recovery_inspection_malformed_method") {
    projection = Object.freeze({ inspectSecureStage: 1, inspectSecurePublish: validProjection.inspectSecurePublish });
  }
  if (scenario.dependencyFault === "secure_recovery_inspection_accessor") {
    const accessor: Record<string, unknown> = {};
    Object.defineProperty(accessor, "inspectSecureStage", { enumerable: true, get() { throw new Error("must not run"); } });
    Object.defineProperty(accessor, "inspectSecurePublish", { enumerable: true, value: validProjection.inspectSecurePublish });
    projection = Object.freeze(accessor);
  }
  const attachments = createExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>({ runtimeInstanceId: RUNTIME_ID });
  const sourceDeps: Record<string, unknown> = {
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock,
    attachments,
    secureContent,
    secureRecoveryInspection: projection,
    secureAvailability: scenario.faultWindow === "known_not_dispatched"
      ? Object.freeze({ schemaVersion: 1, state: "known_not_dispatched", code: "HOST_CAPABILITY_MISSING" })
      : Object.freeze({ schemaVersion: 1, state: "ready" }),
  };
  if (scenario.dependencyFault === "secure_recovery_inspection_missing") delete sourceDeps.secureRecoveryInspection;
  let source: M2AppDataSourceV1 | undefined;
  let factoryCode: string | undefined;
  try {
    const candidate: unknown = Reflect.apply(createM2AppDataSourceV1, undefined, [sourceDeps]);
    if (!isM2Source(candidate)) throw new Error("invalid source factory result");
    source = candidate;
  } catch (error) {
    factoryCode = safeCode(error);
  }
  const tracker = createAtomicM2AppDataRecoveryTrackerV1({ owner: OWNER, store });
  const collections = createAppDataCollectionRegistryService({ owner: OWNER, runtimeInstanceId: RUNTIME_ID, store, clock, attachments });
  if (source !== undefined) {
    const registered = await collections.register(registerInput());
    if (registered.status !== "ok") throw new Error("collection setup failed");
  }
  const base = { owner: OWNER, runtimeInstanceId: RUNTIME_ID, store, clock, collections, secureContent };
  return {
    ...(source === undefined ? {} : { source }),
    tracker,
    service(observer) {
      return createAppDataSecureRecordCommitService(observer === undefined ? base : { ...base, recoveryObserver: observer });
    },
    counters,
    boundaries,
    recordBoundary,
    digestRelation() {
      return scenario.forceDifferentReceiptDigests
        && stageDigest !== undefined
        && publishDigest !== undefined
        && stageDigest !== publishDigest
        ? "different"
        : "not_applicable";
    },
    ...(factoryCode === undefined ? {} : { factoryCode }),
  };
}

function crashBoundary(crash: Scenario["crashAt"]): Boundary | undefined {
  if (crash === "after_before_stage_ack") return "before_stage";
  if (crash === "after_stage_checkpoint") return "after_stage_before_header";
  if (crash === "after_header_checkpoint") return "after_header_before_publish";
  if (crash === "after_publish_ack_before_response") return "after_publish";
  return undefined;
}

async function runCase(row: FixtureCase) {
  const env = await buildEnvironment(row.scenario);
  if (row.scenario.dependencyFault !== "none") {
    return {
      resultCode: env.factoryCode,
      recoveryPhase: "absent",
      trackerState: "absent",
      observerBoundaries: [] as Boundary[],
      stageCalls: env.counters.stage,
      headerCalls: env.counters.header,
      publishCalls: env.counters.publish,
      trackerLoadCalls: env.counters.trackerLoad,
      trackerCasCalls: env.counters.trackerCas,
      secureRecoveryInspectionCalls: env.counters.secureInspection,
      atomicRecoveryInspectionCalls: env.counters.atomicInspection,
      restartMutationCalls: 0,
      inspection: "not_run" as const,
      digestRelation: env.digestRelation(),
      terminalizeCalls: 0,
      terminalizeResultCode: "not_run" as const,
      pruneCalls: 0,
    };
  }
  if (env.source === undefined) throw new Error("source setup failed");
  const source = env.source;
  const key = Object.freeze({
    schemaVersion: 1 as const,
    operation: "secure_create" as const,
    idempotencyKey: "idem.recovery.case",
  });
  const observer: AppDataSecureCommitLifecycleObserverV1 = Object.freeze({
    async observe(event: AppDataSecureCommitLifecycleEventV1) {
      env.recordBoundary(event.boundary);
      if (row.scenario.pauseAt === event.boundary) await Promise.resolve();
      await env.tracker.observe(event);
      if (crashBoundary(row.scenario.crashAt) === event.boundary) throw new SimulatedCrash(event.boundary);
    },
  });
  if (row.scenario.observerMode === "idempotency_conflict") {
    const seedObserver: AppDataSecureCommitLifecycleObserverV1 = Object.freeze({
      async observe(event: AppDataSecureCommitLifecycleEventV1) {
        await env.tracker.observe(event);
        throw new SimulatedCrash("seed only the durable before-stage binding");
      },
    });
    try {
      await env.service(seedObserver).create({
        collectionRef: { kind: "app-data-collection", id: "vault.recovery.v1", revision: 1 },
        recordId: "record.recovery.conflicting-binding",
        metadata: { name: "seed" },
        secureBody: { plaintext: new TextEncoder().encode("{\"value\":2}") },
        idempotencyKey: key.idempotencyKey,
      });
    } catch (error) {
      if (!(error instanceof SimulatedCrash)) throw error;
    }
    env.counters.trackerLoad = 0;
    env.counters.trackerCas = 0;
    env.boundaries.length = 0;
  }
  let resultCode = "OK";
  const direct = row.scenario.operation === "purge"
    || row.scenario.observerMode === "absent"
    || row.scenario.observerMode === "idempotency_conflict"
    || row.scenario.pauseAt !== "none"
    || row.scenario.crashAt !== "none";
  try {
    if (row.scenario.operation === "purge") {
      const created = await env.service().create({
        collectionRef: { kind: "app-data-collection", id: "vault.recovery.v1", revision: 1 },
        recordId: "record.recovery.case",
        metadata: { name: "initial" },
        secureBody: { plaintext: new TextEncoder().encode("{\"value\":1}") },
        idempotencyKey: "idem.recovery.initial",
      });
      if (created.status !== "ok") throw new Error("purge setup failed");
      env.counters.stage = 0;
      env.counters.header = 0;
      env.counters.publish = 0;
      const purged = await env.service(observer).purge({
        recordRef: created.value.envelope.ref,
        expectedRevision: created.value.envelope.ref.revision,
        metadata: { name: "purged" },
        idempotencyKey: "idem.recovery.purge",
      });
      resultCode = purged.status === "ok" ? "OK" : purged.error.code;
    } else if (direct) {
      const service = env.service(row.scenario.observerMode === "absent" ? undefined : observer);
      const result = await service.create({
        collectionRef: { kind: "app-data-collection", id: "vault.recovery.v1", revision: 1 },
        recordId: "record.recovery.case",
        metadata: { name: "case" },
        secureBody: { plaintext: new TextEncoder().encode("{\"value\":1}") },
        idempotencyKey: key.idempotencyKey,
      });
      resultCode = result.status === "ok" ? "OK" : result.error.code;
    } else {
      const result = await source.create({
        schemaVersion: 1,
        mode: "secure",
        command: {
          collectionRef: { kind: "app-data-collection", id: "vault.recovery.v1", revision: 1 },
          recordId: "record.recovery.case",
          metadata: { name: "case" },
          secureBody: { plaintext: new TextEncoder().encode("{\"value\":1}") },
          idempotencyKey: key.idempotencyKey,
        },
      });
      resultCode = result.status === "ok" ? "OK" : result.error.code;
    }
  } catch (error) {
    resultCode = error instanceof SimulatedCrash
      ? "CRASHED"
      : safeCode(error) === "IDEMPOTENCY_CONFLICT"
        ? "IDEMPOTENCY_CONFLICT"
        : "APP_DATA_RECONCILIATION_REQUIRED";
  }
  const trackerLoadsBeforeProbe = env.counters.trackerLoad;
  const loaded = await env.tracker.load(key);
  env.counters.trackerLoad = trackerLoadsBeforeProbe;
  let trackerState = "absent";
  let recoveryPhase = "absent";
  let trackerRef: Readonly<{ kind: "app-data-secure-commit-recovery"; id: string; revision: number }> | undefined;
  if (loaded.status === "ok" && loaded.value.presence === "present") {
    trackerState = loaded.value.snapshot.record.state;
    recoveryPhase = trackerState === "published" ? "published" : loaded.value.snapshot.record.recovery.phase;
    trackerRef = loaded.value.snapshot.ref;
  }
  let inspection: Expected["inspection"] = "not_run";
  let restartMutationCalls = 0;
  let terminalizeCalls = 0;
  let terminalizeResultCode: "not_run" | "OK" | "APP_DATA_RECONCILIATION_REQUIRED" = "not_run";
  let pruneCalls = 0;
  if (row.scenario.restart) {
    const mutationsBefore = env.counters.stage + env.counters.header + env.counters.publish;
    const inspected = await source.inspectRecovery({ schemaVersion: 1, source: "tracker", key });
    if (inspected.status === "ok") inspection = inspected.value.state;
    const mutationsAfter = env.counters.stage + env.counters.header + env.counters.publish;
    restartMutationCalls = mutationsAfter - mutationsBefore;
  }
  if (row.scenario.terminalize) {
    terminalizeCalls += 1;
    const terminal = await source.terminalizeRecovery({ schemaVersion: 1, key });
    terminalizeResultCode = terminal.status === "ok" ? "OK" : "APP_DATA_RECONCILIATION_REQUIRED";
    if (terminal.status === "ok") {
      trackerState = "published";
      recoveryPhase = "published";
      trackerRef = terminal.value.ref;
    }
  }
  if (row.scenario.prune && trackerRef !== undefined) {
    const pruned = await source.pruneRecovery({
      schemaVersion: 1,
      key,
      expectedRef: trackerRef,
      idempotencyKey: "idem.recovery.prune",
    });
    if (pruned.status === "ok") {
      pruneCalls = 1;
      trackerState = "pruned";
    }
  }
  return {
    resultCode,
    recoveryPhase,
    trackerState,
    observerBoundaries: env.boundaries,
    stageCalls: env.counters.stage,
    headerCalls: env.counters.header,
    publishCalls: env.counters.publish,
    trackerLoadCalls: env.counters.trackerLoad,
    trackerCasCalls: env.counters.trackerCas,
    secureRecoveryInspectionCalls: env.counters.secureInspection,
    atomicRecoveryInspectionCalls: env.counters.atomicInspection,
    restartMutationCalls,
    inspection,
    digestRelation: env.digestRelation(),
    terminalizeCalls,
    terminalizeResultCode,
    pruneCalls,
  };
}

function terminalizeResultOracle(
  scenario: Scenario,
): "not_run" | "OK" | "APP_DATA_RECONCILIATION_REQUIRED" {
  if (!scenario.terminalize) return "not_run";
  return scenario.prune
    && scenario.faultAt === "tracker"
    && scenario.faultWindow === "before_commit_transport"
    ? "OK"
    : "APP_DATA_RECONCILIATION_REQUIRED";
}

describe("WO-ITEM-27-013 recovery owner inputs", () => {
  it("keeps the literal recovery matrix closed", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture).toMatchObject({ schemaVersion: 1, fixtureId: "FX-ITEM-27-M2-RECOVERY-V1" });
    expect(fixture.cases).toHaveLength(39);
    expect(new Set(fixture.cases.map((entry) => entry.caseId)).size).toBe(39);
    expect(() => decodeFixture(Object.freeze({ ...fixture, extra: true }))).toThrow("invalid recovery fixture root");
    const sparseCases = new Array<unknown>(39);
    expect(() => decodeFixture(Object.freeze({ schemaVersion: 1, fixtureId: fixture.fixtureId, cases: sparseCases })))
      .toThrow("invalid recovery fixture root");
  });

  it.each(fixture.cases)("drives $caseId from scenario faults through real owners", async (row) => {
    const actual = await runCase(row);
    expect(actual).toMatchObject({
      resultCode: row.expected.resultCode,
      stageCalls: row.expected.stageCalls,
      headerCalls: row.expected.headerCalls,
      publishCalls: row.expected.publishCalls,
      trackerLoadCalls: row.expected.trackerLoadCalls,
      trackerCasCalls: row.expected.trackerCasCalls,
      secureRecoveryInspectionCalls: row.expected.secureRecoveryInspectionCalls,
      atomicRecoveryInspectionCalls: row.expected.atomicRecoveryInspectionCalls,
      restartMutationCalls: row.expected.restartMutationCalls,
      inspection: row.expected.inspection,
      digestRelation: row.expected.digestRelation,
      terminalizeCalls: row.expected.terminalizeCalls,
      pruneCalls: row.expected.pruneCalls,
    });
    expect(actual.terminalizeResultCode).toBe(terminalizeResultOracle(row.scenario));
    expect(actual.observerBoundaries).toEqual(row.expected.observerBoundaries);
    expect(actual.recoveryPhase).toBe(row.expected.recoveryPhase);
    expect(actual.trackerState).toBe(row.expected.trackerState);
  });

  it("consumes the ITEM-02 stage and publish fingerprint owners without equating tags", () => {
    const stage = computeSecureContentStageRecoveryInputFingerprintV1(Object.freeze({
      schemaVersion: 1,
      owner: OWNER,
      aadDigest: DIGEST,
      contentDigest: DIGEST,
      idempotencyKey: "idem.recovery.01",
    }));
    const publish = computeSecureContentPublishRecoveryInputFingerprintV1(Object.freeze({
      schemaVersion: 1,
      owner: OWNER,
      ref: Object.freeze({ kind: "secure-content", id: "secure.recovery.01", revision: 1 }),
      expectedRevision: 1,
      idempotencyKey: "idem.recovery.01",
    }));
    expect(stage).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(publish).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(stage).not.toBe(publish);
  });
});
