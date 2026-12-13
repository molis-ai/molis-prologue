import { createPrologueError, mintRef, stableStringify, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import type { RegistryRow, RegistryStore } from "../../runtime/core/index.js";
import type { StoredWait } from "./waits.js";

export const WAIT_ROW_VERSION = 1;
export const WAIT_ROW_SHAPE = 2;
const globalScope = { kind: "global" } as const;
const invalid = () => createPrologueError("STORAGE_RECONCILE_REQUIRED", "The wait identity cannot be verified.");

/** The wait's one persisted identity boundary, shared by hydration and retention. */
export function readStoredWait(row: Pick<RegistryRow<unknown>, "id" | "version" | "shape" | "value">): StoredWait {
  const value = row.value;
  if (row.version !== WAIT_ROW_VERSION || row.shape !== WAIT_ROW_SHAPE || !value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  const one = value as StoredWait;
  if (one.id !== row.id || !["waiting", "satisfied", "failed", "expired", "cancelled", "needs-reconciliation"].includes(one.state)) throw invalid();
  try {
    if (validateExactRef(one.session, "session").revision !== 1 || one.run !== undefined && validateExactRef(one.run, "run").revision !== 1) throw invalid();
    validateExactRef(mintRef("wait", one.id), "wait");
  } catch { throw invalid(); }
  return one;
}

type WaitReader = Pick<RegistryStore<unknown>, "scanValidated" | "scanIdentities">;

/**
 * One page of waits: every identity on it must be a wait this owner wrote (a foreign or broken one would escape a purge),
 * then the bodies. The page is not re-read to prove nothing moved in between: a wait written meanwhile is not this purge's,
 * and each row's own removal is still guarded by its own version (`expectedAt`).
 */
async function waitPage(reader: WaitReader, query: { readonly limit: number; readonly cursor?: string; readonly signal?: AbortSignal }, current: () => void) {
  current(); const identities = await reader.scanIdentities(query); current();
  for (const one of identities.records) if (!one.valid || !one.cleared && (one.scope !== "global" || one.version !== WAIT_ROW_VERSION || one.shape !== WAIT_ROW_SHAPE)) throw invalid();
  const page = await reader.scanValidated(globalScope, query); current();
  return { ...page, rows: page.rows.map(row => ({ ...row, value: readStoredWait(row) })) };
}

/** One persistent deletion owner; callers already hold the original Session purge decision and its lane. */
export function createWaitRetention(store: Pick<RegistryStore<StoredWait>, "scanValidated" | "scanIdentities" | "purge" | "get">) {
  return {
    async confirms(value: StoredWait, expectedAt: number): Promise<boolean> {
      const read = await store.get(globalScope, value.id, WAIT_ROW_VERSION).catch(() => undefined);
      return read !== undefined && read.at === expectedAt + 1 && read.shape === WAIT_ROW_SHAPE
        && stableStringify(read.value) === stableStringify(JSON.parse(JSON.stringify(value)));
    },
    async read() {
      const rows: RegistryRow<StoredWait>[] = []; let cursor: string | undefined;
      do { const page = await waitPage(store, { limit: 100, ...(cursor === undefined ? {} : { cursor }) }, () => undefined);
        rows.push(...page.rows); cursor = page.cursor;
      } while (cursor !== undefined);
      return rows;
    },
    async purgeSession(ref: ExactRef<"session">, current: () => void): Promise<void> {
      const selected: RegistryRow<unknown>[] = [];
      let cursor: string | undefined;
      do {
        current();
        const page = await waitPage(store, { limit: 100, ...(cursor === undefined ? {} : { cursor }) }, current);
        current();
        for (const row of page.rows) if (row.value.session.id === ref.id) selected.push(row);
        cursor = page.cursor;
      } while (cursor !== undefined);
      for (const row of selected) {
        current();
        await store.purge(globalScope, row.id, WAIT_ROW_VERSION, { expectedAt: row.at, retainIdentity: true,
          beforeCommit: async () => { current(); return current; } });
        current();
      }
    },
  };
}
