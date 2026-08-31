import type { PrologueHost } from "../host/contract.js";
import type { OwnerScope, RuntimeIdentity } from "../kernel/identity.js";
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


type ResultResourceOwner = ReturnType<typeof createResultResourceApplicationService>;
type ResultResourceReadStream = ReturnType<ResultResourceOwner["read"]>;

async function unavailableResultResourceGet(
  _ref: Parameters<ResultResourceOwner["get"]>[0],
): ReturnType<ResultResourceOwner["get"]> {
  throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
}

function unavailableResultResourceRead(
  _input: Parameters<ResultResourceOwner["read"]>[0],
): ResultResourceReadStream {
  const stream: ResultResourceReadStream = Object.freeze({
    async next() {
      throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
    },
    async return() {
      throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
    },
    [Symbol.asyncIterator]() {
      return stream;
    },
  });
  return stream;
}

export type Item04SessionOperationEventResourceV1 = Readonly<{
  sessions: Pick<ReturnType<typeof createSessionApplicationService>, "create" | "get">;
  operations: Pick<
    ReturnType<typeof createOperationApplicationService>,
    | "prepare"
    | "prepareAttempt"
    | "get"
    | "markDispatched"
    | "settleAttempt"
    | "markAttemptUnknown"
    | "cancel"
    | "replayTerminal"
    | "failAttemptPreparation"
    | "inspectRetryableAttemptFailure"
  >;
  events: Pick<ReturnType<typeof createCanonicalEventJournal>, "read">;
  resultResources: Pick<ReturnType<typeof createResultResourceApplicationService>, "get" | "read">;
  recoveryDeps: Readonly<{
    getSession: ReturnType<typeof createAtomicSessionRepository>["getSession"];
    list: ReturnType<typeof createOperationRepository>["list"];
    inspect: ReturnType<typeof createEventJournalStore>["inspect"];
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
  const destroySessionKeyScope = secureContent.destroy.bind(secureContent);
  const sessionRepository = createAtomicSessionRepository(Object.freeze({
    runtimeIdentity,
    atomicStore: baseAtomicStore,
  }));
  const sessionEffects = Object.freeze({
    sampleClock: () => sampleClock(),
    provisionSessionKeyScope: (sessionInput: {
      owner: OwnerScope;
      aad: string;
      idempotencyKey: string;
    }) => secureContent.provisionKeyScope(Object.freeze({
      owner: sessionInput.owner,
      aad: sessionInput.aad,
      purpose: "session",
      idempotencyKey: sessionInput.idempotencyKey,
    })),
    destroySessionKeyScope,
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
  let resultResources: Pick<ResultResourceOwner, "get" | "read">;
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
      get: (ref) => resultResourceService.get(ref),
      read: (resourceInput) => resultResourceService.read(resourceInput),
    });
  } catch {
    resultResources = Object.freeze({
      get: unavailableResultResourceGet,
      read: unavailableResultResourceRead,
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
      failAttemptPreparation: Function.prototype.bind.call(operationService.failAttemptPreparation, operationService),
      inspectRetryableAttemptFailure: Function.prototype.bind.call(operationService.inspectRetryableAttemptFailure, operationService),
    }),
    events: Object.freeze({
      read: events.read,
    }),
    resultResources,
    recoveryDeps: Object.freeze({
      getSession: (sessionId: Parameters<Item04SessionOperationEventResourceV1["recoveryDeps"]["getSession"]>[0]) =>
        sessionRepository.getSession(sessionId),
      list: (listInput: Parameters<Item04SessionOperationEventResourceV1["recoveryDeps"]["list"]>[0]) =>
        operationRepository.list(listInput),
      inspect: (inspectInput: Parameters<Item04SessionOperationEventResourceV1["recoveryDeps"]["inspect"]>[0]) =>
        eventStore.inspect(inspectInput),
    }),
  });
}
