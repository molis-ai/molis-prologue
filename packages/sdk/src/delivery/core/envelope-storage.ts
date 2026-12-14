import { stableStringify } from "../../kernel/core/index.js";
import { privateRowAddress, type RegistryStore } from "../../runtime/core/index.js";
import type { EnvelopeRowStore, StoredEnvelope } from "./envelope.js";

/** Each writer advances only the version it actually loaded or committed. */
export function envelopeStorage(store: Pick<RegistryStore<StoredEnvelope>, "get" | "list" | "put">): EnvelopeRowStore {
  const positions = new Map<string, { address: string; at: number }>();
  return {
    async list(scope, onUnreadable) {
      const rows = await store.list(scope, { onUnreadable: () => onUnreadable?.() });
      const valid = [];
      for (const row of rows) {
        const { value } = row;
        if (typeof value?.id !== "string" || typeof value.input?.idempotencyKey !== "string" ||
            row.id !== await privateRowAddress(value.input.idempotencyKey) || positions.has(value.id)) {
          onUnreadable?.();
          continue;
        }
        positions.set(value.id, { address: row.id, at: row.at });
        valid.push(row);
      }
      return valid;
    },
    async current(id) {
      const position = positions.get(id);
      if (!position) return false;
      const stored = await store.get({ kind: "global" }, position.address);
      return positions.get(id) === position && stored?.at === position.at && stored.value.id === id;
    },
    async put({ scope, id, shape, value, assertCurrent }) {
      const previous = positions.get(id);
      const rowId = previous?.address ?? await privateRowAddress(value.input.idempotencyKey);
      const expectedAt = previous?.at ?? 0;
      const next = { scope, id: rowId, shape, expectedAt, value };
      let started = !assertCurrent;
      try {
        const receipt = await store.put({ ...next, ...(assertCurrent && {
          beforeCommit: async () => () => { assertCurrent(); started = true; },
        }) });
        positions.set(id, { address: rowId, at: receipt.at });
      } catch (error) {
        if (!started) throw error;
        // A lost response is not permission to write again. Reuse only the identical next committed value.
        const read = await store.get(scope, rowId).catch(() => undefined);
        if (!read || read.at !== expectedAt + 1 ||
            stableStringify(read.value) !== stableStringify(JSON.parse(JSON.stringify(value)))) throw error;
        positions.set(id, { address: rowId, at: read.at });
      }
    },
  };
}
