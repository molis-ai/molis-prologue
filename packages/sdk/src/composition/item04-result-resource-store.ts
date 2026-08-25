import type { PrologueHost } from "../host/contract.js";
import {
  createTauriItem04ResultResourceStorePort,
  ITEM04_RESULT_RESOURCE_STORE_SOURCE,
  type Item04ResultResourceStoreSource,
} from "../host/tauri/item04-result-resource.js";
import type { ResultResourceStorePort } from "../session/core/ports/result-resource-store.js";

function invalid(): never {
  throw new TypeError("RUNTIME_OPTIONS_INVALID");
}

function sourceFromHost(host: PrologueHost): Item04ResultResourceStoreSource {
  try {
    if (typeof host !== "object" || host === null || Array.isArray(host)) return invalid();
    if (Object.getPrototypeOf(host) !== Object.prototype || !Object.isFrozen(host)) return invalid();
    const descriptor = Object.getOwnPropertyDescriptor(host, ITEM04_RESULT_RESOURCE_STORE_SOURCE);
    if (
      descriptor === undefined
      || !Object.prototype.hasOwnProperty.call(descriptor, "value")
      || descriptor.configurable !== false
      || descriptor.enumerable !== false
      || descriptor.writable !== false
      || typeof descriptor.value !== "object"
      || descriptor.value === null
      || !Object.isFrozen(descriptor.value)
    ) {
      return invalid();
    }
    return descriptor.value as Item04ResultResourceStoreSource;
  } catch {
    return invalid();
  }
}

/** Internal production composition seam. It deliberately does not widen PrologueHost or public SDK exports. */
export function composeTauriItem04ResultResourceStore(host: PrologueHost): ResultResourceStorePort {
  return createTauriItem04ResultResourceStorePort(sourceFromHost(host));
}
