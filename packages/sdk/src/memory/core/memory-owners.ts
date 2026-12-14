import { createMemoryStoreOwner, type StoredMemory } from "./memory.js";
import type { ScopeSelection } from "./memory-record.js";
import { createPrivateResults, createRegistryStore, type ScopedStorage } from "../../runtime/core/index.js";

/** The Runtime binds the one record owner (candidates included) to the one canonical registry. */
export function assembleMemoryOwner(input: {
  readonly appId: string;
  readonly store: ScopedStorage;
  readonly memory: Omit<Parameters<typeof createMemoryStoreOwner>[0], "store" | "appId">;
}) {
  const store = createRegistryStore<StoredMemory>({ store: input.store, kind: "memories" });
  const scopeDecisions = createPrivateResults<ScopeSelection>(input.store, "memory-scope-removal");
  return createMemoryStoreOwner({ ...input.memory, appId: input.appId, store: { ...store, scopeDecisions } });
}
