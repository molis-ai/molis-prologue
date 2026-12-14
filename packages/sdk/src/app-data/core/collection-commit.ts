import { createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import { readCommittedRecord, type StorageCommitInput, type StorageRecord } from "../../host/core/index.js";
import type { ScopedStorage } from "../../runtime/core/index.js";

/** Collection writes, bulk imports and migrations all share the same scoped Host commit and outcome semantics. */
export async function commitCollection(store: ScopedStorage, request: StorageCommitInput | StorageCommitInput[], signal?: AbortSignal): Promise<readonly StorageRecord[]> {
  const inputs = Array.isArray(request) ? request : [request];
  if (!inputs.length) return [];
  let dispatched = false;
  const current = () => {
    if (signal?.aborted) throw createPrologueError("CANCELLED", "The collection write was cancelled before dispatch.");
  };
  current();
  const check = {
    ...(signal ? { stopWaiting: signal } : { observeOnly: true as const }),
    beforeDispatch() { current(); dispatched = true; },
  };
  try {
    const results = Array.isArray(request) ? await store.commitBatch(request, check) : [await store.commit(request, check)];
    if (results.length === inputs.length && results.every((row, i) =>
      row.id === inputs[i]!.id && row.version === inputs[i]!.expectedVersion + 1 && !row.tombstoned)) return results;
  } catch (error) {
    if (!dispatched) {
      current();
      if (isPrologueError(error)) throw error;
      throw createPrologueError("STORAGE_UNAVAILABLE", "Collection write authorization did not complete. Nothing was sent.");
    }
    if (isPrologueError(error) && (
      error.code === "STORAGE_CONFLICT" || error.code === "STORAGE_KEY_INVALID" ||
      error.code === "STORAGE_QUOTA_EXCEEDED" || error.code === "STORAGE_ENCRYPTION_UNAVAILABLE" ||
      error.code === "POLICY_DENIED" || error.code === "CANCELLED"
    )) throw error;
  }
  const confirmed: StorageRecord[] = [];
  for (const input of inputs) {
    const row = await readCommittedRecord(store, input).catch(() => undefined);
    if (!row) throw createPrologueError("STORAGE_RECONCILE_REQUIRED",
      "The collection write could not be confirmed. Check the current records before retrying or releasing associated resources.");
    confirmed.push(row);
  }
  return confirmed;
}
