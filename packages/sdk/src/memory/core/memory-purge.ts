import { createPrologueError, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import { snapshotMemoryContent } from "./content.js";
import { memoryAccessTarget, type MemoryAccess } from "./access.js";
import { assertMemoryMutation, checkMemoryCancellation, type MemoryRecord, type MemoryPurgeOptions } from "./memory-record.js";
import type { MemoryRecords } from "./memory-storage.js";
import { prepareSessionPurge } from "./purge-selection.js";

/** Physical removal stays on the original Memory queue, logical mutation and Host CAS. */
export async function purgeMemory(records: MemoryRecords, access: MemoryAccess,
  mutate: (access: MemoryAccess, ref: ExactRef<"memory">, options: MemoryPurgeOptions) => Promise<MemoryRecord>,
  ref: ExactRef<"memory">, options: MemoryPurgeOptions): Promise<
      { readonly status: "completed"; readonly version: number } | { readonly status: "already-absent" }
    > {
      access.assertManagement();
      ref = validateExactRef(snapshotMemoryContent(ref, access.contentLimits), "memory");
      if (ref.revision !== 1) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory purge needs its canonical reference.");
      options = snapshotMemoryContent(options, access.contentLimits, { signal: true });
      assertMemoryMutation(options);
      options = { ...options };
      return records.enqueueWrite(async () => {
        assertMemoryMutation(options);
        const selected = await prepareSessionPurge(access, records.input.store, ref, options);
        if (selected.absent) return { status: "already-absent" } as const;
        const current = options.identity === undefined ? await records.reread(ref)
          : (await records.readScoped(ref, options.identity, options.signal === undefined ? {} : { signal: options.signal })).held;
        selected.assertCurrent();
        if (current === undefined) {
          // A caller-named identity must hold the original; only an unnamed, already-gone entry is idempotent.
          if (options.identity !== undefined) {
            const cleared = await records.input.store?.identity?.(records.scopeOf(options.identity.scope, options.identity.owner), ref.id, records.ROW_VERSION);
            if (cleared?.tombstoned !== true) throw createPrologueError("STORAGE_NOT_FOUND", "No original exists at that identity.");
          }
          return { status: "already-absent" } as const;
        }
        const entry = await mutate(selected.access, ref, options);
        const committed = records.held.get(ref.id);
        if (committed === undefined) throw createPrologueError("STORAGE_CONFLICT", "That memory changed while its purge was being prepared.");
        const guard = () => selected.access.checkCurrent([{ action: "delete", target: memoryAccessTarget(entry, committed.deletedIdentity) }]);
        if (records.input.store !== undefined) {
          if (committed.at === undefined) throw createPrologueError("STORAGE_CONFLICT", "That memory lost its persisted version before purge commit.");
          await records.input.store.purge(records.scopeOf(entry.scope, entry.owner), ref.id, records.ROW_VERSION,
            { retainIdentity: true, expectedAt: committed.at, ...(options.signal === undefined ? {} : { signal: options.signal }),
              beforeCommit: guard });
        }
        else {
          (await guard())();
          checkMemoryCancellation(options.signal);
        }
        records.creations.set(ref.id, undefined);
        records.held.delete(ref.id);
        selected.assertCurrent();
        return { status: "completed", version: entry.version } as const;
      });
    }
