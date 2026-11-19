import { memoryAccessTarget, type MemoryAccess } from "./access.js";
import { MemoryPurgePreview, type MemoryPurgePreviewInput, type MemoryRecoveryInput, type MemoryRecoveryStore } from "./purge-preview.js";
import { decodeMemoryRow, restoreMemoryEntry, type MemoryRowStore } from "./memory-record.js";
import { candidateView, decodeCandidateRow } from "./candidate-records.js";

export function createMemoryRecoveryInspection(input: {
  readonly appId: string; readonly access: MemoryAccess;
  readonly memory: MemoryRecoveryStore & Pick<MemoryRowStore, "scanIdentities">;
  readonly candidates: MemoryRecoveryStore & Pick<MemoryRowStore, "scanIdentities">;
}) {
  const memory = new MemoryPurgePreview(input.memory, input.access, async (row, scope) => {
    const value = await decodeMemoryRow(row, scope);
    return { value, target: memoryAccessTarget(restoreMemoryEntry(value), value.deletedIdentity) };
  });
  const candidates = new MemoryPurgePreview(input.candidates, input.access, async (row, scope) => {
    const value = await decodeCandidateRow(row, { ...scope, appId: input.appId });
    return { value, target: memoryAccessTarget(candidateView(value)) };
  });
  return {
    inspect: (request: MemoryRecoveryInput) => request.ref.kind === "memory"
      ? memory.inspectExact(request, input.memory) : candidates.inspectExact(request, input.candidates),
    preview: (request: MemoryPurgePreviewInput) => request.kind === "memory"
      ? memory.run(request, work => work()) : candidates.run(request, work => work()),
  };
}
