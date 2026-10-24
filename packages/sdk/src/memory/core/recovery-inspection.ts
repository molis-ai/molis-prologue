import type { MemoryAccess } from "./access.js";
import { legacyMemoryRow, legacyCandidateRow } from "./legacy-memory.js";
import { MemoryPurgePreview, type MemoryPurgePreviewInput, type MemoryRecoveryInput, type MemoryRecoveryStore } from "./purge-preview.js";

export function createMemoryRecoveryInspection(input: {
  readonly appId: string; readonly access: MemoryAccess;
  readonly memory: MemoryRecoveryStore; readonly candidates: MemoryRecoveryStore;
}) {
  const memory = new MemoryPurgePreview(input.memory, input.access, legacyMemoryRow);
  const candidates = new MemoryPurgePreview(input.candidates, input.access,
    (row, scope) => legacyCandidateRow(row, { ...scope, appId: input.appId }));
  return {
    inspect: (request: MemoryRecoveryInput) => request.ref.kind === "memory"
      ? memory.inspectExact(request, input.memory) : candidates.inspectExact(request, input.candidates),
    preview: (request: MemoryPurgePreviewInput) => request.kind === "memory"
      ? memory.run(request, work => work()) : candidates.run(request, work => work()),
  };
}
