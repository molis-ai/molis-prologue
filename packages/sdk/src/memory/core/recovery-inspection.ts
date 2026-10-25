import type { MemoryAccess } from "./access.js";
import { legacyMemoryRow, legacyCandidateRow } from "./legacy-memory.js";
import { MemoryPurgePreview, type MemoryPurgePreviewInput, type MemoryRecoveryInput, type MemoryRecoveryStore } from "./purge-preview.js";
import type { MemoryRowStore } from "./memory-record.js";
import { MemoryAdoptionCleanup, type MemoryAdoptionCleanupInput } from "./adoption-cleanup.js";

export function createMemoryRecoveryInspection(input: {
  readonly appId: string; readonly access: MemoryAccess;
  readonly memory: MemoryRecoveryStore & Pick<MemoryRowStore, "scanIdentities">;
  readonly candidates: MemoryRecoveryStore & Pick<MemoryRowStore, "scanIdentities">;
}) {
  const memory = new MemoryPurgePreview(input.memory, input.access, legacyMemoryRow);
  const candidates = new MemoryPurgePreview(input.candidates, input.access,
    (row, scope) => legacyCandidateRow(row, { ...scope, appId: input.appId }));
  const memoryCleanup = new MemoryAdoptionCleanup({ get: input.memory.get, scan: input.memory.scanValidated }, input.access, legacyMemoryRow);
  const candidateCleanup = new MemoryAdoptionCleanup({ get: input.candidates.get, scan: input.candidates.scanValidated }, input.access,
    (row, scope) => legacyCandidateRow(row, { ...scope, appId: input.appId }));
  return {
    inspect: (request: MemoryRecoveryInput) => request.ref.kind === "memory"
      ? memory.inspectExact(request, input.memory) : candidates.inspectExact(request, input.candidates),
    preview: (request: MemoryPurgePreviewInput) => request.kind === "memory"
      ? memory.run(request, work => work()) : candidates.run(request, work => work()),
    cleanup: (request: MemoryAdoptionCleanupInput) => request.kind === "memory"
      ? memoryCleanup.run(request, work => work()) : candidateCleanup.run(request, work => work()),
  };
}
