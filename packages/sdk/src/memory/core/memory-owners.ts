import { createMemoryStoreOwner, type StoredMemory } from "./memory.js";
import { createRegistryStore, createRegistryReader, type ScopedStorage } from "../../runtime/core/index.js";

/** Runtime and offline maintenance bind the one record owner (candidates included) to the one canonical registry. */
export function assembleMemoryOwner(input: {
  readonly appId: string;
  readonly store: ScopedStorage;
  readonly memory: Omit<Parameters<typeof createMemoryStoreOwner>[0], "store" | "appId">;
  /** Offline recovery cannot filter malformed canonical headers into an empty success. */
  readonly inspectExisting?: true;
}) {
  const writer = createRegistryStore<StoredMemory>({ store: input.store, kind: "memories" });
  const reader = input.inspectExisting ? createRegistryReader<StoredMemory>({ store: input.store, kind: "memories" }) : undefined;
  const store = reader === undefined ? writer : { ...writer, get: reader.get, identity: reader.inspectIdentity, scan: reader.scanValidated };
  return createMemoryStoreOwner({ ...input.memory, appId: input.appId, store });
}
