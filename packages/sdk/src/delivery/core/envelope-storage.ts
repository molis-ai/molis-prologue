import { stableStringify } from "../../kernel/core/index.js";
import type { RegistryStore } from "../../runtime/core/index.js";
import type { EnvelopeRowStore, StoredEnvelope } from "./envelope.js";

/** The App's idempotency key is the unique storage address, never a public envelope id or plaintext key. */
async function address(key: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(key)));
  return Array.from(new Uint8Array(bytes), item => item.toString(16).padStart(2, "0")).join("");
}

/** Each writer advances only the version it actually loaded or committed. */
export function envelopeStorage(store: Pick<RegistryStore<StoredEnvelope>, "get" | "list" | "put">): EnvelopeRowStore {
  const positions = new Map<string, { address: string; at: number }>();
  return {
    async list(scope) {
      const rows = await store.list(scope, { onUnreadable: () => { /* The unreadable address stays occupied. */ } });
      for (const row of rows) {
        if (typeof row.value?.id === "string") positions.set(row.value.id, { address: row.id, at: row.at });
      }
      return rows;
    },
    async current(id) {
      const position = positions.get(id);
      if (!position) return false;
      const stored = await store.get({ kind: "global" }, position.address, 1);
      return positions.get(id) === position && stored?.at === position.at && stored.value.id === id;
    },
    async put({ scope, id, version, shape, value, assertCurrent }) {
      const previous = positions.get(id);
      const rowId = previous?.address ?? await address(value.input.idempotencyKey);
      const expectedAt = previous?.at ?? 0;
      const next = { scope, id: rowId, version, shape, expectedAt, value };
      let started = !assertCurrent;
      try {
        const receipt = await store.put({ ...next, ...(assertCurrent && {
          beforeCommit: async () => () => { assertCurrent(); started = true; },
        }) });
        positions.set(id, { address: rowId, at: receipt.at });
      } catch (error) {
        if (!started) throw error;
        // A lost response is not permission to write again. Reuse only the identical next committed value.
        const read = await store.get(scope, rowId, version).catch(() => undefined);
        if (!read || read.at !== expectedAt + 1 ||
            stableStringify(read.value) !== stableStringify(JSON.parse(JSON.stringify(value)))) throw error;
        positions.set(id, { address: rowId, at: read.at });
      }
    },
  };
}
