import { createPrologueError, mintRef, stableStringify, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import type { RegistryRow, RegistryStore } from "../../runtime/core/index.js";
import type { StoredWait } from "./waits.js";

export const WAIT_ROW_VERSION = 1;
export const WAIT_ROW_SHAPE = 2;
const globalScope = { kind: "global" } as const;
const invalid = () => createPrologueError("STORAGE_RECONCILE_REQUIRED", "The wait identity cannot be verified.");

/** The wait's one persisted identity boundary, shared by hydration, inspection and retention. */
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

export interface SessionWaitPage {
  readonly waits: readonly ExactRef<"wait">[];
  readonly cursor?: string;
  readonly exhausted: boolean;
}
type WaitReader = Pick<RegistryStore<unknown>, "scanValidated" | "scanIdentities">;

async function waitPage(reader: WaitReader, query: { readonly limit: number; readonly cursor?: string; readonly signal?: AbortSignal }, current: () => void) {
  current(); const identities = await reader.scanIdentities(query); current();
  for (const one of identities.records) if (!one.valid || !one.cleared && (one.scope !== "global" || one.version !== WAIT_ROW_VERSION || one.shape !== WAIT_ROW_SHAPE)) throw invalid();
  const page = await reader.scanValidated(globalScope, query); current();
  const rows = page.rows.map(row => ({ ...row, value: readStoredWait(row) }));
  await identities.verify(); current();
  return { ...page, rows };
}

/** Cursor is the existing global Registry scan continuation, not a Session-bound selection proof. */
export async function inspectSessionWaits(reader: WaitReader, input: {
  readonly ref: ExactRef<"session">; readonly limit?: number; readonly cursor?: string; readonly signal?: AbortSignal;
}, current: () => void) {
  const read = () => waitPage(reader, { limit: input.limit ?? 100,
    ...(input.cursor === undefined ? {} : { cursor: input.cursor }), ...(input.signal === undefined ? {} : { signal: input.signal }) }, current);
  const page = await read();
  const observed = stableStringify({ rows: page.rows, exhausted: page.exhausted });
  const value: SessionWaitPage = Object.freeze({ waits: Object.freeze(page.rows.filter(row => row.value.session.id === input.ref.id)
    .map(row => Object.freeze(mintRef("wait", row.id)))), exhausted: page.exhausted,
    ...(page.cursor === undefined ? {} : { cursor: page.cursor }) });
  return { value, async verify() {
    const after = await read();
    if (stableStringify({ rows: after.rows, exhausted: after.exhausted }) !== observed) throw createPrologueError("STORAGE_CONFLICT", "The wait page changed during inspection.");
    },
  };
}

/** One persistent deletion owner; callers already hold the original Session purge decision and its lane. */
export function createWaitRetention(store: Pick<RegistryStore<StoredWait>, "scanValidated" | "scanIdentities" | "purge">) {
  return {
    async read(): Promise<readonly StoredWait[]> {
      const rows: StoredWait[] = []; let cursor: string | undefined;
      do { const page = await waitPage(store, { limit: 100, ...(cursor === undefined ? {} : { cursor }) }, () => undefined);
        rows.push(...page.rows.map(row => row.value)); cursor = page.cursor;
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
