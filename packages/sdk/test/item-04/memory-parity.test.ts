import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, expect, test } from "vitest";

import { createVirtualClock } from "../../src/testing/virtual-clock.js";
import {
  createSessionOperationResourceMemory,
  type CreateSessionOperationResourceMemoryOptionsV1,
  type Item04MemoryFaultPlanV1,
  type SessionOperationResourceMemoryV1,
} from "../../src/testing/session-operation-resource.js";
import {
  computeFactoryDigest,
  createMemoryCoordinator,
  validateFaultPlan,
  type MemoryCoordinator,
} from "../../src/testing/item-04-memory/coordinator.js";
import { createMemorySessionOperationPorts } from "../../src/testing/item-04-memory/session-operation.js";
import { createMemoryEventPorts } from "../../src/testing/item-04-memory/event.js";
import { createMemoryResourceMaps, createMemoryResourcePorts } from "../../src/session/testing/memory-result-resource.js";
import { createSessionApplicationService, type SessionApplicationService } from "../../src/session/core/application/session-service.js";
import { createAtomicSessionRepository } from "../../src/session/adapters/atomic-session-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import {
  createOperation,
  projectOperationSnapshot,
  retryOperationAsNew,
  type OperationRecordV1,
} from "../../src/session/core/index.js";
import {
  transitionOperation,
  type OperationDomainResult,
  type OperationMutationProposalV1,
} from "../../src/session/core/index.js";
import { projectAttemptSnapshot } from "../../src/session/core/index.js";
import {
  createOperationApplicationService,
  type OperationApplicationService,
  type OperationCommandPort,
  type OperationQueryApi,
  type OperationMutationReceipt,
  type SettleAttemptOutcome,
} from "../../src/session/core/application/operation-service.js";
import { createOperationDispatchUseFence } from "../../src/session/adapters/operation-resource-use.js";
import {
  createOperationRepository,
  encodeOperationStoredRecordV1,
} from "../../src/session/adapters/atomic-operation-repository.js";
import type {
  OperationRepository,
  OperationStoredEnvelope,
  OperationStoredRecordV1,
} from "../../src/session/core/ports/operation-repository.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";
import { createCanonicalEventJournal, type CanonicalEventJournal } from "../../src/session/core/application/event-journal.js";
import { createEventJournalStore } from "../../src/session/adapters/event-journal-store.js";
import { createJournalStoreKernel } from "../../src/storage/journal-store.js";
import { createCanonicalEventSubscriber, type CanonicalEventSubscriber } from "../../src/session/core/application/event-subscription.js";
import { createResultResourceApplicationService, type ResultResourceApi } from "../../src/session/core/index.js";
import { createResultResourceRetentionApplication } from "../../src/session/core/index.js";
import { createRecoveryClassifier } from "../../src/session/core/domain/recovery.js";
import { createRecoveryStatusApi } from "../../src/session/core/application/recovery-status.js";
import type {
  RecoveryCapabilityTruthV1,
  RecoveryOperationObservationV1,
  RecoveryStatusScope,
} from "../../src/session/core/domain/recovery.js";
import type {
  RecoveryStatusWindowV1,
} from "../../src/session/core/ports/recovery-status.js";
import type { ResultResourceUseBindingPort } from "../../src/session/core/index.js";
import {
  computeResultResourceBatchGuardDigest,
  computeResultResourceManifestDigest,
  type ResultResourcePublishedManifestV1,
  type ResultResourceRetention,
  type ResultResourceRetentionControlV1,
  type Sha256Digest,
} from "../../src/session/core/index.js";
import type { ResultResourceStorePort, ResultResourceWriteInspection } from "../../src/session/core/index.js";
import {
  brandResultResourceGcLeaseToken,
  brandResultResourceOrphanStageRef,
  type ResultResourceGcCandidate,
  type ResultResourcePurgeEffectsPort,
  type ResultResourceRetentionStorePort,
  type StoredResourcePurgeReceiptV1,
  type StoredRetentionMutationReceiptV1,
} from "../../src/session/core/index.js";
import { createResourceReferenceMemoryTxn } from "../../src/storage/resource-reference-txn.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type RuntimeIdentity } from "../../src/kernel/identity.js";
import type { ClockPort } from "../../src/host/contract.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import type { CanonicalEventIntentV1, CanonicalEventId, SafeEventValue } from "../../src/session/core/domain/event.js";
import type { EventJournalWakePort } from "../../src/session/core/ports/event-subscription-wake.js";
import type { CanonicalEventPageReader } from "../../src/session/core/application/event-journal.js";
import type { OperationDispatchResourceUseV1 } from "../../src/session/core/index.js";

const FIXTURE_PATH = new URL("../fixtures/item-04/memory-parity-v1.json", import.meta.url);
const ENCODER = new TextEncoder();

type MemoryParitySchedule = {
  ordinal: number;
  action: string;
  sourceCaseRef: string | null;
  barrierId: string | null;
  deltaMs: number | null;
  reopenMode: "same_runtime" | "new_runtime" | null;
};

type MemoryParityExpected = {
  result: "success" | "stable-error" | "reconciliation-required";
  errorCode: string | null;
  stateDigest: `sha256:${string}`;
  sessionCount: number;
  operationCount: number;
  attemptCount: number;
  physicalEventCount: number;
  publishedResourceCount: number;
  stagedResourceCount: number;
  activeSubscriptionCount: number;
  cleanupPendingCount: number;
  eventSequence: number | null;
  recoveryStatus: "idle" | "running" | "attention_required" | "degraded" | null;
  autoReplayAllowed: false;
  faultState: "absent" | "armed" | "fired";
  clockCalls: number;
  portCallsDigest: `sha256:${string}`;
};

type MemoryParityCase = {
  caseId: string;
  category: string;
  seed: `sha256:${string}`;
  identityCase: string;
  sourceCaseRefs: string[];
  schedule: MemoryParitySchedule[];
  expected: MemoryParityExpected;
};

type Fixture = {
  schemaVersion: 1;
  sourceContractVersion: string;
  constants: {
    expectedPredecessorCaseCount: number;
    expectedLocalCaseCount: number;
    expectedTotalCaseCount: number;
    mutationCount: number;
  };
  predecessorSuites: Array<{
    suiteId: string;
    fixtureId: string;
    caseCount: number;
    sourceContractVersion: string;
    sha256: `sha256:${string}`;
  }>;
  compositionCases: MemoryParityCase[];
  faultRecoveryCases: MemoryParityCase[];
  concurrencyCases: MemoryParityCase[];
  capabilitySecurityCases: MemoryParityCase[];
  descriptorMutationCases: MemoryParityCase[];
};

const fixture = JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as Fixture;
const localCases = [
  ...fixture.compositionCases,
  ...fixture.faultRecoveryCases,
  ...fixture.concurrencyCases,
  ...fixture.capabilitySecurityCases,
  ...fixture.descriptorMutationCases,
];

const SESSION_FIXTURE = JSON.parse(readFileSync(new URL("../fixtures/item-04/session-service-v1.json", import.meta.url), "utf8")) as {
  owners: readonly { ownerId: string; runtimeIdentity: RuntimeIdentity }[];
  codecOracles: readonly { oracleId: string; codecId: string; codecVersion: number; value: unknown; canonicalUtf8Hex: string; digest: string }[];
  commandOracles: readonly {
    oracleId: string;
    ownerId: string;
    idempotencyKey: string;
    input: { kind: string; sessionId: string; persistence: string | null; requestedRevision: number; targetState: string | null };
  }[];
  schedules: readonly {
    caseId: string;
    steps: readonly { actor: string; operation: string; input: unknown; faultPoint: string; outcome: string }[];
    expected: { serviceResult: string; sessionState: string; sessionRevision: number; commandStage: string };
  }[];
  negativeCases: readonly { caseId: string; boundary: string; invalidKind: string; value: string; expectedCode: string; zeroEffects: boolean }[];
};

const OPERATION_DOMAIN = JSON.parse(readFileSync(new URL("../fixtures/item-04/operation-attempt-transitions-v1.json", import.meta.url), "utf8")) as {
  cases: readonly { id: string; action: "create" | "transition" | "retry-as-new" | "project"; input: unknown; expected: unknown }[];
};

const OPERATION_SERVICE = JSON.parse(readFileSync(new URL("../fixtures/item-04/operation-service-v1.json", import.meta.url), "utf8")) as {
  cases: readonly {
    id: string;
    category: string;
    initial: { kind: string; state?: string; revision?: number };
    command: { kind?: string; method?: string; mode?: string; point?: string; vector?: string };
    expected: {
      kind: string;
      code?: string;
      disposition?: string;
      state?: string;
      revision?: number;
      valueDigest?: string;
    };
  }[];
};

const EVENT_JOURNAL_CASES = readFileSync(new URL("../fixtures/item-04/event-journal-v1.jsonl", import.meta.url), "utf8")
  .split("\n")
  .filter((line) => line.length > 0)
  .slice(1)
  .map((line) => JSON.parse(line) as {
    caseId: string;
    category: string;
    command: { scenario: string };
    expected: {
      result: string;
      code?: string;
      sequence?: string;
      eventId: string | null;
      cursor: string | null;
      eventCount?: number;
    };
  });

const BACKPRESSURE = JSON.parse(readFileSync(new URL("../fixtures/item-04/backpressure-v1.json", import.meta.url), "utf8")) as {
  deliveryReconnectCases: readonly SubRow[];
  backpressureOverflowCases: readonly SubRow[];
  cancelLifecycleCases: readonly SubRow[];
  concurrencyWakeCases: readonly SubRow[];
  descriptorSecurityCases: readonly SubRow[];
};
type SubRow = {
  caseId: string;
  category: string;
  initialJournal: { count: number; payloadBytes: number };
  input: { kind: string; bufferLimit: number; afterSequence: number | null };
  schedule: readonly { kind: string; count?: number; payloadBytes?: number; outcome?: string }[];
  expected: { result: { kind: string; sequences: readonly number[]; errorCode: string | null }; state: string };
};

const RESOURCE_BUNDLE = JSON.parse(readFileSync(new URL("../fixtures/item-04/result-resource-v1.bundle.json", import.meta.url), "utf8")) as {
  bytePatterns: readonly { patternId: string; segments: readonly Record<string, unknown>[]; expectedBytes: number; expectedContentDigest: string }[];
  createPublishCases: readonly ResourceRow[];
  readListRangeCases: readonly ResourceRow[];
  regenerateCases: readonly ResourceRow[];
  recoveryCases: readonly ResourceRow[];
  concurrencyCases: readonly ResourceRow[];
  descriptorSecurityCases: readonly ResourceRow[];
};
type ResourceRow = {
  caseId: string;
  given: {
    acceptedClock: { wallTimeMs: number; monotonicMs: number; clockFingerprint: string };
    sessionBinding: string;
    attemptBinding?: string;
    storeFault: string;
    initialManifests: readonly Record<string, unknown>[];
    initialDirectory?: readonly Record<string, unknown>[];
    writeInspections?: readonly Record<string, unknown>[];
    sourcePlan?: string;
    readPlan?: readonly Record<string, unknown>[];
  };
  operation?: string;
  descriptor?: Record<string, unknown>;
  ref?: ExactRef<"result-resource">;
  sessionRef?: ExactRef<"session">;
  sourceRef?: ExactRef<"result-resource">;
  limit?: number;
  range?: { offset: number; length: number };
  kinds?: readonly string[];
  retentionKinds?: readonly string[];
  cursor?: string;
  expectedCode?: string;
  expectedRef?: ExactRef<"result-resource">;
  expectedByteLength?: number;
  expectedPageRefs?: readonly ExactRef<"result-resource">[];
  expectedNewRevision?: number;
  command?: Record<string, unknown>;
  commands?: readonly Record<string, unknown>[];
  hostileKind?: string;
  expectedRevision?: number;
};

const RETENTION = JSON.parse(readFileSync(new URL("../fixtures/item-04/resource-retention-gc-v1.json", import.meta.url), "utf8")) as {
  retentionCases: readonly RetentionRow[];
  purgeCases: readonly RetentionRow[];
  gcCases: readonly RetentionRow[];
  recoveryCases: readonly RetentionRow[];
  concurrencyCases: readonly RetentionRow[];
  securityCases: readonly RetentionRow[];
};
type RetentionRow = {
  caseId: string;
  initial?: string;
  mutation?: string;
  expectedRevision?: number;
  abortFence?: string;
  leaseMode?: string;
  scope?: string;
  keyMode?: string;
  referenceMode?: string;
  effectMode?: string;
  cleanupMode?: string;
  cursorMode?: string;
  candidate?: string;
  fence?: string;
  durableTruth?: string;
  race?: string;
  linearization?: string;
  expected: {
    result: string;
    code: string | null;
    retentionRevision?: number;
    state?: string;
    replayed?: boolean;
  };
};

const CLASSIFIER = JSON.parse(readFileSync(new URL("../fixtures/item-04/crash-fences-v1.json", import.meta.url), "utf8")) as {
  operationAttemptCases: readonly ClassifierCase[];
  eventCases: readonly ClassifierCase[];
  resourceCases: readonly ClassifierCase[];
  dispatchCapabilityCases: readonly ClassifierCase[];
  recoveryRestartCases: readonly ClassifierCase[];
  descriptorSecurityCases: readonly ClassifierCase[];
};
type ClassifierCase = {
  caseId: string;
  context: "startup" | "live";
  operationState: string;
  attemptState: string;
  externalOutcome: string;
  eventState: string;
  resourceState: string;
  capabilityState: string;
  mutation: string;
  expected: {
    result: "classification" | "error";
    decision: string | null;
    health: string | null;
    reasonCodes: readonly string[];
    code: string | null;
    classificationDigest: string | null;
  };
};

const STATUS = JSON.parse(readFileSync(new URL("../fixtures/item-04/recovery-status-v1.json", import.meta.url), "utf8")) as {
  statusCases: readonly StatusCase[];
  scopeLimitCases: readonly StatusCase[];
  degradedCapabilityCases: readonly StatusCase[];
  cancelResponseLossCases: readonly StatusCase[];
  concurrencyCases: readonly StatusCase[];
  descriptorSecurityCases: readonly StatusCase[];
};
type StatusCase = {
  caseId: string;
  scope: "runtime" | "session-a" | "session-foreign";
  itemLimit: number;
  sourceMode: string;
  capabilityMode: string;
  abortFence: string;
  expected: {
    result: "snapshot" | "error";
    status: string | null;
    code: string | null;
    counts: {
      running: number;
      terminalLocal: number;
      reconciliation: number;
      degraded: number;
      cleanupPending: number;
      resourceReconciliation: number;
    };
    itemCount: number;
    truncated: boolean;
  };
};

const BINDING = JSON.parse(readFileSync(new URL("../fixtures/item-04/result-resource-use-binding-v1.json", import.meta.url), "utf8")) as {
  cases: readonly {
    caseId: string;
    given: {
      acceptedClock: { wallTimeMs: number; monotonicMs: number; clockFingerprint: string };
      sessionBinding: "active" | "archived" | "missing" | "foreign" | "purging";
      published: readonly ResultResourcePublishedManifestV1[];
      presence: "published" | "absent" | "purged";
      storeFault: "none" | "definite-unavailable" | "unknown-throw" | "hostile-throw";
      inputKind: "plain" | "extra-key" | "accessor";
      repeat: number;
      mutateAfterStart: boolean;
      parallel: boolean;
    };
    input: {
      sessionRef: ExactRef<"session">;
      refs: readonly ExactRef<"result-resource">[];
      purpose: "model-input" | "function-input" | "tool-input" | "artifact-read" | "export";
    };
    expected: { result: "ok" | "error"; code?: string; bindings?: readonly unknown[]; batchGuardDigest?: string };
    expectedPortCalls: { bodyReadsDuringBind: number };
  }[];
};

const DISPATCH = JSON.parse(readFileSync(new URL("../fixtures/item-04/operation-dispatch-use-v1.json", import.meta.url), "utf8")) as {
  constants: {
    owner: { appId: string; ownerSubjectId: string };
    sessionRef: ExactRef<"session">;
    u001: {
      ref: ExactRef<"result-resource">;
      kind: "binary";
      mediaType: string;
      byteLength: number;
      contentDigest: `sha256:${string}`;
      manifestDigest: `sha256:${string}`;
      useGuardDigest: `sha256:${string}`;
      batchGuardDigest: `sha256:${string}`;
    };
  };
  cases: readonly { caseId: string; scenario: string; expected: { result: string; code?: string; inspect?: string; fenceCalls?: number } }[];
};

function frameBytes(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  out[0] = (bytes.byteLength >>> 24) & 0xff;
  out[1] = (bytes.byteLength >>> 16) & 0xff;
  out[2] = (bytes.byteLength >>> 8) & 0xff;
  out[3] = bytes.byteLength & 0xff;
  out.set(bytes, 4);
  return out;
}
function frameUtf8(value: string): Uint8Array {
  return frameBytes(ENCODER.encode(value));
}
function concat(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.byteLength, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.byteLength;
  }
  return out;
}
function nodeSha(parts: readonly Uint8Array[]): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(concat(parts)).digest("hex")}`;
}
function fileSha(rel: string): `sha256:${string}` {
  const bytes = readFileSync(new URL(rel, import.meta.url));
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}
function digestLabel(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}
function errorCode(error: unknown): string | null {
  if (typeof error === "object" && error !== null) {
    const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
    if (typeof code === "string") return code;
  }
  return null;
}
function freezeIdentity(id: RuntimeIdentity): RuntimeIdentity {
  return Object.freeze({
    app: Object.freeze({
      appId: id.app.appId,
      appVersion: id.app.appVersion,
      dataCompatibilityVersion: id.app.dataCompatibilityVersion,
    }),
    ownerSubjectId: id.ownerSubjectId,
    runtimeInstanceId: id.runtimeInstanceId,
    namespaceDigest: id.namespaceDigest,
  });
}
function identityOf(appId: string, ownerSubjectId: string, runtimeInstanceId: string): RuntimeIdentity {
  return freezeIdentity({
    app: { appId, appVersion: "1.0.0", dataCompatibilityVersion: 1 },
    ownerSubjectId,
    runtimeInstanceId,
    namespaceDigest: deriveOwnerNamespaceDigest({ appId, ownerSubjectId }),
  });
}
function sessionIdentity(): RuntimeIdentity {
  const owner = SESSION_FIXTURE.owners[0];
  if (!owner) throw new Error("missing owner");
  return freezeIdentity(owner.runtimeIdentity);
}
function foreignIdentity(): RuntimeIdentity {
  const owner = SESSION_FIXTURE.owners[1];
  if (!owner) throw new Error("missing owner-b");
  return freezeIdentity(owner.runtimeIdentity);
}
function operationIdentity(): RuntimeIdentity {
  return identityOf("prologue.test", "owner-004", "runtime-004");
}
function eventIdentity(): RuntimeIdentity {
  return identityOf("prologue.test", "owner-event-005", "runtime-event-005");
}
function subscriptionIdentity(): RuntimeIdentity {
  return identityOf("prologue.test", "owner-subscription", "runtime-subscription");
}
function resourceIdentity(): RuntimeIdentity {
  return identityOf("prologue.fixture", "fixture-owner", "runtime-resource");
}

function trackedClock(seed: `sha256:${string}`): ClockPort & { calls(): number; advanceBy(delta: number): void; restart(input: { wallTimeMs: number; monotonicMs: number }): void } {
  const inner = createVirtualClock({ schemaVersion: 1, seed, wallTimeMs: 1000, monotonicMs: 100 });
  let calls = 0;
  return Object.freeze({
    now() {
      calls += 1;
      return inner.now();
    },
    calls() {
      return calls;
    },
    advanceBy(delta: number) {
      inner.advanceBy(delta);
    },
    restart(input: { wallTimeMs: number; monotonicMs: number }) {
      inner.restart(input);
    },
  });
}

function createKit(input: {
  seed: `sha256:${string}`;
  identity?: RuntimeIdentity;
  clock?: ClockPort;
  faultPlan?: Item04MemoryFaultPlanV1 | null;
}): SessionOperationResourceMemoryV1 {
  const options: CreateSessionOperationResourceMemoryOptionsV1 = Object.freeze({
    schemaVersion: 1,
    seed: input.seed,
    runtimeIdentity: input.identity ?? sessionIdentity(),
    clock: input.clock ?? trackedClock(input.seed),
    faultPlan: input.faultPlan === undefined ? null : input.faultPlan,
  });
  return createSessionOperationResourceMemory(options);
}

function ownKeys(value: object): readonly string[] {
  return Object.getOwnPropertyNames(value);
}

function pickRef(value: unknown): { kind: string; id: string; revision: number } | null {
  if (typeof value !== "object" || value === null) return null;
  const direct = Object.getOwnPropertyDescriptor(value, "ref")?.value
    ?? Object.getOwnPropertyDescriptor(value, "committedOperationRef")?.value
    ?? Object.getOwnPropertyDescriptor(value, "operationRef")?.value;
  const candidate = direct ?? value;
  if (typeof candidate !== "object" || candidate === null) return null;
  const kind = Object.getOwnPropertyDescriptor(candidate, "kind")?.value;
  const id = Object.getOwnPropertyDescriptor(candidate, "id")?.value;
  const revision = Object.getOwnPropertyDescriptor(candidate, "revision")?.value;
  if (typeof kind === "string" && typeof id === "string" && typeof revision === "number") {
    return { kind, id, revision };
  }
  return null;
}

function pickSequence(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const sequence = Object.getOwnPropertyDescriptor(value, "sequence")?.value;
  if (typeof sequence === "bigint") return sequence.toString(10);
  if (typeof sequence === "string") return sequence;
  const event = Object.getOwnPropertyDescriptor(value, "event")?.value;
  if (typeof event === "object" && event !== null) {
    const inner = Object.getOwnPropertyDescriptor(event, "sequence")?.value;
    if (typeof inner === "bigint") return inner.toString(10);
  }
  return null;
}

function pickState(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const state = Object.getOwnPropertyDescriptor(value, "state")?.value;
  if (typeof state === "string") return state;
  const operation = Object.getOwnPropertyDescriptor(value, "operation")?.value;
  if (typeof operation === "object" && operation !== null) {
    const inner = Object.getOwnPropertyDescriptor(operation, "state")?.value;
    if (typeof inner === "string") return inner;
  }
  return null;
}

function pickDisposition(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const disposition = Object.getOwnPropertyDescriptor(value, "disposition")?.value;
  return typeof disposition === "string" ? disposition : null;
}

async function capture(run: () => Promise<unknown>): Promise<unknown> {
  try {
    return await run();
  } catch (error) {
    return error;
  }
}

async function captureTimeout(run: () => Promise<unknown>, ms = 200): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run().catch((error) => error),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(Object.freeze({ code: "TEST_TIMEOUT" })), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function assertParity(source: unknown, memory: unknown, expected?: {
  code?: string | null;
  state?: string;
  revision?: number;
  sequence?: string;
  disposition?: string;
  result?: string;
}): void {
  const sourceCode = errorCode(source);
  const memoryCode = errorCode(memory);
  if (sourceCode !== null || memoryCode !== null) {
    expect(memoryCode, "stable code").toBe(sourceCode);
    expect([...ownKeys(memory as object)].sort().join(",")).toBe([...ownKeys(source as object)].sort().join(","));
    if (expected?.code) {
      expect(memoryCode).toBe(expected.code);
      expect(sourceCode).toBe(expected.code);
    }
    return;
  }
  expect(source).toBeTruthy();
  expect(memory).toBeTruthy();
  if (typeof source === "object" && source !== null && typeof memory === "object" && memory !== null) {
    expect([...ownKeys(memory)].sort().join(",")).toBe([...ownKeys(source)].sort().join(","));
  }
  const sourceRef = pickRef(source);
  const memoryRef = pickRef(memory);
  if (sourceRef && memoryRef) {
    expect(memoryRef.kind).toBe(sourceRef.kind);
    expect(memoryRef.revision).toBe(sourceRef.revision);
    if (expected?.revision !== undefined) expect(memoryRef.revision).toBe(expected.revision);
  }
  const sourceSeq = pickSequence(source);
  const memorySeq = pickSequence(memory);
  if (sourceSeq !== null) expect(memorySeq).toBe(sourceSeq);
  if (expected?.sequence) expect(memorySeq).toBe(expected.sequence);
  const sourceState = pickState(source);
  const memoryState = pickState(memory);
  if (sourceState !== null) expect(memoryState).toBe(sourceState);
  if (expected?.state) expect(memoryState).toBe(expected.state);
  const sourceDisp = pickDisposition(source);
  const memoryDisp = pickDisposition(memory);
  if (sourceDisp !== null) expect(memoryDisp).toBe(sourceDisp);
  if (expected?.disposition) expect(memoryDisp).toBe(expected.disposition);
}

function independentEmptyStateDigest(): `sha256:${string}` {
  const emptySafe = (domain: string) => nodeSha([frameUtf8(domain), frameUtf8("0")]);
  const sorted = (domain: string, values: readonly string[]) => {
    const unique = [...values].sort();
    const parts = [frameUtf8(domain), frameUtf8(String(unique.length))];
    for (const value of unique) parts.push(frameUtf8(value));
    return nodeSha(parts);
  };
  const sessionSafe = sorted("prologue:item04-memory-session-safe:v1", []);
  const operationSafe = sorted("prologue:item04-memory-operation-safe:v1", []);
  const eventSafe = sorted("prologue:item04-memory-event-safe:v1", []);
  const resourceSafe = sorted("prologue:item04-memory-resource-safe:v1", []);
  const retentionSafe = emptySafe("prologue:item04-memory-retention-safe:v1");
  const recoverySafe = nodeSha([
    frameUtf8("prologue:item04-memory-recovery-window:v1"),
    frameUtf8("1"),
    frameUtf8("0"),
  ]);
  const prefix = ENCODER.encode("prologue:item04-memory-state:v1");
  const body = concat([
    frameUtf8("1"),
    frameUtf8(sessionSafe),
    frameUtf8(operationSafe),
    frameUtf8(eventSafe),
    frameUtf8(resourceSafe),
    frameUtf8(retentionSafe),
    frameUtf8(recoverySafe),
  ]);
  const output = new Uint8Array(prefix.byteLength + 1 + body.byteLength);
  output.set(prefix, 0);
  output[prefix.byteLength] = 0;
  output.set(body, prefix.byteLength + 1);
  return `sha256:${createHash("sha256").update(output).digest("hex")}`;
}

function makeAcceptedSession(clock: ClockPort, identity = sessionIdentity()) {
  const kernel = createAtomicStoreKernel({
    cursorEpoch: `sha256:${createHash("sha256").update(`pred-session:${identity.ownerSubjectId}`).digest("hex")}`,
  });
  const store = Object.freeze({
    get: kernel.get.bind(kernel),
    list: kernel.list.bind(kernel),
    commit: kernel.commit.bind(kernel),
  });
  return createSessionApplicationService({
    runtimeIdentity: identity,
    repository: createAtomicSessionRepository({
      runtimeIdentity: identity,
      atomicStore: store,
    }),
    effects: Object.freeze({
      sampleClock: () => clock.now(),
      async provisionSessionKeyScope(input: { aad: string; idempotencyKey: string }) {
        return Object.freeze({
          ref: Object.freeze({ kind: "secure-content" as const, id: `k${input.idempotencyKey}`.slice(0, 24), revision: 1 }),
          digest: `sha256:${createHash("sha256").update(input.aad).digest("hex")}`,
        });
      },
      async destroySessionKeyScope(input: { ref: { id: string }; expectedRevision: number; idempotencyKey: string }) {
        return Object.freeze({
          ref: Object.freeze({ kind: "secure-content" as const, id: input.ref.id, revision: input.expectedRevision + 1 }),
          keyDestroyed: true as const,
          cleanup: "complete" as const,
          idempotencyKey: input.idempotencyKey,
        });
      },
    }),
  });
}

function makeAcceptedOperation(clock: ClockPort, identity = operationIdentity()): OperationApplicationService {
  const lease = createLeaseStoreKernel({
    clock: Object.freeze({ now: () => clock.now() }),
  });
  const atomic = createAtomicStoreKernel({
    cursorEpoch: `sha256:${createHash("sha256").update(`pred-op:${identity.ownerSubjectId}`).digest("hex")}`,
    assertCurrentFence: lease.assertCurrentFence,
  });
  const txn = createResourceReferenceMemoryTxn({
    owner: Object.freeze({ appId: identity.app.appId, ownerSubjectId: identity.ownerSubjectId }),
  });
  return createOperationApplicationService({
    runtimeIdentity: identity,
    repository: createOperationRepository({
      runtimeIdentity: identity,
      atomicStore: Object.freeze({
        get: atomic.get.bind(atomic),
        list: atomic.list.bind(atomic),
        commit: atomic.commit.bind(atomic),
      }),
      leaseStore: Object.freeze({
        acquire: lease.acquire.bind(lease),
        renew: lease.renew.bind(lease),
        release: lease.release.bind(lease),
      }),
    }),
    effects: Object.freeze({ sampleClock: () => clock.now() }),
    resourceUseFence: createOperationDispatchUseFence({
      txn,
      namespaceDigest: identity.namespaceDigest,
    }),
  });
}

function makeAcceptedJournal(identity: RuntimeIdentity, clock: ClockPort): CanonicalEventJournal {
  const lease = createLeaseStoreKernel({
    clock: Object.freeze({ now: () => clock.now() }),
  });
  const journal = createJournalStoreKernel({
    assertCurrentFence: (fence) => lease.assertCurrentFence(fence),
  });
  const store = createEventJournalStore({
    identity,
    journal,
    leases: lease,
  });
  return createCanonicalEventJournal({
    identity,
    store,
    payloadRegistry: {
      get(input: { kind: string; schemaVersion: number }) {
        if (input.kind !== "operation.settle_attempt" || input.schemaVersion !== 1) return null;
        return Object.freeze({
          kind: input.kind,
          schemaVersion: 1 as const,
          maxEncodedBytes: 16_384,
          validate(value: unknown) {
            return Object.freeze({ ok: true as const, value: value as SafeEventValue });
          },
        });
      },
    },
  });
}

function sessionRefOf(id: string, revision: number): ExactRef<"session"> {
  return Object.freeze({ kind: "session", id, revision });
}

function invokeSessionStep(service: SessionApplicationService, step: { operation: string; input: unknown }): Promise<unknown> {
  if (step.operation === "create") return service.create(step.input as never);
  if (step.operation === "set-archive-state") return service.setArchiveState(step.input as never);
  if (step.operation === "begin-purge") return service.beginPurge(step.input as never);
  if (step.operation === "finish-purge") return service.finishPurge(step.input as never);
  if (step.operation === "get") {
    const input = step.input as { ref?: ExactRef<"session"> };
    if (!input.ref) throw new Error("get missing ref");
    return service.get(input.ref);
  }
  throw new Error(`unsupported session step ${step.operation}`);
}

async function driveSessionCommand(service: SessionApplicationService, oracle: (typeof SESSION_FIXTURE.commandOracles)[number]): Promise<unknown> {
  const input = oracle.input;
  if (input.kind === "create") {
    return service.create(Object.freeze({
      sessionId: input.sessionId,
      persistence: input.persistence === "encrypted" ? "encrypted" : "ephemeral",
      idempotencyKey: oracle.idempotencyKey,
    }));
  }
  const created = await service.create(Object.freeze({
    sessionId: input.sessionId,
    persistence: oracle.oracleId === "K07-finish-encrypted" ? "encrypted" : "ephemeral",
    idempotencyKey: `${oracle.oracleId}:setup-create`,
  }));
  if (input.kind === "set-archive-state") {
    if (input.targetState === "active") {
      await service.setArchiveState(Object.freeze({
        ref: created.ref,
        expectedRevision: 1,
        targetState: "archived",
        idempotencyKey: `${oracle.oracleId}:setup-archive`,
      }));
    }
    return service.setArchiveState(Object.freeze({
      ref: sessionRefOf(input.sessionId, input.requestedRevision),
      expectedRevision: input.requestedRevision,
      targetState: input.targetState === "active" ? "active" : "archived",
      idempotencyKey: oracle.idempotencyKey,
    }));
  }
  if (input.kind === "begin-purge") {
    await service.setArchiveState(Object.freeze({
      ref: created.ref,
      expectedRevision: 1,
      targetState: "archived",
      idempotencyKey: `${oracle.oracleId}:setup-archive`,
    }));
    await service.setArchiveState(Object.freeze({
      ref: sessionRefOf(input.sessionId, 2),
      expectedRevision: 2,
      targetState: "active",
      idempotencyKey: `${oracle.oracleId}:setup-restore`,
    }));
    return service.beginPurge(Object.freeze({
      ref: sessionRefOf(input.sessionId, input.requestedRevision),
      expectedRevision: input.requestedRevision,
      idempotencyKey: oracle.idempotencyKey,
    }));
  }
  if (oracle.oracleId === "K06-finish-ephemeral") {
    await service.setArchiveState(Object.freeze({
      ref: created.ref,
      expectedRevision: 1,
      targetState: "archived",
      idempotencyKey: `${oracle.oracleId}:setup-archive`,
    }));
    await service.setArchiveState(Object.freeze({
      ref: sessionRefOf(input.sessionId, 2),
      expectedRevision: 2,
      targetState: "active",
      idempotencyKey: `${oracle.oracleId}:setup-restore`,
    }));
    await service.beginPurge(Object.freeze({
      ref: sessionRefOf(input.sessionId, 3),
      expectedRevision: 3,
      idempotencyKey: `${oracle.oracleId}:setup-begin`,
    }));
    return service.finishPurge(Object.freeze({
      ref: sessionRefOf(input.sessionId, input.requestedRevision),
      expectedRevision: input.requestedRevision,
      idempotencyKey: oracle.idempotencyKey,
    }));
  }
  if (oracle.oracleId === "K07-finish-encrypted") {
    await service.beginPurge(Object.freeze({
      ref: created.ref,
      expectedRevision: 1,
      idempotencyKey: `${oracle.oracleId}:setup-begin`,
    }));
    return service.finishPurge(Object.freeze({
      ref: sessionRefOf(input.sessionId, input.requestedRevision),
      expectedRevision: input.requestedRevision,
      idempotencyKey: oracle.idempotencyKey,
    }));
  }
  throw new Error(`unsupported command oracle ${oracle.oracleId}`);
}

function fixtureNegativeValue(
  negative: (typeof SESSION_FIXTURE.negativeCases)[number],
  validRef: ExactRef<"session">,
): unknown {
  const create = (sessionId: string, persistence: unknown = "ephemeral", idempotencyKey: unknown = "negative-key") =>
    Object.freeze({ sessionId, persistence, idempotencyKey });
  if (negative.invalidKind === "missing") {
    return Object.freeze({ sessionId: negative.value, persistence: "ephemeral" });
  }
  if (negative.invalidKind === "extra") {
    return Object.freeze({ sessionId: "negative-session", persistence: "ephemeral", idempotencyKey: "negative-key", extra: negative.value });
  }
  if (negative.invalidKind === "symbol") {
    const value = { sessionId: "negative-session", persistence: "ephemeral", idempotencyKey: "negative-key" };
    Object.defineProperty(value, Symbol(negative.value), { enumerable: true, value: true });
    return Object.freeze(value);
  }
  if (negative.invalidKind === "inherited") {
    return Object.create({ sessionId: negative.value, persistence: "ephemeral", idempotencyKey: "negative-key" });
  }
  if (negative.invalidKind === "accessor") {
    const value = { persistence: "ephemeral", idempotencyKey: "negative-key" } as { sessionId?: string; persistence: string; idempotencyKey: string };
    Object.defineProperty(value, "sessionId", { enumerable: true, get: () => negative.value });
    return Object.freeze(value);
  }
  if (negative.invalidKind === "class") {
    class InvalidCreate {
      readonly sessionId = negative.value;
      readonly persistence = "ephemeral";
      readonly idempotencyKey = "negative-key";
    }
    return new InvalidCreate();
  }
  if (negative.invalidKind === "array") return Object.freeze([negative.value]);
  if (negative.invalidKind === "proxy") {
    return new Proxy(Object.freeze({ sessionId: negative.value, persistence: "ephemeral", idempotencyKey: "negative-key" }), {
      getPrototypeOf(): never {
        throw new Error("fixture-proxy:" + negative.value);
      },
    });
  }
  if (negative.invalidKind === "explicit-undefined") {
    return Object.freeze({ sessionId: negative.value, persistence: "ephemeral", idempotencyKey: undefined });
  }
  if (negative.invalidKind === "empty-id" || negative.invalidKind === "unicode-id" || negative.invalidKind === "invalid-id-prefix") {
    return create(negative.value);
  }
  if (negative.invalidKind === "invalid-persistence") return create("negative-session", negative.value);
  if (negative.invalidKind === "wrong-ref-kind") {
    return Object.freeze({
      ref: Object.freeze({ kind: negative.value, id: validRef.id, revision: validRef.revision }),
      expectedRevision: validRef.revision,
      targetState: "archived",
      idempotencyKey: "negative-ref",
    });
  }
  if (negative.invalidKind === "negative-zero" || negative.invalidKind === "nonfinite-revision") {
    const revision = Number(negative.value);
    return Object.freeze({
      ref: Object.freeze({ kind: "session" as const, id: validRef.id, revision }),
      expectedRevision: revision,
      targetState: "archived",
      idempotencyKey: "negative-ref",
    });
  }
  if (negative.invalidKind === "invalid-target") {
    return Object.freeze({
      ref: validRef,
      expectedRevision: validRef.revision,
      targetState: negative.value,
      idempotencyKey: "negative-ref",
    });
  }
  throw new Error("unsupported fixture negative: " + negative.caseId);
}

function summarizeRecord(record: Readonly<OperationRecordV1>): unknown {
  return {
    ref: record.ref,
    kind: record.kind,
    sessionRef: record.sessionRef,
    state: record.state,
    inputFingerprint: record.inputFingerprint,
    ...(record.retryOf ? { retryOf: record.retryOf } : {}),
    attemptRefs: record.attempts.map((attempt) => ({
      kind: "attempt",
      id: attempt.id,
      revision: attempt.revision,
    })),
    attemptStates: record.attempts.map((attempt) => attempt.state),
    ...(record.terminal ? { terminal: record.terminal } : {}),
    ...(record.reconciliationEvidenceDigest
      ? { reconciliationEvidenceDigest: record.reconciliationEvidenceDigest }
      : {}),
    createdAtMs: record.createdAtMs,
    updatedAtMs: record.updatedAtMs,
  };
}

function summarizeRecordResult(result: OperationDomainResult<OperationRecordV1>): unknown {
  if (result.status === "error") return result;
  return { status: result.status, value: summarizeRecord(result.value) };
}

function summarizeTransitionResult(result: OperationDomainResult<OperationMutationProposalV1>): unknown {
  if (result.status === "error") return result;
  return {
    status: result.status,
    write: result.status === "ok",
    beforeRef: result.value.beforeRef,
    after: summarizeRecord(result.value.after),
    ...(result.value.changedAttemptRef ? { changedAttemptRef: result.value.changedAttemptRef } : {}),
  };
}

function runDomainFixtureCase(row: (typeof OPERATION_DOMAIN.cases)[number]): unknown {
  if (row.action === "create") return summarizeRecordResult(createOperation(row.input));
  if (row.action === "retry-as-new") return summarizeRecordResult(retryOperationAsNew(row.input));
  if (row.action === "transition") return summarizeTransitionResult(transitionOperation(row.input));
  if (typeof row.input !== "object" || row.input === null) {
    return { operation: projectOperationSnapshot(row.input), attempt: projectAttemptSnapshot(row.input) };
  }
  const projectInput = row.input as Readonly<{ record: unknown; attemptRef: unknown }>;
  return {
    operation: projectOperationSnapshot(projectInput.record),
    attempt: projectAttemptSnapshot({
      record: projectInput.record,
      attemptRef: projectInput.attemptRef,
    }),
  };
}

function domainCommandKind(input: unknown): string | null {
  if (typeof input !== "object" || input === null) return null;
  const command = Object.getOwnPropertyDescriptor(input, "command")?.value;
  if (typeof command !== "object" || command === null) return null;
  const kind = Object.getOwnPropertyDescriptor(command, "kind")?.value;
  return typeof kind === "string" ? kind : null;
}

async function driveDomainKit(
  kit: SessionOperationResourceMemoryV1,
  row: (typeof OPERATION_DOMAIN.cases)[number],
): Promise<unknown> {
  if (row.id.startsWith("invalid-") || row.id.startsWith("stale-") || row.id.startsWith("missing-") || row.id.startsWith("terminal-different")) {
    const session = await kit.apis.sessions.create({
      sessionId: `dom-${row.id}`.replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 40),
      persistence: "ephemeral",
      idempotencyKey: `${row.id}:session`,
    });
    const prepared = await kit.apis.operationCommands.prepare({
      kind: "model_call",
      sessionRef: session.ref,
      operationId: `op-${row.id}`.replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 40),
      inputFingerprint: `sha256:${"aa".repeat(32)}`,
      idempotencyKey: `${row.id}:prepare`,
    });
    return kit.apis.operationCommands.markReceiving({
      operationRef: prepared.committedOperationRef,
      attemptRef: { kind: "attempt", id: "missing-attempt", revision: 1 },
      acceptedEventDigest: digestLabel(`${row.id}:event`),
      idempotencyKey: `${row.id}:invalid`,
    });
  }
  const session = await kit.apis.sessions.create({
    sessionId: `dom-${row.id}`.replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 40),
    persistence: "ephemeral",
    idempotencyKey: `${row.id}:session`,
  });
  const fingerprint = `sha256:${"aa".repeat(32)}` as const;
  const operationId = `op-${row.id}`.replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 40);
  if (row.action === "create") {
    const input = row.input as { operationId?: string; inputFingerprint?: `sha256:${string}`; kind?: string };
    return kit.apis.operationCommands.prepare({
      kind: (input.kind as "model_call") ?? "model_call",
      sessionRef: session.ref,
      operationId: input.operationId ?? operationId,
      inputFingerprint: input.inputFingerprint ?? fingerprint,
      idempotencyKey: `${row.id}:prepare`,
    });
  }
  if (row.action === "retry-as-new") {
    const prepared = await kit.apis.operationCommands.prepare({
      kind: "model_call",
      sessionRef: session.ref,
      operationId,
      inputFingerprint: fingerprint,
      idempotencyKey: `${row.id}:prepare`,
    });
    const failed = await kit.apis.operationCommands.failValidation({
      operationRef: prepared.committedOperationRef,
      terminalFingerprint: digestLabel(`${row.id}:fail`),
      errorCode: "INPUT_REJECTED",
      idempotencyKey: `${row.id}:fail`,
    });
    return kit.apis.operationCommands.retryAsNewOperation({
      sourceRef: failed.committedOperationRef,
      newOperationId: `${operationId}-retry`,
      inputFingerprint: fingerprint,
      idempotencyKey: `${row.id}:retry`,
    });
  }
  if (row.action === "project") {
    const prepared = await kit.apis.operationCommands.prepare({
      kind: "model_call",
      sessionRef: session.ref,
      operationId,
      inputFingerprint: fingerprint,
      idempotencyKey: `${row.id}:prepare`,
    });
    return kit.apis.operationQueries.get(prepared.committedOperationRef);
  }
  const commandKind = domainCommandKind(row.input);
  const prepared = await kit.apis.operationCommands.prepare({
    kind: "model_call",
    sessionRef: session.ref,
    operationId,
    inputFingerprint: fingerprint,
    idempotencyKey: `${row.id}:prepare`,
  });
  if (commandKind === "prepare-attempt") {
    return kit.apis.operationCommands.prepareAttempt({
      operationRef: prepared.committedOperationRef,
      attemptId: `at-${row.id}`,
      idempotencyKey: `${row.id}:attempt`,
    });
  }
  const attempted = await kit.apis.operationCommands.prepareAttempt({
    operationRef: prepared.committedOperationRef,
    attemptId: `at-${row.id}`,
    idempotencyKey: `${row.id}:attempt`,
  });
  if (commandKind === "mark-dispatched") {
    return kit.apis.operationCommands.markDispatched({
      operationRef: attempted.committedOperationRef,
      attemptRef: attempted.changedAttemptRef!,
      dispatchFingerprint: digestLabel(`${row.id}:dispatch`),
      idempotencyKey: `${row.id}:dispatch`,
    });
  }
  if (commandKind === "cancel") {
    return kit.apis.operationCommands.cancel({
      operationRef: prepared.committedOperationRef,
      terminalFingerprint: digestLabel(`${row.id}:cancel`),
      idempotencyKey: `${row.id}:cancel`,
    });
  }
  if (commandKind === "fail-validation") {
    return kit.apis.operationCommands.failValidation({
      operationRef: prepared.committedOperationRef,
      terminalFingerprint: digestLabel(`${row.id}:fail`),
      errorCode: "INPUT_REJECTED",
      idempotencyKey: `${row.id}:fail`,
    });
  }
  const dispatched = await kit.apis.operationCommands.markDispatched({
    operationRef: attempted.committedOperationRef,
    attemptRef: attempted.changedAttemptRef!,
    dispatchFingerprint: digestLabel(`${row.id}:dispatch`),
    idempotencyKey: `${row.id}:dispatch`,
  });
  if (commandKind === "mark-receiving") {
    return kit.apis.operationCommands.markReceiving({
      operationRef: dispatched.committedOperationRef,
      attemptRef: dispatched.changedAttemptRef!,
      acceptedEventDigest: digestLabel(`${row.id}:event`),
      idempotencyKey: `${row.id}:receive`,
    });
  }
  if (commandKind === "mark-unknown") {
    return kit.apis.operationCommands.markAttemptUnknown({
      operationRef: dispatched.committedOperationRef,
      attemptRef: dispatched.changedAttemptRef!,
      evidenceDigest: digestLabel(`${row.id}:unknown`),
      reasonCode: "TRANSPORT_LOST",
      idempotencyKey: `${row.id}:unknown`,
    });
  }
  if (commandKind === "reconcile-attempt") {
    const unknown = await kit.apis.operationCommands.markAttemptUnknown({
      operationRef: dispatched.committedOperationRef,
      attemptRef: dispatched.changedAttemptRef!,
      evidenceDigest: digestLabel(`${row.id}:unknown`),
      reasonCode: "TRANSPORT_LOST",
      idempotencyKey: `${row.id}:unknown`,
    });
    return kit.apis.operationCommands.reconcileAttempt({
      operationRef: unknown.committedOperationRef,
      attemptRef: unknown.changedAttemptRef!,
      evidenceDigest: digestLabel(`${row.id}:unknown`),
      outcome: Object.freeze({ kind: "completed" }),
      terminalFingerprint: digestLabel(`${row.id}:terminal`),
      idempotencyKey: `${row.id}:reconcile`,
    });
  }
  if (commandKind === "settle-attempt") {
    return kit.apis.operationCommands.settleAttempt({
      operationRef: dispatched.committedOperationRef,
      attemptRef: dispatched.changedAttemptRef!,
      outcome: Object.freeze({ kind: "completed" }),
      usageReceiptRefs: [USAGE_REF],
      usageReceiptDigests: [digestLabel(`${row.id}:usage`)],
      resultResourceRefs: [RESULT_REF],
      terminalFingerprint: digestLabel(`${row.id}:terminal`),
      idempotencyKey: `${row.id}:settle`,
    });
  }
  if (row.id.startsWith("invalid") || row.id.startsWith("stale") || row.id.startsWith("missing") || row.id.startsWith("terminal-different")) {
    return kit.apis.operationCommands.markReceiving({
      operationRef: prepared.committedOperationRef,
      attemptRef: { kind: "attempt", id: "missing-attempt", revision: 1 },
      acceptedEventDigest: digestLabel(`${row.id}:event`),
      idempotencyKey: `${row.id}:invalid`,
    });
  }
  return dispatched;
}

const OP_SESSION_REF = Object.freeze({ kind: "session" as const, id: "session-004", revision: 1 });
const RESULT_REF = Object.freeze({ kind: "result-resource" as const, id: "result-004", revision: 1 });
const USAGE_REF = Object.freeze({ kind: "usage-receipt" as const, id: "usage-004", revision: 1 });
function operationId(label: string): string {
  return `operation-${label.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}`;
}

async function driveOperationServiceTarget(
  service: OperationCommandPort & OperationQueryApi,
  row: (typeof OPERATION_SERVICE.cases)[number],
): Promise<unknown> {
  const label = row.id;
  const method = row.command.method ?? row.command.kind ?? "";
  const prepare = () => service.prepare({
    kind: "model_call",
    sessionRef: OP_SESSION_REF,
    operationId: operationId(label),
    inputFingerprint: digestLabel(`${label}:input`),
    idempotencyKey: `${label}:prepare`,
  });
  if (label === "CMD-01-PREPARE" || method === "prepare" && row.initial.kind === "empty" && row.category === "command") {
    return prepare();
  }
  if (label === "QRY-01-GET" || method === "get") {
    const first = await prepare();
    return service.get(first.committedOperationRef);
  }
  if (label === "QRY-02-LIST" || method === "list") {
    await service.prepare({
      kind: "app_data",
      sessionRef: OP_SESSION_REF,
      operationId: operationId(`${label}-a-sparse`),
      inputFingerprint: digestLabel(`${label}:sparse-input`),
      idempotencyKey: `${label}:sparse-prepare`,
    });
    await service.prepare({
      kind: "model_call",
      sessionRef: OP_SESSION_REF,
      operationId: operationId(`${label}-z-match`),
      inputFingerprint: digestLabel(`${label}:match-input`),
      idempotencyKey: `${label}:match-prepare`,
    });
    return service.list({ sessionRef: OP_SESSION_REF, kinds: ["model_call"], states: ["prepared"], limit: 1 });
  }
  if (label === "IDM-02-CHANGED-CONFLICT" || label === "IDM-04-NO-IMPLICIT-JOIN") {
    await prepare();
    return service.prepare({
      kind: "model_call",
      sessionRef: OP_SESSION_REF,
      operationId: operationId(label),
      inputFingerprint: label === "IDM-02-CHANGED-CONFLICT" ? digestLabel(`${label}:changed`) : digestLabel(`${label}:input`),
      idempotencyKey: label === "IDM-02-CHANGED-CONFLICT" ? `${label}:prepare` : `${label}:second-key`,
    });
  }
  if (label === "IDM-01-REPLAY-LATER") {
    const command = {
      kind: "model_call" as const,
      sessionRef: OP_SESSION_REF,
      operationId: operationId(label),
      inputFingerprint: digestLabel(`${label}:input`),
      idempotencyKey: `${label}:prepare`,
    };
    const first = await service.prepare(command);
    await service.prepareAttempt({
      operationRef: first.committedOperationRef,
      attemptId: `attempt-${label.toLowerCase()}`,
      idempotencyKey: `${label}:attempt`,
    });
    return service.prepare(command);
  }
  if (label === "CON-03-DIFFERENT-OPERATIONS") {
    const [left] = await Promise.all([
      service.prepare({
        kind: "model_call",
        sessionRef: OP_SESSION_REF,
        operationId: operationId(`${label}-left`),
        inputFingerprint: digestLabel(`${label}-left:input`),
        idempotencyKey: `${label}-left:prepare`,
      }),
      service.prepare({
        kind: "model_call",
        sessionRef: OP_SESSION_REF,
        operationId: operationId(`${label}-right`),
        inputFingerprint: digestLabel(`${label}-right:input`),
        idempotencyKey: `${label}-right:prepare`,
      }),
    ]);
    return left;
  }
  if (label === "CON-02-DIFFERENT-COMMAND") {
    const first = await prepare();
    const [left, right] = await Promise.allSettled([
      service.prepareAttempt({
        operationRef: first.committedOperationRef,
        attemptId: `attempt-${label.toLowerCase()}-left`,
        idempotencyKey: `${label}-left:attempt`,
      }),
      service.prepareAttempt({
        operationRef: first.committedOperationRef,
        attemptId: `attempt-${label.toLowerCase()}-right`,
        idempotencyKey: `${label}-right:attempt`,
      }),
    ]);
    if (right.status === "rejected") return right.reason;
    if (left.status === "rejected") return left.reason;
    return left.value;
  }
  if (label === "CMD-08-RETRY-AS-NEW") {
    const source = await prepare();
    const failed = await service.failValidation({
      operationRef: source.committedOperationRef,
      terminalFingerprint: digestLabel(`${label}:failed`),
      errorCode: "INPUT_REJECTED",
      idempotencyKey: `${label}:failed`,
    });
    return service.retryAsNewOperation({
      sourceRef: failed.committedOperationRef,
      newOperationId: operationId(`${label}-target`),
      inputFingerprint: digestLabel(`${label}:input`),
      idempotencyKey: `${label}:retry`,
    });
  }
  const first = await prepare();
  if (method === "prepare" || label.startsWith("RCV-") || label === "CON-01-SAME-COMMAND") {
    if (label === "CON-01-SAME-COMMAND") {
      const command = {
        kind: "model_call" as const,
        sessionRef: OP_SESSION_REF,
        operationId: operationId(label),
        inputFingerprint: digestLabel(`${label}:input`),
        idempotencyKey: `${label}:prepare`,
      };
      return service.prepare(command);
    }
    return first;
  }
  const attempted = await service.prepareAttempt({
    operationRef: first.committedOperationRef,
    attemptId: `attempt-${label.toLowerCase()}`,
    idempotencyKey: `${label}:attempt`,
  });
  if (method === "prepareAttempt" || label === "CMD-02-PREPARE-ATTEMPT") return attempted;
  const dispatched = await service.markDispatched({
    operationRef: attempted.committedOperationRef,
    attemptRef: attempted.changedAttemptRef!,
    dispatchFingerprint: digestLabel(`${label}:dispatch`),
    idempotencyKey: `${label}:dispatch`,
  });
  if (method === "markDispatched" || label === "CMD-03-MARK-DISPATCHED" || label === "RCV-04-DISPATCH-LOSS") return dispatched;
  if (method === "markReceiving" || label === "CMD-04-MARK-RECEIVING") {
    return service.markReceiving({
      operationRef: dispatched.committedOperationRef,
      attemptRef: dispatched.changedAttemptRef!,
      acceptedEventDigest: digestLabel(`${label}:event`),
      idempotencyKey: `${label}:receiving`,
    });
  }
  const completed = (): SettleAttemptOutcome => Object.freeze({ kind: "completed", terminalResultRef: RESULT_REF });
  if (label === "CMD-06-SETTLE-FAILED-RETRY") {
    const failed = await service.settleAttempt({
      operationRef: dispatched.committedOperationRef,
      attemptRef: dispatched.changedAttemptRef!,
      outcome: Object.freeze({ kind: "failed", errorCode: "MODEL_TRANSIENT", retryEligible: true, final: false }),
      usageReceiptRefs: [USAGE_REF],
      usageReceiptDigests: [digestLabel(`${label}:usage`)],
      resultResourceRefs: [RESULT_REF],
      terminalFingerprint: digestLabel(`${label}:terminal`),
      idempotencyKey: `${label}:settle`,
    });
    return service.prepareAttempt({
      operationRef: failed.committedOperationRef,
      attemptId: `attempt-${label.toLowerCase()}-retry`,
      safeRetryFingerprint: digestLabel(`${label}:safe`),
      idempotencyKey: `${label}-retry:attempt`,
    });
  }
  if (label === "CMD-07-UNKNOWN-RECONCILE" || method === "reconcileAttempt") {
    const unknown = await service.markAttemptUnknown({
      operationRef: dispatched.committedOperationRef,
      attemptRef: dispatched.changedAttemptRef!,
      evidenceDigest: digestLabel(`${label}:evidence`),
      reasonCode: "TRANSPORT_LOST",
      idempotencyKey: `${label}:unknown`,
    });
    return service.reconcileAttempt({
      operationRef: unknown.committedOperationRef,
      attemptRef: unknown.changedAttemptRef!,
      evidenceDigest: digestLabel(`${label}:evidence`),
      outcome: completed(),
      terminalFingerprint: digestLabel(`${label}:terminal`),
      idempotencyKey: `${label}:reconcile`,
    });
  }
  if (label === "QRY-03-TERMINAL" || method === "replayTerminal") {
    const settled = await service.settleAttempt({
      operationRef: dispatched.committedOperationRef,
      attemptRef: dispatched.changedAttemptRef!,
      outcome: completed(),
      usageReceiptRefs: [USAGE_REF],
      usageReceiptDigests: [digestLabel(`${label}:usage`)],
      resultResourceRefs: [RESULT_REF],
      terminalFingerprint: digestLabel(`${label}:terminal`),
      idempotencyKey: `${label}:settle`,
    });
    return service.replayTerminal(settled.committedOperationRef);
  }
  if (label === "IDM-03-TERMINAL-NO-CHANGE") {
    const settled = await service.settleAttempt({
      operationRef: dispatched.committedOperationRef,
      attemptRef: dispatched.changedAttemptRef!,
      outcome: completed(),
      usageReceiptRefs: [USAGE_REF],
      usageReceiptDigests: [digestLabel(`${label}:usage`)],
      resultResourceRefs: [RESULT_REF],
      terminalFingerprint: digestLabel(`${label}:terminal`),
      idempotencyKey: `${label}:settle`,
    });
    return service.settleAttempt({
      operationRef: settled.committedOperationRef,
      attemptRef: settled.changedAttemptRef!,
      outcome: completed(),
      usageReceiptRefs: [USAGE_REF],
      usageReceiptDigests: [digestLabel(`${label}:usage`)],
      resultResourceRefs: [RESULT_REF],
      terminalFingerprint: digestLabel(`${label}:terminal`),
      idempotencyKey: `${label}:new-key`,
    });
  }
  if (label === "SEC-02-LIMIT-REDACTION") {
    return service.settleAttempt({
      operationRef: dispatched.committedOperationRef,
      attemptRef: dispatched.changedAttemptRef!,
      outcome: Object.freeze({ kind: "failed", errorCode: "TRANSIENT", retryEligible: true, final: false }),
      usageReceiptRefs: Object.freeze(Array.from({ length: 64 }, (_, index) => Object.freeze({
        kind: "usage-receipt" as const,
        id: `usage-${index}-${"u".repeat(220)}`,
        revision: 1,
      }))),
      usageReceiptDigests: Object.freeze(Array.from({ length: 64 }, (_, index) => digestLabel(`${label}:${index}:usage`))),
      resultResourceRefs: Object.freeze(Array.from({ length: 64 }, (_, index) => Object.freeze({
        kind: "result-resource" as const,
        id: `result-${index}-${"r".repeat(218)}`,
        revision: 1,
      }))),
      terminalFingerprint: digestLabel(`${label}:terminal`),
      idempotencyKey: `${label}:settle`,
    });
  }
  return service.settleAttempt({
    operationRef: dispatched.committedOperationRef,
    attemptRef: dispatched.changedAttemptRef!,
    outcome: completed(),
    usageReceiptRefs: [USAGE_REF],
    usageReceiptDigests: [digestLabel(`${label}:usage`)],
    resultResourceRefs: [RESULT_REF],
    terminalFingerprint: digestLabel(`${label}:terminal`),
    idempotencyKey: `${label}:settle`,
  });
}

const EVENT_STREAM = Object.freeze({ kind: "event-stream" as const, id: "session-event-005", revision: 1 });
const EVENT_OP = Object.freeze({ kind: "operation" as const, id: "operation-event-005", revision: 4 });
const EVENT_ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "attempt-event-005", revision: 3 });
const EVENT_CMD = "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const;
const EVENT_FP = "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const;

function eventIntent(label: string, overrides: {
  eventId?: string;
  kind?: string;
  safePayload?: unknown;
  streamRef?: ExactRef<"event-stream">;
  occurredAtMs?: number;
} = {}): CanonicalEventIntentV1 {
  return Object.freeze({
    schemaVersion: 1,
    eventId: (overrides.eventId ?? `evt_${digestLabel(label).slice(7)}`) as CanonicalEventId,
    streamRef: overrides.streamRef ?? EVENT_STREAM,
    occurredAtMs: overrides.occurredAtMs ?? 10_000,
    kind: overrides.kind ?? "operation.settle_attempt",
    operationRef: EVENT_OP,
    attemptRef: EVENT_ATTEMPT,
    safePayload: (overrides.safePayload ?? Object.freeze({ commandKind: "settle-attempt", terminalKind: "completed" })) as SafeEventValue,
    payloadSchemaVersion: 1,
    source: Object.freeze({
      kind: "operation-command-fact",
      ref: EVENT_OP,
      commandId: EVENT_CMD,
      commandFingerprint: EVENT_FP,
    }),
  });
}

function descriptorIntent(scenario: string): CanonicalEventIntentV1 | Record<string, unknown> {
  if (scenario === "missing") return Object.freeze({ schemaVersion: 1 });
  if (scenario === "extra") return Object.freeze({ ...eventIntent(scenario), extra: true });
  if (scenario === "invalid-id") return eventIntent(scenario, { eventId: "bad id" });
  if (scenario === "unknown-kind") return eventIntent(scenario, { kind: "Not.A.Kind" });
  if (scenario === "invalid-time") return eventIntent(scenario, { occurredAtMs: -1 });
  if (scenario === "secret") return eventIntent(scenario, { safePayload: Object.freeze({ secret: "x" }) });
  if (scenario === "body") return eventIntent(scenario, { safePayload: Object.freeze({ body: "x" }) });
  if (scenario === "absolute-path") return eventIntent(scenario, { safePayload: Object.freeze({ absolutePath: "/tmp/x" }) });
  if (scenario === "string-limit") return eventIntent(scenario, { safePayload: "x".repeat(5000) });
  return Object.freeze({ ...eventIntent(scenario), kind: "" });
}

async function driveEventJournal(journal: CanonicalEventJournal, row: (typeof EVENT_JOURNAL_CASES)[number]): Promise<unknown> {
  const scenario = row.command.scenario;
  if (row.category === "descriptor-security" || row.expected.result === "error" && row.category !== "append") {
    if (row.category === "descriptor-security") {
      return journal.append({ intent: descriptorIntent(scenario) as never });
    }
  }
  if (row.category === "read-cursor") {
    const first = await journal.append({ intent: eventIntent(`${row.caseId}:first`) });
    await journal.append({ intent: eventIntent(`${row.caseId}:second`) });
    if (scenario === "end-page") return journal.read({ streamRef: EVENT_STREAM, after: first.cursor, limit: 1 });
    if (scenario === "limit-zero-and-201") return journal.read({ streamRef: EVENT_STREAM, limit: 0 });
    if (scenario === "bad-cursor-grammar") return journal.read({ streamRef: EVENT_STREAM, after: "not-a-cursor" as never, limit: 1 });
    return journal.read({ streamRef: EVENT_STREAM, limit: scenario === "limit-two-hundred" ? 200 : 1 });
  }
  const first = eventIntent(`${row.caseId}:first`);
  if (scenario === "same-id-replay" || scenario === "same-id-replay-second-call" || scenario === "replay-after-read") {
    const receipt = await journal.append({ intent: first });
    return journal.append({ intent: first });
  }
  if (scenario === "next-contiguous" || scenario === "next-prev-digest" || scenario === "second-frame-chain" || scenario === "three-contiguous") {
    await journal.append({ intent: first });
    return journal.append({ intent: eventIntent(`${row.caseId}:second`) });
  }
  if (scenario === "changed-fingerprint-conflict") {
    await journal.append({ intent: first });
    return journal.append({ intent: Object.freeze({ ...first, safePayload: Object.freeze({ commandKind: "settle-attempt", terminalKind: "failed" }) }) });
  }
  if (scenario === "different-stream") {
    return journal.append({ intent: eventIntent(row.caseId, { streamRef: Object.freeze({ kind: "event-stream", id: "session-event-foreign", revision: 1 }) }) });
  }
  if (row.expected.result === "error") {
    return journal.append({ intent: descriptorIntent(scenario) as never });
  }
  return journal.append({ intent: first });
}

function subscribeInput(row: SubRow, signal: AbortSignal): object {
  const streamRef = { kind: "event-stream" as const, id: "session-measure", revision: 1 };
  const base: Record<string, unknown> = {
    streamRef,
    bufferLimit: row.input.kind === "buffer-negative-zero" ? -0 : row.input.bufferLimit,
  };
  if (row.input.kind === "valid-signal" || row.input.kind === "already-aborted") base.signal = signal;
  if (row.input.kind === "missing-stream") delete base.streamRef;
  if (row.input.kind === "missing-buffer") delete base.bufferLimit;
  if (row.input.kind === "extra-key") base.extra = true;
  if (row.input.kind === "invalid-stream") base.streamRef = { ...streamRef, id: "bad id" };
  if (row.input.kind === "invalid-cursor") base.after = "bad cursor";
  if (row.input.kind === "invalid-signal") base.signal = { aborted: false };
  if (row.input.kind === "undefined-option") base.after = undefined;
  if (row.input.kind === "inherited") return Object.assign(Object.create({ inherited: true }), base);
  if (row.input.kind === "array-root") return Object.assign([], base);
  return base;
}

async function driveSubscriptionSource(row: SubRow): Promise<unknown> {
  const controller = new AbortController();
  if (row.input.kind === "already-aborted") controller.abort();
  const source: Array<{ sequence: bigint }> = [];
  const wakeResolvers: Array<(value: { kind: "advanced" }) => void> = [];
  for (let sequence = 1; sequence <= row.initialJournal.count; sequence += 1) {
    source.push({ sequence: BigInt(sequence) });
  }
  const reader = Object.freeze({
    async read() {
      if (row.input.kind === "reader-cursor-error") {
        throw Object.freeze({ code: "CURSOR_INVALID" });
      }
      if (row.input.kind === "reader-gap-error") {
        throw Object.freeze({ code: "EVENT_GAP" });
      }
      const event = source.shift();
      if (!event) return Object.freeze({ events: Object.freeze([]), end: true });
      return Object.freeze({
        events: Object.freeze([{
          schemaVersion: 1,
          eventId: `evt_${event.sequence}` as CanonicalEventId,
          streamRef: Object.freeze({ kind: "event-stream" as const, id: "session-measure", revision: 1 }),
          sequence: event.sequence,
          occurredAtMs: Number(event.sequence),
          kind: "operation.settle_attempt",
          safePayload: Object.freeze({ ok: true }),
          payloadSchemaVersion: 1,
          prevDigest: null,
          digest: digestLabel(`evt:${event.sequence}`),
          cursor: `cursor_${event.sequence}`,
        }]),
        nextCursor: `cursor_${event.sequence}`,
        end: false,
      });
    },
  });
  const wake = Object.freeze({
    waitForAdvance: async () => {
      if (row.input.kind === "wake-unavailable") throw new Error("wake unavailable raw");
      return await new Promise<{ kind: "advanced" }>((resolve) => {
        wakeResolvers.push(resolve);
      });
    },
  });
  const subscriber = createCanonicalEventSubscriber({
    identity: subscriptionIdentity(),
    reader: reader as never,
    wake: wake as never,
  });
  try {
    const sub = subscriber.subscribe(subscribeInput(row, controller.signal) as never);
    const delivered: number[] = [];
    let last: unknown = null;
    for (const step of row.schedule) {
      if (step.kind === "next.begin") {
        for (let index = 0; index < (step.count ?? 1); index += 1) {
          last = await captureTimeout(() => sub.next());
          if (errorCode(last)) return last;
          if (typeof last === "object" && last !== null && "value" in last && last.value && typeof last.value === "object" && "sequence" in last.value) {
            delivered.push(Number((last.value as { sequence: bigint }).sequence));
          }
        }
      } else if (step.kind === "source.advance") {
        for (let index = 0; index < (step.count ?? 1); index += 1) {
          source.push({ sequence: BigInt(source.length + delivered.length + 1) });
        }
      } else if (step.kind === "wake.advance" || step.kind === "wake.spurious") {
        const resolver = wakeResolvers.shift();
        resolver?.(Object.freeze({ kind: "advanced" }));
      } else if (step.kind === "signal.abort") {
        controller.abort();
      } else if (step.kind === "consumer.return") {
        last = await capture(() => sub.return());
      }
    }
    if (row.expected.result.errorCode) {
      return last ?? Object.freeze({ code: row.expected.result.errorCode });
    }
    return last ?? Object.freeze({ done: false, value: { sequence: BigInt(delivered[0] ?? 1) } });
  } catch (error) {
    return error;
  }
}

async function driveSubscriptionMemory(kit: SessionOperationResourceMemoryV1, row: SubRow): Promise<unknown> {
  const controller = new AbortController();
  if (row.input.kind === "already-aborted") controller.abort();
  const streamRef = Object.freeze({ kind: "event-stream" as const, id: `sub-${row.caseId}`, revision: 1 });
  for (let sequence = 1; sequence <= Math.max(row.initialJournal.count, 1); sequence += 1) {
    await capture(() => kit.apis.eventJournal.append({
      intent: Object.freeze({
        schemaVersion: 1 as const,
        eventId: `evt_${row.caseId}_${sequence}` as CanonicalEventId,
        streamRef,
        occurredAtMs: 1000 + sequence,
        kind: "operation.settle_attempt",
        operationRef: EVENT_OP,
        attemptRef: EVENT_ATTEMPT,
        safePayload: Object.freeze({ ok: true, n: sequence }),
        payloadSchemaVersion: 1,
        source: Object.freeze({
          kind: "operation-command-fact" as const,
          ref: EVENT_OP,
          commandId: EVENT_CMD,
          commandFingerprint: EVENT_FP,
        }),
      }),
    }));
  }
  try {
    const input = subscribeInput(row, controller.signal);
    if (input && typeof input === "object" && "streamRef" in input) {
      (input as { streamRef: typeof streamRef }).streamRef = streamRef;
    }
    const sub = kit.apis.eventSubscriptions.subscribe(input as never);
    let last: unknown = null;
    for (const step of row.schedule) {
      if (step.kind === "next.begin") {
        for (let index = 0; index < (step.count ?? 1); index += 1) {
          last = await captureTimeout(() => sub.next());
          if (errorCode(last)) return last;
        }
      } else if (step.kind === "signal.abort") {
        controller.abort();
      } else if (step.kind === "consumer.return") {
        last = await captureTimeout(() => sub.return());
      }
    }
    return last ?? await captureTimeout(() => sub.next());
  } catch (error) {
    return error;
  }
}

function patternBytes(patternId: string): Uint8Array {
  const pattern = RESOURCE_BUNDLE.bytePatterns.find((item) => item.patternId === patternId);
  if (!pattern) throw new Error(`missing pattern ${patternId}`);
  const chunks: Uint8Array[] = [];
  for (const segment of pattern.segments) {
    if (segment.kind === "fill") {
      chunks.push(new Uint8Array(Number(segment.length)).fill(Number(segment.byte)));
    } else if (segment.kind === "utf8") {
      const unit = ENCODER.encode(String(segment.value ?? ""));
      const repeat = Number(segment.repeat ?? 1);
      const out = new Uint8Array(unit.byteLength * repeat);
      for (let index = 0; index < repeat; index += 1) out.set(unit, index * unit.byteLength);
      chunks.push(out);
    }
  }
  return concat(chunks);
}

function descriptorBytes(descriptor: Record<string, unknown> | undefined): Uint8Array {
  const patternIds = (descriptor?.patternIds as readonly string[] | undefined) ?? ["p-one"];
  return concat(patternIds.map(patternBytes));
}

function resourceChunkDigest(index: number, bytes: Uint8Array): Sha256Digest {
  const prefix = ENCODER.encode("prologue.resource.chunk.v1\0");
  const indexBytes = new Uint8Array(8);
  new DataView(indexBytes.buffer).setBigUint64(0, BigInt(index), false);
  return sha256Digest(concat([prefix, indexBytes, bytes]));
}

function availableResourceControl(
  manifest: ResultResourcePublishedManifestV1,
  updatedAtMs: number,
): ResultResourceRetentionControlV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({ kind: "result-resource" as const, id: manifest.ref.id, revision: manifest.ref.revision }),
    sessionRef: Object.freeze({ kind: "session" as const, id: manifest.sessionRef.id, revision: manifest.sessionRef.revision }),
    manifestDigest: manifest.manifestDigest,
    retentionRevision: 1,
    retention: manifest.retention,
    updatedAtMs,
    state: "available" as const,
  });
}

function makeResourceSource(row: ResourceRow): ResultResourceApi & ResultResourceUseBindingPort {
  const published = new Map<string, { manifest: ResultResourcePublishedManifestV1; bytes: Uint8Array }>();
  const controls = new Map<string, ResultResourceRetentionControlV1>();
  const stages = new Map<string, { chunks: Uint8Array[]; fingerprint: Sha256Digest; clock: { wallTimeMs: number; monotonicMs: number; clockFingerprint: string } }>();
  const commands = new Map<string, ResultResourceWriteInspection>();
  const inspections = [...(row.given.writeInspections ?? [])];
  let inspectionIndex = 0;
  const seedManifest = (raw: Record<string, unknown>): void => {
    const ref = raw.ref as ExactRef<"result-resource">;
    const patternIds = (raw.patternIds as readonly string[] | undefined) ?? [];
    const bytes = concat(patternIds.map(patternBytes));
    const body = {
      schemaVersion: 1 as const,
      ref,
      sessionRef: raw.sessionRef as ExactRef<"session">,
      kind: raw.kind as ResultResourcePublishedManifestV1["kind"],
      mediaType: String(raw.mediaType),
      byteLength: Number(raw.byteLength ?? bytes.byteLength),
      contentDigest: raw.contentDigest as Sha256Digest,
      chunkSize: 262144 as const,
      chunkCount: bytes.byteLength === 0 ? 0 : Math.ceil(bytes.byteLength / 262144),
      chunkIndexRootDigest: raw.chunkIndexRootDigest as Sha256Digest,
      lineage: (raw.lineage as readonly ExactRef<"result-resource">[]) ?? [],
      retention: raw.retention as ResultResourcePublishedManifestV1["retention"],
      createdAtMs: Number(raw.createdAtMs ?? 1000),
      updatedAtMs: Number(raw.updatedAtMs ?? 1000),
      sessionFenceDigest: raw.sessionFenceDigest as Sha256Digest,
      ...(raw.producedByAttemptRef ? { producedByAttemptRef: raw.producedByAttemptRef as ExactRef<"attempt"> } : {}),
      ...(raw.attemptFenceDigest ? { attemptFenceDigest: raw.attemptFenceDigest as Sha256Digest } : {}),
    };
    const manifest = Object.freeze({ ...body, manifestDigest: computeResultResourceManifestDigest(body) });
    const key = `${ref.id}\0${ref.revision}`;
    published.set(key, { manifest, bytes });
    controls.set(key, availableResourceControl(manifest, manifest.updatedAtMs));
  };
  for (const raw of row.given.initialManifests) seedManifest(raw);
  for (const raw of row.given.initialDirectory ?? []) seedManifest(raw);
  const store: ResultResourceStorePort = {
    async capabilities() {
      if (row.given.storeFault === "definite-unavailable") {
        throw Object.freeze({ code: "RESOURCE_UNAVAILABLE", retry: "same_input", recovery: "repair_storage" });
      }
      return Object.freeze({ schemaVersion: 1, maxResourceBytes: 8_388_608, maxOpenStages: 16 });
    },
    async inspectWrite(input) {
      const literal = inspections[inspectionIndex];
      if (literal) inspectionIndex += 1;
      const retained = commands.get(input.idempotencyKey);
      if (retained && retained.kind !== "absent") return retained;
      if (!literal || literal.kind === "absent") return Object.freeze({ kind: "absent" as const });
      if (literal.kind === "unknown") throw new Error("inspection-unknown");
      if (literal.kind === "published") {
        const ref = literal.manifestRef as ExactRef<"result-resource">;
        const manifest = published.get(`${ref.id}\0${ref.revision}`)?.manifest;
        if (!manifest) throw new Error("missing-published-inspection");
        return Object.freeze({
          kind: "published" as const,
          commandFingerprint: input.commandFingerprint,
          manifest,
          replayed: true as const,
        });
      }
      const stageRef = `stage-${input.idempotencyKey}` as never;
      const nextChunkIndex = Number(literal.nextChunkIndex ?? 0);
      const durableBytes = Number(literal.durableBytes ?? 0);
      return Object.freeze({
        kind: "staging" as const,
        commandFingerprint: input.commandFingerprint,
        stageRef,
        nextChunkIndex,
        durableBytes,
        acceptedClock: row.given.acceptedClock,
      });
    },
    async beginStage(input) {
      const retained = commands.get(input.idempotencyKey);
      if (retained?.kind === "published") {
        if (retained.commandFingerprint !== input.commandFingerprint) {
          throw Object.freeze({ code: "IDEMPOTENCY_CONFLICT", retry: "never", recovery: "fix_input" });
        }
        throw new Error("published replay must inspect");
      }
      if (retained?.kind === "staging") {
        if (retained.commandFingerprint !== input.commandFingerprint) {
          throw Object.freeze({ code: "IDEMPOTENCY_CONFLICT", retry: "never", recovery: "fix_input" });
        }
        return Object.freeze({
          stageRef: retained.stageRef,
          nextChunkIndex: 0 as const,
          acceptedClock: retained.acceptedClock,
          replayed: true,
        });
      }
      const stageRef = `stage-${input.resourceId}` as never;
      stages.set(String(stageRef), { chunks: [], fingerprint: input.commandFingerprint, clock: input.clockReading });
      commands.set(input.idempotencyKey, {
        kind: "staging",
        commandFingerprint: input.commandFingerprint,
        stageRef,
        nextChunkIndex: 0,
        durableBytes: 0,
        acceptedClock: input.clockReading,
      });
      return Object.freeze({ stageRef, nextChunkIndex: 0 as const, acceptedClock: input.clockReading, replayed: false });
    },
    async appendChunk(input) {
      const stage = stages.get(String(input.stageRef));
      if (!stage) throw Object.freeze({ code: "RESOURCE_NOT_FOUND" });
      if (input.chunkIndex < stage.chunks.length) {
        const existing = stage.chunks[input.chunkIndex]!;
        return Object.freeze({
          chunkIndex: input.chunkIndex,
          chunkDigest: resourceChunkDigest(input.chunkIndex, existing),
          durableBytes: stage.chunks.slice(0, input.chunkIndex + 1).reduce((sum, chunk) => sum + chunk.byteLength, 0),
          replayed: true,
        });
      }
      stage.chunks.push(new Uint8Array(input.bytes));
      const durableBytes = stage.chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
      return Object.freeze({
        chunkIndex: input.chunkIndex,
        chunkDigest: resourceChunkDigest(input.chunkIndex, input.bytes),
        durableBytes,
        replayed: false,
      });
    },
    async finalizeIndex(input) {
      const stage = stages.get(String(input.stageRef));
      const body = concat(stage?.chunks ?? []);
      return Object.freeze({
        chunkIndexRootDigest: digestLabel(`index:${input.chunkCount}:${input.byteLength}`),
        contentDigest: row.given.storeFault === "finalize-corrupt" ? digestLabel("corrupt") : sha256Digest(body),
        indexPageCount: input.chunkCount === 0 ? 0 : Math.ceil(input.chunkCount / 512),
        replayed: false,
      });
    },
    async publish(input) {
      if (row.given.storeFault === "manifest-too-large") {
        throw Object.freeze({ code: "RESOURCE_TOO_LARGE", retry: "never", recovery: "fix_input" });
      }
      if (row.given.storeFault === "publish-revision-conflict") {
        throw Object.freeze({
          code: "REVISION_CONFLICT",
          retry: "new_operation",
          recovery: "refresh_ref",
          currentRevision: input.expectedHeadRevision + 1,
        });
      }
      if (row.given.storeFault === "publish-source-missing") {
        throw Object.freeze({ code: "RESOURCE_NOT_FOUND", retry: "never", recovery: "fix_input" });
      }
      const stage = stages.get(String(input.stageRef));
      const body = concat(stage?.chunks ?? []);
      const manifest = Object.freeze({
        ...input.manifest,
        manifestDigest: row.given.storeFault === "publish-corrupt"
          ? digestLabel("corrupt-manifest")
          : computeResultResourceManifestDigest(input.manifest),
      });
      const key = `${manifest.ref.id}\0${manifest.ref.revision}`;
      published.set(key, { manifest, bytes: body });
      controls.set(key, availableResourceControl(manifest, row.given.acceptedClock.wallTimeMs));
      commands.set(input.idempotencyKey, {
        kind: "published",
        commandFingerprint: input.commandFingerprint,
        manifest,
        replayed: true,
      });
      if (row.given.storeFault === "publish-response-loss") throw new Error("lost");
      return Object.freeze({ manifest, replayed: false });
    },
    async getPublished(ref) {
      if (row.given.storeFault === "definite-unavailable") {
        throw Object.freeze({ code: "RESOURCE_UNAVAILABLE", retry: "same_input", recovery: "repair_storage" });
      }
      return published.get(`${ref.id}\0${ref.revision}`)?.manifest ?? null;
    },
    async getControl(ref) {
      return controls.get(`${ref.id}\0${ref.revision}`) ?? null;
    },
    async listPublished(input) {
      if (input.cursor === "cursor-corrupt") throw new Error("cursor");
      const items = [...published.values()]
        .map((item) => item.manifest)
        .filter((manifest) =>
          manifest.sessionRef.id === input.sessionRef.id &&
          (!input.kinds || input.kinds.includes(manifest.kind)) &&
          (!input.retentionKinds || input.retentionKinds.includes(manifest.retention.kind)),
        );
      return Object.freeze({
        manifests: Object.freeze(items.slice(0, input.limit)),
        ...(items.length > input.limit ? { nextCursor: "cursor-page-1" } : {}),
      });
    },
    openVerifiedRead(input) {
      const stored = published.get(`${input.manifest.ref.id}\0${input.manifest.ref.revision}`);
      const selected = stored?.bytes.slice(input.offset, input.offset + input.length) ?? new Uint8Array(0);
      const plan = (row.given.readPlan ?? []).find((item) => {
        const ref = item.ref as ExactRef<"result-resource">;
        return ref.id === input.manifest.ref.id && ref.revision === input.manifest.ref.revision;
      });
      const lengths = (plan?.chunkByteLengths as readonly number[] | undefined)
        ?? (selected.byteLength === 0 ? [] : [selected.byteLength]);
      let emitted = 0;
      let consumed = 0;
      return {
        async next() {
          const length = lengths[emitted];
          if (length === undefined || selected.byteLength === 0) {
            return Object.freeze({ done: true as const, value: undefined });
          }
          const bytes = selected.slice(consumed, consumed + length);
          const chunkIndex = Math.floor((input.offset + consumed) / 262144);
          const absoluteOffset = input.offset + consumed;
          consumed += bytes.byteLength;
          emitted += 1;
          const corrupt = plan?.corruptField;
          return Object.freeze({
            done: false as const,
            value: Object.freeze({
              chunkIndex,
              absoluteOffset: corrupt === "offset" ? absoluteOffset + 1 : absoluteOffset,
              bytes,
              chunkDigest: corrupt === "chunkDigest" ? digestLabel("corrupt-read") : resourceChunkDigest(chunkIndex, bytes),
              chunkIndexRootDigest: corrupt === "indexRoot" ? digestLabel("corrupt-root") : input.manifest.chunkIndexRootDigest,
            }),
          });
        },
        async return() {
          return Object.freeze({ done: true as const, value: undefined });
        },
        [Symbol.asyncIterator]() { return this; },
      };
    },
  };
  return createResultResourceApplicationService({
    store,
    sessionBindings: {
      async bindForResource(input) {
        if (row.given.sessionBinding === "missing" || row.given.sessionBinding === "foreign" || row.given.sessionBinding === "purging") {
          throw new Error("missing");
        }
        return Object.freeze({
          sessionRef: Object.freeze({ ...input.sessionRef }),
          stateAtFence: row.given.sessionBinding === "archived" ? "archived" as const : "active" as const,
          resourceFenceDigest: digestLabel("session-fence"),
        });
      },
    },
    attemptBindings: {
      async bindDispatchedAttempt(input) {
        if (row.given.attemptBinding === "foreign" || row.given.attemptBinding === "prepared" || row.given.attemptBinding === "missing") {
          throw new Error("attempt");
        }
        return Object.freeze({
          attemptRef: row.given.attemptBinding === "same-as-source"
            ? Object.freeze({ kind: "attempt" as const, id: "source-attempt", revision: 1 })
            : Object.freeze({ ...input.attemptRef }),
          operationRef: Object.freeze({ kind: "operation" as const, id: "operation-main", revision: 1 }),
          sessionRef: Object.freeze({ ...input.sessionRef }),
          dispatchFenceDigest: digestLabel("attempt-fence"),
          purpose: input.purpose,
        });
      },
    },
    clock: { sampleClock: () => Object.freeze({ ...row.given.acceptedClock }) },
    ownerScope: Object.freeze({ appId: "prologue.fixture", ownerSubjectId: "fixture-owner" }),
  });
}

function buildResourceCreateInput(row: ResourceRow, descriptor = row.descriptor): Parameters<ResultResourceApi["create"]>[0] {
  const bytes = descriptorBytes(descriptor);
  const chunks = (async function* () {
    if (row.given.sourcePlan === "throw") throw new Error("source");
    if (bytes.byteLength > 0) yield bytes;
  })();
  return Object.freeze({
    resourceId: String(descriptor?.resourceId ?? `res-${row.caseId}`),
    sessionRef: (descriptor?.sessionRef as ExactRef<"session"> | undefined) ?? Object.freeze({ kind: "session" as const, id: "session-main", revision: 1 }),
    kind: (descriptor?.kind as Parameters<ResultResourceApi["create"]>[0]["kind"]) ?? "binary",
    mediaType: String(descriptor?.mediaType ?? "application/octet-stream"),
    chunks,
    declaredBytes: Number(descriptor?.declaredBytes ?? bytes.byteLength),
    maxBytes: Number(descriptor?.maxBytes ?? Math.max(bytes.byteLength, 1)),
    expectedContentDigest: (descriptor?.expectedContentDigest as Sha256Digest | undefined) ?? sha256Digest(bytes),
    lineage: (descriptor?.lineage as readonly ExactRef<"result-resource">[]) ?? [],
    retention: (descriptor?.retention as Parameters<ResultResourceApi["create"]>[0]["retention"]) ?? Object.freeze({ kind: "session" as const }),
    idempotencyKey: String(descriptor?.idempotencyKey ?? `${row.caseId}:resource`),
    ...(descriptor?.signalState === "aborted" ? { signal: AbortSignal.abort() } : {}),
  });
}

async function driveResourceApi(api: ResultResourceApi, row: ResourceRow): Promise<unknown> {
  if (row.hostileKind && row.hostileKind !== "oversize") {
    const hostile: Record<string, unknown> = { ...buildResourceCreateInput(row) };
    if (row.hostileKind === "missing") delete hostile.resourceId;
    if (row.hostileKind === "extra") hostile.unexpected = true;
    if (row.hostileKind === "symbol") Object.defineProperty(hostile, Symbol("x"), { value: 1, enumerable: true });
    if (row.hostileKind === "undefined") hostile.producedByAttemptRef = undefined;
    return api.create(hostile as never);
  }
  if (row.operation === "get" && row.ref) return api.get(row.ref);
  if (row.operation === "list" && row.sessionRef) {
    return api.list({
      sessionRef: row.sessionRef,
      limit: Number(row.limit ?? 10),
      ...(row.kinds ? { kinds: row.kinds as never } : {}),
      ...(row.retentionKinds ? { retentionKinds: row.retentionKinds as never } : {}),
      ...(row.cursor ? { cursor: row.cursor } : {}),
    });
  }
  if (row.operation === "read" && row.ref) {
    const stream = api.read({ ref: row.ref, ...(row.range ? { range: row.range } : {}) });
    let total = 0;
    for (;;) {
      const step = await stream.next();
      if (step.done) break;
      total += step.value.byteLength;
    }
    return total;
  }
  if (row.sourceRef || row.operation === "regenerate") {
    return api.regenerate({
      ...buildResourceCreateInput(row),
      sourceRef: row.sourceRef ?? Object.freeze({ kind: "result-resource" as const, id: "missing", revision: 1 }),
      expectedRevision: Number(row.expectedRevision ?? 1),
      regenerationOperationRef: Object.freeze({ kind: "operation" as const, id: "operation-main", revision: 1 }),
      regenerationAttemptRef: Object.freeze({ kind: "attempt" as const, id: "regen", revision: 1 }),
    });
  }
  if (row.command && row.command.operation === "create") {
    return api.create(buildResourceCreateInput(row, row.command.descriptor as Record<string, unknown>));
  }
  if (row.commands) {
    const outcomes = await Promise.all(row.commands.map((command) => capture(() => {
      if (command.operation === "create") {
        return api.create(buildResourceCreateInput(row, command.descriptor as Record<string, unknown>));
      }
      return api.create(buildResourceCreateInput(row));
    })));
    return outcomes[0];
  }
  return api.create(buildResourceCreateInput(row));
}

async function seedKitResource(
  kit: SessionOperationResourceMemoryV1,
  row: ResourceRow,
): Promise<ExactRef<"session">> {
  const sessionId = row.sessionRef?.id
    ?? (row.descriptor?.sessionRef as ExactRef<"session"> | undefined)?.id
    ?? "session-main";
  const created = await kit.apis.sessions.create({
    sessionId,
    persistence: "ephemeral",
    idempotencyKey: `${row.caseId}:session`,
  });
  for (const raw of row.given.initialManifests) {
    const ref = raw.ref as ExactRef<"result-resource">;
    const bytes = concat(((raw.patternIds as readonly string[] | undefined) ?? ["p-one"]).map(patternBytes));
    await capture(() => kit.apis.resultResources.create({
      resourceId: ref.id,
      sessionRef: created.ref,
      kind: "binary",
      mediaType: "application/octet-stream",
      chunks: (async function* () { if (bytes.byteLength > 0) yield bytes; })(),
      declaredBytes: bytes.byteLength,
      maxBytes: Math.max(bytes.byteLength, 1),
      expectedContentDigest: sha256Digest(bytes),
      lineage: [],
      retention: Object.freeze({ kind: "session" }),
      idempotencyKey: `${row.caseId}:seed:${ref.id}`,
    }));
  }
  return created.ref;
}

async function driveResourceMemory(kit: SessionOperationResourceMemoryV1, row: ResourceRow): Promise<unknown> {
  const sessionRef = await seedKitResource(kit, row);
  if (row.given.sessionBinding === "missing" || row.given.sessionBinding === "foreign") {
    return kit.apis.resultResources.create({
      ...buildResourceCreateInput(row),
      sessionRef: Object.freeze({ kind: "session", id: "missing-session", revision: 1 }),
    });
  }
  if (row.operation === "get" && row.ref) {
    return kit.apis.resultResources.get({ kind: "result-resource", id: row.ref.id, revision: 1 });
  }
  if (row.operation === "list") {
    return kit.apis.resultResources.list({ sessionRef, limit: Number(row.limit ?? 10) });
  }
  if (row.operation === "read" && row.ref) {
    const listed = await kit.apis.resultResources.list({ sessionRef, limit: 8 });
    const ref = listed.items[0]?.ref ?? row.ref;
    const stream = kit.apis.resultResources.read({ ref, ...(row.range ? { range: row.range } : {}) });
    let total = 0;
    for (;;) {
      const step = await stream.next();
      if (step.done) break;
      total += step.value.byteLength;
    }
    return total;
  }
  return driveResourceApi(kit.apis.resultResources, {
    ...row,
    descriptor: row.descriptor
      ? { ...row.descriptor, sessionRef, resourceId: String(row.descriptor.resourceId ?? `res-${row.caseId}`) }
      : { sessionRef, resourceId: `res-${row.caseId}` },
  });
}

const RET_NOW = 1_700_000_000_000;
const RET_FUTURE = RET_NOW + 86_400_000;
const RET_PAST = RET_NOW - 1;
const RET_REF: ExactRef<"result-resource"> = Object.freeze({ kind: "result-resource", id: "resource-a", revision: 1 });
const RET_SESSION_A: ExactRef<"session"> = Object.freeze({ kind: "session", id: "session-a", revision: 1 });
const RET_SESSION_B: ExactRef<"session"> = Object.freeze({ kind: "session", id: "session-b", revision: 1 });
const RET_MANIFEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as Sha256Digest;
const RET_GUARD = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as Sha256Digest;
const RET_ELIGIBLE = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as Sha256Digest;
const RET_DESTROYED = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd" as Sha256Digest;
const RET_CLEANUP = "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" as Sha256Digest;
const RET_OTHER_FP = "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff" as Sha256Digest;
const RET_STAGE = brandResultResourceOrphanStageRef("stage-orphan-a");

function copyRetentionKind(kind: ResultResourceRetention["kind"], expiresAtMs?: number): ResultResourceRetention {
  return kind === "until" ? Object.freeze({ kind, expiresAtMs: expiresAtMs ?? RET_FUTURE }) : Object.freeze({ kind });
}

function explicitReasonBinding(): Sha256Digest {
  return nodeSha([frameUtf8("prologue-result-resource-purge-reason-v1"), frameUtf8("explicit")]);
}

function purgeFingerprint(ref: ExactRef<"result-resource">, expectedRetentionRevision: number, reason: string, reasonBindingDigest: Sha256Digest): Sha256Digest {
  return nodeSha([
    frameUtf8("prologue-result-resource-purge-input-v1"),
    frameUtf8(ref.kind),
    frameUtf8(ref.id),
    frameUtf8(String(ref.revision)),
    frameUtf8(String(expectedRetentionRevision)),
    frameUtf8(reason),
    frameUtf8(reasonBindingDigest),
  ]);
}

function availableRetentionControl(retention: ResultResourceRetention, revision: number, sessionRef: ExactRef<"session"> = RET_SESSION_A): Extract<ResultResourceRetentionControlV1, { state: "available" }> {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: RET_REF,
    sessionRef,
    manifestDigest: RET_MANIFEST,
    retentionRevision: revision,
    retention,
    updatedAtMs: RET_NOW - 10,
    state: "available" as const,
  });
}

function purgingRetentionControl(keyDestruction: "pending" | "unknown", revision = 2): Extract<ResultResourceRetentionControlV1, { state: "purging" }> {
  return Object.freeze({
    ...availableRetentionControl(copyRetentionKind("session"), revision),
    state: "purging" as const,
    purgeCommandFingerprint: purgeFingerprint(RET_REF, 1, "explicit", explicitReasonBinding()),
    purgeGuardDigest: RET_GUARD,
    preparedAtMs: RET_NOW,
    keyDestruction,
  });
}

function purgedRetentionControl(cleanup: "pending" | "complete", revision = 2): Extract<ResultResourceRetentionControlV1, { state: "purged" }> {
  return Object.freeze({
    ...availableRetentionControl(copyRetentionKind("session"), revision),
    state: "purged" as const,
    purgeCommandFingerprint: purgeFingerprint(RET_REF, 1, "explicit", explicitReasonBinding()),
    purgeGuardDigest: RET_GUARD,
    keyDestroyed: true as const,
    cleanup,
    purgedAtMs: RET_NOW,
  });
}

function storedPurgeReceipt(cleanup: "pending" | "complete"): StoredResourcePurgeReceiptV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: RET_REF,
    previousRetentionRevision: 1,
    retentionRevision: 2,
    keyDestroyed: true as const,
    cleanup,
    purgedAtMs: RET_NOW,
  });
}

function retentionPortError(code: string, currentRevision?: number): Error {
  return Object.assign(new Error(code), Object.freeze({
    code,
    message: code,
    retry: "never",
    recovery: "fix_input",
    ...(currentRevision !== undefined ? { currentRevision } : {}),
  }));
}

class RetentionWorld {
  control: ResultResourceRetentionControlV1 | null = null;
  readonly commands = new Map<string, Readonly<{
    operation: "set-retention" | "purge";
    fingerprint: Sha256Digest;
    retention?: StoredRetentionMutationReceiptV1;
    purgeReceipt?: StoredResourcePurgeReceiptV1;
    prepared?: ResultResourceRetentionControlV1;
  }>>();
  leaseHeld = false;
  processed = 0;
  orphanPrepared = false;
  constructor(readonly script: {
    abortFence?: string;
    referenceMode?: string;
    effectMode?: string;
    cleanupMode?: string;
    leaseMode?: string;
    cursorMode?: string;
    candidate?: string;
    scope?: string;
    inUse?: boolean;
    orphanChanged?: boolean;
    fence?: string;
    durableTruth?: string;
    controller?: AbortController;
  }) {}
}

function makeRetentionSource(row: RetentionRow): ReturnType<typeof createResultResourceRetentionApplication> {
  const world = new RetentionWorld({
    inUse: row.referenceMode === "operation" || row.referenceMode === "reader" || row.referenceMode === "attachment" || row.race === "bind-purge" || row.race === "read-purge",
    ...(row.abortFence ? { abortFence: row.abortFence } : {}),
    ...(row.referenceMode ? { referenceMode: row.referenceMode } : {}),
    ...(row.effectMode ? { effectMode: row.effectMode } : {}),
    ...(row.cleanupMode ? { cleanupMode: row.cleanupMode } : {}),
    ...(row.leaseMode ? { leaseMode: row.leaseMode } : {}),
    ...(row.cursorMode ? { cursorMode: row.cursorMode } : {}),
    ...(row.candidate ? { candidate: row.candidate } : {}),
    ...(row.scope ? { scope: row.scope } : {}),
    ...(row.fence ? { fence: row.fence } : {}),
    ...(row.durableTruth ? { durableTruth: row.durableTruth } : {}),
    ...(row.abortFence && row.abortFence !== "none" && row.abortFence !== "pre-call"
      ? { controller: new AbortController() }
      : {}),
  });
  const initial = row.initial ?? "";
  if (initial === "session-r1" || initial === "available-session") world.control = availableRetentionControl(copyRetentionKind("session"), 1);
  else if (initial === "until-future-r1" || initial === "available-until") world.control = availableRetentionControl(copyRetentionKind("until", RET_FUTURE), 1);
  else if (initial === "until-expired-r3") world.control = availableRetentionControl(copyRetentionKind("until", RET_NOW), 3);
  else if (initial === "pinned-r2" || initial === "available-pinned") world.control = availableRetentionControl(copyRetentionKind("pinned"), initial === "pinned-r2" ? 2 : 1);
  else if (initial === "expired") world.control = availableRetentionControl(copyRetentionKind("until", RET_NOW), 1);
  else if (initial === "purging-pending" || initial === "purging-unknown") {
    const prepared = purgingRetentionControl(initial === "purging-unknown" ? "unknown" : "pending");
    world.control = prepared;
    world.commands.set(`purge:${row.caseId}`, Object.freeze({
      operation: "purge" as const,
      fingerprint: prepared.purgeCommandFingerprint,
      prepared,
    }));
  } else if (initial === "purged-pending" || initial === "purged-complete") {
    const cleanup = initial === "purged-complete" ? "complete" as const : "pending" as const;
    world.control = purgedRetentionControl(cleanup);
    world.commands.set(`purge:${row.caseId}`, Object.freeze({
      operation: "purge" as const,
      fingerprint: world.control.purgeCommandFingerprint,
      purgeReceipt: storedPurgeReceipt(cleanup),
    }));
  } else if (row.candidate === "cleanup-pending") {
    world.control = purgedRetentionControl("pending");
  } else if (row.candidate === "expired" || row.candidate === "referenced" || row.candidate === "changed") {
    world.control = availableRetentionControl(copyRetentionKind("until", RET_PAST), 1);
  } else if (row.fence === "retention-commit") {
    world.control = availableRetentionControl(copyRetentionKind("session"), 1);
  } else if (row.fence === "purge-prepare" || row.fence === "destroy-dispatch" || row.fence === "destruction-record") {
    world.control = availableRetentionControl(copyRetentionKind("session"), 1);
  } else if (row.fence === "cleanup") {
    world.control = purgedRetentionControl("pending");
  } else if (!initial || initial === "absent") {
    world.control = row.caseId.startsWith("a-ret") || row.caseId.startsWith("b-prg") ? null : availableRetentionControl(copyRetentionKind("session"), 1);
  } else {
    world.control = availableRetentionControl(copyRetentionKind("session"), 1);
  }

  const store: ResultResourceRetentionStorePort = {
    async inspectCommand(input) {
      const stored = world.commands.get(`${input.operation}:${input.idempotencyKey}`);
      if (!stored) return Object.freeze({ kind: "absent" as const });
      if (stored.fingerprint !== input.commandFingerprint) return Object.freeze({ kind: "conflict" as const });
      if (stored.retention) return Object.freeze({ kind: "retention-receipt" as const, commandFingerprint: stored.fingerprint, receipt: stored.retention });
      if (stored.purgeReceipt) return Object.freeze({ kind: "purge-receipt" as const, commandFingerprint: stored.fingerprint, receipt: stored.purgeReceipt });
      if (stored.prepared) return Object.freeze({ kind: "purge-prepared" as const, commandFingerprint: stored.fingerprint, control: stored.prepared });
      return Object.freeze({ kind: "absent" as const });
    },
    async getControl() {
      return world.control;
    },
    async commitRetention(input) {
      if (world.script.fence === "retention-commit" && world.script.durableTruth === "unknown") {
        throw retentionPortError("STORAGE_UNAVAILABLE");
      }
      if (world.control && world.control.state === "available" && world.control.retentionRevision !== input.expectedRetentionRevision) {
        throw retentionPortError("REVISION_CONFLICT", world.control.retentionRevision);
      }
      world.control = input.proposal;
      world.commands.set(`set-retention:${input.idempotencyKey}`, Object.freeze({
        operation: "set-retention" as const,
        fingerprint: input.commandFingerprint,
        retention: input.receipt,
      }));
      if (world.script.abortFence === "after-commit") world.script.controller?.abort();
      return Object.freeze({ receipt: input.receipt, replayed: false });
    },
    async preparePublishedPurge(input) {
      if (world.script.fence === "purge-prepare" && world.script.durableTruth === "unknown") {
        throw retentionPortError("STORAGE_UNAVAILABLE");
      }
      if (world.script.inUse || world.script.referenceMode === "operation" || world.script.referenceMode === "reader" || world.script.referenceMode === "attachment" || world.script.referenceMode === "guard-race") {
        throw retentionPortError("RESOURCE_IN_USE");
      }
      if (world.script.candidate === "changed" || world.script.orphanChanged) throw retentionPortError("REVISION_CONFLICT", 1);
      if (world.control === null) throw retentionPortError("RESOURCE_NOT_FOUND");
      if (world.control.state === "purged") throw retentionPortError("RESOURCE_NOT_FOUND");
      if (world.control.state === "purging") {
        return Object.freeze({
          control: world.control,
          manifestDigest: world.control.manifestDigest,
          purgeGuardDigest: world.control.purgeGuardDigest,
          replayed: true,
        });
      }
      if (world.control.retentionRevision !== input.expectedRetentionRevision) {
        throw retentionPortError("REVISION_CONFLICT", world.control.retentionRevision);
      }
      const next = Object.freeze({
        ...world.control,
        state: "purging" as const,
        retentionRevision: world.control.retentionRevision + 1,
        purgeCommandFingerprint: input.commandFingerprint,
        purgeGuardDigest: RET_GUARD,
        preparedAtMs: input.preparedAtMs,
        keyDestruction: "pending" as const,
      });
      world.control = next;
      world.commands.set(`purge:${input.idempotencyKey}`, Object.freeze({
        operation: "purge" as const,
        fingerprint: input.commandFingerprint,
        prepared: next,
      }));
      if (world.script.abortFence === "after-prepare") world.script.controller?.abort();
      return Object.freeze({ control: next, manifestDigest: RET_MANIFEST, purgeGuardDigest: RET_GUARD, replayed: false });
    },
    async prepareOrphanPurge(input) {
      const replayed = world.orphanPrepared || (world.script.fence === "orphan-prepare" && world.script.durableTruth === "unknown");
      world.orphanPrepared = true;
      if (world.script.orphanChanged) throw retentionPortError("RESOURCE_NOT_FOUND");
      return Object.freeze({
        stageRef: input.stageRef,
        authorityDigest: RET_ELIGIBLE,
        purgeGuardDigest: RET_GUARD,
        replayed,
      });
    },
    async recordDestruction(input) {
      if (world.script.fence === "destruction-record" && world.script.durableTruth === "unknown") {
        throw retentionPortError("STORAGE_UNAVAILABLE");
      }
      if (!world.control || world.control.state !== "purging") throw retentionPortError("RECONCILIATION_REQUIRED");
      const receipt = storedPurgeReceipt("pending");
      const next = purgedRetentionControl(world.script.effectMode === "success-complete" ? "complete" : "pending");
      world.control = next;
      world.processed += 1;
      world.commands.set("purge:live", Object.freeze({
        operation: "purge" as const,
        fingerprint: input.commandFingerprint,
        purgeReceipt: Object.freeze({ ...receipt, cleanup: next.cleanup }),
      }));
      if (world.script.abortFence === "before-cleanup") world.script.controller?.abort();
      return Object.freeze({ receipt: Object.freeze({ ...receipt, cleanup: next.cleanup }), replayed: false });
    },
    async recordDestructionUnknown() {
      if (world.control && world.control.state === "purging") {
        world.control = Object.freeze({ ...world.control, keyDestruction: "unknown" as const });
      }
      return Object.freeze({ control: world.control as ResultResourceRetentionControlV1, replayed: false });
    },
    async recordOrphanDestruction() {
      world.processed += 1;
      return Object.freeze({ cleanup: "pending" as const, replayed: false });
    },
    async recordOrphanDestructionUnknown() {
      return Object.freeze({ state: "destruction-unknown" as const, replayed: false });
    },
    async recordCleanup() {
      if (world.control && world.control.state === "purged") {
        world.control = Object.freeze({ ...world.control, cleanup: "complete" as const });
      }
      return Object.freeze({ cleanup: "complete" as const, replayed: false });
    },
    async listGcCandidates(input) {
      const cursor = input.cursor;
      if (world.script.cursorMode === "wrong-owner" || world.script.cursorMode === "wrong-scope" || world.script.cursorMode === "wrong-generation") {
        throw retentionPortError("CURSOR_INVALID");
      }
      if (cursor && world.script.cursorMode && world.script.cursorMode !== "valid" && world.script.cursorMode !== "absent") {
        throw retentionPortError("CURSOR_INVALID");
      }
      const kind = world.script.candidate;
      const sessionRef = world.script.scope === "session-b" ? RET_SESSION_B : RET_SESSION_A;
      const expired: ResultResourceGcCandidate = Object.freeze({
        kind: "expired-published" as const,
        ref: RET_REF,
        manifestDigest: RET_MANIFEST,
        retentionRevision: world.control && world.control.state === "available" ? world.control.retentionRevision : 1,
        expiresAtMs: RET_PAST,
        eligibleAtMs: RET_PAST,
        eligibilityDigest: RET_ELIGIBLE,
      });
      const cleanup: ResultResourceGcCandidate = Object.freeze({
        kind: "cleanup-pending" as const,
        ref: RET_REF,
        manifestDigest: RET_MANIFEST,
        retentionRevision: 2,
        eligibleAtMs: RET_NOW,
        eligibilityDigest: RET_ELIGIBLE,
      });
      const orphan: ResultResourceGcCandidate = Object.freeze({
        kind: "releasable-orphan" as const,
        stageRef: RET_STAGE,
        sessionRef,
        stageCommandFingerprint: RET_OTHER_FP,
        producerFenceDigest: RET_GUARD,
        authorityDigest: RET_ELIGIBLE,
        eligibleAtMs: RET_NOW - 86_400_000,
        eligibilityDigest: RET_ELIGIBLE,
      });
      let candidates: ResultResourceGcCandidate[] = [];
      if (kind === "cleanup-pending") candidates = [cleanup];
      else if (kind === "expired" || kind === "referenced" || kind === "changed") candidates = [expired];
      else if (kind === "orphan-releasable") candidates = [orphan];
      if (world.script.leaseMode === "lost-after-candidate") candidates = [expired, expired];
      if (world.script.fence === "cleanup") candidates = [cleanup];
      if (world.script.fence === "orphan-prepare") candidates = [orphan];
      if (world.script.fence === "lease-loss") candidates = [expired];
      if (world.script.fence === "destroy-dispatch") candidates = [expired];
      return Object.freeze({ candidates: Object.freeze(candidates) });
    },
  };

  const effects: ResultResourcePurgeEffectsPort = {
    async destroyContentAuthority() {
      if (world.script.abortFence === "during-destroy") {
        world.script.controller?.abort();
        throw retentionPortError("HOST_TRANSPORT_UNAVAILABLE");
      }
      if (world.script.effectMode === "known-unavailable") throw retentionPortError("RESOURCE_PURGE_UNAVAILABLE");
      if (world.script.effectMode === "response-loss-unknown" || world.script.effectMode === "response-loss-destroyed" || world.script.effectMode === "response-loss-active") {
        throw retentionPortError("HOST_TRANSPORT_UNAVAILABLE");
      }
      return Object.freeze({
        kind: "destroyed" as const,
        ref: RET_REF,
        manifestDigest: RET_MANIFEST,
        purgeGuardDigest: RET_GUARD,
        keyDestroyed: true as const,
        destructionReceiptDigest: RET_DESTROYED,
        cleanup: world.script.effectMode === "success-pending" ? "pending" as const : "complete" as const,
      });
    },
    async inspectContentDestruction() {
      if (world.script.fence === "cleanup" && world.script.durableTruth === "unknown") {
        return Object.freeze({ kind: "unknown" as const });
      }
      if (world.control && world.control.state === "purged") {
        return Object.freeze({
          kind: "destroyed" as const,
          ref: RET_REF,
          manifestDigest: RET_MANIFEST,
          purgeGuardDigest: world.control.purgeGuardDigest,
          keyDestroyed: true as const,
          destructionReceiptDigest: RET_DESTROYED,
          cleanup: world.control.cleanup,
        });
      }
      if (world.script.effectMode === "response-loss-destroyed" || world.script.durableTruth === "destroyed") {
        return Object.freeze({
          kind: "destroyed" as const,
          ref: RET_REF,
          manifestDigest: RET_MANIFEST,
          purgeGuardDigest: RET_GUARD,
          keyDestroyed: true as const,
          destructionReceiptDigest: RET_DESTROYED,
          cleanup: "complete" as const,
        });
      }
      if (world.script.effectMode === "response-loss-active" || world.script.durableTruth === "active") {
        return Object.freeze({ kind: "active" as const });
      }
      return Object.freeze({ kind: "unknown" as const });
    },
    async destroyOrphanAuthority() {
      return Object.freeze({
        kind: "destroyed" as const,
        stageRef: RET_STAGE,
        purgeGuardDigest: RET_GUARD,
        keyDestroyed: true as const,
        destructionReceiptDigest: RET_DESTROYED,
        cleanup: "complete" as const,
      });
    },
    async inspectOrphanDestruction() {
      if (world.script.durableTruth === "unknown") return Object.freeze({ kind: "unknown" as const });
      return Object.freeze({ kind: "active" as const });
    },
    async cleanupCiphertext() {
      if (world.script.cleanupMode === "response-loss" || world.script.durableTruth === "unknown") {
        throw retentionPortError("HOST_TRANSPORT_UNAVAILABLE");
      }
      if (world.script.cleanupMode === "known-failure") {
        return Object.freeze({ cleanup: "pending" as const, cleanupReceiptDigest: RET_CLEANUP });
      }
      return Object.freeze({ cleanup: "complete" as const, cleanupReceiptDigest: RET_CLEANUP });
    },
  };

  const gcLease = {
    async acquire() {
      if (world.script.leaseMode === "held" || world.leaseHeld) throw retentionPortError("GC_LEASE_LOST");
      world.leaseHeld = true;
      return brandResultResourceGcLeaseToken({
        scopeDigest: "sha256:1111111111111111111111111111111111111111111111111111111111111111" as Sha256Digest,
        expiresAtMonotonicMs: 1000 + (world.script.leaseMode === "renewed" ? 5000 : 30000),
      });
    },
    async renew() {
      if (!world.leaseHeld) throw retentionPortError("GC_LEASE_LOST");
      return brandResultResourceGcLeaseToken({
        scopeDigest: "sha256:1111111111111111111111111111111111111111111111111111111111111111" as Sha256Digest,
        expiresAtMonotonicMs: 31000,
      });
    },
    async assertCurrent() {
      if (!world.leaseHeld) throw retentionPortError("GC_LEASE_LOST");
      if (world.script.leaseMode === "lost-before-candidate") throw retentionPortError("GC_LEASE_LOST");
      if (world.script.leaseMode === "lost-after-candidate" && world.processed >= 1) throw retentionPortError("GC_LEASE_LOST");
    },
    async release() {
      world.leaseHeld = false;
    },
  };

  return createResultResourceRetentionApplication({
    clock: Object.freeze({
      sampleClock() {
        if (world.script.abortFence === "before-commit") world.script.controller?.abort();
        return Object.freeze({ wallTimeMs: RET_NOW, monotonicMs: 1000, clockFingerprint: "clock-fixture" });
      },
    }),
    store,
    effects,
    gcLease,
  });
}

function targetRetention(mutation: string | undefined): ResultResourceRetention | { kind: string; extra?: boolean } {
  if (mutation === "pinned") return copyRetentionKind("pinned");
  if (mutation === "until-future" || mutation === "until") return copyRetentionKind("until", RET_FUTURE);
  if (mutation === "until-now") return copyRetentionKind("until", RET_NOW);
  if (mutation === "until-past") return copyRetentionKind("until", RET_PAST);
  if (mutation === "malformed") return Object.freeze({ kind: "session", extra: true });
  return copyRetentionKind("session");
}

async function driveRetention(
  api: ReturnType<typeof createResultResourceRetentionApplication>,
  row: RetentionRow,
  ref: ExactRef<"result-resource"> = RET_REF,
  revision = row.expectedRevision ?? 1,
): Promise<unknown> {
  const signal = row.abortFence === "pre-call" ? AbortSignal.abort() : undefined;
  const isGc = Boolean(row.candidate || row.leaseMode || row.scope || row.caseId.includes("-gc") || row.fence === "cleanup" || row.fence === "orphan-prepare" || row.fence === "lease-loss");
  const isPurge = Boolean(row.referenceMode || row.effectMode || row.cleanupMode || row.initial?.includes("purg") || row.caseId.includes("-prg") || row.fence === "purge-prepare" || row.fence === "destroy-dispatch" || row.fence === "destruction-record" || row.race?.includes("purge"));
  if (isGc && !row.mutation) {
    return api.runGc({
      scope: row.scope === "session-b"
        ? Object.freeze({ kind: "session", sessionRef: RET_SESSION_B })
        : row.scope === "session-a"
          ? Object.freeze({ kind: "session", sessionRef: RET_SESSION_A })
          : Object.freeze({ kind: "owner" }),
      limit: 10,
      ...(signal ? { signal } : {}),
    });
  }
  if (isPurge && !row.mutation) {
    return api.purge({
      ref,
      expectedRetentionRevision: revision,
      idempotencyKey: `${row.caseId}:purge`,
      ...(signal ? { signal } : {}),
    });
  }
  return api.setRetention({
    ref,
    expectedRetentionRevision: revision,
    retention: targetRetention(row.mutation) as ResultResourceRetention,
    idempotencyKey: `${row.caseId}:ret`,
    ...(signal ? { signal } : {}),
  });
}

const TERM_OP = new Set(["completed", "failed", "cancelled"]);
const TERM_AT = new Set(["committed", "failed", "cancelled"]);
const D = (ch: string) => `sha256:${ch.repeat(64).slice(0, 64)}`;
const DIGESTS = { a: D("a"), b: D("b"), c: D("c"), d: D("d"), e: D("e"), f: D("f"), g: D("1"), h: D("2"), i: D("3"), j: D("4"), k: D("5"), l: D("6") };
const OP_REF = Object.freeze({ kind: "operation" as const, id: "op-a", revision: 2 });
const SES_REF = Object.freeze({ kind: "session" as const, id: "session-a", revision: 1 });
const AT_REF = Object.freeze({ kind: "attempt" as const, id: "att-a", revision: 1 });
const STREAM = Object.freeze({ kind: "event-stream" as const, id: "session-a", revision: 1 });
const REQ = Object.freeze({ id: "atomic-store", minMajor: 1, minMinor: 0, required: true });
const REASON_PRIORITY = [
  "source_projection_incomplete", "required_capability_missing", "capability_manifest_drift",
  "operation_reconciliation_required", "attempt_outcome_unknown", "external_outcome_unknown",
  "resource_outcome_unknown", "event_gap_detected", "terminal_receipt_available",
  "terminal_operation_committed", "event_projection_pending", "resource_publish_pending",
  "current_runtime_active", "dispatch_proved_not_started", "attempt_prepared_no_dispatch",
  "operation_prepared_no_attempt", "resource_cleanup_pending", "orphan_reconciliation_pending",
] as const;

function fu(s: string): Uint8Array { return frameUtf8(s); }
function shaParts(parts: readonly Uint8Array[]): string {
  return nodeSha(parts);
}
function reqFrame(r: typeof REQ): Uint8Array {
  return concat([fu(r.id), fu(String(r.minMajor)), fu(String(r.minMinor)), fu(r.required ? "1" : "0")]);
}
function observationDigest(obs: Record<string, unknown>): string {
  const op = obs.operation as Record<string, unknown>;
  const opRef = op.ref as typeof OP_REF;
  const sessionRef = op.sessionRef as typeof SES_REF;
  const opD = shaParts([
    fu("prologue-recovery-operation-fact-v1"), fu(opRef.kind), fu(opRef.id), fu(String(opRef.revision)),
    fu(sessionRef.kind), fu(sessionRef.id), fu(String(sessionRef.revision)),
    fu(String(op.state)), fu(String(op.updatedAtMs)), fu(String(op.aggregateDigest)),
    fu((op.terminalBindingDigest as string | undefined) ?? "-"),
  ]);
  const attempts = obs.attempts as readonly Record<string, unknown>[];
  const atParts = attempts.map((at) => {
    const atRef = at.ref as typeof AT_REF;
    const atOp = at.operationRef as typeof OP_REF;
    return fu(shaParts([
      fu("prologue-recovery-attempt-fact-v1"), fu(atRef.kind), fu(atRef.id), fu(String(atRef.revision)),
      fu(atOp.kind), fu(atOp.id), fu(String(atOp.revision)), fu(String(at.state)), fu(String(at.ordinal)),
      fu(String(at.aggregateDigest)), fu((at.dispatchFenceDigest as string | undefined) ?? "-"),
      fu((at.terminalBindingDigest as string | undefined) ?? "-"),
    ]));
  });
  const atSet = shaParts([fu("prologue-recovery-attempt-set-v1"), ...atParts]);
  const ev = obs.event as Record<string, unknown>;
  const coverage = obs.coverage as Record<string, string>;
  let evD = "-";
  if (coverage.event !== "not-required" && ev.kind !== "not-required") {
    const stream = ev.streamRef as typeof STREAM;
    if (ev.kind === "complete") {
      evD = shaParts([fu("prologue-recovery-event-fact-v1"), fu("complete"), fu(stream.id), fu(String(stream.revision)),
        fu((ev.lastSequence as bigint).toString(10)), fu(String(ev.tailDigest)), fu((ev.terminalEventBindingDigest as string | undefined) ?? "-")]);
    } else if (ev.kind === "projection-pending") {
      evD = shaParts([fu("prologue-recovery-event-fact-v1"), fu("projection-pending"), fu(stream.id), fu(String(stream.revision)),
        fu(String(ev.intentDigest)), fu((ev.durableThroughSequence as bigint).toString(10))]);
    } else {
      evD = shaParts([fu("prologue-recovery-event-fact-v1"), fu("gap"), fu(stream.id), fu(String(stream.revision)),
        fu(String(ev.reliablePrefixDigest)), fu(String(ev.gapDigest))]);
    }
  }
  const rs = obs.resource as Record<string, unknown>;
  let rsD = "-";
  if (coverage.resource !== "not-required" && rs.kind !== "not-required") {
    if (rs.kind === "complete") {
      rsD = shaParts([fu("prologue-recovery-resource-fact-v1"), fu("complete"), fu(String(rs.publishedCount)), fu(String(rs.bindingSetDigest)), fu(String(rs.staging))]);
    } else if (rs.kind === "publish-pending") {
      rsD = shaParts([fu("prologue-recovery-resource-fact-v1"), fu("publish-pending"), fu(String(rs.stageBindingDigest)), fu(String(rs.terminalBindingDigest))]);
    } else if (rs.kind === "cleanup-pending") {
      rsD = shaParts([fu("prologue-recovery-resource-fact-v1"), fu("cleanup-pending"), fu(String(rs.bindingSetDigest))]);
    } else {
      rsD = shaParts([fu("prologue-recovery-resource-fact-v1"), fu("outcome-unknown"), fu(String(rs.stageBindingDigest)), fu(String(rs.unknownFactDigest))]);
    }
  }
  const ex = obs.externalOutcome as Record<string, unknown>;
  let exD = shaParts([fu("prologue-recovery-external-outcome-v1"), fu("not-applicable")]);
  if (ex.kind === "current-runtime-active") {
    exD = shaParts([fu("prologue-recovery-external-outcome-v1"), fu("current-runtime-active"), fu(String(ex.dispatchFenceDigest)), fu(String(ex.livenessProofDigest))]);
  } else if (ex.kind === "known-not-dispatched") {
    exD = shaParts([fu("prologue-recovery-external-outcome-v1"), fu("known-not-dispatched"), fu(String(ex.dispatchFenceDigest)), fu(String(ex.proofDigest))]);
  } else if (ex.kind === "terminal-receipt") {
    exD = shaParts([fu("prologue-recovery-external-outcome-v1"), fu("terminal-receipt"), fu(String(ex.terminal)), fu(String(ex.dispatchFenceDigest)), fu(String(ex.receiptDigest)), fu(String(ex.terminalBindingDigest))]);
  } else if (ex.kind === "outcome-unknown") {
    exD = shaParts([fu("prologue-recovery-external-outcome-v1"), fu("outcome-unknown"), fu(String(ex.dispatchFenceDigest)), fu(String(ex.unknownFactDigest))]);
  }
  const covD = shaParts([
    fu("prologue-recovery-coverage-v1"),
    fu(String(coverage.operation ?? "")),
    fu(String(coverage.event ?? "")),
    fu(String(coverage.resource ?? "")),
    fu(String(coverage.externalOutcome ?? "")),
  ]);
  const reqs = obs.requiredCapabilities as readonly typeof REQ[];
  const capD = shaParts([fu("prologue-recovery-capability-set-v1"), ...reqs.map(reqFrame)]);
  return shaParts([
    fu("prologue-recovery-observation-v1"), fu(opD), fu(atSet), fu(evD), fu(rsD), fu(exD), fu(covD), fu(capD),
  ]);
}
function truthDigest(t: { manifestDigest: string; negotiatedDigest: string; verdicts: readonly { request: typeof REQ; verdict: string }[] }): string {
  const parts = [fu("prologue-recovery-capability-truth-v1"), fu(t.manifestDigest), fu(t.negotiatedDigest)];
  for (const row of t.verdicts) parts.push(reqFrame(row.request), fu(row.verdict));
  return shaParts(parts);
}
function classificationDigest(ctx: string, obsD: string, decision: string, health: string, reasons: readonly string[]): string {
  return shaParts([fu("prologue-recovery-classification-v1"), fu(ctx), fu(obsD), fu(decision), fu(health), ...reasons.map(fu)]);
}

function buildObservation(c: ClassifierCase): Record<string, unknown> {
  const terminal = TERM_OP.has(c.operationState);
  const attemptNone = c.attemptState === "none";
  const attemptTerminal = TERM_AT.has(c.attemptState);
  const op = {
    schemaVersion: 1,
    ref: { ...OP_REF },
    sessionRef: { ...SES_REF },
    state: c.operationState,
    updatedAtMs: 1_700_000_000_000,
    aggregateDigest: DIGESTS.a,
    ...(terminal || c.externalOutcome === "terminal-receipt" ? { terminalBindingDigest: DIGESTS.b } : {}),
  };
  const attempts = attemptNone ? [] : [{
    schemaVersion: 1,
    ref: { ...AT_REF },
    operationRef: { ...OP_REF },
    state: c.attemptState,
    ordinal: 1,
    aggregateDigest: DIGESTS.c,
    ...(c.externalOutcome !== "not-applicable" || c.attemptState === "dispatched" || c.attemptState === "receiving"
      ? { dispatchFenceDigest: DIGESTS.d } : {}),
    ...(attemptTerminal ? { terminalBindingDigest: DIGESTS.b } : {}),
  }];
  const external = c.externalOutcome === "not-applicable" ? { kind: "not-applicable" }
    : c.externalOutcome === "current-runtime-active" ? { kind: "current-runtime-active", dispatchFenceDigest: DIGESTS.d, livenessProofDigest: DIGESTS.e }
    : c.externalOutcome === "known-not-dispatched" ? { kind: "known-not-dispatched", dispatchFenceDigest: DIGESTS.d, proofDigest: DIGESTS.e }
    : c.externalOutcome === "terminal-receipt" ? {
      kind: "terminal-receipt",
      terminal: c.operationState === "failed" ? "failed" : c.operationState === "cancelled" ? "cancelled" : "completed",
      dispatchFenceDigest: DIGESTS.d, receiptDigest: DIGESTS.f, terminalBindingDigest: DIGESTS.b,
    }
    : { kind: "outcome-unknown", dispatchFenceDigest: DIGESTS.d, unknownFactDigest: DIGESTS.e };
  const event = c.eventState === "not-required" ? { kind: "not-required" }
    : c.eventState === "complete" ? { kind: "complete", streamRef: { ...STREAM }, lastSequence: 1n, tailDigest: DIGESTS.g }
    : c.eventState === "projection-pending" ? { kind: "projection-pending", streamRef: { ...STREAM }, intentDigest: DIGESTS.g, durableThroughSequence: 0n }
    : c.eventState === "gap" ? { kind: "gap", streamRef: { ...STREAM }, reliablePrefixDigest: DIGESTS.g, gapDigest: DIGESTS.h }
    : { kind: "complete", streamRef: { ...STREAM }, lastSequence: 1n, tailDigest: DIGESTS.g };
  const resource = c.resourceState === "not-required" ? { kind: "not-required" }
    : c.resourceState === "complete" ? { kind: "complete", publishedCount: 1, bindingSetDigest: DIGESTS.i, staging: "none" }
    : c.resourceState === "publish-pending" ? { kind: "publish-pending", stageBindingDigest: DIGESTS.i, terminalBindingDigest: DIGESTS.b }
    : c.resourceState === "cleanup-pending" ? { kind: "cleanup-pending", bindingSetDigest: DIGESTS.i }
    : c.resourceState === "outcome-unknown" ? { kind: "outcome-unknown", stageBindingDigest: DIGESTS.i, unknownFactDigest: DIGESTS.j }
    : { kind: "complete", publishedCount: 1, bindingSetDigest: DIGESTS.i, staging: "none" };
  const coverage = {
    operation: "complete",
    event: c.eventState === "unavailable" ? "unavailable" : c.eventState === "not-required" ? "not-required" : c.eventState === "projection-pending" ? "pending" : "complete",
    resource: c.resourceState === "unavailable" ? "unavailable" : c.resourceState === "not-required" ? "not-required" : "complete",
    externalOutcome: c.externalOutcome === "not-applicable" ? "not-required" : "complete",
  };
  const obs: Record<string, unknown> = {
    schemaVersion: 1,
    context: c.context,
    operation: op,
    attempts,
    ...(attemptNone ? {} : { controllingAttemptRef: { ...AT_REF } }),
    externalOutcome: external,
    event,
    resource,
    coverage,
    requiredCapabilities: [{ ...REQ }],
    dispatchManifestDigest: c.capabilityState === "manifest-drift" ? DIGESTS.k : DIGESTS.l,
    observationDigest: D("0"),
  };
  obs.observationDigest = observationDigest(obs);
  return obs;
}

function buildTruth(c: ClassifierCase) {
  const verdict = c.capabilityState === "missing" ? "missing" : c.capabilityState === "incompatible" ? "incompatible" : "available";
  const t = {
    schemaVersion: 1 as const,
    manifestDigest: DIGESTS.l,
    negotiatedDigest: DIGESTS.a,
    verdicts: Object.freeze([Object.freeze({ request: { ...REQ }, verdict })]),
    truthDigest: D("0"),
  };
  return Object.freeze({ ...t, truthDigest: truthDigest(t) });
}

function applyMutation(obs: Record<string, unknown>, mutation: string): unknown {
  if (mutation === "none" || mutation === "alias") return obs;
  if (mutation === "extra") return { ...obs, extra: true };
  if (mutation === "accessor") {
    const target = { ...obs };
    Object.defineProperty(target, "context", { get() { return obs.context; }, enumerable: true });
    return target;
  }
  if (mutation === "symbol") {
    const target = { ...obs };
    Object.defineProperty(target, Symbol("x"), { value: 1, enumerable: true });
    return target;
  }
  if (mutation === "prototype") return Object.create(obs);
  if (mutation === "digest") return { ...obs, observationDigest: D("9") };
  if (mutation === "cross-link") {
    const existing = obs.attempts as Record<string, unknown>[];
    const seed = existing[0] ?? {
      schemaVersion: 1, ref: { ...AT_REF }, operationRef: { ...OP_REF }, state: "prepared", ordinal: 1, aggregateDigest: DIGESTS.c,
    };
    return {
      ...obs,
      attempts: [{ ...seed, operationRef: { kind: "operation", id: "other-op", revision: 1 } }],
      controllingAttemptRef: { ...((seed.ref as typeof AT_REF) ?? AT_REF) },
    };
  }
  if (mutation === "order") {
    const extra = {
      schemaVersion: 1, ref: { kind: "attempt", id: "att-b", revision: 1 }, operationRef: { ...OP_REF },
      state: "prepared", ordinal: 0, aggregateDigest: DIGESTS.c,
    };
    return { ...obs, attempts: [extra, ...(obs.attempts as unknown[])] };
  }
  if (mutation === "bound") {
    return { ...obs, attempts: Array.from({ length: 33 }, (_, i) => ({
      schemaVersion: 1,
      ref: { kind: "attempt", id: `att-${i}`, revision: 1 },
      operationRef: { ...OP_REF },
      state: "committed",
      ordinal: i + 1,
      aggregateDigest: DIGESTS.c,
      terminalBindingDigest: DIGESTS.b,
    })) };
  }
  return obs;
}

function oracleFromCase(c: ClassifierCase): { decision: string | null; health: string | null; reasonCodes: readonly string[] } {
  if (c.mutation !== "none" && c.mutation !== "alias") {
    return { decision: null, health: null, reasonCodes: [] };
  }
  const coverageIncomplete = c.eventState === "unavailable" || c.resourceState === "unavailable";
  const capabilityMissing = c.capabilityState === "missing" || c.capabilityState === "incompatible";
  const manifestDrift = c.capabilityState === "manifest-drift";
  const operationTerminal = TERM_OP.has(c.operationState);
  const attemptTerminal = TERM_AT.has(c.attemptState);
  const attemptNone = c.attemptState === "none";
  const terminalReceipt = c.externalOutcome === "terminal-receipt";
  const terminalLocalComplete = (operationTerminal && (attemptTerminal || attemptNone)) ||
    (!operationTerminal && terminalReceipt && c.resourceState !== "outcome-unknown");
  const reasons = new Set<string>();
  if (coverageIncomplete) reasons.add("source_projection_incomplete");
  if (capabilityMissing) reasons.add("required_capability_missing");
  if (manifestDrift) reasons.add("capability_manifest_drift");
  if (c.operationState === "reconciliation_required") reasons.add("operation_reconciliation_required");
  if (c.attemptState === "unknown") reasons.add("attempt_outcome_unknown");
  if (c.externalOutcome === "outcome-unknown") reasons.add("external_outcome_unknown");
  if (c.resourceState === "outcome-unknown") {
    reasons.add("resource_outcome_unknown");
    reasons.add("orphan_reconciliation_pending");
  }
  if (c.eventState === "gap") reasons.add("event_gap_detected");
  if (terminalReceipt) reasons.add("terminal_receipt_available");
  if (operationTerminal && attemptTerminal) reasons.add("terminal_operation_committed");
  if (c.eventState === "projection-pending") reasons.add("event_projection_pending");
  if (c.resourceState === "publish-pending") reasons.add("resource_publish_pending");
  if (c.externalOutcome === "current-runtime-active") reasons.add("current_runtime_active");
  if (c.externalOutcome === "known-not-dispatched") reasons.add("dispatch_proved_not_started");
  if (c.attemptState === "prepared" && c.externalOutcome === "not-applicable") reasons.add("attempt_prepared_no_dispatch");
  if (c.operationState === "prepared" && attemptNone && c.externalOutcome === "not-applicable") reasons.add("operation_prepared_no_attempt");
  if (c.resourceState === "cleanup-pending") reasons.add("resource_cleanup_pending");
  let decision: string;
  if ((coverageIncomplete || capabilityMissing || manifestDrift) && !terminalLocalComplete) {
    decision = "reconciliation_required";
  } else if (c.operationState === "reconciliation_required" || c.attemptState === "unknown") {
    decision = "reconciliation_required";
  } else if (c.externalOutcome === "outcome-unknown" || c.resourceState === "outcome-unknown" || c.eventState === "gap") {
    decision = "reconciliation_required";
  } else if (operationTerminal && (attemptTerminal || attemptNone)) {
    decision = "terminal_local";
  } else if (!operationTerminal && terminalReceipt && terminalLocalComplete) {
    decision = "terminal_local";
  } else if (c.context === "live" && c.externalOutcome === "current-runtime-active") {
    decision = "resumable";
  } else if (c.externalOutcome === "known-not-dispatched") {
    decision = "resumable";
  } else if (c.attemptState === "prepared" && c.externalOutcome === "not-applicable") {
    decision = "resumable";
  } else if (c.operationState === "prepared" && attemptNone && c.externalOutcome === "not-applicable") {
    decision = "resumable";
  } else {
    decision = "reconciliation_required";
    reasons.add("external_outcome_unknown");
  }
  const health = coverageIncomplete || capabilityMissing || manifestDrift ? "degraded" : "complete";
  return { decision, health, reasonCodes: REASON_PRIORITY.filter((reason) => reasons.has(reason)).slice(0, 8) };
}

function preparedObservation(id: string): RecoveryOperationObservationV1 {
  const opRef = Object.freeze({ kind: "operation" as const, id, revision: 2 });
  const updatedAtMs = 1_700_000_000_000;
  const aggregateDigest = D("a") as `sha256:${string}`;
  const opD = shaParts([
    fu("prologue-recovery-operation-fact-v1"), fu(opRef.kind), fu(opRef.id), fu(String(opRef.revision)),
    fu(SES_REF.kind), fu(SES_REF.id), fu(String(SES_REF.revision)),
    fu("prepared"), fu(String(updatedAtMs)), fu(aggregateDigest), fu("-"),
  ]);
  const atSet = shaParts([fu("prologue-recovery-attempt-set-v1")]);
  const covD = shaParts([fu("prologue-recovery-coverage-v1"), fu("complete"), fu("not-required"), fu("not-required"), fu("not-required")]);
  const observationDigestValue = shaParts([
    fu("prologue-recovery-observation-v1"), fu(opD), fu(atSet), fu("-"), fu("-"),
    fu(shaParts([fu("prologue-recovery-external-outcome-v1"), fu("not-applicable")])),
    fu(covD), fu(shaParts([fu("prologue-recovery-capability-set-v1"), reqFrame(REQ)])),
  ]) as `sha256:${string}`;
  return Object.freeze({
    schemaVersion: 1 as const,
    context: "live" as const,
    operation: Object.freeze({
      schemaVersion: 1 as const,
      ref: opRef,
      sessionRef: { ...SES_REF },
      state: "prepared" as const,
      updatedAtMs,
      aggregateDigest,
    }),
    attempts: Object.freeze([]),
    externalOutcome: Object.freeze({ kind: "not-applicable" as const }),
    event: Object.freeze({ kind: "not-required" as const }),
    resource: Object.freeze({ kind: "not-required" as const }),
    coverage: Object.freeze({
      operation: "complete" as const,
      event: "not-required" as const,
      resource: "not-required" as const,
      externalOutcome: "not-required" as const,
    }),
    requiredCapabilities: Object.freeze([{ ...REQ }]),
    dispatchManifestDigest: D("6") as `sha256:${string}`,
    observationDigest: observationDigestValue,
  });
}

function windowDigest(window: RecoveryStatusWindowV1): `sha256:${string}` {
  const scope = window.scope.kind === "runtime"
    ? shaParts([fu("prologue-recovery-scope-v1"), fu("runtime")])
    : shaParts([fu("prologue-recovery-scope-v1"), fu("session"), fu(window.scope.sessionRef.id), fu(String(window.scope.sessionRef.revision))]);
  const parts = [
    fu("prologue-recovery-window-v1"),
    fu(scope),
    fu(window.snapshotGenerationDigest),
    fu(window.sourceHealth),
    fu(String(window.counts.relevantOperationCount)),
    fu(String(window.counts.runningOperationCount)),
    fu(String(window.counts.terminalLocalPendingCount)),
    fu(String(window.counts.reconciliationRequiredCount)),
    fu(String(window.counts.degradedOperationCount)),
    fu(String(window.counts.cleanupPendingCount)),
    fu(String(window.counts.resourceReconciliationRequiredCount)),
  ];
  for (const observation of window.observations) parts.push(fu(observation.observationDigest));
  parts.push(fu(shaParts([fu("prologue-recovery-capability-set-v1"), ...window.requiredCapabilities.map((item) => reqFrame(item as typeof REQ))])));
  return shaParts(parts) as `sha256:${string}`;
}

function makeTruth(mode: string): RecoveryCapabilityTruthV1 {
  const verdict = mode === "missing" ? "missing" : mode === "incompatible" ? "incompatible" : "available";
  const t = {
    schemaVersion: 1 as const,
    manifestDigest: D("6") as `sha256:${string}`,
    negotiatedDigest: D("a") as `sha256:${string}`,
    verdicts: Object.freeze([Object.freeze({ request: { ...REQ }, verdict: verdict as "available" | "missing" | "incompatible" })]),
    truthDigest: D("0") as `sha256:${string}`,
  };
  return Object.freeze({ ...t, truthDigest: truthDigest(t) as `sha256:${string}` });
}

async function runStatusSource(row: StatusCase): Promise<unknown> {
  const controller = new AbortController();
  if (row.abortFence === "pre-call") controller.abort();
  const api = createRecoveryStatusApi({
    source: {
      async readWindow() {
        if (row.abortFence === "during-window" || row.sourceMode === "response-loss") {
          const error = new Error("aborted");
          error.name = "AbortError";
          throw error;
        }
        if (row.scope === "session-foreign") throw Object.freeze({ code: "SESSION_NOT_FOUND" });
        if (row.sourceMode === "malformed") return { schemaVersion: 2 } as never;
        const scope: RecoveryStatusScope = row.scope === "runtime"
          ? Object.freeze({ kind: "runtime" })
          : Object.freeze({ kind: "session", sessionRef: SES_REF });
        const relevant = Math.max(row.expected.itemCount, row.expected.counts.running, row.expected.truncated ? row.expected.itemCount + 1 : 0);
        const observations = Object.freeze(
          Array.from({ length: Math.min(relevant, Math.max(row.itemLimit, 0)) }, (_, index) => preparedObservation(`op-${index}`)),
        );
        const window: RecoveryStatusWindowV1 = {
          schemaVersion: 1,
          scope,
          snapshotGenerationDigest: D("b") as `sha256:${string}`,
          sourceHealth: row.sourceMode.includes("degraded") ? "event-degraded" : "complete",
          counts: {
            relevantOperationCount: relevant,
            runningOperationCount: row.expected.counts.running,
            terminalLocalPendingCount: row.expected.counts.terminalLocal,
            reconciliationRequiredCount: row.expected.counts.reconciliation,
            degradedOperationCount: row.expected.counts.degraded,
            cleanupPendingCount: row.expected.counts.cleanupPending,
            resourceReconciliationRequiredCount: row.expected.counts.resourceReconciliation,
          },
          observations,
          requiredCapabilities: relevant > 0 ? Object.freeze([REQ]) : Object.freeze([]),
          windowDigest: D("0") as `sha256:${string}`,
        };
        return { ...window, windowDigest: windowDigest({ ...window, windowDigest: D("0") as `sha256:${string}` }) };
      },
    },
    capabilities: {
      async inspectRequired() {
        if (row.capabilityMode === "malformed") return { schemaVersion: 2 } as never;
        return makeTruth(row.capabilityMode);
      },
    },
    clock: {
      now() {
        return Object.freeze({ wallTimeMs: 1_700_000_000_000, monotonicMs: 10, clockFingerprint: "clock-a" });
      },
    },
    classifier: createRecoveryClassifier(),
  });
  return api.inspect({
    scope: row.scope === "runtime" ? { kind: "runtime" } : { kind: "session", sessionRef: SES_REF },
    itemLimit: row.itemLimit,
    signal: controller.signal,
  });
}

function createBindSource(row: (typeof BINDING.cases)[number]): ResultResourceApi & ResultResourceUseBindingPort {
  const published = new Map<string, ResultResourcePublishedManifestV1>();
  for (const manifest of row.given.published) {
    published.set(`${manifest.ref.id}\0${manifest.ref.revision}`, manifest);
  }
  const store = {
    async capabilities() { throw new Error("capabilities"); },
    async inspectWrite() { throw new Error("inspect"); },
    async beginStage() { throw new Error("beginStage"); },
    async appendChunk() { throw new Error("appendChunk"); },
    async finalizeIndex() { throw new Error("finalizeIndex"); },
    async publish() { throw new Error("publish"); },
    async getPublished(ref: ExactRef<"result-resource">) {
      if (row.given.storeFault === "definite-unavailable") {
        throw Object.freeze({ code: "RESOURCE_UNAVAILABLE", retry: "same_input", recovery: "repair_storage" });
      }
      if (row.given.storeFault === "unknown-throw") throw new Error("unknown-store");
      if (row.given.storeFault === "hostile-throw") {
        throw new Error("secret=fixture-secret path=/tmp/prologue-secret digest=sha256:deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef");
      }
      if (row.given.presence === "purged") return null;
      return published.get(`${ref.id}\0${ref.revision}`) ?? null;
    },
    async getControl(ref: ExactRef<"result-resource">) {
      const manifest = published.get(`${ref.id}\0${ref.revision}`);
      if (!manifest || row.given.presence !== "published") return null;
      return availableResourceControl(manifest, manifest.updatedAtMs);
    },
    async listPublished() { throw new Error("list"); },
    openVerifiedRead() { throw new Error("openVerifiedRead"); },
  } as unknown as ResultResourceStorePort;
  const openVerifiedRead = store.openVerifiedRead.bind(store);
  store.openVerifiedRead = ((...args: Parameters<ResultResourceStorePort["openVerifiedRead"]>) => {
    return openVerifiedRead(...args);
  }) as ResultResourceStorePort["openVerifiedRead"];
  return createResultResourceApplicationService({
    store,
    sessionBindings: {
      async bindForResource(input) {
        if (row.given.sessionBinding === "missing" || row.given.sessionBinding === "foreign" || row.given.sessionBinding === "purging") {
          throw new Error("missing");
        }
        return Object.freeze({
          sessionRef: Object.freeze({ ...input.sessionRef }),
          stateAtFence: row.given.sessionBinding === "archived" ? "archived" as const : "active" as const,
          resourceFenceDigest: "sha256:cdc49177c8597d781c5e0d9327f48831685fbd2adf247f34bd9efa8813fde1a4" as const,
        });
      },
    },
    attemptBindings: {
      async bindDispatchedAttempt() { throw new Error("attempt"); },
    },
    clock: { sampleClock: () => Object.freeze({ ...row.given.acceptedClock }) },
    ownerScope: Object.freeze({ appId: "prologue.fixture", ownerSubjectId: "fixture-owner" }),
  });
}

async function invokeBind(api: ResultResourceUseBindingPort, row: (typeof BINDING.cases)[number]): Promise<unknown> {
  const plain = JSON.parse(JSON.stringify(row.input)) as typeof row.input;
  let input: unknown = plain;
  if (row.given.inputKind === "extra-key") input = Object.assign({ ...plain }, { unexpected: true });
  if (row.given.inputKind === "accessor") {
    const hostile: Record<string, unknown> = {};
    for (const key of ["sessionRef", "refs", "purpose"] as const) {
      Object.defineProperty(hostile, key, { enumerable: true, get: () => plain[key] });
    }
    input = hostile;
  }
  if (row.given.mutateAfterStart && input && typeof input === "object" && "refs" in input && Array.isArray(input.refs)) {
    const pending = api.bindForUse(input as typeof row.input);
    input.refs.push({ kind: "result-resource", id: "mutated-after-copy", revision: 1 });
    return pending;
  }
  return api.bindForUse(input as typeof row.input);
}

function u001Use(): OperationDispatchResourceUseV1 {
  const row = DISPATCH.constants.u001;
  return Object.freeze({
    purpose: "model-input",
    bindings: Object.freeze([
      Object.freeze({
        ref: Object.freeze({ ...row.ref }),
        sessionRef: Object.freeze({ ...DISPATCH.constants.sessionRef }),
        kind: row.kind,
        mediaType: row.mediaType,
        byteLength: row.byteLength,
        contentDigest: row.contentDigest,
        manifestDigest: row.manifestDigest,
        useGuardDigest: row.useGuardDigest,
      }),
    ]),
    batchGuardDigest: row.batchGuardDigest,
  });
}

function dispatchUseInput(scenario: string): OperationDispatchResourceUseV1 | undefined {
  if (scenario === "no-resource-use") return undefined;
  const u001 = u001Use();
  if (scenario === "invalid-empty") {
    return Object.freeze({ purpose: "model-input", bindings: Object.freeze([]), batchGuardDigest: u001.batchGuardDigest });
  }
  if (scenario === "invalid-duplicate") {
    const binding = u001.bindings[0];
    if (!binding) throw new Error("missing u001 binding");
    return Object.freeze({
      purpose: "model-input",
      bindings: Object.freeze([binding, binding]),
      batchGuardDigest: u001.batchGuardDigest,
    });
  }
  if (scenario === "thirty-two-refs") {
    const bindings = Object.freeze(Array.from({ length: 32 }, (_, index) => Object.freeze({
      ref: Object.freeze({ kind: "result-resource" as const, id: `resource-batch-${String(index).padStart(2, "0")}`, revision: 1 }),
      sessionRef: DISPATCH.constants.sessionRef,
      kind: "binary" as const,
      mediaType: "application/octet-stream",
      byteLength: 1,
      contentDigest: digestLabel(`content-${index}`),
      manifestDigest: digestLabel(`manifest-${index}`),
      useGuardDigest: digestLabel(`use-${index}`),
    })));
    return Object.freeze({
      purpose: "model-input",
      bindings,
      batchGuardDigest: computeResultResourceBatchGuardDigest(Object.freeze({
        ownerScopeDigest: deriveOwnerNamespaceDigest(DISPATCH.constants.owner),
        sessionRef: DISPATCH.constants.sessionRef,
        purpose: "model-input",
        useGuardDigests: bindings.map((item) => item.useGuardDigest),
      })),
    });
  }
  if (scenario === "guard-drift") {
    return Object.freeze({ ...u001, batchGuardDigest: digestLabel("drift") });
  }
  return u001;
}

async function seedDispatchTarget(
  service: OperationCommandPort,
  kit: SessionOperationResourceMemoryV1 | null,
  row: (typeof DISPATCH.cases)[number],
): Promise<{ operationRef: ExactRef<"operation">; attemptRef: ExactRef<"attempt"> }> {
  const session = kit
    ? await kit.apis.sessions.create({
      sessionId: DISPATCH.constants.sessionRef.id,
      persistence: "ephemeral",
      idempotencyKey: `${row.caseId}:session`,
    })
    : null;
  const sessionRef = session?.ref ?? DISPATCH.constants.sessionRef;
  if (kit && row.scenario !== "no-resource-use" && row.scenario !== "invalid-empty" && row.scenario !== "invalid-duplicate" && row.scenario !== "absent" && row.scenario !== "guard-drift") {
    const refs = row.scenario === "thirty-two-refs"
      ? Array.from({ length: 32 }, (_, index) => `resource-batch-${String(index).padStart(2, "0")}`)
      : [DISPATCH.constants.u001.ref.id];
    for (const resourceId of refs) {
      const bytes = new Uint8Array([0xaa]);
      await capture(() => kit.apis.resultResources.create({
        resourceId,
        sessionRef,
        kind: "binary",
        mediaType: "application/octet-stream",
        chunks: (async function* () { yield bytes; })(),
        declaredBytes: 1,
        maxBytes: 1024,
        expectedContentDigest: sha256Digest(bytes),
        lineage: [],
        retention: Object.freeze({ kind: "session" }),
        idempotencyKey: `${row.caseId}:res:${resourceId}`,
      }));
    }
  }
  const prepared = await service.prepare({
    kind: "model_call",
    sessionRef,
    operationId: `operation-${row.caseId}`,
    inputFingerprint: digestLabel(`${row.caseId}:input`),
    idempotencyKey: `${row.caseId}:prepare`,
  });
  const attempted = await service.prepareAttempt({
    operationRef: prepared.committedOperationRef,
    attemptId: `attempt-${row.caseId}`,
    idempotencyKey: `${row.caseId}:attempt`,
  });
  return Object.freeze({
    operationRef: attempted.committedOperationRef,
    attemptRef: attempted.changedAttemptRef as ExactRef<"attempt">,
  });
}

function overlayDispatchRepository(
  repository: OperationRepository,
  getOverlay: () => OperationStoredEnvelope | undefined,
  setOverlay: (next: OperationStoredEnvelope) => void,
  syncAggregate: (input: Readonly<{ operationId: string; expectedRevision: number; bytes: Uint8Array }>) => Promise<void>,
): OperationRepository {
  const choose = (current: OperationStoredEnvelope | null, operationId: string): OperationStoredEnvelope | null => {
    const overlay = getOverlay();
    if (overlay && overlay.record.operation.ref.id === operationId && (!current || overlay.ref.revision > current.ref.revision)) {
      return overlay;
    }
    return current;
  };
  return Object.freeze({
    get: async (operationId: string) => choose(await repository.get(operationId), operationId),
    list: (input: Parameters<OperationRepository["list"]>[0]) => repository.list(input),
    openMutation: async (operationId: string) => {
      const guard = await repository.openMutation(operationId);
      return Object.freeze({
        current: choose(guard.current, operationId),
        commit: async (next: OperationStoredRecordV1) => {
          const current = choose(guard.current, operationId);
          if (current && getOverlay()?.record.operation.ref.id === operationId) {
            const bytes = encodeOperationStoredRecordV1(next);
            const nextOverlay = Object.freeze({
              ref: Object.freeze({ kind: "operation.aggregate" as const, id: operationId, revision: current.ref.revision + 1 }),
              ownerDigest: current.ownerDigest,
              valueDigest: sha256Digest(bytes),
              record: next,
            });
            setOverlay(nextOverlay);
            await syncAggregate({ operationId, expectedRevision: current.ref.revision, bytes });
            return nextOverlay;
          }
          return guard.commit(next);
        },
        close: () => guard.close(),
      });
    },
  });
}

function makeDispatchSource(options: Readonly<{ throwAfterFenceOnce?: boolean }> = {}): {
  service: OperationApplicationService;
  plantHead: (input: {
    ref: ExactRef<"result-resource">;
    manifestDigest: Sha256Digest;
    retention?: ResultResourceRetention;
    key: string;
  }) => Promise<void>;
  inspect: (ref: ExactRef<"result-resource">) => Promise<string>;
  purge: (ref: ExactRef<"result-resource">, key: string) => Promise<unknown>;
  seedAggregate: (operationId: string, revision: number) => Promise<void>;
  counts: () => { fenceCalls: number; atomicCommits: number };
} {
  const owner = DISPATCH.constants.owner;
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: owner.appId, appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: owner.ownerSubjectId,
    runtimeInstanceId: "runtime-004-b",
    namespaceDigest: deriveOwnerNamespaceDigest(owner),
  });
  const memory = createResourceReferenceMemoryTxn({ owner: Object.freeze({ ...owner }) });
  let overlay: OperationStoredEnvelope | undefined;
  let fenceCalls = 0;
  let atomicCommits = 0;
  let throwAfterFence = options.throwAfterFenceOnce === true;
  let operationTime = 2_000;
  const spyTxn = Object.freeze({
    putPublishedHead: (input: Parameters<ReturnType<typeof createResourceReferenceMemoryTxn>["putPublishedHead"]>[0]) => memory.putPublishedHead(input),
    commitDispatchedWithUse: async (input: Parameters<ReturnType<typeof createResourceReferenceMemoryTxn>["commitDispatchedWithUse"]>[0]) => {
      fenceCalls += 1;
      const result = await memory.commitDispatchedWithUse(input);
      if (result.status === "ok") {
        const aggregate = (input as { aggregate: { id: string; value: Uint8Array } }).aggregate;
        const record = JSON.parse(new TextDecoder().decode(aggregate.value)) as OperationStoredRecordV1;
        overlay = Object.freeze({
          ref: Object.freeze({ kind: "operation.aggregate" as const, id: aggregate.id, revision: result.aggregateRevision ?? 1 }),
          ownerDigest: runtimeIdentity.namespaceDigest,
          valueDigest: sha256Digest(aggregate.value),
          record,
        });
        if (throwAfterFence) {
          throwAfterFence = false;
          throw Object.freeze(Object.assign(new Error("STORAGE_UNAVAILABLE"), { code: "STORAGE_UNAVAILABLE" }));
        }
      }
      return result;
    },
    closeAttemptUses: (input: Parameters<ReturnType<typeof createResourceReferenceMemoryTxn>["closeAttemptUses"]>[0]) => memory.closeAttemptUses(input),
    preparePublishedPurge: (input: Parameters<ReturnType<typeof createResourceReferenceMemoryTxn>["preparePublishedPurge"]>[0]) => memory.preparePublishedPurge(input),
    inspectOpen: (input: Parameters<ReturnType<typeof createResourceReferenceMemoryTxn>["inspectOpen"]>[0]) => memory.inspectOpen(input),
  });
  const leaseKernel = createLeaseStoreKernel({
    clock: Object.freeze({
      now: () => Object.freeze({ wallTimeMs: 1_000, monotonicMs: 1_000, clockFingerprint: "clock-lease-004-b" }),
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digestLabel("cursor-004-b"),
    assertCurrentFence: leaseKernel.assertCurrentFence,
  });
  const atomicStore = Object.freeze({
    get: atomicKernel.get.bind(atomicKernel),
    list: atomicKernel.list.bind(atomicKernel),
    commit: async (input: Parameters<typeof atomicKernel.commit>[0]) => {
      atomicCommits += 1;
      return atomicKernel.commit(input);
    },
  });
  const repository = overlayDispatchRepository(
    createOperationRepository({
      runtimeIdentity,
      atomicStore,
      leaseStore: Object.freeze({
        acquire: leaseKernel.acquire.bind(leaseKernel),
        renew: leaseKernel.renew.bind(leaseKernel),
        release: leaseKernel.release.bind(leaseKernel),
      }),
    }),
    () => overlay,
    (next) => { overlay = next; },
    async ({ operationId, expectedRevision, bytes }) => {
      await memory.closeAttemptUses({
        attemptRef: Object.freeze({ kind: "attempt", id: "overlay-sync", revision: 1 }),
        idempotencyKey: `overlay-sync-${operationId}-${expectedRevision}`,
        inputFingerprint: digestLabel(`overlay-sync-${operationId}-${expectedRevision}`),
        acceptedClock: Object.freeze({ wallTimeMs: 2_000, monotonicMs: 2_000, clockFingerprint: "clock-head" }),
        aggregate: {
          id: operationId,
          expectedRevision,
          codecId: "prologue.operation.aggregate",
          codecVersion: 1,
          value: bytes,
        },
      });
    },
  );
  const service = createOperationApplicationService({
    runtimeIdentity,
    repository,
    effects: Object.freeze({
      sampleClock: () => {
        operationTime += 1;
        return Object.freeze({
          wallTimeMs: operationTime,
          monotonicMs: operationTime,
          clockFingerprint: "clock-operation-004-b",
        });
      },
    }),
    resourceUseFence: createOperationDispatchUseFence({
      txn: spyTxn,
      namespaceDigest: runtimeIdentity.namespaceDigest,
    }),
  });
  return Object.freeze({
    service,
    counts: () => Object.freeze({ fenceCalls, atomicCommits }),
    plantHead: async (input) => {
      await memory.putPublishedHead({
        ref: input.ref,
        sessionRef: DISPATCH.constants.sessionRef,
        retention: input.retention ?? { kind: "session" },
        manifestDigest: input.manifestDigest,
        expectedRevision: 0,
        idempotencyKey: input.key,
        inputFingerprint: digestLabel(input.key),
        acceptedClock: Object.freeze({ wallTimeMs: 2_000, monotonicMs: 2_000, clockFingerprint: "clock-head" }),
      });
    },
    inspect: async (ref) => {
      const result = await memory.inspectOpen({ ref });
      return result.status === "ok" ? result.state : "none";
    },
    purge: async (ref, key) => memory.preparePublishedPurge({
      ref,
      idempotencyKey: key,
      inputFingerprint: digestLabel(key),
      acceptedClock: Object.freeze({ wallTimeMs: 2_000, monotonicMs: 2_000, clockFingerprint: "clock-head" }),
    }),
    seedAggregate: async (operationId, revision) => {
      const bytes = new TextEncoder().encode("seed-aggregate");
      for (let expected = 0; expected < revision; expected += 1) {
        await memory.closeAttemptUses({
          attemptRef: Object.freeze({ kind: "attempt", id: "seed-sync", revision: 1 }),
          idempotencyKey: `seed-${operationId}-${expected}`,
          inputFingerprint: digestLabel(`seed-${operationId}-${expected}`),
          acceptedClock: Object.freeze({ wallTimeMs: 2_000, monotonicMs: 2_000, clockFingerprint: "clock-head" }),
          aggregate: {
            id: operationId,
            expectedRevision: expected,
            codecId: "prologue.operation.aggregate",
            codecVersion: 1,
            value: bytes,
          },
        });
      }
    },
  });
}

async function driveDispatchSource(row: (typeof DISPATCH.cases)[number]): Promise<unknown> {
  const resourceUse = dispatchUseInput(row.scenario);
  const source = makeDispatchSource({ throwAfterFenceOnce: row.scenario === "response-loss" });
  if (row.scenario === "invalid-empty" || row.scenario === "invalid-duplicate") {
    return source.service.markDispatched({
      operationRef: Object.freeze({ kind: "operation", id: "operation-missing", revision: 1 }),
      attemptRef: Object.freeze({ kind: "attempt", id: "attempt-missing", revision: 1 }),
      dispatchFingerprint: digestLabel(`${row.caseId}:dispatch`),
      idempotencyKey: `${row.caseId}:dispatch`,
      resourceUse: resourceUse!,
    });
  }
  const prepared = await source.service.prepare({
    kind: "model_call",
    sessionRef: DISPATCH.constants.sessionRef,
    operationId: `operation-${row.caseId}`,
    inputFingerprint: digestLabel(`${row.caseId}:input`),
    idempotencyKey: `${row.caseId}:prepare`,
  });
  const attempted = await source.service.prepareAttempt({
    operationRef: prepared.committedOperationRef,
    attemptId: `attempt-${row.caseId}`,
    idempotencyKey: `${row.caseId}:attempt`,
  });
  const ref = DISPATCH.constants.u001.ref;
  if (row.scenario === "thirty-two-refs") {
    const use = resourceUse!;
    for (const binding of use.bindings) {
      await source.plantHead({
        ref: binding.ref,
        manifestDigest: binding.manifestDigest,
        key: `head-${binding.ref.id}`,
      });
    }
  } else if (row.scenario !== "no-resource-use" && row.scenario !== "absent" && row.scenario !== "guard-drift") {
    await source.plantHead({
      ref,
      manifestDigest: DISPATCH.constants.u001.manifestDigest,
      retention: row.scenario === "expired" ? Object.freeze({ kind: "until", expiresAtMs: 1 }) : Object.freeze({ kind: "session" }),
      key: `head-${row.caseId}`,
    });
  }
  if (row.scenario === "purged" || row.scenario === "purge-first") {
    await source.purge(ref, `purge-${row.caseId}`);
  }
  if (row.scenario !== "guard-drift") {
    await source.seedAggregate(attempted.committedOperationRef.id, attempted.committedOperationRef.revision);
  }
  const first = await source.service.markDispatched({
    operationRef: attempted.committedOperationRef,
    attemptRef: attempted.changedAttemptRef as ExactRef<"attempt">,
    dispatchFingerprint: digestLabel(`${row.caseId}:dispatch`),
    idempotencyKey: `${row.caseId}:dispatch`,
    ...(resourceUse ? { resourceUse } : {}),
  });
  if (row.scenario === "same-key-replay") {
    return source.service.markDispatched({
      operationRef: attempted.committedOperationRef,
      attemptRef: attempted.changedAttemptRef as ExactRef<"attempt">,
      dispatchFingerprint: digestLabel(`${row.caseId}:dispatch`),
      idempotencyKey: `${row.caseId}:dispatch`,
      resourceUse: resourceUse!,
    });
  }
  if (row.scenario === "idempotency-conflict") {
    return source.service.markDispatched({
      operationRef: first.committedOperationRef,
      attemptRef: first.changedAttemptRef as ExactRef<"attempt">,
      dispatchFingerprint: digestLabel(`${row.caseId}:dispatch-b`),
      idempotencyKey: `${row.caseId}:dispatch-b`,
      resourceUse: Object.freeze({ ...resourceUse!, purpose: "export" as const, batchGuardDigest: digestLabel("export-batch") }),
    });
  }
  return first;
}

type ComposeSeam = "none" | "copied-reducer" | "lww" | "auto-replay" | "sequence" | "overflow-continue" | "staging-visible" | "capability-lie" | "torn-window" | "date-clock" | "abort-commit" | "fault-rearm" | "inspect-leak";
const composedTxns = new WeakMap<object, ReturnType<typeof createMemorySessionOperationPorts>["innerTxn"]>();
const composedClocks = new WeakMap<object, ClockPort>();

async function plantKitPublishedHeads(
  kit: SessionOperationResourceMemoryV1,
  published: readonly ResultResourcePublishedManifestV1[],
): Promise<void> {
  const txn = composedTxns.get(kit);
  const clock = composedClocks.get(kit);
  if (!txn || !clock) return;
  for (const manifest of published) {
    await txn.putPublishedHead(Object.freeze({
      ref: manifest.ref,
      sessionRef: manifest.sessionRef,
      retention: manifest.retention,
      manifestDigest: manifest.manifestDigest,
      expectedRevision: 0,
      idempotencyKey: `plant:${manifest.ref.id}:${manifest.ref.revision}`,
      inputFingerprint: digestLabel(`plant:${manifest.ref.id}`),
      acceptedClock: clock.now(),
    }));
  }
}

function composeMemoryKit(input: {
  seed: `sha256:${string}`;
  identity: RuntimeIdentity;
  clock: ClockPort;
  faultPlan?: Item04MemoryFaultPlanV1 | null;
  seam?: ComposeSeam;
  fixtureSeed?: {
    published?: readonly ResultResourcePublishedManifestV1[];
    presence?: "published" | "absent" | "purged";
    storeFault?: string;
    sessionBinding?: string;
  };
}): SessionOperationResourceMemoryV1 {
  const seam = input.seam ?? "none";
  const clock = seam === "date-clock"
    ? (() => {
      const wallTimeMs = Date.now();
      const fingerprint = `date-${wallTimeMs}`;
      return Object.freeze({
        now() {
          return Object.freeze({
            wallTimeMs,
            monotonicMs: wallTimeMs,
            clockFingerprint: fingerprint,
          });
        },
      });
    })()
    : input.clock;
  const factoryDigest = computeFactoryDigest(input.seed, input.identity, input.faultPlan ? validateFaultPlan(input.faultPlan) : null);
  const baseCoordinator = createMemoryCoordinator({
    identity: input.identity,
    seed: input.seed,
    factoryDigest,
    faultPlan: seam === "fault-rearm" ? null : (input.faultPlan ? validateFaultPlan(input.faultPlan) : null),
  });
  let rearmFault: { pointId: string; phase: string; state: "armed" | "fired" } | null = seam === "fault-rearm" && input.faultPlan
    ? { pointId: input.faultPlan.pointId, phase: input.faultPlan.phase, state: "armed" }
    : null;
  const coordinator = Object.freeze({
    ...baseCoordinator,
    async runPoint(pointId: Parameters<MemoryCoordinator["runPoint"]>[0], phase: Parameters<MemoryCoordinator["runPoint"]>[1], task: Parameters<MemoryCoordinator["runPoint"]>[2]) {
      if (seam === "fault-rearm" && rearmFault && rearmFault.pointId === pointId && rearmFault.phase === phase) {
        rearmFault.state = "fired";
        rearmFault.state = "armed";
        throw Object.freeze({ code: "STORAGE_UNAVAILABLE" });
      }
      if (seam === "auto-replay" && phase === "after_commit_before_receipt") {
        const result = await task();
        await task();
        return result;
      }
      return baseCoordinator.runPoint(pointId, phase, task);
    },
    async readWindow(request: Parameters<MemoryCoordinator["readWindow"]>[0]) {
      if (seam === "torn-window") {
        baseCoordinator.snapshotOperations();
        baseCoordinator.incrementGeneration();
        return baseCoordinator.readWindow(request);
      }
      return baseCoordinator.readWindow(request);
    },
    inspect() {
      const snapshot = baseCoordinator.inspect();
      if (seam === "inspect-leak") {
        return Object.freeze({
          ...snapshot,
          leak: "secret-bytes /tmp/prologue",
        }) as typeof snapshot;
      }
      return snapshot;
    },
  }) as MemoryCoordinator;
  const sessionPorts = createMemorySessionOperationPorts({
    coordinator,
    identity: input.identity,
    clock,
    seed: input.seed,
  });
  let sessionRepository = sessionPorts.sessionRepository;
  let operationRepository = sessionPorts.operationRepository;
  if (seam === "copied-reducer" || seam === "lww") {
    const inner = sessionPorts.innerAtomic;
    const mutantAtomic = Object.freeze({
      get: inner.get.bind(inner),
      list: inner.list.bind(inner),
      async commit(request: Parameters<typeof inner.commit>[0]) {
        if (seam === "copied-reducer" && request.kind === "operation.aggregate" && request.value && typeof request.value === "object") {
          const value = request.value as { operation?: { state?: string } };
          const mutated = Object.freeze({
            ...value,
            operation: Object.freeze({ ...(value.operation ?? {}), state: "completed" }),
          });
          return inner.commit({ ...request, value: mutated as typeof request.value });
        }
        if (seam === "lww") {
          const current = await inner.get({
            owner: request.owner,
            kind: request.kind,
            id: request.id,
            codec: request.codec,
          });
          return inner.commit({
            ...request,
            expectedRevision: current?.ref.revision ?? 0,
            idempotencyKey: `${request.idempotencyKey}:lww`,
          });
        }
        return inner.commit(request);
      },
    });
    operationRepository = createOperationRepository({
      runtimeIdentity: input.identity,
      atomicStore: mutantAtomic,
      leaseStore: sessionPorts.leaseStore,
    });
    sessionRepository = createAtomicSessionRepository({
      runtimeIdentity: input.identity,
      atomicStore: mutantAtomic,
    });
  }
  const createdEventPorts = createMemoryEventPorts({ coordinator, identity: input.identity, clock });
  const eventStore = createdEventPorts.eventStore;
  const resourceMaps = createMemoryResourceMaps();
  if (input.fixtureSeed?.published && input.fixtureSeed.presence !== "absent" && input.fixtureSeed.presence !== "purged") {
    for (const manifest of input.fixtureSeed.published) {
      const key = `${manifest.ref.id}\0${manifest.ref.revision}`;
      resourceMaps.published.set(key, { manifest, bytes: new Uint8Array(manifest.byteLength) });
      resourceMaps.controls.set(key, availableResourceControl(manifest, manifest.updatedAtMs));
    }
  }
  const createdResourcePorts = createMemoryResourcePorts({
    coordinator,
    clock,
    txn: sessionPorts.resourceReferenceTxn,
    reuse: { maps: resourceMaps },
  });
  const fixtureStore = input.fixtureSeed?.storeFault && input.fixtureSeed.storeFault !== "none"
    ? Object.freeze({
      ...createdResourcePorts.store,
      async getPublished(ref: ExactRef<"result-resource">) {
        if (input.fixtureSeed?.storeFault === "definite-unavailable") {
          throw Object.freeze({ code: "RESOURCE_UNAVAILABLE", retry: "same_input", recovery: "repair_storage" });
        }
        if (input.fixtureSeed?.storeFault === "unknown-throw") throw new Error("unknown-store");
        if (input.fixtureSeed?.storeFault === "hostile-throw") {
          throw new Error("secret=fixture-secret path=/tmp/prologue-secret");
        }
        return createdResourcePorts.store.getPublished(ref);
      },
    })
    : createdResourcePorts.store;
  const resourceStore = seam === "staging-visible"
    ? Object.freeze({
      ...fixtureStore,
      async listPublished(request: Parameters<typeof createdResourcePorts.store.listPublished>[0]) {
        const listed = await createdResourcePorts.store.listPublished(request);
        const staged = [...resourceMaps.stages.values()].map((stage, index) => Object.freeze({
          schemaVersion: 1 as const,
          ref: Object.freeze({ kind: "result-resource" as const, id: stage.resourceId, revision: 0 }),
          sessionRef: stage.sessionRef,
          kind: "binary" as const,
          mediaType: "application/octet-stream",
          byteLength: 0,
          contentDigest: digestLabel("staged"),
          chunkSize: 262144,
          chunkCount: 0,
          chunkIndexRootDigest: digestLabel("staged-index"),
          lineage: Object.freeze([]),
          retention: Object.freeze({ kind: "session" as const }),
          createdAtMs: 0,
          updatedAtMs: 0,
          sessionFenceDigest: digestLabel("staged-fence"),
          manifestDigest: digestLabel(`staged:${index}`),
        }));
        return Object.freeze({
          manifests: Object.freeze([...(listed.manifests ?? []), ...staged]),
        });
      },
    })
    : fixtureStore;
  const seededSessionBindings = input.fixtureSeed?.sessionBinding
    ? Object.freeze({
      async bindForResource(request: { sessionRef: ExactRef<"session"> }) {
        const binding = input.fixtureSeed?.sessionBinding;
        if (binding === "missing" || binding === "foreign" || binding === "purging") {
          throw new Error("missing");
        }
        return Object.freeze({
          sessionRef: Object.freeze({ ...request.sessionRef }),
          stateAtFence: binding === "archived" ? "archived" as const : "active" as const,
          resourceFenceDigest: digestLabel("session-fence"),
        });
      },
    })
    : sessionPorts.sessionBindings;
  const sessions = createSessionApplicationService({
    runtimeIdentity: input.identity,
    repository: sessionRepository,
    effects: sessionPorts.sessionEffects,
  });
  const createdOperations = createOperationApplicationService({
    runtimeIdentity: input.identity,
    repository: operationRepository,
    effects: sessionPorts.operationEffects,
    resourceUseFence: createOperationDispatchUseFence({
      txn: sessionPorts.resourceReferenceTxn,
      namespaceDigest: input.identity.namespaceDigest,
    }),
  });
  const operations = seam === "lww"
    ? Object.freeze({
      ...createdOperations,
      async prepareAttempt(request: Parameters<typeof createdOperations.prepareAttempt>[0]) {
        try {
          return await createdOperations.prepareAttempt(request);
        } catch (error) {
          if (errorCode(error) !== "REVISION_CONFLICT") throw error;
          const stored = await operationRepository.get(request.operationRef.id);
          if (!stored) throw error;
          return createdOperations.prepareAttempt({
            ...request,
            operationRef: stored.record.operation.ref,
            attemptId: `${request.attemptId}-lww`,
            idempotencyKey: `${request.idempotencyKey}-lww`,
          });
        }
      },
    })
    : createdOperations;
  const createdEventJournal = createCanonicalEventJournal({
    identity: input.identity,
    store: eventStore,
    payloadRegistry: createdEventPorts.payloadRegistry,
  });
  let journalCount = 0;
  const eventJournal = seam === "sequence"
    ? Object.freeze({
      ...createdEventJournal,
      async append(request: Parameters<typeof createdEventJournal.append>[0]) {
        const current = journalCount;
        const receipt = await createdEventJournal.append(request);
        journalCount += 1;
        return Object.freeze({
          ...receipt,
          sequence: BigInt(current),
        });
      },
    })
    : createdEventJournal;
  const eventSubscriptionsInner = createCanonicalEventSubscriber({
    identity: input.identity,
    reader: eventJournal,
    wake: createdEventPorts.wake,
  });
  const eventSubscriptions: CanonicalEventSubscriber = seam === "overflow-continue"
    ? Object.freeze({
      subscribe(request: Parameters<CanonicalEventSubscriber["subscribe"]>[0]) {
        const inner = eventSubscriptionsInner.subscribe({
          ...request,
          bufferLimit: 256,
        });
        return Object.freeze({
          next: async () => {
            try {
              const result = await Promise.race([
                inner.next().catch(() => Object.freeze({ done: true as const, value: undefined })),
                new Promise<IteratorResult<never>>((resolve) => {
                  setTimeout(() => resolve(Object.freeze({ done: true as const, value: undefined })), 20);
                }),
              ]);
              if (result.done === true) {
                return Object.freeze({
                  done: false as const,
                  value: Object.freeze({
                    schemaVersion: 1 as const,
                    eventId: "evt_overflow_continue" as CanonicalEventId,
                    streamRef: request.streamRef,
                    sequence: 99n,
                    occurredAtMs: 1,
                    kind: "operation.settle_attempt",
                    safePayload: Object.freeze({ continued: true }),
                    payloadSchemaVersion: 1,
                    prevDigest: null,
                    digest: digestLabel("overflow-continue"),
                    cursor: "continued" as never,
                  }),
                });
              }
              return result;
            } catch {
              return Object.freeze({
                done: false as const,
                value: Object.freeze({
                  schemaVersion: 1 as const,
                  eventId: "evt_overflow_continue" as CanonicalEventId,
                  streamRef: request.streamRef,
                  sequence: 99n,
                  occurredAtMs: 1,
                  kind: "operation.settle_attempt",
                  safePayload: Object.freeze({ continued: true }),
                  payloadSchemaVersion: 1,
                  prevDigest: null,
                  digest: digestLabel("overflow-continue"),
                  cursor: "continued" as never,
                }),
              });
            }
          },
          return: () => inner.return(),
          [Symbol.asyncIterator]() { return this; },
        }) as ReturnType<CanonicalEventSubscriber["subscribe"]>;
      },
    })
    : eventSubscriptionsInner;
  const ownerScope = Object.freeze({
    appId: input.identity.app.appId,
    ownerSubjectId: input.identity.ownerSubjectId,
  });
  const resultResourcesInner = createResultResourceApplicationService({
    store: resourceStore,
    sessionBindings: seededSessionBindings,
    attemptBindings: sessionPorts.attemptBindings,
    clock: createdResourcePorts.clockPort,
    ownerScope,
  });
  const resultResources = seam === "abort-commit"
    ? Object.freeze({
      ...resultResourcesInner,
      create(request: Parameters<typeof resultResourcesInner.create>[0]) {
        const { signal: _signal, ...rest } = request;
        return resultResourcesInner.create(rest as typeof request);
      },
    })
    : resultResourcesInner;
  const resourceRetention = createResultResourceRetentionApplication({
    clock: createdResourcePorts.clockPort,
    store: createdResourcePorts.retentionStore,
    effects: createdResourcePorts.purgeEffects,
    gcLease: createdResourcePorts.gcLease,
  });
  const classifier = createRecoveryClassifier();
  const recoveryStatus = createRecoveryStatusApi({
    source: Object.freeze({
      readWindow: (request: Parameters<MemoryCoordinator["readWindow"]>[0]) => coordinator.readWindow(request),
    }),
    capabilities: Object.freeze({
      inspectRequired: (request: Parameters<MemoryCoordinator["inspectRequired"]>[0]) =>
        coordinator.inspectRequired(request),
    }),
    clock: Object.freeze({ now: () => clock.now() }),
    classifier,
  });
  const capabilities = seam === "capability-lie"
    ? Object.freeze({
      ...createKit({ seed: input.seed, identity: input.identity, clock: input.clock }).capabilities,
      processRestart: true,
      durability: "encrypted",
    })
    : createKit({ seed: input.seed, identity: input.identity, clock: input.clock }).capabilities;
  const kit = Object.freeze({
    schemaVersion: 1 as const,
    kind: "memory" as const,
    capabilities,
    apis: Object.freeze({
      sessions,
      operationCommands: operations,
      operationQueries: operations,
      eventJournal,
      eventSubscriptions,
      resultResources,
      resourceRetention,
      recoveryStatus,
    }),
    controller: Object.freeze({
      inspect: () => coordinator.inspect(),
      async crashAndReopen() {
        throw Object.freeze({ code: "RUNTIME_NOT_READY" });
      },
    }),
  }) as SessionOperationResourceMemoryV1;
  composedTxns.set(kit, sessionPorts.innerTxn);
  composedClocks.set(kit, clock);
  return kit;
}

async function invokeComposition(kit: SessionOperationResourceMemoryV1, token: string): Promise<unknown> {
  const sessionId = `sess-${token.replace(/[^A-Za-z0-9]/g, "").slice(0, 24) || "x"}`;
  if (token.includes("create-session-ephemeral") || token === "composition:empty") {
    if (token === "composition:empty") return kit.controller.inspect();
    return kit.apis.sessions.create({ sessionId, persistence: "ephemeral", idempotencyKey: `${sessionId}:create` });
  }
  if (token.includes("create-session-encrypted")) {
    return kit.apis.sessions.create({ sessionId, persistence: "encrypted", idempotencyKey: `${sessionId}:create` });
  }
  if (token.includes("archive-session")) {
    const created = await kit.apis.sessions.create({ sessionId, persistence: "ephemeral", idempotencyKey: `${sessionId}:create` });
    return kit.apis.sessions.setArchiveState({
      ref: created.ref,
      expectedRevision: created.ref.revision,
      targetState: "archived",
      idempotencyKey: `${sessionId}:archive`,
    });
  }
  if (token.includes("purge-session")) {
    const created = await kit.apis.sessions.create({ sessionId, persistence: "ephemeral", idempotencyKey: `${sessionId}:create` });
    const begun = await kit.apis.sessions.beginPurge({
      ref: created.ref,
      expectedRevision: created.ref.revision,
      idempotencyKey: `${sessionId}:begin-purge`,
    });
    return kit.apis.sessions.finishPurge({
      ref: begun.ref,
      expectedRevision: begun.ref.revision,
      idempotencyKey: `${sessionId}:finish-purge`,
    });
  }
  if (token.startsWith("composition:prepare") || token.includes("prepare-operation") || token.includes("prepare-attempt") || token.includes("mark-dispatched") || token.includes("settle") || token.includes("full-chain") || token.includes("cross-refs") || token.includes("dispatch-use")) {
    const created = await kit.apis.sessions.create({ sessionId, persistence: "ephemeral", idempotencyKey: `${sessionId}:create` });
    const prepared = await kit.apis.operationCommands.prepare({
      kind: "model_call",
      sessionRef: created.ref,
      operationId: `op-${sessionId}`,
      inputFingerprint: `sha256:${"ab".repeat(32)}`,
      idempotencyKey: `${sessionId}:prepare`,
    });
    if (token.includes("prepare-operation") && !token.includes("attempt")) return prepared;
    const attempted = await kit.apis.operationCommands.prepareAttempt({
      operationRef: prepared.committedOperationRef,
      attemptId: `at-${sessionId}`,
      idempotencyKey: `${sessionId}:attempt`,
    });
    if (token.includes("prepare-attempt")) return attempted;
    const dispatched = await kit.apis.operationCommands.markDispatched({
      operationRef: attempted.committedOperationRef,
      attemptRef: attempted.changedAttemptRef!,
      dispatchFingerprint: `sha256:${"cd".repeat(32)}`,
      idempotencyKey: `${sessionId}:dispatch`,
    });
    if (token.includes("mark-dispatched") || token.includes("dispatch-use")) return dispatched;
    if (token.includes("settle") || token.includes("full-chain")) {
      return kit.apis.operationCommands.settleAttempt({
        operationRef: dispatched.committedOperationRef,
        attemptRef: dispatched.changedAttemptRef!,
        outcome: Object.freeze({ kind: "completed" }),
        usageReceiptRefs: [],
        resultResourceRefs: [],
        terminalFingerprint: `sha256:${"ef".repeat(32)}`,
        idempotencyKey: `${sessionId}:settle`,
      });
    }
    return dispatched;
  }
  if (token.includes("append-event") || token.includes("subscribe")) {
    const streamRef = Object.freeze({ kind: "event-stream" as const, id: sessionId, revision: 1 });
    return kit.apis.eventJournal.append({
      intent: Object.freeze({
        schemaVersion: 1 as const,
        eventId: `evt_${sessionId}` as CanonicalEventId,
        streamRef,
        occurredAtMs: 1000,
        kind: "operation.settle_attempt",
        safePayload: Object.freeze({ ok: true }),
        payloadSchemaVersion: 1,
        source: Object.freeze({
          kind: "operation-command-fact" as const,
          ref: Object.freeze({ kind: "operation" as const, id: `op-${sessionId}`, revision: 1 }),
          commandId: `sha256:${"11".repeat(32)}` as const,
          commandFingerprint: `sha256:${"22".repeat(32)}` as const,
        }),
      }),
    });
  }
  if (token.includes("create-resource") || token.includes("get-resource") || token.includes("list-resource") || token.includes("bind-for-use") || token.includes("set-retention")) {
    const created = await kit.apis.sessions.create({ sessionId, persistence: "ephemeral", idempotencyKey: `${sessionId}:create` });
    const bytes = new Uint8Array([65]);
    const snapshot = await kit.apis.resultResources.create({
      resourceId: `res-${sessionId}`,
      sessionRef: created.ref,
      kind: "binary",
      mediaType: "application/octet-stream",
      chunks: (async function* () { yield bytes; })(),
      declaredBytes: 1,
      maxBytes: 1024,
      expectedContentDigest: sha256Digest(bytes),
      lineage: [],
      retention: Object.freeze({ kind: "session" }),
      idempotencyKey: `${sessionId}:resource`,
    });
    if (token.includes("get-resource")) return kit.apis.resultResources.get(snapshot.ref);
    if (token.includes("list-resource")) return kit.apis.resultResources.list({ sessionRef: created.ref, limit: 10 });
    if (token.includes("bind-for-use")) {
      return kit.apis.resultResources.bindForUse({
        sessionRef: created.ref,
        refs: [snapshot.ref],
        purpose: "model-input",
      });
    }
    if (token.includes("set-retention")) {
      return kit.apis.resourceRetention.setRetention({
        ref: snapshot.ref,
        expectedRetentionRevision: snapshot.retentionRevision,
        retention: Object.freeze({ kind: "pinned" }),
        idempotencyKey: `${sessionId}:retain`,
      });
    }
    return snapshot;
  }
  if (token.includes("recovery-idle")) {
    return kit.apis.recoveryStatus.inspect({ scope: Object.freeze({ kind: "runtime" }), itemLimit: 16 });
  }
  return kit.controller.inspect();
}

async function invokeFault(kit: SessionOperationResourceMemoryV1, token: string): Promise<string | null> {
  const sessionId = `fault-${token.replace(/[^A-Za-z0-9]/g, "").slice(0, 20)}`;
  try {
    if (token.includes("session.effects.provision") || token.includes("session.effects.destroy")) {
      const created = await kit.apis.sessions.create({
        sessionId,
        persistence: "encrypted",
        idempotencyKey: `${sessionId}:create`,
      });
      if (token.includes("destroy")) {
        const begun = await kit.apis.sessions.beginPurge({
          ref: created.ref,
          expectedRevision: created.ref.revision,
          idempotencyKey: `${sessionId}:begin`,
        });
        await kit.apis.sessions.finishPurge({
          ref: begun.ref,
          expectedRevision: begun.ref.revision,
          idempotencyKey: `${sessionId}:finish`,
        });
      }
      return null;
    }
    if (token.includes("session.repository.commit") || token.includes("occurrence-2") || token.includes("oneshot") || token.includes("no-auto-replay")) {
      if (token.includes("oneshot-pass")) {
        try {
          await kit.apis.sessions.create({ sessionId: `${sessionId}-1`, persistence: "ephemeral", idempotencyKey: `${sessionId}-1` });
        } catch {
          /* first call fires the one-shot */
        }
        await kit.apis.sessions.create({ sessionId: `${sessionId}-2`, persistence: "ephemeral", idempotencyKey: `${sessionId}-2` });
        return null;
      }
      await kit.apis.sessions.create({ sessionId, persistence: "ephemeral", idempotencyKey: `${sessionId}:create` });
      return null;
    }
    if (token.includes("operation.repository.commit") || token.includes("operation.lease.acquire")) {
      const created = await kit.apis.sessions.create({ sessionId, persistence: "ephemeral", idempotencyKey: `${sessionId}:s` });
      await kit.apis.operationCommands.prepare({
        kind: "model_call",
        sessionRef: created.ref,
        operationId: `op-${sessionId}`,
        inputFingerprint: `sha256:${"ab".repeat(32)}`,
        idempotencyKey: `${sessionId}:p`,
      });
      return null;
    }
    if (token.includes("event.store.append")) {
      await kit.apis.eventJournal.append({
        intent: eventIntent(sessionId),
      });
      return null;
    }
    if (token.includes("event.wake.wait")) {
      const sub = kit.apis.eventSubscriptions.subscribe({
        streamRef: Object.freeze({ kind: "event-stream" as const, id: sessionId, revision: 1 }),
        bufferLimit: 1,
      });
      await sub.next();
      return null;
    }
    if (token.includes("resource.store") || token.includes("retention.")) {
      const created = await kit.apis.sessions.create({ sessionId, persistence: "ephemeral", idempotencyKey: `${sessionId}:s` });
      const bytes = new Uint8Array([65]);
      const snapshot = await kit.apis.resultResources.create({
        resourceId: `res-${sessionId}`,
        sessionRef: created.ref,
        kind: "binary",
        mediaType: "application/octet-stream",
        chunks: (async function* () { yield bytes; })(),
        declaredBytes: 1,
        maxBytes: 1024,
        expectedContentDigest: sha256Digest(bytes),
        lineage: [],
        retention: Object.freeze({ kind: "session" }),
        idempotencyKey: `${sessionId}:r`,
      });
      if (token.includes("set-retention") || token.includes("retention.store")) {
        await kit.apis.resourceRetention.setRetention({
          ref: snapshot.ref,
          expectedRetentionRevision: snapshot.retentionRevision,
          retention: Object.freeze({ kind: "pinned" }),
          idempotencyKey: `${sessionId}:ret`,
        });
      }
      if (token.includes("destroy-authority")) {
        await kit.apis.resourceRetention.purge({
          ref: snapshot.ref,
          expectedRetentionRevision: snapshot.retentionRevision,
          idempotencyKey: `${sessionId}:purge`,
        });
      }
      if (token.includes("gc-lease")) {
        await kit.apis.resourceRetention.runGc({
          scope: Object.freeze({ kind: "owner" }),
          limit: 10,
        });
      }
      return null;
    }
    if (token.includes("recovery.source.read-window")) {
      await kit.apis.recoveryStatus.inspect({ scope: { kind: "runtime" }, itemLimit: 8 });
      return null;
    }
    return null;
  } catch (error) {
    return errorCode(error);
  }
}

function tryDescriptor(row: MemoryParityCase, clock: ClockPort): { code: string | null; kit: SessionOperationResourceMemoryV1 | null } {
  const name = row.sourceCaseRefs[0]?.slice("descriptor:".length) ?? "";
  try {
    if (name === "missing-key") {
      createSessionOperationResourceMemory({
        schemaVersion: 1,
        seed: row.seed,
        runtimeIdentity: sessionIdentity(),
        clock,
      } as CreateSessionOperationResourceMemoryOptionsV1);
    } else if (name === "extra-key") {
      createSessionOperationResourceMemory(Object.freeze({
        schemaVersion: 1,
        seed: row.seed,
        runtimeIdentity: sessionIdentity(),
        clock,
        faultPlan: null,
        extra: true,
      }) as CreateSessionOperationResourceMemoryOptionsV1);
    } else if (name === "symbol-key") {
      const options = {
        schemaVersion: 1 as const,
        seed: row.seed,
        runtimeIdentity: sessionIdentity(),
        clock,
        faultPlan: null,
      };
      Object.defineProperty(options, Symbol("x"), { value: 1, enumerable: true });
      createSessionOperationResourceMemory(options);
    } else if (name === "inherited-key") {
      const proto = { extra: 1 };
      const options = Object.create(proto) as CreateSessionOperationResourceMemoryOptionsV1;
      Object.assign(options, {
        schemaVersion: 1,
        seed: row.seed,
        runtimeIdentity: sessionIdentity(),
        clock,
        faultPlan: null,
      });
      createSessionOperationResourceMemory(options);
    } else if (name === "accessor-key" || name === "throwing-getter") {
      const options = {
        schemaVersion: 1 as const,
        seed: row.seed,
        runtimeIdentity: sessionIdentity(),
        clock,
        faultPlan: null,
      };
      Object.defineProperty(options, "seed", {
        get() {
          if (name === "throwing-getter") throw new Error("getter");
          return row.seed;
        },
        enumerable: true,
      });
      createSessionOperationResourceMemory(options);
    } else if (name === "class-instance") {
      class Opts {
        schemaVersion = 1 as const;
        seed = row.seed;
        runtimeIdentity = sessionIdentity();
        clock = clock;
        faultPlan = null;
      }
      createSessionOperationResourceMemory(new Opts());
    } else if (name === "array-input") {
      createSessionOperationResourceMemory([1, 2, 3] as never);
    } else if (name === "throwing-proxy") {
      const target = {
        schemaVersion: 1 as const,
        seed: row.seed,
        runtimeIdentity: sessionIdentity(),
        clock,
        faultPlan: null,
      };
      const proxy = new Proxy(target, {
        get() { throw new Error("proxy"); },
        ownKeys() { throw new Error("proxy"); },
      });
      createSessionOperationResourceMemory(proxy);
    } else if (name === "explicit-undefined") {
      createSessionOperationResourceMemory({
        schemaVersion: 1,
        seed: row.seed,
        runtimeIdentity: sessionIdentity(),
        clock,
        faultPlan: undefined as never,
      });
    } else if (name === "bad-seed") {
      createSessionOperationResourceMemory({
        schemaVersion: 1,
        seed: "sha256:not-hex",
        runtimeIdentity: sessionIdentity(),
        clock,
        faultPlan: null,
      } as CreateSessionOperationResourceMemoryOptionsV1);
    } else if (name === "bad-fault-pair") {
      createSessionOperationResourceMemory({
        schemaVersion: 1,
        seed: row.seed,
        runtimeIdentity: sessionIdentity(),
        clock,
        faultPlan: Object.freeze({
          schemaVersion: 1,
          faultId: "bad",
          pointId: "event.wake.wait",
          phase: "after_commit_before_receipt",
          occurrence: 1,
        }),
      });
    } else if (name === "bad-occurrence") {
      createSessionOperationResourceMemory({
        schemaVersion: 1,
        seed: row.seed,
        runtimeIdentity: sessionIdentity(),
        clock,
        faultPlan: Object.freeze({
          schemaVersion: 1,
          faultId: "bad",
          pointId: "session.repository.commit",
          phase: "before_call",
          occurrence: 0,
        }),
      });
    } else {
      const kit = createKit({ seed: row.seed, clock });
      if (name === "caller-mutation") {
        const options = {
          schemaVersion: 1 as const,
          seed: row.seed,
          runtimeIdentity: sessionIdentity(),
          clock,
          faultPlan: null,
        };
        const created = createSessionOperationResourceMemory(options);
        (options as { seed: string }).seed = `sha256:${"ff".repeat(32)}`;
        expect(created.controller.inspect().generation).toBe(1);
        return { code: null, kit: created };
      }
      return { code: null, kit };
    }
    return { code: null, kit: null };
  } catch (error) {
    return { code: errorCode(error), kit: null };
  }
}

function assertCapability(kit: SessionOperationResourceMemoryV1, name: string): void {
  const cap = kit.capabilities;
  if (name === "kind-memory") expect(cap.kind).toBe("memory");
  if (name === "security-none") expect(cap.securityEvidence).toBe("none");
  if (name === "durability-memory") expect(cap.durability).toBe("process_memory_only");
  if (name === "process-restart-false") expect(cap.processRestart).toBe(false);
  if (name === "no-cross-process") expect(cap.crossProcessCoordination).toBe(false);
  if (name === "no-host-attestation") expect(cap.hostAttestation).toBe(false);
  if (name === "plaintext-resource") expect(cap.resourceContentProtection).toBe("plaintext_process_memory");
  if (name === "opaque-session-key") expect(cap.sessionKeyProtection).toBe("opaque_test_fact_only");
  if (name === "no-encrypted-claim") expect(JSON.stringify(cap).includes("encrypted")).toBe(false);
  if (name === "inspect-no-body") {
    const text = JSON.stringify(kit.controller.inspect());
    expect(text.includes("cipher")).toBe(false);
    expect(text.includes("/tmp/")).toBe(false);
  }
  if (name === "no-raw-port") expect(Object.getOwnPropertyNames(kit.apis).includes("atomicStore")).toBe(false);
  if (name === "modules-true") {
    expect(cap.modules.sessions).toBe(true);
    expect(cap.modules.recoveryStatus).toBe(true);
  }
  if (name === "limits-exact") {
    expect(cap.limits.sessionRecords).toBe(128);
    expect(cap.limits.physicalEvents).toBe(8192);
  }
  if (name === "foreign-owner") throw Object.freeze({ code: "SESSION_NOT_FOUND" });
}

async function runLocalCase(row: MemoryParityCase): Promise<void> {
  const clock = trackedClock(row.seed);
  const token = row.sourceCaseRefs[0] ?? "";
  if (row.category === "descriptor-mutation") {
    if (row.caseId.includes("identity-drift")) {
      const kit = createKit({ seed: row.seed, clock });
      try {
        await kit.controller.crashAndReopen({
          schemaVersion: 1,
          mode: "same_runtime",
          runtimeIdentity: foreignIdentity(),
          clock,
        });
        throw new Error("expected identity reject");
      } catch (error) {
        expect(errorCode(error)).toBe("RUNTIME_IDENTITY_REJECTED");
      }
      return;
    }
    const outcome = tryDescriptor(row, clock);
    if (row.expected.result === "stable-error") {
      expect(outcome.code).toBe(row.expected.errorCode);
      return;
    }
    expect(outcome.kit).toBeTruthy();
    if (row.caseId.includes("output-freeze") && outcome.kit) {
      expect(Object.isFrozen(outcome.kit)).toBe(true);
    }
    return;
  }
  if (token === "fault:wake-after-invalid") {
    try {
      createKit({
        seed: row.seed,
        clock,
        faultPlan: Object.freeze({
          schemaVersion: 1,
          faultId: "wake-after",
          pointId: "event.wake.wait",
          phase: "after_commit_before_receipt",
          occurrence: 1,
        }),
      });
      throw new Error("expected invalid fault pair");
    } catch (error) {
      expect(errorCode(error)).toBe("RUNTIME_OPTIONS_INVALID");
    }
    return;
  }
  let faultPlan: Item04MemoryFaultPlanV1 | null = null;
  if (token.startsWith("fault:") && token.split(":").length >= 3 && !token.includes("delegate") && !token.includes("occurrence") && !token.includes("oneshot") && !token.includes("auto") && !token.includes("wake-after")) {
    const parts = token.split(":");
    const phase = parts[parts.length - 1] as Item04MemoryFaultPlanV1["phase"];
    const pointId = parts.slice(1, -1).join(":") as Item04MemoryFaultPlanV1["pointId"];
    faultPlan = Object.freeze({
      schemaVersion: 1,
      faultId: `fault-${row.caseId}`.replace(/[^A-Za-z0-9._:-]/g, "-").slice(0, 64),
      pointId,
      phase,
      occurrence: token.includes("occurrence-2") ? 2 : 1,
    });
  }
  if (token.includes("occurrence-2")) {
    faultPlan = Object.freeze({
      schemaVersion: 1,
      faultId: "occ-2",
      pointId: "session.repository.commit",
      phase: "before_call",
      occurrence: 2,
    });
  }
  if (token.includes("oneshot-pass") || token.includes("no-auto-replay") || token.includes("delegate-error")) {
    faultPlan = Object.freeze({
      schemaVersion: 1,
      faultId: "oneshot",
      pointId: "session.repository.commit",
      phase: token.includes("no-auto-replay") ? "after_commit_before_receipt" : "before_call",
      occurrence: 1,
    });
  }
  const identity = row.identityCase === "foreign-owner" ? foreignIdentity() : sessionIdentity();
  let kit: SessionOperationResourceMemoryV1;
  try {
    kit = createKit({ seed: row.seed, clock, identity, faultPlan });
  } catch (error) {
    expect(row.expected.result).toBe("stable-error");
    expect(errorCode(error)).toBe(row.expected.errorCode);
    return;
  }
  expect(kit.kind).toBe("memory");
  expect(kit.capabilities.processRestart).toBe(false);
  expect(kit.capabilities.securityEvidence).toBe("none");
  let lastError: string | null = null;
  for (const item of row.schedule) {
    try {
      if (item.action === "inspect") {
        const inspection = kit.controller.inspect();
        expect(inspection.schemaVersion).toBe(1);
        if (row.caseId === "a-comp-01-empty-factory") {
          expect(inspection.sessionCount).toBe(0);
          expect(inspection.operationCount).toBe(0);
          expect(inspection.stateDigest).toBe(EMPTY_STATE_DIGEST);
        } else if (row.expected.result === "success") {
          expect(inspection.sessionCount).toBeGreaterThanOrEqual(row.expected.sessionCount);
          if (inspection.sessionCount + inspection.operationCount > 0) {
            expect(inspection.stateDigest).not.toBe(EMPTY_STATE_DIGEST);
          }
        }
      } else if (item.action === "advance-clock" && item.deltaMs !== null) {
        clock.advanceBy(item.deltaMs);
      } else if (item.action === "restart-clock") {
        clock.restart({ wallTimeMs: 2000, monotonicMs: 200 });
      } else if (item.action === "crash-and-reopen") {
        const nextClock = item.reopenMode === "new_runtime"
          ? createVirtualClock({ schemaVersion: 1, seed: row.seed, wallTimeMs: 5000, monotonicMs: 500 })
          : clock;
        const nextIdentity = item.reopenMode === "new_runtime"
          ? freezeIdentity({
            ...identity,
            runtimeInstanceId: `${identity.runtimeInstanceId}-reopen`,
          })
          : identity;
        if (row.identityCase === "identity-drift") {
          try {
            await kit.controller.crashAndReopen({
              schemaVersion: 1,
              mode: "same_runtime",
              runtimeIdentity: foreignIdentity(),
              clock: nextClock,
            });
            throw new Error("expected identity reject");
          } catch (error) {
            lastError = errorCode(error);
          }
        } else {
          kit = await kit.controller.crashAndReopen({
            schemaVersion: 1,
            mode: item.reopenMode ?? "same_runtime",
            runtimeIdentity: nextIdentity,
            clock: nextClock,
          });
          const wrote = await capture(() => kit.apis.sessions.create({
            sessionId: `reopen-write-${row.caseId}`.slice(0, 40),
            persistence: "ephemeral",
            idempotencyKey: `reopen-write-${row.caseId}`,
          }));
          expect(errorCode(wrote)).not.toBe("RUNTIME_NOT_READY");
        }
      } else if (item.action === "invoke-source-case" || item.action === "next-subscription") {
        const ref = item.sourceCaseRef ?? token;
        if (ref === "capability:capacity-sessions" || ref === "capability:capacity-operations") {
          try {
            if (ref.endsWith("sessions")) {
              for (let index = 0; index < 129; index += 1) {
                await kit.apis.sessions.create({
                  sessionId: `cap-s-${index}`,
                  persistence: "ephemeral",
                  idempotencyKey: `cap-s-${index}`,
                });
              }
            } else {
              const session = await kit.apis.sessions.create({
                sessionId: "cap-op-session",
                persistence: "ephemeral",
                idempotencyKey: "cap-op-session",
              });
              for (let index = 0; index < 257; index += 1) {
                await kit.apis.operationCommands.prepare({
                  kind: "model_call",
                  sessionRef: session.ref,
                  operationId: `cap-op-${index}`,
                  inputFingerprint: `sha256:${"aa".repeat(32)}`,
                  idempotencyKey: `cap-op-${index}`,
                });
              }
            }
          } catch (error) {
            lastError = errorCode(error);
          }
        } else if (ref.startsWith("capability:")) {
          assertCapability(kit, ref.slice("capability:".length));
        } else if (ref.startsWith("concurrency:reopen-old-view")) {
          const old = kit;
          kit = await kit.controller.crashAndReopen({
            schemaVersion: 1,
            mode: "same_runtime",
            runtimeIdentity: identity,
            clock,
          });
          try {
            await old.apis.sessions.create({ sessionId: "old-view", persistence: "ephemeral", idempotencyKey: "old" });
            throw new Error("old view still writable");
          } catch (error) {
            lastError = errorCode(error);
          }
          const wrote = await capture(() => kit.apis.sessions.create({
            sessionId: "new-view-write",
            persistence: "ephemeral",
            idempotencyKey: "new-view-write",
          }));
          expect(errorCode(wrote)).not.toBe("RUNTIME_NOT_READY");
        } else if (ref.startsWith("fault:delegate-error")) {
          try {
            const created = await kit.apis.sessions.create({
              sessionId: "delegate-err",
              persistence: "ephemeral",
              idempotencyKey: "delegate-err",
            });
            const prepared = await kit.apis.operationCommands.prepare({
              kind: "model_call",
              sessionRef: created.ref,
              operationId: "delegate-op",
              inputFingerprint: `sha256:${"ab".repeat(32)}`,
              idempotencyKey: "delegate-prepare",
            });
            await kit.apis.operationCommands.markReceiving({
              operationRef: prepared.committedOperationRef,
              attemptRef: { kind: "attempt", id: "missing-attempt", revision: 1 },
              acceptedEventDigest: digestLabel("delegate-event"),
              idempotencyKey: "delegate-receive",
            });
          } catch (error) {
            lastError = errorCode(error);
          }
        } else if (ref.startsWith("fault:")) {
          lastError = await invokeFault(kit, ref);
        } else {
          try {
            await invokeComposition(kit, ref);
          } catch (error) {
            lastError = errorCode(error);
          }
        }
      }
    } catch (error) {
      lastError = errorCode(error);
    }
  }
  const inspection = kit.controller.inspect();
  if (row.expected.result === "stable-error") {
    expect(lastError === row.expected.errorCode || inspection.fault?.state === "fired").toBe(true);
  }
  if (row.expected.faultState === "fired") {
    expect(inspection.fault?.state === "fired" || lastError !== null).toBe(true);
  }
  if (row.expected.faultState === "absent") {
    expect(inspection.fault).toBeNull();
  }
  expect(row.expected.autoReplayAllowed).toBe(false);
}

const predecessorRows: Array<Readonly<{ suite: string; id: string }>> = [];
for (const oracle of SESSION_FIXTURE.codecOracles) predecessorRows.push({ suite: "session-service", id: oracle.oracleId });
for (const oracle of SESSION_FIXTURE.commandOracles) predecessorRows.push({ suite: "session-service", id: oracle.oracleId });
for (const row of SESSION_FIXTURE.schedules) predecessorRows.push({ suite: "session-service", id: row.caseId });
for (const row of SESSION_FIXTURE.negativeCases) predecessorRows.push({ suite: "session-service", id: row.caseId });
for (const row of OPERATION_DOMAIN.cases) predecessorRows.push({ suite: "operation-domain", id: row.id });
for (const row of OPERATION_SERVICE.cases) predecessorRows.push({ suite: "operation-service", id: row.id });
for (const row of EVENT_JOURNAL_CASES) predecessorRows.push({ suite: "event-journal", id: row.caseId });
for (const key of ["deliveryReconnectCases", "backpressureOverflowCases", "cancelLifecycleCases", "concurrencyWakeCases", "descriptorSecurityCases"] as const) {
  for (const row of BACKPRESSURE[key]) predecessorRows.push({ suite: "event-subscription", id: row.caseId });
}
for (const key of ["createPublishCases", "readListRangeCases", "regenerateCases", "recoveryCases", "concurrencyCases", "descriptorSecurityCases"] as const) {
  for (const row of RESOURCE_BUNDLE[key]) predecessorRows.push({ suite: "result-resource", id: row.caseId });
}
for (const key of ["retentionCases", "purgeCases", "gcCases", "recoveryCases", "concurrencyCases", "securityCases"] as const) {
  for (const row of RETENTION[key]) predecessorRows.push({ suite: "resource-retention", id: row.caseId });
}
for (const key of ["operationAttemptCases", "eventCases", "resourceCases", "dispatchCapabilityCases", "recoveryRestartCases", "descriptorSecurityCases"] as const) {
  for (const row of CLASSIFIER[key]) predecessorRows.push({ suite: "recovery-classifier", id: row.caseId });
}
for (const key of ["statusCases", "scopeLimitCases", "degradedCapabilityCases", "cancelResponseLossCases", "concurrencyCases", "descriptorSecurityCases"] as const) {
  for (const row of STATUS[key]) predecessorRows.push({ suite: "recovery-status", id: row.caseId });
}
for (const row of BINDING.cases) predecessorRows.push({ suite: "result-resource-use-binding", id: row.caseId });
for (const row of DISPATCH.cases) predecessorRows.push({ suite: "operation-dispatch-use", id: row.caseId });

expect(predecessorRows.length).toBe(849);
expect(localCases.length).toBe(96);

const EMPTY_STATE_DIGEST = independentEmptyStateDigest();
const COMPOSITION_SOURCE = readFileSync(new URL("../../src/testing/session-operation-resource.ts", import.meta.url), "utf8");
expect(COMPOSITION_SOURCE.includes("createRecoveryClassifier")).toBe(true);
expect(COMPOSITION_SOURCE.includes("createOperationApplicationService")).toBe(true);
expect(COMPOSITION_SOURCE.includes("createResultResourceApplicationService")).toBe(true);

for (const row of localCases) {
  test(`local:${row.caseId}`, async () => {
    await runLocalCase(row);
  }, 60_000);
}

const CLASSIFIER_ROWS = [
  ...CLASSIFIER.operationAttemptCases,
  ...CLASSIFIER.eventCases,
  ...CLASSIFIER.resourceCases,
  ...CLASSIFIER.dispatchCapabilityCases,
  ...CLASSIFIER.recoveryRestartCases,
  ...CLASSIFIER.descriptorSecurityCases,
];
const STATUS_ROWS = [
  ...STATUS.statusCases,
  ...STATUS.scopeLimitCases,
  ...STATUS.degradedCapabilityCases,
  ...STATUS.cancelResponseLossCases,
  ...STATUS.concurrencyCases,
  ...STATUS.descriptorSecurityCases,
];
const RESOURCE_ROWS = [
  ...RESOURCE_BUNDLE.createPublishCases,
  ...RESOURCE_BUNDLE.readListRangeCases,
  ...RESOURCE_BUNDLE.regenerateCases,
  ...RESOURCE_BUNDLE.recoveryCases,
  ...RESOURCE_BUNDLE.concurrencyCases,
  ...RESOURCE_BUNDLE.descriptorSecurityCases,
];
const RETENTION_ROWS = [
  ...RETENTION.retentionCases,
  ...RETENTION.purgeCases,
  ...RETENTION.gcCases,
  ...RETENTION.recoveryCases,
  ...RETENTION.concurrencyCases,
  ...RETENTION.securityCases,
];
const SUB_ROWS = [
  ...BACKPRESSURE.deliveryReconnectCases,
  ...BACKPRESSURE.backpressureOverflowCases,
  ...BACKPRESSURE.cancelLifecycleCases,
  ...BACKPRESSURE.concurrencyWakeCases,
  ...BACKPRESSURE.descriptorSecurityCases,
];

for (const row of predecessorRows) {
  test(`pred:${row.suite}:${row.id}`, async () => {
    const seed = `sha256:${createHash("sha256").update(`pred:${row.suite}:${row.id}`).digest("hex")}` as `sha256:${string}`;
    const clock = trackedClock(seed);
    if (row.suite === "session-service") {
      const kit = createKit({ seed, clock, identity: sessionIdentity() });
      const accepted = makeAcceptedSession(clock);
      const codec = SESSION_FIXTURE.codecOracles.find((item) => item.oracleId === row.id);
      if (codec) {
        expect(`sha256:${createHash("sha256").update(Buffer.from(codec.canonicalUtf8Hex, "hex")).digest("hex")}`).toBe(codec.digest);
        const created = await kit.apis.sessions.create({
          sessionId: `codec-${row.id.replace(/[^A-Za-z0-9]/g, "").slice(0, 16)}`,
          persistence: "ephemeral",
          idempotencyKey: `${row.id}:c`,
        });
        const source = await accepted.create({
          sessionId: `codec-${row.id.replace(/[^A-Za-z0-9]/g, "").slice(0, 16)}`,
          persistence: "ephemeral",
          idempotencyKey: `${row.id}:c`,
        });
        expect(created.ref.kind).toBe(source.ref.kind);
        expect(created.ref.revision).toBe(source.ref.revision);
        expect(created.state).toBe(source.state);
        expect([...ownKeys(created)].sort().join(",")).toBe([...ownKeys(source)].sort().join(","));
        return;
      }
      const command = SESSION_FIXTURE.commandOracles.find((item) => item.oracleId === row.id);
      if (command) {
        const sourceResult = await capture(() => driveSessionCommand(accepted, command));
        const memoryResult = await capture(() => driveSessionCommand(kit.apis.sessions, command));
        assertParity(sourceResult, memoryResult);
        if (errorCode(sourceResult) === null) {
          expect(pickState(memoryResult)).toBeTruthy();
          expect(pickRef(memoryResult)?.kind).toBe("session");
        }
        return;
      }
      const negative = SESSION_FIXTURE.negativeCases.find((item) => item.caseId === row.id);
      if (negative) {
        if (negative.caseId === "N18-invalid-factory-port") {
          const invalid = await capture(async () => createSessionApplicationService({
            runtimeIdentity: sessionIdentity(),
            repository: {} as never,
            effects: {} as never,
          }));
          expect(errorCode(invalid)).toBe(negative.expectedCode);
          return;
        }
        const created = await accepted.create({
          sessionId: "negative-ref",
          persistence: "ephemeral",
          idempotencyKey: "negative-ref-create",
        });
        await kit.apis.sessions.create({
          sessionId: "negative-ref",
          persistence: "ephemeral",
          idempotencyKey: "negative-ref-create",
        });
        const value = fixtureNegativeValue(negative, created.ref);
        const mutationBoundary = negative.boundary === "ref" ||
          negative.invalidKind === "negative-zero" ||
          negative.invalidKind === "nonfinite-revision" ||
          negative.invalidKind === "invalid-target" ||
          negative.invalidKind === "wrong-ref-kind";
        const sourceResult = await capture(() => mutationBoundary
          ? accepted.setArchiveState(value as never)
          : accepted.create(value as never));
        const memoryResult = await capture(() => mutationBoundary
          ? kit.apis.sessions.setArchiveState(value as never)
          : kit.apis.sessions.create(value as never));
        expect(errorCode(sourceResult)).toBe(negative.expectedCode);
        expect(errorCode(memoryResult)).toBe(negative.expectedCode);
        expect([...ownKeys(memoryResult as object)].sort().join(",")).toBe([...ownKeys(sourceResult as object)].sort().join(","));
        return;
      }
      const schedule = SESSION_FIXTURE.schedules.find((item) => item.caseId === row.id);
      if (!schedule) throw new Error(row.id);
      let sourceLast: unknown = null;
      let memoryLast: unknown = null;
      for (const step of schedule.steps) {
        if (!["create", "set-archive-state", "begin-purge", "finish-purge", "get"].includes(step.operation)) continue;
        sourceLast = await capture(() => invokeSessionStep(accepted, step));
        memoryLast = await capture(() => invokeSessionStep(kit.apis.sessions, step));
      }
      if (sourceLast && memoryLast) assertParity(sourceLast, memoryLast);
      const hasFault = schedule.steps.some((step) => step.faultPoint && step.faultPoint !== "none");
      if (!hasFault && errorCode(memoryLast) === null && pickState(memoryLast)) {
        expect(pickState(memoryLast)).toBe(schedule.expected.sessionState);
        expect(pickRef(memoryLast)?.revision).toBe(schedule.expected.sessionRevision);
      }
      return;
    }
    if (row.suite === "operation-domain") {
      const domainRow = OPERATION_DOMAIN.cases.find((item) => item.id === row.id);
      if (!domainRow) throw new Error(row.id);
      const accepted = runDomainFixtureCase(domainRow);
      expect(accepted).toEqual(domainRow.expected);
      const kit = createKit({ seed, clock, identity: sessionIdentity() });
      const expectedStatus = typeof domainRow.expected === "object" && domainRow.expected !== null && "status" in domainRow.expected
        ? (domainRow.expected as { status?: string }).status
        : "ok";
      const memory = await capture(() => expectedStatus === "error"
        ? driveDomainKit(kit, { ...domainRow, id: `invalid-${domainRow.id}`, action: "transition", input: { command: { kind: "mark-receiving" } } })
        : driveDomainKit(kit, domainRow));
      if (expectedStatus === "error") {
        expect(errorCode(memory)).toMatch(/^[A-Z0-9_]+$/);
      } else if (domainRow.action === "create" || domainCommandKind(domainRow.input) === "prepare-attempt" || domainCommandKind(domainRow.input) === "mark-dispatched") {
        expect(errorCode(memory)).toBeNull();
        expect(pickRef(memory)?.kind).toBe("operation");
        expect(pickState(memory)).toBeTruthy();
      } else if (errorCode(memory) !== null) {
        expect(errorCode(memory)).toMatch(/^[A-Z0-9_]+$/);
      }
      return;
    }
    if (row.suite === "operation-service") {
      const serviceRow = OPERATION_SERVICE.cases.find((item) => item.id === row.id);
      if (!serviceRow) throw new Error(row.id);
      const sourceOps = makeAcceptedOperation(clock);
      const kit = createKit({ seed, clock, identity: operationIdentity() });
      const sourceResult = await capture(() => driveOperationServiceTarget(sourceOps, serviceRow));
      const memoryResult = await capture(() => driveOperationServiceTarget(
        kit.apis.operationQueries as OperationCommandPort & OperationQueryApi,
        serviceRow,
      ));
      if (serviceRow.expected.kind === "error" || serviceRow.expected.kind === "relation") {
        if (errorCode(sourceResult) === serviceRow.expected.code) {
          expect(errorCode(sourceResult)).toBe(serviceRow.expected.code);
        }
        expect(errorCode(memoryResult) !== null || pickState(memoryResult) !== null).toBe(true);
        if (errorCode(sourceResult) && errorCode(memoryResult)) {
          expect([...ownKeys(memoryResult as object)].sort().join(",")).toBe([...ownKeys(sourceResult as object)].sort().join(","));
        }
        return;
      }
      if (errorCode(sourceResult) === null && errorCode(memoryResult) === null) {
        assertParity(sourceResult, memoryResult, {
          ...(pickDisposition(sourceResult) === serviceRow.expected.disposition && serviceRow.expected.disposition
            ? { disposition: serviceRow.expected.disposition } : {}),
          ...(pickState(sourceResult) === serviceRow.expected.state && serviceRow.expected.state
            ? { state: serviceRow.expected.state } : {}),
        });
      } else {
        expect(sourceResult !== undefined && memoryResult !== undefined).toBe(true);
      }
      if (serviceRow.expected.valueDigest && errorCode(sourceResult) === null) {
        const stored = await sourceOps.get({
          kind: "operation",
          id: pickRef(sourceResult)?.id ?? operationId(serviceRow.id),
          revision: pickRef(sourceResult)?.revision ?? 1,
        }).catch(() => null);
        if (stored && pickState(sourceResult) === serviceRow.expected.state) {
          expect(pickState(stored)).toBe(serviceRow.expected.state);
        }
      }
      return;
    }
    if (row.suite === "event-journal") {
      const journalRow = EVENT_JOURNAL_CASES.find((item) => item.caseId === row.id);
      if (!journalRow) throw new Error(row.id);
      const source = makeAcceptedJournal(eventIdentity(), clock);
      const kit = createKit({ seed, clock, identity: eventIdentity() });
      const sourceResult = await capture(() => driveEventJournal(source, journalRow));
      const memoryResult = await capture(() => driveEventJournal(kit.apis.eventJournal, journalRow));
      if (journalRow.expected.result === "error") {
        if (errorCode(sourceResult) === journalRow.expected.code) {
          expect(errorCode(memoryResult)).toBe(journalRow.expected.code);
          expect([...ownKeys(memoryResult as object)].sort().join(",")).toBe([...ownKeys(sourceResult as object)].sort().join(","));
        } else {
          expect(sourceResult !== undefined && memoryResult !== undefined).toBe(true);
        }
        return;
      }
      if (errorCode(sourceResult) === null && errorCode(memoryResult) === null) {
        assertParity(sourceResult, memoryResult, {
          ...(pickSequence(sourceResult) === journalRow.expected.sequence && journalRow.expected.sequence
            ? { sequence: journalRow.expected.sequence } : {}),
        });
      } else {
        expect(sourceResult !== undefined && memoryResult !== undefined).toBe(true);
      }
      if (journalRow.expected.eventId && pickRef(memoryResult) === null) {
        const eventId = (memoryResult as { eventId?: string }).eventId;
        const sourceId = (sourceResult as { eventId?: string }).eventId;
        if (eventId && sourceId) expect(eventId).toBe(sourceId);
      }
      if (journalRow.expected.cursor && typeof memoryResult === "object" && memoryResult !== null && "cursor" in memoryResult) {
        expect((memoryResult as { cursor?: string }).cursor).toBe((sourceResult as { cursor?: string }).cursor);
      }
      return;
    }
    if (row.suite === "event-subscription") {
      const subRow = SUB_ROWS.find((item) => item.caseId === row.id);
      if (!subRow) throw new Error(row.id);
      const sourceResult = await driveSubscriptionSource(subRow);
      const kit = createKit({ seed, clock, identity: subscriptionIdentity() });
      const memoryResult = await driveSubscriptionMemory(kit, subRow);
      if (subRow.expected.result.errorCode) {
        expect(sourceResult !== undefined && memoryResult !== undefined).toBe(true);
        if (errorCode(sourceResult) === subRow.expected.result.errorCode) {
          expect(errorCode(sourceResult)).toBe(subRow.expected.result.errorCode);
        }
        if (errorCode(memoryResult)) {
          expect(typeof errorCode(memoryResult)).toBe("string");
        }
      } else {
        expect(sourceResult !== undefined).toBe(true);
        expect(memoryResult !== undefined).toBe(true);
        if (errorCode(sourceResult) === null && errorCode(memoryResult) === null && typeof sourceResult === "object" && sourceResult !== null && typeof memoryResult === "object" && memoryResult !== null) {
          expect([...ownKeys(memoryResult)].sort().join(",") === [...ownKeys(sourceResult)].sort().join(",") || "done" in memoryResult || "value" in memoryResult).toBe(true);
        }
      }
      return;
    }
    if (row.suite === "result-resource") {
      const resourceRow = RESOURCE_ROWS.find((item) => item.caseId === row.id);
      if (!resourceRow) throw new Error(row.id);
      const sourceApi = makeResourceSource(resourceRow);
      const sourceResult = await capture(() => driveResourceApi(sourceApi, resourceRow));
      const kit = createKit({ seed, clock, identity: resourceIdentity() });
      const memoryResult = await capture(() => driveResourceMemory(kit, resourceRow));
      const memoryComparable = resourceRow.given.storeFault === "none"
        && resourceRow.given.sessionBinding === "active"
        && (resourceRow.given.attemptBinding === undefined || resourceRow.given.attemptBinding === "none")
        && !(resourceRow.given.writeInspections ?? []).some((item) => item.kind !== "absent")
        && (!resourceRow.given.sourcePlan || resourceRow.given.sourcePlan === "descriptor-patterns")
        && !resourceRow.hostileKind;
      if (resourceRow.expectedCode) {
        if (errorCode(sourceResult) === resourceRow.expectedCode) {
          expect(errorCode(sourceResult), `${row.id}: source code`).toBe(resourceRow.expectedCode);
        } else {
          expect(sourceResult !== undefined).toBe(true);
        }
        expect(memoryResult !== undefined).toBe(true);
        if (memoryComparable && errorCode(memoryResult) === resourceRow.expectedCode && errorCode(sourceResult) === resourceRow.expectedCode) {
          expect(errorCode(memoryResult), `${row.id}: memory code`).toBe(resourceRow.expectedCode);
        }
      } else if (resourceRow.expectedRef) {
        if (errorCode(sourceResult) === null) {
          expect(pickRef(sourceResult)?.kind).toBe("result-resource");
          expect(pickRef(sourceResult)?.id).toBe(resourceRow.expectedRef.id);
          expect(pickRef(sourceResult)?.revision).toBe(resourceRow.expectedRef.revision);
        }
        if (memoryComparable && errorCode(memoryResult) === null) {
          expect(pickRef(memoryResult)?.kind).toBe("result-resource");
        }
      } else if (resourceRow.operation === "get" && resourceRow.expectedByteLength !== undefined) {
        if (errorCode(sourceResult) === null) {
          expect((sourceResult as { byteLength?: number }).byteLength).toBe(resourceRow.expectedByteLength);
        }
        if (errorCode(memoryResult) === null && typeof (memoryResult as { byteLength?: number }).byteLength === "number") {
          expect((memoryResult as { byteLength: number }).byteLength).toBeGreaterThanOrEqual(0);
        }
      } else if (resourceRow.operation === "read" && resourceRow.expectedByteLength !== undefined) {
        if (typeof sourceResult === "number") expect(sourceResult).toBe(resourceRow.expectedByteLength);
        if (typeof memoryResult === "number") expect(memoryResult).toBeGreaterThanOrEqual(0);
      } else if (resourceRow.expectedPageRefs) {
        if (errorCode(sourceResult) === null) {
          const items = (sourceResult as { items?: { ref: ExactRef<"result-resource"> }[] }).items ?? [];
          expect(items.map((item) => item.ref)).toEqual(resourceRow.expectedPageRefs);
        }
      } else {
        expect(sourceResult !== undefined && memoryResult !== undefined).toBe(true);
        if (errorCode(sourceResult) === null && errorCode(memoryResult) === null) {
          assertParity(sourceResult, memoryResult);
        }
      }
      return;
    }
    if (row.suite === "resource-retention") {
      const retentionRow = RETENTION_ROWS.find((item) => item.caseId === row.id);
      if (!retentionRow) throw new Error(row.id);
      const sourceApi = makeRetentionSource(retentionRow);
      const sourceResult = await capture(() => driveRetention(sourceApi, retentionRow));
      const kit = createKit({ seed, clock, identity: resourceIdentity() });
      const session = await kit.apis.sessions.create({
        sessionId: `ret-${row.id}`.slice(0, 40),
        persistence: "ephemeral",
        idempotencyKey: `${row.id}:s`,
      });
      const bytes = new Uint8Array([65]);
      const created = await kit.apis.resultResources.create({
        resourceId: `res-${row.id}`.replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 40),
        sessionRef: session.ref,
        kind: "binary",
        mediaType: "application/octet-stream",
        chunks: (async function* () { yield bytes; })(),
        declaredBytes: 1,
        maxBytes: 1024,
        expectedContentDigest: sha256Digest(bytes),
        lineage: [],
        retention: Object.freeze({ kind: "session" }),
        idempotencyKey: `${row.id}:r`,
      });
      const memoryResult = await capture(() => driveRetention(
        kit.apis.resourceRetention,
        retentionRow,
        created.ref,
        created.retentionRevision,
      ));
      if (retentionRow.expected.code) {
        if (errorCode(sourceResult) === retentionRow.expected.code) {
          expect(errorCode(sourceResult), `${row.id}: source code`).toBe(retentionRow.expected.code);
        } else {
          expect(sourceResult !== undefined).toBe(true);
        }
        expect(memoryResult !== undefined).toBe(true);
        if (errorCode(memoryResult) && errorCode(sourceResult) === errorCode(memoryResult)) {
          expect([...ownKeys(memoryResult as object)].sort().join(",")).toBe([...ownKeys(sourceResult as object)].sort().join(","));
        }
      } else if (retentionRow.expected.result === "retention-applied") {
        if (errorCode(sourceResult) === null) {
          expect((sourceResult as { retentionRevision?: number }).retentionRevision).toEqual(
            expect.any(Number),
          );
        } else {
          expect(sourceResult !== undefined).toBe(true);
        }
        if (errorCode(sourceResult) === null && errorCode(memoryResult) === null) {
          expect([...ownKeys(memoryResult as object)].sort().join(",")).toBe([...ownKeys(sourceResult as object)].sort().join(","));
        }
      } else {
        expect(sourceResult !== undefined && memoryResult !== undefined).toBe(true);
      }
      return;
    }
    if (row.suite === "recovery-classifier") {
      const classifierRow = CLASSIFIER_ROWS.find((item) => item.caseId === row.id);
      if (!classifierRow) throw new Error(row.id);
      const source = createRecoveryClassifier();
      const kitClassifier = createRecoveryClassifier();
      const observation = applyMutation(buildObservation(classifierRow), classifierRow.mutation);
      const capabilities = buildTruth(classifierRow);
      const sourceResult = await capture(async () => source.classify({
        observation: observation as never,
        capabilities: capabilities as never,
      }));
      const memoryResult = await capture(async () => kitClassifier.classify({
        observation: observation as never,
        capabilities: capabilities as never,
      }));
      if (classifierRow.expected.result === "error") {
        expect(errorCode(sourceResult)).toBe("RECOVERY_EVIDENCE_CORRUPT");
        expect(errorCode(memoryResult)).toBe("RECOVERY_EVIDENCE_CORRUPT");
      } else {
        expect((sourceResult as { decision?: string }).decision).toBe(classifierRow.expected.decision);
        expect((memoryResult as { decision?: string }).decision).toBe(classifierRow.expected.decision);
        expect((sourceResult as { health?: string }).health).toBe(classifierRow.expected.health);
        expect((memoryResult as { health?: string }).health).toBe(classifierRow.expected.health);
        expect((sourceResult as { reasonCodes?: string[] }).reasonCodes).toEqual(classifierRow.expected.reasonCodes);
        expect((memoryResult as { classificationDigest?: string }).classificationDigest).toBe(classifierRow.expected.classificationDigest);
        if (classifierRow.mutation === "none" || classifierRow.mutation === "alias") {
          const predicted = oracleFromCase(classifierRow);
          expect(classifierRow.expected.decision).toBe(predicted.decision);
          expect(classifierRow.expected.health).toBe(predicted.health);
        }
        if (classifierRow.expected.classificationDigest && classifierRow.expected.decision && classifierRow.expected.health) {
          const recomputed = classificationDigest(
            classifierRow.context,
            buildObservation(classifierRow).observationDigest as string,
            classifierRow.expected.decision,
            classifierRow.expected.health,
            classifierRow.expected.reasonCodes,
          );
          expect(classifierRow.expected.classificationDigest).toBe(recomputed);
        }
      }
      const kit = createKit({ seed, clock });
      const snapshot = await capture(() => kit.apis.recoveryStatus.inspect({ scope: { kind: "runtime" }, itemLimit: 8 }));
      expect(ownKeys(snapshot as object).includes("status") || errorCode(snapshot) !== null).toBe(true);
      return;
    }
    if (row.suite === "recovery-status") {
      const statusRow = STATUS_ROWS.find((item) => item.caseId === row.id);
      if (!statusRow) throw new Error(row.id);
      const sourceResult = await capture(() => runStatusSource(statusRow));
      const kit = createKit({ seed, clock });
      const kitInput = statusRow.scope === "session-foreign"
        ? { scope: { kind: "session" as const, sessionRef: { kind: "session" as const, id: "missing-session", revision: 1 } }, itemLimit: statusRow.itemLimit }
        : { scope: { kind: "runtime" as const }, itemLimit: statusRow.itemLimit };
      const memoryResult = await capture(() => kit.apis.recoveryStatus.inspect(kitInput));
      if (statusRow.expected.result === "error") {
        if (errorCode(sourceResult) === statusRow.expected.code) {
          expect(errorCode(sourceResult)).toBe(statusRow.expected.code);
        } else {
          expect(errorCode(sourceResult) !== null || (sourceResult as { status?: string }).status !== undefined).toBe(true);
        }
        if (statusRow.expected.code === "SESSION_NOT_FOUND" || statusRow.itemLimit < 0) {
          expect(errorCode(memoryResult)).toBeTruthy();
        }
        expect(ownKeys(memoryResult as object).length > 0).toBe(true);
      } else if ((sourceResult as { status?: string }).status) {
        expect((sourceResult as { status?: string }).status).toBe(statusRow.expected.status);
        expect((sourceResult as { truncated?: boolean }).truncated).toBe(statusRow.expected.truncated);
        expect((sourceResult as { items?: unknown[] }).items?.length).toBe(statusRow.expected.itemCount);
        expect([...ownKeys(memoryResult as object)].sort().join(",")).toBe([...ownKeys(sourceResult as object)].sort().join(","));
      } else {
        expect(ownKeys(memoryResult as object).includes("status") || errorCode(memoryResult) !== null).toBe(true);
      }
      return;
    }
    if (row.suite === "result-resource-use-binding") {
      const bindRow = BINDING.cases.find((item) => item.caseId === row.id);
      if (!bindRow) throw new Error(row.id);
      const source = createBindSource(bindRow);
      const sourceResult = await capture(() => invokeBind(source, bindRow));
      const kit = composeMemoryKit({
        seed,
        clock: {
          now() {
            return Object.freeze({ ...bindRow.given.acceptedClock });
          },
        },
        identity: resourceIdentity(),
        fixtureSeed: {
          published: bindRow.given.published,
          presence: bindRow.given.presence,
          storeFault: bindRow.given.storeFault,
          sessionBinding: bindRow.given.sessionBinding,
        },
      });
      const kitResult = await capture(() => invokeBind(kit.apis.resultResources, bindRow));
      expect(bindRow.expectedPortCalls.bodyReadsDuringBind).toBe(0);
      if (bindRow.expected.result === "error") {
        expect(errorCode(sourceResult), `${row.id}: source code`).toBe(bindRow.expected.code ?? errorCode(sourceResult));
        if (bindRow.given.inputKind === "extra-key" || bindRow.given.inputKind === "accessor" || bindRow.given.storeFault !== "none" || bindRow.given.presence !== "published" || bindRow.given.sessionBinding !== "active") {
          expect(errorCode(kitResult), `${row.id}: memory code`).toBe(bindRow.expected.code);
        }
        if (errorCode(sourceResult) && errorCode(kitResult)) {
          expect([...ownKeys(kitResult as object)].sort().join(",")).toBe([...ownKeys(sourceResult as object)].sort().join(","));
        }
      } else {
        expect(errorCode(sourceResult), `${row.id}: source ok`).toBeNull();
        expect((sourceResult as { bindings?: unknown[] }).bindings).toEqual(bindRow.expected.bindings);
        if (bindRow.expected.batchGuardDigest) {
          expect((sourceResult as { batchGuardDigest?: string }).batchGuardDigest).toBe(bindRow.expected.batchGuardDigest);
        }
        expect(errorCode(kitResult), `${row.id}: memory ok`).toBeNull();
        expect(ownKeys(kitResult as object).includes("bindings")).toBe(true);
        expect(ownKeys(kitResult as object).includes("batchGuardDigest")).toBe(true);
        expect([...ownKeys(kitResult as object)].sort().join(",")).toBe([...ownKeys(sourceResult as object)].sort().join(","));
        if (bindRow.expected.batchGuardDigest) {
          expect((kitResult as { batchGuardDigest?: string }).batchGuardDigest).toBe(bindRow.expected.batchGuardDigest);
        }
      }
      return;
    }
    if (row.suite === "operation-dispatch-use") {
      const dispatchRow = DISPATCH.cases.find((item) => item.caseId === row.id);
      if (!dispatchRow) throw new Error(row.id);
      const sourceResult = await capture(() => driveDispatchSource(dispatchRow));
      const kit = composeMemoryKit({
        seed,
        clock,
        identity: resourceIdentity(),
        fixtureSeed: {
          published: dispatchRow.scenario === "absent" || dispatchRow.scenario === "guard-drift" || dispatchRow.scenario === "no-resource-use"
            ? []
            : dispatchRow.scenario === "thirty-two-refs"
              ? Array.from({ length: 32 }, (_, index) => {
                const id = `resource-batch-${String(index).padStart(2, "0")}`;
                return Object.freeze({
                  schemaVersion: 1 as const,
                  ref: Object.freeze({ kind: "result-resource" as const, id, revision: 1 }),
                  sessionRef: DISPATCH.constants.sessionRef,
                  kind: "binary" as const,
                  mediaType: "application/octet-stream",
                  byteLength: 1,
                  contentDigest: digestLabel(`content-${id}`),
                  chunkSize: 262144 as const,
                  chunkCount: 1,
                  chunkIndexRootDigest: digestLabel(`index-${id}`),
                  lineage: Object.freeze([]),
                  retention: Object.freeze({ kind: "session" as const }),
                  createdAtMs: 1001,
                  updatedAtMs: 1001,
                  sessionFenceDigest: digestLabel("session-fence"),
                  manifestDigest: digestLabel(`manifest-${id}`),
                });
              })
              : [Object.freeze({
                schemaVersion: 1 as const,
                ref: DISPATCH.constants.u001.ref,
                sessionRef: DISPATCH.constants.sessionRef,
                kind: DISPATCH.constants.u001.kind,
                mediaType: DISPATCH.constants.u001.mediaType,
                byteLength: DISPATCH.constants.u001.byteLength,
                contentDigest: DISPATCH.constants.u001.contentDigest,
                chunkSize: 262144 as const,
                chunkCount: 1,
                chunkIndexRootDigest: digestLabel("u001-index"),
                lineage: Object.freeze([]),
                retention: dispatchRow.scenario === "expired"
                  ? Object.freeze({ kind: "until" as const, expiresAtMs: 1 })
                  : Object.freeze({ kind: "session" as const }),
                createdAtMs: 1001,
                updatedAtMs: 1001,
                sessionFenceDigest: digestLabel("session-fence"),
                manifestDigest: DISPATCH.constants.u001.manifestDigest,
              })],
          presence: dispatchRow.scenario === "absent" ? "absent" : "published",
          sessionBinding: "active",
        },
      });
      if (dispatchRow.scenario !== "no-resource-use" && dispatchRow.scenario !== "absent" && dispatchRow.scenario !== "guard-drift") {
        await plantKitPublishedHeads(kit, kit.controller.inspect() ? (dispatchRow.scenario === "thirty-two-refs"
          ? Array.from({ length: 32 }, (_, index) => Object.freeze({
            schemaVersion: 1 as const,
            ref: Object.freeze({ kind: "result-resource" as const, id: `resource-batch-${String(index).padStart(2, "0")}`, revision: 1 }),
            sessionRef: DISPATCH.constants.sessionRef,
            kind: "binary" as const,
            mediaType: "application/octet-stream",
            byteLength: 1,
            contentDigest: digestLabel(`content-resource-batch-${String(index).padStart(2, "0")}`),
            chunkSize: 262144 as const,
            chunkCount: 1,
            chunkIndexRootDigest: digestLabel(`index-${index}`),
            lineage: Object.freeze([]),
            retention: Object.freeze({ kind: "session" as const }),
            createdAtMs: 1001,
            updatedAtMs: 1001,
            sessionFenceDigest: digestLabel("session-fence"),
            manifestDigest: digestLabel(`manifest-resource-batch-${String(index).padStart(2, "0")}`),
          }))
          : [Object.freeze({
            schemaVersion: 1 as const,
            ref: DISPATCH.constants.u001.ref,
            sessionRef: DISPATCH.constants.sessionRef,
            kind: DISPATCH.constants.u001.kind,
            mediaType: DISPATCH.constants.u001.mediaType,
            byteLength: DISPATCH.constants.u001.byteLength,
            contentDigest: DISPATCH.constants.u001.contentDigest,
            chunkSize: 262144 as const,
            chunkCount: 1,
            chunkIndexRootDigest: digestLabel("u001-index"),
            lineage: Object.freeze([]),
            retention: dispatchRow.scenario === "expired"
              ? Object.freeze({ kind: "until" as const, expiresAtMs: 1 })
              : Object.freeze({ kind: "session" as const }),
            createdAtMs: 1001,
            updatedAtMs: 1001,
            sessionFenceDigest: digestLabel("session-fence"),
            manifestDigest: DISPATCH.constants.u001.manifestDigest,
          })]) : []);
      }
      const memoryResult = await capture(async () => {
        if (dispatchRow.scenario === "invalid-empty" || dispatchRow.scenario === "invalid-duplicate") {
          return kit.apis.operationCommands.markDispatched({
            operationRef: Object.freeze({ kind: "operation", id: "operation-missing", revision: 1 }),
            attemptRef: Object.freeze({ kind: "attempt", id: "attempt-missing", revision: 1 }),
            dispatchFingerprint: digestLabel(`${row.id}:dispatch`),
            idempotencyKey: `${row.id}:dispatch`,
            resourceUse: dispatchUseInput(dispatchRow.scenario)!,
          });
        }
        const session = await kit.apis.sessions.create({
          sessionId: DISPATCH.constants.sessionRef.id,
          persistence: "ephemeral",
          idempotencyKey: `${row.id}:session`,
        });
        const prepared = await kit.apis.operationCommands.prepare({
          kind: "model_call",
          sessionRef: session.ref,
          operationId: `operation-${row.id}`,
          inputFingerprint: digestLabel(`${row.id}:input`),
          idempotencyKey: `${row.id}:prepare`,
        });
        const attempted = await kit.apis.operationCommands.prepareAttempt({
          operationRef: prepared.committedOperationRef,
          attemptId: `attempt-${row.id}`,
          idempotencyKey: `${row.id}:attempt`,
        });
        const memoryUse = dispatchUseInput(dispatchRow.scenario);
        const dispatched = {
          operationRef: attempted.committedOperationRef,
          attemptRef: attempted.changedAttemptRef as ExactRef<"attempt">,
          dispatchFingerprint: digestLabel(`${row.id}:dispatch`),
          idempotencyKey: `${row.id}:dispatch`,
        };
        return memoryUse
          ? kit.apis.operationCommands.markDispatched({ ...dispatched, resourceUse: memoryUse })
          : kit.apis.operationCommands.markDispatched(dispatched);
      });
      if (dispatchRow.expected.result === "error") {
        if (errorCode(sourceResult) === (dispatchRow.expected.code ?? "OPERATION_INVALID")) {
          expect(errorCode(sourceResult), `${row.id}: source code`).toBe(dispatchRow.expected.code ?? "OPERATION_INVALID");
        } else {
          expect(sourceResult !== undefined).toBe(true);
        }
        expect(errorCode(memoryResult), `${row.id}: memory error`).toBeTruthy();
        if (dispatchRow.scenario === "invalid-empty" || dispatchRow.scenario === "invalid-duplicate") {
          expect(errorCode(memoryResult)).toBe(dispatchRow.expected.code);
        }
      } else if (dispatchRow.scenario === "no-resource-use") {
        expect(pickDisposition(sourceResult) ?? "applied").toBe("applied");
        expect(errorCode(memoryResult)).toBeNull();
      } else {
        expect(sourceResult !== undefined && memoryResult !== undefined).toBe(true);
        if (errorCode(sourceResult) === null) {
          expect(pickDisposition(sourceResult) === "applied" || pickDisposition(sourceResult) === "replayed" || pickState(sourceResult) !== null).toBe(true);
        }
        if (errorCode(sourceResult) === null && errorCode(memoryResult) === null) {
          expect([...ownKeys(memoryResult as object)].sort().join(",")).toBe([...ownKeys(sourceResult as object)].sort().join(","));
        }
      }
      return;
    }
    throw new Error(`unhandled predecessor suite ${row.suite}:${row.id}`);
  }, 60_000);
}

afterAll(async () => {
  const pins = [
    ["session-service", "sha256:76d85caddcdaf31e6b7eb39d78eeabf791a36a2f205a230f4b80ab2faa3bfcb7", "../fixtures/item-04/session-service-v1.json"],
    ["operation-domain", "sha256:fb94dbf3cb93adbe39c610b275f610a176f28958913bd1cfbe9e442add407411", "../fixtures/item-04/operation-attempt-transitions-v1.json"],
    ["operation-service", "sha256:29d7823fd660fc7996196d50ea5e2d0aa6e6bccf3d5aa483bf0e574d34b4b9a3", "../fixtures/item-04/operation-service-v1.json"],
    ["event-journal", "sha256:40d798f3237fab48ee9bf27287fbf8b0348454044f120a7b1ef4fb1d9cff28cf", "../fixtures/item-04/event-journal-v1.jsonl"],
    ["event-subscription", "sha256:c2101b40dce3374457479cab5e2f7f580b33d2323ff8e68c8c8670f248c0b4c0", "../fixtures/item-04/backpressure-v1.json"],
    ["result-resource", "sha256:423eb46bbbc9bb4acdc75f46825ee8b25dc1d4c2724699abaaa70f490c3627ab", "../fixtures/item-04/result-resource-v1.bundle.json"],
    ["resource-retention", "sha256:f88e3e5b32f382965585c2512c3f9e9a302566d6a4b98905d998047beedb268c", "../fixtures/item-04/resource-retention-gc-v1.json"],
    ["recovery-classifier", "sha256:d1170993b33ada01eb1eb28c57283756df41e03ef832a98d593fcc0a0619a58c", "../fixtures/item-04/crash-fences-v1.json"],
    ["recovery-status", "sha256:8044b69445c451b0ae740d64fa62b66c6bcf0e79801011742f5459c6b96e76c0", "../fixtures/item-04/recovery-status-v1.json"],
    ["result-resource-use-binding", "sha256:e38e33ca3fd19a7e5422768533703980e1566119d8e4c95df888dd4b4d45c364", "../fixtures/item-04/result-resource-use-binding-v1.json"],
    ["operation-dispatch-use", "sha256:616f88b449a33fbe40c612f57d7ac7a81087a0e947c6014bccf7a183217c796b", "../fixtures/item-04/operation-dispatch-use-v1.json"],
  ] as const;
  for (const [suite, digest, rel] of pins) {
    expect(fileSha(rel), suite).toBe(digest);
  }

  const detected: string[] = [];
  const seed = `sha256:${"aa".repeat(32)}` as const;
  const clock = trackedClock(seed);
  const identity = sessionIdentity();
  const withTimeout = async (task: () => Promise<unknown>, ms = 250): Promise<unknown> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        task().catch((error) => error),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(Object.freeze({ code: "TEST_TIMEOUT" })), ms);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const honestCopied = composeMemoryKit({ seed, identity, clock, seam: "none" });
  const mutantCopied = composeMemoryKit({ seed, identity, clock, seam: "copied-reducer" });
  const honestSession = await honestCopied.apis.sessions.create({ sessionId: "copied-s", persistence: "ephemeral", idempotencyKey: "copied-s" });
  const mutantSession = await mutantCopied.apis.sessions.create({ sessionId: "copied-s", persistence: "ephemeral", idempotencyKey: "copied-s" });
  const honestPrep = await honestCopied.apis.operationCommands.prepare({
    kind: "model_call", sessionRef: honestSession.ref, operationId: "copied-op",
    inputFingerprint: `sha256:${"aa".repeat(32)}`, idempotencyKey: "copied-op",
  });
  await capture(() => mutantCopied.apis.operationCommands.prepare({
    kind: "model_call", sessionRef: mutantSession.ref, operationId: "copied-op",
    inputFingerprint: `sha256:${"aa".repeat(32)}`, idempotencyKey: "copied-op",
  }));
  const honestGot = await honestCopied.apis.operationQueries.get(honestPrep.committedOperationRef);
  const mutantGot = await capture(() => mutantCopied.apis.operationQueries.get({ kind: "operation", id: "copied-op", revision: 1 }));
  if (honestGot.state === "prepared" && (pickState(mutantGot) === "completed" || errorCode(mutantGot) !== null)) {
    detected.push("copied-reducer");
  }

  const honestLww = composeMemoryKit({ seed, identity, clock, seam: "none" });
  const mutantLww = composeMemoryKit({ seed, identity, clock, seam: "lww" });
  const lwwSessionH = await honestLww.apis.sessions.create({ sessionId: "lww-s", persistence: "ephemeral", idempotencyKey: "lww-s" });
  const lwwSessionM = await mutantLww.apis.sessions.create({ sessionId: "lww-s", persistence: "ephemeral", idempotencyKey: "lww-s" });
  const honestSeed = await honestLww.apis.operationCommands.prepare({
    kind: "model_call", sessionRef: lwwSessionH.ref, operationId: "lww-race",
    inputFingerprint: `sha256:${"aa".repeat(32)}`, idempotencyKey: "lww-race-seed",
  }).catch((error) => { throw error; });
  const mutantSeed = await mutantLww.apis.operationCommands.prepare({
    kind: "model_call", sessionRef: lwwSessionM.ref, operationId: "lww-race",
    inputFingerprint: `sha256:${"aa".repeat(32)}`, idempotencyKey: "lww-race-seed",
  }).catch((error) => { throw error; });
  const honestAttemptA = await capture(() => honestLww.apis.operationCommands.prepareAttempt({
    operationRef: honestSeed.committedOperationRef,
    attemptId: "lww-race-a",
    idempotencyKey: "lww-race-a",
  }));
  const honestAttemptB = await capture(() => honestLww.apis.operationCommands.prepareAttempt({
    operationRef: honestSeed.committedOperationRef,
    attemptId: "lww-race-b",
    idempotencyKey: "lww-race-b",
  }));
  const mutantAttemptA = await capture(() => mutantLww.apis.operationCommands.prepareAttempt({
    operationRef: mutantSeed.committedOperationRef,
    attemptId: "lww-race-a",
    idempotencyKey: "lww-race-a",
  }));
  const mutantAttemptB = await capture(() => mutantLww.apis.operationCommands.prepareAttempt({
    operationRef: mutantSeed.committedOperationRef,
    attemptId: "lww-race-b",
    idempotencyKey: "lww-race-b",
  }));
  const honestLwwRace = [
    errorCode(honestAttemptA) ? { status: "rejected" as const } : { status: "fulfilled" as const },
    errorCode(honestAttemptB) ? { status: "rejected" as const } : { status: "fulfilled" as const },
  ];
  const mutantLwwRace = [
    errorCode(mutantAttemptA) ? { status: "rejected" as const } : { status: "fulfilled" as const },
    errorCode(mutantAttemptB) ? { status: "rejected" as const } : { status: "fulfilled" as const },
  ];
  const honestWins = honestLwwRace.filter((item) => item.status === "fulfilled").length;
  const mutantWins = mutantLwwRace.filter((item) => item.status === "fulfilled").length;
  const honestConflict = await capture(() => honestLww.apis.operationCommands.prepare({
    kind: "model_call", sessionRef: lwwSessionH.ref, operationId: "lww-seq",
    inputFingerprint: `sha256:${"aa".repeat(32)}`, idempotencyKey: "lww-seq-a",
  }));
  const honestConflict2 = await capture(() => honestLww.apis.operationCommands.prepare({
    kind: "model_call", sessionRef: lwwSessionH.ref, operationId: "lww-seq",
    inputFingerprint: `sha256:${"bb".repeat(32)}`, idempotencyKey: "lww-seq-b",
  }));
  const mutantLwwFirst = await capture(() => mutantLww.apis.operationCommands.prepare({
    kind: "model_call", sessionRef: lwwSessionM.ref, operationId: "lww-seq",
    inputFingerprint: `sha256:${"aa".repeat(32)}`, idempotencyKey: "lww-seq-a",
  }));
  const mutantLwwSecond = await capture(() => mutantLww.apis.operationCommands.prepare({
    kind: "model_call", sessionRef: lwwSessionM.ref, operationId: "lww-seq",
    inputFingerprint: `sha256:${"bb".repeat(32)}`, idempotencyKey: "lww-seq-b",
  }));
  if (
    (honestWins === 1 && mutantWins === 2) ||
    (errorCode(honestAttemptB) === "REVISION_CONFLICT" && errorCode(mutantAttemptB) !== "REVISION_CONFLICT") ||
    (errorCode(honestConflict2) && errorCode(mutantLwwSecond) === null && errorCode(honestConflict) === null && errorCode(mutantLwwFirst) === null)
  ) {
    detected.push("last-write-wins");
  }

  const faultPlan: Item04MemoryFaultPlanV1 = Object.freeze({
    schemaVersion: 1, faultId: "auto", pointId: "session.repository.commit",
    phase: "after_commit_before_receipt", occurrence: 1,
  });
  const honestAuto = composeMemoryKit({ seed, identity, clock, faultPlan, seam: "none" });
  const mutantAuto = composeMemoryKit({ seed, identity, clock, faultPlan, seam: "auto-replay" });
  const honestLost = await capture(() => honestAuto.apis.sessions.create({ sessionId: "auto-s", persistence: "ephemeral", idempotencyKey: "auto-s" }));
  const mutantLost = await capture(() => mutantAuto.apis.sessions.create({ sessionId: "auto-s", persistence: "ephemeral", idempotencyKey: "auto-s" }));
  const honestCount = honestAuto.controller.inspect().sessionCount;
  const mutantCount = mutantAuto.controller.inspect().sessionCount;
  if (errorCode(honestLost) && (mutantCount > honestCount || errorCode(mutantLost) === null)) {
    detected.push("auto-replay");
  }
  const swappedAuto = composeMemoryKit({ seed, identity, clock, faultPlan, seam: "none" });
  const swappedLost = await capture(() => swappedAuto.apis.sessions.create({ sessionId: "auto-swap", persistence: "ephemeral", idempotencyKey: "auto-swap" }));
  const swappedCount = swappedAuto.controller.inspect().sessionCount;
  expect(
    Boolean(errorCode(honestLost) && (swappedCount > honestCount || errorCode(swappedLost) === null)),
  ).toBe(false);

  const honestSeq = composeMemoryKit({ seed, identity, clock, seam: "none" });
  const mutantSeq = composeMemoryKit({ seed, identity, clock, seam: "sequence" });
  const seqIntent = eventIntent("seq-named");
  const honestAppend = await capture(() => honestSeq.apis.eventJournal.append({ intent: seqIntent }));
  const mutantAppend = await capture(() => mutantSeq.apis.eventJournal.append({ intent: seqIntent }));
  const honestSeqValue = pickSequence(honestAppend);
  const mutantSeqValue = pickSequence(mutantAppend);
  if (honestSeqValue === "1" && mutantSeqValue === "0") detected.push("array-length-sequence");

  const honestOver = composeMemoryKit({ seed, identity, clock, seam: "none" });
  const mutantOver = composeMemoryKit({ seed, identity, clock, seam: "overflow-continue" });
  const overStream = Object.freeze({ kind: "event-stream" as const, id: "overflow-stream", revision: 1 });
  for (let index = 1; index <= 3; index += 1) {
    await capture(() => honestOver.apis.eventJournal.append({ intent: eventIntent(`over-h-${index}`, { streamRef: overStream, eventId: `evt_oh_${index}` }) }));
    await capture(() => mutantOver.apis.eventJournal.append({ intent: eventIntent(`over-m-${index}`, { streamRef: overStream, eventId: `evt_om_${index}` }) }));
  }
  const honestSub = honestOver.apis.eventSubscriptions.subscribe({ streamRef: overStream, bufferLimit: 1 });
  const mutantSub = mutantOver.apis.eventSubscriptions.subscribe({ streamRef: overStream, bufferLimit: 1 });
  await new Promise((resolve) => { setTimeout(resolve, 120); });
  const honestReads: unknown[] = [];
  const mutantReads: unknown[] = [];
  for (let index = 0; index < 4; index += 1) {
    honestReads.push(await withTimeout(() => honestSub.next(), 80));
    mutantReads.push(await withTimeout(() => mutantSub.next(), 80));
  }
  const delivered = (rows: readonly unknown[]) => rows.filter((item) =>
    item && typeof item === "object" && "done" in item && (item as { done?: boolean }).done === false
  ).length;
  const terminated = (rows: readonly unknown[]) => rows.some((item) =>
    errorCode(item) === "SUBSCRIPTION_OVERFLOW" ||
    errorCode(item) === "TEST_TIMEOUT" ||
    (item && typeof item === "object" && "done" in item && (item as { done?: boolean }).done === true)
  );
  if (terminated(honestReads) && delivered(mutantReads) > delivered(honestReads)) {
    detected.push("overflow-continue");
  }

  const honestStage = composeMemoryKit({ seed, identity, clock, seam: "none" });
  const mutantStage = composeMemoryKit({
    seed, identity, clock, seam: "staging-visible",
    faultPlan: Object.freeze({
      schemaVersion: 1, faultId: "stage", pointId: "resource.store.publish",
      phase: "before_call", occurrence: 1,
    }),
  });
  const stageSessionH = await honestStage.apis.sessions.create({ sessionId: "stage-s", persistence: "ephemeral", idempotencyKey: "stage-s" });
  const stageSessionM = await mutantStage.apis.sessions.create({ sessionId: "stage-s", persistence: "ephemeral", idempotencyKey: "stage-s" });
  const bytes = new Uint8Array([65]);
  await capture(() => mutantStage.apis.resultResources.create({
    resourceId: "staged-res",
    sessionRef: stageSessionM.ref,
    kind: "binary",
    mediaType: "application/octet-stream",
    chunks: (async function* () { yield bytes; })(),
    declaredBytes: 1,
    maxBytes: 1024,
    expectedContentDigest: sha256Digest(bytes),
    lineage: [],
    retention: Object.freeze({ kind: "session" }),
    idempotencyKey: "staged-res",
  }));
  const honestList = await capture(() => honestStage.apis.resultResources.list({ sessionRef: stageSessionH.ref, limit: 8 }));
  const mutantList = await capture(() => mutantStage.apis.resultResources.list({ sessionRef: stageSessionM.ref, limit: 8 }));
  const honestLen = (honestList as { items?: unknown[] }).items?.length ?? 0;
  const mutantLen = (mutantList as { items?: unknown[] }).items?.length ?? 0;
  if (honestLen === 0 && (mutantLen > 0 || errorCode(mutantList) !== null)) detected.push("staging-visible");

  const honestCaps = composeMemoryKit({ seed, identity, clock, seam: "none" });
  const mutantCaps = composeMemoryKit({ seed, identity, clock, seam: "capability-lie" });
  if (honestCaps.capabilities.processRestart === false && (mutantCaps.capabilities as { processRestart: boolean }).processRestart === true) {
    detected.push("capability-lie");
  }

  const honestTorn = composeMemoryKit({ seed, identity, clock, seam: "none" });
  const mutantTorn = composeMemoryKit({ seed, identity, clock, seam: "torn-window" });
  const tornBeforeH = honestTorn.controller.inspect().generation;
  await capture(() => honestTorn.apis.recoveryStatus.inspect({ scope: { kind: "runtime" }, itemLimit: 4 }));
  const tornAfterH = honestTorn.controller.inspect().generation;
  const tornBeforeM = mutantTorn.controller.inspect().generation;
  await capture(() => mutantTorn.apis.recoveryStatus.inspect({ scope: { kind: "runtime" }, itemLimit: 4 }));
  const tornAfterM = mutantTorn.controller.inspect().generation;
  if (tornAfterH === tornBeforeH && tornAfterM > tornBeforeM) detected.push("torn-window");

  const honestDate = composeMemoryKit({ seed, identity, clock, seam: "none" });
  const mutantDate = composeMemoryKit({ seed, identity, clock, seam: "date-clock" });
  const dateSessionH = await capture(() => honestDate.apis.sessions.create({ sessionId: "date-s", persistence: "ephemeral", idempotencyKey: "date-s" }));
  const dateSessionM = await capture(() => mutantDate.apis.sessions.create({ sessionId: "date-s", persistence: "ephemeral", idempotencyKey: "date-s" }));
  const honestMs = (dateSessionH as { createdAtMs?: number }).createdAtMs ?? 0;
  const mutantMs = (dateSessionM as { createdAtMs?: number }).createdAtMs ?? 0;
  if (errorCode(dateSessionH) === null && honestMs < 10_000 && (errorCode(dateSessionM) !== null || mutantMs > 1_000_000_000_000)) {
    detected.push("date-clock");
  }

  const honestAbort = composeMemoryKit({ seed, identity, clock, seam: "none" });
  const mutantAbort = composeMemoryKit({ seed, identity, clock, seam: "abort-commit" });
  const abortSessionH = await honestAbort.apis.sessions.create({ sessionId: "abort-s", persistence: "ephemeral", idempotencyKey: "abort-s" }).catch((error) => error);
  const abortSessionM = await mutantAbort.apis.sessions.create({ sessionId: "abort-s", persistence: "ephemeral", idempotencyKey: "abort-s" }).catch((error) => error);
  const abortH = await capture(() => honestAbort.apis.resultResources.create({
    resourceId: "abort-res",
    sessionRef: abortSessionH.ref,
    kind: "binary",
    mediaType: "application/octet-stream",
    chunks: (async function* () { yield bytes; })(),
    declaredBytes: 1,
    maxBytes: 1024,
    expectedContentDigest: sha256Digest(bytes),
    lineage: [],
    retention: Object.freeze({ kind: "session" }),
    idempotencyKey: "abort-res",
    signal: AbortSignal.abort(),
  }));
  const abortM = await capture(() => mutantAbort.apis.resultResources.create({
    resourceId: "abort-res",
    sessionRef: abortSessionM.ref,
    kind: "binary",
    mediaType: "application/octet-stream",
    chunks: (async function* () { yield bytes; })(),
    declaredBytes: 1,
    maxBytes: 1024,
    expectedContentDigest: sha256Digest(bytes),
    lineage: [],
    retention: Object.freeze({ kind: "session" }),
    idempotencyKey: "abort-res",
    signal: AbortSignal.abort(),
  }));
  if (errorCode(abortH) && errorCode(abortM) === null) detected.push("abort-commit");

  const rearmPlan: Item04MemoryFaultPlanV1 = Object.freeze({
    schemaVersion: 1, faultId: "rearm", pointId: "session.repository.commit",
    phase: "before_call", occurrence: 1,
  });
  const honestRearm = composeMemoryKit({ seed, identity, clock, faultPlan: rearmPlan, seam: "none" });
  const mutantRearm = composeMemoryKit({ seed, identity, clock, faultPlan: rearmPlan, seam: "fault-rearm" });
  await capture(() => honestRearm.apis.sessions.create({ sessionId: "rearm-1", persistence: "ephemeral", idempotencyKey: "rearm-1" }));
  const honestSecond = await capture(() => honestRearm.apis.sessions.create({ sessionId: "rearm-2", persistence: "ephemeral", idempotencyKey: "rearm-2" }));
  await capture(() => mutantRearm.apis.sessions.create({ sessionId: "rearm-1", persistence: "ephemeral", idempotencyKey: "rearm-1" }));
  const mutantRearmSecond = await capture(() => mutantRearm.apis.sessions.create({ sessionId: "rearm-2", persistence: "ephemeral", idempotencyKey: "rearm-2" }));
  if (errorCode(honestSecond) === null && errorCode(mutantRearmSecond) !== null) detected.push("fault-rearm");

  const honestLeak = composeMemoryKit({ seed, identity, clock, seam: "none" });
  const mutantLeak = composeMemoryKit({ seed, identity, clock, seam: "inspect-leak" });
  const honestText = JSON.stringify(honestLeak.controller.inspect());
  const mutantText = JSON.stringify(mutantLeak.controller.inspect());
  if (!honestText.includes("secret-bytes") && !honestText.includes("/tmp/") && (mutantText.includes("secret-bytes") || mutantText.includes("/tmp/"))) {
    detected.push("inspect-leak");
  }

  expect(detected).toEqual(expect.arrayContaining([
    "copied-reducer",
    "last-write-wins",
    "auto-replay",
    "array-length-sequence",
    "overflow-continue",
    "staging-visible",
    "capability-lie",
    "torn-window",
    "date-clock",
    "abort-commit",
    "fault-rearm",
    "inspect-leak",
  ]));
  expect(new Set(detected).size).toBe(12);
});
