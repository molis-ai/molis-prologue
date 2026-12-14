import { createPrologueError, stableStringify } from "../../kernel/core/index.js";
import { newInstanceId, privateRowAddress, type RegistryStore } from "../../runtime/core/index.js";
import { validTask } from "./queue-admission.js";
import type { StoredTask, TaskRowStore } from "./queue.js";

/** A damaged body must still occupy the key. The public task id never exposes the key's storage address. */
type StoredReservation = StoredTask & { readonly reservation?: string };
const taskOf = ({ reservation: _reservation, ...task }: StoredReservation): StoredTask => task;

export function queueStorage(store: Pick<RegistryStore<StoredReservation>, "list" | "get" | "put">): TaskRowStore {
  const positions = new Map<string, { address: string; at: number; pending?: StoredReservation }>();
  return {
    async list(scope, onUnreadable) {
      const rows = await store.list(scope, { onUnreadable: () => onUnreadable?.() });
      const valid = [];
      for (const row of rows) {
        const task = row.value;
        if (!validTask(task) || row.id !== await privateRowAddress(task.key) || positions.has(task.id)) {
          onUnreadable?.();
          continue;
        }
        positions.set(task.id, { address: row.id, at: row.at });
        valid.push({ value: taskOf(task) });
      }
      return valid;
    },
    async put(input) {
      const initial = input.expectedAt === 0;
      const position = initial ? { address: await privateRowAddress(input.value.key), at: 0 } : positions.get(input.id);
      if (!position) throw createPrologueError("STORAGE_CONFLICT", "The queued task was not loaded.");
      if (initial) positions.set(input.id, position);
      // A missing reply may be followed by another instance's identical running state.
      // Correlate only the running transition, never carry the marker into public tasks.
      const value: StoredReservation = input.value.state === "running" ? { ...input.value, reservation: newInstanceId() } : input.value;
      if (!initial) position.pending = value;
      const receipt = await store.put({ ...input, value, id: position.address, expectedAt: position.at });
      delete position.pending;
      position.at = receipt.at;
    },
    async get(scope, id) {
      const position = positions.get(id);
      if (!position) return undefined;
      const row = await store.get(scope, position.address);
      if (row === undefined) return undefined;
      if (row.value?.id !== id || !validTask(row.value) || position.address !== await privateRowAddress(row.value.key)) {
        throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The original queued task cannot be confirmed.");
      }
      if (position.at > 0 && row.at !== position.at && (row.at !== position.at + 1 || !position.pending ||
          stableStringify(row.value) !== stableStringify(JSON.parse(JSON.stringify(position.pending))))) {
        throw createPrologueError("STORAGE_CONFLICT", "The queue task was changed by a different writer.");
      }
      delete position.pending;
      position.at = row.at;
      return { shape: row.shape, value: taskOf(row.value) };
    },
  };
}
