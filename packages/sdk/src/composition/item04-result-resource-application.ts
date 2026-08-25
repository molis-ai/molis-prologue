import type { PrologueHost } from "../host/contract.js";
import type { OwnerScope, RuntimeIdentity } from "../kernel/identity.js";
import { createAtomicSessionRepository } from "../session/adapters/atomic-session-repository.js";
import { createOperationRepository } from "../session/adapters/atomic-operation-repository.js";
import { createResultResourceProductionBindings } from "../session/adapters/result-resource-bindings.js";
import {
  createResultResourceApplicationService,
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
  const atomicStore = ownValue(host, "atomicStore") as PrologueHost["atomicStore"] | undefined;
  const leaseStore = ownValue(host, "leaseStore") as PrologueHost["leaseStore"] | undefined;
  const clock = ownValue(host, "clock") as PrologueHost["clock"] | undefined;
  const clockNow = clock && ownValue(clock, "now");
  if (!host || !runtimeIdentity || !atomicStore || !leaseStore || !clock || typeof clockNow !== "function") {
    throw new TypeError("RUNTIME_OPTIONS_INVALID");
  }

  const sessionRepository = createAtomicSessionRepository({ runtimeIdentity, atomicStore });
  const operationRepository = createOperationRepository({ runtimeIdentity, atomicStore, leaseStore });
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
