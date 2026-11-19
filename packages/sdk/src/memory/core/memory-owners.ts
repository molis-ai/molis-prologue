import { createMemoryStoreOwner, type StoredMemory } from "./memory.js";
import { createCandidateBoxOwner, type StoredCandidate } from "./candidates.js";
import { createMemoryAdoptionVerifier } from "./adoption-verification.js";
import { createMemoryPurgeCoverage } from "./purge-coverage.js";
import { createRegistryStore, createRegistryReader, type ScopedStorage } from "../../runtime/core/index.js";

/** Runtime and offline maintenance bind the same two owners to the same canonical registries. */
export function assembleMemoryOwners(input: {
  readonly appId: string;
  readonly store: ScopedStorage;
  readonly memory: Omit<Parameters<typeof createMemoryStoreOwner>[0], "store">;
  readonly candidates: Omit<Parameters<typeof createCandidateBoxOwner>[0], "store" | "appId" | "memory">;
  /** Offline recovery cannot filter malformed canonical headers into an empty success. */
  readonly inspectExisting?: true;
}) {
  input.store.mountMemory();
  const registry = <T>(kind: string) => {
    const writer = createRegistryStore<T>({ store: input.store, kind });
    if (!input.inspectExisting) return writer;
    const reader = createRegistryReader<T>({ store: input.store, kind });
    return { ...writer, get: reader.get, identity: reader.inspectIdentity, scan: reader.scanValidated };
  };
  const memoryRegistry = registry<StoredMemory>("memories"), candidateRegistry = registry<StoredCandidate>("memory-candidates");
  const memoryOwner = createMemoryStoreOwner({ ...input.memory, store: memoryRegistry });
  const candidateOwner = createCandidateBoxOwner({ ...input.candidates, appId: input.appId, memory: memoryOwner, store: candidateRegistry });
  return { memoryOwner, candidateOwner,
    verifyPurgeCoverage: createMemoryPurgeCoverage({ memory: memoryRegistry, candidates: candidateRegistry }),
    verifyAdoption: createMemoryAdoptionVerifier({ memory: memoryRegistry, candidates: candidateRegistry, appId: input.appId }) };
}
