import type { ClockPort } from "../host/contract.js";
import { createRuntimeHostError } from "../host/errors.js";
import type { RuntimeIdentity } from "../kernel/identity.js";
import type { SessionApplicationService } from "../session/core/application/session-service.js";
import { createSessionApplicationService } from "../session/core/application/session-service.js";
import type {
  OperationCommandPort,
  OperationQueryApi,
} from "../session/core/application/operation-service.js";
import { createOperationApplicationService } from "../session/core/application/operation-service.js";
import { createOperationDispatchUseFence } from "../session/adapters/operation-resource-use.js";
import type {
  CanonicalEventJournal,
} from "../session/core/index.js";
import { createCanonicalEventJournal } from "../session/core/index.js";
import type {
  CanonicalEventSubscriber,
} from "../session/core/index.js";
import { createCanonicalEventSubscriber } from "../session/core/index.js";
import type { ResultResourceApi } from "../session/core/index.js";
import { createResultResourceApplicationService } from "../session/core/index.js";
import type { ResultResourceUseBindingPort } from "../session/core/index.js";
import type {
  ResultResourceRetentionApplication,
} from "../session/core/index.js";
import { createResultResourceRetentionApplication } from "../session/core/index.js";
import { createRecoveryClassifier, createRecoveryStatusApi } from "../session/core/index.js";
import type { RecoveryStatusApi, RecoveryStatusClockPort } from "../session/core/index.js";
import {
  capabilityContractDigest,
  computeFactoryDigest,
  copyRuntimeIdentity,
  createMemoryCoordinator,
  validateFaultPlan,
  type MemoryCoordinator,
  type MemoryFaultPlan,
} from "./item-04-memory/coordinator.js";
import { createMemorySessionOperationPorts } from "./item-04-memory/session-operation.js";
import { createMemoryEventPorts } from "./item-04-memory/event.js";
import { createMemoryResourceMaps, createMemoryResourcePorts } from "../session/testing/memory-result-resource.js";

export const ITEM04_MEMORY_MAX_SESSION_RECORDS = 128;
export const ITEM04_MEMORY_MAX_OPERATION_AGGREGATES = 256;
export const ITEM04_MEMORY_MAX_PHYSICAL_EVENTS = 8_192;
export const ITEM04_MEMORY_MAX_RESOURCE_RECORDS = 256;
export const ITEM04_MEMORY_MAX_RESOURCE_BYTES = 67_108_864;
export const ITEM04_MEMORY_MAX_ACTIVE_SUBSCRIPTIONS = 64;

export type Item04MemoryMutationPointId =
  | "session.effects.provision"
  | "session.repository.commit"
  | "session.effects.destroy"
  | "operation.repository.commit"
  | "operation.lease.acquire"
  | "event.store.append"
  | "event.wake.wait"
  | "resource.store.begin-stage"
  | "resource.store.append-chunk"
  | "resource.store.finalize-stage"
  | "resource.store.publish"
  | "retention.store.commit"
  | "retention.effects.destroy-authority"
  | "retention.effects.cleanup"
  | "retention.gc-lease.acquire"
  | "recovery.source.read-window";

export type Item04MemoryFaultPhase =
  | "before_call"
  | "after_commit_before_receipt";

export interface Item04MemoryFaultPlanV1 {
  readonly schemaVersion: 1;
  readonly faultId: string;
  readonly pointId: Item04MemoryMutationPointId;
  readonly phase: Item04MemoryFaultPhase;
  readonly occurrence: number;
}

export interface CreateSessionOperationResourceMemoryOptionsV1 {
  readonly schemaVersion: 1;
  readonly seed: `sha256:${string}`;
  readonly runtimeIdentity: RuntimeIdentity;
  readonly clock: ClockPort;
  readonly faultPlan: Item04MemoryFaultPlanV1 | null;
}

export interface SessionOperationResourceMemoryApisV1 {
  readonly sessions: SessionApplicationService;
  readonly operationCommands: OperationCommandPort;
  readonly operationQueries: OperationQueryApi;
  readonly eventJournal: CanonicalEventJournal;
  readonly eventSubscriptions: CanonicalEventSubscriber;
  readonly resultResources: ResultResourceApi & ResultResourceUseBindingPort;
  readonly resourceRetention: ResultResourceRetentionApplication;
  readonly recoveryStatus: RecoveryStatusApi;
}

export type Item04MemoryReopenMode =
  | "same_runtime"
  | "new_runtime";

export interface Item04MemoryReopenInputV1 {
  readonly schemaVersion: 1;
  readonly mode: Item04MemoryReopenMode;
  readonly runtimeIdentity: RuntimeIdentity;
  readonly clock: ClockPort;
}

export interface Item04MemoryCapabilitiesV1 {
  readonly schemaVersion: 1;
  readonly kind: "memory";
  readonly securityEvidence: "none";
  readonly durability: "process_memory_only";
  readonly processRestart: false;
  readonly crossProcessCoordination: false;
  readonly hostAttestation: false;
  readonly resourceContentProtection: "plaintext_process_memory";
  readonly sessionKeyProtection: "opaque_test_fact_only";
  readonly modules: Readonly<{
    sessions: true;
    operations: true;
    eventJournal: true;
    eventSubscription: true;
    resultResources: true;
    resourceRetentionGc: true;
    recoveryStatus: true;
  }>;
  readonly limits: Readonly<{
    sessionRecords: 128;
    operationAggregates: 256;
    physicalEvents: 8192;
    resourceRecords: 256;
    resourceBytes: 67108864;
    activeSubscriptions: 64;
  }>;
  readonly contractDigest: `sha256:${string}`;
}

export interface Item04MemoryFaultObservationV1 {
  readonly schemaVersion: 1;
  readonly faultId: string;
  readonly pointId: Item04MemoryMutationPointId;
  readonly phase: Item04MemoryFaultPhase;
  readonly state: "armed" | "fired";
  readonly reached: number;
}

export interface Item04MemoryInspectionV1 {
  readonly schemaVersion: 1;
  readonly viewState: "open" | "closed";
  readonly generation: number;
  readonly sessionCount: number;
  readonly operationCount: number;
  readonly attemptCount: number;
  readonly physicalEventCount: number;
  readonly publishedResourceCount: number;
  readonly stagedResourceCount: number;
  readonly resourceByteCount: number;
  readonly activeSubscriptionCount: number;
  readonly cleanupPendingCount: number;
  readonly stateDigest: `sha256:${string}`;
  readonly fault: Item04MemoryFaultObservationV1 | null;
}

export interface Item04MemoryControllerV1 {
  inspect(): Item04MemoryInspectionV1;
  crashAndReopen(
    input: Item04MemoryReopenInputV1,
  ): Promise<SessionOperationResourceMemoryV1>;
}

export interface SessionOperationResourceMemoryV1 {
  readonly schemaVersion: 1;
  readonly kind: "memory";
  readonly capabilities: Item04MemoryCapabilitiesV1;
  readonly apis: SessionOperationResourceMemoryApisV1;
  readonly controller: Item04MemoryControllerV1;
}

const SEED_PATTERN = /^sha256:[a-f0-9]{64}$/;
const OPTION_KEYS = ["schemaVersion", "seed", "runtimeIdentity", "clock", "faultPlan"] as const;
const REOPEN_KEYS = ["schemaVersion", "mode", "runtimeIdentity", "clock"] as const;

function deepFreeze(value: object): void {
  const names = Object.getOwnPropertyNames(value);
  for (const name of names) {
    const descriptor = Object.getOwnPropertyDescriptor(value, name);
    if (!descriptor || !("value" in descriptor)) continue;
    const child = descriptor.value;
    if (typeof child === "object" && child !== null) {
      deepFreeze(child);
    }
  }
  Object.freeze(value);
}

function ownKeys(input: object): readonly (string | symbol)[] {
  return [...Object.getOwnPropertyNames(input), ...Object.getOwnPropertySymbols(input)];
}

function readClosed(
  input: unknown,
  expected: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = ownKeys(input);
    if (keys.length !== expected.length) return undefined;
    const values = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string" || !expected.includes(key)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of expected) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function captureClock(input: unknown): ClockPort {
  if (typeof input !== "object" || input === null) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const descriptor = Object.getOwnPropertyDescriptor(input, "now");
  if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || typeof descriptor.value !== "function") {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  return input as ClockPort;
}

function capabilities(): Item04MemoryCapabilitiesV1 {
  const value = Object.freeze({
    schemaVersion: 1 as const,
    kind: "memory" as const,
    securityEvidence: "none" as const,
    durability: "process_memory_only" as const,
    processRestart: false as const,
    crossProcessCoordination: false as const,
    hostAttestation: false as const,
    resourceContentProtection: "plaintext_process_memory" as const,
    sessionKeyProtection: "opaque_test_fact_only" as const,
    modules: Object.freeze({
      sessions: true as const,
      operations: true as const,
      eventJournal: true as const,
      eventSubscription: true as const,
      resultResources: true as const,
      resourceRetentionGc: true as const,
      recoveryStatus: true as const,
    }),
    limits: Object.freeze({
      sessionRecords: 128 as const,
      operationAggregates: 256 as const,
      physicalEvents: 8192 as const,
      resourceRecords: 256 as const,
      resourceBytes: 67108864 as const,
      activeSubscriptions: 64 as const,
    }),
    contractDigest: capabilityContractDigest(),
  });
  deepFreeze(value);
  return value;
}

interface SharedMemoryState {
  coordinator: MemoryCoordinator;
  sessionPorts: ReturnType<typeof createMemorySessionOperationPorts>;
  eventPorts: ReturnType<typeof createMemoryEventPorts>;
  resourceMaps: ReturnType<typeof createMemoryResourceMaps>;
  originalIdentity: RuntimeIdentity;
  originalClock: ClockPort;
  seed: `sha256:${string}`;
  faultPlan: MemoryFaultPlan | null;
}

function buildKit(input: Readonly<{
  identity: RuntimeIdentity;
  clock: ClockPort;
  seed: `sha256:${string}`;
  faultPlan: MemoryFaultPlan | null;
  shared?: SharedMemoryState;
}>): SessionOperationResourceMemoryV1 {
  const factoryDigest = computeFactoryDigest(input.seed, input.identity, input.faultPlan);
  const coordinator = createMemoryCoordinator({
    identity: input.identity,
    seed: input.seed,
    factoryDigest,
    faultPlan: input.faultPlan,
    shared: input.shared?.coordinator,
  });
  const sessionPorts = createMemorySessionOperationPorts({
    coordinator,
    identity: input.identity,
    clock: input.clock,
    seed: input.seed,
    reuse: input.shared
      ? {
          atomicStore: input.shared.sessionPorts.innerAtomic,
          innerAtomic: input.shared.sessionPorts.innerAtomic,
          leaseStore: input.shared.sessionPorts.leaseKernel,
          leaseKernel: input.shared.sessionPorts.leaseKernel,
          resourceReferenceTxn: input.shared.sessionPorts.innerTxn,
          innerTxn: input.shared.sessionPorts.innerTxn,
          txnRevisions: input.shared.sessionPorts.txnRevisions,
        }
      : undefined,
  });
  const eventPorts = createMemoryEventPorts({
    coordinator,
    identity: input.identity,
    clock: input.clock,
    reuse: input.shared
      ? {
          journalKernel: input.shared.eventPorts.journalKernel,
          leaseStore: input.shared.eventPorts.leaseStore,
        }
      : undefined,
  });
  const resourceMaps = input.shared?.resourceMaps ?? createMemoryResourceMaps();
  const resourcePorts = createMemoryResourcePorts({
    coordinator,
    clock: input.clock,
    txn: sessionPorts.resourceReferenceTxn,
    reuse: { maps: resourceMaps },
  });
  const sessions = createSessionApplicationService({
    runtimeIdentity: input.identity,
    repository: sessionPorts.sessionRepository,
    effects: sessionPorts.sessionEffects,
  });
  const operationResourceUseFence = createOperationDispatchUseFence({
    txn: sessionPorts.resourceReferenceTxn,
    namespaceDigest: input.identity.namespaceDigest,
  });
  const operations = createOperationApplicationService({
    runtimeIdentity: input.identity,
    repository: sessionPorts.operationRepository,
    effects: sessionPorts.operationEffects,
    resourceUseFence: operationResourceUseFence,
  });
  const eventJournal = createCanonicalEventJournal({
    identity: input.identity,
    store: eventPorts.eventStore,
    payloadRegistry: eventPorts.payloadRegistry,
  });
  const eventSubscriptions = createCanonicalEventSubscriber({
    identity: input.identity,
    reader: eventJournal,
    wake: eventPorts.wake,
  });
  const ownerScope = Object.freeze({
    appId: input.identity.app.appId,
    ownerSubjectId: input.identity.ownerSubjectId,
  });
  const resultResources = createResultResourceApplicationService({
    store: resourcePorts.store,
    sessionBindings: sessionPorts.sessionBindings,
    attemptBindings: sessionPorts.attemptBindings,
    clock: resourcePorts.clockPort,
    ownerScope,
  });
  const resourceRetention = createResultResourceRetentionApplication({
    clock: resourcePorts.clockPort,
    store: resourcePorts.retentionStore,
    effects: resourcePorts.purgeEffects,
    gcLease: resourcePorts.gcLease,
  });
  const classifier = createRecoveryClassifier();
  const recoveryClock: RecoveryStatusClockPort = Object.freeze({
    now: () => {
      const reading = input.clock.now();
      return Object.freeze({
        wallTimeMs: reading.wallTimeMs,
        monotonicMs: reading.monotonicMs,
        clockFingerprint: reading.clockFingerprint,
      });
    },
  });
  const recoveryStatus = createRecoveryStatusApi({
    source: Object.freeze({
      readWindow: (request: Parameters<MemoryCoordinator["readWindow"]>[0]) => coordinator.readWindow(request),
    }),
    capabilities: Object.freeze({
      inspectRequired: (request: Parameters<MemoryCoordinator["inspectRequired"]>[0]) =>
        coordinator.inspectRequired(request),
    }),
    clock: recoveryClock,
    classifier,
  });
  const shared: SharedMemoryState = {
    coordinator,
    sessionPorts,
    eventPorts,
    resourceMaps,
    originalIdentity: input.shared?.originalIdentity ?? input.identity,
    originalClock: input.shared?.originalClock ?? input.clock,
    seed: input.seed,
    faultPlan: input.faultPlan,
  };
  let closed = false;
  const controller: Item04MemoryControllerV1 = Object.freeze({
    inspect() {
      const snapshot = coordinator.inspect();
      const frozen = Object.freeze({
        schemaVersion: 1 as const,
        viewState: closed ? "closed" as const : snapshot.viewState,
        generation: snapshot.generation,
        sessionCount: snapshot.sessionCount,
        operationCount: snapshot.operationCount,
        attemptCount: snapshot.attemptCount,
        physicalEventCount: snapshot.physicalEventCount,
        publishedResourceCount: snapshot.publishedResourceCount,
        stagedResourceCount: snapshot.stagedResourceCount,
        resourceByteCount: snapshot.resourceByteCount,
        activeSubscriptionCount: snapshot.activeSubscriptionCount,
        cleanupPendingCount: snapshot.cleanupPendingCount,
        stateDigest: snapshot.stateDigest,
        fault: snapshot.fault === null
          ? null
          : Object.freeze({
              schemaVersion: 1 as const,
              faultId: snapshot.fault.faultId,
              pointId: snapshot.fault.pointId,
              phase: snapshot.fault.phase,
              state: snapshot.fault.state,
              reached: snapshot.fault.reached,
            }),
      });
      deepFreeze(frozen);
      return frozen;
    },
    async crashAndReopen(raw: Item04MemoryReopenInputV1) {
      if (closed) {
        throw createRuntimeHostError("RUNTIME_NOT_READY");
      }
      const values = readClosed(raw, REOPEN_KEYS);
      if (!values) {
        throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      }
      if (values.get("schemaVersion") !== 1) {
        throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      }
      const mode = values.get("mode");
      if (mode !== "same_runtime" && mode !== "new_runtime") {
        throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      }
      closed = true;
      coordinator.closeView();
      coordinator.cancelWaiters();
      const nextIdentity = copyRuntimeIdentity(values.get("runtimeIdentity"));
      const nextClock = captureClock(values.get("clock"));
      const original = shared.originalIdentity;
      const originalFingerprint = shared.originalClock.now().clockFingerprint;
      const nextFingerprint = nextClock.now().clockFingerprint;
      const appSame = original.app.appId === nextIdentity.app.appId &&
        original.app.appVersion === nextIdentity.app.appVersion &&
        original.app.dataCompatibilityVersion === nextIdentity.app.dataCompatibilityVersion;
      const ownerSame = original.ownerSubjectId === nextIdentity.ownerSubjectId &&
        original.namespaceDigest === nextIdentity.namespaceDigest;
      if (!appSame || !ownerSame) {
        throw createRuntimeHostError("RUNTIME_IDENTITY_REJECTED");
      }
      if (mode === "same_runtime") {
        if (
          original.runtimeInstanceId !== nextIdentity.runtimeInstanceId ||
          originalFingerprint !== nextFingerprint
        ) {
          throw createRuntimeHostError("RUNTIME_IDENTITY_REJECTED");
        }
      } else if (
        original.runtimeInstanceId === nextIdentity.runtimeInstanceId ||
        originalFingerprint === nextFingerprint
      ) {
        throw createRuntimeHostError("RUNTIME_IDENTITY_REJECTED");
      }
      return buildKit({
        identity: nextIdentity,
        clock: nextClock,
        seed: shared.seed,
        faultPlan: shared.faultPlan,
        shared,
      });
    },
  });
  const kit: SessionOperationResourceMemoryV1 = Object.freeze({
    schemaVersion: 1 as const,
    kind: "memory" as const,
    capabilities: capabilities(),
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
    controller,
  });
  deepFreeze(kit);
  return kit;
}

export function createSessionOperationResourceMemory(
  options: CreateSessionOperationResourceMemoryOptionsV1,
): SessionOperationResourceMemoryV1 {
  const values = readClosed(options, OPTION_KEYS);
  if (!values) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  if (values.get("schemaVersion") !== 1) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const seed = values.get("seed");
  if (typeof seed !== "string" || !SEED_PATTERN.test(seed)) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const identity = copyRuntimeIdentity(values.get("runtimeIdentity"));
  const clock = captureClock(values.get("clock"));
  const faultPlan = validateFaultPlan(values.get("faultPlan"));
  return buildKit({
    identity,
    clock,
    seed: seed as `sha256:${string}`,
    faultPlan,
  });
}
