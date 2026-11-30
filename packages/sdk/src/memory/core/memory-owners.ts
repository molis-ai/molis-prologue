import { createMemoryStoreOwner, type StoredMemory } from "./memory.js";
import { createRegistryStore, type ScopedStorage } from "../../runtime/core/index.js";

/** The Runtime binds the one record owner (candidates included) to the one canonical registry. */
export function assembleMemoryOwner(input: {
  readonly appId: string;
  readonly store: ScopedStorage;
  readonly memory: Omit<Parameters<typeof createMemoryStoreOwner>[0], "store" | "appId">;
}) {
  const store = createRegistryStore<StoredMemory>({ store: input.store, kind: "memories" });
  return createMemoryStoreOwner({ ...input.memory, appId: input.appId, store });
}
