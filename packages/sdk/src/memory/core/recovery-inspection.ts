import { memoryAccessTarget, type MemoryAccess } from "./access.js";
import { MemoryPurgePreview, type MemoryPurgePreviewInput, type MemoryRecoveryInput, type MemoryRecoveryStore } from "./purge-preview.js";
import { decodeMemoryRow, restoreMemoryRecord, type MemoryRowStore } from "./memory-record.js";

/** Offline inspection over the one record registry; candidates and approved records share it. */
export function createMemoryRecoveryInspection(input: {
  readonly access: MemoryAccess;
  readonly memory: MemoryRecoveryStore & Pick<MemoryRowStore, "scanIdentities">;
}) {
  const memory = new MemoryPurgePreview(input.memory, input.access, (row, scope) => {
    const value = decodeMemoryRow(row, scope);
    return { value, target: memoryAccessTarget(restoreMemoryRecord(value), value.deletedIdentity) };
  });
  return {
    inspect: (request: MemoryRecoveryInput) => memory.inspectExact(request, input.memory),
    preview: (request: MemoryPurgePreviewInput) => memory.run(request, work => work()),
  };
}
