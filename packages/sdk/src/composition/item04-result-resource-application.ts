import type { PrologueHost } from "../host/contract.js";
import type { ExactRef, OwnerScope, RuntimeIdentity } from "../kernel/identity.js";
import { createRuntimeHostError } from "../kernel/runtime-error.js";
import { createAtomicSessionRepository } from "../session/adapters/atomic-session-repository.js";
import { createOperationRepository } from "../session/adapters/atomic-operation-repository.js";
import { createEventJournalStore } from "../session/adapters/event-journal-store.js";
import { createResultResourceProductionBindings } from "../session/adapters/result-resource-bindings.js";
import {
  createCanonicalEventJournal,
  createOperationApplicationService,
  createResultResourceApplicationService,
  createSessionApplicationService,
  type ResultResourceApi,
  type ResultResourceUseBindingPort,
} from "../session/core/index.js";
import { composeTauriItem04ResultResourceStore } from "./item04-result-resource-store.js";

function ownValue(input: unknown, key: PropertyKey): unknown {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor && descriptor.enumerable ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function projectBaseAtomicStore(input: unknown): PrologueHost["atomicStore"] | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const get = Object.getOwnPropertyDescriptor(input, "get");
    const list = Object.getOwnPropertyDescriptor(input, "list");
    const commit = Object.getOwnPropertyDescriptor(input, "commit");
    if (
      !get || !("value" in get) || get.enumerable !== true || typeof get.value !== "function" ||
      !list || !("value" in list) || list.enumerable !== true || typeof list.value !== "function" ||
      !commit || !("value" in commit) || commit.enumerable !== true || typeof commit.value !== "function"
    ) {
      return undefined;
    }
    return Object.freeze({
      get: Function.prototype.bind.call(get.value, input),
      list: Function.prototype.bind.call(list.value, input),
      commit: Function.prototype.bind.call(commit.value, input),
    }) as PrologueHost["atomicStore"];
  } catch {
    return undefined;
  }
}

/** Source-internal production composition. Public and Runtime facades remain unchanged. */
export function composeTauriItem04ResultResourceApplication(input: Readonly<{
  host: PrologueHost;
  runtimeIdentity: RuntimeIdentity;
}>): ResultResourceApi & ResultResourceUseBindingPort {
  if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
    throw new TypeError("RUNTIME_OPTIONS_INVALID");
  }
  let keys: readonly PropertyKey[];
  try {
    keys = Reflect.ownKeys(input);
  } catch {
    throw new TypeError("RUNTIME_OPTIONS_INVALID");
  }
  if (keys.length !== 2 || !keys.includes("host") || !keys.includes("runtimeIdentity")) {
    throw new TypeError("RUNTIME_OPTIONS_INVALID");
  }
  const host = ownValue(input, "host") as PrologueHost | undefined;
  const runtimeIdentity = ownValue(input, "runtimeIdentity") as RuntimeIdentity | undefined;
  const extendedAtomicStore = ownValue(host, "atomicStore") as PrologueHost["atomicStore"] | undefined;
  const baseAtomicStore = projectBaseAtomicStore(extendedAtomicStore);
  const leaseStore = ownValue(host, "leaseStore") as PrologueHost["leaseStore"] | undefined;
  const clock = ownValue(host, "clock") as PrologueHost["clock"] | undefined;
  const clockNow = clock && ownValue(clock, "now");
  if (!host || !runtimeIdentity || !baseAtomicStore || !leaseStore || !clock || typeof clockNow !== "function") {
    throw new TypeError("RUNTIME_OPTIONS_INVALID");
  }

  const sessionRepository = createAtomicSessionRepository(Object.freeze({
    runtimeIdentity,
    atomicStore: baseAtomicStore,
  }));
  const operationRepository = createOperationRepository(Object.freeze({
    runtimeIdentity,
    atomicStore: baseAtomicStore,
    leaseStore,
  }));
  const bindings = createResultResourceProductionBindings({
    runtimeIdentity,
    sessionRepository,
    operationRepository,
  });
  const ownerScope: OwnerScope = Object.freeze({
    appId: runtimeIdentity.app.appId,
    ownerSubjectId: runtimeIdentity.ownerSubjectId,
  });
  return createResultResourceApplicationService(Object.freeze({
    store: composeTauriItem04ResultResourceStore(host),
    sessionBindings: bindings.sessionBindings,
    attemptBindings: bindings.attemptBindings,
    clock: Object.freeze({
      sampleClock: () => Reflect.apply(clockNow, clock, []),
    }),
    ownerScope,
  }));
}


function unavailableResourceMethod(): (...args: never[]) => Promise<never> {
  return async () => {
    throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
  };
}

export type Item04SessionOperationEventResourceV1 = Readonly<{
  sessions: Readonly<{
    create: (...args: never[]) => unknown;
    get: (...args: never[]) => unknown;
  }>;
  operations: Readonly<{
    prepare: (...args: never[]) => unknown;
    prepareAttempt: (...args: never[]) => unknown;
    get: (...args: never[]) => unknown;
    markDispatched: (...args: never[]) => unknown;
    settleAttempt: (...args: never[]) => unknown;
    markAttemptUnknown: (...args: never[]) => unknown;
    cancel: (...args: never[]) => unknown;
    replayTerminal: (...args: never[]) => unknown;
  }>;
  events: Readonly<{
    read: (...args: never[]) => unknown;
  }>;
  resultResources: Readonly<{
    get: (...args: never[]) => unknown;
    read: (...args: never[]) => unknown;
  }>;
  recoveryDeps: Readonly<{
    getSession: (...args: never[]) => unknown;
    list: (...args: never[]) => unknown;
    inspect: (...args: never[]) => unknown;
  }>;
}>;

/** Session/Operation/Event/ResultResource production composition. Existing ResultResource factory is unchanged. */
export function composeItem04SessionOperationEventResourceV1(input: Readonly<{
  host: PrologueHost;
  runtimeIdentity: RuntimeIdentity;
}>): Item04SessionOperationEventResourceV1 {
  if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
    throw new TypeError("RUNTIME_OPTIONS_INVALID");
  }
  let keys: readonly PropertyKey[];
  try {
    keys = Reflect.ownKeys(input);
  } catch {
    throw new TypeError("RUNTIME_OPTIONS_INVALID");
  }
  if (keys.length !== 2 || !keys.includes("host") || !keys.includes("runtimeIdentity")) {
    throw new TypeError("RUNTIME_OPTIONS_INVALID");
  }
  const host = ownValue(input, "host") as PrologueHost | undefined;
  const runtimeIdentity = ownValue(input, "runtimeIdentity") as RuntimeIdentity | undefined;
  const extendedAtomicStore = ownValue(host, "atomicStore") as PrologueHost["atomicStore"] | undefined;
  const baseAtomicStore = projectBaseAtomicStore(extendedAtomicStore);
  const leaseStore = ownValue(host, "leaseStore") as PrologueHost["leaseStore"] | undefined;
  const journalStore = ownValue(host, "journalStore") as PrologueHost["journalStore"] | undefined;
  const clock = ownValue(host, "clock") as PrologueHost["clock"] | undefined;
  const clockNow = clock && ownValue(clock, "now");
  const secureContent = ownValue(host, "secureContent") as PrologueHost["secureContent"] | undefined;
  if (
    !host || !runtimeIdentity || !baseAtomicStore || !leaseStore || !journalStore ||
    !clock || typeof clockNow !== "function" || !secureContent
  ) {
    throw new TypeError("RUNTIME_OPTIONS_INVALID");
  }

  const sampleClock = Function.prototype.bind.call(clockNow, clock);
  const sessionRepository = createAtomicSessionRepository(Object.freeze({
    runtimeIdentity,
    atomicStore: baseAtomicStore,
  }));
  const sessionSecure = secureContent as unknown as {
    provisionKeyScope: (input: unknown) => unknown;
    destroy: (input: unknown) => unknown;
  };
  const sessionEffects = Object.freeze({
    sampleClock: () => sampleClock(),
    provisionSessionKeyScope: (sessionInput: {
      owner: OwnerScope;
      aad: string;
      idempotencyKey: string;
    }) => sessionSecure.provisionKeyScope(Object.freeze({
      owner: sessionInput.owner,
      aad: sessionInput.aad,
      purpose: "session" as const,
      idempotencyKey: sessionInput.idempotencyKey,
    })),
    destroySessionKeyScope: (sessionInput: {
      owner: OwnerScope;
      ref: ExactRef<"secure-content">;
      expectedRevision: number;
      idempotencyKey: string;
    }) => sessionSecure.destroy(Object.freeze({
      owner: sessionInput.owner,
      ref: sessionInput.ref,
      expectedRevision: sessionInput.expectedRevision,
      idempotencyKey: sessionInput.idempotencyKey,
    })),
  });
  const sessionService = createSessionApplicationService(Object.freeze({
    runtimeIdentity,
    repository: sessionRepository,
    effects: sessionEffects,
  }));
  const operationRepository = createOperationRepository(Object.freeze({
    runtimeIdentity,
    atomicStore: baseAtomicStore,
    leaseStore,
  }));
  const operationService = createOperationApplicationService(Object.freeze({
    runtimeIdentity,
    repository: operationRepository,
    effects: Object.freeze({ sampleClock: () => sampleClock() }),
  }));
  const eventStore = createEventJournalStore(Object.freeze({
    identity: runtimeIdentity,
    journal: journalStore,
    leases: leaseStore,
  }));
  const events = createCanonicalEventJournal(Object.freeze({
    identity: runtimeIdentity,
    store: eventStore,
    payloadRegistry: Object.freeze({
      get() {
        return null;
      },
    }),
  }));
  const ownerScope: OwnerScope = Object.freeze({
    appId: runtimeIdentity.app.appId,
    ownerSubjectId: runtimeIdentity.ownerSubjectId,
  });
  let resultResources: Readonly<{ get: (...args: never[]) => unknown; read: (...args: never[]) => unknown }>;
  try {
    const bindings = createResultResourceProductionBindings({
      runtimeIdentity,
      sessionRepository,
      operationRepository,
    });
    const resultResourceService = createResultResourceApplicationService(Object.freeze({
      store: composeTauriItem04ResultResourceStore(host),
      sessionBindings: bindings.sessionBindings,
      attemptBindings: bindings.attemptBindings,
      clock: Object.freeze({
        sampleClock: () => sampleClock(),
      }),
      ownerScope,
    }));
    resultResources = Object.freeze({
      get: (...args: never[]) => resultResourceService.get(...args),
      read: (...args: never[]) => resultResourceService.read(...args),
    });
  } catch {
    resultResources = Object.freeze({
      get: unavailableResourceMethod(),
      read: unavailableResourceMethod(),
    });
  }
  return Object.freeze({
    sessions: Object.freeze({
      create: sessionService.create,
      get: sessionService.get,
    }),
    operations: Object.freeze({
      prepare: operationService.prepare,
      prepareAttempt: Function.prototype.bind.call(operationService.prepareAttempt, operationService),
      get: operationService.get,
      markDispatched: Function.prototype.bind.call(operationService.markDispatched, operationService),
      settleAttempt: Function.prototype.bind.call(operationService.settleAttempt, operationService),
      markAttemptUnknown: Function.prototype.bind.call(operationService.markAttemptUnknown, operationService),
      cancel: operationService.cancel,
      replayTerminal: operationService.replayTerminal,
    }),
    events: Object.freeze({
      read: events.read,
    }),
    resultResources,
    recoveryDeps: Object.freeze({
      getSession: (...args: never[]) => sessionRepository.getSession(...args),
      list: (...args: never[]) => operationRepository.list(...args),
      inspect: (...args: never[]) => eventStore.inspect(...args),
    }),
  });
}
